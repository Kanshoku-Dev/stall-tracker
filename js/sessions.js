/*
 * js/sessions.js — 場次：目前場次、結束場次、開始新場次（設定起始庫存步驟）、過去場次
 */
'use strict';

function previousEvent() {
  return currentEvent() || S.data.events.slice().sort(function (a, b) {
    return String(b.endedAt || '').localeCompare(String(a.endedAt || ''));
  })[0] || null;
}

function renderSessions() {
  const ev = currentEvent();
  let html = '';
  if (S.draft) html += renderDraft();
  else {
    if (ev) {
      const st = Inventory.summarize(eventOrders(ev));
      html += '<div class="card"><h2 class="pill">目前場次</h2>' +
        '<div class="edit-grid"><label>場次名稱<input data-change="event-name" value="' + esc(ev.name) + '"></label></div>' +
        '<p>開始於 ' + fmtTime(ev.startedAt) + '・' + st.orderCount + ' 筆・營收 ' + money(st.revenue) + '</p>' +
        '<div class="row-actions"><button class="btn primary" data-act="new-event">' + ICONS.plus + ' 開始新場次</button>' +
        '<button class="btn" data-act="view-stats" data-ev="' + esc(ev.id) + '">查看本場統計</button>' +
        '<button class="btn danger-soft" data-act="end-event">結束本場</button></div></div>';
    } else {
      html += '<div class="card"><h2 class="pill">目前沒有進行中的場次</h2><p>開始新場次後才能記錄銷售。</p>' +
        '<button class="btn primary" data-act="new-event">' + ICONS.plus + ' 開始新場次</button></div>';
    }
  }
  const list = S.data.events.slice().reverse().map(function (e) {
    const st = Inventory.summarize(eventOrders(e));
    return '<div class="event-row"><div><b>' + esc(e.name) + '</b>' + (e.endedAt ? '<span class="badge-ended">已結束</span>' : '<span class="badge-live">進行中</span>') +
      '<small>' + fmtTime(e.startedAt) + (e.endedAt ? ' ～ ' + fmtTime(e.endedAt) : '') + '・' + st.orderCount + ' 筆・' + money(st.revenue) + '</small></div>' +
      '<button class="btn soft" data-act="view-stats" data-ev="' + esc(e.id) + '">查看統計</button></div>';
  }).join('');
  return html + '<div class="card"><h2 class="pill">所有場次</h2>' + (list || '<p class="muted">沒有場次</p>') + '</div>';
}

function renderDraft() {
  const d = S.draft;
  const prev = previousEvent();
  const total = sum(Object.keys(d.stock), function (k) { return d.stock[k]; });
  return '<div class="card draft-card"><h2 class="pill">開始新場次・設定起始庫存</h2>' +
    '<div class="edit-grid"><label>場次名稱<input id="draft-name" data-input="draft-name" value="' + esc(d.name) + '"></label></div>' +
    '<p>確認每一款這場帶了多少。' + (currentEvent() ? '開始後，目前場次「' + esc(currentEvent().name) + '」會自動結束。' : '') + '</p>' +
    '<div class="row-actions">' +
    '<button class="btn soft" data-act="draft-prev"' + (prev ? '' : ' disabled') + '>帶入上一場剩餘' + (prev ? '（' + esc(prev.name) + '）' : '') + '</button>' +
    '<button class="btn soft" data-act="draft-default">使用預設起始庫存</button>' +
    '<button class="btn soft" data-act="draft-all">每款全部設為…</button></div>' +
    shownProducts().map(function (p) {
      return '<div class="draft-product"><div class="draft-head"><img class="thumb tiny" src="' + esc(p.img) + '" alt=""><b>' + esc(p.name) + '</b>' +
        '<span class="muted">共 <span data-draft-total="' + esc(p.id) + '">' + sum(p.styles, function (s) { return d.stock[s.id] || 0; }) + '</span></span>' +
        '<button class="btn soft" data-act="draft-product" data-pid="' + esc(p.id) + '">此類別每款設為 N</button></div>' +
        '<div class="draft-grid">' + p.styles.map(function (s) {
          return '<label><span>' + esc(s.name) + '</span><input type="number" inputmode="numeric" min="0" data-input="draft-stock" data-pid="' + esc(p.id) + '" data-sid="' + esc(s.id) + '" value="' + (d.stock[s.id] || 0) + '"></label>';
        }).join('') + '</div></div>';
    }).join('') +
    draftSets(d) +
    '<div class="row-actions sticky-actions"><span class="muted">總計 <b id="draft-sum">' + total + '</b> 件</span>' +
    '<button class="btn" data-act="draft-cancel">取消</button>' +
    '<button class="btn primary" data-act="draft-start">確認並開始場次</button></div></div>';
}

/** 開新場次：徽章八入組的起始庫存（v6.1 獨立庫存，單位是組）。 */
function draftSets(d) {
  const sets = S.data.badgeSets;
  if (!sets.length) return '';
  const src = productById('badge');
  return '<div class="draft-product"><div class="draft-head"><img class="thumb tiny" src="' + esc(src ? src.img : 'img/badge.jpg') + '" alt=""><b>徽章 8 入組（事先包好，獨立庫存）</b>' +
    '<span class="muted">共 <span data-draft-total="sets">' + sum(sets, function (s) { return d.stock[s.id] || 0; }) + '</span> 組</span></div>' +
    '<div class="draft-grid">' + sets.map(function (s) {
      return '<label><span>' + esc(s.name) + '</span><input type="number" inputmode="numeric" min="0" data-input="draft-stock" data-pid="sets" data-sid="' + esc(s.id) + '" value="' + (d.stock[s.id] || 0) + '"></label>';
    }).join('') + '</div></div>';
}

function defaultEventName() {
  const d = new Date();
  return '新場次（' + (d.getMonth() + 1) + '/' + d.getDate() + '）';
}

Object.assign(ACTIONS, {
  'new-event': function () {
    const stock = {};                                   // 草稿只放沒被隱藏的商品（畫面上要設定的那些）
    shownProducts().forEach(function (p) { p.styles.forEach(function (s) { stock[s.id] = s.stock; }); });
    S.data.badgeSets.forEach(function (set) { stock[set.id] = toInt(set.stock, 0); });
    S.draft = { name: defaultEventName(), stock: stock };
    render();
    window.scrollTo({ top: 0 });
  },

  'draft-prev': function () {
    const prev = previousEvent();
    if (!prev) return;
    const rem = Inventory.remainingMap(prev, eventOrders(prev));
    shownProducts().forEach(function (p) {
      p.styles.forEach(function (s) { S.draft.stock[s.id] = s.id in prev.stock ? Math.max(0, rem[s.id] || 0) : s.stock; });
    });
    // 上一場還沒有八入組獨立庫存（v6.1 以前結束的場次）時，用預設庫存
    S.data.badgeSets.forEach(function (set) { S.draft.stock[set.id] = set.id in prev.stock ? Math.max(0, rem[set.id] || 0) : toInt(set.stock, 0); });
    render();
    toast('已帶入「' + prev.name + '」的剩餘庫存');
  },

  'draft-default': function () {
    shownProducts().forEach(function (p) { p.styles.forEach(function (s) { S.draft.stock[s.id] = s.stock; }); });
    S.data.badgeSets.forEach(function (set) { S.draft.stock[set.id] = toInt(set.stock, 0); });
    render();
    toast('已套用預設起始庫存');
  },

  'draft-all': async function () {
    const n = await ask({ title: '每款全部設為', message: '所有商品的每一款起始庫存都設為：', input: { label: '每款數量', type: 'number', min: 0, value: 0 }, ok: '套用' });
    if (n === null) return;
    Object.keys(S.draft.stock).forEach(function (k) { S.draft.stock[k] = n; });
    shownProducts().forEach(function (p) { p.styles.forEach(function (s) { S.draft.stock[s.id] = n; }); });
    render();
  },

  'draft-product': async function (el) {
    const p = productById(el.dataset.pid);
    const n = await ask({ title: '此類別每款設為', message: p.name + ' 每一款的起始庫存設為：', input: { label: '每款數量', type: 'number', min: 0, value: p.styles[0] ? S.draft.stock[p.styles[0].id] || 0 : 0 }, ok: '套用' });
    if (n === null) return;
    p.styles.forEach(function (s) { S.draft.stock[s.id] = n; });
    render();
  },

  'draft-cancel': function () {
    S.draft = null;
    render();
  },

  'draft-start': async function () {
    const name = (S.draft.name || '').trim();
    if (!name) {
      toast('請輸入場次名稱');
      return;
    }
    const cur = currentEvent();
    if (cur && S.cart && cartCount()) {
      const ok = await ask({ title: '目前訂單尚未結帳', message: '開始新場次會清空目前尚未結帳的訂單，確定嗎？', ok: '清空並開始', danger: true });
      if (!ok) return;
    }
    const now = new Date().toISOString();
    if (cur) cur.endedAt = now;
    const stock = {};
    // 被隱藏的商品不在草稿裡：沿用預設庫存，資料結構保持完整（之後恢復顯示時不會變成 0）
    S.data.products.forEach(function (p) {
      p.styles.forEach(function (s) { stock[s.id] = isHidden(p) ? toInt(s.stock, 0) : toInt(S.draft.stock[s.id], 0); });
    });
    S.data.badgeSets.forEach(function (set) { stock[set.id] = toInt(set.id in S.draft.stock ? S.draft.stock[set.id] : set.stock, 0); });
    const ev = { id: 'ev-' + StallData.uid(), name: name, startedAt: now, endedAt: null, stock: stock };
    S.data.events.push(ev);
    S.draft = null;
    S.cart = emptyCart();
    S.statsEventId = ev.id;
    save();
    S.view = 'sell';
    render();
    toast('已開始「' + name + '」');
  },

  'end-event': async function () {
    const ev = currentEvent();
    if (!ev) return;
    const ok = await ask({ title: '結束本場', message: '結束「' + ev.name + '」後就不能再記錄這場的銷售，統計仍可查看。確定結束？', ok: '結束本場', danger: true });
    if (!ok) return;
    ev.endedAt = new Date().toISOString();
    S.cart = emptyCart();
    save();
    render();
    toast('已結束「' + ev.name + '」');
  },

  'view-stats': function (el) {
    S.statsEventId = el.dataset.ev;
    S.view = 'summary';
    render();
    window.scrollTo({ top: 0 });
  }
});

Object.assign(CHANGES, {
  'event-name': function (el) {
    const ev = currentEvent();
    const v = el.value.trim();
    if (!ev || !v) {
      if (ev) el.value = ev.name;
      return;
    }
    ev.name = v;
    save();
    toast('已更新場次名稱');
  }
});

Object.assign(INPUTS, {
  'draft-name': function (el) { if (S.draft) S.draft.name = el.value; },
  'draft-stock': function (el) {
    if (!S.draft) return;
    S.draft.stock[el.dataset.sid] = toInt(el.value, 0);
    const p = productById(el.dataset.pid);
    const t = document.querySelector('[data-draft-total="' + el.dataset.pid + '"]');
    if (p && t) t.textContent = sum(p.styles, function (s) { return S.draft.stock[s.id] || 0; });
    else if (t && el.dataset.pid === 'sets') t.textContent = sum(S.data.badgeSets, function (s) { return S.draft.stock[s.id] || 0; });
    const all = document.getElementById('draft-sum');
    if (all) all.textContent = sum(Object.keys(S.draft.stock), function (k) { return S.draft.stock[k]; });
  }
});
