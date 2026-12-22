import type { AlertMethod, SpeechSpeed, VoiceGender, VoiceTone, VolumeLevel } from '../types';

/**
 * Browser audio & display utilities honoring user Settings preferences:
 * - Configurable alert beep volume & optional vibration
 * - Real Gemini TTS with voice gender, tone, speech speed, volume, and repeat support
 * - Display-only tashkeel toggle (never modifies authentic Warsh corpus!)
 */

let sharedAlertCtx: AudioContext | null = null;

function getAlertContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAlertCtx || sharedAlertCtx.state === 'closed') {
    sharedAlertCtx = new AudioCtx();
  }
  if (sharedAlertCtx.state === 'suspended') {
    void sharedAlertCtx.resume();
  }
  return sharedAlertCtx;
}

export function volumeLevelToGain(level: VolumeLevel = 'medium'): number {
  if (level === 'low') return 0.35;
  if (level === 'high') return 1.0;
  return 0.72;
}

/**
 * Plays a clear, calm double tone: «طييط طييط» and optionally vibrates on supported phones.
 */
export function playErrorBeep(options?: {
  enabled?: boolean;
  volume?: VolumeLevel;
  method?: AlertMethod;
}): void {
  const enabled = options?.enabled !== false;
  const method = options?.method || 'sound_vibrate';
  const gainScale = volumeLevelToGain(options?.volume || 'medium');

  if (method === 'sound_vibrate' && typeof navigator !== 'undefined' && 'vibrate' in navigator) {
    try {
      navigator.vibrate([120, 80, 120]);
    } catch {
      // ignore unsupported vibration API
    }
  }

  if (!enabled) return;

  const ctx = getAlertContext();
  if (!ctx) return;

  const now = ctx.currentTime;
  const beepTimes = [0, 0.24];

  for (const offset of beepTimes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now + offset);
    osc.frequency.exponentialRampToValueAtTime(590, now + offset + 0.14);

    gain.gain.setValueAtTime(0.0001, now + offset);
    gain.gain.exponentialRampToValueAtTime(0.26 * gainScale, now + offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.17);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + offset);
    osc.stop(now + offset + 0.18);
  }
}

/**
 * Soft warm rising chime when a corrected verse re-read succeeds.
 */
export function playSuccessChime(volume: VolumeLevel = 'medium'): void {
  const ctx = getAlertContext();
  if (!ctx) return;

  const gainScale = volumeLevelToGain(volume);
  const now = ctx.currentTime;
  const notes = [523.25, 659.25];
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now + i * 0.14);

    gain.gain.setValueAtTime(0.0001, now + i * 0.14);
    gain.gain.exponentialRampToValueAtTime(0.16 * gainScale, now + i * 0.14 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.14 + 0.28);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now + i * 0.14);
    osc.stop(now + i * 0.14 + 0.3);
  });
}

export function encodeFloat32ToPcm16Base64(input: Float32Array): string {
  const buffer = new ArrayBuffer(input.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < input.length; i++) {
    const clamped = Math.max(-1, Math.min(1, input[i]));
    view.setInt16(i * 2, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function downsampleFloat32(
  input: Float32Array,
  inputRate: number,
  targetRate = 16000
): Float32Array {
  if (inputRate === targetRate || inputRate < targetRate) {
    return input;
  }
  const ratio = inputRate / targetRate;
  const newLength = Math.floor(input.length / ratio);
  const output = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
    }
    output[i] = end > start ? sum / (end - start) : 0;
  }
  return output;
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('تعذر قراءة التسجيل الصوتي.'));
    reader.readAsDataURL(blob);
  });
}

export function pickBestRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/wav',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return '';
}

export interface SpeechPlaybackController {
  stop: () => void;
}

export interface VoicePlaybackOptions {
  voiceGender?: VoiceGender;
  voiceTone?: VoiceTone;
  speechSpeed?: SpeechSpeed;
  voiceVolume?: VolumeLevel;
  repeats?: 1 | 2 | 3;
}

let activeAudioEl: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;
let playbackGeneration = 0;

export function stopAllVoiceGuidance(): void {
  playbackGeneration += 1;
  if (activeAudioEl) {
    activeAudioEl.pause();
    activeAudioEl.currentTime = 0;
    activeAudioEl = null;
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

/**
 * Requests spoken Arabic guidance from /api/tts using the user's voice preferences.
 * Note: Speed & tone affect the assistant's explanation speech ONLY, never Quranic recitation rules.
 */
export async function speakArabicGuidance(
  text: string,
  callbacks?: { onStart?: () => void; onEnd?: () => void; onError?: (err: string) => void },
  voiceOptions?: VoicePlaybackOptions
): Promise<SpeechPlaybackController> {
  stopAllVoiceGuidance();
  const gen = playbackGeneration;

  const res = await fetch('/api/tts', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'rafiq',
    },
    body: JSON.stringify({
      text,
      voiceGender: voiceOptions?.voiceGender || 'female',
      voiceTone: voiceOptions?.voiceTone || 'calm',
      speechSpeed: voiceOptions?.speechSpeed || 'normal',
    }),
  });

  const data = (await res.json()) as { audioBase64?: string; mimeType?: string; error?: string };
  if (!res.ok || !data.audioBase64) {
    const errMsg = data.error || 'تعذر تشغيل الصوت الإرشادي.';
    callbacks?.onError?.(errMsg);
    throw new Error(errMsg);
  }

  if (gen !== playbackGeneration) {
    return { stop: () => stopAllVoiceGuidance() };
  }

  const binary = atob(data.audioBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: data.mimeType || 'audio/wav' });
  const url = URL.createObjectURL(blob);
  const audio = new Audio(url);
  audio.volume = volumeLevelToGain(voiceOptions?.voiceVolume || 'medium');

  activeAudioEl = audio;
  activeObjectUrl = url;

  let remaining = Math.max(1, Math.min(3, voiceOptions?.repeats || 1));

  audio.onended = () => {
    if (gen !== playbackGeneration) return;
    remaining -= 1;
    if (remaining > 0) {
      window.setTimeout(() => {
        if (gen !== playbackGeneration || !activeAudioEl) return;
        activeAudioEl.currentTime = 0;
        void activeAudioEl.play();
      }, 450);
    } else {
      stopAllVoiceGuidance();
      callbacks?.onEnd?.();
    }
  };
  audio.onerror = () => {
    stopAllVoiceGuidance();
    callbacks?.onError?.('تعذر تشغيل المقطع الصوتي في المتصفح.');
  };

  callbacks?.onStart?.();
  await audio.play();

  return {
    stop: () => stopAllVoiceGuidance(),
  };
}

export function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Display-only helper for the user's "إظهار التشكيل" reading preference.
 * Never alters the authentic verified Warsh corpus stored on the server.
 */
export function formatQuranDisplayText(text: string, showTashkeel: boolean): string {
  if (showTashkeel) return text;
  return text.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF]/g, '');
}

export function quranFontSizeClass(size: 'md' | 'lg' | 'xl' | '2xl'): string {
  if (size === 'md') return 'text-xl sm:text-2xl';
  if (size === 'xl') return 'text-3xl sm:text-4xl';
  if (size === '2xl') return 'text-[2.1rem] sm:text-[2.6rem]';
  return 'text-2xl sm:text-3xl';
}
