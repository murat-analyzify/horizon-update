import { Component } from '@theme/component';
import { ThemeEvents, VariantUpdateEvent, ZoomMediaSelectedEvent } from '@theme/events';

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
  connectedCallback() {
    super.connectedCallback();

    const { signal } = this.#controller;
    const target = this.closest('.shopify-section, dialog');

    target?.addEventListener(ThemeEvents.variantUpdate, this.#handleVariantUpdate, { signal });
    this.refs.zoomDialogComponent?.addEventListener(ThemeEvents.zoomMediaSelected, this.#handleZoomMediaSelected, {
      signal,
    });
    
    // Skip filtering if this gallery came from variant cache
    // Cached galleries are already filtered on the server, re-filtering can hide images in Safari
    const isFromVariantCache = this.hasAttribute('data-skip-filter');
    
    if (isFromVariantCache) {
      this.classList.add('filtered');  // Mark as filtered without actually filtering
      this.removeAttribute('data-skip-filter');  // Clean up marker
      return;
    }
    
    // Lazy loading: filter images after page load
    if ('requestIdleCallback' in window) {
      requestIdleCallback(() => {
        this.#filterMediaImages(this);
      }, { timeout: 100 });
    } else {
      // Safari fallback
      setTimeout(() => {
        this.#filterMediaImages(this);
      }, 100);
    }
  }

  #controller = new AbortController();

  disconnectedCallback() {
    super.disconnectedCallback();

    this.#controller.abort();
  }
  
  /**
   * Filters media images - optimized version
   * @param {Element} container - Container holding media elements
   */
  #filterMediaImages(container) {
    // Skip if already filtered to prevent redundant processing
    // Filtering involves expensive DOM queries and string operations
    if (this.classList.contains('filtered')) return;
    
    // Find zoom-dialog once (for performance)
    const zoomDialog = container.querySelector('zoom-dialog');
    
    // Select all media elements once
    const allMediaElements = container.querySelectorAll('[ref="media[]"]');
    /** @type {Element[]} */
    const galleryMediaElements = [];
    
    // Filter main gallery media (in a single loop)
    allMediaElements.forEach((media) => {
      if (!zoomDialog || !zoomDialog.contains(media)) {
        galleryMediaElements.push(media);
      }
    });
    
    if (galleryMediaElements.length === 0) {
      this.classList.add('filtered');
      return;
    }
    
    /** @type {Map<string, Array<{element: Element, index: number}>>} */
    const fileNameToElements = new Map();
    
    // Collect file names and save with their indices
    galleryMediaElements.forEach((media, index) => {
      const img = media.querySelector('img');
      if (!img) return;
      
      const src = img.getAttribute('src');
      if (!src) return;
      
      const fileName = src.split('/').pop()?.split('?')[0];
      if (!fileName) return;
      
      if (!fileNameToElements.has(fileName)) {
        fileNameToElements.set(fileName, []);
      }
      fileNameToElements.get(fileName)?.push({ element: media, index });
    });
    
    if (fileNameToElements.size === 0) {
      this.classList.add('filtered');
      return;
    }
    
    const fileNames = Array.from(fileNameToElements.keys());
    const shortestFileName = fileNames.reduce((shortest, current) => 
      current.length < shortest.length ? current : shortest
    );
    
    const shortestNameWithoutExt = shortestFileName.split('.')[0] || shortestFileName;
    
    // Track indices to be hidden
    const hiddenIndices = new Set();
    
    // Apply filtering in the main gallery
    fileNameToElements.forEach((items, fileName) => {
      if (fileName !== shortestFileName && fileName.includes(shortestNameWithoutExt)) {
        items.forEach(({ element, index }) => {
          if (element instanceof HTMLElement) {
            element.style.display = 'none';
            element.setAttribute('aria-hidden', 'true');
            hiddenIndices.add(index);
          }
        });
      }
      else if (items.length > 1) {
        // Hide all except the first one
        items.slice(1).forEach(({ element, index }) => {
          if (element instanceof HTMLElement) {
            element.style.display = 'none';
            element.setAttribute('aria-hidden', 'true');
            hiddenIndices.add(index);
          }
        });
      }
    });
    
    // If zoom-dialog exists, also hide media and thumbnails at the same indices
    if (zoomDialog && hiddenIndices.size > 0) {
      const zoomMediaElements = zoomDialog.querySelectorAll('[ref="media[]"]');
      const thumbnails = zoomDialog.querySelectorAll('.dialog-thumbnails-list button');
      
      hiddenIndices.forEach(index => {
        const zoomMedia = zoomMediaElements[index];
        if (zoomMedia instanceof HTMLElement) {
          zoomMedia.style.display = 'none';
          zoomMedia.setAttribute('aria-hidden', 'true');
        }
        
        const thumbnail = thumbnails[index];
        if (thumbnail instanceof HTMLElement) {
          thumbnail.style.display = 'none';
          thumbnail.setAttribute('aria-hidden', 'true');
        }
      });
    }
    
    // Calculate visible media count and update layout class
    const visibleCount = galleryMediaElements.length - hiddenIndices.size;
    
    // Remove any existing count classes
    this.classList.remove('media-gallery--single-media', 'media-gallery--multiple-media');
    
    // Add appropriate class based on visible count
    if (visibleCount === 1) {
      this.classList.add('media-gallery--single-media');
    } else if (visibleCount > 1) {
      this.classList.add('media-gallery--multiple-media');
    }
    
    this.classList.add('filtered');
  }

  /**
   * Handles a variant update event by replacing the current media gallery with a new one.
   *
   * @param {VariantUpdateEvent} event - The variant update event.
   */
  #handleVariantUpdate = (event) => {
    const source = event.detail?.data?.html;

    if (!source) return;
    const newMediaGallery = source.querySelector('media-gallery');
    
    if (!newMediaGallery) return;

    // Check if the featured image has actually changed to prevent unnecessary image flashing
    // Compare image filenames since same color can have same image across sizes
    // but different media IDs or paths (/files/ vs /products/)
    const currentFirstImage = this.querySelector(".product-media__image");
    const newFirstImage = newMediaGallery.querySelector(
      ".product-media__image"
    );

    // Type guard and get image source
    let currentImageSrc = null;
    if (currentFirstImage instanceof HTMLImageElement) {
      currentImageSrc = currentFirstImage.src || currentFirstImage.dataset?.src;
    }

    let newImageSrc = null;
    if (newFirstImage instanceof HTMLImageElement) {
      newImageSrc = newFirstImage.src || newFirstImage.dataset?.src;
    }

    if (!currentImageSrc || !newImageSrc) {
      // Can't compare, replace the gallery
      this.replaceWith(newMediaGallery);
      return;
    }

    // Extract just the filename (e.g., "25882xBLACKxPrimary_72832441.jpg")
    // This handles cases where path differs (/files/ vs /products/) but image is same
    const currentFilename = currentImageSrc.split("/").pop()?.split("?")[0];
    const newFilename = newImageSrc.split("/").pop()?.split("?")[0];

    // Only replace the gallery if the image filename has actually changed
    // This prevents flashing when changing size but keeping the same color
    if (currentFilename !== newFilename) {
      // Mark gallery to skip filtering (already filtered on server)
      // Safari bug: Re-filtering can incorrectly hide images 2-4 before they load
      if (newMediaGallery instanceof HTMLElement) {
        newMediaGallery.setAttribute('data-skip-filter', 'true');
      }
      // connectedCallback of the new element will check this marker
      this.replaceWith(newMediaGallery);
    }
    // If the image filename is the same, don't replace the gallery (prevents flashing)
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
