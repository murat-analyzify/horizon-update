/**
 * Filter Facet Status Component
 * Handles facet status display and summary updates
 */

import { Component } from "@theme/component";
import { ThemeEvents } from "@theme/events";
import { MoneyFormatter, parseCents } from "./filter-money-formatter.js";
import { DATA_ATTRS } from "./filter-constants.js";

/**
 * @typedef {Object} FacetStatusRefs
 * @property {HTMLElement} facetStatus - The facet status element
 */

/**
 * Handles facet status display
 * @extends {Component<FacetStatusRefs>}
 */
export class FacetStatusComponent extends Component {
  /**
   * Money formatter instance
   * @type {MoneyFormatter | null}
   */
  #moneyFormatter = null;

  connectedCallback() {
    super.connectedCallback();

    // Initialize money formatter if we have facetStatus ref with money data
    if (this.refs.facetStatus) {
      const template =
        this.refs.facetStatus.dataset.moneyFormat || "{{amount}}";
      const currency = this.refs.facetStatus.dataset.currency || "";
      this.#moneyFormatter = new MoneyFormatter(template, currency);
    }

    // Listen to filter update events for instant UI updates
    document.addEventListener(
      ThemeEvents.FilterUpdate,
      this.#handleFilterUpdate,
    );
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    document.removeEventListener(
      ThemeEvents.FilterUpdate,
      this.#handleFilterUpdate,
    );
  }

  /**
   * Handle filter update event for instant UI updates
   * @param {CustomEvent} event - The filter update event
   */
  #handleFilterUpdate = (event) => {
    // Only update if this component has data-instant-update attribute
    if (!this.hasAttribute(DATA_ATTRS.INSTANT_UPDATE)) return;

    // Get the filter param name for this status component
    const details = this.closest("details");
    if (!details) return;

    const accordion = details.closest("accordion-custom");
    if (!accordion) return;

    const filterParamName = accordion.getAttribute(
      DATA_ATTRS.FILTER_PARAM_NAME,
    );
    if (!filterParamName) return;

    // Convert data attribute format back to param format (e.g., "filter-v-option-color" -> "filter.v.option.color")
    const paramName = filterParamName.replace(/-/g, ".");

    // Get active values for this filter from the event (source of truth)
    const { activeFilters } = event.detail?.filterState || {};

    const activeValues =
      activeFilters && activeFilters[paramName] ? activeFilters[paramName] : [];
    const activeCount = activeValues.length;

    // Update the status display directly based on count
    // No need to query DOM inputs - we trust the event data
    if (activeCount === 0) {
      this.clearSummary();
    } else {
      this.#updateSummaryWithCount(activeCount);
    }
  };

  /**
   * Updates the summary display with just a count (instant update without DOM queries)
   * @param {number} count - The number of active filters
   */
  #updateSummaryWithCount(count) {
    const { facetStatus } = this.refs;
    if (!facetStatus) return;

    // For swatches or regular filters, show count as bubble
    facetStatus.classList.remove("facets__swatch-wrapper");
    facetStatus.classList.add("bubble", "facets__bubble");
    facetStatus.textContent = count.toString();
  }

  /**
   * Updates the list summary
   * @param {HTMLInputElement[]} checkedInputElements - The checked input elements
   */
  updateListSummary(checkedInputElements) {
    const checkedInputElementsCount = checkedInputElements.length;

    this.getAttribute("facet-type") === "swatches"
      ? this.#updateSwatchSummary(
          checkedInputElements,
          checkedInputElementsCount,
        )
      : this.#updateBubbleSummary(
          checkedInputElements,
          checkedInputElementsCount,
        );
  }

  /**
   * Updates the swatch summary
   * @param {HTMLInputElement[]} checkedInputElements - The checked input elements
   * @param {number} checkedInputElementsCount - The number of checked inputs
   */
  #updateSwatchSummary(checkedInputElements, checkedInputElementsCount) {
    const { facetStatus } = this.refs;
    facetStatus.classList.remove("bubble", "facets__bubble");

    if (checkedInputElementsCount === 0) {
      facetStatus.innerHTML = "";
      return;
    }

    if (checkedInputElementsCount > 3) {
      facetStatus.innerHTML = checkedInputElementsCount.toString();
      facetStatus.classList.add("bubble", "facets__bubble");
      return;
    }

    facetStatus.innerHTML = Array.from(checkedInputElements)
      .map((inputElement) => {
        const swatch = inputElement.parentElement?.querySelector("span.swatch");
        return swatch?.outerHTML ?? "";
      })
      .join("");
  }

  /**
   * Updates the bubble summary
   * @param {HTMLInputElement[]} checkedInputElements - The checked input elements
   * @param {number} checkedInputElementsCount - The number of checked inputs
   */
  #updateBubbleSummary(checkedInputElements, checkedInputElementsCount) {
    const { facetStatus } = this.refs;
    facetStatus.classList.remove("bubble", "facets__bubble");

    if (checkedInputElementsCount === 0) {
      facetStatus.innerHTML = "";
      return;
    }

    if (checkedInputElementsCount === 1) {
      facetStatus.innerHTML = checkedInputElements[0]?.dataset.label ?? "";
      return;
    }

    facetStatus.innerHTML = checkedInputElementsCount.toString();
    facetStatus.classList.add("bubble", "facets__bubble");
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
      facetStatus.innerHTML = "";
      return;
    }

    if (!this.#moneyFormatter) {
      // Fallback if formatter not initialized
      const template = facetStatus.dataset.moneyFormat || "{{amount}}";
      const currency = facetStatus.dataset.currency || "";
      this.#moneyFormatter = new MoneyFormatter(template, currency);
    }

    const minInputNum = parseCents(minInputValue, "0");
    const maxInputNum = parseCents(maxInputValue, facetStatus.dataset.rangeMax);

    facetStatus.innerHTML = `${this.#moneyFormatter.format(minInputNum)}–${this.#moneyFormatter.format(maxInputNum)}`;
  }

  /**
   * Clears the summary
   */
  clearSummary() {
    const { facetStatus } = this.refs;
    if (!facetStatus) return;

    facetStatus.innerHTML = "";
    facetStatus.classList.remove(
      "bubble",
      "facets__bubble",
      "facets__swatch-wrapper",
    );
  }
}

// Register the component
if (!customElements.get("facet-status-component")) {
  customElements.define("facet-status-component", FacetStatusComponent);
}
