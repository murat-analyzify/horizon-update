/**
 * Filter System Constants
 * Centralized configuration for all filter-related timing, attributes, and magic values
 */

/**
 * Search Configuration
 */
export const SEARCH_CONFIG = {
  QUERY_PARAM: "q",
};

/**
 * Debounce Timing Configuration
 * These values balance responsiveness with performance
 */
export const DEBOUNCE_CONFIG = {
  // Minimum delay for quick, deliberate user actions
  MIN_DELAY: 200,

  // Maximum delay for rapid consecutive clicks (prevents request spam)
  MAX_DELAY: 400,

  // Time window to detect rapid clicking vs deliberate actions (1 second)
  RAPID_CLICK_THRESHOLD: 1000,
};

/**
 * UI Timing Constants
 * Control visual feedback and animations
 */
export const UI_TIMING = {
  // Delay before showing loading indicator (prevents flicker on fast responses)
  LOADING_DELAY: 100,

  // Minimum time between view transitions (prevents jarring rapid transitions)
  VIEW_TRANSITION_MIN_INTERVAL: 500,

  // Scroll position threshold for detecting significant scroll
  SCROLL_THRESHOLD: 100,

  // Tolerance for scroll position comparison
  SCROLL_POSITION_TOLERANCE: 5,

  // Additional offset when scrolling to header
  HEADER_SCROLL_OFFSET: 20,
};

/**
 * Prefetch Configuration
 * Controls predictive loading for better perceived performance
 */
export const PREFETCH_CONFIG = {
  // Viewport margin for intersection observer (starts prefetch 50px before visible)
  VIEWPORT_MARGIN: "50px",

  // Number of filters to prefetch when visible
  FILTERS_COUNT: 3,

  // Debounce delay for hover-based prefetch (ms)
  HOVER_DELAY: 100,
};

/**
 * Data Attribute Names
 * Standardized attribute names used across components
 */
export const DATA_ATTRS = {
  // Marks elements for instant/optimistic updates
  INSTANT_UPDATE: "data-instant-update",

  // Filter parameter name attribute
  FILTER_PARAM_NAME: "data-filter-param-name",

  // Skip node update during morphing
  SKIP_NODE_UPDATE: "data-skip-node-update",

  // Section ID attribute
  SECTION_ID: "data-section-id",

  // Filter type attribute
  FILTER_TYPE: "data-filter-type",

  // Price range attributes
  PRICE_MIN: "data-price-min",
  PRICE_MAX: "data-price-max",

  // Index/position attribute
  INDEX: "data-index",

  // Update source attribute
  UPDATE_SOURCE: "data-update-source",
};

/**
 * CSS Class Names
 * Standardized class names for styling and JS hooks
 */
export const CSS_CLASSES = {
  // Loading states
  LOADING: "loading",
  LOADED: "loaded",

  // Active/selected states
  ACTIVE: "active",
  SELECTED: "selected",

  // Visibility
  HIDDEN: "hidden",
  VISIBLE: "visible",

  // Form states
  SUBMITTING: "submitting",

  // Filter-specific
  FACETS_WRAPPER: "facets-wrapper",
  FACETS_FORM: "facets__form",
  FACETS_CONTAINER: "facets-container",
};

/**
 * Request Manager Configuration
 */
export const REQUEST_CONFIG = {
  // Maximum number of retries for failed requests
  MAX_RETRIES: 2,

  // Base retry delay (doubles on each retry)
  RETRY_DELAY_BASE: 500,

  // Request timeout in milliseconds
  TIMEOUT: 10000,

  // Maximum concurrent requests per section
  MAX_CONCURRENT: 1,
};

/**
 * Cache Configuration
 */
export const CACHE_CONFIG = {
  // Cache TTL in milliseconds (5 minutes)
  TTL: 5 * 60 * 1000,

  // Maximum cache entries
  MAX_ENTRIES: 50,
};

/**
 * Animation Configuration
 */
export const ANIMATION_CONFIG = {
  // Duration for fade transitions
  FADE_DURATION: 200,

  // Duration for slide transitions
  SLIDE_DURATION: 300,

  // Easing function for animations
  EASING: "ease-in-out",
};

/**
 * URL Parameter Names
 * Standardized URL parameter names for filters
 */
export const URL_PARAMS = {
  SORT_BY: "sort_by",
  FILTER_PREFIX: "filter.",
  PRICE_MIN: "filter.v.price.gte",
  PRICE_MAX: "filter.v.price.lte",
  PAGE: "page",
};

/**
 * Event Names
 * Custom event names dispatched by filter components
 */
export const FILTER_EVENTS = {
  // Dispatched when filters are updated
  FILTER_UPDATE: "filter:update",

  // Dispatched when section rendering starts
  SECTION_RENDER_START: "section:render-start",

  // Dispatched when section rendering completes
  SECTION_RENDER_COMPLETE: "section:render-complete",

  // Dispatched when section rendering fails
  SECTION_ERROR: "section:error",

  // Dispatched when request queue is empty
  REQUEST_QUEUE_EMPTY: "request-queue:empty",

  // Dispatched for instant updates
  INSTANT_UPDATE: "instant:update",
};

/**
 * Component Selectors
 * Common element selectors used across filter components
 */
export const SELECTORS = {
  // Form elements
  FACETS_FORM: "[data-facets-form]",
  FILTER_INPUT: 'input[type="checkbox"], input[type="radio"]',
  PRICE_INPUT: 'input[type="number"]',
  SORT_SELECT: 'select[name="sort_by"]',

  // Buttons
  CLEAR_BUTTON: "[data-clear-filters]",
  REMOVE_BUTTON: "[data-filter-remove]",
  APPLY_BUTTON: "[data-apply-filters]",

  // Status/display elements
  FACET_STATUS: "[data-facet-status]",
  RESULTS_COUNT: "[data-results-count]",
  ACTIVE_FILTERS: "[data-active-filters]",

  // Container elements
  FILTERS_CONTAINER: ".facets-container",
  FILTERS_WRAPPER: ".facets-wrapper",
  PRODUCT_GRID: "#ProductGridContainer",

  // Loading indicators
  LOADING_OVERLAY: ".collection__loading-overlay",
  LOADING_SPINNER: ".loading-spinner",
};

/**
 * Shopify-specific Constants
 */
export const SHOPIFY_CONFIG = {
  // Section ID prefix used by Shopify
  SECTION_PREFIX: "shopify-section-",

  // Template suffix for filter sections
  FILTER_TEMPLATE: "facets",

  // Maximum URL length (Shopify limit)
  MAX_URL_LENGTH: 2048,
};

/**
 * Accessibility Configuration
 */
export const A11Y_CONFIG = {
  // Live region politeness
  ARIA_LIVE: "polite",

  // Announcement delay for screen readers (ms)
  ANNOUNCEMENT_DELAY: 100,

  // Focus trap when drawer is open
  TRAP_FOCUS: true,
};

/**
 * Development/Debug Configuration
 */
export const DEBUG_CONFIG = {
  // Enable verbose logging
  VERBOSE: false,

  // Log performance metrics
  LOG_PERF: false,

  // Log version tracking
  LOG_VERSIONS: false,
};
