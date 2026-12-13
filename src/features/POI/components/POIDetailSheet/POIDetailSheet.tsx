/**
 * @file POIDetailSheet.tsx
 * @description POIDetailSheet molecule — POI detail bottom sheet
 *              with "Navigate" and "Close" actions.
 *
 * @example
 * ```tsx
 * <POIDetailSheet
 *   poi={selectedPOI}
 *   distanceMeters={1200}
 *   onClose={() => setSelectedPOI(null)}
 * />
 * ```
 *
 * @module features/POI/components/POIDetailSheet/POIDetailSheet
 */

// [ADDED] POIDetailSheet molecule — POI detail in a bottom sheet

import BottomSheet, { BottomSheetView } from '@gorhom/bottom-sheet';
import { useTheme, type Theme } from '@theme';
import { Navigation } from 'lucide-react-native';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Platform, Pressable, StyleSheet, View } from 'react-native';
import Text from '@components/atoms/Text';
import type { PointOfInterest } from '@entities/PointOfInterest';
import { getCategoryIcon } from '@features/POI/utils/poiIcons';
import { getDistanceLabel } from '@services/utils/format/distance';

/**
 * POIDetailSheet component props.
 *
 * @param poi — POI to display (null = closed)
 * @param distanceMeters — Distance to the midpoint, in meters
 * @param onClose — Close callback
 * @param testID — Test identifier
 */
export interface POIDetailSheetProps {
  /** POI to display (null = closed) */
  readonly poi: PointOfInterest | null;
  /** Distance to the midpoint, in meters */
  readonly distanceMeters: number;
  /** Close callback */
  readonly onClose: () => void;
  /** Test identifier */
  readonly testID?: string;
}

/** Large category icon size */
const LARGE_ICON_SIZE = 32;

/**
 * Opens the native navigation app to the POI coordinates.
 *
 * @param poi — Target POI
 */
const openNativeNavigation = async (poi: PointOfInterest): Promise<void> => {
  const { latitude, longitude } = poi.coordinates;
  const encodedName = encodeURIComponent(poi.name);

  const nativeUrl =
    Platform.OS === 'ios'
      ? `maps://?daddr=${latitude},${longitude}`
      : `geo:0,0?q=${latitude},${longitude}(${encodedName})`;

  const fallbackUrl = `https://www.google.com/maps/dir/?api=1&destination=${latitude},${longitude}`;

  try {
    const canOpen = await Linking.canOpenURL(nativeUrl);
    if (canOpen) {
      await Linking.openURL(nativeUrl);
    } else {
      await Linking.openURL(fallbackUrl);
    }
  } catch {
    // Fall back to Google Maps on the web if opening fails
    await Linking.openURL(fallbackUrl);
  }

  console.log(
    `[INFO][POIDetailSheet][openNativeNavigation][?][${new Date().toISOString().slice(11, 19)}] ` +
      `Navigation opened for "${poi.name}" (${latitude}, ${longitude})`,
  );
};

/**
 * Mivro Design System POIDetailSheet molecule.
 *
 * Bottom sheet with POI details and navigation actions.
 *
 * @param props — {@link POIDetailSheetProps}
 * @returns POIDetailSheet component
 */
const POIDetailSheet: React.FC<POIDetailSheetProps> = ({
  poi,
  distanceMeters,
  onClose,
  testID,
}) => {
  const { t } = useTranslation('poi');
  const theme = useTheme();
  const styles = buildStyles(theme);
  const sheetRef = useRef<BottomSheet>(null);
  const snapPoints = useMemo(() => ['40%', '80%'], []);

  // Open/close sheet based on POI presence
  useEffect(() => {
    if (poi != null) {
      sheetRef.current?.snapToIndex(0);
      console.log(
        `[INFO][POIDetailSheet][open][?][${new Date().toISOString().slice(11, 19)}] ` +
          `Detail sheet opened for "${poi.name}"`,
      );
    } else {
      sheetRef.current?.close();
    }
  }, [poi]);

  const handleClose = useCallback(() => {
    sheetRef.current?.close();
    onClose();
  }, [onClose]);

  const handleNavigate = useCallback(() => {
    if (poi != null) {
      openNativeNavigation(poi).catch(() => {
        // Navigation failure already handled inside openNativeNavigation
      });
    }
  }, [poi]);

  // Render even when poi is null (sheet is just closed)
  const Icon = poi != null ? getCategoryIcon(poi.category) : null;
  const distanceLabel = getDistanceLabel(distanceMeters);
  // [FIXED] "Libellés de catégorie au singulier": the header names one place, so it uses the
  // singular "Restaurant", not the plural filter label "Restaurants".
  const categoryLabel = poi != null ? t(`categoryName.${poi.category}`) : '';

  return (
    <View testID={testID}>
      <BottomSheet
        ref={sheetRef}
        index={-1}
        snapPoints={snapPoints}
        enablePanDownToClose
        onClose={onClose}
        backgroundStyle={styles.sheetBackground}
        handleIndicatorStyle={styles.sheetHandle}
      >
        <BottomSheetView style={styles.content}>
          {poi != null && (
            <>
              {/* [ADDED] Header: icon + name + category */}
              <View style={styles.header} testID={testID ? `${testID}-header` : undefined}>
                {Icon != null && (
                  <Icon size={LARGE_ICON_SIZE} color={theme.color.text.brand} strokeWidth={1.5} />
                )}
                <View style={styles.headerText}>
                  <Text variant="h4" weight="bold" numberOfLines={2}>
                    {poi.name}
                  </Text>
                  <Text variant="small" color="secondary">
                    {categoryLabel}
                  </Text>
                </View>
              </View>

              {/* [ADDED] Info: distance, address, coordinates */}
              <View style={styles.infoSection}>
                <Text variant="body" color="secondary">
                  {t('detail.distance', { distance: distanceLabel })}
                </Text>
                {poi.address != null && (
                  <Text variant="small" color="secondary" numberOfLines={2}>
                    {t('detail.address', { address: poi.address })}
                  </Text>
                )}
                <Text variant="caption" color="tertiary">
                  {poi.coordinates.latitude.toFixed(5)}, {poi.coordinates.longitude.toFixed(5)}
                </Text>
              </View>

              {/* [ADDED] Actions: Navigate + Close */}
              <View style={styles.actionsSection}>
                <Pressable
                  onPress={handleNavigate}
                  style={({ pressed }) => [
                    styles.navigateButton,
                    pressed ? styles.navigateButtonPressed : undefined,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={t('detail.actions.navigate')}
                  accessibilityHint={t('detail.actions.navigateHint')}
                  testID={testID ? `${testID}-navigate` : undefined}
                >
                  <Navigation
                    size={theme.typography.fontSize.body}
                    color={theme.color.text.onBrand}
                    strokeWidth={2}
                  />
                  <Text variant="body" weight="semibold" color="onBrand">
                    {t('detail.actions.navigate')}
                  </Text>
                </Pressable>

                <Pressable
                  onPress={handleClose}
                  style={({ pressed }) => [
                    styles.closeButton,
                    pressed ? styles.closeButtonPressed : undefined,
                  ]}
                  accessibilityRole="button"
                  accessibilityLabel={t('detail.actions.close')}
                  accessibilityHint={t('detail.actions.closeHint')}
                  testID={testID ? `${testID}-close` : undefined}
                >
                  <Text variant="body" weight="semibold" color="brand">
                    {t('detail.actions.close')}
                  </Text>
                </Pressable>
              </View>
            </>
          )}
        </BottomSheetView>
      </BottomSheet>
    </View>
  );
};

// ═══════════════════════════════════════════════════════════════
// STYLES — Design tokens only (DS-001, DS-002)
// ═══════════════════════════════════════════════════════════════

// [ADDED] Build styles from theme tokens
const buildStyles = (theme: Theme) =>
  StyleSheet.create({
    sheetBackground: {
      backgroundColor: theme.color.surface.primary,
      borderTopLeftRadius: theme.radius.xl,
      borderTopRightRadius: theme.radius.xl,
    },
    sheetHandle: {
      backgroundColor: theme.color.border.default,
    },
    content: {
      padding: theme.spacing.lg,
      gap: theme.spacing.lg,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: theme.spacing.md,
    },
    headerText: {
      flex: 1,
      gap: theme.spacing.xxs,
    },
    infoSection: {
      gap: theme.spacing.xs,
    },
    actionsSection: {
      gap: theme.spacing.sm,
      marginTop: theme.spacing.sm,
    },
    navigateButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: theme.spacing.sm,
      backgroundColor: theme.color.interactive.brand.default,
      borderRadius: theme.radius.md,
      paddingVertical: theme.spacing.md,
      minHeight: theme.touchTarget.min,
    },
    navigateButtonPressed: {
      backgroundColor: theme.color.interactive.brand.pressed,
    },
    closeButton: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: theme.spacing.md,
      minHeight: theme.touchTarget.min,
    },
    closeButtonPressed: {
      opacity: 0.7,
    },
  });

export default POIDetailSheet;
