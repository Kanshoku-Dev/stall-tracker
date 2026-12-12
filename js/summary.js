/*
 * js/summary.js — 統計：數字卡、每小時營收、熱賣排行、商品別明細、組合銷售、贈品
 *
 * 統計口徑：
 * - 總營收 = 各訂單應付金額合計（含徽章組合）。
 * - 單品件數 = 付費單品數量（不含組合、不含贈品）；組合組數另列。
 * - v6.1：徽章八入組有自己的庫存。款式「售出」只算單賣（不含八入組裡的徽章）；組合的售出、營收、剩餘列在「組合銷售」。
 */
'use strict';

function statsEvent() {
  let ev = eventById(S.statsEventId) || currentEvent() || S.data.events[S.data.events.length - 1] || null;
  if (ev) S.statsEventId = ev.id;
  return ev;
}

/** 這個場次出現過的所有商品／款式（含已刪除，使用名稱快照） */
function statsCatalog(ev, orders) {
  const products = [];
  const byId = {};
  function ensureProduct(id, name, kind, deleted, img, hidden) {
    if (!byId[id]) {
      byId[id] = { id: id, name: name, kind: kind || 'normal', deleted: deleted, img: img, hidden: !!hidden, styles: [], styleIds: new Set() };
      products.push(byId[id]);
    }
    return byId[id];
  }
  function addStyle(prod, id, name, deleted) {
    if (prod.styleIds.has(id)) return;
    prod.styleIds.add(id);
    prod.styles.push({ id: id, name: name, deleted: deleted });
  }
  // 被隱藏的商品（v6c）：只有這個場次的訂單裡真的出現過的款式才列出來，而且不算進庫存數字
  const inOrders = new Set();
  orders.forEach(function (o) {
    (o.items || []).forEach(function (i) { if (i.type !== 'set' && i.styleId) inOrders.add(i.styleId); });
  });
  S.data.products.forEach(function (p) {
    const hidden = isHidden(p);
    const styles = hidden ? p.styles.filter(function (s) { return inOrders.has(s.id); }) : p.styles;
    if (hidden && !styles.length) return;
    const prod = ensureProduct(p.id, p.name, p.kind, false, p.img, hidden);
    styles.forEach(function (s) { addStyle(prod, s.id, s.name, false); });
  });
  // 已刪除的款式：從場次庫存與訂單明細找回快照
  function fromSnapshot(styleId, item) {
    if (findStyle(styleId)) return;
    const a = S.data.archive.styles[styleId];
    const pid = (item && item.productId) || (a && a.productId) || 'deleted';
    const ap = S.data.archive.products[pid];
    const live = productById(pid);
    const prod = ensureProduct(pid, live ? live.name : ((item && item.productName) || (ap && ap.name) || (a && a.productName) || '已刪除商品'), live ? live.kind : ((ap && ap.kind) || (a && a.kind) || (item && item.free && !item.gift ? 'freebie' : 'normal')), !live);
    addStyle(prod, styleId, (item && item.styleName) || (a && a.styleName) || styleId, true);
  }
  orders.forEach(function (o) {
    o.items.forEach(function (i) {
      if (i.type === 'set') {
        (i.styleIds || []).forEach(function (id, k) {
          if (!findStyle(id)) fromSnapshot(id, { productId: i.productId || 'badge', productName: '', styleName: (i.styleNames || [])[k] });
        });
      } else fromSnapshot(i.styleId, i);
    });
  });
  Object.keys(ev.stock || {}).forEach(function (id) {
    if (!findStyle(id) && S.data.archive.styles[id]) fromSnapshot(id, null);
  });
  return products;
}

function renderSummary() {
  const ev = statsEvent();
  if (!ev) return '<div class="card">還沒有場次。</div>';
  const orders = eventOrders(ev);
  const st = Inventory.summarize(orders);
  const rem = Inventory.remainingMap(ev, orders);
  const catalog = statsCatalog(ev, orders);
  const startOf = function (id) { return Number(ev.stock[id]) || 0; };
  const leftOf = function (id) { return Math.max(0, rem[id] !== undefined ? rem[id] : 0); };
  const tracked = catalog.filter(function (p) { return !p.hidden; }).reduce(function (a, p) { return a.concat(p.styles.filter(function (s) { return s.id in ev.stock; })); }, []);
  const remainingTotal = sum(tracked, function (s) { return leftOf(s.id); });
  const startTotal = sum(tracked, function (s) { return startOf(s.id); });
  const setsTracked = S.data.badgeSets.filter(function (s) { return s.id in ev.stock; });
  const setsLeft = sum(setsTracked, function (s) { return leftOf(s.id); });

  const select = '<div class="stats-top"><label class="stats-label" for="stats-event">查看場次</label>' +
    '<select id="stats-event" data-change="stats-event">' + S.data.events.slice().reverse().map(function (e) {
      return '<option value="' + esc(e.id) + '"' + (e.id === ev.id ? ' selected' : '') + '>' + esc(e.name) + (e.endedAt ? '（已結束）' : '（進行中）') + '</option>';
    }).join('') + '</select></div>';

  const metrics = [
    ['總營收', money(st.revenue), ''],
    ['訂單筆數', st.orderCount + ' 筆', ''],
    ['單品件數', st.unitsSold + ' 件', '付費單品，不含組合'],
    ['組合組數', st.setsSold + ' 組', '徽章8入組（每組 8 顆，獨立庫存）'],
    ['贈品發出', st.freeQty + ' 件', '無料 ' + (st.freeQty - st.giftQty) + '・滿額贈 ' + st.giftQty],
    ['剩餘庫存', remainingTotal + ' 件', '起始 ' + startTotal + ' 件' + (setsTracked.length ? '・另有八入組剩 ' + setsLeft + ' 組' : '')]
  ].map(function (m) {
    return '<div class="metric"><small>' + m[0] + '</small><strong>' + m[1] + '</strong>' + (m[2] ? '<em>' + m[2] + '</em>' : '') + '</div>';
  }).join('');

  const mode = statsModeSeg(orders.length);
  if (S.statsMode === 'orders') return mode + renderOrderLog(ev, orders, select);

  return mode + '<div class="card"><h2 class="pill">場次統計</h2>' + select +
    '<p class="muted">' + esc(ev.name) + '・開始 ' + fmtTime(ev.startedAt) + (ev.endedAt ? '・結束 ' + fmtTime(ev.endedAt) : '・進行中') + '</p>' +
    '<div class="metrics">' + metrics + '</div></div>' +
    '<div class="card"><h2 class="pill">每小時營收</h2>' + hourChart(st) + '</div>' +
    '<div class="card"><h2 class="pill">熱賣排行</h2>' + ranking(st, catalog) + '</div>' +
    '<div class="card"><h2 class="pill">商品別明細</h2>' +
    '<p class="muted">點商品展開看每個款式（包含還沒賣出的）。徽章八入組是事先包好的、有自己的庫存，不算在單顆徽章的售出與剩餘裡，列在下方「組合銷售」。</p>' +
    productTable(catalog.filter(function (p) { return p.kind !== 'freebie'; }), st, startOf, leftOf) + '</div>' +
    '<div class="card"><h2 class="pill">組合銷售</h2>' + setTable(st, ev, rem) + '</div>' +
    '<div class="card"><h2 class="pill">贈品（無料）</h2>' + freebieTable(catalog, st, startOf, leftOf) + '</div>';
}

function hourChart(st) {
  const hours = [];
  st.hours.forEach(function (v, h) { if (v > 0 || st.hourOrders[h] > 0) hours.push(h); });
  if (!hours.length) return '<p class="muted">尚無銷售紀錄</p>';
  const from = Math.min.apply(null, hours);
  const to = Math.max.apply(null, hours);
  const max = Math.max.apply(null, st.hours.concat([1]));
  let bars = '';
  for (let h = from; h <= to; h++) {
    const v = st.hours[h];
    bars += '<div class="bar-col"><span class="bar-val">' + (v ? money(v) : '') + '</span>' +
      '<div class="bar" style="height:' + (v ? Math.max(6, Math.round(v / max * 150)) : 2) + 'px"></div>' +
      '<small>' + h + ' 時</small><small class="bar-n">' + (st.hourOrders[h] ? st.hourOrders[h] + ' 筆' : '') + '</small></div>';
  }
  return '<div class="chart">' + bars + '</div>';
}

function ranking(st, catalog) {
  const items = [];
  if (S.rankLevel === 'product') {
    Object.keys(st.byProduct).forEach(function (pid) {
      const x = st.byProduct[pid];
      if (!x.qty) return;
      const live = productById(pid);
      items.push({ name: live ? live.name : x.name + (S.data.archive.products[pid] ? '（已刪除）' : ''), qty: x.qty, revenue: x.revenue, unit: live ? live.unit : '個' });
    });
    const sets = Object.values(st.bySet);
    if (sets.length) items.push({ name: '徽章8入組', qty: sum(sets, function (s) { return s.qty; }), revenue: sum(sets, function (s) { return s.revenue; }), unit: '組' });
  } else {
    catalog.forEach(function (p) {
      if (p.kind === 'freebie') return;
      p.styles.forEach(function (s) {
        const u = st.byStyle[s.id];
        const qty = u ? u.single + u.set : 0;
        if (!qty) return;
        items.push({ name: p.name.replace(/^[\d.]+cm\s*/, '') + '／' + s.name + (s.deleted ? '（已刪除）' : ''), qty: qty, revenue: u.revenue, unit: '件', note: u.set ? '含組合 ' + u.set : '' });
      });
    });
    Object.keys(st.bySet).forEach(function (id) {
      const x = st.bySet[id];
      items.push({ name: '徽章8入組／' + (setById(id) ? setById(id).name : x.name + '（已刪除）'), qty: x.qty, revenue: x.revenue, unit: '組' });
    });
  }
  const key = S.rankBy === 'revenue' ? 'revenue' : 'qty';
  items.sort(function (a, b) { return b[key] - a[key] || b.qty - a.qty; });
  const top = items.slice(0, 10);
  const max = Math.max.apply(null, top.map(function (x) { return x[key]; }).concat([1]));
  const toggles = '<div class="seg-row">' +
    '<div class="seg" role="group" aria-label="排行依據">' +
    '<button class="' + (S.rankBy === 'qty' ? 'active' : '') + '" data-act="rank-by" data-v="qty">依數量</button>' +
    '<button class="' + (S.rankBy === 'revenue' ? 'active' : '') + '" data-act="rank-by" data-v="revenue">依營收</button></div>' +
    '<div class="seg" role="group" aria-label="排行層級">' +
    '<button class="' + (S.rankLevel === 'product' ? 'active' : '') + '" data-act="rank-level" data-v="product">商品別</button>' +
    '<button class="' + (S.rankLevel === 'style' ? 'active' : '') + '" data-act="rank-level" data-v="style">款式別</button></div></div>';
  const note = S.rankLevel === 'style' ? '<p class="muted">款式數量與營收只算單賣；徽章八入組另列一項。</p>' : '';
  const list = top.map(function (x, i) {
    return '<div class="rank-row"><span class="rank-no">' + (i + 1) + '</span>' +
      '<div class="rank-main"><div class="rank-name">' + esc(x.name) + (x.note ? '<small>' + esc(x.note) + '</small>' : '') + '</div>' +
      '<div class="rank-bar"><i style="width:' + Math.max(3, Math.round(x[key] / max * 100)) + '%"></i></div></div>' +
      '<b class="rank-val">' + (key === 'revenue' ? money(x.revenue) : x.qty + ' ' + esc(x.unit || '件')) + '</b></div>';
  }).join('');
  return toggles + note + (list || '<p class="muted">尚無銷售紀錄</p>');
}

function productTable(products, st, startOf, leftOf) {
  if (!products.length) return '<p class="muted">沒有商品</p>';
  return '<div class="stat-list">' + products.map(function (p) {
    const open = S.openStats.has(p.id);
    const sold = sum(p.styles, function (s) { const u = st.byStyle[s.id]; return u ? u.single + u.set : 0; });
    const gifted = sum(p.styles, function (s) { const u = st.byStyle[s.id]; return u ? u.free : 0; });
    const revenue = sum(p.styles, function (s) { const u = st.byStyle[s.id]; return u ? u.revenue : 0; });
    const left = sum(p.styles, function (s) { return leftOf(s.id); });
    const start = sum(p.styles, function (s) { return startOf(s.id); });
    const viaSet = sum(p.styles, function (s) { const u = st.byStyle[s.id]; return u ? u.set : 0; });
    const head = '<button class="stat-head" data-act="toggle-stat" data-pid="' + esc(p.id) + '" aria-expanded="' + open + '">' +
      '<span class="stat-name">' + (open ? ICONS.up : ICONS.down) + esc(p.name) + (p.deleted ? '<em class="deleted">已刪除</em>' : '') + '</span>' +
      '<span class="stat-cells"><span><small>售出</small><b>' + sold + '</b>' + (viaSet ? '<small>含組合 ' + viaSet + '</small>' : '') + (gifted ? '<small>另贈 ' + gifted + '</small>' : '') + '</span>' +
      '<span><small>營收</small><b>' + money(revenue) + '</b></span>' +
      '<span><small>剩餘／起始</small><b>' + left + '／' + start + '</b></span></span></button>';
    if (!open) return '<div class="stat-item">' + head + '</div>';
    const rows = p.styles.map(function (s) {
      const u = st.byStyle[s.id] || { single: 0, set: 0, free: 0, revenue: 0 };
      const soldTxt = u.set ? '單賣 ' + u.single + ' ＋ 組合 ' + u.set + ' ＝ <b>' + (u.single + u.set) + '</b>' : '<b>' + u.single + '</b>';
      const l = leftOf(s.id);
      return '<tr class="' + (u.single + u.set + u.free === 0 ? 'unsold' : '') + '"><td>' + esc(s.name) + (s.deleted ? '<em class="deleted">已刪除</em>' : '') + '</td>' +
        '<td class="num">' + soldTxt + (u.free ? '<small>贈 ' + u.free + '</small>' : '') + '</td>' +
        '<td class="num">' + money(u.revenue) + '</td>' +
        '<td class="num ' + (l <= 0 ? 'zero' : (l <= S.data.settings.low ? 'lowtxt' : '')) + '">' + l + '</td>' +
        '<td class="num">' + startOf(s.id) + '</td></tr>';
    }).join('');
    return '<div class="stat-item open">' + head +
      '<div class="table-wrap"><table class="detail-table"><thead><tr><th>款式</th><th>售出</th><th>營收（單賣）</th><th>剩餘</th><th>起始</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="5" class="muted">沒有款式</td></tr>') + '</tbody></table></div></div>';
  }).join('') + '</div>';
}

function setTable(st, ev, rem) {
  const ids = S.data.badgeSets.map(function (s) { return s.id; });
  Object.keys(st.bySet).forEach(function (id) { if (ids.indexOf(id) < 0) ids.push(id); });
  if (!ids.length) return '<p class="muted">沒有組合</p>';
  let leftSum = 0;
  let startSum = 0;
  let anyStock = false;
  const rows = ids.map(function (id) {
    const live = setById(id);
    const x = st.bySet[id] || { qty: 0, revenue: 0, styleIds: live ? live.styleIds : [], styleNames: [] };
    const archived = S.data.archive.sets[id];
    const name = live ? live.name : (x.name || (archived && archived.name) || id) + '（已刪除）';
    const names = live ? live.styleIds.map(styleLabel) : (x.styleNames.length ? x.styleNames : x.styleIds.map(styleLabel));
    // 這個場次有記錄八入組庫存（v6.1 之後）才顯示剩餘／起始；以前的場次顯示「—」
    const has = !!ev && id in (ev.stock || {});
    const left = has ? Math.max(0, rem[id] || 0) : 0;
    if (has) { leftSum += left; startSum += Number(ev.stock[id]) || 0; anyStock = true; }
    return '<tr class="' + (x.qty ? '' : 'unsold') + '"><td>' + esc(name) + '<small>' + esc(summarizeNames(names)) + '</small></td>' +
      '<td class="num"><b>' + x.qty + '</b> 組</td><td class="num">' + money(x.revenue) + '</td>' +
      (has ? '<td class="num ' + (left <= 0 ? 'zero' : (left <= S.data.settings.low ? 'lowtxt' : '')) + '">' + left + ' 組</td><td class="num">' + (Number(ev.stock[id]) || 0) + ' 組</td>'
        : '<td class="num">—</td><td class="num">—</td>') + '</tr>';
  }).join('');
  return '<p class="muted">八入組是事先包好的，庫存和單顆徽章分開計算。</p>' +
    '<div class="table-wrap"><table class="detail-table"><thead><tr><th>組合</th><th>售出</th><th>營收</th><th>剩餘</th><th>起始</th></tr></thead><tbody>' + rows +
    '</tbody><tfoot><tr><td>合計</td><td class="num"><b>' + st.setsSold + '</b> 組</td><td class="num">' + money(sum(Object.values(st.bySet), function (s) { return s.revenue; })) + '</td>' +
    '<td class="num">' + (anyStock ? leftSum + ' 組' : '—') + '</td><td class="num">' + (anyStock ? startSum + ' 組' : '—') + '</td></tr></tfoot></table></div>';
}

function freebieTable(catalog, st, startOf, leftOf) {
  const rows = [];
  catalog.filter(function (p) { return p.kind === 'freebie'; }).forEach(function (p) {
    p.styles.forEach(function (s) {
      const u = st.byStyle[s.id] || { free: 0 };
      const label = esc(p.name === s.name ? s.name : p.name + '／' + s.name) + (s.deleted || p.deleted ? '<em class="deleted">已刪除</em>' : '');
      if (p.hidden) {                                   // 已隱藏：只留發出數量，不顯示庫存
        rows.push('<tr><td>' + label + '<em class="deleted">不追蹤庫存</em></td>' +
          '<td class="num"><b>' + u.free + '</b></td><td class="num" colspan="2">—</td></tr>');
        return;
      }
      rows.push('<tr class="' + (u.free ? '' : 'unsold') + '"><td>' + label + '</td>' +
        '<td class="num"><b>' + u.free + '</b></td><td class="num ' + (leftOf(s.id) <= 0 ? 'zero' : '') + '">' + leftOf(s.id) + '</td><td class="num">' + startOf(s.id) + '</td></tr>');
    });
  });
  // 滿額贈（一般商品當贈品送出）
  const gifts = [];
  catalog.filter(function (p) { return p.kind !== 'freebie'; }).forEach(function (p) {
    p.styles.forEach(function (s) {
      const u = st.byStyle[s.id];
      if (u && u.gift) gifts.push(esc(s.name) + ' ×' + u.gift);
    });
  });
  if (st.giftQty) {
    rows.push('<tr class="gift-sum"><td>滿額贈（' + esc((productById(S.data.settings.freeGift.productId) || {}).short || '贈品') + '）<small>' + gifts.join('、') + '</small></td>' +
      '<td class="num"><b>' + st.giftQty + '</b></td><td class="num" colspan="2">計入該商品庫存</td></tr>');
  }
  if (!rows.length) return '<p class="muted">沒有贈品</p>';
  return '<div class="table-wrap"><table class="detail-table"><thead><tr><th>贈品</th><th>發出</th><th>剩餘</th><th>起始</th></tr></thead><tbody>' + rows.join('') + '</tbody></table></div>';
}

Object.assign(ACTIONS, {
  'rank-by': function (el) { S.rankBy = el.dataset.v; render(); },
  'rank-level': function (el) { S.rankLevel = el.dataset.v; render(); },
  'toggle-stat': function (el) {
    const id = el.dataset.pid;
    if (S.openStats.has(id)) S.openStats.delete(id);
    else S.openStats.add(id);
    render();
  }
});

Object.assign(CHANGES, {
  'stats-event': function (el) {
    S.statsEventId = el.value;
    render();
  }
});
