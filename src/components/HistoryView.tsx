import React from 'react';
import { Trash2, ArrowLeft, ArrowRight, BookOpen } from 'lucide-react';
import type { SavedReviewSummary } from '../types';

interface HistoryViewProps {
  items: SavedReviewSummary[];
  onOpenReport: (item: SavedReviewSummary) => void;
  onClearAll: () => void;
  onStartReview: () => void;
  onBack?: () => void;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  items,
  onOpenReport,
  onClearAll,
  onStartReview,
  onBack,
}) => {
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-2xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 text-forest-950 dark:text-ink hover:bg-forest-50 cursor-pointer"
              aria-label="العودة"
            >
              <ArrowRight className="w-5 h-5" aria-hidden="true" />
            </button>
          )}
          <h1 className="font-quran text-3xl font-bold text-forest-950 dark:text-ink">السجل</h1>
        </div>

        {items.length > 0 && (
          <button
            type="button"
            onClick={onClearAll}
            className="inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 rounded-xl border border-forest-900/15 dark:border-white/15 bg-white dark:bg-surface text-error-text text-sm font-medium hover:bg-error-bg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-4 h-4" aria-hidden="true" />
            <span>مسح الكل</span>
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="rounded-3xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 p-10 text-center space-y-5">
          <BookOpen className="w-10 h-10 text-forest-800/60 dark:text-gold-400/70 mx-auto" aria-hidden="true" />
          <p className="text-lg text-ink-muted">لا توجد مراجعات محفوظة بعد.</p>
          <button
            type="button"
            onClick={onStartReview}
            className="min-h-[52px] px-7 py-3 rounded-2xl bg-forest-900 dark:bg-gold-500 text-white text-base font-medium hover:bg-forest-800 transition-colors cursor-pointer"
          >
            ابدئي أول مراجعة
          </button>
        </div>
      ) : (
        <div className="rounded-3xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 divide-y divide-forest-900/8 dark:divide-white/10 overflow-hidden">
          {items.map((item) => {
            const dateStr = new Date(item.createdAt).toLocaleDateString('ar-MA', {
              year: 'numeric',
              month: 'short',
              day: 'numeric',
            });
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onOpenReport(item)}
                className="w-full min-h-[76px] p-5 sm:p-6 flex items-center justify-between gap-4 text-right hover:bg-forest-50 dark:hover:bg-forest-100 transition-colors cursor-pointer"
              >
                <div className="space-y-1 min-w-0">
                  <p className="font-quran text-2xl font-bold text-forest-950 dark:text-ink truncate">
                    {item.chapterName}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-sm text-ink-muted">
                    <span>الآيات {item.verseRange}</span>
                    <span aria-hidden="true">·</span>
                    <span>{dateStr}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {item.confirmedCount === 0
                        ? 'بدون أخطاء مؤكدة'
                        : `${item.confirmedCount} ملاحظة`}
                    </span>
                  </div>
                </div>
                <ArrowLeft className="w-5 h-5 text-forest-800 shrink-0" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
