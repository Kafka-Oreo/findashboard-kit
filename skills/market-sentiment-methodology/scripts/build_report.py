#!/usr/bin/env python3
"""
日报生成器：snapshot → data/reports/YYYY-MM-DD.json
==================================================================
把 `fetch_snapshot.py` 的输出（snapshot）转成页面要求的 `ReportData` JSON。

设计原则：**数字全部由脚本算，判断全部留给智能体。**

- 12 个客观字段全自动：date / dateLabel / weekday / summary / ladder /
  metrics / movingAverages / alerts / charts / scores / signal
- 8 个判断字段留 `__TODO__` 占位：mainTitle / subtitle / factors / followUp /
  catalysts / overseas / strategies / directions / maView / qianView

**验收标准：输出中不得残留任何 `__TODO__`。** 脚本提供 `--check` 做这项检查。

用法：
    python3 scripts/build_report.py snapshot.json                     # 写 data/reports/
    python3 scripts/build_report.py snapshot.json --out /tmp/r.json   # 写到指定路径
    python3 scripts/build_report.py snapshot.json --check             # 只检查 TODO 残留
    python3 scripts/build_report.py snapshot.json --score score.json  # 附上 score.py 结果

输入格式见 references/input-contract.md；输出格式见仓库 docs/data-contract.md。
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import date as date_type
from typing import Any

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO_ROOT = os.path.dirname(os.path.dirname(ROOT))

sys.path.insert(0, os.path.join(ROOT, "scripts"))

import score  # noqa: E402

TODO = "__TODO__"

WEEKDAY_CN = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"]

# 页面温度计配色（与 src/lib/temperature.ts 的 getTemperatureLevel 一致）
LEVEL_COLOR = {
    "过热": "#991b1b",
    "活跃": "#ef4444",
    "正常": "#eab308",
    "偏冷": "#22c55e",
    "次冰": "#3b82f6",
    "深冰": "#1e40af",
}

# 信号 → verdictClass（页面样式类）
SIGNAL_CLASS = {
    "减仓": "v-no",
    "积极": "v-yes",
    "中性": "v-caution",
    "谨慎": "v-caution",
    "防守": "v-no",
    "观望": "v-no",
    "无法判定": "v-caution",
}

# 涨红跌绿（中国股市约定）
COLOR_UP = "#F6465D"
COLOR_DOWN = "#0ECB81"
COLOR_FLAT = "#848E9C"


# ------------------------------------------------------------------
# 工具
# ------------------------------------------------------------------

def num(value: Any) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        n = float(value)
    except (TypeError, ValueError):
        return None
    return n if n == n and n not in (float("inf"), float("-inf")) else None


def dig(data: dict, *path: str) -> Any:
    cur: Any = data
    for key in path:
        if not isinstance(cur, dict):
            return None
        cur = cur.get(key)
    return cur


def pct_text(value: float | None, digits: int = 2) -> str:
    if value is None:
        return "—"
    return f"{value:+.{digits}f}%"


def color_of(value: float | None) -> str:
    if value is None:
        return COLOR_FLAT
    return COLOR_UP if value > 0 else COLOR_DOWN if value < 0 else COLOR_FLAT


def parse_date(text: str) -> date_type:
    parts = text.replace("/", "-").split("-")
    if len(parts) != 3:
        raise ValueError(f"无法解析日期：{text}")
    return date_type(int(parts[0]), int(parts[1]), int(parts[2]))


# ------------------------------------------------------------------
# 客观字段
# ------------------------------------------------------------------

def build_date_fields(snap: dict) -> dict[str, str]:
    raw = dig(snap, "meta", "date") or ""
    d = parse_date(raw)
    iso = d.isoformat()
    return {
        "date": iso,
        "dateLabel": f"{d.month}月{d.day}日",
        "weekday": WEEKDAY_CN[d.weekday()],
    }


def build_summary(snap: dict) -> dict[str, Any]:
    """summary 是温度的原料。v2 增量字段有则填，无则省略。"""
    breadth = snap.get("breadth") or {}
    limits = snap.get("limits") or {}
    volume = snap.get("volume") or {}
    history = snap.get("history") or {}

    adv = num(breadth.get("advance")) or 0
    dec = num(breadth.get("decline")) or 0
    limit_up = num(limits.get("limitUp")) or 0
    limit_down = num(limits.get("limitDown")) or 0
    total = adv + dec + num(breadth.get("flat") or 0)

    out: dict[str, Any] = {
        "turnover": round(num(volume.get("turnover")) or 0),
        "advance": round(adv),
        "decline": round(dec),
        "limitUp": round(limit_up),
        "limitDown": round(limit_down),
        "limitUpRate": round(limit_up / total * 100, 2) if total > 0 else 0,
    }

    # ---- v2 增量字段：有则填，无则省略（省略即让对应因子被剔除）----
    # 家数类字段取整，比率/涨跌幅类保留小数
    count_fields = {"brokenLimit", "bigDropCount", "limitUpMa20"}
    optional = {
        "brokenLimit": limits.get("brokenLimit"),
        "bigDropCount": limits.get("bigDropCount"),
        "medianChange": breadth.get("medianChange"),
        "promotion2to3": limits.get("promotion2to3"),
        "limitUpMa20": history.get("limitUpMa20"),
        "turnoverMa20": volume.get("turnoverMa20") or history.get("turnoverMa20"),
        "prevTemp": dig(snap, "meta", "prevTemp"),
    }
    for key, value in optional.items():
        n = num(value)
        if n is None:
            continue
        out[key] = round(n) if key in count_fields else round(n, 4)

    temps = history.get("temps")
    if isinstance(temps, list):
        cleaned = [round(n, 1) for n in (num(v) for v in temps) if n is not None]
        if cleaned:
            out["tempHistory"] = cleaned

    return out


def build_ladder(snap: dict) -> list[dict]:
    """连板梯队：从 snapshot.ladder 转换；缺失时从 boardDistribution 合成。

    股票名是客观数据，**不允许留 __TODO__**（智能体编不出真实股票名）。
    snapshot 没给就退化为「N家」聚合口径。
    """
    rows = snap.get("ladder")
    if isinstance(rows, list) and rows:
        out = []
        for row in rows:
            if not isinstance(row, dict):
                continue
            tier = num(row.get("tier"))
            stock = row.get("stock")
            if tier is None or not stock:
                continue
            out.append({
                "height": f"{round(tier)}板",
                "label": row.get("label") or ("高度" if tier >= 4 else "连板"),
                "stock": str(stock),
                "tier": round(tier),
                **({"sector": str(row["sector"])} if row.get("sector") else {}),
            })
        if out:
            return sorted(out, key=lambda x: x["tier"], reverse=True)

    # 退化：从连板分布合成（只有家数，没有股票名）
    dist = dig(snap, "limits", "boardDistribution")
    if isinstance(dist, dict) and dist:
        out = []
        for key, count in dist.items():
            tier = num(str(key).replace("+", ""))
            n = num(count)
            if tier is None or n is None or n <= 0:
                continue
            suffix = "+" if str(key).endswith("+") else ""
            out.append({
                "height": f"{round(tier)}板{suffix}",
                "label": "高度" if tier >= 4 else "连板",
                "stock": f"{round(n)}家",
                "tier": round(tier),
            })
        return sorted(out, key=lambda x: x["tier"], reverse=True)

    return []


def build_metrics(snap: dict, report: dict) -> list[dict]:
    """指标块组：成交额、涨跌家数、涨跌停、炸板率、连板高度。"""
    breadth = snap.get("breadth") or {}
    limits = snap.get("limits") or {}
    volume = snap.get("volume") or {}

    adv = num(breadth.get("advance"))
    dec = num(breadth.get("decline"))
    limit_up = num(limits.get("limitUp"))
    limit_down = num(limits.get("limitDown"))
    broken = num(limits.get("brokenLimit"))
    turnover = num(volume.get("turnover"))
    ma20 = num(volume.get("turnoverMa20")) or num(dig(snap, "history", "turnoverMa20"))
    max_board = num(limits.get("maxBoard"))

    out: list[dict] = []

    # 成交额
    if turnover is not None:
        note = None
        if ma20 is not None and ma20 > 0:
            diff = turnover - ma20
            note = f"{'放量' if diff > 0 else '缩量'} {abs(diff):.0f} 亿（20 日均值 {ma20:.0f}）"
        out.append({
            "label": "成交额",
            "value": f"{turnover / 10000:.2f} 万亿" if turnover >= 10000 else f"{turnover:.0f} 亿",
            **({"note": note} if note else {}),
        })

    # 涨跌家数
    if adv is not None and dec is not None and (adv + dec) > 0:
        total = adv + dec
        up_ratio = adv / total * 100
        out.append({
            "label": "涨跌家数",
            "value": f"{adv:.0f} / {dec:.0f}",
            "note": f"上涨占比 {up_ratio:.1f}%",
            "bar": {"percent": round(up_ratio), "color": color_of(up_ratio - 50)},
        })

    # 涨跌停
    if limit_up is not None or limit_down is not None:
        out.append({
            "label": "涨停 / 跌停",
            "value": f"{limit_up or 0:.0f} / {limit_down or 0:.0f}",
            "note": "家数",
        })

    # 炸板率
    if limit_up is not None and broken is not None and (limit_up + broken) > 0:
        rate = broken / (limit_up + broken) * 100
        out.append({
            "label": "炸板率",
            "value": f"{rate:.1f}%",
            "note": f"{broken:.0f} 炸 / {limit_up + broken:.0f} 触及涨停",
            "bar": {"percent": min(round(rate), 100), "color": color_of(25 - rate)},
        })

    # 最高连板
    if max_board is not None and max_board > 0:
        out.append({"label": "最高连板", "value": f"{max_board:.0f} 板"})

    # 温度置信度（缺失因子时必须暴露）
    conf = report["temperature"].get("confidence") or 0
    if conf < 1:
        missing = report["temperature"].get("missing") or []
        out.append({
            "label": "温度置信度",
            "value": f"{conf:.0%}",
            "note": f"缺失 {len(missing)} 个因子",
            "valueColor": COLOR_UP if conf < 0.6 else COLOR_FLAT,
        })

    return out


def build_moving_averages(snap: dict) -> list[dict]:
    """均线偏离表：来自 indices 的 ma60Deviation。"""
    indices = snap.get("indices")
    if not isinstance(indices, list):
        return []

    out = []
    for item in indices:
        if not isinstance(item, dict):
            continue
        close = num(item.get("close"))
        dev = num(item.get("ma60Deviation"))
        if close is None:
            continue
        out.append({
            "name": str(item.get("name") or "指数"),
            "value": round(close, 2),
            "deviation": pct_text(dev, 1),
            "devColor": f"text-[{color_of(dev)}]",
            "status": "MA60 上方" if (dev or 0) > 0 else "MA60 下方" if (dev or 0) < 0 else "MA60 附近",
        })
    return out


def build_alerts(snap: dict, report: dict) -> list[dict]:
    """板块异动：用 score.py 的主线打分结果，取分数最高的几个。"""
    sectors = report.get("sectors") or []
    if not sectors:
        return []

    out = []
    for s in sectors[:8]:
        detail = s.get("detail") or {}
        change = num(detail.get("change"))
        klass = s.get("class") or "噪音"
        stage = s.get("stage") or "观察"
        out.append({
            "name": str(s.get("name")),
            "change": pct_text(change, 1),
            "isPositive": bool(change is not None and change > 0),
            "tag": klass,
            "desc": f"{stage} · {s.get('action') or ''}".strip(" ·"),
            **({"bias60": round(num(detail.get("bias60")), 1)}
               if num(detail.get("bias60")) is not None else {}),
            "starRating": 5 if klass == "主线" else 3 if klass == "支线" else 1,
        })
    return out


def build_charts(snap: dict, report: dict) -> dict[str, Any]:
    """图表数据：能填的填，填不了的给空数组（页面会跳过该图，不报错）。"""
    indices = snap.get("indices") if isinstance(snap.get("indices"), list) else []
    sectors = report.get("sectors") or []
    history = snap.get("history") or {}
    limits = snap.get("limits") or {}

    # 板块涨跌
    sector_names = [str(s.get("name")) for s in sectors[:12]]
    sector_changes = [round(num((s.get("detail") or {}).get("change")) or 0, 2) for s in sectors[:12]]

    # 指数涨跌对比
    match_names = [str(i.get("name")) for i in indices if isinstance(i, dict)]
    match_values = [round(num(i.get("change")) or 0, 2) for i in indices if isinstance(i, dict)]

    # 温度历史
    temps = history.get("temps")
    temp_list = [round(n, 1) for n in (num(v) for v in temps) if n is not None] if isinstance(temps, list) else []
    dates = dig(snap, "meta", "dateHistory")
    date_list = [str(d) for d in dates] if isinstance(dates, list) else []

    # 涨跌停历史（需与温度历史等长）
    up_hist = history.get("limitUpHistory")
    down_hist = history.get("limitDownHistory")
    up_list = [round(num(v) or 0) for v in up_hist] if isinstance(up_hist, list) else []
    down_list = [round(num(v) or 0) for v in down_hist] if isinstance(down_hist, list) else []

    return {
        "thermoHistory": {"dates": date_list, "temps": temp_list},
        "kline": {"dates": [], "data": []},
        "volumePrice": {"dates": [], "prices": [], "volumes": []},
        "intraday": {"times": [], "prices": [], "prevClose": 0},
        "sectors": {"names": sector_names, "changes": sector_changes},
        "funds": {"dates": [], "values": []},
        "limits": {
            "dates": date_list,
            "up": up_list,
            "down": down_list,
            "temps": temp_list,
        },
        "match": {"names": match_names, "values": match_values},
    }


def build_scores(report: dict) -> dict[str, Any]:
    """两个大分数卡：情绪温度 + 信号。"""
    temp = report["temperature"]
    verdict = report["verdict"]

    score = temp.get("score")
    level = temp.get("level")
    if score is None or level is None:
        emotion = {"value": "—", "color": COLOR_FLAT, "desc": "数据不足"}
    else:
        emotion = {
            "value": f"{score:.0f}",
            "color": LEVEL_COLOR.get(level, COLOR_FLAT),
            "desc": level,
        }

    signal = verdict.get("signal") or "无法判定"
    position = verdict.get("position")
    return {
        "emotion": emotion,
        "signal": {
            "value": signal,
            "color": LEVEL_COLOR.get(level or "", COLOR_FLAT),
            "desc": f"建议仓位 {position} 成" if position is not None else "数据不足",
        },
    }


def build_signal(report: dict) -> dict[str, Any]:
    """信号结论：verdict / verdictClass / description。"""
    verdict = report["verdict"]
    signal = verdict.get("signal") or "无法判定"
    return {
        "verdict": signal,
        "verdictClass": SIGNAL_CLASS.get(signal, "v-caution"),
        "description": str(verdict.get("action") or "数据不足，先补齐缺失字段"),
    }


# ------------------------------------------------------------------
# 判断字段（留占位）
# ------------------------------------------------------------------

def build_todo_fields() -> dict[str, Any]:
    """需要智能体撰写的字段，全部留 __TODO__ 标记。"""
    return {
        "mainTitle": TODO,
        "subtitle": TODO,
        "factors": [{"name": TODO, "impact": "high"}],
        "followUp": [TODO],
        "catalysts": [{"text": TODO}],
        "overseas": [{"text": TODO}],
        "strategies": [{"title": TODO, "type": "ma", "items": [TODO]}],
        "directions": [{"title": TODO, "type": "green", "items": [TODO]}],
        "maView": {"title": TODO, "body": TODO},
        "qianView": {"title": TODO, "body": TODO},
    }


# ------------------------------------------------------------------
# 组装
# ------------------------------------------------------------------

REQUIRED_FIELDS = [
    "date", "dateLabel", "weekday", "mainTitle", "subtitle", "ladder",
    "catalysts", "overseas", "metrics", "movingAverages", "factors",
    "alerts", "followUp", "strategies", "directions", "scores", "signal",
    "charts", "maView", "qianView",
]


def build_report_data(snap: dict, score_report: dict | None = None) -> dict[str, Any]:
    report = score_report or score.build_report(snap)

    data: dict[str, Any] = {}
    data.update(build_date_fields(snap))
    data.update(build_todo_fields())
    data["summary"] = build_summary(snap)
    data["ladder"] = build_ladder(snap)
    data["metrics"] = build_metrics(snap, report)
    data["movingAverages"] = build_moving_averages(snap)
    data["alerts"] = build_alerts(snap, report)
    data["charts"] = build_charts(snap, report)
    data["scores"] = build_scores(report)
    data["signal"] = build_signal(report)

    return data


def find_todo(value: Any, path: str = "") -> list[str]:
    """递归找出所有残留的 __TODO__。"""
    found: list[str] = []
    if isinstance(value, str):
        if TODO in value:
            found.append(path or "(root)")
    elif isinstance(value, dict):
        for k, v in value.items():
            found.extend(find_todo(v, f"{path}.{k}" if path else k))
    elif isinstance(value, list):
        for i, v in enumerate(value):
            found.extend(find_todo(v, f"{path}[{i}]"))
    return found


def check_required(data: dict) -> list[str]:
    """对照 report-store 的 20 项必填校验。"""
    issues = []
    for key in REQUIRED_FIELDS:
        if key not in data:
            issues.append(f"缺少必填字段 `{key}`")
            continue
        value = data[key]
        if key in ("date", "dateLabel", "weekday", "mainTitle", "subtitle"):
            if not isinstance(value, str) or not value:
                issues.append(f"字段 `{key}` 应为非空字符串")
        elif key in ("ladder", "catalysts", "overseas", "metrics", "movingAverages",
                     "factors", "alerts", "followUp", "strategies", "directions"):
            if not isinstance(value, list):
                issues.append(f"字段 `{key}` 应为数组")
        else:
            if not isinstance(value, dict):
                issues.append(f"字段 `{key}` 应为对象")
    return issues


def report_check(data: dict) -> int:
    """检查一份**已填写**的日报 JSON：必填字段 + __TODO__ 残留。

    这是智能体写完判断字段后的验收命令。退出码：0 通过，1 有问题。
    """
    issues = check_required(data)
    todos = find_todo(data)

    print("=== 必填字段校验 ===")
    if issues:
        for i in issues:
            print(f"  ✗ {i}")
    else:
        print(f"  ✓ {len(REQUIRED_FIELDS)} 项必填字段齐全")

    print()
    print("=== __TODO__ 残留 ===")
    if todos:
        for t in todos:
            print(f"  ! {t}")
        print(f"\n共 {len(todos)} 处待撰写。")
    else:
        print("  ✓ 无残留")

    # 额外检查：判断字段不能是空壳
    print()
    print("=== 内容完整性 ===")
    empty: list[str] = []
    for key in ("mainTitle", "subtitle"):
        value = data.get(key)
        if isinstance(value, str) and len(value.strip()) < 4:
            empty.append(f"`{key}` 过短（{len(value.strip())} 字）")
    for key in ("maView", "qianView"):
        view = data.get(key)
        if isinstance(view, dict):
            body = view.get("body")
            if isinstance(body, str) and len(body.strip()) < 20:
                empty.append(f"`{key}.body` 过短（{len(body.strip())} 字）")
    if empty:
        for e in empty:
            print(f"  ✗ {e}")
    else:
        print("  ✓ 判断字段内容充实")

    return 1 if (issues or todos or empty) else 0


def main() -> int:
    parser = argparse.ArgumentParser(description="snapshot → ReportData 生成器")
    sub = parser.add_subparsers(dest="command", required=True)

    p_build = sub.add_parser("build", help="从 snapshot 生成日报骨架")
    p_build.add_argument("snapshot", help="snapshot JSON 路径")
    p_build.add_argument("--score", help="score.py 的输出 JSON（可选，默认现场计算）")
    p_build.add_argument("--out", help="输出路径（默认 data/reports/<date>.json）")

    p_check = sub.add_parser("check", help="检查已填写的日报 JSON")
    p_check.add_argument("report", help="日报 JSON 路径（通常是 data/reports/<date>.json）")

    args = parser.parse_args()

    # ---- check：检查已有日报 ----
    if args.command == "check":
        try:
            with open(args.report, "r", encoding="utf-8") as f:
                data = json.load(f)
        except FileNotFoundError:
            print(f"错误：找不到 {args.report}", file=sys.stderr)
            return 2
        except json.JSONDecodeError as exc:
            print(f"错误：JSON 解析失败 —— {exc}", file=sys.stderr)
            return 2
        if not isinstance(data, dict):
            print("错误：日报顶层必须是对象", file=sys.stderr)
            return 2
        return report_check(data)

    # ---- build：从 snapshot 生成 ----
    try:
        with open(args.snapshot, "r", encoding="utf-8") as f:
            snap = json.load(f)
    except FileNotFoundError:
        print(f"错误：找不到 {args.snapshot}", file=sys.stderr)
        return 2
    except json.JSONDecodeError as exc:
        print(f"错误：JSON 解析失败 —— {exc}", file=sys.stderr)
        return 2

    score_report = None
    if args.score:
        with open(args.score, "r", encoding="utf-8") as f:
            score_report = json.load(f)

    try:
        data = build_report_data(snap, score_report)
    except Exception as exc:  # noqa: BLE001
        print(f"错误：生成失败 —— {type(exc).__name__}: {exc}", file=sys.stderr)
        return 3

    issues = check_required(data)
    todos = find_todo(data)

    if issues:
        print("必填字段校验失败：", file=sys.stderr)
        for i in issues:
            print(f"  ✗ {i}", file=sys.stderr)
        return 4

    out_path = args.out
    if not out_path:
        out_path = os.path.join(REPO_ROOT, "data", "reports", f"{data['date']}.json")
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)

    print(f"已写入 {out_path}")
    print(f"日期 {data['date']}（{data['weekday']}）")

    temp = data["scores"]["emotion"]
    print(f"温度 {temp['value']}° {temp['desc']}，信号 {data['signal']['verdict']}")

    if todos:
        print(f"\n⚠️  {len(todos)} 处 __TODO__ 待智能体撰写：")
        for t in todos:
            print(f"  - {t}")
        print(f"\n写完后验收：python3 scripts/build_report.py check {out_path}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
