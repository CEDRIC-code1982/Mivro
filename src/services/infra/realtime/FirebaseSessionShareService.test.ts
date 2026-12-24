/**
 * @file FirebaseSessionShareService.test.ts
 * @description Unit tests for the FirebaseSessionShareService adapter (F5,
 *              modular API).
 *
 *              The base mock of the `@react-native-firebase/database` module comes from
 *              jest.setup.js; here we grab references to the mocked functions
 *              and override them per test.
 *
 *              Covers: create/join/fetch/subscribe/updateMidpoint/removeMember/
 *              delete on the right paths (meta + members/$id, WITHOUT touching
 *              participants), invalid Zod parse → invalid_data, error mapping
 *              (including not_configured), no coords in the logs, and
 *              removeMember never rejecting (remove failure, crash reporter
 *              failure, Firebase not configured).
 *
 *              [ADDED] Anonymous Auth: the identity port is a typed mock. Covers the sign-in
 *              awaited before every database access, nothing read or written when it rejects
 *              (`auth_unavailable`, not reported a second time), the `uid` stamped in every member
 *              written and `ownerUid` in meta, the flattened multi-path keys of create, and the
 *              subscription attached only once the identity is available.
 *
 *              [ADDED] `memberUids` index (ADR-019): join writes the member node and the
 *              `memberUids/<uid>` entry in one multi-path update at the session node, and
 *              removeMember clears both in one multi-path update. [ADDED] indexMember writes the
 *              `memberUids/<uid>` entry alone and never rejects.
 *
 *              [ADDED] Join guard: ensureConnected reads `.info/connected` (no sign-in, no
 *              write) and rejects with `network` when offline; deleteSharedSession keeps the
 *              same check through the shared helper.
 *
 * @module services/infra/realtime/FirebaseSessionShareService.test
 */

// [ADDED] F5 — FirebaseSessionShareService unit tests
import { getApp } from '@react-native-firebase/app';
import { get, getDatabase, onValue, ref, remove, update } from '@react-native-firebase/database';
import { mock, mockReset } from 'jest-mock-extended';
import type { Coordinates } from '@entities/Location';
import {
  SHARE_TTL_GUEST_MS,
  type SharedSession,
  type SharedSessionMember,
} from '@entities/SharedSession';
import {
  AnonymousAuthError,
  type IAnonymousAuthService,
} from '@services/domain/auth/IAnonymousAuthService';
import type { ICrashReporter } from '@services/domain/crash/ICrashReporter';
import { SessionShareError } from '@services/domain/sharing/ISessionShareService';
import {
  DELETE_SESSION_TIMEOUT_MS,
  FirebaseSessionShareService,
} from '@services/infra/realtime/FirebaseSessionShareService';

const mockGetDatabase = getDatabase as jest.Mock;
const mockGetApp = getApp as jest.Mock;
const mockRef = ref as jest.Mock;
const mockOnValue = onValue as jest.Mock;
const mockUpdate = update as jest.Mock;
const mockRemove = remove as jest.Mock;
const mockGet = get as jest.Mock;

const NOW = 1_700_000_000_000;
const SESSION_ID = 'session-001';
const MEMBER_ID = '550e8400-e29b-41d4-a716-446655440000';
const SECOND_MEMBER_ID = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';
/** Anonymous identity returned by the mocked identity port */
const UID = 'anon-uid-7f3c9e21';

const validMember: SharedSessionMember = {
  memberId: MEMBER_ID,
  displayName: 'Alice',
  startLocation: { latitude: 48.8566, longitude: 2.3522, formattedAddress: '1 rue de Paris' },
};

const validSession: SharedSession = {
  sessionId: SESSION_ID,
  meta: {
    createdAt: NOW,
    expiresAt: NOW + SHARE_TTL_GUEST_MS,
    ownerType: 'guest',
    status: 'open',
  },
  members: [validMember],
};

/** Raw shape of a session node as read from Firebase (meta + keyed members). */
const rawNode = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  meta: {
    createdAt: NOW,
    expiresAt: NOW + SHARE_TTL_GUEST_MS,
    ownerType: 'guest',
    status: 'open',
  },
  members: {
    [MEMBER_ID]: {
      displayName: 'Alice',
      startLocation: { latitude: 48.8566, longitude: 2.3522, formattedAddress: '1 rue de Paris' },
    },
  },
  // F4 sub-node — must NEVER be touched by this adapter
  participants: { 'p-1': { latitude: 1, longitude: 2, updatedAt: 1 } },
  ...overrides,
});

/** RTDB special path read by deleteSharedSession before removing the node. */
const CONNECTED_PATH = '.info/connected';
/** Upper bound of microtask hops awaited for deleteSharedSession to reach remove(). */
const MAX_MICROTASK_HOPS = 20;

/**
 * Makes `get` answer `connected` on `.info/connected` and an absent node elsewhere.
 *
 * @param connected - Value of the `.info/connected` snapshot
 * @param getMock - `get` mock to configure (the isolated EU registry passes its own)
 */
const mockConnected = (connected: unknown, getMock: jest.Mock = mockGet): void => {
  getMock.mockImplementation((target: { path?: string }) =>
    Promise.resolve({ val: () => (target.path === CONNECTED_PATH ? connected : null) }),
  );
};

/**
 * Lets every pending promise callback run (the subscription is attached after the identity
 * promise resolves).
 *
 * @returns A promise resolved on the next macrotask
 */
const flushPromises = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

/**
 * Builds a promise whose resolution is driven by the test.
 *
 * @returns The promise and its resolve / reject functions
 */
const deferred = <T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} => {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

/** Sign-in failure as thrown by the identity adapter */
const authFailure = (): AnonymousAuthError =>
  new AnonymousAuthError('Anonymous sign-in failed', 'auth_unavailable');

/**
 * Returns the payload of the first `update` call.
 *
 * @returns The object written by the adapter
 */
const firstUpdatePayload = (): Record<string, unknown> => {
  const [, payload] = mockUpdate.mock.calls[0] ?? [];
  return payload as Record<string, unknown>;
};

describe('FirebaseSessionShareService', () => {
  const crashReporter = mock<ICrashReporter>();
  const authService = mock<IAnonymousAuthService>();
  let service: FirebaseSessionShareService;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();

    mockGetDatabase.mockReturnValue({ __mockDatabase: true });
    mockRef.mockImplementation((_db, path) => ({ __mockRef: true, path }));
    mockOnValue.mockReturnValue(jest.fn());
    mockUpdate.mockResolvedValue(undefined);
    mockRemove.mockResolvedValue(undefined);
    // Default: online (`.info/connected` is true), every other node is absent.
    // Tests that read a session node override mockGet with mockResolvedValue.
    mockConnected(true);

    mockReset(authService);
    authService.ensureSignedIn.mockResolvedValue(UID);

    service = new FirebaseSessionShareService(authService, crashReporter);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ─── createSharedSession ──────────────────────────────────
  describe('createSharedSession', () => {
    it('writes meta + one flattened path per member WITHOUT touching participants', async () => {
      await service.createSharedSession(validSession, 'guest');

      expect(mockRef).toHaveBeenCalledWith({ __mockDatabase: true }, `sessions/${SESSION_ID}`);
      const payload = firstUpdatePayload();
      // Only meta + members/{id} keys are provided → update() does not replace participants, and
      // no `members` object is written (the rules grant no write at that level).
      expect(Object.keys(payload).sort()).toEqual([`members/${MEMBER_ID}`, 'meta']);
      expect(payload).not.toHaveProperty('participants');
      expect(payload).not.toHaveProperty('members');
    });

    it('writes one flattened key per member', async () => {
      const second: SharedSessionMember = {
        ...validMember,
        memberId: SECOND_MEMBER_ID,
        displayName: 'Bob',
      };

      await service.createSharedSession(
        { ...validSession, members: [validMember, second] },
        'guest',
      );

      expect(Object.keys(firstUpdatePayload()).sort()).toEqual(
        [`members/${MEMBER_ID}`, `members/${SECOND_MEMBER_ID}`, 'meta'].sort(),
      );
    });

    it('writes meta alone when the session has no member', async () => {
      await service.createSharedSession({ ...validSession, members: [] }, 'guest');

      expect(Object.keys(firstUpdatePayload())).toEqual(['meta']);
    });

    it('strips the memberId from the value and stamps the creator uid on each member', async () => {
      await service.createSharedSession(validSession, 'guest');

      expect(firstUpdatePayload()[`members/${MEMBER_ID}`]).toEqual({
        uid: UID,
        displayName: 'Alice',
        startLocation: { latitude: 48.8566, longitude: 2.3522, formattedAddress: '1 rue de Paris' },
      });
    });

    it('stamps the creator uid even on a member carrying another uid', async () => {
      await service.createSharedSession(
        { ...validSession, members: [{ ...validMember, uid: 'forged-uid' }] },
        'guest',
      );

      expect(firstUpdatePayload()[`members/${MEMBER_ID}`]).toMatchObject({ uid: UID });
    });

    it('sets meta.ownerUid to the creator uid, over any value of the input meta', async () => {
      await service.createSharedSession(
        { ...validSession, meta: { ...validSession.meta, ownerUid: 'forged-uid' } },
        'guest',
      );

      expect(firstUpdatePayload().meta).toEqual({ ...validSession.meta, ownerUid: UID });
    });

    it('returns the sessionId, deep link and expiresAt', async () => {
      const result = await service.createSharedSession(validSession, 'account');

      expect(result.sessionId).toBe(SESSION_ID);
      expect(result.link).toBe(`mivro://session/${SESSION_ID}`);
      expect(result.expiresAt).toBe(validSession.meta.expiresAt);
    });

    it('forces the ownerType argument into the persisted meta', async () => {
      await service.createSharedSession(validSession, 'account');

      expect(firstUpdatePayload().meta).toMatchObject({ ownerType: 'account' });
    });

    it('waits for the identity before touching the database', async () => {
      await service.createSharedSession(validSession, 'guest');

      const signInOrder = authService.ensureSignedIn.mock.invocationCallOrder[0] ?? Number.NaN;
      const refOrder = mockRef.mock.invocationCallOrder[0] ?? Number.NaN;
      expect(signInOrder).toBeLessThan(refOrder);
      expect(authService.ensureSignedIn).toHaveBeenCalledTimes(1);
    });

    it('rejects with auth_unavailable and writes nothing when the sign-in fails', async () => {
      authService.ensureSignedIn.mockRejectedValue(authFailure());

      await expect(service.createSharedSession(validSession, 'guest')).rejects.toMatchObject({
        name: 'SessionShareError',
        code: 'auth_unavailable',
      });
      expect(mockRef).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
      // Reported once, by the identity adapter, not again here.
      expect(crashReporter.captureException).not.toHaveBeenCalled();
    });

    it('does NOT leak the uid into logs', async () => {
      const logSpy = jest.spyOn(console, 'log');

      await service.createSharedSession(validSession, 'guest');

      const logged = logSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(logged).toContain('Shared session created');
      expect(logged).not.toContain(UID);
    });

    it('maps and reports a network error', async () => {
      mockUpdate.mockRejectedValue(new Error('network request failed'));

      await expect(service.createSharedSession(validSession, 'guest')).rejects.toMatchObject({
        code: 'network',
      });
      // A raw Firebase error: full report, no warning level.
      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'network' }),
        { tags: { feature: 'share' }, extra: { code: 'network' } },
      );
    });
  });

  // ─── joinSharedSession ────────────────────────────────────
  describe('joinSharedSession', () => {
    // [MODIFIED] `memberUids` index (ADR-019): one multi-path update at the session node.
    it('writes the member and its memberUids entry in one update of the session node', async () => {
      await service.joinSharedSession(SESSION_ID, validMember);

      expect(mockRef).toHaveBeenCalledWith({ __mockDatabase: true }, `sessions/${SESSION_ID}`);
      expect(mockUpdate).toHaveBeenCalledTimes(1);
      expect(mockUpdate).toHaveBeenCalledWith(
        { __mockRef: true, path: `sessions/${SESSION_ID}` },
        {
          [`members/${MEMBER_ID}`]: {
            uid: UID,
            displayName: 'Alice',
            startLocation: {
              latitude: 48.8566,
              longitude: 2.3522,
              formattedAddress: '1 rue de Paris',
            },
          },
          // The rules accept the entry only if it names a member node stamped with the same uid.
          [`memberUids/${UID}`]: MEMBER_ID,
        },
      );
    });

    it('stamps the current uid over any uid carried by the member', async () => {
      await service.joinSharedSession(SESSION_ID, { ...validMember, uid: 'forged-uid' });

      expect(firstUpdatePayload()[`members/${MEMBER_ID}`]).toMatchObject({ uid: UID });
      expect(Object.keys(firstUpdatePayload())).toContain(`memberUids/${UID}`);
      expect(Object.keys(firstUpdatePayload())).not.toContain('memberUids/forged-uid');
    });

    it('includes avatarId only when present', async () => {
      await service.joinSharedSession(SESSION_ID, { ...validMember, avatarId: 'fox' });

      expect(firstUpdatePayload()[`members/${MEMBER_ID}`]).toMatchObject({ avatarId: 'fox' });
    });

    it('waits for the identity before touching the database', async () => {
      await service.joinSharedSession(SESSION_ID, validMember);

      const signInOrder = authService.ensureSignedIn.mock.invocationCallOrder[0] ?? Number.NaN;
      const refOrder = mockRef.mock.invocationCallOrder[0] ?? Number.NaN;
      expect(signInOrder).toBeLessThan(refOrder);
    });

    it('rejects with auth_unavailable and writes nothing when the sign-in fails', async () => {
      authService.ensureSignedIn.mockRejectedValue(authFailure());

      await expect(service.joinSharedSession(SESSION_ID, validMember)).rejects.toMatchObject({
        code: 'auth_unavailable',
      });
      expect(mockUpdate).not.toHaveBeenCalled();
      expect(crashReporter.captureException).not.toHaveBeenCalled();
    });

    it('maps a sign-in failure to auth_unavailable even when its message says network', async () => {
      authService.ensureSignedIn.mockRejectedValue(
        new AnonymousAuthError('network request failed', 'auth_unavailable'),
      );

      await expect(service.joinSharedSession(SESSION_ID, validMember)).rejects.toMatchObject({
        code: 'auth_unavailable',
      });
    });

    it('maps and reports a permission error', async () => {
      mockUpdate.mockRejectedValue(new Error('permission denied'));

      await expect(service.joinSharedSession(SESSION_ID, validMember)).rejects.toMatchObject({
        code: 'permission_denied',
      });
      expect(crashReporter.captureException).toHaveBeenCalled();
    });
  });

  // ─── fetchSharedSession ───────────────────────────────────
  describe('fetchSharedSession', () => {
    it('reads the session node and returns a validated SharedSession', async () => {
      mockGet.mockResolvedValue({ val: () => rawNode() });

      const result = await service.fetchSharedSession(SESSION_ID);

      expect(mockRef).toHaveBeenCalledWith({ __mockDatabase: true }, `sessions/${SESSION_ID}`);
      expect(result).toEqual(validSession);
    });

    it('reads uid and ownerUid through when present', async () => {
      const node = rawNode();
      mockGet.mockResolvedValue({
        val: () => ({
          ...node,
          meta: { ...(node.meta as object), ownerUid: UID },
          members: {
            [MEMBER_ID]: {
              uid: UID,
              displayName: validMember.displayName,
              startLocation: validMember.startLocation,
            },
          },
        }),
      });

      const result = await service.fetchSharedSession(SESSION_ID);

      expect(result?.meta.ownerUid).toBe(UID);
      expect(result?.members[0]?.uid).toBe(UID);
    });

    it('throws invalid_data when meta.ownerUid is an empty string', async () => {
      const node = rawNode();
      mockGet.mockResolvedValue({
        val: () => ({ ...node, meta: { ...(node.meta as object), ownerUid: '' } }),
      });

      await expect(service.fetchSharedSession(SESSION_ID)).rejects.toMatchObject({
        code: 'invalid_data',
      });
    });

    it('re-injects the Firebase key as memberId on read', async () => {
      mockGet.mockResolvedValue({ val: () => rawNode() });

      const result = await service.fetchSharedSession(SESSION_ID);

      expect(result?.members[0]?.memberId).toBe(MEMBER_ID);
    });

    it('returns null when the node is absent', async () => {
      mockGet.mockResolvedValue({ val: () => null });

      expect(await service.fetchSharedSession(SESSION_ID)).toBeNull();
    });

    it('returns null when the node has no meta (F4-only / participants only)', async () => {
      mockGet.mockResolvedValue({
        val: () => ({ participants: { 'p-1': { latitude: 1, longitude: 2 } } }),
      });

      expect(await service.fetchSharedSession(SESSION_ID)).toBeNull();
    });

    it('throws invalid_data when the meta fails Zod validation', async () => {
      mockGet.mockResolvedValue({
        val: () => rawNode({ meta: { createdAt: NOW, ownerType: 'guest', status: 'open' } }),
      });

      await expect(service.fetchSharedSession(SESSION_ID)).rejects.toMatchObject({
        code: 'invalid_data',
      });
      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'invalid_data' }),
        expect.objectContaining({ tags: { feature: 'share' } }),
      );
      // [FIXED] Reported by parseSession only, not a second time by the fetch's catch.
      expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
    });

    it('skips member entries that are not objects', async () => {
      mockGet.mockResolvedValue({
        val: () =>
          rawNode({
            members: {
              [MEMBER_ID]: {
                displayName: 'Alice',
                startLocation: {
                  latitude: 48.8566,
                  longitude: 2.3522,
                  formattedAddress: '1 rue de Paris',
                },
              },
              'bad-null': null,
            },
          }),
      });

      const result = await service.fetchSharedSession(SESSION_ID);

      expect(result?.members).toHaveLength(1);
    });

    it('waits for the identity before reading', async () => {
      mockGet.mockResolvedValue({ val: () => null });

      await service.fetchSharedSession(SESSION_ID);

      const signInOrder = authService.ensureSignedIn.mock.invocationCallOrder[0] ?? Number.NaN;
      const getOrder = mockGet.mock.invocationCallOrder[0] ?? Number.NaN;
      expect(signInOrder).toBeLessThan(getOrder);
    });

    it('rejects with auth_unavailable and reads nothing when the sign-in fails', async () => {
      authService.ensureSignedIn.mockRejectedValue(authFailure());

      await expect(service.fetchSharedSession(SESSION_ID)).rejects.toMatchObject({
        code: 'auth_unavailable',
      });
      expect(mockGet).not.toHaveBeenCalled();
      expect(crashReporter.captureException).not.toHaveBeenCalled();
    });

    it('maps and reports a read error', async () => {
      mockGet.mockRejectedValue(new Error('client is offline'));

      await expect(service.fetchSharedSession(SESSION_ID)).rejects.toMatchObject({
        code: 'network',
      });
    });
  });

  // ─── subscribeToSharedSession ─────────────────────────────
  describe('subscribeToSharedSession', () => {
    it('subscribes on the session node and forwards a validated session', async () => {
      mockOnValue.mockImplementation((_ref, onNext) => {
        onNext({ val: () => rawNode() });
        return jest.fn();
      });
      const onUpdate = jest.fn();

      service.subscribeToSharedSession(SESSION_ID, onUpdate);
      await flushPromises();

      expect(mockRef).toHaveBeenCalledWith({ __mockDatabase: true }, `sessions/${SESSION_ID}`);
      expect(onUpdate).toHaveBeenCalledWith(validSession);
    });

    it('forwards null when the node is absent', async () => {
      mockOnValue.mockImplementation((_ref, onNext) => {
        onNext({ val: () => null });
        return jest.fn();
      });
      const onUpdate = jest.fn();

      service.subscribeToSharedSession(SESSION_ID, onUpdate);
      await flushPromises();

      expect(onUpdate).toHaveBeenCalledWith(null);
    });

    it('reports subscription (cancel-callback) errors to the crash reporter', async () => {
      mockOnValue.mockImplementation((_ref, _onNext, onError) => {
        onError(new Error('permission denied'));
        return jest.fn();
      });

      service.subscribeToSharedSession(SESSION_ID, jest.fn());
      await flushPromises();

      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'permission_denied' }),
        expect.objectContaining({ tags: { feature: 'share' } }),
      );
    });

    it('still reports invalid data delivered to a subscription, once', async () => {
      let deliver: ((snapshot: { val: () => unknown }) => void) | undefined;
      mockOnValue.mockImplementation((_ref, onNext) => {
        // Captured, then called later: the SDK delivers snapshots asynchronously.
        deliver = onNext;
        return jest.fn();
      });
      const onUpdate = jest.fn();

      service.subscribeToSharedSession(SESSION_ID, onUpdate);
      await flushPromises();

      expect(() => deliver?.({ val: () => rawNode({ meta: { createdAt: NOW } }) })).toThrow(
        expect.objectContaining({ code: 'invalid_data' }),
      );
      expect(onUpdate).not.toHaveBeenCalled();
      expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'invalid_data' }),
        { tags: { feature: 'share' }, extra: { code: 'invalid_data' } },
      );
    });

    it('reports a failure to attach the listener, without throwing', async () => {
      mockOnValue.mockImplementation(() => {
        throw new Error('permission denied');
      });

      service.subscribeToSharedSession(SESSION_ID, jest.fn());
      await flushPromises();

      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'permission_denied' }),
        expect.objectContaining({ tags: { feature: 'share' } }),
      );
    });

    it('returns a working unsubscribe function', async () => {
      const innerUnsub = jest.fn();
      mockOnValue.mockReturnValue(innerUnsub);

      const unsubscribe = service.subscribeToSharedSession(SESSION_ID, jest.fn());
      await flushPromises();
      unsubscribe();
      unsubscribe();

      expect(innerUnsub).toHaveBeenCalledTimes(1);
    });

    it('maps init errors to not_configured', () => {
      mockGetDatabase.mockImplementation(() => {
        throw new Error('No Firebase App "[DEFAULT]" has been created');
      });

      expect(() => service.subscribeToSharedSession(SESSION_ID, jest.fn())).toThrow(
        expect.objectContaining({ code: 'not_configured' }),
      );
    });

    // ─── Deferred attachment (Anonymous Auth) ───────────────
    describe('deferred attachment', () => {
      it('attaches the listener only once the identity is available', async () => {
        const signIn = deferred<string>();
        authService.ensureSignedIn.mockReturnValue(signIn.promise);

        service.subscribeToSharedSession(SESSION_ID, jest.fn());
        await flushPromises();
        expect(authService.ensureSignedIn).toHaveBeenCalledTimes(1);
        expect(mockOnValue).not.toHaveBeenCalled();

        signIn.resolve(UID);
        await flushPromises();
        expect(mockOnValue).toHaveBeenCalledTimes(1);
      });

      it('attaches nothing when unsubscribed before the identity is available', async () => {
        const signIn = deferred<string>();
        authService.ensureSignedIn.mockReturnValue(signIn.promise);

        const unsubscribe = service.subscribeToSharedSession(SESSION_ID, jest.fn());
        unsubscribe();
        signIn.resolve(UID);
        await flushPromises();

        expect(mockOnValue).not.toHaveBeenCalled();
      });

      it('attaches nothing and only logs when the sign-in fails', async () => {
        authService.ensureSignedIn.mockRejectedValue(authFailure());
        const errorSpy = jest.spyOn(console, 'error');

        expect(() => service.subscribeToSharedSession(SESSION_ID, jest.fn())).not.toThrow();
        await flushPromises();

        expect(mockOnValue).not.toHaveBeenCalled();
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('code: auth_unavailable'));
        // The identity adapter has already reported the sign-in failure.
        expect(crashReporter.captureException).not.toHaveBeenCalled();
      });

      it('stays silent when the sign-in fails after the unsubscription', async () => {
        const signIn = deferred<string>();
        authService.ensureSignedIn.mockReturnValue(signIn.promise);
        const errorSpy = jest.spyOn(console, 'error');

        const unsubscribe = service.subscribeToSharedSession(SESSION_ID, jest.fn());
        unsubscribe();
        signIn.reject(authFailure());
        await flushPromises();

        expect(errorSpy).not.toHaveBeenCalled();
        expect(mockOnValue).not.toHaveBeenCalled();
      });
    });

    // ─── onError (failure after the subscription was set up) ───
    describe('onError', () => {
      it('is called once with auth_unavailable when the sign-in fails', async () => {
        authService.ensureSignedIn.mockRejectedValue(authFailure());
        const onError = jest.fn();

        service.subscribeToSharedSession(SESSION_ID, jest.fn(), onError);
        await flushPromises();

        expect(onError).toHaveBeenCalledTimes(1);
        const [error] = onError.mock.calls[0] ?? [];
        expect(error).toBeInstanceOf(SessionShareError);
        expect(error).toEqual(expect.objectContaining({ code: 'auth_unavailable' }));
        // The identity adapter has already reported the sign-in failure.
        expect(crashReporter.captureException).not.toHaveBeenCalled();
      });

      it('is called once with the mapped error when the server cancels the listener', async () => {
        mockOnValue.mockImplementation((_ref, _onNext, cancel) => {
          cancel(new Error('permission denied'));
          return jest.fn();
        });
        const onError = jest.fn();
        const onUpdate = jest.fn();

        service.subscribeToSharedSession(SESSION_ID, onUpdate, onError);
        await flushPromises();

        expect(onError).toHaveBeenCalledTimes(1);
        expect(onError).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'permission_denied' }),
        );
        expect(onUpdate).not.toHaveBeenCalled();
        expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      });

      it('is called once when onValue throws while attaching', async () => {
        mockOnValue.mockImplementation(() => {
          throw new Error('network error');
        });
        const onError = jest.fn();

        service.subscribeToSharedSession(SESSION_ID, jest.fn(), onError);
        await flushPromises();

        expect(onError).toHaveBeenCalledTimes(1);
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'network' }));
        expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      });

      it('is never called after unsubscribe, even when the sign-in fails late', async () => {
        const signIn = deferred<string>();
        authService.ensureSignedIn.mockReturnValue(signIn.promise);
        const onError = jest.fn();

        const unsubscribe = service.subscribeToSharedSession(SESSION_ID, jest.fn(), onError);
        unsubscribe();
        signIn.reject(authFailure());
        await flushPromises();

        expect(onError).not.toHaveBeenCalled();
        expect(crashReporter.captureException).not.toHaveBeenCalled();
      });

      it('is never called when the server cancels the listener after unsubscribe', async () => {
        let cancelListener: (error: Error) => void = () => undefined;
        mockOnValue.mockImplementation((_ref, _onNext, cancel) => {
          cancelListener = cancel;
          return jest.fn();
        });
        const onError = jest.fn();

        const unsubscribe = service.subscribeToSharedSession(SESSION_ID, jest.fn(), onError);
        await flushPromises();
        unsubscribe();
        cancelListener(new Error('permission denied'));

        expect(onError).not.toHaveBeenCalled();
        expect(crashReporter.captureException).not.toHaveBeenCalled();
      });

      it('is called only once when the server cancels the listener twice', async () => {
        mockOnValue.mockImplementation((_ref, _onNext, cancel) => {
          cancel(new Error('permission denied'));
          cancel(new Error('network error'));
          return jest.fn();
        });
        const onError = jest.fn();

        service.subscribeToSharedSession(SESSION_ID, jest.fn(), onError);
        await flushPromises();

        expect(onError).toHaveBeenCalledTimes(1);
        expect(onError).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'permission_denied' }),
        );
        expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      });

      it('is called only once when the listener is cancelled then onValue throws', async () => {
        mockOnValue.mockImplementation((_ref, _onNext, cancel) => {
          cancel(new Error('permission denied'));
          throw new Error('network error');
        });
        const onError = jest.fn();

        service.subscribeToSharedSession(SESSION_ID, jest.fn(), onError);
        await flushPromises();

        expect(onError).toHaveBeenCalledTimes(1);
        expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      });

      it('still reports the failure when no onError is given', async () => {
        mockOnValue.mockImplementation((_ref, _onNext, cancel) => {
          cancel(new Error('permission denied'));
          return jest.fn();
        });

        expect(() => service.subscribeToSharedSession(SESSION_ID, jest.fn())).not.toThrow();
        await flushPromises();

        expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      });

      it('is not called while the subscription works', async () => {
        mockOnValue.mockImplementation((_ref, onNext) => {
          onNext({ val: () => rawNode() });
          return jest.fn();
        });
        const onError = jest.fn();
        const onUpdate = jest.fn();

        service.subscribeToSharedSession(SESSION_ID, onUpdate, onError);
        await flushPromises();

        expect(onUpdate).toHaveBeenCalledWith(validSession);
        expect(onError).not.toHaveBeenCalled();
      });
    });
  });

  // ─── updateMidpoint ───────────────────────────────────────
  describe('updateMidpoint', () => {
    const midpoint: Coordinates = { latitude: 48.85, longitude: 2.34 };

    it('updates meta/midpoint + meta/midpointRadius on the meta path, nothing else', async () => {
      await service.updateMidpoint(SESSION_ID, midpoint, 1234);

      expect(mockRef).toHaveBeenCalledWith({ __mockDatabase: true }, `sessions/${SESSION_ID}/meta`);
      // No ownerUid here: it is immutable and only written at creation.
      expect(mockUpdate).toHaveBeenCalledWith(
        { __mockRef: true, path: `sessions/${SESSION_ID}/meta` },
        { midpoint: { latitude: 48.85, longitude: 2.34 }, midpointRadius: 1234 },
      );
    });

    it('waits for the identity before touching the database', async () => {
      await service.updateMidpoint(SESSION_ID, midpoint, 1234);

      const signInOrder = authService.ensureSignedIn.mock.invocationCallOrder[0] ?? Number.NaN;
      const refOrder = mockRef.mock.invocationCallOrder[0] ?? Number.NaN;
      expect(signInOrder).toBeLessThan(refOrder);
    });

    it('rejects with auth_unavailable and writes nothing when the sign-in fails', async () => {
      authService.ensureSignedIn.mockRejectedValue(authFailure());

      await expect(service.updateMidpoint(SESSION_ID, midpoint, 1234)).rejects.toMatchObject({
        code: 'auth_unavailable',
      });
      expect(mockUpdate).not.toHaveBeenCalled();
      expect(crashReporter.captureException).not.toHaveBeenCalled();
    });

    it('does NOT leak raw coordinates into logs (RGPD)', async () => {
      const logSpy = jest.spyOn(console, 'log');

      await service.updateMidpoint(SESSION_ID, midpoint, 1234);

      const logged = logSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(logged).not.toContain(String(midpoint.latitude));
      expect(logged).not.toContain(String(midpoint.longitude));
      expect(logged).toContain('Midpoint updated');
    });

    it('maps and reports an update error', async () => {
      mockUpdate.mockRejectedValue(new Error('network unavailable'));

      await expect(service.updateMidpoint(SESSION_ID, midpoint, 1)).rejects.toMatchObject({
        code: 'network',
      });
      expect(crashReporter.captureException).toHaveBeenCalled();
    });
  });

  // ─── removeMember ─────────────────────────────────────────
  describe('removeMember', () => {
    const sessionPath = `sessions/${SESSION_ID}`;
    let warnSpy: jest.SpyInstance;

    beforeEach(() => {
      warnSpy = jest.spyOn(console, 'warn').mockImplementation();
    });

    // [MODIFIED] `memberUids` index (ADR-019): the index entry never outlives its member.
    it('removes only the member node and the caller memberUids entry, in one update (GDPR)', async () => {
      await expect(service.removeMember(SESSION_ID, MEMBER_ID)).resolves.toBeUndefined();

      expect(mockRef).toHaveBeenCalledWith({ __mockDatabase: true }, sessionPath);
      expect(mockUpdate).toHaveBeenCalledTimes(1);
      expect(mockUpdate).toHaveBeenCalledWith(
        { __mockRef: true, path: sessionPath },
        { [`members/${MEMBER_ID}`]: null, [`memberUids/${UID}`]: null },
      );
      expect(mockRemove).not.toHaveBeenCalled();
      expect(crashReporter.captureException).not.toHaveBeenCalled();
    });

    it('waits for the identity before removing', async () => {
      await service.removeMember(SESSION_ID, MEMBER_ID);

      const signInOrder = authService.ensureSignedIn.mock.invocationCallOrder[0] ?? Number.NaN;
      const removeOrder = mockUpdate.mock.invocationCallOrder[0] ?? Number.NaN;
      expect(signInOrder).toBeLessThan(removeOrder);
    });

    it('resolves without removing nor reporting when the sign-in fails', async () => {
      authService.ensureSignedIn.mockRejectedValue(authFailure());

      await expect(service.removeMember(SESSION_ID, MEMBER_ID)).resolves.toBeUndefined();

      expect(mockUpdate).not.toHaveBeenCalled();
      expect(crashReporter.captureException).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('code: auth_unavailable'));
    });

    it('resolves and reports when update() rejects', async () => {
      mockUpdate.mockRejectedValue(new Error('permission denied'));

      await expect(service.removeMember(SESSION_ID, MEMBER_ID)).resolves.toBeUndefined();

      expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'permission_denied' }),
        { tags: { feature: 'share' }, extra: { code: 'permission_denied' } },
      );
    });

    it('resolves even when the crash reporter throws', async () => {
      mockUpdate.mockRejectedValue(new Error('network unavailable'));
      crashReporter.captureException.mockImplementationOnce(() => {
        throw new Error('crash reporter down');
      });

      await expect(service.removeMember(SESSION_ID, MEMBER_ID)).resolves.toBeUndefined();

      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'network' }),
        expect.objectContaining({ tags: { feature: 'share' } }),
      );
    });

    it('resolves when Firebase is not configured (db() throws)', async () => {
      mockGetDatabase.mockImplementation(() => {
        throw new Error('No Firebase App "[DEFAULT]" has been created');
      });

      await expect(service.removeMember(SESSION_ID, MEMBER_ID)).resolves.toBeUndefined();

      expect(mockUpdate).not.toHaveBeenCalled();
      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'not_configured' }),
        expect.objectContaining({ tags: { feature: 'share' } }),
      );
    });

    it('resolves on failure without a crash reporter', async () => {
      mockUpdate.mockRejectedValue(new Error('permission denied'));
      const bare = new FirebaseSessionShareService(authService);

      await expect(bare.removeMember(SESSION_ID, MEMBER_ID)).resolves.toBeUndefined();
    });
  });

  // ─── indexMember ──────────────────────────────────────────
  // [ADDED] ADR-019 — re-join of a member who joined before the index existed.
  describe('indexMember', () => {
    const sessionPath = `sessions/${SESSION_ID}`;
    let warnSpy: jest.SpyInstance;

    beforeEach(() => {
      warnSpy = jest.spyOn(console, 'warn').mockImplementation();
    });

    it('writes only the caller memberUids entry, at the session node', async () => {
      await expect(service.indexMember(SESSION_ID, MEMBER_ID)).resolves.toBeUndefined();

      expect(mockRef).toHaveBeenCalledWith({ __mockDatabase: true }, sessionPath);
      expect(mockUpdate).toHaveBeenCalledTimes(1);
      expect(mockUpdate).toHaveBeenCalledWith(
        { __mockRef: true, path: sessionPath },
        { [`memberUids/${UID}`]: MEMBER_ID },
      );
      expect(crashReporter.captureException).not.toHaveBeenCalled();
    });

    it('waits for the identity before writing', async () => {
      await service.indexMember(SESSION_ID, MEMBER_ID);

      const signInOrder = authService.ensureSignedIn.mock.invocationCallOrder[0] ?? Number.NaN;
      const writeOrder = mockUpdate.mock.invocationCallOrder[0] ?? Number.NaN;
      expect(signInOrder).toBeLessThan(writeOrder);
    });

    it('resolves without writing nor reporting when the sign-in fails', async () => {
      authService.ensureSignedIn.mockRejectedValue(authFailure());

      await expect(service.indexMember(SESSION_ID, MEMBER_ID)).resolves.toBeUndefined();

      expect(mockUpdate).not.toHaveBeenCalled();
      expect(crashReporter.captureException).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('code: auth_unavailable'));
    });

    it('resolves and reports when the rules refuse the entry', async () => {
      mockUpdate.mockRejectedValue(new Error('permission denied'));

      await expect(service.indexMember(SESSION_ID, MEMBER_ID)).resolves.toBeUndefined();

      expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'permission_denied' }),
        { tags: { feature: 'share' }, extra: { code: 'permission_denied' } },
      );
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('code: permission_denied'));
    });

    it('resolves even when the crash reporter throws', async () => {
      mockUpdate.mockRejectedValue(new Error('network unavailable'));
      crashReporter.captureException.mockImplementationOnce(() => {
        throw new Error('crash reporter down');
      });

      await expect(service.indexMember(SESSION_ID, MEMBER_ID)).resolves.toBeUndefined();
    });

    it('resolves when Firebase is not configured (db() throws)', async () => {
      mockGetDatabase.mockImplementation(() => {
        throw new Error('No Firebase App "[DEFAULT]" has been created');
      });

      await expect(service.indexMember(SESSION_ID, MEMBER_ID)).resolves.toBeUndefined();

      expect(mockUpdate).not.toHaveBeenCalled();
      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'not_configured' }),
        expect.objectContaining({ tags: { feature: 'share' } }),
      );
    });

    it('resolves on failure without a crash reporter', async () => {
      mockUpdate.mockRejectedValue(new Error('permission denied'));
      const bare = new FirebaseSessionShareService(authService);

      await expect(bare.indexMember(SESSION_ID, MEMBER_ID)).resolves.toBeUndefined();
    });
  });

  // ─── deleteSharedSession ──────────────────────────────────
  // [ADDED] Join guard — connection check run before the first write of a join.
  describe('ensureConnected', () => {
    it('resolves when online, after reading .info/connected on the same database', async () => {
      await expect(service.ensureConnected()).resolves.toBeUndefined();

      expect(mockRef).toHaveBeenCalledWith({ __mockDatabase: true }, CONNECTED_PATH);
      expect(mockGet).toHaveBeenCalledWith({ __mockRef: true, path: CONNECTED_PATH });
      expect(crashReporter.captureException).not.toHaveBeenCalled();
    });

    it('writes nothing and does not sign in (the connection state is not session data)', async () => {
      await service.ensureConnected();

      expect(mockUpdate).not.toHaveBeenCalled();
      expect(mockRemove).not.toHaveBeenCalled();
      expect(authService.ensureSignedIn).not.toHaveBeenCalled();
    });

    it.each([
      ['false', false],
      ['null', null],
    ])(
      'rejects with network and reports once, as a warning, when .info/connected is %s',
      async (_label, value) => {
        mockConnected(value);

        await expect(service.ensureConnected()).rejects.toMatchObject({
          name: 'SessionShareError',
          code: 'network',
        });
        expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
        // [FIXED] Expected failure: still an event, lowered to the warning level.
        expect(crashReporter.captureException).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'network' }),
          { tags: { feature: 'share' }, extra: { code: 'network' }, level: 'warning' },
        );
        expect(crashReporter.addBreadcrumb).not.toHaveBeenCalled();
        expect(mockUpdate).not.toHaveBeenCalled();
      },
    );

    it('maps and reports a failure of the .info/connected read', async () => {
      mockGet.mockRejectedValue(new Error('permission denied'));

      await expect(service.ensureConnected()).rejects.toMatchObject({
        name: 'SessionShareError',
        code: 'permission_denied',
      });
      expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
    });
  });

  describe('deleteSharedSession', () => {
    it('removes the whole session node (RGPD)', async () => {
      await service.deleteSharedSession(SESSION_ID);

      expect(mockRemove).toHaveBeenCalledWith({
        __mockRef: true,
        path: `sessions/${SESSION_ID}`,
      });
    });

    it('reads .info/connected on the same database before removing', async () => {
      await service.deleteSharedSession(SESSION_ID);

      expect(mockGet).toHaveBeenCalledWith({ __mockRef: true, path: CONNECTED_PATH });
      expect(mockRef).toHaveBeenCalledWith({ __mockDatabase: true }, CONNECTED_PATH);
      const getOrder = mockGet.mock.invocationCallOrder[0] ?? Number.NaN;
      const removeOrder = mockRemove.mock.invocationCallOrder[0] ?? Number.NaN;
      expect(getOrder).toBeLessThan(removeOrder);
    });

    it('waits for the identity before reading the connection state', async () => {
      await service.deleteSharedSession(SESSION_ID);

      const signInOrder = authService.ensureSignedIn.mock.invocationCallOrder[0] ?? Number.NaN;
      const getOrder = mockGet.mock.invocationCallOrder[0] ?? Number.NaN;
      expect(signInOrder).toBeLessThan(getOrder);
    });

    it('rejects with auth_unavailable, reads and removes nothing when the sign-in fails', async () => {
      authService.ensureSignedIn.mockRejectedValue(authFailure());

      await expect(service.deleteSharedSession(SESSION_ID)).rejects.toMatchObject({
        name: 'SessionShareError',
        code: 'auth_unavailable',
      });
      expect(mockGet).not.toHaveBeenCalled();
      expect(mockRemove).not.toHaveBeenCalled();
      expect(crashReporter.captureException).not.toHaveBeenCalled();
    });

    it('maps and reports a removal error', async () => {
      mockRemove.mockRejectedValue(new Error('permission denied'));

      await expect(service.deleteSharedSession(SESSION_ID)).rejects.toMatchObject({
        code: 'permission_denied',
      });
      expect(crashReporter.captureException).toHaveBeenCalled();
    });

    it.each([
      ['permission denied by security rules', 'permission_denied'],
      ['Client is offline', 'network'],
      ['something totally unexpected', 'unknown'],
    ])('maps a Firebase removal error "%s" → %s, as before', async (message, expectedCode) => {
      mockRemove.mockRejectedValue(new Error(message));

      await expect(service.deleteSharedSession(SESSION_ID)).rejects.toMatchObject({
        name: 'SessionShareError',
        code: expectedCode,
      });
      expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
    });

    it('maps and reports a failure of the .info/connected read, without removing', async () => {
      mockGet.mockRejectedValue(new Error('network unavailable'));

      await expect(service.deleteSharedSession(SESSION_ID)).rejects.toMatchObject({
        code: 'network',
      });
      expect(mockRemove).not.toHaveBeenCalled();
      expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
    });

    // ─── Offline: fail fast, nothing queued ─────────────────
    it.each([
      ['false', false],
      ['null', null],
    ])(
      'rejects with network and never calls remove when .info/connected is %s',
      async (_label, connected) => {
        mockConnected(connected);

        await expect(service.deleteSharedSession(SESSION_ID)).rejects.toMatchObject({
          name: 'SessionShareError',
          code: 'network',
        });
        // No remove() → nothing is queued by the SDK for a later reconnection.
        expect(mockRemove).not.toHaveBeenCalled();
        // [FIXED] Expected failure: a breadcrumb only, no event.
        expect(crashReporter.captureException).not.toHaveBeenCalled();
        expect(crashReporter.addBreadcrumb).toHaveBeenCalledTimes(1);
        expect(crashReporter.addBreadcrumb).toHaveBeenCalledWith({
          message: 'Offline, shared session not deleted',
          category: 'share',
          level: 'info',
          data: { code: 'network' },
        });
      },
    );

    it('still reports a raw Firebase "network" error as an error event, not a warning', async () => {
      mockRemove.mockRejectedValue(new Error('Client is offline'));

      await expect(service.deleteSharedSession(SESSION_ID)).rejects.toMatchObject({
        code: 'network',
      });
      // Offline, RTDB does not reject: such an error is abnormal and keeps its full report.
      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'network' }),
        { tags: { feature: 'share' }, extra: { code: 'network' } },
      );
      expect(crashReporter.addBreadcrumb).not.toHaveBeenCalled();
    });

    // ─── Deadline (fake timers) ─────────────────────────────
    describe('deadline', () => {
      beforeEach(() => {
        jest.useFakeTimers();
      });

      afterEach(() => {
        jest.useRealTimers();
      });

      it('rejects with network at DELETE_SESSION_TIMEOUT_MS when remove never settles', async () => {
        mockRemove.mockReturnValue(new Promise<void>(() => undefined));
        let settled = false;
        // Capture the outcome now so the rejection is never unhandled.
        const outcome = service.deleteSharedSession(SESSION_ID).then(
          () => {
            settled = true;
            return 'resolved';
          },
          (error: unknown) => {
            settled = true;
            return error;
          },
        );
        // The deadline is armed after the sign-in and the `.info/connected` read resolve: let
        // them run first, otherwise the clock would advance before the timer exists.
        for (
          let hop = 0;
          hop < MAX_MICROTASK_HOPS && mockRemove.mock.calls.length === 0;
          hop += 1
        ) {
          await Promise.resolve();
        }
        expect(mockRemove).toHaveBeenCalledTimes(1);
        expect(jest.getTimerCount()).toBe(1);

        await jest.advanceTimersByTimeAsync(DELETE_SESSION_TIMEOUT_MS - 1);
        expect(settled).toBe(false);

        await jest.advanceTimersByTimeAsync(1);
        expect(settled).toBe(true);
        expect(await outcome).toMatchObject({ name: 'SessionShareError', code: 'network' });
        expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
        // [FIXED] Still reported, lowered to the warning level.
        expect(crashReporter.captureException).toHaveBeenCalledWith(
          expect.objectContaining({ code: 'network' }),
          { tags: { feature: 'share' }, extra: { code: 'network' }, level: 'warning' },
        );
        expect(jest.getTimerCount()).toBe(0);
      });

      it('uses a 15 s deadline', () => {
        expect(DELETE_SESSION_TIMEOUT_MS).toBe(15_000);
      });

      it('leaves no pending timer after a successful removal', async () => {
        const clearSpy = jest.spyOn(global, 'clearTimeout');

        await service.deleteSharedSession(SESSION_ID);

        expect(jest.getTimerCount()).toBe(0);
        expect(clearSpy).toHaveBeenCalledTimes(1);
      });

      it('leaves no pending timer after a Firebase removal error', async () => {
        mockRemove.mockRejectedValue(new Error('permission denied'));

        await expect(service.deleteSharedSession(SESSION_ID)).rejects.toMatchObject({
          code: 'permission_denied',
        });
        expect(jest.getTimerCount()).toBe(0);
      });

      it('arms no timer when offline', async () => {
        mockConnected(false);

        await expect(service.deleteSharedSession(SESSION_ID)).rejects.toMatchObject({
          code: 'network',
        });
        expect(jest.getTimerCount()).toBe(0);
      });

      it('arms no timer when the sign-in fails', async () => {
        authService.ensureSignedIn.mockRejectedValue(authFailure());

        await expect(service.deleteSharedSession(SESSION_ID)).rejects.toMatchObject({
          code: 'auth_unavailable',
        });
        expect(jest.getTimerCount()).toBe(0);
      });
    });
  });

  // ─── error mapping ────────────────────────────────────────
  describe('error mapping', () => {
    it.each([
      ['permission denied by security rules', 'permission_denied'],
      ['Client is offline', 'network'],
      ['network unavailable', 'network'],
      ['No Firebase App has been created', 'not_configured'],
      ['default app not initialized', 'not_configured'],
      ['something totally unexpected', 'unknown'],
    ])('maps "%s" → %s', async (message, expectedCode) => {
      mockUpdate.mockRejectedValue(new Error(message));

      await expect(service.createSharedSession(validSession, 'guest')).rejects.toMatchObject({
        code: expectedCode,
      });
    });

    it('preserves an already-typed SessionShareError code', async () => {
      // invalid_data is thrown by parseSession (already typed) then re-mapped without changing the code.
      mockGet.mockResolvedValue({
        val: () => rawNode({ meta: { createdAt: NOW } }),
      });

      await expect(service.fetchSharedSession(SESSION_ID)).rejects.toMatchObject({
        code: 'invalid_data',
      });
    });
  });

  // ─── without crash reporter ───────────────────────────────
  describe('without crash reporter', () => {
    it('does not throw when crashReporter is undefined', async () => {
      const bare = new FirebaseSessionShareService(authService);

      await expect(bare.deleteSharedSession(SESSION_ID)).resolves.toBeUndefined();
    });
  });

  // ─── db() target RTDB instance (fallback, empty FIREBASE_DATABASE_URL) ──
  describe('db() target RTDB instance — empty FIREBASE_DATABASE_URL', () => {
    it('calls getDatabase with getApp() only (no url) on the fallback branch', async () => {
      const appHandle = { name: '[DEFAULT]' };
      mockGetApp.mockReturnValue(appHandle);

      await service.deleteSharedSession(SESSION_ID);

      expect(mockGetApp).toHaveBeenCalled();
      expect(mockGetDatabase).toHaveBeenCalledWith(appHandle);
      const lastCall = mockGetDatabase.mock.calls.at(-1);
      expect(lastCall).toHaveLength(1);
    });
  });
});

// ─── db() target RTDB instance — EU URL defined ─────────────
// EU branch: non-empty FIREBASE_DATABASE_URL → getDatabase(getApp(), url).
describe('FirebaseSessionShareService db() — EU FIREBASE_DATABASE_URL defined', () => {
  const EU_DATABASE_URL = 'https://mivro-40125-default-rtdb.europe-west1.firebasedatabase.app/';

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.resetModules();
  });

  it('calls getDatabase WITH the EU url when FIREBASE_DATABASE_URL is set', async () => {
    const config = require('react-native-config') as { FIREBASE_DATABASE_URL: string };
    const original = config.FIREBASE_DATABASE_URL;
    config.FIREBASE_DATABASE_URL = EU_DATABASE_URL;
    const euAuthService = mock<IAnonymousAuthService>();
    euAuthService.ensureSignedIn.mockResolvedValue(UID);

    try {
      await jest.isolateModulesAsync(async () => {
        const appHandle = { name: '[DEFAULT]' };
        const { getApp: getAppEu } = require('@react-native-firebase/app') as { getApp: jest.Mock };
        const {
          getDatabase: getDatabaseEu,
          ref: refEu,
          remove: removeEu,
          get: getEu,
        } = require('@react-native-firebase/database') as {
          getDatabase: jest.Mock;
          ref: jest.Mock;
          remove: jest.Mock;
          get: jest.Mock;
        };
        getAppEu.mockReset().mockReturnValue(appHandle);
        getDatabaseEu.mockReset().mockReturnValue({ __mockDatabase: true });
        refEu.mockReset().mockImplementation((_db, path) => ({ __mockRef: true, path }));
        removeEu.mockReset().mockResolvedValue(undefined);
        // The isolated registry has its own `get` mock: report the client online.
        mockConnected(true, getEu.mockReset());

        const { FirebaseSessionShareService: ServiceEu } =
          require('@services/infra/realtime/FirebaseSessionShareService') as {
            FirebaseSessionShareService: typeof FirebaseSessionShareService;
          };

        await new ServiceEu(euAuthService).deleteSharedSession(SESSION_ID);

        expect(getDatabaseEu).toHaveBeenCalledWith(appHandle, EU_DATABASE_URL);
      });
    } finally {
      config.FIREBASE_DATABASE_URL = original;
    }
  });
});
