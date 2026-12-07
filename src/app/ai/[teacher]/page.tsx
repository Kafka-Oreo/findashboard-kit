'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { todayInShanghai } from '@/lib/date';

const TEACHERS = {
  ma: {
    name: '马老师',
    title: '短线 · 情绪周期',
    color: '#ef4444',
    bgColor: 'rgba(239, 68, 68, 0.1)',
    borderColor: 'rgba(239, 68, 68, 0.3)',
  },
  qian: {
    name: '钱老师',
    title: '产业链 · 板块轮动',
    color: '#f59e0b',
    bgColor: 'rgba(245, 158, 11, 0.1)',
    borderColor: 'rgba(245, 158, 11, 0.3)',
  },
} as const;

/**
 * AI 投顾笔记 —— 固定读取「今天」的日报数据，不再接受 ?date= 参数。
 */
export default function AINotePage() {
  const params = useParams();
  const teacher = params.teacher as string;
  const date = todayInShanghai();

  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const info = TEACHERS[teacher as keyof typeof TEACHERS] ?? TEACHERS.ma;

  const generateNote = useCallback(async () => {
    setLoading(true);
    setError('');

    try {
      const response = await fetch('/api/ai/generate-note', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ teacher, date }),
      });
      const data = await response.json();

      if (data.success) {
        setNote(data.data.content);
      } else {
        setError(data.error || '生成失败');
      }
    } catch {
      setError('网络错误，请重试');
    } finally {
      setLoading(false);
    }
  }, [teacher, date]);

  useEffect(() => {
    generateNote();
  }, [generateNote]);

  const missingData = error.includes('未找到当日数据') || error.includes('尚未配置');

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-4">
          <button
            onClick={() => window.history.back()}
            className="flex items-center gap-2 text-muted-foreground transition-colors hover:text-foreground"
          >
            <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            返回日报
          </button>
          <div className="text-sm text-muted-foreground">{date}</div>
        </div>
      </div>

      <div className="mx-auto max-w-4xl px-6 py-8">
        <div
          className="mb-6 rounded-xl border p-6"
          style={{ backgroundColor: info.bgColor, borderColor: info.borderColor }}
        >
          <div className="flex items-center gap-4">
            <div
              className="flex h-16 w-16 items-center justify-center rounded-full text-2xl font-bold text-white"
              style={{ backgroundColor: info.color }}
            >
              {info.name[0]}
            </div>
            <div>
              <h1 className="text-2xl font-bold text-foreground">{info.name}</h1>
              <p className="text-sm" style={{ color: info.color }}>
                {info.title}
              </p>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-20">
            <div className="flex flex-col items-center gap-4">
              <div
                className="h-12 w-12 animate-spin rounded-full border-4 border-t-transparent"
                style={{ borderColor: info.color, borderTopColor: 'transparent' }}
              />
              <p className="text-muted-foreground">正在生成每日笔记...</p>
            </div>
          </div>
        ) : error ? (
          <div className="rounded-xl border border-border bg-surface p-6">
            <p className="mb-2 text-[14px] font-semibold text-foreground">
              {missingData ? '今日还没有可用的日报数据' : error}
            </p>
            {missingData ? (
              <div className="space-y-3 text-[13px] leading-relaxed text-muted-foreground">
                <p>
                  笔记由当天日报里的市场数据生成，因此需要先准备
                  <code className="mx-1 rounded border border-border bg-surface-secondary px-1.5 py-0.5 font-mono text-[12px] text-foreground">
                    data/reports/{date}.json
                  </code>
                  。
                </p>
                <p>字段结构见 docs/data-contract.md，最小可用字段包括 date、mainTitle、summary 与 ladder。</p>
              </div>
            ) : (
              <p className="text-[13px] text-muted-foreground">可稍后重试；若持续失败请检查服务端日志。</p>
            )}
            <button
              onClick={generateNote}
              className="mt-5 rounded-lg border border-border px-5 py-2 text-[13px] text-foreground transition-colors hover:border-warning/40 hover:text-warning"
            >
              重新生成
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-border bg-surface p-8">
            <div className="max-w-none">
              {note.split('\n').map((line, index) => {
                if (line.startsWith('# ')) {
                  return (
                    <h1 key={index} className="mb-4 mt-6 text-2xl font-bold text-foreground">
                      {line.replace('# ', '')}
                    </h1>
                  );
                }
                if (line.startsWith('## ')) {
                  return (
                    <h2 key={index} className="mb-3 mt-5 text-xl font-semibold text-foreground">
                      {line.replace('## ', '')}
                    </h2>
                  );
                }
                if (line.startsWith('**') && line.endsWith('**')) {
                  return (
                    <p key={index} className="mb-2 mt-4 font-semibold text-foreground">
                      {line.replace(/\*\*/g, '')}
                    </p>
                  );
                }
                if (line.startsWith('- ')) {
                  return (
                    <li key={index} className="mb-1 ml-6 text-muted-foreground">
                      {line.replace('- ', '• ')}
                    </li>
                  );
                }
                if (line.startsWith('---')) {
                  return <hr key={index} className="my-6 border-border" />;
                }
                if (line.startsWith('*') && line.endsWith('*')) {
                  return (
                    <p key={index} className="mt-4 text-sm italic text-muted-foreground">
                      {line.replace(/\*/g, '')}
                    </p>
                  );
                }
                if (line.trim() === '') {
                  return <br key={index} />;
                }
                return (
                  <p key={index} className="mb-2 leading-relaxed text-muted-foreground">
                    {line}
                  </p>
                );
              })}
            </div>
          </div>
        )}

        {!loading && !error && (
          <div className="mt-6 flex justify-center gap-4">
            <button
              onClick={generateNote}
              className="rounded-lg border border-border px-6 py-2 text-muted-foreground transition-all hover:border-warning/40 hover:text-warning"
            >
              重新生成
            </button>
            <button
              onClick={() => {
                const blob = new Blob([note], { type: 'text/markdown' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${info.name}_${date}_笔记.md`;
                a.click();
                URL.revokeObjectURL(url);
              }}
              className="rounded-lg px-6 py-2 text-white transition-colors"
              style={{ backgroundColor: info.color }}
            >
              下载笔记
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
