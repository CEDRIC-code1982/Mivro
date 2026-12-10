/**
 * @file RealtimeParticipant.ts
 * @description RealtimeParticipant entity — live GPS position of a participant in a real-time
 *              session (Firebase).
 *
 *              ⚠️ GDPR: this data is **ephemeral** (never persisted locally) and removed at the
 *              end of the session. Exact coordinates must NEVER be logged (scrubbing — see
 *              infrastructure/crash/sanitizers.ts).
 *
 * @module entities/RealtimeParticipant
 */

// [ADDED] F4 — RealtimeParticipant entity with Zod validation (TS-004)
import { z } from 'zod';

/** Minimum heading (degrees) */
const HEADING_MIN = 0;
/** Maximum heading, exclusive (degrees) */
const HEADING_MAX = 360;

/**
 * Strict Zod schema for a participant's live position.
 *
 * Runtime + type source of truth (TS-001/TS-004): used to validate the data READ from Firebase
 * (external boundary) on the adapter side.
 */
export const RealtimeParticipantSchema = z.object({
  /** Participant UUID (Firebase key) */
  participantId: z.string().min(1),
  /** GPS latitude (-90..90) */
  latitude: z.number().min(-90).max(90),
  /** GPS longitude (-180..180) */
  longitude: z.number().min(-180).max(180),
  /**
   * Server timestamp (epoch ms) of the last update.
   *
   * Written via `serverTimestamp()` on the adapter side; read as a number.
   */
  updatedAt: z.number().int().nonnegative(),
  /** Instantaneous speed in km/h (>= 0) */
  speed: z.number().min(0),
  /** Heading in degrees [0, 360) */
  heading: z.number().min(HEADING_MIN).max(HEADING_MAX),
  /** true if the participant is online */
  isOnline: z.boolean(),
  /**
   * [ADDED] Anonymous Auth — Firebase Auth identifier (anonymous `uid`) of the client that
   * publishes this position; the security rules tie the node to it. Optional on read so that an
   * incomplete node is not skipped; never displayed.
   */
  uid: z.string().min(1).optional(),
});

/**
 * Inferred type of a participant's live position (TS-001: zero any).
 */
export type RealtimeParticipant = z.infer<typeof RealtimeParticipantSchema>;

/**
 * Location data published by the current device.
 *
 * Subset of {@link RealtimeParticipant} without the server/adapter-managed fields
 * (`participantId`, `updatedAt`, `isOnline`, `uid`).
 */
export const RealtimeLocationUpdateSchema = RealtimeParticipantSchema.pick({
  latitude: true,
  longitude: true,
  speed: true,
  heading: true,
});

/**
 * Inferred type of a location update to publish.
 */
export type RealtimeLocationUpdate = z.infer<typeof RealtimeLocationUpdateSchema>;
