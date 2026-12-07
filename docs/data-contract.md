# 数据契约

本模板是一个**空容器**：页面只呈现「今天」，内容全部来自你放进 `data/` 的 JSON。
本文是唯一需要照着填的文档，字段与 `src/lib/types.ts` 中的 `ReportData` 一一对应。

- 时区：全部按**北京时间（Asia/Shanghai）**判定「今天」。
- 文件名：`data/reports/2026-11-09.json`、`data/events/2026-11-09.json`，日期即当天。
- 校验：缺必填字段或 `date` 与文件名不一致时，页面不会白屏，而是显示空态并逐条列出问题。
- 读取时机：每次请求实时读文件，放好文件**刷新即可**，不需要重新构建。

---

## 一、日报 `data/reports/YYYY-MM-DD.json`

### 1. 必填字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `date` | string | 必须与文件名一致，如 `2026-11-09` |
| `dateLabel` | string | 展示用短日期，如 `11月9日` |
| `weekday` | string | 星期，如 `周一` |
| `mainTitle` | string | 主标题；允许 `\n` 换行，会在标题区呈现两行 |
| `subtitle` | string | 副标题，通常写成交量、涨停家数等摘要 |
| `summary` | object | 市场摘要，见下；**缺它会失去情绪温度自动计算** |
| `ladder` | array | 连板梯队，见下 |
| `scores` | object | 两个大分数卡，见下 |
| `signal` | object | 信号结论，见下 |
| `metrics` | array | 指标块组 |
| `movingAverages` | array | 均线偏离表 |
| `factors` | array | 影响因子 |
| `alerts` | array | 板块异动 / 避雷提醒 |
| `followUp` | string[] | 后续关注点 |
| `catalysts` | array | 催化因素 |
| `overseas` | array | 海外 / 外围市场 |
| `strategies` | array | 策略块 |
| `directions` | array | 方向块 |
| `charts` | object | 图表数据，见第五节 |
| `maView` / `qianView` | object | 两位分析师的观点正文，`{ "title", "body" }`，`body` 支持 HTML |

### 2. 可选字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `temperature` | object | 人工覆盖温度文案；`note` 追加解读，`tipHtml` 完全替换结论。分数仍由 `summary`+`ladder` 自动算 |
| `sectorDistribution` | object | 板块分布矩阵（`sectors` + `rows`） |
| `riskWarnings` | array | 风险提示块 |
| `institutional` | object | 机构观点（推荐列表 / 行业关注 / 总结） |
| `ma60Deviation` 等 | number | 各指数 MA60 偏离百分比 |
| `upcomingEvents` / `globalEvents` | object / array | 事件与全球市场动态 |

### 3. `summary` —— 情绪温度的原料

```json
{ "turnover": 17600, "advance": 1891, "decline": 3564,
  "limitUp": 51, "limitDown": 15, "limitUpRate": 1.2 }
```

`turnover` 单位是**亿元**（17600 = 1.76 万亿）。温度只用 `advance` / `decline` / `limitUp` / `limitDown`，
外加 `ladder` 里的最高 `tier`，四个因子加权后落在 **-75 ~ +95**：

| 因子 | 公式 | 量程 |
|---|---|---|
| 涨跌比 | `(上涨 - 下跌) / (上涨 + 下跌) × 45` | -45 ~ +45 |
| 涨停家数 | `min(涨停 / 2, 30)` | 0 ~ +30 |
| 跌停家数 | `-min(跌停 / 2, 30)` | -30 ~ 0 |
| 最高连板 | `min(连板 × 4, 20)` | 0 ~ +20 |

系数集中在 `src/lib/temperature.ts` 的 `TEMPERATURE_WEIGHTS`，需要调手感只改这一处。

### 4. 常用数组元素结构

```json
// ladder（连板梯队）
{ "height": "5板", "label": "高度", "stock": "示例股份", "tier": 5, "sector": "机器人" }

// catalysts / overseas
{ "text": "央行公开市场净投放 2000 亿", "highlight": "净投放", "emoji": "🏦" }

// metrics
{ "label": "成交额", "value": "1.76 万亿", "note": "缩量 3706 亿",
  "bar": { "percent": 62, "color": "#F0B90B" } }

// movingAverages
{ "name": "沪指", "value": 3858, "deviation": "+0.9%",
  "devColor": "text-[#F6465D]", "status": "MA60 上方" }

// factors（impact: high | med | low）
{ "name": "量能", "impact": "high" }

// alerts
{ "name": "算力", "change": "-3.1%", "isPositive": false,
  "tag": "领跌", "desc": "高位补跌", "bias60": -6.2, "starRating": 3 }

// strategies（type: ma | qian）
{ "title": "短线策略", "type": "ma", "items": ["降低仓位至三成"] }

// directions（type: green | red | yellow）
{ "title": "关注方向", "type": "green", "items": ["机器人"] }

// scores
{ "emotion": { "value": "20", "color": "#0ECB81", "desc": "偏冷" },
  "signal":  { "value": "谨慎", "color": "#F0B90B", "desc": "控制仓位" } }

// signal（verdictClass: v-no | v-caution | v-yes）
{ "verdict": "谨慎", "verdictClass": "v-caution", "description": "缩量反弹持续性存疑" }
```

### 5. `charts` —— 图表

每个子对象都是「各轴数组等长」的形式，缺哪个就少画一张图，不会报错。

| 键 | 结构 | 对应图表 |
|---|---|---|
| `thermoHistory` | `dates[]`, `temps[]` | 情绪温度历史曲线 |
| `kline` | `dates[]`, `data[][]`（`[开, 收, 低, 高]`） | K 线 |
| `volumePrice` | `dates[]`, `prices[]`, `volumes[]`, `upDownDiff[]?` | 量价 |
| `intraday` | `times[]`, `prices[]`, `prevClose` | 分时 |
| `sectors` | `names[]`, `changes[]` | 板块涨跌 |
| `funds` | `dates[]`, `values[]` | 资金流 |
| `limits` | `dates[]`, `up[]`, `down[]`, `temps[]` | 涨停跌停 + 温度 |
| `match` | `names[]`, `values[]` | 指数涨跌对比 |

扩展图表（可选）：`sectorFlowTrend`、`limitVsFund`、`indexVolumes`、`ladderHistory`、`intradaySectors`、`sectorDistribution`。

---

## 二、事件 `data/events/YYYY-MM-DD.json`

数组，或 `{ "events": [...] }`：

```json
[
  {
    "time": "09:30",
    "title": "中国 10 月 CPI / PPI 公布",
    "importance": "high",
    "source": "国家统计局",
    "description": "市场预期 CPI 同比 +0.2%"
  }
]
```

`importance` 取 `high` / `medium` / `low`。文件不存在不算错误——「今天没有事件」是正常状态。

---

## 三、周报

没有单独的周报文件。周报由**本周（周一至周日）已有的日报**自动聚合：
情绪均值、连板并集、催化汇总。本周一份日报都没有时，周报视图显示空态。

---

## 四、常见问题

| 现象 | 原因 |
|---|---|
| 页面显示「今日日报尚未就绪」 | 没有 `data/reports/<今天>.json`；文件名日期必须是北京时间当天 |
| 空态里列出「文件内 `date` 与文件名不一致」 | 两处日期写成不同天 |
| 温度计不显示或显示「—」 | `summary` 里 `advance`/`decline`/`limitUp`/`limitDown` 缺失或不是数字 |
| 图表空白 | 对应 `charts` 子对象的数组为空或长度不一致 |
| 周末打开是空态 | 预期行为：只呈现当天，不展示上一交易日 |
