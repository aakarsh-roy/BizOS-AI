"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { createContext, use, useCallback, useMemo, useState, type ReactNode } from "react";
import { THEME_COOKIE, type Theme } from "@/lib/theme";
import { IconButton } from "./ui/button";
import { Menu, MenuChoice } from "./ui/menu";

const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void } | null>(null);

/*
  The server puts the saved choice on <html data-theme>, and CSS handles
  "system" on its own, so the first paint is already right without a script.
*/
export function ThemeProvider({ initial, children }: { initial: Theme; children: ReactNode }) {
  const [theme, setState] = useState(initial);
  const setTheme = useCallback((next: Theme) => {
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    document.documentElement.dataset.theme = next;
    setState(next);
  }, []);
  const value = useMemo(() => ({ theme, setTheme }), [theme, setTheme]);
  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme() {
  const context = use(ThemeContext);
  if (!context) throw new Error("useTheme needs ThemeProvider above it");
  return context;
}

export const THEME_OPTIONS: { value: Theme; label: string; icon: ReactNode }[] = [
  { value: "light", label: "Light", icon: <Sun /> },
  { value: "dark", label: "Dark", icon: <Moon /> },
  { value: "system", label: "Same as device", icon: <Monitor /> },
];

export function ThemeMenu() {
  const { theme, setTheme } = useTheme();
  return (
    <Menu
      trigger={
        <IconButton label="Change theme">
          {theme === "dark" ? <Moon /> : theme === "light" ? <Sun /> : <Monitor />}
        </IconButton>
      }
    >
      <MenuChoice value={theme} onChange={setTheme} options={THEME_OPTIONS} />
    </Menu>
  );
}
