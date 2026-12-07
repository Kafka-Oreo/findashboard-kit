/**
 * TS / Python 数值一致性校验
 * ------------------------------------------------------------------
 * score.py（Python）与 src/lib/temperature.ts（TypeScript）是同一套方法论的两份实现。
 * 页面用 TS，方法论包用 Python，**两者必须算出完全相同的温度**。
 *
 * 基准由 `skills/market-sentiment-methodology/tests/gen_crosscheck.py` 生成。
 * 运行：pnpm tsx tests/crosscheck.ts   （或 npx tsx）
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { calculateTemperatureV2, calculateTemperature } from '../src/lib/temperature';
import type { TemperatureInputV2 } from '../src/lib/temperature';

interface Case {
  name: string;
  input: TemperatureInputV2;
  expected: {
    score: number | null;
    level: string | null;
    confidence: number;
    missing: string[];
    v1Score: number;
    breakdown: Record<string, { score: number | null; contribution: number | null }>;
  };
}

const file = path.join(process.cwd(), 'skills/market-sentiment-methodology/tests/crosscheck.json');
const { cases } = JSON.parse(readFileSync(file, 'utf-8')) as { cases: Case[] };

let failed = 0;
const problems: string[] = [];

for (const c of cases) {
  const actual = calculateTemperatureV2(c.input);
  const v1 = calculateTemperature({
    limitUp: c.input.limitUp ?? 0,
    limitDown: c.input.limitDown ?? 0,
    upCount: c.input.advance ?? 0,
    downCount: c.input.decline ?? 0,
    maxBoard: c.input.maxBoard,
  });

  const diffs: string[] = [];
  if (actual.score !== c.expected.score) {
    diffs.push(`score: TS ${actual.score} ≠ PY ${c.expected.score}`);
  }
  if (actual.level !== c.expected.level) {
    diffs.push(`level: TS ${actual.level} ≠ PY ${c.expected.level}`);
  }
  if (actual.confidence !== c.expected.confidence) {
    diffs.push(`confidence: TS ${actual.confidence} ≠ PY ${c.expected.confidence}`);
  }
  if (actual.missing.join(',') !== c.expected.missing.join(',')) {
    diffs.push(`missing: TS [${actual.missing}] ≠ PY [${c.expected.missing}]`);
  }
  if (v1.score !== c.expected.v1Score) {
    diffs.push(`v1Score: TS ${v1.score} ≠ PY ${c.expected.v1Score}`);
  }
  for (const [key, exp] of Object.entries(c.expected.breakdown)) {
    const act = actual.breakdown[key as keyof typeof actual.breakdown];
    if (act.score !== exp.score) {
      diffs.push(`${key}.score: TS ${act.score} ≠ PY ${exp.score}`);
    }
    if (act.contribution !== exp.contribution) {
      diffs.push(`${key}.contribution: TS ${act.contribution} ≠ PY ${exp.contribution}`);
    }
  }

  if (diffs.length > 0) {
    failed += 1;
    problems.push(`  ✗ ${c.name}\n${diffs.map((d) => `      ${d}`).join('\n')}`);
    console.log(`  ✗ ${c.name}`);
    for (const d of diffs) console.log(`      ${d}`);
  } else {
    console.log(
      `  ✓ ${c.name.padEnd(18)} v2=${String(actual.score).padStart(7)}  ${String(actual.level).padEnd(4)} 置信度 ${actual.confidence.toFixed(2)}  v1=${v1.score}`,
    );
  }
}

console.log('');
if (failed > 0) {
  console.log(`不一致：${failed}/${cases.length} 组失败`);
  process.exit(1);
}
console.log(`全部一致：${cases.length} 组`);
