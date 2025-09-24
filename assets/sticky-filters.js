// @ts-check

/**
 * Masaüstü filtre bileşenini yapışkan hale getirmek için kontrol sınıfı.
 */
class StickyFilters {
    /**
     * @param {number} [threshold=95]
     * @constructor
     */
    constructor(threshold = 95) {
      /** @type {number} */
      this.threshold = threshold;
      /** @type {HTMLElement | null} */
      this.filter = null;
      /** @type {IntersectionObserver | null} */
      this.observer = null;
      /** @type {HTMLElement | null} */
      this.placeholder = null;
      /** @type {boolean} */
      this.isSticky = false;
      /** @type {number} */
      this.stickyOffset = threshold;
      this.init();
    }

    /**
     * @return {void}
     */
    init() {
      const el = document.querySelector('.facets-block-wrapper');
      if (!(el instanceof HTMLElement)) return;
      this.filter = el;
      this.filter.classList.add('facets-block-wrapper--sticky-preparing');
      this.createTrigger();
    }

    /**
     * @return {void}
     */
    createTrigger() {
      const filter = this.filter;
      if (!(filter instanceof HTMLElement)) return;

      const trigger = document.createElement('div');
      trigger.className = 'sticky-filters-trigger';
      Object.assign(trigger.style, {
        position: 'absolute',
        top: `-${this.threshold}px`,
        height: '0',
        width: '100%',
        pointerEvents: 'none'
      });
      filter.parentNode?.insertBefore(trigger, filter);

      this.observer?.disconnect();
      this.observer = new IntersectionObserver((entries) => {
        entries.forEach(e => e.isIntersecting ? this.removeSticky() : this.addSticky());
      }, { threshold: 0 });

      this.observer.observe(trigger);
    }

    /**
     * @return {void}
     */
    addSticky() {
      const filter = this.filter;
      if (this.isSticky || !(filter instanceof HTMLElement)) return;
      const r = filter.getBoundingClientRect();
      const measuredTop = Math.round(r.top);
      const appliedTop = measuredTop >= 0 ? measuredTop : this.stickyOffset;

      if (!this.placeholder) {
        this.placeholder = document.createElement('div');
        this.placeholder.className = 'sticky-filters-placeholder';
        filter.parentNode?.insertBefore(this.placeholder, filter);
      }

      // placeholder boyutunu ayarla
      const placeholder = this.placeholder;
      if (placeholder instanceof HTMLElement) {
        placeholder.style.height = `${r.height + 10}px`;
        placeholder.style.width = `${r.width}px`;
      }

      // sabitle
      Object.assign(filter.style, {
        position: 'fixed',
        top: `${this.stickyOffset}px`,
        left: `${r.left}px`,
        width: `${r.width}px`,
        zIndex: '999',
        margin: '0'
      });

      const stickyRect = filter.getBoundingClientRect();
      filter.classList.add('facets-block-wrapper--sticky');
      document.body.classList.add('filters-sticky-active');
      this.isSticky = true;
      this.dispatch('sticky-activated');
    }

    /**
     * @return {void}
     */
    removeSticky() {
      const filter = this.filter;
      if (!this.isSticky || !(filter instanceof HTMLElement)) return;

      const beforeResetRect = filter.getBoundingClientRect();

      this.isSticky = false;
      filter.classList.remove('facets-block-wrapper--sticky');
      this.stickyOffset = this.threshold;

      // inline stilleri temizle
      const resetProps = /** @type {Array<'position' | 'top' | 'left' | 'width' | 'zIndex' | 'margin'>} */ (['position','top','left','width','zIndex','margin']);
      resetProps.forEach((prop) => {
        filter.style[prop] = '';
      });

      const placeholder = this.placeholder;
      if (placeholder?.parentNode) placeholder.parentNode.removeChild(placeholder);
      this.placeholder = null;

      const afterResetRect = filter.getBoundingClientRect();

      document.body.classList.remove('filters-sticky-active');
      this.dispatch('sticky-deactivated');
    }

    /**
     * @param {'sticky-activated' | 'sticky-deactivated'} type
     * @return {void}
     */
    dispatch(type) {
      document.dispatchEvent(new CustomEvent(type, { detail: { filterElement: this.filter, isSticky: this.isSticky } }));
    }

    /**
     * @param {number} value
     * @return {void}
     */
    setThreshold(value) {
      this.threshold = value;
      this.stickyOffset = value;
      const trigger = document.querySelector('.sticky-filters-trigger');
      if (trigger instanceof HTMLElement) {
        trigger.style.top = `-${this.threshold}px`;
      }
    }

    /**
     * @return {void}
     */
    destroy() {
      this.observer?.disconnect();
      document.querySelector('.sticky-filters-trigger')?.remove();
      if (this.isSticky) this.removeSticky();

      const filter = this.filter;
      if (filter instanceof HTMLElement) {
        filter.classList.remove('facets-block-wrapper--sticky', 'facets-block-wrapper--sticky-preparing');
        const resetProps = /** @type {Array<'position' | 'top' | 'left' | 'width' | 'zIndex' | 'margin' | 'willChange'>} */ (['position','top','left','width','zIndex','margin','willChange']);
        resetProps.forEach((prop) => {
          filter.style[prop] = '';
        });
      }

      document.body.classList.remove('filters-sticky-active');
    }
  }

  /* Başlatma */
  document.addEventListener('DOMContentLoaded', () => {
    if (document.querySelector('.facets-block-wrapper')) {
      /** @type {any} */ (window).stickyFilters = new StickyFilters(95);
    }
  });

  document.addEventListener('shopify:section:load', () => {
    /** @type {any} */ (window).stickyFilters?.destroy();
    // kısa gecikme: section yüklenince yeni elementi bulmak için
    setTimeout(() => {
      if (document.querySelector('.facets-block-wrapper')) {
        /** @type {any} */ (window).stickyFilters = new StickyFilters(95);
      }
    }, 10);
  });