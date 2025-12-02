/**
 * Filter Sorting Component
 * Handles sorting dropdown with instant UI feedback
 * Delegates actual updates to facets-form for robust state management
 */

import { Component } from "@theme/component";
import { ThemeEvents } from "@theme/events";
import { debounce } from "@theme/utilities";
import { filterSectionRenderer } from "./filter-section-renderer.js";
import { PREFETCH_CONFIG } from "./filter-constants.js";

/**
 * @typedef {Object} SortingFilterRefs
 * @property {HTMLDetailsElement} [details] - The details element
 */

/**
 * Simplified sorting component that leverages facets-form's robust infrastructure
 * @extends {Component<SortingFilterRefs>}
 */
export class SortingFilterComponent extends Component {
  /**
   * MutationObserver to watch product grid loading state
   * @type {MutationObserver|null}
   */
  #loadingObserver = null;

  /**
   * Cached form element reference
   * @type {HTMLFormElement | null}
   */
  #formElement = null;

  get sectionId() {
    const id = this.closest(".shopify-section")?.id;
    if (!id)
      throw new Error("Sorting component must be a child of a section");
    return id;
  }

  connectedCallback() {
    super.connectedCallback();

    // Cache form reference
    this.#formElement = this.closest("form");

    // Initialize sort display from current checked/selected state
    this.#initializeSortDisplay();

    // Listen for filter updates to sync display
    document.addEventListener(
      ThemeEvents.FilterUpdate,
      this.#handleFilterUpdate,
    );

    // Listen for change events on sorting inputs
    this.addEventListener("change", this.#handleSortingChange);

    // Watch product grid for loading state changes
    this.#setupLoadingObserver();

    // Setup hover prefetch for sort options
    this.#setupSortPrefetch();
  }

  disconnectedCallback() {
    super.disconnectedCallback();

    document.removeEventListener(
      ThemeEvents.FilterUpdate,
      this.#handleFilterUpdate,
    );

    this.removeEventListener("change", this.#handleSortingChange);

    // Cleanup observer
    if (this.#loadingObserver) {
      this.#loadingObserver.disconnect();
      this.#loadingObserver = null;
    }
  }

  /**
   * Setup MutationObserver to watch product grid loading state
   */
  #setupLoadingObserver() {
    const section = this.closest(".shopify-section");
    const productGrid = section?.querySelector(".product-grid");

    if (!productGrid) return;

    this.#loadingObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (
          mutation.type === "attributes" &&
          mutation.attributeName === "data-loading"
        ) {
          const isLoading = productGrid.hasAttribute("data-loading");
          if (isLoading) {
            this.setAttribute("data-loading", "");
            this.#setDisabledState(true);
          } else {
            this.removeAttribute("data-loading");
            this.#setDisabledState(false);
          }
        }
      }
    });

    this.#loadingObserver.observe(productGrid, {
      attributes: true,
      attributeFilter: ["data-loading"],
    });

    // Check initial state
    if (productGrid.hasAttribute("data-loading")) {
      this.setAttribute("data-loading", "");
      this.#setDisabledState(true);
    }
  }

  /**
   * Set the disabled state on internal elements
   * @param {boolean} disabled - Whether to disable the component
   */
  #setDisabledState(disabled) {
    const details = this.querySelector("details");
    if (details) {
      details.inert = disabled;
    }
  }

  /**
   * Handle sorting input change
   * Provides instant UI feedback then delegates to facets-form
   * @param {Event} event - The change event
   */
  #handleSortingChange = (event) => {
    // Guard against undefined event or missing target
    if (!event || !event.target) {
      console.warn("Sort change event missing or has no target");
      return;
    }

    const target = event.target;

    // Only handle sort_by inputs
    if (
      !(
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement
      )
    )
      return;
    if (target.name !== "sort_by") return;

    // Stop event propagation to prevent double handling
    event.stopPropagation();

    // INSTANT UI FEEDBACK (before any async operations)

    // 1. Close dropdown immediately for better UX
    const details = this.refs.details;
    if (details instanceof HTMLDetailsElement) {
      details.open = false;
    }

    // 2. Update status text instantly
    const statusElement = this.querySelector(".facets__status");
    if (statusElement) {
      // Get the display name from the selected option
      let displayName = target.value;

      if (target instanceof HTMLInputElement) {
        // Radio button - use data attribute
        displayName = target.dataset.optionName || target.value;
      } else if (target instanceof HTMLSelectElement) {
        // Select element - use option text
        const selectedOption = target.options[target.selectedIndex];
        displayName = selectedOption?.textContent || target.value;
      }

      statusElement.textContent = displayName;
    }

    // 3. Find facets-form and trigger update
    // This leverages all the robust state management already in place
    const facetsForm = this.#findFacetsForm();
    if (facetsForm && typeof facetsForm.updateFilters === "function") {
      // Facets-form will handle:
      // - Preserving all filter parameters
      // - Adaptive debouncing for rapid clicks
      // - Request versioning to prevent race conditions
      // - Loading states
      // - Optimistic updates
      facetsForm.updateFilters();
    }
  };

  /**
   * Find the facets form component
   * @returns {Element|null} The facets form component
   */
  #findFacetsForm() {
    // Try direct parent first
    const directParent = this.closest("facets-form-component");
    if (directParent) return directParent;

    // Try within the same section
    const section = this.closest(".shopify-section");
    if (section) {
      return section.querySelector("facets-form-component");
    }

    // Fallback to document search
    return document.querySelector("facets-form-component");
  }

  /**
   * Initialize sort display from current checked/selected state
   * Called on component mount to set the initial display text
   */
  #initializeSortDisplay() {
    const statusElement = this.querySelector(".facets__status");
    if (!statusElement) return;

    // Check for currently checked radio input (desktop)
    const checkedRadio = this.querySelector('input[name="sort_by"]:checked');
    if (checkedRadio instanceof HTMLInputElement) {
      statusElement.textContent = checkedRadio.dataset.optionName || checkedRadio.value;
      return;
    }

    // Check for selected option in select element (mobile)
    const selectElement = this.querySelector('select[name="sort_by"]');
    if (selectElement instanceof HTMLSelectElement) {
      const selectedOption = selectElement.options[selectElement.selectedIndex];
      if (selectedOption) {
        statusElement.textContent = selectedOption.textContent || selectElement.value;
      }
    }
  }

  /**
   * Handle filter update events to sync sorting display
   * @param {CustomEvent} event - The filter update event
   */
  #handleFilterUpdate = (event) => {
    let { sortBy } = event.detail.filterState || {};

    // If sortBy is not provided (e.g., Clear All), use the default
    if (!sortBy) {
      const details = this.refs.details;
      if (details instanceof HTMLDetailsElement) {
        sortBy = details.dataset.defaultSortBy || "manual";
      }

      // If still no sortBy, return early
      if (!sortBy) return;
    }

    // Update status display
    const statusElement = this.querySelector(".facets__status");
    if (!statusElement) return;

    // Find the matching input to get the display name
    // Check radio inputs first (desktop) - they have data-option-name
    const radioInput = this.querySelector(
      `input[name="sort_by"][value="${sortBy}"]`,
    );
    if (radioInput instanceof HTMLInputElement) {
      statusElement.textContent = radioInput.dataset.optionName || sortBy;
      if (!radioInput.checked) {
        radioInput.checked = true;
      }
      return;
    }

    // Check select element (mobile)
    const selectElement = this.querySelector('select[name="sort_by"]');
    if (selectElement instanceof HTMLSelectElement) {
      const selectedOption = Array.from(selectElement.options).find(
        option => option.value === sortBy
      );
      if (selectedOption) {
        statusElement.textContent = selectedOption.textContent || sortBy;
        if (selectElement.value !== sortBy) {
          selectElement.value = sortBy;
        }
      }
    }
  };

  /**
   * Setup hover prefetch for sort options
   * Prefetches sorted results when user hovers over sort options
   */
  #setupSortPrefetch() {
    // Prefetch on details open (user showing interest)
    const details = this.refs.details;
    if (details instanceof HTMLDetailsElement) {
      details.addEventListener("toggle", () => {
        if (details.open) {
          requestIdleCallback(() => {
            this.#prefetchSortOptions();
          });
        }
      });
    }

    // Prefetch on hover over individual options
    const sortOptions = this.querySelectorAll(
      'input[name="sort_by"], select[name="sort_by"] option',
    );
    sortOptions.forEach((option) => {
      option.addEventListener("mouseenter", this.#prefetchSortOption);
    });
  }

  /**
   * Prefetch multiple sort options when dropdown opens
   */
  #prefetchSortOptions() {
    const sortInputs = this.querySelectorAll(
      'input[name="sort_by"]:not(:checked)',
    );
    // Prefetch top 3 sort options
    const topOptions = Array.from(sortInputs).slice(0, 3);

    topOptions.forEach((input) => {
      if (input instanceof HTMLInputElement) {
        this.#prefetchSingleSort(input.value);
      }
    });
  }

  /**
   * Prefetch on hover over sort option
   * @param {Event} event - Mouse enter event
   */
  #prefetchSortOption = debounce((event) => {
    if (!(event.target instanceof HTMLElement)) return;

    const input = event.target.querySelector('input[name="sort_by"]');
    if (input instanceof HTMLInputElement && !input.checked) {
      this.#prefetchSingleSort(input.value);
    }

    // Handle select options
    if (event.target instanceof HTMLOptionElement) {
      const select = event.target.closest("select");
      if (select instanceof HTMLSelectElement && select.value !== event.target.value) {
        this.#prefetchSingleSort(event.target.value);
      }
    }
  }, PREFETCH_CONFIG.HOVER_DELAY);

  /**
   * Prefetch a single sort combination
   * @param {string} sortValue - Sort value to prefetch
   */
  #prefetchSingleSort(sortValue) {
    const form = this.#formElement;
    if (!form) return;

    const facetsForm = this.closest("facets-form-component");
    if (!facetsForm || typeof facetsForm.createURLParameters !== "function")
      return;

    const formData = new FormData(form);
    formData.set("sort_by", sortValue);

    const urlParameters = facetsForm.createURLParameters(formData);
    const url = new URL(window.location.pathname, window.location.origin);

    for (const [key, value] of urlParameters) {
      url.searchParams.append(key, value);
    }

    // Silently prefetch in background
    filterSectionRenderer
      .getSectionHTML(this.sectionId, true, url)
      .catch(() => {
        // Ignore prefetch errors - they're not critical
      });
  }

  /**
   * Public method for backwards compatibility with liquid template
   * The template uses on:change="/updateFilterAndSorting"
   * @param {Object} data - Event data (might be the event itself)
   * @param {Event} event - The change event (might be undefined)
   */
  updateFilterAndSorting(data, event) {
    // Handle case where event might be passed as first parameter
    // or when the component framework passes parameters differently
    const actualEvent = event || data;
    this.#handleSortingChange(actualEvent);
  }
}

// Register the component
if (!customElements.get("sorting-filter-component")) {
  customElements.define("sorting-filter-component", SortingFilterComponent);
}
