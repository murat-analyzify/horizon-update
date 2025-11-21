import { morph } from '@theme/morph';
import { requestManager } from '@theme/filter-request-manager';

/**
 * FilterSectionRenderer - Specialized renderer for filter sections with versioning support
 * 
 * Completely independent from base section-renderer.js
 * Features:
 * - Version tracking for requests and responses
 * - Integration with RequestManager's queue system
 * - Render completion events with version info
 * - Built-in caching with version awareness
 * - Abort controller management
 */
class FilterSectionRenderer {
  /**
   * Cache for section HTML
   * @type {Map<string, {html: string, version?: number}>}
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
    // Cache initial page sections on load
    if (typeof window !== 'undefined') {
      window.addEventListener('load', () => this.#cachePageSections());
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
    
    // Abort any pending morph for this section
    this.#abortPendingMorph(sectionId);
    
    // Create new abort controller
    const abortController = new AbortController();
    this.#abortControllers.set(sectionId, abortController);
    
    // Get the HTML with version tracking
    const response = await this.getSectionHTML(sectionId, cache, undefined, version);
    
    // Extract data and version from response
    const sectionHTML = response?.data;
    const responseVersion = response?.version;
    
    if (!abortController.signal.aborted && sectionHTML) {
      this.#abortControllers.delete(sectionId);
      
      // Morph the section
      await this.#morphSection(sectionId, sectionHTML);
      
      // Wait for next frame to ensure DOM updates are painted
      await new Promise(resolve => requestAnimationFrame(resolve));
      
      // Dispatch event after morphing is complete
      document.dispatchEvent(new CustomEvent('section:render-complete', {
        detail: { sectionId, version: responseVersion }
      }));
    } else {
      // IMPORTANT: Still dispatch event for aborted or null responses
      // This ensures version tracking stays in sync and loading states are properly cleared
      document.dispatchEvent(new CustomEvent('section:render-complete', {
        detail: { 
          sectionId, 
          version: responseVersion, 
          aborted: abortController.signal.aborted || !sectionHTML 
        }
      }));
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
  async getSectionHTML(sectionId, useCache = true, url = new URL(window.location.href), version) {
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
          return { data: cached.html, version: cached.version || version };
        }
      }
      
      // Create the fetch promise with RequestManager
      const executePromise = requestManager.execute(sectionId, sectionUrl, {
        cache: useCache,
        version,
        sequential: true // Use queue for sequential processing
      });
      
      // Store as pending
      this.#pendingPromises.set(sectionUrl, executePromise);
      
      // Wait for response
      const response = await executePromise;
      
      // Remove from pending
      this.#pendingPromises.delete(sectionUrl);
      
      // Cache successful responses
      if (response && response.data) {
        this.#cache.set(sectionUrl, { 
          html: response.data, 
          version: response.version 
        });
      }
      
      return response;
      
    } catch (error) {
      this.#pendingPromises.delete(sectionUrl);
      
      if (error.name === 'AbortError') {
        // Request was cancelled - this is expected
        return { data: null, version };
      }
      
      // Dispatch error event for UI to handle (include version)
      document.dispatchEvent(new CustomEvent('section:error', {
        detail: { sectionId, error, url: sectionUrl, version }
      }));
      
      // Try to use stale cache as fallback
      const staleCache = this.#cache.get(sectionUrl);
      if (staleCache) {
        return { data: staleCache.html, version: staleCache.version || version };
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
    const fragment = new DOMParser().parseFromString(html, 'text/html');
    const existingElement = document.getElementById(this.#buildSectionSelector(sectionId));
    const newElement = fragment.getElementById(this.#buildSectionSelector(sectionId));
    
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
      const overflowLists = existingElement.querySelectorAll('overflow-list');
      overflowLists.forEach((list) => {
        if ('dispatchEvent' in list) {
          list.dispatchEvent(new CustomEvent('reflow', { 
            detail: { lastVisibleElement: null },
            bubbles: false 
          }));
        }
      });
    });
  }
  
  /**
   * Cache initial page sections
   */
  #cachePageSections() {
    for (const section of document.querySelectorAll('.shopify-section')) {
      const url = this.#buildSectionRenderingURL(section.id);
      if (this.#cache.has(url)) continue;
      if (this.#containsShadowRoot(section)) continue;
      
      this.#cache.set(url, { 
        html: section.outerHTML,
        version: 0 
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
    sectionUrl.searchParams.set('section_id', this.#normalizeSectionId(sectionId));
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
    return sectionId.replace(/^shopify-section-/, '');
  }
  
  /**
   * Checks if an element contains shadow roots
   * @param {Element} element - Element to check
   * @returns {boolean} Whether element contains shadow roots
   */
  #containsShadowRoot(element) {
    return !!element.shadowRoot || Array.from(element.children).some(el => this.#containsShadowRoot(el));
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

// Clean up on page unload
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => {
    filterSectionRenderer.reset();
  });
}