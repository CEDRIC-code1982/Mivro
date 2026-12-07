/**
 * @file FirebaseAnonymousAuthService.test.ts
 * @description Unit tests for the FirebaseAnonymousAuthService adapter (Anonymous Auth, modular
 *              API v25).
 *
 *              The `@react-native-firebase/auth` module ships untransformed ESM and needs a native
 *              module: it is mocked locally (no global mock in jest.setup.js). The
 *              `@react-native-firebase/app` module comes from the global mock of jest.setup.js.
 *
 *              Covers: sign-in success, reuse of `currentUser` without a new sign-in, a single
 *              sign-in in flight for concurrent calls, release of the in-flight promise once
 *              settled (failure then retry), invalid uid (Zod) → `auth_unavailable`, a single
 *              crash report per failure, no uid in the logs (GDPR).
 *
 * @module services/infra/auth/FirebaseAnonymousAuthService.test
 */

// [ADDED] Anonymous Auth — FirebaseAnonymousAuthService unit tests
import { getApp } from '@react-native-firebase/app';
import { getAuth, signInAnonymously } from '@react-native-firebase/auth';
import { mock } from 'jest-mock-extended';
import { AnonymousAuthError } from '@services/domain/auth/IAnonymousAuthService';
import type { ICrashReporter } from '@services/domain/crash/ICrashReporter';
import { FirebaseAnonymousAuthService } from '@services/infra/auth/FirebaseAnonymousAuthService';

jest.mock('@react-native-firebase/auth', () => ({
  __esModule: true,
  getAuth: jest.fn(),
  signInAnonymously: jest.fn(),
}));

const mockGetApp = getApp as jest.Mock;
const mockGetAuth = getAuth as jest.Mock;
const mockSignInAnonymously = signInAnonymously as jest.Mock;

/** Pseudonymous identifier that must never appear in a log line */
const UID = 'anon-uid-7f3c9e21';
const EXISTING_UID = 'anon-uid-restored-42';

/** Fake auth instance: `currentUser` is mutable per test */
interface FakeAuth {
  currentUser: { uid: unknown } | null;
}

/**
 * Builds a promise whose resolution is driven by the test.
 *
 * @returns The promise and its resolve / reject functions
 */
const deferred = <T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

/**
 * Joins every argument of every call of the console spies into one string.
 *
 * @param spies - Console spies
 * @returns Everything that was logged
 */
const loggedText = (...spies: jest.SpyInstance[]): string =>
  spies
    .flatMap((spy) => spy.mock.calls)
    .map((call: unknown[]) => call.map(String).join(' '))
    .join('\n');

describe('FirebaseAnonymousAuthService', () => {
  const crashReporter = mock<ICrashReporter>();
  const appHandle = { name: '[DEFAULT]' };
  let auth: FakeAuth;
  let service: FirebaseAnonymousAuthService;
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    logSpy = jest.spyOn(console, 'log').mockImplementation();
    warnSpy = jest.spyOn(console, 'warn').mockImplementation();
    errorSpy = jest.spyOn(console, 'error').mockImplementation();

    auth = { currentUser: null };
    mockGetApp.mockReturnValue(appHandle);
    mockGetAuth.mockImplementation(() => auth);
    mockSignInAnonymously.mockResolvedValue({ user: { uid: UID } });

    service = new FirebaseAnonymousAuthService(crashReporter);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ─── Nominal case ─────────────────────────────────────────
  describe('sign-in', () => {
    it('signs in anonymously on the default app and returns the uid', async () => {
      await expect(service.ensureSignedIn()).resolves.toBe(UID);

      expect(mockGetAuth).toHaveBeenCalledWith(appHandle);
      expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
      expect(mockSignInAnonymously).toHaveBeenCalledWith(auth);
      expect(crashReporter.captureException).not.toHaveBeenCalled();
    });

    it('reuses the signed-in user without signing in again', async () => {
      auth.currentUser = { uid: EXISTING_UID };

      await expect(service.ensureSignedIn()).resolves.toBe(EXISTING_UID);

      expect(mockSignInAnonymously).not.toHaveBeenCalled();
    });

    it('shares a single sign-in between concurrent calls', async () => {
      const signIn = deferred<{ user: { uid: string } }>();
      mockSignInAnonymously.mockReturnValue(signIn.promise);

      const first = service.ensureSignedIn();
      const second = service.ensureSignedIn();
      signIn.resolve({ user: { uid: UID } });

      await expect(Promise.all([first, second])).resolves.toEqual([UID, UID]);
      expect(first).toBe(second);
      expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
      expect(mockGetAuth).toHaveBeenCalledTimes(1);
    });

    it('releases the in-flight promise once it has resolved', async () => {
      await service.ensureSignedIn();
      // RNFirebase now exposes the signed-in user: the next call reuses it.
      auth.currentUser = { uid: UID };

      await expect(service.ensureSignedIn()).resolves.toBe(UID);
      expect(mockGetAuth).toHaveBeenCalledTimes(2);
      expect(mockSignInAnonymously).toHaveBeenCalledTimes(1);
    });
  });

  // ─── Failures ─────────────────────────────────────────────
  describe('failures', () => {
    it('maps a sign-in rejection to AnonymousAuthError auth_unavailable, with its cause', async () => {
      const cause = Object.assign(new Error('network error'), {
        code: 'auth/network-request-failed',
      });
      mockSignInAnonymously.mockRejectedValue(cause);

      const error: unknown = await service.ensureSignedIn().catch((e: unknown) => e);

      expect(error).toBeInstanceOf(AnonymousAuthError);
      expect(error).toMatchObject({ code: 'auth_unavailable', cause });
    });

    it('tries again on the next call after a failure (no cached rejection)', async () => {
      mockSignInAnonymously.mockRejectedValueOnce(new Error('auth/operation-not-allowed'));

      await expect(service.ensureSignedIn()).rejects.toMatchObject({ code: 'auth_unavailable' });
      await expect(service.ensureSignedIn()).resolves.toBe(UID);

      expect(mockSignInAnonymously).toHaveBeenCalledTimes(2);
    });

    it('shares a failing sign-in between concurrent calls, then tries again', async () => {
      const signIn = deferred<{ user: { uid: string } }>();
      mockSignInAnonymously.mockReturnValueOnce(signIn.promise);

      const first = service.ensureSignedIn();
      const second = service.ensureSignedIn();
      signIn.reject(new Error('network error'));

      await expect(first).rejects.toMatchObject({ code: 'auth_unavailable' });
      await expect(second).rejects.toMatchObject({ code: 'auth_unavailable' });
      expect(crashReporter.captureException).toHaveBeenCalledTimes(1);

      await expect(service.ensureSignedIn()).resolves.toBe(UID);
      expect(mockSignInAnonymously).toHaveBeenCalledTimes(2);
    });

    it('maps a synchronous getAuth failure and tries again on the next call', async () => {
      mockGetAuth.mockImplementationOnce(() => {
        throw new Error('No Firebase App "[DEFAULT]" has been created');
      });

      await expect(service.ensureSignedIn()).rejects.toMatchObject({ code: 'auth_unavailable' });
      await expect(service.ensureSignedIn()).resolves.toBe(UID);
    });

    it.each<[string, unknown]>([
      ['an empty string', ''],
      ['undefined', undefined],
      ['a number', 42],
    ])('rejects with auth_unavailable when the signed-in uid is %s', async (_label, uid) => {
      mockSignInAnonymously.mockResolvedValue({ user: { uid } });

      await expect(service.ensureSignedIn()).rejects.toMatchObject({
        name: 'AnonymousAuthError',
        code: 'auth_unavailable',
      });
    });

    it('rejects with auth_unavailable when the restored user has an empty uid', async () => {
      auth.currentUser = { uid: '' };

      await expect(service.ensureSignedIn()).rejects.toMatchObject({ code: 'auth_unavailable' });
      expect(mockSignInAnonymously).not.toHaveBeenCalled();
    });

    it('reports each failure once to the crash reporter, tagged auth', async () => {
      mockSignInAnonymously.mockRejectedValue(new Error('network error'));

      await expect(service.ensureSignedIn()).rejects.toBeInstanceOf(AnonymousAuthError);

      expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'AnonymousAuthError', code: 'auth_unavailable' }),
        { tags: { feature: 'auth' }, extra: { code: 'auth_unavailable' } },
      );
    });

    it('reports an invalid uid once, not twice', async () => {
      mockSignInAnonymously.mockResolvedValue({ user: { uid: '' } });

      await expect(service.ensureSignedIn()).rejects.toBeInstanceOf(AnonymousAuthError);

      expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
    });

    it('rejects with the typed error without a crash reporter', async () => {
      mockSignInAnonymously.mockRejectedValue(new Error('network error'));
      const bare = new FirebaseAnonymousAuthService();

      await expect(bare.ensureSignedIn()).rejects.toMatchObject({ code: 'auth_unavailable' });
    });
  });

  // ─── Logs (GDPR, LOG-001) ─────────────────────────────────
  describe('logs', () => {
    it('logs the sign-in without the uid', async () => {
      await service.ensureSignedIn();

      const logged = loggedText(logSpy, warnSpy, errorSpy);
      expect(logged).toContain('Signed in anonymously');
      expect(logged).not.toContain(UID);
    });

    it('logs the Firebase error code of a failure, never its message', async () => {
      // A Firebase message may quote identifiers: only the code is logged.
      mockSignInAnonymously.mockRejectedValue(
        Object.assign(new Error(`sign-in failed for ${UID}`), {
          code: 'auth/network-request-failed',
        }),
      );

      await expect(service.ensureSignedIn()).rejects.toBeInstanceOf(AnonymousAuthError);

      const logged = loggedText(logSpy, warnSpy, errorSpy);
      expect(logged).toContain('auth/network-request-failed');
      expect(logged).not.toContain(UID);
    });

    it.each<[string, unknown, string]>([
      ['an Error without code', new TypeError('boom'), 'TypeError'],
      ['a non-Error value', 'boom', 'unknown'],
      ['an error whose code is not a string', Object.assign(new Error('x'), { code: 7 }), 'Error'],
    ])('logs a cause name for %s', async (_label, cause, expected) => {
      mockSignInAnonymously.mockRejectedValue(cause);

      await expect(service.ensureSignedIn()).rejects.toBeInstanceOf(AnonymousAuthError);

      expect(loggedText(errorSpy)).toContain(`cause: ${expected}`);
    });

    it('logs the typed error name when the uid is invalid', async () => {
      mockSignInAnonymously.mockResolvedValue({ user: { uid: '' } });

      await expect(service.ensureSignedIn()).rejects.toBeInstanceOf(AnonymousAuthError);

      expect(loggedText(errorSpy)).toContain('cause: AnonymousAuthError');
    });

    it('never logs nor reports the restored uid', async () => {
      auth.currentUser = { uid: EXISTING_UID };

      await service.ensureSignedIn();

      expect(loggedText(logSpy, warnSpy, errorSpy)).not.toContain(EXISTING_UID);
      expect(crashReporter.captureException).not.toHaveBeenCalled();
    });
  });
});
