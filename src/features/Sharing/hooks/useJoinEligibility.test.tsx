/**
 * @file useJoinEligibility.test.tsx
 * @description Unit tests for the useJoinEligibility hook (F5, "Jonction vérifiée avant le choix
 *              du point de départ").
 *
 *              Covers: checking → eligible / ineligible (with its code), fail-open when the read
 *              rejects or the container is not ready, the member id read from the auth store,
 *              `enabled = false` and an empty id → idle without any read, disabled mid-check (the
 *              pending answer is dropped), unmount before the answer (no state update, no log or
 *              warning line), a change of session id (the previous answer is ignored, in both
 *              resolution orders) and `recheck` (new read, the answer of the previous attempt is
 *              ignored).
 *
 *              `checkEligibility` answers through deferred promises so each test decides when
 *              (and in which order) the reads settle.
 *
 * @module features/Sharing/hooks/useJoinEligibility.test
 */

// [ADDED] F5 — useJoinEligibility unit tests
import { act, renderHook } from '@testing-library/react-native';
import type { User } from '@entities/User';
import { useJoinEligibility } from '@features/Sharing/hooks/useJoinEligibility';
import { SessionShareError } from '@services/domain/sharing/ISessionShareService';
import type { JoinEligibility } from '@services/domain/sharing/joinEligibility';
import type { CheckJoinEligibilityInput } from '@services/domain/sharing/JoinSessionUseCase';
import { getContainer } from '@services/serviceContainer';
import { useAuthStore } from '@state/useAuthStore';

// ─── Mock DI container ──────────────────────────────────────
// useAuthStore is persisted (zustand persist) → expose an in-memory zustandStorage so that
// setState does not break when the middleware mounts.
const mockCheckEligibility = jest.fn<Promise<JoinEligibility>, [CheckJoinEligibilityInput]>();
const mockStorage = new Map<string, string>();

jest.mock('@services/serviceContainer', () => ({
  getContainer: jest.fn(() => ({
    joinSessionUseCase: { checkEligibility: mockCheckEligibility },
    crashReporter: { setUser: jest.fn() },
    zustandStorage: {
      getItem: (key: string) => mockStorage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        mockStorage.set(key, value);
      },
      removeItem: (key: string) => {
        mockStorage.delete(key);
      },
    },
  })),
}));

const SESSION_A = 'session-a';
const SESSION_B = 'session-b';
const USER_ID = 'user-001';

const guestUser: User = {
  type: 'guest',
  id: USER_ID,
  displayName: 'Alice',
  createdAt: '2026-06-25T10:00:00.000Z',
};

/** Eligible outcome (the session itself is not read by the hook) */
const ELIGIBLE: JoinEligibility = {
  eligible: true,
  session: {
    sessionId: SESSION_A,
    meta: { createdAt: 0, expiresAt: 1, ownerType: 'guest', status: 'open' },
    members: [],
  },
  alreadyMember: false,
};

interface Deferred {
  promise: Promise<JoinEligibility>;
  resolve: (value: JoinEligibility) => void;
  reject: (reason: unknown) => void;
}

/** Promise settled by the test, to control when (and in which order) each read answers. */
const deferred = (): Deferred => {
  let resolve: Deferred['resolve'] = () => undefined;
  let reject: Deferred['reject'] = () => undefined;
  const promise = new Promise<JoinEligibility>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

/** Settles a deferred read inside act() so the resulting state update is flushed. */
const settle = async (action: () => void): Promise<void> => {
  await act(async () => {
    action();
    await Promise.resolve();
  });
};

interface HookProps {
  sessionId: string;
  enabled: boolean;
}

const renderEligibility = (initialProps: HookProps) =>
  renderHook(({ sessionId, enabled }: HookProps) => useJoinEligibility(sessionId, enabled), {
    initialProps,
  });

describe('useJoinEligibility', () => {
  let logSpy: jest.SpyInstance;
  let warnSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    logSpy = jest.spyOn(console, 'log').mockImplementation();
    warnSpy = jest.spyOn(console, 'warn').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();
    useAuthStore.setState({ user: guestUser, isAuthenticated: true });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ─── Nominal ──────────────────────────────────────────────
  describe('nominal', () => {
    it('starts checking, then becomes eligible', async () => {
      const read = deferred();
      mockCheckEligibility.mockReturnValueOnce(read.promise);

      const { result } = renderEligibility({ sessionId: SESSION_A, enabled: true });

      expect(result.current.status).toBe('checking');
      expect(result.current.errorCode).toBeNull();

      await settle(() => read.resolve(ELIGIBLE));

      expect(result.current.status).toBe('eligible');
      expect(result.current.errorCode).toBeNull();
      // Anchors the log line the unmount tests expect to be absent.
      expect(logSpy).toHaveBeenCalledWith(expect.stringContaining('Join eligibility checked'));
    });

    it.each(['not_found', 'expired', 'closed', 'full'] as const)(
      'starts checking, then becomes ineligible with %s',
      async (code) => {
        const read = deferred();
        mockCheckEligibility.mockReturnValueOnce(read.promise);

        const { result } = renderEligibility({ sessionId: SESSION_A, enabled: true });
        expect(result.current.status).toBe('checking');

        await settle(() => read.resolve({ eligible: false, code }));

        expect(result.current.status).toBe('ineligible');
        expect(result.current.errorCode).toBe(code);
      },
    );

    it('passes the session id and the current user id to the check', async () => {
      mockCheckEligibility.mockResolvedValueOnce(ELIGIBLE);

      renderEligibility({ sessionId: SESSION_A, enabled: true });
      await act(async () => {
        await Promise.resolve();
      });

      expect(mockCheckEligibility).toHaveBeenCalledTimes(1);
      expect(mockCheckEligibility).toHaveBeenCalledWith({
        sessionId: SESSION_A,
        memberId: USER_ID,
      });
    });

    it('omits memberId when the device has no user yet', async () => {
      useAuthStore.setState({ user: null, isAuthenticated: false });
      mockCheckEligibility.mockResolvedValueOnce(ELIGIBLE);

      renderEligibility({ sessionId: SESSION_A, enabled: true });
      await act(async () => {
        await Promise.resolve();
      });

      expect(mockCheckEligibility).toHaveBeenCalledWith({ sessionId: SESSION_A });
    });
  });

  // ─── Fail-open ────────────────────────────────────────────
  describe('fail-open', () => {
    it('becomes eligible when the read rejects with a network error', async () => {
      const read = deferred();
      mockCheckEligibility.mockReturnValueOnce(read.promise);

      const { result } = renderEligibility({ sessionId: SESSION_A, enabled: true });
      await settle(() => read.reject(new SessionShareError('net', 'network')));

      expect(result.current.status).toBe('eligible');
      expect(result.current.errorCode).toBeNull();
      // Anchors the warning line the unmount tests expect to be absent.
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Eligibility check failed'));
    });

    it('becomes eligible when the read rejects with a non-Error value', async () => {
      const read = deferred();
      mockCheckEligibility.mockReturnValueOnce(read.promise);

      const { result } = renderEligibility({ sessionId: SESSION_A, enabled: true });
      await settle(() => read.reject('boom'));

      expect(result.current.status).toBe('eligible');
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('error: unknown'));
    });

    it('becomes eligible when the DI container is not ready', async () => {
      jest.mocked(getContainer).mockImplementationOnce(() => {
        throw new Error('Container not initialized');
      });

      const { result } = renderEligibility({ sessionId: SESSION_A, enabled: true });
      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.status).toBe('eligible');
      expect(mockCheckEligibility).not.toHaveBeenCalled();
    });
  });

  // ─── Disabled ─────────────────────────────────────────────
  describe('disabled', () => {
    it('stays idle without any read when enabled is false', async () => {
      const { result } = renderEligibility({ sessionId: SESSION_A, enabled: false });
      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.status).toBe('idle');
      expect(result.current.errorCode).toBeNull();
      expect(mockCheckEligibility).not.toHaveBeenCalled();
    });

    it('stays idle without any read when the session id is empty', async () => {
      const { result } = renderEligibility({ sessionId: '', enabled: true });
      await act(async () => {
        await Promise.resolve();
      });

      expect(result.current.status).toBe('idle');
      expect(mockCheckEligibility).not.toHaveBeenCalled();
    });

    it('goes back to idle and ignores the pending answer when disabled mid-check', async () => {
      const firstRead = deferred();
      const secondRead = deferred();
      mockCheckEligibility
        .mockReturnValueOnce(firstRead.promise)
        .mockReturnValueOnce(secondRead.promise);

      const { result, rerender } = renderEligibility({ sessionId: SESSION_A, enabled: true });
      rerender({ sessionId: SESSION_A, enabled: false });
      expect(result.current.status).toBe('idle');

      // The first read answers while the check is disabled: it must be dropped.
      await settle(() => firstRead.resolve({ eligible: false, code: 'closed' }));
      expect(result.current.status).toBe('idle');

      // Same session id and attempt as the dropped answer: had it been stored, the hook would
      // show it as `ineligible` instead of waiting for the new read.
      rerender({ sessionId: SESSION_A, enabled: true });
      expect(mockCheckEligibility).toHaveBeenCalledTimes(2);
      expect(result.current.status).toBe('checking');
      expect(result.current.errorCode).toBeNull();

      await settle(() => secondRead.resolve(ELIGIBLE));
      expect(result.current.status).toBe('eligible');
    });
  });

  // ─── Unmount ──────────────────────────────────────────────
  describe('unmount before the answer', () => {
    it('drops a late answer without warning', async () => {
      const read = deferred();
      mockCheckEligibility.mockReturnValueOnce(read.promise);

      const { unmount } = renderEligibility({ sessionId: SESSION_A, enabled: true });
      unmount();
      await settle(() => read.resolve({ eligible: false, code: 'expired' }));

      // The answer is dropped before any state update (and before its log line).
      expect(mockCheckEligibility).toHaveBeenCalledTimes(1);
      expect(logSpy).not.toHaveBeenCalledWith(expect.stringContaining('Join eligibility checked'));
    });

    it('drops a late failure without warning', async () => {
      const read = deferred();
      mockCheckEligibility.mockReturnValueOnce(read.promise);

      const { unmount } = renderEligibility({ sessionId: SESSION_A, enabled: true });
      unmount();
      await settle(() => read.reject(new SessionShareError('net', 'network')));

      // The failure is dropped before any state update (and before its warning line).
      expect(mockCheckEligibility).toHaveBeenCalledTimes(1);
      expect(warnSpy).not.toHaveBeenCalledWith(expect.stringContaining('Eligibility check failed'));
    });
  });

  // ─── Session id change ────────────────────────────────────
  describe('session id change', () => {
    it('checks the new id and ignores the answer of the old one (old answers last)', async () => {
      const readA = deferred();
      const readB = deferred();
      mockCheckEligibility.mockReturnValueOnce(readA.promise).mockReturnValueOnce(readB.promise);

      const { result, rerender } = renderEligibility({ sessionId: SESSION_A, enabled: true });
      rerender({ sessionId: SESSION_B, enabled: true });

      expect(mockCheckEligibility).toHaveBeenCalledTimes(2);
      expect(mockCheckEligibility).toHaveBeenLastCalledWith({
        sessionId: SESSION_B,
        memberId: USER_ID,
      });
      expect(result.current.status).toBe('checking');

      await settle(() => readB.resolve(ELIGIBLE));
      expect(result.current.status).toBe('eligible');

      // The stale answer for A must not overwrite the answer for B.
      await settle(() => readA.resolve({ eligible: false, code: 'not_found' }));
      expect(result.current.status).toBe('eligible');
      expect(result.current.errorCode).toBeNull();
    });

    it('keeps checking when the old id answers before the new one', async () => {
      const readA = deferred();
      const readB = deferred();
      mockCheckEligibility.mockReturnValueOnce(readA.promise).mockReturnValueOnce(readB.promise);

      const { result, rerender } = renderEligibility({ sessionId: SESSION_A, enabled: true });
      rerender({ sessionId: SESSION_B, enabled: true });

      await settle(() => readA.resolve({ eligible: false, code: 'closed' }));
      expect(result.current.status).toBe('checking');

      await settle(() => readB.resolve({ eligible: false, code: 'full' }));
      expect(result.current.status).toBe('ineligible');
      expect(result.current.errorCode).toBe('full');
    });

    it('shows checking again right after the id changes, even after a settled answer', async () => {
      mockCheckEligibility.mockResolvedValueOnce({ eligible: false, code: 'expired' });
      const readB = deferred();
      mockCheckEligibility.mockReturnValueOnce(readB.promise);

      const { result, rerender } = renderEligibility({ sessionId: SESSION_A, enabled: true });
      await act(async () => {
        await Promise.resolve();
      });
      expect(result.current.status).toBe('ineligible');

      rerender({ sessionId: SESSION_B, enabled: true });

      expect(result.current.status).toBe('checking');
      expect(result.current.errorCode).toBeNull();
    });
  });

  // ─── recheck ──────────────────────────────────────────────
  describe('recheck', () => {
    it('runs the check again and reports the new answer', async () => {
      mockCheckEligibility.mockResolvedValueOnce({ eligible: false, code: 'not_found' });
      const second = deferred();
      mockCheckEligibility.mockReturnValueOnce(second.promise);

      const { result } = renderEligibility({ sessionId: SESSION_A, enabled: true });
      await act(async () => {
        await Promise.resolve();
      });
      expect(result.current.status).toBe('ineligible');

      act(() => {
        result.current.recheck();
      });

      expect(result.current.status).toBe('checking');
      expect(mockCheckEligibility).toHaveBeenCalledTimes(2);

      await settle(() => second.resolve(ELIGIBLE));
      expect(result.current.status).toBe('eligible');
    });

    it('ignores the answer of the previous attempt', async () => {
      const first = deferred();
      const second = deferred();
      mockCheckEligibility.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);

      const { result } = renderEligibility({ sessionId: SESSION_A, enabled: true });
      act(() => {
        result.current.recheck();
      });

      await settle(() => first.resolve({ eligible: false, code: 'closed' }));
      expect(result.current.status).toBe('checking');

      await settle(() => second.resolve(ELIGIBLE));
      expect(result.current.status).toBe('eligible');
    });

    it('keeps a stable recheck reference across renders', () => {
      mockCheckEligibility.mockReturnValue(deferred().promise);

      const { result, rerender } = renderEligibility({ sessionId: SESSION_A, enabled: true });
      const firstRecheck = result.current.recheck;
      rerender({ sessionId: SESSION_A, enabled: true });

      expect(result.current.recheck).toBe(firstRecheck);
    });
  });
});
