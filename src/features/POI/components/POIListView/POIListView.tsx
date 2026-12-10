/**
 * @file POIListView.tsx
 * @description POIListView molecule — FlatList of POICard with loading,
 *              error and empty state handling.
 *
 * @example
 * ```tsx
 * <POIListView
 *   pois={pois}
 *   midpoint={midpoint}
 *   onPressPOI={(poi) => setSelectedPOI(poi)}
 *   isLoading={isLoading}
 *   error={error}
 *   onRetry={refetch}
 *   isRetrying={isFetching}
 * />
 * ```
 *
 * @module features/POI/components/POIListView/POIListView
 */

// [ADDED] POIListView molecule — POI list sorted by distance

import { useTheme, type Theme } from '@theme';
import { AlertCircle, SearchX } from 'lucide-react-native';
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, StyleSheet, View } from 'react-native';
import Text from '@components/atoms/Text';
import EmptyState from '@components/molecules/EmptyState';
import type { Coordinates } from '@entities/Location';
import type { PointOfInterest } from '@entities/PointOfInterest';
import POICard from '@features/POI/components/POICard';
import { isRetryablePOIError, poiErrorKey } from '@features/POI/utils/poiErrorKey';
import { distanceBetween } from '@services/utils/geo';

/**
 * POIListView component props.
 *
 * @param pois — POI list
 * @param midpoint — Midpoint coordinates (used for distance computation)
 * @param onPressPOI — POI tap callback
 * @param isLoading — Loading state
 * @param error — Optional error
 * @param onRetry — Relaunches the search from the error state ("Retry" button)
 * @param isRetrying — A relaunch is running: the "Retry" button is disabled and shows a spinner
 * @param testID — Test identifier
 */
export interface POIListViewProps {
  /** POI list */
  readonly pois: readonly PointOfInterest[];
  /** Midpoint coordinates */
  readonly midpoint: Coordinates;
  /** POI tap callback */
  readonly onPressPOI: (poi: PointOfInterest) => void;
  /** Loading state */
  readonly isLoading?: boolean;
  /** Optional error */
  readonly error?: Error | null | undefined;
  /** Relaunches the search; without it, the error state has no "Retry" button */
  readonly onRetry?: () => void;
  /** A relaunch is running (React Query keeps the error status meanwhile) */
  readonly isRetrying?: boolean;
  /** Test identifier */
  readonly testID?: string;
}

/**
 * POI enriched with its distance to the midpoint (for sorting).
 */
interface POIWithDistance {
  readonly poi: PointOfInterest;
  readonly distance: number;
}

/**
 * Mivro Design System POIListView molecule.
 *
 * Shows POIs sorted by ascending distance, handling the
 * 3 mandatory states: loading, error, empty (ERR-003).
 *
 * @param props — {@link POIListViewProps}
 * @returns POIListView component
 */
const POIListView: React.FC<POIListViewProps> = ({
  pois,
  midpoint,
  onPressPOI,
  isLoading = false,
  error = null,
  onRetry,
  isRetrying = false,
  testID,
}) => {
  const { t } = useTranslation('poi');
  const theme = useTheme();
  const styles = buildStyles(theme);

  // Sort by ascending distance, memoized
  const sortedPois = useMemo<readonly POIWithDistance[]>(() => {
    const withDistance = pois.map((poi) => ({
      poi,
      distance: distanceBetween(midpoint, poi.coordinates),
    }));
    return withDistance.sort((a, b) => a.distance - b.distance);
  }, [pois, midpoint]);

  // ─── Loading state ─────────────────────────────────────────
  if (isLoading) {
    return (
      <View style={styles.centerContainer} testID={testID ? `${testID}-loading` : undefined}>
        <ActivityIndicator size="large" color={theme.color.text.brand} />
        <Text variant="body" color="secondary" align="center">
          {t('list.loading')}
        </Text>
      </View>
    );
  }

  // ─── Error state ───────────────────────────────────────────
  // [FIXED] "Pas de bouton Réessayer sur l'erreur POI": the only way out was to change a filter
  // or leave the screen. The message stays shown during the relaunch (isRetrying).
  if (error != null) {
    return (
      <View style={styles.centerContainer} {...(testID != null && { testID: `${testID}-error` })}>
        <EmptyState
          icon={AlertCircle}
          title={t('errors.title')}
          description={t(poiErrorKey(error))}
          {...(onRetry != null &&
            isRetryablePOIError(error) && {
              action: {
                label: t('errors.retry'),
                onPress: onRetry,
                accessibilityHint: t('errors.retryHint'),
                isLoading: isRetrying,
              },
            })}
          {...(testID != null && { testID: `${testID}-error-state` })}
        />
      </View>
    );
  }

  // ─── Empty state ───────────────────────────────────────────
  if (sortedPois.length === 0) {
    return (
      <View style={styles.centerContainer} {...(testID != null && { testID: `${testID}-empty` })}>
        <EmptyState
          icon={SearchX}
          title={t('list.empty.title')}
          description={t('list.empty.description')}
          {...(testID != null && { testID: `${testID}-empty-state` })}
        />
      </View>
    );
  }

  // ─── Normal state — FlatList of POICard ────────────────────
  return (
    <FlatList<POIWithDistance>
      data={sortedPois}
      keyExtractor={(item) => item.poi.externalId}
      contentContainerStyle={styles.listContent}
      renderItem={({ item }) => (
        <POICard
          poi={item.poi}
          distanceMeters={item.distance}
          onPress={() => onPressPOI(item.poi)}
          {...(testID != null && { testID: `${testID}-card-${item.poi.externalId}` })}
        />
      )}
      ItemSeparatorComponent={POIListSeparator}
      testID={testID}
    />
  );
};

/**
 * Stable separator between POICards (extracted to avoid the
 * react/no-unstable-nested-components warning).
 *
 * @returns The rendered separator
 */
const POIListSeparator: React.FC = () => {
  const theme = useTheme();
  return <View style={{ height: theme.spacing.sm }} />;
};

// ═══════════════════════════════════════════════════════════════
// STYLES — Design tokens only (DS-001, DS-002)
// ═══════════════════════════════════════════════════════════════

// [ADDED] Build styles from theme tokens
const buildStyles = (theme: Theme) =>
  StyleSheet.create({
    centerContainer: {
      flex: 1,
      justifyContent: 'center',
      alignItems: 'center',
      padding: theme.spacing.lg,
    },
    listContent: {
      padding: theme.spacing.lg,
    },
    separator: {
      height: theme.spacing.sm,
    },
  });

export default POIListView;
