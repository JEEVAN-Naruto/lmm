import React, { useState, useEffect } from 'react';
import { useAuth } from '../../context/AuthContext';
import { dataService } from '../../services/dataService';
import { Profile } from '../../types';
import { StatusBadge } from '../common/StatusBadge';
import { LoadingSpinner } from '../common/LoadingSpinner';
import { AccessRestricted } from '../common/AccessRestricted';
import { Users, Shield, UserCheck, UserX, Search, Building2, Mail, BadgeCheck } from 'lucide-react';

interface InspectorsPageProps {
  onBackToDashboard: () => void;
}

export const InspectorsPage: React.FC<InspectorsPageProps> = ({ onBackToDashboard }) => {
  const { isAdmin } = useAuth();
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    async function loadProfiles() {
      setIsLoading(true);
      try {
        const data = await dataService.getProfiles();
        setProfiles(data);
      } catch (err) {
        console.error('Failed to load profiles:', err);
      } finally {
        setIsLoading(false);
      }
    }
    loadProfiles();
  }, []);

  if (!isAdmin) {
    return <AccessRestricted onBackToDashboard={onBackToDashboard} />;
  }

  const handleToggleStatus = async (profileId: string, currentActive: boolean) => {
    const updated = await dataService.toggleProfileStatus(profileId, !currentActive);
    if (updated) {
      setProfiles(prev => prev.map(p => p.id === profileId ? { ...p, is_active: !currentActive } : p));
    }
  };

  const filtered = profiles.filter(p => {
    const q = searchQuery.toLowerCase();
    return (
      p.full_name.toLowerCase().includes(q) ||
      p.employee_id.toLowerCase().includes(q) ||
      p.department.toLowerCase().includes(q) ||
      (p.email || '').toLowerCase().includes(q)
    );
  });

  return (
    <div id="inspectors-roster-page" className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">Authorized Inspection Officers</h1>
            <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-100 text-[#004a99] font-bold uppercase">
              Admin Only
            </span>
          </div>
          <p className="text-xs text-slate-500">
            Government Legal Metrology officer credentials, access permissions, and active field authorizations
          </p>
        </div>

        <div className="text-xs font-mono bg-slate-200 text-slate-800 px-3 py-1.5 rounded self-start">
          {profiles.filter(p => p.is_active).length} / {profiles.length} Officers Active
        </div>
      </div>

      {/* Search Bar */}
      <div className="bg-white border border-slate-200 rounded p-4 shadow-xs">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search officers by name, Employee ID (LM-OFF-...), or department..."
            className="w-full pl-9 pr-3 py-2 text-xs bg-slate-50 border border-slate-300 rounded text-slate-900 placeholder:text-slate-400 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-[#004a99] focus:border-[#004a99]"
          />
        </div>
      </div>

      {/* Officer Profiles Grid */}
      {isLoading ? (
        <LoadingSpinner message="Retrieving authorized officer records..." />
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded p-12 text-center text-slate-500 text-xs">
          No authorized officers found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((officer) => (
            <div
              key={officer.id}
              className={`bg-white border rounded p-5 shadow-xs flex flex-col justify-between transition-colors ${
                officer.is_active ? 'border-slate-200 hover:border-[#004a99]/40' : 'border-slate-200 bg-slate-50/60 opacity-80'
              }`}
            >
              <div>
                <div className="flex items-start justify-between gap-2 mb-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded bg-[#004a99] text-white flex items-center justify-center font-bold text-xs">
                      {officer.full_name.charAt(0)}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 leading-tight">
                        {officer.full_name}
                      </h3>
                      <span className="text-[11px] font-mono text-slate-500 font-semibold block">
                        {officer.employee_id}
                      </span>
                    </div>
                  </div>

                  <span
                    className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded font-bold ${
                      officer.role === 'admin'
                        ? 'bg-blue-100 text-[#004a99] border border-blue-200'
                        : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    }`}
                  >
                    {officer.role}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs text-slate-600 pt-2 border-t border-slate-100">
                  <div className="flex items-center gap-1.5">
                    <BadgeCheck className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                    <span className="truncate">{officer.designation}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                    <span className="truncate text-slate-500">{officer.department}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                    <span className="truncate font-mono text-[11px] text-slate-500">{officer.email || 'N/A'}</span>
                  </div>
                </div>
              </div>

              <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between">
                <StatusBadge status={officer.is_active ? 'active' : 'inactive'} size="sm" />

                <button
                  type="button"
                  onClick={() => handleToggleStatus(officer.id, officer.is_active)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded transition-colors ${
                    officer.is_active
                      ? 'bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200'
                      : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                  }`}
                >
                  {officer.is_active ? (
                    <>
                      <UserX className="w-3 h-3" />
                      Deactivate
                    </>
                  ) : (
                    <>
                      <UserCheck className="w-3 h-3" />
                      Reactivate
                    </>
                  )}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
