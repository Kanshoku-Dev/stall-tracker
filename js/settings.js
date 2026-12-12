/*
 * js/settings.js — 設定：資料安全（持久儲存、備份／匯入、自動快照）、攤位資訊、低庫存門檻、滿額贈、CSV 匯出、範例資料、重設
 */
'use strict';

function renderSettings() {
  const s = S.data.settings;
  const g = s.freeGift;
  return '<div class="card safety-card"><h2 class="pill">資料安全</h2>' +
    '<p>資料存在這台裝置的瀏覽器裡（主要儲存＋備份儲存兩份）' + (Sync ? '；登入下面的「雲端同步」才會同步到別的裝置。' : '，不會自動同步到別的裝置。') + '<b>每天收攤請按「備份」另存一份檔案。</b></p>' +
    '<div id="safety-status" class="safety-status">' + safetyStatusHtml() + '</div>' +
    '<div class="row-actions backup-actions">' +
    '<button class="btn primary backup-btn" data-act="backup">' + ICONS.down + '備份（匯出 JSON 檔）</button>' +
    '<label class="btn" for="restore-file">匯入備份</label><input id="restore-file" type="file" accept="application/json,.json,text/plain" data-change="restore" hidden>' +
    '<button class="btn" data-act="csv">匯出 CSV（全部場次）</button>' +
    '</div>' +
    '<p class="muted">iPhone／iPad 按「備份」會跳出分享選單，可以「儲存到檔案」（iCloud 雲碟）或 AirDrop；其他裝置直接下載。匯入備份會取代目前全部資料（匯入前會自動留一筆快照）。</p></div>' +

    syncCardHtml() +

    '<div class="card snap-card"><h2 class="pill">自動快照</h2>' +
    '<p class="muted">每次資料有變更，幾秒後自動留一筆快照在這台裝置的備份儲存：保留最近 ' + StallStorage.KEEP_RECENT + ' 筆，另外最近 ' + StallStorage.KEEP_HOURS + ' 小時每小時保留 1 筆。誤刪、誤改時可以還原到任何一筆。</p>' +
    '<div id="snap-list" class="snap-list">' + snapListHtml() + '</div></div>' +

    '<div class="card"><h2 class="pill">攤位資訊</h2>' +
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
    '<label>贈品商品<select data-change="gift-product">' + S.data.products.filter(function (p) { return !isHidden(p) || p.id === g.productId; }).map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === g.productId ? ' selected' : '') + '>' + esc(p.name) + '</option>';
    }).join('') + '</select></label></div>' +
    '<p class="muted">應付總額（含徽章8入組）每滿門檻送 1 個，客人可任選款式；贈品會扣庫存。</p></div>' +

    '<div class="card"><h2 class="pill">資料管理</h2>' +
    '<div class="row-actions">' +
    '<button class="btn soft" data-act="load-demo">載入範例資料</button>' +
    '<button class="btn danger-soft" data-act="reset">重設為預載商品</button></div>' +
    '<p class="muted">載入範例或重設會取代全部資料（商品、場次、銷售），請先備份；執行前也會自動留一筆快照。</p></div>' +

    '<div class="card"><h2 class="pill">關於</h2>' +
    '<p class="muted">risuchill 擺攤記帳 v7.1・離線可用（需先透過 HTTPS 開啟並加入主畫面）。共 ' + S.data.orders.length + ' 筆訂單、' + S.data.events.length + ' 個場次。</p></div>';
}

/* ---------- 雲端同步（v7）：同步模組沒載入時整張卡片不顯示 ---------- */

function syncClock(ms) {
  if (!ms) return '還沒同步過';
  const d = new Date(ms);
  const pad = function (n) { return String(n).padStart(2, '0'); };
  return pad(d.getHours()) + ':' + pad(d.getMinutes());
}

/** 「雲端同步」卡片的三種樣子：'in' 已登入｜'expired' 解鎖過但登入失效（只顯示狀態）｜'out' 沒登入（密碼欄＋登入）。 */
function syncCardMode(st) {
  if (st.signedIn) return 'in';
  return st.expired ? 'expired' : 'out';
}

function syncStatusHtml(st) {
  st = st || Sync.status();
  if (!st.signedIn) {
    return '<div class="st-row"><span class="st-k">狀態</span><span class="st-v warn"><i class="st-dot"></i>需要再輸入一次密碼</span></div>';
  }
  const cls = st.state === 'synced' ? 'ok' : (st.state === 'offline' ? 'warn' : 'wait');
  const rows = [
    ['狀態', [cls, st.text]],
    ['上次同步時間', ['', syncClock(st.lastSyncAt)]],
    ['還沒上傳', [st.pending ? 'warn' : '', st.pending + ' 筆']]
  ];
  if (st.state === 'offline' && st.error) rows.push(['原因', ['', st.error]]);
  return rows.map(function (r) {
    return '<div class="st-row"><span class="st-k">' + esc(r[0]) + '</span><span class="st-v ' + r[1][0] + '">' +
      (r[1][0] ? '<i class="st-dot"></i>' : '') + esc(r[1][1]) + '</span></div>';
  }).join('');
}

function syncCardHtml(st) {
  if (!Sync) return '';
  st = st || Sync.status();
  const note = '<p class="muted">資料一樣存在這台 iPad，沒有網路也能照常結帳；恢復連線後會自動補傳。</p>';
  if (syncCardMode(st) === 'expired') {
    return '<div class="card sync-card" id="sync-card" data-signed="false" data-mode="expired"><h2 class="pill">雲端同步</h2>' +
      '<div id="sync-status" class="safety-status">' + syncStatusHtml(st) + '</div>' +
      '<p class="muted">下次有網路時開啟 App，會請你再輸入一次密碼，之後就會繼續同步。現在照常結帳沒問題，資料都存在這台裝置。</p></div>';
  }
  if (!st.signedIn) {
    return '<div class="card sync-card" id="sync-card" data-signed="false" data-mode="out"><h2 class="pill">雲端同步</h2>' +
      '<p>輸入密碼登入後，這台裝置的訂單、庫存、商品會自動同步到雲端和其他已登入的裝置。</p>' +
      '<form id="sync-form" class="sync-form" novalidate>' +
      '<label class="sync-pw-label" for="sync-password">密碼</label>' +
      '<div class="sync-pw"><input id="sync-password" name="password" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go">' +
      '<button type="button" class="pw-toggle" id="sync-pw-toggle" data-act="sync-pw-toggle" aria-label="顯示密碼" aria-pressed="false" aria-controls="sync-password">顯示</button></div>' +
      '<p id="sync-error" class="sync-error" role="alert" hidden></p>' +
      '<div class="row-actions"><button type="submit" class="btn primary" id="sync-login-btn" data-act="sync-login">登入</button></div></form>' +
      note + '<p class="muted">第一次登入會先留一筆快照，再把這台的資料和雲端合併（不會清空任何一邊）。</p></div>';
  }
  return '<div class="card sync-card" id="sync-card" data-signed="true" data-mode="in"><h2 class="pill">雲端同步</h2>' +
    '<div id="sync-status" class="safety-status">' + syncStatusHtml(st) + '</div>' +
    '<div class="row-actions"><button class="btn primary" data-act="sync-now">立即同步</button>' +
    '<button class="btn" data-act="sync-logout">登出</button></div>' + note + '</div>';
}

let syncLoginBusy = false;

document.addEventListener('submit', function (ev) {
  if (!ev.target || ev.target.id !== 'sync-form') return;
  ev.preventDefault();                       // 在密碼欄按 Enter
  Promise.resolve(ACTIONS['sync-login']()).catch(function (err) { console.error(err); });
});

/* ---------- 資料安全：狀態與快照清單（非同步取得後只更新這兩塊，不重畫整頁，輸入中的欄位不受影響） ---------- */

function lastBackupTime() {
  try {
    return Number(localStorage.getItem('stall-tracker-last-backup')) || 0;
  } catch (err) {
    return 0;
  }
}

function safetyStatusHtml() {
  const st = Store.status();
  const p = S.safety.persist;
  const e = S.safety.estimate;
  let persist;
  if (!p) persist = ['wait', '確認中…'];
  else if (!p.supported) persist = ['warn', '瀏覽器不支援（請務必每天備份）'];
  else if (p.persisted) persist = ['ok', '已取得持久儲存（瀏覽器不會自動清除）'];
  else persist = ['warn', '未取得（空間不足時瀏覽器可能清除資料；加入主畫面後較容易取得）'];
  const idb = st.idb ? ['ok', '正常（每次存檔同步寫入）'] : ['warn', '無法使用（只存在主要儲存，請務必每天備份）'];
  const last = lastBackupTime();
  const rows = [
    ['持久儲存', persist],
    ['備份儲存（IndexedDB）', idb],
    ['儲存用量', ['', e ? StallStorage.fmtBytes(e.usage) + (e.quota ? '／可用約 ' + StallStorage.fmtBytes(e.quota) : '') : (e === null ? '確認中…' : '瀏覽器不提供')]],
    ['上次匯出備份檔', [last ? 'ok' : 'warn', last ? fmtTime(new Date(last).toISOString()) : '還沒有備份過']]
  ];
  if (!st.localOk) rows.push(['主要儲存', ['warn', '上次寫入失敗，資料目前只在備份儲存，請立刻備份']]);
  return rows.map(function (r) {
    return '<div class="st-row"><span class="st-k">' + esc(r[0]) + '</span><span class="st-v ' + r[1][0] + '">' +
      (r[1][0] ? '<i class="st-dot"></i>' : '') + esc(r[1][1]) + '</span></div>';
  }).join('');
}

function snapSummary(m) {
  return m.orders + ' 筆訂單・' + money(m.revenue) + '・' + m.events + ' 個場次';
}

function snapListHtml() {
  const list = S.safety.snaps;
  if (!Store.status().idb) return '<p class="muted">這個瀏覽器無法使用備份儲存（IndexedDB），沒有自動快照。請用上面的「備份」按鈕存檔。</p>';
  if (!list) return '<p class="muted">讀取中…</p>';
  if (!list.length) return '<p class="muted">還沒有快照。</p>';
  const LIMIT = 8;
  const shown = S.safety.showAll ? list : list.slice(0, LIMIT);
  return '<ul class="snaps">' + shown.map(function (m) {
    return '<li class="snap"><div class="snap-info"><b class="snap-time">' + esc(fmtTime(new Date(m.time).toISOString())) + '</b>' +
      '<span class="snap-tag ' + (m.kind === 'safety' ? 'safety' : '') + '">' + esc(m.reason || '自動') + '</span>' +
      '<span class="snap-sum">' + esc(snapSummary(m)) + '</span></div>' +
      '<div class="snap-actions"><button class="btn small" data-act="snap-view" data-id="' + m.id + '">查看</button>' +
      '<button class="btn small soft" data-act="snap-restore" data-id="' + m.id + '">還原</button></div></li>';
  }).join('') + '</ul>' +
    (list.length > LIMIT
      ? '<button class="btn soft snap-more" data-act="snap-toggle">' + (S.safety.showAll ? '只顯示最近 ' + LIMIT + ' 筆' : '顯示全部 ' + list.length + ' 筆') + '</button>'
      : '');
}

/** 重新取得持久儲存狀態、用量、快照清單，並更新設定頁上的兩個區塊。 */
let safetyBusy = false;
async function refreshSafety() {
  if (safetyBusy) return;
  safetyBusy = true;
  try {
    const got = await Promise.all([StallStorage.estimate(), Store.listSnapshots()]);
    S.safety.estimate = got[0] || false;
    S.safety.snaps = got[1];
  } finally {
    safetyBusy = false;
  }
  const a = document.getElementById('safety-status');
  const b = document.getElementById('snap-list');
  if (a) a.innerHTML = safetyStatusHtml();
  if (b) b.innerHTML = snapListHtml();
}

function snapMeta(id) {
  return (S.safety.snaps || []).find(function (m) { return String(m.id) === String(id); }) || null;
}

/** 覆蓋全部資料之前，先把目前資料存成一筆安全快照（備份儲存不能用時略過）。 */
function snapshotBefore(reason) {
  return Store.snapshotNow(S.data, reason).catch(function () { return null; });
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
  S.sellTab = shownProducts()[0] ? shownProducts()[0].id : 'sets';
  save();
  render();
  toast(message);
}

Object.assign(ACTIONS, {
  'sync-login': async function () {
    if (!Sync || syncLoginBusy) return;
    const pw = document.getElementById('sync-password');
    if (!pw) return;
    const showError = function (msg) {
      const box = document.getElementById('sync-error');
      if (box) {
        box.textContent = msg;
        box.hidden = !msg;
      }
    };
    showError('');
    const btn = document.getElementById('sync-login-btn');
    syncLoginBusy = true;
    if (btn) {
      btn.disabled = true;
      btn.textContent = '登入中…';
    }
    let r;
    try {
      r = await Sync.signIn(pw.value);
    } catch (err) {
      r = { ok: false, error: '登入失敗，請稍後再試' };
    } finally {
      syncLoginBusy = false;
    }
    if (!r.ok) {
      const b = document.getElementById('sync-login-btn');
      if (b) {
        b.disabled = false;
        b.textContent = '登入';
      }
      showError(r.error || '登入失敗，請稍後再試');
      return;
    }
    updateSyncUi();
    if (!r.synced) toast('已登入，但目前連不上雲端，稍後會自動同步');
  },

  'sync-pw-toggle': function () {
    togglePassword(document.getElementById('sync-password'), document.getElementById('sync-pw-toggle'));
  },

  'sync-now': async function () {
    if (!Sync) return;
    const ok = await Sync.syncNow({ full: true });
    toast(ok ? '已同步' : '目前連不上雲端，資料都在這台裝置，稍後會自動再試');
  },

  'sync-logout': async function () {
    if (!Sync) return;
    const pending = Sync.status().pending;
    const ok = await ask({
      title: '登出雲端同步',
      message: '登出後本機資料會保留，只是不再同步；下次開啟 App 會再問一次密碼。' + (pending ? '\n還有 ' + pending + ' 筆變更沒上傳；下次登入時會再和雲端合併。' : ''),
      ok: '登出', danger: true
    });
    if (!ok) return;
    await Sync.signOut();
    updateSyncUi();
    toast('已登出，本機資料都還在');
  },

  csv: function () {
    download('擺攤記帳-' + stamp() + '.csv', csvText(), 'text/csv;charset=utf-8');
    toast('已匯出 CSV');
  },

  /**
   * 備份：完整資料匯出成 JSON 檔。
   * 觸控裝置（iPhone／iPad）支援分享檔案時用分享選單（可存到 iCloud「檔案」或 AirDrop），否則下載。
   * 注意：navigator.share 必須在點擊當下呼叫，前面不能有 await。
   */
  backup: function () {
    const name = StallStorage.backupFileName(new Date());
    const text = StallStorage.backupText(S.data);
    const done = function (msg) {
      try { localStorage.setItem('stall-tracker-last-backup', String(Date.now())); } catch (err) { /* 只是紀錄時間 */ }
      toast(msg);
      refreshSafety();
    };
    const touch = (navigator.maxTouchPoints || 0) > 0;
    if (touch && typeof File === 'function' && navigator.share && navigator.canShare) {
      let file = null;
      ['application/json', 'text/plain'].some(function (type) {
        try {
          const f = new File([text], name, { type: type });
          if (navigator.canShare({ files: [f] })) file = f;
        } catch (err) { /* 換下一種 */ }
        return !!file;
      });
      if (file) {
        return navigator.share({ files: [file], title: '擺攤記帳備份' }).then(function () {
          done('已分享備份檔');
        }, function (err) {
          if (err && err.name === 'AbortError') {
            toast('已取消，沒有備份');
            return;
          }
          download(name, text, 'application/json');   // 分享失敗就改成下載
          done('已下載備份');
        });
      }
    }
    download(name, text, 'application/json');
    done('已下載備份');
  },

  'snap-toggle': function () {
    S.safety.showAll = !S.safety.showAll;
    const b = document.getElementById('snap-list');
    if (b) b.innerHTML = snapListHtml();
  },

  'snap-view': async function (el) {
    const m = snapMeta(el.dataset.id);
    const r = await Store.readSnapshot(Number(el.dataset.id));
    if (!r.ok) {
      alertBox('無法讀取快照', r.error);
      return;
    }
    const d = r.data;
    const evRows = d.events.slice().reverse().slice(0, 6).map(function (ev) {
      const orders = d.orders.filter(function (o) { return o.eventId === ev.id; });
      const sm = StallStorage.summarize({ orders: orders, events: [] });
      return '<tr><td>' + esc(ev.name) + (ev.endedAt ? '' : '（進行中）') + '</td><td>' + sm.orders + ' 筆</td><td>' + esc(money(sm.revenue)) + '</td></tr>';
    }).join('');
    const lastOrder = d.orders[d.orders.length - 1];
    const go = await ask({
      title: '快照內容',
      html: '<div class="snap-detail"><p><b>' + esc(fmtTime(new Date(m ? m.time : Date.now()).toISOString())) + '</b>　' + esc(m ? m.reason : '') + '</p>' +
        '<p>' + d.products.length + ' 個商品、' + d.badgeSets.length + ' 個徽章組合、' + d.events.length + ' 個場次、' + d.orders.length + ' 筆紀錄（含只領無料）。</p>' +
        (evRows ? '<div class="table-wrap"><table class="snap-table"><thead><tr><th>場次</th><th>訂單</th><th>營收</th></tr></thead><tbody>' + evRows + '</tbody></table></div>' : '') +
        '<p class="muted">' + (lastOrder ? '最後一筆：' + esc(fmtTime(lastOrder.time)) + '　' + esc(money(lastOrder.total)) : '沒有訂單') + '</p></div>',
      ok: '還原這筆快照', cancel: '關閉', danger: true
    });
    if (go) ACTIONS['snap-restore'](el);
  },

  'snap-restore': async function (el) {
    const id = Number(el.dataset.id);
    const m = snapMeta(id);
    const r = await Store.readSnapshot(id);
    if (!r.ok) {
      alertBox('無法還原', r.error);
      return;
    }
    const now = StallStorage.summarize(S.data);
    const ok = await ask({
      title: '還原快照',
      message: '要還原到 ' + (m ? fmtTime(new Date(m.time).toISOString()) : '這筆快照') + ' 的資料嗎？\n' +
        '快照：' + (m ? snapSummary(m) : r.data.orders.length + ' 筆紀錄') + '\n' +
        '目前：' + now.orders + ' 筆訂單・' + money(now.revenue) + '・' + now.events + ' 個場次\n' +
        '還原會取代目前全部資料；目前的資料會先存成一筆快照（標示「還原前」），可以再還原回來。' + syncWarning(),
      ok: '還原', danger: true
    });
    if (!ok) return;
    await snapshotBefore('還原前');
    await replaceData(r.data, '已還原快照');
  },

  'load-demo': async function () {
    const ok = await ask({ title: '載入範例資料', message: '會用預載商品＋範例銷售取代目前全部資料。確定？' + syncWarning(), ok: '載入範例', danger: true });
    if (!ok) return;
    await snapshotBefore('載入範例前');
    await replaceData(StallData.demo(), '已載入範例資料');
  },

  reset: async function () {
    const ok = await ask({ title: '重設為預載商品', message: '會清除所有銷售紀錄與場次，商品回到預載狀態。確定？' + syncWarning(), ok: '重設', danger: true });
    if (!ok) return;
    await snapshotBefore('重設前');
    await replaceData(StallData.defaults(), '已重設為預載商品');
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
  /** 匯入備份：驗證格式並套用既有遷移（StallData.validate → migrate），確認後先留快照再取代。 */
  restore: async function (el) {
    const file = el.files && el.files[0];
    el.value = '';
    if (!file) return;
    let text = '';
    try {
      text = await file.text();
    } catch (err) {
      alertBox('無法匯入', '讀不到這個檔案。');
      return;
    }
    const r = StallStorage.parseBackup(text, StallData.validate);
    if (!r.ok) {
      alertBox('無法匯入', '備份格式不正確：' + r.error + '。目前的資料沒有變動。');
      return;
    }
    const d = r.data;
    const sm = StallStorage.summarize(d);
    const now = StallStorage.summarize(S.data);
    const ok = await ask({
      title: '匯入備份',
      message: '備份內容：' + d.products.length + ' 個商品、' + d.badgeSets.length + ' 個徽章組合、' + d.events.length + ' 個場次、' + sm.orders + ' 筆訂單・' + money(sm.revenue) + '。\n' +
        '目前：' + now.events + ' 個場次、' + now.orders + ' 筆訂單・' + money(now.revenue) + '。\n' +
        '匯入會取代目前全部資料（目前的資料會先存成一筆快照），確定？' + syncWarning(),
      ok: '匯入', danger: true
    });
    if (!ok) return;
    await snapshotBefore('匯入前');
    await replaceData(d, '已匯入備份');
  }
});

Object.assign(INPUTS, {
  setting: function (el) {
    S.data.settings[el.dataset.k] = el.value;
    save();
    renderHeader();
  }
});
