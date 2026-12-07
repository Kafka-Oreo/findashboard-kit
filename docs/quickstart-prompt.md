# 一句话搭建 prompt

把下面这段**完整复制**发给你的智能体（WorkBuddy / Claude Code / Cursor 等任何能执行命令的 AI 助手）。

---

## 复制这段

```
请帮我在本地搭建一套 A 股每日情绪日报系统。

## 第一步：拉取仓库

git clone https://github.com/Kafka-Oreo/findashboard-kit.git
cd findashboard-kit

## 第二步：读文档，不要凭猜

必读，按顺序：
1. AGENTS.md            —— 项目规范与数据层铁律
2. docs/agent-setup.md  —— 环境要求、实测踩坑、每日生产流程
3. docs/data-contract.md —— 日报 JSON 字段表
4. skills/market-sentiment-methodology/SKILL.md —— 方法论入口
5. skills/market-sentiment-methodology/boundaries.md —— 失效边界（先读再信结论）

## 第三步：装环境

- Node ≥ 20，pnpm ≥ 9（**必须用 pnpm，npm 会被 preinstall 钩子拒绝**）
- Python ≥ 3.10，用 `python3 -m pip install akshare pandas`（注意 -m pip，避免装到别的解释器）
- 然后 pnpm install

## 第四步：验证环境

python3 skills/market-sentiment-methodology/tests/test_pipeline.py
python3 skills/market-sentiment-methodology/tests/test_build_report.py
npx tsx tests/crosscheck.ts

三项全通过再往下走。

## 第五步：出今天的第一份日报

**注意：必须等 A 股收盘（15:00 之后）再取数。** 盘中取到的涨跌家数不完整，不能用于正式日报。

① 取数
   python3 skills/market-sentiment-methodology/scripts/fetch_snapshot.py --date <今天YYYYMMDD> --out snap.json

② 打分（看输出，这是你写解读的唯一依据）
   python3 skills/market-sentiment-methodology/scripts/score.py snap.json --text

③ 生成骨架（12 个客观字段自动算好，8 个判断字段留 __TODO__）
   python3 skills/market-sentiment-methodology/scripts/build_report.py build snap.json

④ 撰写判断字段
   打开 data/reports/<今天>.json，把所有 __TODO__ 换成真实内容。
   写作依据：第 ② 步的输出 + skills/market-sentiment-methodology/methodology/decision-rules.md
   铁律：**不许编造任何数字**。所有数字必须来自 score.py 输出或 snapshot。
   判断字段是「解读」，不是「数据源」。

⑤ 验收（必须退出码 0）
   python3 skills/market-sentiment-methodology/scripts/build_report.py check data/reports/<今天>.json

⑥ 启动
   pnpm dev，打开 http://localhost:3000

## 遇到问题怎么办

- akshare 报限流（Push2RateLimitError）：**立刻停止，不要重试**，等 5-40 分钟。脚本已内置容错，缺失字段会记入 meta.missing 并降低置信度。
- 涨跌停池只能取最近 30 个交易日 —— 这是 akshare 硬限制，不是 bug。
- 温度置信度低于 60%：**不要把温度当仓位依据**，先补齐缺失字段。
- 温度显示「—」：说明 summary 缺失或所有因子不可用。
- 页面显示「今日日报尚未就绪」：data/reports/<今天>.json 不存在，或日期不是北京时间当天。

## 交付给我

搭好后告诉我：
1. 三项验证是否全通过
2. 今天这份日报的温度、档位、置信度、相位
3. 遇到了哪些数据源问题、怎么解决的
4. 页面是否正常显示

如果某一步卡住，**不要绕过它继续往下走** —— 把错误信息贴给我。
```

---

## 这段 prompt 为什么这样写

| 设计 | 原因 |
|---|---|
| 强制先读 5 份文档 | 智能体最常见的失败是凭猜改代码。文档里有全部实测踩坑记录 |
| 强调「必须用 pnpm」 | `preinstall: npx only-allow pnpm` 会让 `npm install` 直接失败 |
| 强调 `-m pip` | `python3` 和 `pip` 可能指向不同解释器，装了 import 不到 |
| 强调「15:00 后取数」 | 涨跌家数接口只有当日数据且盘中不完整 |
| 强调「不许编数字」 | 判断字段留白是为了让智能体解读，不是让它造数据 |
| 强调「不要绕过卡点」 | 静默跳过会让后面的步骤全部基于错误前提 |
| 要求报告三项验证 | 智能体容易声称「已完成」而实际没验证 |

## 定制这段 prompt

| 需求 | 改哪里 |
|---|---|
| 只要搭建，不出日报 | 删掉第五步，改成 `pnpm dev` 看空态 |
| 每天自动生产 | 第五步后加：把 ①-⑤ 写成脚本，配 cron 每天 16:00 跑 |
| 换数据源（不用 akshare） | 改用 `templates/manual-input.json` 手工填数，跳过 ① |
| 接自己的 LLM | 复制 `.env.example` 为 `.env.local`，填 `LLM_BASE_URL` / `LLM_API_KEY` / `LLM_MODEL` |

## 已知限制（先说清楚）

- **六档阈值未经回测**。温度的档位划分是经验初始值，30 天样本不足以校准。用它做仓位决策前，请自己验证。
- **历史涨跌家数无任何数据源**。回测中广度因子全程缺失，置信度上限 75%。
- **零轴偏冷是有意设计**。中性日算出约 0°「偏冷」是正常的——A 股涨跌家数天然偏正态下跌。
- **首日没有动量、分位、相位**。这三项需要历史温度序列，得靠每天跑一次逐日累积（分位需 ≥20 个交易日）。
