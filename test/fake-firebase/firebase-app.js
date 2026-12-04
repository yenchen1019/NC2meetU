// 測試用假 Firebase：只實作本專案用到的 API，資料存在 localStorage（同一瀏覽器的多個分頁共用）
export function initializeApp(config) { return { config }; }
