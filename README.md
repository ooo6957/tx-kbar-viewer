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
