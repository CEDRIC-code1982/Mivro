/**
 * @file useSessionShare.test.tsx
 * @description Unit tests for the useSessionShare orchestration hook (F5).
 *
 *              Covers: share() → ShareSessionUseCase + native Share.share,
 *              join() → JoinSessionUseCase + loadSharedSession + shared state,
 *              guards (< 2 participants, no user), exposed errorCode, isBusy.
 *              [ADDED] endSession() → awaited deleteSharedSession, then clearShared and
 *              resetSession; a failure keeps both stores (endErrorCode, isEnding); owner guard.
 *              The owner's RTDB null event, before or after the deletion resolves, is checked
 *              with the real useSharedSessionSync (single resetSession, no onEndedRemotely).
 *              join() on the device's own shared session (owner) is a no-op.
 *
 * @module features/Sharing/hooks/useSessionShare.test
 */

// [ADDED] F5 — useSessionShare unit tests
import { act, renderHook } from '@testing-library/react-native';
import { mock, mockReset } from 'jest-mock-extended';
import { Share } from 'react-native';
import type { Location } from '@entities/Location';
import type { MidpointSession, Participant } from '@entities/MidpointSession';
import {
  SHARE_TTL_GUEST_MS,
  type SharedSession,
  type SharedSessionMember,
} from '@entities/SharedSession';
import type { User } from '@entities/User';
import { useSessionShare } from '@features/Sharing/hooks/useSessionShare';
import { useSharedSessionSync } from '@features/Sharing/hooks/useSharedSessionSync';
import type {
  CreateSharedSessionResult,
  ISessionShareService,
  SharedSessionUpdateHandler,
} from '@services/domain/sharing/ISessionShareService';
import { SessionShareError } from '@services/domain/sharing/ISessionShareService';
import { useAuthStore } from '@state/useAuthStore';
import { useSessionStore } from '@state/useSessionStore';
import { useSharedSessionStore } from '@state/useSharedSessionStore';

// ─── Mock DI container ──────────────────────────────────────
// useAuthStore is persisted (zustand persist) → expose an in-memory zustandStorage
// so that setState does not break when the middleware mounts.
const mockShareExecute = jest.fn();
const mockJoinExecute = jest.fn();
// [ADDED] Guest profile created by join() when the device has no user (ADR-004)
const mockCreateGuestExecute = jest.fn();
const mockStorage = new Map<string, string>();
// [ADDED] Typed port mock: endSession awaits deleteSharedSession, useSharedSessionSync subscribes.
const mockSessionShareService = mock<ISessionShareService>();

jest.mock('@services/serviceContainer', () => ({
  getContainer: jest.fn(() => ({
    shareSessionUseCase: { execute: mockShareExecute },
    joinSessionUseCase: { execute: mockJoinExecute },
    createGuestUserUseCase: { execute: mockCreateGuestExecute },
    sessionShareService: mockSessionShareService,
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

const NOW = 1_700_000_000_000;
const SESSION_ID = 'session-001';
const USER_ID = 'user-001';

const makeParticipant = (id: string, overrides: Partial<Participant> = {}): Participant => ({
  id,
  displayName: `User ${id}`,
  startLocation: {
    id: `loc-${id}`,
    coordinates: { latitude: 48.8566, longitude: 2.3522 },
    formattedAddress: `Adresse ${id}`,
  },
  ...overrides,
});

// [ADDED] Start point chosen on the join screen, distinct from any local participant address
const START_LOCATION: Location = {
  id: '9b2f6a1e-3c4d-4e5f-8a9b-0c1d2e3f4a5b',
  coordinates: { latitude: 45.764, longitude: 4.8357 },
  formattedAddress: 'Place Bellecour, Lyon',
};

const makeLocalSession = (participants: Participant[]): MidpointSession => ({
  id: SESSION_ID,
  status: 'computed',
  participants,
  createdAt: '2026-06-25T10:00:00.000Z',
  updatedAt: '2026-06-25T10:00:00.000Z',
});

const shareResult: CreateSharedSessionResult = {
  sessionId: SESSION_ID,
  link: `mivro://session/${SESSION_ID}`,
  expiresAt: NOW + SHARE_TTL_GUEST_MS,
};

const guestUser: User = {
  type: 'guest',
  id: USER_ID,
  displayName: 'Alice',
  createdAt: '2026-06-25T10:00:00.000Z',
};

const accountUser: User = {
  type: 'authenticated',
  id: USER_ID,
  email: 'a@b.co',
  displayName: 'Alice',
  provider: 'google',
  createdAt: '2026-06-25T10:00:00.000Z',
};

const makeSharedMember = (id: string): SharedSessionMember => ({
  memberId: id,
  displayName: `User ${id}`,
  startLocation: { latitude: 48.8566, longitude: 2.3522, formattedAddress: `Adresse ${id}` },
});

const joinedSession: SharedSession = {
  sessionId: SESSION_ID,
  meta: {
    createdAt: NOW,
    expiresAt: NOW + SHARE_TTL_GUEST_MS,
    ownerType: 'guest',
    status: 'open',
    midpoint: { latitude: 48.85, longitude: 2.34 },
    midpointRadius: 1200,
  },
  members: [makeSharedMember(USER_ID), makeSharedMember('b')],
};

describe('useSessionShare', () => {
  let shareSpy: jest.SpiedFunction<typeof Share.share>;

  beforeEach(() => {
    jest.clearAllMocks();
    mockReset(mockSessionShareService);
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();

    mockShareExecute.mockResolvedValue(shareResult);
    mockJoinExecute.mockResolvedValue(joinedSession);
    shareSpy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });

    useSessionStore.setState({ session: null });
    useSharedSessionStore.setState({
      isShared: false,
      isOwner: false,
      sessionId: null,
      link: null,
      meta: null,
      members: [],
      status: 'idle',
      errorCode: null,
      isEnding: false,
      endErrorCode: null,
    });
    useAuthStore.setState({ user: guestUser, isAuthenticated: true });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  // ─── share() ──────────────────────────────────────────────
  describe('share', () => {
    it('publishes the session, marks it shared and opens the native share sheet', async () => {
      useSessionStore.setState({
        session: makeLocalSession([makeParticipant(USER_ID), makeParticipant('b')]),
      });
      const { result } = renderHook(() => useSessionShare());

      let link: string | null = null;
      await act(async () => {
        link = await result.current.share();
      });

      expect(mockShareExecute).toHaveBeenCalledWith(
        expect.objectContaining({ ownerType: 'guest' }),
      );
      expect(link).toBe(shareResult.link);
      expect(useSharedSessionStore.getState().isShared).toBe(true);
      expect(useSharedSessionStore.getState().sessionId).toBe(SESSION_ID);
      // create() → setShared(..., true): this device is the OWNER.
      expect(useSharedSessionStore.getState().isOwner).toBe(true);
      expect(shareSpy).toHaveBeenCalledWith({ message: shareResult.link, url: shareResult.link });
    });

    it('uses the provided localized message builder for the share sheet', async () => {
      useSessionStore.setState({
        session: makeLocalSession([makeParticipant(USER_ID), makeParticipant('b')]),
      });
      const { result } = renderHook(() => useSessionShare());

      await act(async () => {
        await result.current.share((link) => `Join: ${link}`);
      });

      expect(shareSpy).toHaveBeenCalledWith({
        message: `Join: ${shareResult.link}`,
        url: shareResult.link,
      });
    });

    it('derives ownerType=account for an authenticated user', async () => {
      useAuthStore.setState({ user: accountUser, isAuthenticated: true });
      useSessionStore.setState({
        session: makeLocalSession([makeParticipant(USER_ID), makeParticipant('b')]),
      });
      const { result } = renderHook(() => useSessionShare());

      await act(async () => {
        await result.current.share();
      });

      expect(mockShareExecute).toHaveBeenCalledWith(
        expect.objectContaining({ ownerType: 'account' }),
      );
    });

    it('rejects sharing a session with fewer than 2 participants (unknown)', async () => {
      useSessionStore.setState({ session: makeLocalSession([makeParticipant(USER_ID)]) });
      const { result } = renderHook(() => useSessionShare());

      let link: string | null = 'x';
      await act(async () => {
        link = await result.current.share();
      });

      expect(link).toBeNull();
      expect(mockShareExecute).not.toHaveBeenCalled();
      expect(shareSpy).not.toHaveBeenCalled();
      expect(result.current.errorCode).toBe('unknown');
      expect(useSharedSessionStore.getState().status).toBe('error');
      expect(useSharedSessionStore.getState().errorCode).toBe('unknown');
    });

    it('exposes the typed error code when the use case fails', async () => {
      useSessionStore.setState({
        session: makeLocalSession([makeParticipant(USER_ID), makeParticipant('b')]),
      });
      mockShareExecute.mockRejectedValue(new SessionShareError('net', 'network'));
      const { result } = renderHook(() => useSessionShare());

      let link: string | null = 'x';
      await act(async () => {
        link = await result.current.share();
      });

      expect(link).toBeNull();
      expect(result.current.errorCode).toBe('network');
      expect(useSharedSessionStore.getState().status).toBe('error');
      expect(useSharedSessionStore.getState().errorCode).toBe('network');
    });

    it('falls back to "unknown" for a non-typed error', async () => {
      useSessionStore.setState({
        session: makeLocalSession([makeParticipant(USER_ID), makeParticipant('b')]),
      });
      mockShareExecute.mockRejectedValue(new Error('boom'));
      const { result } = renderHook(() => useSessionShare());

      await act(async () => {
        await result.current.share();
      });

      expect(result.current.errorCode).toBe('unknown');
    });

    describe('already shared session', () => {
      it('shares the existing link without publishing the session again', async () => {
        useSessionStore.setState({
          session: makeLocalSession([makeParticipant(USER_ID), makeParticipant('b')]),
        });
        useSharedSessionStore.setState({
          isShared: true,
          isOwner: true,
          sessionId: SESSION_ID,
          link: shareResult.link,
          status: 'synced',
        });
        const { result } = renderHook(() => useSessionShare());

        let link: string | null = null;
        await act(async () => {
          link = await result.current.share();
        });

        expect(mockShareExecute).not.toHaveBeenCalled();
        expect(link).toBe(shareResult.link);
        expect(shareSpy).toHaveBeenCalledWith({ message: shareResult.link, url: shareResult.link });
        expect(useSharedSessionStore.getState().status).toBe('synced');
        expect(useSharedSessionStore.getState().errorCode).toBeNull();
        expect(result.current.errorCode).toBeNull();
      });

      it('publishes once, then reuses the link on a second share', async () => {
        useSessionStore.setState({
          session: makeLocalSession([makeParticipant(USER_ID), makeParticipant('b')]),
        });
        const { result } = renderHook(() => useSessionShare());

        const links: (string | null)[] = [];
        await act(async () => {
          links.push(await result.current.share());
        });
        await act(async () => {
          links.push(await result.current.share());
        });

        expect(mockShareExecute).toHaveBeenCalledTimes(1);
        expect(shareSpy).toHaveBeenCalledTimes(2);
        expect(links).toEqual([shareResult.link, shareResult.link]);
        expect(useSharedSessionStore.getState().status).toBe('synced');
      });

      it('shares the joined session link without publishing it (member)', async () => {
        useSessionStore.setState({
          session: makeLocalSession([makeParticipant(USER_ID)]),
        });
        const { result } = renderHook(() => useSessionShare());

        await act(async () => {
          await result.current.join(SESSION_ID, START_LOCATION);
        });
        let link: string | null = null;
        await act(async () => {
          link = await result.current.share();
        });

        expect(mockShareExecute).not.toHaveBeenCalled();
        expect(link).toBe(`mivro://session/${SESSION_ID}`);
        expect(useSharedSessionStore.getState().isOwner).toBe(false);
      });

      it('publishes the local session when the shared store holds another session', async () => {
        useSessionStore.setState({
          session: makeLocalSession([makeParticipant(USER_ID), makeParticipant('b')]),
        });
        useSharedSessionStore.setState({
          isShared: true,
          sessionId: 'another-session',
          link: 'mivro://session/another-session',
        });
        const { result } = renderHook(() => useSessionShare());

        let link: string | null = null;
        await act(async () => {
          link = await result.current.share();
        });

        expect(mockShareExecute).toHaveBeenCalledTimes(1);
        expect(link).toBe(shareResult.link);
        expect(useSharedSessionStore.getState().sessionId).toBe(SESSION_ID);
      });

      it('reports a share sheet failure on an already shared session', async () => {
        useSessionStore.setState({
          session: makeLocalSession([makeParticipant(USER_ID), makeParticipant('b')]),
        });
        useSharedSessionStore.setState({
          isShared: true,
          sessionId: SESSION_ID,
          link: shareResult.link,
          status: 'synced',
        });
        shareSpy.mockRejectedValue(new Error('share sheet unavailable'));
        const { result } = renderHook(() => useSessionShare());

        let link: string | null = 'not-called';
        await act(async () => {
          link = await result.current.share();
        });

        expect(mockShareExecute).not.toHaveBeenCalled();
        expect(link).toBeNull();
        expect(result.current.errorCode).toBe('unknown');
      });
    });

    describe('ended shared session', () => {
      it('refuses to publish a shared copy once the shared state is cleared', async () => {
        useSessionStore.setState({
          session: {
            ...makeLocalSession([makeParticipant(USER_ID), makeParticipant('b')]),
            isSharedCopy: true,
          },
        });
        const { result } = renderHook(() => useSessionShare());

        let link: string | null = 'not-called';
        await act(async () => {
          link = await result.current.share();
        });

        expect(link).toBeNull();
        expect(mockShareExecute).not.toHaveBeenCalled();
        expect(shareSpy).not.toHaveBeenCalled();
        expect(result.current.errorCode).toBe('closed');
        expect(useSharedSessionStore.getState().errorCode).toBe('closed');
      });

      it('does not republish a joined session after its remote removal', async () => {
        useSessionStore.setState({
          session: makeLocalSession([makeParticipant(USER_ID)]),
        });
        const { result } = renderHook(() => useSessionShare());

        await act(async () => {
          await result.current.join(SESSION_ID, START_LOCATION);
        });
        act(() => {
          useSharedSessionStore.getState().clearShared();
        });
        let link: string | null = 'not-called';
        await act(async () => {
          link = await result.current.share();
        });

        expect(useSessionStore.getState().session?.isSharedCopy).toBe(true);
        expect(link).toBeNull();
        expect(mockShareExecute).not.toHaveBeenCalled();
        expect(result.current.errorCode).toBe('closed');
      });
    });
  });

  // ─── join() ───────────────────────────────────────────────
  describe('join', () => {
    it('joins, loads the shared session locally and syncs the shared store', async () => {
      useSessionStore.setState({
        session: makeLocalSession([makeParticipant(USER_ID)]),
      });
      const { result } = renderHook(() => useSessionShare());

      let ok = false;
      await act(async () => {
        ok = await result.current.join(SESSION_ID, START_LOCATION);
      });

      expect(ok).toBe(true);
      expect(mockJoinExecute).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: SESSION_ID }),
      );
      // local session rebuilt
      expect(useSessionStore.getState().session?.participants).toHaveLength(2);
      // shared store synced
      const shared = useSharedSessionStore.getState();
      expect(shared.isShared).toBe(true);
      expect(shared.sessionId).toBe(SESSION_ID);
      // join() → setShared(..., false): plain member, NOT owner.
      expect(shared.isOwner).toBe(false);
      expect(shared.members).toHaveLength(2);
      expect(shared.status).toBe('synced');
    });

    // [MODIFIED] The member carries the start point passed to join(), not the local participant's.
    it('builds the member from the current user + the start location passed to join', async () => {
      useSessionStore.setState({
        session: makeLocalSession([makeParticipant(USER_ID), makeParticipant('other')]),
      });
      const { result } = renderHook(() => useSessionShare());

      await act(async () => {
        await result.current.join(SESSION_ID, START_LOCATION);
      });

      const member = (mockJoinExecute.mock.calls[0]?.[0] as { member: SharedSessionMember }).member;
      expect(member.memberId).toBe(USER_ID);
      expect(member.startLocation).toEqual({
        latitude: START_LOCATION.coordinates.latitude,
        longitude: START_LOCATION.coordinates.longitude,
        formattedAddress: START_LOCATION.formattedAddress,
      });
    });

    // [MODIFIED] Replaces "fails with no_user when there is no signed-in user": a device without
    // a profile now gets a guest profile (ADR-004) and joins.
    it('creates a guest profile, then joins, when the device has no user', async () => {
      useAuthStore.setState({ user: null, isAuthenticated: false });
      mockCreateGuestExecute.mockReturnValue(guestUser);
      const { result } = renderHook(() => useSessionShare());

      let ok = false;
      await act(async () => {
        ok = await result.current.join(SESSION_ID, START_LOCATION);
      });

      expect(ok).toBe(true);
      expect(mockCreateGuestExecute).toHaveBeenCalledTimes(1);
      expect(useAuthStore.getState().user).toEqual(guestUser);
      const member = (mockJoinExecute.mock.calls[0]?.[0] as { member: SharedSessionMember }).member;
      expect(member.memberId).toBe(USER_ID);
    });

    // [MODIFIED] Replaces "fails with no_location ...": `no_location` no longer exists. `no_user`
    // stays as a defensive guard, should the guest creation leave no user.
    it('fails with no_user when the guest creation leaves no user', async () => {
      useAuthStore.setState({ user: null, isAuthenticated: false });
      jest.spyOn(useAuthStore.getState(), 'signInAsGuest').mockImplementation(() => undefined);
      const { result } = renderHook(() => useSessionShare());

      let ok = true;
      await act(async () => {
        ok = await result.current.join(SESSION_ID, START_LOCATION);
      });

      expect(ok).toBe(false);
      expect(result.current.errorCode).toBe('no_user');
      expect(mockJoinExecute).not.toHaveBeenCalled();
    });

    // [ADDED] Condition 1 + 3: the guest exists before the join use case runs, and the member
    // carries the start point chosen on the join screen (the device has no local session).
    it('creates the guest before the join use case, with the chosen start location', async () => {
      useAuthStore.setState({ user: null, isAuthenticated: false });
      mockCreateGuestExecute.mockReturnValue(guestUser);
      const { result } = renderHook(() => useSessionShare());

      await act(async () => {
        await result.current.join(SESSION_ID, START_LOCATION);
      });

      const guestOrder = mockCreateGuestExecute.mock.invocationCallOrder[0] ?? Infinity;
      const joinOrder = mockJoinExecute.mock.invocationCallOrder[0] ?? -Infinity;
      expect(guestOrder).toBeLessThan(joinOrder);
      expect(mockJoinExecute).toHaveBeenCalledWith({
        sessionId: SESSION_ID,
        member: {
          memberId: USER_ID,
          displayName: guestUser.displayName,
          startLocation: {
            latitude: START_LOCATION.coordinates.latitude,
            longitude: START_LOCATION.coordinates.longitude,
            formattedAddress: START_LOCATION.formattedAddress,
          },
        },
      });
    });

    it('does not create a guest when a user is already signed in', async () => {
      const { result } = renderHook(() => useSessionShare());

      await act(async () => {
        await result.current.join(SESSION_ID, START_LOCATION);
      });

      expect(mockCreateGuestExecute).not.toHaveBeenCalled();
      expect(mockJoinExecute).toHaveBeenCalledTimes(1);
    });

    it('fails with unknown, without joining, when the guest creation throws', async () => {
      useAuthStore.setState({ user: null, isAuthenticated: false });
      mockCreateGuestExecute.mockImplementationOnce(() => {
        throw new Error('invalid guest');
      });
      const { result } = renderHook(() => useSessionShare());

      let ok = true;
      await act(async () => {
        ok = await result.current.join(SESSION_ID, START_LOCATION);
      });

      expect(ok).toBe(false);
      expect(result.current.errorCode).toBe('unknown');
      expect(result.current.isBusy).toBe(false);
      expect(useSharedSessionStore.getState().status).toBe('error');
      expect(mockJoinExecute).not.toHaveBeenCalled();
    });

    it('exposes the typed error code when the join use case fails', async () => {
      useSessionStore.setState({ session: makeLocalSession([makeParticipant(USER_ID)]) });
      mockJoinExecute.mockRejectedValue(new SessionShareError('gone', 'expired'));
      const { result } = renderHook(() => useSessionShare());

      let ok = true;
      await act(async () => {
        ok = await result.current.join(SESSION_ID, START_LOCATION);
      });

      expect(ok).toBe(false);
      expect(result.current.errorCode).toBe('expired');
      expect(useSharedSessionStore.getState().status).toBe('error');
    });

    // [ADDED] "Propriétaire qui ouvre son propre lien": the owner stays the owner, nothing joined.
    describe('own shared session (owner opens its own link)', () => {
      const ownLocalSession = makeLocalSession([makeParticipant(USER_ID), makeParticipant('b')]);

      beforeEach(() => {
        useSessionStore.setState({ session: ownLocalSession });
        useSharedSessionStore.setState({
          isShared: true,
          isOwner: true,
          sessionId: SESSION_ID,
          link: shareResult.link,
          status: 'synced',
        });
      });

      it('returns true without calling the use case, and the owner stays the owner', async () => {
        // No user: proves the guest creation (ensureUser) is skipped as well.
        useAuthStore.setState({ user: null, isAuthenticated: false });
        const { result } = renderHook(() => useSessionShare());

        let ok = false;
        await act(async () => {
          ok = await result.current.join(SESSION_ID, START_LOCATION);
        });

        expect(ok).toBe(true);
        expect(mockJoinExecute).not.toHaveBeenCalled();
        expect(mockCreateGuestExecute).not.toHaveBeenCalled();
        const shared = useSharedSessionStore.getState();
        expect(shared.isOwner).toBe(true);
        expect(shared.isShared).toBe(true);
        expect(shared.sessionId).toBe(SESSION_ID);
        expect(shared.status).toBe('synced');
        // loadSharedSession not called: the local session is the very same object.
        expect(useSessionStore.getState().session).toBe(ownLocalSession);
        expect(result.current.isBusy).toBe(false);
        expect(result.current.errorCode).toBeNull();
      });

      it('joins through the normal path for another sessionId', async () => {
        const { result } = renderHook(() => useSessionShare());

        await act(async () => {
          await result.current.join('session-002', START_LOCATION);
        });

        expect(mockJoinExecute).toHaveBeenCalledWith(
          expect.objectContaining({ sessionId: 'session-002' }),
        );
        expect(useSharedSessionStore.getState().isOwner).toBe(false);
      });

      it('joins through the normal path when the device is a member of that session', async () => {
        useSharedSessionStore.setState({ isOwner: false });
        const { result } = renderHook(() => useSessionShare());

        await act(async () => {
          await result.current.join(SESSION_ID, START_LOCATION);
        });

        expect(mockJoinExecute).toHaveBeenCalledWith(
          expect.objectContaining({ sessionId: SESSION_ID }),
        );
        expect(useSharedSessionStore.getState().isOwner).toBe(false);
      });
    });
  });

  // ─── endSession() ─────────────────────────────────────────
  // [ADDED] "Fin de session côté propriétaire"
  describe('endSession', () => {
    const ownedLocalSession = makeLocalSession([makeParticipant(USER_ID), makeParticipant('b')]);

    beforeEach(() => {
      useSessionStore.setState({ session: ownedLocalSession });
      useSharedSessionStore.setState({
        isShared: true,
        isOwner: true,
        sessionId: SESSION_ID,
        link: shareResult.link,
        status: 'synced',
      });
    });

    /**
     * Makes deleteSharedSession pending until the returned resolver is called.
     *
     * @returns Function resolving the pending deletion
     */
    const deferDeletion = (): (() => void) => {
      let resolveDeletion: () => void = () => undefined;
      mockSessionShareService.deleteSharedSession.mockReturnValue(
        new Promise<void>((resolve) => {
          resolveDeletion = resolve;
        }),
      );
      return () => resolveDeletion();
    };

    it('deletes the remote node, then clears the shared state, then resets the session', async () => {
      mockSessionShareService.deleteSharedSession.mockResolvedValue(undefined);
      const clearSpy = jest.spyOn(useSharedSessionStore.getState(), 'clearShared');
      const resetSpy = jest.spyOn(useSessionStore.getState(), 'resetSession');
      const { result } = renderHook(() => useSessionShare());

      let ended = false;
      await act(async () => {
        ended = await result.current.endSession();
      });

      expect(ended).toBe(true);
      expect(mockSessionShareService.deleteSharedSession).toHaveBeenCalledWith(SESSION_ID);
      const deleteOrder =
        mockSessionShareService.deleteSharedSession.mock.invocationCallOrder[0] ?? Infinity;
      const clearOrder = clearSpy.mock.invocationCallOrder[0] ?? -Infinity;
      const resetOrder = resetSpy.mock.invocationCallOrder[0] ?? -Infinity;
      expect(deleteOrder).toBeLessThan(clearOrder);
      expect(clearOrder).toBeLessThan(resetOrder);
      expect(useSharedSessionStore.getState().isShared).toBe(false);
      expect(useSessionStore.getState().session).toBeNull();
      expect(result.current.endErrorCode).toBeNull();
      expect(result.current.isEnding).toBe(false);
    });

    it.each<[string, Error, string]>([
      ['a typed SessionShareError', new SessionShareError('net', 'network'), 'network'],
      ['any other error', new Error('boom'), 'unknown'],
      // [ADDED] "Finitions Anonymous Auth": codes outside EndSessionErrorCode fall back to unknown.
      [
        'an auth_unavailable SessionShareError',
        new SessionShareError('auth', 'auth_unavailable'),
        'auth_unavailable',
      ],
      ['a not_found SessionShareError', new SessionShareError('gone', 'not_found'), 'unknown'],
      [
        'an invalid_data SessionShareError',
        new SessionShareError('bad', 'invalid_data'),
        'unknown',
      ],
      ['an expired SessionShareError', new SessionShareError('old', 'expired'), 'unknown'],
    ])('keeps both stores and exposes the code on %s', async (_label, error, expectedCode) => {
      mockSessionShareService.deleteSharedSession.mockRejectedValue(error);
      const { result } = renderHook(() => useSessionShare());

      let ended = true;
      await act(async () => {
        ended = await result.current.endSession();
      });

      expect(ended).toBe(false);
      expect(result.current.endErrorCode).toBe(expectedCode);
      expect(result.current.isEnding).toBe(false);
      // Share state is kept apart from the end state.
      expect(result.current.errorCode).toBeNull();
      const shared = useSharedSessionStore.getState();
      expect(shared.isShared).toBe(true);
      expect(shared.isOwner).toBe(true);
      expect(shared.sessionId).toBe(SESSION_ID);
      expect(shared.status).toBe('synced');
      expect(shared.endErrorCode).toBe(expectedCode);
      expect(useSessionStore.getState().session).toBe(ownedLocalSession);
    });

    it('is ending while the deletion is pending', async () => {
      const resolveDeletion = deferDeletion();
      const { result } = renderHook(() => useSessionShare());

      let pending: Promise<boolean> = Promise.resolve(false);
      act(() => {
        pending = result.current.endSession();
      });

      expect(result.current.isEnding).toBe(true);
      // Nothing local is purged before the deletion resolves.
      expect(useSharedSessionStore.getState().isShared).toBe(true);
      expect(useSessionStore.getState().session).toBe(ownedLocalSession);

      let ended = false;
      await act(async () => {
        resolveDeletion();
        ended = await pending;
      });

      expect(ended).toBe(true);
      expect(result.current.isEnding).toBe(false);
    });

    it('drops the error once the shared session is gone, and does not show it on a new share', async () => {
      mockSessionShareService.deleteSharedSession.mockRejectedValueOnce(
        new SessionShareError('net', 'network'),
      );
      const { result } = renderHook(() => useSessionShare());

      await act(async () => {
        await result.current.endSession();
      });
      expect(result.current.endErrorCode).toBe('network');

      // The session is purged on expiry: the owner path of the sync clears the shared store.
      act(() => {
        useSharedSessionStore.getState().clearShared();
      });
      expect(result.current.endErrorCode).toBeNull();

      // The owner shares the same local session again: the shared id is the local session id
      // (ShareSessionUseCase), so it comes back under SESSION_ID. An error keyed on that id would
      // resurface here; the stale failure must not.
      act(() => {
        useSharedSessionStore.getState().setShared(SESSION_ID, shareResult.link, true);
      });
      expect(useSharedSessionStore.getState().sessionId).toBe(SESSION_ID);
      expect(result.current.endErrorCode).toBeNull();
    });

    it('clears the previous error when the owner tries again', async () => {
      mockSessionShareService.deleteSharedSession.mockRejectedValueOnce(
        new SessionShareError('net', 'network'),
      );
      const { result } = renderHook(() => useSessionShare());

      await act(async () => {
        await result.current.endSession();
      });
      expect(result.current.endErrorCode).toBe('network');

      const resolveDeletion = deferDeletion();
      let pending: Promise<boolean> = Promise.resolve(false);
      act(() => {
        pending = result.current.endSession();
      });
      expect(result.current.endErrorCode).toBeNull();

      let ended = false;
      await act(async () => {
        resolveDeletion();
        ended = await pending;
      });

      expect(ended).toBe(true);
      expect(result.current.endErrorCode).toBeNull();
      expect(useSessionStore.getState().session).toBeNull();
    });

    it.each<[string, Partial<ReturnType<typeof useSharedSessionStore.getState>>]>([
      ['a member', { isOwner: false }],
      ['an owner without a sessionId', { sessionId: null }],
    ])('refuses to end the session for %s', async (_label, sharedState) => {
      useSharedSessionStore.setState(sharedState);
      const sharedBefore = useSharedSessionStore.getState();
      const { result } = renderHook(() => useSessionShare());

      let ended = true;
      await act(async () => {
        ended = await result.current.endSession();
      });

      expect(ended).toBe(false);
      expect(result.current.endErrorCode).toBe('unknown');
      expect(result.current.isEnding).toBe(false);
      expect(mockSessionShareService.deleteSharedSession).not.toHaveBeenCalled();
      // The refusal only writes the end error in the shared store; everything else is unchanged.
      expect(useSharedSessionStore.getState()).toEqual({
        ...sharedBefore,
        endErrorCode: 'unknown',
      });
      expect(useSessionStore.getState().session).toBe(ownedLocalSession);
    });

    it('returns false without an error when the session is no longer shared', async () => {
      useSharedSessionStore.setState({ isShared: false });
      const sharedBefore = useSharedSessionStore.getState();
      const { result } = renderHook(() => useSessionShare());

      let ended = true;
      await act(async () => {
        ended = await result.current.endSession();
      });

      expect(ended).toBe(false);
      expect(result.current.endErrorCode).toBeNull();
      expect(result.current.isEnding).toBe(false);
      expect(mockSessionShareService.deleteSharedSession).not.toHaveBeenCalled();
      // Nothing left to end is not an error: the shared store is left untouched.
      expect(useSharedSessionStore.getState()).toBe(sharedBefore);
      expect(useSessionStore.getState().session).toBe(ownedLocalSession);
    });

    // Condition 4: the owner's RTDB null event, rendered with the real sync hook.
    describe('with the RTDB null event on the owner device', () => {
      let capturedHandler: SharedSessionUpdateHandler | undefined;
      let unsubscribe: jest.Mock;

      beforeEach(() => {
        capturedHandler = undefined;
        unsubscribe = jest.fn();
        mockSessionShareService.subscribeToSharedSession.mockImplementation(
          (_sessionId: string, handler: SharedSessionUpdateHandler) => {
            capturedHandler = handler;
            return unsubscribe;
          },
        );
      });

      /**
       * Renders the sync hook and useSessionShare together, as MapScreen does.
       *
       * @param onEndedRemotely - Spy passed to useSharedSessionSync
       * @returns renderHook result exposing useSessionShare
       */
      const renderBoth = (onEndedRemotely: () => void) =>
        renderHook(() => {
          useSharedSessionSync({ onEndedRemotely });
          return useSessionShare();
        });

      it('arriving before the deletion resolves: a single reset, no remote-end callback', async () => {
        mockSessionShareService.deleteSharedSession.mockImplementation(async () => {
          // RTDB fires the local null event before the server acknowledges the removal.
          capturedHandler?.(null);
          await Promise.resolve();
        });
        const resetSpy = jest.spyOn(useSessionStore.getState(), 'resetSession');
        const onEndedRemotely = jest.fn();
        const { result } = renderBoth(onEndedRemotely);
        expect(capturedHandler).toBeDefined();

        let ended = false;
        await act(async () => {
          ended = await result.current.endSession();
        });

        expect(ended).toBe(true);
        expect(resetSpy).toHaveBeenCalledTimes(1);
        expect(onEndedRemotely).not.toHaveBeenCalled();
        expect(useSharedSessionStore.getState().isShared).toBe(false);
        expect(useSessionStore.getState().session).toBeNull();
        expect(useSharedSessionStore.getState().isEnding).toBe(false);
        expect(result.current.isEnding).toBe(false);
      });

      it('arriving after the deletion resolves: a single reset, no remote-end callback', async () => {
        mockSessionShareService.deleteSharedSession.mockResolvedValue(undefined);
        const resetSpy = jest.spyOn(useSessionStore.getState(), 'resetSession');
        const onEndedRemotely = jest.fn();
        const { result } = renderBoth(onEndedRemotely);
        const handler = capturedHandler;
        expect(handler).toBeDefined();

        await act(async () => {
          await result.current.endSession();
        });
        // Late event, delivered by the subscription captured while the device was the owner.
        act(() => {
          handler?.(null);
        });

        expect(resetSpy).toHaveBeenCalledTimes(1);
        expect(onEndedRemotely).not.toHaveBeenCalled();
        expect(useSharedSessionStore.getState().isShared).toBe(false);
        expect(useSessionStore.getState().session).toBeNull();
        expect(useSharedSessionStore.getState().isEnding).toBe(false);
        expect(result.current.isEnding).toBe(false);
      });

      // Condition 8: real RTDB order on failure — latency compensation fires the local null
      // event first, then the server refuses (or does not answer yet).
      describe('null event first, then the deletion fails or hangs', () => {
        const ownerMeta = joinedSession.meta;
        const ownerMembers = joinedSession.members;

        beforeEach(() => {
          useSharedSessionStore.setState({ meta: ownerMeta, members: ownerMembers });
        });

        /** Asserts that nothing was purged and that the listener is still attached. */
        const expectSharedStateIntact = (): void => {
          const shared = useSharedSessionStore.getState();
          expect(shared.isShared).toBe(true);
          expect(shared.isOwner).toBe(true);
          expect(shared.sessionId).toBe(SESSION_ID);
          expect(shared.meta).toBe(ownerMeta);
          expect(shared.members).toBe(ownerMembers);
          expect(useSessionStore.getState().session).toBe(ownedLocalSession);
          expect(unsubscribe).not.toHaveBeenCalled();
        };

        it('on failure: clears isEnding, keeps every store and the subscription, exposes the code', async () => {
          mockSessionShareService.deleteSharedSession.mockImplementation(async () => {
            capturedHandler?.(null);
            await Promise.resolve();
            throw new SessionShareError('denied', 'permission_denied');
          });
          const clearSpy = jest.spyOn(useSharedSessionStore.getState(), 'clearShared');
          const resetSpy = jest.spyOn(useSessionStore.getState(), 'resetSession');
          const onEndedRemotely = jest.fn();
          const { result } = renderBoth(onEndedRemotely);
          expect(capturedHandler).toBeDefined();

          let ended = true;
          await act(async () => {
            ended = await result.current.endSession();
          });

          expect(ended).toBe(false);
          expect(result.current.isEnding).toBe(false);
          expect(useSharedSessionStore.getState().isEnding).toBe(false);
          expect(result.current.endErrorCode).toBe('permission_denied');
          expect(clearSpy).not.toHaveBeenCalled();
          expect(resetSpy).not.toHaveBeenCalled();
          expect(onEndedRemotely).not.toHaveBeenCalled();
          expectSharedStateIntact();
          expect(mockSessionShareService.subscribeToSharedSession).toHaveBeenCalledTimes(1);
        });

        it('on server refusal: the restored data then reaches the sync, which applies it', async () => {
          mockSessionShareService.deleteSharedSession.mockImplementation(async () => {
            capturedHandler?.(null);
            await Promise.resolve();
            throw new SessionShareError('denied', 'permission_denied');
          });
          const { result } = renderBoth(jest.fn());
          await act(async () => {
            await result.current.endSession();
          });
          const restoredMembers = [makeSharedMember(USER_ID), makeSharedMember('c')];

          // The SDK rolls the local cache back: the listener receives the server data again.
          act(() => {
            capturedHandler?.({ ...joinedSession, members: restoredMembers });
          });

          // The sync applied the restored roster to both stores (members differ from before).
          const shared = useSharedSessionStore.getState();
          expect(shared.isShared).toBe(true);
          expect(shared.isOwner).toBe(true);
          expect(shared.status).toBe('synced');
          expect(shared.members.map((m) => m.memberId)).toEqual([USER_ID, 'c']);
          const participants = useSessionStore.getState().session?.participants ?? [];
          expect(participants.map((p) => p.displayName)).toEqual(['User ' + USER_ID, 'User c']);
          // syncFromRemote keeps the end failure: the owner still sees it and can try again.
          expect(shared.endErrorCode).toBe('permission_denied');
          expect(result.current.endErrorCode).toBe('permission_denied');
        });

        it('while the deletion hangs: isEnding stays true and nothing is purged', async () => {
          mockSessionShareService.deleteSharedSession.mockImplementation(() => {
            capturedHandler?.(null);
            return new Promise<void>(() => undefined);
          });
          const resetSpy = jest.spyOn(useSessionStore.getState(), 'resetSession');
          const onEndedRemotely = jest.fn();
          const { result } = renderBoth(onEndedRemotely);

          let settled = false;
          await act(async () => {
            result.current.endSession().then(
              () => {
                settled = true;
              },
              () => {
                settled = true;
              },
            );
            await Promise.resolve();
          });

          expect(settled).toBe(false);
          expect(mockSessionShareService.deleteSharedSession).toHaveBeenCalledWith(SESSION_ID);
          expect(result.current.isEnding).toBe(true);
          expect(useSharedSessionStore.getState().isEnding).toBe(true);
          expect(result.current.endErrorCode).toBeNull();
          expect(resetSpy).not.toHaveBeenCalled();
          expect(onEndedRemotely).not.toHaveBeenCalled();
          expectSharedStateIntact();
        });
      });
    });
  });
});
