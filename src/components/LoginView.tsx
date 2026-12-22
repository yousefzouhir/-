import React, { useState } from 'react';
import { Eye, EyeOff, Loader2, Lock, User } from 'lucide-react';

interface LoginViewProps {
  configured: boolean;
  onAuthenticated: (username: string) => void;
}

export const LoginView: React.FC<LoginViewProps> = ({ configured, onAuthenticated }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!username.trim() || !password) {
      setError('يرجى إدخال اسم المستخدم وكلمة المرور.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = configured ? '/api/auth/login' : '/api/auth/setup';
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'rafiq',
        },
        body: JSON.stringify({ username: username.trim(), password }),
      });

      const data = (await res.json()) as { ok?: boolean; username?: string; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error || 'تعذر تسجيل الدخول.');
        return;
      }

      onAuthenticated(data.username || username.trim());
    } catch {
      setError('تعذر الاتصال بالخادم. يرجى المحاولة مرة أخرى.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm space-y-8">
        {/* Brand Emblem */}
        <div className="flex flex-col items-center gap-3 text-center">
          <img
            src="/icon.svg"
            alt="شعار رفيق"
            className="w-16 h-16 rounded-2xl shadow-sm"
          />
          <div className="space-y-1">
            <h1 className="font-quran text-4xl font-bold text-forest-950 dark:text-ink leading-none">
              رفيق
            </h1>
            <p className="text-sm text-ink-muted">
              {configured ? 'تسجيل الدخول' : 'إعداد حساب رفيق للمرة الأولى'}
            </p>
          </div>
        </div>

        {/* Clean Form Card */}
        <form
          onSubmit={(e) => void handleSubmit(e)}
          className="rounded-3xl bg-white dark:bg-surface border border-forest-900/10 dark:border-white/10 p-6 sm:p-7 space-y-5"
          noValidate
        >
          <div className="space-y-2">
            <label
              htmlFor="rafiq-username"
              className="block text-sm font-medium text-forest-950 dark:text-ink"
            >
              اسم المستخدم
            </label>
            <div className="relative">
              <User
                className="w-5 h-5 text-ink-muted absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="rafiq-username"
                name="username"
                type="text"
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="أدخلي اسم المستخدم"
                className="w-full min-h-[52px] rounded-2xl bg-forest-50 dark:bg-forest-100 border border-forest-900/12 dark:border-white/10 pr-11 pl-4 text-base text-forest-950 dark:text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-forest-800 dark:focus:border-gold-400"
              />
            </div>
          </div>

          <div className="space-y-2">
            <label
              htmlFor="rafiq-password"
              className="block text-sm font-medium text-forest-950 dark:text-ink"
            >
              كلمة المرور
            </label>
            <div className="relative">
              <Lock
                className="w-5 h-5 text-ink-muted absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <input
                id="rafiq-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={configured ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={configured ? 'أدخلي كلمة المرور' : '6 أحرف أو أرقام على الأقل'}
                className="w-full min-h-[52px] rounded-2xl bg-forest-50 dark:bg-forest-100 border border-forest-900/12 dark:border-white/10 pr-11 pl-12 text-base text-forest-950 dark:text-ink placeholder:text-ink-muted/60 focus:outline-none focus:border-forest-800 dark:focus:border-gold-400"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute left-1.5 top-1/2 -translate-y-1/2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-ink-muted hover:text-forest-900 dark:hover:text-ink cursor-pointer"
                aria-label={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
              >
                {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
              </button>
            </div>
          </div>

          {error && (
            <p className="rounded-xl bg-error-bg px-4 py-3 text-sm text-error-text" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[54px] rounded-2xl bg-forest-900 dark:bg-gold-500 text-white text-lg font-semibold hover:bg-forest-800 dark:hover:bg-gold-600 transition-colors inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {submitting && <Loader2 className="w-5 h-5 animate-spin" aria-hidden="true" />}
            <span>{configured ? 'تسجيل الدخول' : 'حفظ والدخول'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};
