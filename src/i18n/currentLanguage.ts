/**
 * @file currentLanguage.ts
 * @description Current app language, for the services that take a language parameter (e.g. the
 *              reverse geocoding of a GPS position).
 *
 *              Kept apart from `src/i18n/index.ts` on purpose: the index initializes i18next on
 *              import (`i18n.use(initReactI18next).init(...)`), which breaks every test that mocks
 *              `react-i18next` without `initReactI18next`. This module only reads the default
 *              i18next instance, the one the index initializes at app start.
 *
 *              Not read through `useTranslation()`: the only form the `locales.keys` sensor accepts
 *              in the code is `const { t } = useTranslation('ns')`, and the language is only needed
 *              at call time, not to re-render.
 *
 * @module i18n/currentLanguage
 */

// [ADDED] Current language read at call time (reverse geocoding)
import i18n from 'i18next';

/** Language used when no other one applies (also the i18next `fallbackLng`) */
export const FALLBACK_LANGUAGE = 'fr';

/**
 * Returns the current app language, read at call time.
 *
 * @returns The resolved language ("fr" or "en"), or `FALLBACK_LANGUAGE` before i18n is ready
 *
 * @example
 *   await getCurrentLocationUseCase.execute({ language: getCurrentLanguage() });
 */
export const getCurrentLanguage = (): string => i18n.resolvedLanguage ?? FALLBACK_LANGUAGE;
