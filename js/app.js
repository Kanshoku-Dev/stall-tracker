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
    syncChipHtml() +
    '</div>';
}

/** 頁首的雲端同步狀態（已同步／同步中／離線，稍後同步／未登入）。同步模組沒載入時不顯示。點一下到「設定 > 雲端同步」。 */
function syncChipHtml(st) {
  if (!Sync) return '';
  st = st || Sync.status();
  return '<button type="button" id="sync-chip" class="sync-chip ' + st.state + '" data-act="sync-open" aria-label="雲端同步：' + esc(st.text) + '">' +
    '<i class="sync-dot"></i><span>' + esc(st.text) + '</span></button>';
}

/** 同步狀態改變：只換頁首的小標籤和設定頁的「雲端同步」卡片，不重畫整頁。 */
function updateSyncUi(st) {
  if (!Sync) return;
  st = st || Sync.status();
  const chip = document.getElementById('sync-chip');
  if (chip) chip.outerHTML = syncChipHtml(st);
  const card = document.getElementById('sync-card');
  if (!card) return;
  if (card.dataset.mode !== syncCardMode(st)) card.outerHTML = syncCardHtml(st);
  else {
    const box = document.getElementById('sync-status');
    if (box) box.innerHTML = syncStatusHtml(st);
  }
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

ACTIONS['sync-open'] = function () {
  S.view = 'settings';
  const url = new URL(location.href);
  url.searchParams.set('view', S.view);
  url.searchParams.delete('demo');
  history.replaceState(null, '', url);
  render();
  const card = document.getElementById('sync-card');
  if (card && card.scrollIntoView) card.scrollIntoView({ block: 'start' });
  else window.scrollTo({ top: 0 });
};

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
  if (ev.key !== 'Escape' || document.querySelector('.modal-wrap') || document.getElementById('lock')) return;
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

/** v6.1 一次性通知的內容：徽章八入組改為獨立庫存、徽章單品／轉印貼／小透扇庫存修正。 */
function badgeFixMessage(fix) {
  const where = fix.hasEvent ? '本場起始庫存與預設庫存' : '預設庫存';
  const lines = ['徽章八入組是事先包好的，現在有自己的庫存：賣 1 組只扣八入組 1 組，不再從 8 款單顆徽章各扣 1（之前賣出的八入組也改成這樣計算）。',
    '已把' + where + '設成實際數量（只會做這一次）：'];
  if (fix.sets.length) lines.push('・' + fix.sets.map(function (s) { return s.name + ' ' + s.stock + ' 組'; }).join('、'));
  const o = fix.singles.filter(function (s) { return s.kind === 'o'; });
  const x = fix.singles.filter(function (s) { return s.kind === 'x'; });
  const clampedIds = fix.clamped.map(function (c) { return c.id; });
  const plain = function (list) { return list.filter(function (s) { return clampedIds.indexOf(s.id) < 0; }).length; };
  if (o.length) lines.push('・原色徽章單品 ' + o.length + ' 款：每款 ' + StallData.BADGE_STOCK.o + ' 個' + (plain(o) < o.length ? '（下面列出的除外）' : ''));
  if (x.length) lines.push('・異色徽章單品 ' + x.length + ' 款：每款 ' + StallData.BADGE_STOCK.x + ' 個' + (plain(x) < x.length ? '（下面列出的除外）' : ''));
  const stickers = fix.stickers || [];
  const fans = fix.fans || [];
  if (stickers.length) lines.push('・轉印貼 ' + stickers.length + ' 款：每款 ' + StallData.STICKER_STOCK + ' 張' + (plain(stickers) < stickers.length ? '（下面列出的除外）' : ''));
  if (fans.length) lines.push('・小透扇 ' + fans.length + ' 款：每款 ' + StallData.FAN_STOCK + ' 個' + (plain(fans) < fans.length ? '（下面列出的除外）' : '') + '（滿額贈也從這裡扣）');
  if (fix.custom.length) {
    lines.push('・自訂組合（請自行確認庫存）：' + fix.custom.map(function (s) { return s.name + ' ' + s.stock + ' 組'; }).join('、'));
  }
  if (fix.clamped.length) {
    lines.push('');
    lines.push('注意：' + fix.clamped.map(function (c) {
      return c.name + ' 已賣出 ' + c.sold + ' ' + c.unit + '，比實際數量 ' + c.wanted + ' 還多，本場起始先設為 ' + c.stock + '（剩餘 0）';
    }).join('；') + '。請到「商品」確認。');
  }
  lines.push('');
  lines.push('修正前的資料已存成一筆安全快照。之後要再改，請到「商品 > 庫存快改」。');
  return lines.join('\n');
}

/** v6.2 一次性通知的內容：帥哥明信片庫存修正（祁教授 55、星星王子 45）。 */
function postcardFixMessage(fix) {
  const lines = ['已把帥哥明信片的' + (fix.hasEvent ? '本場起始庫存與預設庫存' : '預設庫存') + '改成實際數量（只會做這一次）：'];
  fix.changed.forEach(function (c) { lines.push('・' + c.name + ' ' + c.stock + ' 張'); });
  if (fix.clamped.length) {
    lines.push('');
    lines.push('注意：' + fix.clamped.map(function (c) {
      return c.name + ' 已賣出 ' + c.sold + ' 張，比實際數量 ' + c.wanted + ' 還多，本場起始先設為 ' + c.stock + '（剩餘 0）';
    }).join('；') + '。請到「商品」確認。');
  }
  lines.push('');
  lines.push('修正前的資料已存成一筆安全快照。之後要再改，請到「商品 > 庫存快改」。');
  return lines.join('\n');
}

/** v6.3 一次性通知的內容：隨身鏡庫存再次修正（8 款合計 176）。 */
function mirror2FixMessage(fix) {
  const lines = ['已把 8 款隨身鏡的' + (fix.hasEvent ? '本場起始庫存與預設庫存' : '預設庫存') + '改成最新的實際數量（只會做這一次）：'];
  fix.changed.forEach(function (c) { lines.push('・' + c.name.split('．')[0] + ' ' + c.stock + ' 個'); });
  if (fix.clamped.length) {
    lines.push('');
    lines.push('注意：' + fix.clamped.map(function (c) {
      return c.name + ' 已賣出 ' + c.sold + ' 個，比實際數量 ' + c.wanted + ' 還多，本場起始先設為 ' + c.stock + '（剩餘 0）';
    }).join('；') + '。請到「商品」確認。');
  }
  lines.push('');
  lines.push('修正前的資料已存成一筆安全快照。之後要再改，請到「商品 > 庫存快改」。');
  return lines.join('\n');
}

/* 啟動 */
(async function start() {
  let loaded = { restored: false };
  let loadedOk = false;
  try {
    loaded = await load();
    loadedOk = true;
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
  // 雲端同步（v7）：資料正常載入後才啟動；沒登入時不會有任何網路請求
  if (loadedOk) initSync();
  if (Sync) renderHeader();
  // 密碼鎖（v7.1）：只在開啟的這一刻判斷一次。和上面的 render() 在同一個同步區段，所以不會先閃一下 App 畫面。
  // 鎖畫面只是蓋一層，資料已經照常載入；同步模組沒載入、離線又解鎖過、或有登入憑證時都不會出現。
  const unlocked = lockNeeded() ? showLock().catch(function (err) { console.error(err); }) : Promise.resolve();
  // 開啟時的通知一個接一個顯示（不擋後面的啟動步驟；有密碼鎖時等進了 App 再顯示）
  unlocked.then(async function notices() {
    if (loaded.restored) {
      await alertBox('已從備份儲存還原', '這台裝置的主要儲存是空的或已損毀，已從備份儲存（IndexedDB）還原資料：共 ' +
        S.data.orders.length + ' 筆訂單紀錄、' + S.data.events.length + ' 個場次。\n請確認資料正確，並到「設定」按「備份」另存一份。');
    }
    if (loaded.mirrorFix) {
      const fix = loaded.mirrorFix;
      const ev = currentEvent();
      await alertBox('已修正隨身鏡庫存', '已把 8 款隨身鏡的' + (ev ? '本場起始庫存與預設庫存' : '預設庫存') + '改成實際數量（只會做這一次）：\n' +
        fix.changed.map(function (c) { return c.name.split('．')[0] + ' ' + c.stock; }).join('、') +
        (fix.clamped.length ? '\n\n注意：' + fix.clamped.map(function (c) {
          return c.name + ' 已賣出 ' + c.sold + ' 個，比實際數量 ' + c.wanted + ' 還多，本場起始先設為 ' + c.stock + '（剩餘 0）';
        }).join('；') + '。請到「商品」確認。' : '') +
        '\n之後要再改，請到「商品 > 庫存快改」。');
    }
    if (loaded.badgeFix && loaded.badgeFix.applied) await alertBox('徽章八入組改為獨立庫存、庫存更新', badgeFixMessage(loaded.badgeFix));
    if (loaded.postcardFix && loaded.postcardFix.applied && loaded.postcardFix.changed.length) await alertBox('已修正明信片庫存', postcardFixMessage(loaded.postcardFix));
    if (loaded.mirror2Fix && loaded.mirror2Fix.applied && loaded.mirror2Fix.changed.length) await alertBox('已再次修正隨身鏡庫存', mirror2FixMessage(loaded.mirror2Fix));
  }).catch(function (err) { console.error(err); });
  // 要求瀏覽器不要自動清除這個網站的資料（結果顯示在「設定 > 資料安全」）
  StallStorage.requestPersist().then(function (p) {
    S.safety.persist = p;
    if (S.view === 'settings') refreshSafety();
  });
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('./sw.js').catch(function () { /* 離線快取失敗不影響使用 */ });
  }
})();
