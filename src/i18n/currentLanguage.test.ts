/**
 * @file currentLanguage.test.ts
 * @description Unit tests for getCurrentLanguage (language of the reverse geocoding, F5).
 *
 *              Covers: the fallback before i18next is initialized, the language resolved after
 *              init, and a language change read at call time (no caching).
 *
 * @module i18n/currentLanguage.test
 */

// [ADDED] F5 — getCurrentLanguage unit tests
import i18n from 'i18next';
import { FALLBACK_LANGUAGE, getCurrentLanguage } from '@/i18n/currentLanguage';

const RESOURCES = {
  fr: { common: { hello: 'Bonjour' } },
  en: { common: { hello: 'Hello' } },
};

describe('getCurrentLanguage', () => {
  it('falls back to French', () => {
    expect(FALLBACK_LANGUAGE).toBe('fr');
  });

  it('returns the fallback language before i18next is initialized', () => {
    expect(i18n.isInitialized).toBeFalsy();

    expect(getCurrentLanguage()).toBe(FALLBACK_LANGUAGE);
  });

  it('returns the resolved language once i18next is initialized, read at call time', async () => {
    await i18n.init({
      lng: 'en',
      fallbackLng: FALLBACK_LANGUAGE,
      ns: ['common'],
      resources: RESOURCES,
    });

    expect(getCurrentLanguage()).toBe('en');

    await i18n.changeLanguage('fr');

    expect(getCurrentLanguage()).toBe('fr');
  });

  it('returns the supported fallback for an unsupported device language', async () => {
    await i18n.changeLanguage('de');

    expect(getCurrentLanguage()).toBe('fr');
  });
});
