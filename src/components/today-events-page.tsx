'use client';

import type { DailyEvent } from '@/lib/types';
import type { DateLabel } from '@/lib/date';
import { EmptyState } from './empty-state';

interface TodayEventsPageProps {
  dateLabel: DateLabel;
  events: DailyEvent[];
  /** data/events/YYYY-MM-DD.json */
  file: string;
  issues?: string[];
}

const IMPORTANCE_META: Record<DailyEvent['importance'], { label: string; dot: string; text: string }> = {
  high: { label: '重要', dot: 'bg-[#F6465D]', text: 'text-[#F6465D]' },
  medium: { label: '关注', dot: 'bg-[#F0B90B]', text: 'text-[#F0B90B]' },
  low: { label: '一般', dot: 'bg-muted-foreground/50', text: 'text-muted-foreground' },
};

const EVENT_SNIPPET = `[
  {
    "time": "09:30",
    "title": "中国 10 月 CPI / PPI 公布",
    "importance": "high",
    "source": "国家统计局",
    "description": "市场预期 CPI 同比 +0.2%"
  }
]`;

/** 今日事件 —— 只呈现当天，不提供月历、翻月或日期点选 */
export function TodayEventsPage({ dateLabel, events, file, issues = [] }: TodayEventsPageProps) {
  const sorted = [...events].sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  const highCount = sorted.filter((e) => e.importance === 'high').length;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-foreground">今日事件</h1>
          <p className="mt-1 text-[12px] text-muted-foreground">
            {dateLabel.long} {dateLabel.weekday}
            {sorted.length > 0 && ` · 共 ${sorted.length} 条${highCount > 0 ? `，其中重要 ${highCount} 条` : ''}`}
          </p>
        </div>
        <span className="text-[11px] text-muted-foreground">来源：{file}</span>
      </div>

      {sorted.length === 0 ? (
        <EmptyState
          title={issues.length > 0 ? '今日事件文件无法解析' : '今日暂无事件安排'}
          description={
            issues.length > 0
              ? '文件存在但结构不符合约定，修正后刷新即可。'
              : '今天没有配置事件不算异常。需要展示催化事件时，按下述格式写入当天的 JSON。'
          }
          file={file}
          issues={issues}
          snippet={EVENT_SNIPPET}
        />
      ) : (
        <div className="space-y-3">
          {sorted.map((event, index) => {
            const meta = IMPORTANCE_META[event.importance] ?? IMPORTANCE_META.low;
            return (
              <div
                key={`${event.time}-${event.title}-${index}`}
                className="flex gap-4 rounded-xl border border-border bg-surface px-5 py-4 transition-colors hover:border-warning/30"
              >
                <div className="w-14 flex-shrink-0 pt-0.5">
                  <div className="font-mono text-[15px] font-semibold tracking-tight text-foreground">
                    {event.time || '--:--'}
                  </div>
                  <div className={`mt-1 flex items-center gap-1 text-[10px] ${meta.text}`}>
                    <span className={`h-1.5 w-1.5 rounded-full ${meta.dot}`} />
                    {meta.label}
                  </div>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="text-[14px] font-semibold leading-snug text-foreground">{event.title}</div>
                  {event.description && (
                    <p className="mt-1.5 text-[12.5px] leading-relaxed text-muted-foreground">{event.description}</p>
                  )}
                  {event.source && (
                    <div className="mt-2 text-[11px] text-muted-foreground/80">来源 · {event.source}</div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
