/*
 * storage.js — 唯一的存檔／讀檔模組（v6 資料安全）
 * 瀏覽器：window.StallStorage；Node：module.exports（測試用記憶體假物件）
 *
 * 三層保護：
 *   1. localStorage（主要，key 不變：stall-tracker-data-v2）——同步寫入，和 v5 完全相容。
 *   2. IndexedDB「current」——每次存檔同時寫一份鏡像；localStorage 被清掉或損毀時從這裡還原。
 *   3. IndexedDB 快照——最近 20 筆＋最近 48 小時每小時 1 筆＋還原／匯入前的安全快照 10 筆。
 * IndexedDB 不能用（某些隱私模式）時自動退回只用 localStorage，不會報錯。
 *
 * 這個模組不認得資料內容：驗證／遷移由呼叫端傳入 validate(obj) → {ok, data, error}。
 * 雲端同步的擴充點（目前沒有任何網路同步，也沒有任何網路請求）：
 *   store.addSyncHook(fn)：每次 save() 之後同步呼叫 fn({json, savedAt, reason, localOk})，回傳取消註冊的函式。
 *   - json 是剛存檔的完整資料字串；hook 丟錯不影響本機存檔；hook 內要自己做非同步／節流／重試。
 *   - 從雲端收到較新的資料時：先用 parseBackup(json, validate) 驗證，再走和「匯入備份」相同的流程
 *     （snapshotNow 留安全快照 → save），不要直接寫 localStorage。接法見 README「雲端同步（預留）」。
 */
(function (root) {
  'use strict';

  const DB_NAME = 'stall-tracker-db';
  const DB_VERSION = 1;
  const KEEP_RECENT = 20;
  const KEEP_HOURS = 48;
  const KEEP_SAFETY = 10;
  const HOUR = 3600000;
  const SNAPSHOT_DELAY = 4000;      // 連續變更合併成一筆快照
  const OPEN_TIMEOUT = 2500;        // IndexedDB 開不起來就放棄，只用 localStorage

  /* ---------- 純函式 ---------- */

  /** 快照摘要：訂單數（不含只領無料）、營收、場次數。 */
  function summarize(data) {
    const orders = (data && Array.isArray(data.orders)) ? data.orders : [];
    let count = 0;
    let revenue = 0;
    orders.forEach(function (o) {
      if (!o || o.freebieOnly) return;
      count += 1;
      revenue += Number(o.total) || 0;
    });
    return { orders: count, revenue: revenue, records: orders.length, events: (data && Array.isArray(data.events)) ? data.events.length : 0 };
  }

  /** 自動快照（一般變更）以外的都是安全快照：還原前、匯入前、重設前… */
  function isSafety(meta) {
    return !!meta && meta.kind === 'safety';
  }

  /**
   * 快照保留規則。回傳「要刪除」的快照 id。
   * 保留：最新 20 筆；最近 48 小時內每個整點小時的最後一筆；安全快照最新 10 筆。
   * @param metas [{id, time, kind}]
   */
  function pruneIds(metas, now, opts) {
    opts = opts || {};
    const recent = opts.recent === undefined ? KEEP_RECENT : opts.recent;
    const hours = opts.hours === undefined ? KEEP_HOURS : opts.hours;
    const safety = opts.safety === undefined ? KEEP_SAFETY : opts.safety;
    const list = (metas || []).slice().sort(function (a, b) { return b.time - a.time || b.id - a.id; });
    const keep = new Set();
    list.slice(0, recent).forEach(function (m) { keep.add(m.id); });
    const seen = new Set();
    list.forEach(function (m) {
      if (now - m.time >= hours * HOUR) return;
      const bucket = Math.floor(m.time / HOUR);
      if (seen.has(bucket)) return;
      seen.add(bucket);
      keep.add(m.id);
    });
    list.filter(isSafety).slice(0, safety).forEach(function (m) { keep.add(m.id); });
    return list.filter(function (m) { return !keep.has(m.id); }).map(function (m) { return m.id; });
  }

  function pad(n) {
    return String(n).padStart(2, '0');
  }

  /** 備份檔名（含日期時間）：擺攤記帳備份-20261213-1530.json */
  function backupFileName(date) {
    const d = date instanceof Date ? date : new Date(date || Date.now());
    return '擺攤記帳備份-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.json';
  }

  /** 備份檔內容：就是完整資料本身（和 v5 的備份格式相同，舊版也能還原）。 */
  function backupText(data) {
    return JSON.stringify(data, null, 2);
  }

  /**
   * 解析備份檔文字並驗證（驗證函式會順便套用遷移）。
   * 也接受外面包一層 {data: {...}} 的格式。
   * @returns {ok:true, data} 或 {ok:false, error}
   */
  function parseBackup(text, validate) {
    let parsed;
    try {
      parsed = JSON.parse(String(text == null ? '' : text).replace(/^﻿/, ''));
    } catch (err) {
      return { ok: false, error: '這不是有效的 JSON 檔' };
    }
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed) && parsed.version === undefined &&
      parsed.data && typeof parsed.data === 'object') parsed = parsed.data;
    const checked = validate(parsed);
    if (!checked || !checked.ok) return { ok: false, error: (checked && checked.error) || '格式不正確' };
    return { ok: true, data: checked.data };
  }

  /** 把 JSON 字串解析並驗證；失敗回傳 null。 */
  function readJson(json, validate) {
    if (typeof json !== 'string' || !json) return null;
    let parsed;
    try {
      parsed = JSON.parse(json);
    } catch (err) {
      return null;
    }
    if (!parsed) return null;
    const checked = validate(parsed);
    return checked && checked.ok ? checked.data : null;
  }

  function fmtBytes(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
    return (n / 1073741824).toFixed(1) + ' GB';
  }

  /* ---------- 後端：記憶體（測試用）與 IndexedDB ---------- */

  /**
   * 後端介面（全部回傳 Promise）：
   *   getCurrent() → {json, savedAt, lsFailed} | null
   *   putCurrent(rec)
   *   listSnaps() → [meta]（不含資料本體）
   *   getSnap(id) → json 字串 | null
   *   putSnap(meta, json)
   *   delSnaps(ids)
   */
  function memoryBackend() {
    const state = { current: null, metas: new Map(), bodies: new Map() };
    const ok = function (v) { return Promise.resolve(v); };
    return {
      state: state,
      getCurrent: function () { return ok(state.current ? Object.assign({}, state.current) : null); },
      putCurrent: function (rec) { state.current = Object.assign({}, rec); return ok(); },
      listSnaps: function () { return ok(Array.from(state.metas.values()).map(function (m) { return Object.assign({}, m); })); },
      getSnap: function (id) { return ok(state.bodies.has(id) ? state.bodies.get(id) : null); },
      putSnap: function (meta, json) { state.metas.set(meta.id, Object.assign({}, meta)); state.bodies.set(meta.id, json); return ok(); },
      delSnaps: function (ids) { ids.forEach(function (id) { state.metas.delete(id); state.bodies.delete(id); }); return ok(); }
    };
  }

  /** 開啟 IndexedDB；不能用、被擋、逾時都回傳 null（不丟錯）。 */
  function openIdb(idb, timeout) {
    return new Promise(function (resolve) {
      let done = false;
      function finish(v) { if (!done) { done = true; resolve(v); } }
      if (!idb) return finish(null);
      const timer = setTimeout(function () { finish(null); }, timeout === undefined ? OPEN_TIMEOUT : timeout);
      let req;
      try {
        req = idb.open(DB_NAME, DB_VERSION);
      } catch (err) {
        clearTimeout(timer);
        return finish(null);
      }
      req.onupgradeneeded = function () {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        if (!db.objectStoreNames.contains('snapmeta')) db.createObjectStore('snapmeta', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('snapdata')) db.createObjectStore('snapdata');
      };
      req.onsuccess = function () {
        clearTimeout(timer);
        const db = req.result;
        if (done) {                    // 已經逾時放棄了：這次就不用它，避免兩邊狀態不一致
          try { db.close(); } catch (err) { /* ignore */ }
          return;
        }
        db.onversionchange = function () { try { db.close(); } catch (err) { /* ignore */ } };
        finish(idbBackend(db));
      };
      req.onerror = function () { clearTimeout(timer); finish(null); };
      req.onblocked = function () { clearTimeout(timer); finish(null); };
    });
  }

  function idbBackend(db) {
    function run(stores, mode, fn) {
      return new Promise(function (resolve, reject) {
        let result;
        let tx;
        try {
          tx = db.transaction(stores, mode);
        } catch (err) {
          reject(err);
          return;
        }
        tx.oncomplete = function () { resolve(result); };
        tx.onerror = function () { reject(tx.error || new Error('IndexedDB 錯誤')); };
        tx.onabort = function () { reject(tx.error || new Error('IndexedDB 中止')); };
        fn(tx, function (v) { result = v; });
      });
    }
    return {
      getCurrent: function () {
        return run(['kv'], 'readonly', function (tx, set) {
          const r = tx.objectStore('kv').get('current');
          r.onsuccess = function () { set(r.result || null); };
        });
      },
      putCurrent: function (rec) {
        return run(['kv'], 'readwrite', function (tx) { tx.objectStore('kv').put(rec, 'current'); });
      },
      listSnaps: function () {
        return run(['snapmeta'], 'readonly', function (tx, set) {
          const r = tx.objectStore('snapmeta').getAll();
          r.onsuccess = function () { set(r.result || []); };
        });
      },
      getSnap: function (id) {
        return run(['snapdata'], 'readonly', function (tx, set) {
          const r = tx.objectStore('snapdata').get(id);
          r.onsuccess = function () { set(r.result === undefined ? null : r.result); };
        });
      },
      putSnap: function (meta, json) {
        return run(['snapmeta', 'snapdata'], 'readwrite', function (tx) {
          tx.objectStore('snapmeta').put(meta);
          tx.objectStore('snapdata').put(json, meta.id);
        });
      },
      delSnaps: function (ids) {
        if (!ids.length) return Promise.resolve();
        return run(['snapmeta', 'snapdata'], 'readwrite', function (tx) {
          ids.forEach(function (id) {
            tx.objectStore('snapmeta').delete(id);
            tx.objectStore('snapdata').delete(id);
          });
        });
      }
    };
  }

  /* ---------- 儲存庫 ---------- */

  /**
   * @param opts {
   *   key,                 localStorage key
   *   local,               {getItem, setItem}（localStorage 或假物件）
   *   openBackend,         () → Promise<後端 | null>（IndexedDB；null 代表不能用）
   *   validate,            (obj) → {ok, data, error}
   *   now,                 () → 毫秒（測試可注入）
   *   delay,               快照節流毫秒（預設 4000）
   *   setTimer/clearTimer  測試可注入
   * }
   */
  function create(opts) {
    const key = opts.key;
    const local = opts.local || null;
    const validate = opts.validate;
    const now = opts.now || Date.now;
    const delay = opts.delay === undefined ? SNAPSHOT_DELAY : opts.delay;
    const setTimer = opts.setTimer || setTimeout;
    const clearTimer = opts.clearTimer || clearTimeout;
    const hooks = [];

    let backend = null;            // null：IndexedDB 不能用
    let opened = false;
    let lastId = 0;
    let lastSnapJson = null;       // 最近一筆快照的內容（相同就不重複存）
    let pending = null;            // 等待寫成快照的 {json, reason}
    let timer = null;
    let queue = Promise.resolve(); // IndexedDB 寫入依序執行
    const state = { idb: false, lastSavedAt: 0, lastError: '', localOk: true };

    function enqueue(fn) {
      const next = queue.then(fn).catch(function (err) {
        state.lastError = (err && err.message) || String(err);
      });
      queue = next;
      return next;
    }

    function readLocal() {
      try {
        return local ? local.getItem(key) : null;
      } catch (err) {
        return null;
      }
    }

    function writeLocal(json) {
      try {
        if (!local) return false;
        local.setItem(key, json);
        return true;
      } catch (err) {
        return false;
      }
    }

    function nextId() {
      lastId = Math.max(now(), lastId + 1);
      return lastId;
    }

    async function writeSnapshot(json, reason, kind) {
      if (!backend) return null;
      const time = now();
      let parsed = null;
      try { parsed = JSON.parse(json); } catch (err) { /* 摘要留空 */ }
      const s = summarize(parsed);
      const meta = { id: nextId(), time: time, reason: reason || '自動', kind: kind || 'auto', orders: s.orders, revenue: s.revenue, records: s.records, events: s.events, bytes: json.length };
      await backend.putSnap(meta, json);
      lastSnapJson = json;
      const metas = await backend.listSnaps();
      const drop = pruneIds(metas, time);
      if (drop.length) await backend.delSnaps(drop);
      return meta;
    }

    function flush() {
      if (timer) {
        clearTimer(timer);
        timer = null;
      }
      const job = pending;
      pending = null;
      if (!job || !backend) return queue;
      return enqueue(function () {
        if (job.json === lastSnapJson) return null;
        return writeSnapshot(job.json, job.reason, 'auto');
      });
    }

    function schedule(json, reason) {
      if (!backend) return;
      pending = { json: json, reason: reason || '自動' };
      if (timer) clearTimer(timer);
      timer = setTimer(function () { timer = null; flush(); }, delay);
    }

    /**
     * 讀檔。
     * @returns {data, source:'local'|'idb'|'snapshot'|'none', restored:boolean, idb:boolean}
     *  - data 為 null 代表完全沒有資料（呼叫端建立預設資料後呼叫 save）。
     *  - restored：localStorage 是空的／損毀，資料是從 IndexedDB 還原並已寫回 localStorage。
     */
    async function load() {
      const raw = readLocal();
      let data = readJson(raw, validate);
      let source = data ? 'local' : 'none';
      let restored = false;

      if (raw && !data) {
        // 無法辨識的資料：另存一份，之後不管怎麼覆蓋都還找得回來
        try { local.setItem(key + '-broken-' + now(), raw); } catch (err) { /* 空間不足就算了 */ }
      }

      if (!opened) {
        opened = true;
        try {
          backend = opts.openBackend ? await opts.openBackend() : null;
        } catch (err) {
          backend = null;
        }
        state.idb = !!backend;
      }

      if (backend) {
        try {
          const metas = await backend.listSnaps();
          metas.forEach(function (m) { if (m.id > lastId) lastId = m.id; });
          const cur = await backend.getCurrent();
          const curData = cur ? readJson(cur.json, validate) : null;
          if (data) {
            if (cur && cur.lsFailed && curData && cur.json !== raw) {
              // 上次 localStorage 寫入失敗（空間不足），IndexedDB 那份比較新
              data = curData;
              source = 'idb';
              restored = true;
              writeLocal(cur.json);
            } else if (!cur || cur.json !== raw) {
              // 舊使用者升級，或上次 IndexedDB 還沒寫完就關掉：以 localStorage 為準補寫
              await backend.putCurrent({ json: raw, savedAt: now(), lsFailed: false });
            }
          } else if (curData) {
            data = curData;
            source = 'idb';
            restored = true;
            if (writeLocal(cur.json) && cur.lsFailed) await backend.putCurrent({ json: cur.json, savedAt: cur.savedAt || now(), lsFailed: false });
          } else {
            // current 也沒有／壞了：從最新的快照往回找第一筆讀得出來的
            const sorted = metas.slice().sort(function (a, b) { return b.time - a.time || b.id - a.id; });
            for (let i = 0; i < sorted.length && !data; i++) {
              const json = await backend.getSnap(sorted[i].id);
              const d = readJson(json, validate);
              if (d) {
                data = d;
                source = 'snapshot';
                restored = true;
                writeLocal(json);
                await backend.putCurrent({ json: json, savedAt: now(), lsFailed: false });
              }
            }
          }
          if (data) {
            // 開啟時的狀態留一筆快照（和最新快照相同就略過）
            const latest = metas.slice().sort(function (a, b) { return b.time - a.time || b.id - a.id; })[0];
            const json = source === 'local' ? raw : readLocal() || JSON.stringify(data);
            lastSnapJson = latest ? await backend.getSnap(latest.id) : null;
            if (json !== lastSnapJson) await writeSnapshot(json, restored ? '還原後' : '開啟時', 'auto');
          }
        } catch (err) {
          state.lastError = (err && err.message) || String(err);
        }
      }
      return { data: data, source: source, restored: restored, idb: !!backend };
    }

    /**
     * 存檔：localStorage 同步寫入；IndexedDB 鏡像馬上寫、快照節流合併。
     * @returns {ok: localStorage 是否寫入成功, done: IndexedDB 寫完的 Promise}
     */
    function save(data, reason) {
      const json = JSON.stringify(data);
      const ok = writeLocal(json);
      const savedAt = now();
      state.localOk = ok;
      state.lastSavedAt = savedAt;
      let done = Promise.resolve();
      if (backend) {
        done = enqueue(function () { return backend.putCurrent({ json: json, savedAt: savedAt, lsFailed: !ok }); });
        schedule(json, reason);
      }
      hooks.forEach(function (fn) {
        try { fn({ json: json, savedAt: savedAt, reason: reason || '', localOk: ok }); } catch (err) { /* 同步層出錯不影響本機存檔 */ }
      });
      return { ok: ok, done: done, mirrored: !!backend };
    }

    /** 立刻存一筆安全快照（還原前、匯入前…）。IndexedDB 不能用時回傳 null。 */
    function snapshotNow(data, reason) {
      if (!backend) return Promise.resolve(null);
      const json = JSON.stringify(data);
      let meta = null;
      return flush().then(function () {
        return enqueue(function () {
          return writeSnapshot(json, reason, 'safety').then(function (m) { meta = m; });
        });
      }).then(function () { return meta; });
    }

    /** 快照清單（新到舊，不含資料本體）。 */
    function listSnapshots() {
      if (!backend) return Promise.resolve([]);
      return queue.then(function () { return backend.listSnaps(); }).then(function (metas) {
        return metas.sort(function (a, b) { return b.time - a.time || b.id - a.id; });
      }).catch(function () { return []; });
    }

    /** 讀出一筆快照並驗證。@returns {ok, data, json} 或 {ok:false, error} */
    function readSnapshot(id) {
      if (!backend) return Promise.resolve({ ok: false, error: '備份儲存無法使用' });
      return queue.then(function () { return backend.getSnap(id); }).then(function (json) {
        if (!json) return { ok: false, error: '找不到這筆快照' };
        const r = parseBackup(json, validate);
        return r.ok ? { ok: true, data: r.data, json: json } : r;
      }).catch(function (err) { return { ok: false, error: (err && err.message) || '讀取失敗' }; });
    }

    return {
      load: load,
      save: save,
      flush: flush,
      snapshotNow: snapshotNow,
      listSnapshots: listSnapshots,
      readSnapshot: readSnapshot,
      /** 註冊同步層（預留，目前沒有任何網路同步）：每次存檔後呼叫 fn({json, savedAt, reason, localOk})。回傳取消註冊的函式。 */
      addSyncHook: function (fn) {
        hooks.push(fn);
        return function () {
          const i = hooks.indexOf(fn);
          if (i >= 0) hooks.splice(i, 1);
        };
      },
      status: function () { return Object.assign({}, state); },
      idle: function () { return queue; }
    };
  }

  /* ---------- 持久儲存權限 ---------- */

  /** 要求瀏覽器不要自動清除這個網站的資料。@returns {supported, persisted} */
  async function requestPersist(nav) {
    nav = nav || (typeof navigator !== 'undefined' ? navigator : null);
    const st = nav && nav.storage;
    if (!st || typeof st.persist !== 'function') return { supported: false, persisted: false };
    try {
      let persisted = typeof st.persisted === 'function' ? await st.persisted() : false;
      if (!persisted) persisted = await st.persist();
      return { supported: true, persisted: !!persisted };
    } catch (err) {
      return { supported: true, persisted: false };
    }
  }

  /** 儲存用量。@returns {usage, quota} 或 null（瀏覽器不提供） */
  async function estimate(nav) {
    nav = nav || (typeof navigator !== 'undefined' ? navigator : null);
    const st = nav && nav.storage;
    if (!st || typeof st.estimate !== 'function') return null;
    try {
      const e = await st.estimate();
      return { usage: Number(e.usage) || 0, quota: Number(e.quota) || 0 };
    } catch (err) {
      return null;
    }
  }

  const api = {
    DB_NAME: DB_NAME, KEEP_RECENT: KEEP_RECENT, KEEP_HOURS: KEEP_HOURS, KEEP_SAFETY: KEEP_SAFETY,
    summarize: summarize, pruneIds: pruneIds, backupFileName: backupFileName, backupText: backupText, parseBackup: parseBackup,
    fmtBytes: fmtBytes, memoryBackend: memoryBackend, openIdb: openIdb, create: create,
    requestPersist: requestPersist, estimate: estimate
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.StallStorage = api;
})(typeof window !== 'undefined' ? window : null);
