/**
 * @file FirebaseSessionShareService.ts
 * @description ISessionShareService implementation based on Firebase Realtime
 *              Database (@react-native-firebase/database, modular API v25),
 *              like F4. Manages a session's shared ROSTER (meta + members).
 *
 *              Firebase structure (extends F4):
 *              sessions/{sessionId}/
 *                meta/    { createdAt, expiresAt, ownerType, status, ownerUid, midpoint?, midpointRadius? }
 *                members/{memberId}/  { uid, displayName, avatarId?, startLocation }
 *                memberUids/{uid}     memberId  ← [ADDED] index of the guests who joined (ADR-019)
 *                participants/{participantId}/  ← F4 live positions (NOT touched here)
 *
 *              Responsibilities:
 *              - [ADDED] every database access first waits for the anonymous identity
 *                (`IAnonymousAuthService.ensureSignedIn`, lazy sign-in): the security rules only
 *                let a signed-in client read or write, tie each member node to its `uid` and the
 *                session to its `meta.ownerUid`
 *              - create: writes meta (+ [ADDED] `ownerUid`) + members (+ [ADDED] `uid`), one
 *                path per member (multi-path update, does not touch participants)
 *              - join: adds a member (+ [ADDED] `uid`) under members/{memberId}, and
 *                [ADDED] its `memberUids/{uid}` index entry in the same multi-path update
 *              - fetch / subscribe: reads meta + members, **validates via Zod** (TS-004);
 *                [ADDED] a subscription that fails afterwards calls its `onError` once
 *              - updateMidpoint: updates meta/midpoint + meta/midpointRadius ([ADDED] the
 *                rules accept it from the owner or an indexed member only, ADR-019)
 *              - removeMember: removes members/{memberId} and [ADDED] the caller's
 *                `memberUids/{uid}` entry (GDPR, best-effort, never rejects)
 *              - [ADDED] indexMember: writes the caller's `memberUids/{uid}` entry alone, for a
 *                member who joined before the index existed (best-effort, never rejects)
 *              - delete: removes the whole sessions/{sessionId} node (GDPR);
 *                [MODIFIED] rejects with `network` when offline (`.info/connected`)
 *                or when the server does not answer within DELETE_SESSION_TIMEOUT_MS
 *              - [ADDED] ensureConnected: rejects with `network` when offline (`.info/connected`,
 *                helper shared with delete), so a join attempted offline queues nothing
 *              - try/catch on every I/O (ERR-001), mapping → typed
 *                SessionShareError, crashReporter, LOG-001 logs
 *
 *              ⚠️ GDPR: no raw coordinate in the logs (scrubbing), and no `uid`.
 *
 *              ⚠️ PREREQUISITE (to be provided by Cédric — see guides/realtime-setup):
 *              Firebase project + GoogleService-Info.plist (iOS) +
 *              google-services.json (Android). Without these files, the app
 *              throws at Firebase init; the code below is ready as soon as they
 *              are added.
 *
 *              firebase = adapter ONLY: services/domain, features and
 *              components NEVER import `@react-native-firebase`
 *              (dependency rule, checked by npm run check:arch).
 *
 * @module services/infra/realtime/FirebaseSessionShareService
 */

// [ADDED] F5 — FirebaseSessionShareService adapter (modular API)
import { getApp } from '@react-native-firebase/app';
import { get, getDatabase, onValue, ref, remove, update } from '@react-native-firebase/database';
import Config from 'react-native-config';
import type { Coordinates } from '@entities/Location';
import {
  buildShareLink,
  SharedSessionSchema,
  type SharedSession,
  type SharedSessionMember,
  type SharedSessionOwnerType,
} from '@entities/SharedSession';
import {
  AnonymousAuthError,
  type IAnonymousAuthService,
} from '@services/domain/auth/IAnonymousAuthService';
import type { ICrashReporter } from '@services/domain/crash/ICrashReporter';
import {
  SessionShareError,
  type CreateSharedSessionResult,
  type ISessionShareService,
  type SessionShareErrorCode,
  type SessionShareUnsubscribe,
  type SharedSessionErrorHandler,
  type SharedSessionUpdateHandler,
} from '@services/domain/sharing/ISessionShareService';

/** Sessions node root */
const SESSIONS_NODE = 'sessions';
/** Meta sub-node */
const META_NODE = 'meta';
/** Members sub-node */
const MEMBERS_NODE = 'members';
/** [ADDED] Index of the members' uids (`memberUids/{uid}` = memberId, ADR-019) */
const MEMBER_UIDS_NODE = 'memberUids';
/** RTDB special path holding the client's connection state (boolean) */
const CONNECTED_INFO_PATH = '.info/connected';
/**
 * [ADDED] Maximum wait for the server to acknowledge a session deletion. Offline (or on a stalled
 * connection), RTDB queues `remove()` and its promise never settles: past this delay the deletion
 * is reported as a `network` failure so the UI can leave its loading state.
 */
export const DELETE_SESSION_TIMEOUT_MS = 15_000;

/**
 * [ADDED] How an expected `network` failure is reported: a breadcrumb only (context for the next
 * real event), or an event lowered to the `warning` level.
 */
type ExpectedFailureReporting = 'breadcrumb' | 'warning';

/**
 * [FIXED] "Échecs `network` attendus envoyés à Sentry (F5, bruit)": a `network` failure that this
 * adapter fabricates itself (offline refusal, deletion timeout) is an expected outcome, not a
 * defect. It used to be reported as an `error` event, like a real Firebase failure. This private
 * subclass carries how it must be reported instead; {@link FirebaseSessionShareService.report}
 * reads it. Not exported: the port and its callers still only see a `SessionShareError` with the
 * `network` code (same `name`, same `instanceof`).
 *
 * The raw Firebase errors that `mapError` classifies as `network` are NOT built with it: offline,
 * RTDB does not reject (reads stay pending, writes are queued), so such an error is abnormal and
 * keeps its `error` event.
 */
class ExpectedNetworkError extends SessionShareError {
  /**
   * @param message - Error message (no personal data)
   * @param reporting - How the failure is reported to the crash reporter
   */
  constructor(message: string, public readonly reporting: ExpectedFailureReporting) {
    super(message, 'network');
  }
}

/**
 * Firebase implementation of the ISessionShareService port.
 *
 * @param authService - [ADDED] Anonymous identity, awaited before every database access
 * @param crashReporter - Optional crash reporter (Sentry)
 *
 * @example
 *   const service = new FirebaseSessionShareService(authService, crashReporter);
 *   const { link } = await service.createSharedSession(session, 'guest');
 */
export class FirebaseSessionShareService implements ISessionShareService {
  // [MODIFIED] Anonymous Auth — the identity service is injected first (required dependency).
  constructor(
    private readonly authService: IAnonymousAuthService,
    private readonly crashReporter?: ICrashReporter,
  ) {}

  /**
   * [FIXED] "Échecs `network` attendus envoyés à Sentry (F5, bruit)": errors already reported.
   * `mapError` returns a `SessionShareError` unchanged, so an error reported where it is built
   * (e.g. `invalid_data` in `parseSession`) used to be reported a second time by the caller's
   * catch (`fetchSharedSession`). Weak references: nothing is retained once the error is dropped.
   */
  private readonly reported = new WeakSet<SessionShareError>();

  /**
   * Publishes the current session (meta + members) to Firebase.
   *
   * @param session - Shared session to publish
   * @param ownerType - Owner type
   * @returns Identifier, deep link and expiration date
   * @throws {SessionShareError} If the publish fails
   */
  async createSharedSession(
    session: SharedSession,
    ownerType: SharedSessionOwnerType,
  ): Promise<CreateSharedSessionResult> {
    try {
      // [ADDED] Anonymous Auth — the creator's uid becomes the session owner (meta.ownerUid) and
      // stamps every member written here, the owner's friends included (they have no app).
      const uid = await this.authService.ensureSignedIn();
      const sessionId = session.sessionId;

      // [MODIFIED] Anonymous Auth — one path per member (`members/{memberId}`) instead of a
      // single `members` object: RTDB grants a write only through a `.write` rule at the written
      // path or above, and `members` itself has none (only `members/$memberId` does). The
      // session level no longer grants creation (only the owner's deletion), so writing the
      // whole `members` object would be refused.
      const updates: Record<string, unknown> = {
        // ownerUid set last: it overrides any value carried by the input meta.
        [META_NODE]: { ...session.meta, ownerType, ownerUid: uid },
      };
      for (const member of session.members) {
        updates[`${MEMBERS_NODE}/${member.memberId}`] = this.serializeMember(member, uid);
      }

      // Atomic multi-path write: meta + each member. Does NOT touch the participants sub-node
      // (F4 live positions) — update() only replaces the paths provided.
      await update(ref(this.db(), this.sessionPath(sessionId)), updates);

      console.log(
        `[INFO][FirebaseSessionShareService][createSharedSession][?][${this.timestamp()}] ` +
          `Shared session created | members: ${session.members.length} | ownerType: ${ownerType}`,
      );

      return {
        sessionId,
        link: buildShareLink(sessionId),
        expiresAt: session.meta.expiresAt,
      };
    } catch (error: unknown) {
      const mapped = this.mapError(error, 'createSharedSession');
      this.report(mapped);
      throw mapped;
    }
  }

  /**
   * Adds a member (start point) to the shared session.
   *
   * @param sessionId - Session identifier
   * @param member - Member to add
   * @throws {SessionShareError} If the add fails
   */
  async joinSharedSession(sessionId: string, member: SharedSessionMember): Promise<void> {
    try {
      // [ADDED] Anonymous Auth — the joining member's node is tied to its own uid.
      const uid = await this.authService.ensureSignedIn();
      // [MODIFIED] `memberUids` index (ADR-019) — the member node and its index entry
      // (`memberUids/{uid}` = memberId) go in one multi-path update: the rules accept the entry
      // only if the member node it names carries the same uid, and only an indexed member (or
      // the owner) may then update the midpoint.
      await update(ref(this.db(), this.sessionPath(sessionId)), {
        [`${MEMBERS_NODE}/${member.memberId}`]: this.serializeMember(member, uid),
        [`${MEMBER_UIDS_NODE}/${uid}`]: member.memberId,
      });

      console.log(
        `[INFO][FirebaseSessionShareService][joinSharedSession][?][${this.timestamp()}] ` +
          'Member added to shared session',
      );
    } catch (error: unknown) {
      const mapped = this.mapError(error, 'joinSharedSession');
      this.report(mapped);
      throw mapped;
    }
  }

  /**
   * Reads the current state of a shared session once.
   *
   * @param sessionId - Session identifier
   * @returns Validated shared session, or null if absent
   * @throws {SessionShareError} If the read fails
   */
  async fetchSharedSession(sessionId: string): Promise<SharedSession | null> {
    try {
      // [ADDED] Anonymous Auth — reads are reserved to signed-in clients.
      await this.authService.ensureSignedIn();
      const snapshot = await get(ref(this.db(), this.sessionPath(sessionId)));
      const parsed = this.parseSession(sessionId, snapshot.val());

      console.log(
        `[INFO][FirebaseSessionShareService][fetchSharedSession][?][${this.timestamp()}] ` +
          `Fetched shared session | found: ${parsed !== null}`,
      );

      return parsed;
    } catch (error: unknown) {
      const mapped = this.mapError(error, 'fetchSharedSession');
      this.report(mapped);
      throw mapped;
    }
  }

  /**
   * Subscribes to a shared session's changes (meta + members).
   *
   * [MODIFIED] A failure after this method has returned (anonymous sign-in refused, listener
   * cancelled by the server, listener that could not be attached) is mapped, logged, reported to
   * the crash reporter and passed to `onError`: once per subscription, and never after
   * unsubscribing. No new attempt is made here.
   *
   * @param sessionId - Session identifier
   * @param onUpdate - Handler called on each change
   * @param onError - [ADDED] Optional handler called once if the subscription fails afterwards
   * @returns Unsubscribe function
   * @throws {SessionShareError} If the subscription cannot be established
   */
  subscribeToSharedSession(
    sessionId: string,
    onUpdate: SharedSessionUpdateHandler,
    onError?: SharedSessionErrorHandler,
  ): SessionShareUnsubscribe {
    // [MODIFIED] Anonymous Auth: the database reference is built synchronously (a missing
    // Firebase configuration still throws here), but the listener is only attached once the
    // anonymous identity is available. Unsubscribing before that cancels the pending attachment;
    // a sign-in failure goes through the same path as a subscription refused by Firebase (mapped
    // to `auth_unavailable`, logged, reported, passed to `onError`).
    let sessionRef: ReturnType<typeof ref>;
    try {
      sessionRef = ref(this.db(), this.sessionPath(sessionId));
    } catch (error: unknown) {
      throw this.mapError(error, 'subscribeToSharedSession');
    }

    let cancelled = false;
    let failed = false;
    let detach: (() => void) | null = null;

    // [ADDED] "Abonnement dont la connexion anonyme échoue": the failure used to be reported only,
    // and the screen kept waiting for updates that would never come. It is now passed to
    // `onError` too, once per subscription (a listener cancelled by the server is dead, nothing
    // follows), and dropped once the caller has unsubscribed. Still reported once, as before.
    const fail = (error: unknown): void => {
      if (cancelled || failed) {
        return;
      }
      failed = true;
      const mapped = this.mapError(error, 'subscribeToSharedSession');
      this.report(mapped);
      onError?.(mapped);
    };

    const attach = (): void => {
      if (cancelled) {
        return;
      }
      try {
        detach = onValue(
          sessionRef,
          (snapshot) => {
            // External data → strict Zod validation (TS-004)
            onUpdate(this.parseSession(sessionId, snapshot.val()));
          },
          (error) => {
            // cancelCallback: listener refused or cut by the server (e.g. permission_denied)
            fail(error);
          },
        );
        console.log(
          `[INFO][FirebaseSessionShareService][subscribeToSharedSession][?][${this.timestamp()}] ` +
            'Subscribed to shared session',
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
        `[INFO][FirebaseSessionShareService][subscribeToSharedSession][?][${this.timestamp()}] ` +
          'Unsubscribed from shared session',
      );
    };
  }

  /**
   * Updates the recomputed midpoint in the meta.
   *
   * @param sessionId - Session identifier
   * @param midpoint - Midpoint coordinates
   * @param radius - Zone radius in meters
   * @throws {SessionShareError} If the update fails
   */
  async updateMidpoint(sessionId: string, midpoint: Coordinates, radius: number): Promise<void> {
    try {
      // [ADDED] Anonymous Auth — meta writes are reserved to signed-in clients.
      await this.authService.ensureSignedIn();
      const metaRef = ref(this.db(), this.metaPath(sessionId));
      await update(metaRef, {
        midpoint: { latitude: midpoint.latitude, longitude: midpoint.longitude },
        midpointRadius: radius,
      });

      // ⚠️ GDPR: log WITHOUT raw coordinates
      console.log(
        `[INFO][FirebaseSessionShareService][updateMidpoint][?][${this.timestamp()}] ` +
          `Midpoint updated | radius: ${Math.round(radius)}m`,
      );
    } catch (error: unknown) {
      const mapped = this.mapError(error, 'updateMidpoint');
      this.report(mapped);
      throw mapped;
    }
  }

  /**
   * Removes one member node (members/{memberId}) from the shared session
   * (GDPR: the member's start point is an exact address).
   *
   * Best-effort, **never rejects** (port contract): on failure the error is
   * mapped, logged and reported to the crash reporter, then swallowed.
   * Removing an absent node is a no-op on RTDB (idempotent). [MODIFIED] The
   * `members/$memberId` rule allows this removal to the client whose uid is
   * stored in the node (the member who just wrote it) and to the owner.
   * [MODIFIED] Also removes the caller's `memberUids/{uid}` index entry (ADR-019).
   *
   * @param sessionId - Session identifier
   * @param memberId - Member identifier
   * @returns A promise that never rejects (pending while offline, see the port)
   */
  async removeMember(sessionId: string, memberId: string): Promise<void> {
    try {
      // [ADDED] Anonymous Auth — a sign-in failure is swallowed below like any other failure.
      const uid = await this.authService.ensureSignedIn();
      // [MODIFIED] `memberUids` index (ADR-019) — the member node and the caller's index entry go
      // in one multi-path update, so that the index never outlives the member it names. The
      // entry is keyed by the caller's uid: when this uid joined twice, it now names the newer
      // member, and removing the older one also removes the entry (accepted, ADR-019).
      await update(ref(this.db(), this.sessionPath(sessionId)), {
        [`${MEMBERS_NODE}/${memberId}`]: null,
        [`${MEMBER_UIDS_NODE}/${uid}`]: null,
      });
      console.log(
        `[INFO][FirebaseSessionShareService][removeMember][?][${this.timestamp()}] ` +
          'Member removed from shared session (GDPR)',
      );
    } catch (error: unknown) {
      const mapped = this.mapError(error, 'removeMember');
      // Cleanup must never break the caller's flow: log + report without throwing.
      console.warn(
        `[WARN][FirebaseSessionShareService][removeMember][?][${this.timestamp()}] ` +
          `Failed to remove member (best-effort) | code: ${mapped.code}`,
      );
      try {
        this.report(mapped);
      } catch {
        // Reporting must not make removeMember reject: the port promises that
        // removeMember never rejects, so a crash reporter failure is swallowed.
      }
    }
  }

  /**
   * [ADDED] Writes the caller's `memberUids/{uid}` index entry alone (ADR-019), for a member who
   * joined before the index existed (see the port's TSDoc).
   *
   * Best-effort, **never rejects** (port contract): on failure the error is mapped, logged and
   * reported to the crash reporter, then swallowed. The `memberUids/$uid` rule accepts the entry
   * only if `members/{memberId}` carries the caller's uid: on a session deleted meanwhile the
   * member node is gone, so the write is refused and no orphan entry is left.
   *
   * @param sessionId - Session identifier
   * @param memberId - Identifier of the caller's existing member node
   * @returns A promise that never rejects (pending while offline, see the port)
   */
  async indexMember(sessionId: string, memberId: string): Promise<void> {
    try {
      const uid = await this.authService.ensureSignedIn();
      await update(ref(this.db(), this.sessionPath(sessionId)), {
        [`${MEMBER_UIDS_NODE}/${uid}`]: memberId,
      });
      console.log(
        `[INFO][FirebaseSessionShareService][indexMember][?][${this.timestamp()}] ` +
          'Member index entry written',
      );
    } catch (error: unknown) {
      const mapped = this.mapError(error, 'indexMember');
      // The join goes on whatever happens here: log + report without throwing.
      console.warn(
        `[WARN][FirebaseSessionShareService][indexMember][?][${this.timestamp()}] ` +
          `Failed to write member index entry (best-effort) | code: ${mapped.code}`,
      );
      try {
        this.report(mapped);
      } catch {
        // Reporting must not make indexMember reject: the port promises that it never rejects.
      }
    }
  }

  /**
   * [ADDED] Checks the client's connection state (`.info/connected`) before a join writes
   * anything (see the port's TSDoc). No sign-in: the connection state is not session data.
   *
   * @throws {SessionShareError} `network` when offline, or the mapped Firebase error if the
   *         connection state cannot be read
   */
  async ensureConnected(): Promise<void> {
    try {
      // [FIXED] "Échecs `network` attendus envoyés à Sentry (F5, bruit)": the offline refusal is
      // still reported (a join refused offline is worth seeing), lowered to `warning`.
      await this.assertConnected(this.db(), 'Offline, join not attempted', 'warning');
    } catch (error: unknown) {
      const mapped = this.mapError(error, 'ensureConnected');
      this.report(mapped);
      throw mapped;
    }
  }

  /**
   * Deletes the whole shared session (GDPR — end of session).
   *
   * [FIXED] Offline, RTDB queues `remove()` and its promise never settles. The connection state is
   * read first (`.info/connected`): offline, the deletion is rejected right away with `network`,
   * without queueing anything. Online, `remove()` races against {@link DELETE_SESSION_TIMEOUT_MS};
   * past that delay it is rejected with `network` too (the removal may still be applied later, see
   * the port's TSDoc).
   *
   * @param sessionId - Session identifier
   * @throws {SessionShareError} `network` when offline or after the timeout, or the mapped
   *         Firebase error if the removal fails
   */
  async deleteSharedSession(sessionId: string): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // [ADDED] Anonymous Auth — the rules only let the owner (meta.ownerUid) delete the session.
      await this.authService.ensureSignedIn();
      const db = this.db();
      // [MODIFIED] Same connection check as `ensureConnected` (shared helper).
      // [FIXED] "Échecs `network` attendus envoyés à Sentry (F5, bruit)": ending a session offline
      // is an ordinary outcome, left as a breadcrumb only (no event).
      await this.assertConnected(db, 'Offline, shared session not deleted', 'breadcrumb');

      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          // [FIXED] "Échecs `network` attendus envoyés à Sentry (F5, bruit)": still reported (a
          // server that does not answer within the delay is worth seeing), lowered to `warning`.
          reject(new ExpectedNetworkError('Shared session deletion timed out', 'warning'));
        }, DELETE_SESSION_TIMEOUT_MS);
      });
      await Promise.race([remove(ref(db, this.sessionPath(sessionId))), timeout]);
      console.log(
        `[INFO][FirebaseSessionShareService][deleteSharedSession][?][${this.timestamp()}] ` +
          'Shared session removed (GDPR)',
      );
    } catch (error: unknown) {
      const mapped = this.mapError(error, 'deleteSharedSession');
      this.report(mapped);
      throw mapped;
    } finally {
      // Cleared on every path: success, Firebase failure, offline and timeout.
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }

  /**
   * Serializes a member for Firebase (without memberId, which is the key).
   *
   * @param member - Member to serialize
   * @param uid - [ADDED] uid of the writing client, immutable owner of the node (rules); any
   *              `uid` carried by the input member is ignored
   * @returns Firebase object
   */
  private serializeMember(member: SharedSessionMember, uid: string): Record<string, unknown> {
    return {
      uid,
      displayName: member.displayName,
      ...(member.avatarId !== undefined && { avatarId: member.avatarId }),
      startLocation: {
        latitude: member.startLocation.latitude,
        longitude: member.startLocation.longitude,
        formattedAddress: member.startLocation.formattedAddress,
      },
    };
  }

  /**
   * Validates and maps a raw session node's content into a SharedSession.
   *
   * The memberId (Firebase key) is re-injected into each member before Zod
   * validation (TS-004). Returns null if the node is absent.
   *
   * @param sessionId - Session identifier
   * @param raw - Raw snapshot value (unknown)
   * @returns Validated shared session, or null
   * @throws {SessionShareError} Code `invalid_data` if the meta is invalid
   */
  private parseSession(sessionId: string, raw: unknown): SharedSession | null {
    if (raw === null || typeof raw !== 'object') {
      return null;
    }

    // Justified cast: the guard above ruled out null and non-objects. The
    // values read next go through a Zod schema before any use (TS-004).
    const node = raw as Record<string, unknown>;
    // A session without meta is not a valid shared session (it may only have
    // F4 `participants`) → it is considered absent on the sharing side.
    if (node[META_NODE] === undefined || node[META_NODE] === null) {
      return null;
    }

    const membersRaw = node[MEMBERS_NODE];
    const members: Array<Record<string, unknown>> = [];
    if (membersRaw !== null && typeof membersRaw === 'object') {
      // Justified cast: membersRaw has just been guarded as a non-null object;
      // Firebase stores members as a dictionary keyed by memberId.
      for (const [memberId, value] of Object.entries(membersRaw as Record<string, unknown>)) {
        if (value !== null && typeof value === 'object') {
          // Justified cast: value guarded as a non-null object just above; the
          // actual shape is validated by the Zod schema below (TS-004).
          members.push({ memberId, ...(value as Record<string, unknown>) });
        }
      }
    }

    const candidate = { sessionId, meta: node[META_NODE], members };
    const parsed = SharedSessionSchema.safeParse(candidate);
    if (!parsed.success) {
      const mapped = new SessionShareError(
        'Invalid shared session data',
        'invalid_data',
        parsed.error,
      );
      console.error(
        `[ERROR][FirebaseSessionShareService][parseSession][?][${this.timestamp()}] ` +
          'Invalid shared session data (Zod)',
      );
      this.report(mapped);
      throw mapped;
    }

    return parsed.data;
  }

  /**
   * [ADDED] Rejects with `network` when the client is offline, so nothing gets queued. Shared by
   * `ensureConnected` (join) and `deleteSharedSession`.
   *
   * One-shot read: RNFirebase whitelists `.info/connected` as a ref path, and `get` is a single
   * `once('value')` on it, which returns the client's current connection state.
   *
   * @param db - Database instance
   * @param offlineMessage - Message of the `network` error thrown when offline (no personal data)
   * @param offlineReporting - [ADDED] How the offline refusal is reported (expected failure)
   * @throws {SessionShareError} `network` when offline; the raw Firebase error if the read fails
   */
  private async assertConnected(
    db: ReturnType<typeof getDatabase>,
    offlineMessage: string,
    offlineReporting: ExpectedFailureReporting,
  ): Promise<void> {
    const connected = await get(ref(db, CONNECTED_INFO_PATH));
    if (connected.val() !== true) {
      throw new ExpectedNetworkError(offlineMessage, offlineReporting);
    }
  }

  /**
   * Gets the Database instance (throws if Firebase not configured).
   *
   * Explicitly targets the RTDB instance via its URL (`FIREBASE_DATABASE_URL`,
   * europe-west1 region); falls back without URL when absent (tests/CI).
   * See F4.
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
   * Path of a session node.
   *
   * @param sessionId - Session identifier
   * @returns Firebase path
   */
  private sessionPath(sessionId: string): string {
    return `${SESSIONS_NODE}/${sessionId}`;
  }

  /**
   * Path of a session's meta node.
   *
   * @param sessionId - Session identifier
   * @returns Firebase path
   */
  private metaPath(sessionId: string): string {
    return `${this.sessionPath(sessionId)}/${META_NODE}`;
  }

  /**
   * Maps a Firebase / unknown error to a typed SessionShareError.
   *
   * @param error - Original error
   * @param fn - Calling function name (for the log)
   * @returns Typed SessionShareError
   */
  private mapError(error: unknown, fn: string): SessionShareError {
    if (error instanceof SessionShareError) {
      return error;
    }
    const message = error instanceof Error ? error.message : String(error);
    const lower = message.toLowerCase();

    let code: SessionShareErrorCode = 'unknown';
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
      `[ERROR][FirebaseSessionShareService][${fn}][?][${this.timestamp()}] ` +
        `Share error | code: ${code}`,
    );

    return new SessionShareError(message, code, error);
  }

  /**
   * Reports an error to the crash reporter (tag feature: share).
   *
   * [ADDED] Anonymous Auth: `auth_unavailable` is not reported again, the identity adapter has
   * already reported the sign-in failure.
   *
   * [FIXED] "Échecs `network` attendus envoyés à Sentry (F5, bruit)": an error is reported once
   * (see {@link reported}), and an {@link ExpectedNetworkError} is reported as it asks: a
   * breadcrumb, or an event at the `warning` level. Every other error keeps its `error` event.
   *
   * @param error - Typed error to report
   */
  private report(error: SessionShareError): void {
    if (error.code === 'auth_unavailable' || this.reported.has(error)) {
      return;
    }
    this.reported.add(error);
    if (error instanceof ExpectedNetworkError && error.reporting === 'breadcrumb') {
      this.crashReporter?.addBreadcrumb({
        message: error.message,
        category: 'share',
        level: 'info',
        data: { code: error.code },
      });
      return;
    }
    this.crashReporter?.captureException(error, {
      tags: { feature: 'share' },
      extra: { code: error.code },
      ...(error instanceof ExpectedNetworkError ? { level: 'warning' as const } : {}),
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
