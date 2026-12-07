import { DashboardShell } from '@/components/dashboard-shell';
import { formatDateCn, isWeekend, todayInShanghai } from '@/lib/date';
import { loadEvents, loadReport, loadReportsForWeek } from '@/lib/data/report-store';
import { buildWeeklyReport } from '@/lib/data/weekly';

/**
 * 首页 —— 只呈现「今天」
 *
 * 服务端在每次请求时读取 data/reports/<今天>.json，
 * 因此投资者把文件放进去、刷新页面即可，无需重新构建。
 * 也正因为如此必须关闭静态化，否则构建时的那一天会被固化。
 */
export const dynamic = 'force-dynamic';

export default async function Home() {
  const today = todayInShanghai();
  const dateLabel = formatDateCn(today);

  const [reportOutcome, eventOutcome] = await Promise.all([loadReport(today), loadEvents(today)]);
  const weekReports = await loadReportsForWeek(today);
  const weekly = buildWeeklyReport(today, weekReports);

  return (
    <DashboardShell
      dateLabel={dateLabel}
      report={reportOutcome.data}
      reportIssues={reportOutcome.issues}
      reportFile={reportOutcome.file}
      weekly={weekly}
      events={eventOutcome.data ?? []}
      eventsFile={eventOutcome.file}
      eventIssues={eventOutcome.issues}
      isWeekend={isWeekend(today)}
    />
  );
}
