import { morph } from "@theme/morph";
import { requestManager } from "./filter-request-manager.js";
import { CACHE_CONFIG } from "./filter-constants.js";

/**
 * @typedef {Object} CacheEntry
 * @property {string} html - Cached HTML content
 * @property {number} [version] - Request version
 * @property {number} timestamp - When entry was created
 * @property {number} lastAccessed - When entry was last accessed
 * @property {number} hitCount - Number of times entry was accessed
 */

/**
 * FilterSectionRenderer - Specialized renderer for filter sections with versioning support
 *
 * Completely independent from base section-renderer.js
 * Features:
 * - Version tracking for requests and responses
 * - Integration with RequestManager's queue system
 * - Render completion events with version info
 * - LRU cache with TTL and size limits
 * - Abort controller management
 */
class FilterSectionRenderer {
  /**
   * Cache for section HTML with LRU and TTL
   * @type {Map<string, CacheEntry>}
   */
  #cache = new Map();

  /**
   * Abort controllers by section ID
   * @type {Map<string, AbortController>}
   */
  #abortControllers = new Map();

  /**
   * Pending promises to avoid duplicate requests
   * @type {Map<string, Promise<{data: string|null, version?: number}>>}
   */
  #pendingPromises = new Map();

  constructor() {
    // Restore cache from sessionStorage on load
    if (typeof window !== "undefined") {
      this.#restoreCacheFromStorage();
      window.addEventListener("load", () => {
        this.#cachePageSections();
        // Warm cache with popular filter states on idle
        this.#warmCache();
      });
    }
  }

  /**
   * Warm cache with popular filter states
   * Prefetches likely next filter states on idle for instant interactions
   */
  #warmCache() {
    // Only warm cache if on a collection page
    const isCollectionPage =
      window.location.pathname.includes("/collections/");
    if (!isCollectionPage) return;

    // Use requestIdleCallback to avoid impacting page load
    const warmCacheTask = () => {
      const sections = document.querySelectorAll(".shopify-section");
      sections.forEach((section) => {
        // Only warm cache for sections with filters
        if (!section.querySelector("facets-form-component")) return;

        const sectionId = section.id;

        // Prefetch base collection URL (Clear All destination)
        const baseUrl = new URL(
          window.location.pathname,
          window.location.origin,
        );
        const currentParams = new URL(window.location.href).searchParams;
        const searchQuery = currentParams.get("q");
        if (searchQuery) {
          baseUrl.searchParams.set("q", searchQuery);
        }

        this.getSectionHTML(sectionId, true, baseUrl).catch(() => {
          // Ignore errors - cache warming is optional
        });

        // Prefetch with common sort options if not already sorted
        if (!currentParams.has("sort_by")) {
          const commonSorts = ["price-ascending", "best-selling"];
          commonSorts.forEach((sortValue, index) => {
            // Stagger prefetch to avoid overwhelming network
            setTimeout(
              () => {
                const sortUrl = new URL(baseUrl);
                sortUrl.searchParams.set("sort_by", sortValue);

                this.getSectionHTML(sectionId, true, sortUrl).catch(() => {
                  // Ignore errors
                });
              },
              index * 500,
            ); // 500ms between each prefetch
          });
        }
      });
    };

    // Use requestIdleCallback if available, otherwise setTimeout
    if (typeof requestIdleCallback !== "undefined") {
      requestIdleCallback(warmCacheTask, { timeout: 2000 });
    } else {
      setTimeout(warmCacheTask, 2000);
    }
  }

  /**
   * Check if a cache entry is stale based on TTL
   * @param {CacheEntry} entry - Cache entry to check
   * @returns {boolean} True if entry is stale
   */
  #isCacheStale(entry) {
    const now = Date.now();
    return now - entry.timestamp > CACHE_CONFIG.TTL;
  }

  /**
   * Evict least recently used entries when cache exceeds max size
   */
  #evictLRU() {
    if (this.#cache.size <= CACHE_CONFIG.MAX_ENTRIES) return;

    // Sort by lastAccessed (ascending) to find LRU entries
    const entries = Array.from(this.#cache.entries()).sort(
      (a, b) => a[1].lastAccessed - b[1].lastAccessed,
    );

    // Remove oldest entries until we're under the limit
    const toRemove = this.#cache.size - CACHE_CONFIG.MAX_ENTRIES;
    for (let i = 0; i < toRemove && i < entries.length; i++) {
      const entry = entries[i];
      if (entry) {
        this.#cache.delete(entry[0]);
      }
    }
  }

  /**
   * Update cache entry access time
   * @param {string} key - Cache key
   * @param {CacheEntry} entry - Cache entry
   */
  #updateCacheAccess(key, entry) {
    entry.lastAccessed = Date.now();
    entry.hitCount = (entry.hitCount || 0) + 1;
    this.#cache.set(key, entry);
  }

  /**
   * Persist top cache entries to sessionStorage
   * Saves top 10 most-used entries for cross-page performance
   * Public method for access from event listeners
   */
  persistCacheToStorage() {
    try {
      // Get top 10 entries by hit count
      const entries = Array.from(this.#cache.entries())
        .filter(([_, entry]) => !this.#isCacheStale(entry))
        .sort((a, b) => (b[1].hitCount || 0) - (a[1].hitCount || 0))
        .slice(0, 10);

      const cacheData = entries.map(([key, entry]) => ({
        key,
        html: entry.html,
        version: entry.version,
        timestamp: entry.timestamp,
        lastAccessed: entry.lastAccessed,
        hitCount: entry.hitCount,
      }));

      sessionStorage.setItem(
        "filter-section-cache",
        JSON.stringify(cacheData),
      );
    } catch (error) {
      // Silently fail if quota exceeded or other storage errors
      // Cache will still work in-memory
    }
  }

  /**
   * Restore cache from sessionStorage
   * Loads previously cached entries for better performance
   */
  #restoreCacheFromStorage() {
    try {
      const stored = sessionStorage.getItem("filter-section-cache");
      if (!stored) return;

      const cacheData = JSON.parse(stored);
      if (!Array.isArray(cacheData)) return;

      const now = Date.now();
      for (const item of cacheData) {
        // Skip if entry is too old (beyond TTL)
        if (now - item.timestamp > CACHE_CONFIG.TTL) continue;

        this.#cache.set(item.key, {
          html: item.html,
          version: item.version,
          timestamp: item.timestamp,
          lastAccessed: item.lastAccessed,
          hitCount: item.hitCount,
        });
      }
    } catch (error) {
      // Silently fail on parse errors or corrupted data
      // Fresh cache will be built normally
    }
  }

  /**
   * Renders a section with version tracking
   * @param {string} sectionId - The section ID
   * @param {Object} [options] - The options
   * @param {boolean} [options.cache] - Whether to use the cache
   * @param {number} [options.version] - Request version for tracking
   * @returns {Promise<string|null>} The rendered section HTML or null if aborted
   */
  async renderSection(sectionId, options = {}) {
    const { cache = !window.Shopify?.designMode, version } = options;

    this.#abortPendingMorph(sectionId);

    const abortController = new AbortController();
    this.#abortControllers.set(sectionId, abortController);
    const response = await this.getSectionHTML(
      sectionId,
      cache,
      undefined,
      version,
    );

    const sectionHTML = response?.data;
    const responseVersion = response?.version;

    if (!abortController.signal.aborted && sectionHTML) {
      this.#abortControllers.delete(sectionId);

      await this.#morphSection(sectionId, sectionHTML);

      // Wait for next frame to ensure DOM updates are painted
      await new Promise((resolve) => requestAnimationFrame(resolve));
      document.dispatchEvent(
        new CustomEvent("section:render-complete", {
          detail: { sectionId, version: responseVersion },
        }),
      );
    } else {
      // IMPORTANT: Still dispatch event for aborted or null responses
      // This ensures version tracking stays in sync and loading states are properly cleared
      document.dispatchEvent(
        new CustomEvent("section:render-complete", {
          detail: {
            sectionId,
            version: responseVersion,
            aborted: abortController.signal.aborted || !sectionHTML,
          },
        }),
      );
    }

    return sectionHTML;
  }

  /**
   * Gets the HTML for a section with version tracking
   * @param {string} sectionId - The section ID
   * @param {boolean} useCache - Whether to use the cache
   * @param {URL} [url] - The URL to render the section for
   * @param {number} [version] - Request version for tracking
   * @returns {Promise<{data: string|null, version?: number}>} The response with data and version
   */
  async getSectionHTML(
    sectionId,
    useCache = true,
    url = new URL(window.location.href),
    version,
  ) {
    const sectionUrl = this.#buildSectionRenderingURL(sectionId, url);

    try {
      // Check pending promises first to avoid duplicate requests
      const pendingPromise = this.#pendingPromises.get(sectionUrl);
      if (pendingPromise) {
        return pendingPromise;
      }

      // Check cache
      if (useCache) {
        const cached = this.#cache.get(sectionUrl);
        if (cached) {
          // Check if cache is stale (TTL expired)
          if (this.#isCacheStale(cached)) {
            this.#cache.delete(sectionUrl);
          } else {
            // Update access time for LRU tracking
            this.#updateCacheAccess(sectionUrl, cached);
            // FIX: Always use the request version, not the stale cached version
            // This ensures version tracking stays synchronized with #pendingRenders
            return { data: cached.html, version: version };
          }
        }
      }

      // Determine priority based on whether this is a prefetch or user action
      // User actions (with version) get high priority, prefetch gets low
      const priority = version !== undefined ? 'high' : 'low';
      
      // Create the fetch promise with RequestManager
      const executePromise = requestManager.execute(sectionId, sectionUrl, {
        cache: useCache,
        version,
        sequential: true, // Use queue for sequential processing
        priority, // Prioritize user-initiated requests over prefetch
      });

      this.#pendingPromises.set(sectionUrl, executePromise);

      const response = await executePromise;

      this.#pendingPromises.delete(sectionUrl);

      // Cache successful responses
      if (response && response.data) {
        const now = Date.now();
        this.#cache.set(sectionUrl, {
          html: response.data,
          version: version, // FIX: Store the request version, not response version
          timestamp: now,
          lastAccessed: now,
          hitCount: 0,
        });
        
        // Evict old entries if cache is full
        this.#evictLRU();
        
        // Persist top entries to sessionStorage for cross-page performance
        this.persistCacheToStorage();
      }

      return response;
    } catch (error) {
      this.#pendingPromises.delete(sectionUrl);

      if (error.name === "AbortError") {
        // Request was cancelled - this is expected
        return { data: null, version };
      }

      // Dispatch error event for UI to handle (include version)
      document.dispatchEvent(
        new CustomEvent("section:error", {
          detail: { sectionId, error, url: sectionUrl, version },
        }),
      );

      // Try to use stale cache as fallback
      const staleCache = this.#cache.get(sectionUrl);
      if (staleCache) {
        return {
          data: staleCache.html,
          version: version, // FIX: Always use request version for consistency
        };
      }

      // Return null with version if nothing worked
      return { data: null, version };
    }
  }

  /**
   * Abort pending morph for a section
   * @param {string} sectionId - Section ID
   */
  #abortPendingMorph(sectionId) {
    const existingController = this.#abortControllers.get(sectionId);
    if (existingController) {
      existingController.abort();
      this.#abortControllers.delete(sectionId);
    }
  }

  /**
   * Morphs the section with new HTML
   * @param {string} sectionId - Section ID
   * @param {string} html - New HTML content
   */
  async #morphSection(sectionId, html) {
    const fragment = new DOMParser().parseFromString(html, "text/html");
    const existingElement = document.getElementById(
      this.#buildSectionSelector(sectionId),
    );
    const newElement = fragment.getElementById(
      this.#buildSectionSelector(sectionId),
    );

    if (!existingElement) {
      throw new Error(`Section ${sectionId} not found`);
    }

    if (!newElement) {
      throw new Error(`Section ${sectionId} not found in response`);
    }

    // Morph the elements
    morph(existingElement, newElement);

    // Trigger reflow for overflow-list components
    requestAnimationFrame(() => {
      const overflowLists = existingElement.querySelectorAll("overflow-list");
      overflowLists.forEach((list) => {
        if ("dispatchEvent" in list) {
          list.dispatchEvent(
            new CustomEvent("reflow", {
              detail: { lastVisibleElement: null },
              bubbles: false,
            }),
          );
        }
      });
    });
  }

  /**
   * Cache initial page sections
   */
  #cachePageSections() {
    const now = Date.now();
    for (const section of document.querySelectorAll(".shopify-section")) {
      const url = this.#buildSectionRenderingURL(section.id);
      if (this.#cache.has(url)) continue;
      if (this.#containsShadowRoot(section)) continue;

      this.#cache.set(url, {
        html: section.outerHTML,
        version: 0,
        timestamp: now,
        lastAccessed: now,
        hitCount: 0,
      });
    }
  }

  /**
   * Builds a section rendering URL
   * @param {string} sectionId - The section ID
   * @param {URL} [url] - The URL to render the section for
   * @returns {string} The section rendering URL
   */
  #buildSectionRenderingURL(sectionId, url = new URL(window.location.href)) {
    const sectionUrl = new URL(url);
    sectionUrl.searchParams.set(
      "section_id",
      this.#normalizeSectionId(sectionId),
    );
    sectionUrl.searchParams.sort();
    return sectionUrl.toString();
  }

  /**
   * Builds a section selector
   * @param {string} sectionId - The section ID
   * @returns {string} The section selector
   */
  #buildSectionSelector(sectionId) {
    return `shopify-section-${sectionId}`;
  }

  /**
   * Normalizes a section ID
   * @param {string} sectionId - The section ID
   * @returns {string} The normalized section ID
   */
  #normalizeSectionId(sectionId) {
    return sectionId.replace(/^shopify-section-/, "");
  }

  /**
   * Checks if an element contains shadow roots
   * @param {Element} element - Element to check
   * @returns {boolean} Whether element contains shadow roots
   */
  #containsShadowRoot(element) {
    return (
      !!element.shadowRoot ||
      Array.from(element.children).some((el) => this.#containsShadowRoot(el))
    );
  }

  /**
   * Clear all caches and abort pending operations
   */
  reset() {
    // Abort all pending morphs
    for (const [sectionId, controller] of this.#abortControllers) {
      controller.abort();
    }
    this.#abortControllers.clear();

    // Clear caches
    this.#cache.clear();
    this.#pendingPromises.clear();
  }
}

// Export singleton instance
export const filterSectionRenderer = new FilterSectionRenderer();

// Persist cache before page unload
if (typeof window !== "undefined") {
  window.addEventListener("beforeunload", () => {
    // Save cache one last time before unload
    filterSectionRenderer.persistCacheToStorage();
    filterSectionRenderer.reset();
  });
}
