import React, { useEffect, useState } from 'react';
import { Home, Radio, Mic, Settings, WifiOff, LogOut, Loader2 } from 'lucide-react';
import { HomeView } from './components/HomeView';
import { RecordReviewView } from './components/RecordReviewView';
import { LiveCompanionView } from './components/LiveCompanionView';
import { ResultsView } from './components/ResultsView';
import { HistoryView } from './components/HistoryView';
import { SettingsView } from './components/SettingsView';
import { LoginView } from './components/LoginView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { useOnlineStatus } from './hooks/usePWAInstall';
import { stopAllVoiceGuidance } from './utils/audio';
import {
  DEFAULT_RAFIQ_SETTINGS,
  type AuthState,
  type RafiqSettings,
  type RecitationReport,
  type SavedReviewSummary,
} from './types';

type ActiveRoute = 'home' | 'live' | 'record' | 'results' | 'settings' | 'history';

const STORAGE_HISTORY_KEY = 'rafiq_review_history_v1';
const STORAGE_SETTINGS_KEY = 'rafiq_settings_v1';
const STORAGE_LEGACY_DIALECT_KEY = 'rafiq_dialect_v1';

function loadInitialSettings(): RafiqSettings {
  try {
    const raw = localStorage.getItem(STORAGE_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<RafiqSettings>;
      return { ...DEFAULT_RAFIQ_SETTINGS, ...parsed };
    }
    const legacyDialect = localStorage.getItem(STORAGE_LEGACY_DIALECT_KEY);
    if (legacyDialect === 'fusha' || legacyDialect === 'darija' || legacyDialect === 'both') {
      return { ...DEFAULT_RAFIQ_SETTINGS, dialect: legacyDialect };
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_RAFIQ_SETTINGS;
}

export default function App() {
  const isOnline = useOnlineStatus();
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [route, setRoute] = useState<ActiveRoute>('home');
  const [settings, setSettings] = useState<RafiqSettings>(loadInitialSettings);
  const [currentReport, setCurrentReport] = useState<RecitationReport | null>(null);
  const [history, setHistory] = useState<SavedReviewSummary[]>(() => {
    try {
      const raw = localStorage.getItem(STORAGE_HISTORY_KEY);
      return raw ? (JSON.parse(raw) as SavedReviewSummary[]) : [];
    } catch {
      return [];
    }
  });

  // Sync dark mode and UI scale classes on document root
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', settings.themeMode === 'dark');
    root.classList.remove('ui-scale-normal', 'ui-scale-large', 'ui-scale-xlarge');
    root.classList.add(`ui-scale-${settings.uiScale}`);
  }, [settings.themeMode, settings.uiScale]);

  useEffect(() => {
    void fetch('/api/auth/me', { credentials: 'include' })
      .then((r) => r.json())
      .then((data: AuthState) => {
        setAuth(data);
      })
      .catch(() => {
        setAuth({ configured: true, authenticated: false, username: null });
      });
  }, []);

  const persistSettings = (next: RafiqSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(STORAGE_SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const handleUpdateSetting = <K extends keyof RafiqSettings>(key: K, value: RafiqSettings[K]) => {
    persistSettings({ ...settings, [key]: value });
  };

  const handleResetDefaults = () => {
    persistSettings(DEFAULT_RAFIQ_SETTINGS);
  };

  const navigate = (next: ActiveRoute) => {
    stopAllVoiceGuidance();
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleReportReady = (report: RecitationReport) => {
    setCurrentReport(report);
    if (report.position) {
      const summary: SavedReviewSummary = {
        id: report.id,
        createdAt: report.createdAt,
        chapterName: report.position.chapterName,
        verseRange:
          report.position.startVerse === report.position.endVerse
            ? `${report.position.startVerse}`
            : `${report.position.startVerse}–${report.position.endVerse}`,
        errorCount: report.errors.length,
        confirmedCount: report.errors.filter((e) => !e.needsHumanReview).length,
        mode: 'recorded',
        report,
      };
      setHistory((prev) => {
        const next = [summary, ...prev].slice(0, 20);
        try {
          localStorage.setItem(STORAGE_HISTORY_KEY, JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
    }
    navigate('results');
  };

  const handleClearHistory = () => {
    setHistory([]);
    setCurrentReport(null);
    try {
      localStorage.removeItem(STORAGE_HISTORY_KEY);
    } catch {
      // ignore
    }
  };

  const handleLogout = async () => {
    stopAllVoiceGuidance();
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'rafiq' },
      });
    } catch {
      // ignore
    }
    setAuth((prev) => ({
      configured: prev?.configured ?? true,
      authenticated: false,
      username: null,
    }));
    setRoute('home');
  };

  // Initial session check splash
  if (!auth) {
    return (
      <div className="min-h-screen bg-canvas flex flex-col items-center justify-center gap-4">
        <img src="/icon.svg" alt="رفيق" className="w-16 h-16 rounded-2xl" />
        <Loader2
          className="w-5 h-5 animate-spin text-forest-800 dark:text-gold-400"
          aria-hidden="true"
        />
      </div>
    );
  }

  // Persistent session login screen
  if (!auth.authenticated) {
    return (
      <LoginView
        configured={auth.configured}
        onAuthenticated={(username) =>
          setAuth({ configured: true, authenticated: true, username })
        }
      />
    );
  }

  const navItems: { id: ActiveRoute; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: 'الرئيسية', icon: <Home className="w-5 h-5" aria-hidden="true" /> },
    { id: 'live', label: 'المباشر', icon: <Radio className="w-5 h-5" aria-hidden="true" /> },
    { id: 'record', label: 'المراجعة', icon: <Mic className="w-5 h-5" aria-hidden="true" /> },
    { id: 'settings', label: 'الإعدادات', icon: <Settings className="w-5 h-5" aria-hidden="true" /> },
  ];

  const mainWidthClass =
    route === 'results' ? 'max-w-3xl' : route === 'live' ? 'max-w-2xl' : 'max-w-lg';

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      {/* Compact Mobile-App Top Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-surface/95 backdrop-blur-md border-b border-forest-900/10 dark:border-white/10">
        <div
          className={`mx-auto h-14 px-4 sm:px-5 flex items-center justify-between gap-4 ${mainWidthClass}`}
        >
          <button
            type="button"
            onClick={() => navigate('home')}
            className="inline-flex items-center gap-2.5 cursor-pointer whitespace-nowrap shrink-0"
          >
            <img src="/icon.svg" alt="شعار رفيق" className="w-8 h-8 rounded-lg" />
            <span className="font-quran text-2xl font-bold text-forest-900 dark:text-ink leading-none">
              رفيق
            </span>
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-ink-muted hover:text-forest-950 dark:hover:text-ink hover:bg-forest-50 dark:hover:bg-forest-100 transition-colors cursor-pointer"
              aria-label="تسجيل الخروج"
              title="تسجيل الخروج"
            >
              <LogOut className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>

      {/* Main App Viewport */}
      <main className={`flex-1 w-full mx-auto px-4 sm:px-5 pt-5 pb-28 ${mainWidthClass}`}>
        {!isOnline && (
          <div
            className="mb-4 rounded-2xl bg-alert-bg border border-alert-border/40 px-4 py-3 text-alert-text flex items-center gap-2.5 text-sm"
            role="status"
          >
            <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>لا يوجد اتصال بالإنترنت حالياً.</span>
          </div>
        )}

        {route === 'home' && (
          <HomeView
            settings={settings}
            onOpenLive={() => navigate('live')}
            onOpenRecord={() => navigate('record')}
          />
        )}

        {route === 'record' && (
          <RecordReviewView
            settings={settings}
            onReportReady={handleReportReady}
            isOnline={isOnline}
          />
        )}

        {route === 'live' && <LiveCompanionView settings={settings} isOnline={isOnline} />}

        {route === 'results' && currentReport && (
          <ResultsView
            report={currentReport}
            settings={settings}
            onRecordAgain={() => navigate('record')}
            onOpenLive={() => navigate('live')}
          />
        )}

        {route === 'settings' && (
          <SettingsView
            settings={settings}
            username={auth.username}
            historyCount={history.length}
            onUpdate={handleUpdateSetting}
            onResetDefaults={handleResetDefaults}
            onOpenHistory={() => navigate('history')}
            onClearLocalData={handleClearHistory}
            onLogout={() => void handleLogout()}
          />
        )}

        {route === 'history' && (
          <HistoryView
            items={history}
            onOpenReport={(item) => {
              setCurrentReport(item.report);
              navigate('results');
            }}
            onClearAll={handleClearHistory}
            onStartReview={() => navigate('record')}
            onBack={() => navigate('settings')}
          />
        )}
      </main>

      {/* Persistent Bottom Navigation Bar (4 Tabs) */}
      <nav
        className="fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-surface/95 backdrop-blur-md border-t border-forest-900/10 dark:border-white/10 pb-safe"
        aria-label="التنقل الرئيسي"
      >
        <div className="max-w-lg mx-auto grid grid-cols-4 h-16 items-center">
          {navItems.map((item) => {
            const isActive =
              route === item.id ||
              (route === 'results' && item.id === 'record') ||
              (route === 'history' && item.id === 'settings');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`min-h-[48px] flex flex-col items-center justify-center gap-1 text-xs font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'text-forest-900 dark:text-gold-400 font-semibold'
                    : 'text-ink-muted hover:text-forest-900 dark:hover:text-ink'
                }`}
              >
                {item.icon}
                <span className="whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
