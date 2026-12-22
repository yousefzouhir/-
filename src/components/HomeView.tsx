import React, { useCallback, useEffect, useState } from 'react';
import { Radio, Mic, RefreshCw, ChevronLeft } from 'lucide-react';
import { formatQuranDisplayText, quranFontSizeClass } from '../utils/audio';
import type { DailyVerse, DailyVerseMode, RafiqSettings } from '../types';

interface HomeViewProps {
  settings: RafiqSettings;
  onOpenLive: () => void;
  onOpenRecord: () => void;
}

const VERSE_MODE_KEY = 'rafiq_daily_verse_mode_v1';

export const HomeView: React.FC<HomeViewProps> = ({
  settings,
  onOpenLive,
  onOpenRecord,
}) => {
  const [verseMode, setVerseMode] = useState<DailyVerseMode>(() => {
    try {
      const saved = localStorage.getItem(VERSE_MODE_KEY);
      if (saved === 'daily' || saved === 'time' || saved === 'random') return saved;
    } catch {
      // ignore storage errors
    }
    return 'daily';
  });
  const [verse, setVerse] = useState<DailyVerse | null>(null);
  const [loadingVerse, setLoadingVerse] = useState(true);

  const loadVerse = useCallback(async (mode: DailyVerseMode) => {
    setLoadingVerse(true);
    try {
      const hour = new Date().getHours();
      const res = await fetch(`/api/quran/daily?mode=${mode}&hour=${hour}`, {
        credentials: 'include',
      });
      if (res.ok) {
        const data = (await res.json()) as DailyVerse;
        setVerse(data);
      }
    } catch {
      // quiet failure when offline
    } finally {
      setLoadingVerse(false);
    }
  }, []);

  useEffect(() => {
    void loadVerse(verseMode);
  }, [verseMode, loadVerse]);

  const handleModeChange = (mode: DailyVerseMode) => {
    setVerseMode(mode);
    try {
      localStorage.setItem(VERSE_MODE_KEY, mode);
    } catch {
      // ignore
    }
  };

  return (
    <div className="space-y-5">
      {/* Personal Greeting */}
      <div className="pt-1 pb-1">
        <h1 className="font-quran text-3xl sm:text-4xl font-bold text-forest-950 dark:text-ink">
          أهلاً بكِ يا أمي
        </h1>
      </div>

      {/* Authentic Changing Quranic Verse Card (Verified Warsh Corpus) */}
      <section
        className={`rounded-3xl p-6 space-y-4 ${
          settings.nightReadingMode
            ? 'night-reading-surface border'
            : 'bg-forest-900 text-white'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-gold-400">
            {verse?.label || 'آية اليوم'}
          </span>

          <div className="flex items-center gap-1">
            <div
              className="inline-flex items-center rounded-xl bg-white/10 p-0.5 text-xs"
              role="group"
              aria-label="نمط الآية"
            >
              {(
                [
                  { id: 'daily', label: 'اليوم' },
                  { id: 'time', label: 'الوقت' },
                  { id: 'random', label: 'عشوائية' },
                ] as { id: DailyVerseMode; label: string }[]
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleModeChange(opt.id)}
                  className={`min-h-[32px] px-2.5 rounded-lg font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    verseMode === opt.id
                      ? 'bg-white text-forest-950'
                      : 'text-white/80 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {verseMode === 'random' && (
              <button
                type="button"
                onClick={() => void loadVerse('random')}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-white/10 text-gold-400 hover:bg-white/20 transition-colors cursor-pointer"
                aria-label="آية أخرى"
              >
                <RefreshCw
                  className={`w-4 h-4 ${loadingVerse ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>
        </div>

        <div className="min-h-[76px] flex flex-col justify-center">
          {verse ? (
            <>
              <p
                className={`font-quran leading-[2.25] text-right ${quranFontSizeClass(
                  settings.quranFontSize
                )}`}
              >
                ﴿ {formatQuranDisplayText(verse.text, settings.showTashkeel)} ﴾
              </p>
              <p className="text-xs sm:text-sm opacity-75 mt-2">
                {verse.chapterName} · الآية {verse.verse}
              </p>
            </>
          ) : (
            <p className="text-sm opacity-75">جاري تحميل الآية...</p>
          )}
        </div>
      </section>

      {/* Primary Action Cards */}
      <div className="space-y-3.5">
        <button
          type="button"
          onClick={onOpenLive}
          className="w-full min-h-[88px] rounded-3xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 p-5 flex items-center justify-between gap-4 text-right hover:bg-forest-50 dark:hover:bg-forest-100 active:scale-[0.99] transition-all cursor-pointer"
        >
          <div className="flex items-center gap-4 min-w-0">
            <span className="w-14 h-14 rounded-2xl bg-forest-900 flex items-center justify-center shrink-0">
              <Radio className="w-7 h-7 text-gold-400" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <span className="block text-xl font-semibold text-forest-950 dark:text-ink leading-snug">
                الرفيق المباشر
              </span>
              <span className="block text-sm text-ink-muted mt-0.5">
                استماع وتنبيه أثناء القراءة
              </span>
            </div>
          </div>
          <ChevronLeft className="w-5 h-5 text-ink-muted shrink-0" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onOpenRecord}
          className="w-full min-h-[88px] rounded-3xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 p-5 flex items-center justify-between gap-4 text-right hover:bg-forest-50 dark:hover:bg-forest-100 active:scale-[0.99] transition-all cursor-pointer"
        >
          <div className="flex items-center gap-4 min-w-0">
            <span className="w-14 h-14 rounded-2xl bg-gold-100 flex items-center justify-center shrink-0">
              <Mic className="w-7 h-7 text-gold-600" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <span className="block text-xl font-semibold text-forest-950 dark:text-ink leading-snug">
                مراجعة التلاوة
              </span>
              <span className="block text-sm text-ink-muted mt-0.5">
                تسجيل وتصحيح مفصل
              </span>
            </div>
          </div>
          <ChevronLeft className="w-5 h-5 text-ink-muted shrink-0" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
