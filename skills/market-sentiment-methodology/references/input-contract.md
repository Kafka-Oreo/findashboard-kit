# 输入契约

`scripts/score.py` 只认这一种输入结构。`scripts/fetch_snapshot.py` 的输出、
`templates/manual-input.json` 的手工填写，都必须落成这个形状。

**所有字段都可缺。** 缺失的因子会被剔除、权重重新归一，并在输出里如实降低 `confidence`。
不要为了"填满"而编造数字——编造的数字会让置信度显示 100%，这比缺失更危险。

## 顶层结构

| 字段 | 类型 | 说明 |
|---|---|---|
| `meta` | object | `date`（YYYY-MM-DD）、`source`、`missing[]`、`prevTemp`（前一交易日温度，可选） |
| `breadth` | object | 市场广度 |
| `limits` | object | 涨跌停结构 |
| `volume` | object | 量能 |
| `funds` | object | 资金（当前不参与温度计算，留作扩展） |
| `indices` | array | 指数 |
| `sectors` | array | 板块 |
| `ladder` | array | 连板梯队 |
| `history` | object | 历史序列，动量/分位/相位依赖它 |

## breadth

| 字段 | 类型 | 用途 | 缺失后果 |
|---|---|---|---|
| `advance` | number | 上涨家数 | 广度因子退化或不可用 |
| `decline` | number | 下跌家数 | 同上 |
| `flat` | number | 平盘家数 | 不影响温度 |
| `medianChange` | number | **中位数涨跌幅（%）**，优先于涨跌比 | 退化为涨跌比口径，抗权重股扭曲能力下降 |

## limits

| 字段 | 类型 | 用途 | 缺失后果 |
|---|---|---|---|
| `limitUp` | number | 涨停家数 | 涨停强度、炸板率同时不可用 |
| `limitDown` | number | 跌停家数 | 跌停因子退化到大面股 |
| `brokenLimit` | number | **炸板家数**（曾涨停未封住） | 失去情绪见顶最灵敏的指标 |
| `bigDropCount` | number | 跌幅 >7% 家数（大面股） | 跌停因子只用跌停家数 |
| `maxBoard` | number | 最高连板数 | 连板因子只用晋级率 |
| `boardDistribution` | object | 连板分布，如 `{"1":31,"2":12,"3":5}` | 无法算晋级率 |
| `promotion2to3` | number | 2进3 晋级率（0~1） | 连板因子只用最高板 |

## volume

| 字段 | 类型 | 用途 |
|---|---|---|
| `turnover` | number | 成交额（**亿元**） |
| `turnoverMa20` | number | 20 日均成交额（亿元）。缺失时量能因子不可用 |
| `turnoverPrev` | number | 前一日成交额，仅展示用 |

## sectors

数组，每个元素：

| 字段 | 类型 | 用途 |
|---|---|---|
| `name` | string | 板块名 |
| `change` | number | 当日涨跌幅（%） |
| `limitUpCount` | number | 该板块涨停家数 → **连板聚集度** |
| `netInflow` | number | 主力净流入（亿元） |
| `streakDays` | number | 连续上涨天数 → 持续性 |
| `bias60` | number | 60 日乖离率（%），用于判断是否高位 |

## history

| 字段 | 类型 | 用途 |
|---|---|---|
| `temps` | number[] | 历史温度序列。**少于 20 个交易日时历史分位不可用** |
| `limitUpMa20` | number | 20 日均涨停家数，让涨停强度用相对口径 |
| `turnoverMa20` | number | 20 日均成交额 |
| `prevBoardDistribution` | object | 前一交易日连板分布，用于算晋级率 |

## 缺失降级规则

1. **单因子缺失** → 剔除该因子，剩余权重重新归一到满量程，`confidence` 下降。
2. **温度完全不可算**（所有因子都缺）→ `score: null`，`verdict.signal = "无法判定"`，绝不输出数字。
3. **动量缺失**（无 `meta.prevTemp` 且 `history.temps` 为空）→ 相位不可用。
4. **分位缺失**（`history.temps` < 20）→ 分位不可用，警告里会说明原因。
5. **板块四维部分缺失** → 该板块按可用维度归一，`confidence` 单独标注。

**读输出时先看 `confidence` 和 `warnings`，再看分数。** 置信度低于 60% 的温度不应当作仓位依据。
