/*
 * js/sell.js — 銷售畫面：類別分頁、款式磚塊、徽章8入組、訂單面板、滿額贈、結帳、復原
 * 計價一律呼叫 Pricing（pricing.js），庫存一律呼叫 Inventory（inventory.js）。
 */
'use strict';

/* ---------- 計算 ---------- */

function cartTotals() {
  return Pricing.priceOrder(S.data.products, S.cart.styles, S.data.badgeSets, S.cart.sets);
}

function giftProduct() {
  const cfg = S.data.settings.freeGift;
  return cfg && cfg.enabled ? productById(cfg.productId) : null;
}

function giftAllowed(total) {
  return giftProduct() ? Pricing.giftCount(total, S.data.settings.freeGift) : 0;
}

function giftChosen() {
  return sum(Object.values(S.cart.gifts));
}

/** 金額變少時，把超出可選數量的贈品從最後選的開始移除 */
function trimGifts() {
  let over = giftChosen() - giftAllowed(cartTotals().total);
  const ids = Object.keys(S.cart.gifts).reverse();
  for (let i = 0; i < ids.length && over > 0; i++) {
    const take = Math.min(over, S.cart.gifts[ids[i]]);
    S.cart.gifts[ids[i]] -= take;
    over -= take;
    if (!S.cart.gifts[ids[i]]) delete S.cart.gifts[ids[i]];
  }
}

function cartCount() {
  return sum(Object.values(S.cart.styles)) + sum(Object.values(S.cart.sets)) + giftChosen();
}

function sellTabs() {
  const tabs = [];
  S.data.products.forEach(function (p) {
    if (p.kind === 'freebie') return;
    tabs.push({ id: p.id, label: p.short || p.name });
    if (p.id === 'badge' || (S.data.badgeSets.length && p.id === (S.data.badgeSets[0].productId || 'badge'))) {
      if (!tabs.some(function (t) { return t.id === 'sets'; })) tabs.push({ id: 'sets', label: '徽章8入組' });
    }
  });
  if (!tabs.some(function (t) { return t.id === 'sets'; })) tabs.push({ id: 'sets', label: '徽章8入組' });
  if (S.data.products.some(function (p) { return p.kind === 'freebie'; })) tabs.push({ id: 'freebies', label: '贈品' });
  return tabs;
}

/* ---------- 畫面 ---------- */

function renderSell() {
  const ev = currentEvent();
  if (!ev) {
    return '<div class="card empty-state"><h2 class="pill">沒有進行中的場次</h2>' +
      '<p>請到「場次」分頁開始新場次並設定起始庫存。</p>' +
      '<button class="btn primary" data-act="go" data-view="sessions">前往場次</button></div>';
  }
  const tabs = sellTabs();
  if (!tabs.some(function (t) { return t.id === S.sellTab; })) S.sellTab = tabs[0] ? tabs[0].id : 'sets';
  const ctx = { rem: remainingNow(), usage: cartUsage(), low: Number(S.data.settings.low) || 0 };
  let body;
  if (S.sellTab === 'sets') body = renderSetsPanel(ctx);
  else if (S.sellTab === 'freebies') body = renderFreebiePanel(ctx);
  else body = renderProductPanel(productById(S.sellTab), ctx);

  return '<div class="sell ' + (S.orderOpen ? 'order-open' : '') + '">' +
    '<section class="sell-main">' +
    '<div class="cat-tabs" role="tablist">' + tabs.map(function (t) {
      return '<button role="tab" class="cat-tab ' + (t.id === S.sellTab ? 'active' : '') + '" data-act="tab" data-tab="' + esc(t.id) + '">' + esc(t.label) + '</button>';
    }).join('') + '</div>' + body + '</section>' +
    (S.orderOpen ? '<button class="order-backdrop" data-act="toggle-order" aria-label="收合訂單"></button>' : '') +
    '<aside class="order" aria-label="目前訂單">' + renderOrder(ctx) + '</aside></div>';
}

function ruleTags(p) {
  const unit = p.unit || '個';
  return (p.rules || []).map(function (r) {
    return '<span class="tag">' + (r.distinct ? '全款' : '任選') + r.qty + unit + ' ' + money(r.price) + '</span>';
  }).join('');
}

function styleTile(s, ctx) {
  const left = ctx.rem[s.id] || 0;
  const inCart = ctx.usage[s.id] || 0;
  const after = left - inCart;
  const count = S.cart.styles[s.id] || 0;
  const soldOut = left <= 0;
  const full = !soldOut && after <= 0;
  const low = !soldOut && after > 0 && after <= ctx.low;
  const cls = ['tile', soldOut ? 'sold' : '', full ? 'full' : '', low ? 'low' : ''].join(' ');
  const status = soldOut ? '<span class="stamp">售完</span>' : (full ? '已全選' : '剩 ' + after);
  return '<button class="' + cls + '" style="--tile:' + esc(s.color || '#fff0f5') + '" data-act="add" data-sid="' + esc(s.id) + '"' +
    (soldOut || full ? ' disabled' : '') + ' aria-label="' + esc(s.name) + '，' + (soldOut ? '售完' : '剩 ' + after) + '">' +
    '<strong class="tile-name">' + esc(s.name) + '</strong><span class="tile-left">' + status + '</span>' +
    (count ? '<b class="bubble">' + count + '</b>' : '') + '</button>';
}

function styleTiles(p, ctx) {
  let html = '';
  let last = null;
  let open = false;
  p.styles.forEach(function (s) {
    const group = s.group || '';
    if (group !== last) {
      if (open) html += '</div>';
      if (group) html += '<h3 class="group-title">' + esc(group) + '</h3>';
      html += '<div class="tiles">';
      open = true;
      last = group;
    }
    html += styleTile(s, ctx);
  });
  if (open) html += '</div>';
  return html || '<p class="muted">這個商品還沒有款式，請到「商品」分頁新增。</p>';
}

function productLeft(p, ctx) {
  return sum(p.styles, function (s) { return Math.max(0, ctx.rem[s.id] || 0); });
}

function renderProductPanel(p, ctx) {
  if (!p) return '<div class="card">找不到商品。</div>';
  const cfg = S.data.settings.freeGift;
  const giftNote = cfg.enabled && cfg.productId === p.id
    ? '<div class="heart-tag" title="滿額贈">' + ICONS.heart + '<span>單筆滿 ' + money(cfg.threshold) + '<br>即贈一個</span></div>'
    : '';
  const setLink = p.id === 'badge'
    ? '<button class="btn soft set-link" data-act="tab" data-tab="sets">徽章8入組 ' + money(S.data.badgeSets[0] ? S.data.badgeSets[0].price : 180) + ' →</button>'
    : '';
  return '<div class="card cat-card">' +
    '<div class="cat-head"><img class="thumb" src="' + esc(p.img) + '" alt="">' +
    '<div class="cat-info"><h2 class="pill">' + esc(p.name) + '</h2>' +
    '<p class="cat-price">' + (p.kind === 'freebie' ? '無料' : money(p.price) + '<small>／' + esc(p.unit || '個') + '</small>') + '</p>' +
    (p.note ? '<p class="cat-note">（' + esc(p.note) + '）</p>' : '') +
    '<div class="rule-tags">' + ruleTags(p) + '</div></div>' +
    '<div class="cat-side"><div class="left-box"><small>本類別剩餘</small><b>' + productLeft(p, ctx) + '</b></div>' + giftNote + '</div></div>' +
    setLink + '<div class="flower-line" aria-hidden="true"></div>' + styleTiles(p, ctx) + '</div>';
}

function renderFreebiePanel(ctx) {
  const list = S.data.products.filter(function (p) { return p.kind === 'freebie'; });
  return list.map(function (p) {
    return '<div class="card cat-card">' +
      '<div class="cat-head"><img class="thumb" src="' + esc(p.img) + '" alt="">' +
      '<div class="cat-info"><h2 class="pill">' + esc(p.name) + '</h2><p class="cat-price">無料</p>' +
      (p.note ? '<p class="cat-note">（' + esc(p.note) + '）</p>' : '') + '</div>' +
      '<div class="cat-side"><div class="left-box"><small>剩餘</small><b>' + productLeft(p, ctx) + '</b></div></div></div>' +
      '<div class="flower-line" aria-hidden="true"></div>' + styleTiles(p, ctx) + '</div>';
  }).join('') || '<div class="card">沒有贈品商品。</div>';
}

function setStyleNames(set) {
  return set.styleIds.map(function (id) {
    const f = findStyle(id);
    return f ? f.style.name : '（已刪除）';
  });
}

function renderSetsPanel(ctx) {
  const sets = S.data.badgeSets;
  const existing = allStyleIds();
  const src = productById('badge');
  const tiles = sets.map(function (set) {
    const st = Inventory.setStatus(set, ctx.rem, ctx.usage, existing);
    const count = S.cart.sets[set.id] || 0;
    let status;
    if (st.missing.length) status = '<span class="warn">含已刪除款式</span>';
    else if (st.soldOut.length) {
      const names = st.soldOut.map(styleLabel);
      const allZero = st.soldOut.every(function (id) { return (ctx.rem[id] || 0) <= 0; });
      status = '<span class="warn">' + esc(names.slice(0, 2).join('、') + (names.length > 2 ? ' 等' : '')) + (allZero ? ' 已售完' : ' 已全選') + '</span>';
    } else status = '可售 ' + st.available + ' 組';
    const low = st.ok && st.available <= ctx.low;
    return '<button class="tile set-tile ' + (st.ok ? '' : 'sold') + (low ? ' low' : '') + '" data-act="add-set" data-set="' + esc(set.id) + '"' + (st.ok ? '' : ' disabled') + '>' +
      '<strong class="tile-name">' + esc(set.name) + '</strong>' +
      '<span class="set-price">' + money(set.price) + '</span>' +
      '<span class="set-styles">' + esc(summarizeNames(setStyleNames(set))) + '</span>' +
      '<span class="tile-left">' + status + '</span>' +
      (count ? '<b class="bubble">' + count + '</b>' : '') + '</button>';
  }).join('');
  return '<div class="card cat-card">' +
    '<div class="cat-head"><img class="thumb" src="' + esc(src ? src.img : 'img/badge.jpg') + '" alt="">' +
    '<div class="cat-info"><h2 class="pill">徽章 8 入組</h2>' +
    '<p class="cat-price">' + money(sets[0] ? sets[0].price : 180) + '<small>／組</small></p>' +
    '<p class="cat-note">（自訂配款・從單顆徽章庫存扣・不參與任選優惠）</p></div>' +
    '<div class="cat-side"><button class="btn soft" data-act="go" data-view="products" data-open="badge">管理組合</button></div></div>' +
    '<div class="flower-line" aria-hidden="true"></div>' +
    (tiles ? '<div class="tiles set-tiles">' + tiles + '</div>' : '<p class="muted">還沒有組合，請到「商品」分頁的小徽章底下新增。</p>') +
    '</div>';
}

function stepper(act, id, value, label) {
  return '<div class="stepper">' +
    '<button class="step" data-act="' + act + '-minus" data-id="' + esc(id) + '" aria-label="減少 ' + esc(label) + '">' + ICONS.minus + '</button>' +
    '<b class="step-qty">' + value + '</b>' +
    '<button class="step" data-act="' + act + '-plus" data-id="' + esc(id) + '" aria-label="增加 ' + esc(label) + '">' + ICONS.plus + '</button></div>';
}

function renderOrder(ctx) {
  const t = cartTotals();
  const allowed = giftAllowed(t.total);
  const chosen = giftChosen();
  const count = cartCount();
  const lastOrder = eventOrders(currentEvent()).slice(-1)[0];

  const groups = t.rows.map(function (row) {
    const p = row.product;
    const r = row.result;
    const lines = p.styles.filter(function (s) { return S.cart.styles[s.id]; }).map(function (s) {
      return '<div class="order-row"><span class="order-name">' + esc(s.name) + '</span>' + stepper('style', s.id, S.cart.styles[s.id], s.name) + '</div>';
    }).join('');
    const price = r.discount
      ? '<div class="order-sub"><span>原價 ' + money(r.subtotal) + ' → <b>' + money(r.total) + '</b></span><span class="minus">組合優惠 −' + money(r.discount) + '</span></div>' +
        '<div class="bundle-detail">' + esc(r.detail) + '</div>'
      : '<div class="order-sub"><span>' + (p.kind === 'freebie' ? '無料' : r.quantity + ' ' + esc(p.unit || '個') + ' × ' + money(p.price)) + '</span><b>' + money(r.total) + '</b></div>';
    return '<div class="order-group"><h3>' + esc(p.short || p.name) + '</h3>' + lines + price + '</div>';
  }).join('');

  const setGroup = t.setRows.length
    ? '<div class="order-group"><h3>徽章8入組</h3>' + t.setRows.map(function (row) {
      return '<div class="order-row"><span class="order-name">' + esc(row.set.name) + '<small>' + esc(summarizeNames(setStyleNames(row.set))) + '</small></span>' +
        stepper('set', row.set.id, row.qty, row.set.name) + '</div>';
    }).join('') + '<div class="order-sub"><span>固定價 ' + money(t.setRows[0].unitPrice) + '／組・不參與任選優惠</span><b>' + money(sum(t.setRows, function (r) { return r.total; })) + '</b></div></div>'
    : '';

  let giftBox = '';
  const gp = giftProduct();
  if (gp && (allowed > 0 || chosen > 0)) {
    giftBox = '<div class="gift-box">' +
      '<div class="gift-head"><div class="heart-tag small">' + ICONS.heart + '<span>滿額贈</span></div>' +
      '<div><b>可選贈品 ' + allowed + ' 個</b><small>（已選 ' + chosen + '・' + esc(gp.short || gp.name) + ' 任選）</small></div></div>' +
      '<div class="gift-tiles">' + gp.styles.map(function (s) {
        const left = (ctx.rem[s.id] || 0) - (ctx.usage[s.id] || 0);
        const disabled = chosen >= allowed || left <= 0;
        const n = S.cart.gifts[s.id] || 0;
        return '<button class="gift-tile ' + (n ? 'picked' : '') + '" style="--tile:' + esc(s.color) + '" data-act="gift" data-sid="' + esc(s.id) + '"' + (disabled ? ' disabled' : '') + '>' +
          '<strong>' + esc(s.name) + '</strong><small>' + ((ctx.rem[s.id] || 0) <= 0 ? '售完' : '剩 ' + Math.max(0, left)) + '</small>' +
          (n ? '<b class="bubble">' + n + '</b>' : '') + '</button>';
      }).join('') + '</div>' +
      Object.keys(S.cart.gifts).map(function (id) {
        return '<div class="order-row gift-row"><span class="order-name"><span class="free-tag">贈</span>' + esc(styleLabel(id)) + '</span>' +
          '<span class="free-price">NT$0</span>' + stepper('gift', id, S.cart.gifts[id], styleLabel(id)) + '</div>';
      }).join('') + '</div>';
  }

  const empty = !groups && !setGroup;
  return '<div class="order-bar">' +
    '<button class="bar-sum" data-act="toggle-order" aria-expanded="' + (S.orderOpen ? 'true' : 'false') + '">' +
    (S.orderOpen ? ICONS.down : ICONS.up) + '<span><b>' + count + '</b> 件 ｜ 應付 <b class="bar-total">' + money(t.total) + '</b></span>' +
    (allowed ? '<span class="bar-gift">贈 ' + chosen + '/' + allowed + '</span>' : '') + '</button>' +
    '<button class="btn primary bar-checkout" data-act="checkout"' + (count ? '' : ' disabled') + '>結帳</button></div>' +
    '<div class="order-body">' +
    '<div class="order-scroll">' +
    '<h2 class="pill">目前訂單</h2>' +
    (empty && !giftBox ? '<p class="muted order-empty">點選左邊的款式磚塊，開始記錄這一筆。</p>' : groups + setGroup + giftBox) +
    '</div>' +
    '<div class="order-foot">' +
    '<div class="totals"><div><span>小計</span><b>' + money(t.subtotal) + '</b></div>' +
    '<div class="minus"><span>組合優惠</span><b>−' + money(t.discount) + '</b></div>' +
    '<div class="grand"><span>應付合計</span><b>' + money(t.total) + '</b></div></div>' +
    '<button class="btn primary big" data-act="checkout"' + (count ? '' : ' disabled') + '>結帳 ' + money(t.total) + '</button>' +
    '<div class="order-actions"><button class="btn" data-act="clear-cart"' + (count ? '' : ' disabled') + '>清空訂單</button>' +
    '<button class="btn" data-act="undo"' + (lastOrder ? '' : ' disabled') + '>' + ICONS.undo + ' 復原上一筆</button></div>' +
    '</div></div>';
}

/* ---------- 動作 ---------- */

function bump(map, id, delta) {
  map[id] = (map[id] || 0) + delta;
  if (map[id] <= 0) delete map[id];
}

Object.assign(ACTIONS, {
  tab: function (el) {
    S.sellTab = el.dataset.tab;
    render();
    window.scrollTo({ top: 0 });
  },

  add: function (el) {
    const id = el.dataset.sid;
    if (Inventory.availableStyle(id, remainingNow(), cartUsage()) < 1) {
      toast('庫存不足');
      return;
    }
    bump(S.cart.styles, id, 1);
    render();
  },

  'style-plus': function (el) { ACTIONS.add({ dataset: { sid: el.dataset.id } }); },
  'style-minus': function (el) {
    bump(S.cart.styles, el.dataset.id, -1);
    trimGifts();
    render();
  },

  'add-set': function (el) {
    const set = setById(el.dataset.set);
    if (!set) return;
    const st = Inventory.setStatus(set, remainingNow(), cartUsage(), allStyleIds());
    if (!st.ok) {
      toast(st.missing.length ? '組合含已刪除款式，請先編輯組合' : '組合內有款式已售完');
      return;
    }
    bump(S.cart.sets, set.id, 1);
    render();
  },
  'set-plus': function (el) { ACTIONS['add-set']({ dataset: { set: el.dataset.id } }); },
  'set-minus': function (el) {
    bump(S.cart.sets, el.dataset.id, -1);
    trimGifts();
    render();
  },

  gift: function (el) {
    const id = el.dataset.sid;
    if (giftChosen() >= giftAllowed(cartTotals().total)) return;
    if (Inventory.availableStyle(id, remainingNow(), cartUsage()) < 1) {
      toast('這款已無庫存');
      return;
    }
    bump(S.cart.gifts, id, 1);
    render();
  },
  'gift-plus': function (el) { ACTIONS.gift({ dataset: { sid: el.dataset.id } }); },
  'gift-minus': function (el) {
    bump(S.cart.gifts, el.dataset.id, -1);
    render();
  },

  'toggle-order': function () {
    S.orderOpen = !S.orderOpen;
    render();
  },

  'clear-cart': function () {
    S.cart = emptyCart();
    render();
  },

  checkout: async function () {
    const ev = currentEvent();
    if (!ev) return;
    if (!cartCount()) {
      toast('請先選擇商品');
      return;
    }
    const rem = remainingNow();
    const short = Inventory.checkCart(S.cart, S.data.badgeSets, rem);
    if (short.length) {
      await alertBox('庫存不足', short.map(function (x) {
        return x.setId ? '組合已不存在' : styleLabel(x.styleId) + '：需要 ' + x.need + '，剩 ' + x.left;
      }).join('；') + '。請調整訂單。');
      return;
    }
    const t = cartTotals();
    const allowed = giftAllowed(t.total);
    const chosen = giftChosen();
    if (chosen < allowed) {
      const go = await ask({
        title: '還有贈品沒選',
        message: '這筆可選滿額贈 ' + allowed + ' 個，目前選了 ' + chosen + ' 個。要略過剩下的 ' + (allowed - chosen) + ' 個直接結帳嗎？',
        ok: '略過並結帳', cancel: '回去選贈品'
      });
      if (!go) {
        S.orderOpen = true;
        render();
        return;
      }
    }
    const order = StallData.buildOrder(S.data, {
      eventId: ev.id, styles: S.cart.styles, sets: S.cart.sets, gifts: S.cart.gifts, time: new Date().toISOString()
    });
    S.data.orders.push(order);
    save();
    S.cart = emptyCart();
    S.orderOpen = false;
    render();
    toast(order.freebieOnly ? '已記錄贈品發放' : '已結帳 ' + money(order.total));
  },

  undo: async function () {
    const ev = currentEvent();
    const last = eventOrders(ev).slice(-1)[0];
    if (!last) {
      toast('本場還沒有結帳紀錄');
      return;
    }
    const lines = last.items.map(function (i) {
      return (i.type === 'set' ? i.setName : i.styleName) + ' ×' + i.qty + (i.free ? '（贈）' : '');
    }).join('、');
    const ok = await ask({
      title: '復原上一筆結帳',
      message: fmtShortTime(last.time) + '　' + money(last.total) + '\n' + lines + '\n復原後庫存會加回。',
      ok: '復原', danger: true
    });
    if (!ok) return;
    S.data.orders = S.data.orders.filter(function (o) { return o.id !== last.id; });
    save();
    render();
    toast('已復原上一筆');
  }
});
