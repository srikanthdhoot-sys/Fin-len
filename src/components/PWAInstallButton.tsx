import { useState } from 'react';
import { Download, Smartphone, WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton({ compact = false }: { compact?: boolean }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          compact
            ? 'inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-xs font-semibold hover:opacity-90 cursor-pointer whitespace-nowrap'
            : 'inline-flex items-center gap-2 px-4 py-2 min-h-[42px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold hover:opacity-90 cursor-pointer whitespace-nowrap'
        }
      >
        <Download className="w-4 h-4 shrink-0" />
        Install app
      </button>
    );
  }

  if (isIOS && !compact) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-2 px-4 py-2 min-h-[42px] rounded-lg border border-neutral-300 dark:border-neutral-700 text-sm font-semibold hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer whitespace-nowrap"
        >
          <Smartphone className="w-4 h-4 shrink-0" />
          Install on iPhone / iPad
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
            <div className="w-full max-w-sm rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-6 shadow-xl space-y-4">
              <h3 className="text-lg font-bold">Install on iPhone / iPad</h3>
              <ol className="list-decimal pl-5 space-y-2 text-sm text-neutral-600 dark:text-neutral-300">
                <li>
                  Open this link in <strong>Safari</strong>.
                </li>
                <li>
                  Tap the <strong>Share</strong> button in the browser toolbar.
                </li>
                <li>
                  Scroll down and tap <strong>Add to Home Screen</strong>.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full min-h-[42px] rounded-lg bg-[#121212] text-white dark:bg-[#ffc61a] dark:text-[#121212] text-sm font-semibold hover:opacity-90 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}

export function PWAInstallCard() {
  const { isInstallable, isInstalled, isIOS } = usePWAInstall();

  return (
    <section className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171719] p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">Install on phone</h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1">
            {isInstalled
              ? 'AutoLedger India is running as an installed standalone app on this device and works offline.'
              : 'Install AutoLedger India straight to your Android or iPhone home screen so it opens full-screen and works offline like a phone app.'}
          </p>
        </div>
        {!isInstalled && <PWAInstallButton />}
      </div>

      {!isInstalled && !isInstallable && !isIOS && (
        <div className="rounded-lg border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-[#121212] p-3.5 text-xs text-neutral-600 dark:text-neutral-300 space-y-1.5">
          <p>
            <strong>On Android (Chrome):</strong> Open this app link directly in Chrome, tap the menu (<strong>⋮</strong>) in the top right, then choose <strong>Install app</strong> or <strong>Add to Home screen</strong>.
          </p>
          <p>
            <strong>Need a downloadable .apk file?</strong> After publishing/sharing this app to get its live HTTPS link, paste that link into{' '}
            <span className="font-mono">pwabuilder.com</span> to package an Android APK installer.
          </p>
        </div>
      )}
    </section>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="no-print fixed bottom-20 md:bottom-4 left-4 z-40 flex items-center gap-2 rounded-lg bg-[#121212] text-[#ffc61a] border border-[#ffc61a]/60 px-3 py-1.5 text-xs font-semibold shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      Offline — saving locally
    </div>
  );
}
