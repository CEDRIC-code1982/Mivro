/**
 * @file useRealtimeTracking.ts
 * @description Real-time orchestration hook (F4).
 *
 *              Wires:
 *              - subscribe(IRealtimeService) → useRealtimeStore (the others' positions)
 *              - geoloc.watchPosition → publish(IRealtimeService) (my position)
 *
 *              MANDATORY battery optimizations (CLAUDE.md):
 *              - throttled publishing: 5s if speed > 5 km/h, 30s when stopped
 *              - publishing disabled when the app goes to the background
 *                (AppState) — MVP, no background tracking
 *
 *              GDPR: publishing happens ONLY if explicit sharing consent has
 *              been given (useRealtimeStore.hasSharingConsent). The
 *              subscription (seeing the others) publishes nothing and stays
 *              allowed. When tracking ends: leaveSession (node removal) +
 *              stopTracking. A local copy of a shared session that has ended
 *              is never tracked: it would recreate the deleted session node.
 *
 *              [ADDED] A subscription that fails (anonymous sign-in refused,
 *              listener cancelled by the server) is shown through
 *              `trackingErrorCode`, after any GPS or publish failure, and
 *              `retrySubscription` subscribes again (no automatic new attempt).
 *
 *              Presentation goes through the port via the DI container: it
 *              NEVER imports firebase (dependency rule).
 *
 * @module features/Sharing/hooks/useRealtimeTracking
 */

// [ADDED] F4 — useRealtimeTracking orchestration hook
import { useCallback, useEffect, useRef, useState } from 'react';
import type { AppStateStatus } from 'react-native';
import { AppState } from 'react-native';
import type { ClearWatch, PositionSample } from '@services/domain/geolocation/IGeolocationService';
import { GeolocationError } from '@services/domain/geolocation/IGeolocationService';
import { RealtimeError } from '@services/domain/realtime/IRealtimeService';
import type { Unsubscribe } from '@services/domain/realtime/IRealtimeService';
import { getContainer } from '@services/serviceContainer';
import { useRealtimeStore } from '@state/useRealtimeStore';
import { useSessionStore } from '@state/useSessionStore';
import { useSharedSessionStore } from '@state/useSharedSessionStore';

/** Speed threshold (km/h) separating moving / stopped */
const MOVING_SPEED_THRESHOLD_KMH = 5;
/** Publishing interval while moving (ms) — battery optimization */
const PUBLISH_INTERVAL_MOVING_MS = 5_000;
/** Publishing interval while stopped (ms) — battery optimization */
const PUBLISH_INTERVAL_STOPPED_MS = 30_000;

/**
 * Generates an HH:mm:ss timestamp for logging (LOG-001).
 *
 * @returns Formatted timestamp
 */
const timestamp = (): string => new Date().toISOString().slice(11, 19);

/**
 * Maps an error to an i18n code (namespace realtime.errors.*).
 *
 * @param error - Error to map
 * @returns i18n error code
 */
const toErrorCode = (error: unknown): string => {
  if (error instanceof RealtimeError) return error.code;
  // [FIXED] "Erreurs du temps réel affichées sur la carte": `permission_denied` is both a
  // GeolocationErrorCode and a RealtimeErrorCode, and realtime.errors.permission_denied describes
  // a refusal of the real-time service. A refused location permission (the only code the watch
  // reports for RN Geolocation's native code 1) must point to the location settings instead,
  // like useCreateSessionFlow's mapGeolocationError (JOURNAL J-068).
  if (error instanceof GeolocationError) {
    return error.code === 'permission_denied' ? 'permission_blocked' : error.code;
  }
  return 'unknown';
};

/**
 * Tells whether a session is the local copy of a shared session that has ended (remote node
 * deleted by its owner or purged at expiry): it is marked `isSharedCopy`, while the shared store
 * no longer holds it.
 *
 * @param sessionId - Id of the tracked session
 * @returns true if tracking this session would recreate an ended shared session
 */
const isEndedSharedCopy = (sessionId: string): boolean => {
  const session = useSessionStore.getState().session;
  if (session?.id !== sessionId || session.isSharedCopy !== true) return false;
  const shared = useSharedSessionStore.getState();
  return !(shared.isShared && shared.sessionId === sessionId);
};

/**
 * useRealtimeTracking hook result.
 */
export interface UseRealtimeTrackingResult {
  /**
   * Starts tracking: subscribe to the others + publish my position.
   * Publishing requires `hasSharingConsent=true` (GDPR). Refused for the local copy of an ended
   * shared session (status 'error', code 'closed').
   *
   * @param sessionId - Session identifier
   * @param participantId - My participant identifier
   */
  start: (sessionId: string, participantId: string) => void;
  /**
   * Stops tracking: leaveSession (node removal — GDPR) + store purge.
   */
  stop: () => void;
  /**
   * [ADDED] true once the subscription to the others' positions has failed (anonymous sign-in
   * refused, listener cancelled by the server), until `retrySubscription`, a new `start` or
   * `stop`. Its code is shown through `useRealtimeStore.trackingErrorCode`.
   */
  isSubscriptionFailed: boolean;
  /**
   * [ADDED] true when the subscription failure is the cause `trackingErrorCode` shows: the
   * subscription has failed and no GPS or publish failure (which comes first) is shown instead.
   * Drives the screen's "Retry" button, so that it only answers the message on screen.
   */
  isSubscriptionErrorShown: boolean;
  /**
   * [ADDED] Subscribes again to the others' positions of the tracked session, after a failure.
   * Leaves the GPS watch, the publishing and the consent untouched. No-op when nothing is tracked.
   */
  retrySubscription: () => void;
}

/**
 * Real-time participant tracking orchestration hook.
 *
 * @returns start / stop actions
 */
export const useRealtimeTracking = (): UseRealtimeTrackingResult => {
  const startTracking = useRealtimeStore((s) => s.startTracking);
  const stopTrackingStore = useRealtimeStore((s) => s.stopTracking);
  const setParticipants = useRealtimeStore((s) => s.setParticipants);
  const setStatus = useRealtimeStore((s) => s.setStatus);
  const setTrackingError = useRealtimeStore((s) => s.setTrackingError);
  const setSharingConsent = useRealtimeStore((s) => s.setSharingConsent);
  // [ADDED] The local GPS watch is driven by consent + tracking state.
  // The subscription (seeing the others) stays decoupled from these values.
  const hasSharingConsent = useRealtimeStore((s) => s.hasSharingConsent);
  const trackedSessionId = useRealtimeStore((s) => s.sessionId);
  const isTracking = trackedSessionId !== null;
  const sharedCopyId = useSessionStore((s) =>
    s.session?.isSharedCopy === true ? s.session.id : null,
  );
  const sharedSessionId = useSharedSessionStore((s) => (s.isShared ? s.sessionId : null));

  // Refs: no re-render on these purely technical values.
  const unsubscribeRef = useRef<Unsubscribe | null>(null);
  const clearWatchRef = useRef<ClearWatch | null>(null);
  const appStateSubRef = useRef<{ remove: () => void } | null>(null);
  const lastPublishAtRef = useRef<number>(0);
  const sessionRef = useRef<string | null>(null);
  const participantRef = useRef<string | null>(null);
  const isForegroundRef = useRef<boolean>(AppState.currentState === 'active');
  // Bumped each time the GPS watch is stopped (stop, restart, session switch, consent revoked):
  // a publish launched under an earlier generation no longer describes the current tracking.
  const watchGenerationRef = useRef<number>(0);
  // Number of publishes launched so far: each publish is identified by its launch number.
  const publishLaunchRef = useRef<number>(0);
  // Launch number tied to the current tracking error: only a publish launched after it clears it.
  const errorLaunchRef = useRef<number>(0);
  // Launch number of the most recent successful publish: an older failure no longer applies.
  const lastSuccessLaunchRef = useRef<number>(0);
  // Number of publishes launched when the most recent GPS failure was reported, or null when no
  // GPS failure is part of the current tracking error (none reported, or the error was cleared).
  const gpsErrorLaunchRef = useRef<number | null>(null);
  // [ADDED] "Abonnement dont la connexion anonyme échoue": `trackingErrorCode` now carries two
  // causes. The code of the current GPS or publish failure (my position) and the code of the
  // failed subscription (the others' positions) are kept apart, and the store shows the first
  // one, else the second: clearing a GPS or publish failure brings back a subscription failure
  // that still applies, and a subscription failure never hides a GPS cause.
  const ownErrorCodeRef = useRef<string | null>(null);
  const subscriptionErrorCodeRef = useRef<string | null>(null);
  // [ADDED] Bumped on every (re)subscription and on teardown: a failure reported by an older
  // subscription is dropped (the adapter does not report after unsubscribing; safety net).
  const subscriptionGenerationRef = useRef<number>(0);
  // [ADDED] Drives the "Retry" button: refs do not re-render.
  const [isSubscriptionFailed, setIsSubscriptionFailed] = useState(false);
  // [ADDED] Mirrors `ownErrorCodeRef !== null` as state: a GPS or publish failure hides the
  // subscription failure in `trackingErrorCode`, and the screen must re-render when it does.
  const [hasOwnError, setHasOwnError] = useState(false);

  /**
   * [ADDED] Sets the code of the current GPS or publish failure (null when none applies), in the
   * ref read synchronously and in the state that drives `isSubscriptionErrorShown`.
   *
   * @param code - Code of the GPS or publish failure, or null
   */
  const setOwnErrorCode = useCallback((code: string | null): void => {
    ownErrorCodeRef.current = code;
    setHasOwnError(code !== null);
  }, []);

  /**
   * Clears the tracking error, together with the GPS failure it may stem from. [MODIFIED] A
   * failed subscription that still applies is shown again instead of nothing.
   *
   * Resetting `gpsErrorLaunchRef` here (and in `stopWatch`) is a defensive measure, not a fix
   * for a reachable case: today, every publish failure it could hold back is already dropped
   * elsewhere (an older publish by `lastSuccessLaunchRef`, a publish of a stopped watch by the
   * watch generation), and every newer publish has a launch number above it. It keeps a GPS
   * failure that no longer applies from holding back a publish failure if those guards change.
   */
  const clearTrackingError = useCallback((): void => {
    gpsErrorLaunchRef.current = null;
    setOwnErrorCode(null);
    setTrackingError(subscriptionErrorCodeRef.current);
  }, [setOwnErrorCode, setTrackingError]);

  /**
   * Sets a tracking error and records the launch it is tied to, so that only a publish launched
   * after that launch clears it. The recorded launch never moves back: an older publish failure
   * settling late must not lower the threshold a more recent GPS failure has set, or a publish
   * launched before that GPS failure would clear it.
   *
   * A GPS failure always replaces the shown code. A publish failure replaces it only if that
   * publish was launched after the most recent GPS failure (a position arrived since, so the GPS
   * is back); a publish launched before it, failing while the GPS is down, keeps the GPS cause
   * shown and only raises the recorded launch.
   *
   * @param error - The GPS or publish failure
   * @param causeLaunch - The failed publish's launch number, or for a GPS failure the number of
   * publishes launched so far (none of them can tell that the GPS is back)
   * @param source - `'gps'` for a watch failure (including a failure to start the watch),
   * `'publish'` for a failed publish
   */
  const reportTrackingError = useCallback(
    (error: unknown, causeLaunch: number, source: 'gps' | 'publish'): void => {
      errorLaunchRef.current = Math.max(errorLaunchRef.current, causeLaunch);
      // [FIXED] "Cause GPS remplacée par une cause réseau dans l'erreur de suivi": a publish still
      // in flight when the GPS failed used to overwrite `unavailable` / `permission_blocked` with
      // `network` when it failed in turn. Only a publish launched after the most recent GPS
      // failure may replace the GPS cause; a GPS failure always replaces the current code.
      if (source === 'gps') {
        gpsErrorLaunchRef.current = causeLaunch;
      } else if (gpsErrorLaunchRef.current !== null && causeLaunch <= gpsErrorLaunchRef.current) {
        return;
      }
      // [MODIFIED] Kept apart from a subscription failure, which it takes precedence over.
      const code = toErrorCode(error);
      setOwnErrorCode(code);
      setTrackingError(code);
    },
    [setOwnErrorCode, setTrackingError],
  );

  /**
   * [ADDED] Records the failure of the subscription to the others' positions and shows it through
   * `trackingErrorCode`, unless a GPS or publish failure is already shown: that one keeps its
   * place (GPS cause first), and the subscription failure shows once it is cleared.
   *
   * @param error - The subscription failure
   * @param generation - Generation of the subscription that failed
   */
  const reportSubscriptionError = useCallback(
    (error: unknown, generation: number): void => {
      if (subscriptionGenerationRef.current !== generation) return;
      const code = toErrorCode(error);
      subscriptionErrorCodeRef.current = code;
      setIsSubscriptionFailed(true);
      setTrackingError(ownErrorCodeRef.current ?? code);
      console.error(
        `[ERROR][useRealtimeTracking][subscribe][?][${timestamp()}] ` +
          `Subscription to participants failed | code: ${code}`,
      );
    },
    [setTrackingError],
  );

  /**
   * [ADDED] Subscribes to the others' positions (always allowed, even in view-only mode —
   * publishes nothing). Shared by `start` and `retrySubscription`.
   *
   * @param sessionId - Session identifier
   * @throws {RealtimeError} If the subscription cannot be set up (synchronously)
   */
  const subscribeToOthers = useCallback(
    (sessionId: string): void => {
      subscriptionGenerationRef.current += 1;
      const generation = subscriptionGenerationRef.current;
      const { trackParticipantsUseCase } = getContainer();
      unsubscribeRef.current = trackParticipantsUseCase.subscribe(
        sessionId,
        (participants) => {
          setParticipants(participants);
          setStatus('connected');
        },
        (error) => {
          reportSubscriptionError(error, generation);
        },
      );
    },
    [reportSubscriptionError, setParticipants, setStatus],
  );

  /**
   * [ADDED] Forgets the subscription failure (refs and "Retry" button). Does not touch the store.
   */
  const resetSubscriptionError = useCallback((): void => {
    subscriptionErrorCodeRef.current = null;
    setIsSubscriptionFailed(false);
  }, []);

  /**
   * Publishes a sample if: consent OK + app foregrounded + throttle interval respected (5s moving
   * / 30s stopped) + the session has not ended.
   *
   * @param sample - Position sample
   */
  const maybePublish = useCallback(
    (sample: PositionSample): void => {
      const sessionId = sessionRef.current;
      const participantId = participantRef.current;
      if (sessionId === null || participantId === null) return;

      // GDPR: no consent → never publish (the others are still visible through the
      // subscription, but our position is not broadcast).
      if (!useRealtimeStore.getState().hasSharingConsent) return;

      // GDPR: an ended shared session is never written again (the effect below stops tracking).
      if (isEndedSharedCopy(sessionId)) return;

      // MVP: no publishing in the background (battery optimization)
      if (!isForegroundRef.current) return;

      const interval =
        sample.speed > MOVING_SPEED_THRESHOLD_KMH
          ? PUBLISH_INTERVAL_MOVING_MS
          : PUBLISH_INTERVAL_STOPPED_MS;

      const now = Date.now();
      if (now - lastPublishAtRef.current < interval) return;
      lastPublishAtRef.current = now;

      // [FIXED] "Courses des publications en vol": the outcome of a publish is only applied if
      // the watch has not been stopped since it was launched (a stop, a restart on the same
      // session, a session switch or a revoked consent).
      // [FIXED] "Erreur de suivi effacée par une publication partie après sa cause": an error is
      // cleared only by the success of a publish launched after its cause (a GPS failure
      // reported while a publish was in flight stays shown; a newer publish that succeeds clears
      // the failure of an older overlapping one), and a failure settling after a newer publish
      // succeeded is dropped.
      const generation = watchGenerationRef.current;
      publishLaunchRef.current += 1;
      const launch = publishLaunchRef.current;
      const { trackParticipantsUseCase } = getContainer();
      trackParticipantsUseCase
        .publish(sessionId, participantId, {
          latitude: sample.latitude,
          longitude: sample.longitude,
          speed: sample.speed,
          heading: sample.heading,
        })
        .then(() => {
          // A published position ends a previous sharing failure (GPS back, network back).
          if (watchGenerationRef.current !== generation) return;
          lastSuccessLaunchRef.current = Math.max(lastSuccessLaunchRef.current, launch);
          if (launch > errorLaunchRef.current) clearTrackingError();
        })
        .catch((error: unknown) => {
          // [FIXED] "Erreur de suivi effacée par le prochain instantané": a sharing failure is a
          // tracking error, not a connection status the next snapshot would overwrite. A failure
          // settling after the watch was stopped is dropped: it no longer describes the current
          // tracking.
          if (watchGenerationRef.current === generation && launch > lastSuccessLaunchRef.current) {
            reportTrackingError(error, launch, 'publish');
          }
          console.error(
            `[ERROR][useRealtimeTracking][maybePublish][?][${timestamp()}] ` +
              `Publish failed | code: ${toErrorCode(error)}`,
          );
        });
    },
    [clearTrackingError, reportTrackingError],
  );

  /**
   * Starts the local GPS watch (throttled publishing). Idempotent.
   * Started ONLY when sharing consent is granted (GDPR + battery: no GPS in view-only mode).
   */
  const startWatch = useCallback((): void => {
    if (clearWatchRef.current !== null) return; // already active
    const { geolocationService } = getContainer();
    try {
      clearWatchRef.current = geolocationService.watchPosition(
        maybePublish,
        (error) => {
          reportTrackingError(error, publishLaunchRef.current, 'gps');
        },
        { accuracyMeters: 50, distanceFilterMeters: 10 },
      );
      console.log(
        `[INFO][useRealtimeTracking][startWatch][?][${timestamp()}] GPS watch started (sharing)`,
      );
    } catch (error: unknown) {
      reportTrackingError(error, publishLaunchRef.current, 'gps');
      console.error(
        `[ERROR][useRealtimeTracking][startWatch][?][${timestamp()}] ` +
          `Failed to start GPS watch | code: ${toErrorCode(error)}`,
      );
    }
  }, [maybePublish, reportTrackingError]);

  /**
   * Stops the local GPS watch (no more GPS usage). Idempotent. Always ends the current watch
   * generation, so that in-flight publishes are ignored when they settle.
   */
  const stopWatch = useCallback((): void => {
    watchGenerationRef.current += 1;
    // A GPS failure of the stopped watch no longer describes the current tracking (defensive
    // reset, see clearTrackingError: the generation guard already drops the stopped watch's
    // publishes).
    gpsErrorLaunchRef.current = null;
    if (clearWatchRef.current === null) return;
    clearWatchRef.current();
    clearWatchRef.current = null;
    console.log(`[INFO][useRealtimeTracking][stopWatch][?][${timestamp()}] GPS watch stopped`);
  }, []);

  /**
   * Tears down all active subscriptions (watch, subscribe, AppState).
   */
  const teardown = useCallback((): void => {
    stopWatch();
    subscriptionGenerationRef.current += 1;
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    appStateSubRef.current?.remove();
    appStateSubRef.current = null;
    // [ADDED] The failures belong to the tracking being torn down; the callers reset the store
    // (`startTracking` / `stopTracking`).
    setOwnErrorCode(null);
    resetSubscriptionError();
  }, [stopWatch, setOwnErrorCode, resetSubscriptionError]);

  const stop = useCallback((): void => {
    const sessionId = sessionRef.current;
    const participantId = participantRef.current;

    teardown();

    // GDPR: remove my position from Firebase (node removal).
    if (sessionId !== null && participantId !== null) {
      const { trackParticipantsUseCase } = getContainer();
      trackParticipantsUseCase.leave(sessionId, participantId).catch((error: unknown) => {
        console.error(
          `[ERROR][useRealtimeTracking][stop][?][${timestamp()}] ` +
            `leaveSession failed | code: ${toErrorCode(error)}`,
        );
      });
    }

    sessionRef.current = null;
    participantRef.current = null;
    stopTrackingStore();

    console.log(`[INFO][useRealtimeTracking][stop][?][${timestamp()}] Realtime tracking stopped`);
  }, [teardown, stopTrackingStore]);

  const start = useCallback(
    (sessionId: string, participantId: string): void => {
      // [FIXED] "Suivi F4 d'une session partagée terminée": the first position published to an
      // ended shared session would recreate its node without `meta`, out of reach of the expiry
      // purge. Such a session is never tracked.
      // [FIXED] "Consentement appliqué à la session précédente": a refused start() used to leave
      // the tracking of another session running, and the consent MapScreen grants right after
      // applied to that session, against an explicit refusal there. Any running tracking stops
      // first (leave + store reset), so that no session is tracked after a refusal and the
      // consent is dropped; the error is set after the reset, which clears the status.
      if (isEndedSharedCopy(sessionId)) {
        stop();
        setStatus('error', 'closed');
        console.log(
          `[INFO][useRealtimeTracking][start][?][${timestamp()}] ` +
            'Tracking refused: shared session has ended',
        );
        return;
      }

      // Idempotent: restart cleanly if already active.
      teardown();

      sessionRef.current = sessionId;
      participantRef.current = participantId;
      lastPublishAtRef.current = 0;
      isForegroundRef.current = AppState.currentState === 'active';

      startTracking(sessionId);

      try {
        // 1. Subscription to the others' positions (always allowed, even in view-only mode —
        //    publishes nothing). [MODIFIED] A later failure is shown with a retry.
        subscribeToOthers(sessionId);

        // 2. The local GPS watch is NOT started here: it is driven by an effect reacting to
        //    consent (startWatch/stopWatch), so that GPS is never used in view-only mode
        //    (battery optimization).

        // 3. AppState: cut publishing in the background (battery optimization).
        const handleAppState = (next: AppStateStatus): void => {
          isForegroundRef.current = next === 'active';
          console.log(
            `[INFO][useRealtimeTracking][appState][?][${timestamp()}] App state: ${next}`,
          );
        };
        appStateSubRef.current = AppState.addEventListener('change', handleAppState);

        console.log(
          `[INFO][useRealtimeTracking][start][?][${timestamp()}] Realtime tracking started`,
        );
      } catch (error: unknown) {
        setStatus('error', toErrorCode(error));
        teardown();
        console.error(
          `[ERROR][useRealtimeTracking][start][?][${timestamp()}] ` +
            `Failed to start tracking | code: ${toErrorCode(error)}`,
        );
      }
    },
    [teardown, stop, startTracking, subscribeToOthers, setStatus],
  );

  // [ADDED] "Abonnement dont la connexion anonyme échoue": no automatic new attempt; the screen's
  // "Retry" subscribes again to the tracked session. Only the subscription is replaced: the GPS
  // watch, the publishing state and the consent stay as they are (unlike a new `start`, which
  // resets the store and so the consent).
  const retrySubscription = useCallback((): void => {
    const sessionId = sessionRef.current;
    if (sessionId === null) return;

    subscriptionGenerationRef.current += 1;
    unsubscribeRef.current?.();
    unsubscribeRef.current = null;
    resetSubscriptionError();
    // A GPS or publish failure still applies; the subscription failure no longer does.
    setTrackingError(ownErrorCodeRef.current);

    try {
      subscribeToOthers(sessionId);
      console.log(
        `[INFO][useRealtimeTracking][retrySubscription][?][${timestamp()}] ` +
          'Subscribed again to session participants',
      );
    } catch (error: unknown) {
      reportSubscriptionError(error, subscriptionGenerationRef.current);
    }
  }, [resetSubscriptionError, setTrackingError, subscribeToOthers, reportSubscriptionError]);

  // [ADDED] The local GPS watch is driven by sharing consent.
  // The watch runs ONLY if tracking is active AND consent is granted: in view-only mode (consent
  // refused), no local GPS is started (battery optimization). Reacts to consent being
  // (re)voked on the fly.
  useEffect(() => {
    if (isTracking && hasSharingConsent) {
      startWatch();
    } else {
      stopWatch();
      // Nothing is shared any more: a sharing failure no longer applies.
      clearTrackingError();
    }
  }, [isTracking, hasSharingConsent, startWatch, stopWatch, clearTrackingError]);

  // [FIXED] "Consentement donné sans suivi actif": MapScreen grants consent right after start();
  // when start() refuses an ended shared copy, consent was kept while nothing was tracked, and
  // the button read "Arrêter le partage" although nothing was published. Consent only exists
  // alongside active tracking.
  useEffect(() => {
    if (!isTracking && hasSharingConsent) {
      setSharingConsent(false);
    }
  }, [isTracking, hasSharingConsent, setSharingConsent]);

  // [FIXED] "Suivi F4 d'une session partagée terminée": when the shared session ends remotely
  // (deleted by its owner or purged at expiry), useSharedSessionSync only clears the shared
  // store; tracking went on publishing, recreating the deleted node. Tracking of an ended shared
  // copy stops, which also removes my position node.
  useEffect(() => {
    if (
      trackedSessionId !== null &&
      trackedSessionId === sharedCopyId &&
      sharedSessionId !== trackedSessionId
    ) {
      console.log(
        `[INFO][useRealtimeTracking][sharedSessionEnded][?][${timestamp()}] ` +
          'Shared session ended remotely — stopping tracking',
      );
      stop();
    }
  }, [trackedSessionId, sharedCopyId, sharedSessionId, stop]);

  // Safety: cleanup on unmount (avoids watch/subscribe leaks).
  useEffect(() => {
    return () => {
      teardown();
    };
  }, [teardown]);

  return {
    start,
    stop,
    isSubscriptionFailed,
    isSubscriptionErrorShown: isSubscriptionFailed && !hasOwnError,
    retrySubscription,
  };
};
