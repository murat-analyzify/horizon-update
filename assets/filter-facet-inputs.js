/**
 * Filter Facet Inputs Component
 * Handles individual facet input functionality including checkboxes and radio buttons
 */

import { Component } from "@theme/component";
import { debounce } from "@theme/utilities";
import { filterSectionRenderer } from "./filter-section-renderer.js";
import { PREFETCH_CONFIG } from "./filter-constants.js";

/**
 * @typedef {Object} FacetInputsRefs
 * @property {HTMLInputElement[]} facetInputs - The facet input elements
 */

/**
 * Handles individual facet input functionality
 * @extends {Component<FacetInputsRefs>}
 */
export class FacetInputsComponent extends Component {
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
    const id = this.closest(".shopify-section")?.id;
    if (!id)
      throw new Error("FacetInputs component must be a child of a section");
    return id;
  }

  connectedCallback() {
    super.connectedCallback();
    // Cache form reference
    this.#formElement = this.closest("form");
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
    const facetsForm = this.closest("facets-form-component");

    if (!facetsForm || typeof facetsForm.updateFilters !== "function") return;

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
    const closestInput = event.target.querySelector("input");

    if (!(closestInput instanceof HTMLInputElement)) return;

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      closestInput.checked = !closestInput.checked;
      this.updateFilters();
    }
  }

  /**
   * Handles mouseover events on facet labels
   * Prefetches the page for faster response when user actually clicks
   * @param {MouseEvent} event - The mouseover event
   */
  prefetchPage = debounce((event) => {
    if (!(event.target instanceof HTMLElement)) return;

    const form = this.#formElement;
    if (!form) return;

    const formData = new FormData(form);
    const inputElement = event.target.querySelector("input");

    if (!(inputElement instanceof HTMLInputElement)) return;

    if (!inputElement.checked)
      formData.append(inputElement.name, inputElement.value);

    const facetsForm = this.closest("facets-form-component");
    if (!facetsForm || typeof facetsForm.createURLParameters !== "function")
      return;

    const urlParameters = facetsForm.createURLParameters(formData);

    const url = new URL(window.location.pathname, window.location.origin);

    for (const [key, value] of urlParameters)
      url.searchParams.append(key, value);

    if (inputElement.checked)
      url.searchParams.delete(inputElement.name, inputElement.value);

    filterSectionRenderer.getSectionHTML(this.sectionId, true, url);
  }, PREFETCH_CONFIG.HOVER_DELAY);

  cancelPrefetchPage = () => this.prefetchPage.cancel();

  /**
   * Setup predictive prefetch for visible filters
   * Prefetch likely next filters when filter panel enters viewport
   */
  #setupPredictivePrefetch() {
    // Only run in browser with idle callback support
    if (typeof requestIdleCallback === "undefined") return;

    this.#prefetchObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            // Prefetch when filter panel enters viewport
            requestIdleCallback(() => {
              this.#prefetchVisibleFilters(entry.target);
            });
          }
        });
      },
      { rootMargin: PREFETCH_CONFIG.VIEWPORT_MARGIN },
    );

    // Observe filter panels
    const panels = this.querySelectorAll(".facets__panel");
    panels.forEach((panel) => this.#prefetchObserver?.observe(panel));
  }

  /**
   * Prefetch top filters in a panel
   * Predictive prefetch for likely next filter combinations
   * @param {Element} panel - Filter panel element
   */
  #prefetchVisibleFilters(panel) {
    const inputs = panel.querySelectorAll(
      'input[type="checkbox"]:not(:checked)',
    );

    // Prefetch top most likely combinations
    // These are unchecked filters users might click next
    const topInputs = Array.from(inputs).slice(
      0,
      PREFETCH_CONFIG.FILTERS_COUNT,
    );

    topInputs.forEach((input) => {
      requestIdleCallback(() => {
        if (input instanceof HTMLInputElement) {
          this.#prefetchSingleFilter(input);
        }
      });
    });
  }

  /**
   * Prefetch a single filter combination
   * Helper for predictive prefetch
   * @param {HTMLInputElement} input - Input element to prefetch
   */
  #prefetchSingleFilter(input) {
    const form = this.#formElement;
    if (!form) return;

    const formData = new FormData(form);
    formData.append(input.name, input.value);

    const facetsForm = this.closest("facets-form-component");
    if (!facetsForm || typeof facetsForm.createURLParameters !== "function")
      return;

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
   * Updates the selected facet summary
   */
  #updateSelectedFacetSummary() {
    if (!this.refs.facetInputs) return;

    const checkedInputElements = this.refs.facetInputs.filter(
      (input) => input.checked,
    );
    const details = this.closest("details");
    const statusComponent = details?.querySelector("facet-status-component");

    if (
      statusComponent &&
      typeof statusComponent.updateListSummary === "function"
    ) {
      statusComponent.updateListSummary(checkedInputElements);
    }
  }
}

// Register the component
if (!customElements.get("facet-inputs-component")) {
  customElements.define("facet-inputs-component", FacetInputsComponent);
}
