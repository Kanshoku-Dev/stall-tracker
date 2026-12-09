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
  orderOpen: false,             // 直向：底部訂單面板是否展開
  statsEventId: '',
  rankBy: 'qty',                // 'qty' | 'revenue'
  rankLevel: 'product',         // 'product' | 'style'
  openProducts: new Set(),      // 商品分頁展開中的類別
  openStats: new Set(),         // 統計明細展開中的類別
  editingSet: null,             // 編輯中的徽章組合 {id|null, name, price, styleIds}
  draft: null                   // 新場次草稿 {name, stock}
};

/** 事件註冊表：data-act / data-change / data-input 對應的處理函式 */
const ACTIONS = {};
const CHANGES = {};
const INPUTS = {};

function emptyCart() {
  return { styles: {}, sets: {}, gifts: {} };
}

/* ---------- 儲存 ---------- */

function save() {
  try {
    localStorage.setItem(StallData.STORAGE_KEY, JSON.stringify(S.data));
  } catch (err) {
    toast('儲存失敗：裝置空間可能不足，請先備份資料');
  }
}

function load() {
  const params = new URLSearchParams(location.search);
  let raw = null;
  try {
    raw = JSON.parse(localStorage.getItem(StallData.STORAGE_KEY));
  } catch (err) {
    raw = null;
  }
  if (raw) {
    const checked = StallData.validate(raw);
    if (checked.ok) {
      S.data = checked.data;
      return;
    }
    // 無法辨識的資料：另存一份，避免覆蓋後遺失
    try {
      localStorage.setItem(StallData.STORAGE_KEY + '-broken-' + Date.now(), JSON.stringify(raw));
    } catch (err) { /* 空間不足就算了 */ }
  }
  S.data = params.get('demo') === '1' ? StallData.demo() : StallData.defaults();
  save();
}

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

/** 本場剩餘庫存 {styleId: n} */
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

/** 把款名清單壓縮成摘要，例如 ["原色1",…,"原色8"] → "原色 1–8"；["原色1","異色3"] → "原色 1・異色 3" */
function summarizeNames(names) {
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
function toast(message) {
  let el = document.getElementById('toast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast';
    el.setAttribute('role', 'status');
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.remove('show'); }, 2200);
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
