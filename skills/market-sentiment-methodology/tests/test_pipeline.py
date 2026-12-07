#!/usr/bin/env python3
"""
离线自检：不需要 akshare、不需要网络。
用桩模块验证「取数 → 打分」全链路，以及缺失字段的降级行为。

    python3 tests/test_pipeline.py
"""

from __future__ import annotations

import json
import os
import sys
import types

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

import score  # noqa: E402


# ------------------------------------------------------------------
# 桩：模拟 akshare 返回值（list[dict] 形态，走 to_records 的 list 分支）
# ------------------------------------------------------------------

def make_fake_akshare() -> types.ModuleType:
    ak = types.ModuleType("akshare")

    ak.stock_market_activity_legu = lambda: [
        {"item": "上涨家数", "value": 1891},
        {"item": "下跌家数", "value": 3564},
        {"item": "平盘家数", "value": 118},
    ]

    def spot():
        rows = []
        # 构造一个中位数为负的分布，含若干跌幅超过 7% 的个股
        for i in range(100):
            chg = -8.0 if i < 10 else (-1.0 if i < 70 else 1.5)
            rows.append({"代码": f"{i:06d}", "名称": f"股{i}", "涨跌幅": chg, "成交额": 1e7})
        return rows

    ak.stock_zh_a_spot_em = spot

    def zt_pool(date=None):
        rows = []
        for i in range(51):
            board = 5 if i == 0 else (3 if i < 6 else (2 if i < 18 else 1))
            rows.append({
                "代码": f"{i:06d}",
                "名称": f"涨停{i}",
                "连板数": board,
                "所属行业": "机器人" if i < 14 else ("算力" if i < 20 else "半导体"),
                "首次封板时间": "09:35:00",
            })
        return rows

    ak.stock_zt_pool_em = zt_pool
    ak.stock_zt_pool_dtgc_em = lambda date=None: [{"代码": f"{i:06d}"} for i in range(15)]
    ak.stock_zt_pool_zbgc_em = lambda date=None: [{"代码": f"{i:06d}"} for i in range(22)]

    def index_daily(symbol=None, start_date=None, end_date=None):
        rows = []
        base = 3800.0
        for i in range(80):
            close = base + i * 0.5
            rows.append({
                "日期": f"2026-10-{(i % 28) + 1:02d}",
                "开盘": close - 2,
                "收盘": close,
                "最高": close + 3,
                "最低": close - 3,
                "成交量": 1e8,
                "成交额": 8.8e11,
            })
        return rows

    ak.index_zh_daily_em = index_daily
    ak.stock_fund_flow_market_em = lambda: [
        {"日期": "2026-12-07", "主力净流入-净额": -1.2e10},
    ]

    ak.stock_board_industry_name_em = lambda: [
        {"板块名称": "机器人", "最新涨跌幅": 2.1},
        {"板块名称": "算力", "最新涨跌幅": -3.1},
        {"板块名称": "半导体", "最新涨跌幅": -1.8},
    ]

    ak.stock_fund_flow_sector_rank_em = lambda indicator=None, sector_type=None: [
        {"名称": "机器人", "今日主力净流入-净额": 3.52e9},
        {"名称": "算力", "今日主力净流入-净额": -4.86e9},
        {"名称": "半导体", "今日主力净流入-净额": -2.21e9},
    ]

    return ak


# ------------------------------------------------------------------
# 用例
# ------------------------------------------------------------------

def test_fetch_and_score() -> None:
    import fetch_snapshot

    ak = make_fake_akshare()
    history = {
        "temps": [45, 38, 12, 30],
        "prevBoardDistribution": {"2": 12},
        "limitUpMa20": 50,
        "turnoverMa20": 19800,
    }
    snap, missing = fetch_snapshot.build_snapshot(ak, "20261207", history)

    assert snap["breadth"]["advance"] == 1891, snap["breadth"]
    assert snap["breadth"]["medianChange"] is not None, "中位数涨幅应由快照算出"
    assert snap["limits"]["limitUp"] == 51
    assert snap["limits"]["limitDown"] == 15
    assert snap["limits"]["brokenLimit"] == 22
    assert snap["limits"]["maxBoard"] == 5
    assert snap["limits"]["bigDropCount"] == 10
    assert snap["limits"]["promotion2to3"] is not None, "history 提供连板分布时应能算晋级率"
    assert len(snap["indices"]) == 4
    assert snap["indices"][0]["ma60Deviation"] is not None, "80 天数据应能算 MA60 偏离"
    assert snap["volume"]["turnover"] is not None
    assert len(snap["sectors"]) == 3
    robot = next(s for s in snap["sectors"] if s["name"] == "机器人")
    assert robot["limitUpCount"] == 14, "板块连板聚集度应来自涨停池行业聚合"
    assert robot["netInflow"] == 35.2, f"资金应转亿元，实际 {robot['netInflow']}"

    report = score.build_report(snap)
    assert report["temperature"]["score"] is not None
    assert report["temperature"]["confidence"] == 1.0, report["temperature"]["missing"]
    assert report["phase"]["available"] is True
    assert report["sectors"], "应识别出板块分类"
    assert report["sectors"][0]["name"] == "机器人"
    assert report["verdict"]["position"] is not None
    print(f"  OK 取数→打分贯通：温度 {report['temperature']['score']}° {report['temperature']['level']}，"
          f"相位 {report['phase']['value']}，主线 {report['sectors'][0]['name']}")


def test_missing_degradation() -> None:
    """全空 snapshot 不能崩，且必须如实报告无法计算。"""
    report = score.build_report({"meta": {"date": "2026-12-07"}})
    assert report["temperature"]["score"] is None
    assert report["temperature"]["confidence"] == 0.0
    assert report["verdict"]["signal"] == "无法判定"
    assert report["warnings"], "缺数据必须给出警告"
    print("  OK 全空输入：未崩溃，如实报告无法判定")


def test_partial_degradation() -> None:
    """只给涨跌家数：温度可算，但置信度必须下降并列出缺失因子。"""
    snap = {"meta": {"date": "2026-12-07"}, "breadth": {"advance": 3000, "decline": 1000}}
    report = score.build_report(snap)
    temp = report["temperature"]
    assert temp["score"] is not None
    assert temp["confidence"] < 1.0
    assert "limitUp" in temp["missing"] and "broken" in temp["missing"]
    assert any("置信度" in w for w in report["warnings"])
    print(f"  OK 部分缺失：温度 {temp['score']}°，置信度 {temp['confidence']:.0%}，"
          f"缺失 {len(temp['missing'])} 项")


def test_sample_example() -> None:
    """样例文件必须能跑通，且结果稳定（同一输入同一输出）。"""
    path = os.path.join(ROOT, "examples", "2026-12-07.snapshot.json")
    with open(path, "r", encoding="utf-8") as f:
        snap = json.load(f)
    first = score.build_report(snap)
    second = score.build_report(snap)
    assert json.dumps(first, ensure_ascii=False, sort_keys=True) == json.dumps(
        second, ensure_ascii=False, sort_keys=True
    ), "同一输入必须得到同一输出"
    assert first["temperature"]["score"] is not None
    print(f"  OK 样例可复现：温度 {first['temperature']['score']}° {first['temperature']['level']}")


def main() -> int:
    print("离线自检开始（无需 akshare / 网络）\n")
    for fn in (test_fetch_and_score, test_missing_degradation, test_partial_degradation, test_sample_example):
        print(f"{fn.__name__}:")
        fn()
    print("\n全部通过")
    return 0


if __name__ == "__main__":
    sys.exit(main())
