import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { api, setAuthToken, setOnUnauthorized } from '../services/api';
import type { AgencySettings, AuthStatusResponse, SafeUser } from '../types';

interface AuthContextValue {
  user: SafeUser | null;
  authStatus: AuthStatusResponse | null;
  settings: AgencySettings | null;
  isChecking: boolean;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<void>;
  setup: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  setUser: (user: SafeUser) => void;
  setSettings: (settings: AgencySettings) => void;
  refreshSettings: () => Promise<void>;
  refreshStatus: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<SafeUser | null>(null);
  const [settings, setSettingsState] = useState<AgencySettings | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [isChecking, setIsChecking] = useState(true);

  const refreshStatus = useCallback(async () => {
    try {
      const status = await api.getAuthStatus();
      setAuthStatus(status);
    } catch {
      setAuthStatus({
        setupRequired: false,
        configuredViaEnv: false,
        defaultEmail: 'asaadsoufiane31@gmail.com',
        companyName: 'Expert Digital',
      });
    } finally {
      setIsChecking(false);
    }
  }, []);

  const refreshSettings = useCallback(async () => {
    try {
      const res = await api.getSettings();
      setSettingsState(res.settings);
    } catch {
      // ignore if signed out
    }
  }, []);

  useEffect(() => {
    setOnUnauthorized(() => {
      setAuthToken(null);
      setUserState(null);
    });
    void refreshStatus();
    return () => setOnUnauthorized(null);
  }, [refreshStatus]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await api.login({ email, password });
    setAuthToken(res.token);
    setUserState(res.user);
    try {
      const s = await api.getSettings();
      setSettingsState(s.settings);
    } catch {
      // non-fatal
    }
  }, []);

  const setup = useCallback(async (name: string, email: string, password: string) => {
    const res = await api.setupAdmin({ name, email, password });
    setAuthToken(res.token);
    setUserState(res.user);
    setAuthStatus((prev) => (prev ? { ...prev, setupRequired: false, defaultEmail: res.user.email } : prev));
    try {
      const s = await api.getSettings();
      setSettingsState(s.settings);
    } catch {
      // non-fatal
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // always clear local session
    }
    setAuthToken(null);
    setUserState(null);
    await refreshStatus();
  }, [refreshStatus]);

  return (
    <AuthContext.Provider
      value={{
        user,
        authStatus,
        settings,
        isChecking,
        isAuthenticated: Boolean(user),
        login,
        setup,
        logout,
        setUser: setUserState,
        setSettings: setSettingsState,
        refreshSettings,
        refreshStatus,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
