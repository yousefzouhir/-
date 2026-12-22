import React, { useEffect, useRef, useState } from 'react';
import {
  Radio,
  Pause,
  Play,
  Square,
  Volume2,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  RefreshCw,
} from 'lucide-react';
import { WaveformVisualizer } from './WaveformVisualizer';
import {
  downsampleFloat32,
  encodeFloat32ToPcm16Base64,
  formatQuranDisplayText,
  playErrorBeep,
  playSuccessChime,
  quranFontSizeClass,
  speakArabicGuidance,
  stopAllVoiceGuidance,
} from '../utils/audio';
import { enforceMotherAddress, pickPersonaPhrase } from '../utils/persona';
import type {
  DialectMode,
  LiveSessionServerMessage,
  LiveStatus,
  RafiqSettings,
  RecitationError,
  RecitationPosition,
} from '../types';

interface LiveCompanionViewProps {
  settings: RafiqSettings;
  isOnline: boolean;
}

function buildCorrectionSpeechText(
  err: RecitationError,
  dialect: DialectMode,
  leadPhrase?: string
): string {
  const fushaLead = `${leadPhrase || pickPersonaPhrase('errorLeadFusha')} `;
  const fushaPart = enforceMotherAddress(
    `${err.explanationFusha} الصحيح هو: ${err.expected}. ${err.howToCorrect}`
  );
  const darijaPart = enforceMotherAddress(`${err.explanationDarija} الصحيح هو: ${err.expected}.`);
  if (dialect === 'fusha') return `${fushaLead}${fushaPart}`;
  if (dialect === 'darija') {
    return `${pickPersonaPhrase('errorLeadDarija')} ${darijaPart}`;
  }
  return `${fushaLead}${fushaPart} ${enforceMotherAddress(err.explanationDarija)}`;
}

function getErrorGroupLabel(group: RecitationError['errorGroup']): string {
  if (group === 'memorization') return 'خطأ في الحفظ';
  if (group === 'tajweed') return 'خطأ في التجويد';
  if (group === 'pronunciation') return 'خطأ في النطق والمخارج';
  return 'يحتاج إعادة قراءة';
}

export const LiveCompanionView: React.FC<LiveCompanionViewProps> = ({ settings, isOnline }) => {
  const [active, setActive] = useState(false);
  const [status, setStatus] = useState<LiveStatus>('stopped');
  const [statusMessage, setStatusMessage] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [interim, setInterim] = useState('');
  const [position, setPosition] = useState<RecitationPosition | null>(null);
  const [alertError, setAlertError] = useState<RecitationError | null>(null);
  const [alertHeadline, setAlertHeadline] = useState('');
  const [showCorrection, setShowCorrection] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [retryFeedback, setRetryFeedback] = useState<{
    passed: boolean;
    fusha: string;
    darija: string;
  } | null>(null);
  const [isRetryingVerse, setIsRetryingVerse] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const graceTimerRef = useRef<number | null>(null);
  const lastVoiceAtRef = useRef<number>(Date.now());
  const hesitationShownRef = useRef(false);
  const statusRef = useRef<LiveStatus>('stopped');
  const settingsRef = useRef<RafiqSettings>(settings);
  const activeRef = useRef(false);

  const clearGraceTimer = () => {
    if (graceTimerRef.current !== null) {
      window.clearTimeout(graceTimerRef.current);
      graceTimerRef.current = null;
    }
  };

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    settingsRef.current = settings;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type: 'settings', settings }));
    }
  }, [settings]);

  const teardownSession = (sendStop = true) => {
    activeRef.current = false;
    clearGraceTimer();
    stopAllVoiceGuidance();
    setIsSpeaking(false);

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }
    if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
      void audioCtxRef.current.close();
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (wsRef.current) {
      try {
        if (sendStop && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        }
        wsRef.current.close();
      } catch {
        // ignore close errors
      }
      wsRef.current = null;
    }
    setAudioLevel(0);
    setActive(false);
    setStatus('stopped');
    setIsRetryingVerse(false);
  };

  useEffect(() => {
    return () => {
      teardownSession(true);
    };
  }, []);

  // Gentle hesitation encouragement when silent for ~7.5s while listening (visual only, never interrupts mic)
  useEffect(() => {
    if (!active || (status !== 'listening' && status !== 'identifying') || alertError || isRetryingVerse) {
      return;
    }
    const id = window.setInterval(() => {
      if (Date.now() - lastVoiceAtRef.current >= 7500 && !hesitationShownRef.current) {
        hesitationShownRef.current = true;
        setStatusMessage(pickPersonaPhrase('hesitation'));
      }
    }, 1500);
    return () => window.clearInterval(id);
  }, [active, status, alertError, isRetryingVerse]);

  const speakText = async (text: string) => {
    const s = settingsRef.current;
    setSpeechError(null);
    setIsSpeaking(true);
    try {
      await speakArabicGuidance(
        text,
        {
          onStart: () => setIsSpeaking(true),
          onEnd: () => setIsSpeaking(false),
          onError: (msg) => {
            setIsSpeaking(false);
            setSpeechError(msg);
          },
        },
        {
          voiceGender: s.voiceGender,
          voiceTone: s.voiceTone,
          speechSpeed: s.speechSpeed,
          voiceVolume: s.voiceVolume,
          repeats: s.correctionRepeats,
        }
      );
    } catch (err) {
      setIsSpeaking(false);
      setSpeechError(err instanceof Error ? err.message : 'تعذر تشغيل الصوت الإرشادي.');
    }
  };

  const startLiveSession = async () => {
    if (!isOnline) {
      setErrorMsg('لا يوجد اتصال بالإنترنت حالياً. يحتاج الرفيق المباشر إلى اتصال نشط.');
      return;
    }

    setErrorMsg(null);
    setSpeechError(null);
    setAlertError(null);
    setShowCorrection(false);
    setRetryFeedback(null);
    setTranscript('');
    setInterim('');
    setPosition(null);
    setIsRetryingVerse(false);
    setStatus('connecting');
    setStatusMessage(pickPersonaPhrase('startReading'));
    lastVoiceAtRef.current = Date.now();
    hesitationShownRef.current = false;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      streamRef.current = stream;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws/live`);
      wsRef.current = ws;

      ws.onopen = () => {
        activeRef.current = true;
        setActive(true);
        ws.send(JSON.stringify({ type: 'settings', settings: settingsRef.current }));

        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const audioCtx = new AudioCtx();
        audioCtxRef.current = audioCtx;
        const source = audioCtx.createMediaStreamSource(stream);
        // Smaller 2048-sample buffer (~42ms) for snappy live streaming latency
        const processor = audioCtx.createScriptProcessor(2048, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (ev) => {
          if (!activeRef.current || ws.readyState !== WebSocket.OPEN) return;
          const inputData = ev.inputBuffer.getChannelData(0);

          // Live amplitude meter + gentle hesitation clock
          let sumSq = 0;
          for (let i = 0; i < inputData.length; i++) {
            sumSq += inputData[i] * inputData[i];
          }
          const rms = Math.sqrt(sumSq / inputData.length);
          setAudioLevel(rms);
          if (rms >= 0.014) {
            lastVoiceAtRef.current = Date.now();
            hesitationShownRef.current = false;
          }

          // Do not stream audio while alert modal is paused waiting for mother
          if (statusRef.current === 'paused' || statusRef.current === 'alert' || statusRef.current === 'verifying') {
            return;
          }

          const pcm16k = downsampleFloat32(inputData, audioCtx.sampleRate, 16000);
          const base64 = encodeFloat32ToPcm16Base64(pcm16k);
          ws.send(JSON.stringify({ type: 'audio', audio: base64 }));
        };

        source.connect(processor);
        processor.connect(audioCtx.destination);
      };

      ws.onmessage = (event) => {
        let msg: LiveSessionServerMessage;
        try {
          msg = JSON.parse(event.data as string) as LiveSessionServerMessage;
        } catch {
          return;
        }

        if (msg.type === 'status' && msg.status) {
          setStatus(msg.status);
          if (msg.message) setStatusMessage(msg.message);
        }

        if (msg.type === 'info' && msg.message) {
          setStatusMessage(msg.message);
        }

        if (msg.type === 'transcript') {
          if (typeof msg.transcript === 'string') setTranscript(msg.transcript);
          if (typeof msg.interim === 'string') setInterim(msg.interim);
        }

        if (msg.type === 'position' && msg.position) {
          setPosition(msg.position);
        }

        if (msg.type === 'alert' && msg.alertError) {
          const alertPayload = msg.alertError;
          const alertPosition = msg.position;
          clearGraceTimer();
          const s = settingsRef.current;
          const fireAlert = () => {
            graceTimerRef.current = null;
            if (!activeRef.current) return;
            setStatus('alert');
            setAlertError(alertPayload);
            setAlertHeadline(
              settingsRef.current.dialect === 'darija'
                ? pickPersonaPhrase('errorLeadDarija')
                : pickPersonaPhrase('errorLeadFusha')
            );
            setShowCorrection(false);
            setRetryFeedback(null);
            setIsRetryingVerse(false);
            if (alertPosition) setPosition(alertPosition);
            playErrorBeep({
              enabled: s.alertSoundEnabled,
              volume: s.alertVolume,
              method: s.alertMethod,
            });
          };
          if (s.graceDelaySec > 0) {
            graceTimerRef.current = window.setTimeout(fireAlert, s.graceDelaySec * 1000);
          } else {
            fireAlert();
          }
        }

        if (msg.type === 'retry_result') {
          setIsRetryingVerse(false);
          setStatus('alert');
          const passed = Boolean(msg.passed);
          const fusha = passed
            ? enforceMotherAddress(msg.feedbackFusha || pickPersonaPhrase('retrySuccessFusha'))
            : enforceMotherAddress(msg.feedbackFusha || 'لا بأس يا أمي، لنعدها معاً بهدوء.');
          const darija = passed
            ? enforceMotherAddress(msg.feedbackDarija || pickPersonaPhrase('retrySuccessDarija'))
            : enforceMotherAddress(msg.feedbackDarija || 'ماشي مشكل يا أمي، نعاودوها غير بشوية.');
          setRetryFeedback({ passed, fusha, darija });
          if (passed) {
            playSuccessChime(settingsRef.current.alertVolume);
          }
          const activeDialect = settingsRef.current.dialect;
          const speak =
            activeDialect === 'fusha'
              ? fusha
              : activeDialect === 'darija'
                ? darija
                : `${fusha} ${darija}`;
          if (speak.trim()) {
            void speakText(speak);
          }
        }

        if (msg.type === 'error' && msg.message) {
          setErrorMsg(msg.message);
          if (msg.status) setStatus(msg.status);
        }
      };

      ws.onerror = () => {
        setErrorMsg('انقطع الاتصال المباشر بخدمة التحليل. يرجى التحقق من الإنترنت وإعادة المحاولة.');
        teardownSession(false);
      };

      ws.onclose = () => {
        if (activeRef.current) {
          teardownSession(false);
        }
      };
    } catch (err) {
      teardownSession(false);
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setErrorMsg(
          'يرجى السماح لتطبيق رفيق باستخدام الميكروفون من إعدادات المتصفح ليتمكن من الاستماع إلى قراءتكِ.'
        );
      } else {
        setErrorMsg('تعذر تشغيل الميكروفون. يرجى التحقق من الجهاز وإعادة المحاولة.');
      }
    }
  };

  const handleOpenCorrection = () => {
    if (!alertError) return;
    setShowCorrection(true);
    const spokenText = buildCorrectionSpeechText(alertError, settings.dialect, alertHeadline);
    void speakText(spokenText);
  };

  const handlePauseToggle = () => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    clearGraceTimer();
    stopAllVoiceGuidance();
    setIsSpeaking(false);

    if (status === 'paused') {
      ws.send(JSON.stringify({ type: 'resume' }));
      setStatus(position ? 'listening' : 'identifying');
    } else {
      ws.send(JSON.stringify({ type: 'pause' }));
      setStatus('paused');
    }
  };

  const handleRetryVerse = () => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN || !alertError) return;
    clearGraceTimer();
    stopAllVoiceGuidance();
    setIsSpeaking(false);
    setRetryFeedback(null);
    setIsRetryingVerse(true);
    ws.send(
      JSON.stringify({
        type: 'retry_verse',
        targetChapter: alertError.chapter,
        targetVerse: alertError.verse,
      })
    );
  };

  const handleContinueReading = () => {
    const ws = wsRef.current;
    clearGraceTimer();
    stopAllVoiceGuidance();
    setIsSpeaking(false);
    setAlertError(null);
    setShowCorrection(false);
    setRetryFeedback(null);
    setIsRetryingVerse(false);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'resume' }));
    }
    setStatus(position ? 'listening' : 'identifying');
  };

  const handleResetPosition = () => {
    const ws = wsRef.current;
    clearGraceTimer();
    stopAllVoiceGuidance();
    setIsSpeaking(false);
    setPosition(null);
    setTranscript('');
    setInterim('');
    setAlertError(null);
    setShowCorrection(false);
    setRetryFeedback(null);
    setIsRetryingVerse(false);
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'reset' }));
    }
  };

  const statusText = (() => {
    if (isRetryingVerse) return 'أعيدي قراءة الآية الآن بهدوء...';
    if (status === 'connecting') return 'جاري الاتصال بالاستماع المباشر...';
    if (status === 'identifying') return 'أستمع إليكِ لتحديد موضع القراءة تلقائياً...';
    if (status === 'listening') return 'رفيق يستمع إليكِ الآن';
    if (status === 'paused') return 'الاستماع متوقف مؤقتاً';
    if (status === 'alert') return 'توقفي قليلاً — يوجد موضع للمراجعة';
    if (status === 'verifying') return 'جاري التحقق من إعادة القراءة...';
    return 'جاهز للاستماع إليكِ';
  })();

  const isListeningLive =
    active && (status === 'listening' || status === 'identifying') && !alertError;

  const { dialect } = settings;

  return (
    <div className="space-y-6">
      <h1 className="font-quran text-3xl font-bold text-forest-950 dark:text-ink">
        الرفيق المباشر
      </h1>

      {/* Error Notice */}
      {errorMsg && (
        <div
          className="rounded-2xl bg-error-bg p-4 text-error-text flex items-start gap-3"
          role="alert"
        >
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-base leading-relaxed">{errorMsg}</p>
        </div>
      )}

      {/* Pre-start State */}
      {!active ? (
        <div className="rounded-3xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 p-8 sm:p-10 text-center space-y-6">
          <button
            type="button"
            onClick={() => void startLiveSession()}
            className="mx-auto min-h-[136px] min-w-[240px] w-full max-w-xs flex flex-col items-center justify-center gap-3 rounded-3xl bg-forest-900 px-8 py-7 text-white transition-all duration-200 hover:bg-forest-800 active:scale-[0.98] cursor-pointer"
          >
            <Radio className="w-10 h-10 text-gold-400" aria-hidden="true" />
            <span className="text-2xl font-semibold">ابدئي القراءة</span>
          </button>

          <button
            type="button"
            onClick={() =>
              playErrorBeep({
                enabled: settings.alertSoundEnabled,
                volume: settings.alertVolume,
                method: settings.alertMethod,
              })
            }
            className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2 rounded-xl border border-forest-900/12 dark:border-white/12 bg-forest-50 dark:bg-forest-100 text-forest-900 dark:text-ink text-sm font-medium hover:bg-forest-100 dark:hover:bg-white/10 transition-colors cursor-pointer"
          >
            <Volume2 className="w-4 h-4" aria-hidden="true" />
            <span>تجربة صوت التنبيه</span>
          </button>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Active Listening Panel */}
          <div className="rounded-3xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-forest-900/8 dark:border-white/10 pb-5">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5">
                  {status === 'connecting' || status === 'verifying' ? (
                    <Loader2 className="w-5 h-5 animate-spin text-gold-600" aria-hidden="true" />
                  ) : status === 'alert' ? (
                    <AlertTriangle className="w-5 h-5 text-alert-text" aria-hidden="true" />
                  ) : (
                    <Radio
                      className={`w-5 h-5 ${
                        isListeningLive
                          ? 'text-forest-800 dark:text-gold-400'
                          : 'text-ink-muted'
                      }`}
                      aria-hidden="true"
                    />
                  )}
                  <p className="text-lg font-semibold text-forest-950 dark:text-ink">{statusText}</p>
                </div>
                {statusMessage && (
                  <p className="text-sm text-ink-muted">{statusMessage}</p>
                )}
              </div>

              {/* Clean unboxed position metadata */}
              {position && (
                <div className="text-sm sm:text-base text-forest-900 dark:text-gold-400 font-medium flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                  <span className="font-quran text-xl font-bold">{position.chapterName}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {position.startVerse === position.endVerse
                      ? `الآية ${position.startVerse}`
                      : `الآيات ${position.startVerse}–${position.endVerse}`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>ص {position.page}</span>
                  <span aria-hidden="true">·</span>
                  <span>الحزب {position.hizb}</span>
                </div>
              )}
            </div>

            {/* Real Microphone Amplitude Meter */}
            <WaveformVisualizer
              level={audioLevel}
              active={isListeningLive || isRetryingVerse}
              tone={status === 'alert' || isRetryingVerse ? 'gold' : 'green'}
            />

            {/* Alert Card triggered with «طييط طييط» */}
            {alertError && (
              <div
                className="rounded-2xl bg-alert-bg border border-alert-border/40 p-6 sm:p-7 space-y-5"
                role="alert"
              >
                <div className="space-y-2">
                  <p className="text-sm font-medium text-alert-text">
                    {getErrorGroupLabel(alertError.errorGroup)} · {alertError.errorType} · الآية{' '}
                    {alertError.verse}
                  </p>
                  <h2 className="font-quran text-2xl sm:text-3xl font-bold text-forest-950 dark:text-ink leading-relaxed">
                    {alertHeadline || 'لحظة يا أمي، دعينا نصحح هذا الموضع معاً.'}
                  </h2>
                </div>

                {!showCorrection ? (
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={handleOpenCorrection}
                      className="min-h-[56px] px-7 py-3 rounded-2xl bg-forest-900 dark:bg-gold-500 text-white text-lg font-semibold hover:bg-forest-800 dark:hover:bg-gold-600 transition-colors inline-flex items-center justify-center gap-2.5 cursor-pointer"
                    >
                      <Volume2 className="w-5 h-5 text-gold-400 dark:text-white" aria-hidden="true" />
                      <span>تصحيح الخطأ</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleContinueReading}
                      className="min-h-[56px] px-6 py-3 rounded-2xl bg-white dark:bg-surface border border-forest-900/15 dark:border-white/15 text-forest-950 dark:text-ink text-base font-medium hover:bg-forest-50 dark:hover:bg-forest-100 transition-colors cursor-pointer"
                    >
                      متابعة القراءة
                    </button>
                  </div>
                ) : (
                  <div className="space-y-5 pt-2">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {alertError.spoken && (
                        <div className="rounded-xl bg-white dark:bg-surface p-4 space-y-1">
                          <span className="text-xs font-medium text-error-text">ما نطقتِ به</span>
                          <p className="font-quran text-2xl text-forest-950 dark:text-ink">
                            {alertError.spoken}
                          </p>
                        </div>
                      )}
                      <div className="rounded-xl bg-white dark:bg-surface p-4 space-y-1">
                        <span className="text-xs font-medium text-forest-800 dark:text-gold-400">
                          الصحيح برواية ورش
                        </span>
                        <p className="font-quran text-2xl font-bold text-forest-900 dark:text-gold-400">
                          {formatQuranDisplayText(alertError.expected, settings.showTashkeel)}
                        </p>
                      </div>
                    </div>

                    <div className="space-y-2.5 text-base leading-relaxed text-forest-950 dark:text-ink">
                      {(dialect === 'both' || dialect === 'fusha') && (
                        <p>{alertError.explanationFusha}</p>
                      )}
                      {(dialect === 'both' || dialect === 'darija') && (
                        <p className="text-forest-900 dark:text-gold-400 font-medium">
                          بالدارجة المغربية: {alertError.explanationDarija}
                        </p>
                      )}
                      <p className="text-sm text-ink-muted">
                        طريقة التصحيح: {alertError.howToCorrect}
                      </p>
                    </div>

                    {speechError && (
                      <p className="text-sm text-error-text">{speechError}</p>
                    )}

                    {/* Retry Result Feedback */}
                    {retryFeedback && (
                      <div
                        className={`rounded-xl p-4 flex items-start gap-3 ${
                          retryFeedback.passed
                            ? 'bg-forest-100 text-forest-950 dark:text-ink'
                            : 'bg-white dark:bg-surface text-forest-950 dark:text-ink border border-forest-900/15 dark:border-white/15'
                        }`}
                      >
                        <CheckCircle2
                          className={`w-5 h-5 shrink-0 mt-0.5 ${
                            retryFeedback.passed
                              ? 'text-forest-800 dark:text-gold-400'
                              : 'text-gold-600'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="space-y-1 text-base">
                          {(dialect === 'both' || dialect === 'fusha') && (
                            <p className="font-medium">{retryFeedback.fusha}</p>
                          )}
                          {(dialect === 'both' || dialect === 'darija') && (
                            <p className="text-sm text-ink-muted">{retryFeedback.darija}</p>
                          )}
                        </div>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3 pt-2">
                      <button
                        type="button"
                        disabled={isSpeaking}
                        onClick={() =>
                          void speakText(
                            buildCorrectionSpeechText(alertError, dialect, alertHeadline)
                          )
                        }
                        className="min-h-[52px] px-5 py-2.5 rounded-xl bg-white dark:bg-surface border border-forest-900/15 dark:border-white/15 text-forest-950 dark:text-ink text-base font-medium hover:bg-forest-50 dark:hover:bg-forest-100 transition-colors inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                      >
                        <Volume2 className="w-5 h-5 text-forest-800 dark:text-gold-400" aria-hidden="true" />
                        <span>{isSpeaking ? 'يتحدث رفيق الآن...' : 'الاستماع للتصحيح مجدداً'}</span>
                      </button>

                      {settings.requireVerseRetry && (
                        <button
                          type="button"
                          disabled={isRetryingVerse}
                          onClick={handleRetryVerse}
                          className="min-h-[52px] px-5 py-2.5 rounded-xl bg-gold-500 text-white text-base font-semibold hover:bg-gold-600 transition-colors inline-flex items-center gap-2 disabled:opacity-60 cursor-pointer"
                        >
                          <RotateCcw className="w-5 h-5" aria-hidden="true" />
                          <span>
                            {isRetryingVerse ? 'جاري الاستماع للإعادة...' : 'أعيدي قراءة الآية'}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={handleContinueReading}
                        className="min-h-[52px] px-6 py-2.5 rounded-xl bg-forest-900 dark:bg-forest-800 text-white text-base font-semibold hover:bg-forest-800 dark:hover:bg-forest-700 transition-colors cursor-pointer"
                      >
                        متابعة القراءة
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Authentic Warsh Verses Auto-Detected During Reading */}
            {position && position.matchedVerses.length > 0 && (
              <div
                className={`rounded-2xl p-6 sm:p-8 space-y-4 border ${
                  settings.nightReadingMode
                    ? 'night-reading-surface'
                    : 'bg-forest-50 dark:bg-forest-100 border-forest-900/10 dark:border-white/10'
                }`}
              >
                <p className="text-sm text-ink-muted">
                  النص المعتمد برواية ورش عن نافع
                  {position.startedMidAyah ? ' · بدأتِ من وسط الآية' : ''}
                </p>
                <div
                  className={`font-quran leading-[2.4] text-right ${quranFontSizeClass(settings.quranFontSize)} ${
                    settings.nightReadingMode ? '' : 'text-forest-950 dark:text-ink'
                  }`}
                >
                  {position.matchedVerses.map((v, idx) => {
                    const isFocused =
                      settings.verseDisplayMode === 'highlight' &&
                      (alertError
                        ? alertError.chapter === v.chapter && alertError.verse === v.verse
                        : idx === position.matchedVerses.length - 1);
                    return (
                      <span
                        key={`${v.chapter}:${v.verse}`}
                        className={`inline ${
                          isFocused
                            ? 'bg-gold-100/80 dark:bg-gold-500/20 rounded-xl px-1.5 py-0.5'
                            : ''
                        }`}
                      >
                        {formatQuranDisplayText(v.text, settings.showTashkeel)}{' '}
                        <span className="text-lg text-gold-600 dark:text-gold-400 mx-1">
                          ﴿{v.verse}﴾
                        </span>{' '}
                      </span>
                    );
                  })}
                  {position.contextAfter.slice(0, 1).map((v) => (
                    <span
                      key={`next-${v.chapter}:${v.verse}`}
                      className={`inline ${
                        settings.verseDisplayMode === 'highlight' ? 'opacity-45' : ''
                      }`}
                    >
                      {formatQuranDisplayText(v.text, settings.showTashkeel)}{' '}
                      <span className="text-lg mx-1">﴿{v.verse}﴾</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            {/* Quiet Live Recognized Words */}
            {(transcript || interim) && (
              <div className="space-y-1.5 pt-1">
                <p className="text-xs font-medium text-ink-muted">ما يسمعه رفيق الآن:</p>
                <p className="text-base sm:text-lg leading-relaxed text-ink">
                  {transcript}{' '}
                  {interim && <span className="text-ink-muted">{interim}</span>}
                </p>
              </div>
            )}

            {/* Large Easy Controls */}
            <div className="flex flex-wrap items-center justify-center gap-3 pt-4 border-t border-forest-900/8 dark:border-white/10">
              <button
                type="button"
                onClick={handlePauseToggle}
                disabled={status === 'alert' || status === 'connecting'}
                className="min-h-[52px] px-6 py-2.5 rounded-2xl bg-forest-50 dark:bg-forest-100 border border-forest-900/15 dark:border-white/15 text-forest-950 dark:text-ink text-base font-medium hover:bg-forest-100 dark:hover:bg-white/10 transition-colors inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
              >
                {status === 'paused' ? (
                  <>
                    <Play className="w-5 h-5" aria-hidden="true" />
                    <span>استئناف القراءة</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-5 h-5" aria-hidden="true" />
                    <span>إيقاف مؤقت</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleResetPosition}
                className="min-h-[52px] px-5 py-2.5 rounded-2xl bg-white dark:bg-surface border border-forest-900/15 dark:border-white/15 text-forest-900 dark:text-ink text-base font-medium hover:bg-forest-50 dark:hover:bg-forest-100 transition-colors inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" aria-hidden="true" />
                <span>موضع جديد</span>
              </button>

              <button
                type="button"
                onClick={() => teardownSession(true)}
                className="min-h-[52px] px-6 py-2.5 rounded-2xl bg-error-bg text-error-text text-base font-medium hover:opacity-90 transition-opacity inline-flex items-center gap-2 cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" aria-hidden="true" />
                <span>إنهاء الجلسة</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
