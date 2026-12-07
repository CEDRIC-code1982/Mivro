/**
 * @file useSharedSessionStore.ts
 * @description Zustand store of the Firebase-synchronized SHARED session (F5).
 *
 *              Distinct from `useSessionStore` (local computation session) and
 *              `useRealtimeStore` (F4 live positions). Holds the « shared » mode
 *              state: `isShared` flag, shared sessionId, meta and members roster
 *              synced from Firebase.
 *
 *              ⚠️ Deliberately NOT persisted (GDPR): the shared session expires
 *              (24h/7d) and is never kept locally beyond the app lifecycle.
 *              Everything is in memory.
 *
 *              State-only store: the orchestration (create/join/subscribe through
 *              the use cases + DI container) lives in hooks/screens. It imports
 *              neither firebase nor the port, only the `EndSessionErrorCode` type
 *              declared next to it.
 *
 *              ⚠️ Zustand v5: do NOT expose a selector returning a new reference
 *              (Object.values, .map…). Select stable references (`members` is an
 *              array replaced wholesale) and derive with `useMemo`/`useShallow` in
 *              the component.
 *
 * @module state/useSharedSessionStore
 */

// [ADDED] F5 — Shared session Zustand store (NOT persisted, GDPR)
import { create } from 'zustand';
import type { SharedSessionMember, SharedSessionMeta } from '@entities/SharedSession';
import type { EndSessionErrorCode } from '@services/domain/sharing/ISessionShareService';

/**
 * Shared session status.
 *
 * - `idle`: no active shared session
 * - `creating`: publishing in progress
 * - `joining`: joining in progress
 * - `synced`: synced (subscription active)
 * - `error`: error (see errorCode)
 */
export type SharedSessionStatus = 'idle' | 'creating' | 'joining' | 'synced' | 'error';

/**
 * Shared session store state.
 */
interface SharedSessionState {
  /** true if the current session is shared (collaborative mode) */
  isShared: boolean;
  /**
   * true if the current device OWNS the session (published it through
   * `share()`), false if it merely JOINED it through a link. Drives GDPR
   * deletion: only the owner removes the shared node at the end.
   */
  isOwner: boolean;
  /** Shared session id or null */
  sessionId: string | null;
  /** Share deep link or null */
  link: string | null;
  /** Synced metadata or null */
  meta: SharedSessionMeta | null;
  /** Members roster (replaced wholesale) */
  members: readonly SharedSessionMember[];
  /** Current status */
  status: SharedSessionStatus;
  /** i18n error code of the last error, or null */
  errorCode: string | null;
  /**
   * [ADDED] true while the owner is ending the session (remote deletion in
   * progress, see `useSessionShare.endSession`). With RTDB latency compensation,
   * `remove()` fires a LOCAL null event before the server answers:
   * `useSharedSessionSync` reads this flag when that event arrives and ignores it
   * on the owner's device, so a refused deletion leaves the shared state and the
   * subscription intact. A boolean apart from `status` on purpose: `status` is
   * overwritten by `setStatus`/`syncFromRemote` (any remote update sets
   * `synced`), which would silently drop an "ending" status mid-deletion.
   */
  isEnding: boolean;
  /**
   * [ADDED] i18n error code of the last failed `endSession` (namespace share.end.errors.*), or
   * null. Lives here, next to `isEnding`, rather than in the hook's local state: the shared id is
   * the id of the local session, so a session purged on expiry then shared again comes back under
   * the same id, and an error keyed on that id would resurface. Cleared by `clearShared` (session
   * gone) and by `setShared` (new share or join). Deliberately left untouched by
   * `syncFromRemote`/`setStatus`: after a refused deletion, the restored data reaches the store
   * through `syncFromRemote`, and the error must stay displayed so the owner can try again.
   */
  endErrorCode: EndSessionErrorCode | null;
}

/**
 * Shared session store actions.
 */
interface SharedSessionActions {
  /**
   * Marks the current session as shared (after create OR join). [MODIFIED] Also clears
   * `endErrorCode`: an end failure never outlives the share it was raised for.
   *
   * @param sessionId - Shared session id
   * @param link - Share deep link
   * @param isOwner - true if owner (create), false if mere member (join).
   *                  Defaults to false.
   */
  setShared: (sessionId: string, link: string, isOwner?: boolean) => void;
  /**
   * Sets the current status (+ error code if status='error').
   *
   * @param status - New status
   * @param errorCode - i18n error code if status='error'
   */
  setStatus: (status: SharedSessionStatus, errorCode?: string | null) => void;
  /**
   * Updates meta + members from the Firebase subscription.
   *
   * @param meta - Synced metadata
   * @param members - Members roster
   */
  syncFromRemote: (meta: SharedSessionMeta, members: readonly SharedSessionMember[]) => void;
  /**
   * [ADDED] Sets or clears the "ending in progress" flag (see `isEnding`).
   * Touches nothing else in the store.
   *
   * @param isEnding - true when the remote deletion starts, false when it failed
   */
  setEnding: (isEnding: boolean) => void;
  /**
   * [ADDED] Sets or clears the end failure code (see `endErrorCode`). Touches nothing else in the
   * store.
   *
   * @param code - i18n error code (share.end.errors.*), or null to clear it
   */
  setEndError: (code: EndSessionErrorCode | null) => void;
  /**
   * Leaves shared mode and purges state (GDPR). Also clears `isEnding` and `endErrorCode`.
   */
  clearShared: () => void;
}

/** Combined store type */
type SharedSessionStore = SharedSessionState & SharedSessionActions;

/** Initial state */
const initialState: SharedSessionState = {
  isShared: false,
  isOwner: false,
  sessionId: null,
  link: null,
  meta: null,
  members: [],
  status: 'idle',
  errorCode: null,
  isEnding: false,
  endErrorCode: null,
};

/**
 * Generates an HH:mm:ss timestamp for logging (LOG-001).
 *
 * @returns Formatted timestamp
 */
const timestamp = (): string => new Date().toISOString().slice(11, 19);

export const useSharedSessionStore = create<SharedSessionStore>()((set) => ({
  ...initialState,

  setShared: (sessionId, link, isOwner = false) => {
    set({ isShared: true, isOwner, sessionId, link, endErrorCode: null });
    console.log(
      `[INFO][useSharedSessionStore][setShared][?][${timestamp()}] ` +
        `Session marked as shared | owner: ${isOwner}`,
    );
  },

  setStatus: (status, errorCode = null) => {
    set({ status, errorCode: status === 'error' ? errorCode : null });
  },

  syncFromRemote: (meta, members) => {
    set({ meta, members, status: 'synced', errorCode: null });
  },

  setEnding: (isEnding) => {
    set({ isEnding });
  },

  setEndError: (code) => {
    set({ endErrorCode: code });
  },

  clearShared: () => {
    set({ ...initialState });
    console.log(
      `[INFO][useSharedSessionStore][clearShared][?][${timestamp()}] Shared state purged (GDPR)`,
    );
  },
}));
