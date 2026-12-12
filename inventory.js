/*
 * inventory.js — 庫存與統計純函式（不依賴畫面或儲存）
 * 瀏覽器：window.Inventory；Node：module.exports
 *
 * 訂單明細 item 兩種：
 *   單品  {type:'style', productId, styleId, qty, amount, free, gift?}
 *   組合  {type:'set', setId, setName, styleIds:[8 個款式 id 快照], qty, unitPrice, amount}
 * v6.1：徽章八入組是事先包好的，有自己的庫存（和單顆徽章分開）。
 *   - 起始庫存放在 event.stock[setId]（和款式同一張表，key 是組合 id）；預設值在 badgeSets[].stock。
 *   - 賣 1 組只扣該組合自己的庫存 1，不再從 8 個組成徽章各扣 1（舊訂單也一樣這樣算）。
 * 剩餘 = 本場起始 − 已用。款式的已用 = 單賣 + 贈品；組合的已用 = 賣出組數。
 */
(function (root) {
  'use strict';

  function count(value) {
    const n = Math.floor(Number(value) || 0);
    return n > 0 ? n : 0;
  }

  function isSet(item) {
    return item && item.type === 'set';
  }

  /** 一筆明細的庫存用量：[[庫存 id, qty]]。單品是款式 id；組合是組合 id（不展開成 8 款）。 */
  function itemUsage(item) {
    const qty = count(item.qty);
    if (isSet(item)) return item.setId ? [[item.setId, qty]] : [];
    return [[item.styleId, qty]];
  }

  function emptyUse() {
    return { single: 0, set: 0, free: 0, gift: 0, total: 0, revenue: 0 };
  }

  /**
   * 每個庫存 id 的用量：單賣 single、無料/贈品 free（其中滿額贈 gift）、合計 total、單賣營收 revenue。
   * 徽章組合記在「組合 id」底下（set = 賣出組數、total 同），不會算到組成的徽章款式上。
   */
  function usageByStyle(orders) {
    const map = {};
    function use(id) { return map[id] || (map[id] = emptyUse()); }
    (orders || []).forEach(function (order) {
      (order.items || []).forEach(function (item) {
        const qty = count(item.qty);
        if (isSet(item)) {
          if (!item.setId) return;
          const su = use(item.setId);
          su.set += qty;
          su.total += qty;
          return;
        }
        const u = use(item.styleId);
        if (item.free) {
          u.free += qty;
          if (item.gift) u.gift += qty;
        } else {
          u.single += qty;
          u.revenue += Number(item.amount) || 0;
        }
        u.total += qty;
      });
    });
    return map;
  }

  /** 本場剩餘：{庫存 id（款式或組合）: 起始 − 已用}（只列 event.stock 有的與有用量的） */
  function remainingMap(event, orders) {
    const used = usageByStyle(orders);
    const stock = (event && event.stock) || {};
    const out = {};
    Object.keys(stock).forEach(function (id) { out[id] = count(stock[id]) - (used[id] ? used[id].total : 0); });
    Object.keys(used).forEach(function (id) { if (!(id in out)) out[id] = -used[id].total; });
    return out;
  }

  /**
   * 購物車的庫存用量（尚未結帳）：款式 id → 數量、組合 id → 組數（組合不展開）。
   * cart = {styles:{styleId:n}, sets:{setId:n}, gifts:{styleId:n}}；第二個參數保留相容，不使用。
   */
  function cartUsage(cart, sets) {
    const out = {};
    function add(id, n) { if (n) out[id] = (out[id] || 0) + n; }
    cart = cart || {};
    Object.keys(cart.styles || {}).forEach(function (id) { add(id, count(cart.styles[id])); });
    Object.keys(cart.gifts || {}).forEach(function (id) { add(id, count(cart.gifts[id])); });
    Object.keys(cart.sets || {}).forEach(function (setId) { add(setId, count(cart.sets[setId])); });
    return out;
  }

  /** 某款式還能再加入幾個（考慮購物車中已選的單品、贈品、組合）。 */
  function availableStyle(styleId, remaining, usage) {
    return Math.max(0, (remaining[styleId] || 0) - ((usage && usage[styleId]) || 0));
  }

  /**
   * 「全選（每款各 1）」：這些款式中還能再加入的（剩餘 − 訂單裡已選 ≥ 1）各加 1。
   * 售完或訂單裡已拿滿庫存的款式跳過，所以不會超過庫存。不改動傳入的資料。
   * @param styles [{id}]；remaining remainingMap 結果；usage cartUsage 結果
   * @returns {add:[會加入的款式 id], skipped:[跳過的款式 id]}
   */
  function selectAllPlan(styles, remaining, usage) {
    const add = [];
    const skipped = [];
    (styles || []).forEach(function (s) {
      if (availableStyle(s.id, remaining || {}, usage) >= 1) add.push(s.id);
      else skipped.push(s.id);
    });
    return { add: add, skipped: skipped };
  }

  /** 把 selectAllPlan 的結果套用到購物車（每款 +1）。回傳加入的款式 id。 */
  function applySelectAll(cart, styles, remaining, sets) {
    const plan = selectAllPlan(styles, remaining, cartUsage(cart, sets));
    if (!cart.styles) cart.styles = {};
    plan.add.forEach(function (id) { cart.styles[id] = (cart.styles[id] || 0) + 1; });
    return plan;
  }

  /**
   * 徽章組合的可售狀態（v6.1：只看組合自己的庫存，不看組成徽章的庫存）。
   * @param set {id, styleIds}
   * @param remaining remainingMap 結果（含組合 id）
   * @param usage cartUsage 結果（購物車已選，含此組合本身）
   * @param existingIds 目前仍存在的款式 id 集合（Set 或陣列），可省略
   * @returns {available: 還能再加入的組數, left: 不含購物車的剩餘組數, soldOut:[]（相容用，永遠是空的）, missing:[已刪除款式 id], ok}
   */
  function setStatus(set, remaining, usage, existingIds) {
    const exists = existingIds ? new Set(existingIds) : null;
    const ids = (set && set.styleIds) || [];
    const missing = exists ? ids.filter(function (id) { return !exists.has(id); }) : [];
    const left = set ? Math.max(0, (remaining && remaining[set.id]) || 0) : 0;
    let available = set ? availableStyle(set.id, remaining || {}, usage) : 0;
    if (missing.length || ids.length !== 8) available = 0;
    return { available: available, left: left, soldOut: [], missing: missing, ok: available >= 1 && !missing.length };
  }

  /**
   * 結帳前檢查：回傳不足的項目；空陣列代表可結帳。
   *  款式 {styleId, need, left}；組合 {setId, need, left}；組合已不存在 {setId, need, left:0, missing:true}。
   */
  function checkCart(cart, sets, remaining) {
    const usage = cartUsage(cart, sets);
    const short = [];
    const byId = {};
    (sets || []).forEach(function (s) { byId[s.id] = s; });
    const inSets = {};
    Object.keys((cart && cart.sets) || {}).forEach(function (setId) { if (count(cart.sets[setId])) inSets[setId] = true; });
    Object.keys(usage).forEach(function (id) {
      if (inSets[id] && !(cart.styles && count(cart.styles[id])) && !(cart.gifts && count(cart.gifts[id]))) return;
      const left = remaining[id] || 0;
      if (usage[id] > left) short.push({ styleId: id, need: usage[id], left: Math.max(0, left) });
    });
    Object.keys(inSets).forEach(function (setId) {
      const need = count(cart.sets[setId]);
      if (!byId[setId]) {
        short.push({ setId: setId, need: need, left: 0, missing: true });
        return;
      }
      const left = remaining[setId] || 0;
      if (need > left) short.push({ setId: setId, need: need, left: Math.max(0, left) });
    });
    return short;
  }

  /**
   * 場次統計彙總。
   * @returns {orderCount, revenue, unitsSold, setsSold, freeQty, giftQty, byStyle, byProduct, bySet, hours}
   *  - unitsSold：付費單品件數（不含組合）
   *  - setsSold：組合組數
   *  - byStyle[id]：{single, set, free, gift, total, revenue(只算單賣)}；款式的 set 永遠是 0，組合的用量記在組合 id 底下
   *  - bySet[setId]：{name, qty, revenue, styleIds, styleNames}
   *  - byProduct[pid]：{name, qty(付費單品), revenue(單品), free}
   */
  function summarize(orders) {
    const result = {
      orderCount: 0, revenue: 0, unitsSold: 0, setsSold: 0, freeQty: 0, giftQty: 0,
      byStyle: usageByStyle(orders), byProduct: {}, bySet: {}, hours: new Array(24).fill(0), hourOrders: new Array(24).fill(0)
    };
    (orders || []).forEach(function (order) {
      if (!order.freebieOnly) {
        result.orderCount += 1;
        result.revenue += Number(order.total) || 0;
        const h = new Date(order.time).getHours();
        if (h >= 0 && h < 24) {
          result.hours[h] += Number(order.total) || 0;
          result.hourOrders[h] += 1;
        }
      }
      (order.items || []).forEach(function (item) {
        const qty = count(item.qty);
        if (isSet(item)) {
          const s = result.bySet[item.setId] || (result.bySet[item.setId] = {
            name: item.setName || item.styleName || '組合', qty: 0, revenue: 0,
            styleIds: item.styleIds || [], styleNames: item.styleNames || []
          });
          s.qty += qty;
          s.revenue += Number(item.amount) || 0;
          result.setsSold += qty;
          return;
        }
        const p = result.byProduct[item.productId] || (result.byProduct[item.productId] = {
          name: item.productName || '', qty: 0, revenue: 0, free: 0
        });
        if (item.free) {
          p.free += qty;
          result.freeQty += qty;
          if (item.gift) result.giftQty += qty;
        } else {
          p.qty += qty;
          p.revenue += Number(item.amount) || 0;
          result.unitsSold += qty;
        }
      });
    });
    return result;
  }

  const api = {
    itemUsage: itemUsage, usageByStyle: usageByStyle, remainingMap: remainingMap, cartUsage: cartUsage,
    availableStyle: availableStyle, selectAllPlan: selectAllPlan, applySelectAll: applySelectAll, setStatus: setStatus, checkCart: checkCart, summarize: summarize
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.Inventory = api;
})(typeof window !== 'undefined' ? window : null);
