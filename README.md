# next-dashboard-kit

> 投资者用的**日报容器** —— Next.js 16 + shadcn/ui + ECharts
> 仓库不带任何行情内容，只呈现「今天」，数据由你自己抓取后投放到 `data/`

Apple 式极简 × Bloomberg 数据密度。双视图（今日日报 / 今日事件）、
情绪温度计、连板梯队、板块解析、事件卡片、AI 双人格对话、一键导出 PNG/JPG/PDF。

**为什么是容器**：日报天然每天一换，把它做成"内容站"必然要维护日期选择、历史归档、
月报周报。这个模板反过来——只保留一天的版式与渲染能力，其余交给你的数据管线。
放进当天的 JSON 就出当天的日报，没有就显示引导式空态并告诉你缺什么。

## 两个视图

| 视图 | 内容 | 数据来源 |
|---|---|---|
| 今日日报 | 三页式（总览 / 分析 / 策略）+ 情绪温度 + 图表 | `data/reports/<今天>.json` |
| 今日事件 | 当天的定时事件卡片（时间 / 主体 / 星级） | `data/events/<今天>.json` |

没有任何日期选择器、月份切换或历史浏览入口 —— 这是刻意的设计，不是缺失的功能。

## 🤖 让 AI 帮你搭建

复制 **[`docs/quickstart-prompt.md`](docs/quickstart-prompt.md)** 里那段 prompt 发给你的智能体，
它会自己 clone 仓库、装环境、跑通校验、出今天的第一份日报。

那份 prompt 是自包含的——智能体看不到你和别人的对话，所以每条踩坑记录都写在里面了。

## 快速开始

```bash
# 需要 Node 20+ 和 pnpm 9+
pnpm install
pnpm dev        # http://localhost:3000，首屏就是空态引导
```

首次打开会看到「今日日报尚未就绪」，并直接给出需要创建的文件路径与最小 JSON 示例。

## 每天怎么用

1. 抓取当天数据（自己的脚本、akshare、手工录入都行）。
2. 写到 `data/reports/2026-11-09.json`（结构见 [`docs/data-contract.md`](docs/data-contract.md)）。
3. 刷新页面 —— 服务端每次请求都实时读文件，**不需要重新构建**。

可选：把事件写到 `data/events/2026-11-09.json`，顶栏「今日事件」就有内容。

> 文件内的 `date` 必须与文件名一致。缺必填字段时页面不会白屏，而是列出具体缺了哪一项。

## 数据契约

完整字段表、数组元素结构、图表字段、常见错误见 **[`docs/data-contract.md`](docs/data-contract.md)**。

最小可用日报只需要：`date`、`dateLabel`、`weekday`、`mainTitle`、`subtitle`、`summary`、
`ladder`、`scores`、`signal`、`metrics`、`movingAverages`、`factors`、`alerts`、`followUp`、
`catalysts`、`overseas`、`strategies`、`directions`、`charts`、`maView`、`qianView`。
空数组合法（对应模块显示为空），字段缺失才判定为不可用。

## 情绪温度：六因子自动计算（v2）

温度计分数**不需要手写**，由 [`src/lib/temperature.ts`](src/lib/temperature.ts) 从当天数据算出，
输出区间 **-100 ~ +100**：

| 因子 | 权重 | 口径 |
|------|------|------|
| 广度 | 25 | 中位数涨幅优先（±2% 满分），缺失退化为涨跌比 |
| 涨停 | 20 | 相对 20 日均值的倍数优先，缺失退化为绝对家数 |
| 炸板 | 15 | 炸板率 = 炸板/(涨停+炸板)，25% 为零轴 |
| 连板 | 20 | 最高板高度分与 2进3 晋级率分的平均 |
| 跌停 | 10 | 跌停家数与大面股（跌幅 >7%）取更差者 |
| 量能 | 10 | 成交额 / 20 日均值的方向加权 |

**缺失因子剔除后权重重新归一**，`confidence` = 可用权重占比。
置信度低于 60% 的温度不得作为仓位依据。

除温度外还输出：**动量**（较前日变化）、**历史分位**（近 N 日百分位，需 ≥20 个样本）、
**相位**（升温 / 见顶 / 降温 / 见底 / 震荡）。同样的温度，方向不同，操作完全相反。

等级按 **+60 / +35 / +10 / -15 / -40** 六档划分（过热 / 活跃 / 正常 / 偏冷 / 次冰 / 深冰）。

```ts
import { calculateTemperatureV2, resolveTemperature } from '@/lib/temperature';

const result = calculateTemperatureV2({
  advance: 1891, decline: 3564, medianChange: -0.82,
  limitUp: 51, limitDown: 15, brokenLimit: 22, bigDropCount: 85,
  maxBoard: 5, promotion2to3: 0.42,
  turnover: 17600, turnoverMa20: 19800, limitUpMa20: 50,
});
// → { score: -8.1, level: '偏冷', confidence: 1, breakdown: {...}, missing: [] }
```

系数集中在 `WEIGHTS_V2` / `LEVELS_V2`。日报里的 `temperature.note` 会在自动结论之后追加人工解读；
需要完全手写文案时用 `temperature.tipHtml` 覆盖。

> ⚠️ **六档阈值未经历史回测**，是经验初始值。30 天样本不足以校准。
> 详见 [`skills/market-sentiment-methodology/boundaries.md`](skills/market-sentiment-methodology/boundaries.md)。

### 两套实现必须数值一致

同一套方法论有两份实现：页面用 TS（`src/lib/temperature.ts`），
方法论包用 Python（`skills/market-sentiment-methodology/scripts/score.py`）。
**改任何参数都必须同时改两处，并重跑 `npx tsx tests/crosscheck.ts`**（9 组用例）。

### v1 四因子基线

旧的四因子口径（涨跌比 / 涨停 / 跌停 / 最高连板，-75 ~ +95）保留为 `calculateTemperature`，
仅供与 v2 对照，不再作为页面主口径。同一份数据两个口径可以差 20 分以上——差异本身就是教学材料。

## 目录结构

```
├── data/                     # ★ 你的数据（默认 .gitignore，不入库）
│   ├── reports/YYYY-MM-DD.json
│   └── events/YYYY-MM-DD.json
├── docs/
│   └── data-contract.md      # ★ 数据契约（填数据前必读）
├── src/
│   ├── app/                  # 路由：/、/ai/[teacher]、/api/*
│   ├── components/           # 业务组件
│   │   ├── dashboard-shell.tsx   # 首屏壳：视图切换 + 空态 + 导出
│   │   ├── top-bar.tsx           # 只读的「今天」+ 视图切换
│   │   ├── empty-state.tsx       # 引导式空态（缺什么、放哪里、怎么写）
│   │   └── report/               # 日报模块组件（总览/分析/策略/图表）
│   ├── config/dashboard.config.ts  # ★ 站点级配置
│   └── lib/
│       ├── data/report-store.ts    # ★ 唯一数据入口（fs 读取 + 校验）
│       ├── date.ts                 # 北京时间「今天」
│       └── temperature.ts          # 四因子情绪温度
├── public/                   # 仅存图标与人设头像（无行情数据）
├── scripts/                  # 可选：Python 采集管线（akshare 参考实现）
├── skills/                   # AI 人设 Skill 包（MIT，可替换）
├── DESIGN.md                 # 设计系统与禁忌清单
└── AGENTS.md                 # AI 协作开发规范
```

## 换成你的领域

这个容器不绑定 A 股。改三个地方就能换成任意日报：

1. **站点信息**：`src/config/dashboard.config.ts` —— 站点名、导出前缀、免责声明、外部链接、模块开关。
2. **版式文案**：`src/components/report/page-*.tsx` 里的标题与栏目名。
3. **数据字段**：`src/lib/types.ts` 的 `ReportData` 与 `docs/data-contract.md` 同步调整。

温度公式这类强领域逻辑如果不需要，把 `page-overview.tsx` 里的温度区块删掉即可。

## 可选：采集脚本

`scripts/` 保留了 akshare 系列 Python 采集脚本，作为"怎么把数据变成 JSON"的参考：

```bash
pip install akshare
bash scripts/fetch_all_akshare_data.sh          # 全量采集
python3 scripts/fetch_daily_events.py 20261109  # 单日事件 → data/events/
```

这些脚本输出的是 `public/` 下的行情快照（供图表类 API 使用），日报本身需要你按契约组装；
也可以完全不使用它们，自己写任意语言的采集器。

## AI 能力（可选）

- **LLM 对话**：`.env.local` 配任意 OpenAI 兼容接口（`LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL`），
  支持 DeepSeek、豆包 Ark、通义、Ollama。未配置时 AI 路由返回友好提示，看板其余功能不受影响。
- **人设笔记**：`/ai/ma`、`/ai/qian` 由当天日报数据生成（情绪拆解、板块异动、次日计划），
  不依赖 LLM，也不会编造数字。人设定制见 `skills/` 与 `src/lib/skills/`。
- **Wind 行情注入**（可选）：配置 `WIND_API_KEY` 后，AI 对话自动注入当日客观盘面；无 key 静默降级。

## 常用命令

```bash
pnpm dev / build / start    # 开发 / 构建 / 生产
pnpm validate               # tsc + eslint + stylelint 全量检查
pnpm ts-check               # 仅类型检查
```

## 部署

- **Vercel**：导入仓库即可。注意 `data/` 需要随部署走（或挂载持久化存储），
  因为服务端按请求读取文件；纯粹的无状态平台上，"每天上传数据"应改为对象存储 + 读取适配。
- **自托管**：`pnpm build && pnpm start`（默认 3000 端口），数据目录与进程同机即可。

## License

MIT。`skills/` 下的人设包为独立授权作品（MIT, © Kafka-Oreo），保留其原 LICENSE。

## 致谢

感谢马老师、钱老师的指导，和实习生的辛勤劳动。
