/*
 * pricing.js — 計價純函式（不依賴畫面或儲存）
 * 瀏覽器：window.Pricing；Node：module.exports
 *
 * 規則：
 * - 每個商品類別各自計算，類別內所有款式數量合併。
 * - 一般組合 {qty, price}：用 DP（unbounded knapsack）找「剛好 n 個」的最低總價。
 * - distinct 組合（例如小透扇全款套組）：只有當 qty 等於款數且每款都至少 1 個才可用；
 *   一套消耗每款各 1 個。枚舉使用套數，其餘數量再走一般組合最佳化。
 * - 徽章組合（badge set）：固定價格、各自一行，不參與單顆的任選優惠，也不與單顆合併計算。
 * - 滿額贈：floor(應付總額 / 門檻)，應付總額包含徽章組合。
 */
(function (root) {
  'use strict';

  function toCount(value) {
    const n = Math.floor(Number(value) || 0);
    return n > 0 ? n : 0;
  }

  function validRules(product) {
    return (product.rules || [])
      .map(function (r) {
        return { qty: Number(r.qty), price: Number(r.price), distinct: !!r.distinct };
      })
      .filter(function (r) {
        return Number.isInteger(r.qty) && r.qty > 0 && Number.isFinite(r.price) && r.price >= 0;
      });
  }

  /** 一般（非 distinct）組合：剛好 count 個的最低花費與使用的組合。 */
  function bestOrdinary(count, unit, rules) {
    const dp = [{ cost: 0, parts: [] }];
    for (let i = 1; i <= count; i++) {
      let best = { cost: dp[i - 1].cost + unit, parts: dp[i - 1].parts.concat(-1) };
      rules.forEach(function (rule, k) {
        if (rule.qty <= i) {
          const cost = dp[i - rule.qty].cost + rule.price;
          if (cost < best.cost) best = { cost: cost, parts: dp[i - rule.qty].parts.concat(k) };
        }
      });
      dp.push(best);
    }
    return dp[count];
  }

  /**
   * 計算一個商品類別。
   * @param product {price, unit?, rules:[{qty,price,distinct}], styles:[{id}]}
   * @param quantities {styleId: 數量}
   * @returns {quantity, subtotal, total, discount, detail, parts, amounts:{styleId: 分攤金額}}
   */
  function priceProduct(product, quantities) {
    quantities = quantities || {};
    const styles = product.styles || [];
    const unit = Math.max(0, Number(product.price) || 0);
    const unitWord = product.unit || '個';
    const counts = styles.map(function (s) { return toCount(quantities[s.id]); });
    const n = counts.reduce(function (a, b) { return a + b; }, 0);
    const rules = validRules(product);
    const ordinary = rules.filter(function (r) { return !r.distinct; });
    const distinct = rules.filter(function (r) {
      return r.distinct && styles.length > 0 && r.qty === styles.length;
    });

    let best = Object.assign({ special: [] }, bestOrdinary(n, unit, ordinary));

    // 每個 distinct 規則一套消耗每款各 1 個；枚舉各規則的套數。
    (function enumerate(index, usedSets, cost, chosen) {
      if (index === distinct.length) {
        const rest = bestOrdinary(n - usedSets * styles.length, unit, ordinary);
        if (cost + rest.cost < best.cost) {
          best = { cost: cost + rest.cost, parts: rest.parts, special: chosen.slice() };
        }
        return;
      }
      const limit = counts.length ? Math.min.apply(null, counts) - usedSets : 0;
      for (let j = 0; j <= limit; j++) {
        enumerate(index + 1, usedSets + j, cost + j * distinct[index].price, chosen.concat(j));
      }
    })(0, 0, 0, []);

    const parts = [];
    distinct.forEach(function (r, i) {
      if (best.special[i]) {
        parts.push({ label: '全款' + r.qty + unitWord + ' NT$' + r.price, times: best.special[i], qty: r.qty, price: r.price, distinct: true });
      }
    });
    ordinary.forEach(function (r, i) {
      const times = best.parts.filter(function (x) { return x === i; }).length;
      if (times) parts.push({ label: '任選' + r.qty + unitWord + ' NT$' + r.price, times: times, qty: r.qty, price: r.price, distinct: false });
    });
    const singles = best.parts.filter(function (x) { return x === -1; }).length;
    const hasBundle = parts.length > 0;
    if (singles && hasBundle) parts.push({ label: '單' + unitWord, times: singles, qty: 1, price: unit, single: true });
    const detail = parts.map(function (p) { return p.label + ' ×' + p.times; }).join(' ＋ ');

    // 依數量比例分攤優惠後金額到各款式；餘數補到最後一列，總和等於優惠後金額。
    const amounts = {};
    const nonzero = [];
    counts.forEach(function (count, i) { if (count) nonzero.push({ count: count, i: i }); });
    let allocated = 0;
    nonzero.forEach(function (x, k) {
      let amount;
      if (k === nonzero.length - 1) amount = best.cost - allocated;
      else amount = Math.min(best.cost - allocated, Math.round(best.cost * x.count / n));
      amounts[styles[x.i].id] = amount;
      allocated += amount;
    });

    return {
      quantity: n,
      subtotal: n * unit,
      total: best.cost,
      discount: n * unit - best.cost,
      detail: detail,
      parts: parts,
      amounts: amounts
    };
  }

  /**
   * 徽章組合：固定價格、每組一行。
   * @param sets [{id, name, price, styleIds}]
   * @param setQty {setId: 數量}
   */
  function priceSets(sets, setQty) {
    setQty = setQty || {};
    const rows = [];
    (sets || []).forEach(function (set) {
      const qty = toCount(setQty[set.id]);
      if (!qty) return;
      const price = Math.max(0, Number(set.price) || 0);
      rows.push({ set: set, qty: qty, unitPrice: price, subtotal: qty * price, total: qty * price });
    });
    return rows;
  }

  /**
   * 整筆訂單。
   * @param products 商品類別陣列
   * @param styleQty {styleId: 數量}（單品，不含滿額贈品）
   * @param sets 徽章組合陣列
   * @param setQty {setId: 數量}
   */
  function priceOrder(products, styleQty, sets, setQty) {
    const rows = [];
    (products || []).forEach(function (p) {
      const result = priceProduct(p, styleQty);
      if (result.quantity) rows.push({ product: p, result: result });
    });
    const setRows = priceSets(sets, setQty);
    let subtotal = 0;
    let total = 0;
    rows.forEach(function (r) { subtotal += r.result.subtotal; total += r.result.total; });
    setRows.forEach(function (r) { subtotal += r.subtotal; total += r.total; });
    return { rows: rows, setRows: setRows, subtotal: subtotal, discount: subtotal - total, total: total };
  }

  /** 滿額贈數量：每滿 threshold 贈 1。 */
  function giftCount(total, config) {
    if (!config || !config.enabled) return 0;
    const threshold = Number(config.threshold);
    if (!(threshold > 0)) return 0;
    return Math.floor(Math.max(0, Number(total) || 0) / threshold);
  }

  const api = { priceProduct: priceProduct, priceSets: priceSets, priceOrder: priceOrder, giftCount: giftCount };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.Pricing = api;
})(typeof window !== 'undefined' ? window : null);
