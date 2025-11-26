/**
 * Filter Facets Form Component
 * Main orchestrator for the facets form functionality
 */

import { filterSectionRenderer } from "./filter-section-renderer.js";
import { Component } from "@theme/component";
import { FilterUpdateEvent, ThemeEvents } from "@theme/events";
import {
  debounce,
  formatMoney,
  startViewTransition,
  adaptiveDebounce,
} from "@theme/utilities";
import { FilterStateManager } from "./filter-state-manager.js";
import { loadingStateManager } from "./filter-loading-state.js";
import {
  SEARCH_CONFIG,
  DEBOUNCE_CONFIG,
  UI_TIMING,
  DATA_ATTRS,
} from "./filter-constants.js";

/**
 * @typedef {Object} FacetsFormRefs
 * @property {HTMLFormElement} facetsForm - The main facets form element
 * @property {HTMLElement | undefined} facetStatus - The facet status element
 */

/**
 * Handles the main facets form functionality
 * @extends {Component<FacetsFormRefs>}
 */
export class FacetsFormComponent extends Component {
  requiredRefs = ["facetsForm"];

  /**
   * Filter state manager for optimistic updates
   * @type {FilterStateManager}
   */
  #filterStateManager = FilterStateManager.fromURL();

  /**
   * Timestamp of last update for tracking rapid changes
   * @type {number}
   */
  #lastUpdateTime = 0;

  /**
   * Request version counter for detecting stale responses
   * @type {number}
   */
  #requestVersion = 0;

  /**
   * Last processed response version
   * @type {number}
   */
  #lastProcessedVersion = 0;

  /**
   * Track pending render versions
   * @type {Set<number>}
   */
  #pendingRenders = new Set();

  /**
   * Instance ID to prevent cross-instance event pollution
   * @type {string}
   */
  #instanceId = `facets-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;

  /**
   * Track processed render-complete events to prevent duplicates
   * @type {Set<string>}
   */
  #processedEvents = new Set();

  /**
   * Loading stop function
   * @type {Function|null}
   */
  #stopLoading = null;

  /**
   * Immutable snapshot of form state
   * Captured before async operations to prevent race conditions with morphdom
   * @type {Map<string, Object>|null}
   */
  #currentFormSnapshot = null;

  /**
   * Track if the current update is a sort-only change
   * @type {boolean}
   */
  #currentIsSortOnly = false;

  /**
   * Debounced update function with adaptive delays
   * @type {Function & { cancel(): void, flush(): void }}
   */
  #debouncedUpdate = adaptiveDebounce(
    () => {
      this.#updateSection({ isSortOnly: this.#currentIsSortOnly });
    },
    {
      min: DEBOUNCE_CONFIG.MIN_DELAY,
      max: DEBOUNCE_CONFIG.MAX_DELAY,
      threshold: DEBOUNCE_CONFIG.RAPID_CLICK_THRESHOLD,
    },
  );

  connectedCallback() {
    super.connectedCallback();

    // Clear any stale state from morphdom recreation
    this.#pendingRenders.clear();
    this.#processedEvents.clear();
    if (this.#stopLoading) {
      this.#stopLoading();
      this.#stopLoading = null;
    }
    // Reset version counter to avoid conflicts with stale versions
    this.#requestVersion = 0;

    // Listen for section errors
    document.addEventListener("section:error", this.#handleSectionError);
    // Listen for render complete events
    document.addEventListener(
      "section:render-complete",
      this.#handleRenderComplete,
    );
    document.addEventListener("request-queue:empty", this.#handleQueueEmpty);
    // Listen for morph complete events (safety net for race conditions)
    document.addEventListener("morph:complete", this.#handleMorphComplete);
  }

  disconnectedCallback() {
    super.disconnectedCallback();

    // Clear instance state to prevent orphaned versions
    this.#pendingRenders.clear();

    document.removeEventListener("section:error", this.#handleSectionError);
    document.removeEventListener(
      "section:render-complete",
      this.#handleRenderComplete,
    );
    // Flush any pending updates before cleanup
    this.#debouncedUpdate.flush();
    // Cancel any pending updates
    this.#debouncedUpdate.cancel();
    // Stop loading indicator
    if (this.#stopLoading) {
      this.#stopLoading();
      this.#stopLoading = null;
    }
    document.removeEventListener("request-queue:empty", this.#handleQueueEmpty);
    document.removeEventListener("morph:complete", this.#handleMorphComplete);
  }

  /**
   * Captures an immutable snapshot of current form state
   * This snapshot is immune to morphdom race conditions
   * @returns {Map<string, Object>} Snapshot of all form inputs and their values
   */
  #captureFormState() {
    const snapshot = new Map();
    const form = this.refs.facetsForm;
    const formId = form.id;

    // Capture all inputs physically inside the form
    const formInputs = form.querySelectorAll("input, select, textarea");
    formInputs.forEach((input) => {
      if (input.name) {
        const key = `${input.name}_${input.value}`;
        snapshot.set(key, {
          name: input.name,
          value: input.value,
          checked: input.checked || false,
          type: input.type,
        });
      }
    });

    // Capture inputs associated via form attribute (mobile + desktop sorting)
    const mobileFormId = `${formId}-mobile`;
    const desktopFormId = `${formId}-desktop`;
    
    [formId, mobileFormId, desktopFormId].forEach((fid) => {
      const associatedInputs = document.querySelectorAll(`[form="${fid}"]`);
      associatedInputs.forEach((input) => {
        if (
          input.name &&
          (input instanceof HTMLInputElement ||
            input instanceof HTMLSelectElement)
        ) {
          const key = `${input.name}_${input.value}`;
          snapshot.set(key, {
            name: input.name,
            value: input.value,
            checked: input.checked || false,
            type: input.type,
          });
        }
      });
    });

    return snapshot;
  }

  /**
   * Creates URL parameters from form data or snapshot
   * @param {FormData} [formData] - Optional form data to use instead of snapshot
   * @returns {URLSearchParams} The processed URL parameters
   */
  createURLParameters(formData = null) {
    let newParameters = new URLSearchParams();

    // PREFERRED: Use snapshot if available (immune to morphdom race conditions)
    if (this.#currentFormSnapshot && !formData) {
      // Build parameters from immutable snapshot
      this.#currentFormSnapshot.forEach((inputData) => {
        // Skip unchecked checkboxes/radios
        if (
          (inputData.type === "radio" || inputData.type === "checkbox") &&
          !inputData.checked
        ) {
          return;
        }

        // Collect the value
        if (inputData.name && inputData.value) {
          // Use set() for sort_by to avoid duplicates, append() for filters
          if (inputData.name === "sort_by") {
            newParameters.set(inputData.name, inputData.value);
          } else {
            newParameters.append(inputData.name, inputData.value);
          }
        }
      });
    } else {
      // FALLBACK: Use FormData + querySelectorAll for backward compatibility
      const form = this.refs.facetsForm;
      const formId = form.id;

      if (!formData) {
        formData = new FormData(form);
      }

      // Collect inputs physically inside form
      for (const [key, value] of formData.entries()) {
        newParameters.append(key, String(value));
      }

      // Collect inputs associated via form attribute (mobile + desktop)
      const mobileFormId = `${formId}-mobile`;
      const desktopFormId = `${formId}-desktop`;
      
      [formId, mobileFormId, desktopFormId].forEach((fid) => {
        const associatedInputs = document.querySelectorAll(`[form="${fid}"]`);
        associatedInputs.forEach((input) => {
          if (
            input instanceof HTMLInputElement ||
            input instanceof HTMLSelectElement
          ) {
            // Skip unchecked checkboxes/radios
            if (
              (input.type === "radio" || input.type === "checkbox") &&
              !input.checked
            ) {
              return;
            }
            // Collect the value if input has name and value
            if (input.name && input.value) {
              // Use set() for sort_by to avoid duplicates, append() for filters
              if (input.name === "sort_by") {
                newParameters.set(input.name, input.value);
              } else {
                newParameters.append(input.name, input.value);
              }
            }
          }
        });
      });
    }

    if (newParameters.get("filter.v.price.gte") === "")
      newParameters.delete("filter.v.price.gte");
    if (newParameters.get("filter.v.price.lte") === "")
      newParameters.delete("filter.v.price.lte");

    newParameters.delete("page");

    // Preserve existing URL hierarchy_paths parameter
    const currentUrl = new URL(window.location.href);
    const hierarchyParam = currentUrl.searchParams.get(
      "filter.p.m.custom.hierarchy_paths",
    );
    if (
      hierarchyParam &&
      !newParameters.has("filter.p.m.custom.hierarchy_paths")
    ) {
      newParameters.set("filter.p.m.custom.hierarchy_paths", hierarchyParam);
    }

    const searchQuery = this.#getSearchQuery();
    if (searchQuery) newParameters.set(SEARCH_CONFIG.QUERY_PARAM, searchQuery);

    return newParameters;
  }

  /**
   * Gets the search query parameter from the current URL
   * @returns {string} The search query
   */
  #getSearchQuery() {
    const url = new URL(window.location.href);
    return url.searchParams.get(SEARCH_CONFIG.QUERY_PARAM) ?? "";
  }

  get sectionId() {
    const id = this.getAttribute("section-id");
    if (!id) throw new Error("Section ID is required");
    return id;
  }

  /**
   * Updates the URL hash with current filter parameters
   * @param {URLSearchParams} urlParameters - The URL parameters to set
   */
  #updateURLHash(urlParameters) {
    const url = new URL(window.location.href);

    url.search = "";
    for (const [param, value] of urlParameters.entries()) {
      url.searchParams.append(param, value);
    }

    history.pushState(
      { urlParameters: urlParameters.toString() },
      "",
      url.toString(),
    );
  }

  /**
   * Detects if the current change is ONLY a sort_by change (no filter changes)
   * This enables optimizations: skip debounce, skip scroll, skip transitions
   * @param {URLSearchParams} newParams - New URL parameters to check
   * @returns {boolean} True if only sort_by changed
   */
  #isSortOnlyChange(newParams) {
    const currentUrl = new URL(window.location.href);
    const currentParams = currentUrl.searchParams;
    
    // Get all param keys from both old and new
    const allKeys = new Set([
      ...Array.from(currentParams.keys()),
      ...Array.from(newParams.keys())
    ]);
    
    let hasSortChange = false;
    let hasOtherChanges = false;
    
    for (const key of allKeys) {
      const currentValues = currentParams.getAll(key).sort();
      const newValues = newParams.getAll(key).sort();
      
      // Check if values differ
      const valuesDiffer = 
        currentValues.length !== newValues.length ||
        currentValues.some((val, idx) => val !== newValues[idx]);
      
      if (valuesDiffer) {
        if (key === 'sort_by') {
          hasSortChange = true;
        } else if (key !== 'q') { // Ignore search query changes for this check
          hasOtherChanges = true;
        }
      }
    }
    
    // Only a sort change if sort changed AND nothing else changed
    return hasSortChange && !hasOtherChanges;
  }

  /**
   * Extracts filter state from form for instant UI updates
   * @returns {Object} Filter state including active filters and sort option
   */
  #extractFilterState() {
    const formData = new FormData(this.refs.facetsForm);
    const activeFilters = {};
    
    // Get sortBy from main form first
    let sortBy = formData.get("sort_by");
    
    // If not in main form, check mobile and desktop sort forms
    if (!sortBy) {
      const form = this.refs.facetsForm;
      const formId = form.id;
      const mobileFormId = `${formId}-mobile`;
      const desktopFormId = `${formId}-desktop`;
      
      // Check desktop sort (radio inputs)
      const desktopSortInput = document.querySelector(
        `input[form="${desktopFormId}"][name="sort_by"]:checked`
      );
      if (desktopSortInput instanceof HTMLInputElement) {
        sortBy = desktopSortInput.value;
      }
      
      // Check mobile sort (select element)
      if (!sortBy) {
        const mobileSortInput = document.querySelector(
          `select[form="${mobileFormId}"][name="sort_by"]`
        );
        if (mobileSortInput instanceof HTMLSelectElement) {
          sortBy = mobileSortInput.value;
        }
      }
    }

    // Group filter values by param name
    for (const [key, value] of formData.entries()) {
      if (key.startsWith("filter.")) {
        if (!activeFilters[key]) {
          activeFilters[key] = [];
        }
        activeFilters[key].push(value);
      }
    }

    return {
      activeFilters,
      sortBy,
    };
  }

  /**
   * Extracts filter state from URL parameters (for Clear All and direct URL updates)
   * @param {URLSearchParams} urlParams - URL parameters to extract from
   * @returns {Object} Filter state including active filters and sort option
   */
  #extractFilterStateFromURL(urlParams) {
    const activeFilters = {};
    const sortBy = urlParams.get("sort_by");

    // Group filter values by param name
    for (const [key, value] of urlParams.entries()) {
      if (key.startsWith("filter.")) {
        if (!activeFilters[key]) {
          activeFilters[key] = [];
        }
        activeFilters[key].push(value);
      }
    }

    return {
      activeFilters,
      sortBy,
    };
  }

  /**
   * Updates filters with instant feedback, loading states, and debounced network requests
   * True instant feedback - UI updates immediately, network request is debounced
   * 
   * FAST PATH for sort-only changes: skips debounce, scroll, and transitions
   */
  updateFilters = () => {
    this.#requestVersion++;
    const currentVersion = this.#requestVersion;

    // CRITICAL: Capture form state snapshot BEFORE any async operations
    // This creates an immutable snapshot that won't be affected by morphdom race conditions
    this.#currentFormSnapshot = this.#captureFormState();

    const urlParams = this.createURLParameters();
    const filterState = this.#extractFilterState();
    
    // Detect if this is a sort-only change (for optimizations)
    const isSortOnly = this.#isSortOnlyChange(urlParams);

    // INSTANT visual updates (< 16ms)
    // These happen synchronously for zero perceived latency

    // 1. Update URL immediately (browser history)
    this.#updateURLHash(urlParams);

    // 2. Dispatch event for other components (e.g. summary badges) with filter state
    this.dispatchEvent(new FilterUpdateEvent(urlParams, filterState));

    // 3. Commit optimistic state with version
    this.#filterStateManager.commitChanges(urlParams, this.#requestVersion);

    // 4. Conditional scroll - skip for sort-only (users want to stay at current position)
    if (!this.closest("dialog") && !isSortOnly) {
      this.#scrollToTop();
    }

    // FAST PATH for sort-only changes: immediate execution (no debounce)
    // Use 0ms delay for sort-only to ensure loading indicator shows
    if (isSortOnly) {
      this.#beginLoading(currentVersion, undefined, 0);
      this.#updateSection({ isSortOnly: true });
      return;
    }

    // Standard path with normal delay for other changes
    this.#beginLoading(currentVersion);

    // NORMAL PATH: Debounced network request for filter changes
    // Track sort-only state for debounced updates
    this.#currentIsSortOnly = isSortOnly;
    
    // Adaptive: rapid clicks get longer debounce, deliberate clicks get shorter
    this.#debouncedUpdate();
  };

  /**
   * Scrolls to the top of the page smoothly
   * Only scrolls if necessary (user is not already at top)
   */
  #scrollToTop() {
    // Only scroll if user has scrolled down
    if (window.scrollY > UI_TIMING.SCROLL_THRESHOLD) {
      window.scrollTo({
        top: 0,
        behavior: "smooth",
      });
    }
  }

  /**
   * Check if a URL response is likely cached
   * @param {string} url - URL to check
   * @returns {boolean} True if the response is likely cached
   */
  #isResponseLikelyCached(url) {
    // Check if this is a Clear All request (no query params or just the pathname)
    const isClearAllUrl =
      !url.includes("?") || url === window.location.pathname;

    // Check if we've had recent filter activity (cache is warm)
    const hasRecentActivity =
      this.#lastUpdateTime && Date.now() - this.#lastUpdateTime < 5000;

    // Clear All to base URL is often cached, especially after recent filter activity
    return isClearAllUrl && hasRecentActivity;
  }

  /**
   * Starts tracking a loading cycle for the product grid
   * Ensures pending renders and loader state are set synchronously
   * @param {number} version - Request version being processed
   * @param {Element | null} section - Optional section element
   * @param {number} [delay] - Optional delay override for loading indicator
   */
  #beginLoading(
    version,
    section = this.closest(".shopify-section"),
    delay = UI_TIMING.LOADING_DELAY,
  ) {
    if (typeof version !== "number") {
      return;
    }

    // Clear ALL old versions before adding the new one
    // This aggressive approach ensures no orphaned versions remain
    if (this.#pendingRenders.size > 0) {
      this.#pendingRenders.clear();
    }

    this.#pendingRenders.add(version);

    const productGrid = section?.querySelector(".product-grid");
    if (!productGrid) {
      return;
    }

    // Stop any previous indicator before starting a new one
    if (this.#stopLoading) {
      const oldStop = this.#stopLoading;
      this.#stopLoading = null;
      oldStop();
    }

    this.#stopLoading = loadingStateManager.startLoading(productGrid, {
      type: "subtle",
      delay: delay,
    });
  }

  /**
   * Updates the section with optimized view transitions
   * Skip transitions on rapid changes, check version, loading managed by queue
   * @param {Object} [options={}] - Update options
   * @param {boolean} [options.isSortOnly=false] - True if this is a sort-only change
   */
  async #updateSection(options = {}) {
    const { isSortOnly = false } = options;
    const currentVersion = this.#requestVersion;

    try {
      const now = Date.now();
      const timeSinceLastUpdate = now - this.#lastUpdateTime;
      this.#lastUpdateTime = now;

      const hasOpenDrawer = document.querySelector("dialog[open]") !== null;

      // Skip expensive transitions if:
      // - User is rapidly filtering
      // - Inside a dialog
      // - Any drawer is open
      // - Sort-only change (same products, just reordered)
      const useTransition =
        timeSinceLastUpdate > UI_TIMING.VIEW_TRANSITION_MIN_INTERVAL &&
        !this.closest("dialog") &&
        !hasOpenDrawer &&
        !isSortOnly;

      let response;
      if (useTransition) {
        response = await startViewTransition(
          () =>
            filterSectionRenderer.renderSection(this.sectionId, {
              version: currentVersion,
            }),
          ["product-grid"],
        );
      } else {
        response = await filterSectionRenderer.renderSection(this.sectionId, {
          version: currentVersion,
        });
      }

      // Check if this response is stale (newer request already completed)
      if (currentVersion < this.#lastProcessedVersion) {
        return;
      }

      // Update last processed version
      this.#lastProcessedVersion = currentVersion;
    } catch (error) {
      // Re-throw for global error handlers
      throw error;
    }
  }

  /**
   * Handle render complete event - stop loading when all renders are done
   * @param {CustomEvent} event - Render complete event
   */
  #handleRenderComplete = (event) => {
    if (event.detail.sectionId !== this.sectionId) {
      return;
    }

    // Prevent processing the same event multiple times
    const eventKey = `${event.detail.sectionId}-${event.detail.version}-${event.timeStamp}`;
    if (this.#processedEvents.has(eventKey)) {
      return;
    }
    this.#processedEvents.add(eventKey);

    // Only process if this instance is tracking this version
    if (!this.#pendingRenders.has(event.detail.version)) {
      return;
    }

    if (event.detail.version !== undefined) {
      this.#pendingRenders.delete(event.detail.version);
    }

    // Stop loading when all pending renders are complete
    if (this.#pendingRenders.size === 0 && this.#stopLoading) {
      const stopFn = this.#stopLoading;
      this.#stopLoading = null;
      stopFn();
    }
  };

  /**
   * Handle request queue empty events to ensure loaders are cleared
   * @param {CustomEvent} event - Queue empty event
   */
  #handleQueueEmpty = (event) => {
    if (event.detail.sectionId !== this.sectionId) return;

    // Clear loading when queue is empty and no pending renders
    if (this.#pendingRenders.size === 0 && this.#stopLoading) {
      const stopFn = this.#stopLoading;
      this.#stopLoading = null;
      stopFn();
    }
  };

  /**
   * Handle section error events
   * @param {CustomEvent} event - Section error event
   */
  #handleSectionError = (event) => {
    if (event.detail.sectionId !== this.sectionId) return;

    // Remove only the errored version from pending renders
    if (event.detail.version !== undefined) {
      this.#pendingRenders.delete(event.detail.version);
    }

    // Stop loading when all pending renders are complete
    if (this.#pendingRenders.size === 0 && this.#stopLoading) {
      this.#stopLoading();
      this.#stopLoading = null;
    }

    // Rollback optimistic updates
    this.#filterStateManager.rollbackAll();
  };

  /**
   * Handle morph complete events - validates URL matches DOM state
   * Safety net: Self-healing if race condition causes URL corruption
   * @param {CustomEvent} event - Morph complete event
   */
  #handleMorphComplete = (event) => {
    if (event.detail.sectionId !== this.sectionId) return;

    // Re-read form state after morph completes
    const currentFormState = this.#captureFormState();
    const currentURL = new URL(window.location.href);

    // Build expected params from current form state
    const expectedParams = new URLSearchParams();
    currentFormState.forEach((inputData) => {
      // Skip unchecked checkboxes/radios
      if (
        (inputData.type === "radio" || inputData.type === "checkbox") &&
        !inputData.checked
      ) {
        return;
      }

      if (inputData.name && inputData.value) {
        if (inputData.name === "sort_by") {
          expectedParams.set(inputData.name, inputData.value);
        } else {
          expectedParams.append(inputData.name, inputData.value);
        }
      }
    });

    // Check if URL is missing filters that should be present
    let urlIsMissingFilters = false;
    for (const [key, value] of expectedParams.entries()) {
      if (key.startsWith("filter.") || key === "sort_by") {
        const urlValues = currentURL.searchParams.getAll(key);
        if (!urlValues.includes(value)) {
          urlIsMissingFilters = true;
          break;
        }
      }
    }

    // Self-healing: Fix URL if corruption detected
    if (urlIsMissingFilters) {
      // Update URL without triggering another filter update
      const correctedURL = new URL(window.location.href);
      correctedURL.search = "";
      for (const [key, value] of expectedParams.entries()) {
        correctedURL.searchParams.append(key, value);
      }

      // Preserve search query if present
      const searchQuery = currentURL.searchParams.get(
        SEARCH_CONFIG.QUERY_PARAM,
      );
      if (searchQuery) {
        correctedURL.searchParams.set(SEARCH_CONFIG.QUERY_PARAM, searchQuery);
      }

      history.replaceState(
        { urlParameters: correctedURL.searchParams.toString() },
        "",
        correctedURL.toString(),
      );

      // Dispatch event with corrected state
      const filterState = this.#extractFilterStateFromURL(
        correctedURL.searchParams,
      );
      this.dispatchEvent(
        new FilterUpdateEvent(correctedURL.searchParams, filterState),
      );
    }
  };

  /**
   * Updates filters based on a provided URL
   * @param {string} url - The URL to update filters with
   */
  updateFiltersByURL = (url) => {
    this.#requestVersion++;
    const currentVersion = this.#requestVersion;

    const section = this.closest(".shopify-section");

    // INSTANT UI updates (must happen synchronously before any async operations)

    // 1. Update URL immediately
    history.pushState("", "", url);

    // 2. Parse the URL directly
    const newUrl = new URL(url, window.location.origin);
    const urlParams = new URLSearchParams(newUrl.search);

    // 3. Extract filter state from URL params (not form)
    const filterState = this.#extractFilterStateFromURL(urlParams);

    // 4. Dispatch event immediately so UI updates INSTANTLY
    this.dispatchEvent(new FilterUpdateEvent(urlParams, filterState));

    // 5. Update state manager
    this.#filterStateManager.commitChanges(urlParams, this.#requestVersion);

    // Scroll (if needed)
    if (section) {
      const headerHeight = parseInt(
        getComputedStyle(document.body).getPropertyValue("--header-height") ||
          "90",
      );

      const sectionTop = section.getBoundingClientRect().top + window.scrollY;
      const scrollOffset = headerHeight + UI_TIMING.HEADER_SCROLL_OFFSET;
      const targetScrollPosition = Math.max(0, sectionTop - scrollOffset);

      if (
        Math.abs(window.scrollY - targetScrollPosition) >
        UI_TIMING.SCROLL_POSITION_TOLERANCE
      ) {
        window.scrollTo({
          top: targetScrollPosition,
          behavior: "instant",
        });
      }
    }

    // Loading indicator and fetch
    const isLikelyCached = this.#isResponseLikelyCached(url);
    const loadingDelay = isLikelyCached ? 100 : 50;

    this.#beginLoading(currentVersion, section, loadingDelay);

    // Add micro-debounce before calling updateSection
    // This prevents cached responses from completing before loading state initializes
    setTimeout(() => {
      // Check if this request is still current
      if (currentVersion >= this.#requestVersion) {
        this.#updateSection();
      } else {
        // Request was superseded, remove from pending renders
        this.#pendingRenders.delete(currentVersion);
        if (this.#pendingRenders.size === 0 && this.#stopLoading) {
          const stopFn = this.#stopLoading;
          this.#stopLoading = null;
          stopFn();
        }
      }
    }, 0);
  };
}

// Register the component
if (!customElements.get("facets-form-component")) {
  customElements.define("facets-form-component", FacetsFormComponent);
}
