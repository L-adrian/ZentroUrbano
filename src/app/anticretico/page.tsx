import { KeyRound, Landmark } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { DirectRentalExplorer } from "@/components/direct-rental-explorer";
import { getPublishedPropertiesData } from "@/lib/property-data";
import { getDirectAnticreticos, withoutOwnerContact } from "@/lib/rentals";
import { inSelectedDepartment } from "@/lib/region-server";
import { buildSeoMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

// The anticrético sector (2026-12). Same catalog as /propiedades with the lump sum instead of the
// monthly rent. Offered to Google only once a real anticrético is published.
export async function generateMetadata(): Promise<Metadata> {
  const properties = getDirectAnticreticos(await getPublishedPropertiesData());
  return buildSeoMetadata({
    title: "Anticrético en Bolivia: casas y departamentos directo del dueño",
    description:
      "Casas, departamentos y monoambientes en anticrético publicados por sus dueños en Santa Cruz y Bolivia. Ves el monto, el plazo y hablas directo por WhatsApp, sin comisiones.",
    path: "/anticretico",
    noIndex: properties.length === 0,
    keywords: [
      "anticrético Santa Cruz",
      "anticretico Santa Cruz de la Sierra",
      "casas en anticrético",
      "departamentos en anticrético",
      "anticrético dueño directo",
      "anticrético sin comisión",
    ],
  });
}

export default async function AnticreticoPage() {
  const { department, properties } = await inSelectedDepartment(getDirectAnticreticos(await getPublishedPropertiesData()));
  return (
    <main id="contenido" className="min-h-screen bg-white text-neutral-950">
      <div className="mx-auto max-w-[1500px] px-4 pb-4 pt-6 sm:px-6 lg:px-8">
        <p className="zu-eyebrow"><Landmark size={14} /> ANTICRÉTICO · NUEVO</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">Anticrético en {department.name}, directo con el dueño</h1>
        <p className="mt-1 max-w-3xl text-sm text-neutral-600">
          Entregas un monto una sola vez, vives sin pagar alquiler y al terminar el plazo te lo devuelven completo. Sin inmobiliarias ni comisión.{" "}
          <Link href="/guias/anticretico" className="font-medium text-neutral-900 underline">Cómo hacer un anticrético seguro</Link>
        </p>
      </div>
      <DirectRentalExplorer properties={withoutOwnerContact(properties)} operation="Anticrético" />
      <section className="owner-band">
        <div className="zu-container">
          <span className="owner-band-icon"><KeyRound size={28} /></span>
          <div><h2>¿Tienes una casa para anticrético?</h2><p>Publícala gratis y recibe consultas directo por WhatsApp.</p></div>
          <Link href="/publicar?operacion=anticretico" className="zu-button zu-button-primary">Publicar mi anticrético</Link>
        </div>
      </section>
    </main>
  );
}
