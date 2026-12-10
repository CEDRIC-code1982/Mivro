/**
 * @file EmptyState.tsx
 * @description EmptyState molecule — visual placeholder for empty lists,
 *              no-data screens or empty search results, with an optional action button
 *              (e.g. "Retry" on an error state).
 *
 *              Reusable for F1 (participants), F2 (POI), F3 (map), etc.
 *
 * @example
 * ```tsx
 * <EmptyState
 *   icon={MapPin}
 *   title={t('create:list.empty.title')}
 *   description={t('create:list.empty.description')}
 *   action={{ label: t('poi:errors.retry'), onPress: refetch }}
 * />
 * ```
 *
 * @module components/molecules/EmptyState/EmptyState
 */

// [ADDED] EmptyState molecule

import { useTheme, type Theme } from '@theme';
import type { LucideIcon } from 'lucide-react-native';
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import Text from '@components/atoms/Text';

/**
 * Optional action button shown under the placeholder text.
 *
 * @param label - Translated button label (also its accessibility label)
 * @param onPress - Press callback
 * @param accessibilityHint - Optional translated a11y hint (A11Y-003)
 * @param isLoading - The action is running: the button is disabled and shows a spinner
 */
export interface EmptyStateAction {
  /** Translated button label, also used as its accessibility label */
  readonly label: string;
  /** Press callback */
  readonly onPress: () => void;
  /** Optional translated a11y hint (A11Y-003) */
  readonly accessibilityHint?: string;
  /** The action is running: the button is disabled and shows a spinner */
  readonly isLoading?: boolean;
}

/**
 * EmptyState component props.
 *
 * @param icon - Optional Lucide icon
 * @param title - Placeholder title
 * @param description - Optional description
 * @param accessibilityHint - Optional translated a11y hint (A11Y-003)
 * @param action - Optional action button (see {@link EmptyStateAction})
 * @param testID - Test ID
 */
export interface EmptyStateProps {
  /** Optional Lucide icon */
  icon?: LucideIcon;
  /** Placeholder title */
  title: string;
  /** Optional description */
  description?: string;
  /** Optional translated a11y hint, read after the title and description (A11Y-003) */
  accessibilityHint?: string;
  /** Optional action button under the text; the button stays a separate a11y element */
  action?: EmptyStateAction;
  /** Test ID */
  testID?: string;
}

/**
 * Mivro Design System EmptyState molecule.
 *
 * Centered vertical layout with optional icon, title, description and action button.
 * The container is not an accessible group (no `accessible`): the action button stays
 * reachable on its own by VoiceOver and TalkBack.
 *
 * @param props - {@link EmptyStateProps}
 * @returns EmptyState component
 */
const EmptyState: React.FC<EmptyStateProps> = ({
  icon: Icon,
  title,
  description,
  accessibilityHint,
  action,
  testID,
}) => {
  const theme = useTheme();
  const styles = buildStyles(theme);

  const label = description != null ? `${title}, ${description}` : title;
  const isActionLoading = action?.isLoading === true;

  return (
    <View
      style={styles.container}
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityRole="none"
      testID={testID}
    >
      {Icon != null && (
        <View style={styles.iconContainer} testID={testID ? `${testID}-icon` : undefined}>
          <Icon size={theme.touchTarget.min} color={theme.color.text.tertiary} strokeWidth={1.5} />
        </View>
      )}
      <Text variant="h4" weight="semibold" align="center">
        {title}
      </Text>
      {description != null && (
        <Text variant="body" color="secondary" align="center" numberOfLines={3}>
          {description}
        </Text>
      )}
      {action != null && (
        <Pressable
          onPress={action.onPress}
          disabled={isActionLoading}
          style={({ pressed }) => [styles.action, pressed ? styles.actionPressed : undefined]}
          accessibilityRole="button"
          accessibilityLabel={action.label}
          accessibilityHint={action.accessibilityHint}
          accessibilityState={{ disabled: isActionLoading, busy: isActionLoading }}
          testID={testID ? `${testID}-action` : undefined}
        >
          {isActionLoading && (
            <ActivityIndicator
              size="small"
              color={theme.color.text.onBrand}
              testID={testID ? `${testID}-action-loading` : undefined}
            />
          )}
          <Text variant="body" weight="semibold" color="onBrand">
            {action.label}
          </Text>
        </Pressable>
      )}
    </View>
  );
};

// ═══════════════════════════════════════════════════════════════
// STYLES
// ═══════════════════════════════════════════════════════════════

// [ADDED] Build styles from theme tokens — no magic numbers (DS-001)
const buildStyles = (theme: Theme) =>
  StyleSheet.create({
    container: {
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: theme.spacing.xl,
      paddingHorizontal: theme.spacing.lg,
      gap: theme.spacing.sm,
    },
    iconContainer: {
      marginBottom: theme.spacing.sm,
    },
    // Brand fill + onBrand text: the pair checked for AA contrast in light and dark themes.
    // minHeight covers the 44 pt / 48 dp touch target (A11Y-002).
    action: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: theme.spacing.sm,
      minHeight: theme.touchTarget.min,
      marginTop: theme.spacing.md,
      paddingHorizontal: theme.spacing.xl,
      borderRadius: theme.radius.md,
      backgroundColor: theme.color.interactive.brand.default,
    },
    actionPressed: {
      backgroundColor: theme.color.interactive.brand.pressed,
    },
  });

export default EmptyState;
