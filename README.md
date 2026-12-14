# TradingView_Lite

可發布至 GitHub Pages 的台股 K 線網站。使用 Lightweight Charts 與證交所資料，不依賴 TradingView 帳號、行情服務或資料庫。

## 本機測試

用 VS Code 開啟此資料夾，播放根目錄 `main.py`，瀏覽器會開啟 `http://127.0.0.1:8765/`。只需 Python 標準函式庫，不需要 pip 安裝。停止時按 Ctrl+C。

```powershell
python main.py
```

## 功能

- 預設最近一季，可選半年／一年；日、週、月 K，向左拖曳補歷史資料。
- 最多 20 檔自選與目前商品，每五秒一批報價；價格時間與快照時間分開顯示。
- 自選區查詢商品、盤別小標記，盤中上漲閃紅、下跌閃綠。
- 平行通道、趨勢線、水平線、矩形；X 對齊 K 棒、Y 自由。
- 拖線整體平移、拖圓點調整、Ctrl+C/V 複製貼上，線條向右延伸。
- 按商品保存繪圖，自選與繪圖可匯入／匯出 JSON。
- 可選擇由 Worker 存取 GitHub JSON，共用自選與繪圖，SHA 檢查避免靜默覆蓋。

## 發布

此目錄可作為獨立 GitHub 儲存庫的根目錄。開發版另保留在相鄰的 `Python_code/TradingView_Lite`，不需把整個開發目錄上傳。

1. 在 GitHub 建立公開的 `TradingView_Lite` 儲存庫，將本目錄連接至該儲存庫並推送 `main` 分支。
2. Settings → Pages → Source 選擇 GitHub Actions，執行 `Publish static chart to GitHub Pages`。
3. Workflow 僅發布 `web/`。`src/`、`worker/`、測試與文件不會成為 Pages 網站檔案。
4. 五秒報價與跨裝置繪圖同步須另部署 `worker/`，設定公開 API 網址；GitHub Token 與同步密碼只放 Worker Secrets。

完整步驟見 [部署說明](docs/deploy.md)。目前沒有建立 GitHub 遠端或部署 Worker／Pages，`web/config.js` 中兩個服務網址仍為空白。本機會自動使用 Python 報價轉接。

## 發行範圍

本目錄不含舊 Chrome/WebView 原型、擴充套件、虛擬環境、測試瀏覽器資料、行情檔案或憑證。只有 `src/site_server.py` 與精簡的網站啟動入口；本機測試同樣支援 VS Code 播放鍵。

未提供上櫃／期貨專用資料、還原股價、除權息事件標記或指標編輯器。跨裝置同步須先設定服務；未同步的內容仍只在本機瀏覽器。

開源授權與參考來源見 [第三方說明](docs/third-party.md)，圖表授權檔與來源標示隨 `web/vendor/` 發布。
