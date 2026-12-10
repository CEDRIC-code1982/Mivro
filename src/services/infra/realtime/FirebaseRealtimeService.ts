/**
 * @file FirebaseRealtimeService.ts
 * @description IRealtimeService implementation based on Firebase Realtime Database
 *              (@react-native-firebase/database, modular API v22+).
 *
 *              Firebase structure (see CLAUDE.md > LOCALISATION TEMPS RÉEL):
 *              sessions/{sessionId}/participants/{participantId}/
 *                { uid, latitude, longitude, updatedAt(serverTimestamp), speed,
 *                  heading, isOnline }
 *
 *              Responsibilities:
 *              - [ADDED] every database access first waits for the anonymous identity
 *                (`IAnonymousAuthService.ensureSignedIn`, lazy sign-in): the security rules only
 *                let a signed-in client read or write, and tie each participant node to its
 *                `uid`
 *              - subscribe: reads the participants node, **validates each entry via Zod**
 *                (TS-004), skips invalid entries; [ADDED] a subscription that fails afterwards
 *                calls its `onError` once
 *              - publish: writes the position + isOnline=true + serverTimestamp + [ADDED] `uid`,
 *                arms onDisconnect → isOnline=false (network loss)
 *              - leave: removes the participant's node (GDPR)
 *              - try/catch on every I/O call (ERR-001), error mapping → typed RealtimeError,
 *                crashReporter, LOG-001 logs
 *
 *              ⚠️ GDPR: no raw coordinate in the logs (scrubbing), and no `uid`.
 *
 *              ⚠️ PREREQUISITE (to be provided by Cédric — see guides/realtime-setup):
 *              Firebase project + GoogleService-Info.plist (iOS) + google-services.json
 *              (Android). Without these files, the app throws at Firebase init; the code below is
 *              ready to work as soon as they are added. No fake config file is created.
 *
 *              firebase = adapter ONLY: services/domain, features and components NEVER import
 *              `@react-native-firebase` (dependency rule, checked by npm run check:arch).
 *
 * @module services/infra/realtime/FirebaseRealtimeService
 */

// [ADDED] F4 — FirebaseRealtimeService adapter (modular API)
import { getApp } from '@react-native-firebase/app';
import {
  getDatabase,
  onValue,
  onDisconnect,
  ref,
  remove,
  serverTimestamp,
  update,
} from '@react-native-firebase/database';
import Config from 'react-native-config';
import type { RealtimeLocationUpdate, RealtimeParticipant } from '@entities/RealtimeParticipant';
import { RealtimeParticipantSchema } from '@entities/RealtimeParticipant';
import {
  AnonymousAuthError,
  type IAnonymousAuthService,
} from '@services/domain/auth/IAnonymousAuthService';
import type { ICrashReporter } from '@services/domain/crash/ICrashReporter';
import { RealtimeError } from '@services/domain/realtime/IRealtimeService';
import type {
  IRealtimeService,
  RealtimeErrorCode,
  RealtimeErrorHandler,
  RealtimeUpdateHandler,
  Unsubscribe,
} from '@services/domain/realtime/IRealtimeService';

/** Sessions node root */
const SESSIONS_NODE = 'sessions';
/** Participants sub-node */
const PARTICIPANTS_NODE = 'participants';

/**
 * Firebase implementation of the IRealtimeService port.
 *
 * @param authService - [ADDED] Anonymous identity, awaited before every database access
 * @param crashReporter - Optional crash reporter (Sentry)
 *
 * @example
 *   const service = new FirebaseRealtimeService(authService, crashReporter);
 *   const unsub = service.subscribeToSession(sessionId, onUpdate);
 */
export class FirebaseRealtimeService implements IRealtimeService {
  /**
   * [ADDED] Publishes still in flight, per participant node path. {@link leaveSession} waits for
   * them before cancelling the onDisconnect: a publish arms it only after its write is
   * acknowledged, so a cancel sent in between would cancel nothing, and the arming that follows
   * would outlive the node removal (ghost node replayed at the next disconnection, J-072).
   */
  private readonly pendingPublishes = new Map<string, Set<Promise<void>>>();

  // [MODIFIED] Anonymous Auth — the identity service is injected first (required dependency).
  constructor(
    private readonly authService: IAnonymousAuthService,
    private readonly crashReporter?: ICrashReporter,
  ) {}

  /**
   * Subscribes to a session's participants' live positions.
   *
   * [MODIFIED] Anonymous Auth: the database reference is built synchronously (a missing Firebase
   * configuration still throws here), but the listener is only attached once the anonymous
   * identity is available. Unsubscribing before that cancels the pending attachment; a sign-in
   * failure goes through the same path as a subscription refused by Firebase (mapped to
   * `auth_unavailable`, logged, reported).
   * [MODIFIED] Such a failure (sign-in refused, listener cancelled by the server, listener that
   * could not be attached) is also passed to `onError`: once per subscription, and never after
   * unsubscribing. No new attempt is made here.
   *
   * @param sessionId - Session identifier
   * @param onUpdate - Handler on each change
   * @param onError - [ADDED] Optional handler called once if the subscription fails afterwards
   * @returns Unsubscribe function
   * @throws {RealtimeError} If the subscription cannot be established
   */
  subscribeToSession(
    sessionId: string,
    onUpdate: RealtimeUpdateHandler,
    onError?: RealtimeErrorHandler,
  ): Unsubscribe {
    let participantsRef: ReturnType<typeof ref>;
    try {
      participantsRef = ref(this.db(), this.participantsPath(sessionId));
    } catch (error: unknown) {
      throw this.mapError(error, 'subscribeToSession');
    }

    let cancelled = false;
    let failed = false;
    let detach: (() => void) | null = null;

    // [ADDED] "Abonnement dont la connexion anonyme échoue": the failure used to be reported only,
    // and the screen kept waiting for positions that would never come. It is now passed to
    // `onError` too, once per subscription (a listener cancelled by the server is dead, nothing
    // follows), and dropped once the caller has unsubscribed. Still reported once, as before.
    const fail = (error: unknown): void => {
      if (cancelled || failed) {
        return;
      }
      failed = true;
      const mapped = this.mapError(error, 'subscribeToSession');
      this.report(mapped);
      onError?.(mapped);
    };

    const attach = (): void => {
      if (cancelled) {
        return;
      }
      try {
        detach = onValue(
          participantsRef,
          (snapshot) => {
            // External data → strict Zod validation (TS-004)
            const participants = this.parseSnapshot(snapshot.val());
            onUpdate(participants);
          },
          (error) => {
            // cancelCallback: subscription refused/cut by Firebase
            fail(error);
          },
        );
        console.log(
          `[INFO][FirebaseRealtimeService][subscribeToSession][?][${this.timestamp()}] ` +
            'Subscribed to session participants',
        );
      } catch (error: unknown) {
        fail(error);
      }
    };

    this.authService.ensureSignedIn().then(attach, fail);

    return () => {
      cancelled = true;
      if (detach !== null) {
        detach();
        detach = null;
      }
      console.log(
        `[INFO][FirebaseRealtimeService][subscribeToSession][?][${this.timestamp()}] ` +
          'Unsubscribed from session participants',
      );
    };
  }

  /**
   * Publishes the participant's current position (+ onDisconnect → offline).
   *
   * @param sessionId - Session identifier
   * @param participantId - Participant identifier
   * @param location - Location to publish
   * @returns Resolves once the position is written and the onDisconnect armed
   * @throws {RealtimeError} If the publish fails (`auth_unavailable` if the anonymous identity
   *         cannot be obtained)
   */
  async publishLocation(
    sessionId: string,
    participantId: string,
    location: RealtimeLocationUpdate,
  ): Promise<void> {
    // [ADDED] Tracked so that leaveSession can wait for it (see `pendingPublishes`).
    const publish = this.writeLocation(sessionId, participantId, location);
    this.trackPublish(this.participantPath(sessionId, participantId), publish);
    return publish;
  }

  /**
   * Writes the participant node, then arms its onDisconnect ({@link publishLocation}'s body).
   *
   * @param sessionId - Session identifier
   * @param participantId - Participant identifier
   * @param location - Location to publish
   * @throws {RealtimeError} If the publish fails
   */
  private async writeLocation(
    sessionId: string,
    participantId: string,
    location: RealtimeLocationUpdate,
  ): Promise<void> {
    try {
      // [ADDED] Anonymous Auth — identity first: the rules tie the node to this uid.
      const uid = await this.authService.ensureSignedIn();
      const participantRef = ref(this.db(), this.participantPath(sessionId, participantId));

      // Atomic write of the participant node (update = merge, other keys are not removed).
      // serverTimestamp() = server clock (anti-cheat).
      // [MODIFIED] RTDB rules emulator tests (2026-12-03): written BEFORE arming onDisconnect.
      // The server checks an armed onDisconnect merge when it is armed, child by child, against
      // the data already stored: on a node that does not exist yet, the `isOnline` child is seen
      // without `uid`, and `.write` (`newData.uid === auth.uid` for a new node) refuses it, even
      // when the merge carries `uid`. Arming first made every publish fail, since this write is
      // the only one that creates the node (JOURNAL-ECHECS J-072, `databaseRules.rules.test.ts`).
      await update(participantRef, {
        uid, // [ADDED] Anonymous Auth — immutable owner of the node (rules)
        latitude: location.latitude,
        longitude: location.longitude,
        speed: location.speed,
        heading: location.heading,
        isOnline: true,
        updatedAt: serverTimestamp(),
      });

      // Arms onDisconnect once the node exists: on connection loss the server flips isOnline
      // back to false automatically (best-effort, idempotent, re-armed on every publish).
      // Known window: the server forgets an armed onDisconnect once it has run it, so after each
      // (re)connection, a connection lost between the write above and this call leaves the
      // participant shown online until its next publish, or indefinitely if the app dies in
      // between.
      // [MODIFIED] Anonymous Auth: the deferred write carries the uid too, so that a node
      // recreated by a replay (ghost node, see leaveSession) keeps its owner, who can still
      // remove it.
      await onDisconnect(participantRef).update({ isOnline: false, uid });

      // ⚠️ GDPR: log WITHOUT raw coordinates nor uid
      console.log(
        `[INFO][FirebaseRealtimeService][publishLocation][?][${this.timestamp()}] ` +
          `Location published | speed: ${location.speed.toFixed(1)}km/h`,
      );
    } catch (error: unknown) {
      const mapped = this.mapError(error, 'publishLocation');
      this.report(mapped);
      throw mapped;
    }
  }

  /**
   * Leaves the session: removes the participant's node (GDPR).
   *
   * [MODIFIED] Cancels the onDisconnect armed by {@link publishLocation} first, then removes the
   * node. Without the cancel, the server would replay `{ isOnline: false, uid }` at the next
   * disconnection and recreate a ghost node (on a deleted session, a node without `meta`).
   * A failed cancel is logged and reported but does not prevent the removal; only a failed
   * sign-in or removal makes the method throw.
   *
   * [ADDED] Waits first for the publishes of this node still in flight (failed ones included):
   * since a publish arms the onDisconnect after its write, a cancel sent before that arming would
   * cancel nothing and leave a ghost node (J-072). Callers stop publishing before leaving
   * (`useRealtimeTracking.stop` tears the location watch down first).
   *
   * @param sessionId - Session identifier
   * @param participantId - Participant identifier
   * @throws {RealtimeError} If sign-in or removal fails (`auth_unavailable`, `network`, …)
   */
  async leaveSession(sessionId: string, participantId: string): Promise<void> {
    await this.waitForPendingPublishes(this.participantPath(sessionId, participantId));
    try {
      // [ADDED] Anonymous Auth — the rules only let a signed-in client remove its own node.
      await this.authService.ensureSignedIn();
      const participantRef = ref(this.db(), this.participantPath(sessionId, participantId));

      // [MODIFIED] Cancels the armed onDisconnect BEFORE removing the node: otherwise, at the
      // next disconnection the server replays `update({ isOnline: false, uid })` and recreates a
      // ghost participant node. On a deleted session, that ghost (no `meta`) would let anyone
      // recreate a meta under their own uid.
      // A failed cancel does NOT block the removal: erasing the position now (GDPR) matters more
      // than the ghost risk, which only materialises if the server still holds the armed
      // operation at the next disconnection. The failure is logged and reported, not thrown.
      try {
        await onDisconnect(participantRef).cancel();
      } catch (cancelError: unknown) {
        const cancelFailure = this.mapError(cancelError, 'leaveSession');
        console.warn(
          `[WARN][FirebaseRealtimeService][leaveSession][?][${this.timestamp()}] ` +
            `onDisconnect cancel failed, removing the node anyway | code: ${cancelFailure.code}`,
        );
        this.report(cancelFailure);
      }
      await remove(participantRef);

      console.log(
        `[INFO][FirebaseRealtimeService][leaveSession][?][${this.timestamp()}] ` +
          'Participant node removed (GDPR)',
      );
    } catch (error: unknown) {
      const mapped = this.mapError(error, 'leaveSession');
      this.report(mapped);
      throw mapped;
    }
  }

  /**
   * Gets the Database instance (throws if Firebase not configured).
   *
   * Explicitly targets the RTDB instance via its URL (`FIREBASE_DATABASE_URL`, europe-west1
   * region) read from react-native-config: RTDB instances outside us-central1 REQUIRE the
   * explicit URL, otherwise the SDK targets the default us-central1 instance (which does not
   * exist here). When the URL is absent (tests/CI where the env is empty) → fallback to
   * `getDatabase(getApp())` so nothing breaks.
   *
   * @returns Database instance
   */
  private db(): ReturnType<typeof getDatabase> {
    const url = Config.FIREBASE_DATABASE_URL;
    if (url !== undefined && url.length > 0) {
      return getDatabase(getApp(), url);
    }
    return getDatabase(getApp());
  }

  /**
   * Records a publish as in flight for a node, until it settles.
   *
   * @param path - Participant node path
   * @param publish - Publish promise (its rejection is still handled by the caller)
   */
  private trackPublish(path: string, publish: Promise<void>): void {
    const pending = this.pendingPublishes.get(path) ?? new Set<Promise<void>>();
    pending.add(publish);
    this.pendingPublishes.set(path, pending);
    const settle = (): void => {
      pending.delete(publish);
      if (pending.size === 0 && this.pendingPublishes.get(path) === pending) {
        this.pendingPublishes.delete(path);
      }
    };
    publish.then(settle, settle);
  }

  /**
   * Waits until every publish in flight for a node has settled, whatever its outcome.
   *
   * @param path - Participant node path
   */
  private async waitForPendingPublishes(path: string): Promise<void> {
    const pending = this.pendingPublishes.get(path);
    if (pending !== undefined) {
      await Promise.allSettled([...pending]);
    }
  }

  /**
   * Path of a session's participants node.
   *
   * @param sessionId - Session identifier
   * @returns Firebase path
   */
  private participantsPath(sessionId: string): string {
    return `${SESSIONS_NODE}/${sessionId}/${PARTICIPANTS_NODE}`;
  }

  /**
   * Path of a single participant's node.
   *
   * @param sessionId - Session identifier
   * @param participantId - Participant identifier
   * @returns Firebase path
   */
  private participantPath(sessionId: string, participantId: string): string {
    return `${this.participantsPath(sessionId)}/${participantId}`;
  }

  /**
   * Validates and maps the raw participants node content into entities.
   *
   * Each entry is validated via Zod (TS-004); invalid entries are skipped (logged + reported)
   * rather than crashing the subscription.
   *
   * @param raw - Raw snapshot value (unknown)
   * @returns Validated live participants
   */
  private parseSnapshot(raw: unknown): readonly RealtimeParticipant[] {
    if (raw === null || typeof raw !== 'object') {
      return [];
    }

    const result: RealtimeParticipant[] = [];
    let invalidCount = 0;

    // Justified cast: the guard above ruled out null and non-objects; the Firebase snapshot is
    // then a dictionary keyed by participantId.
    for (const [participantId, value] of Object.entries(raw as Record<string, unknown>)) {
      if (value === null || typeof value !== 'object') {
        invalidCount += 1;
        continue;
      }

      // Justified cast: value has just been guarded as a non-null object. The actual shape is
      // still checked right after by RealtimeParticipantSchema (TS-004).
      const candidate = { participantId, ...(value as Record<string, unknown>) };
      const parsed = RealtimeParticipantSchema.safeParse(candidate);
      if (parsed.success) {
        result.push(parsed.data);
      } else {
        invalidCount += 1;
      }
    }

    if (invalidCount > 0) {
      console.warn(
        `[WARN][FirebaseRealtimeService][parseSnapshot][?][${this.timestamp()}] ` +
          `Skipped ${invalidCount} invalid participant entr${invalidCount > 1 ? 'ies' : 'y'}`,
      );
      this.crashReporter?.captureMessage('Realtime: invalid participant data skipped', {
        level: 'warning',
        tags: { feature: 'realtime' },
        extra: { invalidCount },
      });
    }

    return result;
  }

  /**
   * Maps a Firebase / unknown error to a typed RealtimeError.
   *
   * @param error - Original error
   * @param fn - Calling function name (for the log)
   * @returns Typed RealtimeError
   */
  private mapError(error: unknown, fn: string): RealtimeError {
    const message = error instanceof Error ? error.message : String(error);
    const lower = message.toLowerCase();

    let code: RealtimeErrorCode = 'unknown';
    if (error instanceof AnonymousAuthError) {
      // [ADDED] Anonymous Auth — checked first: a sign-in failure may carry "network" in its
      // cause, it must still surface as an identity failure.
      code = 'auth_unavailable';
    } else if (lower.includes('permission') || lower.includes('denied')) {
      code = 'permission_denied';
    } else if (
      lower.includes('network') ||
      lower.includes('offline') ||
      lower.includes('unavailable')
    ) {
      code = 'network';
    } else if (
      lower.includes('no firebase app') ||
      lower.includes('not configured') ||
      lower.includes('default app')
    ) {
      code = 'not_configured';
    }

    console.error(
      `[ERROR][FirebaseRealtimeService][${fn}][?][${this.timestamp()}] ` +
        `Realtime error | code: ${code}`,
    );

    return new RealtimeError(message, code, error);
  }

  /**
   * Reports an error to the crash reporter (tag feature: realtime).
   *
   * [ADDED] Anonymous Auth: `auth_unavailable` is not reported again, the identity adapter has
   * already reported the sign-in failure.
   *
   * @param error - Typed error to report
   */
  private report(error: RealtimeError): void {
    if (error.code === 'auth_unavailable') {
      return;
    }
    this.crashReporter?.captureException(error, {
      tags: { feature: 'realtime' },
      extra: { code: error.code },
    });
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
