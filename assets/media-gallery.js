import { Component } from '@theme/component';
import { ThemeEvents, VariantUpdateEvent, ZoomMediaSelectedEvent } from '@theme/events';
import { morph } from '@theme/morph';

/**
 * A custom element that renders a media gallery.
 *
 * @typedef {object} Refs
 * @property {import('./zoom-dialog').ZoomDialog} [zoomDialogComponent] - The zoom dialog component.
 * @property {import('./slideshow').Slideshow} [slideshow] - The slideshow component.
 * @property {HTMLElement[]} [media] - The media elements.
 *
 * @extends Component<Refs>
 */
export class MediaGallery extends Component {
  /** @type {number} */
  #lastProcessedSequence = 0;

  connectedCallback() {
    super.connectedCallback();

    const { signal } = this.#controller;
    const target = this.closest('.shopify-section, dialog');

    target?.addEventListener(ThemeEvents.variantUpdate, this.#handleVariantUpdate, { signal });
    this.refs.zoomDialogComponent?.addEventListener(ThemeEvents.zoomMediaSelected, this.#handleZoomMediaSelected, {
      signal,
    });
    
    // Check if this is a variant switch (instant) or initial load (async)
    const isVariantSwitch = this.hasAttribute('data-variant-switch');
    if (isVariantSwitch) {
      this.removeAttribute('data-variant-switch');
      // Variant switch: filter immediately for instant display (no flash)
      this.#filterMediaByColor();
      this.classList.add('filtered');
    } else {
      // Initial page load: filter async to avoid blocking
      if ('requestIdleCallback' in window) {
        requestIdleCallback(() => {
          this.#filterMediaByColor();
          this.classList.add('filtered');
        }, { timeout: 100 });
      } else {
        setTimeout(() => {
          this.#filterMediaByColor();
          this.classList.add('filtered');
        }, 100);
      }
    }
  }

  #controller = new AbortController();

  disconnectedCallback() {
    super.disconnectedCallback();

    this.#controller.abort();
  }

  /**
   * Hides a thumbnail at the given index in zoom dialog
   * @param {number} index - Index of the thumbnail to hide
   */
  #hideThumbnail(index) {
    const thumbnails = this.querySelectorAll('.dialog-thumbnails-list button');
    const thumbnail = thumbnails[index];
    if (thumbnail instanceof HTMLElement) {
      thumbnail.style.display = 'none';
      thumbnail.setAttribute('aria-hidden', 'true');
    }
  }

  /**
   * Shows a thumbnail at the given index in zoom dialog
   * @param {number} index - Index of the thumbnail to show
   */
  #showThumbnail(index) {
    const thumbnails = this.querySelectorAll('.dialog-thumbnails-list button');
    const thumbnail = thumbnails[index];
    if (thumbnail instanceof HTMLElement) {
      thumbnail.style.display = '';
      thumbnail.removeAttribute('aria-hidden');
    }
  }

  /**
   * Filters media by selected color using data-media-color attribute
   * This is a backup filter that works even when Liquid filtering fails
   * Uses two-pass approach: filters main gallery, then syncs zoom-dialog
   * Only deduplicates Primary images - shows ALL Alt images (Alt1, Alt2, etc.)
   * Updates layout classes based on visible media count
   * Also filters thumbnails to match visible zoom media
   */
  #filterMediaByColor() {
    // Get selected color from variant picker
    const section = this.closest('.shopify-section, dialog');
    const variantPicker = section?.querySelector('variant-picker');
    if (!variantPicker) return;
    
    // Find checked color input
    const colorInputs = variantPicker.querySelectorAll('input[type="radio"]');
    let selectedColor = null;
    
    for (const input of colorInputs) {
      if (!(input instanceof HTMLInputElement)) continue;
      const fieldset = input.closest('fieldset.variant-option');
      const fieldsetName = fieldset?.querySelector('.variant-option__name')?.textContent?.toLowerCase() || '';
      const isColorField = fieldsetName.includes('color') || fieldsetName.includes('colour');
      
      if (isColorField && input.checked) {
        selectedColor = input.value.replace(/[^a-zA-Z0-9]+/g, '').toUpperCase();
        break;
      }
    }
    
    if (!selectedColor) return; // No color selected
    
    const zoomDialog = this.querySelector('zoom-dialog');
    const allMedia = this.querySelectorAll('[ref="media[]"]');
    
    // Helper to check if image is a Primary image
    /** @param {string} filename */
    const isPrimaryImage = (filename) => {
      return filename.toUpperCase().includes('PRIMARY');
    };
    
    const seenPrimaryImages = new Set();
    
    // FIRST PASS: Filter main gallery by color, deduplicate only Primary images
    allMedia.forEach((mediaItem) => {
      if (!(mediaItem instanceof HTMLElement)) return;
      
      // SKIP zoom-dialog on first pass
      if (zoomDialog && zoomDialog.contains(mediaItem)) {
        return;
      }
      
      const mediaColor = (mediaItem.dataset.mediaColor || '').toUpperCase();
      
      // Explicitly hide images without color data when color filtering is active
      if (!mediaColor || mediaColor === 'NO-COLOR-DATA') {
        mediaItem.style.display = 'none';
        mediaItem.setAttribute('aria-hidden', 'true');
        return;
      }
      
      // Check if color matches (search for color in data attribute)
      if (!mediaColor.includes(selectedColor) && !selectedColor.includes(mediaColor)) {
        mediaItem.style.display = 'none';
        mediaItem.setAttribute('aria-hidden', 'true');
        return;
      }
      
      // Color matches - check if it's a Primary image
      const img = mediaItem.querySelector('img');
      const src = img?.getAttribute('src') || '';
      const filename = src.split('/').pop()?.split('?')[0] || '';
      
      if (isPrimaryImage(filename)) {
        // This is a Primary image - deduplicate
        if (seenPrimaryImages.size > 0) {
          // Already have a Primary image - hide this one
          mediaItem.style.display = 'none';
          mediaItem.setAttribute('aria-hidden', 'true');
        } else {
          // First Primary image - show it
          seenPrimaryImages.add(filename);
          mediaItem.style.display = '';
          mediaItem.removeAttribute('aria-hidden');
        }
      } else {
        // This is an Alt image - show ALL of them (no deduplication)
        mediaItem.style.display = '';
        mediaItem.removeAttribute('aria-hidden');
      }
    });
    
    // SECOND PASS: Filter zoom-dialog to match main gallery
    const zoomSeenPrimary = new Set();
    const zoomMediaArray = Array.from(allMedia).filter(el => zoomDialog && zoomDialog.contains(el));
    
    zoomMediaArray.forEach((mediaItem, index) => {
      if (!(mediaItem instanceof HTMLElement)) return;
      
      const mediaColor = (mediaItem.dataset.mediaColor || '').toUpperCase();
      
      // Explicitly hide images without color data when color filtering is active
      if (!mediaColor || mediaColor === 'NO-COLOR-DATA') {
        mediaItem.style.display = 'none';
        mediaItem.setAttribute('aria-hidden', 'true');
        this.#hideThumbnail(index);
        return;
      }
      
      // Filter by color
      if (!mediaColor.includes(selectedColor) && !selectedColor.includes(mediaColor)) {
        mediaItem.style.display = 'none';
        mediaItem.setAttribute('aria-hidden', 'true');
        this.#hideThumbnail(index);
        return;
      }
      
      // Color matches - check if it's a Primary image
      const img = mediaItem.querySelector('img');
      const src = img?.getAttribute('src') || '';
      const filename = src.split('/').pop()?.split('?')[0] || '';
      
      if (isPrimaryImage(filename)) {
        // This is a Primary image - deduplicate
        if (zoomSeenPrimary.size > 0) {
          mediaItem.style.display = 'none';
          mediaItem.setAttribute('aria-hidden', 'true');
          this.#hideThumbnail(index);
        } else {
          // First Primary image - show it
          zoomSeenPrimary.add(filename);
          mediaItem.style.display = '';
          mediaItem.removeAttribute('aria-hidden');
          this.#showThumbnail(index);
        }
      } else {
        // This is an Alt image - show ALL of them (no deduplication)
        mediaItem.style.display = '';
        mediaItem.removeAttribute('aria-hidden');
        this.#showThumbnail(index);
      }
    });
    
    // Update layout classes based on visible media count
    const visibleMedia = Array.from(allMedia).filter(el => {
      if (!(el instanceof HTMLElement)) return false;
      if (zoomDialog && zoomDialog.contains(el)) return false;
      return el.style.display !== 'none';
    });
    
    const visibleMainCount = visibleMedia.length;
    
    // Remove previous layout classes from all media containers
    allMedia.forEach(el => {
      if (el instanceof HTMLElement) {
        el.classList.remove('last-visible-media');
      }
    });
    
    this.classList.remove('media-gallery--single-media', 'media-gallery--multiple-media', 'media-gallery--odd-count', 'media-gallery--even-count');
    
    if (visibleMainCount === 1) {
      this.classList.add('media-gallery--single-media');
    } else if (visibleMainCount > 1) {
      this.classList.add('media-gallery--multiple-media');
      
      // Add odd/even count class
      if (visibleMainCount % 2 === 1) {
        this.classList.add('media-gallery--odd-count');
      } else {
        this.classList.add('media-gallery--even-count');
      }
      
      // Mark the last visible media container
      const lastVisibleMedia = visibleMedia[visibleMedia.length - 1];
      if (lastVisibleMedia instanceof HTMLElement) {
        lastVisibleMedia.classList.add('last-visible-media');
      }
    }
  }

  /**
   * Handles a variant update event by replacing the current media gallery with a new one.
   *
   * @param {VariantUpdateEvent} event - The variant update event.
   */
  #handleVariantUpdate = (event) => {
    // Check sequence to prevent processing stale events
    const sequenceNumber = event.detail?.sequenceNumber || 0;
    if (sequenceNumber < this.#lastProcessedSequence) {
      return; // Ignore stale event
    }
    this.#lastProcessedSequence = sequenceNumber;

    const source = event.detail?.data?.html;
    if (!source) return;
    
    const newMediaGallery = source.querySelector('media-gallery');
    if (!newMediaGallery) return;

    // Validate new gallery has valid images
    const newFirstImage = newMediaGallery.querySelector(".product-media__image");
    if (!newFirstImage) return;

    const newSrc = newFirstImage instanceof HTMLImageElement ? 
      (newFirstImage.src || newFirstImage.dataset?.src) : null;
    if (!newSrc) return;

    // Compare featured images
    const currentFirstImage = this.querySelector(".product-media__image");
    const currentSrc = currentFirstImage instanceof HTMLImageElement ? 
      (currentFirstImage.src || currentFirstImage.dataset?.src) : null;

    // Use morph to safely update gallery without destroying component state
    // This preserves caches, event listeners, and avoids layout shifts
    // Clone before morphing to avoid mutating shared Document
    const clonedMediaGallery = newMediaGallery.cloneNode(true);
    morph(this, clonedMediaGallery);

    // If image changed (color changed), re-filter immediately
    const currentFilename = currentSrc?.split("/").pop()?.split("?")[0];
    const newFilename = newSrc.split("/").pop()?.split("?")[0];

    if (!currentSrc || currentFilename !== newFilename) {
      // Color changed or no current image - filter immediately
      this.#filterMediaByColor();
      this.classList.add('filtered');
    } else {
      // Same color, different size - re-filter to handle variant data changes
      this.#filterMediaByColor();
    }
  };

  /**
   * Handles the 'zoom-media:selected' event.
   * @param {ZoomMediaSelectedEvent} event - The zoom-media:selected event.
   */
  #handleZoomMediaSelected = async (event) => {
    this.slideshow?.select(event.detail.index, undefined, { animate: false });
  };

  /**
   * Zooms the media gallery.
   *
   * @param {number} index - The index of the media to zoom.
   * @param {PointerEvent} event - The pointer event.
   */
  zoom(index, event) {
    this.refs.zoomDialogComponent?.open(index, event);
  }

  get slideshow() {
    return this.refs.slideshow;
  }

  get media() {
    return this.refs.media;
  }

  get presentation() {
    return this.dataset.presentation;
  }
}

if (!customElements.get('media-gallery')) {
  customElements.define('media-gallery', MediaGallery);
}
