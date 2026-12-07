import { NextRequest, NextResponse } from 'next/server';
import { loadReport } from '@/lib/data/report-store';
import { resolveTemperature } from '@/lib/temperature';
import type { ReportData } from '@/lib/types';

export const dynamic = 'force-dynamic';

/** 2026-11-09 → 2026.11.9 */
function dottedDate(date: string): string {
  const [y, m, d] = date.split('-');
  return `${y}.${Number(m)}.${Number(d)}`;
}

function ratioText(report: ReportData): string {
  const advance = report.summary?.advance;
  const decline = report.summary?.decline;
  if (!advance || !decline) return '涨跌家数未提供';
  return `涨 ${advance} 家 / 跌 ${decline} 家（${(advance / decline).toFixed(2)} : 1）`;
}

function maxBoardTier(report: ReportData): number {
  return report.ladder.reduce((max, item) => Math.max(max, item.tier ?? 0), 0);
}

function ladderText(report: ReportData): string {
  if (report.ladder.length === 0) return '今日没有连板梯队数据';
  const tiers = Array.from(new Set(report.ladder.map((item) => item.tier))).sort((a, b) => b - a);
  return tiers
    .map((tier) => {
      const names = report.ladder
        .filter((item) => item.tier === tier)
        .map((item) => item.stock)
        .slice(0, 6)
        .join('、');
      return `${tier} 板：${names}`;
    })
    .join('\n');
}

function alertLines(report: ReportData, positive: boolean): string {
  const items = (report.alerts ?? []).filter((alert) => alert.isPositive === positive).slice(0, 4);
  if (items.length === 0) return positive ? '今日无明显领涨方向' : '今日无明显杀跌方向';
  return items
    .map((alert) => `${alert.name} ${alert.change}（${alert.tag}）${alert.desc || ''}`.trim())
    .join('；');
}

function bullets(lines: string[]): string {
  const cleaned = lines.map((line) => line.trim()).filter(Boolean);
  if (cleaned.length === 0) return '—';
  return cleaned.map((line) => `- ${line}`).join('\n');
}

/** 马老师视角：情绪周期 + 连板梯队 + 次日计划 */
function maNote(report: ReportData): string {
  const temperature = resolveTemperature(report);
  const breakdown = temperature.breakdown ?? { ratio: 0, limitUp: 0, limitDown: 0, board: 0 };
  const summary = report.summary;
  const turnoverText = summary?.turnover ? `${(summary.turnover / 10000).toFixed(2)} 万亿` : '—';

  const strategyItems = report.strategies
    .filter((block) => block.type === 'ma')
    .flatMap((block) => block.items);

  return `# 马老师 | ${dottedDate(report.date)} 收盘笔记：${report.mainTitle.replace(/\n/g, '，')}

**核心结论：** 情绪温度 ${temperature.score} 分（${temperature.level}），${report.signal.description}

## 一、情绪温度拆解

${bullets([
  `涨跌比：${ratioText(report)}，贡献 ${breakdown.ratio.toFixed(1)} 分`,
  `涨停 ${summary?.limitUp ?? '—'} 家，贡献 ${breakdown.limitUp.toFixed(1)} 分`,
  `跌停 ${summary?.limitDown ?? '—'} 家，贡献 ${breakdown.limitDown.toFixed(1)} 分`,
  `最高连板 ${maxBoardTier(report)} 板，贡献 ${breakdown.board.toFixed(1)} 分`,
])}

## 二、盘面结构

- 成交额 ${turnoverText}，${report.subtitle}
- 领涨：${alertLines(report, true)}
- 领跌：${alertLines(report, false)}

## 三、连板梯队

${ladderText(report)}

## 四、明日交易计划

${bullets([...strategyItems, ...(report.followUp ?? [])])}

---
*本文由 data/reports/${report.date}.json 自动生成，仅供复盘参考，不构成投资建议。*`;
}

/** 钱老师视角：产业链 + 板块轮动 + 指数位置 */
function qianNote(report: ReportData): string {
  const temperature = resolveTemperature(report);
  const summary = report.summary;

  const catalystItems = [...(report.catalysts ?? []), ...(report.overseas ?? [])]
    .map((item) => item.text)
    .slice(0, 6);

  const directionItems = report.directions.flatMap((block) => block.items);
  const industryAlerts = (report.alerts ?? []).map(
    (alert) => `${alert.name} ${alert.change}，${alert.desc || alert.tag}`,
  );
  const maLines = report.movingAverages.map(
    (ma) => `${ma.name} ${ma.value}（偏离 ${ma.deviation}，${ma.status}）`,
  );

  const volumeLine = summary
    ? `资金与量能：成交 ${(summary.turnover / 10000).toFixed(2)} 万亿，涨停 ${summary.limitUp} 家、跌停 ${summary.limitDown} 家。`
    : '';

  return `# 钱多多视角 | ${dottedDate(report.date)} 收盘笔记：${report.mainTitle.replace(/\n/g, '，')}

**核心结论：** 情绪温度 ${temperature.score} 分（${temperature.level}），行业层面${temperature.score >= 50 ? '轮动活跃' : '以防守为主'}。

## 一、产业与催化

${bullets(catalystItems)}

## 二、板块异动

${bullets(industryAlerts.length > 0 ? industryAlerts : ['今日板块层面没有明显异动'])}

${volumeLine}

## 三、指数位置

${bullets(maLines)}

## 四、关注方向

${bullets(directionItems)}

---
*本文由 data/reports/${report.date}.json 自动生成，仅供复盘参考，不构成投资建议。*`;
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => ({}));
    const { teacher, date } = body as { teacher?: string; date?: string };

    if (!teacher || !date) {
      return NextResponse.json({ error: '缺少必要参数：teacher 和 date' }, { status: 400 });
    }
    if (teacher !== 'ma' && teacher !== 'qian') {
      return NextResponse.json({ error: '未知的老师类型' }, { status: 400 });
    }

    const { data: report, issues, file } = await loadReport(date);
    if (!report) {
      return NextResponse.json({ error: '未找到当日数据', issues, file }, { status: 404 });
    }

    const content = teacher === 'ma' ? maNote(report) : qianNote(report);

    return NextResponse.json({
      success: true,
      data: { teacher, date, content, timestamp: new Date().toISOString() },
    });
  } catch (error) {
    console.error('生成笔记失败:', error);
    return NextResponse.json({ error: '生成笔记失败' }, { status: 500 });
  }
}
