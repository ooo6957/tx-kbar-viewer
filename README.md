# TX SQLite K-Bar Viewer

這是一個 Web 版台指期 K 棒看盤工具，介面包含「上一日 / 下一日」按鈕。

## 本機執行

```powershell
pip install -r requirements.txt
python app.py
```

打開：

```text
http://127.0.0.1:8000
```

## 放資料庫

預設讀取：

```text
data/mtx_day_1m.db
```

或用環境變數指定：

```powershell
$env:DB_PATH="C:\Users\r2047\Desktop\永豐程式\shioaji_test\mtx_day_1m.db"
python app.py
```

## Render

請用 Web Service，不是 Static Site。

Build Command:

```bash
pip install -r requirements.txt
```

Start Command:

```bash
uvicorn app:app --host 0.0.0.0 --port $PORT
```


## 描圖與練習紀錄

- 左側「描圖」開啟畫筆，直接在 K 線圖上用滑鼠或觸控拖曳。支援筆色、粗細、整筆橡皮擦、復原、重做及清除。
- 關閉描圖後恢復圖表拖曳與縮放；筆畫仍顯示並隨圖表座標變換。不同商品、日期、盤別、週期的暫存筆畫彼此獨立（重新整理前請儲存）。
- 右上「紀錄並匯出」會儲存練習（包含商品、盤別、交易日、週期及可編輯筆畫），同時下載透明背景 PNG，沒有 K 線、均線、格線或文字。PNG 只包含儲存當下可見的描圖區域。
- 「練習紀錄」可重新開啟繪圖、下載已儲存的 PNG 或刪除紀錄。
- 紀錄保存在當前瀏覽器的 IndexedDB，不會傳到伺服器；清除網站資料、改用其他瀏覽器或網址可能無法讀取原紀錄。重要圖形請另存 PNG。
- 不變更行情資料庫或 Render 設定。
