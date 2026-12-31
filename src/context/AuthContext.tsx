import React, { createContext, useContext, useState, useEffect } from 'react';
import { Profile, UserRole } from '../types';
import { supabase, isSupabaseConfigured } from '../supabase/client';
import { INITIAL_PROFILES } from '../supabase/seedData';
import { dataService } from '../services/dataService';

export interface RegisterPayload {
  full_name: string;
  email: string;
  password: string;
  employee_id?: string;
  department?: string;
  designation?: string;
  role: UserRole;
}

interface AuthContextType {
  user: Profile | null;
  role: UserRole | null;
  isAdmin: boolean;
  isInspector: boolean;
  isLoading: boolean;
  availableProfiles: Profile[];
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (payload: RegisterPayload) => Promise<{ success: boolean; message?: string; error?: string }>;
  loginWithGoogle: () => Promise<{ success: boolean; error?: string }>;
  loginWithMagicLink: (email: string) => Promise<{ success: boolean; message?: string; error?: string }>;
  logout: () => Promise<void>;
  resetPassword: (email: string) => Promise<{ success: boolean; message?: string; error?: string }>;
  switchDemoUser: (role: UserRole) => void;
  switchToProfile: (profileId: string) => Promise<void>;
  refreshProfiles: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const CURRENT_USER_STORAGE_KEY = 'lm_compliance_scanner_auth_user';
const LOCAL_PASSWORDS_STORAGE_KEY = 'lm_scanner_local_passwords_v1';

export const isLocalFallbackEnabled = import.meta.env.VITE_ENABLE_LOCAL_FALLBACK !== 'false';
const ENABLE_LOCAL_FALLBACK = isLocalFallbackEnabled;

function getLocalPasswords(): Record<string, string> {
  try {
    const raw = localStorage.getItem(LOCAL_PASSWORDS_STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function setLocalPassword(email: string, password: string) {
  const map = getLocalPasswords();
  map[email.trim().toLowerCase()] = password;
  localStorage.setItem(LOCAL_PASSWORDS_STORAGE_KEY, JSON.stringify(map));
}

function readCachedUser(): Profile | null {
  if (!ENABLE_LOCAL_FALLBACK) return null;
  try {
    const saved = localStorage.getItem(CURRENT_USER_STORAGE_KEY);
    return saved ? (JSON.parse(saved) as Profile) : null;
  } catch {
    return null;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  // Synchronous cache read prevents initial spinner flash
  const cachedUser = readCachedUser();
  const [user, setUser] = useState<Profile | null>(cachedUser);
  const [availableProfiles, setAvailableProfiles] = useState<Profile[]>(INITIAL_PROFILES);
  const [isLoading, setIsLoading] = useState<boolean>(!cachedUser);

  const refreshProfiles = async () => {
    try {
      const profiles = await dataService.getProfiles();
      setAvailableProfiles(profiles.filter((p) => p.is_active));
    } catch {
      // keep existing profiles
    }
  };

  useEffect(() => {
    async function initAuth() {
      const profiles = await dataService.getProfiles().catch(() => INITIAL_PROFILES);
      setAvailableProfiles(profiles.filter((p) => p.is_active));

      if (isSupabaseConfigured && supabase) {
        try {
          const {
            data: { session },
          } = await supabase.auth.getSession();
          if (session?.user) {
            const matchedProfile = profiles.find(
              (p) => p.auth_user_id === session.user.id || p.email?.toLowerCase() === session.user.email?.toLowerCase()
            );
            if (matchedProfile && matchedProfile.is_active) {
              setUser(matchedProfile);
              if (ENABLE_LOCAL_FALLBACK) {
                localStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(matchedProfile));
              }
              setIsLoading(false);
              return;
            }
          }
        } catch (err) {
          console.warn('Supabase getSession error:', err);
        }
      }

      if (ENABLE_LOCAL_FALLBACK) {
        const savedUser = readCachedUser();
        if (savedUser) {
          const current = profiles.find((p) => p.id === savedUser.id);
          if (current && current.is_active) {
            setUser(current);
          } else if (current && !current.is_active) {
            localStorage.removeItem(CURRENT_USER_STORAGE_KEY);
            setUser(null);
          } else {
            setUser(savedUser);
          }
        } else {
          const defaultInspector = profiles[0] || INITIAL_PROFILES[0];
          setUser(defaultInspector);
          localStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(defaultInspector));
        }
      } else {
        setUser(null);
      }

      setIsLoading(false);
    }

    initAuth();

    if (isSupabaseConfigured && supabase) {
      const {
        data: { subscription },
      } = supabase.auth.onAuthStateChange(async (_event, session) => {
        if (session?.user) {
          const profiles = await dataService.getProfiles();
          const matchedProfile = profiles.find(
            (p) => p.auth_user_id === session.user.id || p.email?.toLowerCase() === session.user.email?.toLowerCase()
          );
          if (matchedProfile && matchedProfile.is_active) {
            setUser(matchedProfile);
            if (ENABLE_LOCAL_FALLBACK) {
              localStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(matchedProfile));
            }
          } else if (session.user.email && ENABLE_LOCAL_FALLBACK) {
            const created = await dataService.createProfile({
              auth_user_id: session.user.id,
              full_name:
                session.user.user_metadata?.full_name ||
                session.user.email.split('@')[0].replace(/[._]/g, ' '),
              employee_id: `LM-USR-${String(Date.now()).slice(-4)}`,
              role: 'inspector',
              department: 'Legal Metrology Field Division',
              designation: 'Field Inspector',
              is_active: true,
              email: session.user.email,
            });
            setUser(created);
            localStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(created));
            await refreshProfiles();
          }
        } else if (!ENABLE_LOCAL_FALLBACK) {
          setUser(null);
        }
      });

      return () => {
        subscription.unsubscribe();
      };
    }
  }, []);

  const login = async (email: string, password: string): Promise<{ success: boolean; error?: string }> => {
    const cleanEmail = email.trim().toLowerCase();

    // 1. Try localhost SQLite auth API first (100% offline local disk persistence)
    try {
      const localRes = await fetch('/api/local/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, password }),
      });
      if (localRes.ok) {
        const payload = await localRes.json();
        if (payload?.success && payload?.profile) {
          setUser(payload.profile);
          localStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(payload.profile));
          return { success: true };
        }
      } else if (localRes.status === 401 || localRes.status === 403 || localRes.status === 404) {
        const errPayload = await localRes.json().catch(() => ({}));
        return { success: false, error: errPayload?.error || 'Invalid credentials.' };
      }
    } catch {
      // Fall back to browser localStorage auth if server unreachable
    }

    if (ENABLE_LOCAL_FALLBACK) {
      const profiles = await dataService.getProfiles();
      const matchedProfile = profiles.find((p) => p.email?.toLowerCase() === cleanEmail);

      if (!matchedProfile) {
        return {
          success: false,
          error: 'No officer account found for this email. Use "Create Account" to register a new officer.',
        };
      }

      if (!matchedProfile.is_active) {
        return {
          success: false,
          error: 'Account Suspended: This inspector ID is currently deactivated by the Directorate.',
        };
      }

      const customPasswords = getLocalPasswords();
      const savedPass = customPasswords[cleanEmail];
      const validPassword = savedPass
        ? password === savedPass
        : (cleanEmail === 'inspector@legalmetrology.gov.in' && password.length >= 6) ||
          (cleanEmail === 'v.rao@legalmetrology.gov.in' && password.length >= 6) ||
          (cleanEmail === 'admin@legalmetrology.gov.in' && password.length >= 6) ||
          password === 'Inspector@2026' ||
          password === 'Admin@2026' ||
          password === 'password123';

      if (!validPassword) {
        return {
          success: false,
          error: 'Invalid password. Please check your credentials or reset your password.',
        };
      }

      setUser(matchedProfile);
      localStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(matchedProfile));
      return { success: true };
    }

    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) return { success: false, error: error.message };

        if (data.user) {
          const profiles = await dataService.getProfiles();
          const matchedProfile = profiles.find(
            (p) => p.auth_user_id === data.user!.id || p.email?.toLowerCase() === data.user!.email?.toLowerCase()
          );
          if (!matchedProfile) {
            return {
              success: false,
              error: 'Authenticated in Supabase, but no officer profile exists. Contact System Administrator.',
            };
          }
          if (!matchedProfile.is_active) {
            return { success: false, error: 'Your inspector account has been deactivated.' };
          }
          setUser(matchedProfile);
          return { success: true };
        }
      } catch (err: any) {
        return { success: false, error: err?.message || 'Supabase sign-in failed.' };
      }
    }

    return {
      success: false,
      error: 'Offline auth could not verify this user.',
    };
  };

  const register = async (
    payload: RegisterPayload
  ): Promise<{ success: boolean; message?: string; error?: string }> => {
    const cleanEmail = payload.email.trim().toLowerCase();
    if (!payload.full_name.trim() || !cleanEmail || payload.password.length < 6) {
      return { success: false, error: 'Enter full name, valid email, and a password of at least 6 characters.' };
    }

    // 1. Try localhost SQLite registration first
    try {
      const localReg = await fetch('/api/local/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          full_name: payload.full_name.trim(),
          email: cleanEmail,
          password: payload.password,
          employee_id: payload.employee_id?.trim(),
          department: payload.department?.trim(),
          designation: payload.designation?.trim(),
          role: payload.role,
        }),
      });
      if (localReg.ok) {
        const regData = await localReg.json();
        if (regData?.success && regData?.profile) {
          setLocalPassword(cleanEmail, payload.password);
          await refreshProfiles();
          setUser(regData.profile);
          localStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(regData.profile));
          return { success: true, message: regData.message };
        }
      } else if (localReg.status === 409 || localReg.status === 400) {
        const errData = await localReg.json().catch(() => ({}));
        return { success: false, error: errData?.error || 'Registration failed.' };
      }
    } catch {
      // Fall back to localStorage registration
    }

    const profiles = await dataService.getProfiles();
    if (profiles.some((p) => p.email?.toLowerCase() === cleanEmail)) {
      return { success: false, error: 'An account with this email already exists. Please sign in instead.' };
    }

    let authUserId: string | undefined;
    if (isSupabaseConfigured && supabase) {
      try {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password: payload.password,
          options: { data: { full_name: payload.full_name.trim(), role: payload.role } },
        });
        if (error) {
          if (!ENABLE_LOCAL_FALLBACK) return { success: false, error: error.message };
        } else {
          authUserId = data.user?.id;
        }
      } catch (e: any) {
        if (!ENABLE_LOCAL_FALLBACK) return { success: false, error: e?.message || 'Registration failed.' };
      }
    }

    const newProfile = await dataService.createProfile({
      auth_user_id: authUserId || `local-auth-${Date.now()}`,
      full_name: payload.full_name.trim(),
      employee_id: payload.employee_id?.trim() || `LM-OFF-${String(Date.now()).slice(-4)}`,
      role: payload.role,
      department: payload.department?.trim() || 'Legal Metrology Field Division',
      designation:
        payload.designation?.trim() ||
        (payload.role === 'admin' ? 'Directorate Administrator' : 'Field Compliance Officer'),
      is_active: true,
      email: cleanEmail,
    });

    setLocalPassword(cleanEmail, payload.password);
    await refreshProfiles();
    setUser(newProfile);
    if (ENABLE_LOCAL_FALLBACK) {
      localStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(newProfile));
    }

    return { success: true, message: `Account created locally for ${newProfile.full_name}.` };
  };

  const loginWithGoogle = async (): Promise<{ success: boolean; error?: string }> => {
    if (!isSupabaseConfigured || !supabase) {
      return {
        success: false,
        error:
          'Running in 100% Offline Localhost Mode — cloud OAuth is disabled. Sign in with Email/Password, Create Account, or Instant Officer Profile Sign-In.',
      };
    }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin },
    });
    if (error) return { success: false, error: error.message };
    return { success: true };
  };

  const loginWithMagicLink = async (email: string): Promise<{ success: boolean; message?: string; error?: string }> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) return { success: false, error: 'Enter your email address to sign in.' };

    if (!isSupabaseConfigured || !supabase) {
      return {
        success: false,
        error:
          'Running in 100% Offline Localhost Mode — cloud email OTP is disabled. Use Password Sign-In, Create Account, or Instant Officer Profile Sign-In.',
      };
    }

    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: { emailRedirectTo: window.location.origin },
    });
    if (error) return { success: false, error: error.message };
    return { success: true, message: `One-time sign-in link sent to ${cleanEmail}.` };
  };

  const logout = async () => {
    if (isSupabaseConfigured && supabase) {
      try {
        await supabase.auth.signOut();
      } catch (e) {
        console.warn('Supabase signOut error:', e);
      }
    }
    localStorage.removeItem(CURRENT_USER_STORAGE_KEY);
    setUser(null);
  };

  const resetPassword = async (email: string): Promise<{ success: boolean; message?: string; error?: string }> => {
    const cleanEmail = email.trim().toLowerCase();

    try {
      const localRes = await fetch('/api/local/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail }),
      });
      if (localRes.ok) {
        const data = await localRes.json();
        return {
          success: true,
          message: `${data.message || 'Password reset locally.'} Default local password: Inspector@2026`,
        };
      }
    } catch {
      // fall through
    }

    const profiles = await dataService.getProfiles();
    const found = profiles.find((p) => p.email?.toLowerCase() === cleanEmail);

    if (!found) {
      return {
        success: false,
        error: 'No authorized officer record found for the provided official email address.',
      };
    }

    setLocalPassword(cleanEmail, 'Inspector@2026');
    return {
      success: true,
      message: `Local password for ${cleanEmail} reset to Inspector@2026 on this machine.`,
    };
  };

  const switchDemoUser = (targetRole: UserRole) => {
    if (!ENABLE_LOCAL_FALLBACK) return;
    const target = availableProfiles.find((p) => p.role === targetRole) || INITIAL_PROFILES[0];
    setUser(target);
    localStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(target));
  };

  const switchToProfile = async (profileId: string) => {
    if (!ENABLE_LOCAL_FALLBACK) return;
    const profiles = await dataService.getProfiles();
    const target = profiles.find((p) => p.id === profileId && p.is_active);
    if (target) {
      setUser(target);
      localStorage.setItem(CURRENT_USER_STORAGE_KEY, JSON.stringify(target));
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        role: user?.role || null,
        isAdmin: user?.role === 'admin',
        isInspector: user?.role === 'inspector',
        isLoading,
        availableProfiles,
        login,
        register,
        loginWithGoogle,
        loginWithMagicLink,
        logout,
        resetPassword,
        switchDemoUser,
        switchToProfile,
        refreshProfiles,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
