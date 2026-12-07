#!/usr/bin/env python3
"""
生成器自检
==================================================================
验证 build_report.py 在四种场景下的行为：
1. 完整数据 → 12 个客观字段齐全，无 __TODO__ 泄漏到客观字段
2. 最小数据（只有涨跌停）→ 不崩溃，缺失字段如实留空
3. 全空输入 → 不崩溃，必填校验通过（数组为空合法）
4. --check 能正确识别 TODO 残留

用法：
    python3 tests/test_build_report.py
"""

from __future__ import annotations

import json
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "scripts"))

import build_report  # noqa: E402

PASS = 0
FAIL = 0


def check(name: str, ok: bool, detail: str = "") -> None:
    global PASS, FAIL
    if ok:
        PASS += 1
        print(f"  OK {name}" + (f" —— {detail}" if detail else ""))
    else:
        FAIL += 1
        print(f"  FAIL {name}" + (f" —— {detail}" if detail else ""))


# 客观字段里不允许出现 __TODO__
OBJECTIVE_FIELDS = [
    "date", "dateLabel", "weekday", "summary", "ladder",
    "metrics", "movingAverages", "alerts", "charts", "scores", "signal",
]

# 判断字段必须留 __TODO__
JUDGMENT_FIELDS = [
    "mainTitle", "subtitle", "factors", "followUp", "catalysts",
    "overseas", "strategies", "directions", "maView", "qianView",
]


def load_example() -> dict:
    path = os.path.join(ROOT, "examples", "2026-12-07.snapshot.json")
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def test_full() -> None:
    print("test_full:")
    snap = load_example()
    data = build_report.build_report_data(snap)

    issues = build_report.check_required(data)
    check("20 项必填校验通过", not issues, "; ".join(issues))

    leaked = [f for f in OBJECTIVE_FIELDS if build_report.find_todo(data.get(f), f)]
    check("客观字段无 __TODO__ 泄漏", not leaked, f"泄漏: {leaked}")

    todos = build_report.find_todo(data)
    check("判断字段留有 __TODO__", len(todos) > 0, f"{len(todos)} 处")

    # 家数字段必须是整数
    summary = data["summary"]
    for key in ("brokenLimit", "bigDropCount", "limitUpMa20"):
        if key in summary:
            check(f"summary.{key} 为整数", isinstance(summary[key], int), f"实际 {type(summary[key]).__name__}")

    # ladder 股票名必须是真实字符串，不能是 TODO
    ladder_ok = all(isinstance(s.get("stock"), str) and build_report.TODO not in s["stock"] for s in data["ladder"])
    check("ladder 股票名非 __TODO__", ladder_ok, f"{len(data['ladder'])} 条")

    # 温度与 score.py 一致
    report = __import__("score").build_report(snap)
    expected = report["temperature"]["score"]
    actual = float(data["scores"]["emotion"]["value"])
    check("scores.emotion 与 score.py 一致", abs(actual - round(expected)) < 0.51,
          f"页面 {actual} / 内核 {expected}")

    # 涨红跌绿
    ma = data["movingAverages"]
    color_ok = all(
        (m["deviation"].startswith("+") and "F6465D" in m["devColor"])
        or (m["deviation"].startswith("-") and "0ECB81" in m["devColor"])
        or m["deviation"] == "—"
        for m in ma
    )
    check("均线偏离涨红跌绿", color_ok, f"{len(ma)} 条")


def test_minimal() -> None:
    print("test_minimal:")
    snap = {
        "meta": {"date": "2026-12-08"},
        "breadth": {"advance": 1000, "decline": 3000},
        "limits": {"limitUp": 20, "limitDown": 30, "maxBoard": 3},
        "volume": {},
        "history": {},
        "sectors": [],
    }
    data = build_report.build_report_data(snap)

    issues = build_report.check_required(data)
    check("最小数据必填校验通过", not issues, "; ".join(issues))

    # 缺失字段必须如实留空，不能编造
    check("无板块时 alerts 为空", data["alerts"] == [], f"实际 {len(data['alerts'])} 条")
    check("无指数时 movingAverages 为空", data["movingAverages"] == [], f"实际 {len(data['movingAverages'])} 条")

    # 置信度必须下降（缺炸板/量能/中位数/晋级率）
    conf = data["scores"]["emotion"]
    check("缺失因子时温度仍可算", conf["value"] != "—", f"温度 {conf['value']}")


def test_empty() -> None:
    print("test_empty:")
    snap = {"meta": {"date": "2026-12-09"}, "breadth": {}, "limits": {}, "volume": {}, "history": {}, "sectors": []}
    try:
        data = build_report.build_report_data(snap)
    except Exception as exc:  # noqa: BLE001
        check("全空输入不崩溃", False, f"{type(exc).__name__}: {exc}")
        return
    check("全空输入不崩溃", True)

    issues = build_report.check_required(data)
    check("全空输入必填校验通过", not issues, "; ".join(issues))
    check("温度显示为「—」", data["scores"]["emotion"]["value"] == "—",
          f"实际 {data['scores']['emotion']['value']}")


def test_check_mode() -> None:
    print("test_check_mode:")
    snap = load_example()
    data = build_report.build_report_data(snap)
    todos = build_report.find_todo(data)
    check("find_todo 能定位所有残留", len(todos) > 0, f"{len(todos)} 处")

    # 填完 TODO 后应无残留
    def fill(value):
        if isinstance(value, str):
            return value.replace(build_report.TODO, "这是一段足够充实的判断内容用于通过完整性检查")
        if isinstance(value, dict):
            return {k: fill(v) for k, v in value.items()}
        if isinstance(value, list):
            return [fill(v) for v in value]
        return value

    filled = fill(data)
    check("填完后无残留", not build_report.find_todo(filled))

    # report_check 的退出码语义
    code_todo = build_report.report_check(data)
    check("有 TODO 时 report_check 返回 1", code_todo == 1, f"实际 {code_todo}")

    code_clean = build_report.report_check(filled)
    check("填完且内容充实返回 0", code_clean == 0, f"实际 {code_clean}")

    # 内容过短必须被抓出来
    thin = dict(filled)
    thin["maView"] = {"title": "标题", "body": "太短"}
    code_thin = build_report.report_check(thin)
    check("内容过短被识别", code_thin == 1, f"实际 {code_thin}")

    # 必填字段清单与 report-store 对齐
    check("必填清单为 20 项", len(build_report.REQUIRED_FIELDS) == 20,
          f"实际 {len(build_report.REQUIRED_FIELDS)} 项")


def main() -> int:
    test_full()
    test_minimal()
    test_empty()
    test_check_mode()
    print()
    if FAIL:
        print(f"失败 {FAIL} 项，通过 {PASS} 项")
        return 1
    print(f"全部通过（{PASS} 项）")
    return 0


if __name__ == "__main__":
    sys.exit(main())
