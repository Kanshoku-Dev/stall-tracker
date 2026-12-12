/*
 * js/sell.js — 銷售畫面：類別分頁、款式磚塊、徽章8入組、訂單面板（寬螢幕右側欄／窄螢幕浮動按鈕＋覆蓋層）、滿額贈、結帳、復原
 * 計價一律呼叫 Pricing（pricing.js），庫存一律呼叫 Inventory（inventory.js）。
 */
'use strict';

/* ---------- 計算 ---------- */

function cartTotals(cart) {
  cart = cart || S.cart;
  return Pricing.priceOrder(S.data.products, cart.styles, S.data.badgeSets, cart.sets);
}

function giftProduct() {
  const cfg = S.data.settings.freeGift;
  return cfg && cfg.enabled ? productById(cfg.productId) : null;
}

function giftAllowed(total) {
  return giftProduct() ? Pricing.giftCount(total, S.data.settings.freeGift) : 0;
}

function giftChosen(cart) {
  return sum(Object.values((cart || S.cart).gifts));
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
  const shown = shownProducts();
  shown.forEach(function (p) {
    if (p.kind === 'freebie') return;
    tabs.push({ id: p.id, label: p.short || p.name });
    if (p.id === 'badge' || (S.data.badgeSets.length && p.id === (S.data.badgeSets[0].productId || 'badge'))) {
      if (!tabs.some(function (t) { return t.id === 'sets'; })) tabs.push({ id: 'sets', label: '徽章8入組' });
    }
  });
  if (!tabs.some(function (t) { return t.id === 'sets'; })) tabs.push({ id: 'sets', label: '徽章8入組' });
  // 沒有任何（未隱藏的）無料贈品時，不顯示「贈品」分頁
  if (shown.some(function (p) { return p.kind === 'freebie'; })) tabs.push({ id: 'freebies', label: '贈品' });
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

  const detail = orderDetail(S.cart, ctx);
  const count = cartCount();

  return '<div class="sell ' + (S.orderOpen ? 'order-open' : '') + '">' +
    '<section class="sell-main">' +
    '<div class="cat-tabs" role="tablist">' + tabs.map(function (t) {
      return '<button role="tab" class="cat-tab ' + (t.id === S.sellTab ? 'active' : '') + '" data-act="tab" data-tab="' + esc(t.id) + '">' + esc(t.label) + '</button>';
    }).join('') + '</div>' + body + '</section>' +
    renderFab(detail, count) +
    (S.orderOpen ? '<button class="order-backdrop" data-act="toggle-order" aria-label="關閉訂單"></button>' : '') +
    '<aside class="order" aria-label="目前訂單">' + renderOrder(detail, count) + '</aside></div>';
}

function ruleTags(p) {
  const unit = p.unit || '個';
  return (p.rules || []).map(function (r) {
    return '<span class="tag">' + (r.distinct ? '全款' : '任選') + r.qty + unit + ' ' + money(r.price) + '</span>';
  }).join('');
}

/** 款式照片載入失敗：拿掉圖片，退回原本的淡色底 + 款名。 */
function styleImgFailed(img) {
  const tile = img.closest('.tile, .gift-tile, .pick, .set-row');
  if (tile) tile.classList.remove('has-img');
  img.remove();
}

function styleTile(s, ctx) {
  const left = ctx.rem[s.id] || 0;
  const inCart = ctx.usage[s.id] || 0;
  const after = left - inCart;
  const count = S.cart.styles[s.id] || 0;
  const soldOut = left <= 0;
  const full = !soldOut && after <= 0;
  const low = !soldOut && after > 0 && after <= ctx.low;
  const img = StallData.styleImg(s);
  const cls = ['tile', img ? 'has-img' : '', soldOut ? 'sold' : '', full ? 'full' : '', low ? 'low' : ''].join(' ');
  const status = soldOut ? '<span class="stamp">售完</span>' : (full ? '已全選' : '剩 ' + after);
  return '<button class="' + cls + '" style="--tile:' + esc(s.color || '#fff0f5') + '" data-act="add" data-sid="' + esc(s.id) + '"' +
    (soldOut || full ? ' disabled' : '') + ' aria-label="' + esc(s.name) + '，' + (soldOut ? '售完' : '剩 ' + after) + '">' +
    (img ? '<img class="tile-img" src="' + esc(img) + '" alt="" draggable="false" onerror="styleImgFailed(this)">' : '') +
    '<strong class="tile-name">' + nameHtml(s.name) + '</strong><span class="tile-left">' + status + '</span>' +
    (count ? '<b class="bubble">' + count + '</b>' : '') + '</button>';
}

/** 全選按鈕最少要有幾款才出現（1、2 款的類別直接點磚塊就好）。 */
const PICK_ALL_MIN = 3;

/**
 * 「全選（每款各 1）」按鈕：範圍是一個類別，或類別裡的一組（原色／異色）。
 * 放在磚塊上方的標題列、次要樣式，離磚塊有距離不易誤觸；點了之後提示可以「復原」。
 */
function pickAllButton(p, group, styles, ctx) {
  if (p.kind === 'freebie' || styles.length < PICK_ALL_MIN) return '';
  const plan = Inventory.selectAllPlan(styles, ctx.rem, ctx.usage);
  const none = !plan.add.length;
  const scope = group ? '全選' + group : '全選';
  return '<button class="btn pick-all" data-act="pick-all" data-pid="' + esc(p.id) + '" data-group="' + esc(group) + '"' + (none ? ' disabled' : '') +
    ' aria-label="' + esc(scope + '：' + (group || p.short || p.name) + '有庫存的 ' + plan.add.length + ' 款各加 1 個') + '">' +
    '<span class="pa-main">' + esc(scope) + '</span><span class="pa-sub">' + (none ? '（已無庫存）' : '（每款各 1）') + '</span></button>';
}

function styleTiles(p, ctx) {
  let html = '';
  let last = null;
  let open = false;
  p.styles.forEach(function (s) {
    const group = s.group || '';
    if (group !== last) {
      if (open) html += '</div>';
      const inGroup = p.styles.filter(function (x) { return (x.group || '') === group; });
      const btn = pickAllButton(p, group, inGroup, ctx);
      if (group) html += '<div class="group-row"><h3 class="group-title">' + esc(group) + '</h3>' + btn + '</div>';
      else if (btn) html += '<div class="group-row no-title">' + btn + '</div>';
      html += '<div class="tiles' + (inGroup.some(function (x) { return StallData.styleImg(x); }) ? ' photo-tiles' : '') + '">';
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
  const list = shownProducts().filter(function (p) { return p.kind === 'freebie'; });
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
    const soldOut = st.left <= 0;                          // 八入組自己的庫存賣完了
    const full = !soldOut && st.available <= 0 && !st.missing.length;   // 剩下的都在這筆訂單裡了
    let status;
    if (st.missing.length) status = '<span class="warn">含已刪除款式</span>';
    else if (soldOut) status = '<span class="stamp">售完</span>';
    else if (full) status = '已全選';
    else status = '剩 ' + st.available + ' 組';
    const low = st.ok && st.available <= ctx.low;
    const simg = StallData.setImg(set);
    return '<button class="tile set-tile ' + (simg ? 'has-img ' : '') + (st.ok ? '' : (full ? 'full' : 'sold')) + (low ? ' low' : '') + '" data-act="add-set" data-set="' + esc(set.id) + '"' + (st.ok ? '' : ' disabled') +
      ' aria-label="' + esc(set.name) + '，' + (st.ok ? '剩 ' + st.available + ' 組' : (soldOut ? '售完' : '不能加入')) + '">' +
      (simg ? '<img class="set-img" src="' + esc(simg) + '" alt="" draggable="false" onerror="styleImgFailed(this)">' : '') +
      '<span class="set-left-chip" aria-hidden="true">' + (st.missing.length ? '不能賣' : (soldOut ? '售完' : (full ? '已全選' : '剩 ' + st.available + ' 組'))) + '</span>' +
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
    '<p class="cat-note">（事先包好・八入組自己的庫存・不扣單顆徽章・不參與任選優惠）</p></div>' +
    '<div class="cat-side"><div class="left-box"><small>八入組剩餘</small><b>' +
    sum(sets, function (set) { return Math.max(0, (ctx.rem[set.id] || 0) - (ctx.usage[set.id] || 0)); }) + '</b></div><button class="btn soft" data-act="go" data-view="products" data-open="badge">管理組合</button></div></div>' +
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

/** 算式一行：最終金額（f.total）用大字強調。f 來自 Pricing.productFormula / setFormula。 */
function formulaLine(f) {
  return '<p class="formula"><span class="f-lead">' + esc(f.lead) + '</span><b class="f-total">' + f.total + '</b></p>';
}

/** 款式／贈品的一格：名稱 + −/＋ */
function qtyChip(act, id, qty, name, extraClass, tag) {
  const f = findStyle(id);
  const img = f ? StallData.styleImg(f.style) : '';
  return '<div class="qchip ' + (extraClass || '') + '">' +
    (img ? '<img class="qchip-img" src="' + esc(img) + '" alt="" onerror="styleImgFailed(this)">' : '') +
    '<span class="qchip-name">' + (tag ? '<span class="free-tag">' + esc(tag) + '</span>' : '') + '<span class="qn">' + nameHtml(name) + '</span></span>' +
    stepper(act, id, qty, name) + '</div>';
}

/** 「要送什麼」清單：滿額贈（依應送數量）＋ 無料贈品 */
function giveItems(t, allowed, cart) {
  cart = cart || S.cart;
  const items = [];
  const gp = giftProduct();
  if (gp && allowed > 0) items.push({ name: gp.short || gp.name, qty: allowed, note: '滿額贈' });
  t.rows.forEach(function (row) {
    if (row.product.kind !== 'freebie') return;
    row.product.styles.forEach(function (s) {
      if (cart.styles[s.id]) items.push({ name: s.name, qty: cart.styles[s.id], note: '' });
    });
  });
  return items;
}

function giveText(items) {
  return items.map(function (i) { return i.name + ' ×' + i.qty + (i.note ? '（' + i.note + '）' : ''); }).join('・');
}

/**
 * 訂單明細（買了什麼／要送什麼）。目前訂單面板與「修改訂單」畫面共用。
 * @param cart {styles, sets, gifts}
 * @param o {rem, usage, prefix:動作名稱前綴（修改畫面用 'ed-'）, extraTotal:另外計入的金額, extraGifts:另外計入的贈品數}
 * @returns {t, total, allowed, chosen, items, bought, give}
 */
function orderDetail(cart, o) {
  const pre = o.prefix || '';
  const t = cartTotals(cart);
  const total = t.total + (o.extraTotal || 0);
  const allowed = giftAllowed(total);
  const chosen = giftChosen(cart) + (o.extraGifts || 0);
  const gp = giftProduct();
  const cfg = S.data.settings.freeGift;

  /* ---- 買了什麼 ---- */
  const groups = t.rows.filter(function (row) { return row.product.kind !== 'freebie'; }).map(function (row) {
    const p = row.product;
    const chips = p.styles.filter(function (s) { return cart.styles[s.id]; }).map(function (s) {
      return qtyChip(pre + 'style', s.id, cart.styles[s.id], s.name);
    }).join('');
    return '<div class="order-group">' + formulaLine(Pricing.productFormula(p, row.result)) +
      '<div class="qchips">' + chips + '</div></div>';
  }).join('');

  const setGroup = t.setRows.map(function (row) {
    return '<div class="order-group set-group">' +
      '<div class="set-line">' + formulaLine(Pricing.setFormula(row)) + stepper(pre + 'set', row.set.id, row.qty, row.set.name) + '</div>' +
      '<p class="set-note">徽章8入組（' + esc(summarizeNames(setStyleNames(row.set))) + '）・固定價・不參與任選優惠</p></div>';
  }).join('');

  /* ---- 要送什麼 ---- */
  const items = giveItems(t, allowed, cart);
  const freebieChips = t.rows.filter(function (row) { return row.product.kind === 'freebie'; }).map(function (row) {
    return row.product.styles.filter(function (s) { return cart.styles[s.id]; }).map(function (s) {
      return qtyChip(pre + 'style', s.id, cart.styles[s.id], s.name, 'give-chip stack', '無料');
    }).join('');
  }).join('');
  const giftChips = Object.keys(cart.gifts).map(function (id) {
    return qtyChip(pre + 'gift', id, cart.gifts[id], styleLabel(id), 'give-chip', '贈');
  }).join('');
  const giftName = gp ? esc(gp.short || gp.name) : '';
  const none = gp
    ? '<p class="give-none">未達 ' + money(cfg.threshold) + '，不送' + giftName + '（再買 ' + money(Pricing.giftShortfall(total, cfg)) + ' 送 1 個）</p>'
    : '';

  let give = '';
  if (gp && (allowed > 0 || chosen > 0)) {
    const done = chosen >= allowed;
    give = '<div class="give-box">' +
      '<div class="give-head"><div class="give-heart">' + ICONS.heart + '<b>' + allowed + '</b></div>' +
      '<div class="give-title">要送 <b>' + allowed + '</b> 個' + giftName + '<small>滿 ' + money(cfg.threshold) + ' 送 1 個・客人任選款式</small></div>' +
      '<span class="give-count ' + (done ? 'done' : '') + '">已選 ' + chosen + '/' + allowed + '</span></div>' +
      '<p class="give-list"><span>要送：</span>' + esc(giveText(items)) + '</p>' +
      '<div class="gift-tiles">' + gp.styles.map(function (s) {
        const left = (o.rem[s.id] || 0) - (o.usage[s.id] || 0);
        const disabled = chosen >= allowed || left <= 0;
        const n = cart.gifts[s.id] || 0;
        const gimg = StallData.styleImg(s);
        return '<button class="gift-tile ' + (gimg ? 'has-img ' : '') + (n ? 'picked' : '') + '" style="--tile:' + esc(s.color) + '" data-act="' + pre + 'gift" data-sid="' + esc(s.id) + '"' + (disabled ? ' disabled' : '') +
          ' aria-label="贈品 ' + esc(s.name) + '">' +
          (gimg ? '<img class="gift-img" src="' + esc(gimg) + '" alt="" draggable="false" onerror="styleImgFailed(this)">' : '') +
          '<strong>' + esc(splitName(s.name)[0]) + '</strong><small>' + ((o.rem[s.id] || 0) <= 0 ? '售完' : '剩 ' + Math.max(0, left)) + '</small>' +
          (n ? '<b class="bubble">' + n + '</b>' : '') + '</button>';
      }).join('') + '</div>' +
      (giftChips || freebieChips ? '<div class="qchips">' + giftChips + freebieChips + '</div>' : '') +
      '</div>';
  } else if (items.length || giftChips) {
    give = '<div class="give-box plain">' +
      '<p class="give-list"><span>要送：</span>' + esc(giveText(items)) + '</p>' +
      '<div class="qchips">' + giftChips + freebieChips + '</div>' + none + '</div>';
  } else if (gp && (groups || setGroup)) {
    give = none;
  }

  return { t: t, total: total, allowed: allowed, chosen: chosen, items: items, bought: groups + setGroup, give: give };
}

/** 購物車圖示（內嵌 SVG） */
const CART_ICON = '<svg class="ico cart-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h2.5l2.2 10.5h10.2L20 7H7"/><circle cx="9.5" cy="19" r="1.4"/><circle cx="16.5" cy="19" r="1.4"/></svg>';

/** 窄螢幕的浮動訂單按鈕：件數＋目前合計，點了打開訂單覆蓋層 */
function renderFab(d, count) {
  return '<button class="order-fab ' + (count ? '' : 'empty') + '" data-act="toggle-order" aria-haspopup="dialog" aria-expanded="' + (S.orderOpen ? 'true' : 'false') + '"' +
    ' aria-label="打開目前訂單：' + count + ' 件，' + money(d.total) + '">' +
    '<span class="fab-cart">' + CART_ICON + '</span>' +
    '<span class="fab-count"><b>' + count + '</b> 件</span>' +
    '<b class="fab-total">' + money(d.total) + '</b>' +
    (d.allowed ? '<span class="fab-gift ' + (d.chosen >= d.allowed ? 'done' : '') + '">送 ' + d.chosen + '/' + d.allowed + '</span>' : '') +
    '</button>';
}

function renderOrder(d, count) {
  const t = d.t;
  const lastOrder = eventOrders(currentEvent()).slice(-1)[0];
  const body = !d.bought && !d.give
    ? '<div class="order-empty">' + ICONS.flower + '<b>還沒有商品</b><span>點選款式磚塊，開始記錄這一筆。<br>買了什麼、要送什麼、要收多少，都會顯示在這裡。</span></div>'
    : (d.bought ? '<h3 class="sec-label">買了什麼</h3>' + d.bought : '') +
      (d.give ? '<h3 class="sec-label give-label">要送什麼</h3>' + d.give : '');
  const logBtn = '<button class="btn log-link" data-act="open-log">紀錄</button>';

  return '<div class="order-bar"><span class="bar-title">' + ICONS.flower + '<span class="t-long">此時此刻的訂單</span><span class="t-short">目前訂單</span><small>共 ' + count + ' 件</small></span>' + logBtn +
    '<button class="btn bar-close" data-act="toggle-order">' + ICONS.down + '關閉</button></div>' +
    '<div class="order-body">' +
    '<h2 class="order-title">' + ICONS.flower + '<span>此時此刻的訂單</span><small>共 ' + count + ' 件</small>' + logBtn + '</h2>' +
    '<div class="order-scroll" data-keep="order">' + body + '</div>' +
    '<button class="scroll-hint" data-act="order-more"><span class="hint-more">' + ICONS.down + '下面還有，往下滑</span>' +
    (d.items.length ? '<span class="hint-give">要送：' + esc(giveText(d.items)) + '</span>' : '') + '</button>' +
    '<div class="order-foot">' +
    '<div class="totals"><div class="tot-small"><span>小計 ' + money(t.subtotal) + '</span>' +
    (t.discount ? '<span class="minus">組合優惠 −' + money(t.discount) + '</span>' : '<span>沒有組合優惠</span>') + '</div>' +
    '<div class="grand"><span class="grand-label">要收</span><b class="grand-num"><small>NT$</small>' + Math.round(t.total).toLocaleString('en-US') + '</b></div></div>' +
    '<div class="foot-actions">' +
    '<button class="btn" data-act="clear-cart"' + (count ? '' : ' disabled') + '>清空</button>' +
    '<button class="btn" data-act="undo"' + (lastOrder ? '' : ' disabled') + '>' + ICONS.undo + '復原上一筆</button>' +
    '<button class="btn primary foot-checkout" data-act="checkout"' + (count ? '' : ' disabled') + '>結帳</button></div>' +
    '</div></div>';
}

/** 訂單明細超出面板高度時，顯示「下面還有」提示（合計區永遠固定在下方）。 */
function updateOrderOverflow() {
  const sc = document.querySelector('.order-scroll');
  const order = document.querySelector('.order');
  if (!sc || !order) return;
  order.classList.toggle('has-more', sc.scrollHeight - sc.clientHeight - sc.scrollTop > 8);
}

/** 庫存不足的一項說明（款式或徽章組合）。sep 例如 '，剩 '、'、可用 '。 */
function shortText(x, sep) {
  if (x.missing) return '組合已不存在';
  if (x.setId) return (setById(x.setId) ? setById(x.setId).name : x.setId) + '：需要 ' + x.need + ' 組' + sep + x.left + ' 組';
  return styleLabel(x.styleId) + '：需要 ' + x.need + sep + x.left;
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
    if (StallData.isHiddenStyle(S.data, id)) return;      // 已隱藏的贈品不能加入新訂單
    if (Inventory.availableStyle(id, remainingNow(), cartUsage()) < 1) {
      toast('庫存不足');
      return;
    }
    bump(S.cart.styles, id, 1);
    render();
  },

  /** 全選：這個類別（或這一組）還有庫存的款式各 +1；售完跳過、不超過庫存；價格與滿額贈照常重算。 */
  'pick-all': function (el) {
    const p = productById(el.dataset.pid);
    if (!p) return;
    const group = el.dataset.group || '';
    const styles = p.styles.filter(function (s) { return (s.group || '') === group; });
    const plan = Inventory.applySelectAll(S.cart, styles, remainingNow(), S.data.badgeSets);
    if (!plan.add.length) {
      toast('這些款式都沒有庫存了');
      return;
    }
    render();
    const label = group || p.short || p.name;
    let msg = '已加入' + label + ' ' + plan.add.length + ' 款各 1';
    if (plan.skipped.length) msg += '（' + plan.skipped.length + ' 款沒庫存，已跳過）';
    // 剛好是某個徽章 8 入組的內容時，提醒組合價比較便宜
    const set = S.data.badgeSets.find(function (x) {
      return x.styleIds.length === plan.add.length && x.styleIds.every(function (id) { return plan.add.indexOf(id) >= 0; });
    });
    if (set && !plan.skipped.length) msg += '。提醒：「' + set.name + '」' + money(set.price) + ' 是另一個按鈕';
    toast(msg, {
      label: '復原',
      fn: function () {
        plan.add.forEach(function (id) { if (S.cart.styles[id]) bump(S.cart.styles, id, -1); });
        trimGifts();
        render();
        toast('已復原這次全選');
      }
    });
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
      toast(st.missing.length ? '組合含已刪除款式，請先編輯組合' : (st.left <= 0 ? '「' + set.name + '」已售完' : '「' + set.name + '」庫存不足，只剩 ' + st.left + ' 組'));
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

  'order-more': function () {
    const sc = document.querySelector('.order-scroll');
    if (sc) sc.scrollBy({ top: sc.clientHeight * 0.8, behavior: 'smooth' });
  },

  'toggle-order': function () {
    S.orderOpen = !S.orderOpen;
    render();
  },

  'clear-cart': function () {
    S.cart = emptyCart();
    render();
    toast('已清空訂單');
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
        return shortText(x, '，剩 ');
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
      return (i.type === 'set' ? itemSetName(i) : itemStyleName(i)) + ' ×' + i.qty + (i.free ? '（贈）' : '');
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
