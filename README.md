# 台灣天氣穿搭建議

使用中央氣象署的鄉鎮預報，依氣溫、風速、舒適度及天氣描述估算穿搭體感。這是應用程式自己的估算，和氣象署公布的體感溫度可能不同。

- 主頁 `/` 可搜尋地點、使用定位、切換今天至後天，並調整早晚怕冷程度。
- 精簡頁 `/mini` 沿用同一瀏覽器儲存的座標和偏好。兩個頁面都支援網址參數 `?lat=25.033&lon=121.5654`。
- 離線時能開啟已快取的介面與地名清單。查詢預報需要網路。

## 本機開發

建議使用 Node.js 24。執行下列檢查無須 API 金鑰。

```sh
npm ci
npm test
npm run build
```

測試使用模擬資料。建置會先執行 TypeScript 檢查，再從 `src/client` 產生 `public/app.js` 和 `public/mini.js`。修改前端時請一併更新 `public/sw.js` 的快取版本。

要連線查詢，請在專案根目錄建立已被 Git 忽略的 `.dev.vars`，填入 `CWA_AUTH=你的氣象署授權碼`，然後執行 `npx wrangler dev`。正式環境使用 Cloudflare Worker 的同名 Secret。請勿將授權碼寫進前端或提交至 Git。

## API

`GET /api/outfit?lat=25.033&lon=121.5654&mb=1&eb=0`

時間採 Asia/Taipei，可用 `date=YYYY-MM-DD` 指定日期。預設查詢 07:00、12:00、18:00。早晚偏移 `mb` 和 `eb` 各支援 -3 到 3°C，正值會降低穿搭判斷所用的體感溫度。預設降雨提醒門檻為 30%。

`periods` 中的 `feels_like_c`、`wind_ms` 和 `rain_probability_pct` 缺值時為 `null`。超出預報涵蓋範圍的時段不會借用其他時段的降雨資料。一般查詢快取 30 分鐘，`debug=1` 會略過快取並附上各時段的計算依據。
