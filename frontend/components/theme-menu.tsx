"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import type { ReactNode } from "react";
import type { Theme } from "@/lib/theme";
import { useTheme } from "./theme-provider";
import { IconButton } from "./ui/button";
import { Menu, MenuChoice } from "./ui/menu";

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
