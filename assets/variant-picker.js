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

  /** @type {number | null} */
  #hoverDebounceTimer = null;

  connectedCallback() {
    super.connectedCallback();

    this.addEventListener('change', this.variantChanged.bind(this));
    this.setupVariantHoverListeners();
    this.#setupColorHoverPrefetch();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    
    // Clean up debounce timer
    this.#clearDebounce();
    
    // Clear cache to prevent memory leaks
    this.#htmlCache.clear();
  }

  /**
   * Sets up hover listeners for color options to prefetch on hover
   */
  #setupColorHoverPrefetch() {
    // Use event delegation for better performance
    this.addEventListener('mouseenter', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      
      // Check if it's a color option element
      if (target.matches('input[type="radio"][data-option-value-id], .variant-option__button-label')) {
        const element = target.matches('input') ? target : target.querySelector('input[type="radio"]');
        if (element instanceof HTMLElement && this.#isColorOption(element)) {
          this.#debouncedPrefetch(element);
        }
      }
    }, true);

    // Clear debounce on mouse leave
    this.addEventListener('mouseleave', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      
      if (target.matches('input[type="radio"][data-option-value-id], .variant-option__button-label')) {
        this.#clearDebounce();
      }
    }, true);
  }

  /**
   * Debounced prefetch to avoid excessive requests when hovering quickly
   * @param {HTMLElement} element - The element to prefetch for
   */
  #debouncedPrefetch(element) {
    // Clear any existing timer
    this.#clearDebounce();
    
    // Set new timer
    this.#hoverDebounceTimer = window.setTimeout(() => {
      this.#prefetchSingleVariant(element);
      this.#hoverDebounceTimer = null;
    }, 150); // 150ms debounce delay
  }

  /**
   * Clears the debounce timer
   */
  #clearDebounce() {
    if (this.#hoverDebounceTimer !== null) {
      clearTimeout(this.#hoverDebounceTimer);
      this.#hoverDebounceTimer = null;
    }
  }

  /**
   * Prefetches a single variant HTML on hover
   * @param {HTMLElement} option - The option element
   */
  async #prefetchSingleVariant(option) {
    try {
      // Build URL with the hovered option as if it was selected
      const url = this.#buildHoverUrl(option);
      
      // Skip if already cached or being fetched
      if (!url || this.#htmlCache.has(url)) {
        return;
      }
            
      // Fetch and cache as text
      const response = await fetch(url);
      
      // Check for valid response
      if (!response.ok) {
        console.warn(`Failed to fetch variant HTML: ${response.status} ${response.statusText}`);
        return;
      }
      
      const text = await response.text();
      
      // Validate response content
      if (!text || text.trim().length === 0) {
        console.warn('Empty response received for variant HTML');
        return;
      }
      
      // Implement LRU: remove oldest entry if cache is full
      if (this.#htmlCache.size >= this.#MAX_CACHE_SIZE) {
        const firstKey = this.#htmlCache.keys().next().value;
        this.#htmlCache.delete(firstKey);
      }
      
      this.#htmlCache.set(url, text);
      
    } catch (error) {
      console.error('Error prefetching variant HTML on hover:', error);
    }
  }

  /**
   * Builds URL for hover with the hovered option replacing current selection
   * @param {HTMLElement} hoveredOption - The hovered option element
   * @returns {string} The URL with hovered option
   */
  #buildHoverUrl(hoveredOption) {
    // Get the fieldset this option belongs to
    const fieldset = hoveredOption.closest('fieldset');
    if (!fieldset) return this.buildRequestUrl(hoveredOption);

    // Get all currently selected options
    const selectedOptions = Array.from(this.querySelectorAll('select option[selected], fieldset input:checked'));
    
    // Create array of option value IDs, replacing the one from same fieldset with hovered one
    const optionValueIds = selectedOptions
      .filter(option => option instanceof HTMLElement)
      .map(option => {
        // If this option is from the same fieldset as hovered option, use hovered option's ID
        if (option.closest('fieldset') === fieldset) {
          return hoveredOption.dataset.optionValueId;
        }
        return option.dataset.optionValueId;
      })
      .filter(id => id !== undefined);

    // If the hovered option's fieldset has no selected option yet, add it
    const hasFieldsetOption = selectedOptions.some(opt => opt.closest('fieldset') === fieldset);
    if (!hasFieldsetOption && hoveredOption.dataset.optionValueId) {
      optionValueIds.push(hoveredOption.dataset.optionValueId);
    }

    // Build URL with these option values
    let productUrl = hoveredOption.dataset.connectedProductUrl || this.dataset.productUrl;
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
   * Sets up event delegation listeners for variant hover interactions
   */
  setupVariantHoverListeners() {
    // Use event delegation for better performance
    this.addEventListener('mouseenter', this.handleVariantHover.bind(this), true);
    this.addEventListener('mouseleave', this.handleVariantLeave.bind(this), true);
  }
  
  /**
   * Unified hover handler using event delegation
   * @param {Event} event - The hover event
   */
  handleVariantHover(event) {
    const target = event.target;
    
    // Type guard for HTMLElement
    if (!(target instanceof HTMLElement)) return;
    
    // Check if target is a relevant element
    if (!this.isVariantElement(target)) return;
    
    const fieldset = target.closest('fieldset.variant-option, .variant-option--dropdowns');
    if (!fieldset) return;
    
    const variantName = this.getVariantName(target);
    if (!variantName) return;
    
    const swatchValue = fieldset.querySelector('.variant-option__swatch-value');
    if (swatchValue) {
      swatchValue.textContent = variantName;
    }
  }
  
  /**
   * Unified leave handler using event delegation
   * @param {Event} event - The leave event
   */
  handleVariantLeave(event) {
    const target = event.target;
    
    // Type guard for HTMLElement
    if (!(target instanceof HTMLElement)) return;
    
    if (!this.isVariantElement(target)) return;
    
    const fieldset = target.closest('fieldset.variant-option, .variant-option--dropdowns');
    if (!fieldset) return;
    
    const swatchValue = fieldset.querySelector('.variant-option__swatch-value');
    if (!swatchValue) return;
    
    // Reset to selected or default value
    const selectedName = this.getSelectedVariantName(fieldset);
    swatchValue.textContent = selectedName;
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

    this.updateSelectedOption(event.target);
    this.dispatchEvent(new VariantSelectedEvent({ id: event.target.dataset.optionValueId ?? '' }));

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
    
    if (cachedHtmlText && isOnProductPage && this.#isColorOptionChange(event.target)) {
      
      // Parse cached HTML text into a fresh Document
      const cachedHtml = new DOMParser().parseFromString(cachedHtmlText, 'text/html');
      
      // Use cached HTML instead of fetching
      this.#updateWithCachedHtml(cachedHtml, loadsNewProduct);
      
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
    this.fetchUpdatedSection(requestUrl, loadsNewProduct);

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
   * Updates the page with cached HTML
   * @param {Document} cachedHtml - The cached HTML document
   * @param {boolean} shouldMorphMain - Whether to morph the entire main content
   */
  #updateWithCachedHtml(cachedHtml, shouldMorphMain = false) {
    // Defer is only useful for the initial rendering of the page. Remove it here.
    cachedHtml.querySelector('overflow-list[defer]')?.removeAttribute('defer');

    const textContent = cachedHtml.querySelector(`variant-picker script[type="application/json"]`)?.textContent;
    if (!textContent) return;

    if (shouldMorphMain) {
      this.updateMain(cachedHtml);
    } else {
      const newProduct = this.updateVariantPicker(cachedHtml);

      // We grab the variant object from the response and dispatch an event with it.
      if (this.selectedOptionId) {
        this.dispatchEvent(
          new VariantUpdateEvent(JSON.parse(textContent), this.selectedOptionId, {
            html: cachedHtml,
            productId: this.dataset.productId ?? '',
            newProduct,
          })
        );
      }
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
   */
  fetchUpdatedSection(requestUrl, shouldMorphMain = false) {
    // We use this to abort the previous fetch request if it's still pending.
    this.#abortController?.abort();
    this.#abortController = new AbortController();

    fetch(requestUrl, { signal: this.#abortController.signal })
      .then((response) => response.text())
      .then((responseText) => {
        this.#pendingRequestUrl = undefined;
        const html = new DOMParser().parseFromString(responseText, 'text/html');
        // Defer is only useful for the initial rendering of the page. Remove it here.
        html.querySelector('overflow-list[defer]')?.removeAttribute('defer');

        const textContent = html.querySelector(`variant-picker script[type="application/json"]`)?.textContent;
        if (!textContent) return;

        if (shouldMorphMain) {
          this.updateMain(html);
        } else {
          const newProduct = this.updateVariantPicker(html);

          // We grab the variant object from the response and dispatch an event with it.
          if (this.selectedOptionId) {
            this.dispatchEvent(
              new VariantUpdateEvent(JSON.parse(textContent), this.selectedOptionId, {
                html,
                productId: this.dataset.productId ?? '',
                newProduct,
              })
            );
          }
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

    morph(this, newVariantPickerSource);
    
    // Re-setup hover listeners after morphing
    this.setupVariantHoverListeners();

    return newProduct;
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

    morph(main, newMain);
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
}

if (!customElements.get('variant-picker')) {
  customElements.define('variant-picker', VariantPicker);
}
