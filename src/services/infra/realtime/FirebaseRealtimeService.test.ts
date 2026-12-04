/**
 * @file FirebaseRealtimeService.test.ts
 * @description Unit tests for the FirebaseRealtimeService adapter (modular API).
 *
 *              The base mock of the `@react-native-firebase/database` module comes from
 *              jest.setup.js; here we grab references to the mocked functions and override them
 *              per test.
 *
 *              [ADDED] Anonymous Auth: the identity port is a typed mock (`IAnonymousAuthService`).
 *              The tests check that it is awaited before every database access, that nothing is
 *              read or written when it rejects (`auth_unavailable`, not reported a second time),
 *              that the `uid` is stamped in the participant node and in the onDisconnect write,
 *              and that the subscription is attached only once the identity is available.
 *
 * @module services/infra/realtime/FirebaseRealtimeService.test
 */

// [ADDED] F4 — FirebaseRealtimeService unit tests
import { getApp } from '@react-native-firebase/app';
import {
  getDatabase,
  onDisconnect,
  onValue,
  ref,
  remove,
  serverTimestamp,
  update,
} from '@react-native-firebase/database';
import { mock, mockReset } from 'jest-mock-extended';
import type { RealtimeLocationUpdate } from '@entities/RealtimeParticipant';
import {
  AnonymousAuthError,
  type IAnonymousAuthService,
} from '@services/domain/auth/IAnonymousAuthService';
import type { ICrashReporter } from '@services/domain/crash/ICrashReporter';
import { RealtimeError } from '@services/domain/realtime/IRealtimeService';
import { FirebaseRealtimeService } from '@services/infra/realtime/FirebaseRealtimeService';

const mockGetDatabase = getDatabase as jest.Mock;
const mockGetApp = getApp as jest.Mock;
const mockRef = ref as jest.Mock;
const mockOnValue = onValue as jest.Mock;
const mockOnDisconnect = onDisconnect as jest.Mock;
const mockUpdate = update as jest.Mock;
const mockRemove = remove as jest.Mock;
const mockServerTimestamp = serverTimestamp as jest.Mock;

const SESSION_ID = 'session-001';
const PARTICIPANT_ID = '550e8400-e29b-41d4-a716-446655440000';
/** Anonymous identity returned by the mocked identity port */
const UID = 'anon-uid-7f3c9e21';

const validLocation: RealtimeLocationUpdate = {
  latitude: 48.8566,
  longitude: 2.3522,
  speed: 12.4,
  heading: 90,
};

/** Valid Firebase entry (without participantId, which is the key) */
const validRawEntry = {
  latitude: 48.8566,
  longitude: 2.3522,
  updatedAt: 1_700_000_000_000,
  speed: 10,
  heading: 180,
  isOnline: true,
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

describe('FirebaseRealtimeService', () => {
  const crashReporter = mock<ICrashReporter>();
  const authService = mock<IAnonymousAuthService>();
  let service: FirebaseRealtimeService;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'warn').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();

    // Restores the default implementations (clearAllMocks clears the return values).
    mockGetDatabase.mockReturnValue({ __mockDatabase: true });
    mockRef.mockImplementation((_db, path) => ({ __mockRef: true, path }));
    mockOnValue.mockReturnValue(jest.fn());
    mockOnDisconnect.mockReturnValue({
      update: jest.fn().mockResolvedValue(undefined),
      cancel: jest.fn().mockResolvedValue(undefined),
    });
    mockUpdate.mockResolvedValue(undefined);
    mockRemove.mockResolvedValue(undefined);
    mockServerTimestamp.mockReturnValue({ '.sv': 'timestamp' });

    mockReset(authService);
    authService.ensureSignedIn.mockResolvedValue(UID);

    service = new FirebaseRealtimeService(authService, crashReporter);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ─── subscribeToSession ───────────────────────────────────
  describe('subscribeToSession', () => {
    it('subscribes on the correct participants path', async () => {
      service.subscribeToSession(SESSION_ID, jest.fn());
      await flushPromises();

      expect(mockRef).toHaveBeenCalledWith(
        { __mockDatabase: true },
        `sessions/${SESSION_ID}/participants`,
      );
      expect(mockOnValue).toHaveBeenCalledWith(
        { __mockRef: true, path: `sessions/${SESSION_ID}/participants` },
        expect.any(Function),
        expect.any(Function),
      );
    });

    it('parses valid entries via Zod and forwards them', async () => {
      mockOnValue.mockImplementation((_ref, onNext) => {
        onNext({ val: () => ({ [PARTICIPANT_ID]: { ...validRawEntry, uid: UID } }) });
        return jest.fn();
      });
      const onUpdate = jest.fn();

      service.subscribeToSession(SESSION_ID, onUpdate);
      await flushPromises();

      expect(onUpdate).toHaveBeenCalledWith([
        { participantId: PARTICIPANT_ID, ...validRawEntry, uid: UID },
      ]);
    });

    it('still accepts an entry without uid (optional on read)', async () => {
      mockOnValue.mockImplementation((_ref, onNext) => {
        onNext({ val: () => ({ [PARTICIPANT_ID]: validRawEntry }) });
        return jest.fn();
      });
      const onUpdate = jest.fn();

      service.subscribeToSession(SESSION_ID, onUpdate);
      await flushPromises();

      expect(onUpdate).toHaveBeenCalledWith([{ participantId: PARTICIPANT_ID, ...validRawEntry }]);
    });

    it('skips invalid entries (Zod failure) without crashing', async () => {
      mockOnValue.mockImplementation((_ref, onNext) => {
        onNext({
          val: () => ({
            [PARTICIPANT_ID]: validRawEntry,
            'bad-1': {
              latitude: 999,
              longitude: 2,
              updatedAt: 1,
              speed: 1,
              heading: 1,
              isOnline: true,
            },
            'bad-2': { latitude: 1 }, // missing fields
            'bad-3': null,
            'bad-4': { ...validRawEntry, uid: '' }, // empty uid
          }),
        });
        return jest.fn();
      });
      const onUpdate = jest.fn();

      service.subscribeToSession(SESSION_ID, onUpdate);
      await flushPromises();

      const forwarded = onUpdate.mock.calls[0]?.[0];
      expect(forwarded).toHaveLength(1);
      expect(forwarded[0].participantId).toBe(PARTICIPANT_ID);
      expect(crashReporter.captureMessage).toHaveBeenCalledWith(
        'Realtime: invalid participant data skipped',
        expect.objectContaining({ level: 'warning', extra: { invalidCount: 4 } }),
      );
    });

    it('returns empty list when snapshot value is null', async () => {
      mockOnValue.mockImplementation((_ref, onNext) => {
        onNext({ val: () => null });
        return jest.fn();
      });
      const onUpdate = jest.fn();

      service.subscribeToSession(SESSION_ID, onUpdate);
      await flushPromises();

      expect(onUpdate).toHaveBeenCalledWith([]);
    });

    it('returns a working unsubscribe function', async () => {
      const innerUnsub = jest.fn();
      mockOnValue.mockReturnValue(innerUnsub);

      const unsubscribe = service.subscribeToSession(SESSION_ID, jest.fn());
      await flushPromises();
      unsubscribe();
      unsubscribe();

      expect(innerUnsub).toHaveBeenCalledTimes(1);
    });

    it('reports cancel-callback errors to the crash reporter', async () => {
      mockOnValue.mockImplementation((_ref, _onNext, onError) => {
        onError(new Error('permission denied'));
        return jest.fn();
      });

      service.subscribeToSession(SESSION_ID, jest.fn());
      await flushPromises();

      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'permission_denied' }),
        expect.objectContaining({ tags: { feature: 'realtime' } }),
      );
    });

    it('reports a failure to attach the listener, without throwing', async () => {
      mockOnValue.mockImplementation(() => {
        throw new Error('permission denied');
      });

      service.subscribeToSession(SESSION_ID, jest.fn());
      await flushPromises();

      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'permission_denied' }),
        expect.objectContaining({ tags: { feature: 'realtime' } }),
      );
    });

    it('maps init errors to not_configured (Firebase not configured)', () => {
      mockGetDatabase.mockImplementation(() => {
        throw new Error('No Firebase App "[DEFAULT]" has been created');
      });

      expect(() => service.subscribeToSession(SESSION_ID, jest.fn())).toThrow(
        expect.objectContaining({ code: 'not_configured' }),
      );
    });

    // ─── Deferred attachment (Anonymous Auth) ───────────────
    describe('deferred attachment', () => {
      it('attaches the listener only once the identity is available', async () => {
        const signIn = deferred<string>();
        authService.ensureSignedIn.mockReturnValue(signIn.promise);

        service.subscribeToSession(SESSION_ID, jest.fn());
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

        const unsubscribe = service.subscribeToSession(SESSION_ID, jest.fn());
        unsubscribe();
        signIn.resolve(UID);
        await flushPromises();

        expect(mockOnValue).not.toHaveBeenCalled();
      });

      it('attaches nothing and only logs when the sign-in fails', async () => {
        authService.ensureSignedIn.mockRejectedValue(authFailure());
        const errorSpy = jest.spyOn(console, 'error');

        expect(() => service.subscribeToSession(SESSION_ID, jest.fn())).not.toThrow();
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

        const unsubscribe = service.subscribeToSession(SESSION_ID, jest.fn());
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

        service.subscribeToSession(SESSION_ID, jest.fn(), onError);
        await flushPromises();

        expect(onError).toHaveBeenCalledTimes(1);
        const [error] = onError.mock.calls[0] ?? [];
        expect(error).toBeInstanceOf(RealtimeError);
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

        service.subscribeToSession(SESSION_ID, onUpdate, onError);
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

        service.subscribeToSession(SESSION_ID, jest.fn(), onError);
        await flushPromises();

        expect(onError).toHaveBeenCalledTimes(1);
        expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'network' }));
        expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      });

      it('is never called after unsubscribe, even when the sign-in fails late', async () => {
        const signIn = deferred<string>();
        authService.ensureSignedIn.mockReturnValue(signIn.promise);
        const onError = jest.fn();

        const unsubscribe = service.subscribeToSession(SESSION_ID, jest.fn(), onError);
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

        const unsubscribe = service.subscribeToSession(SESSION_ID, jest.fn(), onError);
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

        service.subscribeToSession(SESSION_ID, jest.fn(), onError);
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

        service.subscribeToSession(SESSION_ID, jest.fn(), onError);
        await flushPromises();

        expect(onError).toHaveBeenCalledTimes(1);
        expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      });

      it('still reports the failure when no onError is given', async () => {
        mockOnValue.mockImplementation((_ref, _onNext, cancel) => {
          cancel(new Error('permission denied'));
          return jest.fn();
        });

        expect(() => service.subscribeToSession(SESSION_ID, jest.fn())).not.toThrow();
        await flushPromises();

        expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      });

      it('is not called while the subscription works', async () => {
        mockOnValue.mockImplementation((_ref, onNext) => {
          onNext({ val: () => ({ [PARTICIPANT_ID]: validRawEntry }) });
          return jest.fn();
        });
        const onError = jest.fn();
        const onUpdate = jest.fn();

        service.subscribeToSession(SESSION_ID, onUpdate, onError);
        await flushPromises();

        expect(onUpdate).toHaveBeenCalledTimes(1);
        expect(onError).not.toHaveBeenCalled();
      });
    });
  });

  // ─── publishLocation ──────────────────────────────────────
  describe('publishLocation', () => {
    it('writes the position BEFORE arming onDisconnect (isOnline=false + uid)', async () => {
      const callOrder: string[] = [];
      const disconnectUpdate = jest.fn().mockImplementation(() => {
        callOrder.push('onDisconnect.update');
        return Promise.resolve();
      });
      mockOnDisconnect.mockReturnValue({ update: disconnectUpdate, cancel: jest.fn() });
      mockUpdate.mockImplementation(() => {
        callOrder.push('update');
        return Promise.resolve();
      });

      await service.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation);

      // The rules check an armed merge child by child against stored data: armed on a node that
      // does not exist yet, it is refused (J-072, databaseRules.rules.test.ts).
      expect(disconnectUpdate).toHaveBeenCalledWith({ isOnline: false, uid: UID });
      expect(callOrder).toEqual(['update', 'onDisconnect.update']);
    });

    it('writes the correct path with uid, serverTimestamp and isOnline=true', async () => {
      await service.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation);

      expect(mockRef).toHaveBeenCalledWith(
        { __mockDatabase: true },
        `sessions/${SESSION_ID}/participants/${PARTICIPANT_ID}`,
      );
      expect(mockServerTimestamp).toHaveBeenCalled();
      expect(mockUpdate).toHaveBeenCalledWith(
        { __mockRef: true, path: `sessions/${SESSION_ID}/participants/${PARTICIPANT_ID}` },
        {
          uid: UID,
          latitude: validLocation.latitude,
          longitude: validLocation.longitude,
          speed: validLocation.speed,
          heading: validLocation.heading,
          isOnline: true,
          updatedAt: { '.sv': 'timestamp' },
        },
      );
    });

    it('waits for the identity before touching the database', async () => {
      await service.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation);

      const signInOrder = authService.ensureSignedIn.mock.invocationCallOrder[0] ?? Number.NaN;
      const refOrder = mockRef.mock.invocationCallOrder[0] ?? Number.NaN;
      expect(signInOrder).toBeLessThan(refOrder);
      expect(authService.ensureSignedIn).toHaveBeenCalledTimes(1);
    });

    it('rejects with auth_unavailable and writes nothing when the sign-in fails', async () => {
      authService.ensureSignedIn.mockRejectedValue(authFailure());

      await expect(
        service.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation),
      ).rejects.toMatchObject({ name: 'RealtimeError', code: 'auth_unavailable' });

      expect(mockRef).not.toHaveBeenCalled();
      expect(mockOnDisconnect).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
      // Reported once, by the identity adapter, not again here.
      expect(crashReporter.captureException).not.toHaveBeenCalled();
    });

    it('maps a sign-in failure to auth_unavailable even when its message says network', async () => {
      authService.ensureSignedIn.mockRejectedValue(
        new AnonymousAuthError('network request failed', 'auth_unavailable'),
      );

      await expect(
        service.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation),
      ).rejects.toMatchObject({ code: 'auth_unavailable' });
    });

    it('maps network errors and reports them', async () => {
      mockUpdate.mockRejectedValue(new Error('network request failed'));

      await expect(
        service.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation),
      ).rejects.toMatchObject({ code: 'network' });
      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'network' }),
        expect.objectContaining({ tags: { feature: 'realtime' } }),
      );
    });

    it('does not arm onDisconnect when the position write fails', async () => {
      mockUpdate.mockRejectedValue(new Error('permission denied by security rules'));

      await expect(
        service.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation),
      ).rejects.toMatchObject({ code: 'permission_denied' });
      expect(mockOnDisconnect).not.toHaveBeenCalled();
    });

    it('does NOT leak raw coordinates nor the uid into logs', async () => {
      const logSpy = jest.spyOn(console, 'log');

      await service.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation);

      const logged = logSpy.mock.calls.map((c) => c.join(' ')).join('\n');
      expect(logged).not.toContain(String(validLocation.latitude));
      expect(logged).not.toContain(String(validLocation.longitude));
      expect(logged).not.toContain(UID);
      // The speed (not identifying) stays allowed.
      expect(logged).toContain('Location published');
    });
  });

  // ─── leaveSession ─────────────────────────────────────────
  describe('leaveSession', () => {
    it('cancels onDisconnect then removes the participant node', async () => {
      const callOrder: string[] = [];
      const cancel = jest.fn().mockImplementation(() => {
        callOrder.push('cancel');
        return Promise.resolve();
      });
      mockOnDisconnect.mockReturnValue({ update: jest.fn(), cancel });
      mockRemove.mockImplementation(() => {
        callOrder.push('remove');
        return Promise.resolve();
      });

      await service.leaveSession(SESSION_ID, PARTICIPANT_ID);

      expect(cancel).toHaveBeenCalled();
      expect(mockRemove).toHaveBeenCalledWith({
        __mockRef: true,
        path: `sessions/${SESSION_ID}/participants/${PARTICIPANT_ID}`,
      });
      expect(callOrder).toEqual(['cancel', 'remove']);
    });

    // J-072: a publish arms its onDisconnect only after its write is acknowledged. A cancel sent
    // in between cancels nothing, and the late arming outlives the removal (ghost node).
    describe('with a publish still in flight', () => {
      /**
       * Holds the position write until the test releases it, and records the call order.
       *
       * @param outcome - How the held write settles
       * @returns The release function and the recorded call order
       */
      const holdPositionWrite = (
        outcome: 'resolve' | 'reject',
      ): { release: () => void; callOrder: string[] } => {
        const callOrder: string[] = [];
        let release: () => void = () => undefined;
        mockUpdate.mockImplementation(
          () =>
            new Promise<void>((resolve, reject) => {
              callOrder.push('update');
              release = () =>
                outcome === 'resolve'
                  ? resolve()
                  : reject(new Error('permission denied by security rules'));
            }),
        );
        mockOnDisconnect.mockReturnValue({
          update: jest.fn().mockImplementation(() => {
            callOrder.push('onDisconnect.update');
            return Promise.resolve();
          }),
          cancel: jest.fn().mockImplementation(() => {
            callOrder.push('cancel');
            return Promise.resolve();
          }),
        });
        mockRemove.mockImplementation(() => {
          callOrder.push('remove');
          return Promise.resolve();
        });
        return { release: () => release(), callOrder };
      };

      it('waits for the arming before cancelling it, then removes the node', async () => {
        const { release, callOrder } = holdPositionWrite('resolve');

        const publishing = service.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation);
        const leaving = service.leaveSession(SESSION_ID, PARTICIPANT_ID);
        await flushPromises();
        expect(callOrder).toEqual(['update']);

        release();
        await Promise.all([publishing, leaving]);

        expect(callOrder).toEqual(['update', 'onDisconnect.update', 'cancel', 'remove']);
      });

      it('still cancels and removes when the publish in flight fails', async () => {
        const { release, callOrder } = holdPositionWrite('reject');

        const publishing = service.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation);
        const leaving = service.leaveSession(SESSION_ID, PARTICIPANT_ID);
        await flushPromises();
        expect(callOrder).toEqual(['update']);
        release();

        await expect(publishing).rejects.toMatchObject({ code: 'permission_denied' });
        await expect(leaving).resolves.toBeUndefined();
        expect(callOrder).toEqual(['update', 'cancel', 'remove']);
      });

      it('waits for every publish in flight on the node, not only the last one', async () => {
        const { callOrder } = holdPositionWrite('resolve');
        const releases: Array<() => void> = [];
        mockUpdate.mockImplementation(
          () =>
            new Promise<void>((resolve) => {
              callOrder.push('update');
              releases.push(resolve);
            }),
        );

        const first = service.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation);
        const second = service.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation);
        const leaving = service.leaveSession(SESSION_ID, PARTICIPANT_ID);
        await flushPromises();
        expect(callOrder).toEqual(['update', 'update']);

        // The second write settles first: the departure must still wait for the first one.
        releases[1]?.();
        await second;
        await flushPromises();
        expect(callOrder).toEqual(['update', 'update', 'onDisconnect.update']);

        releases[0]?.();
        await Promise.all([first, leaving]);
        expect(callOrder).toEqual([
          'update',
          'update',
          'onDisconnect.update',
          'onDisconnect.update',
          'cancel',
          'remove',
        ]);
      });

      it('does not wait for a publish of another participant', async () => {
        const { release, callOrder } = holdPositionWrite('resolve');

        const publishing = service.publishLocation(SESSION_ID, 'other-participant', validLocation);
        await service.leaveSession(SESSION_ID, PARTICIPANT_ID);

        expect(callOrder).toEqual(['update', 'cancel', 'remove']);
        release();
        await publishing;
      });
    });

    it('waits for the identity before touching the database', async () => {
      await service.leaveSession(SESSION_ID, PARTICIPANT_ID);

      const signInOrder = authService.ensureSignedIn.mock.invocationCallOrder[0] ?? Number.NaN;
      const refOrder = mockRef.mock.invocationCallOrder[0] ?? Number.NaN;
      expect(signInOrder).toBeLessThan(refOrder);
    });

    it('rejects with auth_unavailable and removes nothing when the sign-in fails', async () => {
      authService.ensureSignedIn.mockRejectedValue(authFailure());

      await expect(service.leaveSession(SESSION_ID, PARTICIPANT_ID)).rejects.toMatchObject({
        code: 'auth_unavailable',
      });

      expect(mockOnDisconnect).not.toHaveBeenCalled();
      expect(mockRemove).not.toHaveBeenCalled();
      expect(crashReporter.captureException).not.toHaveBeenCalled();
    });

    it('maps and reports removal errors as a RealtimeError', async () => {
      mockRemove.mockRejectedValue(new Error('permission denied'));

      await expect(service.leaveSession(SESSION_ID, PARTICIPANT_ID)).rejects.toMatchObject({
        name: 'RealtimeError',
        code: 'permission_denied',
      });
      expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'permission_denied' }),
        expect.objectContaining({ tags: { feature: 'realtime' } }),
      );
    });

    // ─── onDisconnect cancel failure ──────────────────────────
    // The cancel only prevents the server from recreating the node on disconnect: its failure
    // must not stop the GDPR removal. Guards: without the dedicated try/catch around `cancel()`,
    // `remove` is never called and the method rejects; without the `auth_unavailable` skip in
    // `report()`, the identity-failure case gets a report.
    it('still removes the node and resolves when the onDisconnect cancel fails', async () => {
      const cancel = jest.fn().mockRejectedValue(new Error('network unavailable'));
      mockOnDisconnect.mockReturnValue({ update: jest.fn(), cancel });

      await expect(service.leaveSession(SESSION_ID, PARTICIPANT_ID)).resolves.toBeUndefined();

      expect(cancel).toHaveBeenCalledTimes(1);
      expect(mockRemove).toHaveBeenCalledTimes(1);
      expect(mockRemove).toHaveBeenCalledWith({
        __mockRef: true,
        path: `sessions/${SESSION_ID}/participants/${PARTICIPANT_ID}`,
      });
      expect(crashReporter.captureException).toHaveBeenCalledTimes(1);
      expect(crashReporter.captureException).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'RealtimeError', code: 'network' }),
        expect.objectContaining({ tags: { feature: 'realtime' } }),
      );
      expect(console.warn).toHaveBeenCalledWith(
        expect.stringContaining('removing the node anyway'),
      );
    });

    it('does not report a cancel failure caused by the anonymous identity', async () => {
      const cancel = jest.fn().mockRejectedValue(authFailure());
      mockOnDisconnect.mockReturnValue({ update: jest.fn(), cancel });

      await expect(service.leaveSession(SESSION_ID, PARTICIPANT_ID)).resolves.toBeUndefined();

      expect(mockRemove).toHaveBeenCalledTimes(1);
      expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('auth_unavailable'));
      expect(crashReporter.captureException).not.toHaveBeenCalled();
    });

    it('rejects with the removal error when both the cancel and the removal fail', async () => {
      const cancel = jest.fn().mockRejectedValue(new Error('network unavailable'));
      mockOnDisconnect.mockReturnValue({ update: jest.fn(), cancel });
      mockRemove.mockRejectedValue(new Error('permission denied'));

      await expect(service.leaveSession(SESSION_ID, PARTICIPANT_ID)).rejects.toMatchObject({
        name: 'RealtimeError',
        code: 'permission_denied',
      });

      expect(mockRemove).toHaveBeenCalledTimes(1);
      // One report for the cancel, one for the removal.
      expect(crashReporter.captureException).toHaveBeenCalledTimes(2);
      expect(crashReporter.captureException).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ code: 'network' }),
        expect.anything(),
      );
      expect(crashReporter.captureException).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ code: 'permission_denied' }),
        expect.anything(),
      );
    });
  });

  // ─── error mapping ────────────────────────────────────────
  describe('error mapping', () => {
    it.each([
      ['permission denied by security rules', 'permission_denied'],
      ['Client is offline', 'network'],
      ['network unavailable', 'network'],
      ['No Firebase App has been created', 'not_configured'],
      ['something totally unexpected', 'unknown'],
    ])('maps "%s" → %s', async (message, expectedCode) => {
      mockUpdate.mockRejectedValue(new Error(message));

      await expect(
        service.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation),
      ).rejects.toMatchObject({ code: expectedCode });
    });
  });

  // ─── without crash reporter ───────────────────────────────
  describe('without crash reporter', () => {
    it('does not throw when crashReporter is undefined', async () => {
      const bare = new FirebaseRealtimeService(authService);

      await expect(
        bare.publishLocation(SESSION_ID, PARTICIPANT_ID, validLocation),
      ).resolves.toBeUndefined();
    });
  });

  // ─── db() target RTDB instance (F4 — EU wiring) ───────────
  // Empty FIREBASE_DATABASE_URL (default mock of jest.setup.js) → fallback
  // getDatabase(getApp()) WITHOUT url. Branch covered by the service imported
  // at the top of the file (the react-native-config mock is frozen at import).
  describe('db() target RTDB instance — empty FIREBASE_DATABASE_URL', () => {
    it('calls getDatabase with getApp() only (no url) → fallback default instance', () => {
      const appHandle = { name: '[DEFAULT]' };
      mockGetApp.mockReturnValue(appHandle);

      service.subscribeToSession(SESSION_ID, jest.fn());

      expect(mockGetApp).toHaveBeenCalled();
      expect(mockGetDatabase).toHaveBeenCalledWith(appHandle);
      // A single argument: no URL passed on the fallback branch.
      const lastCall = mockGetDatabase.mock.calls.at(-1);
      expect(lastCall).toHaveLength(1);
    });
  });
});

// ─── db() target RTDB instance — EU URL defined ─────────────
// EU branch: non-empty FIREBASE_DATABASE_URL → getDatabase(getApp(), url).
// The react-native-config mock is overridden BEFORE (re)importing the service,
// in an isolated module registry (jest.isolateModules) so as not to pollute
// the other suites frozen on the empty URL of jest.setup.js.
describe('db() target RTDB instance — EU FIREBASE_DATABASE_URL defined', () => {
  const EU_DATABASE_URL = 'https://mivro-40125-default-rtdb.europe-west1.firebasedatabase.app/';

  beforeEach(() => {
    jest.spyOn(console, 'log').mockImplementation();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.resetModules();
  });

  it('calls getDatabase WITH the EU url when FIREBASE_DATABASE_URL is set', () => {
    // The object returned by the react-native-config mock (jest.setup.js) is
    // frozen at module level; its key is mutated to simulate the EU env, then
    // the service is re-required in an isolated registry so it reads the value again.
    const config = require('react-native-config') as { FIREBASE_DATABASE_URL: string };
    const original = config.FIREBASE_DATABASE_URL;
    config.FIREBASE_DATABASE_URL = EU_DATABASE_URL;
    const euAuthService = mock<IAnonymousAuthService>();
    euAuthService.ensureSignedIn.mockResolvedValue(UID);

    try {
      jest.isolateModules(() => {
        const appHandle = { name: '[DEFAULT]' };
        const { getApp: getAppEu } = require('@react-native-firebase/app') as {
          getApp: jest.Mock;
        };
        const { getDatabase: getDatabaseEu, onValue: onValueEu } =
          require('@react-native-firebase/database') as {
            getDatabase: jest.Mock;
            onValue: jest.Mock;
          };
        getAppEu.mockReset().mockReturnValue(appHandle);
        getDatabaseEu.mockReset().mockReturnValue({ __mockDatabase: true });
        onValueEu.mockReset().mockReturnValue(jest.fn());

        const { FirebaseRealtimeService: ServiceEu } =
          require('@services/infra/realtime/FirebaseRealtimeService') as {
            FirebaseRealtimeService: typeof FirebaseRealtimeService;
          };

        // The database reference is built synchronously, before the identity resolves.
        new ServiceEu(euAuthService).subscribeToSession(SESSION_ID, jest.fn());

        expect(getDatabaseEu).toHaveBeenCalledWith(appHandle, EU_DATABASE_URL);
      });
    } finally {
      config.FIREBASE_DATABASE_URL = original;
    }
  });
});
