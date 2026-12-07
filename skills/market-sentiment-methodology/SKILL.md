---
name: market-sentiment-methodology
display_name: A股情绪温度方法论 · 从盘面数据到仓位判断
version: 1.0.0
description: |
  一套可执行的 A 股市场情绪判定方法论：六因子情绪温度、情绪相位、
  主线板块识别、仓位映射规则。核心原则是「AI 不做算术」——
  所有计算由 scripts/ 下的脚本完成，AI 只负责取数、调用脚本、解读结果。
  同一份输入永远得到同一份输出。
author: methodology-skill
license: MIT
language: zh-CN
tags: [a-stock, market-sentiment, temperature, sector-rotation, position-sizing, methodology]

triggers:
  - 情绪温度
  - 今天情绪怎么样
  - 帮我做复盘
  - 算一下温度
  - 主线是什么
  - 该多少仓位
  - 情绪相位

capabilities:
  - 六因子情绪温度计算（-100 ~ +100，含置信度）
  - 情绪相位判定（升温 / 见顶 / 降温 / 见底 / 震荡）
  - 历史分位计算（需 ≥20 个交易日历史）
  - 主线板块识别与阶段判定（启动 / 发酵 / 高潮 / 退潮）
  - 温度 + 相位 → 建议仓位与操作方式
  - 缺失字段自动降级，如实标注置信度

inputs:
  - snapshot JSON（见 references/input-contract.md）
  - 可由 scripts/fetch_snapshot.py 自动获取，或由 templates/manual-input.json 手工填写

outputs:
  - 判定结果 JSON（温度 / 动量 / 分位 / 相位 / 板块 / 结论 / 警告）
  - 可读摘要文本（--text）
  - 日报正文（由 AI 依据判定结果撰写）

knowledge_base:
  scripts/: 规则内核（score.py）、取数层（fetch_snapshot.py）、接口校准（calibrate.py）、阈值回测（backtest.py）
  references/: 输入契约
  methodology/: 判断规则表
  examples/: 样例输入与期望输出
  templates/: 手工填数模板
  tests/: 离线自检（无需 akshare 与网络）
  data/: 回测数据（指数日线、涨跌停缓存、回测结果）
  boundaries.md: 失效边界与数据源限制
---

# A股情绪温度方法论

> 情绪温度不是预测，是**当前市场状态的度量**。它的价值在于把"感觉"变成可复现的数字，
> 并且在数据不足时如实告诉你"我不知道"。

## 铁律：AI 不做算术

**所有数值计算必须调用 `scripts/score.py`。** 不要自己心算温度、相位、板块得分。

原因很直接：同一份数据，AI 这次算 20°、下次算 27°，方法论立刻失去可信度。
脚本是确定性的，AI 的算术不是。

## 标准流程

```
① 取数      python3 scripts/fetch_snapshot.py --date 20261207 --out snap.json
            （失败或不想装环境 → 填 templates/manual-input.json）
② 打分      python3 scripts/score.py snap.json --text
③ 解读      依据脚本输出撰写日报，必须带上 confidence、warnings、失效条件
④ 自检      对照 methodology/decision-rules.md 与 boundaries.md 逐项检查
```

⚠️ **取数必须在收盘后（15:00 之后）执行。** 涨跌家数接口返回的是盘中数据，
脚本会在 `meta.warnings` 里警告，但别等到写日报时才发现。

先跑一次离线自检确认环境正常：

```bash
python3 tests/test_pipeline.py
```

它用桩数据验证「取数 → 打分 → 降级」全链路，不需要 akshare、不需要网络。

## 环境校准（首次使用必做）

akshare 的接口名和列名会随版本变化，旧版接口可能已被移除。升级 akshare 后先跑：

```bash
python3 scripts/calibrate.py                  # 哪些接口存在
python3 scripts/calibrate.py --fetch 20261204 # 联网取样，看真实列名
```

拿到真实列名后，去 `scripts/fetch_snapshot.py` 对应的 `fetch_*` 函数里对齐 `pick()` 候选列。
**接口存在 ≠ 字段名正确**，首次使用必须对照行情软件核对数字。

## 阈值回测

阈值是经验初始值，必须用历史数据验证：

```bash
python3 scripts/backtest.py collect    # 采集涨跌停历史（可断点续传，遇限流自动停）
python3 scripts/backtest.py run --text # 回测：档位分布、相位、相关性、仓位策略
```

**回测有两个硬约束**（详见 `boundaries.md` 第一节）：

1. akshare 涨跌停池**只有最近 30 个交易日**，30 天样本不足以校准阈值，只能做方向性检查。
   每天跑一次 `collect` 让缓存逐日累积，或换同花顺 / Choice / 聚源导出更长历史。
2. **历史涨跌家数没有任何数据源**（akshare 与 Wind EDB 都没有），回测中广度因子全程缺失，
   置信度上限 75%。回测结论对广度因子不成立。

## 解读时必须遵守的四条

1. **先看 `confidence` 和 `warnings`，再看分数。** 置信度低于 60% 的温度不得作为仓位依据。
2. **必须同时报告相位。** 20° 从 60° 掉下来和从 -10° 爬上来，操作完全相反。只报温度不报相位等于没报。
3. **必须写失效条件。** 没有失效条件的判断不是判断，是许愿。
4. **禁止确定性表述。** 不说"明天一定会涨"，只说条件式判断。见 `boundaries.md` 第四节。

## 六个温度档位

| 分数 | 档位 | 信号 | 基准仓位 |
|---|---|---|---|
| ≥ 60 | 过热 | 减仓 | 1.5 成 |
| 35 ~ 60 | 活跃 | 积极 | 6.5 成 |
| 10 ~ 35 | 正常 | 中性 | 5.0 成 |
| -15 ~ 10 | 偏冷 | 谨慎 | 3.0 成 |
| -40 ~ -15 | 次冰 | 防守 | 2.0 成 |
| < -40 | 深冰 | 观望 | 1.0 成 |

相位修正：升温 +1 成、见底 +1 成、降温 -1 成、见顶 -2 成。

## 与旧四因子口径的差异

`score.py` 同时输出 `temperatureV1`（四因子旧口径，-75 ~ +95）供对照。
v2 新增了炸板率、连板晋级率、量能三个因子，广度改用中位数涨幅，涨停强度改用相对 20 日均值。

**两者的差异本身就是教学材料**：让学员对比同一份数据下 v1 和 v2 的分歧，
找出哪个因子导致了差异。这是理解 v2 为什么要这么设计的最快路径。

## 诚实边界

1. **所有阈值未经历史回测**，是经验初始值。见 `boundaries.md` 第一节。
2. 不适用于政策驱动的单日暴涨暴跌、流动性枯竭、极端缩量阴跌。
3. 连板聚集度依赖数据源的板块归属，可能偏差。
4. 持续天数需历史序列，取数脚本不抓，主线打分实际可能只用三个维度。
5. 输出的是状态描述，不是预测。

## 版本

- **1.0.0** 初始版本：六因子温度 v2、相位、分位、主线识别、仓位映射、离线自检。
  阈值未回测，主线打分依赖的 `streakDays` 需手工或 history 提供。
