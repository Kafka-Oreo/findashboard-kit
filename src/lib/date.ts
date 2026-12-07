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
