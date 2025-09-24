class StickyFilters {
    constructor(threshold = 95) {
      this.threshold = threshold;
      this.filter = null;
      this.observer = null;
      this.placeholder = null;
      this.isSticky = false;
      this.stickyOffset = threshold;
      this.init();
    }
  
    init() {
      const el = document.querySelector('.facets-block-wrapper');
      if (!el) return;
      this.filter = el;
      this.filter.classList.add('facets-block-wrapper--sticky-preparing');
      this.createTrigger();
    }
  
    createTrigger() {
      if (!this.filter) return;
  
      const trigger = document.createElement('div');
      trigger.className = 'sticky-filters-trigger';
      Object.assign(trigger.style, {
        position: 'absolute',
        top: `-${this.threshold}px`,
        height: '0',
        width: '100%',
        pointerEvents: 'none'
      });
      this.filter.parentNode?.insertBefore(trigger, this.filter);
  
      this.observer?.disconnect();
      this.observer = new IntersectionObserver((entries) => {
        entries.forEach(e => e.isIntersecting ? this.removeSticky() : this.addSticky());
      }, { threshold: 0 });
  
      this.observer.observe(trigger);
    }
  
    addSticky() {
      if (this.isSticky || !this.filter) return;
      const r = this.filter.getBoundingClientRect();
  
      if (!this.placeholder) {
        this.placeholder = document.createElement('div');
        this.placeholder.className = 'sticky-filters-placeholder';
        this.filter.parentNode?.insertBefore(this.placeholder, this.filter);
      }
  
      // placeholder boyutunu ayarla
      this.placeholder.style.height = `${r.height+6}px`;
      this.placeholder.style.width = `${r.width}px`;
  
      // sabitle
      Object.assign(this.filter.style, {
        position: 'fixed',
        top: `${this.stickyOffset}px`,
        left: `${r.left}px`,
        width: `${r.width}px`,
        zIndex: '999',
        margin: '0'
      });
  
      this.filter.classList.add('facets-block-wrapper--sticky');
      document.body.classList.add('filters-sticky-active');
      this.isSticky = true;
      this.dispatch('sticky-activated');
    }
  
    removeSticky() {
      if (!this.isSticky || !this.filter) return;
  
      this.isSticky = false;
      this.filter.classList.remove('facets-block-wrapper--sticky');
  
      // inline stilleri temizle
      ['position','top','left','width','zIndex','margin'].forEach(p => this.filter.style[p] = '');
  
      if (this.placeholder?.parentNode) this.placeholder.parentNode.removeChild(this.placeholder);
      this.placeholder = null;
  
      document.body.classList.remove('filters-sticky-active');
      this.dispatch('sticky-deactivated');
    }
  
    dispatch(type) {
      document.dispatchEvent(new CustomEvent(type, { detail: { filterElement: this.filter, isSticky: this.isSticky } }));
    }
  
    setThreshold(value) {
      this.threshold = value;
      this.stickyOffset = value;
      const trigger = document.querySelector('.sticky-filters-trigger');
      if (trigger) trigger.style.top = `-${this.threshold}px`;
    }
  
    destroy() {
      this.observer?.disconnect();
      document.querySelector('.sticky-filters-trigger')?.remove();
      if (this.isSticky) this.removeSticky();
  
      if (this.filter) {
        this.filter.classList.remove('facets-block-wrapper--sticky', 'facets-block-wrapper--sticky-preparing');
        ['position','top','left','width','zIndex','margin','willChange'].forEach(p => this.filter.style[p] = '');
      }
  
      document.body.classList.remove('filters-sticky-active');
    }
  }
  
  /* Başlatma */
  document.addEventListener('DOMContentLoaded', () => {
    if (document.querySelector('.facets-block-wrapper')) window.stickyFilters = new StickyFilters(95);
  });
  
  document.addEventListener('shopify:section:load', () => {
    window.stickyFilters?.destroy();
    // kısa gecikme: section yüklenince yeni elementi bulmak için
    setTimeout(() => {
      if (document.querySelector('.facets-block-wrapper')) window.stickyFilters = new StickyFilters(95);
    }, 10);
  });
  