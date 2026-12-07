'use client';

import { dashboardConfig } from '@/config/dashboard.config';
import type { DateLabel } from '@/lib/date';
import type { ExportFormat } from '@/hooks/use-export-report';
import { ExternalLink } from 'lucide-react';
import { ThemeToggle } from './theme-toggle';
import { Toolbox } from './toolbox';

export type DashboardView = 'report' | 'events';

interface TopBarProps {
  dateLabel: DateLabel;
  /** 今日日报是否已就绪 */
  hasReport: boolean;
  view: DashboardView;
  onViewChange: (view: DashboardView) => void;
  onExport?: (format: ExportFormat) => void;
  isExporting?: boolean;
}

const VIEW_ITEMS: Array<{ key: DashboardView; label: string }> = [
  { key: 'report', label: '今日日报' },
  { key: 'events', label: '今日事件' },
];

/**
 * 顶部栏 —— 只读的"今天"标识 + 视图切换。
 * 这里刻意不提供任何日期选择：看板只呈现当天，历史回看不在模板范围内。
 */
export function TopBar({
  dateLabel,
  hasReport,
  view,
  onViewChange,
  onExport,
  isExporting = false,
}: TopBarProps) {
  const items = VIEW_ITEMS.filter((item) => {
    if (item.key === 'events') return dashboardConfig.features.eventsCalendar;
    return true;
  });

  return (
    <div className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-3 px-6 py-3">
        {/* 左：视图切换（仅页面视图，不含外链） */}
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex items-center overflow-hidden rounded-full border border-border bg-card">
            {items.map((item, index) => {
              const active = view === item.key;
              return (
                <button
                  key={item.key}
                  onClick={() => onViewChange(item.key)}
                  title={item.key === 'report' && !hasReport ? '今日数据尚未配置' : undefined}
                  className={`px-3 py-1.5 text-[11px] transition-colors ${index > 0 ? 'border-l border-border' : ''} ${
                    active
                      ? 'bg-accent font-medium text-warning'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* 中：今日（只读） */}
        <div className="flex flex-col items-center leading-tight">
          <div className="flex items-center gap-1.5 text-[13px] font-semibold tracking-wide text-foreground">
            <span
              className={`h-1.5 w-1.5 rounded-full ${hasReport ? 'bg-success' : 'bg-muted-foreground/40'}`}
              aria-hidden
            />
            {dateLabel.long}
          </div>
          <div className="text-[10px] text-muted-foreground">
            {dateLabel.weekday} · {hasReport ? '今日数据已就绪' : '等待今日数据'}
          </div>
        </div>

        {/* 右：外部链接 + 主题 + 导出 */}
        <div className="flex items-center gap-2">
          <div className="hidden items-center gap-3 lg:flex">
            {dashboardConfig.nav.externalLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                target="_blank"
                rel="noopener noreferrer"
                title="外部链接，新窗口打开"
                className="group inline-flex items-center gap-1 text-[11px] text-muted-foreground transition-colors hover:text-primary"
              >
                {link.label}
                <ExternalLink className="h-2.5 w-2.5 opacity-60 transition-opacity group-hover:opacity-100" />
              </a>
            ))}
            <span className="h-3 w-px bg-border" aria-hidden />
          </div>
          <ThemeToggle />
          {onExport && <Toolbox onExport={onExport} isExporting={isExporting} />}
        </div>
      </div>
    </div>
  );
}
