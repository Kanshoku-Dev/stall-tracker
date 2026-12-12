/*
 * js/orders.js — 訂單紀錄（統計分頁內）與「修改訂單」畫面
 * 修改／刪除的計價與庫存檢查一律呼叫 StallData.previewOrderEdit / applyOrderEdit / removeOrder（data.js，Node 可測）。
 */
'use strict';

function orderById(id) {
  return S.data.orders.find(function (o) { return o.id === id; }) || null;
}

/** 訂單摘要：買了什麼（每個商品一段）、送了什麼 */
function orderLines(order) {
  const bought = [];
  const byProduct = {};
  const give = [];
  (order.items || []).forEach(function (i) {
    if (i.type === 'set') {
      bought.push({ text: itemSetName(i) + ' ×' + i.qty });
      return;
    }
    const live = productById(i.productId);
    const pname = live ? (live.short || live.name) : (i.productName || '');
    if (i.free) {
      const sname = String(itemStyleName(i));
      const solo = !pname || sname.indexOf(pname) >= 0 || (live && live.styles.length === 1);
      give.push((solo ? '' : pname + ' ') + sname + ' ×' + i.qty + (i.gift ? '（滿額贈）' : '（無料）'));
      return;
    }
    let g = byProduct[i.productId];
    if (!g) {
      g = byProduct[i.productId] = { name: pname, parts: [] };
      bought.push(g);
    }
    g.parts.push(itemStyleName(i) + ' ×' + i.qty);
  });
  return {
    bought: bought.map(function (b) { return b.text || (b.name + '：' + b.parts.join('、')); }),
    give: give
  };
}

/** 統計分頁上方的切換：統計｜訂單紀錄 */
function statsModeSeg(orderTotal) {
  return '<div class="seg stats-mode" role="group" aria-label="統計或訂單紀錄">' +
    '<button class="' + (S.statsMode !== 'orders' ? 'active' : '') + '" data-act="stats-mode" data-v="stats">統計</button>' +
    '<button class="' + (S.statsMode === 'orders' ? 'active' : '') + '" data-act="stats-mode" data-v="orders">訂單紀錄<small>' + orderTotal + ' 筆</small></button></div>';
}

function renderOrderLog(ev, orders, select) {
  const st = Inventory.summarize(orders);
  const rows = orders.map(function (o, idx) { return { o: o, no: idx + 1 }; }).reverse().map(function (x) {
    const o = x.o;
    const lines = orderLines(o);
    return '<li class="olog-row' + (o.editedAt ? ' edited' : '') + '">' +
      '<div class="olog-head"><span class="olog-no">#' + x.no + '</span><time>' + fmtShortTime(o.time) + '</time>' +
      (o.editedAt ? '<em class="edited-tag" title="修改於 ' + esc(fmtTime(o.editedAt)) + '">已修改</em>' : '') +
      (o.freebieOnly ? '<em class="free-only-tag">只領贈品</em>' : '') +
      '<b class="olog-total">' + money(o.total) + '</b></div>' +
      '<div class="olog-body">' +
      (lines.bought.length ? '<p class="olog-items">' + lines.bought.map(esc).join('<br>') + '</p>' : '') +
      (lines.give.length ? '<p class="olog-give"><span>送</span>' + esc(lines.give.join('・')) + '</p>' : '') +
      (o.discount > 0 ? '<p class="olog-note">組合優惠 −' + money(o.discount) + '</p>' : '') +
      '</div>' +
      '<div class="olog-acts"><button class="btn soft" data-act="edit-order" data-id="' + esc(o.id) + '">修改</button>' +
      '<button class="btn danger-soft" data-act="delete-order" data-id="' + esc(o.id) + '">刪除</button></div></li>';
  }).join('');
  return '<div class="card"><h2 class="pill">訂單紀錄</h2>' + select +
    '<p class="muted">' + esc(ev.name) + '・共 ' + orders.length + ' 筆紀錄（' + st.orderCount + ' 筆訂單）・營收 ' + money(st.revenue) + '。最新的在最上面；任何一筆都可以修改或刪除，庫存會自動調整。</p>' +
    (rows ? '<ul class="olog">' + rows + '</ul>' : '<p class="muted">這個場次還沒有訂單。</p>') + '</div>';
}

/* ---------- 修改訂單 ---------- */

function editPreview() {
  return StallData.previewOrderEdit(S.data, S.editing.orderId, S.editing.draft);
}

function editGiftOver() {
  const pv = editPreview();
  return (pv.chosen || 0) - (pv.allowed || 0);
}

/** 金額變少時，把超出可送數量的滿額贈從最後選的開始移除 */
function editTrimGifts() {
  const gifts = S.editing.draft.gifts;
  let over = editGiftOver();
  const ids = Object.keys(gifts).reverse();
  let removed = 0;
  for (let i = 0; i < ids.length && over > 0; i++) {
    const take = Math.min(over, gifts[ids[i]]);
    gifts[ids[i]] -= take;
    over -= take;
    removed += take;
    if (!gifts[ids[i]]) delete gifts[ids[i]];
  }
  if (removed) toast('金額變少，已移除 ' + removed + ' 個滿額贈');
}

function lockedLabel(item) {
  return (item.type === 'set' ? itemSetName(item) : ((item.productName ? item.productName + '／' : '') + itemStyleName(item))) +
    ' ×' + item.qty + (item.gift ? '（滿額贈）' : (item.free ? '（無料）' : '　' + money(item.amount)));
}

/** 「加入品項」的一格 */
function pickTile(act, attr, id, name, left, count, extra, img) {
  const none = left <= 0;
  return '<button class="pick ' + (img ? 'has-img ' : '') + (count ? 'picked ' : '') + (extra || '') + '" data-act="' + act + '" data-' + attr + '="' + esc(id) + '"' + (none ? ' disabled' : '') + '>' +
    (img ? '<img class="pick-img" src="' + esc(img) + '" alt="" draggable="false" onerror="styleImgFailed(this)">' : '') +
    '<strong>' + (extra === 'pick-set' ? esc(name) : nameHtml(name)) + '</strong><small>' + (none ? (count ? '已全選' : '售完') : '可加 ' + left) + '</small>' +
    (count ? '<b class="bubble">' + count + '</b>' : '') + '</button>';
}

function editPicker(e, ctx) {
  const tabs = sellTabs();
  if (!tabs.some(function (t) { return t.id === e.tab; })) e.tab = tabs[0] ? tabs[0].id : 'sets';
  const tabHtml = '<div class="pick-tabs" role="tablist">' + tabs.map(function (t) {
    return '<button role="tab" class="cat-tab ' + (t.id === e.tab ? 'active' : '') + '" data-act="ed-tab" data-tab="' + esc(t.id) + '">' + esc(t.label) + '</button>';
  }).join('') + '</div>';
  const left = function (id) { return Inventory.availableStyle(id, ctx.rem, ctx.usage); };
  let tiles = '';
  if (e.tab === 'sets') {
    const existing = allStyleIds();
    tiles = S.data.badgeSets.map(function (set) {
      const st = Inventory.setStatus(set, ctx.rem, ctx.usage, existing);
      return pickTile('ed-add-set', 'set', set.id, set.name + ' ' + money(set.price), st.ok ? st.available : 0, e.draft.sets[set.id] || 0, 'pick-set', StallData.setImg(set));
    }).join('') || '<p class="muted">沒有徽章組合。</p>';
  } else {
    const list = e.tab === 'freebies'
      ? shownProducts().filter(function (p) { return p.kind === 'freebie'; })
      : [productById(e.tab)].filter(function (p) { return p && !isHidden(p); });
    list.forEach(function (p) {
      p.styles.forEach(function (s) {
        tiles += pickTile('ed-add', 'sid', s.id, s.name, left(s.id), e.draft.styles[s.id] || 0, '', StallData.styleImg(s));
      });
    });
    if (!tiles) tiles = '<p class="muted">這個商品沒有款式。</p>';
  }
  return tabHtml + '<div class="picks">' + tiles + '</div>';
}

function renderOrderEditor() {
  const e = S.editing;
  const order = orderById(e.orderId);
  if (!order) return '';
  const ev = eventById(order.eventId);
  const no = eventOrders(ev).indexOf(order) + 1;
  const pv = editPreview();
  const kept = e.draft.locked;
  const ctx = {
    rem: pv.remaining || {}, usage: Inventory.cartUsage(e.draft, S.data.badgeSets), prefix: 'ed-',
    extraTotal: sum(kept, function (i) { return i.free ? 0 : Number(i.amount) || 0; }),
    extraGifts: sum(kept, function (i) { return i.gift ? i.qty : 0; })
  };
  const d = orderDetail(e.draft, ctx);
  const changed = !(pv.ok && !pv.changed);
  const total = changed ? d.total : Number(order.total) || 0;
  const diff = total - (Number(order.total) || 0);

  const locked = kept.length
    ? '<div class="locked-box"><p>以下品項的款式或組合已經被刪除或改過，只能原樣保留或整行移除：</p>' +
      kept.map(function (item, idx) {
        return '<div class="locked-row"><span>' + esc(lockedLabel(item)) + '</span>' +
          '<button class="btn danger-soft" data-act="ed-drop-locked" data-idx="' + idx + '">移除</button></div>';
      }).join('') + '</div>'
    : '';

  let warn = '';
  if (!pv.ok && pv.error === 'stock') {
    warn = '庫存不足：' + pv.short.map(function (x) {
      return x.setId ? '組合已不存在' : styleLabel(x.styleId) + ' 需要 ' + x.need + '、可用 ' + x.left;
    }).join('；');
  } else if (!pv.ok && pv.error === 'gift') warn = '滿額贈選了 ' + pv.chosen + ' 個，這個金額只能送 ' + pv.allowed + ' 個，請減少贈品。';
  else if (!pv.ok && pv.error === 'empty') warn = '品項都移除了。要整筆取消請按「刪除整筆」。';

  return '<div class="editor-wrap"><div class="editor" role="dialog" aria-modal="true" aria-label="修改訂單">' +
    '<div class="editor-bar"><span class="bar-title">' + ICONS.flower + '<span>修改訂單</span>' +
    '<small>#' + no + '・' + fmtShortTime(order.time) + (ev && ev.endedAt ? '・' + esc(ev.name) : '') + '</small></span>' +
    '<button class="btn bar-close" data-act="ed-cancel">關閉</button></div>' +
    '<div class="order-scroll editor-scroll" data-keep="editor">' +
    '<h3 class="sec-label">買了什麼</h3>' +
    (d.bought || '<p class="give-none">目前沒有付費品項，可以從下面「加入品項」新增。</p>') + locked +
    '<h3 class="sec-label add-label">加入品項</h3>' + editPicker(e, ctx) +
    (d.give ? '<h3 class="sec-label give-label">要送什麼</h3>' + d.give : '') +
    '</div>' +
    '<div class="order-foot editor-foot">' +
    (warn ? '<p class="editor-warn" role="alert">' + esc(warn) + '</p>' : '') +
    '<div class="totals"><div class="tot-small"><span>原本 ' + money(order.total) + '</span>' +
    (changed ? '<span class="' + (diff ? 'minus' : '') + '">' + (diff > 0 ? '要補收 ' + money(diff) : (diff < 0 ? '要退 ' + money(-diff) : '金額不變')) + '</span>' : '<span>尚未變更</span>') + '</div>' +
    '<div class="grand"><span class="grand-label">' + (changed ? '改為' : '要收') + '</span><b class="grand-num"><small>NT$</small>' + Math.round(total).toLocaleString('en-US') + '</b></div></div>' +
    '<div class="foot-actions">' +
    '<button class="btn danger-soft" data-act="delete-order" data-id="' + esc(order.id) + '">刪除整筆</button>' +
    '<button class="btn" data-act="ed-cancel">取消</button>' +
    '<button class="btn primary foot-checkout" data-act="ed-save"' + (changed && pv.ok ? '' : ' disabled') + '>儲存修改</button></div>' +
    '</div></div></div>';
}

function editAvailable(id) {
  const pv = editPreview();
  return Inventory.availableStyle(id, pv.remaining || {}, Inventory.cartUsage(S.editing.draft, S.data.badgeSets));
}

function closeEditor() {
  S.editing = null;
  render();
}

Object.assign(ACTIONS, {
  'stats-mode': function (el) {
    S.statsMode = el.dataset.v === 'orders' ? 'orders' : 'stats';
    render();
  },

  /** 銷售頁的「紀錄」：打開目前場次的訂單紀錄 */
  'open-log': function () {
    const ev = currentEvent();
    if (ev) S.statsEventId = ev.id;
    S.statsMode = 'orders';
    S.orderOpen = false;
    ACTIONS.go({ dataset: { view: 'summary' } });
  },

  'edit-order': function (el) {
    const order = orderById(el.dataset.id);
    if (!order) return;
    S.editing = { orderId: order.id, draft: StallData.orderDraft(S.data, order), tab: S.sellTab };
    render();
  },

  'ed-tab': function (el) {
    S.editing.tab = el.dataset.tab;
    render();
  },

  'ed-add': function (el) {
    const id = el.dataset.sid;
    if (StallData.isHiddenStyle(S.data, id)) {            // 舊訂單裡原有的數量可以保留或減少，不能再增加
      toast('這個贈品已停止追蹤，不能再增加');
      return;
    }
    if (editAvailable(id) < 1) {
      toast('庫存不足');
      return;
    }
    bump(S.editing.draft.styles, id, 1);
    render();
  },
  'ed-style-plus': function (el) { ACTIONS['ed-add']({ dataset: { sid: el.dataset.id } }); },
  'ed-style-minus': function (el) {
    bump(S.editing.draft.styles, el.dataset.id, -1);
    editTrimGifts();
    render();
  },

  'ed-add-set': function (el) {
    const set = setById(el.dataset.set);
    if (!set) return;
    const pv = editPreview();
    const st = Inventory.setStatus(set, pv.remaining || {}, Inventory.cartUsage(S.editing.draft, S.data.badgeSets), allStyleIds());
    if (!st.ok) {
      toast(st.missing.length ? '組合含已刪除款式，請先編輯組合' : '組合內有款式庫存不足');
      return;
    }
    bump(S.editing.draft.sets, set.id, 1);
    render();
  },
  'ed-set-plus': function (el) { ACTIONS['ed-add-set']({ dataset: { set: el.dataset.id } }); },
  'ed-set-minus': function (el) {
    bump(S.editing.draft.sets, el.dataset.id, -1);
    editTrimGifts();
    render();
  },

  'ed-gift': function (el) {
    const id = el.dataset.sid;
    if (editGiftOver() >= 0) return;
    if (editAvailable(id) < 1) {
      toast('這款已無庫存');
      return;
    }
    bump(S.editing.draft.gifts, id, 1);
    render();
  },
  'ed-gift-plus': function (el) { ACTIONS['ed-gift']({ dataset: { sid: el.dataset.id } }); },
  'ed-gift-minus': function (el) {
    bump(S.editing.draft.gifts, el.dataset.id, -1);
    render();
  },

  'ed-drop-locked': function (el) {
    S.editing.draft.locked.splice(Number(el.dataset.idx), 1);
    editTrimGifts();
    render();
  },

  'ed-cancel': async function () {
    if (!S.editing) return;
    const pv = editPreview();
    if (!(pv.ok && !pv.changed)) {
      const ok = await ask({ title: '放棄修改', message: '這筆訂單的修改還沒儲存，確定要放棄嗎？', ok: '放棄修改', cancel: '繼續修改', danger: true });
      if (!ok) return;
    }
    closeEditor();
  },

  'ed-save': async function () {
    const e = S.editing;
    if (!e) return;
    const pv = editPreview();
    if (pv.ok && !pv.changed) {
      closeEditor();
      toast('沒有變更');
      return;
    }
    if (!pv.ok) {
      render();                       // 原因顯示在合計上方
      return;
    }
    if (pv.chosen < pv.allowed && giftProduct()) {
      const go = await ask({
        title: '還有贈品沒選',
        message: '修改後可選滿額贈 ' + pv.allowed + ' 個，目前選了 ' + pv.chosen + ' 個。要略過剩下的 ' + (pv.allowed - pv.chosen) + ' 個直接儲存嗎？',
        ok: '略過並儲存', cancel: '回去選贈品'
      });
      if (!go) return;
    }
    const before = Number(orderById(e.orderId).total) || 0;
    const result = StallData.applyOrderEdit(S.data, e.orderId, e.draft);
    if (!result.ok) {
      render();
      toast('無法儲存，請看下方說明');
      return;
    }
    save();
    S.editing = null;
    render();
    const diff = result.order.total - before;
    toast('已修改訂單 ' + money(result.order.total) + (diff > 0 ? '（補收 ' + money(diff) + '）' : (diff < 0 ? '（退 ' + money(-diff) + '）' : '')));
  },

  'delete-order': async function (el) {
    const order = orderById(el.dataset.id);
    if (!order) return;
    const lines = orderLines(order);
    const ok = await ask({
      title: '刪除整筆訂單',
      message: fmtShortTime(order.time) + '　' + money(order.total) + '\n' + lines.bought.concat(lines.give.length ? ['送：' + lines.give.join('・')] : []).join('\n') +
        '\n刪除後庫存會加回，統計也會扣掉這筆。無法復原。',
      ok: '刪除這筆', danger: true
    });
    if (!ok) return;
    StallData.removeOrder(S.data, order.id);
    save();
    S.editing = null;
    render();
    toast('已刪除訂單，庫存已加回');
  }
});
