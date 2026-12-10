/**
 * @file useJoinEligibility.ts
 * @description "Jonction vérifiée avant le choix du point de départ" (F5): checks that a shared
 *              session can be joined as soon as the join screen opens, before the guest is asked
 *              for a start point.
 *
 *              Goes through `JoinSessionUseCase.checkEligibility` (DI container), which reads the
 *              shared session and applies the same pure rules as the join itself
 *              (`evaluateJoinEligibility`): not found, expired, closed, full.
 *
 *              - `checking` while the read is in flight
 *              - `ineligible` + `errorCode` when the session cannot be joined
 *              - `eligible` when it can, AND when the check itself failed (network, invalid data,
 *                container not ready…): fail-open, the join applies the rules again and reports
 *                its own error, so a flaky read never blocks a guest
 *              - `idle` when the check is disabled or there is no session id
 *
 *              A change of session id (or a `recheck`) starts a new check; the answer of the
 *              previous one is ignored, and nothing is set (nor logged) after unmount.
 *
 * @module features/Sharing/hooks/useJoinEligibility
 */

// [ADDED] "Jonction vérifiée avant le choix du point de départ"
import { useCallback, useEffect, useState } from 'react';
import type { JoinIneligibilityCode } from '@services/domain/sharing/joinEligibility';
import { getContainer } from '@services/serviceContainer';
import { useAuthStore } from '@state/useAuthStore';

/**
 * Generates an HH:mm:ss timestamp for logging (LOG-001).
 *
 * @returns Formatted timestamp
 */
const timestamp = (): string => new Date().toISOString().slice(11, 19);

/**
 * State of the eligibility check.
 *
 * - idle: check disabled or no session id
 * - checking: read in flight
 * - eligible: the guest can choose a start point (also after a failed check, fail-open)
 * - ineligible: the session cannot be joined, see `errorCode`
 */
export type JoinEligibilityStatus = 'idle' | 'checking' | 'eligible' | 'ineligible';

/**
 * Outcome of a settled check, tagged with the request it answers.
 */
interface SettledCheck {
  /** Session id the check was run for */
  readonly sessionId: string;
  /** Attempt number the check was run for (bumped by `recheck`) */
  readonly attempt: number;
  /** Reason of the refusal, or null when the guest can go on */
  readonly code: JoinIneligibilityCode | null;
}

/**
 * useJoinEligibility hook result.
 */
export interface UseJoinEligibilityResult {
  /** Current state of the check */
  status: JoinEligibilityStatus;
  /** Reason of the refusal (namespace share.errors.*) when `status` is `ineligible`, else null */
  errorCode: JoinIneligibilityCode | null;
  /** Runs the check again (e.g. "Retry" on the error view) */
  recheck: () => void;
}

/**
 * Checks, before the start point choice, that the shared session behind a link can be joined.
 *
 * @param sessionId - Shared session id from the link (empty string: nothing to check)
 * @param enabled - false to skip the check (e.g. the owner who opened its own link)
 * @returns status / errorCode / recheck
 *
 * @example
 *   const { status, errorCode, recheck } = useJoinEligibility(sessionId, !isOwnSession);
 */
export const useJoinEligibility = (
  sessionId: string,
  enabled: boolean,
): UseJoinEligibilityResult => {
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<SettledCheck | null>(null);

  const isActive = enabled && sessionId.length > 0;

  useEffect(() => {
    if (!isActive) {
      return undefined;
    }

    // Cleared on unmount and before the next check (id change, recheck): a late answer is
    // dropped instead of overwriting the current one or updating an unmounted component.
    let current = true;

    const run = async (): Promise<void> => {
      try {
        // Read at check time, not subscribed: a guest profile created by the join must not
        // trigger a new check.
        const memberId = useAuthStore.getState().user?.id;
        const { joinSessionUseCase } = getContainer();
        const eligibility = await joinSessionUseCase.checkEligibility({
          sessionId,
          ...(memberId !== undefined && { memberId }),
        });
        if (!current) return;
        const code = eligibility.eligible ? null : eligibility.code;
        setSettled({ sessionId, attempt, code });
        console.log(
          `[INFO][useJoinEligibility][check][?][${timestamp()}] Join eligibility checked | ` +
            `eligible: ${String(code === null)}${code === null ? '' : ` | code: ${code}`}`,
        );
      } catch (error: unknown) {
        // Fail-open (ERR-001): the check could not run, the guest goes on to the start point
        // choice and the join applies the rules again. A late failure (unmount, id change,
        // recheck) is dropped like a late answer, before its log line.
        if (!current) return;
        setSettled({ sessionId, attempt, code: null });
        console.warn(
          `[WARN][useJoinEligibility][check][?][${timestamp()}] Eligibility check failed, ` +
            `letting the guest go on | error: ${error instanceof Error ? error.name : 'unknown'}`,
        );
      }
    };

    // run() handles its own errors and never rejects; the .catch is a defensive safety net.
    run().catch(() => undefined);

    return () => {
      current = false;
    };
  }, [isActive, sessionId, attempt]);

  const recheck = useCallback((): void => {
    setAttempt((value) => value + 1);
  }, []);

  if (!isActive) {
    return { status: 'idle', errorCode: null, recheck };
  }
  // No answer yet for THIS session id and attempt: a previous answer is stale.
  if (settled === null || settled.sessionId !== sessionId || settled.attempt !== attempt) {
    return { status: 'checking', errorCode: null, recheck };
  }
  if (settled.code !== null) {
    return { status: 'ineligible', errorCode: settled.code, recheck };
  }
  return { status: 'eligible', errorCode: null, recheck };
};
