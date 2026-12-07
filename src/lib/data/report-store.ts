/**
 * 数据读取层 —— 看板唯一的"数据入口"
 *
 * 设计原则：
 *   1. 页面只认「今天」，因此只需要按日期读单个文件，不做全量扫描（周报除外）；
 *   2. 文件缺失或结构非法时不抛错，返回 issues 供页面渲染引导式空态；
 *   3. 只用 Node 内置 fs，不依赖数据库，投资者把 JSON 放对位置即生效。
 *
 * 目录约定：
 *   data/reports/YYYY-MM-DD.json   当日日报（结构见 docs/data-contract.md）
 *   data/events/YYYY-MM-DD.json    当日财经事件
 */

import { promises as fs } from 'fs';
import path from 'path';
import type { DailyEvent, ReportData } from '@/lib/types';
import { isoWeekOf, shiftDate } from '@/lib/date';

export const DATA_ROOT = path.join(process.cwd(), 'data');
export const REPORT_DIR = path.join(DATA_ROOT, 'reports');
export const EVENT_DIR = path.join(DATA_ROOT, 'events');

export const REPORT_PATH_HINT = 'data/reports/YYYY-MM-DD.json';
export const EVENT_PATH_HINT = 'data/events/YYYY-MM-DD.json';

export interface LoadOutcome<T> {
  data: T | null;
  /** 为空表示读取成功；否则是要展示给使用者的问题清单 */
  issues: string[];
  /** 相对于项目根目录的文件路径，便于空态里直接显示 */
  file: string;
  exists: boolean;
}

/** 日报必填字段：缺失任意一项都会导致页面渲染出空白或错位，因此直接判定为不可用 */
const REQUIRED_FIELDS: Array<{ key: keyof ReportData; type: 'string' | 'array' | 'object' }> = [
  { key: 'date', type: 'string' },
  { key: 'dateLabel', type: 'string' },
  { key: 'weekday', type: 'string' },
  { key: 'mainTitle', type: 'string' },
  { key: 'subtitle', type: 'string' },
  { key: 'ladder', type: 'array' },
  { key: 'catalysts', type: 'array' },
  { key: 'overseas', type: 'array' },
  { key: 'metrics', type: 'array' },
  { key: 'movingAverages', type: 'array' },
  { key: 'factors', type: 'array' },
  { key: 'alerts', type: 'array' },
  { key: 'followUp', type: 'array' },
  { key: 'strategies', type: 'array' },
  { key: 'directions', type: 'array' },
  { key: 'scores', type: 'object' },
  { key: 'signal', type: 'object' },
  { key: 'charts', type: 'object' },
  { key: 'maView', type: 'object' },
  { key: 'qianView', type: 'object' },
];

const TYPE_LABEL: Record<'string' | 'array' | 'object', string> = {
  string: '字符串',
  array: '数组',
  object: '对象',
};

function typeMatches(value: unknown, type: 'string' | 'array' | 'object'): boolean {
  if (type === 'array') return Array.isArray(value);
  if (type === 'object') return typeof value === 'object' && value !== null && !Array.isArray(value);
  return typeof value === 'string' && value.length > 0;
}

export function validateReport(value: unknown): string[] {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return ['文件内容必须是一个 JSON 对象'];
  }
  const record = value as Record<string, unknown>;
  const issues: string[] = [];

  for (const field of REQUIRED_FIELDS) {
    if (record[field.key] === undefined || record[field.key] === null) {
      issues.push(`缺少必填字段 \`${field.key}\`（${TYPE_LABEL[field.type]}）`);
      continue;
    }
    if (!typeMatches(record[field.key], field.type)) {
      issues.push(`字段 \`${field.key}\` 类型应为${TYPE_LABEL[field.type]}`);
    }
  }

  // summary 可选，但一旦提供必须能支撑情绪温度计算
  if (record.summary !== undefined && record.summary !== null) {
    const summary = record.summary as Record<string, unknown>;
    const numeric = ['advance', 'decline', 'limitUp', 'limitDown'] as const;
    const missing = numeric.filter((k) => typeof summary[k] !== 'number');
    if (missing.length > 0) {
      issues.push(`\`summary\` 中 ${missing.join('、')} 应为数字，否则情绪温度无法自动计算`);
    }
  }

  return issues;
}

function validateEvents(value: unknown): { events: DailyEvent[]; issues: string[] } {
  if (Array.isArray(value)) {
    return { events: value as DailyEvent[], issues: [] };
  }
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    const events = record.events;
    if (Array.isArray(events)) {
      return { events: events as DailyEvent[], issues: [] };
    }
    return { events: [], issues: ['文件应为数组，或包含 `events` 数组的对象'] };
  }
  return { events: [], issues: ['文件内容必须是一个 JSON 数组'] };
}

async function readJson(file: string): Promise<unknown | undefined> {
  try {
    const raw = await fs.readFile(file, 'utf-8');
    return JSON.parse(raw) as unknown;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** 读取某一天的日报 */
export async function loadReport(date: string): Promise<LoadOutcome<ReportData>> {
  const file = path.join(REPORT_DIR, `${date}.json`);
  const relative = `data/reports/${date}.json`;

  let value: unknown;
  try {
    value = await readJson(file);
  } catch {
    return { data: null, issues: [`${relative} 不是合法的 JSON，请检查括号与引号`], file: relative, exists: true };
  }

  if (value === undefined) {
    return { data: null, issues: [`未找到 ${relative}`], file: relative, exists: false };
  }

  const issues = validateReport(value);
  if (issues.length > 0) {
    return { data: null, issues, file: relative, exists: true };
  }

  const report = value as ReportData;
  if (report.date !== date) {
    return {
      data: null,
      issues: [`文件内 \`date\` 为 ${report.date}，与文件名 ${date} 不一致`],
      file: relative,
      exists: true,
    };
  }

  return { data: report, issues: [], file: relative, exists: true };
}

/** 读取某一天的事件；缺失视为"今天没有事件"，不算错误 */
export async function loadEvents(date: string): Promise<LoadOutcome<DailyEvent[]>> {
  const file = path.join(EVENT_DIR, `${date}.json`);
  const relative = `data/events/${date}.json`;

  let value: unknown;
  try {
    value = await readJson(file);
  } catch {
    return { data: null, issues: [`${relative} 不是合法的 JSON`], file: relative, exists: true };
  }

  if (value === undefined) {
    return { data: null, issues: [], file: relative, exists: false };
  }

  const { events, issues } = validateEvents(value);
  return { data: events, issues, file: relative, exists: true };
}

/** 列出已有日报日期（升序），用于周报聚合 */
export async function listReportDates(): Promise<string[]> {
  try {
    const files = await fs.readdir(REPORT_DIR);
    return files
      .filter((name) => /^\d{4}-\d{2}-\d{2}\.json$/.test(name))
      .map((name) => name.replace(/\.json$/, ''))
      .sort();
  } catch {
    return [];
  }
}

/** 读取指定日期所在 ISO 周内的全部日报（周一至周日），升序 */
export async function loadReportsForWeek(date: string): Promise<ReportData[]> {
  const { start, end } = isoWeekOf(date);
  const dates = (await listReportDates()).filter((d) => d >= start && d <= end);
  const reports = await Promise.all(dates.map((d) => loadReport(d)));
  return reports.map((r) => r.data).filter((r): r is ReportData => r !== null);
}

/** 周报的展示区间标签，例如 11/3-11/9 */
export function weekRangeLabel(date: string): string {
  const { start, end } = isoWeekOf(date);
  const fmt = (d: string) => {
    const [, m, day] = d.split('-');
    return `${Number(m)}/${Number(day)}`;
  };
  return `${fmt(start)}-${fmt(end)}`;
}

/** 上一交易日（跳过周末，不含节假日）——供"上一份数据"提示使用 */
export function previousWeekday(date: string): string {
  let cursor = shiftDate(date, -1);
  while (new Date(`${cursor}T00:00:00Z`).getUTCDay() === 0 || new Date(`${cursor}T00:00:00Z`).getUTCDay() === 6) {
    cursor = shiftDate(cursor, -1);
  }
  return cursor;
}
