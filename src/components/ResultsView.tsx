import React, { useMemo, useState } from 'react';
import {
  Volume2,
  Mic,
  AlertCircle,
  CheckCircle2,
  HelpCircle,
  BookOpen,
} from 'lucide-react';
import {
  formatQuranDisplayText,
  quranFontSizeClass,
  speakArabicGuidance,
  stopAllVoiceGuidance,
} from '../utils/audio';
import { enforceMotherAddress, pickPersonaPhrase } from '../utils/persona';
import type {
  DialectMode,
  ErrorGroup,
  RafiqSettings,
  RecitationError,
  RecitationReport,
} from '../types';

interface ResultsViewProps {
  report: RecitationReport;
  settings: RafiqSettings;
  onRecordAgain: () => void;
  onOpenLive: () => void;
}

type FilterKey = 'all' | ErrorGroup;

const GROUP_LABELS: Record<ErrorGroup, string> = {
  memorization: 'أخطاء الحفظ',
  tajweed: 'أحكام التجويد',
  pronunciation: 'النطق والمخارج',
  uncertain: 'تحتاج مراجعة بشرية',
};

function buildErrorSpeech(err: RecitationError, dialect: DialectMode): string {
  const fusha = enforceMotherAddress(err.explanationFusha);
  const darija = enforceMotherAddress(err.explanationDarija);
  const how = enforceMotherAddress(err.howToCorrect);
  if (dialect === 'fusha') {
    return `${fusha} الصحيح برواية ورش هو: ${err.expected}. ${how}`;
  }
  if (dialect === 'darija') {
    return `${darija} الصحيح هو: ${err.expected}.`;
  }
  return `${fusha} الصحيح هو: ${err.expected}. ${darija}`;
}

export const ResultsView: React.FC<ResultsViewProps> = ({
  report,
  settings,
  onRecordAgain,
  onOpenLive,
}) => {
  const { dialect } = settings;
  const [filter, setFilter] = useState<FilterKey>('all');
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [ttsError, setTtsError] = useState<string | null>(null);

  const completionGreeting = useMemo(
    () =>
      dialect === 'darija'
        ? pickPersonaPhrase('reviewCompleteDarija')
        : pickPersonaPhrase('reviewCompleteFusha'),
    [report.id, dialect]
  );

  const playVoice = async (id: string, text: string) => {
    setTtsError(null);
    if (speakingId === id) {
      stopAllVoiceGuidance();
      setSpeakingId(null);
      return;
    }
    setSpeakingId(id);
    try {
      await speakArabicGuidance(
        text,
        {
          onStart: () => setSpeakingId(id),
          onEnd: () => setSpeakingId(null),
          onError: (msg) => {
            setSpeakingId(null);
            setTtsError(msg);
          },
        },
        {
          voiceGender: settings.voiceGender,
          voiceTone: settings.voiceTone,
          speechSpeed: settings.speechSpeed,
          voiceVolume: settings.voiceVolume,
          repeats: settings.correctionRepeats,
        }
      );
    } catch (err) {
      setSpeakingId(null);
      setTtsError(err instanceof Error ? err.message : 'تعذر تشغيل الصوت.');
    }
  };

  const filteredErrors =
    filter === 'all' ? report.errors : report.errors.filter((e) => e.errorGroup === filter);

  const confirmedCount = report.errors.filter((e) => !e.needsHumanReview).length;
  const reviewCount = report.errors.filter((e) => e.needsHumanReview).length;

  const summarySpeechText = enforceMotherAddress(
    dialect === 'fusha'
      ? `${completionGreeting} ${report.summaryFusha} ${report.encouragement}`
      : dialect === 'darija'
        ? `${completionGreeting} ${report.summaryDarija}`
        : `${completionGreeting} ${report.summaryFusha} ${report.summaryDarija}`
  );

  return (
    <div className="space-y-6">
      {/* Summary Header Card */}
      <section className="rounded-3xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 p-6 sm:p-10 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-2">
            <h1 className="font-quran text-3xl sm:text-4xl font-bold text-forest-950 dark:text-ink">
              {report.position ? report.position.chapterName : 'تقرير مراجعة التلاوة'}
            </h1>
            {report.position && (
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm sm:text-base text-ink-muted">
                <span>
                  {report.position.startVerse === report.position.endVerse
                    ? `الآية ${report.position.startVerse}`
                    : `الآيات ${report.position.startVerse}–${report.position.endVerse}`}
                </span>
                <span aria-hidden="true">·</span>
                <span>صفحة {report.position.page}</span>
                <span aria-hidden="true">·</span>
                <span>الجزء {report.position.juz}</span>
                <span aria-hidden="true">·</span>
                <span>{report.position.thumnLabel}</span>
                {report.position.startedMidAyah && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>بداية من وسط الآية</span>
                  </>
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void playVoice('summary', summarySpeechText)}
            className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-2.5 rounded-2xl bg-forest-900 dark:bg-gold-500 text-white text-sm sm:text-base font-medium hover:bg-forest-800 dark:hover:bg-gold-600 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Volume2 className="w-5 h-5 text-gold-400 dark:text-white" aria-hidden="true" />
            <span>{speakingId === 'summary' ? 'إيقاف الصوت' : 'الاستماع للملخص'}</span>
          </button>
        </div>

        {/* Status Summary Prose */}
        <div className="space-y-3 text-base sm:text-lg leading-relaxed text-forest-950 dark:text-ink pt-2 border-t border-forest-900/8 dark:border-white/10">
          <p className="font-medium text-forest-900 dark:text-gold-400">{completionGreeting}</p>
          {(dialect === 'both' || dialect === 'fusha') && (
            <p>{enforceMotherAddress(report.summaryFusha)}</p>
          )}
          {(dialect === 'both' || dialect === 'darija') && (
            <p className="text-forest-900 dark:text-gold-400 font-medium">
              {enforceMotherAddress(report.summaryDarija)}
            </p>
          )}
          <p className="text-sm sm:text-base text-gold-600 dark:text-gold-400">
            {enforceMotherAddress(report.encouragement)}
          </p>
        </div>

        {ttsError && (
          <p className="text-sm text-error-text" role="alert">
            {ttsError}
          </p>
        )}

        {/* Quiet Quantitative Counts */}
        {report.position && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-3 border-t border-forest-900/8 dark:border-white/10 text-sm sm:text-base text-ink-muted tabular-nums">
            <span>
              أخطاء مؤكدة:{' '}
              <strong className="text-forest-950 dark:text-ink">{confirmedCount}</strong>
            </span>
            <span>
              تحتاج مراجعة بشرية:{' '}
              <strong className="text-forest-950 dark:text-ink">{reviewCount}</strong>
            </span>
            {report.durationSec !== undefined && (
              <span>
                مدة التسجيل:{' '}
                <strong className="text-forest-950 dark:text-ink">{report.durationSec} ث</strong>
              </span>
            )}
          </div>
        )}
      </section>

      {/* Authentic Warsh Quran Passage & Word Alignment */}
      {report.position && report.position.matchedVerses.length > 0 && (
        <section
          className={`rounded-3xl border p-6 sm:p-8 space-y-5 ${
            settings.nightReadingMode
              ? 'night-reading-surface'
              : 'bg-forest-50 dark:bg-forest-100 border-forest-900/10 dark:border-white/10'
          }`}
        >
          <div className="flex items-center gap-2 text-sm font-medium text-forest-900 dark:text-gold-400">
            <BookOpen className="w-4 h-4" aria-hidden="true" />
            <span>النص المعتمد برواية ورش عن نافع</span>
          </div>
          <p
            className={`font-quran leading-[2.4] ${quranFontSizeClass(settings.quranFontSize)} ${
              settings.nightReadingMode ? '' : 'text-forest-950 dark:text-ink'
            }`}
          >
            {report.position.matchedVerses.map((v) => (
              <span key={`${v.chapter}:${v.verse}`}>
                {formatQuranDisplayText(v.text, settings.showTashkeel)}{' '}
                <span className="text-lg text-gold-600 dark:text-gold-400 mx-1">﴿{v.verse}﴾</span>{' '}
              </span>
            ))}
          </p>

          {report.alignment.length > 0 && (
            <div className="pt-4 border-t border-forest-900/10 dark:border-white/10 space-y-2">
              <p className="text-sm text-ink-muted">مطابقة الكلمات الأولية (للتحقق):</p>
              <div className="flex flex-wrap gap-x-2.5 gap-y-2 font-quran text-xl">
                {report.alignment.slice(0, 60).map((tok, i) => {
                  if (tok.type === 'match') {
                    return (
                      <span
                        key={i}
                        className={
                          settings.nightReadingMode ? '' : 'text-forest-900 dark:text-ink'
                        }
                      >
                        {formatQuranDisplayText(tok.expected || '', settings.showTashkeel)}
                      </span>
                    );
                  }
                  if (tok.type === 'omission') {
                    return (
                      <span
                        key={i}
                        className="text-alert-text underline decoration-dotted underline-offset-4"
                        title="كلمة لم تُسمع في التفريغ الأولي"
                      >
                        {formatQuranDisplayText(tok.expected || '', settings.showTashkeel)}
                      </span>
                    );
                  }
                  if (tok.type === 'substitution') {
                    return (
                      <span
                        key={i}
                        className="text-error-text underline underline-offset-4"
                        title={`سُمِع: ${tok.spoken || ''}`}
                      >
                        {formatQuranDisplayText(tok.expected || '', settings.showTashkeel)}
                      </span>
                    );
                  }
                  return (
                    <span key={i} className="text-ink-muted line-through">
                      {tok.spoken}
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Error Listing & Category Filters */}
      {report.status === 'completed' && (
        <section className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <h2 className="text-xl sm:text-2xl font-semibold text-forest-950 dark:text-ink">
              تفاصيل المراجعة والتصحيح
            </h2>

            {report.errors.length > 0 && (
              <div
                className="flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-forest-100/70 dark:bg-forest-100"
                role="tablist"
                aria-label="تصنيف الملاحظات"
              >
                {(
                  [
                    { id: 'all', label: `الكل (${report.errors.length})` },
                    { id: 'memorization', label: 'الحفظ' },
                    { id: 'tajweed', label: 'التجويد' },
                    { id: 'pronunciation', label: 'النطق' },
                    { id: 'uncertain', label: 'مراجعة بشرية' },
                  ] as { id: FilterKey; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={filter === tab.id}
                    onClick={() => setFilter(tab.id)}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      filter === tab.id
                        ? 'bg-white dark:bg-surface text-forest-950 dark:text-ink shadow-sm'
                        : 'text-ink-muted hover:text-forest-950 dark:hover:text-ink'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {report.errors.length === 0 ? (
            <div className="rounded-3xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 p-8 sm:p-10 text-center space-y-3">
              <CheckCircle2
                className="w-10 h-10 text-forest-800 dark:text-gold-400 mx-auto"
                aria-hidden="true"
              />
              <p className="text-xl font-semibold text-forest-950 dark:text-ink">
                لم تُرصد أخطاء مؤكدة في هذا المقطع
              </p>
              <p className="text-base text-ink-muted max-w-lg mx-auto">
                بارك الله فيكِ يا أمي، استمري في المراجعة اليومية وثبّت الله القرآن في صدركِ.
              </p>
            </div>
          ) : filteredErrors.length === 0 ? (
            <div className="rounded-2xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 p-6 text-center text-ink-muted">
              لا توجد ملاحظات ضمن هذا التصنيف.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredErrors.map((err) => {
                const isReview = err.needsHumanReview;
                return (
                  <article
                    key={err.id}
                    className={`rounded-3xl border p-6 sm:p-7 space-y-5 ${
                      isReview
                        ? 'bg-alert-bg/60 border-alert-border/40'
                        : 'bg-white dark:bg-surface border-forest-900/10 dark:border-white/10'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        {isReview ? (
                          <HelpCircle
                            className="w-5 h-5 text-alert-text shrink-0 mt-1"
                            aria-hidden="true"
                          />
                        ) : (
                          <AlertCircle
                            className="w-5 h-5 text-error-text shrink-0 mt-1"
                            aria-hidden="true"
                          />
                        )}
                        <div className="space-y-0.5">
                          <h3 className="text-lg font-semibold text-forest-950 dark:text-ink">
                            {err.errorType}
                          </h3>
                          <p className="text-sm text-ink-muted">
                            {GROUP_LABELS[err.errorGroup]} · الآية {err.verse}
                            {err.word ? ` · كلمة «${err.word}»` : ''}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void playVoice(err.id, buildErrorSpeech(err, dialect))}
                        className="inline-flex items-center justify-center gap-2 min-h-[46px] px-4 py-2 rounded-xl bg-forest-50 dark:bg-forest-100 border border-forest-900/15 dark:border-white/15 text-forest-950 dark:text-ink text-sm font-medium hover:bg-forest-100 dark:hover:bg-white/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Volume2
                          className="w-4 h-4 text-forest-800 dark:text-gold-400"
                          aria-hidden="true"
                        />
                        <span>
                          {speakingId === err.id ? 'إيقاف الصوت' : 'الاستماع إلى التصحيح'}
                        </span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="rounded-2xl bg-forest-50/70 dark:bg-forest-100/70 p-4 space-y-1">
                        <span className="text-xs font-medium text-ink-muted">ما نطقتِ به</span>
                        <p className="font-quran text-2xl text-forest-950 dark:text-ink">
                          {err.spoken || '—'}
                        </p>
                      </div>
                      <div className="rounded-2xl bg-forest-50 dark:bg-forest-100 p-4 space-y-1">
                        <span className="text-xs font-medium text-forest-800 dark:text-gold-400">
                          النطق أو النص الصحيح برواية ورش
                        </span>
                        <p className="font-quran text-2xl font-bold text-forest-900 dark:text-gold-400">
                          {formatQuranDisplayText(err.expected || err.word || '—', settings.showTashkeel)}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2 text-base leading-relaxed text-forest-950 dark:text-ink">
                      {(dialect === 'both' || dialect === 'fusha') && <p>{err.explanationFusha}</p>}
                      {(dialect === 'both' || dialect === 'darija') && (
                        <p className="text-forest-900 dark:text-gold-400 font-medium">
                          بالدارجة المغربية: {err.explanationDarija}
                        </p>
                      )}
                      <p className="text-sm sm:text-base text-ink-muted">
                        كيفية التصحيح: {err.howToCorrect}
                      </p>
                      {err.warshNote && (
                        <p className="text-sm text-gold-600 dark:text-gold-400">
                          ملاحظة ورش: {err.warshNote}
                        </p>
                      )}
                      {isReview && (
                        <p className="text-sm font-medium text-alert-text">
                          هذا الموضع يحتاج إعادة قراءة أو سماع معلم متقن للتأكد اليقيني.
                        </p>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Attribution & Limitations */}
      <div className="text-sm text-ink-muted leading-relaxed space-y-1 pt-2 border-t border-forest-900/10 dark:border-white/10">
        <p>مصدر النص: {report.textSource}</p>
        {report.limitationsNote && <p>{report.limitationsNote}</p>}
      </div>

      {/* Bottom Next Step Actions */}
      <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
        <button
          type="button"
          onClick={onRecordAgain}
          className="min-h-[54px] px-7 py-3 rounded-2xl bg-forest-900 dark:bg-gold-500 text-white text-base font-semibold hover:bg-forest-800 dark:hover:bg-gold-600 transition-colors inline-flex items-center gap-2 cursor-pointer"
        >
          <Mic className="w-5 h-5 text-gold-400 dark:text-white" aria-hidden="true" />
          <span>تسجيل مراجعة أخرى</span>
        </button>
        <button
          type="button"
          onClick={onOpenLive}
          className="min-h-[54px] px-7 py-3 rounded-2xl bg-white dark:bg-surface border border-forest-900/15 dark:border-white/15 text-forest-950 dark:text-ink text-base font-medium hover:bg-forest-50 dark:hover:bg-forest-100 transition-colors cursor-pointer"
        >
          الانتقال للرفيق المباشر
        </button>
      </div>
    </div>
  );
};
