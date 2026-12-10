/**
 * @file EmptyState.test.tsx
 * @description Unit tests for the EmptyState molecule.
 *
 * @module components/molecules/EmptyState/EmptyState.test
 */

// [ADDED] EmptyState unit tests

import { fireEvent, render } from '@testing-library/react-native';
import { MapPin } from 'lucide-react-native';
import React from 'react';
import EmptyState from '@components/molecules/EmptyState';

// ─── Tests ──────────────────────────────────────────────────

describe('EmptyState', () => {
  it('renders without crashing (smoke test)', () => {
    const { getByTestId } = render(<EmptyState title="No data" testID="empty" />);

    expect(getByTestId('empty')).toBeTruthy();
  });

  it('renders the title', () => {
    const { getByText } = render(<EmptyState title="Aucun résultat" />);

    expect(getByText('Aucun résultat')).toBeTruthy();
  });

  it('renders the description when provided', () => {
    const { getByText } = render(
      <EmptyState title="Aucun résultat" description="Essaie autre chose" />,
    );

    expect(getByText('Essaie autre chose')).toBeTruthy();
  });

  it('does not render description when not provided', () => {
    const { queryByText } = render(<EmptyState title="Aucun résultat" />);

    expect(queryByText('Essaie autre chose')).toBeNull();
  });

  it('renders icon when provided', () => {
    const { getByTestId } = render(<EmptyState icon={MapPin} title="Aucun point" testID="empty" />);

    expect(getByTestId('empty-icon')).toBeTruthy();
  });

  it('does not render icon when not provided', () => {
    const { queryByTestId } = render(<EmptyState title="Aucun point" testID="empty" />);

    expect(queryByTestId('empty-icon')).toBeNull();
  });

  it('concatenates title and description in accessibilityLabel', () => {
    const { getByTestId } = render(
      <EmptyState title="Aucun résultat" description="Essaie autre chose" testID="empty" />,
    );

    expect(getByTestId('empty').props.accessibilityLabel).toBe(
      'Aucun résultat, Essaie autre chose',
    );
  });

  it('uses title only as accessibilityLabel when no description', () => {
    const { getByTestId } = render(<EmptyState title="Aucun résultat" testID="empty" />);

    expect(getByTestId('empty').props.accessibilityLabel).toBe('Aucun résultat');
  });

  it('sets accessibilityHint on the root view when provided', () => {
    const { getByTestId } = render(
      <EmptyState
        title="Aucun résultat"
        accessibilityHint="Ajoute un point pour commencer"
        testID="empty"
      />,
    );

    expect(getByTestId('empty').props.accessibilityHint).toBe('Ajoute un point pour commencer');
  });

  it('sets no accessibilityHint when none is provided', () => {
    const { getByTestId } = render(<EmptyState title="Aucun résultat" testID="empty" />);

    expect(getByTestId('empty').props.accessibilityHint).toBeUndefined();
  });

  describe('action', () => {
    it('renders no button without an action (unchanged usage)', () => {
      const { queryByRole, queryByTestId } = render(
        <EmptyState title="Aucun résultat" testID="empty" />,
      );

      expect(queryByRole('button')).toBeNull();
      expect(queryByTestId('empty-action')).toBeNull();
    });

    it('renders a button reachable by its role and label, with its hint', () => {
      const { getByRole } = render(
        <EmptyState
          title="Recherche impossible"
          action={{ label: 'Réessayer', onPress: jest.fn(), accessibilityHint: 'Relance' }}
          testID="empty"
        />,
      );

      const button = getByRole('button', { name: 'Réessayer' });
      expect(button.props.accessibilityHint).toBe('Relance');
      expect(button.props.accessibilityState).toEqual({ disabled: false, busy: false });
    });

    it('keeps the container out of a single accessible group, so the button stays reachable', () => {
      const { getByTestId } = render(
        <EmptyState
          title="Recherche impossible"
          action={{ label: 'Réessayer', onPress: jest.fn() }}
          testID="empty"
        />,
      );

      expect(getByTestId('empty').props.accessible).not.toBe(true);
    });

    it('calls onPress when the button is pressed', () => {
      const onPress = jest.fn();
      const { getByRole } = render(
        <EmptyState title="Recherche impossible" action={{ label: 'Réessayer', onPress }} />,
      );

      fireEvent.press(getByRole('button', { name: 'Réessayer' }));

      expect(onPress).toHaveBeenCalledTimes(1);
    });

    it('disables the button and shows a spinner while the action is loading', () => {
      const onPress = jest.fn();
      const { getByRole, getByTestId } = render(
        <EmptyState
          title="Recherche impossible"
          description="Pas de connexion."
          action={{ label: 'Réessayer', onPress, isLoading: true }}
          testID="empty"
        />,
      );

      const button = getByRole('button', { name: 'Réessayer' });
      expect(button.props.accessibilityState).toEqual({ disabled: true, busy: true });
      expect(getByTestId('empty-action-loading')).toBeTruthy();

      fireEvent.press(button);
      expect(onPress).not.toHaveBeenCalled();
    });

    it('shows no spinner when the action is idle', () => {
      const { queryByTestId } = render(
        <EmptyState
          title="Recherche impossible"
          action={{ label: 'Réessayer', onPress: jest.fn() }}
          testID="empty"
        />,
      );

      expect(queryByTestId('empty-action-loading')).toBeNull();
    });
  });
});
