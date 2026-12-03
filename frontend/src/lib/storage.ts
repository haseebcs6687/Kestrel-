export const THEME_STORAGE_KEY = "kestrel.theme";
export const SIDEBAR_STORAGE_KEY = "kestrel.sidebar";

export type ThemeMode = "light" | "dark";
export type SidebarMode = "expanded" | "collapsed";

export function readStoredTheme(): ThemeMode {
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return raw === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

export function writeStoredTheme(theme: ThemeMode): void {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Ignore storage failures when private mode or strict quotas block writes.
  }
}

export function readStoredSidebar(): SidebarMode {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_STORAGE_KEY);
    return raw === "collapsed" ? "collapsed" : "expanded";
  } catch {
    return "expanded";
  }
}

export function writeStoredSidebar(mode: SidebarMode): void {
  try {
    window.localStorage.setItem(SIDEBAR_STORAGE_KEY, mode);
  } catch {
    // Ignore storage failures when private mode or strict quotas block writes.
  }
}
