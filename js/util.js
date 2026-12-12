/*
 * js/util.js — 共用狀態、儲存、格式化、圖示、對話框與提示
 * 所有 UI 檔案共用全域 S（狀態）、ACTIONS / CHANGES / INPUTS（事件註冊表）。
 */
'use strict';

const VIEWS = [
  ['sell', '銷售'],
  ['summary', '統計'],
  ['products', '商品'],
  ['sessions', '場次'],
  ['settings', '設定']
];

/** 全域狀態 */
const S = {
  data: null,
  view: 'sell',
  sellTab: 'mirror',            // 商品 id、'sets'（徽章8入組）或 'freebies'（贈品）
  cart: emptyCart(),
  orderOpen: false,             // 窄螢幕：訂單覆蓋層是否打開（寬螢幕固定右側欄，不受影響）
  statsMode: 'stats',           // 統計分頁：'stats' 統計｜'orders' 訂單紀錄
  editing: null,                // 修改中的歷史訂單 {orderId, draft:{styles,sets,gifts,locked}, tab}
  statsEventId: '',
  rankBy: 'qty',                // 'qty' | 'revenue'
  rankLevel: 'product',         // 'product' | 'style'
  prodMode: 'stock',            // 商品分頁：'stock' 庫存快改｜'edit' 商品編輯
  openProducts: new Set(),      // 商品分頁展開中的類別
  openStats: new Set(),         // 統計明細展開中的類別
  editingSet: null,             // 編輯中的徽章組合 {id|null, name, price, styleIds}
  draft: null,                  // 新場次草稿 {name, stock}
  safety: { persist: null, estimate: null, snaps: null, showAll: false }   // 設定頁「資料安全」：持久儲存狀態、用量、快照清單
};

/** 事件註冊表：data-act / data-change / data-input 對應的處理函式 */
const ACTIONS = {};
const CHANGES = {};
const INPUTS = {};

function emptyCart() {
  return { styles: {}, sets: {}, gifts: {} };
}

/* ---------- 儲存（全部經過 storage.js：localStorage＋IndexedDB 鏡像＋自動快照） ---------- */

const Store = StallStorage.create({
  key: StallData.STORAGE_KEY,
  local: (function () { try { return window.localStorage; } catch (err) { return null; } })(),
  openBackend: function () {
    let idb = null;
    try { idb = window.indexedDB; } catch (err) { idb = null; }
    return StallStorage.openIdb(idb);
  },
  validate: StallData.validate
});

function save() {
  const r = Store.save(S.data);
  if (!r.ok) toast(r.mirrored ? '這台裝置的主要儲存空間寫入失敗，已存到備份儲存。請到「設定」備份資料' : '儲存失敗：裝置空間可能不足，請先備份資料');
}

/**
 * 讀檔（非同步）：localStorage 空的或損毀時會從 IndexedDB 還原。回傳 {restored, source, idb, mirrorFix}。
 * mirrorFix：這次載入套用了 v6b「隨身鏡起始庫存強制修正」時是 {changed, clamped}，否則 null。
 * badgeFix：這次載入套用了 v6.1「徽章八入組獨立庫存」修正時是 forceBadgeStock 的結果，否則 null。
 * postcardFix：這次載入套用了 v6.2「明信片庫存 55／45」修正時是 forcePostcardStock 的結果，否則 null。
 * mirror2Fix：這次載入套用了 v6.3「隨身鏡庫存再次修正（合計 176）」時是 forceMirrorStock2 的結果，否則 null。
 *   同一次載入 v6b 與 v6.3 都套用時（很舊的資料），只回報 mirror2Fix（數字相同，不重複通知）。
 */
async function load() {
  const params = new URLSearchParams(location.search);
  const r = await Store.load();
  r.mirrorFix = null;
  r.badgeFix = null;
  r.postcardFix = null;
  r.mirror2Fix = null;
  if (r.data) {
    S.data = r.data;
    // 一次性遷移（StallData.validate → migrate）只改了記憶體裡的資料：
    // 先把修正前的原始資料留一筆安全快照，再馬上存檔，讓「已套用」標記落地。
    let before = null;
    try { before = JSON.parse(window.localStorage.getItem(StallData.STORAGE_KEY)); } catch (err) { before = null; }
    const mirrorDue = !!before && StallData.needsMirrorStockFix(before) && !StallData.needsMirrorStockFix(S.data);
    const badgeDue = !!before && StallData.needsBadgeStockFix(before) && !StallData.needsBadgeStockFix(S.data);
    const postcardDue = !!before && StallData.needsPostcardStockFix(before) && !StallData.needsPostcardStockFix(S.data);
    const mirror2Due = !!before && StallData.needsMirrorStock2Fix(before) && !StallData.needsMirrorStock2Fix(S.data);
    if (mirrorDue || badgeDue || postcardDue || mirror2Due) {
      if (mirror2Due) {
        try { r.mirror2Fix = StallData.migrateWithReport(before).mirror2; } catch (err) { r.mirror2Fix = null; }
      }
      if (mirrorDue && !r.mirror2Fix) {
        const fix = StallData.forceMirrorStock(StallData.clone(before));
        r.mirrorFix = { changed: fix.changed, clamped: fix.clamped };
      }
      if (badgeDue) {
        try { r.badgeFix = StallData.migrateWithReport(before).badge; } catch (err) { r.badgeFix = null; }
      }
      if (postcardDue) {
        try { r.postcardFix = StallData.migrateWithReport(before).postcard; } catch (err) { r.postcardFix = null; }
      }
      // 同一次開啟套用多個修正時，只留一筆「修正前」快照（內容相同）
      const parts = [];
      if (mirrorDue || mirror2Due) parts.push('隨身鏡');
      if (badgeDue) parts.push('徽章', '轉印貼', '小透扇');
      if (postcardDue) parts.push('明信片');
      const label = parts.length > 1 ? '庫存修正前（' + parts.join('、') + '）'
        : (mirror2Due ? '隨身鏡庫存再次修正前' : (mirrorDue ? '隨身鏡庫存修正前' : (badgeDue ? '徽章八入組庫存修正前（含轉印貼、小透扇）' : '明信片庫存修正前')));
      try { await Store.snapshotNow(before, label); } catch (err) { /* 快照失敗不擋存檔 */ }
      save();
    }
    return r;
  }
  S.data = params.get('demo') === '1' ? StallData.demo() : StallData.defaults();
  save();
  return r;
}

/* ---------- 雲端同步（v7） ---------- */

/**
 * 同步器。sync.js／sync-config.js 沒載入、或還沒呼叫 initSync() 時是 null：
 * 這時沒有任何網路請求，所有行為和 v6.3 完全相同。用到的地方都要先檢查 Sync。
 */
let Sync = null;
let syncRenderWaiting = false;

/** 套用雲端合併後的資料：存檔（reason 'cloud-pull'）並安全地重畫。購物車、修改中的訂單草稿都留著。 */
function applyCloudData(next) {
  S.data = next;
  try {
    const ids = new Set(allStyleIds());
    ['styles', 'gifts'].forEach(function (k) {
      Object.keys(S.cart[k] || {}).forEach(function (id) { if (!ids.has(id)) delete S.cart[k][id]; });
    });
    Object.keys(S.cart.sets || {}).forEach(function (id) { if (!setById(id)) delete S.cart.sets[id]; });
    if (S.editing && !S.data.orders.some(function (o) { return o.id === S.editing.orderId; })) S.editing = null;
    if (S.statsEventId && !eventById(S.statsEventId)) S.statsEventId = '';
    if (S.sellTab !== 'sets' && S.sellTab !== 'freebies' && !productById(S.sellTab)) {
      S.sellTab = shownProducts()[0] ? shownProducts()[0].id : 'sets';
    }
  } catch (err) { console.error(err); }
  const r = Store.save(S.data, 'cloud-pull');
  if (!r.ok) toast(r.mirrored ? '這台裝置的主要儲存空間寫入失敗，已存到備份儲存。請到「設定」備份資料' : '儲存失敗：裝置空間可能不足，請先備份資料');
  renderAfterSync();
}

/** 正在輸入欄位（改庫存數字、打字）時先不重畫，等離開欄位再畫，避免打到一半的字被清掉。 */
function renderAfterSync() {
  const el = document.activeElement;
  const typing = !!el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && el.type !== 'checkbox' && !el.closest('.modal-wrap');
  if (!typing) {
    try { render(); } catch (err) { console.error(err); }
    return;
  }
  if (syncRenderWaiting) return;
  syncRenderWaiting = true;
  el.addEventListener('blur', function () {
    setTimeout(function () {
      syncRenderWaiting = false;
      renderAfterSync();
    }, 300);
  }, { once: true });
}

/** 啟動雲端同步（只在資料正常載入後呼叫）。任何錯誤都只會讓同步停用，不影響 App。 */
function initSync() {
  try {
    if (!window.StallSync || !window.STALL_SYNC_CONFIG || typeof window.fetch !== 'function') return;
    let storage = null;
    try { storage = window.localStorage; } catch (err) { storage = null; }
    if (!storage) return;
    const sync = StallSync.create({
      config: window.STALL_SYNC_CONFIG,
      storage: storage,
      getData: function () { return S.data; },
      applyData: applyCloudData,
      saveData: save,
      validate: StallData.validate,
      snapshot: function (data, label) { return Store.snapshotNow(data, label); },
      store: Store,
      uid: StallData.uid,
      onChange: function (st) { if (typeof updateSyncUi === 'function') updateSyncUi(st); },
      onMerge: function (m) {
        alertBox('雲端同步', m.text + '。' +
          (m.ended && m.ended.length ? '\n\n雲端已經有進行中的場次，這台原本進行中的「' + m.ended.join('、') + '」已標成已結束（訂單都保留）。' : ''));
      }
    });
    if (!sync.enabled) return;
    Sync = sync;
    Sync.start({ window: window, document: document });
  } catch (err) {
    console.error(err);
    Sync = null;
  }
}

/** 已登入雲端同步時，在「取代全部資料」的確認框多加一句提醒。 */
function syncWarning() {
  return Sync && Sync.isSignedIn() ? '\n\n注意：這台已登入雲端同步，這個變更也會同步到其他已登入的裝置。' : '';
}

// 離開或切到背景時，把還在等待合併的快照馬上寫入
window.addEventListener('pagehide', function () { Store.flush(); });
document.addEventListener('visibilitychange', function () { if (document.hidden) Store.flush(); });

/* ---------- 查詢 ---------- */

function currentEvent() {
  return S.data.events.find(function (e) { return !e.endedAt; }) || null;
}

function eventById(id) {
  return S.data.events.find(function (e) { return e.id === id; }) || null;
}

function eventOrders(ev) {
  if (!ev) return [];
  return S.data.orders.filter(function (o) { return o.eventId === ev.id; });
}

function productById(id) {
  return S.data.products.find(function (p) { return p.id === id; }) || null;
}

/** 沒有被隱藏的商品（v6c：隱藏清單見 data.js 的 HIDDEN_PRODUCT_IDS） */
function shownProducts() {
  return StallData.visibleProducts(S.data);
}

function isHidden(p) {
  return StallData.isHiddenProduct(p);
}

function setById(id) {
  return S.data.badgeSets.find(function (s) { return s.id === id; }) || null;
}

function findStyle(id) {
  return StallData.findStyle(S.data, id);
}

function allStyleIds() {
  const ids = [];
  S.data.products.forEach(function (p) { p.styles.forEach(function (s) { ids.push(s.id); }); });
  return ids;
}

/** 款式名稱（含已刪除款式的快照） */
function styleLabel(id) {
  const f = findStyle(id);
  if (f) return f.style.name;
  const a = S.data.archive.styles[id];
  return a ? a.styleName + '（已刪除）' : id;
}

/** 徽章組合可選的款式來源商品 */
function setSourceProduct(set) {
  return productById((set && set.productId) || 'badge') || productById('badge');
}

/** 本場剩餘庫存 {款式 id 或徽章組合 id: n} */
function remainingNow() {
  const ev = currentEvent();
  return ev ? Inventory.remainingMap(ev, eventOrders(ev)) : {};
}

function cartUsage() {
  return Inventory.cartUsage(S.cart, S.data.badgeSets);
}

/* ---------- 格式化 ---------- */

function esc(value) {
  return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

function money(n) {
  return 'NT$' + Math.round(Number(n) || 0).toLocaleString('en-US');
}

function sum(list, fn) {
  return list.reduce(function (a, x) { return a + (fn ? fn(x) : x); }, 0);
}

function toInt(value, min) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return min || 0;
  return Math.max(min || 0, n);
}

function fmtTime(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const pad = function (n) { return String(n).padStart(2, '0'); };
  return d.getFullYear() + '/' + pad(d.getMonth() + 1) + '/' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}

function fmtShortTime(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
}

/** 訂單明細的款式名稱（快照；仍是舊預留名稱時顯示目前名稱） */
function itemStyleName(item) {
  const f = findStyle(item.styleId);
  return StallData.snapshotName(item.styleId, item.styleName, f ? f.style.name : '');
}

/** 訂單明細的組合名稱（快照；仍是舊預設名稱時顯示目前名稱） */
function itemSetName(item) {
  const set = setById(item.setId);
  return StallData.snapshotName(item.setId, item.setName || item.styleName || '徽章8入組', set ? set.name : '');
}

/** 組合明細裡 8 個款式的名稱 */
function itemSetStyleNames(item) {
  const ids = item.styleIds || [];
  if (!item.styleNames || !item.styleNames.length) return ids.map(styleLabel);
  return item.styleNames.map(function (name, k) {
    const f = findStyle(ids[k]);
    return StallData.snapshotName(ids[k], name, f ? f.style.name : '');
  });
}

/** 款名「<角色>．<品項>」拆成 [角色, 品項]；沒有全形句點就回傳 [name, '']。 */
function splitName(name) {
  const text = String(name == null ? '' : name);
  const i = text.indexOf('\uFF0E');
  if (i <= 0 || i >= text.length - 1) return [text, ''];
  return [text.slice(0, i), text.slice(i + 1)];
}

/** 磚塊上的款名：角色一行（大）、品項一行（小），長款名不會被切掉。 */
function nameHtml(name) {
  const parts = splitName(name);
  return '<span class="nm-main">' + esc(parts[0]) + '</span>' + (parts[1] ? '<span class="nm-sub">' + esc(parts[1]) + '</span>' : '');
}

/**
 * 把款名清單壓縮成摘要：
 *  ["原色1",…,"原色8"] → "原色 1–8"；["原色1","異色3"] → "原色 1・異色 3"
 *  ["太陽果．徽章","雪人．徽章","章章．異色徽章"] → "徽章：太陽果、雪人／異色徽章：章章"
 */
function summarizeNames(names) {
  if (names.length && names.every(function (n) { return splitName(n)[1]; })) {
    const order = [];
    const by = {};
    names.forEach(function (n) {
      const parts = splitName(n);
      if (!by[parts[1]]) {
        by[parts[1]] = [];
        order.push(parts[1]);
      }
      by[parts[1]].push(parts[0]);
    });
    return order.map(function (item) { return item + '：' + by[item].join('、'); }).join('／');
  }
  const groups = [];
  const map = {};
  names.forEach(function (name) {
    const m = /^(.*?)(\d+)$/.exec(name);
    if (!m) {
      groups.push({ prefix: name, nums: null });
      return;
    }
    let g = map[m[1]];
    if (!g) {
      g = map[m[1]] = { prefix: m[1], nums: [] };
      groups.push(g);
    }
    g.nums.push(Number(m[2]));
  });
  return groups.map(function (g) {
    if (!g.nums) return g.prefix;
    const nums = g.nums.slice().sort(function (a, b) { return a - b; });
    const ranges = [];
    let start = nums[0];
    let prev = nums[0];
    for (let i = 1; i <= nums.length; i++) {
      if (nums[i] === prev + 1) {
        prev = nums[i];
        continue;
      }
      ranges.push(start === prev ? String(start) : (prev - start === 1 ? start + '・' + prev : start + '–' + prev));
      start = prev = nums[i];
    }
    return g.prefix + ' ' + ranges.join('・');
  }).join('／');
}

/* ---------- 圖示（內嵌 SVG） ---------- */

const ICONS = {
  plus: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M12 5v14"/></svg>',
  minus: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
  up: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>',
  undo: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7L4 12l5 5M4 12h11a5 5 0 010 10h-2"/></svg>',
  flower: '<svg class="flower" viewBox="0 0 40 40" aria-hidden="true"><g fill="currentColor">' +
    '<circle cx="20" cy="9" r="8"/><circle cx="30.5" cy="16.6" r="8"/><circle cx="26.5" cy="29" r="8"/>' +
    '<circle cx="13.5" cy="29" r="8"/><circle cx="9.5" cy="16.6" r="8"/></g><circle cx="20" cy="20" r="5.5" fill="#fff"/></svg>',
  heart: '<svg class="heart-svg" viewBox="0 0 100 90" aria-hidden="true"><path d="M50 88C22 66 2 50 2 28 2 13 14 2 28 2c10 0 17 5 22 13C55 7 62 2 72 2c14 0 26 11 26 26 0 22-20 38-48 60z"/></svg>'
};

/* ---------- 對話框（取代 alert / confirm / prompt，iPad 加入主畫面也好按） ---------- */

/**
 * ask({title, message, html, input:{type,value,min,label}, ok, cancel, danger, alert})
 * 回傳 Promise：確定 → true（或輸入值），取消 → null
 */
function ask(opts) {
  return new Promise(function (resolve) {
    const wrap = document.createElement('div');
    wrap.className = 'modal-wrap';
    const input = opts.input
      ? '<label class="modal-input">' + esc(opts.input.label || '') +
        '<input id="modal-value" type="' + (opts.input.type || 'text') + '" inputmode="' + (opts.input.type === 'number' ? 'numeric' : 'text') + '"' +
        (opts.input.min !== undefined ? ' min="' + opts.input.min + '"' : '') + ' value="' + esc(opts.input.value === undefined ? '' : opts.input.value) + '"></label>'
      : '';
    wrap.innerHTML =
      '<div class="modal card" role="dialog" aria-modal="true" aria-labelledby="modal-title">' +
      '<h2 id="modal-title" class="pill">' + esc(opts.title || '確認') + '</h2>' +
      (opts.message ? '<p class="modal-msg">' + esc(opts.message) + '</p>' : '') +
      (opts.html || '') + input +
      '<div class="modal-actions">' +
      (opts.alert ? '' : '<button type="button" class="btn" data-modal="cancel">' + esc(opts.cancel || '取消') + '</button>') +
      '<button type="button" class="btn ' + (opts.danger ? 'danger' : 'primary') + '" data-modal="ok">' + esc(opts.ok || '確定') + '</button>' +
      '</div></div>';
    document.body.appendChild(wrap);
    const field = wrap.querySelector('#modal-value');
    if (field) {
      field.focus();
      field.select();
    }
    function close(value) {
      wrap.remove();
      document.removeEventListener('keydown', onKey, true);
      resolve(value);
    }
    function ok() {
      if (!field) return close(true);
      if (opts.input.type === 'number') {
        const n = Math.floor(Number(field.value));
        if (!Number.isFinite(n) || n < (opts.input.min || 0)) {
          field.classList.add('invalid');
          field.focus();
          return;
        }
        return close(n);
      }
      const text = field.value.trim();
      if (!text) {
        field.classList.add('invalid');
        return;
      }
      close(text);
    }
    function onKey(ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); ok(); }
      if (ev.key === 'Escape') { ev.preventDefault(); close(opts.alert ? true : null); }
    }
    document.addEventListener('keydown', onKey, true);
    wrap.addEventListener('click', function (ev) {
      const b = ev.target.closest('[data-modal]');
      if (b) {
        if (b.dataset.modal === 'ok') ok();
        else close(null);
      } else if (ev.target === wrap && !opts.alert) close(null);
    });
  });
}

function alertBox(title, message) {
  return ask({ title: title, message: message, alert: true, ok: '知道了' });
}

let toastTimer = 0;
/**
 * 短暫提示。action = {label, fn}：提示上多一顆按鈕（例如「復原」），這時會停留久一點。
 */
function toast(message, action) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.toggle('has-action', !!action);
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toast-btn';
    b.textContent = action.label;
    b.addEventListener('click', function () {
      el.classList.remove('show');
      action.fn();
    });
    el.appendChild(b);
  }
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.remove('show'); }, action ? 6000 : 2200);
}

function download(name, content, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type: type }));
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
}
