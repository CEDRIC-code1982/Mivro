/**
 * @file joinEligibility.ts
 * @description Single source of the "can this shared session be joined?" rules (F5).
 *
 *              Used by `JoinSessionUseCase.execute` (the join itself, which keeps checking because
 *              the session can change between the check and the join) and by
 *              `JoinSessionUseCase.checkEligibility` (the check run when the join screen opens,
 *              before the guest is asked for a start point). Keeping the rules in one pure
 *              function means both paths can never disagree.
 *
 *              Rules, in order (the first failing one wins):
 *              1. no session → `not_found`
 *              2. `now >= meta.expiresAt` → `expired` (GDPR: expirable links)
 *              3. `meta.status === 'closed'` → `closed`
 *              4. member not already present AND roster at the maximum → `full`
 *              A member already present is never refused as `full`: joining again is idempotent.
 *
 * @module services/domain/sharing/joinEligibility
 */

// [ADDED] "Jonction vérifiée avant le choix du point de départ" — shared join eligibility rules
import type { SharedSession } from '@entities/SharedSession';
import {
  SessionShareError,
  type SessionShareErrorCode,
} from '@services/domain/sharing/ISessionShareService';

/** Maximum number of members in a session (see CalculateMidpointUseCase) */
export const MAX_SHARED_SESSION_MEMBERS = 5;

/**
 * Reason why a shared session cannot be joined (subset of `SessionShareErrorCode`, so it maps to
 * the existing `share:errors.*` messages).
 */
export type JoinIneligibilityCode = Extract<
  SessionShareErrorCode,
  'not_found' | 'expired' | 'closed' | 'full'
>;

/**
 * Outcome of the eligibility rules.
 *
 * - eligible: the session can be joined; `alreadyMember` tells whether the member is already in
 *   the roster (the join then skips the member write)
 * - not eligible: `code` gives the reason
 */
export type JoinEligibility =
  | {
      readonly eligible: true;
      /** The session that was checked (narrowed to non-null) */
      readonly session: SharedSession;
      /** true if `memberId` is already in the roster */
      readonly alreadyMember: boolean;
    }
  | {
      readonly eligible: false;
      /** Reason of the refusal */
      readonly code: JoinIneligibilityCode;
    };

/** Developer-facing message of each refusal (never displayed: the UI maps the code to i18n). */
const INELIGIBILITY_MESSAGES: Readonly<Record<JoinIneligibilityCode, string>> = {
  not_found: 'Shared session not found',
  expired: 'Shared session has expired',
  closed: 'Shared session is closed',
  full: 'Shared session is full',
};

/**
 * Applies the join eligibility rules to a shared session. Pure: no I/O, no clock read (the
 * caller passes `now`).
 *
 * @param session - Shared session as read from the port, or null if it does not exist
 * @param now - Reference timestamp (epoch ms)
 * @param memberId - Id of the member who wants to join, if known (a member already present is
 *                   never refused as `full`); without it, a full roster is always refused
 * @returns The eligibility outcome
 *
 * @example
 *   const eligibility = evaluateJoinEligibility(session, Date.now(), user.id);
 *   if (!eligibility.eligible) throw toJoinIneligibilityError(eligibility.code);
 */
export const evaluateJoinEligibility = (
  session: SharedSession | null,
  now: number,
  memberId?: string,
): JoinEligibility => {
  if (session === null) {
    return { eligible: false, code: 'not_found' };
  }
  if (now >= session.meta.expiresAt) {
    return { eligible: false, code: 'expired' };
  }
  if (session.meta.status === 'closed') {
    return { eligible: false, code: 'closed' };
  }

  const alreadyMember =
    memberId !== undefined && session.members.some((m) => m.memberId === memberId);
  if (!alreadyMember && session.members.length >= MAX_SHARED_SESSION_MEMBERS) {
    return { eligible: false, code: 'full' };
  }

  return { eligible: true, session, alreadyMember };
};

/**
 * Builds the typed error thrown for a refused join (same messages and codes as before the rules
 * were extracted from `JoinSessionUseCase`).
 *
 * @param code - Reason of the refusal
 * @returns The matching `SessionShareError`
 */
export const toJoinIneligibilityError = (code: JoinIneligibilityCode): SessionShareError =>
  new SessionShareError(INELIGIBILITY_MESSAGES[code], code);
