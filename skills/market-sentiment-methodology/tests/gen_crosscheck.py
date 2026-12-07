#!/usr/bin/env python3
"""
TS / Python 数值一致性校验
==================================================================
score.py（Python）与 src/lib/temperature.ts（TypeScript）是同一套方法论的两份实现。
页面用 TS，方法论包用 Python，**两者必须算出完全相同的温度**。

本脚本生成若干组覆盖各档位与各缺失场景的输入，输出 JSON 供 TS 侧比对。

用法：
    python3 tests/gen_crosscheck.py > /tmp/crosscheck.json
"""

from __future__ import annotations

import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

import score  # noqa: E402

CASES: list[tuple[str, dict]] = [
    (
        "极端火爆",
        {
            "breadth": {"advance": 4500, "decline": 300, "medianChange": 2.5},
            "limits": {"limitUp": 90, "limitDown": 0, "brokenLimit": 0, "maxBoard": 7,
                       "promotion2to3": 0.8, "bigDropCount": 0},
            "volume": {"turnover": 26000, "turnoverMa20": 18000},
            "history": {"limitUpMa20": 50},
        },
    ),
    (
        "活跃",
        {
            "breadth": {"advance": 3200, "decline": 1500, "medianChange": 1.0},
            "limits": {"limitUp": 70, "limitDown": 5, "brokenLimit": 12, "maxBoard": 6,
                       "promotion2to3": 0.6, "bigDropCount": 20},
            "volume": {"turnover": 22000, "turnoverMa20": 19000},
            "history": {"limitUpMa20": 50},
        },
    ),
    (
        "中性",
        {
            "breadth": {"advance": 2000, "decline": 2000, "medianChange": 0.0},
            "limits": {"limitUp": 40, "limitDown": 10, "brokenLimit": 10, "maxBoard": 3,
                       "promotion2to3": 0.35, "bigDropCount": 20},
            "volume": {"turnover": 18000, "turnoverMa20": 18000},
            "history": {"limitUpMa20": 40},
        },
    ),
    (
        "偏冷",
        {
            "breadth": {"advance": 1500, "decline": 3200, "medianChange": -0.8},
            "limits": {"limitUp": 30, "limitDown": 15, "brokenLimit": 15, "maxBoard": 4,
                       "promotion2to3": 0.3, "bigDropCount": 60},
            "volume": {"turnover": 15000, "turnoverMa20": 19000},
            "history": {"limitUpMa20": 50},
        },
    ),
    (
        "极端冰点",
        {
            "breadth": {"advance": 200, "decline": 4500, "medianChange": -2.5},
            "limits": {"limitUp": 5, "limitDown": 80, "brokenLimit": 40, "maxBoard": 1,
                       "promotion2to3": 0.0, "bigDropCount": 300},
            "volume": {"turnover": 11000, "turnoverMa20": 18000},
            "history": {"limitUpMa20": 50},
        },
    ),
    (
        "缺炸板与量能",
        {
            "breadth": {"advance": 2000, "decline": 2000, "medianChange": 0.2},
            "limits": {"limitUp": 45, "limitDown": 8, "maxBoard": 4, "promotion2to3": 0.4},
            "volume": {"turnover": 18000},
            "history": {},
        },
    ),
    (
        "仅涨跌比（无中位数）",
        {
            "breadth": {"advance": 2500, "decline": 1800},
            "limits": {"limitUp": 55, "limitDown": 6, "brokenLimit": 8, "maxBoard": 5},
            "volume": {"turnover": 20000, "turnoverMa20": 18000},
            "history": {},
        },
    ),
    (
        "仅广度与跌停",
        {
            "breadth": {"advance": 1200, "decline": 3600, "medianChange": -1.2},
            "limits": {"limitDown": 30, "bigDropCount": 120},
            "volume": {},
            "history": {},
        },
    ),
    (
        "全空",
        {"breadth": {}, "limits": {}, "volume": {}, "history": {}},
    ),
]


def main() -> int:
    out = []
    for name, body in CASES:
        snap = {"meta": {"date": "2026-12-07"}, "sectors": [], **body}
        t = score.temperature_v2(snap)
        v1 = score.temperature_v1(snap)
        out.append({
            "name": name,
            "input": {
                "advance": snap["breadth"].get("advance"),
                "decline": snap["breadth"].get("decline"),
                "medianChange": snap["breadth"].get("medianChange"),
                "limitUp": snap["limits"].get("limitUp"),
                "limitDown": snap["limits"].get("limitDown"),
                "brokenLimit": snap["limits"].get("brokenLimit"),
                "bigDropCount": snap["limits"].get("bigDropCount"),
                "maxBoard": snap["limits"].get("maxBoard"),
                "promotion2to3": snap["limits"].get("promotion2to3"),
                "turnover": snap["volume"].get("turnover"),
                "turnoverMa20": snap["volume"].get("turnoverMa20"),
                "limitUpMa20": snap["history"].get("limitUpMa20"),
            },
            "expected": {
                "score": t["score"],
                "level": t["level"],
                "confidence": t["confidence"],
                "missing": t["missing"],
                "v1Score": v1["score"],
                "breakdown": {
                    k: {"score": v["score"], "contribution": v["contribution"]}
                    for k, v in t["breakdown"].items()
                },
            },
        })

    json.dump({"cases": out}, sys.stdout, ensure_ascii=False, indent=2)
    return 0


if __name__ == "__main__":
    sys.exit(main())
