/*
 * js/lock.js — 全螢幕密碼鎖（v7.1）
 *
 * 什麼時候出現由 sync.js 的 gate() 決定，而且只在「開啟 App 的那一刻」判斷一次：
 *   - 這台裝置沒有登入憑證、也從沒解鎖過 → 顯示（沒網路時多一個「先離線使用」）
 *   - 解鎖過但憑證失效 → 有網路才顯示；離線照常進 App
 *   - 使用中（結帳、改訂單到一半）絕對不會跳出來：憑證中途失效只會等到下次開啟
 * 鎖畫面只是蓋在 App 上面的一層，不讀也不寫本機資料（localStorage 'stall-tracker-data-v2' 完全不碰）。
 * 同步模組沒載入（Sync 是 null）時永遠不顯示。
 */
'use strict';

function lockHtml(o) {
  o = o || {};
  return '<form id="lock-form" class="lock-card" novalidate>' +
    '<div class="lock-brand">' + ICONS.flower + '<span>' + esc(o.brand || 'risuchill') + '</span></div>' +
    '<h1 id="lock-title" class="lock-title">擺攤記帳</h1>' +
    '<label class="lock-label" for="lock-password">密碼</label>' +
    '<div class="lock-pw"><input id="lock-password" name="password" type="password" autocomplete="current-password" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="go">' +
    '<button type="button" class="pw-toggle" id="lock-toggle" aria-label="顯示密碼" aria-pressed="false" aria-controls="lock-password">顯示</button></div>' +
    '<p id="lock-error" class="lock-error" role="alert" hidden></p>' +
    '<button type="submit" class="btn primary lock-go" id="lock-go">進入</button>' +
    '<button type="button" class="lock-skip" id="lock-skip"' + (o.offline ? '' : ' hidden') + '>先離線使用</button>' +
    '</form>';
}

/** 顯示/隱藏密碼（鎖畫面和設定頁共用）。 */
function togglePassword(input, btn) {
  if (!input || !btn) return;
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  btn.textContent = show ? '隱藏' : '顯示';
  btn.setAttribute('aria-label', show ? '隱藏密碼' : '顯示密碼');
  btn.setAttribute('aria-pressed', show ? 'true' : 'false');
  input.focus();
}

/** 結帳／改訂單／開新場次到一半：這時候不可以跳出密碼鎖。 */
function lockBusy() {
  try {
    const cart = S.cart || {};
    const has = ['styles', 'sets', 'gifts'].some(function (k) { return Object.keys(cart[k] || {}).length > 0; });
    return has || !!S.editing || !!S.draft || !!S.editingSet;
  } catch (err) {
    return true;
  }
}

/** 開啟 App 時要不要顯示密碼鎖。任何意外都當成不用鎖（寧可放行，不可以把攤主擋在外面）。 */
function lockNeeded() {
  try {
    return !!Sync && Sync.gate() === 'lock' && !lockBusy();
  } catch (err) {
    return false;
  }
}

/**
 * 顯示密碼鎖。回傳 Promise：'unlocked'（密碼正確，已登入，合併在背景跑）或 'offline'（按了「先離線使用」）。
 */
function showLock() {
  return new Promise(function (resolve) {
    const app = document.querySelector('.app');
    const overlay = document.getElementById('overlay');
    const wrap = document.createElement('div');
    wrap.id = 'lock';
    wrap.className = 'lock';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'lock-title');
    let netFailed = false;      // 試過一次連不上：就算瀏覽器說有網路，也讓他可以先離線使用
    let busy = false;
    let done = false;
    wrap.innerHTML = lockHtml({ brand: S.data && S.data.settings && S.data.settings.brand, offline: !Sync.isOnline() });
    document.body.appendChild(wrap);
    document.body.classList.add('locked');
    [app, overlay].forEach(function (el) { if (el) el.inert = true; });

    const pw = wrap.querySelector('#lock-password');
    const go = wrap.querySelector('#lock-go');
    const skip = wrap.querySelector('#lock-skip');
    const errBox = wrap.querySelector('#lock-error');

    function showError(msg) {
      errBox.textContent = msg;
      errBox.hidden = !msg;
    }
    function refreshSkip() {
      skip.hidden = !(netFailed || !Sync.isOnline());
    }
    function close(result) {
      if (done) return;
      done = true;
      window.removeEventListener('online', refreshSkip);
      window.removeEventListener('offline', refreshSkip);
      [app, overlay].forEach(function (el) { if (el) el.inert = false; });
      document.body.classList.remove('locked');
      wrap.remove();
      resolve(result);
    }
    async function submit() {
      if (busy || done) return;
      showError('');
      if (!pw.value) {
        showError('請輸入密碼');
        pw.focus();
        return;
      }
      busy = true;
      go.disabled = true;
      go.textContent = '進入中…';
      let r;
      try {
        r = await Sync.signIn(pw.value, { onAuth: function () { close('unlocked'); } });
      } catch (err) {
        r = { ok: false, code: 'server', error: '登入失敗，請稍後再試' };
      }
      busy = false;
      if (done) return;
      if (r && r.ok) {
        close('unlocked');
        return;
      }
      go.disabled = false;
      go.textContent = '進入';
      if (!r || r.code !== 'credentials') netFailed = true;     // 沒網路、雲端掛掉、被限流：都不可以把人擋在外面
      refreshSkip();
      showError((r && r.error) || '登入失敗，請稍後再試');
      if (r && r.code === 'credentials') {
        pw.focus();
        pw.select();
      }
    }

    wrap.querySelector('#lock-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      submit();
    });
    wrap.querySelector('#lock-toggle').addEventListener('click', function (ev) {
      togglePassword(pw, ev.currentTarget);
    });
    skip.addEventListener('click', function () { close('offline'); });
    pw.addEventListener('input', function () { if (!errBox.hidden) showError(''); });
    window.addEventListener('online', refreshSkip);
    window.addEventListener('offline', refreshSkip);
    try { pw.focus({ preventScroll: true }); } catch (err) { /* ignore */ }
  });
}
