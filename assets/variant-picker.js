import { Component } from '@theme/component';
import { VariantSelectedEvent, VariantUpdateEvent } from '@theme/events';
import { morph } from '@theme/morph';

/**
 * A custom element that manages a variant picker.
 *
 * @template {import('@theme/component').Refs} [Refs = {}]
 *
 * @extends Component<Refs>
 */
export default class VariantPicker extends Component {
  /** @type {string | undefined} */
  #pendingRequestUrl;

  /** @type {AbortController | undefined} */
  #abortController;

  /** @type {Map<string, string>} */
  #htmlCache = new Map();
  
  /** @type {number} */
  #MAX_CACHE_SIZE = 50;

  /** @type {number} */
  #variantChangeSequence = 0;

  /** @type {boolean} */
  #listenersAttached = false;

  /** @type {((event: Event) => void) | null} */
  #boundHoverHandler = null;

  /** @type {((event: Event) => void) | null} */
  #boundLeaveHandler = null;

  /** @type {Array<any> | null} */
  #variantData = null;

  /** @type {Map<HTMLElement, {swatchValue: HTMLElement, isColorOption: boolean}>} */
  #fieldsetCache = new Map();

  /** @type {Set<string>} */
  #preloadedImageUrls = new Set();

  /** @type {{add_to_cart: string, sold_out: string, unavailable: string} | null} */
  #cachedTranslations = null;

  connectedCallback() {
    super.connectedCallback();

    this.addEventListener('change', this.variantChanged.bind(this));
    this.#cacheFieldsetElements();
    this.setupVariantHoverListeners();
    this.#initializeColorNames();

    // Update option availability on initial page load
    // Liquid sets initial data-option-available based on global availability
    // JavaScript needs to recalculate based on current selections
    this.updateOptionAvailability();

    // Cache current page and prefetch available color variants for current size
    if ('requestIdleCallback' in window) {
      requestIdleCallback(() => {
          this.#cacheCurrentPage();
          this.#prefetchAvailableColorVariants();
      }, { timeout: 100 });
    } else {
      // Safari fallback
      setTimeout(() => {
        this.#cacheCurrentPage();
        this.#prefetchAvailableColorVariants();
      }, 100);
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();

    // Remove event listeners to prevent memory leaks
    if (this.#listenersAttached && this.#boundHoverHandler && this.#boundLeaveHandler) {
      this.removeEventListener('mouseenter', this.#boundHoverHandler, true);
      this.removeEventListener('mouseleave', this.#boundLeaveHandler, true);
      this.#listenersAttached = false;
      this.#boundHoverHandler = null;
      this.#boundLeaveHandler = null;
    }

    // Clear caches to prevent memory leaks
    this.#htmlCache.clear();
    this.#fieldsetCache.clear();
  }

  /**
   * Gets the variant data from the JSON script tag
   * @returns {Array<any>} Array of variant objects
   */
  getVariantData() {
    if (this.#variantData) {
      return this.#variantData;
    }

    try {
      // In Horizon theme, variant data is in [data-product-variants] script tag
      // This is rendered by Liquid in variant-main-picker.liquid as {{ product_resource.variants | json }}
      const variantsScript = document.querySelector("[data-product-variants]");

      if (variantsScript && variantsScript.textContent) {
        const variants = JSON.parse(variantsScript.textContent);
        this.#variantData = Array.isArray(variants) ? variants : [];
        return this.#variantData;
      }

      console.warn(
        "variant-picker: Could not find product variant data. Expected [data-product-variants] script tag."
      );
      this.#variantData = [];
    } catch (error) {
      console.error("Error parsing variant data:", error);
      this.#variantData = [];
    }

    return this.#variantData;
  }

  /**
   * Gets current selections as a map of option position to value
   * @returns {Map<number, string>} Map of option position (1-indexed) to selected value
   */
  getCurrentSelections() {
    const selections = new Map();
    const fieldsets = this.querySelectorAll(
      "fieldset.variant-option, .variant-option--dropdowns"
    );

    fieldsets.forEach((fieldset, index) => {
      const checkedInput = fieldset.querySelector("input:checked");
      const selectedOption = fieldset.querySelector("select option[selected]");

      let value = null;
      if (checkedInput instanceof HTMLInputElement) {
        value = checkedInput.value;
      } else if (selectedOption instanceof HTMLOptionElement) {
        value = selectedOption.textContent?.trim() || selectedOption.value;
      }

      if (value) {
        // Store with 1-indexed position to match Shopify's option1, option2, option3
        selections.set(index + 1, value);
      }
    });

    return selections;
  }

  /**
   * Calculates which option values are available based on current selections
   * @returns {Map<number, Set<string>>} Map of option position to Set of available values
   */
  calculateAvailableOptions() {
    const variants = this.getVariantData();
    if (!variants || variants.length === 0) {
      return new Map();
    }

    const currentSelections = this.getCurrentSelections();
    const availableOptions = new Map();

    // Determine how many options this product has
    const numOptions = variants[0]?.options?.length || 0;

    // For each option position, calculate available values
    for (let position = 1; position <= numOptions; position++) {
      const availableValues = new Set();

      // Filter variants that match selections in OTHER positions
      const matchingVariants = variants.filter((variant) => {
        // Skip unavailable variants
        if (!variant.available) return false;

        // Check if this variant matches all OTHER selected options
        for (
          let otherPosition = 1;
          otherPosition <= numOptions;
          otherPosition++
        ) {
          if (otherPosition === position) continue; // Skip the position we're calculating for

          const selectedValue = currentSelections.get(otherPosition);
          if (!selectedValue) continue; // No selection for this position yet

          const variantValue = variant.options[otherPosition - 1];
          if (variantValue !== selectedValue) {
            return false; // This variant doesn't match the selected option
          }
        }

        return true; // This variant matches all other selections
      });

      // Extract unique values for this position from matching variants
      matchingVariants.forEach((variant) => {
        const value = variant.options[position - 1];
        if (value) {
          availableValues.add(value);
        }
      });

      availableOptions.set(position, availableValues);
    }

    return availableOptions;
  }

  /**
   * Updates option availability in the DOM based on current selections
   * This method updates data-option-available attributes while respecting
   * Liquid's hiding of variants without stock across all sizes OR without images
   */
  updateOptionAvailability() {
    const availableOptions = this.calculateAvailableOptions();
    if (availableOptions.size === 0) {
      return; // No variant data available
    }

    const fieldsets = this.querySelectorAll(
      "fieldset.variant-option, .variant-option--dropdowns"
    );

    fieldsets.forEach((fieldset, index) => {
      const position = index + 1; // 1-indexed to match Shopify's option1, option2, option3
      const availableValues = availableOptions.get(position);

      if (!availableValues) return;

      // Find all inputs in this fieldset
      const inputs = fieldset.querySelectorAll(
        'input[type="radio"], select option'
      );

      inputs.forEach((input) => {
        // Don't modify elements hidden by Liquid (no stock across ALL sizes OR no image)
        // These are permanently hidden with the .variant-option__button-label--hidden class
        const label = input.closest(".variant-option__button-label");
        if (
          label &&
          label.classList.contains("variant-option__button-label--hidden")
        ) {
          return; // Skip - Liquid hid this for a permanent reason (no image or no stock at all)
        }

        // Get the value to check
        let valueToCheck = "";
        if (
          input instanceof HTMLInputElement ||
          input instanceof HTMLSelectElement
        ) {
          valueToCheck = input.value;
        }
        if (input instanceof HTMLOptionElement) {
          valueToCheck =
            input.textContent?.trim().replace(" - Unavailable", "") ||
            input.value;
        }

        // Check if this value is available in current context
        const isAvailable = availableValues.has(valueToCheck);

        // Update the data attribute
        if (input instanceof HTMLElement) {
          input.dataset.optionAvailable = String(isAvailable);
        }

        // Update aria-disabled for accessibility
        if (!isAvailable) {
          input.setAttribute("aria-disabled", "true");
        } else {
          input.removeAttribute("aria-disabled");
        }
      });
    });

    // Update add to cart button state based on selected variant availability
    this.updateAddToCartButton();
  }

  /**
   * Gets translations for button text, with caching and multiple fallback strategies
   * @returns {{add_to_cart: string, sold_out: string, unavailable: string}}
   */
  getButtonTranslations() {
    // Return cached translations if available
    if (this.#cachedTranslations) {
      return this.#cachedTranslations;
    }

    // Try to get from Theme.translations (set by Shopify)
    // @ts-ignore - Theme is a global object set by Shopify
    const themeTranslations = window.Theme?.translations || {};
    
    // Build translations object with fallbacks
    this.#cachedTranslations = {
      add_to_cart: themeTranslations.add_to_cart || 'Add to cart',
      sold_out: themeTranslations.sold_out || 'Sold out',
      unavailable: themeTranslations.unavailable || 'Unavailable'
    };

    return this.#cachedTranslations;
  }

  /**
   * Updates the add to cart button state based on the currently selected variant
   * This runs immediately after availability calculation for instant feedback
   */
  updateAddToCartButton() {
    const selectedVariant = this.getSelectedVariant();
    
    // Find the product form in the same section
    const section = this.closest('.shopify-section, dialog');
    const productForm = section?.querySelector('product-form-component');
    
    if (!productForm) return;

    // Find the add to cart button and text element
    const addToCartButton = productForm.querySelector('[ref="addToCartButton"]');
    const acceleratedCheckout = productForm.querySelector('[ref="acceleratedCheckoutButtonContainer"]');
    const buttonTextElement = addToCartButton?.querySelector('.add-to-cart-text__content');
    
    if (!addToCartButton) return;

    // Get translations (cached after first call)
    const translations = this.getButtonTranslations();

    // Update button state and text based on variant availability
    if (!selectedVariant || !selectedVariant.available) {
      addToCartButton.setAttribute('disabled', 'true');
      acceleratedCheckout?.setAttribute('hidden', 'true');
      
      // Update button text to show sold out/unavailable
      if (buttonTextElement) {
        buttonTextElement.textContent = selectedVariant ? translations.sold_out : translations.unavailable;
      }
    } else {
      addToCartButton.removeAttribute('disabled');
      acceleratedCheckout?.removeAttribute('hidden');
      
      // Update button text back to add to cart
      if (buttonTextElement) {
        buttonTextElement.textContent = translations.add_to_cart;
      }
    }
  }

  /**
   * Finds the variant that matches current selections
   * @returns {any | null} The matching variant object or null if not found
   */
  getSelectedVariant() {
    const variants = this.getVariantData();
    if (!variants || variants.length === 0) return null;

    const currentSelections = this.getCurrentSelections();
    
    // Find variant that matches all current selections
    const matchingVariant = variants.find((variant) => {
      // Check if this variant matches all selected options
      for (let position = 1; position <= variant.options.length; position++) {
        const selectedValue = currentSelections.get(position);
        if (!selectedValue) continue; // No selection for this position yet
        
        const variantValue = variant.options[position - 1];
        if (variantValue !== selectedValue) {
          return false; // This variant doesn't match
        }
      }
      return true; // All selections match
    });

    return matchingVariant || null;
  }

  /**
   * Caches the current page HTML to avoid refetching when returning to initial variant
   */
  #cacheCurrentPage() {
    // Get all currently checked options (all variant dimensions: color, size, etc.)
    const allCheckedOptions = Array.from(this.querySelectorAll('input:checked[data-option-value-id]'));

    // Build URL using all selected options
    const optionValueIds = allCheckedOptions
      .filter(option => option instanceof HTMLElement)
      .map(option => option.dataset.optionValueId)
      .filter(id => id !== undefined);

    if (optionValueIds.length === 0) return;

    // Build URL manually to match what buildRequestUrl will produce
    const productUrl = this.dataset.productUrl;
    const url = `${productUrl}?option_values=${optionValueIds.join(',')}`;

    // Cache only the main element to reduce memory footprint
    const mainElement = document.querySelector('main');
    if (!mainElement) return;

    // Clone the main element for caching
    const clonedMain = /** @type {HTMLElement} */ (mainElement.cloneNode(true));
    
    // Store the HTML as-is (no cleaning needed with alt-text filtering)
    const currentHtml = clonedMain.outerHTML;

    // Check cache size before adding
    if (this.#htmlCache.size >= this.#MAX_CACHE_SIZE) {
      const firstKey = this.#htmlCache.keys().next().value;
      this.#htmlCache.delete(firstKey);
    }

    this.#htmlCache.set(url, currentHtml);

  }

  /**
   * Prefetches color variants after a size change
   */
  #prefetchAfterSizeChange() {
    // Use requestIdleCallback to avoid blocking UI updates
    if ('requestIdleCallback' in window) {
      requestIdleCallback(() => {
          this.#cacheCurrentPage();
          this.#prefetchAvailableColorVariants();
      }, { timeout: 50 });
    } else {
      // Safari fallback
      setTimeout(() => {
        this.#cacheCurrentPage();
        this.#prefetchAvailableColorVariants();
      }, 50);
    }
  }

  /**
   * Prefetches only available color variants for current size
   */
  #prefetchAvailableColorVariants() {
    // Get calculated availability for all options
    const availableOptions = this.calculateAvailableOptions();

    const allInputs = this.querySelectorAll(
      'input[type="radio"][data-option-value-id]'
    );
    /** @type {{name: string, id: string | undefined, fieldset: string} | null} */
    let currentlySelected = null;

    allInputs.forEach((option, index) => {
      if (!(option instanceof HTMLInputElement)) return;

      const fieldset = option.closest("fieldset.variant-option");
      const fieldsetName =
        fieldset?.querySelector(".variant-option__name")?.textContent?.trim() ||
        "Unknown";
      const isColor = this.#isColorOption(option);

      // Track currently selected color
      if (option.checked && isColor) {
        currentlySelected = {
          name: option.value,
          id: option.dataset.optionValueId,
          fieldset: fieldsetName
        };
      }

      if (option.checked) return; // Skip currently selected

      if (!isColor) return;

      // Check if the color is visible on page (not hidden by Liquid)
      const label = option.closest('label');
      const isHidden = label && (
        label.classList.contains('variant-option__button-label--hidden') ||
        label.style.display === 'none'
      );

      if (isHidden) {
        // Don't prefetch hidden colors (no stock across all sizes OR no image)
        return;
      }

      // Check if this color is the same as currently selected color
      const isSameColorAsSelected = currentlySelected && option.value === currentlySelected.name;

      if (isSameColorAsSelected) {
        return; // Skip prefetch - same color image already on page
      }

      // Prefetch all colors including unavailable ones (for better UX when switching sizes)
      const url = this.#buildHoverUrl(option);
      if (url && !this.#htmlCache.has(url)) {
        this.#prefetchSingleVariant(option);
      }
    });
  }

  /**
   * Prefetches a single variant HTML
   * @param {HTMLElement} option - The option element
   */
  async #prefetchSingleVariant(option) {
    try {
      // Build URL with the option as if it was selected
      const url = this.#buildHoverUrl(option);

      // Skip if already cached or being fetched
      if (!url || this.#htmlCache.has(url)) {
        return;
      }
      

      // Fetch and cache as text
      const response = await fetch(url);

      // Check for valid response
      if (!response.ok) {
        return;
      }

      const text = await response.text();

      // Validate response content
      if (!text || text.trim().length === 0) {
        return;
      }

      // Parse response and extract only the main element to reduce memory usage
      const parsedDoc = new DOMParser().parseFromString(text, 'text/html');
      const mainElement = parsedDoc.querySelector('main');

      if (!mainElement) {
        return;
      }

      // Store only the main element without wrapper (DOMParser will auto-wrap)
      // No cleaning needed with alt-text filtering approach
      const minimalHtml = mainElement.outerHTML;

      // Implement LRU: remove oldest entry if cache is full
      if (this.#htmlCache.size >= this.#MAX_CACHE_SIZE) {
        const firstKey = this.#htmlCache.keys().next().value;
        this.#htmlCache.delete(firstKey);
      }

      this.#htmlCache.set(url, minimalHtml);
      
      // Preload images from the cached HTML to prevent flashing
      // Extract and preload all product media images for instant display
      this.#preloadImagesFromHTML(mainElement);
      
    } catch (error) {
    }
  }

  /**
   * Builds URL for a variant option by replacing current selection
   * @param {HTMLElement} option - The variant option element
   * @returns {string} The URL with the specified option
   */
  #buildHoverUrl(option) {
    // Get the fieldset this option belongs to
    const fieldset = option.closest('fieldset');
    if (!fieldset) return this.buildRequestUrl(option);

    // Get all currently selected options
    const selectedOptions = Array.from(this.querySelectorAll('select option[selected], fieldset input:checked'));

    // Create array of option value IDs, replacing the one from same fieldset with target option
    const optionValueIds = selectedOptions
      .filter(opt => opt instanceof HTMLElement)
      .map(opt => {
        // If this option is from the same fieldset as target option, use target option's ID
        if (opt.closest('fieldset') === fieldset) {
          return option.dataset.optionValueId;
        }
        return opt.dataset.optionValueId;
      })
      .filter(id => id !== undefined);

    // If the target option's fieldset has no selected option yet, add it
    const hasFieldsetOption = selectedOptions.some(opt => opt.closest('fieldset') === fieldset);
    if (!hasFieldsetOption && option.dataset.optionValueId) {
      optionValueIds.push(option.dataset.optionValueId);
    }

    // Build URL with these option values
    let productUrl = option.dataset.connectedProductUrl || this.dataset.productUrl;
    const params = [];

    if (optionValueIds.length > 0) {
      params.push(`option_values=${optionValueIds.join(',')}`);
    }

    // Handle special cases
    if (this.closest('quick-add-component') || this.closest('swatches-variant-picker-component')) {
      if (productUrl?.includes('?')) {
        productUrl = productUrl.split('?')[0];
      }
      return `${productUrl}?section_id=section-rendering-product-card&${params.join('&')}`;
    }

    return `${productUrl}?${params.join('&')}`;
  }

  /**
   * Checks if an element is a color option
   * @param {HTMLElement} element
   * @returns {boolean}
   */
  #isColorOption(element) {
    const fieldset = element.closest('fieldset.variant-option');
    if (!fieldset) return false;

    const legend = fieldset.querySelector('.variant-option__name');
    if (!legend) return false;

    const optionName = legend.textContent?.toLowerCase() || '';
    return optionName.includes('color') || optionName.includes('colour') || optionName.includes('renk');
  }

  /**
   * Caches fieldset elements and their metadata for faster hover operations
   */
  #cacheFieldsetElements() {
    const fieldsets = this.querySelectorAll('fieldset.variant-option, .variant-option--dropdowns');
    
    fieldsets.forEach(fieldset => {
      if (!(fieldset instanceof HTMLElement)) return;

      const swatchValue = fieldset.querySelector('.variant-option__swatch-value');
      if (!(swatchValue instanceof HTMLElement)) return;

      const legend = fieldset.querySelector('.variant-option__name');
      const optionName = legend?.textContent?.toLowerCase() || '';
      const isColorOption = optionName.includes('color') || optionName.includes('colour') || optionName.includes('renk');

      this.#fieldsetCache.set(fieldset, { swatchValue, isColorOption });
    });
  }

  /**
   * Capitalizes color name if the fieldset is a color option
   * @param {string} name - The variant name
   * @param {boolean} isColorOption - Whether this is a color option
   * @returns {string} - Capitalized name if color option, otherwise original name
   */
  #capitalizeColorName(name, isColorOption) {
    if (!isColorOption) return name;

    // Capitalize first letter and after special characters (space, /, &, -, etc.)
    return name.toLowerCase().replace(/(^|[\s\-\/&])\w/g, (match) => match.toUpperCase());
  }

  /**
   * Initializes color names on page load
   */
  #initializeColorNames() {
    // Use cached fieldset data
    this.#fieldsetCache.forEach((cache, fieldset) => {
      const selectedName = this.getSelectedVariantName(fieldset);
      if (!selectedName) return;

      cache.swatchValue.textContent = this.#capitalizeColorName(selectedName, cache.isColorOption);
    });
  }

  /**
   * Sets up event delegation listeners for variant hover interactions
   */
  setupVariantHoverListeners() {
    // Prevent duplicate listeners
    if (this.#listenersAttached) return;

    // Store bound handlers so they can be removed if needed
    const hoverHandler = this.handleVariantHover.bind(this);
    const leaveHandler = this.handleVariantLeave.bind(this);

    this.#boundHoverHandler = hoverHandler;
    this.#boundLeaveHandler = leaveHandler;

    // Use event delegation for better performance
    this.addEventListener('mouseenter', hoverHandler, true);
    this.addEventListener('mouseleave', leaveHandler, true);

    this.#listenersAttached = true;
  }

  /**
   * Unified hover handler using event delegation
   * @param {Event} event - The hover event
   */
  handleVariantHover(event) {
    const target = event.target instanceof Element 
      ? event.target.closest('.variant-option__button-label, select') 
      : null;

    if (!target) return;

    const fieldset = target.closest('fieldset.variant-option, .variant-option--dropdowns');
    if (!(fieldset instanceof HTMLElement)) return;

    // Use cached fieldset data
    const cache = this.#fieldsetCache.get(fieldset);
    if (!cache) return;

    const variantName = this.getVariantName(/** @type {HTMLElement} */ (target));
    if (!variantName) return;

    cache.swatchValue.textContent = this.#capitalizeColorName(variantName, cache.isColorOption);
  }

  /**
   * Unified leave handler using event delegation
   * @param {Event} event - The leave event
   */
  handleVariantLeave(event) {
    const target = event.target instanceof Element 
      ? event.target.closest('.variant-option__button-label, select') 
      : null;

    if (!target) return;

    const fieldset = target.closest('fieldset.variant-option, .variant-option--dropdowns');
    if (!(fieldset instanceof HTMLElement)) return;

    // Use cached fieldset data
    const cache = this.#fieldsetCache.get(fieldset);
    if (!cache) return;

    // Reset to selected or default value
    const selectedName = this.getSelectedVariantName(fieldset);
    cache.swatchValue.textContent = this.#capitalizeColorName(selectedName, cache.isColorOption);
  }

  /**
   * Check if element is a variant-related element
   * @param {HTMLElement} element - Element to check
   * @returns {boolean}
   */
  isVariantElement(element) {
    if (!element.matches) return false;

    return element.matches('input[type="radio"][data-option-value-id], .variant-option__button-label, select');
  }

  /**
   * Extract variant name from different element types
   * @param {HTMLElement} element - The element to extract name from
   * @returns {string} - The variant name
   */
  getVariantName(element) {
    // Handle radio inputs
    if (element instanceof HTMLInputElement && element.type === 'radio') {
      return element.value;
    }

    // Handle button labels
    if (element.classList.contains('variant-option__button-label')) {
      const input = element.querySelector('input[type="radio"]');
      if (input instanceof HTMLInputElement) {
        return input.value;
      }
      return element.textContent ? element.textContent.trim() : '';
    }

    if (element instanceof HTMLSelectElement) {
      // For select elements during hover, we should get the option being hovered over
      // This requires different handling as select hover behavior is complex
    const hoveredOption = element.querySelector('option:hover');
      if (hoveredOption?.textContent) {
      return hoveredOption.textContent.replace(' - Unavailable', '').trim();
      }
      return '';
    }

    // Fallback
    return element.textContent ? element.textContent.trim() : '';
  }

  /**
   * Get the currently selected variant name from fieldset
   * @param {Element} fieldset - The fieldset to search in
   * @returns {string} - The selected variant name
   */
  getSelectedVariantName(fieldset) {
    // Check for selected radio input
    const checkedInput = fieldset.querySelector('input:checked');
    if (checkedInput instanceof HTMLInputElement) {
      if (checkedInput.dataset.optionValueName) {
        return checkedInput.dataset.optionValueName;
      }
      return checkedInput.value || '';
    }

    // Check for selected option in select
    const selectedOption = fieldset.querySelector('option[selected]');
    if (selectedOption instanceof HTMLOptionElement) {
      return selectedOption.textContent ? selectedOption.textContent.trim() : '';
    }

    // Fallback to first available option
    const firstInput = fieldset.querySelector('input[type="radio"]');
    if (firstInput instanceof HTMLInputElement) {
      return firstInput.value || '';
    }

    const firstOption = fieldset.querySelector('option');
    if (firstOption instanceof HTMLOptionElement) {
      return firstOption.textContent ? firstOption.textContent.trim() : '';
    }

    return '';
  }
  


  /**
   * Handles the variant change event.
   * @param {Event} event - The variant change event.
   */
  variantChanged(event) {
    // What are we missing?
    // - need to support swatches potentially, we will need to check on what's needed for that.

    if (!(event.target instanceof HTMLElement)) return;

    // Increment sequence to track this variant change
    this.#variantChangeSequence++;
    const currentSequence = this.#variantChangeSequence;

    this.updateSelectedOption(event.target);
    this.dispatchEvent(new VariantSelectedEvent({ id: event.target.dataset.optionValueId ?? '' }));

    // Update availability IMMEDIATELY after selection change
    // This provides instant visual feedback without waiting for HTML fetch/morph
    this.updateOptionAvailability();

    const isOnProductPage =
      Theme.template.name === 'product' &&
      !event.target.closest('product-card') &&
      !event.target.closest('quick-add-dialog');

    // Morph the entire main content for combined listings child products, because changing the product
    // might also change other sections depending on recommendations, metafields, etc.
    const currentUrl = this.dataset.productUrl?.split('?')[0];
    const newUrl = event.target.dataset.connectedProductUrl;
    const loadsNewProduct = isOnProductPage && !!newUrl && newUrl !== currentUrl;

    // Check if we can use cached HTML for color changes
    const requestUrl = this.buildRequestUrl(event.target);
    const cachedHtmlText = this.#htmlCache.get(requestUrl);
    const isColorChange = this.#isColorOptionChange(event.target);

    if (cachedHtmlText && isOnProductPage && isColorChange) {
      // Parse cached HTML text into a fresh Document
      const cachedHtml = new DOMParser().parseFromString(cachedHtmlText, 'text/html');

      // Use cached HTML instead of fetching
      this.#updateWithCachedHtml(cachedHtml, loadsNewProduct, isColorChange, currentSequence);

      // Update URL
      const url = new URL(window.location.href);
      if (event.target.dataset.variantId) {
        url.searchParams.set('variant', event.target.dataset.variantId);
      } else {
        url.searchParams.delete('variant');
      }

      if (url.href !== window.location.href) {
        history.replaceState({}, '', url.toString());
      }

      return;
    }

    // Otherwise fetch as normal
    this.fetchUpdatedSection(requestUrl, loadsNewProduct, isColorChange, currentSequence);

    const url = new URL(window.location.href);

    if (isOnProductPage) {
      if (event.target.dataset.variantId) {
        url.searchParams.set('variant', event.target.dataset.variantId);
      } else {
        url.searchParams.delete('variant');
      }
    }

    // Change the path if the option is connected to another product via combined listing.
    if (loadsNewProduct) {
      url.pathname = newUrl;
    }

    if (url.href !== window.location.href) {
      history.replaceState({}, '', url.toString());
    }
  }

  /**
   * Captures the current user selection state before morph
   * This prevents race conditions where fast clicks cause selection to revert
   * @returns {Array<{optionValueId: string, fieldsetIndex: number}>} Array of selected option IDs
   */
  #captureCurrentSelection() {
    /** @type {Array<{optionValueId: string, fieldsetIndex: number}>} */
    const selections = [];
    const fieldsets = this.querySelectorAll('fieldset.variant-option, .variant-option--dropdowns');

    fieldsets.forEach((fieldset, index) => {
      // Check for radio input
      const checkedInput = fieldset.querySelector('input:checked');
      if (checkedInput instanceof HTMLInputElement && checkedInput.dataset.optionValueId) {
        selections.push({
          optionValueId: checkedInput.dataset.optionValueId,
          fieldsetIndex: index
        });
        return;
      }

      // Check for select dropdown
      const selectedOption = fieldset.querySelector('select option[selected]');
      if (selectedOption instanceof HTMLOptionElement) {
        const optionInput = fieldset.querySelector(`[data-option-value-id="${selectedOption.value}"]`);
        if (optionInput instanceof HTMLElement && optionInput.dataset.optionValueId) {
          selections.push({
            optionValueId: optionInput.dataset.optionValueId,
            fieldsetIndex: index
          });
        }
      }
    });

    return selections;
  }

  /**
   * Restores user selection after morph completes
   * This ensures the user's latest click is always respected, even if morphed HTML has old selection
   * @param {Array<{optionValueId: string, fieldsetIndex: number}>} savedSelections - The selections to restore
   */
  #restoreSelection(savedSelections) {
    if (!savedSelections || savedSelections.length === 0) return;

    savedSelections.forEach(({ optionValueId, fieldsetIndex }) => {
      // Find the option by ID (more reliable than index after morph)
      const optionToSelect = this.querySelector(`[data-option-value-id="${optionValueId}"]`);

      if (optionToSelect instanceof HTMLInputElement && optionToSelect.type === 'radio') {
        // Only restore if it's not already checked (avoid triggering unnecessary events)
        if (!optionToSelect.checked) {
          optionToSelect.checked = true;
        }
      } else if (optionToSelect instanceof HTMLInputElement) {
        // Handle select dropdowns - get the value from the input element
        const fieldsets = this.querySelectorAll('fieldset.variant-option, .variant-option--dropdowns');
        const fieldset = fieldsets[fieldsetIndex];
        if (fieldset) {
          const select = fieldset.querySelector('select');
          if (select instanceof HTMLSelectElement) {
            const inputValue = optionToSelect.value;
            const option = Array.from(select.options).find(
              opt => opt.value === inputValue || opt.textContent?.trim() === optionToSelect.textContent?.trim()
            );
            if (option) {
              // Remove selected from all options
              Array.from(select.options).forEach(opt => opt.removeAttribute('selected'));
              // Set the correct one
              option.setAttribute('selected', 'selected');
            }
          }
        }
      }
    });
  }

  /**
   * Updates the page with cached HTML
   * @param {Document} cachedHtml - The cached HTML document
   * @param {boolean} shouldMorphMain - Whether to morph the entire main content
   * @param {boolean} isColorChange - Whether this is a color option change
   * @param {number} sequenceNumber - The sequence number of this variant change
   */
  #updateWithCachedHtml(cachedHtml, shouldMorphMain = false, isColorChange = false, sequenceNumber = 0) {
    // Defer is only useful for the initial rendering of the page. Remove it here.
    cachedHtml.querySelector('overflow-list[defer]')?.removeAttribute('defer');

    const textContent = cachedHtml.querySelector(`variant-picker script[type="application/json"]`)?.textContent;
    if (!textContent) return;

    // CAPTURE current user selection BEFORE morph to prevent race condition
    // When users click variants quickly, the morph might contain stale HTML with old selection
    // We preserve the current selection and restore it after morph completes
    const currentSelection = this.#captureCurrentSelection();
    const variants = JSON.parse(textContent);

    // Morph FIRST (updates DOM to new variant state)
    if (shouldMorphMain) {
      this.updateMain(cachedHtml);
      // When morphing main, variant picker is also morphed, so recache and recalculate
      this.#fieldsetCache.clear();
      this.#cacheFieldsetElements();
      this.#initializeColorNames();
      // Recalculate option availability after morph
      requestAnimationFrame(() => {
        this.updateOptionAvailability();
      });
    } else {
      this.updateVariantPicker(cachedHtml);

      // Recache fieldset elements after DOM update
      this.#fieldsetCache.clear();
      this.#cacheFieldsetElements();

      // Reinitialize color names after morph
      this.#initializeColorNames();

      // Recalculate option availability after morph
      // Server HTML has data-option-available based on global availability,
      // but we need to recalculate based on current selections
      // Use requestAnimationFrame to ensure DOM is fully updated
      requestAnimationFrame(() => {
        this.updateOptionAvailability();
      });
    }

    // RESTORE user selection AFTER morph to prevent selection reverting during fast clicks
    this.#restoreSelection(currentSelection);

    // DISPATCH EVENT AFTER morph completes
    // This ensures all DOM updates are complete before listeners act
    // Listeners should still clone if they morph from event HTML (defensive copying)
    if (this.selectedOptionId) {
      this.dispatchEvent(
        new VariantUpdateEvent(variants, this.selectedOptionId, {
          html: cachedHtml,
          productId: this.dataset.productId ?? '',
          newProduct: undefined,
        }, sequenceNumber)
      );
    }

    // Prefetch after size changes (not color changes - those use cache)
    if (!isColorChange) {
      this.#prefetchAfterSizeChange();
    }
  }

  /**
   * Updates the selected option.
   * @param {string | Element} target - The target element.
   */
  updateSelectedOption(target) {
    if (typeof target === 'string') {
      const targetElement = this.querySelector(`[data-option-value-id="${target}"]`);

      if (!targetElement) throw new Error('Target element not found');

      target = targetElement;
    }

    if (target instanceof HTMLInputElement) {
      target.checked = true;
    }

    if (target instanceof HTMLSelectElement) {
      const newValue = target.value;
      const newSelectedOption = Array.from(target.options).find((option) => option.value === newValue);

      if (!newSelectedOption) throw new Error('Option not found');

      for (const option of target.options) {
        option.removeAttribute('selected');
      }

      newSelectedOption.setAttribute('selected', 'selected');
    }
  }

  /**
   * Builds the request URL.
   * @param {HTMLElement} selectedOption - The selected option.
   * @param {string | null} [source] - The source.
   * @param {string[]} [sourceSelectedOptionsValues] - The source selected options values.
   * @returns {string} The request URL.
   */
  buildRequestUrl(selectedOption, source = null, sourceSelectedOptionsValues = []) {
    // this productUrl and pendingRequestUrl will be useful for the support of combined listing. It is used when a user changes variant quickly and those products are using separate URLs (combined listing).
    // We create a new URL and abort the previous fetch request if it's still pending.
    let productUrl = selectedOption.dataset.connectedProductUrl || this.#pendingRequestUrl || this.dataset.productUrl;
    this.#pendingRequestUrl = productUrl;
    const params = [];

    if (this.selectedOptionsValues.length && !source) {
      params.push(`option_values=${this.selectedOptionsValues.join(',')}`);
    } else if (source === 'product-card') {
      if (this.selectedOptionsValues.length) {
        params.push(`option_values=${sourceSelectedOptionsValues.join(',')}`);
      } else {
        params.push(`option_values=${selectedOption.dataset.optionValueId}`);
      }
    }

    // If variant-picker is a child of quick-add-component or swatches-variant-picker-component, we need to append section_id=section-rendering-product-card to the URL
    if (this.closest('quick-add-component') || this.closest('swatches-variant-picker-component')) {
      if (productUrl?.includes('?')) {
        productUrl = productUrl.split('?')[0];
      }
      return `${productUrl}?section_id=section-rendering-product-card&${params.join('&')}`;
    }
    return `${productUrl}?${params.join('&')}`;
  }

  /**
   * Fetches the updated section.
   * @param {string} requestUrl - The request URL.
   * @param {boolean} shouldMorphMain - If the entire main content should be morphed. By default, only the variant picker is morphed.
   * @param {boolean} isColorChange - Whether this is a color option change
   * @param {number} sequenceNumber - The sequence number of this variant change
   */
  fetchUpdatedSection(requestUrl, shouldMorphMain = false, isColorChange = false, sequenceNumber = 0) {
    // We use this to abort the previous fetch request if it's still pending.
    this.#abortController?.abort();
    this.#abortController = new AbortController();

    fetch(requestUrl, { signal: this.#abortController.signal })
      .then((response) => response.text())
      .then((responseText) => {
        // Check if this response is still current - discard stale responses
        if (sequenceNumber < this.#variantChangeSequence) {
          return; // A newer variant change has occurred, discard this response
        }

        this.#pendingRequestUrl = undefined;
        const html = new DOMParser().parseFromString(responseText, 'text/html');
        // Defer is only useful for the initial rendering of the page. Remove it here.
        html.querySelector('overflow-list[defer]')?.removeAttribute('defer');

        const textContent = html.querySelector(`variant-picker script[type="application/json"]`)?.textContent;
        if (!textContent) return;

        // CAPTURE current user selection BEFORE morph to prevent race condition
        // When users click variants quickly, the morph might contain stale HTML with old selection
        // We preserve the current selection and restore it after morph completes
        const currentSelection = this.#captureCurrentSelection();
        const variants = JSON.parse(textContent);

        // Morph FIRST (updates DOM to new variant state)
        if (shouldMorphMain) {
          this.updateMain(html);
          // When morphing main, variant picker is also morphed, so recache and recalculate
          this.#fieldsetCache.clear();
          this.#cacheFieldsetElements();
          this.#initializeColorNames();
          // Recalculate option availability after morph
          requestAnimationFrame(() => {
            this.updateOptionAvailability();
          });
        } else {
          this.updateVariantPicker(html);

          // Recache fieldset elements after DOM update
          this.#fieldsetCache.clear();
          this.#cacheFieldsetElements();

          // Reinitialize color names after morph
          this.#initializeColorNames();

          // Recalculate option availability after morph
          // Server HTML has data-option-available based on global availability,
          // but we need to recalculate based on current selections
          // Use requestAnimationFrame to ensure DOM is fully updated
          requestAnimationFrame(() => {
            this.updateOptionAvailability();
          });
        }

        // RESTORE user selection AFTER morph to prevent selection reverting during fast clicks
        this.#restoreSelection(currentSelection);

        // DISPATCH EVENT AFTER morph completes
        // This ensures all DOM updates are complete before listeners act
        // Listeners should still clone if they morph from event HTML (defensive copying)
        if (this.selectedOptionId) {
          this.dispatchEvent(
            new VariantUpdateEvent(variants, this.selectedOptionId, {
              html,
              productId: this.dataset.productId ?? '',
              newProduct: undefined,
            }, sequenceNumber)
          );
        }

        // Prefetch after size changes (not color changes - those use cache)
        if (!isColorChange) {
          this.#prefetchAfterSizeChange();
        }
      })
      .catch((error) => {
        if (error.name === 'AbortError') {
        }
      });
  }

  /**
   * @typedef {Object} NewProduct
   * @property {string} id
   * @property {string} url
   */

  /**
   * Re-renders the variant picker.
   * @param {Document} newHtml - The new HTML.
   * @returns {NewProduct | undefined} Information about the new product if it has changed, otherwise undefined.
   */
  updateVariantPicker(newHtml) {
    /** @type {NewProduct | undefined} */
    let newProduct;

    const newVariantPickerSource = newHtml.querySelector(this.tagName.toLowerCase());

    if (!newVariantPickerSource) {
      throw new Error('No new variant picker source found');
    }

    // For combined listings, the product might have changed, so update the related data attribute.
    if (newVariantPickerSource instanceof HTMLElement) {
      const newProductId = newVariantPickerSource.dataset.productId;
      const newProductUrl = newVariantPickerSource.dataset.productUrl;

      if (newProductId && newProductUrl && this.dataset.productId !== newProductId) {
        newProduct = { id: newProductId, url: newProductUrl };
      }

      this.dataset.productId = newProductId;
      this.dataset.productUrl = newProductUrl;
    }

  // Clone before morphing to avoid mutating shared Document
  const clonedVariantPicker = newVariantPickerSource.cloneNode(true);
  morph(this, clonedVariantPicker);

    // Update product-details to refresh app blocks
    this.#updateProductDetails(newHtml);


    return newProduct;
  }

  /**
   * Updates the product details section including app blocks
   * @param {Document} newHtml - The new HTML document
   */
  #updateProductDetails(newHtml) {
    // Find the current product details element
    const currentProductDetails = document.querySelector('[data-testid="product-information-details"]');
    if (!currentProductDetails) return;

    // Find the new product details element from the fetched HTML
    const newProductDetails = newHtml.querySelector('[data-testid="product-information-details"]');
    if (!newProductDetails) return;

    // Clone before morphing to avoid mutating shared Document
    const clonedProductDetails = newProductDetails.cloneNode(true);
    // Morph the product details to update app blocks
    morph(currentProductDetails, clonedProductDetails);
  }

  /**
   * Re-renders the entire main content.
   * @param {Document} newHtml - The new HTML.
   */
  updateMain(newHtml) {
    const main = document.querySelector('main');
    const newMain = newHtml.querySelector('main');

    if (!main || !newMain) {
      throw new Error('No new main source found');
    }

    // Clone before morphing to avoid mutating shared Document
    const clonedMain = newMain.cloneNode(true);
    morph(main, clonedMain);
  }

  /**
   * Gets the selected option.
   * @returns {HTMLInputElement | HTMLOptionElement | undefined} The selected option.
   */
  get selectedOption() {
    const selectedOption = this.querySelector('select option[selected], fieldset input:checked');

    if (!(selectedOption instanceof HTMLInputElement || selectedOption instanceof HTMLOptionElement)) {
      return undefined;
    }

    return selectedOption;
  }

  /**
   * Gets the selected option ID.
   * @returns {string | undefined} The selected option ID.
   */
  get selectedOptionId() {
    const { selectedOption } = this;
    if (!selectedOption) return undefined;
    const { optionValueId } = selectedOption.dataset;

    if (!optionValueId) {
      throw new Error('No option value ID found');
    }

    return optionValueId;
  }

  /**
   * Gets the selected options values.
   * @returns {string[]} The selected options values.
   */
  get selectedOptionsValues() {
    /** @type HTMLElement[] */
    const selectedOptions = Array.from(this.querySelectorAll('select option[selected], fieldset input:checked'));

    return selectedOptions.map((option) => {
      const { optionValueId } = option.dataset;

      if (!optionValueId) throw new Error('No option value ID found');

      return optionValueId;
    });
  }

  /**
   * Checks if the variant change is a color option change
   * @param {HTMLElement} target - The target element
   * @returns {boolean} True if it's a color option change
   */
  #isColorOptionChange(target) {
    return this.#isColorOption(target);
  }

  /**
   * Preloads images from cached HTML to prevent flashing on variant switch
   * Uses <link rel="preload"> for better Safari compatibility
   * @param {Element} htmlElement - The HTML element containing images
   */
  #preloadImagesFromHTML(htmlElement) {
    // Extract and preload gallery images for instant display
    // This prevents white flashing when switching to cached variant
    const mediaGallery = htmlElement.querySelector('media-gallery');
    if (!mediaGallery) return;

    // Get all product media images (not thumbnails, not zoom dialog images)
    const galleryImages = mediaGallery.querySelectorAll('.product-media__image');
    
    // Preload first 4 images to match our eager loading strategy
    // Gallery shows 2-4 images simultaneously in grid layout - all need preloading
    const imagesToPreload = Array.from(galleryImages).slice(0, 4);
    
    imagesToPreload.forEach((img) => {
      if (!(img instanceof HTMLImageElement)) return;
      
      // Get the src from the cached HTML
      const src = img.getAttribute('src') || img.dataset.src;
      if (!src || this.#preloadedImageUrls.has(src)) return;  // Skip if already preloaded
      
      // Use <link rel="preload"> for better Safari compatibility
      // Safari doesn't reliably cache new Image() - link preload is more reliable
      const preload = document.createElement('link');
      preload.rel = 'preload';
      preload.as = 'image';
      preload.href = src;
      
      // Handle srcset for responsive images
      const srcset = img.getAttribute('srcset');
      if (srcset) {
        preload.setAttribute('imagesrcset', srcset);
        const sizes = img.getAttribute('sizes');
        if (sizes) {
          preload.setAttribute('imagesizes', sizes);
        }
      }
      
      document.head.appendChild(preload);
      this.#preloadedImageUrls.add(src);
    });
  }
}

if (!customElements.get('variant-picker')) {
  customElements.define('variant-picker', VariantPicker);
}
