import { CalendarDays, ExternalLink, MessageCircle } from "lucide-react";
import { PriceDisplay } from "@/components/currency-preference";
import { PropertyShareButton } from "@/components/property-share-button";
import { getPropertyContactCopy, isExternalContactUrl, whatsappContactPath } from "@/lib/property-contact";
import type { Property } from "@/lib/properties";
import { getAnticreticoSummary, getAvailabilityState, getEntryCost } from "@/lib/listing-summary";

type MobileStickyContactProps = {
  property: Property;
  visitHref?: string | null;
};

export function MobileStickyContact({ property, visitHref = null }: MobileStickyContactProps) {
  const entry = getEntryCost(property);
  const availability = getAvailabilityState(property);
  const contactCopy = getPropertyContactCopy(property);
  const contactUsesReference = isExternalContactUrl(property.whatsapp);

  return (
    <div className="property-contact-dock fixed inset-x-0 bottom-0 z-[60] border-t border-neutral-300 bg-white px-4 py-3 lg:hidden">
      <div className="mx-auto flex max-w-7xl items-center gap-3">
        <div className="min-w-0 flex-1">
          <PriceDisplay
            property={property}
            showExchangeRate={false}
            className="block truncate text-sm font-semibold text-neutral-950"
          />
          <p className="truncate text-xs font-medium text-neutral-500" suppressHydrationWarning>
            {getAnticreticoSummary(property) ? getAnticreticoSummary(property)!.label : entry && entry.total > property.price ? (
              <>Para entrar: <PriceDisplay property={{ ...property, price: entry.total }} showPeriod={false} showExchangeRate={false} />{entry.expensesPending ? " + expensas" : ""}</>
            ) : (
              availability.shortLabel
            )}
          </p>
        </div>
        <PropertyShareButton
          property={property}
          iconOnly
          label="Compartir ficha"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center border border-neutral-300 bg-white text-neutral-950"
        />
        {visitHref ? (
          <a
            href={visitHref}
            aria-label="Agendar una visita"
            title="Agendar una visita"
            className="inline-flex h-11 w-11 shrink-0 items-center justify-center border border-neutral-300 bg-white text-neutral-950"
          >
            <CalendarDays className="h-5 w-5" aria-hidden="true" />
          </a>
        ) : null}
        <a
          href={whatsappContactPath(property.slug, "barra")}
          target="_blank"
          rel="noreferrer"
          className="zu-whatsapp-cta inline-flex h-11 shrink-0 items-center justify-center gap-2 bg-[#176b4d] px-4 text-sm font-semibold text-white"
        >
          {contactUsesReference ? (
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          ) : (
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
          )}
          {contactCopy.shortLabel}
        </a>
      </div>
    </div>
  );
}
