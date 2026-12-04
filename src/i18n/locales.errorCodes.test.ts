/**
 * @file locales.errorCodes.test.ts
 * @description Sensor: every typed error code the screens can display has a message in both
 * catalogues.
 *
 * The screens build these keys at run time (`t(\`share:errors.${code}\`)`,
 * `t(\`share:end.errors.${code}\`)`, `t(\`realtime:errors.${code}\`)`), so neither
 * `locales.keys.test.ts` (static keys only) nor the screen tests (local `t` mock returning the raw
 * key) notice a code added to a port without its message. The `defaultValue` fallback would then
 * hide the defect behind the generic "unknown" message.
 *
 * The code lists below are declared with `satisfies Record<Code, true>`: adding a code to
 * `SessionShareErrorCode` or `RealtimeErrorCode` without adding it here breaks `tsc`, and a code
 * removed from the type breaks it too (excess property).
 *
 * @module i18n/locales.errorCodes.test
 */
import fs from 'fs';
import path from 'path';
import type { RealtimeErrorCode } from '@services/domain/realtime/IRealtimeService';
import type {
  EndSessionErrorCode,
  SessionShareErrorCode,
} from '@services/domain/sharing/ISessionShareService';

const LOCALES_DIR = path.join(__dirname, 'locales');
const LANGUAGES = ['fr', 'en'] as const;

/** Every `SessionShareErrorCode`, shown through `share:errors.<code>` (MapScreen, JoinSessionScreen). */
const SHARE_ERROR_CODES = {
  not_configured: true,
  not_found: true,
  expired: true,
  closed: true,
  full: true,
  network: true,
  permission_denied: true,
  invalid_data: true,
  auth_unavailable: true,
  unknown: true,
} as const satisfies Record<SessionShareErrorCode, true>;

/** Every `RealtimeErrorCode`, shown through `realtime:errors.<code>` (MapScreen). */
const REALTIME_ERROR_CODES = {
  not_configured: true,
  network: true,
  permission_denied: true,
  invalid_data: true,
  auth_unavailable: true,
  unknown: true,
} as const satisfies Record<RealtimeErrorCode, true>;

/**
 * Every `EndSessionErrorCode`, shown through `share:end.errors.<code>` (MapScreen).
 * [MODIFIED] Tied to the type by `tsc`, like the lists above: `useSessionShare.endSession` narrows
 * any code through `toEndSessionErrorCode` before the store (a code outside `EndSessionErrorCode`
 * becomes `unknown`), so the store only ever holds one of these codes. Adding a code to
 * `EndSessionErrorCode` without adding it here breaks `tsc`.
 * The codes themselves come from the only port call, `deleteSharedSession`, whose Firebase
 * adapter throws `network` (offline, timeout) or the result of `mapError`: `auth_unavailable`,
 * `permission_denied`, `network`, `not_configured` or `unknown`. The deletion never reads the
 * session, so `not_found`, `expired`, `closed`, `full` and `invalid_data` cannot reach this
 * message.
 */
const END_ERROR_CODES = {
  not_configured: true,
  network: true,
  permission_denied: true,
  auth_unavailable: true,
  unknown: true,
} as const satisfies Record<EndSessionErrorCode, true>;

type Catalogue = Record<string, unknown>;

function loadCatalogue(language: string, namespace: string): Catalogue {
  const raw: unknown = JSON.parse(
    fs.readFileSync(path.join(LOCALES_DIR, language, `${namespace}.json`), 'utf8'),
  );
  return raw !== null && typeof raw === 'object' && !Array.isArray(raw)
    ? Object.fromEntries(Object.entries(raw))
    : {};
}

/** Resolves a dotted key to its leaf; returns undefined when a segment is missing. */
function lookup(catalogue: Catalogue, key: string): unknown {
  return key.split('.').reduce<unknown>((node, segment) => {
    if (node !== null && typeof node === 'object' && !Array.isArray(node)) {
      return Object.fromEntries(Object.entries(node))[segment];
    }
    return undefined;
  }, catalogue);
}

const cases = (
  namespace: string,
  prefix: string,
  codes: Readonly<Record<string, true>>,
): Array<[string, string, string]> =>
  LANGUAGES.flatMap((language) =>
    Object.keys(codes).map((code): [string, string, string] => [
      language,
      namespace,
      `${prefix}.${code}`,
    ]),
  );

describe('i18n messages of the typed error codes', () => {
  it.each([
    ...cases('share', 'errors', SHARE_ERROR_CODES),
    ...cases('share', 'end.errors', END_ERROR_CODES),
    ...cases('realtime', 'errors', REALTIME_ERROR_CODES),
  ])('%s: %s:%s is a non-empty string', (language, namespace, key) => {
    const value = lookup(loadCatalogue(language, namespace), key);

    expect(typeof value).toBe('string');
    expect(String(value).trim()).not.toBe('');
  });

  // [ADDED] "Abonnement dont la connexion anonyme échoue": MapScreen shows
  // `t('share:sync.error', { reason: t(`share:errors.${code}`) })`, so the message must carry the
  // `{{reason}}` placeholder, or the cause would be dropped silently.
  it.each(LANGUAGES)('%s: share:sync.error is a non-empty string with {{reason}}', (language) => {
    const value = lookup(loadCatalogue(language, 'share'), 'sync.error');

    expect(typeof value).toBe('string');
    expect(String(value).replace('{{reason}}', '').trim()).not.toBe('');
    expect(String(value)).toContain('{{reason}}');
  });
});
