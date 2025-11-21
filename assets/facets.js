import { filterSectionRenderer } from '@theme/filter-section-renderer';
import { Component } from '@theme/component';
import { FilterUpdateEvent, ThemeEvents } from '@theme/events';
import { debounce, formatMoney, startViewTransition, adaptiveDebounce } from '@theme/utilities';
import { FilterStateManager } from '@theme/filter-state-manager';
import { loadingStateManager } from '@theme/filter-loading-state';
import { requestManager } from '@theme/filter-request-manager';

/**
 * Search query parameter.
 * @type {string}
 */
const SEARCH_QUERY = 'q';

/**
 * Debounce timing configuration
 */
const DEBOUNCE_MIN_DELAY = 200;
const DEBOUNCE_MAX_DELAY = 400;
const RAPID_CLICK_THRESHOLD = 1000;

/**
 * UI timing constants
 */
const LOADING_DELAY = 100;
const VIEW_TRANSITION_MIN_INTERVAL = 500;
const SCROLL_THRESHOLD = 100;
const SCROLL_POSITION_TOLERANCE = 5;
const HEADER_SCROLL_OFFSET = 20;

/**
 * Prefetch configuration
 */
const PREFETCH_VIEWPORT_MARGIN = '50px';
const PREFETCH_FILTERS_COUNT = 3;

/**
 * Handles the main facets form functionality
 *
 * @typedef {Object} FacetsFormRefs
 * @property {HTMLFormElement} facetsForm - The main facets form element
 * @property {HTMLElement | undefined} facetStatus - The facet status element
 *
 * @extends {Component<FacetsFormRefs>}
 */
class FacetsFormComponent extends Component {
  requiredRefs = ['facetsForm'];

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
   * Loading stop function
   * @type {Function|null}
   */
  #stopLoading = null;

  /**
   * Debounced update function with adaptive delays
   * @type {Function & { cancel(): void, flush(): void }}
   */
  #debouncedUpdate = adaptiveDebounce(() => {
    this.#updateSection();
  }, { min: DEBOUNCE_MIN_DELAY, max: DEBOUNCE_MAX_DELAY, threshold: RAPID_CLICK_THRESHOLD });

  connectedCallback() {
    super.connectedCallback();
    // Listen for section errors
    document.addEventListener('section:error', this.#handleSectionError);
    // Listen for render complete events
    document.addEventListener('section:render-complete', this.#handleRenderComplete);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener('section:error', this.#handleSectionError);
    document.removeEventListener('section:render-complete', this.#handleRenderComplete);
    // Flush any pending updates before cleanup
    this.#debouncedUpdate.flush();
    // Cancel any pending updates
    this.#debouncedUpdate.cancel();
    // Stop loading indicator
    if (this.#stopLoading) {
      this.#stopLoading();
    }
  }

  /**
   * Creates URL parameters from form data
   * @param {FormData} [formData] - Optional form data to use instead of the main form
   * @returns {URLSearchParams} The processed URL parameters
   */
  createURLParameters(formData = new FormData(this.refs.facetsForm)) {
    let newParameters = new URLSearchParams();
    for (const [key, value] of formData.entries()) {
      newParameters.append(key, String(value));
    }

    if (newParameters.get('filter.v.price.gte') === '') newParameters.delete('filter.v.price.gte');
    if (newParameters.get('filter.v.price.lte') === '') newParameters.delete('filter.v.price.lte');

    newParameters.delete('page');

    // Mevcut URL'deki hierarchy_paths parametresini koru
    const currentUrl = new URL(window.location.href);
    const hierarchyParam = currentUrl.searchParams.get('filter.p.m.custom.hierarchy_paths');
    if (hierarchyParam && !newParameters.has('filter.p.m.custom.hierarchy_paths')) {
      newParameters.set('filter.p.m.custom.hierarchy_paths', hierarchyParam);
    }

    const searchQuery = this.#getSearchQuery();
    if (searchQuery) newParameters.set(SEARCH_QUERY, searchQuery);

    return newParameters;
  }

  /**
   * Gets the search query parameter from the current URL
   * @returns {string} The search query
   */
  #getSearchQuery() {
    const url = new URL(window.location.href);
    return url.searchParams.get(SEARCH_QUERY) ?? '';
  }

  get sectionId() {
    const id = this.getAttribute('section-id');
    if (!id) throw new Error('Section ID is required');
    return id;
  }

  /**
   * Updates the URL hash with current filter parameters
   * @param {URLSearchParams} urlParameters - The URL parameters to set
   */
  #updateURLHash(urlParameters) {
    const url = new URL(window.location.href);

    url.search = '';
    for (const [param, value] of urlParameters.entries()) {
      url.searchParams.append(param, value);
    }

    history.pushState({ urlParameters: urlParameters.toString() }, '', url.toString());
  }

  /**
   * Updates filters with instant feedback, loading states, and debounced network requests
   * NEW: True instant feedback - UI updates immediately, network request is debounced
   */
  updateFilters = () => {
    // Increment version for this update
    this.#requestVersion++;
    const currentVersion = this.#requestVersion;
    
    // Create URL params ONCE
    const urlParams = this.createURLParameters();
    
    // Phase 1: INSTANT visual updates (< 16ms)
    // These happen synchronously for zero perceived latency
    
    // 1.1. Update URL immediately (browser history)
    this.#updateURLHash(urlParams);
    
    // 1.2. Dispatch event for other components (e.g. summary badges)
    this.dispatchEvent(new FilterUpdateEvent(urlParams));
    
    // 1.3. Commit optimistic state with version
    this.#filterStateManager.commitChanges(urlParams, this.#requestVersion);
    
    // 1.4. Instant scroll (no debounce for UX)
    if (!this.closest('dialog')) {
      this.#scrollToTop();
    }
    
    // Phase 2: Start loading indicator (delayed to avoid flash)
    // Apply to actual product grid list only (NOT the container which includes filters)
    const section = this.closest('.shopify-section');
    const productGrid = section?.querySelector('.product-grid');
    
    if (productGrid) {
      // Stop previous loading indicator if any
      if (this.#stopLoading) {
        this.#stopLoading();
      }
      // Start new loading indicator
      this.#stopLoading = loadingStateManager.startLoading(productGrid, {
        type: 'subtle',
        delay: LOADING_DELAY
      });
    }
    
    // Phase 3: Debounced network request
    // Adaptive: rapid clicks get longer debounce, deliberate clicks get shorter
    this.#debouncedUpdate();
  };

  /**
   * Scrolls to the top of the page smoothly
   * Only scrolls if necessary (user is not already at top)
   */
  #scrollToTop() {
    // Only scroll if user has scrolled down
    if (window.scrollY > SCROLL_THRESHOLD) {
      window.scrollTo({
        top: 0,
        behavior: 'smooth'
      });
    }
  }

  /**
   * Updates the section with optimized view transitions
   * NEW: Skip transitions on rapid changes, check version, loading managed by queue
   */
  async #updateSection() {
    // Capture current version for this update
    const currentVersion = this.#requestVersion;
    
    // Track this version as pending render when we actually start processing it
    // Only add if not already tracked (e.g., from updateFiltersByURL)
    if (!this.#pendingRenders.has(currentVersion)) {
      this.#pendingRenders.add(currentVersion);
    }
    
    try {
      const now = Date.now();
      const timeSinceLastUpdate = now - this.#lastUpdateTime;
      this.#lastUpdateTime = now;
      
      // Check if drawer is open (any drawer)
      const hasOpenDrawer = document.querySelector('dialog[open]') !== null;
      
      // Skip expensive transitions if:
      // - User is rapidly filtering
      // - Inside a dialog
      // - Any drawer is open
      const useTransition = timeSinceLastUpdate > VIEW_TRANSITION_MIN_INTERVAL && 
                           !this.closest('dialog') && 
                           !hasOpenDrawer;

      let response;
      if (useTransition) {
        response = await startViewTransition(() => 
          filterSectionRenderer.renderSection(this.sectionId, { version: currentVersion }), 
          ['product-grid']
        );
      } else {
        response = await filterSectionRenderer.renderSection(this.sectionId, { version: currentVersion });
      }
      
      // Check if this response is stale (newer request already completed)
      if (currentVersion < this.#lastProcessedVersion) {
        // This response is stale, ignore it
        return;
      }
      
      // Update last processed version
      this.#lastProcessedVersion = currentVersion;
      
      // Don't stop loading here - let queue empty event handle it
      // This ensures loading stays active if more requests are queued
    } catch (error) {
      // Only stop loading on error if no more requests pending
      // The queue empty event will handle this properly
      // Re-throw for global error handlers
      throw error;
    }
  }

  /**
   * Handle render complete event - stop loading when all renders are done
   * @param {CustomEvent} event - Render complete event
   */
  #handleRenderComplete = (event) => {
    if (event.detail.sectionId !== this.sectionId) return;
    
    // Remove this version from pending renders
    if (event.detail.version !== undefined) {
      this.#pendingRenders.delete(event.detail.version);
    }
    
    // Check if all renders are complete and no more requests pending
    const allRendersComplete = this.#pendingRenders.size === 0;
    const noRequestsPending = !requestManager.hasPendingRequests(this.sectionId);
    
    // Stop loading indicator only when everything is truly done
    if (allRendersComplete && noRequestsPending && this.#stopLoading) {
      this.#stopLoading();
      this.#stopLoading = null;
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
    
    // Check if all renders are complete and no more requests pending
    const allRendersComplete = this.#pendingRenders.size === 0;
    const noRequestsPending = !requestManager.hasPendingRequests(this.sectionId);
    
    // Only stop loading if everything is done
    if (allRendersComplete && noRequestsPending && this.#stopLoading) {
      this.#stopLoading();
      this.#stopLoading = null;
    }
    
    // Rollback optimistic updates
    this.#filterStateManager.rollbackAll();
  };

  /**
   * Updates filters based on a provided URL
   * @param {string} url - The URL to update filters with
   */
  updateFiltersByURL = (url) => {
    // Increment version for this update
    this.#requestVersion++;
    const currentVersion = this.#requestVersion;
    
    // Track this version as pending render (IMPORTANT for Clear All)
    this.#pendingRenders.add(currentVersion);
    
    const section = this.closest('.shopify-section');
    
    if (section) {
      // Get dynamic header height value
      const headerHeight = parseInt(
        getComputedStyle(document.body).getPropertyValue('--header-height') || '90'
      );
      
      const sectionTop = section.getBoundingClientRect().top + window.scrollY;
      const scrollOffset = headerHeight + HEADER_SCROLL_OFFSET;
      const targetScrollPosition = Math.max(0, sectionTop - scrollOffset);
      
      // Scroll instantly if scrolling is needed
      if (Math.abs(window.scrollY - targetScrollPosition) > SCROLL_POSITION_TOLERANCE) {
        window.scrollTo({
          top: targetScrollPosition,
          behavior: 'instant'
        });
      }
    }
    
    // Perform updates independently of scrolling
    history.pushState('', '', url);
    const urlParams = this.createURLParameters();
    this.dispatchEvent(new FilterUpdateEvent(urlParams));
    
    // Update state manager with new params and version
    this.#filterStateManager.commitChanges(urlParams, this.#requestVersion);
    
    // Add loading state for Clear All action (same as regular filter updates)
    const productGrid = section?.querySelector('.product-grid');
    if (productGrid) {
      // Stop previous loading indicator if any
      if (this.#stopLoading) {
        this.#stopLoading();
      }
      // Start new loading indicator
      this.#stopLoading = loadingStateManager.startLoading(productGrid, {
        type: 'subtle',
        delay: LOADING_DELAY
      });
    }
    
    // Call update section directly (not debounced for Clear All)
    this.#updateSection();
  }
  
}

if (!customElements.get('facets-form-component')) {
  customElements.define('facets-form-component', FacetsFormComponent);
}

/**
 * @typedef {Object} FacetInputsRefs
 * @property {HTMLInputElement[]} facetInputs - The facet input elements
 */

/**
 * Handles individual facet input functionality
 * @extends {Component<FacetInputsRefs>}
 */
class FacetInputsComponent extends Component {
  /**
   * IntersectionObserver for prefetch logic
   * @type {IntersectionObserver | null}
   */
  #prefetchObserver = null;
  
  /**
   * Cached form element reference
   * @type {HTMLFormElement | null}
   */
  #formElement = null;

  get sectionId() {
    const id = this.closest('.shopify-section')?.id;
    if (!id) throw new Error('FacetInputs component must be a child of a section');
    return id;
  }

  connectedCallback() {
    super.connectedCallback();
    // Cache form reference
    this.#formElement = this.closest('form');
    // Setup predictive prefetch when component loads
    this.#setupPredictivePrefetch();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    // Clean up observer
    if (this.#prefetchObserver) {
      this.#prefetchObserver.disconnect();
      this.#prefetchObserver = null;
    }
  }

  /**
   * Updates filters and the selected facet summary
   * Optimistic UI: Summary updates immediately for instant feedback
   */
  updateFilters() {
    const facetsForm = this.closest('facets-form-component');

    if (!(facetsForm instanceof FacetsFormComponent)) return;

    // 1. Update visual summary FIRST (instant feedback)
    this.#updateSelectedFacetSummary();
    
    // 2. Then trigger filter update (non-blocking)
    facetsForm.updateFilters();
  }

  /**
   * Handles keydown events for the facets form
   * @param {KeyboardEvent} event - The keydown event
   */
  handleKeyDown(event) {
    if (!(event.target instanceof HTMLElement)) return;
    const closestInput = event.target.querySelector('input');

    if (!(closestInput instanceof HTMLInputElement)) return;

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      closestInput.checked = !closestInput.checked;
      this.updateFilters();
    }
  }

  /**
   * Handles mouseover events on facet labels
   * Prefetches the page for faster response when user actually clicks
   * OPTIMIZED: Reduced delay from 150ms to 100ms for faster prefetch
   * @param {MouseEvent} event - The mouseover event
   */
  prefetchPage = debounce((event) => {
    if (!(event.target instanceof HTMLElement)) return;

    const form = this.#formElement;
    if (!form) return;

    const formData = new FormData(form);
    const inputElement = event.target.querySelector('input');

    if (!(inputElement instanceof HTMLInputElement)) return;

    if (!inputElement.checked) formData.append(inputElement.name, inputElement.value);

    const facetsForm = this.closest('facets-form-component');
    if (!(facetsForm instanceof FacetsFormComponent)) return;

    const urlParameters = facetsForm.createURLParameters(formData);

    const url = new URL(window.location.pathname, window.location.origin);

    for (const [key, value] of urlParameters) url.searchParams.append(key, value);

    if (inputElement.checked) url.searchParams.delete(inputElement.name, inputElement.value);

    filterSectionRenderer.getSectionHTML(this.sectionId, true, url);
  }, DEBOUNCE_MIN_DELAY);

  cancelPrefetchPage = () => this.prefetchPage.cancel();

  /**
   * Setup predictive prefetch for visible filters
   * NEW: Prefetch likely next filters when filter panel enters viewport
   */
  #setupPredictivePrefetch() {
    // Only run in browser with idle callback support
    if (typeof requestIdleCallback === 'undefined') return;
    
    this.#prefetchObserver = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          // Prefetch when filter panel enters viewport
          requestIdleCallback(() => {
            this.#prefetchVisibleFilters(entry.target);
          });
        }
      });
    }, { rootMargin: PREFETCH_VIEWPORT_MARGIN });
    
    // Observe filter panels
    const panels = this.querySelectorAll('.facets__panel');
    panels.forEach(panel => this.#prefetchObserver?.observe(panel));
  }

  /**
   * Prefetch top filters in a panel
   * NEW: Predictive prefetch for likely next filter combinations
   * @param {Element} panel - Filter panel element
   */
  #prefetchVisibleFilters(panel) {
    const inputs = panel.querySelectorAll('input[type="checkbox"]:not(:checked)');
    
    // Prefetch top most likely combinations
    // These are unchecked filters users might click next
    const topInputs = Array.from(inputs).slice(0, PREFETCH_FILTERS_COUNT);
    
    topInputs.forEach(input => {
      requestIdleCallback(() => {
        if (input instanceof HTMLInputElement) {
          this.#prefetchSingleFilter(input);
        }
      });
    });
  }

  /**
   * Prefetch a single filter combination
   * NEW: Helper for predictive prefetch
   * @param {HTMLInputElement} input - Input element to prefetch
   */
  #prefetchSingleFilter(input) {
    const form = this.#formElement;
    if (!form) return;

    const formData = new FormData(form);
    formData.append(input.name, input.value);

    const facetsForm = this.closest('facets-form-component');
    if (!(facetsForm instanceof FacetsFormComponent)) return;

    const urlParameters = facetsForm.createURLParameters(formData);
    const url = new URL(window.location.pathname, window.location.origin);

    for (const [key, value] of urlParameters) {
      url.searchParams.append(key, value);
    }

    // Silently prefetch in background
    filterSectionRenderer.getSectionHTML(this.sectionId, true, url).catch(() => {
      // Ignore prefetch errors - they're not critical
    });
  }

  /**
   * Updates the selected facet summary
   */
  #updateSelectedFacetSummary() {
    if (!this.refs.facetInputs) return;

    const checkedInputElements = this.refs.facetInputs.filter((input) => input.checked);
    const details = this.closest('details');
    const statusComponent = details?.querySelector('facet-status-component');

    if (!(statusComponent instanceof FacetStatusComponent)) return;

    statusComponent.updateListSummary(checkedInputElements);
  }
}

if (!customElements.get('facet-inputs-component')) {
  customElements.define('facet-inputs-component', FacetInputsComponent);
}

/**
 * @typedef {Object} PriceFacetRefs
 * @property {HTMLInputElement} minInput - The minimum price input
 * @property {HTMLInputElement} maxInput - The maximum price input
 */

/**
 * Handles price facet functionality
 * @extends {Component<PriceFacetRefs>}
 */
class PriceFacetComponent extends Component {
  connectedCallback() {
    super.connectedCallback();
    this.addEventListener('keydown', this.#onKeyDown);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this.removeEventListener('keydown', this.#onKeyDown);
  }

  /**
   * Handles keydown events to restrict input to valid characters
   * @param {KeyboardEvent} event - The keydown event
   */
  #onKeyDown = (event) => {
    if (event.metaKey) return;

    const pattern = /[0-9]|\.|,|'| |Tab|Backspace|Enter|ArrowUp|ArrowDown|ArrowLeft|ArrowRight|Delete|Escape/;
    if (!event.key.match(pattern)) event.preventDefault();
  };

  /**
   * Updates price filter and results
   */
  updatePriceFilterAndResults() {
    const { minInput, maxInput } = this.refs;

    this.#adjustToValidValues(minInput);
    this.#adjustToValidValues(maxInput);

    const facetsForm = this.closest('facets-form-component');
    if (!(facetsForm instanceof FacetsFormComponent)) return;

    facetsForm.updateFilters();
    this.#setMinAndMaxValues();
    this.#updateSummary();
  }

  /**
   * Adjusts input values to be within valid range
   * @param {HTMLInputElement} input - The input element to adjust
   */
  #adjustToValidValues(input) {
    if (input.value.trim() === '') return;

    const value = Number(input.value);
    const min = Number(formatMoney(input.getAttribute('data-min') ?? ''));
    const max = Number(formatMoney(input.getAttribute('data-max') ?? ''));

    if (value < min) input.value = min.toString();
    if (value > max) input.value = max.toString();
  }

  /**
   * Sets min and max values for the inputs
   */
  #setMinAndMaxValues() {
    const { minInput, maxInput } = this.refs;

    if (maxInput.value) minInput.setAttribute('data-max', maxInput.value);
    if (minInput.value) maxInput.setAttribute('data-min', minInput.value);
    if (minInput.value === '') maxInput.setAttribute('data-min', '0');
    if (maxInput.value === '') minInput.setAttribute('data-max', maxInput.getAttribute('data-max') ?? '');
  }

  /**
   * Updates the price summary
   */
  #updateSummary() {
    const { minInput, maxInput } = this.refs;
    const details = this.closest('details');
    const statusComponent = details?.querySelector('facet-status-component');

    if (!(statusComponent instanceof FacetStatusComponent)) return;

    statusComponent?.updatePriceSummary(minInput, maxInput);
  }
}

if (!customElements.get('price-facet-component')) {
  customElements.define('price-facet-component', PriceFacetComponent);
}

/**
 * Handles clearing of facet filters
 * @extends {Component}
 */
class FacetClearComponent extends Component {
  requiredRefs = ['clearButton'];

  connectedCallback() {
    super.connectedCallback();
    this.addEventListener('keyup', this.#handleKeyUp);
    document.addEventListener(ThemeEvents.FilterUpdate, this.#handleFilterUpdate);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener(ThemeEvents.FilterUpdate, this.#handleFilterUpdate);
  }

  /**
   * Clears the filter
   * @param {Event} event - The click event
   */
  clearFilter(event) {
    if (!(event.target instanceof HTMLElement)) return;

    if (event instanceof KeyboardEvent) {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      event.preventDefault();
    }

    const container = event.target.closest('facet-inputs-component, price-facet-component');
    container?.querySelectorAll('[type="checkbox"]:checked, input').forEach((input) => {
      if (input instanceof HTMLInputElement) {
        input.checked = false;
        input.value = '';
      }
    });

    const details = event.target.closest('details');
    const statusComponent = details?.querySelector('facet-status-component');

    if (!(statusComponent instanceof FacetStatusComponent)) return;

    statusComponent.clearSummary();

    const facetsForm = this.closest('facets-form-component');
    if (!(facetsForm instanceof FacetsFormComponent)) return;

    facetsForm.updateFilters();
  }

  /**
   * Handles keyup events
   * @param {KeyboardEvent} event - The keyup event
   */
  #handleKeyUp = (event) => {
    if (event.metaKey) return;
    if (event.key === 'Enter') this.clearFilter(event);
  };

  /**
   * Toggle clear button visibility when filters are applied. Happens before the
   * Section Rendering Request resolves.
   *
   * @param {FilterUpdateEvent} event
   */
  #handleFilterUpdate = (event) => {
    const { clearButton } = this.refs;
    if (clearButton instanceof Element) {
      clearButton.classList.toggle('facets__clear--active', event.shouldShowClearAll());
    }
  };
}

if (!customElements.get('facet-clear-component')) {
  customElements.define('facet-clear-component', FacetClearComponent);
}

/**
 * @typedef {Object} FacetRemoveComponentRefs
 * @property {HTMLInputElement | undefined} clearButton - The button to clear filters
 */

/**
 * Handles removal of individual facet filters
 * @extends {Component<FacetRemoveComponentRefs>}
 */
class FacetRemoveComponent extends Component {
  connectedCallback() {
    super.connectedCallback();
    document.addEventListener(ThemeEvents.FilterUpdate, this.#handleFilterUpdate);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener(ThemeEvents.FilterUpdate, this.#handleFilterUpdate);
  }

  /**
   * Removes the filter
   * @param {Object} data - The data object
   * @param {string} data.form - The form to remove the filter from
   * @param {Event} event - The click event
   */
  removeFilter({ form }, event) {
    if (event instanceof KeyboardEvent) {
      if (event.key !== 'Enter' && event.key !== ' ') {
        return;
      }
      event.preventDefault();
    }

    let url = this.dataset.url;
    if (!url) return;

    const facetsForm = form ? document.getElementById(form) : this.closest('facets-form-component');

    if (!(facetsForm instanceof FacetsFormComponent)) return;

    facetsForm.updateFiltersByURL(url);
  }

  /**
   * Toggle clear button visibility when filters are applied. Happens before the
   * Section Rendering Request resolves.
   *
   * @param {FilterUpdateEvent} event
   */
  #handleFilterUpdate = (event) => {
    const { clearButton } = this.refs;
    if (clearButton instanceof Element) {
      clearButton.classList.toggle('active', event.shouldShowClearAll());
    }
  };
}

if (!customElements.get('facet-remove-component')) {
  customElements.define('facet-remove-component', FacetRemoveComponent);
}

/**
 * Handles sorting filter functionality
 *
 * @typedef {Object} SortingFilterRefs
 *
 * @extends {Component}
 */
class SortingFilterComponent extends Component {
  /**
   * Updates filter and sorting
   * @param {Object} data - The data object
   * @param {Event} event - The change event
   */
  updateFilterAndSorting(data, event) {
    const facetsForm =
      this.closest('facets-form-component') || this.closest('.shopify-section')?.querySelector('facets-form-component');

    if (!(facetsForm instanceof FacetsFormComponent)) return;
    const isMobile = window.innerWidth < 750;

    const shouldDisable = this.dataset.shouldUseSelectOnMobile === 'true';

    // Because we have a select element on mobile and a bunch of radio buttons on desktop,
    // we need to disable the input during "form-submission" to prevent duplicate entries.
    if (shouldDisable) {
      if (isMobile) {
        const inputs = this.querySelectorAll('input[name="sort_by"]');
        inputs.forEach((input) => {
          if (!(input instanceof HTMLInputElement)) return;
          input.disabled = true;
        });
      } else {
        const selectElement = this.querySelector('select[name="sort_by"]');
        if (!(selectElement instanceof HTMLSelectElement)) return;
        selectElement.disabled = true;
      }
    }

    facetsForm.updateFilters();
    this.updateFacetStatus(event);

    // Re-enable the input after the form-submission
    if (shouldDisable) {
      if (isMobile) {
        const inputs = this.querySelectorAll('input[name="sort_by"]');
        inputs.forEach((input) => {
          if (!(input instanceof HTMLInputElement)) return;
          input.disabled = false;
        });
      } else {
        const selectElement = this.querySelector('select[name="sort_by"]');
        if (!(selectElement instanceof HTMLSelectElement)) return;
        selectElement.disabled = false;
      }
    }

    // Close the details element when a value is selected
    const { details } = this.refs;
    if (!(details instanceof HTMLDetailsElement)) return;
    details.open = false;
  }

  /**
   * Updates the facet status
   * @param {Event} event - The change event
   */
  updateFacetStatus(event) {
    if (!(event.target instanceof HTMLSelectElement)) return;

    const details = this.querySelector('details');
    if (!details) return;

    const facetStatus = details.querySelector('facet-status-component');
    if (!(facetStatus instanceof FacetStatusComponent)) return;

    facetStatus.textContent =
      event.target.value !== details.dataset.defaultSortBy ? event.target.dataset.optionName ?? '' : '';
  }
}

if (!customElements.get('sorting-filter-component')) {
  customElements.define('sorting-filter-component', SortingFilterComponent);
}

/**
 * @typedef {Object} FacetStatusRefs
 * @property {HTMLElement} facetStatus - The facet status element
 */

/**
 * Handles facet status display
 * @extends {Component<FacetStatusRefs>}
 */
class FacetStatusComponent extends Component {
  connectedCallback() {
    super.connectedCallback();
  }

  /**
   * Updates the list summary
   * @param {HTMLInputElement[]} checkedInputElements - The checked input elements
   */
  updateListSummary(checkedInputElements) {
    const checkedInputElementsCount = checkedInputElements.length;

    this.getAttribute('facet-type') === 'swatches'
      ? this.#updateSwatchSummary(checkedInputElements, checkedInputElementsCount)
      : this.#updateBubbleSummary(checkedInputElements, checkedInputElementsCount);
  }

  /**
   * Updates the swatch summary
   * @param {HTMLInputElement[]} checkedInputElements - The checked input elements
   * @param {number} checkedInputElementsCount - The number of checked inputs
   */
  #updateSwatchSummary(checkedInputElements, checkedInputElementsCount) {
    const { facetStatus } = this.refs;
    facetStatus.classList.remove('bubble', 'facets__bubble');

    if (checkedInputElementsCount === 0) {
      facetStatus.innerHTML = '';
      return;
    }

    if (checkedInputElementsCount > 3) {
      facetStatus.innerHTML = checkedInputElementsCount.toString();
      facetStatus.classList.add('bubble', 'facets__bubble');
      return;
    }

    facetStatus.innerHTML = Array.from(checkedInputElements)
      .map((inputElement) => {
        const swatch = inputElement.parentElement?.querySelector('span.swatch');
        return swatch?.outerHTML ?? '';
      })
      .join('');
  }

  /**
   * Updates the bubble summary
   * @param {HTMLInputElement[]} checkedInputElements - The checked input elements
   * @param {number} checkedInputElementsCount - The number of checked inputs
   */
  #updateBubbleSummary(checkedInputElements, checkedInputElementsCount) {
    const { facetStatus } = this.refs;
    facetStatus.classList.remove('bubble', 'facets__bubble');

    if (checkedInputElementsCount === 0) {
      facetStatus.innerHTML = '';
      return;
    }

    if (checkedInputElementsCount === 1) {
      facetStatus.innerHTML = checkedInputElements[0]?.dataset.label ?? '';
      return;
    }

    facetStatus.innerHTML = checkedInputElementsCount.toString();
    facetStatus.classList.add('bubble', 'facets__bubble');
  }

  /**
   * Updates the price summary
   * @param {HTMLInputElement} minInput - The minimum price input
   * @param {HTMLInputElement} maxInput - The maximum price input
   */
  updatePriceSummary(minInput, maxInput) {
    const minInputValue = minInput.value;
    const maxInputValue = maxInput.value;
    const { facetStatus } = this.refs;

    if (!minInputValue && !maxInputValue) {
      facetStatus.innerHTML = '';
      return;
    }

    const minInputNum = this.#parseCents(minInputValue, '0');
    const maxInputNum = this.#parseCents(maxInputValue, facetStatus.dataset.rangeMax);
    facetStatus.innerHTML = `${this.#formatMoney(minInputNum)}–${this.#formatMoney(maxInputNum)}`;
  }

  /**
   * Parses a decimal number as cents
   * @param {string} value - The stringified decimal number to parse
   * @param {string} fallback - The fallback value in case `value` is invalid
   * @returns {number} The money value in cents
   */
  #parseCents(value, fallback = '0') {
    const parts = value ? value.trim().split(/[^0-9]/) : (parseInt(fallback, 10) / 100).toString();
    const [wholeStr, fractionStr, ...rest] = parts;
    if (typeof wholeStr !== 'string' || rest.length > 0) return parseInt(fallback, 10);

    const whole = parseInt(wholeStr, 10);
    let fraction = parseInt(fractionStr || '0', 10);

    // Use two most-significant digits, e.g. 1 -> 10, 12 -> 12, 123 -> 12.3, 1234 -> 12.34, etc
    fraction = fraction * Math.pow(10, 2 - fraction.toString().length);

    return whole * 100 + fraction;
  }

  /**
   * Formats money, replicated the implementation of the `money` liquid filters
   * @param {number} moneyValue - The money value
   * @returns {string} The formatted money value
   */
  #formatMoney(moneyValue) {
    const template = this.refs.facetStatus.dataset.moneyFormat || '{{amount}}';
    const currency = this.refs.facetStatus.dataset.currency || '';

    return template.replace(/{{\s*(\w+)\s*}}/g, (_, placeholder) => {
      if (typeof placeholder !== 'string') return '';
      if (placeholder === 'currency') return currency;

      let thousandsSeparator = ',';
      let decimalSeparator = '.';
      let precision = CURRENCY_DECIMALS[currency.toUpperCase()] ?? DEFAULT_CURRENCY_DECIMALS;

      if (placeholder === 'amount') {
        // Check first since it's the most common, use defaults.
      } else if (placeholder === 'amount_no_decimals') {
        precision = 0;
      } else if (placeholder === 'amount_with_comma_separator') {
        thousandsSeparator = '.';
        decimalSeparator = ',';
      } else if (placeholder === 'amount_no_decimals_with_comma_separator') {
        // Weirdly, this is correct. It uses amount_with_comma_separator's
        // behaviour but removes decimals, resulting in an unintuitive
        // output that can't possibly include commas, despite the name.
        thousandsSeparator = '.';
        precision = 0;
      } else if (placeholder === 'amount_no_decimals_with_space_separator') {
        thousandsSeparator = ' ';
        precision = 0;
      } else if (placeholder === 'amount_with_space_separator') {
        thousandsSeparator = ' ';
        decimalSeparator = ',';
      } else if (placeholder === 'amount_with_period_and_space_separator') {
        thousandsSeparator = ' ';
        decimalSeparator = '.';
      } else if (placeholder === 'amount_with_apostrophe_separator') {
        thousandsSeparator = "'";
        decimalSeparator = '.';
      }

      return this.#formatCents(moneyValue, thousandsSeparator, decimalSeparator, precision);
    });
  }

  /**
   * Formats money in cents
   * @param {number} moneyValue - The money value in cents (hundredths of one major currency unit)
   * @param {string} thousandsSeparator - The thousands separator
   * @param {string} decimalSeparator - The decimal separator
   * @param {number} precision - The precision
   * @returns {string} The formatted money value
   */
  #formatCents(moneyValue, thousandsSeparator, decimalSeparator, precision) {
    const roundedNumber = (moneyValue / 100).toFixed(precision);

    let [a, b] = roundedNumber.split('.');
    if (!a) a = '0';
    if (!b) b = '';

    // Split by groups of 3 digits
    a = a.replace(/\d(?=(\d\d\d)+(?!\d))/g, (digit) => digit + thousandsSeparator);

    return precision <= 0 ? a : a + decimalSeparator + b.padEnd(precision, '0');
  }

  /**
   * Clears the summary
   */
  clearSummary() {
    this.refs.facetStatus.innerHTML = '';
  }
}

if (!customElements.get('facet-status-component')) {
  customElements.define('facet-status-component', FacetStatusComponent);
}

/**
 * Handles horizontal filter click events to prevent default and open vertical drawer
 * Only applies to actual filter panels, not sorting or other controls
 */
// Use capturing phase and run immediately to catch early clicks
document.addEventListener('click', (event) => {
  if (!(event.target instanceof HTMLElement)) return;
  
  const summary = event.target.closest('.facets__summary');
  if (!summary) return;
  
  const details = summary.closest('details');
  if (!details) return;
  
  // Check if this is a horizontal filter but NOT a sorting filter
  if (details.closest('.facets--horizontal') && !details.closest('.sorting-filter')) {
    // Prevent the details from opening
    event.preventDefault();
    
    // Close the details if it's open
    details.open = false;
    
    // Get the accordion-custom element to find the filter param name
    const accordionCustom = details.closest('accordion-custom');
    const filterParamName = accordionCustom?.getAttribute('data-filter-param-name');
    
    // Open the vertical filters drawer instead
    const verticalDrawer = document.getElementById('vertical-filters-drawer');
    if (verticalDrawer && 'showDialog' in verticalDrawer) {
      // @ts-ignore
      verticalDrawer.showDialog();
      
      // After drawer opens, open the corresponding filter details and scroll to it
      if (filterParamName) {
        // Use requestAnimationFrame to wait for the drawer to be fully rendered
        requestAnimationFrame(() => {
          // Find the matching filter in the drawer using the param name
          const drawerAccordion = verticalDrawer.querySelector(`accordion-custom[data-filter-param-name="${filterParamName}"]`);
          if (drawerAccordion) {
            const drawerDetails = drawerAccordion.querySelector('details');
            if (drawerDetails) {
              drawerDetails.open = true;
              
              // Scroll to the filter after another frame to ensure the details is opened
              requestAnimationFrame(() => {
                drawerDetails.scrollIntoView({ behavior: 'smooth', block: 'start' });
              });
            }
          }
        });
      }
    }
  }
}, true); // Use capture phase to catch events early

// Close all filter accordions when drawer is closed
const verticalDrawer = document.getElementById('vertical-filters-drawer');
if (verticalDrawer) {
  const drawerDialog = verticalDrawer.querySelector('dialog');
  if (drawerDialog) {
    drawerDialog.addEventListener('close', () => {
      // Find all open filter details in the drawer and close them
      const openDetails = drawerDialog.querySelectorAll('.facets__panel[open]');
      openDetails.forEach((details) => {
        if (details instanceof HTMLDetailsElement) {
          details.open = false;
        }
      });
    });
  }
}

// Also close all filter accordions in the regular filters drawer
const filtersDrawer = document.getElementById('filters-drawer');
if (filtersDrawer) {
  const drawerDialog = filtersDrawer.querySelector('dialog');
  if (drawerDialog) {
    drawerDialog.addEventListener('close', () => {
      // Find all open filter details in the drawer and close them
      const openDetails = drawerDialog.querySelectorAll('.facets__panel[open]');
      openDetails.forEach((details) => {
        if (details instanceof HTMLDetailsElement) {
          details.open = false;
        }
      });
    });
  }
}

/**
 * Default currency decimals used in most currenies
 * @constant {number}
 */
const DEFAULT_CURRENCY_DECIMALS = 2;

/**
 * Decimal precision for currencies that have a non-default precision
 * @type {Record<string, number>}
 */
const CURRENCY_DECIMALS = {
  BHD: 3,
  BIF: 0,
  BYR: 0,
  CLF: 4,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  IQD: 3,
  ISK: 0,
  JOD: 3,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  KWD: 3,
  LYD: 3,
  MRO: 5,
  OMR: 3,
  PYG: 0,
  RWF: 0,
  TND: 3,
  UGX: 0,
  UYI: 0,
  UYW: 4,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XAG: 0,
  XAU: 0,
  XBA: 0,
  XBB: 0,
  XBC: 0,
  XBD: 0,
  XDR: 0,
  XOF: 0,
  XPD: 0,
  XPF: 0,
  XPT: 0,
  XSU: 0,
  XTS: 0,
  XUA: 0,
};
