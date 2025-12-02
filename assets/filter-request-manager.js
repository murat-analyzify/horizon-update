/**
 * RequestManager - Handles network requests with abort, retry, and queue management
 * 
 * Features:
 * - Automatic cancellation of stale requests
 * - Retry logic with exponential backoff
 * - Timeout handling
 * - Request versioning to detect stale responses
 * - Request deduplication based on signatures
 * - Sequential processing with queue
 */

export class RequestManager {
  /**
   * Active requests by section ID
   * @type {Map<string, {controller: AbortController, promise: Promise<string>, timestamp: number, version?: number}>}
   */
  #activeRequests = new Map();

  /**
   * Error count per section for circuit breaker pattern
   * @type {Map<string, number>}
   */
  #errorCount = new Map();

  /**
   * Request queue for sequential processing
   * @type {Map<string, Array<{url: string, options: any, resolve: Function, reject: Function, version?: number, signature?: string}>>}
   */
  #requestQueue = new Map();

  /**
   * Currently processing request per section
   * @type {Map<string, boolean>}
   */
  #processingQueue = new Map();

  /**
   * Request signatures for deduplication
   * @type {Map<string, string>}
   */
  #lastRequestSignature = new Map();

  /**
   * Retry configuration
   * @type {{maxRetries: number, backoff: number[]}}
   */
  #retryConfig = {
    maxRetries: 2,
    backoff: [500, 1000] // ms delays for each retry attempt
  };

  /**
   * Request timeout in milliseconds
   * @type {number}
   */
  #timeout = 10000;

  /**
   * Generate a signature for a request URL for deduplication
   * 
   * @param {string} url - URL to generate signature for
   * @returns {string} Request signature
   */
  #generateSignature(url) {
    // Simple signature based on URL params
    // This ensures identical filter states are deduplicated
    const urlObj = new URL(url);
    return urlObj.search;
  }

  /**
   * Execute a fetch request with abort, retry, and queue management
   * 
   * @param {string} sectionId - Unique identifier for the section making the request
   * @param {string} url - URL to fetch
   * @param {Object} [options={}] - Additional options
   * @param {boolean} [options.cache=true] - Whether to use cache
   * @param {number} [options.timeout] - Override default timeout
   * @param {number} [options.version] - Request version for detecting stale responses
   * @param {boolean} [options.sequential=true] - Whether to process requests sequentially
   * @param {'high'|'low'|'auto'} [options.priority] - Fetch priority hint (high for user actions, low for prefetch)
   * @returns {Promise<{data: string|null, version?: number}>} Response object with data and version
   */
  async execute(sectionId, url, options = {}) {
    const { 
      timeout = this.#timeout, 
      version,
      sequential = true,
      priority
    } = options;
    
    // Generate signature for deduplication
    const signature = this.#generateSignature(url);
    
    // Check if this is a duplicate of the last request
    if (signature === this.#lastRequestSignature.get(sectionId)) {
      // If there's already an active request with same signature, return it
      const activeRequest = this.#activeRequests.get(sectionId);
      if (activeRequest && activeRequest.promise) {
        // @ts-ignore - promise might be old format
        return activeRequest.promise;
      }
    }
    
    // Update last signature
    this.#lastRequestSignature.set(sectionId, signature);
    
    if (sequential) {
      // Queue the request for sequential processing
      return this.#queueRequest(sectionId, url, options, version, signature);
    } else {
      // Process immediately (legacy behavior)
      return this.#executeImmediate(sectionId, url, options, version);
    }
  }

  /**
   * Queue a request for sequential processing
   * 
   * @param {string} sectionId - Section identifier
   * @param {string} url - URL to fetch
   * @param {Object} options - Request options
   * @param {number} [version] - Request version
   * @param {string} signature - Request signature
   * @returns {Promise<{data: string|null, version?: number}>} Response promise
   */
  #queueRequest(sectionId, url, options, version, signature = '') {
    return new Promise((resolve, reject) => {
      // Get or create queue for this section
      if (!this.#requestQueue.has(sectionId)) {
        this.#requestQueue.set(sectionId, []);
      }
      
      const queue = this.#requestQueue.get(sectionId);
      
      if (queue) {
        // Check if there's already a queued request with same signature
        const existingIndex = queue.findIndex(req => req.signature === signature);
        if (existingIndex !== -1) {
          // Replace the existing request with newer version
          queue[existingIndex] = { url, options, resolve, reject, version, signature };
        } else {
          // Add to queue
          queue.push({ url, options, resolve, reject, version, signature });
        }
      }
      
      // Process queue if not already processing
      if (!this.#processingQueue.get(sectionId)) {
        this.#processQueue(sectionId);
      }
    });
  }

  /**
   * Check if there are pending requests for a section
   * 
   * @param {string} sectionId - Section identifier
   * @returns {boolean} True if there are pending requests
   */
  hasPendingRequests(sectionId) {
    const queue = this.#requestQueue.get(sectionId);
    const isProcessing = this.#processingQueue.get(sectionId);
    const hasActive = this.#activeRequests.has(sectionId);
    
    return !!(queue?.length || isProcessing || hasActive);
  }

  /**
   * Get the count of pending requests for a section
   * 
   * @param {string} sectionId - Section identifier
   * @returns {number} Number of pending requests
   */
  getPendingCount(sectionId) {
    const queue = this.#requestQueue.get(sectionId);
    const queueCount = queue?.length || 0;
    const activeCount = this.#activeRequests.has(sectionId) ? 1 : 0;
    
    return queueCount + activeCount;
  }

  /**
   * Process the request queue for a section
   * 
   * @param {string} sectionId - Section identifier
   */
  async #processQueue(sectionId) {
    const queue = this.#requestQueue.get(sectionId);
    if (!queue || queue.length === 0) {
      this.#processingQueue.set(sectionId, false);
      
      // Dispatch event when queue is empty
      if (typeof document !== 'undefined') {
        document.dispatchEvent(new CustomEvent('request-queue:empty', {
          detail: { sectionId }
        }));
      }
      return;
    }
    
    this.#processingQueue.set(sectionId, true);
    
    while (queue.length > 0) {
      const request = queue.shift();
      if (!request) break;
      
      try {
        const result = await this.#executeImmediate(
          sectionId, 
          request.url, 
          request.options, 
          request.version
        );
        request.resolve(result);
      } catch (error) {
        request.reject(error);
      }
    }
    
    this.#processingQueue.set(sectionId, false);
    
    // Check if truly empty now and dispatch event
    if (!this.hasPendingRequests(sectionId)) {
      if (typeof document !== 'undefined') {
        document.dispatchEvent(new CustomEvent('request-queue:empty', {
          detail: { sectionId }
        }));
      }
    }
  }

  /**
   * Execute a request immediately
   * 
   * @param {string} sectionId - Section identifier
   * @param {string} url - URL to fetch
   * @param {Object} [options] - Request options
   * @param {number} [options.timeout] - Timeout override
   * @param {'high'|'low'|'auto'} [options.priority] - Fetch priority hint
   * @param {number} [version] - Request version
   * @returns {Promise<{data: string|null, version?: number}>} Response object
   */
  async #executeImmediate(sectionId, url, options = {}, version) {
    const { timeout = this.#timeout, priority } = options;
    
    // Cancel any existing request for this section
    this.#cancelActive(sectionId);
    
    // Create new AbortController
    const controller = new AbortController();
    
    // Create fetch promise with timeout and priority
    const fetchPromise = this.#fetchWithRetry(url, {
      signal: controller.signal,
      timeout,
      priority
    }, 0);
    
    // Track active request with version
    this.#activeRequests.set(sectionId, {
      controller,
      promise: fetchPromise,
      timestamp: Date.now(),
      version
    });
    
    try {
      const result = await fetchPromise;
      
      // Reset error count on success
      this.#errorCount.delete(sectionId);
      
      return { data: result, version };
    } catch (error) {
      if (error.name === 'AbortError') {
        // Request was cancelled - this is expected behavior
        return { data: null, version };
      }
      
      // Track error for circuit breaker
      const currentErrors = this.#errorCount.get(sectionId) || 0;
      this.#errorCount.set(sectionId, currentErrors + 1);
      
      throw error;
    } finally {
      // Clean up active request
      this.#activeRequests.delete(sectionId);
    }
  }

  /**
   * Cancel active request for a section
   * 
   * @param {string} sectionId - Section identifier
   */
  #cancelActive(sectionId) {
    const activeRequest = this.#activeRequests.get(sectionId);
    if (activeRequest) {
      activeRequest.controller.abort();
      
      // Catch the AbortError from the cancelled promise to prevent unhandled rejection
      activeRequest.promise.catch(error => {
        if (error.name === 'AbortError') {
          // Expected - request was cancelled, silently ignore
          return null;
        }
        // Re-throw other errors
        throw error;
      });
      
      this.#activeRequests.delete(sectionId);
    }
  }

  /**
   * Fetch with retry logic and exponential backoff
   * 
   * @param {string} url - URL to fetch
   * @param {{signal: AbortSignal, timeout: number, priority?: 'high'|'low'|'auto'}} options - Fetch options
   * @param {number} attempt - Current attempt number
   * @returns {Promise<string>} Response text
   */
  async #fetchWithRetry(url, options, attempt) {
    const { signal, timeout, priority } = options;
    
    try {
      // Create timeout promise
      const timeoutPromise = new Promise((_, reject) => {
        setTimeout(() => {
          reject(new Error('Request timeout'));
        }, timeout);
      });
      
      // Build fetch options with priority hint
      const fetchOptions = { signal };
      if (priority) {
        fetchOptions.priority = priority;
      }
      
      // Race between fetch and timeout
      const response = await Promise.race([
        fetch(url, fetchOptions),
        timeoutPromise
      ]);
      
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
      
      return await response.text();
      
    } catch (error) {
      // Don't retry if aborted
      if (error.name === 'AbortError' || signal?.aborted) {
        throw error;
      }
      
      // Retry logic
      if (attempt < this.#retryConfig.maxRetries) {
        const delay = this.#retryConfig.backoff[attempt] || 1000;
        
        // Wait for backoff delay
        await new Promise(resolve => setTimeout(resolve, delay));
        
        // Check if aborted during delay
        if (signal?.aborted) {
          throw new DOMException('Aborted', 'AbortError');
        }
        
        // Retry
        return this.#fetchWithRetry(url, options, attempt + 1);
      }
      
      // Max retries exceeded
      throw error;
    }
  }

  /**
   * Reset all state and cancel active requests
   */
  reset() {
    // Cancel all active requests
    for (const [sectionId] of this.#activeRequests) {
      this.#cancelActive(sectionId);
    }
    
    // Reject all queued requests
    for (const [sectionId, queue] of this.#requestQueue) {
      for (const request of queue) {
        request.reject(new DOMException('Reset', 'AbortError'));
      }
    }
    
    this.#activeRequests.clear();
    this.#errorCount.clear();
    this.#requestQueue.clear();
    this.#processingQueue.clear();
    this.#lastRequestSignature.clear();
  }
}

// Create singleton instance
export const requestManager = new RequestManager();

// Clean up on page unload
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    requestManager.reset();
  });
  
  // Export for debugging
  // @ts-ignore
  window.requestManager = requestManager;
}

