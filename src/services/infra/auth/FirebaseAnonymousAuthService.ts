/**
 * @file FirebaseAnonymousAuthService.ts
 * @description IAnonymousAuthService implementation based on Firebase Authentication
 *              (@react-native-firebase/auth, modular API v25), "Anonymous" provider.
 *
 *              Responsibilities:
 *              - reuses `auth.currentUser` when an identity already exists (RNFirebase restores
 *                it natively across app launches), otherwise calls `signInAnonymously`;
 *              - a single sign-in in flight: concurrent calls share the same promise, released
 *                once settled (after a failure, the next call tries again → "Retry");
 *              - validates the returned `uid` (TS-004) and maps every failure to a typed
 *                `AnonymousAuthError` (`auth_unavailable`), reported to the crash reporter
 *                (ERR-001), LOG-001 logs.
 *
 *              Never called at app startup: only the sharing and real-time adapters call it,
 *              right before their first database access (lazy sign-in).
 *
 *              ⚠️ GDPR: the `uid` is NEVER logged nor reported, not even partially.
 *
 *              ⚠️ PREREQUISITE (Cédric, see RUNBOOK): "Anonymous" provider enabled in the Firebase
 *              console. Without it, `signInAnonymously` rejects (`auth/operation-not-allowed`)
 *              and the screens show `auth_unavailable`.
 *
 *              firebase = adapter ONLY: services/domain, features and components NEVER import
 *              `@react-native-firebase` (dependency rule, checked by npm run check:arch).
 *
 * @module services/infra/auth/FirebaseAnonymousAuthService
 */

// [ADDED] Anonymous Auth — FirebaseAnonymousAuthService adapter (modular API)
import { getApp } from '@react-native-firebase/app';
import { getAuth, signInAnonymously } from '@react-native-firebase/auth';
import { z } from 'zod';
import {
  AnonymousAuthError,
  type IAnonymousAuthService,
} from '@services/domain/auth/IAnonymousAuthService';
import type { ICrashReporter } from '@services/domain/crash/ICrashReporter';

/** Shape expected for the identifier returned by Firebase (external data, TS-004) */
const UidSchema = z.string().min(1);

/**
 * Firebase implementation of the IAnonymousAuthService port.
 *
 * @param crashReporter - Optional crash reporter (Sentry)
 *
 * @example
 *   const authService = new FirebaseAnonymousAuthService(crashReporter);
 *   const uid = await authService.ensureSignedIn();
 */
export class FirebaseAnonymousAuthService implements IAnonymousAuthService {
  /** Sign-in in flight, shared by concurrent calls; null once settled */
  private pending: Promise<string> | null = null;

  constructor(private readonly crashReporter?: ICrashReporter) {}

  /**
   * Returns the current anonymous `uid`, signing in first if there is none.
   *
   * @returns The `uid` of the anonymous identity
   * @throws {AnonymousAuthError} Code `auth_unavailable` if the identity cannot be obtained
   */
  ensureSignedIn(): Promise<string> {
    if (this.pending !== null) {
      return this.pending;
    }

    const attempt = this.resolveUid();
    this.pending = attempt;
    // Released once settled, success or failure, and only if it is still the current attempt.
    // Released here rather than in a `finally` of resolveUid: a synchronous throw before its
    // first await would run that `finally` BEFORE `this.pending` is assigned, leaving a rejected
    // promise cached forever (and "Retry" stuck on it).
    const release = (): void => {
      if (this.pending === attempt) {
        this.pending = null;
      }
    };
    attempt.then(release, release);
    return attempt;
  }

  /**
   * Reuses the signed-in identity or signs in anonymously, then validates the `uid`.
   *
   * @returns The validated `uid`
   * @throws {AnonymousAuthError} Code `auth_unavailable` on any failure
   */
  private async resolveUid(): Promise<string> {
    try {
      const auth = getAuth(getApp());
      const current = auth.currentUser;
      if (current !== null) {
        return this.validateUid(current.uid);
      }

      const credential = await signInAnonymously(auth);
      const uid = this.validateUid(credential.user.uid);

      // ⚠️ GDPR: the uid itself is never logged.
      console.log(
        `[INFO][FirebaseAnonymousAuthService][ensureSignedIn][?][${this.timestamp()}] ` +
          'Signed in anonymously',
      );
      return uid;
    } catch (error: unknown) {
      const mapped =
        error instanceof AnonymousAuthError
          ? error
          : new AnonymousAuthError('Anonymous sign-in failed', 'auth_unavailable', error);

      console.error(
        `[ERROR][FirebaseAnonymousAuthService][ensureSignedIn][?][${this.timestamp()}] ` +
          `Anonymous sign-in failed | code: ${mapped.code} | cause: ${this.causeName(error)}`,
      );
      this.crashReporter?.captureException(mapped, {
        tags: { feature: 'auth' },
        extra: { code: mapped.code },
      });
      throw mapped;
    }
  }

  /**
   * Validates the identifier returned by Firebase (TS-004).
   *
   * @param raw - Identifier as returned by the SDK
   * @returns The non-empty `uid`
   * @throws {AnonymousAuthError} Code `auth_unavailable` if it is missing or empty
   */
  private validateUid(raw: unknown): string {
    const parsed = UidSchema.safeParse(raw);
    if (!parsed.success) {
      throw new AnonymousAuthError(
        'Invalid anonymous identity returned by Firebase',
        'auth_unavailable',
        parsed.error,
      );
    }
    return parsed.data;
  }

  /**
   * Returns a loggable name for the original error, without its message (a Firebase message may
   * quote identifiers).
   *
   * @param error - Original error
   * @returns The Firebase error code (e.g. `auth/network-request-failed`), the error name, or
   *          `unknown`
   */
  private causeName(error: unknown): string {
    if (error instanceof AnonymousAuthError) {
      return error.name;
    }
    if (error !== null && typeof error === 'object' && 'code' in error) {
      const { code } = error;
      if (typeof code === 'string') {
        return code;
      }
    }
    return error instanceof Error ? error.name : 'unknown';
  }

  /**
   * Generates an HH:mm:ss timestamp for logging (LOG-001).
   *
   * @returns Formatted timestamp
   */
  private timestamp(): string {
    return new Date().toISOString().slice(11, 19);
  }
}
