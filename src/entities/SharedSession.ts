/**
 * @file SharedSession.ts
 * @description SharedSession entity — midpoint session SHARED over Firebase RTDB (F5). Extends
 *              the F4 structure with a `meta` (lifecycle + expiration + midpoint) and a `members`
 *              roster (collaborative start points).
 *
 *              Firebase model:
 *              sessions/{sessionId}/
 *                meta/    { createdAt, expiresAt, ownerType, status, ownerUid, midpoint?, midpointRadius? }
 *                members/{memberId}/  { uid, displayName, avatarId?, startLocation }
 *                participants/{participantId}/  ← F4 live positions (NOT managed here)
 *
 *              ⚠️ GDPR: the shared session expires (24h guest / 7d account), is never persisted
 *              locally beyond the current session, and is removed at the end of the session.
 *              Exact coordinates are NEVER logged.
 *
 *              Runtime + type source of truth (TS-001/TS-004): these schemas validate the data
 *              READ from Firebase (external boundary).
 *
 * @module entities/SharedSession
 */

// [ADDED] F5 — SharedSession entity (meta + members) with Zod validation (TS-004)
import { z } from 'zod';
import { AvatarIdSchema } from './Avatar';
import { CoordinatesSchema } from './Location';

/**
 * Owner type of the shared session (drives expiration).
 *
 * - `guest`: guest user → 24h link
 * - `account`: authenticated user → 7d link
 */
export const SharedSessionOwnerTypeSchema = z.enum(['guest', 'account']);

/**
 * Shared session status.
 *
 * - `open`: open, accepts new members
 * - `closed`: closed (ended by the owner)
 */
export const SharedSessionStatusSchema = z.enum(['open', 'closed']);

/**
 * [ADDED] Anonymous Auth — Firebase Auth identifier (anonymous `uid`) stamped by the adapters on
 * the nodes they write; the security rules tie each node to it. Optional on read so that an
 * incomplete node does not invalidate the whole session; never displayed.
 */
const FirebaseUidSchema = z.string().min(1);

/**
 * A member's start location (subset of Location, without local id).
 *
 * Only what is needed to recompute the midpoint + display is stored, per the F5 Firebase model
 * (GDPR: data minimization).
 */
export const MemberStartLocationSchema = z.object({
  /** GPS latitude (-90..90) */
  latitude: z.number().min(-90).max(90),
  /** GPS longitude (-180..180) */
  longitude: z.number().min(-180).max(180),
  /** Displayable formatted address */
  formattedAddress: z.string().min(1),
});

/**
 * A shared session member (collaborative start point).
 *
 * The `memberId` is the Firebase key; it is injected on read by the adapter.
 */
export const SharedSessionMemberSchema = z.object({
  /** Member identifier (Firebase key) */
  memberId: z.string().min(1),
  /** Display name */
  displayName: z.string().min(1),
  /** Optional emoji avatar (initial as fallback) */
  avatarId: AvatarIdSchema.optional(),
  /** Member's start location */
  startLocation: MemberStartLocationSchema,
  /**
   * [ADDED] Anonymous Auth — uid of the client that wrote the node (the member who joined, or the
   * owner for the members it published). Written by the adapter, ignored by the UI.
   */
  uid: FirebaseUidSchema.optional(),
});

/**
 * Shared session metadata.
 */
export const SharedSessionMetaSchema = z.object({
  /** Creation date (epoch ms) */
  createdAt: z.number().int().nonnegative(),
  /** Expiration date (epoch ms) — checked on opening */
  expiresAt: z.number().int().nonnegative(),
  /** Owner type (drives expiration) */
  ownerType: SharedSessionOwnerTypeSchema,
  /** Session status */
  status: SharedSessionStatusSchema,
  /**
   * [ADDED] Anonymous Auth — uid of the session creator, set by the adapter at creation and
   * immutable (rules: only this uid may delete the session). Ignored by the UI.
   */
  ownerUid: FirebaseUidSchema.optional(),
  /** Recomputed midpoint (absent while < 2 members) */
  midpoint: CoordinatesSchema.optional(),
  /** Zone radius in meters */
  midpointRadius: z.number().positive().optional(),
});

/**
 * Complete shared session (meta + members roster).
 */
export const SharedSessionSchema = z.object({
  /** Session identifier (= Firebase key, UUID) */
  sessionId: z.string().min(1),
  /** Metadata */
  meta: SharedSessionMetaSchema,
  /** Members roster (start points) */
  members: z.array(SharedSessionMemberSchema),
});

// [ADDED] Types inferred from the Zod schemas (TS-001: zero any)
export type SharedSessionOwnerType = z.infer<typeof SharedSessionOwnerTypeSchema>;
export type SharedSessionStatus = z.infer<typeof SharedSessionStatusSchema>;
export type MemberStartLocation = z.infer<typeof MemberStartLocationSchema>;
export type SharedSessionMember = z.infer<typeof SharedSessionMemberSchema>;
export type SharedSessionMeta = z.infer<typeof SharedSessionMetaSchema>;
export type SharedSession = z.infer<typeof SharedSessionSchema>;

/** Guest link TTL (24h in ms) */
export const SHARE_TTL_GUEST_MS = 24 * 60 * 60 * 1000;
/** Account link TTL (7d in ms) */
export const SHARE_TTL_ACCOUNT_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Computes the expiration date (epoch ms) based on the owner type.
 *
 * @param ownerType - Owner type
 * @param now - Reference timestamp (epoch ms)
 * @returns Expiration date (epoch ms)
 */
export const computeExpiresAt = (ownerType: SharedSessionOwnerType, now: number): number =>
  now + (ownerType === 'account' ? SHARE_TTL_ACCOUNT_MS : SHARE_TTL_GUEST_MS);

/**
 * Builds the deep link of a shared session.
 *
 * Format: `mivro://session/{sessionId}` (scheme `mivro://`, see CLAUDE.md).
 *
 * @param sessionId - Session identifier
 * @returns Deep link
 */
export const buildShareLink = (sessionId: string): string => `mivro://session/${sessionId}`;
