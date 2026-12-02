import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DirectRentalExplorer } from "@/components/direct-rental-explorer";
import { getPublishedPropertiesData } from "@/lib/property-data";
import { getRentalZones, withoutOwnerContact } from "@/lib/rentals";
import { filterPropertiesByCity, slugifyForRoute } from "@/lib/seo-routes";
import { buildSeoMetadata } from "@/lib/seo";
import { breadcrumbJsonLd, jsonLdScript } from "@/lib/structured-data";

export const dynamic = "force-dynamic";

type Params = Promise<{ city: string }>;

async function getCityAnticreticos(city: string) {
  return filterPropertiesByCity({ operationSlugParam: "anticretico", citySlugParam: city, properties: await getPublishedPropertiesData() });
}

function cityLabel(city: string) {
  return city === "Santa Cruz" ? "Santa Cruz de la Sierra" : city;
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { city } = await params;
  const properties = await getCityAnticreticos(city);
  if (properties.length === 0) return { title: "Anticréticos no encontrados", robots: { index: false, follow: false } };
  const name = cityLabel(properties[0].city);
  return buildSeoMetadata({
    title: `Anticrético en ${name}, directo con el dueño`,
    description: `Casas y departamentos en anticrético en ${name}. Ves el monto y el plazo y hablas directo con el dueño por WhatsApp, sin comisiones.`,
    path: `/anticretico/${city}`,
    keywords: [`anticrético ${name}`, `anticretico ${properties[0].city}`, `casas en anticrético ${properties[0].city}`, `departamentos en anticrético ${properties[0].city}`, "anticrético dueño directo"],
  });
}

export default async function AnticreticoCityPage({ params }: { params: Params }) {
  const { city } = await params;
  const properties = await getCityAnticreticos(city);
  if (properties.length === 0) notFound();
  const name = cityLabel(properties[0].city);
  const breadcrumbs = breadcrumbJsonLd([
    { name: "Inicio", path: "/" },
    { name: "Anticrético", path: "/anticretico" },
    { name: `Anticrético en ${name}`, path: `/anticretico/${city}` },
  ]);
  return (
    <main id="contenido" className="min-h-screen bg-white text-neutral-950">
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdScript(breadcrumbs)} />
      <div className="mx-auto max-w-[1500px] px-4 pb-4 pt-6 sm:px-6 lg:px-8">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Anticrético en {name}, directo con el dueño</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-neutral-600">
          Casas, departamentos y monoambientes en anticrético publicados por sus dueños. Entregas el monto una vez y te lo devuelven al terminar el plazo. Sin inmobiliarias ni comisiones.
        </p>
      </div>
      <DirectRentalExplorer properties={withoutOwnerContact(properties)} operation="Anticrético" />
      <section className="mx-auto max-w-[1500px] px-4 py-10 sm:px-6 lg:px-8" aria-labelledby="zonas-title">
        <h2 id="zonas-title" className="text-xl font-semibold tracking-tight">Anticrético por zona en {name}</h2>
        <ul className="mt-4 flex flex-wrap gap-2">
          {getRentalZones(properties).map((zone) => (
            <li key={zone}>
              <Link href={`/anticretico/${city}/${slugifyForRoute(zone)}`} className="inline-flex rounded-full border border-black/10 px-4 py-2 text-sm font-medium text-neutral-800 transition hover:border-neutral-950">
                Anticrético en {zone}
              </Link>
            </li>
          ))}
        </ul>
        <h2 className="mt-10 text-xl font-semibold tracking-tight">¿Cómo funciona el anticrético?</h2>
        <div className="mt-3 grid max-w-3xl gap-3 text-sm leading-6 text-neutral-600">
          <p>Le entregas al dueño un monto acordado y vives en la vivienda durante el plazo sin pagar alquiler. Al terminar, el dueño te devuelve el monto completo.</p>
          <p>Antes de pagar, pide el folio real, revisa en Derechos Reales que la vivienda no tenga hipoteca y firma el contrato ante notario. Zentro Urbano no recibe ni maneja dinero. <Link href="/guias/anticretico" className="font-medium text-neutral-900 underline">Guía completa</Link></p>
        </div>
      </section>
    </main>
  );
}
