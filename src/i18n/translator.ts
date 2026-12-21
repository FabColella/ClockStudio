import en from './en.json';
import it from './it.json';

type LocaleDict = Record<string, any>;

const LOCALES: Record<string, LocaleDict> = {
  en,
  it,
};

let currentLang = 'en';
const listeners = new Set<(lang: string) => void>();

export function availableLanguages(): Array<{ code: string; name: string }> {
  return Object.entries(LOCALES).map(([code, data]) => ({
    code,
    name: String(data?._meta?.name ?? code.toUpperCase()),
  }));
}

export function getLanguage(): string {
  return currentLang;
}

export function setLanguage(code: string): void {
  const norm = code.toLowerCase();
  if (LOCALES[norm] && norm !== currentLang) {
    currentLang = norm;
    listeners.forEach((cb) => cb(currentLang));
  }
}

export function onLanguageChange(cb: (lang: string) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function lookup(dict: LocaleDict, key: string): string | undefined {
  let cur: any = dict;
  for (const part of key.split('.')) {
    if (!cur || typeof cur !== 'object' || !(part in cur)) return undefined;
    cur = cur[part];
  }
  return typeof cur === 'string' ? cur : undefined;
}

export function tr(key: string, vars?: Record<string, string | number>): string {
  let val = lookup(LOCALES[currentLang] ?? {}, key);
  if (val === undefined && currentLang !== 'en') {
    val = lookup(LOCALES.en, key);
  }
  if (val === undefined) return key;
  if (!vars) return val;
  return val.replace(/\{(\w+)(?::[^}]+)?\}/g, (_m, k) =>
    vars[k] !== undefined ? String(vars[k]) : `{${k}}`
  );
}
