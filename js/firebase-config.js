/**
 * Firebase 專案設定
 * 到 Firebase 主控台 →「專案設定」→「一般」→「你的應用程式」→ 網頁應用程式，
 * 複製 firebaseConfig 的內容貼到下方（這些值本來就會出現在前端，可以公開放在 GitHub）。
 * 真正保護資料的是 firestore.rules 安全規則。
 */
window.FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCyuA11HlYCMMTVms3cCeWisceghfqfls8',
  authDomain: 'nc2meetu-8b2cd.firebaseapp.com',
  projectId: 'nc2meetu-8b2cd',
  storageBucket: 'nc2meetu-8b2cd.firebasestorage.app',
  messagingSenderId: '962815759213',
  appId: '1:962815759213:web:1d2024ca8a04b5f7d90064',
};

// 網站放在 Firebase Hosting（*.web.app / *.firebaseapp.com）時，讓 Google 登入頁與網站同一個網域，
// 避免瀏覽器隔離儲存空間造成「missing initial state」錯誤
if (/\.(web\.app|firebaseapp\.com)$/.test(location.hostname)) {
  window.FIREBASE_CONFIG.authDomain = location.hostname;
}

/** 登入頁是否顯示示範帳號按鈕（執行 scripts/seed.mjs 建立示範資料後再打開） */
window.SHOW_DEMO_ACCOUNTS = false;

/** 本機用 Firebase 模擬器開發時改成 true */
window.USE_FIREBASE_EMULATOR = false;
