/**
 * @file joinEligibility.test.ts
 * @description Unit tests for the shared join eligibility rules (F5, "Jonction vérifiée avant le
 *              choix du point de départ").
 *
 *              Covers: every refusal code (not_found, expired, closed, full), the eligible case,
 *              the expiration boundary (`now === expiresAt` is expired, one ms before is not), the
 *              rule order (the first failing rule wins), a member already present in a full
 *              session (eligible with its id, `full` without it), and the typed error built from a
 *              refusal code.
 *
 * @module services/domain/sharing/joinEligibility.test
 */

// [ADDED] F5 — joinEligibility unit tests
import {
  SHARE_TTL_GUEST_MS,
  type SharedSession,
  type SharedSessionMember,
} from '@entities/SharedSession';
import { SessionShareError } from '@services/domain/sharing/ISessionShareService';
import {
  MAX_SHARED_SESSION_MEMBERS,
  evaluateJoinEligibility,
  toJoinIneligibilityError,
  type JoinIneligibilityCode,
} from '@services/domain/sharing/joinEligibility';

const NOW = 1_700_000_000_000;
const SESSION_ID = 'session-001';

const makeMember = (id: string): SharedSessionMember => ({
  memberId: id,
  displayName: `User ${id}`,
  startLocation: { latitude: 48.8566, longitude: 2.3522, formattedAddress: `Address ${id}` },
});

const makeShared = (
  members: SharedSessionMember[] = [makeMember('a')],
  metaOverrides: Partial<SharedSession['meta']> = {},
): SharedSession => ({
  sessionId: SESSION_ID,
  meta: {
    createdAt: NOW - 1000,
    expiresAt: NOW + SHARE_TTL_GUEST_MS,
    ownerType: 'guest',
    status: 'open',
    ...metaOverrides,
  },
  members,
});

/** Roster at the maximum size, member ids 'm0'…'m4' */
const fullRoster = (): SharedSessionMember[] =>
  Array.from({ length: MAX_SHARED_SESSION_MEMBERS }, (_, index) => makeMember(`m${index}`));

describe('evaluateJoinEligibility', () => {
  it('caps a session at 5 members', () => {
    expect(MAX_SHARED_SESSION_MEMBERS).toBe(5);
  });

  // ─── Eligible ─────────────────────────────────────────────
  describe('eligible', () => {
    it('accepts an open, unexpired session with room left, for a new member', () => {
      const session = makeShared();

      const result = evaluateJoinEligibility(session, NOW, 'newcomer');

      expect(result).toEqual({ eligible: true, session, alreadyMember: false });
    });

    it('returns the very session it checked', () => {
      const session = makeShared();

      const result = evaluateJoinEligibility(session, NOW, 'newcomer');

      expect(result.eligible && result.session).toBe(session);
    });

    it('accepts a session without memberId (alreadyMember false)', () => {
      const session = makeShared();

      expect(evaluateJoinEligibility(session, NOW)).toEqual({
        eligible: true,
        session,
        alreadyMember: false,
      });
    });

    it('flags a member already present (alreadyMember true)', () => {
      const session = makeShared([makeMember('a'), makeMember('b')]);

      expect(evaluateJoinEligibility(session, NOW, 'b')).toEqual({
        eligible: true,
        session,
        alreadyMember: true,
      });
    });

    it('accepts a new member when the roster has one seat left (limit - 1)', () => {
      const session = makeShared(fullRoster().slice(0, MAX_SHARED_SESSION_MEMBERS - 1));

      expect(evaluateJoinEligibility(session, NOW, 'newcomer').eligible).toBe(true);
    });

    it('accepts a session that expires one ms after now (boundary)', () => {
      const session = makeShared(undefined, { expiresAt: NOW + 1 });

      expect(evaluateJoinEligibility(session, NOW, 'newcomer').eligible).toBe(true);
    });

    it('accepts an empty roster', () => {
      const session = makeShared([]);

      expect(evaluateJoinEligibility(session, NOW, 'newcomer')).toEqual({
        eligible: true,
        session,
        alreadyMember: false,
      });
    });
  });

  // ─── Refusals ─────────────────────────────────────────────
  describe('refusals', () => {
    it('refuses a missing session with not_found', () => {
      expect(evaluateJoinEligibility(null, NOW, 'newcomer')).toEqual({
        eligible: false,
        code: 'not_found',
      });
    });

    it('refuses a session past its expiration with expired', () => {
      const session = makeShared(undefined, { expiresAt: NOW - 1 });

      expect(evaluateJoinEligibility(session, NOW, 'newcomer')).toEqual({
        eligible: false,
        code: 'expired',
      });
    });

    it('refuses a session whose expiration equals now with expired (boundary)', () => {
      const session = makeShared(undefined, { expiresAt: NOW });

      expect(evaluateJoinEligibility(session, NOW, 'newcomer')).toEqual({
        eligible: false,
        code: 'expired',
      });
    });

    it('refuses a closed session with closed', () => {
      const session = makeShared(undefined, { status: 'closed' });

      expect(evaluateJoinEligibility(session, NOW, 'newcomer')).toEqual({
        eligible: false,
        code: 'closed',
      });
    });

    it('refuses a new member when the roster is at the maximum with full', () => {
      const session = makeShared(fullRoster());

      expect(evaluateJoinEligibility(session, NOW, 'newcomer')).toEqual({
        eligible: false,
        code: 'full',
      });
    });

    it('refuses a roster above the maximum with full (defensive)', () => {
      const session = makeShared([...fullRoster(), makeMember('extra')]);

      expect(evaluateJoinEligibility(session, NOW, 'newcomer')).toEqual({
        eligible: false,
        code: 'full',
      });
    });
  });

  // ─── Member already present in a full session ─────────────
  describe('member already present in a full session', () => {
    it('is eligible with its memberId (joining again is idempotent)', () => {
      const session = makeShared(fullRoster());

      expect(evaluateJoinEligibility(session, NOW, 'm4')).toEqual({
        eligible: true,
        session,
        alreadyMember: true,
      });
    });

    it('is refused as full without memberId (it cannot be recognised)', () => {
      const session = makeShared(fullRoster());

      expect(evaluateJoinEligibility(session, NOW)).toEqual({
        eligible: false,
        code: 'full',
      });
    });

    it('is still refused as expired: being a member does not bypass the expiration', () => {
      const session = makeShared(fullRoster(), { expiresAt: NOW });

      expect(evaluateJoinEligibility(session, NOW, 'm0')).toEqual({
        eligible: false,
        code: 'expired',
      });
    });

    it('is still refused as closed: being a member does not bypass the status', () => {
      const session = makeShared(fullRoster(), { status: 'closed' });

      expect(evaluateJoinEligibility(session, NOW, 'm0')).toEqual({
        eligible: false,
        code: 'closed',
      });
    });
  });

  // ─── Rule order ───────────────────────────────────────────
  describe('rule order (first failing rule wins)', () => {
    it('reports expired before closed and full', () => {
      const session = makeShared(fullRoster(), { expiresAt: NOW - 1, status: 'closed' });

      expect(evaluateJoinEligibility(session, NOW, 'newcomer')).toEqual({
        eligible: false,
        code: 'expired',
      });
    });

    it('reports closed before full', () => {
      const session = makeShared(fullRoster(), { status: 'closed' });

      expect(evaluateJoinEligibility(session, NOW, 'newcomer')).toEqual({
        eligible: false,
        code: 'closed',
      });
    });
  });
});

describe('toJoinIneligibilityError', () => {
  it.each<[JoinIneligibilityCode, string]>([
    ['not_found', 'Shared session not found'],
    ['expired', 'Shared session has expired'],
    ['closed', 'Shared session is closed'],
    ['full', 'Shared session is full'],
  ])('builds a SessionShareError with code %s', (code, message) => {
    const error = toJoinIneligibilityError(code);

    expect(error).toBeInstanceOf(SessionShareError);
    expect(error.code).toBe(code);
    expect(error.message).toBe(message);
  });
});
