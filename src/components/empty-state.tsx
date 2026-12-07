'use client';

import { useState } from 'react';

interface EmptyStateProps {
  title: string;
  description?: React.ReactNode;
  /** 期望的数据文件，例如 data/reports/2026-11-09.json */
  file?: string;
  /** 校验发现的问题 */
  issues?: string[];
  /** 最小可用 JSON 片段 */
  snippet?: string;
  /** 额外说明，例如"周末休市属正常情况" */
  hint?: React.ReactNode;
}

/**
 * 引导式空态：直接告诉使用者「缺什么、放哪里、怎么写」。
 * 容器型模板的第一屏就是这个组件，所以文案要能独立读懂，不依赖 README。
 */
export function EmptyState({ title, description, file, issues, snippet, hint }: EmptyStateProps) {
  const [copied, setCopied] = useState(false);

  const copyPath = async () => {
    if (!file) return;
    try {
      await navigator.clipboard.writeText(file);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      /* 剪贴板不可用时静默失败，路径本身可见 */
    }
  };

  return (
    <div className="max-w-3xl rounded-xl border border-dashed border-border bg-surface px-6 py-8 sm:px-8 sm:py-10">
      <div className="flex items-start gap-4">
        <div className="mt-0.5 flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-full bg-accent text-warning">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 9v4" />
            <path d="M12 17h.01" />
            <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
          </svg>
        </div>

        <div className="min-w-0 flex-1">
          <h3 className="text-[15px] font-semibold text-foreground">{title}</h3>
          {description && (
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">{description}</p>
          )}

          {file && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <span className="text-[11px] uppercase tracking-[1.5px] text-muted-foreground">需要文件</span>
              <code className="rounded-md border border-border bg-surface-secondary px-2 py-1 font-mono text-[12px] text-foreground">
                {file}
              </code>
              <button
                onClick={copyPath}
                className="rounded-md border border-border px-2 py-1 text-[11px] text-muted-foreground transition-colors hover:border-warning/40 hover:text-warning"
              >
                {copied ? '已复制' : '复制路径'}
              </button>
            </div>
          )}

          {issues && issues.length > 0 && (
            <ul className="mt-4 space-y-1.5 rounded-lg border border-border bg-surface-secondary px-3 py-2.5">
              {issues.map((issue) => (
                <li key={issue} className="flex gap-2 text-[12px] leading-relaxed text-muted-foreground">
                  <span className="mt-[7px] h-1 w-1 flex-shrink-0 rounded-full bg-warning" />
                  <span>{issue}</span>
                </li>
              ))}
            </ul>
          )}

          {snippet && (
            <details className="group mt-4">
              <summary className="cursor-pointer list-none text-[12px] text-muted-foreground transition-colors hover:text-warning">
                查看最小可用 JSON 示例
                <span className="ml-1 inline-block transition-transform group-open:rotate-90">›</span>
              </summary>
              <pre className="mt-2 max-h-[320px] overflow-auto rounded-lg border border-border bg-surface-secondary p-3 font-mono text-[11.5px] leading-relaxed text-muted-foreground">
{snippet}
              </pre>
            </details>
          )}

          {hint && <div className="mt-4 text-[12px] leading-relaxed text-muted-foreground">{hint}</div>}
        </div>
      </div>
    </div>
  );
}
