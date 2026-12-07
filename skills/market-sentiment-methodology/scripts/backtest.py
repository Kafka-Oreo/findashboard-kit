#!/usr/bin/env python3
"""
阈值回测
==================================================================
验证两件事：
1. 温度六档的划分是否合理（各档出现频率、档位与次日收益的关系）
2. 按建议仓位操作，相对满仓是否更稳

用法：
    python3 scripts/backtest.py collect              # 采集涨跌停历史（可断点续传）
    python3 scripts/backtest.py run                  # 用缓存 + 指数数据回测
    python3 scripts/backtest.py run --text           # 可读摘要

数据来源：
    data/index-daily.csv   指数日线（date,close,turnover）—— 来自 Wind
    data/limit-cache.json  每日涨跌停结构 —— collect 子命令用 akshare 采集

已知约束：
    **历史涨跌家数无法获取**。akshare 的 stock_market_activity_legu 只有当日数据，
    Wind EDB 也没有该指标。因此回测中广度因子缺失，温度按剩余五个因子归一，
    置信度上限 75%。回测结论对广度因子不成立。
"""

from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import time
from typing import Any

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

import score  # noqa: E402

DATA_DIR = os.path.join(ROOT, "data")
CACHE_PATH = os.path.join(DATA_DIR, "limit-cache.json")
INDEX_PATH = os.path.join(DATA_DIR, "index-daily.csv")
RESULT_PATH = os.path.join(DATA_DIR, "backtest-result.json")

THROTTLE_SECONDS = 2.5
MAX_DAYS = 200


# ------------------------------------------------------------------
# 采集
# ------------------------------------------------------------------

def load_cache() -> dict[str, dict]:
    if not os.path.exists(CACHE_PATH):
        return {}
    try:
        with open(CACHE_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    except (OSError, json.JSONDecodeError):
        return {}


def save_cache(cache: dict[str, dict]) -> None:
    os.makedirs(DATA_DIR, exist_ok=True)
    with open(CACHE_PATH, "w", encoding="utf-8") as f:
        json.dump(cache, f, ensure_ascii=False, indent=1, sort_keys=True)


def is_rate_limited(exc: Exception) -> bool:
    text = f"{type(exc).__name__}: {exc}"
    return "RateLimit" in text or "限流" in text or "断开了连接" in text


def is_too_old(exc: Exception) -> bool:
    """akshare 的涨跌停池只保留最近 30 个交易日，超期会在本地抛 ValueError。"""
    return "最近 30 个交易日" in str(exc) or "只能获取最近" in str(exc)


def collect_one(ak: Any, date: str) -> dict:
    """取单日涨跌停结构。三个池子各自独立，失败则该字段为 None。"""
    result: dict[str, Any] = {
        "limitUp": None,
        "limitDown": None,
        "brokenLimit": None,
        "maxBoard": None,
        "boardDistribution": None,
        "sectorLimitUp": None,
    }

    rows_df = ak.stock_zt_pool_em(date=date)
    rows = rows_df.to_dict("records") if rows_df is not None else []
    if rows:
        dist: dict[str, int] = {}
        by_sector: dict[str, int] = {}
        max_board = 0
        for row in rows:
            board = int(row.get("连板数") or 1)
            max_board = max(max_board, board)
            key = str(board) if board < 6 else "6+"
            dist[key] = dist.get(key, 0) + 1
            sector = row.get("所属行业")
            if sector:
                by_sector[str(sector)] = by_sector.get(str(sector), 0) + 1
        result["limitUp"] = len(rows)
        result["maxBoard"] = max_board
        result["boardDistribution"] = dist
        result["sectorLimitUp"] = by_sector

    time.sleep(THROTTLE_SECONDS)
    dt_df = ak.stock_zt_pool_dtgc_em(date=date)
    dt_rows = dt_df.to_dict("records") if dt_df is not None else []
    # 空结果一律记 None（缺失），不能记 0 —— 0 会被当成"当日无跌停"参与打分
    result["limitDown"] = len(dt_rows) if dt_rows else None

    time.sleep(THROTTLE_SECONDS)
    zb_df = ak.stock_zt_pool_zbgc_em(date=date)
    zb_rows = zb_df.to_dict("records") if zb_df is not None else []
    result["brokenLimit"] = len(zb_rows) if zb_rows else None

    return result


def cmd_collect(args: argparse.Namespace) -> int:
    try:
        import akshare as ak
    except ImportError:
        print("错误：未安装 akshare（pip install akshare）", file=sys.stderr)
        return 3

    with open(INDEX_PATH, "r", encoding="utf-8-sig") as f:
        dates = [row["date"] for row in csv.DictReader(f)]

    if args.limit:
        dates = dates[-args.limit:]

    cache = load_cache()
    todo = [d for d in dates if d.replace("-", "") not in cache]
    print(f"指数日线 {len(dates)} 天，已缓存 {len(cache)} 天，待采集 {len(todo)} 天")
    if not todo:
        print("无需采集。")
        return 0

    print(f"限流保护：每次调用间隔 {THROTTLE_SECONDS}s，遇到限流立即停止并保存进度。")
    print("注意：akshare 涨跌停池只保留最近 30 个交易日，超期日期会被跳过。\n")

    done = 0
    skipped = 0
    for date in todo:
        key = date.replace("-", "")
        try:
            cache[key] = collect_one(ak, key)
        except Exception as exc:  # noqa: BLE001
            if is_too_old(exc):
                skipped += 1
                continue
            save_cache(cache)
            if is_rate_limited(exc):
                print(f"\n{date} 触发限流，已保存进度（{len(cache)} 天）。", file=sys.stderr)
                print("等待 5-40 分钟后重新运行 collect 续传。", file=sys.stderr)
                print("期间不要重复调用东方财富接口，否则会延长限流。", file=sys.stderr)
                return 4
            print(f"\n{date} 采集失败：{type(exc).__name__}: {exc}", file=sys.stderr)
            print("已保存进度，可稍后续传。", file=sys.stderr)
            return 5
        done += 1
        if done % 5 == 0 or done == len(todo) - skipped:
            save_cache(cache)
            print(f"  进度 {done} 天（最新 {date}）")
        time.sleep(THROTTLE_SECONDS)

    save_cache(cache)
    print(f"\n采集完成：新增 {done} 天，缓存共 {len(cache)} 天，跳过超期 {skipped} 天。")
    if skipped:
        print("超期日期需要其他数据源（同花顺 / Choice / 聚源导出），或每天跑一次 collect 逐日累积。")
    return 0


# ------------------------------------------------------------------
# 回测
# ------------------------------------------------------------------

def load_index() -> list[dict]:
    with open(INDEX_PATH, "r", encoding="utf-8-sig") as f:
        rows = list(csv.DictReader(f))
    out = []
    for row in rows:
        out.append({
            "date": row["date"],
            "close": float(row["close"]),
            # 元 → 亿元
            "turnover": round(float(row["turnover"]) / 1e8, 1),
        })
    return out


def build_snapshots(cache: dict[str, dict], index: list[dict]) -> list[tuple[str, dict, float | None]]:
    """按日期构造 snapshot。返回 (日期, snapshot, 次日收益率%)。"""
    by_date = {row["date"]: row for row in index}
    dates = sorted(by_date)

    limit_up_series: list[float] = []
    turnover_series: list[float] = []
    temps: list[float] = []
    prev_dist: dict[str, int] | None = None
    out: list[tuple[str, dict, float | None]] = []

    for i, date in enumerate(dates):
        key = date.replace("-", "")
        day = cache.get(key)
        idx = by_date[date]

        next_ret = None
        if i + 1 < len(dates):
            nxt = by_date[dates[i + 1]]
            next_ret = (nxt["close"] - idx["close"]) / idx["close"] * 100

        turnover = idx["turnover"]
        turnover_series.append(turnover)
        if day and day.get("limitUp") is not None:
            limit_up_series.append(day["limitUp"])

        turnover_ma20 = (
            round(sum(turnover_series[-20:]) / len(turnover_series[-20:]), 1)
            if len(turnover_series) >= 5 else None
        )
        limit_up_ma20 = (
            round(sum(limit_up_series[-20:]) / len(limit_up_series[-20:]), 1)
            if len(limit_up_series) >= 5 else None
        )

        promotion = None
        if day and prev_dist and day.get("boardDistribution"):
            prev_two = sum(v for k, v in prev_dist.items() if k == "2")
            now_three = sum(v for k, v in day["boardDistribution"].items() if k == "3")
            if prev_two > 0:
                promotion = round(now_three / prev_two, 3)

        snap = {
            "meta": {
                "date": date,
                "source": "backtest",
                "prevTemp": temps[-1] if temps else None,
                "missing": ["breadth（历史涨跌家数无数据源）"],
            },
            "breadth": {},
            "limits": {
                "limitUp": (day or {}).get("limitUp"),
                "limitDown": (day or {}).get("limitDown"),
                "brokenLimit": (day or {}).get("brokenLimit"),
                "bigDropCount": None,
                "maxBoard": (day or {}).get("maxBoard"),
                "boardDistribution": (day or {}).get("boardDistribution"),
                "promotion2to3": promotion,
            },
            "volume": {"turnover": turnover, "turnoverMa20": turnover_ma20},
            "funds": {},
            "indices": [{"name": "上证指数", "close": idx["close"]}],
            "sectors": [],
            "ladder": [],
            "history": {
                "temps": list(temps),
                "limitUpMa20": limit_up_ma20,
                "turnoverMa20": turnover_ma20,
            },
        }
        out.append((date, snap, next_ret))

        report = score.build_report(snap)
        if report["temperature"]["score"] is not None:
            temps.append(report["temperature"]["score"])
        if day and day.get("boardDistribution"):
            prev_dist = day["boardDistribution"]

    return out


def pearson(xs: list[float], ys: list[float]) -> float | None:
    n = len(xs)
    if n < 3:
        return None
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    dx = sum((x - mx) ** 2 for x in xs)
    dy = sum((y - my) ** 2 for y in ys)
    if dx <= 0 or dy <= 0:
        return None
    return num / (dx ** 0.5 * dy ** 0.5)


def mean(values: list[float]) -> float | None:
    return sum(values) / len(values) if values else None


def run_backtest() -> dict:
    cache = load_cache()
    index = load_index()
    if not cache:
        raise SystemExit("错误：没有涨跌停缓存，先运行 collect")

    rows = build_snapshots(cache, index)

    records: list[dict] = []
    for date, snap, next_ret in rows:
        report = score.build_report(snap)
        temp = report["temperature"]
        records.append({
            "date": date,
            "temp": temp["score"],
            "level": temp["level"],
            "confidence": temp["confidence"],
            "v1": report["temperatureV1"]["score"],
            "phase": report["phase"]["value"] if report["phase"]["available"] else None,
            "position": report["verdict"]["position"],
            "nextReturn": next_ret,
        })

    usable = [r for r in records if r["temp"] is not None and r["nextReturn"] is not None]

    level_stats: dict[str, dict] = {}
    for r in usable:
        entry = level_stats.setdefault(r["level"], {"count": 0, "returns": []})
        entry["count"] += 1
        entry["returns"].append(r["nextReturn"])
    for level, entry in level_stats.items():
        rets = entry.pop("returns")
        entry["meanNextReturn"] = round(mean(rets), 3) if rets else None
        entry["winRate"] = round(sum(1 for x in rets if x > 0) / len(rets), 3) if rets else None

    phase_stats: dict[str, dict] = {}
    for r in usable:
        if not r["phase"]:
            continue
        entry = phase_stats.setdefault(r["phase"], {"count": 0, "returns": []})
        entry["count"] += 1
        entry["returns"].append(r["nextReturn"])
    for phase, entry in phase_stats.items():
        rets = entry.pop("returns")
        entry["meanNextReturn"] = round(mean(rets), 3) if rets else None
        entry["winRate"] = round(sum(1 for x in rets if x > 0) / len(rets), 3) if rets else None

    temps = [r["temp"] for r in usable]
    rets = [r["nextReturn"] for r in usable]
    v1s = [r["v1"] for r in usable if r["v1"] is not None]

    # 策略净值：按建议仓位（成/10）参与次日涨跌
    strategy = sum((r["position"] / 10) * r["nextReturn"] for r in usable if r["position"] is not None)
    buy_hold = sum(rets)

    return {
        "meta": {
            "days": len(records),
            "usableDays": len(usable),
            "dateRange": [records[0]["date"], records[-1]["date"]] if records else None,
            "cachedDays": len(cache),
            "constraints": [
                "历史涨跌家数无数据源，广度因子全程缺失，置信度上限 75%",
                "回测结论对广度因子不成立",
                "指数用上证指数，量能因子用沪市成交额（比值口径，量纲一致）",
                "未计入交易成本与滑点",
            ],
        },
        "levelStats": level_stats,
        "phaseStats": phase_stats,
        "correlation": {
            "tempVsNextReturn": round(pearson(temps, rets), 3) if pearson(temps, rets) is not None else None,
            "v1VsNextReturn": round(pearson(v1s, rets), 3) if len(v1s) == len(rets) and pearson(v1s, rets) is not None else None,
        },
        "strategy": {
            "positionWeightedReturn": round(strategy, 2),
            "buyAndHoldReturn": round(buy_hold, 2),
            "excess": round(strategy - buy_hold, 2),
        },
        "tempRange": {
            "min": min(temps) if temps else None,
            "max": max(temps) if temps else None,
            "mean": round(mean(temps), 2) if temps else None,
        },
        "records": records,
    }


def to_text(result: dict) -> str:
    meta = result["meta"]
    lines = ["=== 阈值回测结果 ==="]
    lines.append(f"区间 {meta['dateRange'][0]} ~ {meta['dateRange'][1]}，"
                 f"共 {meta['days']} 天，可用 {meta['usableDays']} 天")
    lines.append("")
    lines.append("--- 温度档位分布与次日收益 ---")
    order = ["过热", "活跃", "正常", "偏冷", "次冰", "深冰"]
    for level in order:
        s = result["levelStats"].get(level)
        if not s:
            lines.append(f"  {level:<4} 未出现")
            continue
        lines.append(f"  {level:<4} {s['count']:>3} 天  次日均值 {s['meanNextReturn']:+.3f}%  "
                     f"胜率 {s['winRate']:.0%}")
    lines.append("")
    lines.append("--- 相位与次日收益 ---")
    for phase, s in result["phaseStats"].items():
        lines.append(f"  {phase:<4} {s['count']:>3} 天  次日均值 {s['meanNextReturn']:+.3f}%  "
                     f"胜率 {s['winRate']:.0%}")
    lines.append("")
    lines.append("--- 相关性 ---")
    corr = result["correlation"]
    lines.append(f"  温度 v2 vs 次日收益: {corr['tempVsNextReturn']}")
    lines.append(f"  温度 v1 vs 次日收益: {corr['v1VsNextReturn']}")
    lines.append("")
    lines.append("--- 仓位策略 ---")
    st = result["strategy"]
    lines.append(f"  按建议仓位累计: {st['positionWeightedReturn']:+.2f}%")
    lines.append(f"  满仓持有累计:   {st['buyAndHoldReturn']:+.2f}%")
    lines.append(f"  差额:           {st['excess']:+.2f}%")
    lines.append("")
    lines.append("--- 温度分布 ---")
    tr = result["tempRange"]
    lines.append(f"  最低 {tr['min']}° / 最高 {tr['max']}° / 均值 {tr['mean']}°")
    lines.append("")
    lines.append("--- 约束（必读）---")
    for c in meta["constraints"]:
        lines.append(f"  ! {c}")
    return "\n".join(lines)


def cmd_run(args: argparse.Namespace) -> int:
    result = run_backtest()
    with open(RESULT_PATH, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
    if args.text:
        print(to_text(result))
    else:
        print(json.dumps({k: v for k, v in result.items() if k != "records"},
                         ensure_ascii=False, indent=2))
    print(f"\n完整结果（含逐日记录）已写入 {RESULT_PATH}")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="阈值回测")
    sub = parser.add_subparsers(dest="command", required=True)

    p_collect = sub.add_parser("collect", help="采集涨跌停历史（可续传）")
    p_collect.add_argument("--limit", type=int, help="只采最近 N 个交易日")

    p_run = sub.add_parser("run", help="执行回测")
    p_run.add_argument("--text", action="store_true", help="可读摘要")

    args = parser.parse_args()
    if args.command == "collect":
        return cmd_collect(args)
    return cmd_run(args)


if __name__ == "__main__":
    sys.exit(main())
