export type DialectMode = 'both' | 'fusha' | 'darija';

export type ErrorGroup = 'memorization' | 'tajweed' | 'pronunciation' | 'uncertain';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export interface QuranVerse {
  chapter: number;
  verse: number;
  text: string;
}

export interface RecitationPosition {
  chapter: number;
  chapterName: string;
  revelation: string;
  startVerse: number;
  endVerse: number;
  startWordIndex: number;
  startedMidAyah: boolean;
  page: number;
  juz: number;
  hizb: number;
  quarter: number;
  thumnLabel: string;
  confidence: number;
  matchedVerses: QuranVerse[];
  contextBefore: QuranVerse[];
  contextAfter: QuranVerse[];
}

export interface RecitationError {
  id: string;
  errorGroup: ErrorGroup;
  errorType: string;
  chapter: number;
  verse: number;
  word: string;
  spoken: string;
  expected: string;
  explanationFusha: string;
  explanationDarija: string;
  howToCorrect: string;
  confidence: ConfidenceLevel;
  needsHumanReview: boolean;
  warshNote?: string;
}

export interface AlignmentToken {
  type: 'match' | 'substitution' | 'omission' | 'addition';
  expected?: string;
  spoken?: string;
  chapter?: number;
  verse?: number;
}

export interface RecitationReport {
  id: string;
  createdAt: string;
  durationSec?: number;
  status: 'completed' | 'needs_reread' | 'no_speech' | 'position_unclear';
  position: RecitationPosition | null;
  transcript: string;
  summaryFusha: string;
  summaryDarija: string;
  encouragement: string;
  errors: RecitationError[];
  alignment: AlignmentToken[];
  textSource: string;
  limitationsNote?: string;
}

export interface LiveSessionClientMessage {
  type: 'audio' | 'pause' | 'resume' | 'retry_verse' | 'stop' | 'reset' | 'settings';
  audio?: string; // base64 16kHz 16-bit PCM mono
  targetChapter?: number;
  targetVerse?: number;
  settings?: Partial<RafiqSettings>;
}

export type LiveStatus =
  | 'connecting'
  | 'listening'
  | 'identifying'
  | 'alert'
  | 'paused'
  | 'verifying'
  | 'error'
  | 'stopped';

export interface LiveSessionServerMessage {
  type:
    | 'status'
    | 'transcript'
    | 'position'
    | 'alert'
    | 'retry_result'
    | 'info'
    | 'error';
  status?: LiveStatus;
  transcript?: string;
  interim?: string;
  position?: RecitationPosition;
  alertError?: RecitationError;
  passed?: boolean;
  feedbackFusha?: string;
  feedbackDarija?: string;
  message?: string;
}

export interface SavedReviewSummary {
  id: string;
  createdAt: string;
  chapterName: string;
  verseRange: string;
  errorCount: number;
  confirmedCount: number;
  mode: 'recorded' | 'live';
  report: RecitationReport;
}

export type DailyVerseMode = 'daily' | 'time' | 'random';

export interface DailyVerse {
  chapter: number;
  chapterName: string;
  verse: number;
  text: string;
  mode: DailyVerseMode;
  label: string;
}

export interface AuthState {
  configured: boolean;
  authenticated: boolean;
  username: string | null;
}

export type VoiceGender = 'female' | 'male';
export type SpeechSpeed = 'slow' | 'normal' | 'fast';
export type VolumeLevel = 'low' | 'medium' | 'high';
export type VoiceTone = 'calm' | 'natural';
export type InterventionLevel = 'strict' | 'balanced';
export type ExplanationDepth = 'brief' | 'detailed';
export type QuranFontSize = 'md' | 'lg' | 'xl' | '2xl';
export type VerseDisplayMode = 'full' | 'highlight';
export type AlertMethod = 'sound' | 'sound_vibrate';
export type ThemeMode = 'light' | 'dark';
export type UiScale = 'normal' | 'large' | 'xlarge';

export interface RafiqSettings {
  // 1. Language & Voice
  dialect: DialectMode;
  explanationDepth: ExplanationDepth;
  voiceGender: VoiceGender;
  speechSpeed: SpeechSpeed;
  voiceVolume: VolumeLevel;
  voiceTone: VoiceTone;

  // 2. Correction behavior
  correctMemorization: boolean;
  correctTajweed: boolean;
  correctPronunciation: boolean;
  interventionLevel: InterventionLevel;
  confirmBeforeInterrupt: boolean;
  graceDelaySec: 0 | 2 | 4;
  requireVerseRetry: boolean;
  repeatAlertOnRecurring: boolean;
  correctionRepeats: 1 | 2 | 3;

  // 3. Reading display
  quranFontSize: QuranFontSize;
  showTashkeel: boolean;
  verseDisplayMode: VerseDisplayMode;
  nightReadingMode: boolean;

  // 4. Alerts
  alertSoundEnabled: boolean;
  alertVolume: VolumeLevel;
  alertMethod: AlertMethod;

  // 5. Appearance
  themeMode: ThemeMode;
  uiScale: UiScale;
}

export const DEFAULT_RAFIQ_SETTINGS: RafiqSettings = {
  dialect: 'both',
  explanationDepth: 'brief',
  voiceGender: 'female',
  speechSpeed: 'normal',
  voiceVolume: 'medium',
  voiceTone: 'calm',

  correctMemorization: true,
  correctTajweed: true,
  correctPronunciation: true,
  interventionLevel: 'balanced',
  confirmBeforeInterrupt: true,
  graceDelaySec: 0,
  requireVerseRetry: true,
  repeatAlertOnRecurring: false,
  correctionRepeats: 1,

  quranFontSize: 'lg',
  showTashkeel: true,
  verseDisplayMode: 'highlight',
  nightReadingMode: false,

  alertSoundEnabled: true,
  alertVolume: 'medium',
  alertMethod: 'sound_vibrate',

  themeMode: 'light',
  uiScale: 'normal',
};
