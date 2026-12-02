import { CalendarDays, CheckCircle2, Clock3, ExternalLink, Mail, MessageCircle, Phone } from "lucide-react";
import Image from "next/image";
import { PriceDisplay } from "@/components/currency-preference";
import { PropertyShareButton } from "@/components/property-share-button";
import { ReportListingButton } from "@/components/report-listing-button";
import { SafetyNotice } from "@/components/safety-notice";
import { WhatsappQuestionsButton } from "@/components/whatsapp-questions-button";
import type { AvailabilityState } from "@/lib/listing-summary";
import { getAnticreticoSummary, getEntryCost } from "@/lib/listing-summary";
import { getPropertyContactCopy, isExternalContactUrl, whatsappContactPath } from "@/lib/property-contact";
import type { Property } from "@/lib/properties";
import { suggestedQuestions } from "@/lib/whatsapp-questions";

type AgentContactCardProps = {
  property: Property;
  availability: AvailabilityState;
  // "#agendar-visita" when the listing takes visit bookings.
  visitHref?: string | null;
};

// Desktop keeps price, cost to move in and WhatsApp next to the gallery, once.
export function AgentContactCard({ property, availability, visitHref = null }: AgentContactCardProps) {
  const agent = property.agent;
  const contactCopy = getPropertyContactCopy(property);
  const contactUsesReference = isExternalContactUrl(property.whatsapp);
  const entry = getEntryCost(property);
  const questions = contactUsesReference ? null : (
    <WhatsappQuestionsButton slug={property.slug} source="ficha" suggested={suggestedQuestions(property)} />
  );
  const anticretico = getAnticreticoSummary(property);
  const agentInitials = agent.name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="owner-contact-card border border-neutral-300 bg-white p-5">
      <div className="hidden lg:block">
        <p className="text-xs font-semibold uppercase text-neutral-500">{anticretico ? "Anticrético" : "Alquiler mensual"}</p>
        <PriceDisplay property={property} className="mt-1 block text-3xl font-bold tracking-tight text-neutral-950" />
        {anticretico ? <p className="mt-1 text-sm text-neutral-600">Plazo: <strong className="font-semibold text-neutral-900">{anticretico.term}</strong>. El monto se devuelve completo al terminar.</p> : <p className="mt-1 text-sm text-neutral-600">
          Para entrar:{" "}
          {entry ? (
            <strong className="font-semibold text-neutral-900">
              <PriceDisplay property={{ ...property, price: entry.total }} showPeriod={false} showExchangeRate={false} />
              {entry.expensesPending ? " + expensas" : ""}
            </strong>
          ) : (
            "pendiente de consulta"
          )}
        </p>}
        <p className={`owner-card-availability ${availability.fresh ? "is-fresh" : "is-unconfirmed"}`}>
          {availability.fresh ? <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> : <Clock3 className="h-4 w-4" aria-hidden="true" />}
          <span>{availability.fresh ? `Disponible · ${availability.detail.toLocaleLowerCase("es")}` : availability.label}</span>
        </p>
        <a
          href={whatsappContactPath(property.slug, "ficha")}
          target="_blank"
          rel="noreferrer"
          className="zu-whatsapp-cta mt-4 inline-flex h-12 w-full items-center justify-center gap-2 bg-[#176b4d] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#10533b]"
        >
          {contactUsesReference ? (
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          ) : (
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
          )}
          {contactCopy.label}
        </a>
        {visitHref ? (
          <a href={visitHref} className="zu-button zu-button-secondary visit-jump mt-2 w-full">
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            Agendar una visita
          </a>
        ) : null}
        {questions}
      </div>

      <div className="owner-card-person mt-0 lg:mt-5 lg:border-t lg:border-neutral-200 lg:pt-4">
        <div className="flex gap-4">
          <div className="relative h-14 w-14 shrink-0 overflow-hidden bg-neutral-200">
            {agent.photo && !contactUsesReference ? (
              <Image src={agent.photo} alt={agent.name} fill sizes="64px" className="object-cover" />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-[#21352b] text-sm font-black text-white">
                {agentInitials || "ZU"}
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-base font-semibold tracking-tight text-neutral-950">{agent.name}</h2>
            <p className="mt-0.5 text-sm font-medium text-neutral-600">{agent.role}</p>
            <p className="mt-1 text-xs leading-5 text-neutral-500">{agent.responseTime}</p>
          </div>
        </div>

        {contactUsesReference ? (
          <div className="mt-4 grid gap-2 text-sm text-neutral-600">
            <a
              href={property.whatsapp}
              target="_blank"
              rel="noreferrer"
              className="flex min-w-0 items-center gap-2 border border-neutral-200 bg-white px-3 py-2 transition-colors hover:border-neutral-400 hover:text-neutral-950"
            >
              <ExternalLink className="h-4 w-4 shrink-0 text-[#58745f]" aria-hidden="true" />
              <span className="truncate">Abrir referencia original</span>
            </a>
          </div>
        ) : (
          <div className="mt-4 grid gap-2 text-sm text-neutral-600">
            {agent.email && <a
              href={`mailto:${agent.email}`}
              className="flex min-w-0 items-center gap-2 border border-neutral-200 bg-white px-3 py-2 transition-colors hover:border-neutral-400 hover:text-neutral-950"
            >
              <Mail className="h-4 w-4 shrink-0 text-[#58745f]" aria-hidden="true" />
              <span className="truncate">{agent.email}</span>
            </a>}
            <a
              href={`tel:${telNumber(agent.phone)}`}
              className="flex items-center gap-2 border border-neutral-200 bg-white px-3 py-2 transition-colors hover:border-neutral-400 hover:text-neutral-950"
            >
              <Phone className="h-4 w-4 shrink-0 text-[#58745f]" aria-hidden="true" />
              <span>{readablePhone(agent.phone)}</span>
            </a>
          </div>
        )}
      </div>

      <div className="mt-5 space-y-3">
        <a
          href={whatsappContactPath(property.slug, "ficha")}
          target="_blank"
          rel="noreferrer"
          className="zu-whatsapp-cta inline-flex h-12 w-full items-center justify-center gap-2 bg-[#176b4d] px-5 text-sm font-semibold text-white transition-colors hover:bg-[#10533b] lg:hidden"
        >
          {contactUsesReference ? (
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
          ) : (
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
          )}
          {contactCopy.label}
        </a>
        <div className="lg:hidden">{questions}</div>
        <PropertyShareButton property={property} />
        <div className="hidden lg:block">
          <SafetyNotice slug={property.slug} />
        </div>
        <p className="owner-card-no-reply">
          Si no te responde en 48 horas,{" "}
          <ReportListingButton slug={property.slug} label="avísanos" initialReason="no_responde" />.
        </p>
      </div>
    </div>
  );
}

// Stored as 59171234567: dial +59171234567 and show +591 7123 4567.
function telNumber(phone: string) {
  const digits = phone.replace(/\D/g, "");
  return /^591\d{8}$/.test(digits) ? `+${digits}` : phone.replace(/\s/g, "");
}

function readablePhone(phone: string) {
  const digits = phone.replace(/\D/g, "");
  return /^591\d{8}$/.test(digits) ? `+591 ${digits.slice(3, 7)} ${digits.slice(7)}` : phone;
}
