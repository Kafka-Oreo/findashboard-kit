/**
 * 日期工具 —— 全站统一使用北京时间（Asia/Shanghai）
 *
 * 为什么不用 `new Date().toISOString().slice(0, 10)`：
 * toISOString 走的是 UTC，北京时间 00:00–08:00 之间会切片成"昨天"，
 * 收盘日报场景下会导致页面在凌晨显示上一交易日。
 */

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1000;

export const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

/** 北京时间的今天，格式 YYYY-MM-DD */
export function todayInShanghai(now: Date = new Date()): string {
  return new Date(now.getTime() + SHANGHAI_OFFSET_MS).toISOString().slice(0, 10);
}

/** 北京时间的当前时刻，格式 HH:mm */
export function nowTimeInShanghai(now: Date = new Date()): string {
  return new Date(now.getTime() + SHANGHAI_OFFSET_MS).toISOString().slice(11, 16);
}

/**
 * 把 YYYY-MM-DD 解析为「日历日」对象（统一按 UTC 零点，仅用于日期运算与星期计算）。
 * 报表面向的是"哪一天"这一日历概念，不涉及时刻，因此固定 UTC 零点最不容易出错。
 */
export function parseDate(dateStr: string): Date {
  return new Date(`${dateStr}T00:00:00Z`);
}

/** 日期加减，返回 YYYY-MM-DD */
export function shiftDate(dateStr: string, days: number): string {
  const d = parseDate(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function isWeekend(dateStr: string): boolean {
  const day = parseDate(dateStr).getUTCDay();
  return day === 0 || day === 6;
}

export interface DateLabel {
  /** 2026-11-09 */
  iso: string;
  /** 2026年11月9日 */
  long: string;
  /** 11月9日 */
  short: string;
  /** 周一 */
  weekday: string;
}

export function formatDateCn(dateStr: string): DateLabel {
  const d = parseDate(dateStr);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return {
    iso: dateStr,
    long: `${year}年${month}月${day}日`,
    short: `${month}月${day}日`,
    weekday: WEEKDAY_CN[d.getUTCDay()],
  };
}

export interface IsoWeekInfo {
  /** 2026-W45 */
  key: string;
  year: number;
  week: number;
  /** 周一 */
  start: string;
  /** 周日 */
  end: string;
}

/** ISO 周信息（周一为一周起点） */
export function isoWeekOf(dateStr: string): IsoWeekInfo {
  const d = parseDate(dateStr);
  // 归一到该周的周四，用于确定归属年份（ISO 8601 规则）
  const target = new Date(d.getTime());
  const dayNum = (target.getUTCDay() + 6) % 7; // 周一=0
  target.setUTCDate(target.getUTCDate() - dayNum + 3);

  const firstThursday = new Date(Date.UTC(target.getUTCFullYear(), 0, 4));
  const firstDayNum = (firstThursday.getUTCDay() + 6) % 7;
  firstThursday.setUTCDate(firstThursday.getUTCDate() - firstDayNum + 3);

  const week = 1 + Math.round((target.getTime() - firstThursday.getTime()) / (7 * 24 * 3600 * 1000));
  const year = target.getUTCFullYear();

  const start = shiftDate(dateStr, -dayNum);
  return { key: `${year}-W${String(week).padStart(2, '0')}`, year, week, start, end: shiftDate(start, 6) };
}
