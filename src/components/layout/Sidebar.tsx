import React from 'react';
import {
  BarChart3,
  BookOpen,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Package,
  PlusSquare,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';

export type NavTab =
  | 'dashboard'
  | 'new-inspection'
  | 'history'
  | 'products'
  | 'fssai-guide'
  | 'legal-rules'
  | 'inspectors'
  | 'reports'
  | 'settings';

interface SidebarProps {
  currentTab: NavTab;
  onNavigate: (tab: NavTab) => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
}

const navItems: Array<{
  key: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'new-inspection', label: 'New Inspection', icon: PlusSquare },
  { key: 'history', label: 'Inspection History', icon: History },
  { key: 'products', label: 'Products', icon: Package },
  { key: 'fssai-guide', label: 'FSSAI Guide', icon: BookOpen },
  { key: 'legal-rules', label: 'Legal Rules', icon: FileText, adminOnly: true },
  { key: 'inspectors', label: 'Inspectors', icon: Users, adminOnly: true },
  { key: 'reports', label: 'Reports', icon: BarChart3, adminOnly: true },
  { key: 'settings', label: 'Settings', icon: Settings, adminOnly: true },
];

export const Sidebar: React.FC<SidebarProps> = ({
  currentTab,
  onNavigate,
  isMobileOpen,
  onCloseMobile,
}) => {
  const { user, isAdmin, logout } = useAuth();

  const visibleNavItems = navItems.filter((item) => !item.adminOnly || isAdmin);

  return (
    <aside
      className={[
        'fixed inset-y-0 left-0 z-40 w-64 border-r-[3px] border-[#111111] bg-[#FFFDF5] text-[#111111] flex flex-col transition-transform duration-200 md:translate-x-0',
        isMobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
      ].join(' ')}
    >
      {/* Brand */}
      <div className="flex h-16 items-center justify-between border-b-[3px] border-[#111111] bg-white px-4 shrink-0">
        <div className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="" className="h-10 w-10 shrink-0" />
          <div className="flex flex-col">
            <p className="text-[11px] font-bold text-[#156d3a] order-2 mt-1">
              Verify every label
            </p>
            <h1 className="text-xl font-extrabold tracking-tight text-[#0b2e58] leading-none">
              Truth<span className="text-[#e8862b]">_</span>in
            </h1>
          </div>
        </div>

        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded border-2 border-[#111111] bg-white p-1 text-[#111111] shadow-[2px_2px_0_#111111] md:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Sunshine Yellow Officer ID Card */}
      <div className="p-4 shrink-0">
        <div className="rounded-md border-[2.5px] border-[#111111] bg-[#FFE14D] p-3 shadow-[4px_4px_0_#111111]">
          <p className="font-mono text-[10px] font-bold uppercase tracking-widest text-[#111111]">
            AUTHORIZED OFFICER
          </p>
          <div className="mt-2 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border-2 border-[#111111] bg-[#8B5CF6] font-mono text-xs font-bold text-white shadow-[2px_2px_0_#111111]">
              {user?.full_name?.split(' ').map((name) => name[0]).join('').slice(0, 2) || 'JD'}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-extrabold text-[#111111]">
                {user?.full_name || 'Inspector'}
              </p>
              <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-white border border-[#111111] font-mono text-[9px] font-bold uppercase text-[#111111]">
                {user?.role === 'admin' ? 'Directorate Admin' : 'Field Inspector'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Neo-Brutalist Navigation Stack */}
      <nav className="flex-1 overflow-y-auto px-3 pb-4">
        <div className="space-y-2">
          {visibleNavItems.map(({ key, label, icon: Icon }) => {
            const active = currentTab === key;

            return (
              <button
                key={key}
                type="button"
                onClick={() => {
                  onNavigate(key);
                  onCloseMobile();
                }}
                className={[
                  'flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-xs font-bold uppercase tracking-wider border-2 transition-all',
                  active
                    ? 'bg-[#8B5CF6] text-white border-[#111111] shadow-[3px_3px_0_#111111] -translate-x-0.5 -translate-y-0.5'
                    : 'bg-white text-[#111111] border-[#111111] shadow-[2px_2px_0_#111111] hover:bg-[#FFE14D] hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[3px_3px_0_#111111]',
                ].join(' ')}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Sign Out & Account Switcher Footer */}
      <div className="p-3 border-t-[3px] border-[#111111] bg-white shrink-0 space-y-2">
        <button
          type="button"
          onClick={() => logout()}
          className="nb-btn flex w-full items-center justify-center gap-2 rounded-md bg-[#FF7A9A] px-3 py-2 text-xs font-extrabold uppercase tracking-wider text-[#111111]"
        >
          <LogOut className="h-4 w-4" />
          <span>Switch / Sign Out</span>
        </button>
      </div>
    </aside>
  );
};
