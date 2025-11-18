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
  connectedCallback() {
    super.connectedCallback();

    const { signal } = this.#controller;
    const target = this.closest('.shopify-section, dialog');

    target?.addEventListener(ThemeEvents.variantUpdate, this.#handleVariantUpdate, { signal });
    this.refs.zoomDialogComponent?.addEventListener(ThemeEvents.zoomMediaSelected, this.#handleZoomMediaSelected, {
      signal,
    });
    
    // Note: Removed data-skip-filter logic because server-side filtering is not working
    // Always filter on client-side to ensure correct media visibility
    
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
  
  /** @type {string | null} - Cache key for filtering to avoid redundant work */
  #filterCacheKey = null;

  disconnectedCallback() {
    super.disconnectedCallback();

    // Cancel any pending animation frame to prevent memory leaks
    if (this.#updatePending) {
      cancelAnimationFrame(this.#updatePending);
      this.#updatePending = null;
    }

    this.#controller.abort();
  }
  
  /**
   * Updates the last-visible-odd class on the appropriate media element
   * Works with already-filtered galleries (from server or client-side filtering)
   * Uses requestAnimationFrame to batch DOM updates and prevent flickering
   */
  #updateLastVisibleClass() {
    // Cancel any pending update to avoid redundant work
    if (this.#updatePending) {
      cancelAnimationFrame(this.#updatePending);
    }
    
    // Schedule the update for the next animation frame
    this.#updatePending = requestAnimationFrame(() => {
      const zoomDialog = this.querySelector('zoom-dialog');
      const allMedia = this.querySelectorAll('[ref="media[]"]');
      
      const galleryMedia = [];
      const visible = [];
      
      for (const media of allMedia) {
        if (zoomDialog?.contains(media) || !(media instanceof HTMLElement)) continue;
        
        galleryMedia.push(media);
        
        if (media.getAttribute('aria-hidden') !== 'true' && media.style.display !== 'none') {
          visible.push(media);
        }
      }
    
      const count = visible.length;
      const lastVisibleElement = visible[count - 1];
      const shouldMarkLastOdd = count > 1 && count % 2 !== 0;
      
      // Batch all class updates together to minimize reflows
      for (const el of galleryMedia) {
        el.classList.toggle('last-visible-odd', el === lastVisibleElement && shouldMarkLastOdd);
      }
      
      this.classList.toggle('media-gallery--single-media', count === 1);
      this.classList.toggle('media-gallery--multiple-media', count > 1);
      
      // Clear the pending flag
      this.#updatePending = null;
    });
  }
  
  /** @type {number | null} */
  #updatePending = null;
  
  /**
   * Filters media images - optimized version with caching
   * @param {Element} container - Container holding media elements
   */
  #filterMediaImages(container) {
    // Skip if already filtered to prevent redundant processing
    // Filtering involves expensive DOM queries and string operations
    if (this.classList.contains('filtered')) return;
    
    // Generate a cache key based on media content to avoid re-filtering identical content
    const cacheKey = this.#generateMediaCacheKey(container);
    if (cacheKey && cacheKey === this.#filterCacheKey) {
      // Same content, just mark as filtered and update classes
      this.classList.add('filtered');
      this.#updateLastVisibleClass();
      return;
    }
    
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
    
    // Mark as filtered
    this.classList.add('filtered');
    
    // Save cache key to avoid re-filtering same content
    this.#filterCacheKey = cacheKey;
    
    // Update layout classes and last-visible-odd
    this.#updateLastVisibleClass();
  }
  
  /**
   * Generates a lightweight cache key based on media content
   * @param {Element} container - Container holding media elements
   * @returns {string | null} Cache key or null if not enough data
   */
  #generateMediaCacheKey(container) {
    const allMedia = container.querySelectorAll('[ref="media[]"]');
    if (allMedia.length === 0) return null;
    
    // Create a lightweight signature: count + first 3 image sources
    // This is much faster than deep comparison but catches most changes
    const signatures = [];
    let count = 0;
    
    for (const media of allMedia) {
      if (count >= 3) break; // Only check first 3 for performance
      const img = media.querySelector('img');
      if (img) {
        const src = img.getAttribute('src') || img.getAttribute('data-src') || '';
        // Just use filename, not full path
        const filename = src.split('/').pop()?.split('?')[0] || '';
        if (filename) {
          signatures.push(filename);
          count++;
        }
      }
    }
    
    return `${allMedia.length}-${signatures.join(',')}`;
  }
  
  /**
   * Morphs the gallery and intelligently re-filters only if needed
   * @param {Element} newMediaGallery - New media gallery element
   */
  #morphAndRefilter(newMediaGallery) {
    // Check if content is actually different before doing expensive work
    const newCacheKey = this.#generateMediaCacheKey(newMediaGallery);
    const contentChanged = newCacheKey !== this.#filterCacheKey;
    
    // Always morph for smooth transition
    morph(this, newMediaGallery);
    
    // Only re-filter if content actually changed
    if (contentChanged) {
      this.classList.remove('filtered');
      this.#filterCacheKey = null; // Invalidate cache
      this.#filterMediaImages(this);
    } else {
      // Content is the same, just update classes without re-filtering
      this.#updateLastVisibleClass();
    }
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
      // Can't compare, morph the gallery for smooth transition
      this.#morphAndRefilter(newMediaGallery);
      return;
    }

    // Extract just the filename (e.g., "25882xBLACKxPrimary_72832441.jpg")
    // This handles cases where path differs (/files/ vs /products/) but image is same
    const currentFilename = currentImageSrc.split("/").pop()?.split("?")[0];
    const newFilename = newImageSrc.split("/").pop()?.split("?")[0];

    // Only morph the gallery if the image filename has actually changed
    // This prevents flashing when changing size but keeping the same color
    if (currentFilename !== newFilename) {
      // Morph the gallery for smooth transition instead of replacing
      this.#morphAndRefilter(newMediaGallery);
    }
    // If the image filename is the same, don't morph the gallery (prevents flashing)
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
