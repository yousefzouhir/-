import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Loader2, AlertCircle, RotateCcw } from 'lucide-react';
import { WaveformVisualizer } from './WaveformVisualizer';
import { blobToBase64, formatDuration, pickBestRecorderMimeType } from '../utils/audio';
import type { RafiqSettings, RecitationReport } from '../types';

interface RecordReviewViewProps {
  settings: RafiqSettings;
  onReportReady: (report: RecitationReport) => void;
  isOnline: boolean;
}

type RecordPhase = 'idle' | 'recording' | 'analyzing' | 'error';

const ANALYSIS_STEPS = [
  'تفريغ التلاوة المسموعة بدقة...',
  'تحديد السورة والآية تلقائياً في مصحف ورش...',
  'تحليل الحفظ وأحكام التجويد من الصوت...',
];

export const RecordReviewView: React.FC<RecordReviewViewProps> = ({
  settings,
  onReportReady,
  isOnline,
}) => {
  const [phase, setPhase] = useState<RecordPhase>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [analysisStep, setAnalysisStep] = useState(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const stepTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);

  const cleanupMedia = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setAudioLevel(0);
  };

  useEffect(() => {
    return () => {
      cleanupMedia();
      if (stepTimerRef.current !== null) {
        window.clearInterval(stepTimerRef.current);
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
    };
  }, []);

  const analyzeRecording = async (blob: Blob, mimeType: string, durationSec: number) => {
    setPhase('analyzing');
    setAnalysisStep(0);
    setErrorMessage(null);

    stepTimerRef.current = window.setInterval(() => {
      setAnalysisStep((prev) => (prev < ANALYSIS_STEPS.length - 1 ? prev + 1 : prev));
    }, 2400);

    try {
      const audioBase64 = await blobToBase64(blob);
      const response = await fetch('/api/recitation/analyze', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'rafiq',
        },
        body: JSON.stringify({
          audioBase64,
          mimeType,
          durationSec,
          options: {
            correctMemorization: settings.correctMemorization,
            correctTajweed: settings.correctTajweed,
            correctPronunciation: settings.correctPronunciation,
            interventionLevel: settings.interventionLevel,
            explanationDepth: settings.explanationDepth,
          },
        }),
      });

      const data = (await response.json()) as RecitationReport & { error?: string };
      if (!response.ok) {
        throw new Error(data.error || 'تعذر تحليل التلاوة. يرجى المحاولة مرة أخرى.');
      }

      onReportReady(data);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'حدث خطأ أثناء الاتصال بالخادم. يرجى المحاولة مرة أخرى.';
      setErrorMessage(msg);
      setPhase('error');
    } finally {
      if (stepTimerRef.current !== null) {
        window.clearInterval(stepTimerRef.current);
        stepTimerRef.current = null;
      }
    }
  };

  const startRecording = async () => {
    if (!isOnline) {
      setErrorMessage('لا يوجد اتصال بالإنترنت حالياً. يرجى التحقق من الشبكة ثم إعادة المحاولة.');
      setPhase('error');
      return;
    }

    setErrorMessage(null);
    chunksRef.current = [];
    elapsedRef.current = 0;
    setElapsedSec(0);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      // Live microphone amplitude analyzer
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const dataArray = new Uint8Array(analyser.frequencyBinCount);

        const updateMeter = () => {
          analyser.getByteTimeDomainData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const v = (dataArray[i] - 128) / 128;
            sum += v * v;
          }
          setAudioLevel(Math.sqrt(sum / dataArray.length));
          rafRef.current = requestAnimationFrame(updateMeter);
        };
        rafRef.current = requestAnimationFrame(updateMeter);
      }

      const preferredMime = pickBestRecorderMimeType();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const finalMime = recorder.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        chunksRef.current = [];
        const duration = elapsedRef.current;
        cleanupMedia();

        if (blob.size < 800 || duration < 1) {
          setErrorMessage('التسجيل قصير جداً يا أمي. اقرئي لبضع ثوانٍ ثم اضغطي إيقاف.');
          setPhase('error');
          return;
        }

        void analyzeRecording(blob, finalMime, duration);
      };

      recorder.start(250);
      setPhase('recording');
      timerRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        setElapsedSec(elapsedRef.current);
      }, 1000);
    } catch (err) {
      cleanupMedia();
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMessage(
          'يرجى السماح للتطبيق باستخدام الميكروفون من إعدادات المتصفح حتى يستمع إلى تلاوتكِ.'
        );
      } else if (name === 'NotFoundError') {
        setErrorMessage('لم يتم العثور على ميكروفون متصل بهذا الجهاز.');
      } else {
        setErrorMessage('تعذر بدء التسجيل. يرجى التحقق من صلاحية الميكروفون وإعادة المحاولة.');
      }
      setPhase('error');
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="font-quran text-3xl font-bold text-forest-950 dark:text-ink">
        مراجعة التلاوة
      </h1>

      <div className="rounded-3xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 p-7 sm:p-10 text-center space-y-8">
        {/* Live Phase Indicator */}
        <div className="min-h-[32px] flex items-center justify-center">
          {phase === 'idle' && (
            <p className="text-base font-medium text-ink-muted">جاهز للتسجيل</p>
          )}
          {phase === 'recording' && (
            <p className="text-base font-semibold text-forest-900 dark:text-gold-400 tabular-nums">
              جاري التسجيل · {formatDuration(elapsedSec)}
            </p>
          )}
          {phase === 'analyzing' && (
            <p className="inline-flex items-center gap-2 text-base font-semibold text-forest-900 dark:text-gold-400">
              <Loader2 className="w-5 h-5 animate-spin text-gold-600" aria-hidden="true" />
              <span>{ANALYSIS_STEPS[analysisStep]}</span>
            </p>
          )}
        </div>

        {/* Real Audio Amplitude Waveform */}
        <WaveformVisualizer
          level={audioLevel}
          active={phase === 'recording'}
          tone={phase === 'recording' ? 'gold' : 'green'}
        />

        {/* Giant Accessible Action Button */}
        <div className="flex flex-col items-center gap-5">
          {phase === 'idle' || phase === 'error' ? (
            <button
              type="button"
              onClick={() => void startRecording()}
              className="min-h-[124px] min-w-[220px] sm:min-w-[260px] flex flex-col items-center justify-center gap-3 rounded-3xl bg-forest-900 px-8 py-6 text-white transition-all duration-200 hover:bg-forest-800 active:scale-[0.98] cursor-pointer"
            >
              <Mic className="w-10 h-10 text-gold-400" aria-hidden="true" />
              <span className="text-xl font-semibold">ابدئي التسجيل</span>
            </button>
          ) : phase === 'recording' ? (
            <button
              type="button"
              onClick={stopRecording}
              className="min-h-[124px] min-w-[220px] sm:min-w-[260px] flex flex-col items-center justify-center gap-3 rounded-3xl bg-error-text px-8 py-6 text-white transition-all duration-200 hover:opacity-95 active:scale-[0.98] cursor-pointer"
            >
              <Square className="w-9 h-9 fill-current" aria-hidden="true" />
              <span className="text-xl font-semibold">إيقاف التسجيل والمراجعة</span>
            </button>
          ) : (
            <div className="w-full max-w-md space-y-3 pt-2">
              {ANALYSIS_STEPS.map((step, idx) => (
                <div
                  key={step}
                  className={`flex items-center justify-between gap-3 py-2.5 border-b border-forest-900/8 dark:border-white/10 last:border-b-0 text-sm sm:text-base ${
                    idx <= analysisStep
                      ? 'text-forest-950 dark:text-ink font-medium'
                      : 'text-ink-muted/60'
                  }`}
                >
                  <span>{step}</span>
                  <span>
                    {idx < analysisStep ? 'اكتمل' : idx === analysisStep ? 'جاري الآن' : 'بانتظار'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Clear Error Message */}
        {phase === 'error' && errorMessage && (
          <div
            className="rounded-2xl bg-error-bg p-5 text-error-text text-right flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            role="alert"
          >
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="text-base leading-relaxed">{errorMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => void startRecording()}
              className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-xl bg-white dark:bg-surface border border-error-text/25 text-error-text font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>إعادة</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
