import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { UserRole } from '../../types';
import {
  ShieldCheck,
  AlertCircle,
  CheckCircle2,
  Lock,
  Mail,
  KeyRound,
  ArrowUpRight,
  Sparkles,
  Scale,
  ScanSearch,
  UserPlus,
  User,
  Send,
} from 'lucide-react';
import { isSupabaseConfigured, isOfflineMode } from '../../supabase/client';

type AuthMode = 'signin' | 'register' | 'magic';

export const LoginPage: React.FC = () => {
  const {
    login,
    register,
    loginWithGoogle,
    loginWithMagicLink,
    resetPassword,
    availableProfiles,
    switchToProfile,
    isLoading,
  } = useAuth();

  const [authMode, setAuthMode] = useState<AuthMode>('signin');

  // Sign-In state
  const [email, setEmail] = useState('inspector@legalmetrology.gov.in');
  const [password, setPassword] = useState('Inspector@2026');

  // Register state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regEmployeeId, setRegEmployeeId] = useState('');
  const [regRole, setRegRole] = useState<UserRole>('inspector');
  const [regDepartment, setRegDepartment] = useState('Legal Metrology Field Division');
  const [regPassword, setRegPassword] = useState('');

  // Magic-Link state
  const [magicEmail, setMagicEmail] = useState('');

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Forgot password modal state
  const [showForgotModal, setShowForgotModal] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotStatus, setForgotStatus] = useState<{ success?: boolean; message?: string; error?: string } | null>(null);

  const handleSubmitSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    if (!email.trim() || !password.trim()) {
      setErrorMessage('Please enter both your official email address and password.');
      return;
    }

    setIsSubmitting(true);
    const result = await login(email, password);
    setIsSubmitting(false);

    if (!result.success && result.error) {
      setErrorMessage(result.error);
    }
  };

  const handleSubmitRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);

    setIsSubmitting(true);
    const result = await register({
      full_name: regName,
      email: regEmail,
      password: regPassword,
      employee_id: regEmployeeId,
      department: regDepartment,
      role: regRole,
    });
    setIsSubmitting(false);

    if (!result.success && result.error) {
      setErrorMessage(result.error);
    }
  };

  const handleMagicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setInfoMessage(null);
    setIsSubmitting(true);
    const res = await loginWithMagicLink(magicEmail);
    setIsSubmitting(false);
    if (!res.success && res.error) setErrorMessage(res.error);
    if (res.success && res.message) setInfoMessage(res.message);
  };

  const handleGoogleSignIn = async () => {
    setErrorMessage(null);
    setInfoMessage(null);
    const res = await loginWithGoogle();
    if (!res.success && res.error) setErrorMessage(res.error);
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail.trim()) {
      setForgotStatus({ error: 'Please enter your registered government email address.' });
      return;
    }

    const res = await resetPassword(forgotEmail);
    setForgotStatus(res);
  };

  const profileChipColors = ['bg-[#FFE14D]', 'bg-[#45D6B5]', 'bg-[#60D5FA]', 'bg-[#FF7A9A]'];

  return (
    <div className="min-h-screen nb-grid-bg flex flex-col justify-between text-[#111111] antialiased selection:bg-[#FFE14D]">
      {/* Neo-Brutalist Color-Blocked Top Bar */}
      <header className="bg-white border-b-[3px] border-[#111111] flex items-stretch justify-between text-xs">
        <div className="bg-white border-r-[3px] border-[#111111] px-5 py-2 flex items-center gap-2.5">
          <img src="/icon.svg" alt="" className="w-8 h-8" />
          <span className="text-lg font-extrabold tracking-tight text-[#0b2e58]">
            Truth<span className="text-[#e8862b]">_</span>in
          </span>
        </div>

        <div className="hidden md:flex items-center gap-6 px-6 font-mono text-[11px] font-bold uppercase tracking-wider text-[#111111]">
          <span>RULE 6 PCR 2011</span>
          <span>•</span>
          <span>FSSAI 2020</span>
          <span>•</span>
          <span>MULTI-USER APP</span>
        </div>

        <div className="bg-[#8B5CF6] border-l-[3px] border-[#111111] px-5 py-3.5 flex items-center gap-2 text-white font-mono font-bold uppercase tracking-wider">
          <span className={`w-2.5 h-2.5 rounded-full border border-[#111111] ${isOfflineMode ? 'bg-[#B8F22D]' : isSupabaseConfigured ? 'bg-[#B8F22D]' : 'bg-[#FFE14D]'}`} />
          <span>{isOfflineMode ? 'LOCALHOST OFFLINE DB' : isSupabaseConfigured ? 'SUPABASE LIVE' : 'LOCAL DB'}</span>
        </div>
      </header>

      {/* Main Split Neo-Brutalist Hero + Multi-Option Auth Panel */}
      <main className="flex-1 grid grid-cols-1 lg:grid-cols-12 border-b-[3px] border-[#111111]">
        {/* Left: Grid Background + Auth Card */}
        <section className="lg:col-span-7 nb-grid-bg p-6 sm:p-10 lg:p-12 flex flex-col justify-center">
          <div className="max-w-lg w-full mx-auto">
            <img src="/logo.png" alt="Truth_in: Verify every label" className="w-44 mb-6 bg-white border-[3px] border-[#111111] rounded-md" />
            <div className="inline-flex items-center gap-2 px-3 py-1 bg-[#8B5CF6] text-white border-2 border-[#111111] shadow-[3px_3px_0_#111111] font-mono text-[11px] font-bold uppercase tracking-wider mb-4">
              <Sparkles className="w-3.5 h-3.5 text-[#FFE14D]" />
              AUTHORIZED OFFICER PORTAL
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold uppercase tracking-tight leading-[1.05] text-[#111111] mb-3">
              COMPLIANCE
              <br />
              SCANNER
            </h1>

            <p className="font-mono text-xs sm:text-sm text-slate-700 mb-6 leading-relaxed">
              Sign in with your officer account, register a new profile, or use Google / Magic Link SSO.
            </p>

            {/* Neo-Brutalist Auth Card */}
            <div className="nb-card-lg p-6 sm:p-7">
              {/* Sign-In Mode Switcher Tabs */}
              <div className="grid grid-cols-3 border-2 border-[#111111] rounded-md overflow-hidden mb-5 shadow-[3px_3px_0_#111111]">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signin');
                    setErrorMessage(null);
                    setInfoMessage(null);
                  }}
                  className={`py-2 px-2 font-mono text-[11px] font-bold uppercase border-r-2 border-[#111111] transition-colors ${
                    authMode === 'signin' ? 'bg-[#FFE14D] text-[#111111]' : 'bg-white text-[#111111] hover:bg-slate-100'
                  }`}
                >
                  Password
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setErrorMessage(null);
                    setInfoMessage(null);
                  }}
                  className={`py-2 px-2 font-mono text-[11px] font-bold uppercase border-r-2 border-[#111111] transition-colors ${
                    authMode === 'register' ? 'bg-[#B8F22D] text-[#111111]' : 'bg-white text-[#111111] hover:bg-slate-100'
                  }`}
                >
                  Create Account
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('magic');
                    setErrorMessage(null);
                    setInfoMessage(null);
                  }}
                  className={`py-2 px-2 font-mono text-[11px] font-bold uppercase transition-colors ${
                    authMode === 'magic' ? 'bg-[#45D6B5] text-[#111111]' : 'bg-white text-[#111111] hover:bg-slate-100'
                  }`}
                >
                  Magic Link
                </button>
              </div>

              {errorMessage && (
                <div
                  id="login-error-alert"
                  className="mb-4 p-3 rounded-md bg-[#FF7A9A] border-2 border-[#111111] shadow-[3px_3px_0_#111111] text-[#111111] text-xs flex items-start gap-2.5 font-medium"
                >
                  <AlertCircle className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-extrabold uppercase block mb-0.5">Sign-In Notice</span>
                    {errorMessage}
                  </div>
                </div>
              )}

              {infoMessage && (
                <div className="mb-4 p-3 rounded-md bg-[#45D6B5] border-2 border-[#111111] shadow-[3px_3px_0_#111111] text-[#111111] text-xs flex items-start gap-2.5 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-[#111111] shrink-0 mt-0.5" />
                  <span>{infoMessage}</span>
                </div>
              )}

              {/* MODE 1: EMAIL + PASSWORD */}
              {authMode === 'signin' && (
                <form onSubmit={handleSubmitSignIn} className="space-y-4">
                  <div>
                    <label htmlFor="email" className="block font-mono text-[11px] font-bold uppercase tracking-wider text-[#111111] mb-1.5">
                      Official Email Address
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#111111]">
                        <Mail className="w-4 h-4" />
                      </div>
                      <input
                        id="email"
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="officer@legalmetrology.gov.in"
                        className="nb-input block w-full pl-9 pr-3 py-2.5 text-sm rounded-md font-medium"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label htmlFor="password" className="block font-mono text-[11px] font-bold uppercase tracking-wider text-[#111111]">
                        Security Password
                      </label>
                      <button
                        id="btn-forgot-password"
                        type="button"
                        onClick={() => {
                          setForgotEmail(email);
                          setForgotStatus(null);
                          setShowForgotModal(true);
                        }}
                        className="font-mono text-[11px] text-[#8B5CF6] hover:underline font-bold uppercase"
                      >
                        Forgot password?
                      </button>
                    </div>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-[#111111]">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        id="password"
                        type="password"
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="••••••••••••"
                        className="nb-input block w-full pl-9 pr-3 py-2.5 text-sm rounded-md font-medium"
                      />
                    </div>
                  </div>

                  <button
                    id="btn-submit-login"
                    type="submit"
                    disabled={isSubmitting || isLoading}
                    className="nb-btn w-full inline-flex items-center justify-center gap-2 py-3 px-4 bg-[#B8F22D] text-[#111111] text-sm uppercase tracking-wider rounded-md disabled:opacity-50"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{isSubmitting ? 'Signing In...' : 'Access Inspection System'}</span>
                    <ArrowUpRight className="w-4 h-4" />
                  </button>
                </form>
              )}

              {/* MODE 2: CREATE NEW ACCOUNT */}
              {authMode === 'register' && (
                <form onSubmit={handleSubmitRegister} className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-mono text-[10px] font-bold uppercase text-[#111111] mb-1">Full Name</label>
                      <input
                        type="text"
                        required
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder="e.g. Priya Nair"
                        className="nb-input block w-full px-3 py-2 text-xs rounded-md"
                      />
                    </div>
                    <div>
                      <label className="block font-mono text-[10px] font-bold uppercase text-[#111111] mb-1">Employee ID</label>
                      <input
                        type="text"
                        value={regEmployeeId}
                        onChange={(e) => setRegEmployeeId(e.target.value)}
                        placeholder="LM-OFF-2026-101"
                        className="nb-input block w-full px-3 py-2 text-xs rounded-md"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-mono text-[10px] font-bold uppercase text-[#111111] mb-1">Official Email</label>
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="name@legalmetrology.gov.in"
                      className="nb-input block w-full px-3 py-2 text-xs rounded-md"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-mono text-[10px] font-bold uppercase text-[#111111] mb-1">Role</label>
                      <select
                        value={regRole}
                        onChange={(e) => setRegRole(e.target.value as UserRole)}
                        className="nb-input block w-full px-3 py-2 text-xs rounded-md font-bold"
                      >
                        <option value="inspector">Field Inspector</option>
                        <option value="admin">Directorate Admin</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-mono text-[10px] font-bold uppercase text-[#111111] mb-1">Password (min 6 chars)</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="••••••••"
                        className="nb-input block w-full px-3 py-2 text-xs rounded-md"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-mono text-[10px] font-bold uppercase text-[#111111] mb-1">Department</label>
                    <input
                      type="text"
                      value={regDepartment}
                      onChange={(e) => setRegDepartment(e.target.value)}
                      className="nb-input block w-full px-3 py-2 text-xs rounded-md"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="nb-btn w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#B8F22D] text-[#111111] text-xs uppercase tracking-wider rounded-md"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{isSubmitting ? 'Creating Account...' : 'Create Account & Sign In'}</span>
                  </button>
                </form>
              )}

              {/* MODE 3: MAGIC LINK OTP */}
              {authMode === 'magic' && (
                <form onSubmit={handleMagicLink} className="space-y-3">
                  <div>
                    <label className="block font-mono text-[11px] font-bold uppercase text-[#111111] mb-1.5">
                      Passwordless Email Sign-In (Supabase OTP)
                    </label>
                    <input
                      type="email"
                      required
                      value={magicEmail}
                      onChange={(e) => setMagicEmail(e.target.value)}
                      placeholder="officer@legalmetrology.gov.in"
                      className="nb-input block w-full px-3 py-2.5 text-sm rounded-md"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="nb-btn w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#45D6B5] text-[#111111] text-xs uppercase tracking-wider rounded-md"
                  >
                    <Send className="w-4 h-4" />
                    <span>{isSubmitting ? 'Sending Link...' : 'Send One-Time Sign-In Link'}</span>
                  </button>
                </form>
              )}

              {/* Google SSO Option */}
              <div className="mt-4 pt-4 border-t-2 border-[#111111]">
                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  className="nb-btn w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-white text-[#111111] text-xs uppercase tracking-wider rounded-md"
                >
                  <span className="font-extrabold text-[#8B5CF6]">G</span>
                  <span>Continue with Google SSO</span>
                </button>
              </div>

              {/* Multi-Person Quick Profile Selector */}
              <div className="mt-5 pt-4 border-t-2 border-[#111111]">
                <div className="font-mono text-[10px] font-bold text-[#111111] uppercase tracking-widest mb-2.5">
                  INSTANT SIGN-IN • REGISTERED OFFICERS ({availableProfiles.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-44 overflow-y-auto pr-0.5">
                  {availableProfiles.map((prof, idx) => (
                    <button
                      key={prof.id}
                      type="button"
                      onClick={() => switchToProfile(prof.id)}
                      className={`nb-btn text-left p-2.5 rounded-md ${profileChipColors[idx % profileChipColors.length]} text-[#111111] text-xs flex items-center gap-2`}
                    >
                      <User className="w-4 h-4 shrink-0" />
                      <div className="min-w-0">
                        <span className="font-extrabold block truncate">{prof.full_name}</span>
                        <span className="text-[10px] font-mono uppercase block truncate">
                          {prof.role} • {prof.employee_id}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Hot Coral-Pink Feature Block + Overlapping Violet Code Card */}
        <section className="lg:col-span-5 bg-[#FF7A9A] border-t-[3px] lg:border-t-0 lg:border-l-[3px] border-[#111111] p-8 sm:p-10 flex flex-col justify-center items-center relative overflow-hidden">
          <div className="w-full max-w-md space-y-6">
            <div className="relative">
              <div className="absolute -top-3 -right-3 w-full h-full bg-[#B8F22D] border-[3px] border-[#111111] rounded-md" />
              <div className="relative bg-white border-[3px] border-[#111111] shadow-[5px_5px_0_#111111] rounded-md p-6">
                <div className="flex items-center gap-2 mb-3">
                  <span className="nb-pill px-2.5 py-0.5 rounded-full bg-[#FFE14D] text-[10px] font-mono uppercase">
                    Dual-Act Engine
                  </span>
                  <span className="nb-pill px-2.5 py-0.5 rounded-full bg-[#45D6B5] text-[10px] font-mono uppercase">
                    Installable PWA
                  </span>
                </div>
                <h2 className="text-xl font-extrabold uppercase tracking-tight text-[#111111] mb-2">
                  Empirical Vision OCR + Deterministic Law
                </h2>
                <p className="text-xs text-slate-700 leading-relaxed mb-4">
                  Multi-officer inspection app with real binary PDF &amp; Word (.docx) certificates, offline LocalStorage fallback, and automatic Vision provider failover.
                </p>
                <div className="grid grid-cols-2 gap-2.5 text-xs font-mono font-bold">
                  <div className="p-2.5 bg-[#FFFDF5] border-2 border-[#111111] rounded flex items-center gap-2">
                    <ScanSearch className="w-4 h-4 text-[#8B5CF6] shrink-0" />
                    <span>Multi-Face OCR</span>
                  </div>
                  <div className="p-2.5 bg-[#FFFDF5] border-2 border-[#111111] rounded flex items-center gap-2">
                    <Scale className="w-4 h-4 text-[#111111] shrink-0" />
                    <span>Real PDF &amp; DOCX</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="nb-grid-purple border-[3px] border-[#111111] shadow-[6px_6px_0_#111111] rounded-md p-5 text-white font-mono text-xs leading-relaxed">
              <div className="text-[#FFE14D] font-bold mb-1">&gt; const complianceApp = {'{'}</div>
              <div className="pl-4">
                <div>acts: <span className="text-[#B8F22D]">['LM Act 2009', 'FSS Act 2006']</span>,</div>
                <div>auth: <span className="text-[#B8F22D]">['Password', 'Register', 'Google', 'OTP']</span>,</div>
                <div>exports: <span className="text-[#B8F22D]">['Binary PDF', 'OOXML DOCX']</span>,</div>
                <div>installable: <span className="text-[#FFE14D]">true</span></div>
              </div>
              <div className="text-[#FFE14D] font-bold">{'}'}</div>
            </div>
          </div>
        </section>
      </main>

      {/* Neo-Brutalist Footer */}
      <footer className="bg-white flex flex-wrap items-center px-6 sm:px-8 py-3 justify-between gap-2 font-mono text-[11px] font-bold text-[#111111]">
        <span>DIRECTORATE OF LEGAL METROLOGY • MINISTRY OF CONSUMER AFFAIRS</span>
        <span className="nb-pill px-2.5 py-0.5 rounded-full bg-[#B8F22D] text-[10px] uppercase">
          System Operational
        </span>
      </footer>

      {/* Forgot Password Modal */}
      {showForgotModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60">
          <div className="w-full max-w-md nb-card-lg p-6">
            <h2 className="text-lg font-extrabold uppercase text-[#111111] mb-1">
              Authorized Password Reset
            </h2>
            <p className="text-xs font-mono text-slate-600 mb-4">
              Enter your registered government email address to receive reset instructions via Supabase Auth.
            </p>

            {forgotStatus?.error && (
              <div className="mb-4 p-3 bg-[#FF7A9A] border-2 border-[#111111] rounded text-xs font-bold text-[#111111] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{forgotStatus.error}</span>
              </div>
            )}

            {forgotStatus?.success && (
              <div className="mb-4 p-3 bg-[#45D6B5] border-2 border-[#111111] rounded text-xs font-bold text-[#111111] flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>{forgotStatus.message}</span>
              </div>
            )}

            <form onSubmit={handleForgotPassword} className="space-y-4">
              <div>
                <label className="block font-mono text-xs font-bold uppercase text-[#111111] mb-1.5">
                  Registered Official Email
                </label>
                <input
                  type="email"
                  required
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  placeholder="officer@legalmetrology.gov.in"
                  className="nb-input block w-full px-3 py-2 text-sm rounded-md"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowForgotModal(false)}
                  className="nb-btn px-3.5 py-2 text-xs uppercase bg-white text-[#111111] rounded-md"
                >
                  Close
                </button>
                <button
                  type="submit"
                  className="nb-btn px-4 py-2 text-xs uppercase bg-[#8B5CF6] text-white rounded-md"
                >
                  Send Reset Link
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
