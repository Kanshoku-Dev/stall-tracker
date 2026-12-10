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
 * - 算式文字（productFormula / setFormula）：只把上面算出的 parts 排成字串，不另外計價。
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

  /* ---------- 算式文字（訂單面板「買了什麼」每行顯示用） ---------- */

  /** 算式裡的量詞：單位是「個」就用「個」，其餘（張、份…）一律用「入」。 */
  function formulaUnit(product) {
    return (product && product.unit) === '個' ? '個' : '入';
  }

  /**
   * 由 priceProduct 的結果（parts／quantity／total）產生算式，不重新計價。
   * 例：轉印貼 ×9 = 8入120 + 1入20 = 140；隨身鏡 ×4 = 3個500 + 1個200 = 700；
   *     小透扇 ×8 = 全款套組120 = 120；沒有組合優惠：轉印貼 ×2 = 2入40。
   * @returns {head, terms, total, lead, text}；text = lead + total（lead 是最終金額之前的文字）
   */
  function productFormula(product, result) {
    const word = formulaUnit(product);
    const head = (product.short || product.name) + ' ×' + result.quantity;
    // 排列順序：全款套組 → 大組合到小組合 → 單件
    const rank = function (p) { return p.single ? 2 : (p.distinct ? 0 : 1); };
    const parts = (result.parts || []).slice().sort(function (a, b) {
      return rank(a) - rank(b) || b.qty - a.qty;
    });
    let terms;
    let plain = false;               // 只有一項且本身就是最終金額 → 不重複寫「= 金額」
    if (product.kind === 'freebie') {
      terms = ['無料'];
    } else if (!parts.length) {
      terms = [result.quantity + word];
      plain = true;
    } else {
      terms = parts.map(function (p) {
        if (p.single) return p.times + word + (p.times * p.price);
        return (p.distinct ? '全款套組' : p.qty + word) + p.price + (p.times > 1 ? '×' + p.times : '');
      });
      if (parts.length === 1 && !parts[0].distinct && !parts[0].single && parts[0].times === 1) {
        terms = [parts[0].qty + word];
        plain = true;
      }
    }
    const lead = head + ' = ' + (plain ? terms[0] : terms.join(' + ') + ' = ');
    if (plain) terms = [terms[0] + result.total];
    return { head: head, terms: terms, total: result.total, lead: lead, text: lead + result.total };
  }

  /** 徽章組合一行的算式：組合名 ×數量 = 價格×數量 = 該行金額。row 來自 priceSets。 */
  function setFormula(row) {
    const head = row.set.name + ' ×' + row.qty;
    const term = row.unitPrice + '×' + row.qty;
    const lead = head + ' = ' + term + ' = ';
    return { head: head, terms: [term], total: row.total, lead: lead, text: lead + row.total };
  }

  /** 距離下一個滿額贈還差多少（未啟用回傳 0）。 */
  function giftShortfall(total, config) {
    if (!config || !config.enabled) return 0;
    const threshold = Number(config.threshold);
    if (!(threshold > 0)) return 0;
    const t = Math.max(0, Number(total) || 0);
    return threshold - (t % threshold);
  }

  const api = {
    priceProduct: priceProduct, priceSets: priceSets, priceOrder: priceOrder, giftCount: giftCount,
    formulaUnit: formulaUnit, productFormula: productFormula, setFormula: setFormula, giftShortfall: giftShortfall
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.Pricing = api;
})(typeof window !== 'undefined' ? window : null);
