import React, { useState } from 'react';
import { Sidebar, NavTab } from './Sidebar';
import { Header } from './Header';

interface AppLayoutProps {
  currentTab: NavTab;
  onNavigate: (tab: NavTab) => void;
  pageTitle: string;
  children: React.ReactNode;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  currentTab,
  onNavigate,
  pageTitle,
  children,
}) => {
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  return (
    <div className="min-h-screen nb-grid-bg flex text-[#111111] antialiased selection:bg-[#FFE14D] selection:text-[#111111]">
      {/* Fixed Neo-Brutalist Sidebar */}
      <Sidebar
        currentTab={currentTab}
        onNavigate={onNavigate}
        isMobileOpen={isMobileOpen}
        onCloseMobile={() => setIsMobileOpen(false)}
      />

      {/* Backdrop for mobile drawer */}
      {isMobileOpen && (
        <div
          id="mobile-nav-backdrop"
          className="fixed inset-0 z-30 bg-black/50 md:hidden"
          onClick={() => setIsMobileOpen(false)}
        />
      )}

      {/* Main Content Area */}
      <div className="flex-1 md:pl-64 flex flex-col min-h-screen min-w-0">
        <Header
          pageTitle={pageTitle}
          onToggleMobileMenu={() => setIsMobileOpen(!isMobileOpen)}
        />

        <main className="flex-1 p-5 sm:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>

        <footer className="mt-auto bg-white border-t-[3px] border-[#111111] flex flex-wrap items-center px-6 sm:px-8 py-2.5 justify-between gap-2 text-xs font-mono">
          <span className="font-bold text-[#111111] uppercase tracking-wide">
            <span className="normal-case">Truth_in</span> • LEGAL METROLOGY &amp; FSSAI LABEL INSPECTION
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 bg-[#B8F22D] text-[#111111] border-2 border-[#111111] shadow-[2px_2px_0_#111111] rounded-full text-[10px] font-bold uppercase">
            <span className="w-2 h-2 rounded-full bg-[#111111]" />
            Operational
          </span>
        </footer>
      </div>
    </div>
  );
};
