/**
 * Viewport-based link prefetching for instant navigation
 * Prefetches product pages when they enter the viewport
 * Provides fallback for browsers that don't support Speculation Rules API
 * 
 * Smart Detection:
 * - Skips initialization if Speculation Rules API is supported (Chrome/Edge)
 * - Only activates in Safari/Firefox where Speculation Rules is not available
 * - Prevents redundant prefetching overhead in modern browsers
 */
(function() {
  // Exit early if Speculation Rules API is supported
  // Speculation Rules provides superior prerendering, so basic prefetch is redundant
  if (HTMLScriptElement.supports && HTMLScriptElement.supports('speculationrules')) {
    return; // Let Speculation Rules handle prefetching in Chrome/Edge
  }
  
  // Track which links we've already prefetched to avoid duplicates
  const prefetchedLinks = new Set();
  
  /**
   * Prefetch a link using <link rel="prefetch">
   * @param {string} href - The URL to prefetch
   */
  function prefetchLink(href) {
    if (prefetchedLinks.has(href)) return;
    
    const prefetch = document.createElement('link');
    prefetch.rel = 'prefetch';
    prefetch.href = href;
    prefetch.as = 'document';
    document.head.appendChild(prefetch);
    prefetchedLinks.add(href);
  }
  
  // Use IntersectionObserver to prefetch visible product links
  // Starts prefetching 200px before link enters viewport
  const observer = new IntersectionObserver((entries) => {
    entries.forEach(entry => {
      if (entry.isIntersecting) {
        const link = entry.target;
        
        // Type guard: Ensure link is an HTMLAnchorElement before accessing href
        if (!(link instanceof HTMLAnchorElement)) return;
        
        const href = link.href;
        
        if (href && href.includes('/products/')) {
          prefetchLink(href);
        }
        
        // Stop observing after prefetch to save resources
        observer.unobserve(link);
      }
    });
  }, { 
    rootMargin: '200px',  // Start prefetching before link is visible
    threshold: 0.01       // Trigger as soon as 1% is visible
  });
  
  // Defer observation setup to avoid blocking page load
  if ('requestIdleCallback' in window) {
    requestIdleCallback(() => {
      // Observe all product card links
      document.querySelectorAll('a[href*="/products/"]').forEach(link => {
        observer.observe(link);
      });
    }, { timeout: 1000 });
  } else {
    // Fallback for Safari
    setTimeout(() => {
      document.querySelectorAll('a[href*="/products/"]').forEach(link => {
        observer.observe(link);
      });
    }, 1000);
  }
})();

