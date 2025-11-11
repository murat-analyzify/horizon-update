// Okendo star rating click handler - scroll to reviews section
// Optimized version with minimal performance impact

/**
 * Scrolls to the reviews widget
 * @param {Event} e - The click event
 */
const handleOkendoClick = (e) => {
  if (!e.target) return;
  const target = /** @type {HTMLElement} */ (e.target).closest('.okeReviews');
  
  if (target) {
    // Prevent default and stop propagation
    e.preventDefault();
    e.stopImmediatePropagation();
    
    // Find the reviews widget
    const reviewsWidget = document.querySelector('[data-oke-reviews-widget], .okeReviews-reviews-widget, [id*="okendo_reviews_widget"]');
    
    if (reviewsWidget) {
      reviewsWidget.scrollIntoView({ 
        behavior: 'smooth', 
        block: 'start' 
      });
    } else {
      // Fallback: scroll to bottom
      window.scrollTo({ 
        top: document.body.scrollHeight, 
        behavior: 'smooth' 
      });
    }
  }
};

// Initialize when DOM is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => {
    document.body.addEventListener('click', handleOkendoClick, true);
  });
} else {
  // DOM already loaded
  document.body.addEventListener('click', handleOkendoClick, true);
}

