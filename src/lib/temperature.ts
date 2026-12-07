/**
 * 市场情绪温度计算
 * ------------------------------------------------------------------
 * 两套口径并存：
 *
 *   v2（主口径，六因子，-100 ~ +100）
 *     广度 25 / 涨停 20 / 炸板 15 / 连板 20 / 跌停 10 / 量能 10
 *     每个因子先归一到 -1 ~ +1，再按权重加权；缺失因子剔除后权重重新归一，
 *     并如实降低 confidence。量程由 WEIGHTS_V2 归一后乘回 100 保证。
 *
 *   v1（基线，四因子，-75 ~ +95）
 *     涨跌比 / 涨停家数 / 跌停家数 / 最高连板。仅供与 v2 对照，
 *     用于看清差异来自哪个因子，不再作为页面主口径。
 *
 * v2 相对 v1 补了三个最灵敏的因子：
 *   - 炸板率：情绪见顶最锋利的指标，v1 完全没有
 *   - 连板晋级率：比连板高度更能反映接力意愿
 *   - 量能：放量上涨与缩量下跌性质完全不同，v1 完全没有
 * 并修正两处口径缺陷：
 *   - 涨停用「相对 20 日均值的倍数」而非绝对家数（市场扩容后不可比）
 *   - 广度用「中位数涨幅」而非等权涨跌比（避免权重股掩盖真实赚钱效应）
 *
 * 全部参数集中在 WEIGHTS_V2 / LEVELS_V2 / PHASE_*，调参只改这几处。
 *
 * ⚠️ 阈值未回测：LEVELS_V2 的六档划分是经验初始值，未经历史数据验证。
 * 见 skills/market-sentiment-methodology/boundaries.md 第一节。
 */

import type { LadderStep, ReportData } from './types';

// ------------------------------------------------------------------
// 参数区
// ------------------------------------------------------------------

/** v2 六因子权重，总和必须为 100 */
export const WEIGHTS_V2 = {
  /** 市场广度（中位数涨幅优先，退化到涨跌比） */
  breadth: 25,
  /** 涨停强度（相对 20 日均值优先，退化到绝对家数） */
  limitUp: 20,
  /** 炸板率 */
  broken: 15,
  /** 连板高度 + 晋级率 */
  board: 20,
  /** 跌停 / 大面股 */
  limitDown: 10,
  /** 量能（方向加权） */
  volume: 10,
} as const;

/**
 * v2 六档阈值（-100 ~ +100），从高到低。
 * 注意「正常」档是 +10 ~ +35，零轴 0° 落在「偏冷」——这是有意设计：
 * A 股涨跌家数天然偏正态下跌，情绪的中性点本就偏冷。
 */
export const LEVELS_V2: ReadonlyArray<{ threshold: number; level: TemperatureLevel }> = [
  { threshold: 60, level: '过热' },
  { threshold: 35, level: '活跃' },
  { threshold: 10, level: '正常' },
  { threshold: -15, level: '偏冷' },
  { threshold: -40, level: '次冰' },
];

/** 相位判定阈值 */
export const PHASE_DELTA = 8;
export const PHASE_HOT = 60;
export const PHASE_COLD = -40;

/** 历史分位所需最小样本 */
export const PERCENTILE_MIN_SAMPLES = 20;

/** v1 基线参数（仅供对照） */
export const TEMPERATURE_WEIGHTS = {
  ratioMax: 45,
  limitUpMax: 30,
  limitUpPer: 2,
  limitDownMax: 30,
  limitDownPer: 2,
  boardMax: 20,
  boardPer: 4,
  scoreMin: -80,
  scoreMax: 100,
} as const;

// ------------------------------------------------------------------
// 类型
// ------------------------------------------------------------------

export type TemperatureLevel = '过热' | '活跃' | '正常' | '偏冷' | '次冰' | '深冰';

/** 与 src/app/globals.css 中的温度配色类保持一致 */
export type TemperatureTipClass =
  | 'tip-hot'
  | 'tip-warm'
  | 'tip-normal'
  | 'tip-cool'
  | 'tip-cold'
  | 'tip-frozen';

export type PhaseValue = '升温' | '见顶' | '降温' | '见底' | '震荡';

export type FactorKey = keyof typeof WEIGHTS_V2;

/** v2 的输入：全部来自 summary（+ ladder 的最高连板） */
export interface TemperatureInputV2 {
  advance?: number;
  decline?: number;
  medianChange?: number;
  limitUp?: number;
  limitDown?: number;
  brokenLimit?: number;
  bigDropCount?: number;
  maxBoard: number;
  promotion2to3?: number;
  turnover?: number;
  turnoverMa20?: number;
  limitUpMa20?: number;
}

/** 单个因子的得分明细 */
export interface FactorDetail {
  /** 归一后得分，-100 ~ +100；null 表示该因子缺失被剔除 */
  score: number | null;
  /** 权重 */
  weight: number;
  /** 对总分的贡献（score × weight / 100）；null 表示缺失 */
  contribution: number | null;
  /** 人类可读的说明 */
  note: string;
}

export type TemperatureBreakdownV2 = Record<FactorKey, FactorDetail>;

/** v1 的四因子明细，保留供对照 */
export interface TemperatureBreakdown {
  ratio: number;
  limitUp: number;
  limitDown: number;
  board: number;
}

export interface TemperatureResultV2 {
  /** v2 温度，-100 ~ +100；null 表示所有因子均缺失 */
  score: number | null;
  level: TemperatureLevel | null;
  /** 可用权重占比，0 ~ 1。低于 0.6 不应作为仓位依据 */
  confidence: number;
  breakdown: TemperatureBreakdownV2;
  missing: FactorKey[];
  /** 所有因子缺失时的说明 */
  note: string | null;
}

export interface TemperatureResult {
  score: number;
  breakdown: TemperatureBreakdown;
  level: TemperatureLevel;
  tipClass: TemperatureTipClass;
  tipIcon: string;
  color: string;
  label: string;
  summary: string;
}

// ------------------------------------------------------------------
// 工具函数
// ------------------------------------------------------------------

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, value));

/** 保留 1 位小数，避免 -0 这类显示 */
const round1 = (value: number) => {
  const r = Math.round(value * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
};

/** 转数字；非数字、NaN、Infinity、null、布尔一律返回 null（表示"缺失"） */
const num = (value: unknown): number | null => {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : null;
};

/** 与 Python 版 num() 对齐：v1 口径把非正数也当 0 */
const numOrZero = (value: unknown) => {
  const n = num(value);
  return n !== null && n > 0 ? n : 0;
};

// ------------------------------------------------------------------
// v2 单因子打分：每个因子返回 [得分 -1~+1 或 null, 说明]
// ------------------------------------------------------------------

/** 广度：中位数涨幅优先（更抗权重股扭曲），缺失时退化为涨跌比 */
function factorBreadth(input: TemperatureInputV2): [number | null, string] {
  const median = num(input.medianChange);
  if (median !== null) {
    // ±2% 的中位数涨跌幅即视为满分/零分
    return [clamp(median / 2.0, -1, 1), `中位数涨幅 ${median >= 0 ? '+' : ''}${median.toFixed(2)}%`];
  }

  const adv = num(input.advance);
  const dec = num(input.decline);
  if (adv === null || dec === null || adv + dec <= 0) {
    return [null, '缺少涨跌家数'];
  }
  const ratio = (adv - dec) / (adv + dec);
  return [clamp(ratio, -1, 1), `涨跌比 ${ratio >= 0 ? '+' : ''}${ratio.toFixed(2)}（上涨 ${adv.toFixed(0)} / 下跌 ${dec.toFixed(0)}）`];
}

/** 涨停强度：相对 20 日均值的倍数优先，缺失时退化为绝对家数 */
function factorLimitUp(input: TemperatureInputV2): [number | null, string] {
  const limitUp = num(input.limitUp);
  if (limitUp === null) return [null, '缺少涨停家数'];

  const ma20 = num(input.limitUpMa20);
  if (ma20 !== null && ma20 > 0) {
    const rel = limitUp / ma20;
    // 2 倍均值满分，0.5 倍零分
    return [clamp(rel - 1.0, -1, 1), `涨停 ${limitUp.toFixed(0)} 家 = 20 日均值 ${ma20.toFixed(0)} 的 ${rel.toFixed(2)} 倍`];
  }

  // 退化口径：30 家为零轴，60 家满分
  return [clamp((limitUp - 30) / 30, -1, 1), `涨停 ${limitUp.toFixed(0)} 家（绝对口径，30 家为零轴）`];
}

/** 炸板率：炸板 / (涨停 + 炸板)。25% 为零轴，越低越热 */
function factorBroken(input: TemperatureInputV2): [number | null, string] {
  const limitUp = num(input.limitUp);
  const broken = num(input.brokenLimit);
  if (limitUp === null || broken === null || limitUp + broken <= 0) {
    return [null, '缺少炸板数据'];
  }

  const rate = broken / (limitUp + broken);
  const score = clamp((0.25 - rate) / 0.25, -1, 1);
  return [score, `炸板率 ${(rate * 100).toFixed(1)}%（${broken.toFixed(0)} 炸 / ${(limitUp + broken).toFixed(0)} 触及涨停）`];
}

/** 连板：最高板高度分 与 2进3 晋级率分 的平均 */
function factorBoard(input: TemperatureInputV2): [number | null, string] {
  const parts: number[] = [];
  const notes: string[] = [];

  const maxBoard = num(input.maxBoard);
  if (maxBoard !== null) {
    // 3 板为零轴，6 板满分
    parts.push(clamp((maxBoard - 3) / 3, -1, 1));
    notes.push(`最高 ${maxBoard.toFixed(0)} 板`);
  }

  const promo = num(input.promotion2to3);
  if (promo !== null) {
    // 2进3 晋级率 35% 为零轴，70% 满分
    parts.push(clamp((promo - 0.35) / 0.35, -1, 1));
    notes.push(`2进3 晋级率 ${(promo * 100).toFixed(0)}%`);
  }

  if (parts.length === 0) return [null, '缺少连板数据'];
  return [parts.reduce((a, b) => a + b, 0) / parts.length, notes.join('、')];
}

/** 跌停 / 大面股：取两者中更差的一项，40 家跌停记满分负分 */
function factorLimitDown(input: TemperatureInputV2): [number | null, string] {
  const candidates: number[] = [];
  const notes: string[] = [];

  const limitDown = num(input.limitDown);
  if (limitDown !== null) {
    candidates.push(-clamp(limitDown / 40, 0, 1));
    notes.push(`跌停 ${limitDown.toFixed(0)} 家`);
  }

  const bigDrop = num(input.bigDropCount);
  if (bigDrop !== null) {
    candidates.push(-clamp(bigDrop / 150, 0, 1));
    notes.push(`跌幅 >7% 共 ${bigDrop.toFixed(0)} 家`);
  }

  if (candidates.length === 0) return [null, '缺少跌停数据'];
  return [Math.min(...candidates), notes.join('、')];
}

/**
 * 量能：方向加权。
 * 放量放大方向（放量上涨加分、放量下跌扣分）；
 * 缩量反向小幅修正（缩量上涨=反弹无量，扣分；缩量下跌=抛压衰竭，小幅加分）。
 */
function factorVolume(input: TemperatureInputV2): [number | null, string] {
  const turnover = num(input.turnover);
  if (turnover === null) return [null, '缺少成交额'];

  const ma20 = num(input.turnoverMa20);
  if (ma20 === null || ma20 <= 0) return [null, '缺少 20 日均成交额'];

  const adv = num(input.advance) ?? 0;
  const dec = num(input.decline) ?? 0;
  const direction = adv > dec ? 1 : dec > adv ? -1 : 0;

  const rel = turnover / ma20;
  const magnitude =
    rel >= 1
      ? clamp((rel - 1) / 0.3, 0, 1)
      : -0.5 * clamp((1 - rel) / 0.3, 0, 1);

  return [
    clamp(magnitude * direction, -1, 1),
    `成交 ${turnover.toFixed(0)} 亿 = 20 日均值 ${ma20.toFixed(0)} 的 ${rel.toFixed(2)} 倍（${rel >= 1 ? '放量' : '缩量'}）`,
  ];
}

const FACTORS_V2: Record<FactorKey, (input: TemperatureInputV2) => [number | null, string]> = {
  breadth: factorBreadth,
  limitUp: factorLimitUp,
  broken: factorBroken,
  board: factorBoard,
  limitDown: factorLimitDown,
  volume: factorVolume,
};

/** 档位判定：从高到低找第一个 score >= threshold 的档 */
export function levelOfV2(score: number): TemperatureLevel {
  for (const { threshold, level } of LEVELS_V2) {
    if (score >= threshold) return level;
  }
  return '深冰';
}

// ------------------------------------------------------------------
// v2 温度主函数
// ------------------------------------------------------------------

/**
 * 六因子加权，输出 -100 ~ +100。缺失因子剔除后权重重新归一。
 * 与 skills/market-sentiment-methodology/scripts/score.py 的 temperature_v2 逐参数对齐。
 */
export function calculateTemperatureV2(input: TemperatureInputV2): TemperatureResultV2 {
  const breakdown = {} as TemperatureBreakdownV2;
  const missing: FactorKey[] = [];
  let availableWeight = 0;
  let weightedSum = 0;
  const totalWeight = Object.values(WEIGHTS_V2).reduce((a, b) => a + b, 0);

  for (const key of Object.keys(WEIGHTS_V2) as FactorKey[]) {
    const weight = WEIGHTS_V2[key];
    const [score, note] = FACTORS_V2[key](input);

    if (score === null) {
      breakdown[key] = { score: null, weight, contribution: null, note };
      missing.push(key);
      continue;
    }

    const contribution = score * weight;
    weightedSum += contribution;
    availableWeight += weight;
    breakdown[key] = {
      score: round1(score * 100),
      weight,
      contribution: round1(contribution),
      note,
    };
  }

  if (availableWeight <= 0) {
    return {
      score: null,
      level: null,
      confidence: 0,
      breakdown,
      missing,
      note: '所有因子均缺失，无法计算温度',
    };
  }

  // 归一后必须乘回 100 —— weighted_sum 的量纲是「权重分」，除以 availableWeight
  // 后落到 [-1, +1]，与 LEVELS_V2 / PHASE_HOT 等阈值（-100 ~ +100）不一致。
  const score = (weightedSum / availableWeight) * 100;

  return {
    score: round1(score),
    level: levelOfV2(score),
    confidence: Math.round((availableWeight / totalWeight) * 100) / 100,
    breakdown,
    missing,
    note: null,
  };
}

// ------------------------------------------------------------------
// v1 基线（仅供对照）
// ------------------------------------------------------------------

/** v1 档位划分：与温度计刻度（+75/+50/+25/0/-25）一一对应 */
export function getTemperatureLevel(score: number): {
  level: TemperatureLevel;
  tipClass: TemperatureTipClass;
  tipIcon: string;
  color: string;
  summary: string;
} {
  if (score >= 75) {
    return {
      level: '过热',
      tipClass: 'tip-hot',
      tipIcon: '🔴',
      color: '#991b1b',
      summary: '市场极度亢奋，涨停与连板高度共振，注意追高风险',
    };
  }
  if (score >= 50) {
    return {
      level: '活跃',
      tipClass: 'tip-warm',
      tipIcon: '🟠',
      color: '#ef4444',
      summary: '情绪活跃，赚钱效应较好，可积极参与主线',
    };
  }
  if (score >= 25) {
    return {
      level: '正常',
      tipClass: 'tip-normal',
      tipIcon: '🟡',
      color: '#eab308',
      summary: '多空相对均衡，情绪平稳，结构性机会为主',
    };
  }
  if (score >= 0) {
    return {
      level: '偏冷',
      tipClass: 'tip-cool',
      tipIcon: '🟢',
      color: '#22c55e',
      summary: '情绪转弱，赚钱效应回落，宜控制仓位',
    };
  }
  if (score >= -25) {
    return {
      level: '次冰',
      tipClass: 'tip-cold',
      tipIcon: '🔵',
      color: '#3b82f6',
      summary: '市场低迷，跌停占优，等待企稳信号',
    };
  }
  return {
    level: '深冰',
    tipClass: 'tip-frozen',
    tipIcon: '❄️',
    color: '#1e40af',
    summary: '市场恐慌，风险偏好极低，以观望为主',
  };
}

/**
 * v1 四因子基线（-75 ~ +95），仅供与 v2 对照。
 * @deprecated 页面主口径已切到 v2，此函数仅用于展示差异。
 */
export function calculateTemperature(input: {
  limitUp: number;
  limitDown: number;
  upCount: number;
  downCount: number;
  maxBoard: number;
}): TemperatureResult {
  const limitUp = numOrZero(input.limitUp);
  const limitDown = numOrZero(input.limitDown);
  const upCount = numOrZero(input.upCount);
  const downCount = numOrZero(input.downCount);
  const maxBoard = numOrZero(input.maxBoard);

  const w = TEMPERATURE_WEIGHTS;

  const total = upCount + downCount;
  const ratioRaw = total > 0 ? ((upCount - downCount) / total) * w.ratioMax : 0;
  const ratio = round1(clamp(ratioRaw, -w.ratioMax, w.ratioMax));
  const limitUpScore = round1(Math.min(limitUp / w.limitUpPer, w.limitUpMax));
  const limitDownScore = round1(-Math.min(limitDown / w.limitDownPer, w.limitDownMax));
  const boardScore = round1(Math.min(maxBoard * w.boardPer, w.boardMax));

  const raw = ratio + limitUpScore + limitDownScore + boardScore;
  const score = Math.round(clamp(raw, w.scoreMin, w.scoreMax));
  const meta = getTemperatureLevel(score);

  return {
    score,
    breakdown: { ratio, limitUp: limitUpScore, limitDown: limitDownScore, board: boardScore },
    label: `${score}° ${meta.level}`,
    ...meta,
  };
}

/** 从连板梯队数据中取最高连板数（tier 字段，首板为 1） */
export function getMaxBoard(ladder?: LadderStep[]): number {
  if (!ladder || ladder.length === 0) return 0;
  return ladder.reduce((max, step) => {
    const tier = numOrZero(step?.tier);
    return tier > max ? tier : max;
  }, 0);
}

// ------------------------------------------------------------------
// 动量 / 分位 / 相位
// ------------------------------------------------------------------

export interface MomentumResult {
  value: number | null;
  prev: number | null;
  available: boolean;
  reason: string | null;
}

export interface PercentileResult {
  /** 0 ~ 1，历史分位 */
  value: number | null;
  window: number;
  available: boolean;
  reason: string | null;
}

export interface PhaseResult {
  value: PhaseValue | null;
  available: boolean;
  reason: string | null;
}

export function calculateMomentum(
  current: number | null,
  prevTemp?: number,
  history?: number[],
): MomentumResult {
  if (current === null) {
    return { value: null, prev: null, available: false, reason: '当日温度不可用' };
  }

  let prev = num(prevTemp);
  if (prev === null && Array.isArray(history) && history.length > 0) {
    const last = num(history[history.length - 1]);
    if (last !== null) prev = last;
  }
  if (prev === null) {
    return { value: null, prev: null, available: false, reason: '缺少前一交易日温度' };
  }

  return { value: round1(current - prev), prev: round1(prev), available: true, reason: null };
}

export function calculatePercentile(
  current: number | null,
  history?: number[],
): PercentileResult {
  if (current === null) {
    return { value: null, window: 0, available: false, reason: '当日温度不可用' };
  }

  const temps = Array.isArray(history)
    ? history.map((v) => num(v)).filter((v): v is number => v !== null)
    : [];
  const window = temps.length;

  if (window < PERCENTILE_MIN_SAMPLES) {
    return {
      value: null,
      window,
      available: false,
      reason: `历史样本 ${window} 个，少于所需的 ${PERCENTILE_MIN_SAMPLES} 个交易日`,
    };
  }

  const below = temps.filter((t) => t < current).length;
  return { value: Math.round((below / window) * 1000) / 1000, window, available: true, reason: null };
}

/** 相位：同样的温度，方向不同，操作完全相反 */
export function calculatePhase(temp: TemperatureResultV2, mom: MomentumResult): PhaseResult {
  if (temp.score === null) {
    return { value: null, available: false, reason: '当日温度不可用' };
  }
  if (!mom.available || mom.value === null) {
    return { value: null, available: false, reason: mom.reason };
  }

  const delta = mom.value;
  let value: PhaseValue;
  if (temp.score >= PHASE_HOT && delta <= 0) {
    value = '见顶';
  } else if (temp.score <= PHASE_COLD && delta >= 0) {
    value = '见底';
  } else if (delta >= PHASE_DELTA) {
    value = '升温';
  } else if (delta <= -PHASE_DELTA) {
    value = '降温';
  } else {
    value = '震荡';
  }

  return { value, available: true, reason: null };
}

// ------------------------------------------------------------------
// 页面渲染
// ------------------------------------------------------------------

/** v2 档位 → 温度计配色 */
function metaOfV2(level: TemperatureLevel) {
  // v2 的「正常」对应温度计的 tip-normal，档位名与 v1 一致，可直接复用
  return getTemperatureLevel(
    level === '过热' ? 75 : level === '活跃' ? 50 : level === '正常' ? 25 : level === '偏冷' ? 0 : level === '次冰' ? -25 : -30,
  );
}

/** 生成 v2 温度解读文案 */
export function buildTemperatureTipHtmlV2(
  result: TemperatureResultV2,
  mom: MomentumResult,
  pct: PercentileResult,
  ph: PhaseResult,
  note?: string,
): string {
  if (result.score === null || result.level === null) {
    return result.note ?? '情绪温度无法计算：所有因子均缺失。';
  }

  const meta = metaOfV2(result.level);
  const sign = (v: number) => (v > 0 ? `+${v}` : `${v}`);

  const parts: string[] = [];
  for (const key of Object.keys(WEIGHTS_V2) as FactorKey[]) {
    const item = result.breakdown[key];
    if (item.score === null) continue;
    const label = FACTOR_LABEL[key];
    parts.push(`${label} <b>${sign(item.score)}</b>`);
  }

  let html =
    `情绪温度 <b>${result.score}°，处于${result.level}区间${meta.tipIcon}</b>（${meta.summary}）。` +
    `分项：${parts.join('、')}。`;

  if (ph.available && ph.value) {
    html += `<br>相位 <b>${ph.value}</b>（较前日 ${sign(mom.value ?? 0)}°）。`;
  }
  if (pct.available && pct.value !== null) {
    html += `历史分位 <b>${(pct.value * 100).toFixed(0)}%</b>（近 ${pct.window} 个交易日）。`;
  }
  if (result.confidence < 1) {
    const missing = result.missing.map((k) => FACTOR_LABEL[k]).join('、');
    html += `<br><b>置信度 ${(result.confidence * 100).toFixed(0)}%</b>，缺失因子：${missing}。补齐前不应作为仓位依据。`;
  }

  if (note) html += `<br>${note}`;
  return html;
}

const FACTOR_LABEL: Record<FactorKey, string> = {
  breadth: '广度',
  limitUp: '涨停',
  broken: '炸板',
  board: '连板',
  limitDown: '跌停',
  volume: '量能',
};

/** 页面最终渲染用的温度块 */
export interface ResolvedTemperature {
  score: number;
  label: string;
  tipClass: TemperatureTipClass;
  tipIcon: string;
  tipHtml: string;
  level: TemperatureLevel;
  breakdown?: TemperatureBreakdown;
  /** v2 因子明细（页面主口径） */
  breakdownV2?: TemperatureBreakdownV2;
  /** v2 置信度 0~1 */
  confidence?: number;
  /** 动量（较前日的温度变化） */
  momentum?: MomentumResult;
  /** 历史分位 */
  percentile?: PercentileResult;
  /** 相位 */
  phase?: PhaseResult;
  /** v1 基线分数，仅供对照 */
  v1Score?: number;
}

/**
 * 解析一份日报的温度（页面唯一入口）：
 * - summary 存在时一律按 v2 六因子自动计算；连板高度取自 ladder 的最大 tier。
 * - summary 缺失时回退到报告里手填的温度字段（兼容旧数据）。
 */
export function resolveTemperature(
  report: Pick<ReportData, 'summary' | 'ladder' | 'temperature'>,
): ResolvedTemperature {
  const summary = report.summary;
  const manual = report.temperature;

  if (summary && (summary.advance || summary.decline || summary.limitUp || summary.limitDown)) {
    const maxBoard = getMaxBoard(report.ladder);
    const input: TemperatureInputV2 = {
      advance: summary.advance,
      decline: summary.decline,
      medianChange: summary.medianChange,
      limitUp: summary.limitUp,
      limitDown: summary.limitDown,
      brokenLimit: summary.brokenLimit,
      bigDropCount: summary.bigDropCount,
      maxBoard,
      promotion2to3: summary.promotion2to3,
      turnover: summary.turnover,
      turnoverMa20: summary.turnoverMa20,
      limitUpMa20: summary.limitUpMa20,
    };

    const result = calculateTemperatureV2(input);
    const mom = calculateMomentum(result.score, summary.prevTemp, summary.tempHistory);
    const pct = calculatePercentile(result.score, summary.tempHistory);
    const ph = calculatePhase(result, mom);

    const v1 = calculateTemperature({
      limitUp: summary.limitUp ?? 0,
      limitDown: summary.limitDown ?? 0,
      upCount: summary.advance ?? 0,
      downCount: summary.decline ?? 0,
      maxBoard,
    });

    // 所有因子缺失时退回 v1，保证页面仍能显示一个数
    if (result.score === null || result.level === null) {
      return {
        score: v1.score,
        label: v1.label,
        tipClass: v1.tipClass,
        tipIcon: v1.tipIcon,
        tipHtml: manual?.tipHtml ?? v1.summary,
        level: v1.level,
        breakdown: v1.breakdown,
        v1Score: v1.score,
      };
    }

    const meta = metaOfV2(result.level);
    // 保留 1 位小数，与 score.py 的 round1 对齐；不取整，否则与 tipHtml 里的数字不一致
    return {
      score: result.score,
      label: `${result.score}° ${result.level}`,
      tipClass: meta.tipClass,
      tipIcon: meta.tipIcon,
      tipHtml: manual?.tipHtml
        ? manual.tipHtml
        : buildTemperatureTipHtmlV2(result, mom, pct, ph, manual?.note),
      level: result.level,
      breakdownV2: result.breakdown,
      confidence: result.confidence,
      momentum: mom,
      percentile: pct,
      phase: ph,
      v1Score: v1.score,
    };
  }

  const score = numOrZero(manual?.score);
  const meta = getTemperatureLevel(score);
  return {
    score,
    label: manual?.label ?? `${score}° ${meta.level}`,
    tipClass: (manual?.tipClass as TemperatureTipClass) ?? meta.tipClass,
    tipIcon: manual?.tipIcon ?? meta.tipIcon,
    tipHtml: manual?.tipHtml ?? manual?.note ?? meta.summary,
    level: meta.level,
  };
}
