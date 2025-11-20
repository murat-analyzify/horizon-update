import { ThemeEvents, VariantUpdateEvent } from '@theme/events';
import { morph } from '@theme/morph';

/**
 * A custom element that displays a product price.
 * This component listens for variant update events and updates the price display accordingly.
 * It handles price updates from two different sources:
 * 1. Variant picker (in quick add modal or product page)
 * 2. Swatches variant picker (in product cards)
 */
class ProductPrice extends HTMLElement {
  connectedCallback() {
    const closestSection = this.closest('.shopify-section, dialog');
    if (!closestSection) return;
    closestSection.addEventListener(ThemeEvents.variantUpdate, this.updatePrice);
    
    // Check initial state on page load
    this.#checkInitialState();
  }
  
  /**
   * Checks if the initial variant is unavailable and updates price accordingly
   * This ensures consistency between initial page load and variant changes
   */
  #checkInitialState() {
    // Get variant data from the page
    const variantsScript = document.querySelector('[data-product-variants]');
    if (!variantsScript) return;
    
    try {
      const variants = JSON.parse(variantsScript.textContent || '[]');
      
      // Get current variant ID from URL
      const urlParams = new URLSearchParams(window.location.search);
      const variantId = urlParams.get('variant');
      
      if (!variantId) return;
      
      // Find the current variant
      const currentVariant = variants.find((/** @type {any} */ v) => v.id === parseInt(variantId));
      
      // If variant is unavailable, update price immediately
      if (currentVariant && !currentVariant.available) {
        const priceContainer = this.querySelector('[ref="priceContainer"]');
        const priceSpan = priceContainer?.querySelector('.price');
        
        if (priceSpan) {
          priceSpan.textContent = this.#getUnavailableText();
          
          // Hide compare-at-price and discount badge
          const compareAtPrice = priceContainer?.querySelector('.compare-at-price');
          const discountBadge = priceContainer?.querySelector('.discount-badge');
          if (compareAtPrice instanceof HTMLElement) compareAtPrice.style.display = 'none';
          if (discountBadge instanceof HTMLElement) discountBadge.style.display = 'none';
        }
      }
    } catch (error) {
      // Silently fail if variant data is not available
      console.warn('Could not check initial variant state:', error);
    }
  }

  disconnectedCallback() {
    const closestSection = this.closest('.shopify-section, dialog');
    if (!closestSection) return;
    closestSection.removeEventListener(ThemeEvents.variantUpdate, this.updatePrice);
  }

  /**
   * Gets translation for unavailable text
   * @returns {string} The translation for "unavailable"
   */
  #getUnavailableText() {
    // @ts-ignore - Theme is a global object set by Shopify
    const themeTranslations = window.Theme?.translations || {};
    return themeTranslations.unavailable || 'Not available';
  }

  /**
   * Updates the price.
   * @param {VariantUpdateEvent} event - The variant update event.
   */
  updatePrice = (event) => {
    if (event.detail.data.newProduct) {
      this.dataset.productId = event.detail.data.newProduct.id;
    } else if (event.target instanceof HTMLElement && event.target.dataset.productId !== this.dataset.productId) {
      return;
    }

    const currentPrice = this.querySelector('[ref="priceContainer"]');
    if (!currentPrice) return;

    const newPrice = event.detail.data.html.querySelector('product-price [ref="priceContainer"]');
    
    // Check if variant is unavailable
    const isUnavailable = event.detail.resource == null || event.detail.resource.available === false;

    // If variant is unavailable, always show "Not available" (even if server returned a fallback price)
    if (isUnavailable) {
      const priceSpan = currentPrice.querySelector('.price');
      if (priceSpan) {
        priceSpan.textContent = this.#getUnavailableText();
        // Hide compare-at-price and discount badge for unavailable variants
        const compareAtPrice = currentPrice.querySelector('.compare-at-price');
        const discountBadge = currentPrice.querySelector('.discount-badge');
        if (compareAtPrice instanceof HTMLElement) compareAtPrice.style.display = 'none';
        if (discountBadge instanceof HTMLElement) discountBadge.style.display = 'none';
      }
      return;
    }

    // If variant is available, update with price from server HTML
    // Use morph for safe DOM updates that preserve elements
    if (newPrice) {
      // Clone before morphing to avoid mutating shared Document
      const clonedPrice = newPrice.cloneNode(true);
      morph(currentPrice, clonedPrice);
    }
  };
}

if (!customElements.get('product-price')) {
  customElements.define('product-price', ProductPrice);
}
