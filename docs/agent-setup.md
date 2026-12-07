# 智能体搭建指南

这份文档写给**智能体**，也写给第一次接触这个仓库的人。
目标是让「clone → 装环境 → 出第一份日报」这条路一次走通。

**这里写的每一条都是实测结论，不是推测。** 遇到问题先查这一页。

---

## 一、环境要求（硬性）

| 项 | 要求 | 不满足会怎样 |
|---|---|---|
| Node | ≥ 20 | Next.js 16 起不来 |
| pnpm | ≥ 9 | **`npm install` 会被 `preinstall: npx only-allow pnpm` 直接拒绝** |
| Python | ≥ 3.10 | `score.py` 用了 `X \| None` 类型语法 |
| akshare | 1.20.x | 接口名随版本变，旧版接口已被移除 |
| pandas | 任意 | akshare 依赖 |

### pnpm 必须先装

```bash
npm install -g pnpm        # 或 corepack enable && corepack prepare pnpm@latest --activate
pnpm --version             # 确认 ≥ 9
```

**不要用 `npm install` 或 `yarn`**——`package.json` 的 `preinstall` 钩子会失败退出。

### Python 环境：注意装到哪个解释器

这是最容易卡住的一步。**`python3` 和 `pip` 可能指向不同解释器**，装了却 import 不到。

```bash
# 先确认装到哪
python3 -c "import akshare; print(akshare.__version__)"
# 如果报 ModuleNotFoundError，说明 pip 装到了别的解释器
python3 -m pip install akshare pandas    # 用 -m pip 绑定到同一个解释器
```

Windows 上如果装了多个 Python，用 `py -0p` 列出所有解释器，或直接用绝对路径调用。

---

## 二、搭建步骤

```bash
# 1. 装依赖
pnpm install

# 2. 验证环境（不需要 akshare、不需要网络）
python3 skills/market-sentiment-methodology/tests/test_pipeline.py
python3 skills/market-sentiment-methodology/tests/test_build_report.py

# 3. 确认页面能起
pnpm dev        # http://localhost:3000，首屏是空态引导（正常）
```

首屏显示「今日日报尚未就绪」是**预期行为**——仓库不内置任何行情数据。

---

## 三、每天怎么生产一份日报

```
① 取数    python3 skills/market-sentiment-methodology/scripts/fetch_snapshot.py \
              --date 20261207 --out snap.json
② 打分    python3 skills/market-sentiment-methodology/scripts/score.py snap.json --text
③ 生成    python3 skills/market-sentiment-methodology/scripts/build_report.py build snap.json
④ 撰写    打开 data/reports/2026-12-07.json，把所有 __TODO__ 换成真实内容
⑤ 验收    python3 skills/market-sentiment-methodology/scripts/build_report.py check \
              data/reports/2026-12-07.json
⑥ 刷新    浏览器刷新即可，不需要重新构建
```

**第 ⑤ 步必须通过**（退出码 0）。它检查三件事：
20 项必填字段齐全、无 `__TODO__` 残留、判断字段内容不过短。

### 第 ④ 步是唯一需要判断的环节

生成器填好 12 个客观字段（数字全部算好），留 8 个判断字段为 `__TODO__`：

| 字段 | 要写什么 |
|---|---|
| `mainTitle` / `subtitle` | 主副标题，一句话概括当天 |
| `factors` | 影响因子，`impact` 取 `high` / `med` / `low` |
| `followUp` | 后续关注点，每条一句 |
| `catalysts` / `overseas` | 催化因素 / 海外动态，`{ text, highlight?, emoji? }` |
| `strategies` | 策略块，`type` 取 `ma` / `qian` |
| `directions` | 方向块，`type` 取 `green` / `red` / `yellow` |
| `maView` / `qianView` | 两位分析师观点，`{ title, body }`，`body` 支持 HTML |

**写作依据**：`score.py --text` 的输出（温度、相位、主线、仓位、触发与失效条件）
和 `methodology/decision-rules.md` 的 if-then 判断表。

**不许编数字**：所有数字必须来自 `score.py` 的输出或 snapshot。判断字段是「解读」，
不是「数据源」。

### 不装 Python 也能用

填 `skills/market-sentiment-methodology/templates/manual-input.json`，
从行情软件抄几个关键数字，然后跑 `score.py`（纯标准库，不需要 akshare）。

---

## 四、数据源限制（实测，akshare 1.20.70）

**这一节是本仓库最容易踩坑的地方。全部实测过。**

| 限制 | 实测表现 | 应对 |
|---|---|---|
| **涨跌停池只有最近 30 个交易日** | 取更早日期抛 `ValueError: 跌停股池只能获取最近 30 个交易日的数据` | 每天跑一次累积缓存；更长历史需换数据源 |
| **涨跌家数只有当日，且盘中不完整** | `stock_market_activity_legu()` 无日期参数，「统计日期」是盘中时间戳（如 11:30） | **收盘后（15:00 之后）再取数**，盘中数字不可用于正式日报 |
| **历史涨跌家数无任何数据源** | akshare 无历史接口；Wind EDB 搜「上涨家数/下跌家数/涨停家数」均无结果 | 回测中广度因子全程缺失，置信度上限 75% |
| **东方财富接口极易限流** | 连续调用约 5 次触发 `Push2RateLimitError`；首次约 5 分钟恢复，反复触发 40 分钟以上 | 每次调用间隔 ≥2.5s；**触发后立即停止，不要重试** |
| **接口名随版本变** | 旧版 `stock_zh_index_daily`、`stock_sector_fund_flow_rank`、`stock_market_fund_flow` 在 1.20.70 已移除 | 跑 `scripts/calibrate.py` 查当前可用接口与真实列名 |
| **接口存在 ≠ 字段名正确** | `hasattr(ak, name)` 通过，但列名可能与预期不同 | 首次使用必须对照行情软件核对数字 |

### 限流了怎么办

1. **立刻停止调用**，不要重试——重试会延长封禁时间。
2. 等 5-40 分钟。
3. `fetch_snapshot.py` 已内置字段级容错：单个接口失败不影响其他字段，
   失败项会记入 `meta.missing`，对应因子被剔除并降低 `confidence`。

### 置信度低于 60% 不要用于仓位决策

缺因子时 `score.py` 会剔除该因子并重新归一，同时降低 `confidence`。
`confidence < 0.6` 时 `warnings` 会明说「补齐前不应作为仓位依据」。
**这句话要当真。**

---

## 五、校验命令

```bash
pnpm validate                    # tsc + eslint + stylelint
npx tsx tests/crosscheck.ts      # TS 与 Python 温度数值一致性（9 组）
python3 skills/market-sentiment-methodology/tests/test_pipeline.py       # 打分内核
python3 skills/market-sentiment-methodology/tests/test_build_report.py   # 生成器
```

`tests/crosscheck.ts` 是**两份实现的一致性保证**：`src/lib/temperature.ts`（页面）
和 `scripts/score.py`（方法论包）必须算出完全相同的温度。
改任何参数都要同时改两处并重跑这个校验。

---

## 六、可选：AI 能力

复制 `.env.example` 为 `.env.local`，按需填写：

| 变量 | 作用 | 不配会怎样 |
|---|---|---|
| `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` | AI 投顾对话（任意 OpenAI 兼容接口） | AI 路由返回友好提示，其余功能不受影响 |
| `WIND_API_KEY` | AI 对话注入当日客观盘面 | 静默降级 |
| `ENABLE_EVENTS_SCHEDULER` | 每日 05:00 自动抓事件 | 不启用 |

**纯静态看板模式下全部留空即可运行。**

---

## 七、常见问题

| 现象 | 原因 |
|---|---|
| `npm install` 报错退出 | `preinstall` 强制 pnpm，改用 `pnpm install` |
| `ModuleNotFoundError: akshare` | pip 装到了别的解释器，用 `python3 -m pip` |
| 页面显示「今日日报尚未就绪」 | `data/reports/<今天>.json` 不存在，日期必须是北京时间当天 |
| 空态列出「date 与文件名不一致」 | 文件内 `date` 和文件名写了不同天 |
| 温度计显示「—」 | `summary` 缺失或所有因子均不可用 |
| 图表空白 | 对应 `charts` 子对象数组为空或长度不一致（不报错，属正常降级） |
| 周末打开是空态 | 预期行为：只呈现当天，不展示上一交易日 |
| 温度和解读对不上 | 检查 `summary` 的 v2 增量字段是否填全，缺字段会改变归一化结果 |

---

## 八、进一步阅读

| 文档 | 内容 |
|---|---|
| `docs/data-contract.md` | 日报 JSON 完整字段表 |
| `skills/market-sentiment-methodology/SKILL.md` | 方法论入口：铁律、流程、解读纪律 |
| `skills/market-sentiment-methodology/methodology/decision-rules.md` | if-then 判断表 |
| `skills/market-sentiment-methodology/boundaries.md` | **失效边界，先读这页再信结论** |
| `skills/market-sentiment-methodology/references/input-contract.md` | snapshot 输入契约与降级规则 |
