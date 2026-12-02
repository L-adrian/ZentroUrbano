import { isExternalContactUrl } from "@/lib/property-contact";
import type { Property } from "@/lib/properties";

export const rentalPropertyTypes = ["Casa", "Departamento", "Local"] as const;

export function isRentalPropertyType(value: unknown) {
  return rentalPropertyTypes.some((type) => type === value);
}

export function isDirectRental(property: Property) {
  return (
    property.operation === "Alquiler" &&
    property.publisher.kind === "owner" &&
    isRentalPropertyType(property.type)
  );
}

export function getDirectRentals(properties: Property[]) {
  return properties.filter(isDirectRental);
}

// Anticrético (2026-12): homes the owner offers for a lump sum returned at the end of the term.
// They are their own sector (/anticretico), so the rental catalog, home page and map keep showing
// only "Alquiler" through getDirectRentals. Locales are not offered in anticrético for now.
export function isDirectAnticretico(property: Property) {
  return (
    property.operation === "Anticrético" &&
    property.publisher.kind === "owner" &&
    isRentalPropertyType(property.type) &&
    property.type !== "Local"
  );
}

export function getDirectAnticreticos(properties: Property[]) {
  return properties.filter(isDirectAnticretico);
}

// Every owner-direct listing Zentro shows publicly: rentals and anticréticos.
export function isDirectListing(property: Property) {
  return isDirectRental(property) || isDirectAnticretico(property);
}

export function getDirectListings(properties: Property[]) {
  return properties.filter(isDirectListing);
}

export function getRentalZones(properties: Property[]) {
  return Array.from(new Set(properties.map((property) => property.zone)))
    .filter(Boolean)
    .sort((first, second) => first.localeCompare(second, "es"));
}

// Catalog and map payloads are serialized into the page, so they leave out the owners' email and
// phone: one request would otherwise hand every number to a scraper. The listing page still shows
// them, and every card contacts through /api/propiedades/<slug>/whatsapp. A link to an original
// ad is not a phone, so it stays (the card shows "Ver anuncio original" for it).
export function withoutOwnerContact(properties: Property[]) {
  return properties.map((property) => ({
    ...property,
    whatsapp: catalogContactUrl(property.whatsapp),
    agent: { ...property.agent, email: "", phone: "", whatsapp: "" },
  }));
}

export type RentalSummary = Pick<
  Property,
  "slug" | "title" | "zone" | "images" | "price" | "currency" | "exchangeRate" | "operation"
>;

// Just what a small strip ("Vistos recientemente") needs, so a page does not send every listing in full.
export function toRentalSummaries(properties: Property[]): RentalSummary[] {
  return properties.map(({ slug, title, zone, images, price, currency, exchangeRate, operation }) => ({
    slug,
    title,
    zone,
    images: images.slice(0, 1),
    price,
    currency,
    exchangeRate,
    operation,
  }));
}

// A wa.me link carries the phone number, so it keeps only its kind (still an external link).
function catalogContactUrl(value: string) {
  if (!isExternalContactUrl(value)) return "";
  const host = new URL(value).hostname.toLowerCase();
  return host === "wa.me" || host === "whatsapp.com" || host.endsWith(".whatsapp.com") ? "https://wa.me/" : value;
}
