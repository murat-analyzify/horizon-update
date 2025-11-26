/**
 * Money Formatting Utility
 * Provides currency formatting functions that replicate Shopify's liquid money filters
 */

/**
 * Default decimal precision for most currencies
 * @constant {number}
 */
const DEFAULT_CURRENCY_DECIMALS = 2;

/**
 * Decimal precision for currencies that have a non-default precision
 * @type {Record<string, number>}
 */
const CURRENCY_DECIMALS = {
  BHD: 3,
  BIF: 0,
  BYR: 0,
  CLF: 4,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  IQD: 3,
  ISK: 0,
  JOD: 3,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  KWD: 3,
  LYD: 3,
  MRO: 5,
  OMR: 3,
  PYG: 0,
  RWF: 0,
  TND: 3,
  UGX: 0,
  UYI: 0,
  UYW: 4,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XAG: 0,
  XAU: 0,
  XBA: 0,
  XBB: 0,
  XBC: 0,
  XBD: 0,
  XDR: 0,
  XOF: 0,
  XPD: 0,
  XPF: 0,
  XPT: 0,
  XSU: 0,
  XTS: 0,
  XUA: 0,
};

/**
 * MoneyFormatter class for handling currency formatting
 */
export class MoneyFormatter {
  #template;
  #currency;

  /**
   * Creates a new MoneyFormatter instance
   * @param {string} template - The money format template (e.g., "{{amount}}")
   * @param {string} currency - The currency code (e.g., "USD")
   */
  constructor(template = "{{amount}}", currency = "") {
    this.#template = template;
    this.#currency = currency;
  }

  /**
   * Formats a money value in cents to a string
   * @param {number} moneyValue - The money value in cents (hundredths of one major currency unit)
   * @returns {string} The formatted money value
   */
  format(moneyValue) {
    return this.#template.replace(/{{\s*(\w+)\s*}}/g, (_, placeholder) => {
      if (typeof placeholder !== "string") return "";
      if (placeholder === "currency") return this.#currency;

      let thousandsSeparator = ",";
      let decimalSeparator = ".";
      let precision =
        CURRENCY_DECIMALS[this.#currency.toUpperCase()] ??
        DEFAULT_CURRENCY_DECIMALS;

      if (placeholder === "amount") {
        // Check first since it's the most common, use defaults.
      } else if (placeholder === "amount_no_decimals") {
        precision = 0;
      } else if (placeholder === "amount_with_comma_separator") {
        thousandsSeparator = ".";
        decimalSeparator = ",";
      } else if (placeholder === "amount_no_decimals_with_comma_separator") {
        // Weirdly, this is correct. It uses amount_with_comma_separator's
        // behaviour but removes decimals, resulting in an unintuitive
        // output that can't possibly include commas, despite the name.
        thousandsSeparator = ".";
        precision = 0;
      } else if (placeholder === "amount_no_decimals_with_space_separator") {
        thousandsSeparator = " ";
        precision = 0;
      } else if (placeholder === "amount_with_space_separator") {
        thousandsSeparator = " ";
        decimalSeparator = ",";
      } else if (placeholder === "amount_with_period_and_space_separator") {
        thousandsSeparator = " ";
        decimalSeparator = ".";
      } else if (placeholder === "amount_with_apostrophe_separator") {
        thousandsSeparator = "'";
        decimalSeparator = ".";
      }

      return this.#formatCents(
        moneyValue,
        thousandsSeparator,
        decimalSeparator,
        precision,
      );
    });
  }

  /**
   * Formats money in cents with specific separators and precision
   * @param {number} moneyValue - The money value in cents
   * @param {string} thousandsSeparator - The thousands separator
   * @param {string} decimalSeparator - The decimal separator
   * @param {number} precision - The decimal precision
   * @returns {string} The formatted money value
   */
  #formatCents(moneyValue, thousandsSeparator, decimalSeparator, precision) {
    const roundedNumber = (moneyValue / 100).toFixed(precision);

    let [a, b] = roundedNumber.split(".");
    if (!a) a = "0";
    if (!b) b = "";

    // Split by groups of 3 digits
    a = a.replace(
      /\d(?=(\d\d\d)+(?!\d))/g,
      (digit) => digit + thousandsSeparator,
    );

    return precision <= 0 ? a : a + decimalSeparator + b.padEnd(precision, "0");
  }

  /**
   * Updates the template format
   * @param {string} template - The new money format template
   */
  setTemplate(template) {
    this.#template = template;
  }

  /**
   * Updates the currency
   * @param {string} currency - The new currency code
   */
  setCurrency(currency) {
    this.#currency = currency;
  }
}

/**
 * Parses a decimal number string as cents
 * @param {string} value - The stringified decimal number to parse
 * @param {string} fallback - The fallback value in case `value` is invalid
 * @returns {number} The money value in cents
 */
export function parseCents(value, fallback = "0") {
  const parts = value
    ? value.trim().split(/[^0-9]/)
    : (parseInt(fallback, 10) / 100).toString().split(".");

  const [wholeStr, fractionStr, ...rest] = parts;
  if (typeof wholeStr !== "string" || rest.length > 0)
    return parseInt(fallback, 10);

  const whole = parseInt(wholeStr, 10);
  let fraction = parseInt(fractionStr || "0", 10);

  // Use two most-significant digits, e.g. 1 -> 10, 12 -> 12, 123 -> 12.3, 1234 -> 12.34, etc
  fraction = fraction * Math.pow(10, 2 - fraction.toString().length);

  return whole * 100 + fraction;
}

/**
 * Convenience function to format money with a template and currency
 * @param {number} moneyValue - The money value in cents
 * @param {string} template - The money format template
 * @param {string} currency - The currency code
 * @returns {string} The formatted money value
 */
export function formatMoney(
  moneyValue,
  template = "{{amount}}",
  currency = "",
) {
  const formatter = new MoneyFormatter(template, currency);
  return formatter.format(moneyValue);
}

/**
 * Gets the decimal precision for a currency
 * @param {string} currency - The currency code
 * @returns {number} The decimal precision
 */
export function getCurrencyPrecision(currency) {
  return (
    CURRENCY_DECIMALS[currency?.toUpperCase()] ?? DEFAULT_CURRENCY_DECIMALS
  );
}

/**
 * Formats a price range
 * @param {number} minValue - The minimum price in cents
 * @param {number} maxValue - The maximum price in cents
 * @param {string} template - The money format template
 * @param {string} currency - The currency code
 * @returns {string} The formatted price range
 */
export function formatPriceRange(
  minValue,
  maxValue,
  template = "{{amount}}",
  currency = "",
) {
  const formatter = new MoneyFormatter(template, currency);
  return `${formatter.format(minValue)}–${formatter.format(maxValue)}`;
}

// Export constants for external use if needed
export { DEFAULT_CURRENCY_DECIMALS, CURRENCY_DECIMALS };
