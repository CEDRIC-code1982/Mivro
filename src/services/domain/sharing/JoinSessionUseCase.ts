/**
 * @file JoinSessionUseCase.ts
 * @description F5 use case — join a shared session via a deep link.
 *
 *              Orchestrates:
 *              1. fetches the shared session (`ISessionShareService` port)
 *              2. **checks eligibility** (not found, expired, closed, full) through the
 *                 shared pure rules of `joinEligibility` (also used by `checkEligibility`)
 *              3. adds the current user as a `member` (start point), unless
 *                 already present; [ADDED] an already-present member only gets
 *                 its `memberUids` index entry written again (ADR-019)
 *              4. **re-reads the real roster** (anti "lost update" on concurrent
 *                 join); if the session is gone by then, removes the member
 *                 just written (new member only) and throws `not_found`
 *              5. recomputes the midpoint (`CalculateMidpointUseCase`) from the
 *                 `members[].startLocation` and writes it into the meta; if
 *                 that write fails, re-reads the session: gone → same removal
 *                 and `not_found` as step 4; still there (or re-read failed) →
 *                 rethrows the original `updateMidpoint` error
 *              6. returns the up-to-date shared session (the presentation
 *                 switches the local session to "shared" mode)
 *
 *              [ADDED] Join guard (ERR-003): `ensureConnected` runs between steps 2 and 3,
 *              after the fetch has reopened an idle connection, so a join attempted
 *              offline fails with `network` and queues no write. The whole join, and `checkEligibility`, fail with `network` after
 *              `JOIN_TIMEOUT_MS`; the join steps still pending then write nothing more,
 *              and a new member whose write was issued is removed (`removeMember`).
 *
 *              The midpoint recomputation reuses `CalculateMidpointUseCase`:
 *              members are mapped to synthetic `Participant`s (the use case
 *              only reads `startLocation.coordinates`).
 *
 *              No infrastructure nor presentation dependency (dependency
 *              rule). Receives the ports through constructor injection.
 *
 * @module services/domain/sharing/JoinSessionUseCase
 */

// [ADDED] F5 — JoinSessionUseCase use case
import type { Participant } from '@entities/MidpointSession';
import type { SharedSession, SharedSessionMember } from '@entities/SharedSession';
import { CalculateMidpointUseCase } from '@services/domain/midpoint/CalculateMidpointUseCase';
import {
  SessionShareError,
  type ISessionShareService,
} from '@services/domain/sharing/ISessionShareService';
import {
  evaluateJoinEligibility,
  toJoinIneligibilityError,
  type JoinEligibility,
} from '@services/domain/sharing/joinEligibility'; // [ADDED] shared eligibility rules

/**
 * JoinSession use case input.
 */
export interface JoinSessionInput {
  /** Shared session id (extracted from the deep link) */
  readonly sessionId: string;
  /** Member to add (current user + their start point) */
  readonly member: SharedSessionMember;
  /** Reference timestamp (epoch ms) — injectable for tests */
  readonly now?: number;
}

/**
 * [ADDED] Input of the eligibility check run before the start point choice.
 */
export interface CheckJoinEligibilityInput {
  /** Shared session id (extracted from the deep link) */
  readonly sessionId: string;
  /**
   * Id of the user who wants to join, if a profile exists (a member already present is not
   * refused as `full`)
   */
  readonly memberId?: string;
  /** Reference timestamp (epoch ms) — injectable for tests */
  readonly now?: number;
}

/**
 * [ADDED] Maximum duration of a join, and of the eligibility check, before it fails with
 * `network`. Offline or on a stalled connection, RTDB queues writes and their promises never
 * settle; past this delay the UI leaves its loading state. Same value as the session deletion
 * delay of the Firebase adapter.
 */
export const JOIN_TIMEOUT_MS = 15_000;

/**
 * [ADDED] Progress of one `execute` call, shared between the join steps and its timeout.
 */
interface JoinRun {
  /** Set by the timeout: the remaining steps must not write anything any more */
  timedOut: boolean;
  /** Whether the member write of a NEW member has been issued (it may still be queued) */
  memberWriteIssued: boolean;
}

/**
 * Maps a shared session member to a synthetic `Participant` for midpoint
 * computation (only coordinates are read by CalculateMidpointUseCase).
 *
 * @param member - Shared session member
 * @returns Synthetic participant
 */
const toSyntheticParticipant = (member: SharedSessionMember): Participant => ({
  id: member.memberId,
  displayName: member.displayName,
  ...(member.avatarId !== undefined && { avatarId: member.avatarId }),
  startLocation: {
    // Synthetic id, never persisted: only the coordinates are used
    id: '00000000-0000-0000-0000-000000000000',
    coordinates: {
      latitude: member.startLocation.latitude,
      longitude: member.startLocation.longitude,
    },
    formattedAddress: member.startLocation.formattedAddress,
  },
});

/**
 * Use case: joining a shared session (with midpoint recomputation).
 *
 * @param shareService - Injected sharing service
 * @param calculateMidpointUseCase - Midpoint computation use case
 *
 * @example
 *   const useCase = new JoinSessionUseCase(shareService, calculateMidpointUseCase);
 *   const shared = await useCase.execute({ sessionId, member });
 */
export class JoinSessionUseCase {
  constructor(
    private readonly shareService: ISessionShareService,
    private readonly calculateMidpointUseCase: CalculateMidpointUseCase,
  ) {}

  /**
   * Joins the session: checks expiration, adds the member, recomputes the
   * midpoint and returns the up-to-date shared session.
   *
   * @param input - sessionId + current member
   * @returns Up-to-date shared session (with the new member + midpoint)
   * @throws {SessionShareError} `not_found` if not found (including when the
   *         session is deleted between the first read and the re-read after
   *         the member write, or before the midpoint write: a failed
   *         `updateMidpoint` followed by a `null` re-read), `expired` if
   *         expired, `closed` if closed, `full` if full, or an error
   *         propagated from the port (a failed `updateMidpoint` on a session
   *         that still exists, or whose re-read fails, rethrows its own error);
   *         [ADDED] `network` when offline before the first write (`ensureConnected`), or after
   *         {@link JOIN_TIMEOUT_MS} without an answer
   */
  async execute(input: JoinSessionInput): Promise<SharedSession> {
    const run: JoinRun = { timedOut: false, memberWriteIssued: false };
    return this.withJoinTimeout(this.runJoin(input, run), () => {
      this.abandonTimedOutJoin(input, run);
    });
  }

  /**
   * [ADDED] Steps of `execute` (see its TSDoc), run under the join timeout. After every await,
   * `stopIfTimedOut` ends the run once the timeout has fired, so a join that resumes when the
   * connection comes back writes nothing more.
   *
   * @param input - sessionId + current member
   * @param run - Progress shared with the timeout
   * @returns Up-to-date shared session (with the new member + midpoint)
   * @throws {SessionShareError} See `execute`
   */
  private async runJoin(input: JoinSessionInput, run: JoinRun): Promise<SharedSession> {
    const { sessionId, member } = input;
    const now = input.now ?? Date.now();

    // 1. Fetch the shared session.
    const existing = await this.shareService.fetchSharedSession(sessionId);
    this.stopIfTimedOut(run);

    // 2. Check existence, expiration, status (GDPR: expirable links) and roster size.
    //    [MODIFIED] The rules live in `evaluateJoinEligibility`, shared with `checkEligibility`
    //    (the check run when the join screen opens). They are applied again here on purpose: the
    //    session can expire, close or fill up between that check and this join.
    //    [MINEUR 6] Typed `full` code (instead of `unknown`) → dedicated i18n message.
    //    Idempotence: a member already present is not refused as `full` and is not added again.
    const eligibility = evaluateJoinEligibility(existing, now, member.memberId);
    if (!eligibility.eligible) {
      throw toJoinIneligibilityError(eligibility.code);
    }
    const { alreadyMember } = eligibility;

    // [ADDED] Offline, stop before the first write: a write issued now would be queued and
    //    applied later, after the guest has seen the failure. Checked after the fetch, not
    //    before it: the native RTDB clients close an idle connection (no listener, read or write
    //    for about a minute) and only a server operation reopens it, so `.info/connected` read
    //    first could stay `false` for a guest who is online. The fetch reopens it; offline, the
    //    fetch either fails, stays pending until the timeout, or is served from the cache and
    //    this check fails with `network`.
    await this.shareService.ensureConnected();
    this.stopIfTimedOut(run);

    // 3. Add the member (collaborative start point).
    //    [MODIFIED] An already-present member is not written again, but its `memberUids/<uid>`
    //    index entry is (ADR-019): a member who joined before the index existed has none, and
    //    the rules would refuse its `updateMidpoint` below until the session expires. Best-effort
    //    (`indexMember` never rejects): on failure the midpoint update decides. Nothing to undo
    //    on a deleted session: the rules refuse an entry whose member node is gone.
    //    [ADDED] The flag is set before the call: the write is issued even if its promise stays
    //    pending (queued), and the timeout must then compensate it.
    if (alreadyMember) {
      await this.shareService.indexMember(sessionId, member.memberId);
    } else {
      run.memberWriteIssued = true;
      await this.shareService.joinSharedSession(sessionId, member);
    }
    this.stopIfTimedOut(run);

    // 4. [MAJEUR 4 — anti "lost update"] We RE-READ the real roster after our
    //    write, instead of locally recomposing `existing.members + member`.
    //    Two concurrent joins write under distinct `memberId` keys (write at
    //    the member node, not at the session node) → they do not overwrite
    //    each other; but the midpoint is a single value at the meta level. By
    //    re-reading the roster after the write, the midpoint we compute
    //    reflects ALL the members present (including those added by a
    //    concurrent join), and not a stale snapshot. The live subscription
    //    (point 1) keeps correcting it continuously on the presentation side
    //    anyway.
    //
    //    A `null` re-read means the session was deleted between step 1 and
    //    now: there is NO fallback on the local roster any more. Falling back
    //    would let `updateMidpoint` recreate `meta`, and our member write would
    //    survive as an orphan node holding the guest's exact address, which
    //    `purgeExpiredSessions` ignores (it only purges sessions whose meta
    //    says they expired). So we throw `not_found` without calling
    //    `updateMidpoint`, after a best-effort removal of the member node, for
    //    a new member only: an already-present member was not written by this
    //    call, so there is nothing of ours to remove. `removeMember` never
    //    rejects, so the guest always gets `not_found`.
    //    [MODIFIED] A deletion landing between this re-read and
    //    `updateMidpoint` below is no longer a residual window: since ADR-017,
    //    the RTDB rules require a complete `meta` (five fields, `ownerUid`
    //    included) on every `meta` write, so `updateMidpoint` on a deleted
    //    session cannot recreate it and is refused. That failure triggers the
    //    same cleanup (step 5).
    //    A re-read that fails (network) instead of returning `null` still
    //    propagates the port error: the session exists, there is no orphan.
    const refreshed = await this.shareService.fetchSharedSession(sessionId);
    this.stopIfTimedOut(run);
    if (refreshed === null) {
      return this.abortDeletedSessionJoin(sessionId, member.memberId, alreadyMember);
    }

    // 5. Recompute the midpoint from the real members' start points.
    const result = this.calculateMidpointUseCase.execute({
      participants: refreshed.members.map(toSyntheticParticipant),
    });
    // [ADDED] ADR-017: on a session deleted after the re-read above, the rules refuse this write
    //    (incomplete `meta`). Whatever the error code, we re-read the session: `null` → same
    //    cleanup and `not_found` as step 4; a session that still exists, or a re-read that fails
    //    itself → the ORIGINAL error is rethrown (the session exists or we cannot tell: no orphan
    //    to clean up).
    try {
      await this.shareService.updateMidpoint(sessionId, result.midpoint, result.radius);
    } catch (updateError: unknown) {
      let reread: SharedSession | null;
      try {
        reread = await this.shareService.fetchSharedSession(sessionId);
      } catch {
        throw updateError;
      }
      this.stopIfTimedOut(run);
      if (reread === null) {
        return this.abortDeletedSessionJoin(sessionId, member.memberId, alreadyMember);
      }
      throw updateError;
    }
    // [ADDED] A midpoint write that settles after the timeout: the caller already got `network`
    //    and the member was removed, so the join must not be logged as a success.
    this.stopIfTimedOut(run);

    console.log(
      `[INFO][JoinSessionUseCase][execute][?][${new Date().toISOString().slice(11, 19)}] ` +
        `Joined shared session | members: ${refreshed.members.length}`,
    );

    // 6. Up-to-date shared session returned to the presentation.
    return {
      ...refreshed,
      meta: {
        ...refreshed.meta,
        midpoint: result.midpoint,
        midpointRadius: result.radius,
      },
    };
  }

  /**
   * [ADDED] Races `work` against {@link JOIN_TIMEOUT_MS}. Past that delay, `onTimeout` runs once
   * and the returned promise rejects with `network`; `work` keeps running in the background (a
   * promise cannot be cancelled), so its own steps must check the timeout. The timer is cleared
   * on every outcome.
   *
   * @param work - Promise of the join or of the eligibility check
   * @param onTimeout - Optional cleanup run when the delay expires
   * @returns The result of `work` when it settles first
   * @throws {SessionShareError} `network` after the delay, or the error of `work`
   */
  private async withJoinTimeout<T>(work: Promise<T>, onTimeout?: () => void): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        onTimeout?.();
        reject(new SessionShareError('Join timed out', 'network'));
      }, JOIN_TIMEOUT_MS);
    });
    try {
      return await Promise.race([work, timeout]);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * [ADDED] Timeout of `execute`: marks the run as timed out, so the steps still pending write
   * nothing more when they resume, and removes the member node of a NEW member whose write was
   * already issued. RTDB applies queued writes in order, so this removal, issued after the
   * member write, undoes it when the connection comes back: no exact address is left in a
   * session the guest believes it did not join. An already-present member is never removed (this
   * call did not write it). `removeMember` is not awaited: offline, it stays pending like the
   * member write it undoes.
   *
   * Accepted limit: when the delay expires after `updateMidpoint` was issued, the midpoint may
   * still account for the removed member until the next recomputation.
   *
   * @param input - sessionId + current member
   * @param run - Progress shared with the join steps
   */
  private abandonTimedOutJoin(input: JoinSessionInput, run: JoinRun): void {
    run.timedOut = true;
    if (run.memberWriteIssued) {
      // Not awaited (fire-and-forget); the catch only guards a port that would break its contract.
      this.shareService.removeMember(input.sessionId, input.member.memberId).catch(() => undefined);
    }
    console.warn(
      `[WARN][JoinSessionUseCase][execute][?][${new Date().toISOString().slice(11, 19)}] ` +
        `Join timed out | memberRemoved: ${run.memberWriteIssued}`,
    );
  }

  /**
   * [ADDED] Ends a join step that resumes after the timeout: nothing must be written any more.
   * The error goes to a promise nobody awaits any longer (the caller already got `network`).
   *
   * @param run - Progress shared with the timeout
   * @throws {SessionShareError} `network` when the timeout has fired
   */
  private stopIfTimedOut(run: JoinRun): void {
    if (run.timedOut) {
      throw new SessionShareError('Join abandoned after timeout', 'network');
    }
  }

  /**
   * [ADDED] Ends a join whose session was deleted meanwhile (steps 4 and 5 of `execute`): removes
   * the member node just written, for a new member only (an already-present member was not written
   * by this call), then throws `not_found`. `removeMember` never rejects, so the guest always gets
   * `not_found`. The log carries no personal data.
   *
   * @param sessionId - Shared session id
   * @param memberId - Id of the joining member
   * @param alreadyMember - Whether the member was already in the roster before this join
   * @returns Never returns
   * @throws {SessionShareError} Always, with the `not_found` code
   */
  private async abortDeletedSessionJoin(
    sessionId: string,
    memberId: string,
    alreadyMember: boolean,
  ): Promise<never> {
    if (!alreadyMember) {
      await this.shareService.removeMember(sessionId, memberId);
    }
    console.warn(
      `[WARN][JoinSessionUseCase][execute][?][${new Date().toISOString().slice(11, 19)}] ` +
        `Shared session deleted while joining | memberRemoved: ${!alreadyMember}`,
    );
    throw new SessionShareError('Shared session deleted while joining', 'not_found');
  }

  /**
   * [ADDED] "Jonction vérifiée avant le choix du point de départ": reads the shared session and
   * applies the join eligibility rules, without writing anything. Run when the join screen opens,
   * so a guest is not asked for a start point to join a session that cannot be joined. `execute`
   * applies the same rules again at join time.
   *
   * @param input - sessionId + optional memberId
   * @returns The eligibility outcome (`eligible: false` with its code when it cannot be joined)
   * @throws {SessionShareError} Error propagated from the port when the read fails (network,
   *         invalid data…), or [ADDED] `network` after {@link JOIN_TIMEOUT_MS} without an answer:
   *         the caller decides what to do (the join screen lets the guest go on)
   */
  async checkEligibility(input: CheckJoinEligibilityInput): Promise<JoinEligibility> {
    const now = input.now ?? Date.now();
    // [ADDED] Same delay as the join: a read that never answers would keep the join screen on its
    // "checking" view. Read-only, so there is nothing to undo on timeout.
    const session = await this.withJoinTimeout(
      this.shareService.fetchSharedSession(input.sessionId),
    );
    return evaluateJoinEligibility(session, now, input.memberId);
  }
}
