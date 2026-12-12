/*
 * sync.js — Supabase 雲端同步（v7）
 * 瀏覽器：window.StallSync；Node：module.exports（測試時注入假的 fetch／storage／時鐘）
 *
 * 原則：本機資料永遠是主體。沒登入、離線、Supabase 掛掉時，這個模組什麼都不做，App 和 v6.3 一樣。
 *   - 不碰 localStorage 的 'stall-tracker-data-v2'：讀資料用 getData()，寫資料一律經過 applyData()（→ Store.save）。
 *   - 每個網路請求：try/catch＋10 秒逾時（AbortController），不擋畫面，也不會把錯誤丟進 Store.save。
 *   - 只用 fetch 直接打 Supabase REST（PostgREST）與 Auth（GoTrue），沒有額外套件。
 *
 * 資料拆成一列一列（sync_items：kind＋id＋data）：
 *   order    一筆訂單一列（id = 訂單 id）→ 多台裝置各自結帳不會互相覆蓋
 *   event    場次（不含庫存表）
 *   stock    場次庫存一格一列（id = 場次 id + '|' + 款式或組合 id）
 *   product  商品（含款式、組合規則）
 *   set      徽章組合
 *   settings id 'main'
 *   archive  id 'products'／'styles'／'sets'（已刪除商品的名稱快照；合併＝聯集）
 *   meta     id 'migrations'（合併＝聯集，只增不減）、'_order'（商品／組合／場次的排列順序）、其他頂層欄位（id = 欄位名）
 *
 * 衝突：每列帶 client_updated_at（毫秒），新的蓋舊的（伺服器 trigger 也擋掉較舊的寫入）；刪除＝ deleted=true。
 * 本機狀態（localStorage）：
 *   'stall-tracker-sync-auth-v1'  {access_token, refresh_token, expires_at, user_id}（絕不存密碼）
 *   'stall-tracker-sync-state-v1' {device, uid, seeded, cursor, items:{key:[hash,時間]}, queue:{key:時間}, limbo, bad, lastSyncAt}
 *   'stall-tracker-unlocked-v1'   'true'：這台裝置曾經用密碼解鎖過（v7.1 全螢幕密碼鎖；登出時清掉）
 *
 * 密碼鎖（v7.1）什麼時候出現，看 gate()：絕不因為離線、token 換不了就把人擋在外面。
 */
(function (root) {
  'use strict';

  const AUTH_KEY = 'stall-tracker-sync-auth-v1';
  const STATE_KEY = 'stall-tracker-sync-state-v1';
  const UNLOCK_KEY = 'stall-tracker-unlocked-v1';
  const TABLE = '/rest/v1/sync_items';
  const TIMEOUT = 10000;
  const BATCH = 200;
  const PAGE = 1000;
  const OVERLAP = 5000;            // 游標往回 5 秒（合併是冪等的，重複收到沒關係）
  const PUSH_DELAY = 1500;
  const DIFF_DELAY = 250;
  const POLL = 30000;
  const SNAPSHOT_GAP = 5 * 60000;  // 「雲端同步前」安全快照最多 5 分鐘一筆（避免把其他安全快照擠掉）
  const KINDS = ['order', 'event', 'stock', 'product', 'set', 'settings', 'archive', 'meta'];
  const PUSH_ORDER = { event: 0, product: 1, set: 2, settings: 3, meta: 4, archive: 5, stock: 6, order: 7 };
  const OWN_FIELDS = ['version', 'products', 'badgeSets', 'events', 'orders', 'settings', 'archive', 'migrations'];
  const ORDER_KEY = 'meta:_order';

  const TEXT = { synced: '已同步', syncing: '同步中', offline: '離線，稍後同步', off: '未登入' };

  /* ---------- 純函式 ---------- */

  function isObj(x) {
    return !!x && typeof x === 'object' && !Array.isArray(x);
  }

  /** 鍵排序後的 JSON（Postgres jsonb 不保留鍵的順序，所以比對內容一定要用這個）。 */
  function canonical(v) {
    if (v === null || v === undefined) return 'null';
    if (typeof v !== 'object') return JSON.stringify(v) === undefined ? 'null' : JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
    const keys = Object.keys(v).filter(function (k) { return v[k] !== undefined && typeof v[k] !== 'function'; }).sort();
    return '{' + keys.map(function (k) { return JSON.stringify(k) + ':' + canonical(v[k]); }).join(',') + '}';
  }

  /** 內容雜湊（cyrb53，53 bit）→ 字串。 */
  function hash(v) {
    const s = canonical(v);
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ c, 2654435761);
      h2 = Math.imul(h2 ^ c, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
  }

  function keyOf(kind, id) {
    return kind + ':' + id;
  }

  function splitKey(key) {
    const i = key.indexOf(':');
    return { kind: key.slice(0, i), id: key.slice(i + 1) };
  }

  function usable(data) {
    return isObj(data) && Array.isArray(data.orders) && Array.isArray(data.events) && Array.isArray(data.products) && isObj(data.settings);
  }

  /** 把完整資料拆成 Map(key → 內容)。不複製內容（呼叫端不要改動回傳的物件）。 */
  function itemize(data) {
    const map = new Map();
    (data.orders || []).forEach(function (o) {
      if (o && typeof o.id === 'string' && o.id && !map.has(keyOf('order', o.id))) map.set(keyOf('order', o.id), o);
    });
    (data.events || []).forEach(function (e) {
      if (!e || typeof e.id !== 'string') return;
      const copy = Object.assign({}, e);
      delete copy.stock;
      map.set(keyOf('event', e.id), copy);
      Object.keys(e.stock || {}).forEach(function (k) { map.set(keyOf('stock', e.id + '|' + k), e.stock[k]); });
    });
    (data.products || []).forEach(function (p) { if (p && typeof p.id === 'string') map.set(keyOf('product', p.id), p); });
    (data.badgeSets || []).forEach(function (s) { if (s && typeof s.id === 'string') map.set(keyOf('set', s.id), s); });
    if (isObj(data.settings)) map.set(keyOf('settings', 'main'), data.settings);
    if (isObj(data.archive)) {
      Object.keys(data.archive).forEach(function (k) { map.set(keyOf('archive', k), data.archive[k]); });
    }
    if (Array.isArray(data.migrations)) map.set(keyOf('meta', 'migrations'), data.migrations);
    map.set(ORDER_KEY, {
      products: (data.products || []).map(function (p) { return p && p.id; }),
      sets: (data.badgeSets || []).map(function (s) { return s && s.id; }),
      events: (data.events || []).map(function (e) { return e && e.id; })
    });
    Object.keys(data).forEach(function (f) {
      if (OWN_FIELDS.indexOf(f) >= 0 || f === '_order' || data[f] === undefined) return;
      map.set(keyOf('meta', f), data[f]);
    });
    return map;
  }

  function sortBy(list, ids, baseList) {
    const pos = new Map();
    (Array.isArray(ids) ? ids : []).forEach(function (id, i) { if (!pos.has(id)) pos.set(id, i); });
    const basePos = new Map();
    (Array.isArray(baseList) ? baseList : []).forEach(function (x, i) { if (x && !basePos.has(x.id)) basePos.set(x.id, i); });
    return list.map(function (x, i) {
      const a = pos.has(x.id) ? 0 : (basePos.has(x.id) ? 1 : 2);
      const b = a === 0 ? pos.get(x.id) : (a === 1 ? basePos.get(x.id) : i);
      return [a, b, x];
    }).sort(function (p, q) { return p[0] - q[0] || p[1] - q[1]; }).map(function (p) { return p[2]; });
  }

  function timeSorted(list) {
    for (let i = 1; i < list.length; i++) {
      if (String(list[i - 1].time || '') > String(list[i].time || '')) return false;
    }
    return true;
  }

  /**
   * 把 Map(key → 內容) 組回完整資料。base 是目前的資料（保留它的欄位順序、清單順序）。
   * @returns {data, orphans:Set(key)}：orphans 是找不到場次的訂單／庫存格（先放著，等場次到了再套用）。
   */
  function rebuild(map, base) {
    const out = Object.assign({}, base);
    Object.keys(out).forEach(function (f) { if (OWN_FIELDS.indexOf(f) < 0) delete out[f]; });
    const orphans = new Set();
    const order = isObj(map.get(ORDER_KEY)) ? map.get(ORDER_KEY) : {};
    const events = [];
    const evById = new Map();
    const products = [];
    const sets = [];
    const orders = [];
    const stock = [];
    let archive = null;
    let settings = null;
    let migrations = null;
    map.forEach(function (val, key) {
      const k = splitKey(key);
      if (k.kind === 'event') {
        const e = Object.assign({}, val, { stock: {} });
        events.push(e);
        evById.set(e.id, e);
      } else if (k.kind === 'product') products.push(val);
      else if (k.kind === 'set') sets.push(val);
      else if (k.kind === 'order') orders.push([key, val]);
      else if (k.kind === 'stock') stock.push([key, k.id, val]);
      else if (k.kind === 'settings') { if (k.id === 'main') settings = val; }
      else if (k.kind === 'archive') { archive = archive || {}; archive[k.id] = val; }
      else if (k.kind === 'meta') {
        if (k.id === 'migrations') migrations = val;
        else if (k.id !== '_order' && OWN_FIELDS.indexOf(k.id) < 0) out[k.id] = val;
      }
    });
    stock.forEach(function (s) {
      let hit = null;
      evById.forEach(function (e, id) {
        if (s[1].indexOf(id + '|') === 0 && (!hit || id.length > hit.id.length)) hit = e;
      });
      if (hit) hit.stock[s[1].slice(hit.id.length + 1)] = s[2];
      else orphans.add(s[0]);
    });
    const baseOrders = Array.isArray(base.orders) ? base.orders : [];
    const baseIdx = new Map();
    baseOrders.forEach(function (o, i) { if (o && !baseIdx.has(o.id)) baseIdx.set(o.id, i); });
    const known = [];
    const fresh = [];
    orders.forEach(function (pair) {
      const o = pair[1];
      if (!o || !evById.has(o.eventId)) { orphans.add(pair[0]); return; }
      if (baseIdx.has(o.id)) known.push([baseIdx.get(o.id), o]);
      else fresh.push(o);
    });
    known.sort(function (a, b) { return a[0] - b[0]; });
    let list = known.map(function (p) { return p[1]; }).concat(fresh);
    if (fresh.length && timeSorted(baseOrders)) {
      list = list.map(function (o, i) { return [o, i]; })
        .sort(function (a, b) { const x = String(a[0].time || ''); const y = String(b[0].time || ''); return x < y ? -1 : (x > y ? 1 : a[1] - b[1]); })
        .map(function (p) { return p[0]; });
    }
    out.orders = list;
    const evSorted = sortBy(events, order.events, base.events);
    out.events = evSorted;
    out.products = sortBy(products, order.products, base.products);
    if (sets.length || Array.isArray(base.badgeSets)) out.badgeSets = sortBy(sets, order.sets, base.badgeSets);
    if (settings) out.settings = settings;
    if (archive || isObj(base.archive)) out.archive = Object.assign({}, archive || {});
    if (migrations) out.migrations = migrations;
    else if (!Array.isArray(base.migrations)) delete out.migrations;
    return { data: out, orphans: orphans };
  }

  /** 同時有多個進行中的場次時（兩台各自開了新場次）：留最新開始的那個（或指定的），其他標成已結束。回傳被結束的場次。 */
  function fixLiveEvents(data, nowMs, preferId) {
    const live = (data.events || []).filter(function (e) { return e && !e.endedAt; });
    if (live.length < 2) return [];
    let keep = live.find(function (e) { return e.id === preferId; }) || null;
    if (!keep) {
      keep = live.slice().sort(function (a, b) {
        const x = String(a.startedAt || '');
        const y = String(b.startedAt || '');
        return x < y ? 1 : (x > y ? -1 : (a.id < b.id ? 1 : -1));
      })[0];
    }
    const ended = [];
    live.forEach(function (e) {
      if (e === keep) return;
      e.endedAt = new Date(nowMs).toISOString();
      ended.push(e);
    });
    return ended;
  }

  /** 聯集合併（migrations 陣列、archive 的名稱快照）：只增不減。 */
  function union(local, remote) {
    if (Array.isArray(local) || Array.isArray(remote)) {
      const out = Array.isArray(local) ? local.slice() : [];
      (Array.isArray(remote) ? remote : []).forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); });
      return out;
    }
    return Object.assign({}, isObj(remote) ? remote : {}, isObj(local) ? local : {});
  }

  function isUnionKey(key) {
    return key === 'meta:migrations' || key.indexOf('archive:') === 0;
  }

  function orderStamp(o) {
    const t = Date.parse((o && (o.editedAt || o.time)) || '');
    return Number.isFinite(t) ? t : 0;
  }

  /** 伺服器回來的一列 → {key, kind, id, data, deleted, t, sat}；格式不對回傳 null（略過，不讓壞資料卡住同步）。 */
  function normRow(raw) {
    if (!isObj(raw) || KINDS.indexOf(raw.kind) < 0 || typeof raw.id !== 'string' || !raw.id) return null;
    const t = Number(raw.client_updated_at);
    if (!Number.isFinite(t)) return null;
    const deleted = !!raw.deleted;
    const d = raw.data;
    if (!deleted) {
      if (['order', 'event', 'product', 'set'].indexOf(raw.kind) >= 0 && (!isObj(d) || d.id !== raw.id)) return null;
      if ((raw.kind === 'settings' || raw.kind === 'archive') && !isObj(d)) return null;
      if (raw.kind === 'meta' && raw.id === 'migrations' && !Array.isArray(d)) return null;
      if (raw.kind === 'stock' && !(Number.isInteger(Number(d)) && Number(d) >= 0 && d !== null && d !== '')) return null;
    }
    return { key: keyOf(raw.kind, raw.id), kind: raw.kind, id: raw.id, data: deleted ? null : d, deleted: deleted, t: t, sat: String(raw.server_updated_at || '') };
  }

  /**
   * 開啟 App 時要不要顯示密碼鎖（v7.1）。s = {session, unlocked, online}
   *   有登入憑證                → 'open'（離線、token 換不了都一樣，之後再同步）
   *   沒憑證、從沒解鎖過        → 'lock'（離線時鎖畫面上有「先離線使用」）
   *   沒憑證、解鎖過（憑證失效）→ 有網路才 'lock'；離線一律 'open'
   */
  function gate(s) {
    s = s || {};
    if (s.session) return 'open';
    if (!s.unlocked) return 'lock';
    return s.online ? 'lock' : 'open';
  }

  function fail(kind, message, status) {
    const e = new Error(message);
    e.kind = kind;       // 'network' | 'http' | 'signedout' | 'apply' | 'cancelled'
    e.status = status || 0;
    return e;
  }

  /* ---------- 同步器 ---------- */

  /**
   * @param opts {
   *   config {url, key},        Supabase 網址＋publishable key（缺就整個停用）
   *   fetch, storage, now,      可注入（測試）；預設用全域的 fetch／localStorage／Date.now
   *   setTimer, clearTimer,     節流／重試用的計時器（測試可換成不會跑的假物件，再手動呼叫 syncNow）
   *   getData(),                目前的完整資料（S.data）
   *   applyData(data, info),    把合併後的資料存檔並重畫（要走 Store.save(data, 'cloud-pull')）
   *   saveData(),               一般的存檔（只在補訂單 id 時用）
   *   validate(obj),            StallData.validate（和匯入備份同一條驗證／遷移路徑）
   *   snapshot(data, label),    Store.snapshotNow → Promise
   *   store,                    有 addSyncHook 的儲存庫
   *   onChange(status), onMerge(info), uid()
   * }
   */
  function create(opts) {
    opts = opts || {};
    const config = opts.config || {};
    const base = String(config.url || '').replace(/\/+$/, '');
    const apikey = String(config.key || '');
    const enabled = !!base && !!apikey;
    const fetchFn = opts.fetch || (typeof fetch === 'function' ? function (u, o) { return fetch(u, o); } : null);
    const storage = opts.storage || null;
    const now = opts.now || Date.now;
    const setTimer = opts.setTimer || setTimeout;
    const clearTimer = opts.clearTimer || clearTimeout;
    const snapshotGap = opts.snapshotGap === undefined ? SNAPSHOT_GAP : opts.snapshotGap;
    const uid = opts.uid || function () { return now().toString(36) + Math.random().toString(36).slice(2, 9); };
    const online = opts.online || function () { return !(typeof navigator !== 'undefined' && navigator && navigator.onLine === false); };

    let auth = readAuth();
    let st = readState();
    if (enabled && auth && !isUnlocked()) markUnlocked();   // v7 就登入過的裝置：直接算解鎖過
    let epoch = 0;                // 登出／重新登入時 +1，進行到一半的同步就會放棄
    let running = null;
    let again = false;
    let wantFull = true;          // 這次開啟 App 的第一次下載抓全部（順便檢查雲端有沒有漏）
    let lastError = '';
    let fails = 0;
    let applyError = '';
    let diffTimer = null;
    let pushTimer = null;
    let retryTimer = null;
    let poll = null;
    let lastPullSnap = 0;
    let refreshing = null;
    let lastMerge = null;
    let unhook = null;

    /* ----- 本機狀態 ----- */

    function readJson(key) {
      try {
        const raw = storage ? storage.getItem(key) : null;
        return raw ? JSON.parse(raw) : null;
      } catch (err) {
        return null;
      }
    }

    function writeJson(key, value) {
      try {
        if (storage) storage.setItem(key, JSON.stringify(value));
        return true;
      } catch (err) {
        return false;
      }
    }

    function remove(key) {
      try { if (storage) storage.removeItem(key); } catch (err) { /* ignore */ }
    }

    function readAuth() {
      const a = readJson(AUTH_KEY);
      return isObj(a) && typeof a.access_token === 'string' && typeof a.refresh_token === 'string' && a.access_token && a.refresh_token ? a : null;
    }

    function isUnlocked() {
      try { return !!storage && storage.getItem(UNLOCK_KEY) === 'true'; } catch (err) { return false; }
    }

    function markUnlocked() {
      try { if (storage) storage.setItem(UNLOCK_KEY, 'true'); } catch (err) { /* 存不了就下次再問一次密碼 */ }
    }

    function isOnline() {
      try { return !!online(); } catch (err) { return true; }
    }

    /** 現在開啟 App 要不要顯示密碼鎖：'lock'｜'open'。同步沒設定時永遠 'open'。 */
    function gateNow() {
      if (!enabled) return 'open';
      return gate({ session: !!auth, unlocked: isUnlocked(), online: isOnline() });
    }

    function freshState() {
      return { v: 1, device: 'd-' + uid(), uid: '', seeded: false, cursor: '', items: {}, queue: {}, limbo: {}, bad: {}, lastSyncAt: 0 };
    }

    function readState() {
      const s = readJson(STATE_KEY);
      if (!isObj(s) || s.v !== 1 || !isObj(s.items) || !isObj(s.queue)) return freshState();
      if (!isObj(s.limbo)) s.limbo = {};
      if (!isObj(s.bad)) s.bad = {};
      if (typeof s.device !== 'string' || !s.device) s.device = 'd-' + uid();
      if (typeof s.cursor !== 'string') s.cursor = '';
      return s;
    }

    function persist() {
      writeJson(STATE_KEY, st);
    }

    function setAuth(json) {
      const sec = Number(json.expires_in) || 3600;
      auth = {
        access_token: json.access_token,
        refresh_token: json.refresh_token,
        expires_at: now() + sec * 1000,
        user_id: (json.user && json.user.id) || (auth && auth.user_id) || ''
      };
      writeJson(AUTH_KEY, auth);
    }

    function pendingCount() {
      return Object.keys(st.queue).length;
    }

    function status() {
      const signedIn = !!auth;
      const pending = signedIn ? pendingCount() : 0;
      let state = 'synced';
      if (!enabled || !signedIn) state = 'off';
      else if (running) state = 'syncing';
      else if (lastError || applyError) state = 'offline';
      else if (pending || !st.seeded) state = 'syncing';
      return {
        enabled: enabled,
        state: state,
        text: TEXT[state] + (state === 'offline' && pending ? '（' + pending + '）' : ''),
        signedIn: signedIn,
        unlocked: signedIn || isUnlocked(),
        expired: !signedIn && isUnlocked(),     // 解鎖過但登入憑證失效：下次有網路開啟時再問密碼
        pending: pending,
        lastSyncAt: signedIn ? (st.lastSyncAt || 0) : 0,
        error: signedIn ? (applyError || lastError) : ''
      };
    }

    function emit() {
      if (!opts.onChange) return;
      try { opts.onChange(status()); } catch (err) { /* 畫面更新失敗不影響同步 */ }
    }

    function check(ep) {
      if (ep !== epoch) throw fail('cancelled', '已取消');
    }

    function currentData() {
      let d = null;
      try { d = opts.getData ? opts.getData() : null; } catch (err) { d = null; }
      return usable(d) ? d : null;
    }

    /* ----- 網路 ----- */

    function http(method, path, body, headers) {
      if (!fetchFn) return Promise.reject(fail('network', '這個瀏覽器不支援 fetch'));
      return new Promise(function (resolve, reject) {
        let done = false;
        const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
        const timer = setTimeout(function () {
          if (done) return;
          done = true;
          try { if (ctrl) ctrl.abort(); } catch (err) { /* ignore */ }
          reject(fail('network', '連線逾時'));
        }, TIMEOUT);
        const h = Object.assign({ apikey: apikey }, headers || {});
        if (body !== undefined && body !== null) h['Content-Type'] = 'application/json';
        let p;
        try {
          p = Promise.resolve(fetchFn(base + path, {
            method: method, headers: h, cache: 'no-store',
            body: body === undefined || body === null ? undefined : JSON.stringify(body),
            signal: ctrl ? ctrl.signal : undefined
          }));
        } catch (err) {
          p = Promise.reject(err);
        }
        p.then(function (res) {
          return Promise.resolve(res.text()).then(function (text) {
            let json = null;
            try { json = text ? JSON.parse(text) : null; } catch (err) { json = null; }
            return { status: res.status, json: json };
          });
        }).then(function (r) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          resolve(r);
        }, function () {
          if (done) return;
          done = true;
          clearTimeout(timer);
          reject(fail('network', '沒有網路或連不上雲端'));
        });
      });
    }

    /**
     * 換新的 access token。被拒絕（400/401/403）→ 變成未登入，但本機資料、待上傳清單、「解鎖過」的記號都留著：
     * App 照常使用，下次「有網路」開啟時才會再顯示密碼鎖。網路錯誤／5xx 不算失效，憑證留著稍後再試。
     */
    function refresh() {
      if (refreshing) return refreshing;
      const used = auth ? auth.refresh_token : '';
      const ep = epoch;
      refreshing = http('POST', '/auth/v1/token?grant_type=refresh_token', { refresh_token: used }).then(function (r) {
        check(ep);
        if (r.status === 200 && r.json && r.json.access_token && r.json.refresh_token) {
          setAuth(r.json);
          return;
        }
        if (r.status === 400 || r.status === 401 || r.status === 403) {
          const stored = readAuth();              // 另一個分頁可能已經換過了
          if (stored && stored.refresh_token !== used) {
            auth = stored;
            return;
          }
          auth = null;
          remove(AUTH_KEY);
          throw fail('signedout', '登入已過期，請重新登入');
        }
        throw fail('http', '雲端暫時無法使用（' + r.status + '）', r.status);
      });
      const clear = function () { refreshing = null; };
      refreshing.then(clear, clear);
      return refreshing;
    }

    async function ensureToken(force) {
      if (!auth) throw fail('signedout', '未登入');
      if (force || !(Number(auth.expires_at) - now() > 60000)) await refresh();
      if (!auth) throw fail('signedout', '未登入');
    }

    async function authed(ep, method, path, body, headers) {
      check(ep);
      await ensureToken(false);
      check(ep);
      let r = await http(method, path, body, Object.assign({ Authorization: 'Bearer ' + auth.access_token }, headers || {}));
      check(ep);
      if (r.status === 401) {
        await ensureToken(true);
        check(ep);
        r = await http(method, path, body, Object.assign({ Authorization: 'Bearer ' + auth.access_token }, headers || {}));
        check(ep);
      }
      return r;
    }

    /* ----- 變更偵測 ----- */

    /** 比對目前資料和「已知版本」：有變的放進待上傳清單，本機消失的記成刪除。回傳變更筆數。 */
    function diffNow(given) {
      if (diffTimer) {
        clearTimer(diffTimer);
        diffTimer = null;
      }
      if (!auth || !st.seeded) return 0;
      const data = given || currentData();
      if (!data) return 0;
      const cur = itemize(data);
      const t0 = now();
      let n = 0;
      cur.forEach(function (val, key) {
        const h = hash(val);
        const it = st.items[key];
        if (it && it[0] === h) return;
        const t = Math.max(t0, it ? it[1] + 1 : 0);
        st.items[key] = [h, t];
        st.queue[key] = t;
        delete st.bad[key];
        n += 1;
      });
      Object.keys(st.items).forEach(function (key) {
        const it = st.items[key];
        if (it[0] === 0 || cur.has(key)) return;
        const t = Math.max(t0, it[1] + 1);
        st.items[key] = [0, t];
        st.queue[key] = t;
        delete st.bad[key];
        n += 1;
      });
      if (n) persist();
      return n;
    }

    function schedulePush() {
      if (pushTimer) clearTimer(pushTimer);
      pushTimer = setTimer(function () {
        pushTimer = null;
        syncNow();
      }, PUSH_DELAY);
    }

    /** Store.addSyncHook 的回呼：只排一個稍後的比對，不在存檔當下做任何重的事。 */
    function onSave(info) {
      try {
        if (!enabled || !auth || !st.seeded) return;
        if (info && info.reason === 'cloud-pull') return;
        if (diffTimer) return;
        diffTimer = setTimer(function () {
          diffTimer = null;
          try {
            if (diffNow()) {
              emit();
              schedulePush();
            }
          } catch (err) { /* 下次同步時會再比對 */ }
        }, DIFF_DELAY);
      } catch (err) { /* 同步層出錯不影響本機存檔 */ }
    }

    /** 沒有 id 或 id 重複的訂單補上固定的 id（只做一次，經過一般存檔）。 */
    function fixOrderIds() {
      const data = currentData();
      if (!data) return;
      const seen = new Set();
      let changed = false;
      data.orders.forEach(function (o) {
        if (!isObj(o)) return;
        if (typeof o.id !== 'string' || !o.id || seen.has(o.id)) {
          o.id = 'o-' + uid();
          changed = true;
        }
        seen.add(o.id);
      });
      if (changed && opts.saveData) {
        try { opts.saveData(); } catch (err) { /* ignore */ }
      }
    }

    /* ----- 下載 ----- */

    async function pullRows(ep, full) {
      const rows = [];
      const seen = new Set();
      let after = full ? '' : st.cursor;
      let op = 'gt';
      let offset = 0;
      for (let page = 0; page < 300; page++) {
        const q = 'select=kind,id,data,deleted,client_updated_at,server_updated_at' +
          (after ? '&server_updated_at=' + op + '.' + encodeURIComponent(after) : '') +
          '&order=server_updated_at.asc,kind.asc,id.asc&limit=' + PAGE + (offset ? '&offset=' + offset : '');
        const r = await authed(ep, 'GET', TABLE + '?' + q);
        if (r.status !== 200 || !Array.isArray(r.json)) throw fail('http', '雲端暫時無法使用（' + r.status + '）', r.status);
        const list = r.json;
        let fresh = 0;
        list.forEach(function (raw) {
          const mark = raw && (raw.kind + ':' + raw.id + '@' + raw.server_updated_at);
          if (seen.has(mark)) return;
          seen.add(mark);
          fresh += 1;
          rows.push(raw);
        });
        if (!list.length || !fresh) break;
        if (list.length < PAGE && list.length < 100) break;      // 一般情況：一次就抓完
        const last = String(list[list.length - 1].server_updated_at || '');
        if (!last) break;
        if (op === 'gte' && last === after) offset += list.length;  // 同一個時間點的列超過一頁
        else {
          after = last;
          op = 'gte';
          offset = 0;
        }
      }
      let max = 0;
      rows.forEach(function (raw) {
        const t = Date.parse(raw && raw.server_updated_at);
        if (Number.isFinite(t) && t > max) max = t;
      });
      return { rows: rows, cursor: max ? new Date(max - OVERLAP).toISOString() : '' };
    }

    function advance(cursor) {
      if (cursor && (!st.cursor || cursor > st.cursor)) st.cursor = cursor;
    }

    function dedupe(rawRows, withLimbo) {
      const byKey = new Map();
      if (withLimbo) Object.keys(st.limbo).forEach(function (k) { if (st.limbo[k]) byKey.set(k, st.limbo[k]); });
      rawRows.forEach(function (raw) {
        const r = normRow(raw);
        if (!r) return;
        const p = byKey.get(r.key);
        if (!p || r.t >= p.t) byKey.set(r.key, r);
      });
      return byKey;
    }

    /** 比本機已知版本新 → 套用。時間戳剛好一樣但內容不同（兩台同一毫秒改同一列）→ 以雲端存的那份為準，兩台才會一致。 */
    function isNewer(r) {
      const it = st.items[r.key];
      if (!it || r.t > it[1]) return true;
      if (r.t < it[1]) return false;
      return r.deleted ? it[0] !== 0 : it[0] !== hash(r.data);
    }

    async function safetySnapshot(label, force) {
      if (!opts.snapshot) return null;
      if (!force && snapshotGap && lastPullSnap && now() - lastPullSnap < snapshotGap) return null;
      const data = currentData();
      if (!data) return null;
      let meta = null;
      try { meta = await opts.snapshot(data, label); } catch (err) { meta = null; }
      if (!force) lastPullSnap = now();
      return meta;
    }

    function validated(data) {
      let v = null;
      try { v = opts.validate ? opts.validate(data) : { ok: true, data: data }; } catch (err) { v = { ok: false, error: (err && err.message) || '驗證失敗' }; }
      if (!v || !v.ok) throw fail('apply', '雲端資料無法套用：' + ((v && v.error) || '格式不正確'));
      return v.data;
    }

    function sameItems(a, b) {
      if (a.size !== b.size) return false;
      let same = true;
      a.forEach(function (val, key) {
        if (same && (!b.has(key) || hash(b.get(key)) !== hash(val))) same = false;
      });
      return same;
    }

    function stockEventId(id, evIds) {
      let hit = '';
      evIds.forEach(function (ev) { if (id.indexOf(ev + '|') === 0 && ev.length > hit.length) hit = ev; });
      return hit;
    }

    /** 一般下載後的套用：比本機已知版本新的才套用（刪除 → 本機移除）。 */
    async function applyRows(ep, rawRows, full) {
      const byKey = dedupe(rawRows, true);
      diffNow();
      let cand = Array.from(byKey.values()).filter(isNewer);
      if (cand.length) {
        await safetySnapshot('雲端同步前', false);
        check(ep);
        diffNow();                               // 等快照的那一瞬間使用者可能又改了東西
        cand = Array.from(byKey.values()).filter(isNewer);
      }
      // —— 以下到存檔為止全部同步執行，中間不會插進使用者的操作 ——
      Object.keys(st.limbo).forEach(function (k) { if (!cand.some(function (r) { return r.key === k; })) delete st.limbo[k]; });
      const data = currentData();
      if (cand.length && data) {
        const cur = itemize(data);
        const next = new Map(cur);
        cand.forEach(function (r) {
          if (r.deleted) next.delete(r.key);
          else if (isUnionKey(r.key)) next.set(r.key, union(cur.get(r.key), r.data));
          else next.set(r.key, r.data);
        });
        // 別台刪掉了場次，但這台還有那個場次的訂單：場次（和它的庫存）留著並重新上傳，訂單不能變成孤兒
        const refs = new Set();
        next.forEach(function (val, key) { if (key.indexOf('order:') === 0 && val) refs.add(val.eventId); });
        const revived = new Set();
        cand.forEach(function (r) {
          if (r.kind === 'event' && r.deleted && refs.has(r.id) && cur.has(r.key)) revived.add(r.id);
        });
        const keep = new Set();
        if (revived.size) {
          cand.forEach(function (r) {
            if (!r.deleted || !cur.has(r.key)) return;
            if ((r.kind === 'event' && revived.has(r.id)) || (r.kind === 'stock' && revived.has(stockEventId(r.id, revived)))) {
              next.set(r.key, cur.get(r.key));
              keep.add(r.key);
            }
          });
        }
        const built = rebuild(next, data);
        built.orphans.forEach(function (key) {
          if (cur.has(key)) throw fail('apply', '雲端資料無法套用：場次資料不完整');
        });
        fixLiveEvents(built.data, now());
        const finalData = validated(built.data);
        const changed = !sameItems(cur, itemize(finalData));
        if (changed) opts.applyData(finalData, { reason: 'cloud-pull' });
        cand.forEach(function (r) {
          if (built.orphans.has(r.key)) {
            st.limbo[r.key] = r;
            return;
          }
          delete st.limbo[r.key];
          delete st.bad[r.key];
          if (keep.has(r.key)) {
            const t = Math.max(now(), r.t + 1);
            st.items[r.key] = [hash(cur.get(r.key)), t];
            st.queue[r.key] = t;
            return;
          }
          st.items[r.key] = r.deleted ? [0, r.t] : [hash(r.data), r.t];
          delete st.queue[r.key];
        });
        diffNow(changed ? finalData : data);     // 套用後和雲端仍不同的（聯集、遷移整理）會排進上傳
      }
      if (full) reconcile(byKey);
      applyError = '';
    }

    /** 全部下載之後：本機有、雲端沒有（或雲端比較舊）的列補進待上傳清單。 */
    function reconcile(byKey) {
      Object.keys(st.items).forEach(function (key) {
        if (st.queue[key] !== undefined) return;
        const it = st.items[key];
        if (st.bad[key] === it[1]) return;
        const r = byKey.get(key);
        if (it[0] === 0) {
          if (r && !r.deleted && r.t < it[1]) st.queue[key] = it[1];
          return;
        }
        if (!r || r.t < it[1]) st.queue[key] = it[1];
      });
    }

    /** 這台裝置第一次登入：合併，不清空任何一邊。 */
    async function firstMerge(ep) {
      fixOrderIds();
      const snap = await safetySnapshot('首次雲端登入前', true);
      check(ep);
      const pulled = await pullRows(ep, true);
      check(ep);
      // —— 以下同步執行 ——
      const data = currentData();
      if (!data) throw fail('apply', '本機資料還沒準備好');
      const t0 = now();
      const cur = itemize(data);
      const curHash = new Map();
      cur.forEach(function (val, key) { curHash.set(key, hash(val)); });
      const cloud = dedupe(pulled.rows, false);
      const next = new Map(cur);
      // 訂單：聯集；兩邊都有 → 時間新的贏，一樣新 → 留本機
      cloud.forEach(function (r) {
        if (r.kind !== 'order') return;
        const has = cur.has(r.key);
        if (r.deleted) {
          if (has && orderStamp(cur.get(r.key)) <= r.t) next.delete(r.key);
          return;
        }
        if (!has) next.set(r.key, r.data);
        else if (hash(r.data) !== curHash.get(r.key) && orderStamp(r.data) > orderStamp(cur.get(r.key))) next.set(r.key, r.data);
      });
      const refs = new Set();
      next.forEach(function (val, key) { if (key.indexOf('order:') === 0 && val) refs.add(val.eventId); });
      const goneEvents = new Set();
      cloud.forEach(function (r) { if (r.kind === 'event' && r.deleted) goneEvents.add(r.id); });
      // 其他：雲端有就以雲端為準（第一台登入的裝置決定雲端的內容）；migrations／archive 取聯集
      cloud.forEach(function (r) {
        if (r.kind === 'order') return;
        if (r.deleted) {
          if (!cur.has(r.key)) return;
          if (r.kind === 'event' && refs.has(r.id)) return;                               // 還有訂單用到的場次不刪
          if (r.kind === 'stock' && refs.has(stockEventId(r.id, goneEvents))) return;
          next.delete(r.key);
          return;
        }
        next.set(r.key, isUnionKey(r.key) ? union(cur.get(r.key), r.data) : r.data);
      });
      // 雲端已經有進行中的場次：本機自己那個（雲端沒有的）進行中場次，沒訂單就拿掉，有訂單就標成已結束
      let cloudLive = '';
      cloud.forEach(function (r) { if (r.kind === 'event' && !r.deleted && r.data && !r.data.endedAt && next.has(r.key)) cloudLive = cloudLive || r.id; });
      const ended = [];
      let dropped = 0;
      if (cloudLive) {
        Array.from(next.keys()).forEach(function (key) {
          if (key.indexOf('event:') !== 0 || cloud.has(key)) return;
          const ev = next.get(key);
          if (!ev || ev.endedAt) return;
          if (refs.has(ev.id)) {
            next.set(key, Object.assign({}, ev, { endedAt: new Date(t0).toISOString() }));
            ended.push(ev.name || ev.id);
            return;
          }
          next.delete(key);
          dropped += 1;
          Array.from(next.keys()).forEach(function (k) {
            if (k.indexOf('stock:' + ev.id + '|') === 0 && !cloud.has(k)) next.delete(k);
          });
        });
      }
      const built = rebuild(next, data);
      built.orphans.forEach(function (key) {
        if (cur.has(key)) throw fail('apply', '雲端資料無法套用：場次資料不完整');
      });
      fixLiveEvents(built.data, t0, cloudLive);
      const finalData = validated(built.data);
      const fin = itemize(finalData);
      const changed = !sameItems(cur, fin);
      if (changed) opts.applyData(finalData, { reason: 'cloud-pull', first: true });
      const items = {};
      const queue = {};
      const limbo = {};
      let up = 0;
      let down = 0;
      fin.forEach(function (val, key) {
        const h = hash(val);
        const r = cloud.get(key);
        if (r && !r.deleted && hash(r.data) === h) items[key] = [h, r.t];
        else {
          const t = Math.max(t0, r ? r.t + 1 : 0);
          items[key] = [h, t];
          queue[key] = t;
          up += 1;
        }
        if (r && !r.deleted && curHash.get(key) !== h) down += 1;
      });
      cloud.forEach(function (r) {
        if (fin.has(r.key)) return;
        if (r.deleted) {
          items[r.key] = [0, r.t];
          if (cur.has(r.key)) down += 1;
        } else if (built.orphans.has(r.key)) limbo[r.key] = r;
      });
      st.items = items;
      st.queue = queue;
      st.limbo = limbo;
      st.bad = {};
      st.cursor = pulled.cursor || '';
      st.seeded = true;
      st.uid = auth ? auth.user_id : '';
      persist();
      lastMerge = { up: up, down: down, snapshot: !!snap, ended: ended, dropped: dropped };
      const text = '已合併：上傳 ' + up + ' 筆、下載 ' + down + ' 筆，' + (snap ? '登入前已留快照' : '這台裝置無法留快照（備份儲存不能用）');
      lastMerge.text = text;
      if (opts.onMerge) {
        try { opts.onMerge(lastMerge); } catch (err) { /* ignore */ }
      }
    }

    /* ----- 上傳 ----- */

    async function send(ep, rows) {
      const r = await authed(ep, 'POST', TABLE + '?on_conflict=owner_id,kind,id', rows.map(function (x) { return x.row; }),
        { Prefer: 'resolution=merge-duplicates,return=minimal' });
      if (r.status >= 200 && r.status < 300) {
        rows.forEach(function (x) { if (st.queue[x.key] === x.t) delete st.queue[x.key]; });
        persist();
        return;
      }
      if ([400, 409, 413, 422].indexOf(r.status) >= 0) {
        if (rows.length > 1) {                  // 找出是哪一列有問題，別讓它卡住其他列
          for (let i = 0; i < rows.length; i++) await send(ep, [rows[i]]);
          return;
        }
        const x = rows[0];
        if (st.queue[x.key] === x.t) {
          delete st.queue[x.key];
          st.bad[x.key] = x.t;
          persist();
        }
        return;
      }
      throw fail('http', '雲端暫時無法使用（' + r.status + '）', r.status);
    }

    async function push(ep) {
      let sent = 0;
      for (let round = 0; round < 50; round++) {
        diffNow();
        const keys = Object.keys(st.queue);
        if (!keys.length) break;
        const data = currentData();
        if (!data) break;
        const cur = itemize(data);
        keys.sort(function (a, b) {
          return (PUSH_ORDER[splitKey(a).kind] || 0) - (PUSH_ORDER[splitKey(b).kind] || 0) || (st.queue[a] - st.queue[b]);
        });
        const rows = [];
        keys.slice(0, BATCH).forEach(function (key) {
          const it = st.items[key];
          const k = splitKey(key);
          if (!it || (it[0] !== 0 && !cur.has(key))) {
            delete st.queue[key];
            return;
          }
          const del = it[0] === 0;
          rows.push({
            key: key, t: st.queue[key],
            row: { kind: k.kind, id: k.id, data: del ? {} : cur.get(key), deleted: del, client_updated_at: st.queue[key], device_id: st.device }
          });
        });
        if (!rows.length) continue;
        await send(ep, rows);
        sent += rows.length;
      }
      return sent;
    }

    /* ----- 同步一輪 ----- */

    async function cycle(ep, full) {
      diffNow();                    // 先把本機的變更記進佇列（時間戳＝現在），再碰網路
      emit();
      await ensureToken(false);
      check(ep);
      let held = null;              // 雲端資料套用失敗：本機的變更照樣上傳，最後再回報錯誤
      if (!st.seeded || (st.uid && auth && st.uid !== auth.user_id)) {
        if (st.seeded) st = freshState();
        await firstMerge(ep);
      } else {
        const pulled = await pullRows(ep, full);
        try {
          await applyRows(ep, pulled.rows, full);
          advance(pulled.cursor);
        } catch (err) {
          if (!err || err.kind !== 'apply') throw err;
          held = err;
        }
      }
      emit();
      const sent = await push(ep);
      if (sent && !held) {
        const echo = await pullRows(ep, false);
        await applyRows(ep, echo.rows, false);
        advance(echo.cursor);
      }
      if (held) throw held;
      st.lastSyncAt = now();
      persist();
    }

    function scheduleRetry() {
      if (retryTimer) clearTimer(retryTimer);
      const wait = Math.min(60000, 2000 * Math.pow(2, Math.min(fails, 6)));
      retryTimer = setTimer(function () {
        retryTimer = null;
        syncNow();
      }, wait);
    }

    /**
     * 馬上同步一輪（下載 → 合併 → 上傳）。同時只跑一輪；跑到一半又被叫到會在結束後再跑一輪。
     * 永遠不會 reject。回傳 true＝這輪成功。
     */
    function syncNow(o) {
      if (!enabled || !auth) {
        emit();
        return Promise.resolve(false);
      }
      if (o && o.full) wantFull = true;
      if (running) {
        again = true;
        return running;
      }
      if (pushTimer) { clearTimer(pushTimer); pushTimer = null; }
      if (retryTimer) { clearTimer(retryTimer); retryTimer = null; }
      const ep = epoch;
      running = (async function () {
        let ok = false;
        for (let i = 0; i < 5; i++) {
          again = false;
          const full = wantFull;
          try {
            await cycle(ep, full);
            if (full) wantFull = false;
            ok = true;
            lastError = '';
            fails = 0;
          } catch (err) {
            ok = false;
            if (ep !== epoch || (err && err.kind === 'cancelled')) break;
            if (err && err.kind === 'signedout') {
              lastError = '';
              break;
            }
            if (err && err.kind === 'apply') applyError = err.message;
            lastError = (err && err.message) || '同步失敗';
            fails += 1;
            scheduleRetry();
            break;
          }
          if (!again) break;
        }
        if (again && ok) schedulePush();
        return ok;
      })();
      const mine = running;
      emit();
      const finish = function () {
        if (running === mine) running = null;
        emit();
      };
      mine.then(finish, finish);
      return mine.then(function (ok) { return ok; }, function () { return false; });
    }

    /* ----- 登入／登出 ----- */

    /**
     * v7.1：只輸入密碼。帳號固定用設定檔的 ownerEmail（不顯示在畫面上，訊息裡也不會出現）。
     * o.onAuth()：密碼確認成功的那一刻呼叫（密碼鎖立刻打開，合併在背景繼續跑）。
     * @returns {ok:true, merge, synced} 或 {ok:false, code:'credentials'|'network'|'rate'|'server', error:'中文訊息'}
     */
    async function signIn(password, o) {
      if (!enabled) return { ok: false, code: 'server', error: '這個版本沒有設定雲端同步' };
      const email = String(config.ownerEmail || '').trim();
      if (!email) return { ok: false, code: 'server', error: '登入失敗，請稍後再試' };
      if (!password) return { ok: false, code: 'credentials', error: '請輸入密碼' };
      let r;
      try {
        r = await http('POST', '/auth/v1/token?grant_type=password', { email: email, password: String(password) });
      } catch (err) {
        return { ok: false, code: 'network', error: '沒有網路' };
      }
      if (r.status !== 200 || !r.json || !r.json.access_token || !r.json.refresh_token) {
        if (r.status === 429) return { ok: false, code: 'rate', error: '登入失敗，請稍後再試' };
        if (r.status === 400 || r.status === 401 || r.status === 403 || r.status === 422) return { ok: false, code: 'credentials', error: '密碼錯誤' };
        return { ok: false, code: 'server', error: '登入失敗，請稍後再試' };
      }
      epoch += 1;
      const wait = running;
      if (wait) await wait.then(function () {}, function () {});
      setAuth(r.json);
      const userId = auth.user_id;
      if (!st.seeded || st.uid !== userId) {
        const device = st.device;
        st = freshState();
        st.device = device || st.device;
      }
      st.uid = userId;
      persist();
      markUnlocked();
      lastError = '';
      applyError = '';
      lastMerge = null;
      wantFull = true;
      if (o && typeof o.onAuth === 'function') {
        try { o.onAuth(); } catch (err) { /* 畫面出錯不影響登入 */ }
      }
      const ok = await syncNow();
      return { ok: true, merge: lastMerge, synced: ok, error: ok ? '' : (applyError || lastError) };
    }

    /** 登出：本機資料完全不動，只清掉登入憑證、同步狀態和「解鎖過」的記號（下次開啟會顯示密碼鎖；下次登入會再合併一次）。 */
    async function signOut() {
      const a = auth;
      epoch += 1;
      auth = null;
      remove(AUTH_KEY);
      remove(STATE_KEY);
      remove(UNLOCK_KEY);
      st = freshState();
      lastError = '';
      applyError = '';
      fails = 0;
      lastMerge = null;
      [diffTimer, pushTimer, retryTimer].forEach(function (t) { if (t) clearTimer(t); });
      diffTimer = pushTimer = retryTimer = null;
      emit();
      if (a && enabled) {
        try {
          await http('POST', '/auth/v1/logout', null, { Authorization: 'Bearer ' + a.access_token });
        } catch (err) { /* 登出請求失敗沒關係，本機已經登出 */ }
      }
      emit();
    }

    /* ----- 啟動 ----- */

    if (enabled && opts.store && typeof opts.store.addSyncHook === 'function') {
      try { unhook = opts.store.addSyncHook(onSave); } catch (err) { unhook = null; }
    }

    /** 開始自動同步：開啟時、恢復連線、回到前景、前景中每 30 秒。env = {window, document}（瀏覽器）。 */
    function start(env) {
      if (!enabled) return;
      env = env || {};
      const win = env.window || null;
      const doc = env.document || null;
      const visible = function () { return !doc || doc.visibilityState !== 'hidden'; };
      try {
        if (win && win.addEventListener) {
          win.addEventListener('online', function () { syncNow(); });
          win.addEventListener('offline', function () { emit(); });
        }
        if (doc && doc.addEventListener) {
          doc.addEventListener('visibilitychange', function () { if (visible()) syncNow(); });
        }
        if (!poll && win && typeof win.setInterval === 'function') {
          poll = win.setInterval(function () { if (auth && visible()) syncNow(); }, POLL);
        }
      } catch (err) { /* 沒有事件也沒關係，還有手動「立即同步」 */ }
      if (auth) {
        fixOrderIds();
        syncNow({ full: true });
      } else emit();
    }

    return {
      enabled: enabled,
      start: start,
      signIn: signIn,
      signOut: signOut,
      syncNow: syncNow,
      status: status,
      isSignedIn: function () { return !!auth; },
      gate: gateNow,
      isUnlocked: isUnlocked,
      isOnline: isOnline,
      pendingCount: pendingCount,
      lastMerge: function () { return lastMerge; },
      /** 測試用：目前的同步狀態（複本）。 */
      debugState: function () { return JSON.parse(JSON.stringify(st)); },
      dispose: function () { if (unhook) unhook(); if (poll && typeof clearInterval === 'function') clearInterval(poll); }
    };
  }

  const api = {
    AUTH_KEY: AUTH_KEY, STATE_KEY: STATE_KEY, UNLOCK_KEY: UNLOCK_KEY, TEXT: TEXT, BATCH: BATCH, gate: gate,
    canonical: canonical, hash: hash, itemize: itemize, rebuild: rebuild, fixLiveEvents: fixLiveEvents, union: union,
    normRow: normRow, orderStamp: orderStamp, create: create
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.StallSync = api;
})(typeof window !== 'undefined' ? window : null);
