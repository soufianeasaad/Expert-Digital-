import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { DensityMode, ThemeMode } from '../types';

interface ThemeContextValue {
  theme: ThemeMode;
  density: DensityMode;
  setTheme: (mode: ThemeMode) => void;
  toggleTheme: () => void;
  setDensity: (density: DensityMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<ThemeMode>(() => {
    if (typeof window === 'undefined') return 'light';
    const saved = window.localStorage.getItem('ed_theme');
    return saved === 'dark' ? 'dark' : 'light';
  });

  const [density, setDensityState] = useState<DensityMode>(() => {
    if (typeof window === 'undefined') return 'comfortable';
    const saved = window.localStorage.getItem('ed_density');
    return saved === 'compact' ? 'compact' : 'comfortable';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('ed_theme', theme);
  }, [theme]);

  useEffect(() => {
    window.localStorage.setItem('ed_density', density);
  }, [density]);

  const setTheme = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const setDensity = useCallback((mode: DensityMode) => {
    setDensityState(mode);
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, density, setTheme, toggleTheme, setDensity }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
