/*
 * data.js — 預載商品、預設資料、資料遷移與備份驗證（不依賴畫面）
 * 瀏覽器：window.StallData；Node：module.exports
 */
(function (root) {
  'use strict';

  const STORAGE_KEY = 'stall-tracker-data-v2';
  const COLORS = ['#ffe4ee', '#efe6ff', '#e3f5ea', '#fff1d9', '#e4f1ff', '#fde7f7'];
  const IMAGES = [
    'img/mirror.jpg', 'img/fan.jpg', 'img/postcard-1.jpg', 'img/postcard-2.jpg', 'img/badge.jpg',
    'img/sticker.jpg', 'img/collab-waffle.jpg', 'img/free-acquaint.jpg', 'img/free-sticker.jpg',
    'img/free-globe.jpg', 'img/free-exchange.jpg'
  ];

  /**
   * 款式預設照片對照表（依款式 id）。款式資料本身不存 img，
   * 所以已存在 iPad 的 localStorage 資料不必遷移就能顯示照片。
   */
  const STYLE_IMAGES = {};
  for (let n = 1; n <= 8; n++) {
    STYLE_IMAGES['mirror-' + n] = 'img/mirror-style-' + n + '.jpg';
    STYLE_IMAGES['fan-' + n] = 'img/fan-style-' + n + '.jpg';
    STYLE_IMAGES['sticker-o-' + n] = 'img/sticker-o-' + n + '.jpg';
    STYLE_IMAGES['sticker-x-' + n] = 'img/sticker-x-' + n + '.jpg';
    STYLE_IMAGES['badge-o-' + n] = 'img/badge-o-' + n + '.jpg';
    STYLE_IMAGES['badge-x-' + n] = 'img/badge-x-' + n + '.jpg';
  }
  /** v6.2：明信片兩款的款式照片（從海報裁出來的方形縮圖；分類縮圖仍用 img/postcard-1.jpg）。 */
  STYLE_IMAGES['postcard-1'] = 'img/postcard-style-1.jpg';
  STYLE_IMAGES['postcard-2'] = 'img/postcard-style-2.jpg';
  /** 徽章 8 入組預設照片（依組合 id）。 */
  const SET_IMAGES = { 'set-o': 'img/badge-set-o.jpg', 'set-x': 'img/badge-set-x.jpg' };

  /** 8 個角色（款式 1–8 的順序）。款名格式「<角色>．<品項>」，中間是全形句點 U+FF0E。 */
  const CHARACTERS = ['太陽果', '雪人', '鴉鴉', '塗鴉嘰', '章章', '波萬', '小寶', '兔球球'];
  const NAME_DOT = '\uFF0E';

  function characterNames(item) {
    return CHARACTERS.map(function (c) { return c + NAME_DOT + item; });
  }

  /**
   * v5.1 改名對照：款式 id → { from: 舊的預留名稱, to: 角色名稱 }。
   * 只有名稱「仍是預留名稱」時才會改（見 renamePlaceholders）。
   */
  const STYLE_RENAMES = {};
  [
    ['mirror', '款', '隨身鏡'], ['fan', '款', '小透扇'],
    ['sticker-o', '原色', '轉印貼'], ['sticker-x', '異色', '異色轉印貼'],
    ['badge-o', '原色', '徽章'], ['badge-x', '異色', '異色徽章']
  ].forEach(function (row) {
    CHARACTERS.forEach(function (c, i) {
      STYLE_RENAMES[row[0] + '-' + (i + 1)] = { from: row[1] + (i + 1), to: c + NAME_DOT + row[2] };
    });
  });
  const SET_RENAMES = {
    'set-o': { from: '原色8入組', to: '徽章八入組（原色）' },
    'set-x': { from: '異色8入組', to: '徽章八入組（異色）' }
  };

  /**
   * 顯示用：訂單明細裡的名稱快照如果還是 v5.1 之前的預留名稱（款1、原色1、原色8入組…），
   * 換成目前的名稱（款式／組合已刪除時用角色名稱）。快照本身不改寫；其他名稱原樣回傳。
   * @param id 款式 id 或組合 id；liveName 目前的名稱（沒有就傳 ''）
   */
  function snapshotName(id, name, liveName) {
    const r = own(STYLE_RENAMES, id) || own(SET_RENAMES, id);
    if (r && typeof name === 'string' && name.trim() === r.from) return liveName || r.to;
    return name;
  }

  function own(map, key) {
    return typeof key === 'string' && Object.prototype.hasOwnProperty.call(map, key) ? map[key] : null;
  }

  /**
   * v5.1 安全遷移：把仍是預留名稱（款1…款8、原色1…、異色1…、原色8入組、異色8入組）的
   * 款式／預設組合改成角色名稱。使用者改過的名稱、庫存、價格、訂單（含名稱快照）一律不動。
   * 直接修改傳入的 data；可重複執行。回傳改了幾個名稱。
   */
  function renamePlaceholders(data) {
    let changed = 0;
    function apply(obj, map) {
      const r = obj && own(map, obj.id);
      if (r && typeof obj.name === 'string' && obj.name.trim() === r.from) {
        obj.name = r.to;
        changed++;
      }
    }
    (Array.isArray(data.products) ? data.products : []).forEach(function (p) {
      (Array.isArray(p.styles) ? p.styles : []).forEach(function (s) { apply(s, STYLE_RENAMES); });
    });
    (Array.isArray(data.badgeSets) ? data.badgeSets : []).forEach(function (set) { apply(set, SET_RENAMES); });
    return changed;
  }

  /** 款式照片路徑；沒有照片回傳 ''（畫面維持淡色底 + 款名）。款式自己有 img 欄位時優先。 */
  function styleImg(style) {
    if (!style) return '';
    if (typeof style.img === 'string' && style.img) return style.img;
    return own(STYLE_IMAGES, style.id) || '';
  }

  /** 徽章組合照片路徑；沒有回傳 ''。組合自己有 img 欄位時優先。 */
  function setImg(set) {
    if (!set) return '';
    if (typeof set.img === 'string' && set.img) return set.img;
    return own(SET_IMAGES, set.id) || '';
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function clone(x) {
    return JSON.parse(JSON.stringify(x));
  }

  /** stock 可以是數字（每款相同）或陣列（依款式順序）。 */
  function makeStyles(prefix, names, stock, group) {
    return names.map(function (name, i) {
      return { id: prefix + '-' + (i + 1), name: name, group: group || '', stock: Array.isArray(stock) ? stock[i] : stock, color: COLORS[i % COLORS.length] };
    });
  }

  /**
   * 8 款隨身鏡的實際起始庫存（依角色順序：太陽果、雪人、鴉鴉、塗鴉嘰、章章、波萬、小寶、兔球球）。
   * v6.3 再次修正後合計 176（v6b 當時是 19／12／18／18／19／24／17／18，合計 145）。
   * 既是新安裝的預設值，也是一次性強制修正要寫入的數字。兩個標記：
   *  - MIRROR_STOCK_MIGRATION（v6b，使用者的裝置已經套用過）
   *  - MIRROR_STOCK_MIGRATION_2（v6.3 再次修正；一定要是新標記，舊標記已經存在的裝置才會再套用一次）
   * 兩次修正寫入的都是「現在這張表」，所以很舊的資料同時缺兩個標記時，不管順序結果都是新數字。
   */
  const MIRROR_STOCK = [22, 16, 21, 22, 24, 30, 21, 20];
  const MIRROR_STOCK_MIGRATION = 'mirror-stock-force-2026-12';
  const MIRROR_STOCK_MIGRATION_2 = 'mirror-stock-2026-12-12b';

  /**
   * v6.1：徽章八入組是事先包好的，有自己的庫存（和單顆徽章分開）。
   *  - 兩種八入組（set-o 原色、set-x 異色）各 12 組；散裝單顆：原色每款 18、異色每款 19。
   *  - 組合的預設庫存存在 badgeSets[].stock；場次的起始庫存存在 event.stock[組合 id]（和款式同一張表）。
   *  - 既是新安裝的預設值，也是一次性強制修正（forceBadgeStock）要寫入的數字。
   */
  const BADGE_SET_STOCK = 12;
  const BADGE_STOCK = { o: 18, x: 19 };
  const BADGE_STOCK_MIGRATION = 'badge-set-separate-2026-12';
  const FORCED_SET_IDS = ['set-o', 'set-x'];

  /**
   * v6.2：帥哥明信片兩款的實際庫存：祁教授帥帥款（postcard-1）55 張、星星王子帥帥款（postcard-2）45 張。
   * 既是新安裝的預設值，也是一次性強制修正（forcePostcardStock）要寫入的數字。
   * 使用者的裝置已經有 v6.1 的標記，所以這次用新的標記，不併入 BADGE_STOCK_MIGRATION。
   */
  const POSTCARD_STOCK = { 'postcard-1': 55, 'postcard-2': 45 };
  const POSTCARD_NAME_HINTS = { 'postcard-1': '祁教授', 'postcard-2': '星星王子' };
  const POSTCARD_STOCK_MIGRATION = 'postcard-stock-2026-12';

  /**
   * v6.1 追加：轉印貼 16 款（原色 8＋異色 8）每款 22 張、小透扇 8 款每款 40 個（合計 320；滿額贈的小透扇也從這裡扣）。
   * 既是新安裝的預設值，也併入同一次一次性強制修正（forceBadgeStock，標記 BADGE_STOCK_MIGRATION）。
   * 轉印貼沒有組合商品（只有 3 張 50、8 張 120 的計價優惠）。
   */
  const STICKER_STOCK = 22;
  const FAN_STOCK = 40;

  /**
   * v6c：隱藏的商品 id（送完為止、不追蹤的贈品）。
   *  - 'acquaint'：認親小物／免費貼紙；'waffle'：波萬烤焦鬆餅。
   *  - 只是「不顯示」：商品資料、場次庫存、過去的訂單都原樣保留，不做任何遷移寫入。
   *  - 要恢復顯示：把 id 從這個陣列拿掉（全部恢復就改成 []）。
   *  - 個別商品物件上有 hidden === true 也會被當成隱藏（目前畫面上沒有開關）。
   */
  const HIDDEN_PRODUCT_IDS = ['acquaint', 'waffle'];

  /** 這個商品是不是被隱藏（不出現在銷售、商品、場次庫存設定、統計的庫存清單）。 */
  function isHiddenProduct(p) {
    return !!p && (p.hidden === true || HIDDEN_PRODUCT_IDS.indexOf(p.id) >= 0);
  }

  /** 沒有被隱藏的商品（順序不變；回傳新陣列，元素是同一個物件）。 */
  function visibleProducts(data) {
    return (data && Array.isArray(data.products) ? data.products : []).filter(function (p) { return !isHiddenProduct(p); });
  }

  /** 這個款式屬於被隱藏的商品嗎（款式不存在回傳 false）。 */
  function isHiddenStyle(data, styleId) {
    const f = findStyle(data, styleId);
    return !!f && isHiddenProduct(f.product);
  }

  function numbered(label, n) {
    return Array.from({ length: n }, function (_, i) { return label + (i + 1); });
  }

  /** stock 可以是數字（原色、異色相同）或 [原色每款, 異色每款]。 */
  function groupedStyles(prefix, stock, item) {
    const so = Array.isArray(stock) ? stock[0] : stock;
    const sx = Array.isArray(stock) ? stock[1] : stock;
    const a = makeStyles(prefix + '-o', characterNames(item), so, '原色');
    const b = makeStyles(prefix + '-x', characterNames('異色' + item), sx, '異色');
    b.forEach(function (s, i) { s.color = COLORS[(i + 3) % COLORS.length]; });
    return a.concat(b);
  }

  /** 預載商品（價格依海報；隨身鏡、小徽章是實際數量，其他庫存為「每款平分」的假設，開賣前請在商品分頁調整）。 */
  function defaultProducts() {
    return [
      {
        id: 'mirror', name: '7cm 壓克力隨身鏡', short: '隨身鏡', price: 200, unit: '個', img: 'img/mirror.jpg', kind: 'normal',
        note: '附可拆同款壓克力小吊飾', rules: [{ qty: 2, price: 380, distinct: false }, { qty: 3, price: 500, distinct: false }],
        styles: makeStyles('mirror', characterNames('隨身鏡'), MIRROR_STOCK)
      },
      {
        id: 'fan', name: '4.5cm 應援小透扇', short: '小透扇', price: 20, unit: '個', img: 'img/fan.jpg', kind: 'normal',
        note: '附同色珠鏈', rules: [{ qty: 8, price: 120, distinct: true }],
        styles: makeStyles('fan', characterNames('小透扇'), FAN_STOCK)
      },
      {
        id: 'postcard', name: '帥哥明信片', short: '明信片', price: 30, unit: '張', img: 'img/postcard-1.jpg', kind: 'normal',
        note: '', tentative: true, rules: [],
        styles: makeStyles('postcard', ['祁教授帥帥款', '星星王子帥帥款'], [POSTCARD_STOCK['postcard-1'], POSTCARD_STOCK['postcard-2']])
      },
      {
        id: 'badge', name: '2.5cm 迷你小徽章', short: '小徽章', price: 30, unit: '個', img: 'img/badge.jpg', kind: 'normal',
        note: '原色/異色可混搭', rules: [{ qty: 2, price: 50, distinct: false }],
        styles: groupedStyles('badge', [BADGE_STOCK.o, BADGE_STOCK.x], '徽章')
      },
      {
        id: 'sticker', name: '3cm 轉印貼', short: '轉印貼', price: 20, unit: '張', img: 'img/sticker.jpg', kind: 'normal',
        note: '原色8款｜異色8款', rules: [{ qty: 3, price: 50, distinct: false }, { qty: 8, price: 120, distinct: false }],
        styles: groupedStyles('sticker', STICKER_STOCK, '轉印貼')
      },
      {
        id: 'acquaint', name: '認親小物／免費貼紙', short: '認親小物', price: 0, unit: '張', img: 'img/free-acquaint.jpg', kind: 'freebie',
        note: '數量有限・每人限領一張', tentative: true, rules: [],
        styles: [{ id: 'acquaint-1', name: '認親小物', group: '', stock: 50, color: COLORS[1] }]
      },
      {
        id: 'waffle', name: '波萬烤焦鬆餅', short: '烤焦鬆餅', price: 0, unit: '份', img: 'img/collab-waffle.jpg', kind: 'freebie',
        note: '購買 C07/C08 商品可領一份・送完為止', tentative: true, rules: [],
        styles: [{ id: 'waffle-1', name: '波萬烤焦鬆餅', group: '', stock: 50, color: COLORS[3] }]
      }
    ];
  }

  function defaultSets() {
    return [
      { id: 'set-o', name: SET_RENAMES['set-o'].to, price: 180, productId: 'badge', stock: BADGE_SET_STOCK, styleIds: numbered('badge-o-', 8) },
      { id: 'set-x', name: SET_RENAMES['set-x'].to, price: 180, productId: 'badge', stock: BADGE_SET_STOCK, styleIds: numbered('badge-x-', 8) }
    ];
  }

  function defaultSettings() {
    return {
      date: '12.13 / DAY 2',
      event: 'CWT 74 | C08',
      brand: 'risuchill',
      low: 10,
      freeGift: { enabled: true, productId: 'fan', threshold: 300 }
    };
  }

  /** 場次起始庫存表：每個款式的預設庫存；有傳 sets 時也放進每個徽章組合的預設庫存（key 是組合 id）。 */
  function stockFromDefaults(products, sets) {
    const stock = {};
    products.forEach(function (p) { p.styles.forEach(function (s) { stock[s.id] = s.stock; }); });
    (sets || []).forEach(function (set) { stock[set.id] = stockInt(set.stock); });
    return stock;
  }

  function stockInt(x) {
    const n = Math.floor(Number(x));
    return Number.isFinite(n) && n > 0 ? n : 0;
  }

  function defaults(now) {
    const products = defaultProducts();
    const sets = defaultSets();
    return {
      version: 2,
      migrations: [MIRROR_STOCK_MIGRATION, BADGE_STOCK_MIGRATION, POSTCARD_STOCK_MIGRATION, MIRROR_STOCK_MIGRATION_2],   // 新安裝的預設值已經是修正後的數字，不需要再強制套用
      products: products,
      badgeSets: sets,
      events: [{
        id: 'ev-' + uid(), name: 'CWT 74 DAY 2（12/13）', startedAt: new Date(now || Date.now()).toISOString(),
        endedAt: null, stock: stockFromDefaults(products, sets)
      }],
      orders: [],
      archive: { products: {}, styles: {}, sets: {} },
      settings: defaultSettings()
    };
  }

  /* ---------- 範例銷售（?demo=1 / 設定 > 載入範例資料） ---------- */

  /** 建立一筆訂單物件（與 UI 結帳相同的計價函式）。 */
  function buildOrder(data, opts) {
    const Pricing = root && root.Pricing ? root.Pricing : require('./pricing.js');
    const styleQty = opts.styles || {};
    const setQty = opts.sets || {};
    const gifts = opts.gifts || {};
    const priced = Pricing.priceOrder(data.products, styleQty, data.badgeSets, setQty);
    const items = [];
    priced.rows.forEach(function (row) {
      const p = row.product;
      p.styles.forEach(function (s) {
        const qty = styleQty[s.id];
        if (!qty) return;
        items.push({
          type: 'style', productId: p.id, styleId: s.id, productName: p.name, styleName: s.name,
          qty: qty, unitPrice: p.price, amount: row.result.amounts[s.id] || 0, free: p.kind === 'freebie'
        });
      });
    });
    priced.setRows.forEach(function (row) {
      items.push(setItem(data, row.set, row.qty));
    });
    Object.keys(gifts).forEach(function (id) {
      const qty = gifts[id];
      if (!qty) return;
      const found = findStyle(data, id);
      if (!found) return;
      items.push({
        type: 'style', productId: found.product.id, styleId: id, productName: found.product.name, styleName: found.style.name,
        qty: qty, unitPrice: 0, amount: 0, free: true, gift: true
      });
    });
    return {
      id: 'o-' + uid(),
      eventId: opts.eventId,
      time: opts.time || new Date().toISOString(),
      items: items,
      subtotal: priced.subtotal,
      discount: priced.discount,
      total: priced.total,
      bundles: priced.rows.filter(function (r) { return r.result.detail; }).map(function (r) {
        return { productId: r.product.id, productName: r.product.name, detail: r.result.detail, discount: r.result.discount };
      }),
      freebieOnly: items.length > 0 && items.every(function (i) { return i.free; })
    };
  }

  function setItem(data, set, qty) {
    const names = set.styleIds.map(function (id) {
      const f = findStyle(data, id);
      return f ? f.style.name : (data.archive && data.archive.styles[id] ? data.archive.styles[id].styleName : id);
    });
    return {
      type: 'set', setId: set.id, productId: set.productId || 'badge', productName: '徽章8入組',
      setName: set.name, styleName: set.name, styleIds: set.styleIds.slice(), styleNames: names,
      qty: qty, unitPrice: set.price, amount: set.price * qty, free: false
    };
  }

  function findStyle(data, styleId) {
    for (let i = 0; i < data.products.length; i++) {
      const p = data.products[i];
      for (let j = 0; j < p.styles.length; j++) {
        if (p.styles[j].id === styleId) return { product: p, style: p.styles[j] };
      }
    }
    return null;
  }

  /* ---------- 歷史訂單修改 / 刪除（純函式，Node 可測） ---------- */

  function lib(name, file) {
    return root && root[name] ? root[name] : require(file);
  }

  function sameIds(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    const x = a.slice().sort();
    const y = b.slice().sort();
    return x.every(function (id, i) { return id === y[i]; });
  }

  function addQty(map, id, n) {
    map[id] = (map[id] || 0) + n;
  }

  /**
   * 把一筆訂單拆成可以修改的草稿。
   * @returns {styles:{styleId:n}, sets:{setId:n}, gifts:{styleId:n}, locked:[明細]}
   *  - styles：單品與無料贈品；gifts：滿額贈；sets：徽章 8 入組。
   *  - locked：無法重新計價的明細（款式／組合已刪除、組合內容已改過、商品類型已變），
   *    只能原樣保留或整行移除，金額與庫存用量照原本的紀錄。
   */
  function orderDraft(data, order) {
    const draft = { styles: {}, sets: {}, gifts: {}, locked: [] };
    ((order && order.items) || []).forEach(function (item) {
      const qty = Math.floor(Number(item.qty) || 0);
      if (qty <= 0) return;
      if (item.type === 'set') {
        const set = (data.badgeSets || []).find(function (s) { return s.id === item.setId; });
        if (set && sameIds(set.styleIds, item.styleIds)) addQty(draft.sets, set.id, qty);
        else draft.locked.push(clone(item));
        return;
      }
      const found = findStyle(data, item.styleId);
      if (!found) {
        draft.locked.push(clone(item));
        return;
      }
      if (item.gift) {
        addQty(draft.gifts, item.styleId, qty);
        return;
      }
      if ((found.product.kind === 'freebie') !== !!item.free) {
        draft.locked.push(clone(item));
        return;
      }
      addQty(draft.styles, item.styleId, qty);
    });
    return draft;
  }

  function lockedTotals(locked) {
    let amount = 0;
    let gifts = 0;
    (locked || []).forEach(function (i) {
      if (i.gift) gifts += Math.floor(Number(i.qty) || 0);
      if (!i.free) amount += Number(i.amount) || 0;
    });
    return { amount: amount, gifts: gifts };
  }

  function cleanMap(map) {
    const out = {};
    Object.keys(map || {}).forEach(function (id) {
      const n = Math.floor(Number(map[id]) || 0);
      if (n > 0) out[id] = n;
    });
    return out;
  }

  /**
   * 試算修改後的訂單（不改動 data）。
   * 可用庫存 = 該場剩餘 + 這筆訂單原本佔用的數量（也就是「不含這筆訂單」時的剩餘）。
   * @returns {ok:true, order, changed, total, allowed, chosen, remaining}
   *       或 {ok:false, error:'missing'|'empty'|'stock'|'gift', short?, allowed?, chosen?, total?, remaining?}
   *  - remaining：不含這筆訂單（但含保留的鎖定明細）時各款式的剩餘，供畫面顯示可用數量。
   */
  function previewOrderEdit(data, orderId, draft, now) {
    const Pricing = lib('Pricing', './pricing.js');
    const Inventory = lib('Inventory', './inventory.js');
    const order = (data.orders || []).find(function (o) { return o.id === orderId; });
    if (!order) return { ok: false, error: 'missing' };
    const ev = (data.events || []).find(function (e) { return e.id === order.eventId; });
    if (!ev) return { ok: false, error: 'missing' };
    const cart = { styles: cleanMap(draft.styles), sets: cleanMap(draft.sets), gifts: cleanMap(draft.gifts) };
    const locked = (draft.locked || []).map(clone);

    const others = data.orders.filter(function (o) { return o.eventId === ev.id && o.id !== order.id; });
    const remaining = Inventory.remainingMap(ev, others.concat([{ items: locked }]));
    const before = {};                          // 這筆訂單原本各款式的用量（扣掉仍保留的鎖定明細）
    order.items.forEach(function (item) {
      Inventory.itemUsage(item).forEach(function (u) { addQty(before, u[0], u[1]); });
    });
    locked.forEach(function (item) {
      Inventory.itemUsage(item).forEach(function (u) { addQty(before, u[0], -u[1]); });
    });

    const priced = Pricing.priceOrder(data.products, cart.styles, data.badgeSets, cart.sets);
    const kept = lockedTotals(locked);
    const total = priced.total + kept.amount;
    const allowed = Pricing.giftCount(total, data.settings && data.settings.freeGift);
    const chosen = Object.keys(cart.gifts).reduce(function (a, id) { return a + cart.gifts[id]; }, 0) + kept.gifts;
    const info = { total: total, allowed: allowed, chosen: chosen, remaining: remaining };

    const original = orderDraft(data, order);
    const same = function (a, b) { return JSON.stringify(sorted(a)) === JSON.stringify(sorted(b)); };
    const changed = !(same(original.styles, cart.styles) && same(original.sets, cart.sets) && same(original.gifts, cart.gifts) &&
      original.locked.length === locked.length);
    if (!changed) return Object.assign({ ok: true, changed: false, order: order }, info, { total: Number(order.total) || 0 });

    const hasItems = Object.keys(cart.styles).length || Object.keys(cart.sets).length || Object.keys(cart.gifts).length || locked.length;
    if (!hasItems) return Object.assign({ ok: false, error: 'empty' }, info);

    // 只擋「比原本用得更多」而且超過可用庫存的款式／組合；原本就有的數量一律可以保留。
    const short = Inventory.checkCart(cart, data.badgeSets, remaining).filter(function (x) {
      return x.missing || x.need > (before[x.setId || x.styleId] || 0);
    });
    if (short.length) return Object.assign({ ok: false, error: 'stock', short: short }, info);
    if (chosen > allowed) return Object.assign({ ok: false, error: 'gift' }, info);

    const built = buildOrder(data, { eventId: ev.id, styles: cart.styles, sets: cart.sets, gifts: cart.gifts, time: order.time });
    const items = built.items.concat(locked);
    const next = Object.assign({}, order, {
      items: items,
      subtotal: built.subtotal + kept.amount,
      discount: built.discount,
      total: total,
      bundles: built.bundles,
      freebieOnly: items.length > 0 && items.every(function (i) { return i.free; }),
      editedAt: new Date(now || Date.now()).toISOString()
    });
    return Object.assign({ ok: true, changed: true, order: next }, info);
  }

  function sorted(map) {
    return Object.keys(map || {}).sort().map(function (k) { return [k, map[k]]; });
  }

  /**
   * 修改一筆歷史訂單：重新計價（組合優惠、滿額贈數量上限），庫存改以新的明細計算
   *（舊明細退回、新明細扣除；徽章組合只扣組合自己的庫存）。超出可用庫存或贈品超過可送數量時不會改動資料。
   * 訂單保留原本的 id、時間與在清單中的位置，並記錄 editedAt。
   */
  function applyOrderEdit(data, orderId, draft, now) {
    const result = previewOrderEdit(data, orderId, draft, now);
    if (result.ok && result.changed) {
      const index = data.orders.findIndex(function (o) { return o.id === orderId; });
      data.orders[index] = result.order;
    }
    return result;
  }

  /** 刪除整筆訂單（庫存自動回復，因為剩餘是由訂單算出來的）。回傳被刪除的訂單或 null。 */
  function removeOrder(data, orderId) {
    const index = (data.orders || []).findIndex(function (o) { return o.id === orderId; });
    if (index < 0) return null;
    return data.orders.splice(index, 1)[0];
  }

  function demo(now) {
    const data = defaults(now);
    const ev = data.events[0];
    const base = new Date(now || Date.now());
    function at(h, m) {
      const d = new Date(base);
      d.setHours(h, m, 0, 0);
      return d.toISOString();
    }
    const list = [
      { time: at(10, 12), styles: { 'mirror-1': 1, 'mirror-3': 1, 'sticker-o-1': 3, 'sticker-x-2': 2 }, gifts: { 'fan-2': 1 } },
      { time: at(10, 40), styles: { 'badge-o-1': 2, 'badge-x-4': 1, 'postcard-1': 1, 'acquaint-1': 1 } },
      { time: at(11, 5), styles: { 'fan-1': 1, 'fan-2': 1, 'fan-3': 1, 'fan-4': 1, 'fan-5': 1, 'fan-6': 1, 'fan-7': 1, 'fan-8': 1 } },
      { time: at(11, 48), sets: { 'set-o': 1 }, styles: { 'badge-o-3': 3 }, gifts: { 'fan-5': 1 } },
      { time: at(12, 30), styles: { 'mirror-2': 2, 'mirror-6': 1, 'postcard-2': 2, 'waffle-1': 1 }, gifts: { 'fan-1': 1, 'fan-8': 1 } },
      { time: at(13, 15), styles: { 'sticker-o-4': 4, 'sticker-o-5': 4, 'sticker-x-1': 1 } },
      { time: at(13, 50), styles: { 'acquaint-1': 1 } },
      { time: at(14, 20), sets: { 'set-x': 1 }, styles: { 'badge-x-2': 1, 'badge-o-6': 1 } },
      { time: at(15, 35), styles: { 'mirror-4': 1, 'fan-3': 2, 'badge-o-1': 1 } }
    ];
    list.forEach(function (o) {
      o.eventId = ev.id;
      data.orders.push(buildOrder(data, o));
    });
    return data;
  }

  /* ---------- 遷移與驗證 ---------- */

  /** 隨身鏡修正的對象：先用款式 id（mirror-1…8）找；找不到時在隨身鏡商品裡用角色名稱找。 */
  function mirrorTargets(data) {
    const products = Array.isArray(data.products) ? data.products : [];
    const mirror = products.find(function (p) { return p && p.id === 'mirror'; });
    const out = [];
    const taken = new Set();
    CHARACTERS.forEach(function (c, i) {
      const id = 'mirror-' + (i + 1);
      let style = null;
      products.forEach(function (p) {
        (Array.isArray(p.styles) ? p.styles : []).forEach(function (s) { if (!style && s && s.id === id) style = s; });
      });
      if (!style && mirror) {
        style = (mirror.styles || []).find(function (s) {
          return s && typeof s.name === 'string' && !taken.has(s.id) && s.name.trim().indexOf(c) === 0 && s.name.indexOf('隨身鏡') > 0;
        }) || null;
      }
      if (style) {
        taken.add(style.id);
        out.push({ style: style, stock: MIRROR_STOCK[i] });
      }
    });
    return out;
  }

  /**
   * v6b 一次性「強制」修正：把 8 款隨身鏡的庫存設成 MIRROR_STOCK（不管之前有沒有改過）。
   *  - 改兩個地方：款式的預設起始庫存（style.stock）、進行中場次的起始庫存（event.stock[id]）。
   *  - 已結束的場次、其他商品、訂單、價格一律不動。
   *  - 進行中場次如果已經賣出的數量比新數字多，起始庫存設為「已賣出數量」（剩餘 0，不會變負數），
   *    預設起始庫存仍設為新數字；這種款式列在回傳的 clamped。
   *  - 套用後在 data.migrations 記下 MIRROR_STOCK_MIGRATION；標記已存在就什麼都不做，
   *    所以之後手動改的庫存不會再被蓋掉。
   * 直接修改傳入的 data。
   * marker：要檢查／記下的標記，預設是 v6b 的 MIRROR_STOCK_MIGRATION；v6.3 的再次修正用 forceMirrorStock2。
   * @returns {applied:boolean, hasEvent:boolean, changed:[{id,name,stock}], clamped:[{id,name,wanted,sold,stock}]}
   */
  function forceMirrorStock(data, marker) {
    marker = marker || MIRROR_STOCK_MIGRATION;
    const result = { applied: false, hasEvent: false, changed: [], clamped: [] };
    if (Array.isArray(data.migrations) && data.migrations.indexOf(marker) >= 0) return result;
    const Inventory = lib('Inventory', './inventory.js');
    const events = Array.isArray(data.events) ? data.events : [];
    const live = events.filter(function (e) { return e && !e.endedAt; });
    const ev = live.length === 1 && isObj(live[0].stock) ? live[0] : null;
    const used = ev ? Inventory.usageByStyle((data.orders || []).filter(function (o) { return o && o.eventId === ev.id; })) : {};
    result.hasEvent = !!ev;
    mirrorTargets(data).forEach(function (t) {
      const id = t.style.id;
      t.style.stock = t.stock;
      let start = t.stock;
      if (ev) {
        const sold = used[id] ? used[id].total : 0;
        if (sold > start) {
          start = sold;
          result.clamped.push({ id: id, name: t.style.name, wanted: t.stock, sold: sold, stock: start });
        }
        ev.stock[id] = start;
      }
      result.changed.push({ id: id, name: t.style.name, stock: start });
    });
    data.migrations = (Array.isArray(data.migrations) ? data.migrations : []).concat([marker]);
    result.applied = true;
    return result;
  }

  /**
   * v6.3 一次性「強制」再次修正：8 款隨身鏡 = 22／16／21／22／24／30／21／20（合計 176）。
   * 規則和 v6b 的 forceMirrorStock 完全相同，只是用新的標記 MIRROR_STOCK_MIGRATION_2，
   * 所以已經套用過 v6b 的裝置會再套用這一次（也只有這一次）。
   */
  function forceMirrorStock2(data) {
    return forceMirrorStock(data, MIRROR_STOCK_MIGRATION_2);
  }

  /** 徽章款式是原色（'o'）還是異色（'x'）：先看組別，再看名稱，最後才看 id；都看不出來回傳 ''。 */
  function badgeKind(style) {
    const group = typeof style.group === 'string' ? style.group.trim() : '';
    if (group === '原色') return 'o';
    if (group === '異色') return 'x';
    const name = typeof style.name === 'string' ? style.name : '';
    if (name.indexOf('異色') >= 0 || group.indexOf('異色') >= 0) return 'x';
    if (name.indexOf('原色') >= 0 || group.indexOf('原色') >= 0) return 'o';
    if (/^badge-x-/.test(style.id)) return 'x';
    if (/^badge-o-/.test(style.id)) return 'o';
    return '';
  }

  /** 徽章單品修正的對象：16 款預設徽章（badge-o-1…8、badge-x-1…8）；一款都找不到時，改用小徽章商品底下的全部款式。 */
  function badgeTargets(data) {
    const products = Array.isArray(data.products) ? data.products : [];
    let list = [];
    products.forEach(function (p) {
      (p && Array.isArray(p.styles) ? p.styles : []).forEach(function (s) {
        if (s && typeof s.id === 'string' && /^badge-[ox]-[1-8]$/.test(s.id)) list.push(s);
      });
    });
    if (!list.length) {
      const badge = products.find(function (p) { return p && p.id === 'badge'; });
      list = badge && Array.isArray(badge.styles) ? badge.styles.filter(function (s) { return s && typeof s.id === 'string'; }) : [];
    }
    const out = [];
    list.forEach(function (s) {
      const kind = badgeKind(s);
      if (kind) out.push({ style: s, kind: kind, stock: BADGE_STOCK[kind] });
    });
    return out;
  }

  /**
   * 轉印貼／小透扇修正的對象：預設 id 的款式（pattern）；一款都找不到時，改用該商品（productId）底下的全部款式。
   */
  function productTargets(data, productId, pattern) {
    const products = Array.isArray(data.products) ? data.products : [];
    const list = [];
    products.forEach(function (p) {
      (p && Array.isArray(p.styles) ? p.styles : []).forEach(function (s) {
        if (s && typeof s.id === 'string' && pattern.test(s.id)) list.push(s);
      });
    });
    if (list.length) return list;
    const product = products.find(function (p) { return p && p.id === productId; });
    return product && Array.isArray(product.styles) ? product.styles.filter(function (s) { return s && typeof s.id === 'string'; }) : [];
  }

  /**
   * v6.1 一次性「強制」修正：徽章八入組改為獨立庫存。
   *  - 兩種八入組（set-o、set-x）：預設庫存與進行中場次的起始庫存 = 12 組。
   *  - 16 款徽章單品：預設庫存與進行中場次的起始庫存 = 原色 18、異色 19（不管之前有沒有改過）。
   *  - 16 款轉印貼：預設庫存與進行中場次的起始庫存 = 22；8 款小透扇 = 40（不管之前有沒有改過；已賣數量含滿額贈）。
   *  - 其他自訂組合（以前沒有自己的庫存）：預設庫存沿用原值（沒有就是 0），進行中場次起始 = max(預設, 已賣組數)，列在 custom。
   *  - 已結束的場次、其他商品、訂單、價格一律不動。
   *  - 已賣數量用新的算法（賣組只算在組合上、不算在組成徽章上）。進行中場次已賣超過新數字時，
   *    起始設為已賣數量（剩餘 0，不會變負數），預設庫存仍是新數字；列在 clamped。
   *  - 套用後在 data.migrations 記下 BADGE_STOCK_MIGRATION；標記已存在就什麼都不做。
   * 直接修改傳入的 data（data.badgeSets 必須已經存在）。
   * @returns {applied, hasEvent, sets:[{id,name,stock}], singles:[{id,name,kind,stock}], custom:[{id,name,stock}],
   *           stickers:[{id,name,stock}], fans:[{id,name,stock}], clamped:[{id,name,unit,wanted,sold,stock}]}
   */
  function forceBadgeStock(data) {
    const result = { applied: false, hasEvent: false, sets: [], singles: [], custom: [], stickers: [], fans: [], clamped: [] };
    if (Array.isArray(data.migrations) && data.migrations.indexOf(BADGE_STOCK_MIGRATION) >= 0) return result;
    const Inventory = lib('Inventory', './inventory.js');
    const events = Array.isArray(data.events) ? data.events : [];
    const live = events.filter(function (e) { return e && !e.endedAt; });
    const ev = live.length === 1 && isObj(live[0].stock) ? live[0] : null;
    const used = ev ? Inventory.usageByStyle((data.orders || []).filter(function (o) { return o && o.eventId === ev.id; })) : {};
    result.hasEvent = !!ev;
    function apply(obj, wanted, unit, forced) {
      obj.stock = wanted;
      let start = wanted;
      if (ev) {
        const sold = used[obj.id] ? used[obj.id].total : 0;
        if (sold > start) {
          start = sold;
          if (forced) result.clamped.push({ id: obj.id, name: obj.name, unit: unit, wanted: wanted, sold: sold, stock: start });
        }
        ev.stock[obj.id] = start;
      }
      return start;
    }
    (Array.isArray(data.badgeSets) ? data.badgeSets : []).forEach(function (set) {
      if (!set || typeof set.id !== 'string') return;
      if (FORCED_SET_IDS.indexOf(set.id) >= 0) {
        result.sets.push({ id: set.id, name: set.name, stock: apply(set, BADGE_SET_STOCK, '組', true) });
      } else {
        result.custom.push({ id: set.id, name: set.name, stock: apply(set, stockInt(set.stock), '組', false) });
      }
    });
    badgeTargets(data).forEach(function (t) {
      result.singles.push({ id: t.style.id, name: t.style.name, kind: t.kind, stock: apply(t.style, t.stock, '個', true) });
    });
    productTargets(data, 'sticker', /^sticker-[ox]-[1-8]$/).forEach(function (s) {
      result.stickers.push({ id: s.id, name: s.name, stock: apply(s, STICKER_STOCK, '張', true) });
    });
    productTargets(data, 'fan', /^fan-[1-8]$/).forEach(function (s) {
      result.fans.push({ id: s.id, name: s.name, stock: apply(s, FAN_STOCK, '個', true) });
    });
    data.migrations = (Array.isArray(data.migrations) ? data.migrations : []).concat([BADGE_STOCK_MIGRATION]);
    result.applied = true;
    return result;
  }

  /**
   * 明信片修正的對象：預設 id（postcard-1、postcard-2）的款式；某一款的 id 找不到時，
   * 改找明信片商品底下名稱含「祁教授」／「星星王子」的款式。都找不到就略過那一款。
   */
  function postcardTargets(data) {
    const products = Array.isArray(data.products) ? data.products : [];
    const all = [];
    products.forEach(function (p) {
      (p && Array.isArray(p.styles) ? p.styles : []).forEach(function (s) {
        if (s && typeof s.id === 'string') all.push({ productId: p.id, style: s });
      });
    });
    const taken = new Set();
    const out = [];
    Object.keys(POSTCARD_STOCK).forEach(function (id) {
      let hit = all.find(function (x) { return x.style.id === id; });
      if (!hit) {
        hit = all.find(function (x) {
          return x.productId === 'postcard' && !taken.has(x.style.id) && !own(POSTCARD_STOCK, x.style.id) &&
            typeof x.style.name === 'string' && x.style.name.indexOf(POSTCARD_NAME_HINTS[id]) >= 0;
        });
      }
      if (hit) {
        taken.add(hit.style.id);
        out.push({ style: hit.style, stock: POSTCARD_STOCK[id] });
      }
    });
    return out;
  }

  /**
   * v6.2 一次性「強制」修正：帥哥明信片庫存 = 祁教授帥帥款 55、星星王子帥帥款 45（不管之前有沒有改過）。
   *  - 改兩個地方：款式的預設庫存（style.stock）、進行中場次的起始庫存（event.stock[id]）。
   *  - 已結束的場次、其他商品、訂單、價格一律不動。
   *  - 進行中場次已賣超過新數字時，起始設為已賣數量（剩餘 0），預設庫存仍是新數字；列在 clamped。
   *  - 套用後在 data.migrations 記下 POSTCARD_STOCK_MIGRATION；標記已存在就什麼都不做，
   *    所以之後手動改的庫存不會再被蓋掉。
   * 直接修改傳入的 data。
   * @returns {applied, hasEvent, changed:[{id,name,stock}], clamped:[{id,name,wanted,sold,stock}]}
   */
  function forcePostcardStock(data) {
    const result = { applied: false, hasEvent: false, changed: [], clamped: [] };
    if (Array.isArray(data.migrations) && data.migrations.indexOf(POSTCARD_STOCK_MIGRATION) >= 0) return result;
    const Inventory = lib('Inventory', './inventory.js');
    const events = Array.isArray(data.events) ? data.events : [];
    const live = events.filter(function (e) { return e && !e.endedAt; });
    const ev = live.length === 1 && isObj(live[0].stock) ? live[0] : null;
    const used = ev ? Inventory.usageByStyle((data.orders || []).filter(function (o) { return o && o.eventId === ev.id; })) : {};
    result.hasEvent = !!ev;
    postcardTargets(data).forEach(function (t) {
      const id = t.style.id;
      t.style.stock = t.stock;
      let start = t.stock;
      if (ev) {
        const sold = used[id] ? used[id].total : 0;
        if (sold > start) {
          start = sold;
          result.clamped.push({ id: id, name: t.style.name, wanted: t.stock, sold: sold, stock: start });
        }
        ev.stock[id] = start;
      }
      result.changed.push({ id: id, name: t.style.name, stock: start });
    });
    data.migrations = (Array.isArray(data.migrations) ? data.migrations : []).concat([POSTCARD_STOCK_MIGRATION]);
    result.applied = true;
    return result;
  }

  /** 這份資料（還沒遷移的原始物件）是不是還沒套用過明信片庫存修正。 */
  function needsPostcardStockFix(raw) {
    return !!isObj(raw) && !(Array.isArray(raw.migrations) && raw.migrations.indexOf(POSTCARD_STOCK_MIGRATION) >= 0);
  }

  /** 這份資料（還沒遷移的原始物件）是不是還沒套用過徽章八入組獨立庫存的修正。 */
  function needsBadgeStockFix(raw) {
    return !!isObj(raw) && !(Array.isArray(raw.migrations) && raw.migrations.indexOf(BADGE_STOCK_MIGRATION) >= 0);
  }

  /**
   * 每次遷移都會做的整理（不是強制修正）：每個徽章組合都要有整數的預設庫存；
   * 進行中場次的庫存表裡沒有這個組合時補上（預設庫存，但不低於已賣組數）。已有的數字不動。
   */
  function normalizeSetStock(data) {
    const sets = Array.isArray(data.badgeSets) ? data.badgeSets : [];
    if (!sets.length) return;
    const Inventory = lib('Inventory', './inventory.js');
    const live = (Array.isArray(data.events) ? data.events : []).filter(function (e) { return e && !e.endedAt; });
    const ev = live.length === 1 && isObj(live[0].stock) ? live[0] : null;
    let used = null;
    sets.forEach(function (set) {
      if (!set || typeof set.id !== 'string') return;
      set.stock = stockInt(set.stock);
      if (ev && !(set.id in ev.stock)) {
        used = used || Inventory.usageByStyle((data.orders || []).filter(function (o) { return o && o.eventId === ev.id; }));
        ev.stock[set.id] = Math.max(set.stock, used[set.id] ? used[set.id].total : 0);
      }
    });
  }

  /** 這份資料（還沒遷移的原始物件）是不是還沒套用過隨身鏡庫存修正。 */
  function needsMirrorStockFix(raw) {
    return !!isObj(raw) && !(Array.isArray(raw.migrations) && raw.migrations.indexOf(MIRROR_STOCK_MIGRATION) >= 0);
  }

  /** 這份資料（還沒遷移的原始物件）是不是還沒套用過 v6.3 的隨身鏡庫存再次修正。 */
  function needsMirrorStock2Fix(raw) {
    return !!isObj(raw) && !(Array.isArray(raw.migrations) && raw.migrations.indexOf(MIRROR_STOCK_MIGRATION_2) >= 0);
  }

  function isObj(x) {
    return x && typeof x === 'object' && !Array.isArray(x);
  }

  function nonNegInt(x) {
    return Number.isInteger(x) && x >= 0;
  }

  /**
   * 把較舊的 v2 資料（Codex 版：有獨立的「迷你小徽章 8 入組」商品、沒有 badgeSets）補成目前結構。
   * 舊 8 入組商品移除（歷史紀錄的名稱快照保留在訂單內），改用自訂徽章組合。
   */
  function migrate(input) {
    return migrateWithReport(input).data;
  }

  /**
   * 和 migrate 一樣，另外回傳這次套用的一次性強制修正內容（給開啟 App 時的通知用）。
   * @returns {data, mirror: forceMirrorStock 的結果, badge: forceBadgeStock 的結果, postcard: forcePostcardStock 的結果,
   *           mirror2: forceMirrorStock2 的結果}
   * 順序：v6b 隨身鏡 → v6.1 徽章 → v6.2 明信片 → v6.3 隨身鏡再次修正（最後做，隨身鏡以它為準）。
   */
  function migrateWithReport(input) {
    const data = clone(input);
    data.archive = isObj(data.archive) ? data.archive : {};
    ['products', 'styles', 'sets'].forEach(function (k) { if (!isObj(data.archive[k])) data.archive[k] = {}; });
    if (!Array.isArray(data.badgeSets)) {
      const old = data.products.find(function (p) { return p.id === 'set'; });
      if (old) {
        data.archive.products[old.id] = { name: old.name, kind: old.kind || 'normal' };
        old.styles.forEach(function (s) {
          data.archive.styles[s.id] = { productId: old.id, productName: old.name, styleName: s.name, kind: old.kind || 'normal' };
        });
        data.products = data.products.filter(function (p) { return p.id !== 'set'; });
      }
      const ids = new Set();
      data.products.forEach(function (p) { p.styles.forEach(function (s) { ids.add(s.id); }); });
      data.badgeSets = defaultSets().filter(function (set) {
        return set.styleIds.every(function (id) { return ids.has(id); });
      });
      if (!data.badgeSets.length) {
        const badge = data.products.find(function (p) { return p.id === 'badge'; });
        if (badge && badge.styles.length >= 16) {
          data.badgeSets = [
            { id: 'set-o', name: SET_RENAMES['set-o'].to, price: 180, productId: 'badge', styleIds: badge.styles.slice(0, 8).map(function (s) { return s.id; }) },
            { id: 'set-x', name: SET_RENAMES['set-x'].to, price: 180, productId: 'badge', styleIds: badge.styles.slice(8, 16).map(function (s) { return s.id; }) }
          ];
        }
      }
    }
    const shortNames = { mirror: '隨身鏡', fan: '小透扇', postcard: '明信片', badge: '小徽章', sticker: '轉印貼', acquaint: '認親小物', waffle: '烤焦鬆餅' };
    const units = { postcard: '張', sticker: '張', acquaint: '張', waffle: '份' };
    data.products.forEach(function (p) {
      if (!p.short) p.short = shortNames[p.id] || p.name;
      if (!p.unit) p.unit = units[p.id] || '個';
      if (p.note === undefined) p.note = '';
      p.rules = (p.rules || []).map(function (r) { return { qty: +r.qty, price: +r.price, distinct: !!r.distinct }; });
      p.styles.forEach(function (s, i) {
        if (s.group === undefined) s.group = '';
        if (!s.color) s.color = COLORS[i % COLORS.length];
        s.stock = Math.max(0, Math.floor(+s.stock || 0));
      });
    });
    data.orders.forEach(function (o) {
      (o.items || []).forEach(function (i) { if (!i.type) i.type = 'style'; });
      if (!Array.isArray(o.bundles)) o.bundles = [];
    });
    renamePlaceholders(data);
    const mirror = forceMirrorStock(data);
    const badge = forceBadgeStock(data);
    const postcard = forcePostcardStock(data);
    const mirror2 = forceMirrorStock2(data);
    normalizeSetStock(data);
    const s = data.settings;
    const d = defaultSettings();
    Object.keys(d).forEach(function (k) { if (s[k] === undefined) s[k] = clone(d[k]); });
    return { data: data, mirror: mirror, badge: badge, postcard: postcard, mirror2: mirror2 };
  }

  /**
   * 驗證備份 / 儲存資料（v2 格式）。
   * @returns {ok:true, data:遷移後資料} 或 {ok:false, error:'原因'}
   */
  function validate(x) {
    function fail(msg) { return { ok: false, error: msg }; }
    if (!isObj(x)) return fail('不是 JSON 物件');
    if (x.version !== 2) return fail('版本不是 v2');
    if (!Array.isArray(x.products) || !Array.isArray(x.events) || !Array.isArray(x.orders)) return fail('缺少 products / events / orders');
    if (!isObj(x.settings) || !isObj(x.settings.freeGift)) return fail('缺少 settings.freeGift');
    const productIds = new Set();
    const styleIds = new Set();
    for (const p of x.products) {
      if (!isObj(p) || typeof p.id !== 'string' || !p.id || typeof p.name !== 'string') return fail('商品格式錯誤');
      if (productIds.has(p.id)) return fail('商品 id 重複：' + p.id);
      productIds.add(p.id);
      if (!(Number(p.price) >= 0)) return fail('商品價格錯誤：' + p.name);
      if (p.kind !== 'normal' && p.kind !== 'freebie') return fail('商品類型錯誤：' + p.name);
      if (!Array.isArray(p.styles) || !Array.isArray(p.rules)) return fail('商品缺少款式或組合規則：' + p.name);
      for (const r of p.rules) {
        if (!isObj(r) || !(Number(r.qty) >= 1) || !(Number(r.price) >= 0)) return fail('組合規則錯誤：' + p.name);
      }
      for (const s of p.styles) {
        if (!isObj(s) || typeof s.id !== 'string' || !s.id || typeof s.name !== 'string') return fail('款式格式錯誤：' + p.name);
        if (styleIds.has(s.id)) return fail('款式 id 重複：' + s.id);
        styleIds.add(s.id);
        if (!(Number(s.stock) >= 0)) return fail('預設庫存錯誤：' + s.name);
      }
    }
    if (x.badgeSets !== undefined) {
      if (!Array.isArray(x.badgeSets)) return fail('badgeSets 必須是陣列');
      for (const set of x.badgeSets) {
        if (!isObj(set) || typeof set.id !== 'string' || typeof set.name !== 'string') return fail('徽章組合格式錯誤');
        if (!(Number(set.price) >= 0)) return fail('徽章組合價格錯誤：' + set.name);
        if (!Array.isArray(set.styleIds) || set.styleIds.length !== 8 || new Set(set.styleIds).size !== 8) return fail('徽章組合必須包含 8 個不同款式：' + set.name);
        if (set.stock !== undefined && !(Number(set.stock) >= 0)) return fail('徽章組合庫存錯誤：' + set.name);
      }
    }
    const eventIds = new Set();
    for (const e of x.events) {
      if (!isObj(e) || typeof e.id !== 'string' || typeof e.name !== 'string' || !isObj(e.stock)) return fail('場次格式錯誤');
      for (const k of Object.keys(e.stock)) if (!nonNegInt(Number(e.stock[k]))) return fail('場次庫存錯誤：' + e.name);
      eventIds.add(e.id);
    }
    if (x.events.filter(function (e) { return !e.endedAt; }).length > 1) return fail('同時有多個進行中的場次');
    for (const o of x.orders) {
      if (!isObj(o) || typeof o.id !== 'string' || !eventIds.has(o.eventId) || !Array.isArray(o.items)) return fail('訂單格式錯誤');
      if (!(Number(o.total) >= 0)) return fail('訂單金額錯誤：' + o.id);
      for (const i of o.items) {
        if (!isObj(i) || !(Number.isInteger(i.qty) && i.qty > 0)) return fail('訂單明細數量錯誤：' + o.id);
        if (i.type === 'set') {
          if (!Array.isArray(i.styleIds) || !i.styleIds.length) return fail('組合明細缺少款式：' + o.id);
        } else if (typeof i.styleId !== 'string') return fail('訂單明細缺少款式：' + o.id);
      }
    }
    return { ok: true, data: migrate(x) };
  }

  const api = {
    STORAGE_KEY: STORAGE_KEY, COLORS: COLORS, IMAGES: IMAGES, STYLE_IMAGES: STYLE_IMAGES, SET_IMAGES: SET_IMAGES, styleImg: styleImg, setImg: setImg,
    CHARACTERS: CHARACTERS, STYLE_RENAMES: STYLE_RENAMES, SET_RENAMES: SET_RENAMES, renamePlaceholders: renamePlaceholders, snapshotName: snapshotName, uid: uid, clone: clone,
    defaults: defaults, defaultProducts: defaultProducts, defaultSets: defaultSets, stockFromDefaults: stockFromDefaults,
    demo: demo, buildOrder: buildOrder, setItem: setItem, findStyle: findStyle, migrate: migrate, validate: validate,
    MIRROR_STOCK: MIRROR_STOCK, MIRROR_STOCK_MIGRATION: MIRROR_STOCK_MIGRATION, forceMirrorStock: forceMirrorStock, needsMirrorStockFix: needsMirrorStockFix,
    MIRROR_STOCK_MIGRATION_2: MIRROR_STOCK_MIGRATION_2, forceMirrorStock2: forceMirrorStock2, needsMirrorStock2Fix: needsMirrorStock2Fix,
    BADGE_SET_STOCK: BADGE_SET_STOCK, BADGE_STOCK: BADGE_STOCK, STICKER_STOCK: STICKER_STOCK, FAN_STOCK: FAN_STOCK, BADGE_STOCK_MIGRATION: BADGE_STOCK_MIGRATION, forceBadgeStock: forceBadgeStock,
    POSTCARD_STOCK: POSTCARD_STOCK, POSTCARD_STOCK_MIGRATION: POSTCARD_STOCK_MIGRATION, forcePostcardStock: forcePostcardStock, needsPostcardStockFix: needsPostcardStockFix,
    needsBadgeStockFix: needsBadgeStockFix, migrateWithReport: migrateWithReport, badgeKind: badgeKind,
    HIDDEN_PRODUCT_IDS: HIDDEN_PRODUCT_IDS, isHiddenProduct: isHiddenProduct, visibleProducts: visibleProducts, isHiddenStyle: isHiddenStyle,
    orderDraft: orderDraft, previewOrderEdit: previewOrderEdit, applyOrderEdit: applyOrderEdit, removeOrder: removeOrder
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.StallData = api;
})(typeof window !== 'undefined' ? window : null);
