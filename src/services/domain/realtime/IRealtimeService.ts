/**
 * @file IRealtimeService.ts
 * @description Abstract port for multi-participant real-time location.
 *
 *              Allows swapping the real-time backend (Firebase Realtime Database, Supabase
 *              Realtime, in-house WebSocket…) without touching business logic nor presentation.
 *
 *              ⚠️ GDPR: positions are ephemeral, removed at the end of the session, never
 *              persisted locally, and exact coordinates are never logged.
 *
 *              Implementations: FirebaseRealtimeService (infrastructure/).
 *
 * @module services/domain/realtime/IRealtimeService
 */

// [ADDED] F4 — IRealtimeService port + typed error
import type { RealtimeLocationUpdate, RealtimeParticipant } from '@entities/RealtimeParticipant';

/**
 * Callback invoked on every change of a session's participants.
 *
 * Receives the **validated** (Zod) list of currently known live participants.
 *
 * @param participants - Validated live participants
 */
export type RealtimeUpdateHandler = (participants: readonly RealtimeParticipant[]) => void;

/**
 * [ADDED] Callback invoked when a subscription to a session's participants fails after it was set
 * up: the anonymous identity could not be obtained, or the server cancelled the listener (for
 * example `permission_denied`). Called at most once per subscription, never after unsubscribing.
 * No new attempt is made automatically: the caller re-subscribes to try again.
 *
 * @param error - Typed real-time error (`auth_unavailable`, `permission_denied`, `network`…)
 */
export type RealtimeErrorHandler = (error: RealtimeError) => void;

/**
 * Unsubscribe function returned by {@link IRealtimeService.subscribeToSession}.
 */
export type Unsubscribe = () => void;

/**
 * Abstract port for the real-time location service.
 *
 * @example
 *   const unsub = realtimeService.subscribeToSession(
 *     sessionId,
 *     (participants) => setParticipants(participants),
 *     (error) => showRetry(error.code),
 *   );
 *   await realtimeService.publishLocation(sessionId, participantId, location);
 *   // …later
 *   await realtimeService.leaveSession(sessionId, participantId);
 *   unsub();
 */
export interface IRealtimeService {
  /**
   * Subscribes to the live positions of a session's participants.
   *
   * The handler is called with the current state then on every change. Data is validated via
   * Zod before being passed (TS-004); invalid entries are skipped (and reported).
   *
   * [MODIFIED] A failure that happens after this method has returned (anonymous sign-in refused,
   * listener cancelled by the server) is reported to the crash reporter and passed to `onError`,
   * once per subscription and never after the returned function has been called. No new attempt
   * is made automatically: once `onError` has fired, no update will follow, and the caller
   * re-subscribes to try again.
   *
   * @param sessionId - Session identifier
   * @param onUpdate - Handler called on each change
   * @param onError - [ADDED] Optional handler called once if the subscription fails afterwards
   * @returns Unsubscribe function
   * @throws {RealtimeError} If the subscription cannot be established (synchronously, e.g.
   *         `not_configured`)
   */
  subscribeToSession(
    sessionId: string,
    onUpdate: RealtimeUpdateHandler,
    onError?: RealtimeErrorHandler,
  ): Unsubscribe;

  /**
   * Publishes the participant's current position in the session.
   *
   * Sets `isOnline=true`, `updatedAt=serverTimestamp()`, and arms `onDisconnect` to set
   * `isOnline=false` on connection loss.
   *
   * @param sessionId - Session identifier
   * @param participantId - Participant identifier
   * @param location - Location to publish
   * @throws {RealtimeError} If the publish fails
   */
  publishLocation(
    sessionId: string,
    participantId: string,
    location: RealtimeLocationUpdate,
  ): Promise<void>;

  /**
   * Leaves the session: removes the participant's node (GDPR).
   *
   * Idempotent: does not throw if the node no longer exists.
   *
   * @param sessionId - Session identifier
   * @param participantId - Participant identifier
   * @throws {RealtimeError} If removal fails persistently
   */
  leaveSession(sessionId: string, participantId: string): Promise<void>;
}

/**
 * Typed error codes for the real-time service.
 *
 * - `not_configured`: Firebase not configured (missing native files)
 * - `network`: Network or connection error
 * - `permission_denied`: Firebase security rules deny access
 * - `invalid_data`: Read data invalid (Zod failure)
 * - `auth_unavailable`: [ADDED] The anonymous identity required by the security rules could not
 *   be obtained (see IAnonymousAuthService)
 * - `unknown`: Unexpected error
 */
export type RealtimeErrorCode =
  | 'not_configured'
  | 'network'
  | 'permission_denied'
  | 'invalid_data'
  | 'auth_unavailable' // [ADDED] Anonymous Auth
  | 'unknown';

/**
 * Typed business error for the real-time service.
 *
 * @param message - Human-readable message (not displayed as is)
 * @param code - Typed error code (mapped to an i18n message)
 * @param cause - Optional original error
 */
export class RealtimeError extends Error {
  constructor(
    message: string,
    public readonly code: RealtimeErrorCode,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'RealtimeError';
  }
}
