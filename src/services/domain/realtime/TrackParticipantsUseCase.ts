/**
 * @file TrackParticipantsUseCase.ts
 * @description F4 use case — orchestrates real-time participant tracking.
 *
 *              Fully delegates to the {@link IRealtimeService} port: no infrastructure nor
 *              presentation dependency (dependency rule). Validates inputs (sessionId /
 *              participantId / location) before publishing (TS-004).
 *
 * @module services/domain/realtime/TrackParticipantsUseCase
 */

// [ADDED] F4 — UseCase TrackParticipantsUseCase
import { RealtimeLocationUpdateSchema } from '@entities/RealtimeParticipant';
import type { RealtimeLocationUpdate } from '@entities/RealtimeParticipant';
import { RealtimeError } from '@services/domain/realtime/IRealtimeService';
import type {
  IRealtimeService,
  RealtimeErrorHandler,
  RealtimeUpdateHandler,
  Unsubscribe,
} from '@services/domain/realtime/IRealtimeService';

/**
 * Real-time participant tracking orchestration use case.
 *
 * @param realtimeService - Injected real-time service
 *
 * @example
 *   const useCase = new TrackParticipantsUseCase(realtimeService);
 *   const unsub = useCase.subscribe(sessionId, onUpdate, onError);
 *   await useCase.publish(sessionId, participantId, location);
 *   await useCase.leave(sessionId, participantId);
 *   unsub();
 */
export class TrackParticipantsUseCase {
  constructor(private readonly realtimeService: IRealtimeService) {}

  /**
   * Subscribes to the live positions of a session's participants.
   *
   * [MODIFIED] `onError` is relayed as is to the port: it is called once if the subscription
   * fails after being set up (see {@link IRealtimeService.subscribeToSession}).
   *
   * @param sessionId - Session identifier
   * @param onUpdate - Handler called on each change
   * @param onError - [ADDED] Optional handler called once if the subscription fails afterwards
   * @returns Unsubscribe function
   * @throws {RealtimeError} If sessionId is empty or the subscription cannot be established
   */
  subscribe(
    sessionId: string,
    onUpdate: RealtimeUpdateHandler,
    onError?: RealtimeErrorHandler,
  ): Unsubscribe {
    this.assertId(sessionId, 'sessionId');
    return this.realtimeService.subscribeToSession(sessionId, onUpdate, onError);
  }

  /**
   * Publishes the participant's current position.
   *
   * @param sessionId - Session identifier
   * @param participantId - Participant identifier
   * @param location - Location to publish
   * @throws {RealtimeError} If inputs are invalid or the publish fails
   */
  async publish(
    sessionId: string,
    participantId: string,
    location: RealtimeLocationUpdate,
  ): Promise<void> {
    this.assertId(sessionId, 'sessionId');
    this.assertId(participantId, 'participantId');

    // Strict validation of the location before publishing (TS-004)
    const parsed = RealtimeLocationUpdateSchema.safeParse(location);
    if (!parsed.success) {
      throw new RealtimeError('Invalid location payload', 'invalid_data', parsed.error);
    }

    await this.realtimeService.publishLocation(sessionId, participantId, parsed.data);
  }

  /**
   * Leaves the session (removes the participant's node — GDPR).
   *
   * @param sessionId - Session identifier
   * @param participantId - Participant identifier
   * @throws {RealtimeError} If inputs are invalid or the removal fails
   */
  async leave(sessionId: string, participantId: string): Promise<void> {
    this.assertId(sessionId, 'sessionId');
    this.assertId(participantId, 'participantId');
    await this.realtimeService.leaveSession(sessionId, participantId);
  }

  /**
   * Asserts an identifier is a non-empty string.
   *
   * @param value - Value to check
   * @param name - Parameter name (for the message)
   * @throws {RealtimeError} With code 'unknown' if invalid
   */
  private assertId(value: string, name: string): void {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new RealtimeError(`${name} must be a non-empty string`, 'unknown');
    }
  }
}
