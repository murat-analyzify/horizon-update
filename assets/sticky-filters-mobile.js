// @ts-check

/**
 * Mobil filtre toggle bileşenini yapışkan hale getiren kontrol sınıfı.
 */
class StickyFiltersMobile {
  /**
   * @param {number} [threshold=42]
   */
  constructor(threshold = 42) {
    /** @type {number} */
    this.threshold = threshold;
    /** @type {HTMLElement | null} */
    this.filterToggle = null;
    /** @type {IntersectionObserver | null} */
    this.observer = null;
    /** @type {HTMLElement | null} */
    this.placeholder = null;
    /** @type {boolean} */
    this.isSticky = false;
    /** @type {number} */
    this.stickyOffset = threshold;
    /** @type {boolean} */
    this.isMobile = false;
    this.init();
  }

  /**
   * @return {void}
   */
  init() {
    // Sadece mobil cihazlarda çalış
    if (!this.checkIsMobile()) return;
    
    const el = document.querySelector('.facets-toggle');
    if (!(el instanceof HTMLElement)) return;
    
    this.filterToggle = el;
    this.isMobile = true;
    this.filterToggle.classList.add('facets-toggle--sticky-preparing');
    this.createTrigger();
  }

  /**
   * @return {boolean}
   */
  checkIsMobile() {
    return window.innerWidth < 750;
  }

  /**
   * @return {void}
   */
  createTrigger() {
    const toggle = this.filterToggle;
    if (!this.isMobile || !(toggle instanceof HTMLElement)) return;

    const trigger = document.createElement('div');
    trigger.className = 'sticky-filters-mobile-trigger';
    Object.assign(trigger.style, {
      position: 'absolute',
      top: `-${this.threshold}px`,
      height: '0',
      width: '100%',
      pointerEvents: 'none'
    });
    toggle.parentNode?.insertBefore(trigger, toggle);

    this.observer?.disconnect();
    this.observer = new IntersectionObserver((entries) => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          this.removeSticky();
        } else {
          this.addSticky();
        }
      });
    }, { threshold: 0 });

    this.observer.observe(trigger);
  }

  /**
   * @return {void}
   */
  addSticky() {
    const toggle = this.filterToggle;
    if (this.isSticky || !this.isMobile || !(toggle instanceof HTMLElement)) return;
    
    const rect = toggle.getBoundingClientRect();

    let placeholder = this.placeholder;
    if (!(placeholder instanceof HTMLElement)) {
      placeholder = document.createElement('div');
      placeholder.className = 'sticky-filters-mobile-placeholder';
      toggle.parentNode?.insertBefore(placeholder, toggle);
      this.placeholder = placeholder;
    }

    // Placeholder boyutunu ayarla
    placeholder.style.height = `${rect.height}px`;
    placeholder.style.width = `${rect.width}px`;
    placeholder.style.visibility = 'hidden';
    placeholder.style.pointerEvents = 'none';

    // Sticky pozisyon ayarla
    Object.assign(toggle.style, {
      position: 'fixed',
      top: `${this.stickyOffset}px`,
      left: `${rect.left}px`,
      width: `${rect.width}px`,
      zIndex: '998',
      margin: '0',
      backgroundColor: 'var(--color-background)'
    });

    toggle.classList.add('facets-toggle--sticky');
    document.body.classList.add('filters-mobile-sticky-active');
    this.isSticky = true;
    this.dispatch('mobile-sticky-activated');
  }

  /**
   * @return {void}
   */
  removeSticky() {
    const toggle = this.filterToggle;
    if (!this.isSticky || !(toggle instanceof HTMLElement)) return;

    this.isSticky = false;
    toggle.classList.remove('facets-toggle--sticky');

    // Inline stilleri temizle
    const resetProps = /** @type {Array<'position' | 'top' | 'left' | 'width' | 'zIndex' | 'margin' | 'backgroundColor'>} */ (['position', 'top', 'left', 'width', 'zIndex', 'margin', 'backgroundColor']);
    resetProps.forEach((prop) => {
      toggle.style[prop] = '';
    });

    const placeholder = this.placeholder;
    if (placeholder instanceof HTMLElement && placeholder.parentNode) {
      placeholder.parentNode.removeChild(placeholder);
    }
    this.placeholder = null;

    document.body.classList.remove('filters-mobile-sticky-active');
    this.dispatch('mobile-sticky-deactivated');
  }

  /**
   * @param {'mobile-sticky-activated' | 'mobile-sticky-deactivated'} type
   * @return {void}
   */
  dispatch(type) {
    document.dispatchEvent(new CustomEvent(type, { 
      detail: { 
        filterElement: this.filterToggle, 
        isSticky: this.isSticky 
      } 
    }));
  }

  /**
   * @param {number} value
   * @return {void}
   */
  setThreshold(value) {
    this.threshold = value;
    this.stickyOffset = value;
    const trigger = document.querySelector('.sticky-filters-mobile-trigger');
    if (trigger instanceof HTMLElement) {
      trigger.style.top = `-${this.threshold}px`;
    }
  }

  /**
   * @return {void}
   */
  handleResize() {
    const wasMobile = this.isMobile;
    this.isMobile = this.checkIsMobile();
    
    if (wasMobile && !this.isMobile) {
      // Mobil'den desktop'a geçiş
      this.destroy();
    } else if (!wasMobile && this.isMobile) {
      // Desktop'tan mobil'e geçiş
      this.init();
    }
  }

  /**
   * @return {void}
   */
  destroy() {
    this.observer?.disconnect();
    document.querySelector('.sticky-filters-mobile-trigger')?.remove();
    
    if (this.isSticky) {
      this.removeSticky();
    }

    const toggle = this.filterToggle;
    if (toggle instanceof HTMLElement) {
      toggle.classList.remove('facets-toggle--sticky', 'facets-toggle--sticky-preparing');
      const resetProps = /** @type {Array<'position' | 'top' | 'left' | 'width' | 'zIndex' | 'margin' | 'backgroundColor'>} */ (['position', 'top', 'left', 'width', 'zIndex', 'margin', 'backgroundColor']);
      resetProps.forEach((prop) => {
        toggle.style[prop] = '';
      });
    }

    document.body.classList.remove('filters-mobile-sticky-active');
    this.isMobile = false;
  }
}

/* Başlatma */
document.addEventListener('DOMContentLoaded', () => {
  if (document.querySelector('.facets-toggle')) {
    /** @type {any} */ (window).stickyFiltersMobile = new StickyFiltersMobile(42);
  }
});

/* Resize olayını dinle */
window.addEventListener('resize', () => {
  const instance = /** @type {any} */ (window).stickyFiltersMobile;
  if (instance) {
    instance.handleResize();
  }
});

/* Shopify section yüklendiğinde yeniden başlat */
document.addEventListener('shopify:section:load', () => {
  /** @type {any} */ (window).stickyFiltersMobile?.destroy();
  // Kısa gecikme: section yüklenince yeni elementi bulmak için
  setTimeout(() => {
    if (document.querySelector('.facets-toggle')) {
      /** @type {any} */ (window).stickyFiltersMobile = new StickyFiltersMobile(42);
    }
  }, 10);
});
