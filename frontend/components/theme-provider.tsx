'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { apiFetch } from '@/lib/api';
import type { CurrentUser, Theme } from '@/lib/types';

const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void }>({
  theme: 'LIGHT', setTheme: () => undefined,
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>('LIGHT');
  useEffect(() => {
    apiFetch<CurrentUser>('/auth/me').then((user) => setTheme(user.theme)).catch(() => undefined);
  }, []);
  useEffect(() => { document.documentElement.dataset.theme = theme.toLowerCase(); }, [theme]);
  return <ThemeContext.Provider value={{ theme, setTheme }}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
