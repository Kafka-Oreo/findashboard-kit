#!/usr/bin/env python3
"""
接口校准工具
==================================================================
akshare 的接口名和列名会随版本变化。首次使用（或升级 akshare 后）跑这个脚本，
它会告诉你：哪些候选接口存在、真实列名是什么、第一行长什么样。

    python3 scripts/calibrate.py                 # 只检查接口是否存在（不联网）
    python3 scripts/calibrate.py --fetch 20261204 # 联网取样，打印列名与样例行

拿到真实列名后，去 scripts/fetch_snapshot.py 的 fetch_* 函数里对齐字段映射。
"""

from __future__ import annotations

import argparse
import inspect
import sys
from typing import Any, Callable

# 字段 → 候选接口。顺序即优先级，第一个可用的就是当前应使用的接口。
CANDIDATES: dict[str, list[tuple[str, str]]] = {
    "breadth": [
        ("stock_market_activity_legu", "涨跌家数（当日）"),
    ],
    "spot": [
        ("stock_zh_a_spot_em", "全市场个股快照"),
    ],
    "limitUpPool": [
        ("stock_zt_pool_em", "涨停池"),
        ("stock_zt_pool_previous_em", "昨日涨停池（用于算晋级率）"),
    ],
    "limitDownPool": [
        ("stock_zt_pool_dtgc_em", "跌停池"),
    ],
    "brokenPool": [
        ("stock_zt_pool_zbgc_em", "炸板池"),
    ],
    "indexDaily": [
        ("index_zh_daily_em", "指数日线（东财）"),
        ("index_zh_hist_em", "指数历史行情（东财）"),
        ("index_zh_daily_tx", "指数日线（腾讯）"),
        ("index_zh_daily_sina", "指数日线（新浪）"),
    ],
    "sectorNames": [
        ("stock_board_industry_name_em", "行业板块涨跌幅"),
    ],
    "sectorFlow": [
        ("stock_fund_flow_sector_rank_em", "板块资金流排行（东财）"),
        ("stock_fund_flow_industry_ths", "行业资金流（同花顺）"),
        ("stock_fund_flow_sector_summary_em", "板块资金流汇总"),
    ],
    "marketFundFlow": [
        ("stock_fund_flow_market_em", "大盘资金流（东财）"),
    ],
}

# 参数歧义时的显式覆盖：接口名 → 参数
ARG_OVERRIDES: dict[str, dict[str, Any]] = {
    "stock_fund_flow_industry_ths": {"symbol": "即时"},
    "stock_fund_flow_sector_hist_em": {"symbol": "电源设备", "indicator": "今日"},
    "stock_sector_fund_flow_rank": {"indicator": "今日", "sector_type": "行业资金流"},
    "index_zh_hist_em": {"symbol": "000001", "period": "daily",
                         "start_date": "20261101", "end_date": "20261204"},
}


def build_kwargs(fn: Callable[..., Any], endpoint: str, date: str) -> dict[str, Any]:
    """按函数签名构造调用参数，避免猜错参数名。"""
    if endpoint in ARG_OVERRIDES:
        kwargs = dict(ARG_OVERRIDES[endpoint])
        if "end_date" in kwargs:
            kwargs["end_date"] = date
        return kwargs

    generic: dict[str, Any] = {
        "date": date,
        "symbol": "sh000001",
        "period": "daily",
        "start_date": "20261101",
        "end_date": date,
        "indicator": "今日",
        "sector_type": "行业资金流",
    }

    try:
        params = inspect.signature(fn).parameters
    except (TypeError, ValueError):
        return {}

    kwargs = {}
    for name, param in params.items():
        if param.kind in (param.VAR_POSITIONAL, param.VAR_KEYWORD):
            continue
        if name in generic:
            kwargs[name] = generic[name]
        elif param.default is param.empty:
            # 必填但未知的参数：不传，让调用报错并暴露真实签名
            continue
    return kwargs



def show(df: Any, label: str) -> None:
    cols = list(getattr(df, "columns", []))
    shape = getattr(df, "shape", None)
    print(f"    {label}  shape={shape}")
    print(f"    列名: {cols}")
    records = df.to_dict("records") if hasattr(df, "to_dict") else []
    for row in records[:2]:
        trimmed = {k: (str(v)[:28] if not isinstance(v, (int, float)) else v) for k, v in row.items()}
        print(f"    样例: {trimmed}")


def main() -> int:
    parser = argparse.ArgumentParser(description="akshare 接口校准工具")
    parser.add_argument("--fetch", metavar="YYYYMMDD", help="联网取样并打印列名")
    args = parser.parse_args()

    try:
        import akshare as ak
    except ImportError:
        print("错误：未安装 akshare（pip install akshare）", file=sys.stderr)
        return 3

    print(f"akshare {ak.__version__}\n")
    print("=== 接口存在性 ===")
    resolved: dict[str, str] = {}
    for field, candidates in CANDIDATES.items():
        available = [(name, desc) for name, desc in candidates if hasattr(ak, name)]
        missing = [name for name, _ in candidates if not hasattr(ak, name)]
        if available:
            best = available[0][0]
            resolved[field] = best
            try:
                sig = str(inspect.signature(getattr(ak, best)))
            except (TypeError, ValueError):
                sig = "(签名不可读)"
            print(f"  [OK ] {field:<16} → {best}（{available[0][1]}）")
            print(f"         签名: {sig[:150]}")
            if len(available) > 1:
                print(f"         备选: {', '.join(n for n, _ in available[1:])}")
        else:
            print(f"  [缺失] {field:<16} 候选全部不可用: {', '.join(missing)}")
        if missing and available:
            print(f"         已移除: {', '.join(missing)}")

    if not args.fetch:
        print("\n加 --fetch YYYYMMDD 可联网取样，查看真实列名。")
        return 0

    date = args.fetch
    print(f"\n=== 联网取样（date={date}）===")
    for field, endpoint in resolved.items():
        print(f"\n  {field} · {endpoint}")
        fn: Callable[..., Any] | None = getattr(ak, endpoint, None)
        if fn is None:
            continue
        kwargs = build_kwargs(fn, endpoint, date)
        print(f"    调用参数: {kwargs}")
        try:
            df = fn(**kwargs)
        except Exception as exc:  # noqa: BLE001
            print(f"    调用失败: {type(exc).__name__}: {exc}")
            continue
        if df is None:
            print("    返回 None")
            continue
        show(df, "结果")

    print("\n校准方法：对照上面打印的真实列名，修改 scripts/fetch_snapshot.py 中对应 fetch_* 函数的 pick() 候选列。")
    return 0


if __name__ == "__main__":
    sys.exit(main())
