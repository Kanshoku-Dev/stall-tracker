/*
 * js/products.js — 商品分頁：類別資料、款式庫存表、組合優惠規則、徽章8入組（自訂組合）管理
 */
'use strict';

function renderProducts() {
  const ev = currentEvent();
  const used = ev ? Inventory.usageByStyle(eventOrders(ev)) : {};
  const stockMode = S.prodMode !== 'edit';
  const seg = '<div class="seg prod-mode" role="group" aria-label="商品分頁模式">' +
    '<button class="' + (stockMode ? 'active' : '') + '" data-act="prod-mode" data-mode="stock" aria-pressed="' + stockMode + '">庫存快改</button>' +
    '<button class="' + (stockMode ? '' : 'active') + '" data-act="prod-mode" data-mode="edit" aria-pressed="' + !stockMode + '">商品編輯</button></div>';
  const evLine = '<p class="muted">目前場次：' + (ev ? esc(ev.name) : '沒有進行中的場次') + '</p>';
  if (stockMode) {
    return '<div class="card intro-card"><h2 class="pill">商品與款式</h2>' + seg +
      (ev
        ? '<p>按 <b>−／＋</b> 或直接點數字輸入，改每一款的<b>起始庫存</b>，改完馬上存檔，銷售畫面跟著更新。' +
          '這裡改的是<b>目前場次的起始庫存</b>，並<b>同時更新預設庫存</b>（下次開新場次帶入的數字）。</p>' +
          '<p class="muted">剩餘＝起始−已售，所以起始庫存不能低於已售出的數量。要補貨、分開設定預設庫存、改名稱或價格，請切到「商品編輯」。</p>'
        : '<p>目前<b>沒有進行中的場次</b>，這裡改的是<b>預設庫存</b>（開新場次時帶入的數字）。按 <b>−／＋</b> 或直接點數字輸入，改完馬上存檔。</p>') +
      evLine + '</div>' +
      stockCards(ev, used) + hiddenNote();
  }
  return '<div class="card intro-card"><h2 class="pill">商品與款式</h2>' + seg +
    '<p>點商品展開編輯。<b>預設起始庫存</b>是開新場次時帶入的數字；<b>本場起始</b>是這一場實際備貨（不能低於已售出）。' +
    '這裡兩個數字可以分開改；只想快速修正數量請用「庫存快改」。</p>' +
    evLine +
    '<div class="row-actions"><button class="btn primary" data-act="add-product">' + ICONS.plus + ' 新增商品</button>' +
    '<button class="btn" data-act="expand-all">' + (S.openProducts.size ? '全部收合' : '全部展開') + '</button></div></div>' +
    shownProducts().map(function (p) { return renderProductEditor(p, ev, used); }).join('') + hiddenNote();
}

/** 商品頁最下面的小說明：哪些商品被隱藏了（v6c）。沒有隱藏的商品就不顯示。 */
function hiddenNote() {
  const list = S.data.products.filter(isHidden);
  if (!list.length) return '';
  return '<div class="card hidden-note"><p class="muted"><b>已隱藏、不追蹤庫存：</b>' + list.map(function (p) { return esc(p.name); }).join('、') +
    '。送完為止的贈品不用記錄，所以不會出現在銷售、庫存與開新場次的畫面；以前的訂單紀錄與統計照常保留。</p></div>';
}

/* ---------- 庫存快改：每款一列，大按鈕直接改起始庫存 ---------- */

/** 庫存快改的卡片順序：每個商品一張；徽章八入組（獨立庫存）接在小徽章後面，沒有小徽章就放最後。 */
function stockCards(ev, used) {
  let html = '';
  let placed = false;
  shownProducts().forEach(function (p) {
    html += renderStockCard(p, ev, used);
    if (p.id === 'badge') {
      html += renderSetStockCard(ev, used);
      placed = true;
    }
  });
  return html + (placed ? '' : renderSetStockCard(ev, used));
}

/** 庫存快改裡可以改的東西：款式或徽章組合。回傳 {obj:{id,name,stock}, product|null, isSet} 或 null。 */
function stockTarget(id) {
  const f = findStyle(id);
  if (f) return { obj: f.style, product: f.product, isSet: false };
  const set = setById(id);
  return set ? { obj: set, product: null, isSet: true } : null;
}

function setTotalsText(ev, used) {
  const sets = S.data.badgeSets;
  let start = 0;
  let left = 0;
  sets.forEach(function (set) {
    const n = stockNumbers(set, ev, used);
    start += n.start;
    left += n.left;
  });
  return sets.length + ' 種・' + (ev ? '起始共 ' + start + ' 組・剩餘共 ' + left + ' 組' : '預設共 ' + start + ' 組');
}

/** 一列庫存（款式與徽章組合共用）：縮圖、名稱、已售、剩餘、−／數字／＋。 */
function stockRow(o, ev, used, img, unit) {
  const n = stockNumbers(o, ev, used);
  const label = ev ? '起始庫存' : '預設庫存';
  return '<div class="stk-row" data-stk="' + esc(o.id) + '">' +
    '<div class="stk-info">' +
    (img ? '<img class="thumb tiny style-thumb" src="' + esc(img) + '" alt="" onerror="styleImgFailed(this)">' : '<span class="stk-dot" style="background:' + esc(o.color || '#ffe4ee') + '"></span>') +
    '<span class="stk-name"><b>' + esc(o.name) + '</b>' +
    (ev ? '<small class="stk-sold">已售 ' + n.sold + unit + '</small>' : '') + '</span>' +
    (ev ? '<span class="stk-left ' + leftClass(n.left) + '"><small>剩餘</small><b>' + n.left + '</b></span>' : '') +
    '</div>' +
    '<div class="stk-edit"><span class="stk-label">' + label + '</span>' +
    '<button type="button" class="step stk-btn" data-act="stk-step" data-sid="' + esc(o.id) + '" data-d="-1" aria-label="' + esc(o.name) + ' ' + label + '減 1"' + (n.start <= n.sold ? ' disabled' : '') + '>' + ICONS.minus + '</button>' +
    '<input class="stk-in" type="number" inputmode="numeric" pattern="[0-9]*" min="' + n.sold + '" aria-label="' + esc(o.name) + ' ' + label + '" data-change="stk-set" data-sid="' + esc(o.id) + '" value="' + n.start + '">' +
    '<button type="button" class="step stk-btn" data-act="stk-step" data-sid="' + esc(o.id) + '" data-d="1" aria-label="' + esc(o.name) + ' ' + label + '加 1">' + ICONS.plus + '</button>' +
    '</div></div>';
}

/** 徽章八入組的庫存卡片（v6.1：八入組有自己的庫存，和單顆徽章分開）。 */
function renderSetStockCard(ev, used) {
  const sets = S.data.badgeSets;
  if (!sets.length) return '';
  const src = productById('badge');
  const rows = sets.map(function (set) { return stockRow(set, ev, used, StallData.setImg(set), ' 組'); }).join('');
  return '<div class="card stk-card" data-stk-card="sets">' +
    '<div class="stk-head"><img class="thumb small" src="' + esc(src ? src.img : 'img/badge.jpg') + '" alt="">' +
    '<span class="prod-title"><b>徽章 8 入組</b><small class="stk-total">' + esc(setTotalsText(ev, used)) + '</small>' +
    '<small>事先包好的八入組，自己的庫存；賣 1 組不會扣單顆徽章</small></span>' +
    (src ? '<button class="btn soft stk-more" data-act="prod-edit" data-pid="' + esc(src.id) + '">管理組合</button>' : '') + '</div>' +
    '<div class="stk-grid">' + rows + '</div></div>';
}

/** 一款（或一種徽章組合）的庫存數字：起始（沒有進行中場次時＝預設庫存）、已售、剩餘。 */
function stockNumbers(s, ev, used) {
  const sold = ev && used[s.id] ? used[s.id].total : 0;
  const start = ev ? (Number(ev.stock[s.id]) || 0) : (Number(s.stock) || 0);
  return { start: start, sold: sold, left: start - sold };
}

function stockTotalsText(p, ev, used) {
  let start = 0;
  let left = 0;
  p.styles.forEach(function (s) {
    const n = stockNumbers(s, ev, used);
    start += n.start;
    left += n.left;
  });
  return p.styles.length + ' 款・' + (ev ? '起始共 ' + start + '・剩餘共 ' + left : '預設共 ' + start);
}

function leftClass(left) {
  return left <= 0 ? 'zero' : (left <= S.data.settings.low ? 'lowtxt' : '');
}

function renderStockCard(p, ev, used) {
  const rows = p.styles.map(function (s) { return stockRow(s, ev, used, StallData.styleImg(s), ''); }).join('');
  return '<div class="card stk-card" data-stk-card="' + esc(p.id) + '">' +
    '<div class="stk-head"><img class="thumb small" src="' + esc(p.img) + '" alt="">' +
    '<span class="prod-title"><b>' + esc(p.name) + '</b><small class="stk-total">' + esc(stockTotalsText(p, ev, used)) +
    '</small>' + (p.tentative ? '<small><span class="tentative">暫定庫存</span></small>' : '') + '</span>' +
    '<button class="btn soft stk-more" data-act="prod-edit" data-pid="' + esc(p.id) + '">編輯商品</button></div>' +
    (rows ? '<div class="stk-grid">' + rows + '</div>' : '<p class="muted">還沒有款式，請到「商品編輯」新增。</p>') + '</div>';
}

/**
 * 庫存快改：把某款（或某種徽章組合）的起始庫存設為 n。
 * 有進行中的場次：改本場起始庫存＋預設庫存；沒有：只改預設庫存。
 * n 低於已售出數量時不改（剩餘不能變負數）。
 * @returns {ok, start, sold, min}
 */
function setStartStock(id, n) {
  const t = stockTarget(id);
  if (!t) return { ok: false };
  const ev = currentEvent();
  const sold = styleUsedNow(id);
  const cur = ev ? (Number(ev.stock[id]) || 0) : (Number(t.obj.stock) || 0);
  if (!Number.isFinite(n) || n < sold) return { ok: false, start: cur, sold: sold, min: sold };
  if (ev) ev.stock[id] = n;
  t.obj.stock = n;
  if (t.product && t.product.tentative) delete t.product.tentative;
  save();
  return { ok: true, start: n, sold: sold, min: sold };
}

/** 只更新那一列與類別小計（不整頁重畫：連續按 ＋／− 或輸入後直接按按鈕都不會漏掉）。 */
function refreshStockRow(id) {
  const t = stockTarget(id);
  const row = document.querySelector('.stk-row[data-stk="' + CSS.escape(id) + '"]');
  if (!t || !row) {
    render();
    return;
  }
  const ev = currentEvent();
  const used = ev ? Inventory.usageByStyle(eventOrders(ev)) : {};
  const n = stockNumbers(t.obj, ev, used);
  const input = row.querySelector('.stk-in');
  input.value = n.start;
  input.min = n.sold;
  row.querySelector('[data-d="-1"]').disabled = n.start <= n.sold;
  const left = row.querySelector('.stk-left');
  if (left) {
    left.className = 'stk-left ' + leftClass(n.left);
    left.querySelector('b').textContent = n.left;
  }
  const sold = row.querySelector('.stk-sold');
  if (sold) sold.textContent = '已售 ' + n.sold + (t.isSet ? ' 組' : '');
  const card = row.closest('.stk-card');
  const total = card && card.querySelector('.stk-total');
  if (total) total.textContent = t.isSet ? setTotalsText(ev, used) : stockTotalsText(t.product, ev, used);
  row.classList.remove('saved');
  void row.offsetWidth;
  row.classList.add('saved');
}

function renderProductEditor(p, ev, used) {
  const open = S.openProducts.has(p.id);
  const totalDefault = sum(p.styles, function (s) { return s.stock; });
  const totalEvent = ev ? sum(p.styles, function (s) { return Number(ev.stock[s.id]) || 0; }) : 0;
  const head = '<button class="prod-head" data-act="toggle-product" data-pid="' + esc(p.id) + '" aria-expanded="' + open + '">' +
    '<img class="thumb small" src="' + esc(p.img) + '" alt="">' +
    '<span class="prod-title"><b>' + esc(p.name) + '</b><small>' + (p.kind === 'freebie' ? '無料贈品' : money(p.price) + '／' + esc(p.unit || '個')) +
    '・' + p.styles.length + ' 款・預設共 ' + totalDefault + (ev ? '・本場共 ' + totalEvent : '') + (p.tentative ? '・<span class="tentative">暫定庫存</span>' : '') + '</small></span>' +
    (open ? ICONS.up : ICONS.down) + '</button>';
  if (!open) return '<div class="card prod-card">' + head + '</div>';

  const imgOptions = StallData.IMAGES.concat(StallData.IMAGES.indexOf(p.img) < 0 && p.img ? [p.img] : []).map(function (src) {
    return '<option value="' + esc(src) + '"' + (src === p.img ? ' selected' : '') + '>' + esc(src.replace('img/', '')) + '</option>';
  }).join('');

  const basics = '<div class="edit-grid">' +
    field('商品名稱', '<input data-change="p-field" data-pid="' + esc(p.id) + '" data-field="name" value="' + esc(p.name) + '">') +
    field('簡稱（銷售分頁）', '<input data-change="p-field" data-pid="' + esc(p.id) + '" data-field="short" value="' + esc(p.short || '') + '">') +
    field('單價 NT$', '<input type="number" inputmode="numeric" min="0" data-change="p-field" data-pid="' + esc(p.id) + '" data-field="price" value="' + p.price + '">') +
    field('單位', '<input data-change="p-field" data-pid="' + esc(p.id) + '" data-field="unit" value="' + esc(p.unit || '個') + '">') +
    field('類型', '<select data-change="p-field" data-pid="' + esc(p.id) + '" data-field="kind"><option value="normal"' + (p.kind === 'normal' ? ' selected' : '') + '>一般商品</option><option value="freebie"' + (p.kind === 'freebie' ? ' selected' : '') + '>無料贈品</option></select>') +
    field('縮圖', '<div class="img-pick"><img class="thumb tiny" src="' + esc(p.img) + '" alt=""><select data-change="p-field" data-pid="' + esc(p.id) + '" data-field="img">' + imgOptions + '</select></div>') +
    '<label class="wide">備註（顯示在銷售頁）<input data-change="p-field" data-pid="' + esc(p.id) + '" data-field="note" value="' + esc(p.note || '') + '"></label>' +
    '</div>';

  const rules = p.kind === 'freebie' ? '' :
    '<h3 class="sub-title">組合優惠</h3>' +
    '<p class="muted">同一類別內所有款式合併計算，系統自動找最便宜的組合。「每款各一」＝必須每一款都買 1 個（數量要等於款數）。</p>' +
    (p.rules.length ? p.rules.map(function (r, i) {
      return '<div class="rule-row">' +
        '<label>任選數量<input type="number" inputmode="numeric" min="1" data-change="rule" data-pid="' + esc(p.id) + '" data-i="' + i + '" data-field="qty" value="' + r.qty + '"></label>' +
        '<label>組合價 NT$<input type="number" inputmode="numeric" min="0" data-change="rule" data-pid="' + esc(p.id) + '" data-i="' + i + '" data-field="price" value="' + r.price + '"></label>' +
        '<label class="check"><input type="checkbox" data-change="rule" data-pid="' + esc(p.id) + '" data-i="' + i + '" data-field="distinct"' + (r.distinct ? ' checked' : '') + '> 每款各一（全款套組）</label>' +
        '<button class="btn danger-soft" data-act="del-rule" data-pid="' + esc(p.id) + '" data-i="' + i + '">刪除</button></div>';
    }).join('') : '<p class="muted">沒有組合優惠。</p>') +
    '<button class="btn soft" data-act="add-rule" data-pid="' + esc(p.id) + '">' + ICONS.plus + ' 新增組合優惠</button>';

  const rows = p.styles.map(function (s) {
    const u = used[s.id] || { single: 0, set: 0, free: 0, total: 0 };
    const start = ev ? (Number(ev.stock[s.id]) || 0) : 0;
    const left = start - u.total;
    const parts = [];
    if (u.single) parts.push('單賣 ' + u.single);
    if (u.set) parts.push('組合 ' + u.set);
    if (u.free) parts.push((p.kind === 'freebie' ? '發出 ' : '贈 ') + u.free);
    const simg = StallData.styleImg(s);
    return '<tr>' +
      '<td>' + (simg ? '<div class="name-cell"><img class="thumb tiny style-thumb" src="' + esc(simg) + '" alt="' + esc(s.name) + ' 照片" onerror="styleImgFailed(this)">' : '') +
      '<input class="name-in" aria-label="款式名稱" data-change="s-field" data-sid="' + esc(s.id) + '" data-field="name" value="' + esc(s.name) + '">' + (simg ? '</div>' : '') + '</td>' +
      '<td><input class="group-in" aria-label="組別" placeholder="—" data-change="s-field" data-sid="' + esc(s.id) + '" data-field="group" value="' + esc(s.group || '') + '"></td>' +
      '<td><input class="num-in" type="number" inputmode="numeric" min="0" aria-label="預設起始庫存" data-change="s-field" data-sid="' + esc(s.id) + '" data-field="stock" value="' + s.stock + '"></td>' +
      '<td><input class="num-in" type="number" inputmode="numeric" min="' + u.total + '" aria-label="本場起始庫存" data-change="ev-stock" data-sid="' + esc(s.id) + '" value="' + start + '"' + (ev ? '' : ' disabled') + '></td>' +
      '<td class="num"><b>' + u.total + '</b>' + (parts.length > 1 || u.set || u.free ? '<small>' + parts.join('＋') + '</small>' : '') + '</td>' +
      '<td class="num ' + (left <= 0 ? 'zero' : (left <= S.data.settings.low ? 'lowtxt' : '')) + '"><b>' + left + '</b></td>' +
      '<td class="acts"><button class="btn soft" data-act="restock" data-sid="' + esc(s.id) + '"' + (ev ? '' : ' disabled') + '>補貨 +N</button>' +
      '<button class="btn danger-soft" data-act="del-style" data-sid="' + esc(s.id) + '" aria-label="刪除 ' + esc(s.name) + '">刪除</button></td></tr>';
  }).join('');

  const styles = '<h3 class="sub-title">款式與庫存</h3>' +
    (p.tentative ? '<p class="tentative-note">＊這個商品的預設庫存是暫定值（海報沒有寫），請改成實際數量。</p>' : '') +
    '<div class="row-actions">' +
    '<button class="btn soft" data-act="default-all" data-pid="' + esc(p.id) + '">預設起始：每款設為 N</button>' +
    '<button class="btn soft" data-act="event-all" data-pid="' + esc(p.id) + '"' + (ev ? '' : ' disabled') + '>本場起始：每款設為 N</button>' +
    '<button class="btn soft" data-act="restock-all" data-pid="' + esc(p.id) + '"' + (ev ? '' : ' disabled') + '>本類別每款補貨 +N</button></div>' +
    '<div class="table-wrap"><table class="style-table"><thead><tr><th>款式名稱</th><th>組別</th><th>預設起始</th><th>本場起始</th><th>已售</th><th>剩餘</th><th>操作</th></tr></thead>' +
    '<tbody>' + (rows || '<tr><td colspan="7" class="muted">還沒有款式</td></tr>') + '</tbody></table></div>' +
    '<div class="row-actions"><button class="btn soft" data-act="add-style" data-pid="' + esc(p.id) + '">' + ICONS.plus + ' 新增款式</button>' +
    '<button class="btn danger-soft" data-act="del-product" data-pid="' + esc(p.id) + '">刪除整個商品</button></div>';

  const sets = (p.id === 'badge' || S.data.badgeSets.some(function (s) { return s.productId === p.id; })) ? renderSetManager(p, ev) : '';

  return '<div class="card prod-card open">' + head + '<div class="prod-body">' + basics + rules + styles + sets + '</div></div>';
}

function field(label, control) {
  return '<label>' + esc(label) + control + '</label>';
}

/* ---------- 徽章 8 入組（自訂組合） ---------- */

function renderSetManager(p, ev) {
  const sets = S.data.badgeSets.filter(function (s) { return (s.productId || 'badge') === p.id; });
  const sold = ev ? Inventory.summarize(eventOrders(ev)).bySet : {};
  const list = sets.map(function (set) {
    if (S.editingSet && S.editingSet.id === set.id) return renderSetEditor(p);
    const names = set.styleIds.map(styleLabel);
    const simg = StallData.setImg(set);
    const nSold = sold[set.id] ? sold[set.id].qty : 0;
    const start = ev ? (Number(ev.stock[set.id]) || 0) : (Number(set.stock) || 0);
    return '<div class="set-row">' +
      (simg ? '<img class="thumb small set-thumb" src="' + esc(simg) + '" alt="' + esc(set.name) + ' 照片" onerror="styleImgFailed(this)">' : '') +
      '<div class="set-info"><b>' + esc(set.name) + '</b><span class="set-price">' + money(set.price) + '</span>' +
      '<small>' + esc(summarizeNames(names)) + '</small>' +
      '<small>' + (ev ? '本場起始 ' + start + ' 組・已售 ' + nSold + ' 組・剩餘 ' + (start - nSold) + ' 組' : '預設庫存 ' + start + ' 組') + '</small></div>' +
      '<div class="set-acts"><button class="btn soft" data-act="set-edit" data-set="' + esc(set.id) + '">編輯</button>' +
      '<button class="btn danger-soft" data-act="set-del" data-set="' + esc(set.id) + '">刪除</button></div></div>';
  }).join('');
  const creating = S.editingSet && !S.editingSet.id && S.editingSet.productId === p.id;
  return '<div class="set-manager"><h3 class="sub-title">徽章 8 入組（自訂組合）</h3>' +
    '<p class="muted">每個組合從 ' + p.styles.length + ' 款中挑 8 款（可混搭原色與異色）。八入組是事先包好的，<b>每種組合有自己的庫存</b>：賣出 1 組只扣這種組合 1 組，不會扣單顆徽章的庫存。庫存數量可以在編輯組合或「庫存快改」修改。組合價格固定，不參與「任選」優惠。</p>' +
    (list || '<p class="muted">還沒有組合。</p>') + (creating ? renderSetEditor(p) : '') +
    (S.editingSet ? '' : '<button class="btn soft" data-act="set-new" data-pid="' + esc(p.id) + '">' + ICONS.plus + ' 新增組合</button>') + '</div>';
}

function renderSetEditor(p) {
  const e = S.editingSet;
  const chosen = new Set(e.styleIds);
  let last = null;
  let chips = '';
  p.styles.forEach(function (s) {
    if ((s.group || '') !== last) {
      if (last !== null) chips += '</div>';
      chips += (s.group ? '<h4 class="chip-group">' + esc(s.group) + '</h4>' : '') + '<div class="chips">';
      last = s.group || '';
    }
    const on = chosen.has(s.id);
    chips += '<button type="button" class="chip ' + (on ? 'on' : '') + '" data-act="set-toggle" data-sid="' + esc(s.id) + '" aria-pressed="' + on + '">' +
      '<span class="box">' + (on ? '✓' : '') + '</span>' + esc(s.name) + '</button>';
  });
  if (last !== null) chips += '</div>';
  const missing = e.styleIds.filter(function (id) { return !findStyle(id); });
  const n = e.styleIds.length;
  return '<div class="set-editor">' +
    '<div class="edit-grid">' +
    field('組合名稱', '<input id="set-name" data-input="set-name" value="' + esc(e.name) + '">') +
    field('價格 NT$', '<input id="set-price" type="number" inputmode="numeric" min="0" data-input="set-price" value="' + e.price + '">') +
    field('起始庫存（組）', '<input id="set-stock" type="number" inputmode="numeric" pattern="[0-9]*" min="0" data-input="set-stock" value="' + esc(e.stock) + '">') +
    '</div>' +
    '<p class="set-count ' + (n === 8 ? 'ok' : '') + '">已選 <b>' + n + '</b> / 8 款' + (n === 8 ? ' ✓' : (n > 8 ? '（太多了，請取消 ' + (n - 8) + ' 款）' : '（還要選 ' + (8 - n) + ' 款）')) + '</p>' +
    (missing.length ? '<p class="warn">含 ' + missing.length + ' 個已刪除的款式，請取消勾選後重選。<button class="btn soft" data-act="set-drop-missing">移除已刪除款式</button></p>' : '') +
    chips +
    '<div class="row-actions"><button class="btn primary" data-act="set-save"' + (n === 8 && !missing.length ? '' : ' disabled') + '>儲存組合</button>' +
    '<button class="btn" data-act="set-cancel">取消</button></div></div>';
}

/* ---------- 動作 ---------- */

function styleUsedNow(id) {
  const ev = currentEvent();
  if (!ev) return 0;
  const u = Inventory.usageByStyle(eventOrders(ev))[id];
  return u ? u.total : 0;
}

function hasHistory(predicate) {
  return S.data.orders.some(function (o) { return o.items.some(predicate); });
}

Object.assign(ACTIONS, {
  'prod-mode': function (el) {
    S.prodMode = el.dataset.mode === 'edit' ? 'edit' : 'stock';
    render();
  },

  /** 庫存快改 → 跳到「商品編輯」並展開這個商品 */
  'prod-edit': function (el) {
    S.prodMode = 'edit';
    S.openProducts.add(el.dataset.pid);
    render();
    const card = document.querySelector('.prod-head[data-pid="' + CSS.escape(el.dataset.pid) + '"]');
    if (card) card.scrollIntoView({ block: 'start' });
  },

  'stk-step': function (el) {
    const id = el.dataset.sid;
    const t = stockTarget(id);
    if (!t) return;
    const ev = currentEvent();
    const cur = ev ? (Number(ev.stock[id]) || 0) : (Number(t.obj.stock) || 0);
    const r = setStartStock(id, cur + (el.dataset.d === '-1' ? -1 : 1));
    if (!r.ok) toast('已售出 ' + r.sold + (t.isSet ? ' 組' : ' 個') + '，起始庫存不能再少了');
    refreshStockRow(id);
  },

  'toggle-product': function (el) {
    const id = el.dataset.pid;
    if (S.openProducts.has(id)) S.openProducts.delete(id);
    else S.openProducts.add(id);
    render();
  },

  'expand-all': function () {
    if (S.openProducts.size) S.openProducts.clear();
    else shownProducts().forEach(function (p) { S.openProducts.add(p.id); });
    render();
  },

  'add-product': async function () {
    const name = await ask({ title: '新增商品', input: { label: '商品名稱', value: '' }, ok: '新增' });
    if (!name) return;
    const id = 'p-' + StallData.uid();
    S.data.products.push({ id: id, name: name, short: name.slice(0, 6), price: 0, unit: '個', img: 'img/badge.jpg', kind: 'normal', note: '', rules: [], styles: [] });
    S.openProducts.add(id);
    save();
    render();
    toast('已新增「' + name + '」，請設定單價與款式');
  },

  'del-product': async function (el) {
    const p = productById(el.dataset.pid);
    if (!p) return;
    const history = hasHistory(function (i) { return i.productId === p.id; });
    const ok = await ask({
      title: '刪除商品',
      message: '確定刪除「' + p.name + '」與它的 ' + p.styles.length + ' 個款式？' + (history ? '\n已有銷售紀錄：歷史統計會用名稱快照保留。' : ''),
      ok: '刪除', danger: true
    });
    if (!ok) return;
    S.data.archive.products[p.id] = { name: p.name, kind: p.kind };
    p.styles.forEach(function (s) {
      S.data.archive.styles[s.id] = { productId: p.id, productName: p.name, styleName: s.name, kind: p.kind };
      delete S.cart.styles[s.id];
      delete S.cart.gifts[s.id];
    });
    S.data.products = S.data.products.filter(function (x) { return x.id !== p.id; });
    if (S.data.settings.freeGift.productId === p.id) S.data.settings.freeGift.enabled = false;
    save();
    render();
    toast('已刪除「' + p.name + '」');
  },

  'add-rule': function (el) {
    const p = productById(el.dataset.pid);
    p.rules.push({ qty: 2, price: p.price * 2, distinct: false });
    save();
    render();
  },

  'del-rule': function (el) {
    const p = productById(el.dataset.pid);
    p.rules.splice(Number(el.dataset.i), 1);
    save();
    render();
  },

  'add-style': async function (el) {
    const p = productById(el.dataset.pid);
    const name = await ask({ title: '新增款式', input: { label: '款式名稱', value: '款' + (p.styles.length + 1) }, ok: '下一步' });
    if (!name) return;
    const stock = await ask({ title: '新增款式', message: '「' + name + '」的預設起始庫存（目前場次也會用這個數字）', input: { label: '數量', type: 'number', min: 0, value: p.styles[0] ? p.styles[0].stock : 0 }, ok: '新增' });
    if (stock === null) return;
    const last = p.styles[p.styles.length - 1];
    const s = { id: p.id + '-' + StallData.uid(), name: name, group: last ? last.group : '', stock: stock, color: StallData.COLORS[p.styles.length % StallData.COLORS.length] };
    p.styles.push(s);
    const ev = currentEvent();
    if (ev) ev.stock[s.id] = stock;
    save();
    render();
  },

  'del-style': async function (el) {
    const f = findStyle(el.dataset.sid);
    if (!f) return;
    const inSets = S.data.badgeSets.filter(function (set) { return set.styleIds.indexOf(f.style.id) >= 0; });
    const history = hasHistory(function (i) { return i.styleId === f.style.id || (i.styleIds && i.styleIds.indexOf(f.style.id) >= 0); });
    const msg = '確定刪除「' + f.product.name + '／' + f.style.name + '」？' +
      (history ? '\n已有銷售紀錄：歷史統計會保留名稱快照。' : '') +
      (inSets.length ? '\n注意：這款在組合「' + inSets.map(function (s) { return s.name; }).join('、') + '」裡，刪除後這些組合會停用，需重新編輯。' : '');
    const ok = await ask({ title: '刪除款式', message: msg, ok: '刪除', danger: true });
    if (!ok) return;
    S.data.archive.styles[f.style.id] = { productId: f.product.id, productName: f.product.name, styleName: f.style.name, kind: f.product.kind };
    f.product.styles = f.product.styles.filter(function (s) { return s.id !== f.style.id; });
    delete S.cart.styles[f.style.id];
    delete S.cart.gifts[f.style.id];
    save();
    render();
  },

  restock: async function (el) {
    const ev = currentEvent();
    const f = findStyle(el.dataset.sid);
    if (!ev || !f) return;
    const n = await ask({ title: '補貨', message: f.product.short + '／' + f.style.name + ' 本場起始庫存增加：', input: { label: '補貨數量', type: 'number', min: 1, value: 10 }, ok: '補貨' });
    if (!n) return;
    ev.stock[f.style.id] = (Number(ev.stock[f.style.id]) || 0) + n;
    save();
    render();
    toast(f.style.name + ' 補貨 +' + n);
  },

  'restock-all': async function (el) {
    const ev = currentEvent();
    const p = productById(el.dataset.pid);
    if (!ev || !p) return;
    const n = await ask({ title: '本類別補貨', message: p.name + ' 每一款本場起始庫存都增加：', input: { label: '每款補貨數量', type: 'number', min: 1, value: 10 }, ok: '補貨' });
    if (!n) return;
    p.styles.forEach(function (s) { ev.stock[s.id] = (Number(ev.stock[s.id]) || 0) + n; });
    save();
    render();
    toast(p.short + ' 每款 +' + n);
  },

  'default-all': async function (el) {
    const p = productById(el.dataset.pid);
    const n = await ask({ title: '預設起始庫存', message: p.name + ' 每一款的預設起始庫存（開新場次時帶入）設為：', input: { label: '每款數量', type: 'number', min: 0, value: p.styles[0] ? p.styles[0].stock : 0 }, ok: '套用' });
    if (n === null) return;
    p.styles.forEach(function (s) { s.stock = n; });
    if (p.tentative) delete p.tentative;
    save();
    render();
    toast(p.short + ' 預設每款 ' + n);
  },

  'event-all': async function (el) {
    const ev = currentEvent();
    const p = productById(el.dataset.pid);
    if (!ev) return;
    const n = await ask({ title: '本場起始庫存', message: p.name + ' 每一款本場起始庫存設為（不會低於該款已售出數量）：', input: { label: '每款數量', type: 'number', min: 0, value: p.styles[0] ? (ev.stock[p.styles[0].id] || 0) : 0 }, ok: '套用' });
    if (n === null) return;
    let raised = 0;
    p.styles.forEach(function (s) {
      const min = styleUsedNow(s.id);
      if (n < min) raised++;
      ev.stock[s.id] = Math.max(n, min);
    });
    save();
    render();
    toast(raised ? '已套用；' + raised + ' 款因已售出較多而設為已售數量' : p.short + ' 本場每款 ' + n);
  },

  'set-new': function (el) {
    S.editingSet = { id: null, productId: el.dataset.pid, name: '新組合', price: 180, stock: 0, styleIds: [] };
    render();
  },

  'set-edit': function (el) {
    const set = setById(el.dataset.set);
    const ev = currentEvent();
    S.editingSet = { id: set.id, productId: set.productId || 'badge', name: set.name, price: set.price,
      stock: ev ? (Number(ev.stock[set.id]) || 0) : (Number(set.stock) || 0), styleIds: set.styleIds.slice() };
    render();
  },

  'set-toggle': function (el) {
    const e = S.editingSet;
    const id = el.dataset.sid;
    const i = e.styleIds.indexOf(id);
    if (i >= 0) e.styleIds.splice(i, 1);
    else if (e.styleIds.length >= 8) {
      toast('最多 8 款，請先取消一款');
      return;
    } else e.styleIds.push(id);
    render();
  },

  'set-drop-missing': function () {
    S.editingSet.styleIds = S.editingSet.styleIds.filter(function (id) { return findStyle(id); });
    render();
  },

  'set-cancel': function () {
    S.editingSet = null;
    render();
  },

  'set-save': function () {
    const e = S.editingSet;
    const name = (e.name || '').trim();
    if (!name) {
      toast('請輸入組合名稱');
      return;
    }
    if (e.styleIds.length !== 8) {
      toast('必須正好選 8 款');
      return;
    }
    const price = toInt(e.price, 0);
    const rawStock = String(e.stock === undefined || e.stock === null ? '' : e.stock).trim();
    if (!/^\d+$/.test(rawStock)) {
      toast('起始庫存請輸入 0 以上的整數');
      return;
    }
    const stock = parseInt(rawStock, 10);
    const ev = currentEvent();
    if (e.id) {
      const sold = styleUsedNow(e.id);
      if (stock < sold) {
        toast('這種組合已售出 ' + sold + ' 組，起始庫存不能低於 ' + sold);
        return;
      }
      const set = setById(e.id);
      set.name = name;
      set.price = price;
      set.styleIds = e.styleIds.slice();
      set.stock = stock;
      if (ev) ev.stock[set.id] = stock;
    } else {
      // 新組合：獨立庫存，預設庫存與目前場次的起始庫存都用輸入的數字
      const set = { id: 'set-' + StallData.uid(), name: name, price: price, productId: e.productId, stock: stock, styleIds: e.styleIds.slice() };
      S.data.badgeSets.push(set);
      if (ev) ev.stock[set.id] = stock;
    }
    S.editingSet = null;
    save();
    render();
    toast('已儲存組合「' + name + '」');
  },

  'set-del': async function (el) {
    const set = setById(el.dataset.set);
    const ok = await ask({ title: '刪除組合', message: '確定刪除「' + set.name + '」？已賣出的紀錄會保留名稱快照。', ok: '刪除', danger: true });
    if (!ok) return;
    S.data.archive.sets[set.id] = { name: set.name, price: set.price, styleIds: set.styleIds.slice() };
    S.data.badgeSets = S.data.badgeSets.filter(function (s) { return s.id !== set.id; });
    delete S.cart.sets[set.id];
    save();
    render();
  }
});

Object.assign(CHANGES, {
  'p-field': function (el) {
    const p = productById(el.dataset.pid);
    const f = el.dataset.field;
    if (f === 'price') p.price = toInt(el.value, 0);
    else if (f === 'name' || f === 'short' || f === 'unit') {
      const v = el.value.trim();
      if (!v && f === 'name') {
        el.value = p.name;
        return;
      }
      p[f] = v || (f === 'unit' ? '個' : p.name);
    } else p[f] = el.value;
    save();
    render();
  },

  's-field': function (el) {
    const f = findStyle(el.dataset.sid);
    if (!f) return;
    const k = el.dataset.field;
    if (k === 'stock') {
      f.style.stock = toInt(el.value, 0);
      if (f.product.tentative) delete f.product.tentative;
      el.value = f.style.stock;
    } else if (k === 'name') {
      const v = el.value.trim();
      if (v) f.style.name = v;
      else el.value = f.style.name;
    } else f.style[k] = el.value.trim();
    save();
    if (k === 'group') render();
  },

  'stk-set': function (el) {
    const id = el.dataset.sid;
    const raw = String(el.value).trim();
    const n = /^\d+$/.test(raw) ? parseInt(raw, 10) : NaN;
    const r = setStartStock(id, n);
    if (!r.ok && r.start !== undefined) {
      if (Number.isFinite(n) && n < r.min) alertBox('無法設定', '這款已售出／已發出 ' + r.sold + (setById(id) ? ' 組' : ' 個') + '，起始庫存不能低於 ' + r.min + '（剩餘不能變成負數）。已改回 ' + r.start + '。');
      else toast('請輸入 0 以上的整數');
    }
    refreshStockRow(id);
  },

  'ev-stock': function (el) {
    const ev = currentEvent();
    const id = el.dataset.sid;
    const n = toInt(el.value, 0);
    const min = styleUsedNow(id);
    if (n < min) {
      el.value = ev.stock[id] || 0;
      alertBox('無法設定', '本場起始庫存不能低於已售出／已發出的數量（' + min + '）。');
      return;
    }
    ev.stock[id] = n;
    save();
    render();
  },

  rule: function (el) {
    const p = productById(el.dataset.pid);
    const r = p.rules[Number(el.dataset.i)];
    const f = el.dataset.field;
    if (f === 'distinct') r.distinct = el.checked;
    else r[f] = toInt(el.value, f === 'qty' ? 1 : 0);
    if (r.distinct && r.qty !== p.styles.length) toast('提醒：每款各一的數量要等於款數（' + p.styles.length + '）才會套用');
    save();
    render();
  }
});

Object.assign(INPUTS, {
  'set-name': function (el) { if (S.editingSet) S.editingSet.name = el.value; },
  'set-price': function (el) { if (S.editingSet) S.editingSet.price = el.value; },
  'set-stock': function (el) { if (S.editingSet) S.editingSet.stock = el.value; }
});
