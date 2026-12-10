/**
 * @file JoinSessionUseCase.test.ts
 * @description Unit tests for the JoinSessionUseCase (F5).
 *
 *              Covers: success (member added + midpoint recomputed), expired,
 *              not_found, closed, full (`full` code), idempotence (member already
 *              present), no start point (propagated through the provided member),
 *              error propagation, and a session deleted while joining (re-read
 *              returning `null` → best-effort `removeMember` for a new member,
 *              then `not_found` without `updateMidpoint`).
 *
 *              [ADDED] ADR-019: an already-present member gets its `memberUids` index entry
 *              written again (`indexMember`) before the re-read; a new member does not (the join
 *              writes it), and a refused midpoint still removes nothing.
 *
 *              [ADDED] ADR-017: a failed `updateMidpoint` triggers a third read; `null` → the same
 *              cleanup and `not_found` (whatever the error code), a session that still exists or a
 *              failing third read → the ORIGINAL `updateMidpoint` error is rethrown.
 *
 *              [ADDED] Eligibility check before the start point choice: `checkEligibility` reads
 *              the session once, never writes through the port, returns each refusal code and
 *              lets port errors propagate; a session that became ineligible between a successful
 *              check and the join is still refused by `execute` with its own code.
 *
 *              [ADDED] Join guard: offline (`ensureConnected`, checked after the first read)
 *              → `network` without any write; after `JOIN_TIMEOUT_MS` (fake timers) →
 *              `network`, no write after the delay, whichever step settles late, `removeMember` for a new member whose write was issued (never for an
 *              already-present member), timer cleared on every outcome; `checkEligibility`
 *              under the same delay.
 *
 *              ⚠️ The use case calls `fetchSharedSession` TWICE: before the add
 *              (validation) then after (re-read of the real roster, anti "lost
 *              update"). The mocks therefore return an UP-TO-DATE roster on the
 *              2nd call via `mockResolvedValueOnce` (1st = initial state, 2nd =
 *              post-write roster).
 *
 * @module services/domain/sharing/JoinSessionUseCase.test
 */

// [ADDED] F5 — JoinSessionUseCase unit tests
import { mock } from 'jest-mock-extended';
import {
  SHARE_TTL_GUEST_MS,
  type SharedSession,
  type SharedSessionMember,
} from '@entities/SharedSession';
import { CalculateMidpointUseCase } from '@services/domain/midpoint/CalculateMidpointUseCase';
import {
  SessionShareError,
  type ISessionShareService,
} from '@services/domain/sharing/ISessionShareService';
import { JOIN_TIMEOUT_MS, JoinSessionUseCase } from '@services/domain/sharing/JoinSessionUseCase';

const NOW = 1_700_000_000_000;
const SESSION_ID = 'session-001';

const makeMember = (id: string, lat = 48.8566, lng = 2.3522): SharedSessionMember => ({
  memberId: id,
  displayName: `User ${id}`,
  startLocation: { latitude: lat, longitude: lng, formattedAddress: `Adresse ${id}` },
});

const makeShared = (overrides: Partial<SharedSession> = {}): SharedSession => ({
  sessionId: SESSION_ID,
  meta: {
    createdAt: NOW - 1000,
    expiresAt: NOW + SHARE_TTL_GUEST_MS,
    ownerType: 'guest',
    status: 'open',
  },
  members: [makeMember('a', 48.0, 2.0)],
  ...overrides,
});

describe('JoinSessionUseCase', () => {
  let service: ReturnType<typeof mock<ISessionShareService>>;
  let calculateMidpoint: CalculateMidpointUseCase;
  let useCase: JoinSessionUseCase;

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'info').mockImplementation();
    jest.spyOn(console, 'warn').mockImplementation();
    service = mock<ISessionShareService>();
    service.joinSharedSession.mockResolvedValue(undefined);
    service.updateMidpoint.mockResolvedValue(undefined);
    service.removeMember.mockResolvedValue(undefined);
    calculateMidpoint = new CalculateMidpointUseCase();
    useCase = new JoinSessionUseCase(service, calculateMidpoint);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ─── Success ──────────────────────────────────────────────
  describe('success', () => {
    it('adds the new member then recomputes + persists the midpoint', async () => {
      const newMember = makeMember('b', 50.0, 4.0);
      // 1st fetch (validation): initial roster; 2nd fetch (re-read): up-to-date roster.
      service.fetchSharedSession
        .mockResolvedValueOnce(makeShared())
        .mockResolvedValueOnce(makeShared({ members: [makeMember('a', 48.0, 2.0), newMember] }));

      const result = await useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });

      expect(service.fetchSharedSession).toHaveBeenCalledTimes(2);
      expect(service.joinSharedSession).toHaveBeenCalledWith(SESSION_ID, newMember);
      expect(service.updateMidpoint).toHaveBeenCalledTimes(1);
      expect(result.members).toHaveLength(2);
      expect(result.members.map((m) => m.memberId)).toEqual(['a', 'b']);
      expect(result.meta.midpoint).toBeDefined();
      expect(result.meta.midpointRadius).toBeGreaterThan(0);
    });

    it('recomputes the midpoint from the refreshed roster (anti lost-update)', async () => {
      // A concurrent join added 'c' between our validation and our re-read:
      // the midpoint must reflect ALL the members present at the 2nd fetch
      // (a + b + c), not the stale snapshot (a) read at the 1st fetch.
      const newMember = makeMember('b', 50.0, 4.0);
      service.fetchSharedSession.mockResolvedValueOnce(makeShared()).mockResolvedValueOnce(
        makeShared({
          members: [makeMember('a', 48.0, 2.0), newMember, makeMember('c', 46.0, 6.0)],
        }),
      );

      const result = await useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });

      expect(result.members).toHaveLength(3);
      expect(result.members.map((m) => m.memberId)).toEqual(['a', 'b', 'c']);
      const expected = calculateMidpoint.execute({
        participants: result.members.map((m) => ({
          id: m.memberId,
          displayName: m.displayName,
          startLocation: {
            id: '00000000-0000-0000-0000-000000000000',
            coordinates: {
              latitude: m.startLocation.latitude,
              longitude: m.startLocation.longitude,
            },
            formattedAddress: m.startLocation.formattedAddress,
          },
        })),
      });
      expect(service.updateMidpoint).toHaveBeenCalledWith(
        SESSION_ID,
        expected.midpoint,
        expected.radius,
      );
    });

    it('persists the same midpoint that was recomputed', async () => {
      const newMember = makeMember('b', 50.0, 4.0);
      service.fetchSharedSession
        .mockResolvedValueOnce(makeShared())
        .mockResolvedValueOnce(makeShared({ members: [makeMember('a', 48.0, 2.0), newMember] }));
      const expected = calculateMidpoint.execute({
        participants: [
          {
            id: 'a',
            displayName: 'User a',
            startLocation: {
              id: '00000000-0000-0000-0000-000000000000',
              coordinates: { latitude: 48.0, longitude: 2.0 },
              formattedAddress: 'Adresse a',
            },
          },
          {
            id: 'b',
            displayName: 'User b',
            startLocation: {
              id: '00000000-0000-0000-0000-000000000000',
              coordinates: { latitude: 50.0, longitude: 4.0 },
              formattedAddress: 'Adresse b',
            },
          },
        ],
      });

      const result = await useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });

      expect(service.updateMidpoint).toHaveBeenCalledWith(
        SESSION_ID,
        expected.midpoint,
        expected.radius,
      );
      expect(result.meta.midpoint).toEqual(expected.midpoint);
    });

    it('returns the refreshed meta and members with the recomputed midpoint', async () => {
      // The 2nd fetch differs from the 1st on purpose (other ownerType,
      // createdAt and expiresAt, one more member): the result must be built
      // from the re-read, not from the validation snapshot.
      const newMember = makeMember('b', 50.0, 4.0);
      const refreshed = makeShared({
        meta: {
          createdAt: NOW - 5000,
          expiresAt: NOW + 2 * SHARE_TTL_GUEST_MS,
          ownerType: 'account',
          status: 'open',
        },
        members: [makeMember('a', 48.0, 2.0), newMember, makeMember('c', 46.0, 6.0)],
      });
      service.fetchSharedSession
        .mockResolvedValueOnce(makeShared())
        .mockResolvedValueOnce(refreshed);

      const result = await useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });

      const [, midpoint, radius] = service.updateMidpoint.mock.calls[0] ?? [];
      expect(result).toEqual({
        ...refreshed,
        meta: { ...refreshed.meta, midpoint, midpointRadius: radius },
      });
    });
  });

  // ─── Session deleted while joining ────────────────────────
  describe('session deleted while joining (re-read returns null)', () => {
    it('removes the new member, throws not_found and does not update the midpoint', async () => {
      const newMember = makeMember('b', 50.0, 4.0);
      service.fetchSharedSession.mockResolvedValueOnce(makeShared()).mockResolvedValueOnce(null);

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW }),
      ).rejects.toMatchObject({ code: 'not_found' });

      expect(service.joinSharedSession).toHaveBeenCalledWith(SESSION_ID, newMember);
      expect(service.removeMember).toHaveBeenCalledTimes(1);
      expect(service.removeMember).toHaveBeenCalledWith(SESSION_ID, 'b');
      expect(service.updateMidpoint).not.toHaveBeenCalled();
    });

    it('throws a SessionShareError instance', async () => {
      service.fetchSharedSession.mockResolvedValueOnce(makeShared()).mockResolvedValueOnce(null);

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: makeMember('b'), now: NOW }),
      ).rejects.toBeInstanceOf(SessionShareError);
    });

    it('does not remove an already-present member, but still throws not_found', async () => {
      // The member was not written by this call: there is nothing of ours to remove.
      service.fetchSharedSession
        .mockResolvedValueOnce(
          makeShared({ members: [makeMember('a', 48.0, 2.0), makeMember('b', 50.0, 4.0)] }),
        )
        .mockResolvedValueOnce(null);

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: makeMember('b', 50.0, 4.0), now: NOW }),
      ).rejects.toMatchObject({ code: 'not_found' });

      expect(service.joinSharedSession).not.toHaveBeenCalled();
      expect(service.removeMember).not.toHaveBeenCalled();
      expect(service.updateMidpoint).not.toHaveBeenCalled();
    });

    it('calls removeMember after the member write and the re-read', async () => {
      service.fetchSharedSession.mockResolvedValueOnce(makeShared()).mockResolvedValueOnce(null);

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: makeMember('b'), now: NOW }),
      ).rejects.toMatchObject({ code: 'not_found' });

      const [joinOrder] = service.joinSharedSession.mock.invocationCallOrder;
      const [, reReadOrder] = service.fetchSharedSession.mock.invocationCallOrder;
      const [removeOrder] = service.removeMember.mock.invocationCallOrder;
      expect(joinOrder).toBeLessThan(reReadOrder ?? 0);
      expect(reReadOrder).toBeLessThan(removeOrder ?? 0);
    });

    it('awaits removeMember before rejecting with not_found', async () => {
      // The removal is held pending: the use case must not settle until it resolves.
      let releaseRemoval: () => void = () => undefined;
      service.removeMember.mockImplementation(
        () =>
          new Promise<void>((resolve) => {
            releaseRemoval = resolve;
          }),
      );
      service.fetchSharedSession.mockResolvedValueOnce(makeShared()).mockResolvedValueOnce(null);
      let settled = false;

      const pending = useCase
        .execute({ sessionId: SESSION_ID, member: makeMember('b'), now: NOW })
        .finally(() => {
          settled = true;
        });
      await new Promise<void>((resolve) => setImmediate(resolve));

      expect(service.removeMember).toHaveBeenCalledTimes(1);
      expect(settled).toBe(false);

      releaseRemoval();
      await expect(pending).rejects.toMatchObject({ code: 'not_found' });
      expect(settled).toBe(true);
    });

    it('never reaches updateMidpoint nor a third read (step 4 non-regression)', async () => {
      service.fetchSharedSession.mockResolvedValueOnce(makeShared()).mockResolvedValueOnce(null);

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: makeMember('b'), now: NOW }),
      ).rejects.toMatchObject({ code: 'not_found' });

      expect(service.updateMidpoint).not.toHaveBeenCalled();
      expect(service.fetchSharedSession).toHaveBeenCalledTimes(2);
      expect(service.removeMember).toHaveBeenCalledTimes(1);
    });
  });

  // ─── Session deleted between the re-read and updateMidpoint (ADR-017) ───
  describe('updateMidpoint fails (session possibly deleted after the re-read)', () => {
    const newMember = makeMember('b', 50.0, 4.0);
    const rosterWithB = (): SharedSession =>
      makeShared({ members: [makeMember('a', 48.0, 2.0), newMember] });

    it('removes a new member, throws not_found and logs memberRemoved: true on a null re-read', async () => {
      const updateError = new SessionShareError('Permission denied', 'permission_denied');
      service.updateMidpoint.mockRejectedValueOnce(updateError);
      service.fetchSharedSession
        .mockResolvedValueOnce(makeShared())
        .mockResolvedValueOnce(rosterWithB())
        .mockResolvedValueOnce(null);

      const outcome = useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });

      await expect(outcome).rejects.toBeInstanceOf(SessionShareError);
      await expect(outcome).rejects.toMatchObject({ code: 'not_found' });
      await expect(outcome).rejects.not.toBe(updateError);
      expect(service.updateMidpoint).toHaveBeenCalledTimes(1);
      expect(service.fetchSharedSession).toHaveBeenCalledTimes(3);
      expect(service.removeMember).toHaveBeenCalledTimes(1);
      expect(service.removeMember).toHaveBeenCalledWith(SESSION_ID, 'b');
      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('memberRemoved: true'));
      // The removal follows the failed midpoint write and the third read.
      const [updateOrder] = service.updateMidpoint.mock.invocationCallOrder;
      const [, , thirdReadOrder] = service.fetchSharedSession.mock.invocationCallOrder;
      const [removeOrder] = service.removeMember.mock.invocationCallOrder;
      expect(updateOrder).toBeLessThan(thirdReadOrder ?? 0);
      expect(thirdReadOrder).toBeLessThan(removeOrder ?? 0);
    });

    it('does not remove an already-present member, throws not_found and logs memberRemoved: false', async () => {
      service.updateMidpoint.mockRejectedValueOnce(
        new SessionShareError('Permission denied', 'permission_denied'),
      );
      service.fetchSharedSession
        .mockResolvedValueOnce(rosterWithB())
        .mockResolvedValueOnce(rosterWithB())
        .mockResolvedValueOnce(null);

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW }),
      ).rejects.toMatchObject({ code: 'not_found' });

      expect(service.joinSharedSession).not.toHaveBeenCalled();
      expect(service.updateMidpoint).toHaveBeenCalledTimes(1);
      expect(service.removeMember).not.toHaveBeenCalled();
      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('memberRemoved: false'));
    });

    it('rethrows the same updateMidpoint error when the session still exists', async () => {
      const updateError = new SessionShareError('Permission denied', 'permission_denied');
      service.updateMidpoint.mockRejectedValueOnce(updateError);
      service.fetchSharedSession
        .mockResolvedValueOnce(makeShared())
        .mockResolvedValueOnce(rosterWithB())
        .mockResolvedValueOnce(rosterWithB());

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW }),
      ).rejects.toBe(updateError);

      expect(service.fetchSharedSession).toHaveBeenCalledTimes(3);
      expect(service.removeMember).not.toHaveBeenCalled();
      expect(console.warn).not.toHaveBeenCalled();
    });

    it('rethrows the updateMidpoint error, not the re-read error, when the re-read fails', async () => {
      const updateError = new SessionShareError('Permission denied', 'permission_denied');
      const rereadError = new SessionShareError('Offline', 'network');
      service.updateMidpoint.mockRejectedValueOnce(updateError);
      service.fetchSharedSession
        .mockResolvedValueOnce(makeShared())
        .mockResolvedValueOnce(rosterWithB())
        .mockRejectedValueOnce(rereadError);

      const outcome = useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });

      await expect(outcome).rejects.toBe(updateError);
      await expect(outcome).rejects.not.toBe(rereadError);
      expect(service.fetchSharedSession).toHaveBeenCalledTimes(3);
      expect(service.removeMember).not.toHaveBeenCalled();
    });

    describe.each<[string, () => Error]>([
      ['permission_denied', () => new SessionShareError('Permission denied', 'permission_denied')],
      ['network', () => new SessionShareError('Offline', 'network')],
      ['a raw Error', () => new Error('raw failure')],
    ])('whatever the error (%s)', (_label, makeError) => {
      it('cleans up and throws not_found on a null re-read', async () => {
        service.updateMidpoint.mockRejectedValueOnce(makeError());
        service.fetchSharedSession
          .mockResolvedValueOnce(makeShared())
          .mockResolvedValueOnce(rosterWithB())
          .mockResolvedValueOnce(null);

        await expect(
          useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW }),
        ).rejects.toMatchObject({ code: 'not_found' });

        expect(service.removeMember).toHaveBeenCalledWith(SESSION_ID, 'b');
      });

      it('rethrows the same error when the session still exists', async () => {
        const updateError = makeError();
        service.updateMidpoint.mockRejectedValueOnce(updateError);
        service.fetchSharedSession
          .mockResolvedValueOnce(makeShared())
          .mockResolvedValueOnce(rosterWithB())
          .mockResolvedValueOnce(rosterWithB());

        await expect(
          useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW }),
        ).rejects.toBe(updateError);

        expect(service.removeMember).not.toHaveBeenCalled();
      });
    });
  });

  // ─── Errors ───────────────────────────────────────────────
  describe('errors', () => {
    it('throws not_found when the session does not exist', async () => {
      service.fetchSharedSession.mockResolvedValue(null);

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: makeMember('b'), now: NOW }),
      ).rejects.toMatchObject({ code: 'not_found' });
      expect(service.joinSharedSession).not.toHaveBeenCalled();
    });

    it('throws expired when now is past expiresAt', async () => {
      service.fetchSharedSession.mockResolvedValue(
        makeShared({
          meta: {
            createdAt: NOW - 1000,
            expiresAt: NOW - 1,
            ownerType: 'guest',
            status: 'open',
          },
        }),
      );

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: makeMember('b'), now: NOW }),
      ).rejects.toMatchObject({ code: 'expired' });
      expect(service.joinSharedSession).not.toHaveBeenCalled();
    });

    it('throws expired when now equals expiresAt (boundary)', async () => {
      service.fetchSharedSession.mockResolvedValue(
        makeShared({
          meta: {
            createdAt: NOW - 1000,
            expiresAt: NOW,
            ownerType: 'guest',
            status: 'open',
          },
        }),
      );

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: makeMember('b'), now: NOW }),
      ).rejects.toMatchObject({ code: 'expired' });
    });

    it('throws closed when the session status is closed', async () => {
      service.fetchSharedSession.mockResolvedValue(
        makeShared({
          meta: {
            createdAt: NOW - 1000,
            expiresAt: NOW + SHARE_TTL_GUEST_MS,
            ownerType: 'guest',
            status: 'closed',
          },
        }),
      );

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: makeMember('b'), now: NOW }),
      ).rejects.toMatchObject({ code: 'closed' });
      expect(service.joinSharedSession).not.toHaveBeenCalled();
    });

    it('throws full when the session has 5 distinct members', async () => {
      service.fetchSharedSession.mockResolvedValue(
        makeShared({
          members: [
            makeMember('a'),
            makeMember('b'),
            makeMember('c'),
            makeMember('d'),
            makeMember('e'),
          ],
        }),
      );

      // [MINEUR 6] Typed `full` code now (was `unknown`) → dedicated i18n message.
      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: makeMember('f'), now: NOW }),
      ).rejects.toMatchObject({ code: 'full' });
      expect(service.joinSharedSession).not.toHaveBeenCalled();
    });

    it('propagates a typed error from fetchSharedSession', async () => {
      service.fetchSharedSession.mockRejectedValue(new SessionShareError('net', 'network'));

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: makeMember('b'), now: NOW }),
      ).rejects.toMatchObject({ code: 'network' });
    });

    it('propagates a typed error from the re-read without removing the member', async () => {
      // A failing re-read (network) is not a deleted session: the session
      // exists, there is no orphan, so the port error propagates unchanged.
      const readError = new SessionShareError('net', 'network');
      service.fetchSharedSession
        .mockResolvedValueOnce(makeShared())
        .mockRejectedValueOnce(readError);

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: makeMember('b'), now: NOW }),
      ).rejects.toBe(readError);

      expect(service.joinSharedSession).toHaveBeenCalledTimes(1);
      expect(service.removeMember).not.toHaveBeenCalled();
      expect(service.updateMidpoint).not.toHaveBeenCalled();
    });
  });

  // ─── Idempotence ──────────────────────────────────────────
  describe('idempotence', () => {
    it('does not re-add a member already present, but still recomputes the midpoint', async () => {
      service.fetchSharedSession.mockResolvedValue(
        makeShared({ members: [makeMember('a', 48.0, 2.0), makeMember('b', 50.0, 4.0)] }),
      );

      const result = await useCase.execute({
        sessionId: SESSION_ID,
        member: makeMember('b', 50.0, 4.0),
        now: NOW,
      });

      expect(service.joinSharedSession).not.toHaveBeenCalled();
      expect(service.updateMidpoint).toHaveBeenCalledTimes(1);
      expect(result.members).toHaveLength(2);
    });

    // [ADDED] ADR-019 — a member who joined before the `memberUids` index existed has no entry:
    // the re-join writes it, so that the rules accept the midpoint update.
    it('writes the index entry of an already-present member before the re-read and the midpoint', async () => {
      service.fetchSharedSession.mockResolvedValue(
        makeShared({ members: [makeMember('a', 48.0, 2.0), makeMember('b', 50.0, 4.0)] }),
      );

      await useCase.execute({
        sessionId: SESSION_ID,
        member: makeMember('b', 50.0, 4.0),
        now: NOW,
      });

      expect(service.indexMember).toHaveBeenCalledTimes(1);
      expect(service.indexMember).toHaveBeenCalledWith(SESSION_ID, 'b');
      const [indexOrder] = service.indexMember.mock.invocationCallOrder;
      const [, rereadOrder] = service.fetchSharedSession.mock.invocationCallOrder;
      const [updateOrder] = service.updateMidpoint.mock.invocationCallOrder;
      expect(indexOrder).toBeLessThan(rereadOrder ?? 0);
      expect(rereadOrder).toBeLessThan(updateOrder ?? 0);
    });

    it('does not write the index entry alone for a new member (the join writes it)', async () => {
      const newMember = makeMember('b', 50.0, 4.0);
      service.fetchSharedSession
        .mockResolvedValueOnce(makeShared())
        .mockResolvedValueOnce(makeShared({ members: [makeMember('a', 48.0, 2.0), newMember] }));

      await useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });

      expect(service.joinSharedSession).toHaveBeenCalledTimes(1);
      expect(service.indexMember).not.toHaveBeenCalled();
    });

    it('rethrows the midpoint error and removes nothing when the index entry did not help', async () => {
      // indexMember never rejects (port contract): a refused entry shows up as a refused midpoint
      // update. The member existed before this join, so the rollback must not remove it.
      const present = makeShared({
        members: [makeMember('a', 48.0, 2.0), makeMember('b', 50.0, 4.0)],
      });
      service.fetchSharedSession.mockResolvedValue(present);
      const refused = new SessionShareError('Permission denied', 'permission_denied');
      service.updateMidpoint.mockRejectedValue(refused);

      await expect(
        useCase.execute({ sessionId: SESSION_ID, member: makeMember('b', 50.0, 4.0), now: NOW }),
      ).rejects.toBe(refused);

      expect(service.indexMember).toHaveBeenCalledTimes(1);
      expect(service.removeMember).not.toHaveBeenCalled();
    });

    it('allows joining a full session when the member is already present (idempotent)', async () => {
      service.fetchSharedSession.mockResolvedValue(
        makeShared({
          members: [
            makeMember('a'),
            makeMember('b'),
            makeMember('c'),
            makeMember('d'),
            makeMember('e'),
          ],
        }),
      );

      const result = await useCase.execute({
        sessionId: SESSION_ID,
        member: makeMember('e'),
        now: NOW,
      });

      expect(service.joinSharedSession).not.toHaveBeenCalled();
      expect(result.members).toHaveLength(5);
    });
  });

  // ─── [ADDED] checkEligibility (read-only check before the choice) ─
  describe('checkEligibility', () => {
    /** Asserts that the check wrote nothing through the port. */
    const expectNoWrite = (): void => {
      expect(service.createSharedSession).not.toHaveBeenCalled();
      expect(service.joinSharedSession).not.toHaveBeenCalled();
      expect(service.updateMidpoint).not.toHaveBeenCalled();
      expect(service.removeMember).not.toHaveBeenCalled();
      expect(service.indexMember).not.toHaveBeenCalled();
      expect(service.deleteSharedSession).not.toHaveBeenCalled();
    };

    const fullSession = (): SharedSession =>
      makeShared({
        members: [
          makeMember('a'),
          makeMember('b'),
          makeMember('c'),
          makeMember('d'),
          makeMember('e'),
        ],
      });

    const metaWith = (overrides: Partial<SharedSession['meta']>): SharedSession =>
      makeShared({
        meta: {
          createdAt: NOW - 1000,
          expiresAt: NOW + SHARE_TTL_GUEST_MS,
          ownerType: 'guest',
          status: 'open',
          ...overrides,
        },
      });

    it('returns eligible for an open session with room left, reading it once', async () => {
      const session = makeShared();
      service.fetchSharedSession.mockResolvedValue(session);

      const result = await useCase.checkEligibility({
        sessionId: SESSION_ID,
        memberId: 'b',
        now: NOW,
      });

      expect(result).toEqual({ eligible: true, session, alreadyMember: false });
      expect(service.fetchSharedSession).toHaveBeenCalledTimes(1);
      expect(service.fetchSharedSession).toHaveBeenCalledWith(SESSION_ID);
      expectNoWrite();
    });

    it('returns not_found for a missing session without writing anything', async () => {
      service.fetchSharedSession.mockResolvedValue(null);

      const result = await useCase.checkEligibility({ sessionId: SESSION_ID, now: NOW });

      expect(result).toEqual({ eligible: false, code: 'not_found' });
      expectNoWrite();
    });

    it('returns expired at the expiration boundary without writing anything', async () => {
      service.fetchSharedSession.mockResolvedValue(metaWith({ expiresAt: NOW }));

      const result = await useCase.checkEligibility({ sessionId: SESSION_ID, now: NOW });

      expect(result).toEqual({ eligible: false, code: 'expired' });
      expectNoWrite();
    });

    it('returns closed for a closed session without writing anything', async () => {
      service.fetchSharedSession.mockResolvedValue(metaWith({ status: 'closed' }));

      const result = await useCase.checkEligibility({ sessionId: SESSION_ID, now: NOW });

      expect(result).toEqual({ eligible: false, code: 'closed' });
      expectNoWrite();
    });

    it('returns full for a new member of a full session without writing anything', async () => {
      service.fetchSharedSession.mockResolvedValue(fullSession());

      const result = await useCase.checkEligibility({
        sessionId: SESSION_ID,
        memberId: 'f',
        now: NOW,
      });

      expect(result).toEqual({ eligible: false, code: 'full' });
      expectNoWrite();
    });

    it('does not refuse a member already present in a full session', async () => {
      service.fetchSharedSession.mockResolvedValue(fullSession());

      const result = await useCase.checkEligibility({
        sessionId: SESSION_ID,
        memberId: 'e',
        now: NOW,
      });

      expect(result).toMatchObject({ eligible: true, alreadyMember: true });
      expectNoWrite();
    });

    it('refuses a full session as full when no memberId is known', async () => {
      service.fetchSharedSession.mockResolvedValue(fullSession());

      const result = await useCase.checkEligibility({ sessionId: SESSION_ID, now: NOW });

      expect(result).toEqual({ eligible: false, code: 'full' });
    });

    it('propagates a typed port error unchanged, without writing anything', async () => {
      const readError = new SessionShareError('net', 'network');
      service.fetchSharedSession.mockRejectedValue(readError);

      await expect(
        useCase.checkEligibility({ sessionId: SESSION_ID, memberId: 'b', now: NOW }),
      ).rejects.toBe(readError);
      expectNoWrite();
    });

    it('propagates an untyped port error unchanged', async () => {
      const unexpected = new Error('boom');
      service.fetchSharedSession.mockRejectedValue(unexpected);

      await expect(useCase.checkEligibility({ sessionId: SESSION_ID, now: NOW })).rejects.toBe(
        unexpected,
      );
    });

    it('falls back to Date.now() when now is not provided', async () => {
      jest.spyOn(Date, 'now').mockReturnValue(NOW);
      service.fetchSharedSession.mockResolvedValue(metaWith({ expiresAt: NOW }));

      const result = await useCase.checkEligibility({ sessionId: SESSION_ID });

      expect(result).toEqual({ eligible: false, code: 'expired' });
    });

    // ─── Session changed between the check and the join (condition 8) ─
    describe('session became ineligible after a successful check', () => {
      it.each<[string, () => SharedSession | null]>([
        ['not_found', () => null],
        ['expired', () => metaWith({ expiresAt: NOW })],
        ['closed', () => metaWith({ status: 'closed' })],
        ['full', fullSession],
      ])('join is still refused with %s', async (code, laterState) => {
        const newMember = makeMember('f');
        // 1st read (check): eligible; 2nd read (join): the session changed meanwhile.
        service.fetchSharedSession
          .mockResolvedValueOnce(makeShared())
          .mockResolvedValueOnce(laterState());

        const check = await useCase.checkEligibility({
          sessionId: SESSION_ID,
          memberId: newMember.memberId,
          now: NOW,
        });
        expect(check.eligible).toBe(true);

        await expect(
          useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW }),
        ).rejects.toMatchObject({ code });
        expect(service.joinSharedSession).not.toHaveBeenCalled();
        expect(service.updateMidpoint).not.toHaveBeenCalled();
      });

      it('join is refused as expired when the clock passes the expiration after the check', async () => {
        // Same stored session, but the join happens once its expiration is reached.
        service.fetchSharedSession.mockResolvedValue(metaWith({ expiresAt: NOW + 1 }));

        const check = await useCase.checkEligibility({ sessionId: SESSION_ID, now: NOW });
        expect(check.eligible).toBe(true);

        await expect(
          useCase.execute({ sessionId: SESSION_ID, member: makeMember('f'), now: NOW + 1 }),
        ).rejects.toMatchObject({ code: 'expired' });
        expect(service.joinSharedSession).not.toHaveBeenCalled();
      });
    });
  });

  // ─── [ADDED] Join guard: offline and timeout ──────────────
  describe('join guard (offline and timeout)', () => {
    const newMember = makeMember('b', 50.0, 4.0);

    /** A promise that never settles, like a queued RTDB write while offline. */
    const pending = <T>(): Promise<T> => new Promise<T>(() => undefined);

    describe('offline', () => {
      it('fails with network and writes nothing when offline after the read (cache served)', async () => {
        service.fetchSharedSession.mockResolvedValue(makeShared());
        service.ensureConnected.mockRejectedValue(new SessionShareError('Offline', 'network'));

        await expect(
          useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW }),
        ).rejects.toMatchObject({ code: 'network' });
        expect(service.fetchSharedSession).toHaveBeenCalledTimes(1);
        expect(service.joinSharedSession).not.toHaveBeenCalled();
        expect(service.indexMember).not.toHaveBeenCalled();
        expect(service.updateMidpoint).not.toHaveBeenCalled();
        expect(service.removeMember).not.toHaveBeenCalled();
      });

      it('never writes the index entry of an already-present member when offline', async () => {
        service.fetchSharedSession.mockResolvedValue(
          makeShared({ members: [makeMember('a', 48.0, 2.0), newMember] }),
        );
        service.ensureConnected.mockRejectedValue(new SessionShareError('Offline', 'network'));

        await expect(
          useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW }),
        ).rejects.toMatchObject({ code: 'network' });
        expect(service.indexMember).not.toHaveBeenCalled();
        expect(service.removeMember).not.toHaveBeenCalled();
      });

      it('checks the connection after the first read (which reopens an idle connection), before the first write', async () => {
        service.fetchSharedSession
          .mockResolvedValueOnce(makeShared())
          .mockResolvedValueOnce(makeShared({ members: [makeMember('a', 48.0, 2.0), newMember] }));

        await useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });

        const fetchOrder = service.fetchSharedSession.mock.invocationCallOrder[0] ?? 0;
        const connectedOrder = service.ensureConnected.mock.invocationCallOrder[0] ?? 0;
        const joinOrder = service.joinSharedSession.mock.invocationCallOrder[0] ?? 0;
        expect(fetchOrder).toBeGreaterThan(0);
        expect(fetchOrder).toBeLessThan(connectedOrder);
        expect(connectedOrder).toBeLessThan(joinOrder);
      });

      it('reports the eligibility error, not network, for an ineligible session read offline', async () => {
        service.fetchSharedSession.mockResolvedValue(null);
        service.ensureConnected.mockRejectedValue(new SessionShareError('Offline', 'network'));

        await expect(
          useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW }),
        ).rejects.toMatchObject({ code: 'not_found' });
        expect(service.ensureConnected).not.toHaveBeenCalled();
      });
    });

    describe('timeout', () => {
      beforeEach(() => {
        jest.useFakeTimers();
      });

      afterEach(() => {
        jest.useRealTimers();
      });

      it('fails with network at JOIN_TIMEOUT_MS, not before', async () => {
        service.fetchSharedSession.mockReturnValue(pending());
        let settled = false;
        const join = useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });
        join.catch(() => undefined).finally(() => (settled = true));

        await jest.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS - 1);
        expect(settled).toBe(false);
        await jest.advanceTimersByTimeAsync(1);

        await expect(join).rejects.toMatchObject({ code: 'network' });
        expect(JOIN_TIMEOUT_MS).toBe(15_000);
      });

      it('removes nothing when the delay expires before the member write', async () => {
        service.fetchSharedSession.mockReturnValue(pending());
        const join = useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });
        join.catch(() => undefined);

        await jest.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS);

        await expect(join).rejects.toMatchObject({ code: 'network' });
        expect(service.joinSharedSession).not.toHaveBeenCalled();
        expect(service.removeMember).not.toHaveBeenCalled();
      });

      it('removes a new member whose write is still queued when the delay expires', async () => {
        service.fetchSharedSession.mockResolvedValue(makeShared());
        service.joinSharedSession.mockReturnValue(pending());
        const join = useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });
        join.catch(() => undefined);

        await jest.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS);

        await expect(join).rejects.toMatchObject({ code: 'network' });
        expect(service.removeMember).toHaveBeenCalledTimes(1);
        expect(service.removeMember).toHaveBeenCalledWith(SESSION_ID, 'b');
        // Issued after the member write: RTDB applies them in order, the removal wins.
        const joinOrder = service.joinSharedSession.mock.invocationCallOrder[0] ?? 0;
        const removeOrder = service.removeMember.mock.invocationCallOrder[0] ?? 0;
        expect(joinOrder).toBeLessThan(removeOrder);
        expect(service.updateMidpoint).not.toHaveBeenCalled();
      });

      it('never removes an already-present member whose index write is pending', async () => {
        service.fetchSharedSession.mockResolvedValue(
          makeShared({ members: [makeMember('a', 48.0, 2.0), newMember] }),
        );
        service.indexMember.mockReturnValue(pending());
        const join = useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });
        join.catch(() => undefined);

        await jest.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS);

        await expect(join).rejects.toMatchObject({ code: 'network' });
        expect(service.removeMember).not.toHaveBeenCalled();
        expect(service.updateMidpoint).not.toHaveBeenCalled();
      });

      it('writes nothing more when the member write settles after the delay', async () => {
        let resolveJoin: (() => void) | undefined;
        service.fetchSharedSession.mockResolvedValue(makeShared());
        service.joinSharedSession.mockReturnValue(
          new Promise<void>((resolve) => {
            resolveJoin = resolve;
          }),
        );
        const join = useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });
        join.catch(() => undefined);
        await jest.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS);
        await expect(join).rejects.toMatchObject({ code: 'network' });

        // The connection comes back: the queued write is acknowledged.
        resolveJoin?.();
        await jest.advanceTimersByTimeAsync(0);

        expect(service.fetchSharedSession).toHaveBeenCalledTimes(1);
        expect(service.updateMidpoint).not.toHaveBeenCalled();
        expect(service.removeMember).toHaveBeenCalledTimes(1);
      });

      // Late resumptions: every awaited step can settle after the timeout fired, when the
      // connection comes back. None of them may write anything more.
      describe('a step that settles after the delay', () => {
        /** A promise settled by hand, after the timeout. */
        const deferred = <T>(): {
          promise: Promise<T>;
          resolve: (value: T) => void;
          reject: (error: unknown) => void;
        } => {
          let resolve: (value: T) => void = () => undefined;
          let reject: (error: unknown) => void = () => undefined;
          const promise = new Promise<T>((res, rej) => {
            resolve = res;
            reject = rej;
          });
          return { promise, resolve, reject };
        };

        /** Starts a join and lets the timeout fire. */
        const timedOutJoin = async (): Promise<void> => {
          const join = useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });
          join.catch(() => undefined);
          await jest.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS);
          await expect(join).rejects.toMatchObject({ code: 'network' });
        };

        it('first read: no connection check and no member write', async () => {
          const read = deferred<SharedSession | null>();
          service.fetchSharedSession.mockReturnValueOnce(read.promise);
          await timedOutJoin();

          read.resolve(makeShared());
          await jest.advanceTimersByTimeAsync(0);

          expect(service.ensureConnected).not.toHaveBeenCalled();
          expect(service.joinSharedSession).not.toHaveBeenCalled();
          expect(service.removeMember).not.toHaveBeenCalled();
        });

        it('connection check: no member write', async () => {
          const connected = deferred<void>();
          service.fetchSharedSession.mockResolvedValue(makeShared());
          service.ensureConnected.mockReturnValueOnce(connected.promise);
          await timedOutJoin();

          connected.resolve();
          await jest.advanceTimersByTimeAsync(0);

          expect(service.joinSharedSession).not.toHaveBeenCalled();
          expect(service.indexMember).not.toHaveBeenCalled();
          expect(service.removeMember).not.toHaveBeenCalled();
        });

        it('re-read after the member write: no midpoint write', async () => {
          const reread = deferred<SharedSession | null>();
          service.fetchSharedSession
            .mockResolvedValueOnce(makeShared())
            .mockReturnValueOnce(reread.promise);
          await timedOutJoin();

          reread.resolve(makeShared({ members: [makeMember('a', 48.0, 2.0), newMember] }));
          await jest.advanceTimersByTimeAsync(0);

          expect(service.updateMidpoint).not.toHaveBeenCalled();
          expect(service.removeMember).toHaveBeenCalledTimes(1);
        });

        it('failed midpoint write then null re-read: no second removal', async () => {
          const update = deferred<void>();
          service.fetchSharedSession
            .mockResolvedValueOnce(makeShared())
            .mockResolvedValueOnce(makeShared({ members: [makeMember('a', 48.0, 2.0), newMember] }))
            .mockResolvedValueOnce(null);
          service.updateMidpoint.mockReturnValueOnce(update.promise);
          await timedOutJoin();
          expect(service.removeMember).toHaveBeenCalledTimes(1);

          update.reject(new SessionShareError('denied', 'permission_denied'));
          await jest.advanceTimersByTimeAsync(0);

          expect(service.fetchSharedSession).toHaveBeenCalledTimes(3);
          expect(service.removeMember).toHaveBeenCalledTimes(1);
        });

        it('successful midpoint write: the join is not logged as a success', async () => {
          const logSpy = jest.spyOn(console, 'log').mockImplementation();
          const update = deferred<void>();
          service.fetchSharedSession
            .mockResolvedValueOnce(makeShared())
            .mockResolvedValueOnce(
              makeShared({ members: [makeMember('a', 48.0, 2.0), newMember] }),
            );
          service.updateMidpoint.mockReturnValueOnce(update.promise);
          await timedOutJoin();

          update.resolve();
          await jest.advanceTimersByTimeAsync(0);

          const joinedLogs = logSpy.mock.calls.filter(([line]) =>
            String(line).includes('Joined shared session'),
          );
          expect(joinedLogs).toHaveLength(0);
          logSpy.mockRestore();
        });
      });

      it('removes a new member when the delay expires during the midpoint write (accepted limit)', async () => {
        service.fetchSharedSession
          .mockResolvedValueOnce(makeShared())
          .mockResolvedValueOnce(makeShared({ members: [makeMember('a', 48.0, 2.0), newMember] }));
        service.updateMidpoint.mockReturnValue(pending());
        const join = useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });
        join.catch(() => undefined);

        await jest.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS);

        await expect(join).rejects.toMatchObject({ code: 'network' });
        expect(service.removeMember).toHaveBeenCalledWith(SESSION_ID, 'b');
      });

      it('clears its timer when the join settles first (no late removal)', async () => {
        service.fetchSharedSession
          .mockResolvedValueOnce(makeShared())
          .mockResolvedValueOnce(makeShared({ members: [makeMember('a', 48.0, 2.0), newMember] }));

        await useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW });
        expect(jest.getTimerCount()).toBe(0);
        await jest.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS);

        expect(service.removeMember).not.toHaveBeenCalled();
      });

      it('clears its timer when the join fails first', async () => {
        service.fetchSharedSession.mockResolvedValue(null);

        await expect(
          useCase.execute({ sessionId: SESSION_ID, member: newMember, now: NOW }),
        ).rejects.toMatchObject({ code: 'not_found' });

        expect(jest.getTimerCount()).toBe(0);
      });

      it('fails checkEligibility with network when the read never answers, writing nothing', async () => {
        service.fetchSharedSession.mockReturnValue(pending());
        const check = useCase.checkEligibility({ sessionId: SESSION_ID, now: NOW });
        check.catch(() => undefined);

        await jest.advanceTimersByTimeAsync(JOIN_TIMEOUT_MS);

        await expect(check).rejects.toMatchObject({ code: 'network' });
        expect(service.joinSharedSession).not.toHaveBeenCalled();
        expect(service.indexMember).not.toHaveBeenCalled();
        expect(service.removeMember).not.toHaveBeenCalled();
      });

      it('clears the checkEligibility timer when the read answers first', async () => {
        service.fetchSharedSession.mockResolvedValue(makeShared());

        await useCase.checkEligibility({ sessionId: SESSION_ID, now: NOW });

        expect(jest.getTimerCount()).toBe(0);
      });
    });
  });

  // ─── Date.now fallback ────────────────────────────────────
  it('falls back to Date.now() when now is not provided', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(NOW);
    const newMember = makeMember('b', 50.0, 4.0);
    service.fetchSharedSession
      .mockResolvedValueOnce(makeShared())
      .mockResolvedValueOnce(makeShared({ members: [makeMember('a', 48.0, 2.0), newMember] }));

    const result = await useCase.execute({ sessionId: SESSION_ID, member: newMember });

    expect(result.members).toHaveLength(2);
  });
});
