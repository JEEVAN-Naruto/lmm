import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { Menu, Database, Calendar, Download, Wifi, WifiOff, Cpu } from 'lucide-react';
import { isSupabaseConfigured, isOfflineMode } from '../../supabase/client';
import { aiService } from '../../services/aiService';
import { SyncStatus } from './SyncStatus';

interface HeaderProps {
  onToggleMobileMenu: () => void;
  pageTitle: string;
}

export const Header: React.FC<HeaderProps> = ({ onToggleMobileMenu, pageTitle }) => {
  const { user } = useAuth();
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showInstallTip, setShowInstallTip] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [offlineOcrForced, setOfflineOcrForced] = useState<boolean>(() =>
    aiService.isOfflineModePreferred()
  );

  useEffect(() => {
    if (window.matchMedia('(display-mode: standalone)').matches) {
      setIsInstalled(true);
    }
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    const onAppInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
      setShowInstallTip(false);
    };
    const onOnline = () => {
      setIsOnline(true);
      setOfflineOcrForced(aiService.isOfflineModePreferred());
    };
    const onOffline = () => {
      setIsOnline(false);
      setOfflineOcrForced(true);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  const handleInstallApp = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      await installPrompt.userChoice.catch(() => null);
      setInstallPrompt(null);
    } else {
      setShowInstallTip((prev) => !prev);
    }
  };

  const handleToggleOfflineOcr = () => {
    const next = !offlineOcrForced;
    aiService.setOfflineModePreferred(next);
    setOfflineOcrForced(next || !isOnline);
  };

  const currentDate = new Date().toLocaleDateString('en-IN', {
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  return (
    <header className="h-16 bg-white border-b-[3px] border-[#111111] flex items-center justify-between px-5 sm:px-8 sticky top-0 z-30 relative">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleMobileMenu}
          className="md:hidden nb-btn p-1.5 rounded-md bg-[#FFE14D] text-[#111111]"
          aria-label="Open navigation menu"
        >
          <Menu className="w-5 h-5" />
        </button>

        <div className="min-w-0">
          <h2 className="text-base sm:text-lg font-extrabold uppercase tracking-tight text-[#111111] leading-tight truncate">
            {pageTitle}
          </h2>
          <p className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-600 hidden sm:block truncate">
            Legal Metrology Rules 2011 • FSSAI Regs 2020 • 100% Localhost Offline
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 text-xs shrink-0">
        {/* Offline / Online OCR Mode Switch */}
        <button
          type="button"
          onClick={handleToggleOfflineOcr}
          title="Toggle between Cloud AI Vision OCR and 100% Offline On-Device OCR"
          className={`nb-btn flex items-center gap-1.5 px-2.5 py-1 rounded-full font-mono text-[10px] font-bold uppercase ${
            !isOnline || offlineOcrForced ? 'bg-[#FFE14D] text-[#111111]' : 'bg-[#45D6B5] text-[#111111]'
          }`}
        >
          {!isOnline ? (
            <>
              <WifiOff className="w-3.5 h-3.5" />
              <span>Offline App</span>
            </>
          ) : offlineOcrForced ? (
            <>
              <Cpu className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">On-Device OCR</span>
            </>
          ) : (
            <>
              <Wifi className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Online + Offline Ready</span>
            </>
          )}
        </button>

        {/* Install as Desktop/Mobile Application Button */}
        {!isInstalled && (
          <button
            type="button"
            onClick={handleInstallApp}
            className="nb-btn flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#B8F22D] text-[#111111] font-mono text-[11px] font-bold uppercase"
            title="Install Truth_in as a standalone offline Desktop or Mobile App"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Install App</span>
          </button>
        )}

        <SyncStatus />

        {/* Date Pill */}
        <div className="hidden xl:flex items-center gap-1.5 px-3 py-1 bg-[#FFFDF5] border-2 border-[#111111] shadow-[2px_2px_0_#111111] rounded-full text-[#111111] font-mono text-[11px] font-bold">
          <Calendar className="w-3.5 h-3.5 text-[#111111]" />
          <span>{currentDate}</span>
        </div>

        {/* Backend Storage Pill */}
        <div
          id="supabase-status-pill"
          className={`hidden md:flex items-center gap-1.5 px-2.5 py-1 rounded-full border-2 border-[#111111] shadow-[2px_2px_0_#111111] text-[10px] font-mono font-bold text-[#111111] ${
            isOfflineMode ? 'bg-[#B8F22D]' : isSupabaseConfigured && isOnline ? 'bg-[#45D6B5]' : 'bg-[#FFE14D]'
          }`}
          title={
            isOfflineMode
              ? '100% Offline Localhost SQLite + Disk Persistence Active'
              : isSupabaseConfigured && isOnline
              ? 'Supabase Cloud + IndexedDB Offline Mirror'
              : 'IndexedDB + LocalStorage Offline Persistence Active'
          }
        >
          <Database className="w-3 h-3 text-[#111111]" />
          <span className="uppercase">
            {isOfflineMode ? 'SQLite Offline' : isSupabaseConfigured && isOnline ? 'Cloud + Local' : 'Local DB'}
          </span>
        </div>

        {/* Officer Pill */}
        <div className="flex items-center gap-2 pl-2 border-l-2 border-[#111111]">
          <div className="w-8 h-8 rounded-md bg-[#8B5CF6] border-2 border-[#111111] shadow-[2px_2px_0_#111111] text-white flex items-center justify-center font-mono font-bold text-xs">
            {user?.full_name?.split(' ').map((n) => n[0]).join('').slice(0, 2) || 'JD'}
          </div>
          <div className="hidden lg:block text-left">
            <span className="font-extrabold text-[#111111] block leading-tight text-xs">
              {user?.full_name}
            </span>
            <span className="text-[10px] text-slate-600 uppercase font-mono font-bold">
              {user?.employee_id}
            </span>
          </div>
        </div>
      </div>

      {/* Desktop/Mobile App Installation Helper Popover */}
      {showInstallTip && (
        <div className="absolute right-5 top-17 z-50 w-84 nb-card-lg p-4 text-xs space-y-2">
          <div className="font-extrabold uppercase text-[#111111] flex items-center justify-between">
            <span>Install as Offline Desktop / Mobile App</span>
            <button
              type="button"
              onClick={() => setShowInstallTip(false)}
              className="font-mono font-bold px-1.5 py-0.5 border border-[#111111] rounded bg-[#FFE14D]"
            >
              ✕
            </button>
          </div>
          <p className="text-slate-700 leading-relaxed">
            1. Click the <b>Install icon (⊕ / monitor icon)</b> on the right side of your Chrome or Edge address bar, or open browser menu <b>⋮ → Cast, save, and share → Install Truth_in</b>.
          </p>
          <p className="text-slate-700 leading-relaxed">
            2. Or double-click <code className="bg-slate-100 px-1 py-0.5 border border-slate-300 rounded">Launch_Truth_in_App.bat</code> in the project folder to open as a standalone Windows Desktop App!
          </p>
        </div>
      )}
    </header>
  );
};
