/*
 * js/app.js — 啟動、頁首、分頁、事件分派、service worker 註冊
 */
'use strict';

function renderHeader() {
  const s = S.data.settings;
  const parts = String(s.date || '').split('/');
  const top = (parts[0] || '').trim();
  const bottom = parts.slice(1).join('/').trim();
  document.getElementById('header').innerHTML =
    '<div class="hdr-inner">' +
    '<div class="ribbon"><b>' + esc(top) + '</b>' + (bottom ? '<span><i class="dot"></i>' + esc(bottom) + '<i class="dot"></i></span>' : '') + '</div>' +
    '<div class="hdr-event">' + esc(s.event) + '</div>' +
    '<div class="hdr-brand">' + ICONS.flower + '<span>' + esc(s.brand) + '</span></div>' +
    '</div>';
}

function renderNav() {
  const ev = currentEvent();
  document.getElementById('nav').innerHTML =
    '<div class="nav-tabs">' + VIEWS.map(function (v) {
      return '<button class="nav-tab ' + (S.view === v[0] ? 'active' : '') + '" data-act="go" data-view="' + v[0] + '">' + v[1] + '</button>';
    }).join('') + '</div>' +
    '<div class="nav-event">' + (ev ? '<i class="live-dot"></i>' + esc(ev.name) : '沒有進行中的場次') + '</div>';
}

const RENDERERS = {
  sell: renderSell,
  summary: renderSummary,
  products: renderProducts,
  sessions: renderSessions,
  settings: renderSettings
};

function render() {
  if (!RENDERERS[S.view]) S.view = 'sell';
  document.body.dataset.view = S.view;
  // 重新繪製後保留可捲動區塊（訂單明細、修改訂單畫面）的捲動位置
  const keep = {};
  document.querySelectorAll('[data-keep]').forEach(function (el) { keep[el.dataset.keep] = el.scrollTop; });
  renderHeader();
  renderNav();
  document.getElementById('main').innerHTML = RENDERERS[S.view]();
  document.getElementById('overlay').innerHTML = S.editing ? renderOrderEditor() : '';
  document.querySelectorAll('[data-keep]').forEach(function (el) { if (keep[el.dataset.keep]) el.scrollTop = keep[el.dataset.keep]; });
  const sheet = S.view === 'sell' && S.orderOpen && !!document.querySelector('.order');
  document.body.classList.toggle('has-order', !!document.querySelector('.order'));
  document.body.classList.toggle('sheet-open', sheet);       // 窄螢幕：訂單覆蓋層打開時鎖住底下的頁面捲動（CSS 判斷尺寸）
  document.body.classList.toggle('editor-open', !!S.editing);
  updateOrderOverflow();
  if (S.view === 'settings') refreshSafety();
}

document.addEventListener('scroll', function (ev) {
  if (ev.target.classList && ev.target.classList.contains('order-scroll')) updateOrderOverflow();
}, true);
window.addEventListener('resize', updateOrderOverflow);

ACTIONS.go = function (el) {
  S.view = el.dataset.view;
  if (el.dataset.open) {
    S.openProducts.add(el.dataset.open);
    S.prodMode = 'edit';
  }
  const url = new URL(location.href);
  url.searchParams.set('view', S.view);
  url.searchParams.delete('demo');
  history.replaceState(null, '', url);
  render();
  window.scrollTo({ top: 0 });
};

document.addEventListener('click', function (ev) {
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACTIONS[el.dataset.act];
  if (!fn) return;
  ev.preventDefault();
  Promise.resolve(fn(el, ev)).catch(function (err) {
    console.error(err);
    toast('發生錯誤：' + err.message);
  });
});

document.addEventListener('keydown', function (ev) {
  if (ev.key !== 'Escape' || document.querySelector('.modal-wrap')) return;
  if (S.editing) ACTIONS['ed-cancel']();
  else if (S.view === 'sell' && S.orderOpen) ACTIONS['toggle-order']();
});

document.addEventListener('change', function (ev) {
  const el = ev.target;
  const fn = el.dataset && CHANGES[el.dataset.change];
  if (fn) Promise.resolve(fn(el, ev)).catch(function (err) { console.error(err); toast('發生錯誤：' + err.message); });
});

document.addEventListener('input', function (ev) {
  const el = ev.target;
  const fn = el.dataset && INPUTS[el.dataset.input];
  if (fn) fn(el, ev);
});

/* 啟動 */
(async function start() {
  let loaded = { restored: false };
  try {
    loaded = await load();
  } catch (err) {
    console.error(err);
    if (!S.data) S.data = StallData.defaults();   // 不寫入，避免蓋掉任何既有資料
  }
  const params = new URLSearchParams(location.search);
  const view = params.get('view');
  if (view && RENDERERS[view]) S.view = view;
  const first = shownProducts().find(function (p) { return p.kind !== 'freebie'; });
  if (first) S.sellTab = first.id;
  render();
  // 開啟時的通知一個接一個顯示（不擋後面的啟動步驟）
  (async function notices() {
    if (loaded.restored) {
      await alertBox('已從備份儲存還原', '這台裝置的主要儲存是空的或已損毀，已從備份儲存（IndexedDB）還原資料：共 ' +
        S.data.orders.length + ' 筆訂單紀錄、' + S.data.events.length + ' 個場次。\n請確認資料正確，並到「設定」按「備份」另存一份。');
    }
    if (loaded.mirrorFix) {
      const fix = loaded.mirrorFix;
      const ev = currentEvent();
      alertBox('已修正隨身鏡庫存', '已把 8 款隨身鏡的' + (ev ? '本場起始庫存與預設庫存' : '預設庫存') + '改成實際數量（只會做這一次）：\n' +
        fix.changed.map(function (c) { return c.name.split('．')[0] + ' ' + c.stock; }).join('、') +
        (fix.clamped.length ? '\n\n注意：' + fix.clamped.map(function (c) {
          return c.name + ' 已賣出 ' + c.sold + ' 個，比實際數量 ' + c.wanted + ' 還多，本場起始先設為 ' + c.stock + '（剩餘 0）';
        }).join('；') + '。請到「商品」確認。' : '') +
        '\n之後要再改，請到「商品 > 庫存快改」。');
    }
  })();
  // 要求瀏覽器不要自動清除這個網站的資料（結果顯示在「設定 > 資料安全」）
  StallStorage.requestPersist().then(function (p) {
    S.safety.persist = p;
    if (S.view === 'settings') refreshSafety();
  });
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch(function () { /* 離線快取失敗不影響使用 */ });
  }
})();
