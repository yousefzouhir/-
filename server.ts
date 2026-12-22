import 'dotenv/config';
import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { LiveServerMessage, Modality } from '@google/genai';
import { warshCorpus } from './server/quranWarsh';
import {
  analyzeRecitationAcoustic,
  liveAi,
  normalizeAudioMimeType,
  synthesizeArabicGuidance,
  transcribeRecitationAudio,
  verifyVerseRetry,
} from './server/gemini';
import { computePcmRms, pcm16ToWav } from './server/audioUtils';
import {
  changePassword,
  clearSessionCookie,
  createSession,
  getSessionFromRequest,
  isAuthConfigured,
  requireAuth,
  revokeSession,
  setSessionCookie,
  setupInitialAccount,
  verifyCredentials,
  verifySameOriginOrHeader,
} from './server/auth';
import type {
  DailyVerseMode,
  LiveSessionClientMessage,
  LiveSessionServerMessage,
  RecitationPosition,
  RecitationReport,
} from './src/types';

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Load verified Warsh 'an Nafi' corpus into memory once at boot
warshCorpus.load();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '25mb' }));

function getFriendlyGeminiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/API_KEY_INVALID|PERMISSION_DENIED|401|403/i.test(msg)) {
    return 'خدمة الذكاء الاصطناعي غير مفعلة حالياً. يرجى التحقق من مفتاح API في إعدادات المشروع.';
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(msg)) {
    return 'بلغت خدمة التحليل حد الاستخدام المؤقت. يرجى الانتظار قليلاً ثم المحاولة مرة أخرى.';
  }
  if (/timeout|ETIMEDOUT|ECONNRESET|ENOTFOUND/i.test(msg)) {
    return 'تعذر الاتصال بخدمة التحليل بسبب الشبكة. يرجى التحقق من اتصال الإنترنت وإعادة المحاولة.';
  }
  return 'حدث خطأ أثناء تحليل التلاوة. يرجى إعادة المحاولة.';
}

// Health and corpus attribution endpoint (never exposes secrets)
app.get('/api/health', (_req: Request, res: Response) => {
  const stats = warshCorpus.getCorpusStats();
  res.json({
    ok: true,
    aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    corpus: stats,
  });
});

// Authentication state & endpoints (persistent HttpOnly session cookie, scrypt hashed password)
app.get('/api/auth/me', (req: Request, res: Response) => {
  const session = getSessionFromRequest(req);
  res.json({
    configured: isAuthConfigured(),
    authenticated: Boolean(session),
    username: session?.username ?? null,
  });
});

app.post('/api/auth/setup', async (req: Request, res: Response) => {
  if (!verifySameOriginOrHeader(req)) {
    res.status(403).json({ error: 'طلب غير مسموح به.' });
    return;
  }
  const username = typeof req.body?.username === 'string' ? req.body.username : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const result = await setupInitialAccount(username, password);
  if (!result.ok || !result.username) {
    res.status(400).json({ error: result.error || 'تعذر إنشاء الحساب.' });
    return;
  }
  const token = createSession(result.username);
  setSessionCookie(req, res, token);
  res.json({ ok: true, username: result.username });
});

app.post('/api/auth/login', async (req: Request, res: Response) => {
  if (!verifySameOriginOrHeader(req)) {
    res.status(403).json({ error: 'طلب غير مسموح به.' });
    return;
  }
  if (!isAuthConfigured()) {
    res.status(400).json({ error: 'لم يتم إنشاء الحساب بعد.' });
    return;
  }
  const username = typeof req.body?.username === 'string' ? req.body.username : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const valid = await verifyCredentials(username, password);
  if (!valid) {
    res.status(401).json({ error: 'اسم المستخدم أو كلمة المرور غير صحيحة.' });
    return;
  }
  const token = createSession(username.trim());
  setSessionCookie(req, res, token);
  res.json({ ok: true, username: username.trim() });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  if (!verifySameOriginOrHeader(req)) {
    res.status(403).json({ error: 'طلب غير مسموح به.' });
    return;
  }
  revokeSession(req);
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.post('/api/auth/change-password', requireAuth, async (req: Request, res: Response) => {
  const currentPassword =
    typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
  const result = await changePassword(req, currentPassword, newPassword);
  if (!result.ok) {
    res.status(400).json({ error: result.error || 'تعذر تغيير كلمة المرور.' });
    return;
  }
  res.json({ ok: true });
});

// Authentic verbatim Warsh daily/time/random verse (never AI generated)
app.get('/api/quran/daily', (req: Request, res: Response) => {
  const rawMode = String(req.query.mode || 'daily');
  const mode: DailyVerseMode =
    rawMode === 'time' || rawMode === 'random' ? rawMode : 'daily';
  const rawHour = Number(req.query.hour);
  const hour = Number.isFinite(rawHour) && rawHour >= 0 && rawHour <= 23
    ? Math.floor(rawHour)
    : new Date().getHours();
  res.json(warshCorpus.getFeaturedVerse(mode, hour));
});

// Full authentic Warsh recitation lookup helper
app.post('/api/quran/locate', requireAuth, (req: Request, res: Response) => {
  try {
    const transcript = typeof req.body?.transcript === 'string' ? req.body.transcript.trim() : '';
    if (!transcript) {
      res.status(400).json({ error: 'يرجى إرسال نص التلاوة للبحث.' });
      return;
    }
    const position = warshCorpus.locateRecitationPosition(transcript);
    res.json({ position });
  } catch (err) {
    console.error('Locate error:', err);
    res.status(500).json({ error: 'تعذر البحث في نص المصحف.' });
  }
});

/**
 * POST /api/recitation/analyze
 * 4-stage separated pipeline:
 * 1) STT transcription (gemini-3.5-transcribe)
 * 2) Authentic Warsh corpus localization (quran-warsh.json)
 * 3) Deterministic word alignment + Acoustic Tajweed & Hifz verification (gemini-helium)
 * 4) Structured educational report (Fusha + Moroccan Darija)
 * Audio is processed purely in memory and discarded immediately after response.
 */
app.post('/api/recitation/analyze', requireAuth, async (req: Request, res: Response) => {
  const startTime = Date.now();
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'خدمة الذكاء الاصطناعي غير متوفرة حالياً لأن مفتاح الخدمة غير مهيأ.',
      });
      return;
    }

    const audioBase64 = typeof req.body?.audioBase64 === 'string' ? req.body.audioBase64 : '';
    const mimeType = normalizeAudioMimeType(
      typeof req.body?.mimeType === 'string' ? req.body.mimeType : 'audio/webm'
    );
    const durationSec =
      typeof req.body?.durationSec === 'number' && Number.isFinite(req.body.durationSec)
        ? Math.max(0, Math.round(req.body.durationSec))
        : undefined;

    if (!audioBase64 || audioBase64.length < 200) {
      res.status(400).json({
        error: 'التسجيل الصوتي قصير جداً أو فارغ. يرجى القراءة لبضع ثوانٍ ثم إيقاف التسجيل.',
      });
      return;
    }

    if (audioBase64.length > 22_000_000) {
      res.status(413).json({
        error: 'حجم التسجيل كبير جداً. يرجى تقسيم التلاوة إلى مقاطع أقصر (دقيقتين أو ثلاث).',
      });
      return;
    }

    const baseStats = warshCorpus.getCorpusStats();

    // Stage 1: Real Speech-to-Text transcription
    const transcript = await transcribeRecitationAudio(audioBase64, mimeType);
    const cleanedWords = transcript.replace(/[^\u0621-\u064A\s]/g, '').trim();

    if (!cleanedWords || cleanedWords.split(/\s+/).filter(Boolean).length < 2) {
      const noSpeechReport: RecitationReport = {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        durationSec,
        status: 'no_speech',
        position: null,
        transcript,
        summaryFusha:
          'لم أتمكن من سماع تلاوة واضحة في هذا التسجيل يا أمي. تأكدي من قرب الميكروفون ثم أعيدي القراءة بهدوء.',
        summaryDarija:
          'ما سمعتش القراءة مزيان يا أمي. قرّبي الميكرو شوية وعاودي قراي بشوية علينا.',
        encouragement: 'لا بأس يا أمي، جربي مرة أخرى وأنا معكِ.',
        errors: [],
        alignment: [],
        textSource: baseStats.source,
      };
      res.json(noSpeechReport);
      return;
    }

    // Stage 2: Automatic position detection against all 6,236 authentic Warsh verses
    const position = warshCorpus.locateRecitationPosition(transcript);

    if (!position || position.confidence < 0.36) {
      const unclearReport: RecitationReport = {
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        durationSec,
        status: 'position_unclear',
        position: position || null,
        transcript,
        summaryFusha:
          'لم أستطع تحديد موضع السورة أو الآية بثقة كافية حتى لا أصدر تصحيحاً خاطئاً يا أمي. من فضلك أعيدي قراءة بضع كلمات إضافية أو بصوت أوضح.',
        summaryDarija:
          'ما قديتش نعرف بالضبط فين واصلة فالمصحف باش ما نعطيكش تصحيح غالط يا أمي. عاودي قراي غير شي آية كاملة ولا جوج بصوت واضح.',
        encouragement: 'الدقة والأمانة مع كلام الله أولاً يا أمي، لذلك أطلب منكِ إعادة المقطع بلطف.',
        errors: [],
        alignment: [],
        textSource: baseStats.source,
        limitationsNote:
          'تم إيقاف التصحيح التلقائي لأن نسبة التأكد من موضع الآية غير كافية.',
      };
      res.json(unclearReport);
      return;
    }

    // Stage 3A: Deterministic word-by-word alignment against exact Warsh text
    const alignment = warshCorpus.alignWordsWithWarsh(transcript, position);

    const rawOptions = req.body?.options && typeof req.body.options === 'object' ? req.body.options : {};
    const acousticOptions = {
      correctMemorization: rawOptions.correctMemorization !== false,
      correctTajweed: rawOptions.correctTajweed !== false,
      correctPronunciation: rawOptions.correctPronunciation !== false,
      interventionLevel: (rawOptions.interventionLevel === 'strict' ? 'strict' : 'balanced') as
        | 'strict'
        | 'balanced',
      explanationDepth: (rawOptions.explanationDepth === 'detailed' ? 'detailed' : 'brief') as
        | 'brief'
        | 'detailed',
    };

    // Stage 3B: Acoustic Hifz & Tajweed analysis on the REAL audio signal + authentic Warsh text
    const acoustic = await analyzeRecitationAcoustic({
      audioBase64,
      mimeType,
      transcript,
      position,
      alignment,
      liveMode: false,
      options: acousticOptions,
    });

    const report: RecitationReport = {
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      durationSec: durationSec ?? Math.round((Date.now() - startTime) / 1000),
      status: acoustic.status,
      position,
      transcript,
      summaryFusha: acoustic.summaryFusha,
      summaryDarija: acoustic.summaryDarija,
      encouragement: acoustic.encouragement,
      errors: acoustic.errors,
      alignment,
      textSource: baseStats.source,
      limitationsNote:
        'تنبيه مهم: بعض أحكام التجويد الدقيقة ومخارج الحروف الخفية تتطلب أحياناً سماع معلم أو معلمة متقنة؛ المواضع غير المؤكدة تُوسم بعبارة «يحتاج مراجعة بشرية».',
    };

    res.json(report);
  } catch (err) {
    console.error('Analyze recitation error:', err);
    res.status(500).json({ error: getFriendlyGeminiError(err) });
  }
});

/**
 * POST /api/tts
 * Generates calm, warm, respectful Arabic spoken guidance via gemini-3.8-flash-lite-tts.
 */
app.post('/api/tts', requireAuth, async (req: Request, res: Response) => {
  try {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'خدمة النطق الصوتي غير مهيأة حالياً.',
      });
      return;
    }

    const text = typeof req.body?.text === 'string' ? req.body.text.trim() : '';
    if (!text) {
      res.status(400).json({ error: 'لا يوجد نص لتحويله إلى صوت.' });
      return;
    }

    const voiceGender = req.body?.voiceGender === 'male' ? 'male' : 'female';
    const voiceTone = req.body?.voiceTone === 'natural' ? 'natural' : 'calm';
    const speechSpeed =
      req.body?.speechSpeed === 'slow' || req.body?.speechSpeed === 'fast'
        ? req.body.speechSpeed
        : 'normal';

    const { audioBase64, mimeType } = await synthesizeArabicGuidance(text, {
      voiceGender,
      voiceTone,
      speechSpeed,
    });
    res.json({ audioBase64, mimeType });
  } catch (err) {
    console.error('TTS error:', err);
    res.status(500).json({ error: getFriendlyGeminiError(err) });
  }
});

// Create HTTP server & attach dedicated WebSocketServer for /ws/live
const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  try {
    const pathname = new URL(request.url || '/', 'http://localhost').pathname;
    if (pathname === '/ws/live') {
      const session = getSessionFromRequest(request);
      if (!session) {
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  } catch {
    socket.destroy();
  }
});

/**
 * Real-time Live Listening Session (/ws/live):
 * - Streams 16kHz PCM audio to gemini-3.5-transcribe-live for instant transcript updates
 * - Auto-locates Surah/Ayah/Page/Hizb across all 6,236 authentic Warsh verses
 * - Runs periodic VAD-gated acoustic Hifz & Tajweed verification during reading (NEVER waits until end)
 * - Strictly gates alerts to high-confidence confirmed errors to prevent false alarms & breath interruptions
 * - Discards all audio buffers from RAM immediately on pause, alert, reset, or disconnect
 */
wss.on('connection', async (clientWs: WebSocket) => {
  const sendMsg = (payload: LiveSessionServerMessage) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(JSON.stringify(payload));
    }
  };

  if (!process.env.GEMINI_API_KEY) {
    sendMsg({
      type: 'error',
      status: 'error',
      message: 'خدمة الذكاء الاصطناعي غير مهيأة حالياً.',
    });
    clientWs.close();
    return;
  }

  let liveOptions = {
    correctMemorization: true,
    correctTajweed: true,
    correctPronunciation: true,
    interventionLevel: 'balanced' as 'strict' | 'balanced',
    confirmBeforeInterrupt: true,
    repeatAlertOnRecurring: false,
    explanationDepth: 'brief' as 'brief' | 'detailed',
  };

  let closed = false;
  let isPaused = false;
  let isVerifyingRetry = false;
  let retryTarget: { chapter: number; verse: number } | null = null;
  let retryPcmChunks: Buffer[] = [];
  let retrySilenceFrames = 0;
  let retryHasSpeech = false;

  let sessionEpoch = 0;
  let pendingCheck = false;
  let transcriptHistory = '';
  let recentSegmentText = '';
  let lockedPosition: RecitationPosition | null = null;
  let alertedKeys = new Set<string>();
  let lastAlertAt = 0;
  let lastAnalysisAt = 0;
  let isAnalyzing = false;

  // Low-latency rolling active-speech PCM buffer (16kHz, 16-bit mono = 32,000 bytes/sec)
  // Retains ONLY fresh speech (max 4.5s) — never queues stale audio behind slow calls!
  let speechPcmChunks: Buffer[] = [];
  let speechTotalBytes = 0;
  let consecutiveSpeechBytes = 0;
  let consecutiveSilenceMs = 0;
  let lastCheckSnapshotText = '';
  const MIN_SPEECH_RMS = 0.013;
  const MAX_WINDOW_BYTES = 32_000 * 4.5;
  const ANALYSIS_TRIGGER_BYTES = 32_000 * 1.8; // analyze after ~1.8s of active speech
  const PAUSE_TRIGGER_BYTES = 32_000 * 1.1; // or ~1.1s followed by brief natural pause
  const PAUSE_SILENCE_MS = 450;
  const MISMATCH_TRIGGER_BYTES = 32_000 * 1.1; // instant trigger when live STT sees a mismatch
  const ANALYSIS_COOLDOWN_MS = 900;
  const ALERT_COOLDOWN_MS = 2500;

  let liveTranscribeSession: Awaited<ReturnType<typeof liveAi.live.connect>> | null = null;
  let useLiveTranscribeFallback = false;

  const clearBuffers = () => {
    speechPcmChunks = [];
    speechTotalBytes = 0;
    consecutiveSpeechBytes = 0;
    consecutiveSilenceMs = 0;
    recentSegmentText = '';
    lastCheckSnapshotText = '';
    pendingCheck = false;
  };

  const tryLocatePosition = (textSource: string) => {
    const cleaned = textSource.trim();
    if (cleaned.split(/\s+/).filter(Boolean).length < 2) return;
    const hint = lockedPosition
      ? { chapter: lockedPosition.chapter, startVerse: lockedPosition.startVerse }
      : undefined;
    const located = warshCorpus.locateRecitationPosition(cleaned, hint);
    if (located && located.confidence >= 0.42) {
      const changed =
        !lockedPosition ||
        lockedPosition.chapter !== located.chapter ||
        lockedPosition.startVerse !== located.startVerse ||
        lockedPosition.endVerse !== located.endVerse;
      lockedPosition = located;
      if (changed) {
        sendMsg({ type: 'position', position: located });
        if (!isPaused && !isVerifyingRetry) {
          sendMsg({ type: 'status', status: 'listening' });
        }
      }
    }
  };

  const buildPreviousContextText = (pos: RecitationPosition): string => {
    if (!pos.contextBefore || pos.contextBefore.length === 0) return '';
    return pos.contextBefore
      .slice(-2)
      .map((v) => `[${v.chapter}:${v.verse}] ${v.text}`)
      .join('\n');
  };

  const triggerLatestCheck = (force = false) => {
    if (closed || isPaused || isVerifyingRetry) return;
    if (speechTotalBytes < 32_000 * 0.9) return;
    if (isAnalyzing) {
      // Single-slot latest-wins: never queue old snapshots!
      pendingCheck = true;
      return;
    }
    if (!force && Date.now() - lastAnalysisAt < ANALYSIS_COOLDOWN_MS) {
      pendingCheck = true;
      return;
    }

    const pcmSnapshot = Buffer.concat(speechPcmChunks);
    const textSnapshot = recentSegmentText.trim() || lastCheckSnapshotText;
    lastCheckSnapshotText = recentSegmentText.trim();

    // Keep short overlap (~0.9s) so words crossing boundaries are never clipped
    const keepBytes = Math.round(32_000 * 0.9);
    const kept: Buffer[] = [];
    let keptSize = 0;
    for (let i = speechPcmChunks.length - 1; i >= 0 && keptSize < keepBytes; i--) {
      kept.unshift(speechPcmChunks[i]);
      keptSize += speechPcmChunks[i].length;
    }
    speechPcmChunks = kept;
    speechTotalBytes = keptSize;
    consecutiveSpeechBytes = 0;
    consecutiveSilenceMs = 0;
    pendingCheck = false;

    void runLiveAcousticCheck(pcmSnapshot, textSnapshot, sessionEpoch);
  };

  const runLiveAcousticCheck = async (
    pcmSnapshot: Buffer,
    textSnapshot: string,
    epoch: number
  ) => {
    if (closed || isPaused || isVerifyingRetry || isAnalyzing) return;
    isAnalyzing = true;
    lastAnalysisAt = Date.now();

    try {
      const wavBuffer = pcm16ToWav(pcmSnapshot, 16000, 1);
      const audioBase64 = wavBuffer.toString('base64');

      let segmentTranscript = textSnapshot.trim();

      // Only run a separate STT round-trip when position is NOT yet locked and live STT isn't feeding text
      const needsInitialStt =
        (!lockedPosition || lockedPosition.confidence < 0.5) &&
        (!segmentTranscript || useLiveTranscribeFallback);

      if (needsInitialStt) {
        try {
          const stt = await transcribeRecitationAudio(audioBase64, 'audio/wav');
          if (epoch !== sessionEpoch || closed || isPaused || isVerifyingRetry) return;
          if (stt) {
            segmentTranscript = stt;
            transcriptHistory = `${transcriptHistory} ${stt}`.trim().slice(-1500);
            sendMsg({ type: 'transcript', transcript: transcriptHistory });
          }
        } catch (err) {
          console.error('Live initial STT error:', err);
        }
      }

      if (epoch !== sessionEpoch || closed || isPaused || isVerifyingRetry) return;

      // Update/lock authentic Warsh position when we have transcript text
      if (segmentTranscript && segmentTranscript.split(/\s+/).filter(Boolean).length >= 2) {
        const locateQuery = lockedPosition
          ? segmentTranscript
          : `${transcriptHistory} ${segmentTranscript}`;
        tryLocatePosition(locateQuery);
      }

      // If still no confident position lock, keep listening quietly without false alerts
      if (!lockedPosition || lockedPosition.confidence < 0.5) {
        sendMsg({
          type: 'status',
          status: 'identifying',
          message: 'أستمع إليكِ يا أمي لتحديد الموضع تلقائياً...',
        });
        return;
      }

      // Refine window around the current phrase while keeping previous verses as context
      const activePos =
        (segmentTranscript &&
          warshCorpus.locateRecitationPosition(segmentTranscript, {
            chapter: lockedPosition.chapter,
            startVerse: lockedPosition.startVerse,
          })) ||
        lockedPosition;

      const alignment = segmentTranscript
        ? warshCorpus.alignWordsWithWarsh(segmentTranscript, activePos)
        : [];
      const previousContextText = buildPreviousContextText(activePos);

      // Single fast acoustic analysis pass directly on the fresh PCM audio
      const acoustic = await analyzeRecitationAcoustic({
        audioBase64,
        mimeType: 'audio/wav',
        transcript: segmentTranscript,
        position: activePos,
        alignment,
        previousContextText,
        liveMode: true,
        options: {
          correctMemorization: liveOptions.correctMemorization,
          correctTajweed: liveOptions.correctTajweed,
          correctPronunciation: liveOptions.correctPronunciation,
          interventionLevel: liveOptions.interventionLevel,
          explanationDepth: liveOptions.explanationDepth,
        },
      });

      if (epoch !== sessionEpoch || closed || isPaused || isVerifyingRetry) return;

      // Respect confirmBeforeInterrupt & repeatAlertOnRecurring settings
      const confirmedError = acoustic.errors.find((e) => {
        const key = `${e.chapter}:${e.verse}:${e.word}:${e.errorType}`;
        if (!liveOptions.repeatAlertOnRecurring && alertedKeys.has(key)) return false;
        if (e.errorGroup === 'uncertain' || !e.expected.trim()) return false;
        if (liveOptions.confirmBeforeInterrupt) {
          return e.confidence === 'high' && !e.needsHumanReview;
        }
        return e.confidence === 'high' || e.confidence === 'medium';
      });

      if (confirmedError && Date.now() - lastAlertAt > ALERT_COOLDOWN_MS) {
        const key = `${confirmedError.chapter}:${confirmedError.verse}:${confirmedError.word}:${confirmedError.errorType}`;
        alertedKeys.add(key);
        lastAlertAt = Date.now();
        sessionEpoch += 1;
        isPaused = true;
        clearBuffers();

        sendMsg({
          type: 'alert',
          status: 'alert',
          alertError: confirmedError,
          position: activePos,
        });
      }
    } catch (err) {
      if (epoch === sessionEpoch && !closed) {
        console.error('Live acoustic analysis error:', err);
        sendMsg({
          type: 'info',
          message: 'لحظة يا أمي، يواصل رفيق الاستماع إليكِ.',
        });
      }
    } finally {
      isAnalyzing = false;
      // Immediately analyze freshest audio if speech arrived during the last call (zero queue buildup!)
      if (!closed && !isPaused && !isVerifyingRetry && pendingCheck && speechTotalBytes >= 32_000 * 1.1) {
        const delay = Math.max(0, ANALYSIS_COOLDOWN_MS - (Date.now() - lastAnalysisAt));
        if (delay === 0) {
          triggerLatestCheck(true);
        } else {
          setTimeout(() => {
            if (!closed && !isPaused && !isVerifyingRetry && pendingCheck) {
              triggerLatestCheck(true);
            }
          }, delay);
        }
      }
    }
  };

  const runRetryVerification = async (pcmBuffer: Buffer, target: { chapter: number; verse: number }) => {
    if (closed) return;
    isVerifyingRetry = false;
    retryTarget = null;
    sendMsg({
      type: 'status',
      status: 'verifying',
      message: 'أتحقق من قراءتكِ يا أمي...',
    });

    try {
      const verseObj = warshCorpus.getVerse(target.chapter, target.verse);
      const chapterName = warshCorpus.getChapterName(target.chapter);
      if (!verseObj) {
        sendMsg({
          type: 'retry_result',
          passed: true,
          feedbackFusha: 'أحسنتِ يا أمي، يمكنكِ متابعة القراءة.',
          feedbackDarija: 'أحسنتِ يا أمي، يمكن لك تكملي القراءة.',
        });
        return;
      }

      const wav = pcm16ToWav(pcmBuffer, 16000, 1);
      const result = await verifyVerseRetry({
        audioBase64: wav.toString('base64'),
        mimeType: 'audio/wav',
        chapter: target.chapter,
        chapterName,
        verse: target.verse,
        expectedVerseText: verseObj.text,
      });

      sendMsg({
        type: 'retry_result',
        passed: result.passed,
        feedbackFusha: result.feedbackFusha,
        feedbackDarija: result.feedbackDarija,
      });
    } catch (err) {
      console.error('Retry verify error:', err);
      sendMsg({
        type: 'error',
        status: 'paused',
        message: getFriendlyGeminiError(err),
      });
    }
  };

  // Start Gemini Live real-time transcription session
  sendMsg({
    type: 'status',
    status: 'connecting',
    message: 'جاري تهيئة الاستماع المباشر...',
  });

  try {
    liveTranscribeSession = await liveAi.live.connect({
      model: 'gemini-3.5-transcribe-live',
      config: {
        responseModalities: [Modality.TEXT],
        inputAudioTranscription: {
          languageCodes: ['ar'],
        },
      },
      callbacks: {
        onmessage: (message: LiveServerMessage) => {
          if (closed) return;
          const content = message.serverContent;
          if (content?.interimInputTranscription?.text && !isPaused && !isVerifyingRetry) {
            sendMsg({
              type: 'transcript',
              transcript: transcriptHistory,
              interim: content.interimInputTranscription.text,
            });
          }
          if (content?.inputTranscription?.text && !isPaused && !isVerifyingRetry) {
            const chunkText = content.inputTranscription.text.trim();
            if (chunkText) {
              transcriptHistory = `${transcriptHistory} ${chunkText}`.trim().slice(-1500);
              recentSegmentText = `${recentSegmentText} ${chunkText}`.trim().slice(-320);
              sendMsg({
                type: 'transcript',
                transcript: transcriptHistory,
                interim: '',
              });
              tryLocatePosition(lockedPosition ? recentSegmentText : transcriptHistory);

              // Event-driven fast mismatch detection while reading
              if (lockedPosition && speechTotalBytes >= MISMATCH_TRIGGER_BYTES) {
                const diff = warshCorpus.alignWordsWithWarsh(recentSegmentText, lockedPosition);
                const hasMismatch = diff.some(
                  (t) => t.type === 'substitution' || t.type === 'addition'
                );
                if (hasMismatch) {
                  triggerLatestCheck(false);
                }
              }
            }
          }
        },
        onerror: (err: unknown) => {
          console.error('Live transcribe error, switching to direct segment STT:', err);
          useLiveTranscribeFallback = true;
        },
        onclose: () => {
          useLiveTranscribeFallback = true;
        },
      },
    });
  } catch (err) {
    console.error('Could not open gemini-3.5-transcribe-live, using direct WAV segment STT:', err);
    useLiveTranscribeFallback = true;
  }

  sendMsg({
    type: 'status',
    status: 'identifying',
    message: 'بسم الله يا أمي، أنا معكِ، تفضلي ابدئي.',
  });

  clientWs.on('message', (raw: Buffer | string) => {
    if (closed) return;
    let msg: LiveSessionClientMessage;
    try {
      msg = JSON.parse(raw.toString()) as LiveSessionClientMessage;
    } catch {
      return;
    }

    if ((msg as { type: string }).type === 'settings') {
      const s = (msg as { settings?: Record<string, unknown> }).settings;
      if (s && typeof s === 'object') {
        liveOptions = {
          correctMemorization: s.correctMemorization !== false,
          correctTajweed: s.correctTajweed !== false,
          correctPronunciation: s.correctPronunciation !== false,
          interventionLevel: s.interventionLevel === 'strict' ? 'strict' : 'balanced',
          confirmBeforeInterrupt: s.confirmBeforeInterrupt !== false,
          repeatAlertOnRecurring: Boolean(s.repeatAlertOnRecurring),
          explanationDepth: s.explanationDepth === 'detailed' ? 'detailed' : 'brief',
        };
      }
      return;
    }

    if (msg.type === 'pause') {
      sessionEpoch += 1;
      isPaused = true;
      clearBuffers();
      sendMsg({ type: 'status', status: 'paused' });
      return;
    }

    if (msg.type === 'resume') {
      sessionEpoch += 1;
      isPaused = false;
      isVerifyingRetry = false;
      retryTarget = null;
      retryPcmChunks = [];
      clearBuffers();
      sendMsg({
        type: 'status',
        status: lockedPosition ? 'listening' : 'identifying',
      });
      return;
    }

    if (msg.type === 'reset') {
      sessionEpoch += 1;
      isPaused = false;
      isVerifyingRetry = false;
      retryTarget = null;
      lockedPosition = null;
      transcriptHistory = '';
      alertedKeys.clear();
      clearBuffers();
      sendMsg({
        type: 'status',
        status: 'identifying',
        message: 'بسم الله يا أمي، ابدئي من الموضع الذي تحبين.',
      });
      return;
    }

    if (msg.type === 'retry_verse' && msg.targetChapter && msg.targetVerse) {
      sessionEpoch += 1;
      isPaused = false;
      isVerifyingRetry = true;
      retryTarget = { chapter: msg.targetChapter, verse: msg.targetVerse };
      retryPcmChunks = [];
      retrySilenceFrames = 0;
      retryHasSpeech = false;
      clearBuffers();
      sendMsg({
        type: 'status',
        status: 'listening',
        message: 'على مهلكِ يا أمي، أعيدي قراءة الآية الآن...',
      });
      return;
    }

    if (msg.type === 'stop') {
      sessionEpoch += 1;
      closed = true;
      clearBuffers();
      retryPcmChunks = [];
      try {
        liveTranscribeSession?.close();
      } catch {
        // ignore close error
      }
      clientWs.close();
      return;
    }

    if (msg.type === 'audio' && msg.audio) {
      const pcmChunk = Buffer.from(msg.audio, 'base64');
      if (pcmChunk.length === 0 || pcmChunk.length > 65536) return;

      const rms = computePcmRms(pcmChunk);
      const chunkDurationMs = (pcmChunk.length / 32000) * 1000;

      // Retry-single-verse mode
      if (isVerifyingRetry && retryTarget) {
        retryPcmChunks.push(pcmChunk);
        if (rms >= MIN_SPEECH_RMS) {
          retryHasSpeech = true;
          retrySilenceFrames = 0;
        } else if (retryHasSpeech) {
          retrySilenceFrames += chunkDurationMs;
        }
        const totalRetryBytes = retryPcmChunks.reduce((acc, b) => acc + b.length, 0);
        if ((retryHasSpeech && retrySilenceFrames >= 1600 && totalRetryBytes >= 32000) || totalRetryBytes >= 32000 * 9) {
          const snapshot = Buffer.concat(retryPcmChunks);
          const target = retryTarget;
          retryPcmChunks = [];
          void runRetryVerification(snapshot, target);
        }
        return;
      }

      if (isPaused) return;

      // Forward PCM to real-time Gemini transcription socket if active
      if (liveTranscribeSession && !useLiveTranscribeFallback) {
        try {
          liveTranscribeSession.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' },
          });
        } catch {
          useLiveTranscribeFallback = true;
        }
      }

      // VAD-gated rolling speech window (ignores pure silence and breathing pauses)
      if (rms >= MIN_SPEECH_RMS) {
        speechPcmChunks.push(pcmChunk);
        speechTotalBytes += pcmChunk.length;
        consecutiveSpeechBytes += pcmChunk.length;
        consecutiveSilenceMs = 0;
      } else if (speechTotalBytes > 0) {
        // Keep brief natural breath pauses inside buffer so phrase stays natural
        speechPcmChunks.push(pcmChunk);
        speechTotalBytes += pcmChunk.length;
        consecutiveSilenceMs += chunkDurationMs;
      }

      // Trim rolling buffer to keep ONLY freshest 4.5 seconds max (zero stale queue)
      while (speechTotalBytes > MAX_WINDOW_BYTES && speechPcmChunks.length > 1) {
        const removed = speechPcmChunks.shift();
        if (removed) speechTotalBytes -= removed.length;
      }

      // Fast continuous streaming trigger during recitation
      const enoughSpeech = consecutiveSpeechBytes >= ANALYSIS_TRIGGER_BYTES;
      const phrasePausedNaturally =
        consecutiveSpeechBytes >= PAUSE_TRIGGER_BYTES && consecutiveSilenceMs >= PAUSE_SILENCE_MS;

      if (enoughSpeech || phrasePausedNaturally) {
        triggerLatestCheck(false);
      }
    }
  });

  clientWs.on('close', () => {
    closed = true;
    clearBuffers();
    retryPcmChunks = [];
    try {
      liveTranscribeSession?.close();
    } catch {
      // ignore close error
    }
  });
});

const DEV_SW_SCRIPT = `/* Rafiq Service Worker (dev preview mode) */
const CACHE_NAME = 'rafiq-shell-dev-v1';
const APP_SHELL = [
  '/',
  '/manifest.webmanifest',
  '/icon.svg',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png'
];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Never cache sensitive auth, audio, AI, Quran API, WebSocket, or HMR requests
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/ws/') ||
    url.pathname.startsWith('/__vite_hmr') ||
    url.pathname.startsWith('/@vite')
  ) {
    return;
  }

  // Fonts: cache-first
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.open('rafiq-fonts-v1').then(async (cache) => {
        const cached = await cache.match(req);
        if (cached) return cached;
        const fresh = await fetch(req);
        if (fresh && (fresh.ok || fresh.type === 'opaque')) {
          cache.put(req, fresh.clone()).catch(() => {});
        }
        return fresh;
      })
    );
    return;
  }

  if (url.origin !== self.location.origin) return;

  // Navigation requests: network-first, fallback to cached app shell offline
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put('/', copy)).catch(() => {});
          }
          return res;
        })
        .catch(async () => (await caches.match('/')) || Response.error())
    );
    return;
  }

  // Same-origin static assets: stale-while-revalidate
  if (/\\.(js|css|svg|png|ico|woff2?|webmanifest)$/.test(url.pathname)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(req);
        const networkPromise = fetch(req)
          .then((res) => {
            if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
            return res;
          })
          .catch(() => undefined);
        return cached || (await networkPromise) || Response.error();
      })
    );
  }
});
`;

async function startServer() {
  if (!IS_PROD) {
    // Serve real installable manifest & offline-capable Service Worker in dev mode
    app.get('/manifest.webmanifest', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.resolve(process.cwd(), 'public', 'manifest.webmanifest'));
    });
    app.get('/sw.js', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/');
      res.send(DEV_SW_SCRIPT);
    });

    const { createServer: createViteServer } = await import('vite');
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: disableHmr ? false : true,
        ws: { server, path: '/__vite_hmr' },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
          } else if (path.basename(filePath) === 'sw.js') {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (path.basename(filePath) === 'index.html') {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Not found' });
        return;
      }
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build not found');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    const stats = warshCorpus.getCorpusStats();
    console.log(
      `Rafiq server running on http://localhost:${PORT} — Warsh corpus loaded (${stats.totalChapters} surahs, ${stats.totalVerses} verses)`
    );
  });
}

void startServer();
