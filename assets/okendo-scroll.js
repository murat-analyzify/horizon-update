// Okendo star rating click handler - scroll to reviews section
// Optimized version with minimal performance impact

/**
 * Scrolls to the reviews widget
 * @param {Event} e - The click event
 */
const handleOkendoClick = (e) => {
  if (!e.target) return;
  const target = /** @type {HTMLElement} */ (e.target).closest('.okeReviews');
  
  // Only handle clicks on star rating (oke-sr), not on the reviews widget itself
  if (target && target.classList.contains('oke-sr')) {
    // Check if this is NOT inside the reviews widget
    const isInsideReviewsWidget = target.closest('[data-oke-reviews-widget], .okeReviews-reviews-widget, [id*="okendo_reviews_widget"]');
    
    if (!isInsideReviewsWidget) {
      // Prevent default and stop propagation
      e.preventDefault();
      e.stopImmediatePropagation();
      
      // Find the reviews widget
      const reviewsWidget = document.querySelector('[data-oke-reviews-widget], .okeReviews-reviews-widget, [id*="okendo_reviews_widget"]');
      
      if (reviewsWidget) {
        // Calculate position with 50px offset (scroll less down)
        const targetPosition = reviewsWidget.getBoundingClientRect().top + window.pageYOffset - 50;
        window.scrollTo({ 
          top: targetPosition, 
          behavior: 'smooth' 
        });
      } else {
        // Fallback: scroll to bottom
        window.scrollTo({ 
          top: document.body.scrollHeight, 
          behavior: 'smooth' 
        })  ;
      }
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

