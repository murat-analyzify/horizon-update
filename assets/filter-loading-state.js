/**
 * LoadingStateManager - Manages loading states for filter updates
 * 
 * Features:
 * - Delayed loading indicators (avoid flash for fast responses)
 * - Multiple loading types (subtle, prominent, etc.)
 * - Automatic cleanup
 * - Stack management (multiple concurrent loads)
 */

export class LoadingStateManager {
  /**
   * Elements currently showing loading state
   * @type {Set<Element>}
   */
  #loadingElements = new Set();

  /**
   * Timer IDs for delayed loading indicators
   * @type {Map<Element, number>}
   */
  #timers = new Map();

  /**
   * Loading state counter per element (for stacked loads)
   * @type {Map<Element, number>}
   */
  #loadingCounts = new Map();

  /**
   * Start showing loading state for an element
   * 
   * @param {Element} element - Element to show loading state on
   * @param {Object} [options] - Loading options
   * @param {string} [options.type='subtle'] - Loading type ('subtle', 'prominent')
   * @param {number} [options.delay=100] - Delay before showing loader (ms)
   * @param {string} [options.message] - Optional loading message
   * @returns {Function} Stop function to remove loading state
   */
  startLoading(element, options = {}) {
    const { type = 'subtle', delay = 100, message } = options;
    
    // Increment loading count
    const currentCount = this.#loadingCounts.get(element) || 0;
    this.#loadingCounts.set(element, currentCount + 1);
    
    // Only show visual indicator for first load
    if (currentCount === 0) {
      // Delay showing loader to avoid flash for fast responses
      const timerId = setTimeout(() => {
        element.setAttribute('data-loading', type);
        if (message) {
          element.setAttribute('data-loading-message', message);
        }
        this.#loadingElements.add(element);
        this.#timers.delete(element);
      }, delay);
      
      this.#timers.set(element, timerId);
    }
    
    // Return stop function
    return () => {
      this.stopLoading(element);
    };
  }

  /**
   * Stop showing loading state for an element
   * 
   * @param {Element} element - Element to remove loading state from
   */
  stopLoading(element) {
    // Decrement loading count
    const currentCount = this.#loadingCounts.get(element) || 0;
    const newCount = Math.max(0, currentCount - 1);
    this.#loadingCounts.set(element, newCount);
    
    // Only remove visual indicator when count reaches 0
    if (newCount === 0) {
      // Clear pending timer
      const timerId = this.#timers.get(element);
      if (timerId) {
        clearTimeout(timerId);
        this.#timers.delete(element);
      }
      
      // Remove loading attributes
      element.removeAttribute('data-loading');
      element.removeAttribute('data-loading-message');
      this.#loadingElements.delete(element);
      this.#loadingCounts.delete(element);
    }
  }

  /**
   * Stop all loading states
   */
  stopAll() {
    // Clear all timers
    for (const timerId of this.#timers.values()) {
      clearTimeout(timerId);
    }
    
    // Remove all loading states
    for (const element of this.#loadingElements) {
      element.removeAttribute('data-loading');
      element.removeAttribute('data-loading-message');
    }
    
    this.#timers.clear();
    this.#loadingElements.clear();
    this.#loadingCounts.clear();
  }
}

// Create singleton instance
export const loadingStateManager = new LoadingStateManager();

// Clean up on page unload
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    loadingStateManager.stopAll();
  });
}

