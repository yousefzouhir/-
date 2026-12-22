import React, { useState } from 'react';
import {
  Volume2,
  SlidersHorizontal,
  BookOpen,
  Bell,
  Palette,
  ShieldCheck,
  ChevronLeft,
  ArrowRight,
  RotateCcw,
  LogOut,
  Trash2,
  History,
  Check,
  Loader2,
  Download,
  Share,
  Smartphone,
  PlusSquare,
  MoreVertical,
} from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import {
  playErrorBeep,
  quranFontSizeClass,
  formatQuranDisplayText,
  speakArabicGuidance,
  stopAllVoiceGuidance,
} from '../utils/audio';
import type {
  AlertMethod,
  DialectMode,
  ExplanationDepth,
  InterventionLevel,
  QuranFontSize,
  RafiqSettings,
  SpeechSpeed,
  ThemeMode,
  UiScale,
  VerseDisplayMode,
  VoiceGender,
  VoiceTone,
  VolumeLevel,
} from '../types';

type SettingsSection =
  | null
  | 'voice'
  | 'correction'
  | 'reading'
  | 'alerts'
  | 'appearance'
  | 'account';

interface SettingsViewProps {
  settings: RafiqSettings;
  username: string | null;
  historyCount: number;
  onUpdate: <K extends keyof RafiqSettings>(key: K, value: RafiqSettings[K]) => void;
  onResetDefaults: () => void;
  onOpenHistory: () => void;
  onClearLocalData: () => void;
  onLogout: () => void;
}

const SAMPLE_AYAH_PREVIEW = 'إِنَّ اَ۬لْحَمْدُ لِلهِ';
const SAMPLE_PREVIEW_TEXT = 'أَلَا بِذِكْرِ اِ۬للَّهِ تَطْمَئِنُّ اُ۬لْقُلُوبُ';

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5 border-b border-forest-900/8 dark:border-white/10 last:border-b-0">
      <div className="min-w-0 space-y-0.5">
        <p className="text-base font-medium text-forest-950 dark:text-ink">{label}</p>
        {hint && <p className="text-xs text-ink-muted">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative min-h-[44px] w-[62px] flex items-center shrink-0 cursor-pointer rounded-full focus-visible:outline-gold-500`}
        aria-label={label}
      >
        <span
          className={`w-14 h-8 rounded-full transition-colors flex items-center px-1 ${
            checked ? 'bg-forest-900 dark:bg-gold-500 justify-start' : 'bg-forest-900/15 dark:bg-white/20 justify-end'
          }`}
        >
          <span className="w-6 h-6 rounded-full bg-white shadow-sm" />
        </span>
      </button>
    </div>
  );
}

function SegmentedRow<T extends string | number>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint?: string;
  value: T;
  options: { id: T; label: string }[];
  onChange: (val: T) => void;
}) {
  return (
    <div className="space-y-2.5 py-3.5 border-b border-forest-900/8 dark:border-white/10 last:border-b-0">
      <div className="space-y-0.5">
        <p className="text-base font-medium text-forest-950 dark:text-ink">{label}</p>
        {hint && <p className="text-xs text-ink-muted">{hint}</p>}
      </div>
      <div className="flex flex-wrap gap-1.5 p-1 rounded-2xl bg-forest-50 dark:bg-forest-100">
        {options.map((opt) => (
          <button
            key={String(opt.id)}
            type="button"
            onClick={() => onChange(opt.id)}
            className={`flex-1 min-w-[78px] min-h-[42px] px-3 py-1.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap cursor-pointer ${
              value === opt.id
                ? 'bg-forest-900 dark:bg-gold-500 text-white'
                : 'text-ink-muted hover:text-forest-950 dark:hover:text-white'
            }`}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  username,
  historyCount,
  onUpdate,
  onResetDefaults,
  onOpenHistory,
  onClearLocalData,
  onLogout,
}) => {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInIframe, install } = usePWAInstall();
  const [section, setSection] = useState<SettingsSection>(null);
  const [testingVoice, setTestingVoice] = useState(false);
  const [voiceTestError, setVoiceTestError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [dataCleared, setDataCleared] = useState(false);
  const [showInstallGuide, setShowInstallGuide] = useState(false);
  const [installNotice, setInstallNotice] = useState<string | null>(null);

  // Change password form state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMessage, setPwMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleInstallAppClick = async () => {
    setInstallNotice(null);
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        setShowInstallGuide(false);
        setInstallNotice('تم تثبيت تطبيق رفيق بنجاح.');
        return;
      }
      if (outcome === 'dismissed') {
        setInstallNotice('يمكنكِ تثبيت التطبيق في أي وقت من هنا يا أمي.');
        return;
      }
    }
    setShowInstallGuide((prev) => !prev);
  };

  const handleTestVoice = async () => {
    setVoiceTestError(null);
    if (testingVoice) {
      stopAllVoiceGuidance();
      setTestingVoice(false);
      return;
    }
    const sampleText =
      settings.dialect === 'darija'
        ? 'أهلاً بكِ يا أمي، أنا رفيق، هادا اختبار لصوت المساعد.'
        : settings.dialect === 'fusha'
          ? 'بسم الله يا أمي، هذا اختبار لصوت رفيق، أنا معكِ.'
          : 'بسم الله يا أمي، هذا اختبار لصوت رفيق. أهلاً بكِ يا أمي، أنا معكِ دائماً.';
    setTestingVoice(true);
    try {
      await speakArabicGuidance(
        sampleText,
        {
          onEnd: () => setTestingVoice(false),
          onError: (msg) => {
            setTestingVoice(false);
            setVoiceTestError(msg);
          },
        },
        {
          voiceGender: settings.voiceGender,
          voiceTone: settings.voiceTone,
          speechSpeed: settings.speechSpeed,
          voiceVolume: settings.voiceVolume,
          repeats: 1,
        }
      );
    } catch (err) {
      setTestingVoice(false);
      setVoiceTestError(err instanceof Error ? err.message : 'تعذر تشغيل الصوت.');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMessage(null);
    if (!currentPassword || !newPassword) {
      setPwMessage({ type: 'err', text: 'يرجى تعبئة الحقلين.' });
      return;
    }
    setPwBusy(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'rafiq',
        },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setPwMessage({ type: 'err', text: data.error || 'تعذر تغيير كلمة المرور.' });
      } else {
        setCurrentPassword('');
        setNewPassword('');
        setPwMessage({ type: 'ok', text: 'تم تحديث كلمة المرور بنجاح.' });
      }
    } catch {
      setPwMessage({ type: 'err', text: 'تعذر الاتصال بالخادم.' });
    } finally {
      setPwBusy(false);
    }
  };

  const cards: {
    id: Exclude<SettingsSection, null>;
    title: string;
    subtitle: string;
    icon: React.ReactNode;
    accent: string;
  }[] = [
    {
      id: 'voice',
      title: 'اللغة والصوت',
      subtitle: 'لغة الشرح وصوت المساعد',
      icon: <Volume2 className="w-6 h-6" aria-hidden="true" />,
      accent: 'bg-forest-900 text-gold-400',
    },
    {
      id: 'correction',
      title: 'التصحيح',
      subtitle: 'الحفظ والتجويد ومهلة التدخل',
      icon: <SlidersHorizontal className="w-6 h-6" aria-hidden="true" />,
      accent: 'bg-gold-100 text-gold-600',
    },
    {
      id: 'reading',
      title: 'القراءة',
      subtitle: 'الخط القرآني والتشكيل والليلي',
      icon: <BookOpen className="w-6 h-6" aria-hidden="true" />,
      accent: 'bg-forest-100 text-forest-800 dark:text-gold-400',
    },
    {
      id: 'alerts',
      title: 'التنبيهات',
      subtitle: 'صوت الخطأ ومستوى الاهتزاز',
      icon: <Bell className="w-6 h-6" aria-hidden="true" />,
      accent: 'bg-alert-bg text-alert-text',
    },
    {
      id: 'appearance',
      title: 'المظهر',
      subtitle: 'فاتح أو داكن وحجم الواجهة',
      icon: <Palette className="w-6 h-6" aria-hidden="true" />,
      accent: 'bg-forest-100 text-forest-900 dark:text-ink',
    },
    {
      id: 'account',
      title: 'الحساب والخصوصية',
      subtitle: username ? `حساب ${username}` : 'كلمة المرور والبيانات',
      icon: <ShieldCheck className="w-6 h-6" aria-hidden="true" />,
      accent: 'bg-forest-900/10 dark:bg-white/10 text-forest-900 dark:text-gold-400',
    },
  ];

  // Sub-panel Header
  if (section !== null) {
    const activeCard = cards.find((c) => c.id === section)!;
    return (
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => {
              stopAllVoiceGuidance();
              setTestingVoice(false);
              setSection(null);
            }}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-2xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 text-forest-950 dark:text-ink hover:bg-forest-50 cursor-pointer"
            aria-label="العودة للإعدادات"
          >
            <ArrowRight className="w-5 h-5" aria-hidden="true" />
          </button>
          <h1 className="font-quran text-3xl font-bold text-forest-950 dark:text-ink">
            {activeCard.title}
          </h1>
        </div>

        <div className="rounded-3xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 p-5 sm:p-6">
          {/* 1. Language & Voice */}
          {section === 'voice' && (
            <div>
              <SegmentedRow<DialectMode>
                label="لغة الشرح"
                value={settings.dialect}
                options={[
                  { id: 'fusha', label: 'العربية الفصحى' },
                  { id: 'darija', label: 'الدارجة المغربية' },
                  { id: 'both', label: 'كلاهما' },
                ]}
                onChange={(v) => onUpdate('dialect', v)}
              />
              <SegmentedRow<ExplanationDepth>
                label="مستوى الشرح"
                value={settings.explanationDepth}
                options={[
                  { id: 'brief', label: 'مختصر' },
                  { id: 'detailed', label: 'مفصل' },
                ]}
                onChange={(v) => onUpdate('explanationDepth', v)}
              />
              <SegmentedRow<VoiceGender>
                label="صوت المساعد"
                value={settings.voiceGender}
                options={[
                  { id: 'female', label: 'امرأة' },
                  { id: 'male', label: 'رجل' },
                ]}
                onChange={(v) => onUpdate('voiceGender', v)}
              />
              <SegmentedRow<SpeechSpeed>
                label="سرعة الكلام"
                hint="تؤثر على شرح المساعد فقط، لا على أحكام المدود أو التلاوة."
                value={settings.speechSpeed}
                options={[
                  { id: 'slow', label: 'بطيء' },
                  { id: 'normal', label: 'عادي' },
                  { id: 'fast', label: 'سريع' },
                ]}
                onChange={(v) => onUpdate('speechSpeed', v)}
              />
              <SegmentedRow<VolumeLevel>
                label="مستوى الصوت"
                value={settings.voiceVolume}
                options={[
                  { id: 'low', label: 'منخفض' },
                  { id: 'medium', label: 'متوسط' },
                  { id: 'high', label: 'مرتفع' },
                ]}
                onChange={(v) => onUpdate('voiceVolume', v)}
              />
              <SegmentedRow<VoiceTone>
                label="نبرة الصوت"
                hint="تخص أسلوب المساعد فقط."
                value={settings.voiceTone}
                options={[
                  { id: 'calm', label: 'هادئة' },
                  { id: 'natural', label: 'طبيعية' },
                ]}
                onChange={(v) => onUpdate('voiceTone', v)}
              />

              <div className="pt-4 space-y-2.5">
                <button
                  type="button"
                  onClick={() => void handleTestVoice()}
                  className="w-full min-h-[52px] rounded-2xl bg-forest-900 dark:bg-gold-500 text-white text-base font-semibold hover:bg-forest-800 dark:hover:bg-gold-600 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Volume2 className="w-5 h-5" aria-hidden="true" />
                  <span>{testingVoice ? 'إيقاف التجربة' : 'استمع للتجربة'}</span>
                </button>
                {voiceTestError && (
                  <p className="text-sm text-error-text text-center">{voiceTestError}</p>
                )}
              </div>
            </div>
          )}

          {/* 2. Correction */}
          {section === 'correction' && (
            <div>
              <ToggleRow
                label="تصحيح أخطاء الحفظ"
                checked={settings.correctMemorization}
                onChange={(v) => onUpdate('correctMemorization', v)}
              />
              <ToggleRow
                label="تصحيح أحكام التجويد"
                checked={settings.correctTajweed}
                onChange={(v) => onUpdate('correctTajweed', v)}
              />
              <ToggleRow
                label="تصحيح مخارج الحروف"
                checked={settings.correctPronunciation}
                onChange={(v) => onUpdate('correctPronunciation', v)}
              />
              <SegmentedRow<InterventionLevel>
                label="مستوى التدخل"
                value={settings.interventionLevel}
                options={[
                  { id: 'strict', label: 'دقيق' },
                  { id: 'balanced', label: 'متوازن' },
                ]}
                onChange={(v) => onUpdate('interventionLevel', v)}
              />
              <ToggleRow
                label="تأكيد الخطأ قبل المقاطعة"
                hint="عدم المقاطعة عند عدم التأكد."
                checked={settings.confirmBeforeInterrupt}
                onChange={(v) => onUpdate('confirmBeforeInterrupt', v)}
              />
              <SegmentedRow<0 | 2 | 4>
                label="مهلة التصحيح"
                hint="«فوري» للتنبيه السريع، أو ثانيتان/4 ثوانٍ لمحاولة التصحيح الذاتي."
                value={settings.graceDelaySec}
                options={[
                  { id: 0, label: 'فوري' },
                  { id: 2, label: 'ثانيتان' },
                  { id: 4, label: '4 ثوانٍ' },
                ]}
                onChange={(v) => onUpdate('graceDelaySec', v)}
              />
              <ToggleRow
                label="إعادة الآية عند الخطأ"
                checked={settings.requireVerseRetry}
                onChange={(v) => onUpdate('requireVerseRetry', v)}
              />
              <ToggleRow
                label="إعادة التنبيه عند تكرار الخطأ"
                checked={settings.repeatAlertOnRecurring}
                onChange={(v) => onUpdate('repeatAlertOnRecurring', v)}
              />
              <SegmentedRow<1 | 2 | 3>
                label="تكرار التصحيح الصوتي"
                value={settings.correctionRepeats}
                options={[
                  { id: 1, label: 'مرة' },
                  { id: 2, label: 'مرتان' },
                  { id: 3, label: '3 مرات' },
                ]}
                onChange={(v) => onUpdate('correctionRepeats', v)}
              />
            </div>
          )}

          {/* 3. Reading */}
          {section === 'reading' && (
            <div className="space-y-4">
              <div
                className={`rounded-2xl border p-5 text-center ${
                  settings.nightReadingMode
                    ? 'night-reading-surface'
                    : 'bg-forest-50 dark:bg-forest-100 border-forest-900/10 dark:border-white/10'
                }`}
              >
                <p
                  className={`font-quran leading-[2.3] ${quranFontSizeClass(settings.quranFontSize)} ${
                    settings.nightReadingMode ? '' : 'text-forest-950 dark:text-ink'
                  }`}
                >
                  {formatQuranDisplayText(SAMPLE_PREVIEW_TEXT, settings.showTashkeel)}
                </p>
                <span className="sr-only">{SAMPLE_AYAH_PREVIEW}</span>
              </div>

              <div>
                <SegmentedRow<QuranFontSize>
                  label="حجم الخط القرآني"
                  value={settings.quranFontSize}
                  options={[
                    { id: 'md', label: 'صغير' },
                    { id: 'lg', label: 'متوسط' },
                    { id: 'xl', label: 'كبير' },
                    { id: '2xl', label: 'كبير جداً' },
                  ]}
                  onChange={(v) => onUpdate('quranFontSize', v)}
                />
                <ToggleRow
                  label="إظهار التشكيل"
                  checked={settings.showTashkeel}
                  onChange={(v) => onUpdate('showTashkeel', v)}
                />
                <SegmentedRow<VerseDisplayMode>
                  label="عرض الآية"
                  value={settings.verseDisplayMode}
                  options={[
                    { id: 'full', label: 'الآية كاملة' },
                    { id: 'highlight', label: 'تمييز الموضع' },
                  ]}
                  onChange={(v) => onUpdate('verseDisplayMode', v)}
                />
                <ToggleRow
                  label="وضع القراءة الليلية"
                  checked={settings.nightReadingMode}
                  onChange={(v) => onUpdate('nightReadingMode', v)}
                />
              </div>
            </div>
          )}

          {/* 4. Alerts */}
          {section === 'alerts' && (
            <div>
              <ToggleRow
                label="صوت التنبيه عند الخطأ"
                checked={settings.alertSoundEnabled}
                onChange={(v) => onUpdate('alertSoundEnabled', v)}
              />
              <SegmentedRow<VolumeLevel>
                label="مستوى صوت التنبيه"
                value={settings.alertVolume}
                options={[
                  { id: 'low', label: 'منخفض' },
                  { id: 'medium', label: 'متوسط' },
                  { id: 'high', label: 'مرتفع' },
                ]}
                onChange={(v) => onUpdate('alertVolume', v)}
              />
              <SegmentedRow<AlertMethod>
                label="طريقة التنبيه"
                value={settings.alertMethod}
                options={[
                  { id: 'sound', label: 'صوت فقط' },
                  { id: 'sound_vibrate', label: 'صوت مع اهتزاز' },
                ]}
                onChange={(v) => onUpdate('alertMethod', v)}
              />

              <div className="pt-4">
                <button
                  type="button"
                  onClick={() =>
                    playErrorBeep({
                      enabled: settings.alertSoundEnabled,
                      volume: settings.alertVolume,
                      method: settings.alertMethod,
                    })
                  }
                  className="w-full min-h-[52px] rounded-2xl bg-forest-900 dark:bg-gold-500 text-white text-base font-semibold hover:bg-forest-800 dark:hover:bg-gold-600 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Bell className="w-5 h-5" aria-hidden="true" />
                  <span>تجربة التنبيه</span>
                </button>
              </div>
            </div>
          )}

          {/* 5. Appearance */}
          {section === 'appearance' && (
            <div>
              <SegmentedRow<ThemeMode>
                label="المظهر"
                value={settings.themeMode}
                options={[
                  { id: 'light', label: 'فاتح' },
                  { id: 'dark', label: 'داكن' },
                ]}
                onChange={(v) => onUpdate('themeMode', v)}
              />
              <SegmentedRow<UiScale>
                label="حجم عناصر الواجهة"
                value={settings.uiScale}
                options={[
                  { id: 'normal', label: 'عادي' },
                  { id: 'large', label: 'كبير' },
                  { id: 'xlarge', label: 'كبير جداً' },
                ]}
                onChange={(v) => onUpdate('uiScale', v)}
              />
            </div>
          )}

          {/* 6. Account & Privacy */}
          {section === 'account' && (
            <div className="space-y-6">
              {/* Change Password */}
              <form onSubmit={(e) => void handleChangePassword(e)} className="space-y-3">
                <h2 className="text-base font-semibold text-forest-950 dark:text-ink">
                  تغيير كلمة المرور
                </h2>
                <input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="كلمة المرور الحالية"
                  autoComplete="current-password"
                  className="w-full min-h-[48px] rounded-2xl bg-forest-50 dark:bg-forest-100 border border-forest-900/12 dark:border-white/10 px-4 text-base text-forest-950 dark:text-ink placeholder:text-ink-muted/70"
                />
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="كلمة المرور الجديدة (6 أحرف على الأقل)"
                  autoComplete="new-password"
                  className="w-full min-h-[48px] rounded-2xl bg-forest-50 dark:bg-forest-100 border border-forest-900/12 dark:border-white/10 px-4 text-base text-forest-950 dark:text-ink placeholder:text-ink-muted/70"
                />
                {pwMessage && (
                  <p
                    className={`text-sm ${
                      pwMessage.type === 'ok' ? 'text-forest-800 dark:text-gold-400' : 'text-error-text'
                    }`}
                  >
                    {pwMessage.text}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={pwBusy}
                  className="w-full min-h-[48px] rounded-2xl bg-forest-900 dark:bg-gold-500 text-white text-base font-medium hover:bg-forest-800 inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
                >
                  {pwBusy && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                  <span>تحديث كلمة المرور</span>
                </button>
              </form>

              {/* Quick Actions */}
              <div className="divide-y divide-forest-900/8 dark:divide-white/10 border-t border-forest-900/8 dark:border-white/10">
                <button
                  type="button"
                  onClick={onOpenHistory}
                  className="w-full min-h-[56px] flex items-center justify-between gap-3 text-right text-base font-medium text-forest-950 dark:text-ink hover:opacity-80 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-3">
                    <History className="w-5 h-5 text-forest-800 dark:text-gold-400" aria-hidden="true" />
                    <span>سجل المراجعات ({historyCount})</span>
                  </span>
                  <ChevronLeft className="w-5 h-5 text-ink-muted" aria-hidden="true" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClearLocalData();
                    setDataCleared(true);
                    window.setTimeout(() => setDataCleared(false), 2500);
                  }}
                  className="w-full min-h-[56px] flex items-center justify-between gap-3 text-right text-base font-medium text-error-text hover:opacity-80 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-3">
                    {dataCleared ? (
                      <Check className="w-5 h-5 text-forest-800 dark:text-gold-400" aria-hidden="true" />
                    ) : (
                      <Trash2 className="w-5 h-5" aria-hidden="true" />
                    )}
                    <span>
                      {dataCleared
                        ? 'تم حذف جميع البيانات المحلية'
                        : 'حذف التسجيلات والملخصات'}
                    </span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowPrivacy((prev) => !prev)}
                  className="w-full min-h-[56px] flex items-center justify-between gap-3 text-right text-base font-medium text-forest-950 dark:text-ink hover:opacity-80 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-3">
                    <ShieldCheck className="w-5 h-5 text-forest-800 dark:text-gold-400" aria-hidden="true" />
                    <span>سياسة الخصوصية</span>
                  </span>
                  <ChevronLeft
                    className={`w-5 h-5 text-ink-muted transition-transform ${
                      showPrivacy ? '-rotate-90' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {showPrivacy && (
                  <p className="py-3 text-sm leading-relaxed text-ink-muted">
                    لا يحتفظ رفيق بأي تسجيلات صوتية على الخادم؛ تُعالَج التلاوة لحظياً في الذاكرة
                    المؤقتة ثم تُحذف مباشرة. ملخصات المراجعات تُحفظ على جهازكِ فقط.
                  </p>
                )}

                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full min-h-[56px] flex items-center justify-between gap-3 text-right text-base font-medium text-error-text hover:opacity-80 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-3">
                    <LogOut className="w-5 h-5" aria-hidden="true" />
                    <span>تسجيل الخروج</span>
                  </span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // Main 6-Card Overview
  return (
    <div className="space-y-5">
      <h1 className="font-quran text-3xl font-bold text-forest-950 dark:text-ink">الإعدادات</h1>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        {cards.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => setSection(card.id)}
            className="min-h-[84px] rounded-3xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 p-4 sm:p-5 flex items-center justify-between gap-3 text-right hover:bg-forest-50 dark:hover:bg-forest-100 active:scale-[0.99] transition-all cursor-pointer"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <span
                className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${card.accent}`}
              >
                {card.icon}
              </span>
              <div className="min-w-0">
                <span className="block text-base sm:text-lg font-semibold text-forest-950 dark:text-ink truncate">
                  {card.title}
                </span>
                <span className="block text-xs sm:text-sm text-ink-muted truncate mt-0.5">
                  {card.subtitle}
                </span>
              </div>
            </div>
            <ChevronLeft className="w-5 h-5 text-ink-muted shrink-0" aria-hidden="true" />
          </button>
        ))}
      </div>

      {/* Restore Defaults Button */}
      <div className="pt-1">
        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="w-full min-h-[50px] rounded-2xl border border-forest-900/12 dark:border-white/12 bg-white dark:bg-surface text-ink-muted hover:text-forest-950 dark:hover:text-ink text-sm sm:text-base font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" aria-hidden="true" />
            <span>استعادة الإعدادات الافتراضية</span>
          </button>
        ) : (
          <div className="rounded-2xl bg-alert-bg border border-alert-border/40 p-4 flex items-center justify-between gap-3">
            <span className="text-sm font-medium text-alert-text">تأكيد الاستعادة؟</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="min-h-[40px] px-4 rounded-xl bg-white dark:bg-surface text-sm font-medium text-forest-950 dark:text-ink cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                onClick={() => {
                  onResetDefaults();
                  setConfirmReset(false);
                }}
                className="min-h-[40px] px-4 rounded-xl bg-forest-900 dark:bg-gold-500 text-white text-sm font-semibold cursor-pointer"
              >
                استعادة
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Dedicated PWA Install Section at Bottom of Settings */}
      <section
        aria-labelledby="pwa-install-section-title"
        className="rounded-3xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-forest-900 dark:text-gold-400">
          <Smartphone className="w-4 h-4" aria-hidden="true" />
          <h2 id="pwa-install-section-title">تثبيت تطبيق رفيق</h2>
        </div>

        <div className="flex items-start gap-4">
          <img
            src="/icon.svg"
            alt="أيقونة تطبيق رفيق"
            className="w-16 h-16 rounded-2xl shadow-sm shrink-0"
          />
          <div className="space-y-1 min-w-0">
            <p className="text-lg font-semibold text-forest-950 dark:text-ink">
              ثبّتي رفيق على هاتفك
            </p>
            <p className="text-sm leading-relaxed text-ink-muted">
              استمتعي باستخدام رفيق مباشرة من هاتفك، دون الحاجة إلى فتح المتصفح كل مرة
            </p>
          </div>
        </div>

        {isInstalled ? (
          <div className="rounded-2xl bg-forest-50 dark:bg-forest-100 border border-forest-900/10 dark:border-white/10 px-4 py-3 flex items-center gap-2.5 text-forest-900 dark:text-gold-400 font-medium text-sm sm:text-base">
            <Check className="w-5 h-5 shrink-0" aria-hidden="true" />
            <span>التطبيق مثبت بالفعل</span>
          </div>
        ) : isIOS ? (
          /* Illustrated iPhone / iPad Safari Guide — no dead non-functional button on iOS */
          <div className="rounded-2xl bg-forest-50 dark:bg-forest-100 border border-forest-900/10 dark:border-white/10 p-4 space-y-3.5 text-sm leading-relaxed text-forest-950 dark:text-ink">
            <p className="font-semibold text-forest-900 dark:text-gold-400">
              لتثبيت رفيق على iPhone أو iPad عبر Safari:
            </p>
            <div className="space-y-3">
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 flex items-center justify-center shrink-0">
                  <Share className="w-5 h-5 text-forest-900 dark:text-gold-400" aria-hidden="true" />
                </span>
                <span>1. اضغطي على زر المشاركة في شريط Safari أسفل الشاشة.</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 flex items-center justify-center shrink-0">
                  <PlusSquare className="w-5 h-5 text-forest-900 dark:text-gold-400" aria-hidden="true" />
                </span>
                <span>2. مرّري للأسفل واختاري «إضافة إلى الشاشة الرئيسية».</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="w-10 h-10 rounded-xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 flex items-center justify-center shrink-0">
                  <Check className="w-5 h-5 text-forest-900 dark:text-gold-400" aria-hidden="true" />
                </span>
                <span>3. اضغطي «إضافة» ليفتح رفيق كتطبيق مستقل بدون شريط المتصفح.</span>
              </div>
            </div>
          </div>
        ) : isInstallable ? (
          <div className="space-y-3">
            <button
              type="button"
              onClick={() => void handleInstallAppClick()}
              className="w-full min-h-[52px] rounded-2xl bg-forest-900 dark:bg-gold-500 text-white text-base font-semibold hover:bg-forest-800 dark:hover:bg-gold-600 transition-colors inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-5 h-5" aria-hidden="true" />
              <span>تثبيت التطبيق</span>
            </button>
            {installNotice && (
              <p className="text-sm text-forest-800 dark:text-gold-400 text-center">
                {installNotice}
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-2xl bg-forest-50 dark:bg-forest-100 border border-forest-900/10 dark:border-white/10 p-4 space-y-3 text-sm leading-relaxed text-forest-950 dark:text-ink">
              <p className="font-semibold text-forest-900 dark:text-gold-400">
                {isInIframe
                  ? 'افتحي التطبيق في نافذة مستقلة للتثبيت:'
                  : isAndroid
                    ? 'لتثبيت رفيق على Android:'
                    : 'خطوات تثبيت رفيق من المتصفح:'}
              </p>
              {isInIframe ? (
                <p className="text-ink-muted">
                  المتصفح لا يُظهر نافذة تثبيت التطبيقات داخل نافذة المعاينة. افتحي رابط رفيق مباشرةً
                  في Chrome على Android أو Safari على iPhone (عبر HTTPS) وسيعمل التثبيت كتطبيق مستقل
                  مباشرةً.
                </p>
              ) : (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 flex items-center justify-center shrink-0">
                      <MoreVertical
                        className="w-4 h-4 text-forest-900 dark:text-gold-400"
                        aria-hidden="true"
                      />
                    </span>
                    <span>
                      افتحي قائمة المتصفح ({isAndroid ? 'النقاط الثلاث' : 'أيقونة التثبيت في شريط العنوان'}).
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="w-9 h-9 rounded-xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 flex items-center justify-center shrink-0">
                      <Download
                        className="w-4 h-4 text-forest-900 dark:text-gold-400"
                        aria-hidden="true"
                      />
                    </span>
                    <span>اختاري «تثبيت التطبيق» أو «إضافة إلى الشاشة الرئيسية».</span>
                  </div>
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowInstallGuide((prev) => !prev)}
              className="w-full min-h-[46px] rounded-2xl border border-forest-900/12 dark:border-white/12 bg-white dark:bg-surface text-sm font-medium text-ink-muted hover:text-forest-950 dark:hover:text-ink transition-colors cursor-pointer"
            >
              {showInstallGuide ? 'إخفاء معلومات التوافق' : 'التحقق من متطلبات التثبيت'}
            </button>
            {showInstallGuide && (
              <p className="text-xs text-ink-muted leading-relaxed text-center">
                ملف Manifest والأيقونات وService Worker مفعّلة بالكامل بوضع التشغيل المستقل
                (standalone). تأكدي من فتح التطبيق مباشرةً عبر HTTPS خارج نافذة المعاينة.
              </p>
            )}
          </div>
        )}
      </section>
    </div>
  );
};
