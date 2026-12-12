/*
 * js/settings.js — 設定：攤位資訊、低庫存門檻、滿額贈、CSV 匯出、JSON 備份還原、範例資料、重設
 */
'use strict';

function renderSettings() {
  const s = S.data.settings;
  const g = s.freeGift;
  return '<div class="card"><h2 class="pill">攤位資訊</h2>' +
    '<p class="muted">顯示在頁首，輸入後立即更新。</p>' +
    '<div class="edit-grid">' +
    '<label>日期標籤（用 / 分兩行）<input data-input="setting" data-k="date" value="' + esc(s.date) + '"></label>' +
    '<label>展名｜攤位<input data-input="setting" data-k="event" value="' + esc(s.event) + '"></label>' +
    '<label>攤名<input data-input="setting" data-k="brand" value="' + esc(s.brand) + '"></label>' +
    '<label>低庫存提醒門檻（剩餘 ≤ 此數顯示暖橘）<input type="number" inputmode="numeric" min="0" data-change="setting-low" value="' + s.low + '"></label>' +
    '</div></div>' +

    '<div class="card"><h2 class="pill">滿額贈</h2>' +
    '<div class="edit-grid">' +
    '<label class="check"><input type="checkbox" data-change="gift-enabled"' + (g.enabled ? ' checked' : '') + '> 啟用滿額贈</label>' +
    '<label>門檻 NT$（每滿一次贈 1 個，可累贈）<input type="number" inputmode="numeric" min="1" data-change="gift-threshold" value="' + g.threshold + '"></label>' +
    '<label>贈品商品<select data-change="gift-product">' + S.data.products.map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === g.productId ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('') + '</select></label></div>' +
    '<p class="muted">應付總額（含徽章8入組）每滿門檻送 1 個，客人可任選款式；贈品會扣庫存。</p></div>' +

    '<div class="card"><h2 class="pill">資料管理</h2>' +
    '<p>資料只存在這台裝置的瀏覽器裡，不會自動同步。<b>每天收攤請備份 JSON</b>。</p>' +
    '<div class="row-actions">' +
    '<button class="btn primary" data-act="csv">匯出 CSV（全部場次）</button>' +
    '<button class="btn primary" data-act="backup">備份 JSON</button>' +
    '<label class="btn" for="restore-file">還原 JSON</label><input id="restore-file" type="file" accept="application/json,.json" data-change="restore" hidden>' +
    '</div>' +
    '<div class="row-actions">' +
    '<button class="btn soft" data-act="load-demo">載入範例資料</button>' +
    '<button class="btn danger-soft" data-act="reset">重設為預載商品</button></div>' +
    '<p class="muted">載入範例或重設會取代全部資料（商品、場次、銷售），請先備份。</p></div>' +

    '<div class="card"><h2 class="pill">關於</h2>' +
    '<p class="muted">risuchill 擺攤記帳 v5・離線可用（需先透過 HTTPS 開啟並加入主畫面）。共 ' + S.data.orders.length + ' 筆訂單、' + S.data.events.length + ' 個場次。</p></div>';
}

function csvText() {
  const rows = [['場次', '時間', '訂單編號', '商品', '款式', '數量', '單價', '分攤金額', '是否贈品', '折扣備註', '修改時間']];
  S.data.orders.forEach(function (o) {
    const ev = eventById(o.eventId);
    o.items.forEach(function (i) {
      let note = '';
      if (i.type === 'set') {
        note = '含：' + itemSetStyleNames(i).join('、');
      } else {
        const b = (o.bundles || []).find(function (x) { return x.productId === i.productId; });
        note = b && !i.free ? b.detail : '';
        if (i.gift) note = '滿額贈';
        else if (i.free) note = '無料';
      }
      rows.push([
        ev ? ev.name : '', fmtTime(o.time), o.id,
        i.type === 'set' ? '徽章8入組' : i.productName,
        i.type === 'set' ? itemSetName(i) : itemStyleName(i),
        i.qty, i.unitPrice, i.amount, i.free ? '是' : '否', note, o.editedAt ? fmtTime(o.editedAt) : ''
      ]);
    });
  });
  return '﻿' + rows.map(function (row) {
    return row.map(function (x) { return '"' + String(x === undefined || x === null ? '' : x).replace(/"/g, '""') + '"'; }).join(',');
  }).join('\r\n');
}

function stamp() {
  const d = new Date();
  const pad = function (n) { return String(n).padStart(2, '0'); };
  return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
}

async function replaceData(next, message) {
  S.data = next;
  S.cart = emptyCart();
  S.draft = null;
  S.editingSet = null;
  S.editing = null;
  S.statsEventId = '';
  S.sellTab = S.data.products[0] ? S.data.products[0].id : 'sets';
  save();
  render();
  toast(message);
}

Object.assign(ACTIONS, {
  csv: function () {
    download('擺攤記帳-' + stamp() + '.csv', csvText(), 'text/csv;charset=utf-8');
    toast('已匯出 CSV');
  },

  backup: function () {
    download('擺攤記帳備份-' + stamp() + '.json', JSON.stringify(S.data, null, 2), 'application/json');
    toast('已下載備份');
  },

  'load-demo': async function () {
    const ok = await ask({ title: '載入範例資料', message: '會用預載商品＋範例銷售取代目前全部資料。確定？', ok: '載入範例', danger: true });
    if (ok) replaceData(StallData.demo(), '已載入範例資料');
  },

  reset: async function () {
    const ok = await ask({ title: '重設為預載商品', message: '會清除所有銷售紀錄與場次，商品回到預載狀態。確定？', ok: '重設', danger: true });
    if (ok) replaceData(StallData.defaults(), '已重設為預載商品');
  }
});

Object.assign(CHANGES, {
  'setting-low': function (el) {
    S.data.settings.low = toInt(el.value, 0);
    save();
  },
  'gift-enabled': function (el) {
    S.data.settings.freeGift.enabled = el.checked;
    S.cart.gifts = {};
    save();
  },
  'gift-threshold': function (el) {
    S.data.settings.freeGift.threshold = toInt(el.value, 1);
    el.value = S.data.settings.freeGift.threshold;
    S.cart.gifts = {};
    save();
  },
  'gift-product': function (el) {
    S.data.settings.freeGift.productId = el.value;
    S.cart.gifts = {};
    save();
  },
  restore: async function (el) {
    const file = el.files && el.files[0];
    el.value = '';
    if (!file) return;
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch (err) {
      alertBox('無法還原', '這不是有效的 JSON 檔。');
      return;
    }
    const checked = StallData.validate(parsed);
    if (!checked.ok) {
      alertBox('無法還原', '備份格式不正確（需要 v2 備份）：' + checked.error);
      return;
    }
    const d = checked.data;
    const ok = await ask({
      title: '還原備份',
      message: '備份內容：' + d.products.length + ' 個商品、' + d.badgeSets.length + ' 個徽章組合、' + d.events.length + ' 個場次、' + d.orders.length + ' 筆訂單。\n還原會取代目前全部資料，確定？',
      ok: '還原', danger: true
    });
    if (ok) replaceData(d, '已還原備份');
  }
});

Object.assign(INPUTS, {
  setting: function (el) {
    S.data.settings[el.dataset.k] = el.value;
    save();
    renderHeader();
  }
});
