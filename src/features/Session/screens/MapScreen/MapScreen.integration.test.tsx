/**
 * @file MapScreen.test.tsx
 * @description Integration tests for MapScreen (F2).
 *
 *              Verifies 3 states: no session, draft session,
 *              computed session with map.
 *              [ADDED] "Fin de session côté propriétaire": the "End session" button (owner of a
 *              shared session only), its native confirmation, the loading and error states.
 *              [ADDED] "Brouillon vide sur la Carte": an empty session shows "no session" whatever
 *              its status (also the empty draft the Create tab recreates after a reset, an owner's
 *              "End" or a member's remote end), one participant shows "not computed", and the
 *              owner of a shared session left empty (or still ending it) keeps "End session".
 *              [ADDED] "Abonnement dont la connexion anonyme échoue": the sync message with its
 *              cause, the session kept shown, and the single "Retry" button for both
 *              subscriptions.
 *
 * @module features/Session/screens/MapScreen/MapScreen.integration.test
 */

// [ADDED] MapScreen integration tests

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo, Alert, Platform, Share, type AlertButton } from 'react-native'; // [ADDED] F5 — share user feedback
import type { Coordinates } from '@entities/Location';
import type { MidpointSession, Participant } from '@entities/MidpointSession';
import { SHARE_TTL_GUEST_MS } from '@entities/SharedSession'; // [ADDED] F5
import type { User } from '@entities/User'; // [ADDED] F5
import MapScreen from '@features/Session/screens/MapScreen/MapScreen';
import {
  SessionShareError,
  type CreateSharedSessionResult,
  type SessionShareErrorCode,
  type SharedSessionErrorHandler,
  type SharedSessionUpdateHandler,
} from '@services/domain/sharing/ISessionShareService'; // [ADDED] F5
import { useAuthStore } from '@state/useAuthStore'; // [ADDED] F5
import { useRealtimeStore } from '@state/useRealtimeStore';
import { useSessionStore } from '@state/useSessionStore';
import { useSharedSessionStore } from '@state/useSharedSessionStore'; // [ADDED] F5
import { createQueryClientWrapper } from '@test-utils/queryClientWrapper'; // [MODIFIED]

// ─── Mock i18n ──────────────────────────────────────────────
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      const translations: Record<string, string> = {
        title: 'Point de rencontre',
        'noSession.title': 'Aucune session active',
        'noSession.description': 'Commence par créer une session avec tes points de départ.',
        'notComputed.title': 'Calcul en attente',
        'notComputed.description': 'Termine la saisie des points et calcule le midpoint.',
        'summary.title': 'Point de rencontre suggéré',
        'summary.coordinates': `Coordonnées : ${String(opts?.lat ?? '')}, ${String(
          opts?.lng ?? '',
        )}`,
        'summary.radius': `Zone de ${String(opts?.km ?? '')} km autour du midpoint`,
        'actions.viewPOI': 'Voir les lieux à proximité',
        'actions.viewList': 'Vue liste',
        'list.title': 'Participants',
        'list.midpoint': 'Point de rencontre',
        'list.close': 'Fermer',
        // [ADDED] F4 — namespace realtime:* + accessibility
        'accessibility.mapLabel': `Carte avec ${String(opts?.participantCount ?? '')} participants`,
        'accessibility.mapHint':
          'Renvoie à « Vue liste » pour lire les participants et le point de rencontre en texte',
        'realtime:accessibility.liveMapLabel': `Carte en direct avec ${String(
          opts?.participantCount ?? '',
        )} participants`,
        'realtime:actions.startSharing': 'Partager ma position',
        'realtime:actions.stopSharing': 'Arrêter le partage',
        'realtime:list.title': 'Participants en direct',
        'realtime:consent.note': 'Tu peux arrêter le partage à tout moment.',
        'consent.title': 'Partager ma position',
        'consent.accept': 'Accepter et partager',
        'consent.decline': 'Non, juste voir les autres',
        'list.empty': 'Aucun participant en direct pour le moment.',
        // [ADDED] F5 — namespace share:*
        'share:actions.share': 'Partager la session',
        'share:actions.shareHint': "Génère un lien d'invitation et ouvre le menu de partage",
        'share:shareSheet.message': `Rejoins ma session Mivro : ${String(opts?.link ?? '')}`,
        'share:toast.shared': "Lien d'invitation prêt à partager",
        'share:errors.title': 'Impossible de partager la session',
        'share:errors.network': 'Connexion perdue. Vérifie ta connexion internet.',
        'share:errors.unknown': 'Une erreur inattendue est survenue.',
        'realtime:errors.network': 'Connexion perdue. Vérifie ta connexion internet.',
        'realtime:errors.closed': 'Cette session est terminée.',
        'realtime:errors.unknown': 'Une erreur inattendue est survenue.',
        // [ADDED] "Fin de session côté propriétaire" — namespace share:end.* + common
        'share:end.action': 'Terminer la session',
        'share:end.actionHint':
          'Supprime la session pour tous les participants, avec leurs adresses de départ',
        'share:end.confirmTitle': 'Terminer la session ?',
        'share:end.confirmMessage': 'La session sera supprimée pour tous les participants.',
        'share:end.confirm': 'Terminer',
        'share:end.errors.network': 'Connexion perdue : la session n’a pas pu être terminée.',
        'share:end.errors.unknown': 'La session n’a pas pu être terminée. Réessaie.',
        'common:actions.cancel': 'Annuler',
        // [ADDED] "Abonnement dont la connexion anonyme échoue" — share:sync.* + common retry
        'share:sync.error': `La session n'est plus synchronisée. ${String(opts?.reason ?? '')}`,
        'share:errors.permission_denied': "Tu n'as pas accès à cette session.",
        'share:errors.auth_unavailable': 'Connexion au service de partage impossible.',
        'realtime:errors.permission_denied': 'Accès au suivi en direct refusé.',
        'common:errors.boundary.retry': 'Réessayer',
      };
      const fallback = typeof opts?.defaultValue === 'string' ? opts.defaultValue : key;
      return translations[key] ?? fallback;
    },
    i18n: { language: 'fr' },
  }),
}));

// ─── Mock F4 — real-time hook + auth ────────────────────────
const mockStart = jest.fn();
const mockStop = jest.fn();
// [ADDED] "Abonnement dont la connexion anonyme échoue": failed subscription + its retry.
let mockIsSubscriptionFailed = false;
// [ADDED] "Finitions Anonymous Auth": the failure is the cause shown (no GPS or publish failure
// takes precedence over it).
let mockIsSubscriptionErrorShown = false;
const mockRetrySubscription = jest.fn();
jest.mock('@features/Sharing/hooks/useRealtimeTracking', () => ({
  useRealtimeTracking: () => ({
    start: mockStart,
    stop: mockStop,
    isSubscriptionFailed: mockIsSubscriptionFailed,
    isSubscriptionErrorShown: mockIsSubscriptionErrorShown,
    retrySubscription: mockRetrySubscription,
  }),
}));

const mockAuthUser = { type: 'guest', id: 'p-alice', displayName: 'Alice', createdAt: 'now' };
jest.mock('@features/Profile/hooks/useAuth', () => ({
  useAuthUser: () => mockAuthUser,
}));

// ─── Mock lucide-react-native ───────────────────────────────
jest.mock('lucide-react-native', () => {
  const ReactMock = require('react');
  const { View } = require('react-native');
  const createMockIcon = (displayName: string) => {
    const MockIcon = (props: Record<string, unknown>) =>
      ReactMock.createElement(View, { testID: `lucide-${displayName}`, ...props });
    MockIcon.displayName = displayName;
    return MockIcon;
  };
  return new Proxy(
    {},
    {
      get: (_target, prop: string) => createMockIcon(prop),
    },
  );
});

// ─── Mock react-native-maps ────────────────────────────────
jest.mock('react-native-maps', () => {
  const ReactMock = require('react');
  const { View } = require('react-native');
  const MockMapView = ReactMock.forwardRef((props: Record<string, unknown>, ref: unknown) =>
    ReactMock.createElement(View, { ...props, ref }),
  );
  MockMapView.displayName = 'MockMapView';
  return {
    __esModule: true,
    default: MockMapView,
    Marker: (props: Record<string, unknown>) => ReactMock.createElement(View, props),
    Circle: (props: Record<string, unknown>) => ReactMock.createElement(View, props),
    PROVIDER_GOOGLE: 'google',
  };
});

// ─── Mock react-native-safe-area-context ────────────────────
jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

// [MODIFIED] Mock navigation (for the navigation to POIScreen)
const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: mockNavigate,
    goBack: jest.fn(),
  }),
}));

// ─── F5 — Mock DI container (sharing + live subscription) ───
// useSessionShare reads useAuthStore.getState().user (persisted store) → expose an
// in-memory zustandStorage so that the persist middleware does not break.
const mockSubscribeToSharedSession = jest.fn();
// [ADDED] "Fin de session côté propriétaire": remote deletion awaited by endSession.
const mockDeleteSharedSession = jest.fn<Promise<void>, [string]>();
const mockShareExecute = jest.fn();
const mockJoinExecute = jest.fn();
const mockUnsubscribe = jest.fn();
const mockStorageMap = new Map<string, string>();

jest.mock('@services/serviceContainer', () => ({
  getContainer: jest.fn(() => ({
    shareSessionUseCase: { execute: mockShareExecute },
    joinSessionUseCase: { execute: mockJoinExecute },
    sessionShareService: {
      subscribeToSharedSession: mockSubscribeToSharedSession,
      deleteSharedSession: mockDeleteSharedSession,
    },
    zustandStorage: {
      getItem: (key: string) => mockStorageMap.get(key) ?? null,
      setItem: (key: string, value: string) => {
        mockStorageMap.set(key, value);
      },
      removeItem: (key: string) => {
        mockStorageMap.delete(key);
      },
    },
  })),
}));

// ─── Helpers ────────────────────────────────────────────────

const makeParticipant = (name: string, coords: Coordinates): Participant => ({
  id: `p-${name.toLowerCase()}`,
  displayName: name,
  startLocation: {
    id: `loc-${name.toLowerCase()}`,
    coordinates: coords,
    formattedAddress: `Adresse de ${name}`,
  },
});

const PARIS: Coordinates = { latitude: 48.8566, longitude: 2.3522 };
const LYON: Coordinates = { latitude: 45.764, longitude: 4.8357 };

const computedSession: MidpointSession = {
  id: 'session-001',
  status: 'computed',
  participants: [makeParticipant('Alice', PARIS), makeParticipant('Bob', LYON)],
  midpoint: { latitude: 47.3103, longitude: 3.594 },
  midpointRadius: 196000,
  createdAt: '2026-05-08T10:00:00.000Z',
  updatedAt: '2026-05-08T10:01:00.000Z',
};

const draftSession: MidpointSession = {
  id: 'session-002',
  status: 'draft',
  participants: [makeParticipant('Alice', PARIS)],
  createdAt: '2026-05-08T10:00:00.000Z',
  updatedAt: '2026-05-08T10:00:00.000Z',
};

// ─── Tests ──────────────────────────────────────────────────

const GUEST_USER: User = {
  type: 'guest',
  id: 'p-alice',
  displayName: 'Alice',
  createdAt: '2026-06-25T10:00:00.000Z',
};

describe('MapScreen integration', () => {
  let alertSpy: jest.SpiedFunction<typeof Alert.alert>;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();
    mockNavigate.mockClear();
    mockStart.mockClear();
    mockStop.mockClear();
    mockIsSubscriptionFailed = false;
    mockIsSubscriptionErrorShown = false;

    // [ADDED] F5 — the live subscription returns a mockable unsubscribe.
    mockSubscribeToSharedSession.mockReturnValue(mockUnsubscribe);
    mockShareExecute.mockResolvedValue({
      sessionId: 'session-001',
      link: 'mivro://session/session-001',
      expiresAt: Date.now() + SHARE_TTL_GUEST_MS,
    } satisfies CreateSharedSessionResult);
    // [ADDED] F5 — spy on Alert.alert (share user feedback).
    alertSpy = jest.spyOn(Alert, 'alert').mockImplementation();
    // [ADDED] F5 — native share sheet mocked (do not open any real UI).
    jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });

    useSessionStore.setState({ session: null });
    useAuthStore.setState({ user: GUEST_USER, isAuthenticated: true });
    useRealtimeStore.setState({
      sessionId: null,
      participants: {},
      status: 'idle',
      errorCode: null,
      trackingErrorCode: null,
      hasSharingConsent: false,
    });
    // [ADDED] F5 — no shared session by default (sync hook inert).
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
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('shows EmptyState when no session exists', () => {
    render(<MapScreen />, { wrapper: createQueryClientWrapper() });

    expect(screen.getByTestId('map-screen-empty')).toBeTruthy();
    expect(screen.getByText('Aucune session active')).toBeTruthy();
  });

  it('shows "Calcul en attente" when session is draft', () => {
    useSessionStore.setState({ session: draftSession });

    render(<MapScreen />, { wrapper: createQueryClientWrapper() });

    expect(screen.getByTestId('map-screen-not-computed')).toBeTruthy();
    expect(screen.getByText('Calcul en attente')).toBeTruthy();
  });

  // [ADDED] "Brouillon vide sur la Carte": a session without any participant counts as no
  // session, except while the owner can still end the shared session.
  describe('empty session', () => {
    const emptyDraft: MidpointSession = { ...draftSession, participants: [] };
    // Owner whose shared roster was emptied: the midpoint read from the shared meta is kept.
    const emptyComputed: MidpointSession = { ...computedSession, participants: [] };

    it('shows "Aucune session active" for an empty draft', () => {
      useSessionStore.setState({ session: emptyDraft });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByTestId('map-screen-empty')).toBeTruthy();
      expect(screen.getByText('Aucune session active')).toBeTruthy();
      expect(screen.queryByTestId('map-screen-not-computed')).toBeNull();
    });

    it('shows "Aucune session active" for an empty session whatever its status', () => {
      useSessionStore.setState({ session: emptyComputed });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByTestId('map-screen-empty')).toBeTruthy();
      expect(screen.queryByTestId('map-screen')).toBeNull();
    });

    it('shows "Calcul en attente" as soon as there is one participant', () => {
      useSessionStore.setState({ session: draftSession });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(draftSession.participants).toHaveLength(1);
      expect(screen.getByTestId('map-screen-not-computed')).toBeTruthy();
      expect(screen.queryByTestId('map-screen-empty')).toBeNull();
    });

    it('shows "Aucune session active" for the empty draft recreated after a reset', () => {
      useSessionStore.setState({ session: computedSession });
      // End of a shared session (resetSession) then the mounted Create tab recreates its draft.
      act(() => {
        useSessionStore.getState().resetSession();
        useSessionStore.getState().createSession();
      });
      expect(useSessionStore.getState().session).toMatchObject({
        status: 'draft',
        participants: [],
      });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByTestId('map-screen-empty')).toBeTruthy();
      expect(screen.queryByText('Calcul en attente')).toBeNull();
    });

    it('switches from the map to "Aucune session active" when the draft is recreated while mounted', () => {
      useSessionStore.setState({ session: computedSession });
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });
      expect(screen.getByTestId('map-screen')).toBeTruthy();

      act(() => {
        useSessionStore.getState().resetSession();
        useSessionStore.getState().createSession();
      });

      expect(screen.getByTestId('map-screen-empty')).toBeTruthy();
      expect(screen.queryByText('Calcul en attente')).toBeNull();
    });

    it('keeps the "End session" button for the owner of a shared session whose roster was emptied', () => {
      useSessionStore.setState({ session: emptyComputed });
      useSharedSessionStore.setState({
        isShared: true,
        isOwner: true,
        sessionId: 'session-001',
        link: 'mivro://session/session-001',
        status: 'synced',
      });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.queryByTestId('map-screen-empty')).toBeNull();
      expect(screen.getByTestId('map-btn-end-session')).toBeTruthy();
    });

    it('keeps the "End session" button while the end is in progress, even once unshared', () => {
      useSessionStore.setState({ session: emptyComputed });
      useSharedSessionStore.setState({ isShared: false, isOwner: false, isEnding: true });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.queryByTestId('map-screen-empty')).toBeNull();
      expect(screen.getByTestId('map-btn-end-session')).toBeTruthy();
    });

    it('shows "Aucune session active" to a member of a shared session left empty', () => {
      useSessionStore.setState({ session: emptyComputed });
      useSharedSessionStore.setState({
        isShared: true,
        isOwner: false,
        sessionId: 'session-001',
        status: 'synced',
      });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByTestId('map-screen-empty')).toBeTruthy();
      expect(screen.queryByTestId('map-btn-end-session')).toBeNull();
    });
  });

  // [ADDED] Owner of a shared session without a midpoint: "Calculation pending" used to drop the
  // "End session" button, so the owner could not end it.
  describe('shared session without a midpoint', () => {
    const ownerShared = {
      isShared: true,
      isOwner: true,
      sessionId: 'session-001',
      link: 'mivro://session/session-001',
      status: 'synced' as const,
    };

    it('shows "End session" under "Calcul en attente" to the owner of an emptied roster', () => {
      useSessionStore.setState({ session: { ...draftSession, participants: [] } });
      useSharedSessionStore.setState(ownerShared);

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByTestId('map-screen-not-computed')).toBeTruthy();
      expect(screen.getByTestId('map-btn-end-session')).toBeTruthy();
    });

    it('opens the end confirmation from "Calcul en attente"', () => {
      useSessionStore.setState({ session: draftSession });
      useSharedSessionStore.setState(ownerShared);

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });
      fireEvent.press(screen.getByTestId('map-btn-end-session'));

      expect(alertSpy).toHaveBeenCalledWith(
        'Terminer la session ?',
        'La session sera supprimée pour tous les participants.',
        expect.any(Array),
      );
    });

    it('shows the end failure under "Calcul en attente" (ERR-003)', () => {
      useSessionStore.setState({ session: draftSession });
      useSharedSessionStore.setState({ ...ownerShared, endErrorCode: 'network' });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByTestId('map-screen-not-computed')).toBeTruthy();
      expect(screen.getByTestId('map-end-session-error')).toHaveTextContent(
        'Connexion perdue : la session n’a pas pu être terminée.',
      );
    });

    it('keeps the busy button while the end is in progress', () => {
      useSessionStore.setState({ session: draftSession });
      useSharedSessionStore.setState({ ...ownerShared, isEnding: true });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByTestId('map-screen-not-computed')).toBeTruthy();
      expect(screen.getByTestId('map-end-session-loading')).toBeTruthy();
      expect(screen.getByTestId('map-btn-end-session')).toBeDisabled();
    });

    it('does not show "End session" to a member of the shared session', () => {
      useSessionStore.setState({ session: draftSession });
      useSharedSessionStore.setState({ ...ownerShared, isOwner: false });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByTestId('map-screen-not-computed')).toBeTruthy();
      expect(screen.queryByTestId('map-btn-end-session')).toBeNull();
      expect(screen.queryByTestId('map-end-session-error')).toBeNull();
    });
  });

  it('shows SessionMapView and footer when session is computed', () => {
    useSessionStore.setState({ session: computedSession });

    render(<MapScreen />, { wrapper: createQueryClientWrapper() });

    expect(screen.getByTestId('map-screen')).toBeTruthy();
    expect(screen.getByTestId('map-session')).toBeTruthy();
    expect(screen.getByTestId('map-footer')).toBeTruthy();
    expect(screen.getByText('Point de rencontre suggéré')).toBeTruthy();
  });

  it('passes the translated label and hint to the map', () => {
    useSessionStore.setState({ session: computedSession });

    render(<MapScreen />, { wrapper: createQueryClientWrapper() });

    const map = screen.getByTestId('map-session');
    expect(map.props.accessibilityLabel).toBe('Carte avec 2 participants');
    expect(map.props.accessibilityHint).toBe(
      'Renvoie à « Vue liste » pour lire les participants et le point de rencontre en texte',
    );
  });

  it('shows masked coordinates in footer summary', () => {
    useSessionStore.setState({ session: computedSession });

    render(<MapScreen />, { wrapper: createQueryClientWrapper() });

    expect(screen.getByText(/47\.31\*\*/)).toBeTruthy();
    expect(screen.getByText(/196\.0/)).toBeTruthy();
  });

  it('navigates to POI screen when "Voir POI" button is pressed', () => {
    useSessionStore.setState({ session: computedSession });

    render(<MapScreen />, { wrapper: createQueryClientWrapper() });

    const poiButton = screen.getByTestId('map-btn-poi');
    fireEvent.press(poiButton);

    expect(mockNavigate).toHaveBeenCalledWith('POI');
  });

  it('opens list modal when "Vue liste" is pressed', () => {
    useSessionStore.setState({ session: computedSession });

    render(<MapScreen />, { wrapper: createQueryClientWrapper() });

    fireEvent.press(screen.getByTestId('map-btn-list'));

    expect(screen.getByText('Participants')).toBeTruthy();
    expect(screen.getByText('Point de rencontre')).toBeTruthy();
    expect(screen.getByTestId('map-list-midpoint')).toBeTruthy();
  });

  it('shows participant cards in list modal', () => {
    useSessionStore.setState({ session: computedSession });

    render(<MapScreen />, { wrapper: createQueryClientWrapper() });

    fireEvent.press(screen.getByTestId('map-btn-list'));

    expect(screen.getByTestId('map-list-participant-p-alice')).toBeTruthy();
    expect(screen.getByTestId('map-list-participant-p-bob')).toBeTruthy();
  });

  it('closes list modal when close button is pressed', () => {
    useSessionStore.setState({ session: computedSession });

    render(<MapScreen />, { wrapper: createQueryClientWrapper() });

    fireEvent.press(screen.getByTestId('map-btn-list'));
    expect(screen.getByTestId('map-list-midpoint')).toBeTruthy();

    fireEvent.press(screen.getByTestId('map-list-close'));

    expect(screen.queryByTestId('map-list-midpoint')).toBeNull();
  });

  // ─── F4 — Real time ───────────────────────────────────────
  describe('F4 — real-time sharing', () => {
    it('opens the consent modal when "Partager ma position" is pressed', () => {
      useSessionStore.setState({ session: computedSession });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      fireEvent.press(screen.getByTestId('map-btn-share'));

      expect(screen.getByTestId('map-consent-modal-card')).toBeTruthy();
    });

    it('grants consent and starts tracking on accept', () => {
      useSessionStore.setState({ session: computedSession });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      fireEvent.press(screen.getByTestId('map-btn-share'));
      fireEvent.press(screen.getByTestId('map-consent-modal-accept'));

      expect(useRealtimeStore.getState().hasSharingConsent).toBe(true);
      expect(mockStart).toHaveBeenCalledWith('session-001', 'p-alice');
    });

    it('subscribes (to view others) but does NOT grant consent on decline', () => {
      useSessionStore.setState({ session: computedSession });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      fireEvent.press(screen.getByTestId('map-btn-share'));
      fireEvent.press(screen.getByTestId('map-consent-modal-decline'));

      expect(useRealtimeStore.getState().hasSharingConsent).toBe(false);
      expect(mockStart).toHaveBeenCalledWith('session-001', 'p-alice');
    });

    it('renders live markers on the map when tracking', () => {
      useSessionStore.setState({ session: computedSession });
      useRealtimeStore.setState({
        sessionId: 'session-001',
        participants: {
          'p-bob': {
            participantId: 'p-bob',
            latitude: 47.31,
            longitude: 3.59,
            updatedAt: 1,
            speed: 5,
            heading: 0,
            isOnline: true,
          },
        },
      });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByTestId('map-session-live-marker-p-bob')).toBeTruthy();
    });

    it('shows the a11y live list in the list modal when tracking', () => {
      useSessionStore.setState({ session: computedSession });
      useRealtimeStore.setState({ sessionId: 'session-001' });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      fireEvent.press(screen.getByTestId('map-btn-list'));

      expect(screen.getByTestId('map-list-live')).toBeTruthy();
      expect(screen.getByText('Participants en direct')).toBeTruthy();
    });

    it('calls stop() on unmount (leaveSession — RGPD)', () => {
      useSessionStore.setState({ session: computedSession });

      const { unmount } = render(<MapScreen />, { wrapper: createQueryClientWrapper() });
      unmount();

      expect(mockStop).toHaveBeenCalled();
    });

    it('stops SHARING (not the subscription) when toggling off while sharing', () => {
      // Active sharing: subscribed + consent given.
      useSessionStore.setState({ session: computedSession });
      useRealtimeStore.setState({ sessionId: 'session-001', hasSharingConsent: true });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      fireEvent.press(screen.getByTestId('map-btn-share'));

      // [FIXED] Toggling off cuts the SHARING (setSharingConsent(false)) but
      // KEEPS the subscription (view-only mode) → stop() is NOT called.
      expect(useRealtimeStore.getState().hasSharingConsent).toBe(false);
      expect(mockStop).not.toHaveBeenCalled();
    });

    it('share button label is based on hasSharingConsent — "Partager ma position" without consent', () => {
      useSessionStore.setState({ session: computedSession });
      // Active tracking but without consent (view-only mode).
      useRealtimeStore.setState({ sessionId: 'session-001', hasSharingConsent: false });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByText('Partager ma position')).toBeTruthy();
      expect(screen.queryByText('Arrêter le partage')).toBeNull();
    });

    it('share button label is based on hasSharingConsent — "Arrêter le partage" with consent', () => {
      useSessionStore.setState({ session: computedSession });
      useRealtimeStore.setState({ sessionId: 'session-001', hasSharingConsent: true });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByText('Arrêter le partage')).toBeTruthy();
      expect(screen.queryByText('Partager ma position')).toBeNull();
    });
  });

  // ─── F5 — Collaborative sharing (deep link) ───────────────
  describe('F5 — collaborative sharing', () => {
    it('does NOT subscribe to the shared session when the session is not shared', () => {
      useSessionStore.setState({ session: computedSession });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      // useSharedSessionSync hook inert while isShared is false.
      expect(mockSubscribeToSharedSession).not.toHaveBeenCalled();
    });

    it('subscribes to the shared session when in shared mode', () => {
      useSessionStore.setState({ session: computedSession });
      useSharedSessionStore.setState({ isShared: true, sessionId: 'session-001' });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(mockSubscribeToSharedSession).toHaveBeenCalledWith(
        'session-001',
        expect.any(Function),
        expect.any(Function),
      );
    });

    it('unsubscribes from the shared session on unmount (RGPD)', () => {
      useSessionStore.setState({ session: computedSession });
      useSharedSessionStore.setState({ isShared: true, sessionId: 'session-001' });

      const { unmount } = render(<MapScreen />, { wrapper: createQueryClientWrapper() });
      unmount();

      expect(mockUnsubscribe).toHaveBeenCalled();
    });

    it('shares the session and alerts success when the share succeeds', async () => {
      useSessionStore.setState({ session: computedSession });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      fireEvent.press(screen.getByTestId('map-btn-share-session'));

      await waitFor(() => {
        expect(mockShareExecute).toHaveBeenCalled();
      });
      await waitFor(() => {
        expect(alertSpy).toHaveBeenCalledWith("Lien d'invitation prêt à partager");
      });
    });

    it('alerts a localized error when the share fails', async () => {
      useSessionStore.setState({ session: computedSession });
      mockShareExecute.mockRejectedValueOnce(new SessionShareError('net', 'network'));

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      fireEvent.press(screen.getByTestId('map-btn-share-session'));

      await waitFor(() => {
        expect(alertSpy).toHaveBeenCalledWith(
          'Impossible de partager la session',
          'Connexion perdue. Vérifie ta connexion internet.',
        );
      });
    });

    describe('session ended remotely', () => {
      let capturedHandler: SharedSessionUpdateHandler | undefined;

      beforeEach(() => {
        capturedHandler = undefined;
        mockSubscribeToSharedSession.mockImplementation(
          (_sessionId: string, handler: SharedSessionUpdateHandler) => {
            capturedHandler = handler;
            return mockUnsubscribe;
          },
        );
        useSessionStore.setState({ session: computedSession });
      });

      it('member: stops the tracking, then alerts that the session has ended', () => {
        useSharedSessionStore.setState({
          isShared: true,
          isOwner: false,
          sessionId: 'session-001',
        });
        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        act(() => {
          capturedHandler?.(null);
        });

        expect(mockStop).toHaveBeenCalledTimes(1);
        expect(alertSpy).toHaveBeenCalledTimes(1);
        expect(alertSpy).toHaveBeenCalledWith('share:ended.title', 'share:ended.message');
        const stopOrder = mockStop.mock.invocationCallOrder[0] ?? Infinity;
        const alertOrder = alertSpy.mock.invocationCallOrder[0] ?? -Infinity;
        expect(stopOrder).toBeLessThan(alertOrder);
      });

      it('member: falls back to the "no session" empty state once the copy is purged', () => {
        useSharedSessionStore.setState({
          isShared: true,
          isOwner: false,
          sessionId: 'session-001',
        });
        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        act(() => {
          capturedHandler?.(null);
        });

        expect(useSessionStore.getState().session).toBeNull();
        expect(screen.getByText('Aucune session active')).toBeTruthy();
      });

      // [ADDED] "Brouillon vide sur la Carte"
      it('member: still shows "Aucune session active" once the Create tab recreates its draft', () => {
        useSharedSessionStore.setState({
          isShared: true,
          isOwner: false,
          sessionId: 'session-001',
        });
        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        act(() => {
          capturedHandler?.(null);
        });
        act(() => {
          useSessionStore.getState().createSession();
        });

        expect(screen.getByTestId('map-screen-empty')).toBeTruthy();
        expect(screen.queryByText('Calcul en attente')).toBeNull();
      });

      it('owner: neither stops the tracking nor alerts', () => {
        useSharedSessionStore.setState({
          isShared: true,
          isOwner: true,
          sessionId: 'session-001',
        });
        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        act(() => {
          capturedHandler?.(null);
        });

        expect(mockStop).not.toHaveBeenCalled();
        expect(alertSpy).not.toHaveBeenCalled();
        expect(useSharedSessionStore.getState().isShared).toBe(false);
      });
    });

    // [ADDED] "Fin de session côté propriétaire"
    describe('end session (owner)', () => {
      beforeEach(() => {
        useSessionStore.setState({ session: computedSession });
        useSharedSessionStore.setState({
          isShared: true,
          isOwner: true,
          sessionId: 'session-001',
          link: 'mivro://session/session-001',
          status: 'synced',
        });
        mockDeleteSharedSession.mockResolvedValue(undefined);
      });

      /**
       * Presses "End session" and returns the buttons of the native confirmation.
       *
       * @returns Buttons passed to Alert.alert
       */
      const openConfirmation = (): AlertButton[] => {
        fireEvent.press(screen.getByTestId('map-btn-end-session'));
        expect(alertSpy).toHaveBeenCalledTimes(1);
        expect(alertSpy).toHaveBeenCalledWith(
          'Terminer la session ?',
          'La session sera supprimée pour tous les participants.',
          expect.any(Array),
        );
        return alertSpy.mock.calls[0]?.[2] ?? [];
      };

      /**
       * Presses the "End" button of the confirmation.
       *
       * @param buttons - Buttons passed to Alert.alert
       */
      const pressConfirm = async (buttons: AlertButton[]): Promise<void> => {
        const confirm = buttons.find((b) => b.text === 'Terminer');
        expect(confirm?.style).toBe('destructive');
        await act(async () => {
          confirm?.onPress?.();
          await Promise.resolve();
        });
      };

      it('shows the button to the owner, with a translated label and hint', () => {
        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        const button = screen.getByTestId('map-btn-end-session');
        expect(button.props.accessibilityLabel).toBe('Terminer la session');
        expect(button.props.accessibilityHint).toBe(
          'Supprime la session pour tous les participants, avec leurs adresses de départ',
        );
        expect(screen.getByText('Terminer la session')).toBeTruthy();
        expect(screen.queryByTestId('map-end-session-loading')).toBeNull();
        expect(screen.queryByTestId('map-end-session-error')).toBeNull();
      });

      it('hides the button from a member of the shared session', () => {
        useSharedSessionStore.setState({ isOwner: false });

        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        expect(screen.queryByTestId('map-btn-end-session')).toBeNull();
      });

      it('hides the button when the session is not shared', () => {
        useSharedSessionStore.setState({ isShared: false, isOwner: false, sessionId: null });

        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        expect(screen.queryByTestId('map-btn-end-session')).toBeNull();
      });

      it('"Cancel" in the confirmation does nothing', async () => {
        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        const cancel = openConfirmation().find((b) => b.text === 'Annuler');
        expect(cancel?.style).toBe('cancel');
        await act(async () => {
          cancel?.onPress?.();
          await Promise.resolve();
        });

        expect(mockStop).not.toHaveBeenCalled();
        expect(mockDeleteSharedSession).not.toHaveBeenCalled();
        expect(useSharedSessionStore.getState().isShared).toBe(true);
        expect(useSessionStore.getState().session).toBe(computedSession);
        expect(screen.getByTestId('map-btn-end-session')).toBeTruthy();
      });

      it('"End" stops the tracking before ending the session, then purges it', async () => {
        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        await pressConfirm(openConfirmation());

        expect(mockStop).toHaveBeenCalledTimes(1);
        expect(mockDeleteSharedSession).toHaveBeenCalledWith('session-001');
        const stopOrder = mockStop.mock.invocationCallOrder[0] ?? Infinity;
        const deleteOrder = mockDeleteSharedSession.mock.invocationCallOrder[0] ?? -Infinity;
        expect(stopOrder).toBeLessThan(deleteOrder);
        await waitFor(() => {
          expect(screen.getByText('Aucune session active')).toBeTruthy();
        });
        expect(useSharedSessionStore.getState().isShared).toBe(false);
        expect(useSessionStore.getState().session).toBeNull();
      });

      // [ADDED] "Brouillon vide sur la Carte"
      it('still shows "Aucune session active" once the Create tab recreates its empty draft', async () => {
        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        await pressConfirm(openConfirmation());
        await waitFor(() => {
          expect(useSessionStore.getState().session).toBeNull();
        });
        act(() => {
          useSessionStore.getState().createSession();
        });

        expect(screen.getByTestId('map-screen-empty')).toBeTruthy();
        expect(screen.queryByText('Calcul en attente')).toBeNull();
        expect(screen.queryByTestId('map-btn-end-session')).toBeNull();
      });

      it('shows a disabled, busy button with a spinner while the session is ending', async () => {
        let resolveDeletion: () => void = () => undefined;
        mockDeleteSharedSession.mockReturnValue(
          new Promise<void>((resolve) => {
            resolveDeletion = resolve;
          }),
        );
        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        await pressConfirm(openConfirmation());

        const button = screen.getByTestId('map-btn-end-session');
        expect(screen.getByTestId('map-end-session-loading')).toBeTruthy();
        expect(button.props.accessibilityState).toEqual(
          expect.objectContaining({ disabled: true, busy: true }),
        );
        expect(screen.queryByText('Terminer la session')).toBeNull();

        await act(async () => {
          resolveDeletion();
          await Promise.resolve();
        });
      });

      it('shows the translated error and keeps the session when the end fails', async () => {
        mockDeleteSharedSession.mockRejectedValue(new SessionShareError('net', 'network'));
        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        await pressConfirm(openConfirmation());

        await waitFor(() => {
          expect(screen.getByTestId('map-end-session-error')).toHaveTextContent(
            'Connexion perdue : la session n’a pas pu être terminée.',
          );
        });
        expect(useSessionStore.getState().session).toBe(computedSession);
        expect(useSharedSessionStore.getState().isShared).toBe(true);
        // The owner can try again: the button is back, enabled.
        const button = screen.getByTestId('map-btn-end-session');
        expect(button.props.accessibilityState).toEqual(
          expect.objectContaining({ disabled: false }),
        );
        expect(screen.queryByTestId('map-end-session-loading')).toBeNull();
      });

      it('hides the end failure with the button once the shared session is gone', async () => {
        mockDeleteSharedSession.mockRejectedValue(new SessionShareError('net', 'network'));
        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        await pressConfirm(openConfirmation());
        await waitFor(() => {
          expect(screen.getByTestId('map-end-session-error')).toBeTruthy();
        });

        // The session is then purged on expiry while the Map tab stays mounted: the owner path of
        // the sync clears the shared store.
        act(() => {
          useSharedSessionStore.getState().clearShared();
        });

        expect(screen.queryByTestId('map-btn-end-session')).toBeNull();
        expect(screen.queryByTestId('map-end-session-error')).toBeNull();

        // The owner presses "Share" again: the real share flow republishes the local session, whose
        // id is the shared id (ShareSessionUseCase), so it comes back under the same session-001.
        fireEvent.press(screen.getByTestId('map-btn-share-session'));
        await waitFor(() => {
          expect(screen.getByTestId('map-btn-end-session')).toBeTruthy();
        });

        expect(mockShareExecute).toHaveBeenCalledWith(
          expect.objectContaining({ session: expect.objectContaining({ id: 'session-001' }) }),
        );
        const shared = useSharedSessionStore.getState();
        expect(shared.isShared).toBe(true);
        expect(shared.isOwner).toBe(true);
        expect(shared.sessionId).toBe('session-001');
        // Same id as the failed end, yet the stale failure is gone.
        expect(screen.queryByTestId('map-end-session-error')).toBeNull();
      });

      it('falls back to the generic message for an untranslated error code', async () => {
        // `expired` has no share:end.errors.* entry: the screen falls back to the unknown message.
        mockDeleteSharedSession.mockRejectedValue(new SessionShareError('gone', 'expired'));
        render(<MapScreen />, { wrapper: createQueryClientWrapper() });

        await pressConfirm(openConfirmation());

        await waitFor(() => {
          expect(screen.getByTestId('map-end-session-error')).toHaveTextContent(
            'La session n’a pas pu être terminée. Réessaie.',
          );
        });
      });

      // Real RTDB order: latency compensation fires the local null event on the owner's own
      // listener before the server answers the removal.
      describe('null event first, then the deletion fails or hangs', () => {
        let capturedHandler: SharedSessionUpdateHandler | undefined;

        beforeEach(() => {
          capturedHandler = undefined;
          mockSubscribeToSharedSession.mockImplementation(
            (_sessionId: string, handler: SharedSessionUpdateHandler) => {
              capturedHandler = handler;
              return mockUnsubscribe;
            },
          );
        });

        it('fails after the null event: the button stays, the error shows and the button is enabled again', async () => {
          mockDeleteSharedSession.mockImplementation(async () => {
            capturedHandler?.(null);
            await Promise.resolve();
            throw new SessionShareError('net', 'network');
          });
          render(<MapScreen />, { wrapper: createQueryClientWrapper() });
          expect(capturedHandler).toBeDefined();

          await pressConfirm(openConfirmation());

          await waitFor(() => {
            expect(screen.getByTestId('map-end-session-error')).toHaveTextContent(
              'Connexion perdue : la session n’a pas pu être terminée.',
            );
          });
          const button = screen.getByTestId('map-btn-end-session');
          expect(button.props.accessibilityState).toEqual(
            expect.objectContaining({ disabled: false, busy: false }),
          );
          expect(screen.getByText('Terminer la session')).toBeTruthy();
          expect(screen.queryByTestId('map-end-session-loading')).toBeNull();
          // Nothing was purged by the null event, and the listener is still attached.
          expect(useSharedSessionStore.getState().isShared).toBe(true);
          expect(useSharedSessionStore.getState().isOwner).toBe(true);
          expect(useSessionStore.getState().session).toBe(computedSession);
          expect(mockUnsubscribe).not.toHaveBeenCalled();
        });

        it('hangs after the null event: the button stays, busy, disabled, with the spinner', async () => {
          mockDeleteSharedSession.mockImplementation(() => {
            capturedHandler?.(null);
            return new Promise<void>(() => undefined);
          });
          render(<MapScreen />, { wrapper: createQueryClientWrapper() });

          await pressConfirm(openConfirmation());

          const button = screen.getByTestId('map-btn-end-session');
          expect(screen.getByTestId('map-end-session-loading')).toBeTruthy();
          expect(button.props.accessibilityState).toEqual(
            expect.objectContaining({ disabled: true, busy: true }),
          );
          expect(screen.queryByTestId('map-end-session-error')).toBeNull();
          expect(useSharedSessionStore.getState().isShared).toBe(true);
          expect(useSessionStore.getState().session).toBe(computedSession);
          expect(mockUnsubscribe).not.toHaveBeenCalled();
        });
      });
    });
  });

  describe('Real-time tracking errors', () => {
    let announceSpy: jest.SpyInstance;

    beforeEach(() => {
      useSessionStore.setState({ session: computedSession });
      announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation();
    });

    it('shows no error message while the status is not "error"', () => {
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.queryByTestId('map-realtime-error')).toBeNull();
      expect(announceSpy).not.toHaveBeenCalled();
    });

    it('shows the localized error under the summary, as a polite alert', () => {
      useRealtimeStore.setState({ status: 'error', errorCode: 'network' });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      const message = screen.getByTestId('map-realtime-error');
      expect(message).toHaveTextContent('Connexion perdue. Vérifie ta connexion internet.');
      expect(message.props.accessibilityRole).toBe('alert');
      expect(message.props.accessibilityLiveRegion).toBe('polite');
    });

    it.each([
      ['an unknown code', 'not_a_real_code'],
      ['no code', null],
    ])('falls back to the generic message for %s', (_label, errorCode) => {
      useRealtimeStore.setState({ status: 'error', errorCode });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByTestId('map-realtime-error')).toHaveTextContent(
        'Une erreur inattendue est survenue.',
      );
    });

    it('hides the message as soon as the status leaves "error"', () => {
      useRealtimeStore.setState({ status: 'error', errorCode: 'network' });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });
      expect(screen.getByTestId('map-realtime-error')).toBeTruthy();

      act(() => {
        useRealtimeStore.getState().startTracking('session-001');
      });

      expect(screen.queryByTestId('map-realtime-error')).toBeNull();
    });

    it('announces each new message once to VoiceOver on iOS', () => {
      useRealtimeStore.setState({ status: 'error', errorCode: 'network' });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });
      act(() => {
        useRealtimeStore.setState({ participants: {} });
      });

      expect(announceSpy).toHaveBeenCalledTimes(1);
      expect(announceSpy).toHaveBeenLastCalledWith(
        'Connexion perdue. Vérifie ta connexion internet.',
      );

      act(() => {
        useRealtimeStore.getState().setStatus('error', 'closed');
      });

      expect(announceSpy).toHaveBeenCalledTimes(2);
      expect(announceSpy).toHaveBeenLastCalledWith('Cette session est terminée.');
    });

    it('leaves the announcement to the live region on Android', () => {
      const restorePlatform = jest.replaceProperty(Platform, 'OS', 'android');
      useRealtimeStore.setState({ status: 'error', errorCode: 'network' });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByTestId('map-realtime-error')).toBeTruthy();
      expect(announceSpy).not.toHaveBeenCalled();
      restorePlatform.restore();
    });

    it('tells a guest that the shared session has ended when sharing is accepted', () => {
      mockStart.mockImplementationOnce(() => {
        useRealtimeStore.getState().stopTracking();
        useRealtimeStore.getState().setStatus('error', 'closed');
      });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });
      fireEvent.press(screen.getByTestId('map-btn-share'));
      fireEvent.press(screen.getByTestId('map-consent-modal-accept'));

      expect(screen.getByTestId('map-realtime-error')).toHaveTextContent(
        'Cette session est terminée.',
      );
    });

    it('keeps a tracking error on screen when a snapshot of the others sets "connected"', () => {
      useRealtimeStore.setState({ sessionId: 'session-001', hasSharingConsent: true });
      useRealtimeStore.getState().setTrackingError('network');

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });
      act(() => {
        useRealtimeStore.getState().setStatus('connected');
      });

      expect(screen.getByTestId('map-realtime-error')).toHaveTextContent(
        'Connexion perdue. Vérifie ta connexion internet.',
      );
      expect(screen.getByText('Arrêter le partage')).toBeTruthy();
    });

    it('shows the tracking error before the connection error', () => {
      useRealtimeStore.setState({
        status: 'error',
        errorCode: 'closed',
        trackingErrorCode: 'network',
      });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByTestId('map-realtime-error')).toHaveTextContent(
        'Connexion perdue. Vérifie ta connexion internet.',
      );
    });

    it('hides the tracking error once it is cleared', () => {
      useRealtimeStore.setState({ status: 'connected', trackingErrorCode: 'network' });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });
      expect(screen.getByTestId('map-realtime-error')).toBeTruthy();

      act(() => {
        useRealtimeStore.getState().setTrackingError(null);
      });

      expect(screen.queryByTestId('map-realtime-error')).toBeNull();
    });
  });

  // ─── Failed subscriptions + "Retry" ───────────────────────
  // [ADDED] "Abonnement dont la connexion anonyme échoue"
  describe('failed subscriptions', () => {
    let announceSpy: jest.SpyInstance;
    let capturedErrorHandler: SharedSessionErrorHandler | undefined;

    /**
     * Fails the current shared session subscription.
     *
     * @param code - Sharing error code passed to onError
     */
    const failSync = (code: SessionShareErrorCode = 'permission_denied'): void => {
      act(() => {
        capturedErrorHandler?.(new SessionShareError('Listener cancelled', code));
      });
    };

    beforeEach(() => {
      capturedErrorHandler = undefined;
      mockSubscribeToSharedSession.mockImplementation(
        (
          _sessionId: string,
          _handler: SharedSessionUpdateHandler,
          errorHandler?: SharedSessionErrorHandler,
        ) => {
          capturedErrorHandler = errorHandler;
          return mockUnsubscribe;
        },
      );
      useSessionStore.setState({ session: computedSession });
      useSharedSessionStore.setState({ isShared: true, sessionId: 'session-001' });
      announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation();
    });

    it('shows neither the message nor the button while both subscriptions work', () => {
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.queryByTestId('map-sync-error')).toBeNull();
      expect(screen.queryByTestId('map-btn-retry-subscription')).toBeNull();
    });

    it('shows the sync message with its cause, as a polite alert', () => {
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      failSync();

      const message = screen.getByTestId('map-sync-error');
      expect(message).toHaveTextContent(
        "La session n'est plus synchronisée. Tu n'as pas accès à cette session.",
      );
      expect(message.props.accessibilityRole).toBe('alert');
      expect(message.props.accessibilityLiveRegion).toBe('polite');
    });

    it('shows the cause of a refused anonymous sign-in', () => {
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      failSync('auth_unavailable');

      expect(screen.getByTestId('map-sync-error')).toHaveTextContent(
        "La session n'est plus synchronisée. Connexion au service de partage impossible.",
      );
    });

    it('falls back to the unknown cause for an untranslated code', () => {
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      failSync('expired');

      expect(screen.getByTestId('map-sync-error')).toHaveTextContent(
        "La session n'est plus synchronisée. Une erreur inattendue est survenue.",
      );
    });

    it('keeps the session shown in its last state', () => {
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      failSync();

      expect(screen.getByTestId('map-session')).toBeTruthy();
      expect(screen.getByTestId('map-footer')).toBeTruthy();
      expect(screen.getByText('Point de rencontre suggéré')).toBeTruthy();
      expect(useSharedSessionStore.getState().isShared).toBe(true);
      expect(useSessionStore.getState().session).toBe(computedSession);
      expect(mockStop).not.toHaveBeenCalled();
      expect(alertSpy).not.toHaveBeenCalled();
    });

    it('announces the sync message to VoiceOver on iOS', () => {
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      failSync();

      expect(announceSpy).toHaveBeenCalledWith(
        "La session n'est plus synchronisée. Tu n'as pas accès à cette session.",
      );
    });

    it('leaves the sync announcement to the live region on Android', () => {
      const restorePlatform = jest.replaceProperty(Platform, 'OS', 'android');
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      failSync();

      expect(screen.getByTestId('map-sync-error')).toBeTruthy();
      expect(announceSpy).not.toHaveBeenCalled();
      restorePlatform.restore();
    });

    it('shows a "Retry" button with the button role when the sync fails', () => {
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      failSync();

      const button = screen.getByTestId('map-btn-retry-subscription');
      expect(button.props.accessibilityRole).toBe('button');
      expect(button.props.accessibilityLabel).toBe('Réessayer');
      expect(screen.getByText('Réessayer')).toBeTruthy();
    });

    it('"Retry" re-subscribes the shared session only, then hides the message and the button', () => {
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });
      failSync();
      expect(mockSubscribeToSharedSession).toHaveBeenCalledTimes(1);

      fireEvent.press(screen.getByTestId('map-btn-retry-subscription'));

      expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
      expect(mockSubscribeToSharedSession).toHaveBeenCalledTimes(2);
      expect(mockRetrySubscription).not.toHaveBeenCalled();
      expect(screen.queryByTestId('map-sync-error')).toBeNull();
      expect(screen.queryByTestId('map-btn-retry-subscription')).toBeNull();
    });

    it('shows the button when the subscription to the others fails, and "Retry" retries it only', () => {
      useRealtimeStore.setState({
        sessionId: 'session-001',
        trackingErrorCode: 'permission_denied',
      });
      mockIsSubscriptionFailed = true;
      mockIsSubscriptionErrorShown = true;
      mockRetrySubscription.mockImplementationOnce(() => {
        mockIsSubscriptionFailed = false;
        mockIsSubscriptionErrorShown = false;
        useRealtimeStore.getState().setTrackingError(null);
      });

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      expect(screen.getByTestId('map-realtime-error')).toHaveTextContent(
        'Accès au suivi en direct refusé.',
      );
      expect(screen.queryByTestId('map-sync-error')).toBeNull();
      const button = screen.getByTestId('map-btn-retry-subscription');
      expect(button.props.accessibilityRole).toBe('button');

      fireEvent.press(button);

      expect(mockRetrySubscription).toHaveBeenCalledTimes(1);
      expect(mockSubscribeToSharedSession).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('map-realtime-error')).toBeNull();
      expect(screen.queryByTestId('map-btn-retry-subscription')).toBeNull();
    });

    it('shows a single button when both fail, and "Retry" retries both', () => {
      useRealtimeStore.setState({
        sessionId: 'session-001',
        trackingErrorCode: 'permission_denied',
      });
      mockIsSubscriptionFailed = true;
      mockIsSubscriptionErrorShown = true;
      mockRetrySubscription.mockImplementationOnce(() => {
        mockIsSubscriptionFailed = false;
        mockIsSubscriptionErrorShown = false;
        useRealtimeStore.getState().setTrackingError(null);
      });
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });
      failSync();

      expect(screen.getAllByTestId('map-btn-retry-subscription')).toHaveLength(1);
      expect(screen.getByTestId('map-sync-error')).toBeTruthy();
      expect(screen.getByTestId('map-realtime-error')).toBeTruthy();

      fireEvent.press(screen.getByTestId('map-btn-retry-subscription'));

      expect(mockSubscribeToSharedSession).toHaveBeenCalledTimes(2);
      expect(mockRetrySubscription).toHaveBeenCalledTimes(1);
      expect(screen.queryByTestId('map-sync-error')).toBeNull();
      expect(screen.queryByTestId('map-realtime-error')).toBeNull();
      expect(screen.queryByTestId('map-btn-retry-subscription')).toBeNull();
    });

    it('hides the button when the failed subscription is hidden behind a GPS error', () => {
      useRealtimeStore.setState({
        sessionId: 'session-001',
        trackingErrorCode: 'unavailable',
      });
      mockIsSubscriptionFailed = true;
      mockIsSubscriptionErrorShown = false;

      render(<MapScreen />, { wrapper: createQueryClientWrapper() });

      // The GPS cause is on screen, and "Retry" would not answer it.
      expect(screen.getByTestId('map-realtime-error')).toBeTruthy();
      expect(screen.queryByTestId('map-sync-error')).toBeNull();
      expect(screen.queryByTestId('map-btn-retry-subscription')).toBeNull();
    });

    it('shows the button for the sync failure only when the other failure is hidden behind a GPS error', () => {
      useRealtimeStore.setState({
        sessionId: 'session-001',
        trackingErrorCode: 'unavailable',
      });
      mockIsSubscriptionFailed = true;
      mockIsSubscriptionErrorShown = false;
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });
      failSync();

      expect(screen.getByTestId('map-sync-error')).toBeTruthy();
      expect(screen.getAllByTestId('map-btn-retry-subscription')).toHaveLength(1);

      fireEvent.press(screen.getByTestId('map-btn-retry-subscription'));

      expect(mockSubscribeToSharedSession).toHaveBeenCalledTimes(2);
      expect(mockRetrySubscription).not.toHaveBeenCalled();
      expect(screen.queryByTestId('map-sync-error')).toBeNull();
      // The GPS cause stays on screen, without a button.
      expect(screen.getByTestId('map-realtime-error')).toBeTruthy();
      expect(screen.queryByTestId('map-btn-retry-subscription')).toBeNull();
    });

    it('hides the sync message once shared mode is left', () => {
      render(<MapScreen />, { wrapper: createQueryClientWrapper() });
      failSync();

      act(() => {
        useSharedSessionStore.setState({ isShared: false, sessionId: null });
      });

      expect(screen.queryByTestId('map-sync-error')).toBeNull();
      expect(screen.queryByTestId('map-btn-retry-subscription')).toBeNull();
    });
  });
});
