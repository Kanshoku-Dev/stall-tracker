/*
 * sync-config.js — Supabase 雲端同步的公開設定（v7）
 * 這裡只能放「網址」與「publishable key」：兩者本來就是公開的（資料靠資料庫的 RLS 保護，沒登入什麼都讀不到）。
 * 絕對不要把 secret key、資料庫密碼、帳號密碼放進這個檔案或 repo。
 */
(function (root) {
  'use strict';
  const config = {
    url: 'https://dxatrcuvhcuqzkguqvxs.supabase.co',
    key: 'sb_publishable_8YS_tcAiBeUKi4hrS6pkPg_pv8uZMRY',
    // 攤主帳號：只在程式內部登入時使用，畫面上不顯示（v7.1 起登入只輸入密碼）
    ownerEmail: 'stall-owner@kanshoku.co'
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = config;
  if (root) root.STALL_SYNC_CONFIG = config;
})(typeof window !== 'undefined' ? window : null);
