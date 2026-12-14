# GitHub Pages 前端＋無資料庫報價轉接

目前已完成本機真實資料流程與部署檔案，**尚未部署遠端 Worker／GitHub Pages**。先用 VS Code 播放根目錄 `main.py` 測試。

## 1. 儲存庫與靜態網站

此發行版已位於 `Python_code` 外層的獨立 `TradingView_Lite` 目錄。以本目錄作為獨立 GitHub 儲存庫根目錄，不發布整個 `Python_code`。開發版仍保留在 `Python_code/TradingView_Lite`。

- 保留 `.github/workflows/pages.yml`、`web/`、`worker/` 及專案文件。
- 遵守 `.gitignore`，不提交 `.venv/`、`data/`、`.env`、`.dev.vars`、測試 profile 或執行產物。
- Workflow 只把 `web/` 上傳為網站，不需要 npm build，也不會執行爬蟲排程。
- 範例 workflow 使用 `main` 分支；若儲存庫預設分支名稱不同，修改相應設定。
- 設定 GitHub 儲存庫 Settings → Pages，將來源設為 GitHub Actions。

官方說明：[GitHub Pages 自訂 workflow](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)。

## 2. 報價轉接服務

Cloudflare Worker 入口為 `worker/index.mjs`，另匯入 `settings.mjs` 與 `web/` 中的共用驗證模組。不需要資料庫、排程、Python 或秘密行情 Token；啟用繪圖同步則需要 GitHub 寫入 Token 與同步密碼。

建議透過 Wrangler 從 `worker/` 部署，讓它一併打包相對匯入的模組。環境變數加入：

```text
ALLOWED_ORIGIN = https://YOUR-GITHUB-USER.github.io
```

這裡是網站 **origin**，不含儲存庫子路徑，也不含結尾 `/`。例如網站是 `https://alice.github.io/TradingView_Lite/`，就填 `https://alice.github.io`。若使用自己的網域，改填該 origin。

也可使用 Wrangler，設定已附在 `worker/wrangler.toml`。先將 origin 換成自己的值，再依 Cloudflare 官方方式登入及部署。此電腦未配置 Node／Wrangler 或 Cloudflare 帳號，未代為登入或建立遠端服務。

若已安裝 Node/npm，官方建議在 Worker 專案內安裝 Wrangler 後執行：

```powershell
cd worker
npm install --save-dev wrangler
npx wrangler login
npx wrangler deploy
```

不要僅貼上 `index.mjs` 單檔；目前版本含共用模組匯入。

官方說明：[Wrangler](https://developers.cloudflare.com/workers/wrangler/install-and-update/)、[Workers 額度](https://developers.cloudflare.com/workers/platform/limits/)。截至本次查證 Free 方案為每日 100,000 次請求；依帳號方案及現行規則為準。以一個持續可見的頁面五秒查一次計算，一小時約 720 次，正常交易時段約 3,240 次，未計其他訪客。

## 3. 串接靜態前端

部署後取得 Worker 網址，修改 `web/config.js`：

```javascript
window.TRADINGVIEW_LITE_CONFIG = {
  quoteEndpoint: 'https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/quotes'
};
```

這是公開 API 網址，不是秘密 Token；不需要把 GitHub／Cloudflare 帳密或 API Token 寫進前端。

將修改送至 GitHub 後執行 Pages workflow。歷史日資料直接讀取證交所，盤中報價只讀上述 Worker。網站發布完成後才驗證跨來源與五秒刷新，不能以本機成功代替雲端驗收。

## 4. 上線驗收

1. 開啟 Worker `/health`，確認回應 `database: false`。這只能證明 Worker 運作，不代表來源可用。
2. 從實際 GitHub Pages 網站開啟開發者工具 Network，確認 `/quotes?symbols=...` 回應 200，且 `Access-Control-Allow-Origin` 是實際網站 origin。
3. 確認最多 20 檔自選及目前商品在同一個批次，正常每五秒一個請求；切股／補歷史資料不重複開另一個報價迴圈。
4. 核對來源快照時間、最近成交時間及今天 K 棒。市場沒有新成交時，價格不一定每五秒改變。
5. 確認切換股票不殘留前一股票的歷史；往左拖曳會補載，手機不水平溢出。
6. 匯出 JSON，確認包含自選、繪圖與設定，沒有行情、密碼或 Token。測試平行通道三點繪製、拖點、切股、縮放及日週月切換。

若來源不接受雲端節點，前端會顯示報價失敗並保留最後有效值；需再確認來源回應，不會改回不安全的瀏覽器設定或顯示模擬價格。

## 執行與保存方式

- 訪客的瀏覽器計時器發出請求，Worker 收到請求才取資料，不是每天常駐的爬蟲。
- 前端非同步取得歷史資料與報價，互不阻塞。
- 前端隱藏／離開後停止發送新報價請求；不能以公開網頁作為嚴格的全站資源配額系統。
- 轉接僅允許固定證交所網址、有效股票代碼與最多 21 檔，不能指定任意 upstream，不是開放型代理。
- Origin 限制是跨來源政策，不是登入驗證；本次使用者已接受網站公開。
- 相同批次有約 4.5 秒記憶體快取；重啟會消失，不寫入資料庫、檔案、KV、R2 或 D1。
- 本機設定保存在各訪客自己的瀏覽器；啟用以下共用 JSON 後，自選與繪圖會共用，目前商品與週期仍各自獨立。

## 5. 啟用 GitHub JSON 自選與繪圖同步

設定 Worker 一般變數：

```text
GITHUB_REPOSITORY = YOUR-GITHUB-USER/TradingView_Lite
GITHUB_BRANCH = main
SETTINGS_PATH = state/settings.json
```

`SETTINGS_PATH` 是儲存庫內固定 JSON 路徑，不放行情。預設可自動建立此檔，儲存庫與分支需先存在。Worker 每次寫入會建立一個 Git commit；連續編輯合併為停手約三秒後一次，沒有每五秒寫檔。Workflow 僅監看 `web/` 等路徑，修改 `state/settings.json` 不需重新發布 Pages。

用 GitHub fine-grained token 限定此儲存庫，授予 Contents read/write。將 Token 與自行設定的長同步密碼存入 Worker **Secrets**，不要寫在 `config.js`、`wrangler.toml` 或儲存庫：

```powershell
npx wrangler secret put GITHUB_TOKEN
npx wrangler secret put SYNC_KEY
npx wrangler deploy
```

GitHub API 依檔案 SHA 更新，舊版本寫入會拒絕，避免跨裝置直接覆蓋。[GitHub Contents API](https://docs.github.com/en/rest/repos/contents?apiVersion=2022-11-28) 說明檔案讀寫、所需權限及 SHA 參數。

前端 `config.js` 可明確設定：

```javascript
window.TRADINGVIEW_LITE_CONFIG = {
  quoteEndpoint: 'https://YOUR-WORKER.workers.dev/quotes',
  settingsEndpoint: 'https://YOUR-WORKER.workers.dev/settings'
};
```

設定 `quoteEndpoint` 時也會自動推導同網域 `/settings`。本機只測繪圖則可保持兩者空白；若要在 VS Code 本機測雲端同步，須設定 `settingsEndpoint`，並將實際本機 origin（例如 `http://127.0.0.1:8765`）加進 Worker 的逗號分隔 `ALLOWED_ORIGIN`。

開啟網頁會先讀取共用自選與繪圖；按「設定同步密碼」啟用本次頁面的寫入。其他裝置不需要寫入密碼也能讀共用 JSON，使用中每 30 秒檢查新版。讀取內容公開符合目前網站範圍；Origin 限制不等於登入。密碼僅存本次頁面記憶體，重新整理後需再輸入；GitHub token 始終留在 Worker。

跨裝置同時編輯會顯示版本衝突並保留本機。先匯出 JSON 備份，再選「載入雲端」捨棄本機未同步變更，或「儲存到雲端」確認以本機版本取代；取代期間若又有人改動，SHA 檢查仍會拒絕。

部署後須實測兩個獨立瀏覽器：A 畫通道並顯示已儲存，B 重新開啟或按載入雲端看到相同繪圖；再測兩邊同時修改的衝突。**目前僅通過本機測試服務及 GitHub API 模擬驗證，尚未部署／呼叫真實 GitHub 寫入。**
