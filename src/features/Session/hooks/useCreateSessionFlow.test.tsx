/**
 * @file useCreateSessionFlow.test.tsx
 * @description Unit tests for the useCreateSessionFlow hook.
 *
 * @module features/Session/hooks/useCreateSessionFlow.test
 */

// [ADDED] useCreateSessionFlow unit tests

import { renderHook, act, waitFor } from '@testing-library/react-native';
import i18n from 'i18next';
import type { GeocodeResult } from '@entities/GeocodeResult';
import type { Location } from '@entities/Location';
import type { User } from '@entities/User';
import { useCreateSessionFlow } from '@features/Session/hooks/useCreateSessionFlow';
import { GeolocationError } from '@services/domain/geolocation/IGeolocationService';
import { useSessionStore } from '@state/useSessionStore';
import { useSharedSessionStore } from '@state/useSharedSessionStore'; // [ADDED] F5

// ─── Mock uuid ──────────────────────────────────────────────
let mockUuidCounter = 0;

jest.mock('uuid', () => ({
  v4: () => {
    mockUuidCounter++;
    return `test-uuid-${String(mockUuidCounter).padStart(4, '0')}`;
  },
}));

// ─── Mock auth (F7 pass 2 — avatarId of the current user) ───
let mockUser: User | null = null;

jest.mock('@features/Profile/hooks/useAuth', () => ({
  useAuthUser: () => mockUser,
}));

// ─── Mock DI container ──────────────────────────────────────
const mockGetCurrentLocationExecute = jest.fn();
const mockDeleteSharedSession = jest.fn(); // [ADDED] F5 — GDPR deletion of the shared node

jest.mock('@services/serviceContainer', () => ({
  getContainer: jest.fn(() => ({
    getCurrentLocationUseCase: { execute: mockGetCurrentLocationExecute },
    sessionShareService: { deleteSharedSession: mockDeleteSharedSession },
  })),
}));

// ─── Helpers ────────────────────────────────────────────────

const fakeLocation: Location = {
  id: 'loc-001',
  coordinates: { latitude: 48.8566, longitude: 2.3522 },
  formattedAddress: '1 Rue de Rivoli, Paris, France',
};

// [FIXED P1] The use case now returns { location, addressResolved }
const fakeGpsResult = { location: fakeLocation, addressResolved: true };

const fakeGeocodeResult: GeocodeResult = {
  externalId: 'osm-12345',
  coordinates: { latitude: 48.8584, longitude: 2.2945 },
  displayName: 'Tour Eiffel, Paris, France',
  placeType: 'attraction',
  importance: 0.85,
};

const resetStores = (): void => {
  useSessionStore.setState({ session: null });
  // [ADDED] F5 — resets the state of the shared session store.
  useSharedSessionStore.setState({
    isShared: false,
    isOwner: false,
    sessionId: null,
    link: null,
    meta: null,
    members: [],
    status: 'idle',
    errorCode: null,
  });
};

// ─── Tests ──────────────────────────────────────────────────

describe('useCreateSessionFlow', () => {
  beforeEach(() => {
    mockUuidCounter = 0;
    jest.clearAllMocks();
    resetStores();
    mockUser = null;
    mockDeleteSharedSession.mockResolvedValue(undefined);
  });

  // ─── Initialization ─────────────────────────────────────
  describe('initialization', () => {
    it('creates a session automatically when none exists', () => {
      renderHook(() => useCreateSessionFlow());

      const session = useSessionStore.getState().session;
      expect(session).not.toBeNull();
      expect(session?.status).toBe('draft');
    });

    it('does not create a new session if one already exists', () => {
      useSessionStore.getState().createSession();
      const sessionId = useSessionStore.getState().session?.id;

      renderHook(() => useCreateSessionFlow());

      expect(useSessionStore.getState().session?.id).toBe(sessionId);
    });

    it('starts with 0 participants', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      expect(result.current.participantsCount).toBe(0);
      expect(result.current.participants).toEqual([]);
    });
  });

  // ─── addByGeocode ───────────────────────────────────────
  describe('addByGeocode', () => {
    it('adds a participant with auto-generated name when none provided', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        result.current.addByGeocode(fakeGeocodeResult);
      });

      expect(result.current.participantsCount).toBe(1);
      expect(result.current.participants[0]?.displayName).toBe('Participant 1');
      expect(result.current.participants[0]?.startLocation.formattedAddress).toBe(
        'Tour Eiffel, Paris, France',
      );
    });

    it('uses provided displayName when given', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        result.current.addByGeocode(fakeGeocodeResult, 'Cédric');
      });

      expect(result.current.participants[0]?.displayName).toBe('Cédric');
    });

    it('trims whitespace from displayName', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        result.current.addByGeocode(fakeGeocodeResult, '  Sophie  ');
      });

      expect(result.current.participants[0]?.displayName).toBe('Sophie');
    });

    it('falls back to auto-name when displayName is empty after trim', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        result.current.addByGeocode(fakeGeocodeResult, '   ');
      });

      expect(result.current.participants[0]?.displayName).toBe('Participant 1');
    });

    it('does not add when session is full (5 participants)', () => {
      const { result } = renderHook(() => useCreateSessionFlow());
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation();

      // Add 5 participants
      act(() => {
        for (let i = 0; i < 5; i++) {
          result.current.addByGeocode(fakeGeocodeResult, `P${String(i + 1)}`);
        }
      });

      expect(result.current.participantsCount).toBe(5);
      expect(result.current.isFull).toBe(true);

      // The 6th one is refused
      act(() => {
        result.current.addByGeocode(fakeGeocodeResult, 'P6');
      });

      expect(result.current.participantsCount).toBe(5);
      warnSpy.mockRestore();
    });

    it('stores correct coordinates from geocode result', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        result.current.addByGeocode(fakeGeocodeResult);
      });

      const location = result.current.participants[0]?.startLocation;
      expect(location?.coordinates).toEqual({
        latitude: 48.8584,
        longitude: 2.2945,
      });
    });
  });

  // ─── addByGps ─────────────────────────────────────────────
  describe('addByGps', () => {
    it('calls getCurrentLocationUseCase and adds participant', async () => {
      mockGetCurrentLocationExecute.mockResolvedValueOnce(fakeGpsResult);
      const { result } = renderHook(() => useCreateSessionFlow());

      await act(async () => {
        await result.current.addByGps();
      });

      expect(mockGetCurrentLocationExecute).toHaveBeenCalledWith({
        language: 'fr',
      });
      expect(result.current.participantsCount).toBe(1);
      expect(result.current.participants[0]?.startLocation.formattedAddress).toBe(
        '1 Rue de Rivoli, Paris, France',
      );
    });

    it('uses provided displayName', async () => {
      mockGetCurrentLocationExecute.mockResolvedValueOnce(fakeGpsResult);
      const { result } = renderHook(() => useCreateSessionFlow());

      await act(async () => {
        await result.current.addByGps('Cédric');
      });

      expect(result.current.participants[0]?.displayName).toBe('Cédric');
    });

    it('reverse-geocodes in the current i18n language (en)', async () => {
      await i18n.init({
        lng: 'en',
        fallbackLng: 'fr',
        ns: ['common'],
        resources: { fr: { common: { hello: 'Bonjour' } }, en: { common: { hello: 'Hello' } } },
      });
      mockGetCurrentLocationExecute.mockResolvedValueOnce(fakeGpsResult);
      const { result } = renderHook(() => useCreateSessionFlow());

      try {
        await act(async () => {
          await result.current.addByGps();
        });

        expect(mockGetCurrentLocationExecute).toHaveBeenCalledWith({ language: 'en' });
        expect(result.current.participantsCount).toBe(1);
      } finally {
        await i18n.changeLanguage('fr');
      }
    });

    // [FIXED P1] Address not resolved (offline) → non-blocking notice, point added
    it('sets a non-blocking notice when the address could not be resolved', async () => {
      mockGetCurrentLocationExecute.mockResolvedValueOnce({
        location: fakeLocation,
        addressResolved: false,
      });
      const { result } = renderHook(() => useCreateSessionFlow());

      await act(async () => {
        await result.current.addByGps();
      });

      expect(result.current.participantsCount).toBe(1);
      expect(result.current.gpsNotice).toEqual({ code: 'gps_address_unresolved' });
      expect(result.current.gpsError).toBeNull();
    });

    it('leaves notice null when the address is resolved', async () => {
      mockGetCurrentLocationExecute.mockResolvedValueOnce(fakeGpsResult);
      const { result } = renderHook(() => useCreateSessionFlow());

      await act(async () => {
        await result.current.addByGps();
      });

      expect(result.current.gpsNotice).toBeNull();
    });

    it('sets isAddingByGps during GPS call', async () => {
      let resolveGps: ((value: typeof fakeGpsResult) => void) | undefined;
      mockGetCurrentLocationExecute.mockImplementation(
        () =>
          new Promise<typeof fakeGpsResult>((resolve) => {
            resolveGps = resolve;
          }),
      );

      const { result } = renderHook(() => useCreateSessionFlow());

      // Start the GPS add (without await)
      let gpsPromise: Promise<void>;
      act(() => {
        gpsPromise = result.current.addByGps();
      });

      // isAddingByGps should be true during the call
      expect(result.current.isAddingByGps).toBe(true);

      // Resolve the GPS
      await act(async () => {
        resolveGps?.(fakeGpsResult);
        await gpsPromise;
      });

      expect(result.current.isAddingByGps).toBe(false);
    });

    it('handles permission_denied error', async () => {
      mockGetCurrentLocationExecute.mockRejectedValueOnce(
        new GeolocationError('Permission denied', 'permission_denied'),
      );
      const errorSpy = jest.spyOn(console, 'error').mockImplementation();

      const { result } = renderHook(() => useCreateSessionFlow());

      await act(async () => {
        await result.current.addByGps();
      });

      expect(result.current.gpsError).toEqual({ code: 'gps_permission_denied' });
      expect(result.current.participantsCount).toBe(0);
      expect(result.current.isAddingByGps).toBe(false);
      errorSpy.mockRestore();
    });

    it('handles permission_blocked error as permission_denied', async () => {
      mockGetCurrentLocationExecute.mockRejectedValueOnce(
        new GeolocationError('Permission blocked', 'permission_blocked'),
      );
      const errorSpy = jest.spyOn(console, 'error').mockImplementation();

      const { result } = renderHook(() => useCreateSessionFlow());

      await act(async () => {
        await result.current.addByGps();
      });

      expect(result.current.gpsError).toEqual({ code: 'gps_permission_denied' });
      errorSpy.mockRestore();
    });

    it('handles timeout error', async () => {
      mockGetCurrentLocationExecute.mockRejectedValueOnce(
        new GeolocationError('Timeout', 'timeout'),
      );
      const errorSpy = jest.spyOn(console, 'error').mockImplementation();

      const { result } = renderHook(() => useCreateSessionFlow());

      await act(async () => {
        await result.current.addByGps();
      });

      expect(result.current.gpsError).toEqual({ code: 'gps_timeout' });
      errorSpy.mockRestore();
    });

    it('handles unavailable error', async () => {
      mockGetCurrentLocationExecute.mockRejectedValueOnce(
        new GeolocationError('Unavailable', 'unavailable'),
      );
      const errorSpy = jest.spyOn(console, 'error').mockImplementation();

      const { result } = renderHook(() => useCreateSessionFlow());

      await act(async () => {
        await result.current.addByGps();
      });

      expect(result.current.gpsError).toEqual({ code: 'gps_unavailable' });
      errorSpy.mockRestore();
    });

    it('handles inaccurate error', async () => {
      mockGetCurrentLocationExecute.mockRejectedValueOnce(
        new GeolocationError('Inaccurate', 'inaccurate'),
      );
      const errorSpy = jest.spyOn(console, 'error').mockImplementation();

      const { result } = renderHook(() => useCreateSessionFlow());

      await act(async () => {
        await result.current.addByGps();
      });

      expect(result.current.gpsError).toEqual({ code: 'gps_inaccurate' });
      errorSpy.mockRestore();
    });

    it('handles non-GeolocationError as unknown', async () => {
      mockGetCurrentLocationExecute.mockRejectedValueOnce(new Error('Something went wrong'));
      const errorSpy = jest.spyOn(console, 'error').mockImplementation();

      const { result } = renderHook(() => useCreateSessionFlow());

      await act(async () => {
        await result.current.addByGps();
      });

      expect(result.current.gpsError).toEqual({
        code: 'unknown',
        message: 'Something went wrong',
      });
      errorSpy.mockRestore();
    });

    it('clears gpsError on next successful addByGps', async () => {
      mockGetCurrentLocationExecute
        .mockRejectedValueOnce(new GeolocationError('Timeout', 'timeout'))
        .mockResolvedValueOnce(fakeGpsResult);
      const errorSpy = jest.spyOn(console, 'error').mockImplementation();

      const { result } = renderHook(() => useCreateSessionFlow());

      // First attempt: error
      await act(async () => {
        await result.current.addByGps();
      });
      expect(result.current.gpsError).not.toBeNull();

      // Second attempt: success
      await act(async () => {
        await result.current.addByGps();
      });
      expect(result.current.gpsError).toBeNull();
      errorSpy.mockRestore();
    });

    // ─── F7 pass 2 — avatarId of the current user carried by the GPS participant ──
    it('carries the current user avatarId onto the GPS participant', async () => {
      mockUser = {
        type: 'guest',
        id: '550e8400-e29b-41d4-a716-446655440000',
        displayName: 'Léa',
        avatarId: 'fox',
        createdAt: '2026-01-15T10:30:00.000Z',
      };
      mockGetCurrentLocationExecute.mockResolvedValueOnce(fakeGpsResult);
      const { result } = renderHook(() => useCreateSessionFlow());

      await act(async () => {
        await result.current.addByGps();
      });

      expect(result.current.participants[0]?.avatarId).toBe('fox');
    });

    it('does not set an avatarId when the current user has none', async () => {
      mockUser = {
        type: 'guest',
        id: '550e8400-e29b-41d4-a716-446655440000',
        displayName: 'Léa',
        createdAt: '2026-01-15T10:30:00.000Z',
      };
      mockGetCurrentLocationExecute.mockResolvedValueOnce(fakeGpsResult);
      const { result } = renderHook(() => useCreateSessionFlow());

      await act(async () => {
        await result.current.addByGps();
      });

      expect(result.current.participants[0]?.avatarId).toBeUndefined();
    });

    it('does not set an avatarId when no user is signed in', async () => {
      mockUser = null;
      mockGetCurrentLocationExecute.mockResolvedValueOnce(fakeGpsResult);
      const { result } = renderHook(() => useCreateSessionFlow());

      await act(async () => {
        await result.current.addByGps();
      });

      expect(result.current.participants[0]?.avatarId).toBeUndefined();
    });

    it('sets session_full error when session is full', async () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      // Fill the session
      act(() => {
        for (let i = 0; i < 5; i++) {
          result.current.addByGeocode(fakeGeocodeResult, `P${String(i + 1)}`);
        }
      });

      await act(async () => {
        await result.current.addByGps();
      });

      expect(result.current.gpsError).toEqual({ code: 'session_full' });
      expect(mockGetCurrentLocationExecute).not.toHaveBeenCalled();
    });
  });

  // ─── removeParticipant ──────────────────────────────────
  describe('removeParticipant', () => {
    it('removes the correct participant', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        result.current.addByGeocode(fakeGeocodeResult, 'Alice');
        result.current.addByGeocode(fakeGeocodeResult, 'Bob');
      });

      const aliceId = result.current.participants[0]?.id ?? '';

      act(() => {
        result.current.removeParticipant(aliceId);
      });

      expect(result.current.participantsCount).toBe(1);
      expect(result.current.participants[0]?.displayName).toBe('Bob');
    });
  });

  // ─── canContinue ────────────────────────────────────────
  describe('canContinue', () => {
    it('is false with 0 participants', () => {
      const { result } = renderHook(() => useCreateSessionFlow());
      expect(result.current.canContinue).toBe(false);
    });

    it('is false with 1 participant', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        result.current.addByGeocode(fakeGeocodeResult, 'Alice');
      });

      expect(result.current.canContinue).toBe(false);
    });

    it('is true with 2 participants', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        result.current.addByGeocode(fakeGeocodeResult, 'Alice');
        result.current.addByGeocode(fakeGeocodeResult, 'Bob');
      });

      expect(result.current.canContinue).toBe(true);
    });

    it('is true with 5 participants', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        for (let i = 0; i < 5; i++) {
          result.current.addByGeocode(fakeGeocodeResult, `P${String(i + 1)}`);
        }
      });

      expect(result.current.canContinue).toBe(true);
    });
  });

  // ─── isFull ─────────────────────────────────────────────
  describe('isFull', () => {
    it('is false with less than 5 participants', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        result.current.addByGeocode(fakeGeocodeResult, 'Alice');
      });

      expect(result.current.isFull).toBe(false);
    });

    it('is true at 5 participants', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        for (let i = 0; i < 5; i++) {
          result.current.addByGeocode(fakeGeocodeResult, `P${String(i + 1)}`);
        }
      });

      expect(result.current.isFull).toBe(true);
    });
  });

  // ─── remainingMin ───────────────────────────────────────
  describe('remainingMin', () => {
    it('is 2 with 0 participants', () => {
      const { result } = renderHook(() => useCreateSessionFlow());
      expect(result.current.remainingMin).toBe(2);
    });

    it('is 1 with 1 participant', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        result.current.addByGeocode(fakeGeocodeResult, 'Alice');
      });

      expect(result.current.remainingMin).toBe(1);
    });

    it('is 0 with 2 or more participants', () => {
      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        result.current.addByGeocode(fakeGeocodeResult, 'Alice');
        result.current.addByGeocode(fakeGeocodeResult, 'Bob');
      });

      expect(result.current.remainingMin).toBe(0);
    });
  });

  // ─── reset ──────────────────────────────────────────────
  describe('reset', () => {
    it('resets session and clears gpsError', async () => {
      mockGetCurrentLocationExecute.mockRejectedValueOnce(
        new GeolocationError('Timeout', 'timeout'),
      );
      const errorSpy = jest.spyOn(console, 'error').mockImplementation();

      const { result } = renderHook(() => useCreateSessionFlow());

      act(() => {
        result.current.addByGeocode(fakeGeocodeResult, 'Alice');
      });

      await act(async () => {
        await result.current.addByGps();
      });

      expect(result.current.gpsError).not.toBeNull();

      act(() => {
        result.current.reset();
      });

      // After reset, a new session is created by the useEffect
      await waitFor(() => {
        expect(result.current.participantsCount).toBe(0);
      });
      expect(result.current.gpsError).toBeNull();
      errorSpy.mockRestore();
    });

    // ─── F5 — GDPR purge of the shared session on reset ───────
    describe('shared session (GDPR)', () => {
      it('deletes the shared node AND clears shared state when the OWNER resets', async () => {
        // Owner of a shared session → backend deletion + local purge.
        useSharedSessionStore.setState({
          isShared: true,
          isOwner: true,
          sessionId: 'session-001',
        });
        const { result } = renderHook(() => useCreateSessionFlow());

        act(() => {
          result.current.reset();
        });

        expect(mockDeleteSharedSession).toHaveBeenCalledWith('session-001');
        await waitFor(() => {
          expect(useSharedSessionStore.getState().isShared).toBe(false);
        });
        expect(useSharedSessionStore.getState().sessionId).toBeNull();
      });

      it('clears shared state WITHOUT deleting when a non-owner (joiner) resets', () => {
        // Plain member (join) → leaves shared mode without deleting it for the others.
        useSharedSessionStore.setState({
          isShared: true,
          isOwner: false,
          sessionId: 'session-001',
        });
        const { result } = renderHook(() => useCreateSessionFlow());

        act(() => {
          result.current.reset();
        });

        expect(mockDeleteSharedSession).not.toHaveBeenCalled();
        expect(useSharedSessionStore.getState().isShared).toBe(false);
      });

      it('does neither delete nor clear when the session is not shared', () => {
        // No active shared mode → purely local reset.
        const { result } = renderHook(() => useCreateSessionFlow());

        act(() => {
          result.current.reset();
        });

        expect(mockDeleteSharedSession).not.toHaveBeenCalled();
        expect(useSharedSessionStore.getState().isShared).toBe(false);
      });

      it('still completes the reset when the backend deletion fails (best-effort)', async () => {
        useSharedSessionStore.setState({
          isShared: true,
          isOwner: true,
          sessionId: 'session-001',
        });
        mockDeleteSharedSession.mockRejectedValueOnce(new Error('network'));
        const errorSpy = jest.spyOn(console, 'error').mockImplementation();
        const { result } = renderHook(() => useCreateSessionFlow());

        act(() => {
          result.current.reset();
        });

        // The backend failure does not block the local purge (GDPR best-effort).
        await waitFor(() => {
          expect(useSharedSessionStore.getState().isShared).toBe(false);
        });
        expect(mockDeleteSharedSession).toHaveBeenCalledWith('session-001');
        errorSpy.mockRestore();
      });
    });
  });
});
