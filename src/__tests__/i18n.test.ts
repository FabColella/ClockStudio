import { describe, expect, it } from 'vitest';
import { availableLanguages, getLanguage, setLanguage, tr } from '../i18n/translator';

describe('i18n translator', () => {
  it('defaults to English and switches to Italian', () => {
    expect(getLanguage()).toBe('en');
    expect(availableLanguages().map((l) => l.code)).toContain('it');
    expect(tr('nav.settings')).toBe('Settings');

    setLanguage('it');
    expect(tr('nav.settings')).toBe('Impostazioni');

    setLanguage('en');
    expect(tr('nav.settings')).toBe('Settings');
  });
});
