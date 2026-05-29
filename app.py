
from __future__ import annotations

import os
import sqlite3
from pathlib import Path
from typing import Optional

import pandas as pd
from fastapi import FastAPI, Query
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles


BASE_DIR = Path(__file__).resolve().parent
DB_PATH = Path(os.getenv("DB_PATH", BASE_DIR / "data" / "mtx_day_1m.db"))

app = FastAPI(title="TX SQLite Kbar Viewer")
app.mount("/static", StaticFiles(directory=BASE_DIR / "static"), name="static")


def q(name: str) -> str:
    return '"' + name.replace('"', '""') + '"'


def conn() -> sqlite3.Connection:
    if not DB_PATH.exists():
        raise FileNotFoundError(f"找不到資料庫：{DB_PATH}")
    return sqlite3.connect(DB_PATH)


def tables(c: sqlite3.Connection) -> list[str]:
    return [r[0] for r in c.execute("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").fetchall()]


def cols(c: sqlite3.Connection, table: str) -> list[str]:
    return [r[1] for r in c.execute(f"PRAGMA table_info({q(table)})").fetchall()]


def pick_table(c: sqlite3.Connection) -> str:
    ts = tables(c)
    if "bars_1m" in ts:
        return "bars_1m"
    for t in ts:
        cs = {x.lower() for x in cols(c, t)}
        if {"open", "high", "low", "close"}.issubset(cs) and ({"bar_start", "ts", "datetime", "time"} & cs):
            return t
    raise RuntimeError(f"找不到K棒資料表，tables={ts}")


def schema() -> dict:
    with conn() as c:
        table = pick_table(c)
        real_cols = cols(c, table)
    lower = {x.lower(): x for x in real_cols}

    def get(*names: str) -> Optional[str]:
        for n in names:
            if n.lower() in lower:
                return lower[n.lower()]
        return None

    s = {
        "table": table,
        "time": get("bar_start", "datetime", "ts", "time"),
        "symbol": get("symbol", "code", "contract"),
        "session": get("session"),
        "date": get("session_date", "trade_date", "date"),
        "open": get("open", "o"),
        "high": get("high", "h"),
        "low": get("low", "l"),
        "close": get("close", "c"),
        "volume": get("volume", "vol", "v"),
    }
    missing = [k for k in ["time", "open", "high", "low", "close"] if not s[k]]
    if missing:
        raise RuntimeError(f"缺少欄位 {missing}, columns={real_cols}")
    return s


@app.get("/")
def index():
    return FileResponse(BASE_DIR / "static" / "index.html")


@app.get("/api/info")
def api_info():
    try:
        s = schema()
        with conn() as c:
            total = c.execute(f"SELECT COUNT(*) FROM {q(s['table'])}").fetchone()[0]
        return {"ok": True, "db": str(DB_PATH), "schema": s, "total_rows": total}
    except Exception as e:
        return JSONResponse({"ok": False, "error": repr(e)}, status_code=500)


@app.get("/api/symbols")
def api_symbols():
    try:
        s = schema()
        if not s["symbol"]:
            return [{"symbol": "DEFAULT", "label": "TX"}]
        with conn() as c:
            rows = c.execute(
                f"SELECT DISTINCT {q(s['symbol'])} FROM {q(s['table'])} "
                f"WHERE {q(s['symbol'])} IS NOT NULL ORDER BY {q(s['symbol'])}"
            ).fetchall()
        return [{"symbol": str(r[0]), "label": str(r[0])} for r in rows]
    except Exception as e:
        return JSONResponse({"error": repr(e)}, status_code=500)


@app.get("/api/dates")
def api_dates(symbol: str = Query("MTX"), session: str = Query("day")):
    try:
        s = schema()
        where, params = [], []
        if s["symbol"] and symbol != "DEFAULT":
            where.append(f"{q(s['symbol'])}=?")
            params.append(symbol)
        if s["session"] and session != "all":
            where.append(f"{q(s['session'])}=?")
            params.append(session)

        date_expr = q(s["date"]) if s["date"] else f"date({q(s['time'])})"
        where_sql = "WHERE " + " AND ".join(where) if where else ""

        sql = f"""
        SELECT {date_expr} AS d, COUNT(*) AS rows
        FROM {q(s['table'])}
        {where_sql}
        GROUP BY d
        ORDER BY d
        """
        with conn() as c:
            df = pd.read_sql(sql, c, params=params)

        if df.empty:
            return {"dates": [], "first": None, "latest": None, "count": 0}

        ds = df["d"].astype(str).tolist()
        return {"dates": ds, "first": ds[0], "latest": ds[-1], "count": len(ds)}
    except Exception as e:
        return JSONResponse({"error": repr(e)}, status_code=500)


def load_rows(symbol: str, session: str, date: str) -> pd.DataFrame:
    s = schema()
    select = [
        f"{q(s['time'])} AS dt",
        f"{q(s['open'])} AS open",
        f"{q(s['high'])} AS high",
        f"{q(s['low'])} AS low",
        f"{q(s['close'])} AS close",
        f"{q(s['volume'])} AS volume" if s["volume"] else "NULL AS volume",
    ]

    where, params = [], []
    if s["symbol"] and symbol != "DEFAULT":
        where.append(f"{q(s['symbol'])}=?")
        params.append(symbol)
    if s["session"] and session != "all":
        where.append(f"{q(s['session'])}=?")
        params.append(session)
    if s["date"]:
        where.append(f"{q(s['date'])}=?")
        params.append(date)
    else:
        where.append(f"date({q(s['time'])})=?")
        params.append(date)

    sql = f"""
    SELECT {", ".join(select)}
    FROM {q(s['table'])}
    WHERE {" AND ".join(where)}
    ORDER BY {q(s['time'])}
    """
    with conn() as c:
        df = pd.read_sql(sql, c, params=params)

    if df.empty:
        return df

    df["dt"] = pd.to_datetime(df["dt"])
    for col in ["open", "high", "low", "close", "volume"]:
        df[col] = pd.to_numeric(df[col], errors="coerce")
    return df.dropna(subset=["dt", "open", "high", "low", "close"]).sort_values("dt")


def resample(df: pd.DataFrame, resolution: str) -> pd.DataFrame:
    if df.empty or resolution == "1":
        return df.copy()
    rule = {"3": "3min", "5": "5min", "15": "15min", "30": "30min", "60": "60min"}.get(resolution, "1min")
    return (
        df.set_index("dt")
        .resample(rule, origin="start_day")
        .agg(open=("open", "first"), high=("high", "max"), low=("low", "min"), close=("close", "last"), volume=("volume", "sum"))
        .dropna(subset=["open", "high", "low", "close"])
        .reset_index()
    )


@app.get("/api/bars")
def api_bars(
    symbol: str = Query("MTX"),
    session: str = Query("day"),
    date: str = Query(...),
    resolution: str = Query("1"),
):
    try:
        df = resample(load_rows(symbol, session, date), resolution)

        bars, vol, table = [], [], []
        if df.empty:
            return {"bars": [], "volume": [], "table": [], "ma": {}, "daily": None}

        for _, r in df.iterrows():
            t = int(pd.Timestamp(r["dt"]).timestamp())
            o, h, l, c0 = map(float, [r["open"], r["high"], r["low"], r["close"]])
            v = 0 if pd.isna(r["volume"]) else float(r["volume"])
            bars.append({"time": t, "open": o, "high": h, "low": l, "close": c0})
            vol.append({"time": t, "value": v, "color": "rgba(38,166,154,.45)" if c0 >= o else "rgba(239,83,80,.45)"})
            table.append({"time": pd.Timestamp(r["dt"]).strftime("%Y-%m-%d %H:%M"), "open": o, "high": h, "low": l, "close": c0, "volume": v})

        ma = {}
        for n in [5, 20, 60]:
            roll = df["close"].rolling(n).mean()
            ma[f"MA{n}"] = [
                {"time": int(pd.Timestamp(t).timestamp()), "value": float(v)}
                for t, v in zip(df["dt"], roll)
                if pd.notna(v)
            ]

        first, last = df.iloc[0], df.iloc[-1]
        daily = {
            "open": float(first["open"]),
            "high": float(df["high"].max()),
            "low": float(df["low"].min()),
            "close": float(last["close"]),
            "change": float(last["close"] - first["open"]),
            "volume": float(df["volume"].fillna(0).sum()),
            "rows": int(len(df)),
        }

        return {"bars": bars, "volume": vol, "table": list(reversed(table)), "ma": ma, "daily": daily}

    except Exception as e:
        return JSONResponse({"error": repr(e)}, status_code=500)


if __name__ == "__main__":
    import uvicorn
    port = int(os.getenv("PORT", "8000"))
    uvicorn.run("app:app", host="0.0.0.0", port=port)
