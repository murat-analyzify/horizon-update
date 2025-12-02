/**
 * FilterStateManager - Manages filter state with optimistic updates
 * 
 * Features:
 * - State tracking (pending vs committed)
 * - Rollback on errors
 * - Version tracking for state validation
 */

export class FilterStateManager {
  /**
   * Server-confirmed state
   * @type {URLSearchParams}
   */
  #committedState = new URLSearchParams();

  /**
   * Version of the committed state
   * @type {number}
   */
  #committedVersion = 0;

  /**
   * Pending state (not yet confirmed)
   * @type {URLSearchParams|null}
   */
  #pendingState = null;

  /**
   * Version of the pending state
   * @type {number}
   */
  #pendingVersion = 0;

  /**
   * Constructor
   * @param {URLSearchParams} [initialState] - Initial committed state
   */
  constructor(initialState) {
    if (initialState) {
      this.#committedState = new URLSearchParams(initialState);
    }
  }

  /**
   * Commit changes after server confirms them
   * 
   * @param {URLSearchParams} newState - New state confirmed by server
   * @param {number} [version] - Version of the state being committed
   */
  commitChanges(newState, version) {
    // Only commit if version is newer or equal
    if (version === undefined || version >= this.#committedVersion) {
      this.#committedState = new URLSearchParams(newState);
      // FIX: Auto-increment version when undefined to maintain version sequence
      // This prevents state/version mismatch and ensures isVersionStale() works correctly
      this.#committedVersion = version !== undefined ? version : this.#committedVersion + 1;
      
      // Clear pending if this was the pending state
      if (version === this.#pendingVersion) {
        this.#pendingState = null;
        this.#pendingVersion = 0;
      }
    }
  }

  /**
   * Set pending state (optimistic update)
   * 
   * @param {URLSearchParams} state - Pending state
   * @param {number} version - Version of the pending state
   */
  setPending(state, version) {
    this.#pendingState = new URLSearchParams(state);
    this.#pendingVersion = version;
  }

  /**
   * Rollback all pending changes
   * 
   * @returns {URLSearchParams} The committed state
   */
  rollbackAll() {
    this.#pendingState = null;
    this.#pendingVersion = 0;
    return this.#committedState;
  }

  /**
   * Get the current state (pending if available, otherwise committed)
   * 
   * @returns {URLSearchParams} Current state
   */
  getCurrentState() {
    return this.#pendingState || this.#committedState;
  }

  /**
   * Check if a version is stale
   * 
   * @param {number} version - Version to check
   * @returns {boolean} True if the version is stale
   */
  isVersionStale(version) {
    return version < this.#committedVersion;
  }

  /**
   * Create a FilterStateManager from current URL
   * 
   * @param {URL} [url] - URL to extract state from (defaults to current URL)
   * @returns {FilterStateManager} New FilterStateManager instance
   */
  static fromURL(url = new URL(window.location.href)) {
    return new FilterStateManager(url.searchParams);
  }
}
