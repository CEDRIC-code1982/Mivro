/**
 * @file IAnonymousAuthService.ts
 * @description Abstract port for the anonymous identity used by the shared backend (sharing F5 and
 *              real-time tracking F4).
 *
 *              The Realtime Database rules only let a signed-in client read or write a session,
 *              and tie each member, participant and session owner to the identifier of that
 *              anonymous identity (`uid`). The adapters of the sharing and real-time ports call
 *              {@link IAnonymousAuthService.ensureSignedIn} before every database read, write or
 *              subscription.
 *
 *              Sign-in is LAZY: never at app startup, only before the first database access of
 *              the sharing or tracking flow.
 *
 *              ⚠️ GDPR: the `uid` is a pseudonymous identifier; it is never logged in clear.
 *
 *              Implementations: FirebaseAnonymousAuthService (services/infra/auth/).
 *
 * @module services/domain/auth/IAnonymousAuthService
 */

// [ADDED] Anonymous Auth — IAnonymousAuthService port + typed error

/**
 * Abstract port for the anonymous identity service.
 *
 * @example
 *   const uid = await anonymousAuthService.ensureSignedIn();
 *   await writeMember({ ...member, uid });
 */
export interface IAnonymousAuthService {
  /**
   * Returns the identifier of the current anonymous identity, signing in first if there is none.
   *
   * - Reuses the identity already signed in (no new account is created while one exists).
   * - Concurrent calls share a single sign-in in flight.
   * - After a failure, the next call tries again (the failed attempt is not cached), so the
   *   screens' "Retry" works.
   *
   * @returns The `uid` of the anonymous identity (non-empty)
   * @throws {AnonymousAuthError} Code `auth_unavailable` if the identity cannot be obtained
   */
  ensureSignedIn(): Promise<string>;
}

/**
 * Typed error codes for the anonymous identity service.
 *
 * - `auth_unavailable`: the anonymous sign-in failed (network, provider disabled, Firebase not
 *   configured, unexpected answer…)
 */
export type AnonymousAuthErrorCode = 'auth_unavailable';

/**
 * Typed business error for the anonymous identity service.
 *
 * @param message - Human-readable message (not displayed as is)
 * @param code - Typed error code (mapped by the sharing and real-time adapters to their own
 *               `auth_unavailable` code, then to an i18n message)
 * @param cause - Optional original error
 */
export class AnonymousAuthError extends Error {
  constructor(
    message: string,
    public readonly code: AnonymousAuthErrorCode,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'AnonymousAuthError';
  }
}
