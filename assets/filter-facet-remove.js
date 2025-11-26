/**
 * Filter Facet Remove Component
 * Handles removal of individual facet filters
 */

import { Component } from "@theme/component";
import { ThemeEvents } from "@theme/events";

/**
 * @typedef {Object} FacetRemoveComponentRefs
 * @property {HTMLElement} clearButton - The clear button element
 */

/**
 * Handles removal of individual facet filters
 * @extends {Component<FacetRemoveComponentRefs>}
 */
export class FacetRemoveComponent extends Component {
  connectedCallback() {
    super.connectedCallback();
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
   * Removes the filter
   * @param {Object} data - The data object
   * @param {string} data.form - The form to remove the filter from
   * @param {Event} event - The click event
   */
  removeFilter({ form }, event) {
    if (event instanceof KeyboardEvent) {
      if (event.key !== "Enter" && event.key !== " ") {
        return;
      }
      event.preventDefault();
    }

    let url = this.dataset.url;
    if (!url) return;

    const isClearAll = this.querySelector(".facets__clear-all") !== null;
    const isInHorizontal = this.closest(".facets--horizontal") !== null;

    // Check if this is the horizontal Clear All button
    const isHorizontalClearAll = isInHorizontal && isClearAll;

    if (isHorizontalClearAll) {
      // Find and click the drawer's Clear All button instead
      const drawerClearAll = document.querySelector(
        ".facets--drawer .facets__clear-all",
      );
      if (drawerClearAll instanceof HTMLElement) {
        drawerClearAll.click();
        return;
      }
    }

    // Check if this is a horizontal filter pill (not Clear All)
    const isHorizontalPill = isInHorizontal && !isClearAll;

    if (isHorizontalPill) {
      // Find the corresponding pill in the drawer
      const drawerPillComponent = document.querySelector(
        `.facets--drawer facet-remove-component[data-url="${CSS.escape(url)}"]`,
      );
      if (drawerPillComponent instanceof HTMLElement) {
        // Click the button inside if it exists, otherwise click the component itself
        const buttonInside = drawerPillComponent.querySelector("button");
        if (buttonInside instanceof HTMLElement) {
          buttonInside.click();
        } else {
          drawerPillComponent.click();
        }
        return;
      }
    }

    const facetsForm = form
      ? document.getElementById(form)
      : this.closest("facets-form-component");

    // We need to import FacetsFormComponent dynamically to avoid circular dependencies
    if (!facetsForm || facetsForm.tagName !== "FACETS-FORM-COMPONENT") {
      return;
    }

    facetsForm.updateFiltersByURL(url);
  }

  /**
   * Toggle clear button visibility when filters are applied. Happens before the
   * Section Rendering Request resolves.
   *
   * @param {CustomEvent} event - The filter update event
   */
  #handleFilterUpdate = (event) => {
    const { clearButton } = this.refs;
    if (clearButton instanceof Element) {
      clearButton.classList.toggle(
        "active",
        event.detail?.shouldShowClearAll?.() ?? false,
      );
    }
  };
}

// Register the component
if (!customElements.get("facet-remove-component")) {
  customElements.define("facet-remove-component", FacetRemoveComponent);
}
