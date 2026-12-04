/**
 * Firebase 專案設定
 * 到 Firebase 主控台 →「專案設定」→「一般」→「你的應用程式」→ 網頁應用程式，
 * 複製 firebaseConfig 的內容貼到下方（這些值本來就會出現在前端，可以公開放在 GitHub）。
 * 真正保護資料的是 firestore.rules 安全規則。
 */
window.FIREBASE_CONFIG = {
  apiKey: 'REPLACE_ME',
  authDomain: 'REPLACE_ME.firebaseapp.com',
  projectId: 'REPLACE_ME',
  storageBucket: 'REPLACE_ME.appspot.com',
  messagingSenderId: 'REPLACE_ME',
  appId: 'REPLACE_ME',
};

/** 登入頁是否顯示示範帳號按鈕（執行 scripts/seed.mjs 建立示範資料後再打開） */
window.SHOW_DEMO_ACCOUNTS = false;

/** 本機用 Firebase 模擬器開發時改成 true */
window.USE_FIREBASE_EMULATOR = false;
