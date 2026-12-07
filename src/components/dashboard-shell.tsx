'use client';

import { useCallback, useEffect, useState } from 'react';
import type { DailyEvent, ReportData } from '@/lib/types';
import type { DateLabel } from '@/lib/date';
import { dashboardConfig } from '@/config/dashboard.config';
import { useExportReport } from '@/hooks/use-export-report';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { TopBar, type DashboardView } from './top-bar';
import { TocSidebar } from './toc-sidebar';
import { EmptyState } from './empty-state';
import { TodayEventsPage } from './today-events-page';
import { ReportViewer } from './report/report-viewer';
import AIAvatars from './report/ai-avatars';
import { Toolbox } from './toolbox';

interface DashboardShellProps {
  dateLabel: DateLabel;
  report: ReportData | null;
  reportIssues: string[];
  /** data/reports/YYYY-MM-DD.json */
  reportFile: string;
  weekly: ReportData | null;
  events: DailyEvent[];
  eventsFile: string;
  eventIssues: string[];
  isWeekend: boolean;
}

const REPORT_SNIPPET = `{
  "date": "2026-11-09",
  "dateLabel": "11月9日",
  "weekday": "周一",
  "mainTitle": "缩量整理，情绪回落",
  "subtitle": "成交 1.76 万亿 · 涨停 51 家",
  "summary": {
    "turnover": 17600, "advance": 1891, "decline": 3564,
    "limitUp": 51, "limitDown": 15, "limitUpRate": 1.2
  },
  "ladder": [
    { "height": "5板", "label": "高度", "stock": "示例股份", "tier": 5, "sector": "机器人" }
  ],
  "catalysts": [{ "text": "央行公开市场净投放 2000 亿" }],
  "overseas": [{ "text": "纳指收涨 0.8%" }],
  "scores": {
    "emotion": { "value": "20", "color": "#0ECB81", "desc": "偏冷" },
    "signal": { "value": "谨慎", "color": "#F0B90B", "desc": "控制仓位" }
  },
  "metrics": [{ "label": "成交额", "value": "1.76 万亿", "note": "缩量 3706 亿" }],
  "movingAverages": [
    { "name": "沪指", "value": 3858, "deviation": "+0.9%", "devColor": "text-[#F6465D]", "status": "MA60 上方" }
  ],
  "factors": [{ "name": "量能", "impact": "high" }],
  "signal": { "verdict": "谨慎", "verdictClass": "v-caution", "description": "缩量反弹持续性存疑" },
  "fundNote": "主力净流出 120 亿。",
  "alerts": [
    { "name": "算力", "change": "-3.1%", "isPositive": false, "tag": "领跌", "desc": "高位补跌" }
  ],
  "followUp": ["关注次日量能能否回到 2 万亿"],
  "maView": { "title": "短线视角", "body": "<p>缩量反弹，先看承接。</p>" },
  "qianView": { "title": "产业链视角", "body": "<p>机器人方向仍在扩散。</p>" },
  "strategies": [{ "title": "短线策略", "type": "ma", "items": ["降低仓位至三成"] }],
  "directions": [{ "title": "关注方向", "type": "green", "items": ["机器人"] }],
  "charts": {
    "thermoHistory": { "dates": ["11-06", "11-09"], "temps": [30, 20] },
    "kline": { "dates": ["11-06", "11-09"], "data": [[3830, 3860, 3820, 3858], [3858, 3865, 3840, 3850]] },
    "volumePrice": { "dates": ["11-06", "11-09"], "prices": [3858, 3850], "volumes": [21000, 17600] },
    "intraday": { "times": ["09:30", "15:00"], "prices": [3858, 3850], "prevClose": 3858 },
    "sectors": { "names": ["机器人", "算力"], "changes": [2.1, -3.1] },
    "funds": { "dates": ["11-06", "11-09"], "values": [-40, -120] },
    "limits": { "dates": ["11-06", "11-09"], "up": [60, 51], "down": [8, 15], "temps": [30, 20] },
    "match": { "names": ["涨", "跌"], "values": [1891, 3564] }
  }
}`;

export function DashboardShell({
  dateLabel,
  report,
  reportIssues,
  reportFile,
  weekly,
  events,
  eventsFile,
  eventIssues,
  isWeekend,
}: DashboardShellProps) {
  // 首屏固定落在「今日日报」：没有数据时它就是引导页，比空的事件列表更有用
  const [view, setView] = useState<DashboardView>('report');
  const [tocCollapsed, setTocCollapsed] = useState(() => {
    if (typeof window === 'undefined') return false;
    return window.innerWidth < 1280;
  });

  useEffect(() => {
    const handleResize = () => {
      const shouldCollapse = window.innerWidth < 1280;
      setTocCollapsed((prev) => (prev !== shouldCollapse ? shouldCollapse : prev));
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const { ref: exportRef, isExporting, exportReport } = useExportReport({
    filename: `${dashboardConfig.site.exportPrefix}_${dateLabel.iso}`,
  });

  const handleExport = useCallback(
    async (format: 'png' | 'jpg' | 'pdf') => {
      if (view === 'events' || !(view === 'report' ? report : weekly)) {
        toast.error('当前页面没有可导出的内容');
        return;
      }
      try {
        await exportReport(format);
        toast.success(format === 'pdf' ? 'PDF 已开始下载' : '图片已开始下载');
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '导出失败，请重试');
      }
    },
    [exportReport, view, report, weekly],
  );

  const currentReport = view === 'weekly' ? weekly : report;
  const isExportable = view !== 'events' && currentReport !== null;
  const showToc = view === 'report' && report !== null;

  return (
    <div className="min-h-screen bg-page">
      <TopBar
        dateLabel={dateLabel}
        hasReport={report !== null}
        hasWeekly={weekly !== null}
        view={view}
        onViewChange={setView}
        onExport={handleExport}
        isExporting={isExporting}
      />

      <div className="mx-auto flex max-w-[1400px] gap-8 px-6 py-8">
        {showToc && <TocSidebar collapsed={tocCollapsed} onCollapsedChange={setTocCollapsed} />}

        <div className="min-w-0 flex-1">
          {view === 'events' ? (
            <TodayEventsPage
              dateLabel={dateLabel}
              events={events}
              file={eventsFile}
              issues={eventIssues}
            />
          ) : view === 'weekly' && !weekly ? (
            <EmptyState
              title="本周还没有可聚合的日报"
              description="周报由本周（周一至周日）的日报自动汇总生成。本周任意一天放入 daily JSON 后，这里就会出现复盘。"
              file={reportFile}
            />
          ) : view === 'report' && !report ? (
            <EmptyState
              title={isWeekend ? '今日休市，没有日报' : '今日日报尚未就绪'}
              description={
                isWeekend
                  ? '看板只呈现当天数据，周末与节假日没有日报属正常现象。下一个交易日放入当日 JSON 即可自动展示。'
                  : '这个看板不内置任何行情内容。把当天抓取到的数据按下方结构写入约定文件，刷新本页即可看到完整日报。'
              }
              file={reportFile}
              issues={reportIssues}
              snippet={REPORT_SNIPPET}
              hint={
                <>
                  字段含义见 <code className="font-mono text-foreground">docs/data-contract.md</code>
                  ，情绪温度、连板梯队、图表都从这一份 JSON 派生，无需改代码。
                </>
              }
            />
          ) : (
            <div ref={isExportable ? exportRef : undefined} id="report-export-root" className="relative">
              <div
                data-export-header
                className="hidden pb-4 exporting:mb-6 exporting:block exporting:border-b exporting:border-[--border]"
              >
                <div className="flex items-baseline gap-3">
                  <span className="text-xl font-bold tracking-tight text-[--foreground]">
                    {dashboardConfig.site.name}
                  </span>
                  <span className="text-sm text-[--muted]">{dateLabel.iso}</span>
                </div>
              </div>

              {currentReport && (
                <ReportViewer
                  key={`${view}-${currentReport.date}`}
                  data={currentReport}
                  events={events}
                  aggregate={view === 'weekly'}
                />
              )}
            </div>
          )}
        </div>
      </div>

      {showToc && dashboardConfig.features.aiAdvisor && (
        <section
          id="sec-ai-avatars"
          data-export-hide
          className="border-t border-border/40 bg-[#F5F7FB] dark:bg-[#09090B]"
        >
          <div
            className={cn(
              'px-6 py-8 transition-[padding] duration-300',
              !tocCollapsed ? 'md:pl-[236px]' : 'md:pl-6',
            )}
          >
            <div className="mx-auto max-w-[1400px]">
              <AIAvatars />
            </div>
          </div>
        </section>
      )}

      {isExportable && <Toolbox onExport={handleExport} isExporting={isExporting} />}
    </div>
  );
}
