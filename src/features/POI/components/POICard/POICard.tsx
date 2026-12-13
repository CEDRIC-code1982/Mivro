/**
 * @file POICard.tsx
 * @description POICard molecule — point of interest card with category icon,
 *              name, distance and action chevron.
 *
 * @example
 * ```tsx
 * <POICard
 *   poi={poi}
 *   distanceMeters={1250}
 *   onPress={() => selectPOI(poi)}
 * />
 * ```
 *
 * @module features/POI/components/POICard/POICard
 */

// [ADDED] POICard molecule — POI card

import { useTheme, type Theme } from '@theme';
import { ChevronRight } from 'lucide-react-native';
import React from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, View } from 'react-native';
import Text from '@components/atoms/Text';
import type { PointOfInterest } from '@entities/PointOfInterest';
import { getCategoryIcon } from '@features/POI/utils/poiIcons';
import { getDistanceLabel } from '@services/utils/format/distance';

/**
 * POICard component props.
 *
 * @param poi — Point of interest to display
 * @param distanceMeters — Distance to the midpoint, in meters
 * @param onPress — Tap callback
 * @param testID — Test identifier
 */
export interface POICardProps {
  /** Point of interest to display */
  readonly poi: PointOfInterest;
  /** Distance to the midpoint, in meters */
  readonly distanceMeters: number;
  /** Tap callback */
  readonly onPress: () => void;
  /** Test identifier */
  readonly testID?: string;
}

/** Icon circle size */
const ICON_CIRCLE_SIZE = 40;
/** Category icon size */
const CATEGORY_ICON_SIZE = 24;
/** Chevron size */
const CHEVRON_SIZE = 20;

/**
 * Mivro Design System POICard molecule.
 *
 * Horizontal layout: [category icon] [name + category + distance] [chevron]
 *
 * @param props — {@link POICardProps}
 * @returns POICard component
 */
const POICard: React.FC<POICardProps> = ({ poi, distanceMeters, onPress, testID }) => {
  const { t } = useTranslation('poi');
  const theme = useTheme();
  const styles = buildStyles(theme);

  const Icon = getCategoryIcon(poi.category);
  const distanceLabel = getDistanceLabel(distanceMeters);
  // [FIXED] "Libellés de catégorie au singulier": a single place reads "Restaurant", not the
  // plural filter label "Restaurants" (categories.* stays for the filter chips).
  const categoryLabel = t(`categoryName.${poi.category}`);

  const a11yLabel = `${poi.name}, ${categoryLabel}, ${distanceLabel}`;

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed ? styles.cardPressed : undefined]}
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      accessibilityHint={t('detail.actions.navigate')}
      testID={testID}
    >
      {/* [ADDED] Category icon in a circle */}
      <View style={styles.iconCircle}>
        <Icon size={CATEGORY_ICON_SIZE} color={theme.color.text.brand} strokeWidth={1.5} />
      </View>

      {/* [ADDED] Text: name + category + distance */}
      <View style={styles.textContainer}>
        <Text variant="body" weight="semibold" numberOfLines={1}>
          {poi.name}
        </Text>
        <Text variant="small" color="secondary" numberOfLines={1}>
          {categoryLabel} · {distanceLabel}
        </Text>
      </View>

      {/* [ADDED] Action chevron */}
      <ChevronRight size={CHEVRON_SIZE} color={theme.color.text.tertiary} strokeWidth={2} />
    </Pressable>
  );
};

// ═══════════════════════════════════════════════════════════════
// STYLES — Design tokens only (DS-001, DS-002)
// ═══════════════════════════════════════════════════════════════

// [ADDED] Build styles from theme tokens
const buildStyles = (theme: Theme) =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      padding: theme.spacing.md,
      borderRadius: theme.radius.lg,
      borderWidth: 1,
      borderColor: theme.color.border.subtle,
      backgroundColor: theme.color.surface.primary,
      gap: theme.spacing.md,
    },
    cardPressed: {
      opacity: 0.7,
    },
    iconCircle: {
      width: ICON_CIRCLE_SIZE,
      height: ICON_CIRCLE_SIZE,
      borderRadius: theme.radius.full,
      backgroundColor: theme.color.surface.tertiary,
      justifyContent: 'center',
      alignItems: 'center',
    },
    textContainer: {
      flex: 1,
      gap: theme.spacing.xxs,
    },
  });

export default POICard;
