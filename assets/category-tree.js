// @ts-check

/**
 * @typedef {Object} CategoryTreeElement
 * @property {string} catKey
 */

/**
 * Category Tree Component
 * Handles category hierarchy navigation and filtering
 */
if (typeof /** @type {any} */ (window).CategoryTree === 'undefined') {
  /** @type {any} */ (window).CategoryTree = class CategoryTree {
    /**
     * @param {HTMLElement} container
     */
    constructor(container) {
      if (!container) {
        throw new Error('CategoryTree requires a valid container element');
      }
      
      if (!(container instanceof HTMLElement)) {
        throw new TypeError('Container must be an HTMLElement');
      }
      
      this.container = container;
      this.catKey = container.dataset.catKey || '';
      
      this.init();
    }
  
  /**
   * Initialize event listeners
   */
  init() {
    if (!this.container) return;
    
        // Passive event listeners for touch optimization
    this.container.addEventListener('touchstart', function() {}, { passive: true });
    
    // Global backup listener - for earliest capture
    document.addEventListener('click', this.handleGlobalClick.bind(this), true);
  }
  
  /**
   * Handle click events within container
   * @param {MouseEvent} e
   */
  handleClick(e) {
    if (!e.target || !(e.target instanceof Element)) return;
    
    const crumb = e.target.closest('.htree__crumb');
    const row = e.target.closest('.htree__row');
    
    if (crumb instanceof HTMLElement) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const filterValue = crumb.dataset.filterValue || '';
      this.handleNavigate(filterValue);
      return false;
    } else if (row instanceof HTMLElement) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const filterValue = row.dataset.filterValue || '';
      this.handleNavigate(filterValue);
      return false;
    }
  }
  
  /**
   * Handle global click events (backup listener)
   * @param {MouseEvent} e
   */
  handleGlobalClick(e) {
    if (!e.target || !(e.target instanceof Element)) return;
    
    const crumb = e.target.closest('.htree__crumb');
    if (crumb instanceof HTMLElement) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const filterValue = crumb.dataset.filterValue || '';
      this.handleNavigate(filterValue);
      return false;
    }
  }
  
  /**
   * Handle breadcrumb navigation
   * @param {string} filterValue
   */
  handleNavigate(filterValue) {
    const currentUrl = new URL(window.location.href);
    const searchParams = new URLSearchParams(currentUrl.search);
    const currentPath = currentUrl.pathname;
    
    // If no filterValue, go to main collections (with page reload)
    if (!filterValue) {
      const newUrl = new URL('/collections', window.location.origin);
      for (const [key, value] of searchParams.entries()) {
        if (key !== this.catKey) {
          newUrl.searchParams.append(key, value);
        }
      }
      window.location.href = newUrl.toString();
      return;
    }
    
    // Create target handle
    const targetUrlHandle = this.createUrlHandle(filterValue);
    const targetPath = `/collections/no-index-${targetUrlHandle}`;
    
    if (currentPath === targetPath) {
      // Already on the correct path
      this.handleFilterSelect(filterValue);
      return;
    }
    
    // Check if path handle contains target handle
    const currentPathHandle = currentPath.replace('/collections/no-index-', '').split('?')[0] || '';
    
   
    if (currentPathHandle && 
        (targetUrlHandle === currentPathHandle || 
         targetUrlHandle.startsWith(currentPathHandle + '-'))) {
      // Path is above target, use AJAX
      this.handleFilterSelect(filterValue);
      return;
    }
    
    // Different branch or different path → Reload page
    const newUrl = new URL(targetPath, window.location.origin);
    
    for (const [key, value] of searchParams.entries()) {
      if (key !== this.catKey) {
        newUrl.searchParams.append(key, value);
      }
    }
    
    if (this.catKey) {
      newUrl.searchParams.set(this.catKey, filterValue);
    }
    window.location.href = newUrl.toString();
  }
  
  /**
   * Create URL-friendly handle from filter value
   * @param {string} filterValue
   * @returns {string}
   */
  createUrlHandle(filterValue) {
    return filterValue
      .toLowerCase()
      .split('/')
      .map(/** @param {string} part */ part => part.trim().replace(/&/g, '-'))
      .join('-')
      .replace(/[^a-z0-9-]/g, '')
      .replace(/-+/g, '-')
      .replace(/^-+|-+$/g, '');
  }
  
  /**
   * Handle filter selection
   * @param {string} filterValue
   */
  handleFilterSelect(filterValue) {
    // Use the same method for both up and down navigation
    // This prevents layout shift
    this.updateWithAjax(filterValue);
  }
  
  /**
   * Update filters using AJAX (via facets-form-component)
   * Use the same lifecycle as when navigating down
   * @param {string} filterValue
   */
  updateWithAjax(filterValue) {
    // Find facets-form-component
    const facetsFormComponent = document.querySelector('facets-form-component');
    
    if (!facetsFormComponent) {
      console.warn('facets-form-component not found');
      return;
    }
    
    const form = facetsFormComponent.querySelector('form');
    
    if (!form) {
      console.warn('Form not found');
      return;
    }
    
    // Clear all hierarchy inputs (only within this form)
    const allInputs = form.querySelectorAll(`input[name="${CSS.escape(this.catKey)}"]`);
    allInputs.forEach(input => {
      if (input instanceof HTMLInputElement) {
        input.checked = false;
      }
    });
    
    // Add/update hidden input
    let hiddenInput = /** @type {HTMLInputElement | null} */ (form.querySelector(`input[type="hidden"][name="${this.catKey}"]`));
    
    if (!hiddenInput) {
      hiddenInput = document.createElement('input');
      hiddenInput.type = 'hidden';
      hiddenInput.name = this.catKey || '';
      hiddenInput.value = filterValue;
      form.appendChild(hiddenInput);
    } else {
      hiddenInput.value = filterValue;
    }
    
    // Directly call the updateFilters method of facets-form-component
    const formWithUpdate = /** @type {any} */ (facetsFormComponent);
    if (typeof formWithUpdate.updateFilters === 'function') {
      formWithUpdate.updateFilters();
    }
  }
  };
}

// Initialize when DOM is ready
(function() {
  'use strict';
  
  function initCategoryTree() {
    const htreeContainer = document.querySelector('[data-htree]');
    const CategoryTreeClass = /** @type {any} */ (window).CategoryTree;
    if (htreeContainer instanceof HTMLElement && CategoryTreeClass) {
      new CategoryTreeClass(htreeContainer);
    }
  }
  
  // Initialize on DOMContentLoaded or immediately if already loaded
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initCategoryTree);
  } else {
    initCategoryTree();
  }
})();

