/**
 * Facets Module - Main Entry Point
 * This file aggregates all filter components and provides global event handling
 */

// Import all filter components
import { FacetsFormComponent } from "./filter-facets-form.js";
import { FacetInputsComponent } from "./filter-facet-inputs.js";
import { PriceFacetComponent } from "./filter-price-facet.js";
import { FacetClearComponent } from "./filter-facet-clear.js";
import { FacetRemoveComponent } from "./filter-facet-remove.js";
import { SortingFilterComponent } from "./filter-sorting.js";
import { FacetStatusComponent } from "./filter-facet-status.js";

// Export components for external use if needed
export {
  FacetsFormComponent,
  FacetInputsComponent,
  PriceFacetComponent,
  FacetClearComponent,
  FacetRemoveComponent,
  SortingFilterComponent,
  FacetStatusComponent,
};

/**
 * Global Event Handlers for Filter Drawer Coordination
 * Handles horizontal filter click events to prevent default and open vertical drawer
 * Only applies to actual filter panels, not sorting or other controls
 */

// Use capturing phase and run immediately to catch early clicks
document.addEventListener(
  "click",
  (event) => {
    if (!(event.target instanceof HTMLElement)) return;

    const summary = event.target.closest(".facets__summary");
    if (!summary) return;

    const details = summary.closest("details");
    if (!details) return;

    // Check if this is a horizontal filter but NOT a sorting filter
    if (
      details.closest(".facets--horizontal") &&
      !details.closest(".sorting-filter")
    ) {
      // Prevent the details from opening
      event.preventDefault();

      // Close the details if it's open
      details.open = false;

      // Get the accordion-custom element to find the filter param name
      const accordionCustom = details.closest("accordion-custom");
      const filterParamName = accordionCustom?.getAttribute(
        "data-filter-param-name",
      );

      // Open the vertical filters drawer instead
      const verticalDrawer = document.getElementById("vertical-filters-drawer");
      if (verticalDrawer && "showDialog" in verticalDrawer) {
        // @ts-ignore
        verticalDrawer.showDialog();

        // After drawer opens, open the corresponding filter details and scroll to it
        if (filterParamName) {
          // Use requestAnimationFrame to wait for the drawer to be fully rendered
          requestAnimationFrame(() => {
            // Find the matching filter in the drawer using the param name
            const drawerAccordion = verticalDrawer.querySelector(
              `accordion-custom[data-filter-param-name="${filterParamName}"]`,
            );
            if (drawerAccordion) {
              const drawerDetails = drawerAccordion.querySelector("details");
              if (drawerDetails) {
                drawerDetails.open = true;

                // Scroll to the filter after another frame to ensure the details is opened
                requestAnimationFrame(() => {
                  drawerDetails.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                  });
                });
              }
            }
          });
        }
      }
    }
  },
  true, // Use capture phase to catch events early
);

// Close all filter accordions when vertical drawer is closed
const verticalDrawer = document.getElementById("vertical-filters-drawer");
if (verticalDrawer) {
  const drawerDialog = verticalDrawer.querySelector("dialog");
  if (drawerDialog) {
    drawerDialog.addEventListener("close", () => {
      // Find all open filter details in the drawer and close them
      const openDetails = drawerDialog.querySelectorAll(".facets__panel[open]");
      openDetails.forEach((details) => {
        if (details instanceof HTMLDetailsElement) {
          details.open = false;
        }
      });
    });
  }
}

// Also close all filter accordions in the regular filters drawer
const filtersDrawer = document.getElementById("filters-drawer");
if (filtersDrawer) {
  const drawerDialog = filtersDrawer.querySelector("dialog");
  if (drawerDialog) {
    drawerDialog.addEventListener("close", () => {
      // Find all open filter details in the drawer and close them
      const openDetails = drawerDialog.querySelectorAll(".facets__panel[open]");
      openDetails.forEach((details) => {
        if (details instanceof HTMLDetailsElement) {
          details.open = false;
        }
      });
    });
  }
}
