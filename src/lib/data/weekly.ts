/**
 * 周报聚合 —— 由「本周已有日报」实时生成，不再有独立的周报页面或周选择器。
 *
 * 之所以放在 data 层而不是 reports 层：周报不是一份手写数据，
 * 而是对 data/reports/ 下本周 JSON 的派生视图。
 */

import type { AnalystView, LadderStep, ReportData, SignalData } from '@/lib/types';
import { resolveTemperature } from '@/lib/temperature';
import { isoWeekOf } from '@/lib/date';
import { weekRangeLabel } from './report-store';

export function buildWeeklyReport(date: string, weekReports: ReportData[]): ReportData | null {
  if (weekReports.length === 0) return null;

  const sorted = [...weekReports].sort((a, b) => a.date.localeCompare(b.date));
  const { week } = isoWeekOf(date);
  const lastReport = sorted[sorted.length - 1];

  const avgScore = Math.round(
    sorted.reduce((sum, r) => sum + resolveTemperature(r).score, 0) / sorted.length,
  );

  // 连板梯队取本周出现过的个股并集，保留首次出现时的层级描述
  const ladderMap = new Map<string, LadderStep>();
  for (const report of sorted) {
    for (const item of report.ladder) {
      if (!ladderMap.has(item.stock)) ladderMap.set(item.stock, item);
    }
  }

  const signalVerdict = avgScore >= 70 ? '偏多' : avgScore >= 40 ? '中性' : '偏空';
  const signalClass = avgScore >= 70 ? 'v-yes' : avgScore >= 40 ? 'v-caution' : 'v-no';
  const signal: SignalData = {
    verdict: signalVerdict,
    verdictClass: signalClass as SignalData['verdictClass'],
    description: `周度情绪均值 ${avgScore} 分，建议${avgScore >= 70 ? '积极操作' : avgScore >= 40 ? '波段操作' : '谨慎观望'}`,
  };

  const warmDays = sorted.filter((r) => resolveTemperature(r).score >= 50).length;
  const weeklySummary =
    `本周共 ${sorted.length} 个交易日，${warmDays} 天情绪偏暖、${sorted.length - warmDays} 天偏冷，` +
    `情绪均值 ${avgScore} 分。`;

  // 周度汇总：涨跌停与成交额按周累计，涨停率为各日算术平均
  const withSummary = sorted.filter((r) => r.summary);
  const sum = (pick: (r: ReportData) => number | undefined) =>
    withSummary.reduce((total, r) => total + (pick(r) ?? 0), 0);
  const summary = withSummary.length > 0
    ? {
        turnover: sum((r) => r.summary?.turnover),
        advance: sum((r) => r.summary?.advance),
        decline: sum((r) => r.summary?.decline),
        limitUp: sum((r) => r.summary?.limitUp),
        limitDown: sum((r) => r.summary?.limitDown),
        limitUpRate:
          withSummary.reduce((total, r) => total + (r.summary?.limitUpRate ?? 0), 0) / withSummary.length,
      }
    : undefined;

  const temperature = {
    score: avgScore,
    label: avgScore >= 70 ? '偏暖' : avgScore >= 40 ? '中性' : '偏冷',
    tipClass: (avgScore >= 70 ? 'tip-warm' : avgScore >= 40 ? 'tip-cool' : 'tip-cold') as
      | 'tip-warm'
      | 'tip-cool'
      | 'tip-cold',
    tipIcon: avgScore >= 70 ? '🔥' : avgScore >= 40 ? '⚖️' : '❄️',
    tipHtml: `本周情绪均值 <b>${avgScore}</b> 分`,
  };

  const scores = {
    emotion: {
      value: `${avgScore}`,
      color: avgScore >= 70 ? '#F6465D' : avgScore >= 40 ? '#F0B90B' : '#0ECB81',
      desc: `周均情绪${avgScore >= 60 ? '偏强' : '偏弱'}`,
    },
    signal: {
      value: signalVerdict,
      color: avgScore >= 70 ? '#F6465D' : avgScore >= 40 ? '#F0B90B' : '#0ECB81',
      desc: `建议${avgScore >= 70 ? '积极' : avgScore >= 40 ? '波段' : '观望'}`,
    },
  };

  const maView: AnalystView = {
    title: '周度复盘',
    body: `<p><b>本周总结：</b>${weeklySummary}</p><p><b>操作建议：</b>${signal.description}。</p>`,
  };
  const qianView: AnalystView = {
    title: '周度视角',
    body: `<p><b>周度视角：</b>本周市场${avgScore >= 60 ? '情绪偏强，赚钱效应较好' : '情绪偏弱，需要耐心等待'}。</p><p><b>核心逻辑：</b>关注情绪与量能变化，把握轮动节奏。</p>`,
  };

  return {
    // 用当天真实日期作为 date：页头（公历/星期/农历）按它渲染，
    // 周区间信息则放在 dateLabel 与 weekday 里，避免出现非法日期导致 2046 年之类的错位。
    date,
    dateLabel: `第${week}周`,
    weekday: weekRangeLabel(date),
    mainTitle: `本周复盘 · 第${week}周`,
    subtitle: weeklySummary,
    summary,
    ladder: Array.from(ladderMap.values()),
    temperature,
    scores,
    catalysts: sorted.flatMap((r) => r.catalysts).slice(0, 5),
    overseas: sorted.flatMap((r) => r.overseas).slice(0, 3),
    metrics: lastReport.metrics,
    movingAverages: lastReport.movingAverages,
    factors: lastReport.factors,
    signal,
    fundNote: `本周市场${avgScore >= 60 ? '偏强运行' : '震荡调整'}，建议${avgScore >= 70 ? '积极操作' : avgScore >= 40 ? '波段操作' : '谨慎观望'}。`,
    alerts: lastReport.alerts,
    followUp: Array.from(new Set(sorted.flatMap((r) => r.followUp))).slice(0, 5),
    maView,
    qianView,
    strategies: lastReport.strategies,
    directions: lastReport.directions,
    charts: lastReport.charts,
  };
}
