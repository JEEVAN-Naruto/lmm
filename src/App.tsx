import React, { useEffect, useState } from 'react';
import { startSync } from './services/syncService';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginPage } from './components/auth/LoginPage';
import { AppLayout } from './components/layout/AppLayout';
import { NavTab } from './components/layout/Sidebar';
import { LoadingSpinner } from './components/common/LoadingSpinner';

import { InspectorDashboard } from './components/dashboard/InspectorDashboard';
import { AdminDashboard } from './components/dashboard/AdminDashboard';
import { NewInspectionPage } from './components/inspection/NewInspectionPage';
import { InspectionHistoryPage } from './components/inspection/InspectionHistoryPage';
import { ProductsPage } from './components/products/ProductsPage';
import { FssaiGuidePage } from './components/fssai/FssaiGuidePage';
import { LegalRulesPage } from './components/admin/LegalRulesPage';
import { InspectorsPage } from './components/admin/InspectorsPage';
import { SystemConfigPage } from './components/admin/SystemConfigPage';
import { ReportsSummaryPage } from './components/admin/ReportsSummaryPage';

const MainApplication: React.FC = () => {
  const { user, isAdmin, isLoading } = useAuth();
  const [currentTab, setCurrentTab] = useState<NavTab>('dashboard');
  const [activeDraftId, setActiveDraftId] = useState<string | null>(null);
  useEffect(() => startSync(), []);
  const [adminViewMode, setAdminViewMode] = useState<'admin' | 'officer'>('admin');

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
        <LoadingSpinner message="Verifying authorized officer session..." size="lg" />
      </div>
    );
  }

  if (!user) {
    return <LoginPage />;
  }

  const handleStartNewInspection = () => {
    setActiveDraftId(null);
    setCurrentTab('new-inspection');
  };

  const handleResumeInspection = (draftId: string) => {
    setActiveDraftId(draftId);
    setCurrentTab('new-inspection');
  };

  const getPageTitle = () => {
    switch (currentTab) {
      case 'dashboard':
        return isAdmin ? (adminViewMode === 'admin' ? 'Directorate Enforcement Intelligence' : 'Officer Field Console') : 'Inspector Dashboard';
      case 'new-inspection':
        return 'New Commodity Inspection';
      case 'history':
        return 'Inspection History Register';
      case 'products':
        return 'Packaged Commodity Master Records';
      case 'fssai-guide':
        return 'FSSAI Food Safety Compliance Guide';
      case 'legal-rules':
        return 'Legal Metrology Rules Engine';
      case 'inspectors':
        return 'Authorized Officers Roster';
      case 'reports':
        return 'Enforcement Reports & Statistics';
      case 'settings':
        return 'System & Supabase Database Configuration';
      default:
        return 'Truth_in';
    }
  };

  return (
    <AppLayout
      currentTab={currentTab}
      onNavigate={(tab) => {
        if (tab === 'new-inspection') setActiveDraftId(null);
        setCurrentTab(tab);
      }}
      pageTitle={getPageTitle()}
    >
      <React.Suspense
        fallback={
          <div className="py-16 flex justify-center">
            <LoadingSpinner message="Loading module..." />
          </div>
        }
      >
        {currentTab === 'dashboard' && (
          <div className="space-y-4">
            {isAdmin && (
              <div className="flex items-center justify-end gap-2 pb-1">
                <span className="font-mono text-[10px] font-bold text-[#111111] uppercase tracking-wider">Console View:</span>
                <div className="inline-flex bg-white rounded-md border-2 border-[#111111] shadow-[3px_3px_0_#111111] overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => setAdminViewMode('admin')}
                    className={`px-3.5 py-1.5 font-mono text-xs font-bold uppercase transition-colors border-r-2 border-[#111111] ${
                      adminViewMode === 'admin'
                        ? 'bg-[#FFE14D] text-[#111111]'
                        : 'bg-white text-[#111111] hover:bg-slate-100'
                    }`}
                  >
                    Admin Intelligence
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminViewMode('officer')}
                    className={`px-3.5 py-1.5 font-mono text-xs font-bold uppercase transition-colors ${
                      adminViewMode === 'officer'
                        ? 'bg-[#FFE14D] text-[#111111]'
                        : 'bg-white text-[#111111] hover:bg-slate-100'
                    }`}
                  >
                    Officer Console
                  </button>
                </div>
              </div>
            )}

            {isAdmin && adminViewMode === 'admin' ? (
              <AdminDashboard
                onNavigateToHistory={() => setCurrentTab('history')}
                onNavigateToRules={() => setCurrentTab('legal-rules')}
                onNavigateToInspectors={() => setCurrentTab('inspectors')}
                onNavigateToReports={() => setCurrentTab('reports')}
              />
            ) : (
              <InspectorDashboard
                onStartNewInspection={handleStartNewInspection}
                onResumeInspection={handleResumeInspection}
                onViewAllHistory={() => setCurrentTab('history')}
              />
            )}
          </div>
        )}

        {currentTab === 'new-inspection' && (
          <NewInspectionPage
            existingDraftId={activeDraftId}
            onInspectionCreated={() => {
              setActiveDraftId(null);
              setCurrentTab('history');
            }}
            onCancel={() => {
              setActiveDraftId(null);
              setCurrentTab('dashboard');
            }}
          />
        )}

        {currentTab === 'history' && (
          <InspectionHistoryPage
            onStartNewInspection={handleStartNewInspection}
            onResumeInspection={handleResumeInspection}
          />
        )}

        {currentTab === 'products' && <ProductsPage />}

        {currentTab === 'fssai-guide' && <FssaiGuidePage />}

        {currentTab === 'legal-rules' && (
          <LegalRulesPage onBackToDashboard={() => setCurrentTab('dashboard')} />
        )}

        {currentTab === 'inspectors' && (
          <InspectorsPage onBackToDashboard={() => setCurrentTab('dashboard')} />
        )}

        {currentTab === 'reports' && (
          <ReportsSummaryPage onBackToDashboard={() => setCurrentTab('dashboard')} />
        )}

        {currentTab === 'settings' && (
          <SystemConfigPage onBackToDashboard={() => setCurrentTab('dashboard')} />
        )}
      </React.Suspense>
    </AppLayout>
  );
};

export default function App() {
  return (
    <AuthProvider>
      <MainApplication />
    </AuthProvider>
  );
}
