import { describe, expect, it } from 'vitest';
import en from '../i18n/en.json';
import itDict from '../i18n/it.json';
import { availableLanguages, getLanguage, setLanguage, tr } from '../i18n/translator';

const uiSources = import.meta.glob('../ui/**/*.ts', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

function flattenKeys(obj: Record<string, any>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const next = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...flattenKeys(v, next));
    } else {
      keys.push(next);
    }
  }
  return keys;
}

describe('i18n translator & strict EN/IT parity', () => {
  it('defaults to English and switches to Italian', () => {
    expect(getLanguage()).toBe('en');
    expect(availableLanguages().map((l) => l.code)).toContain('it');
    expect(tr('nav.settings')).toBe('Settings');

    setLanguage('it');
    expect(tr('nav.settings')).toBe('Impostazioni');

    setLanguage('en');
    expect(tr('nav.settings')).toBe('Settings');
  });

  it('maintains 100% key parity between en.json and it.json with no empty strings', () => {
    const enKeys = flattenKeys(en).sort();
    const itKeys = flattenKeys(itDict).sort();

    const missingInIt = enKeys.filter((k) => !itKeys.includes(k));
    const missingInEn = itKeys.filter((k) => !enKeys.includes(k));
    expect(missingInIt).toEqual([]);
    expect(missingInEn).toEqual([]);

    for (const k of enKeys) {
      setLanguage('en');
      expect(tr(k).trim().length, `EN key '${k}' should not be empty`).toBeGreaterThan(0);
      setLanguage('it');
      expect(tr(k).trim().length, `IT key '${k}' should not be empty`).toBeGreaterThan(0);
    }
    setLanguage('en');
  });

  it('resolves every static tr(...) and slider/select/check labelKey + tips.* in src/ui/', () => {
    const enSet = new Set(flattenKeys(en));
    const entries = Object.entries(uiSources);
    expect(entries.length).toBeGreaterThanOrEqual(8);

    const missingKeys: string[] = [];
    const missingTips: string[] = [];

    for (const [rel, src] of entries) {
      const trRe = /\btr\(\s*['"]([a-z0-9_]+\.[a-z0-9_.]+)['"]/gi;
      let m: RegExpExecArray | null;
      while ((m = trRe.exec(src)) !== null) {
        if (!enSet.has(m[1])) missingKeys.push(`${rel}: ${m[1]}`);
      }

      const propRe = /\b(?:labelKey|tipKey|hintKey|toggleTipKey)\s*:\s*['"]([a-z0-9_]+\.[a-z0-9_.]+)['"]/gi;
      while ((m = propRe.exec(src)) !== null) {
        if (!enSet.has(m[1])) missingKeys.push(`${rel}: ${m[1]}`);
      }

      const widgetRe = /\b(?:makeSliderSpin|makeSelectRow|makeCheckRow)(?:<[^>]+>)?\(\s*['"]([a-z0-9_]+\.[a-z0-9_.]+)['"]/gi;
      while ((m = widgetRe.exec(src)) !== null) {
        const key = m[1];
        if (!enSet.has(key)) missingKeys.push(`${rel}: ${key}`);
        const tipKey = `tips.${key}`;
        if (!enSet.has(tipKey)) missingTips.push(`${rel}: ${tipKey}`);
      }
    }

    expect(missingKeys).toEqual([]);
    expect(missingTips).toEqual([]);
  });
});
