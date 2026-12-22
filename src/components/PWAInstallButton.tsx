import React from 'react';
import { Download } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  compact?: boolean;
}

/**
 * Compact header install action.
 * Shows ONLY when the browser natively supports installation (beforeinstallprompt ready)
 * and the app is not already running in standalone mode. Never renders a dead button on iOS.
 */
export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ compact = false }) => {
  const { isInstallable, isInstalled, install } = usePWAInstall();

  if (isInstalled || !isInstallable) return null;

  return (
    <button
      type="button"
      onClick={() => void install()}
      className={`inline-flex items-center justify-center gap-2 rounded-xl bg-forest-900 dark:bg-gold-500 text-white font-medium transition-colors hover:bg-forest-800 dark:hover:bg-gold-600 whitespace-nowrap shrink-0 cursor-pointer ${
        compact ? 'min-h-[40px] px-4 py-2 text-sm' : 'min-h-[48px] px-6 py-3 text-base'
      }`}
    >
      <Download className="w-4 h-4 shrink-0" aria-hidden="true" />
      <span>تثبيت التطبيق</span>
    </button>
  );
};
