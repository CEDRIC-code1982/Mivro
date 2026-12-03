/**
 * @file useSharedSessionSync.ts
 * @description Orchestration hook for the LIVE synchronization of a shared
 *              session (F5). Wires the real-time RTDB subscription to the UI.
 *
 *              While the local session is in "shared" mode
 *              (`useSharedSessionStore.isShared`), subscribes to
 *              `ISessionShareService.subscribeToSharedSession(sessionId)` through the
 *              DI container and, on every remote update:
 *              - mirrors meta + roster into `useSharedSessionStore.syncFromRemote`
 *              - rebuilds the local session (participants + midpoint recomputed
 *                live) through `useSessionStore.loadSharedSession`
 *              - if the node disappears (null → deleted by the owner/TTL), purges the
 *                shared state (GDPR). [MODIFIED] On a member's device, the local copy of
 *                the session is purged too and the screen is told through
 *                `onEndedRemotely`; on the owner's device, only the shared state is
 *                purged (the owner ended the session itself). [FIXED] While the owner is
 *                ending the session (`useSharedSessionStore.isEnding`), the null event is
 *                ignored: it may be RTDB's local, latency-compensated event of a deletion
 *                the server can still refuse.
 *
 *              **Unsubscribes** on unmount AND on any sessionId change
 *              (effect cleanup) → no subscription leak.
 *
 *              [ADDED] A subscription that fails (anonymous sign-in refused, listener
 *              cancelled by the server, subscription that cannot be set up) is
 *              exposed as `subscriptionErrorCode`; the shared session stays shown in
 *              its last state (nothing is purged). No new attempt is made
 *              automatically: `retry()` subscribes again.
 *
 *              Presentation goes through the port via the container: it NEVER
 *              imports firebase (dependency rule).
 *
 *              ⚠️ Zustand v5: select STABLE references (booleans, string, actions)
 *              — never a derived value recreated on every render — to avoid render
 *              loops (useSyncExternalStore + Object.is).
 *
 * @module features/Sharing/hooks/useSharedSessionSync
 */

// [ADDED] F5 — Orchestration hook for the live sync of a shared session
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SessionShareError,
  type SessionShareErrorCode,
  type SessionShareUnsubscribe,
  type SharedSessionUpdateHandler,
} from '@services/domain/sharing/ISessionShareService';
import { getContainer } from '@services/serviceContainer';
import { useSessionStore } from '@state/useSessionStore';
import { useSharedSessionStore } from '@state/useSharedSessionStore';

/**
 * Generates an HH:mm:ss timestamp for logging (LOG-001).
 *
 * @returns Formatted timestamp
 */
const timestamp = (): string => new Date().toISOString().slice(11, 19);

/**
 * Options of useSharedSessionSync.
 */
export interface UseSharedSessionSyncOptions {
  /**
   * Called on a member's device (not the owner's) once the shared session has been removed
   * remotely (ended by its owner, or purged at expiry), after the shared state and the local copy
   * of the session have been purged. Not called on the owner's device.
   */
  onEndedRemotely?: () => void;
}

/**
 * [ADDED] Result of useSharedSessionSync.
 */
export interface UseSharedSessionSyncResult {
  /**
   * Error code of the failed subscription (namespace share.errors.*), or null while the
   * subscription works, is being set up, or when the session is not shared. Back to null on every
   * new subscription (retry, new share, other session).
   */
  subscriptionErrorCode: SessionShareErrorCode | null;
  /**
   * Subscribes again to the shared session (after a failure). No-op while the session is not
   * shared.
   */
  retry: () => void;
}

/**
 * Maps a subscription failure to a sharing error code (namespace share.errors.*).
 *
 * @param error - Error raised by the subscription
 * @returns Typed sharing error code
 */
const toErrorCode = (error: unknown): SessionShareErrorCode =>
  error instanceof SessionShareError ? error.code : 'unknown';

/**
 * Subscribes to the shared session while shared mode is active and propagates
 * every remote update into the stores (live).
 *
 * Call once from the map screen (MapScreen). The hook is inert while the
 * session is not shared.
 *
 * [MODIFIED] "Fin de session côté invité": when the remote node disappears on a member's device,
 * the local copy of the session (with the other members' start addresses) used to stay on the
 * device, with nothing telling the guest. It is now purged (`resetSession`), and
 * `onEndedRemotely` lets the screen stop the tracking and inform the guest.
 *
 * [MODIFIED] "Abonnement dont la connexion anonyme échoue": a failed subscription used to leave
 * the screen waiting for updates that would never come. Its code is now returned
 * (`subscriptionErrorCode`) with a `retry()` that subscribes again; the shared session stays
 * shown in its last state.
 *
 * The error code lives in the hook's local state, not in `useSharedSessionStore`: MapScreen is its
 * only reader, and it belongs to ONE subscription. The effect's cleanup clears it, and the cleanup
 * runs before every new subscription (retry, other session, shared again under the same id after
 * a purge) and when shared mode ends, so a code never outlives its subscription. This is unlike
 * `endErrorCode`, which must survive the shared state it was raised for being re-read.
 *
 * @param options - Optional callbacks (see {@link UseSharedSessionSyncOptions})
 * @returns Subscription error code + retry action (see {@link UseSharedSessionSyncResult})
 */
export const useSharedSessionSync = (
  options?: UseSharedSessionSyncOptions,
): UseSharedSessionSyncResult => {
  // STABLE references only (Zustand v5) — no derived value.
  const isShared = useSharedSessionStore((s) => s.isShared);
  const sessionId = useSharedSessionStore((s) => s.sessionId);
  const syncFromRemote = useSharedSessionStore((s) => s.syncFromRemote);
  const clearShared = useSharedSessionStore((s) => s.clearShared);
  const loadSharedSession = useSessionStore((s) => s.loadSharedSession);
  const resetSession = useSessionStore((s) => s.resetSession); // [ADDED]

  // [ADDED] Failure of the current subscription, and the attempt counter that `retry()` bumps:
  // a dependency of the subscription effect, so bumping it re-subscribes.
  const [subscriptionErrorCode, setSubscriptionErrorCode] = useState<SessionShareErrorCode | null>(
    null,
  );
  const [attempt, setAttempt] = useState(0);

  const retry = useCallback((): void => {
    console.log(`[INFO][useSharedSessionSync][retry][?][${timestamp()}] Retrying subscription`);
    setAttempt((current) => current + 1);
  }, []);

  // [ADDED] Latest callback kept in a ref: a new callback on every render must not re-subscribe.
  const onEndedRemotelyRef = useRef(options?.onEndedRemotely);
  useEffect(() => {
    onEndedRemotelyRef.current = options?.onEndedRemotely;
  }, [options?.onEndedRemotely]);

  useEffect(() => {
    // Inert while not in shared mode with an id.
    if (!isShared || sessionId === null) {
      return undefined;
    }

    const { sessionShareService } = getContainer();
    // [FIXED] Role captured when the effect subscribes, NOT when the removal arrives:
    // `useCreateSessionFlow.reset` calls `clearShared()` (isOwner → false) BEFORE RNFirebase
    // delivers the null event, so a late read would treat the owner as a member (stop() + alert
    // on its own device). `setShared` sets `isOwner` together with `sessionId`, which is already
    // a dependency of this effect, so a role change always comes with a re-subscription.
    const { isOwner } = useSharedSessionStore.getState();

    // [ADDED] Set to false by the cleanup: a failure of this subscription reported afterwards
    // (the adapter does not, this is a safety net) must not show on the next one.
    let active = true;

    /**
     * Records the failure of this subscription. Nothing is purged: the shared session stays shown
     * in its last state until `retry()`.
     *
     * @param error - Subscription failure
     */
    const handleFailure = (error: unknown): void => {
      if (!active) {
        return;
      }
      const code = toErrorCode(error);
      setSubscriptionErrorCode(code);
      console.error(
        `[ERROR][useSharedSessionSync][subscribe][?][${timestamp()}] ` +
          `Shared session subscription failed | code: ${code}`,
      );
    };

    const handleUpdate: SharedSessionUpdateHandler = (shared) => {
      if (shared === null) {
        // [FIXED] Owner ending the session (`useSessionShare.endSession`, deletion in progress):
        // with RTDB latency compensation, `remove()` fires this null event LOCALLY, before the
        // server answers. Purging here would unsubscribe this listener and hide "End session"; if
        // the server then refused, the shared store would stay empty. The event is ignored: on
        // success `endSession` purges everything itself, on refusal the SDK sends the restored
        // data back to this still-subscribed listener. The flag is read WHEN the event arrives
        // (getState), not when the effect subscribed, since it is set after the subscription.
        if (isOwner && useSharedSessionStore.getState().isEnding) {
          console.log(
            `[INFO][useSharedSessionSync][onUpdate][?][${timestamp()}] ` +
              'Null event while the owner is ending the session — ignored',
          );
          return;
        }
        // The node disappeared (deleted by the owner / TTL purge) → GDPR.
        console.log(
          `[INFO][useSharedSessionSync][onUpdate][?][${timestamp()}] ` +
            `Shared session removed remotely — clearing shared state | owner: ${String(isOwner)}`,
        );
        clearShared();
        if (isOwner) {
          // The owner ended the session itself (`useCreateSessionFlow.reset`, or a null event
          // delivered after `endSession` succeeded), or the node was purged at expiry: the
          // owner's own flow empties its session. Nothing else to do, and nothing to tell.
          return;
        }
        // [ADDED] Member: the local copy holds the other members' start addresses → purge it,
        // then let the screen react (stop tracking, inform the guest).
        resetSession();
        onEndedRemotelyRef.current?.();
        return;
      }
      // Mirror meta + roster (shared store) then rebuild the local session
      // (participants + midpoint recomputed live).
      syncFromRemote(shared.meta, shared.members);
      loadSharedSession(shared);
    };

    // [ADDED] ERR-001: a subscription that cannot be set up at all (e.g. `not_configured`) used
    // to throw out of the effect; it is now shown like a later failure, with the same retry.
    let unsubscribe: SessionShareUnsubscribe | null = null;
    try {
      unsubscribe = sessionShareService.subscribeToSharedSession(
        sessionId,
        handleUpdate,
        handleFailure,
      );
      console.log(
        `[INFO][useSharedSessionSync][subscribe][?][${timestamp()}] Subscribed to shared session`,
      );
    } catch (error: unknown) {
      handleFailure(error);
    }

    // Unsubscribe on unmount AND on any sessionId change (and on retry). [ADDED] The failure of
    // this subscription is cleared with it: the next subscription starts without an error.
    return () => {
      active = false;
      unsubscribe?.();
      setSubscriptionErrorCode(null);
      console.log(
        `[INFO][useSharedSessionSync][cleanup][?][${timestamp()}] Unsubscribed from shared session`,
      );
    };
  }, [isShared, sessionId, attempt, syncFromRemote, clearShared, loadSharedSession, resetSession]);

  return { subscriptionErrorCode, retry };
};
