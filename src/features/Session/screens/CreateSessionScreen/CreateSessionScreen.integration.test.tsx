/**
 * @file CreateSessionScreen.test.tsx
 * @description Lightweight integration tests for CreateSessionScreen (F1).
 *
 *              Verifies initial render, participant addition,
 *              Continue button activation, and the screen-reader announcement of the GPS
 *              error, the offline GPS notice and the midpoint error.
 *
 * @module features/Session/screens/CreateSessionScreen/CreateSessionScreen.integration.test
 */

// [ADDED] CreateSessionScreen integration tests

import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import type { Location } from '@entities/Location';
import CreateSessionScreen from '@features/Session/screens/CreateSessionScreen/CreateSessionScreen';
import { GeolocationError } from '@services/domain/geolocation/IGeolocationService';
import { useSessionStore } from '@state/useSessionStore';
import { createTestQueryClient } from '@test-utils/queryClientWrapper';

// ─── Mock i18n ──────────────────────────────────────────────
jest.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      const translations: Record<string, string> = {
        title: 'Créer une session',
        subtitle: 'Ajoute 2 à 5 points de départ',
        'counter.current_one': `${String(opts?.count ?? 0)} / 5 point`,
        'counter.current_other': `${String(opts?.count ?? 0)} / 5 points`,
        'counter.remaining_one': `Encore ${String(opts?.count ?? 0)} point minimum`,
        'counter.remaining_other': `Encore ${String(opts?.count ?? 0)} points minimum`,
        'counter.complete': 'Tu peux continuer',
        'autocomplete.addressLabel': 'Adresse',
        'autocomplete.addressPlaceholder': 'Tape une adresse...',
        'autocomplete.addressHint': 'Cherche une rue, un lieu ou une ville',
        'autocomplete.nameLabel': 'Nom du participant (optionnel)',
        'autocomplete.namePlaceholder': 'Ex: Cédric, Sophie...',
        'autocomplete.nameHint': 'Pour identifier ce point dans la liste',
        'autocomplete.useGps': 'Utiliser ma position',
        'autocomplete.useGpsHint': 'Détecte automatiquement ton emplacement actuel',
        'autocomplete.noResults': 'Aucun résultat',
        'autocomplete.noResultsHint': 'Essaie une autre formulation',
        'autocomplete.minLength': 'Tape au moins 3 caractères',
        'autocomplete.loading': 'Recherche...',
        'list.empty.title': 'Aucun point ajouté',
        'list.empty.description': 'Ajoute un point en tapant une adresse ou avec ta position GPS',
        'list.removeParticipant': `Supprimer ${String(opts?.name ?? '')}`,
        'list.removeParticipantHint': 'Retire ce point de départ de la session',
        'list.participantHint': 'Indique le point de départ de ce participant',
        'actions.continue': 'Continuer',
        'actions.continueDisabled': 'Ajoute au moins 2 points pour continuer',
        'errors.gps_permission_denied':
          'Permission de localisation refusée. Active-la dans les réglages.',
        'notices.gps_address_unresolved':
          'Point ajouté. Adresse non résolue (hors ligne), coordonnées GPS utilisées.',
        'midpointErrors.no_session': 'Aucune session active.',
        'midpointErrors.too_few_participants': 'Il faut au moins 2 points.',
        'midpointErrors.too_many_participants': 'Maximum 5 points.',
        'midpointErrors.unknown': `Erreur inattendue : ${String(opts?.message ?? '')}`,
      };
      // i18next pluralization: try key_other, then key_one, then key
      const count = opts?.count as number | undefined;
      if (count != null) {
        const pluralKey = count === 1 ? `${key}_one` : `${key}_other`;
        if (translations[pluralKey] != null) return translations[pluralKey];
      }
      return translations[key] ?? key;
    },
    i18n: { language: 'fr' },
  }),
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

// ─── Mock navigation ────────────────────────────────────────
const mockNavigate = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate }),
}));

// ─── Mock useGeocodeQuery ───────────────────────────────────
jest.mock('@features/Session/hooks/useGeocodeQuery', () => ({
  useGeocodeQuery: () => ({
    data: undefined,
    isLoading: false,
    error: null,
  }),
}));

// ─── Mock DI container ──────────────────────────────────────
const fakeLocation: Location = {
  id: 'loc-gps-001',
  coordinates: { latitude: 48.8566, longitude: 2.3522 },
  formattedAddress: '1 Rue de Rivoli, Paris, France',
};

// [FIXED P1] The use case now returns { location, addressResolved }
const mockGetCurrentLocationExecute = jest
  .fn()
  .mockResolvedValue({ location: fakeLocation, addressResolved: true });

// [MODIFIED] Midpoint use case mock added for F2
const mockCalculateMidpointExecute = jest.fn();

jest.mock('@services/serviceContainer', () => ({
  getContainer: jest.fn(() => ({
    getCurrentLocationUseCase: { execute: mockGetCurrentLocationExecute },
    searchAddressUseCase: { execute: jest.fn().mockResolvedValue([]) },
    calculateMidpointUseCase: { execute: mockCalculateMidpointExecute }, // [ADDED]
  })),
}));

// ─── Mock uuid ──────────────────────────────────────────────
let mockUuidCounter = 0;

jest.mock('uuid', () => ({
  v4: () => {
    mockUuidCounter++;
    return `int-test-uuid-${String(mockUuidCounter).padStart(4, '0')}`;
  },
}));

// ─── Helpers ────────────────────────────────────────────────

const renderScreen = () =>
  render(
    <QueryClientProvider client={createTestQueryClient()}>
      <CreateSessionScreen />
    </QueryClientProvider>,
  );

// ─── Tests ──────────────────────────────────────────────────

describe('CreateSessionScreen integration', () => {
  beforeEach(() => {
    mockUuidCounter = 0;
    jest.clearAllMocks();
    useSessionStore.setState({ session: null });
  });

  it('renders initial state with EmptyState and disabled Continue', () => {
    renderScreen();

    expect(screen.getByText('Créer une session')).toBeTruthy();
    expect(screen.getByText('Aucun point ajouté')).toBeTruthy();
    expect(screen.getByTestId('create-continue-button').props.accessibilityState).toEqual({
      disabled: true,
    });
  });

  it('shows disabled hint text when less than 2 participants', () => {
    renderScreen();

    expect(screen.getByText('Ajoute au moins 2 points pour continuer')).toBeTruthy();
  });

  it('adds a participant via GPS and shows ParticipantCard', async () => {
    renderScreen();

    await act(async () => {
      fireEvent.press(screen.getByTestId('create-autocomplete-gps-button'));
    });

    await waitFor(() => {
      expect(screen.getByText('1 Rue de Rivoli, Paris, France')).toBeTruthy();
    });

    expect(screen.getByText('Participant 1')).toBeTruthy();
    expect(screen.queryByText('Aucun point ajouté')).toBeNull();
  });

  it('passes the translated card hint and remove label + hint to ParticipantCard', async () => {
    renderScreen();

    await act(async () => {
      fireEvent.press(screen.getByTestId('create-autocomplete-gps-button'));
    });

    await waitFor(() => {
      expect(screen.getByText('Participant 1')).toBeTruthy();
    });

    expect(
      screen.getByLabelText('Participant 1, 1 Rue de Rivoli, Paris, France').props
        .accessibilityHint,
    ).toBe('Indique le point de départ de ce participant');

    const removeButton = screen.getByLabelText('Supprimer Participant 1');
    expect(removeButton.props.accessibilityHint).toBe('Retire ce point de départ de la session');
  });

  it('enables Continue button after 2 participants added', async () => {
    mockGetCurrentLocationExecute
      .mockResolvedValueOnce({ location: fakeLocation, addressResolved: true })
      .mockResolvedValueOnce({
        location: {
          ...fakeLocation,
          id: 'loc-gps-002',
          formattedAddress: 'Place Bellecour, Lyon, France',
        },
        addressResolved: true,
      });

    renderScreen();

    // Add the 1st participant
    await act(async () => {
      fireEvent.press(screen.getByTestId('create-autocomplete-gps-button'));
    });

    await waitFor(() => {
      expect(screen.getByText('Participant 1')).toBeTruthy();
    });

    // Add the 2nd participant
    await act(async () => {
      fireEvent.press(screen.getByTestId('create-autocomplete-gps-button'));
    });

    await waitFor(() => {
      expect(screen.getByText('Participant 2')).toBeTruthy();
    });

    // Continue must be enabled
    expect(screen.getByTestId('create-continue-button').props.accessibilityState).toEqual({
      disabled: false,
    });

    // The "Tu peux continuer" hint must appear
    expect(screen.getByText('Tu peux continuer')).toBeTruthy();
  });

  it('updates counter in real time', async () => {
    renderScreen();

    // 0 participants
    expect(screen.getByText('0 / 5 points')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByTestId('create-autocomplete-gps-button'));
    });

    await waitFor(() => {
      expect(screen.getByText('1 / 5 point')).toBeTruthy();
    });
  });

  // [ADDED] "Notice GPS de `CreateSessionScreen` non annoncée (A11Y)": VoiceOver ignores
  // `accessibilityLiveRegion`, so each message is announced on iOS (the default `Platform.OS` of
  // the Jest preset); Android relies on the live region alone.
  describe('screen-reader announcements', () => {
    const PERMISSION_DENIED_TEXT =
      'Permission de localisation refusée. Active-la dans les réglages.';

    const spyOnAnnounce = () =>
      jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation();

    const pressGps = async () => {
      await act(async () => {
        fireEvent.press(screen.getByTestId('create-autocomplete-gps-button'));
      });
    };

    const rejectGpsOnce = () => {
      mockGetCurrentLocationExecute.mockRejectedValueOnce(
        new GeolocationError('denied', 'permission_denied'),
      );
    };

    /** Adds two participants by GPS, so that "Continue" is enabled. */
    const addTwoParticipants = async () => {
      await pressGps();
      await waitFor(() => {
        expect(screen.getByText('Participant 1')).toBeTruthy();
      });
      await pressGps();
      await waitFor(() => {
        expect(screen.getByText('Participant 2')).toBeTruthy();
      });
    };

    const failMidpointOnce = () => {
      mockCalculateMidpointExecute.mockImplementationOnce(() => {
        throw new Error('boom');
      });
    };

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('announces the offline GPS notice with the text it displays', async () => {
      const announceSpy = spyOnAnnounce();
      mockGetCurrentLocationExecute.mockResolvedValueOnce({
        location: fakeLocation,
        addressResolved: false,
      });
      renderScreen();

      await pressGps();

      const notice = await screen.findByTestId('create-gps-notice');
      expect(announceSpy).toHaveBeenCalledTimes(1);
      const announced = announceSpy.mock.calls[0]?.[0] ?? '';
      expect(announced).not.toBe('');
      expect(notice).toHaveTextContent(announced);
      expect(screen.getByText(announced).props.accessibilityLiveRegion).toBe('polite');
    });

    it('announces nothing when the address is resolved', async () => {
      const announceSpy = spyOnAnnounce();
      renderScreen();

      await pressGps();

      await waitFor(() => {
        expect(screen.getByText('Participant 1')).toBeTruthy();
      });
      expect(screen.queryByTestId('create-gps-notice')).toBeNull();
      expect(announceSpy).not.toHaveBeenCalled();
    });

    it('announces the GPS error, and again when the same error comes back', async () => {
      const announceSpy = spyOnAnnounce();
      rejectGpsOnce();
      rejectGpsOnce();
      renderScreen();

      await pressGps();

      expect(await screen.findByTestId('create-gps-error')).toHaveTextContent(
        PERMISSION_DENIED_TEXT,
      );
      expect(announceSpy).toHaveBeenCalledTimes(1);
      expect(announceSpy).toHaveBeenLastCalledWith(PERMISSION_DENIED_TEXT);
      expect(screen.getByText(PERMISSION_DENIED_TEXT).props.accessibilityLiveRegion).toBe('polite');

      await pressGps();

      await waitFor(() => {
        expect(announceSpy).toHaveBeenCalledTimes(2);
      });
      expect(announceSpy).toHaveBeenLastCalledWith(PERMISSION_DENIED_TEXT);
    });

    it('announces the midpoint error, and again on a second failed "Continue"', async () => {
      const announceSpy = spyOnAnnounce();
      renderScreen();
      await addTwoParticipants();
      failMidpointOnce();
      failMidpointOnce();

      act(() => {
        fireEvent.press(screen.getByTestId('create-continue-button'));
      });

      const errorText = 'Erreur inattendue : boom';
      expect(screen.getByTestId('midpoint-error')).toHaveTextContent(errorText);
      expect(announceSpy).toHaveBeenCalledTimes(1);
      expect(announceSpy).toHaveBeenLastCalledWith(errorText);
      expect(screen.getByText(errorText).props.accessibilityLiveRegion).toBe('polite');
      expect(mockNavigate).not.toHaveBeenCalled();

      act(() => {
        fireEvent.press(screen.getByTestId('create-continue-button'));
      });

      expect(announceSpy).toHaveBeenCalledTimes(2);
      expect(announceSpy).toHaveBeenLastCalledWith(errorText);
    });

    it('leaves the three messages to the live region on Android', async () => {
      const restorePlatform = jest.replaceProperty(Platform, 'OS', 'android');
      const announceSpy = spyOnAnnounce();
      mockGetCurrentLocationExecute
        .mockResolvedValueOnce({ location: fakeLocation, addressResolved: false })
        .mockResolvedValueOnce({ location: fakeLocation, addressResolved: true });
      renderScreen();

      await addTwoParticipants();
      rejectGpsOnce();
      await pressGps();
      failMidpointOnce();
      act(() => {
        fireEvent.press(screen.getByTestId('create-continue-button'));
      });

      expect(await screen.findByTestId('create-gps-error')).toBeTruthy();
      expect(screen.getByTestId('midpoint-error')).toBeTruthy();
      expect(announceSpy).not.toHaveBeenCalled();
      restorePlatform.restore();
    });
  });
});
