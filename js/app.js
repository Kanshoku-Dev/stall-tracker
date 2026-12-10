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
  const scroller = document.querySelector('.order-scroll');
  const keep = scroller ? scroller.scrollTop : 0;
  renderHeader();
  renderNav();
  document.getElementById('main').innerHTML = RENDERERS[S.view]();
  const next = document.querySelector('.order-scroll');
  if (next) next.scrollTop = keep;
  document.body.classList.toggle('has-order', !!document.querySelector('.order'));
  updateOrderOverflow();
}

document.addEventListener('scroll', function (ev) {
  if (ev.target.classList && ev.target.classList.contains('order-scroll')) updateOrderOverflow();
}, true);
window.addEventListener('resize', updateOrderOverflow);

ACTIONS.go = function (el) {
  S.view = el.dataset.view;
  if (el.dataset.open) S.openProducts.add(el.dataset.open);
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
(function start() {
  load();
  const params = new URLSearchParams(location.search);
  const view = params.get('view');
  if (view && RENDERERS[view]) S.view = view;
  const first = S.data.products.find(function (p) { return p.kind !== 'freebie'; });
  if (first) S.sellTab = first.id;
  render();
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch(function () { /* 離線快取失敗不影響使用 */ });
  }
})();
