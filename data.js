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

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function clone(x) {
    return JSON.parse(JSON.stringify(x));
  }

  function makeStyles(prefix, names, stock, group) {
    return names.map(function (name, i) {
      return { id: prefix + '-' + (i + 1), name: name, group: group || '', stock: stock, color: COLORS[i % COLORS.length] };
    });
  }

  function numbered(label, n) {
    return Array.from({ length: n }, function (_, i) { return label + (i + 1); });
  }

  function groupedStyles(prefix, stock) {
    const a = makeStyles(prefix + '-o', numbered('原色', 8), stock, '原色');
    const b = makeStyles(prefix + '-x', numbered('異色', 8), stock, '異色');
    b.forEach(function (s, i) { s.color = COLORS[(i + 3) % COLORS.length]; });
    return a.concat(b);
  }

  /** 預載商品（價格依海報；庫存為「每款平分」的假設，開賣前請在商品分頁調整）。 */
  function defaultProducts() {
    return [
      {
        id: 'mirror', name: '7cm 壓克力隨身鏡', short: '隨身鏡', price: 200, unit: '個', img: 'img/mirror.jpg', kind: 'normal',
        note: '附可拆同款壓克力小吊飾', rules: [{ qty: 2, price: 380, distinct: false }, { qty: 3, price: 500, distinct: false }],
        styles: makeStyles('mirror', numbered('款', 8), 30)
      },
      {
        id: 'fan', name: '4.5cm 應援小透扇', short: '小透扇', price: 20, unit: '個', img: 'img/fan.jpg', kind: 'normal',
        note: '附同色珠鏈', rules: [{ qty: 8, price: 120, distinct: true }],
        styles: makeStyles('fan', numbered('款', 8), 60)
      },
      {
        id: 'postcard', name: '帥哥明信片', short: '明信片', price: 30, unit: '張', img: 'img/postcard-1.jpg', kind: 'normal',
        note: '', tentative: true, rules: [],
        styles: makeStyles('postcard', ['祁教授帥帥款', '星星王子帥帥款'], 20)
      },
      {
        id: 'badge', name: '2.5cm 迷你小徽章', short: '小徽章', price: 30, unit: '個', img: 'img/badge.jpg', kind: 'normal',
        note: '原色/異色可混搭', rules: [{ qty: 2, price: 50, distinct: false }],
        styles: groupedStyles('badge', 40)
      },
      {
        id: 'sticker', name: '3cm 轉印貼', short: '轉印貼', price: 20, unit: '張', img: 'img/sticker.jpg', kind: 'normal',
        note: '原色8款｜異色8款', rules: [{ qty: 3, price: 50, distinct: false }, { qty: 8, price: 120, distinct: false }],
        styles: groupedStyles('sticker', 50)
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
      { id: 'set-o', name: '原色8入組', price: 180, productId: 'badge', styleIds: numbered('badge-o-', 8) },
      { id: 'set-x', name: '異色8入組', price: 180, productId: 'badge', styleIds: numbered('badge-x-', 8) }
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

  function stockFromDefaults(products) {
    const stock = {};
    products.forEach(function (p) { p.styles.forEach(function (s) { stock[s.id] = s.stock; }); });
    return stock;
  }

  function defaults(now) {
    const products = defaultProducts();
    return {
      version: 2,
      products: products,
      badgeSets: defaultSets(),
      events: [{
        id: 'ev-' + uid(), name: 'CWT 74 DAY 2（12/13）', startedAt: new Date(now || Date.now()).toISOString(),
        endedAt: null, stock: stockFromDefaults(products)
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
            { id: 'set-o', name: '原色8入組', price: 180, productId: 'badge', styleIds: badge.styles.slice(0, 8).map(function (s) { return s.id; }) },
            { id: 'set-x', name: '異色8入組', price: 180, productId: 'badge', styleIds: badge.styles.slice(8, 16).map(function (s) { return s.id; }) }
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
    const s = data.settings;
    const d = defaultSettings();
    Object.keys(d).forEach(function (k) { if (s[k] === undefined) s[k] = clone(d[k]); });
    return data;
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
    STORAGE_KEY: STORAGE_KEY, COLORS: COLORS, IMAGES: IMAGES, uid: uid, clone: clone,
    defaults: defaults, defaultProducts: defaultProducts, defaultSets: defaultSets, stockFromDefaults: stockFromDefaults,
    demo: demo, buildOrder: buildOrder, setItem: setItem, findStyle: findStyle, migrate: migrate, validate: validate
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.StallData = api;
})(typeof window !== 'undefined' ? window : null);
