import type { Property } from "@/lib/properties";

export type DisplayCurrency = Property["currency"];

// Reference rate (Bs per US dollar), used whenever the owner gives no rate of their own.
export const currencyExchangeRateBobPerUsd = 12;
export const maxPropertyExchangeRate = 1000;

export function parseCurrencyAmount(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value >= 0 ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  let normalized: string;
  // Three-digit groups are thousands; one or two trailing digits are cents.
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(text)) {
    normalized = text.replaceAll(".", "").replace(",", ".");
  } else if (/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(text)) {
    normalized = text.replaceAll(",", "");
  } else if (/^\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d{1,2})?$/.test(text)) {
    normalized = text.replace(/[ \u00a0\u202f]/g, "").replace(",", ".");
  } else if (/^\d+(?:[.,]\d{1,2})?$/.test(text)) {
    normalized = text.replace(",", ".");
  } else return null;
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount >= 0 ? amount : null;
}

export function parsePropertyExchangeRate(value: unknown): number | null {
  if (typeof value !== "number" && typeof value !== "string") return null;
  if (typeof value === "string" && !/^\d+(?:[.,]\d{1,4})?$/.test(value.trim())) return null;
  const rate = typeof value === "string" ? Number(value.trim().replace(",", ".")) : value;
  if (!Number.isFinite(rate) || rate <= 0 || rate > maxPropertyExchangeRate) return null;
  const rounded = Math.round(rate * 10000) / 10000;
  return rounded > 0 ? rounded : null;
}

export function getPropertyExchangeRate(property: Pick<Property, "currency" | "exchangeRate">) {
  return property.currency === "USD"
    ? parsePropertyExchangeRate(property.exchangeRate) ?? currencyExchangeRateBobPerUsd
    : currencyExchangeRateBobPerUsd;
}
export const defaultDisplayCurrency: DisplayCurrency = "BOB";
export const currencyPreferenceStorageKey = "morada.displayCurrency";
export const currencyPreferenceEventName = "morada-currency";

export function isDisplayCurrency(value: string | null): value is DisplayCurrency {
  return value === "USD" || value === "BOB";
}

export function convertPrice(
  amount: number,
  fromCurrency: DisplayCurrency,
  toCurrency: DisplayCurrency,
  exchangeRate = currencyExchangeRateBobPerUsd,
) {
  if (fromCurrency === toCurrency) {
    return amount;
  }

  if (fromCurrency === "USD") {
    return amount * (parsePropertyExchangeRate(exchangeRate) ?? currencyExchangeRateBobPerUsd);
  }

  return amount / (parsePropertyExchangeRate(exchangeRate) ?? currencyExchangeRateBobPerUsd);
}

export function getPropertyPriceInCurrency(
  property: Pick<Property, "currency" | "price" | "exchangeRate">,
  displayCurrency: DisplayCurrency,
) {
  return convertPrice(property.price, property.currency, displayCurrency, getPropertyExchangeRate(property));
}

export function formatPriceInCurrency(
  property: Pick<Property, "currency" | "price" | "operation" | "exchangeRate">,
  displayCurrency: DisplayCurrency,
  showPeriod = true,
) {
  // An anticrético whose owner prefers to give the amount on contact is stored with price 0.
  if (!(property.price > 0)) return "Monto a consultar";
  const convertedPrice = getPropertyPriceInCurrency(property, displayCurrency);
  const amount = new Intl.NumberFormat("es-BO", {
    maximumFractionDigits: 0,
  }).format(convertedPrice);
  const prefix = displayCurrency === "USD" ? "$us" : "Bs";
  const suffix = showPeriod && property.operation === "Alquiler" ? "/mes" : "";

  return `${prefix} ${amount}${suffix}`;
}

export function getCurrencyLabel(currency: DisplayCurrency) {
  return currency === "USD" ? "$us" : "Bs";
}

export function formatExchangeRate(exchangeRate: number) {
  const rate = new Intl.NumberFormat("es-BO", { maximumFractionDigits: 4 }).format(exchangeRate);
  return `1 USD = ${rate} Bs`;
}

export function getPropertyExchangeRateNote(
  property: Pick<Property, "currency" | "exchangeRate">,
  displayCurrency: DisplayCurrency,
) {
  if (property.currency === "BOB" && displayCurrency === "BOB") return null;
  const ownerRate = property.currency === "USD" && parsePropertyExchangeRate(property.exchangeRate) !== null;
  const source = ownerRate ? "del propietario" : "referencial";
  return `T/C ${source}: ${formatExchangeRate(getPropertyExchangeRate(property))}`;
}
