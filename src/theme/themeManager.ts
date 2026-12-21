export interface ThemePalette {
  key: string;
  name: string;
  windowBg: string;
  surfaceBg: string;
  railBg: string;
  railBorder: string;
  textPrimary: string;
  textSecondary: string;
  border: string;
  accent: string;
  accentHover: string;
  selectedBg: string;
  selectedText: string;
  tabBg: string;
  glBgHex: number;
}

export const THEMES: Record<string, ThemePalette> = {
  light: {
    key: 'light',
    name: 'Light',
    windowBg: '#F0F0F0',
    surfaceBg: '#FFFFFF',
    railBg: '#E4E4E4',
    railBorder: '#CCCCCC',
    textPrimary: '#1E242B',
    textSecondary: '#475569',
    border: '#BDBDBD',
    accent: '#5C6BC0',
    accentHover: '#3F51B5',
    selectedBg: '#E3F2FD',
    selectedText: '#1565C0',
    tabBg: '#E8E8E8',
    glBgHex: 0xe3e8f0,
  },
  dark: {
    key: 'dark',
    name: 'Dark',
    windowBg: '#1E2025',
    surfaceBg: '#262930',
    railBg: '#17191D',
    railBorder: '#343842',
    textPrimary: '#E6E8EC',
    textSecondary: '#9AA2B1',
    border: '#3E4451',
    accent: '#7986CB',
    accentHover: '#5C6BC0',
    selectedBg: '#263248',
    selectedText: '#90CAF9',
    tabBg: '#1A1C21',
    glBgHex: 0x1e2128,
  },
  warm_studio: {
    key: 'warm_studio',
    name: 'Warm Studio',
    windowBg: '#F5F2EB',
    surfaceBg: '#FFFDF9',
    railBg: '#EAE4D8',
    railBorder: '#D5CCB9',
    textPrimary: '#2C2520',
    textSecondary: '#6B5E53',
    border: '#CFC5B4',
    accent: '#C85A32',
    accentHover: '#A94724',
    selectedBg: '#FBE9E0',
    selectedText: '#9E3B18',
    tabBg: '#ECE6DA',
    glBgHex: 0xede8df,
  },
  nordic_slate: {
    key: 'nordic_slate',
    name: 'Nordic Slate',
    windowBg: '#ECEFF4',
    surfaceBg: '#FFFFFF',
    railBg: '#E2E7EE',
    railBorder: '#CBD2DC',
    textPrimary: '#2E3440',
    textSecondary: '#4C566A',
    border: '#C2CAD6',
    accent: '#2E86AB',
    accentHover: '#236B8A',
    selectedBg: '#E0F2F9',
    selectedText: '#1B5E7A',
    tabBg: '#E5E9F0',
    glBgHex: 0xe0e8f0,
  },
};

let currentTheme = 'light';
const listeners = new Set<(palette: ThemePalette) => void>();

export function availableThemes(): Array<{ key: string; name: string }> {
  return Object.values(THEMES).map((t) => ({ key: t.key, name: t.name }));
}

export function getThemeKey(): string {
  return currentTheme;
}

export function getPalette(): ThemePalette {
  return THEMES[currentTheme] ?? THEMES.light;
}

export function setTheme(key: string): void {
  if (!THEMES[key]) return;
  currentTheme = key;
  const p = THEMES[key];
  if (typeof document !== 'undefined') {
    const root = document.documentElement.style;
    root.setProperty('--window-bg', p.windowBg);
    root.setProperty('--surface-bg', p.surfaceBg);
    root.setProperty('--rail-bg', p.railBg);
    root.setProperty('--rail-border', p.railBorder);
    root.setProperty('--text-primary', p.textPrimary);
    root.setProperty('--text-secondary', p.textSecondary);
    root.setProperty('--border', p.border);
    root.setProperty('--accent', p.accent);
    root.setProperty('--accent-hover', p.accentHover);
    root.setProperty('--selected-bg', p.selectedBg);
    root.setProperty('--selected-text', p.selectedText);
    root.setProperty('--tab-bg', p.tabBg);
  }
  listeners.forEach((cb) => cb(p));
}

export function onThemeChange(cb: (palette: ThemePalette) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}
