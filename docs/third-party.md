# 開源依賴與參考

## 圖表

使用 TradingView Lightweight Charts 5.2.1，Apache-2.0。固定版本檔案從 npm 套件取得並核對套件公布的 SHA-512 integrity。授權、NOTICE 與來源資訊保存於 `web/vendor/`。圖表與頁尾保留來源標示；沒有使用 TradingView 行情、帳號、Pine 或繪圖同步服務。

## 行情處理參考

[mlouielu/twstock](https://github.com/mlouielu/twstock) 的 realtime.py／stock.py 用來核對 MIS 批次代碼組合及 STOCK_DAY 日資料欄位。本專案未複製其原始碼，也不需要安裝 twstock。自行以 HTTPS 與標準 HTTP 介面連線，並處理實測回應中頂層 z 缺值但 trade.z 有最近成交價的情形。

參考檔案：

- https://raw.githubusercontent.com/mlouielu/twstock/master/twstock/realtime.py
- https://raw.githubusercontent.com/mlouielu/twstock/master/twstock/stock.py

該專案 README 提醒來源可能有請求限制，這是專案經驗描述，不當成證交所正式 SLA。本專案將自選與目前商品合併，正常每頁每五秒僅一個批次請求；歷史日資料逐月載入並保守間隔。

使用者另提供 https://ithelp.ithome.com.tw/articles/10258478 ，網站讀取回傳 HTTP 403；後續已讀取使用者提供的 `C#.txt` 文章內容。該範例為前端呼叫自己的 C# MVC Controller，再由 WebClient 向證交所取得 JSON／CSV，符合目前前後端分工。未複製文章程式碼；也未採用文章所提以委買／委賣推估成交價的方式。
