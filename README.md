# 政在找語伴 NC²meetU｜語言學伴媒合系統

系統分析與設計 第八組 期末實作。協助政大學生依語言背景、學習目標與可交流時段，找到互補的語言學伴並安排交流。

- 前端：HTML / CSS / JavaScript（不需要編譯，直接放上 GitHub Pages 或 Firebase Hosting）
- 後端：Firebase Authentication（政大信箱註冊與驗證）＋ Cloud Firestore（即時資料庫）
- 多人即時：對方送出邀請、確認時間時，你的畫面會自動更新，不用重新整理

## 功能對照（Project Description / In Scope）

| 文件項目 | 對應頁面與功能 |
|---|---|
| 使用者帳號與個人檔案管理 | **政大 Google 帳號（@g.nccu.edu.tw）一鍵登入**、或以政大信箱（@g.nccu.edu.tw 或 @nccu.edu.tw）註冊（需完成信箱驗證）；登入頁列出這台裝置曾經登入的帳號，點一下即可再登入；忘記密碼、**我的語言檔案**：母語、目標語言與程度、學習目標、交流方式、每週可交流時段、聯絡方式 |
| 新手上路 | **首次登入設定精靈**：母語、學習語言、學習目標、交流方式、可交流時段填完之前，只能停留在四步驟的設定精靈；**導覽**：設定完成後自動介紹各功能（聚光框依序指向搜尋、邀請、聊天、交流安排、語言檔案、設定），之後可按側邊欄的「?」重新觀看 |
| 學伴搜尋與媒合 | **搜尋學伴**：語言交換／共同學習兩種模式，可依目標語言、對方母語、程度、學習目標、交流方式、共同時段、關鍵字篩選；顯示契合度分數與符合的條件 |
| 學伴邀請管理 | **邀請管理**：送出邀請、查看狀態（待回覆／已配對／已婉拒／已取消）、接受、婉拒（可附回覆）、取消 |
| 語伴聊天 | **聊天**：配對成功後可一對一即時聊天，側邊欄顯示未讀數；聊天內容只有雙方看得到（管理者也無法讀取），封鎖後無法再傳送 |
| 交流時間安排 | **交流安排**：比較雙方時段表、只列出共同時段供提出、對方確認後記錄為「已確認」；可撤回或取消。線上交流可附 Google Meet 等會議連結（一鍵開新分頁建立），確認後出現「加入會議」按鈕；面對面可填見面地點 |
| 基本安全與管理功能 | **隱私與封鎖**：是否出現在搜尋、公開系所／自我介紹／時段；聯絡方式只對配對成功的語伴顯示；封鎖。**檢舉**。**管理者後台**：檢舉處理（駁回／警告／停權）、帳號管理 |

## 資料設計（對應 DFD 資料儲存）

| DFD | Firestore 位置 | 誰可以讀 |
|---|---|---|
| D1 使用者帳號與檔案 | `users/{uid}` 公開檔案（隱藏的欄位不會寫入） | 所有已驗證的政大使用者 |
| | `users/{uid}/private/info` 信箱、平台通知 | 本人、管理者 |
| | `users/{uid}/shared/info` 聯絡方式、完整檔案 | 本人、**配對成功且未封鎖的語伴**、管理者 |
| | `blocks/{封鎖者_被封鎖者}` | 雙方、管理者 |
| D2 學伴邀請 | `invitations/{id}`、`pairs/{uidA_uidB}`（語伴關係） | 邀請雙方、管理者 |
| | `pairs/{uidA_uidB}/messages/{id}`（語伴聊天訊息） | **只有語伴雙方** |
| D3 交流安排 | `meetings/{id}` | 交流雙方、管理者 |
| D4 檢舉紀錄 | `reports/{id}` | 管理者（檢舉人只能看自己送出的） |

這些權限寫在 `firestore.rules`，由 Firebase 伺服器強制執行。就算有人改了前端程式，也拿不到不該看的資料。

## 部署步驟（第一次約 15 分鐘）

### 1. 建立 Firebase 專案
1. 到 <https://console.firebase.google.com> →「新增專案」（名稱例如 `nc2meetu`），Google Analytics 可以關掉。
2. 左側「建構」→ **Authentication** →「開始使用」→ 登入方式啟用兩種：
   - **Google**（「使用政大 Google 帳號登入」按鈕；系統只接受政大帳號 @g.nccu.edu.tw，且不需要另外寄驗證信）
   - **電子郵件/密碼**（用學校信箱註冊，需完成信箱驗證）
3. 左側「建構」→ **Firestore Database** →「建立資料庫」→ 位置選 `asia-east1（台灣）`→ 選「正式版模式」。
4. Firestore →「規則」分頁 → 把本專案 `firestore.rules` 的內容整份貼上 →「發布」。

### 2. 把設定貼進程式
1. 專案總覽旁的齒輪 →「專案設定」→ 下方「你的應用程式」→ 點 `</>`（網頁）新增應用程式。
2. 複製畫面上的 `firebaseConfig`，貼到 `js/firebase-config.js` 取代 `REPLACE_ME`。
   （這些值本來就會出現在前端，可以公開；保護資料的是安全規則）

### 3. 放上網站（擇一）
- **GitHub Pages**：repo 的 Settings → Pages → Source 選 `main` 分支、根目錄 → 儲存。網址會是 `https://帳號.github.io/NC2meetU/`。
- **Firebase Hosting**：`npm i -g firebase-tools` → `firebase login` → `firebase use --add` 選專案 → `firebase deploy`。

> ⚠️ 使用 GitHub Pages 時，要到 Firebase → Authentication →「設定」→「已授權網域」新增 `帳號.github.io`，否則無法登入。

### 4. 設定管理者
1. 先用自己的政大信箱註冊並完成驗證。
2. Firestore →「資料」→ `users` → 找到自己的文件（ID 即 Authentication 頁面的 UID）→ 把 `role` 從 `user` 改成 `admin`。
3. 重新登入就會看到管理者後台。

### 5.（選用）建立示範資料，方便 Demo
建立 12 位示範使用者、已配對的語伴、交流安排和檢舉紀錄（與原型相同的情境）：
1. 專案設定 →「服務帳戶」→「產生新的私密金鑰」，存成專案根目錄的 `service-account.json`（**不要上傳到 GitHub**，已列入 `.gitignore`）。
2. 安裝 [Node.js](https://nodejs.org)，在專案資料夾執行：
   ```bash
   npm install
   npm run seed          # 建立示範資料
   npm run seed:reset    # 刪除後重建（Demo 前重置用）
   ```
3. 把 `js/firebase-config.js` 的 `SHOW_DEMO_ACCOUNTS` 改成 `true`，登入頁就會出現示範帳號按鈕。

| 角色 | 信箱 | 密碼 |
|---|---|---|
| 外語學習者（中文母語，學日文、英文） | 111356001@nccu.edu.tw | demo123 |
| 母語交流者（日文母語，學中文） | 113ex001@nccu.edu.tw | demo123 |
| 母語交流者（英文母語，學中文） | 113ex003@nccu.edu.tw | demo123 |
| 平台管理者 | admin@nccu.edu.tw | admin123 |

> 示範帳號是假的政大信箱，只用來展示。正式開放同學使用前，請執行 `npm run seed:reset -- --delete-only` 刪除。

## 建議的 Demo 情境（可以兩台電腦或兩個瀏覽器同時操作）

1. **同學 A** 用自己的政大信箱註冊 → 收驗證信 → 驗證後填寫語言檔案。
2. A 到 **搜尋學伴** → 看到契合度與符合條件 → 送出邀請給 **同學 B**（或示範帳號）。
3. B 的畫面 **即時** 出現待回覆邀請 → 接受 → 雙方立刻看得到彼此的聯絡方式。
4. A 到 **交流安排** 提出共同時段 → B 確認 → 雙方首頁出現「即將進行的交流」。
5. A 檢舉並封鎖某個帳號 → **管理者** 登入處理檢舉並停權 → 被停權的帳號立即被登出。

## 媒合分數計算方式

| 條件 | 語言交換模式 | 共同學習模式 |
|---|---|---|
| 語言互補 | 對方母語是我想學的語言 +40；對方在學我的母語 +25 | 對方也在學同一語言 +40；程度相差 ≤ 1 級 +20；母語相同 +5 |
| 共同學習目標 | 每項 +5（最多 15） | 同左 |
| 交流方式有交集 | +10 | 同左 |
| 共同可交流時段（一小時一格） | 每小時 +3（最多 10） | 同左 |

總分上限 100。

## 檔案結構

```
├── index.html               入口頁
├── css/style.css            樣式（含手機版 RWD）
├── js/
│   ├── firebase-config.js   Firebase 專案設定（部署前要填）
│   ├── data.js              常數（語言、程度、目標、時段）與日期工具
│   ├── backend.js           資料層：Firebase 登入、即時監聽、所有寫入動作
│   └── app.js               畫面：路由、媒合邏輯、各頁面與事件處理
├── firestore.rules          資料庫安全規則（權限都在這裡）
├── firebase.json            Firebase Hosting / 模擬器設定
├── scripts/
│   ├── demo-data.mjs        示範資料內容
│   └── seed.mjs             把示範資料寫入 Firebase
└── test/
    ├── e2e.mjs              自動化測試：多個分頁模擬多位使用者
    └── fake-firebase/       測試用的假 Firebase（不需連網）
```

## 自動化測試

```bash
npm install
npx playwright install chromium
npm test
```

測試會開好幾個分頁，模擬「註冊與驗證 → 搜尋 → 邀請 → 對方即時看到並接受 → 安排時間 → 檢舉封鎖 → 管理者停權」的完整流程，共 25 個檢查項目。測試使用 `test/fake-firebase` 的假資料庫，不會動到真正的 Firebase。

安全規則需要在 Firebase 主控台 → Firestore →「規則」→「規則測試工具」驗證，或用 Firebase 模擬器（`firebase emulators:start`）測試。

## 不在範疇內（Out of Scope）

AI 評估語言能力、即時翻譯或發音評分、視訊會議、校務系統整合、付費機制。
