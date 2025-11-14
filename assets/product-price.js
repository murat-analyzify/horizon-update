import { ThemeEvents, VariantUpdateEvent } from '@theme/events';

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
        if (compareAtPrice) compareAtPrice.style.display = 'none';
        if (discountBadge) discountBadge.style.display = 'none';
      }
      return;
    }

    // If variant is available, update with price from server HTML
    // This handles both initial load and switching back from unavailable variants
    if (newPrice) {
      if (currentPrice.innerHTML !== newPrice.innerHTML) {
        currentPrice.replaceWith(newPrice);
      }
    }
  };
}

if (!customElements.get('product-price')) {
  customElements.define('product-price', ProductPrice);
}
