import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { DirectRentalExplorer } from "@/components/direct-rental-explorer";
import { getPublishedPropertiesData } from "@/lib/property-data";
import { withoutOwnerContact } from "@/lib/rentals";
import { filterPropertiesByCity, filterPropertiesBySeoRoute } from "@/lib/seo-routes";
import { buildSeoMetadata } from "@/lib/seo";
import { breadcrumbJsonLd, jsonLdScript } from "@/lib/structured-data";

export const dynamic = "force-dynamic";

type Params = Promise<{ city: string; zone: string }>;

async function loadZone(city: string, zone: string) {
  const all = await getPublishedPropertiesData();
  return {
    cityProperties: filterPropertiesByCity({ operationSlugParam: "anticretico", citySlugParam: city, properties: all }),
    zoneProperties: filterPropertiesBySeoRoute({ operationSlugParam: "anticretico", citySlugParam: city, zoneSlugParam: zone, properties: all }),
  };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { city, zone } = await params;
  const { zoneProperties } = await loadZone(city, zone);
  if (zoneProperties.length === 0) return { title: "Anticréticos no encontrados", robots: { index: false, follow: false } };
  const zoneName = zoneProperties[0].zone;
  return buildSeoMetadata({
    title: `Anticrético en ${zoneName}, directo con el dueño`,
    description: `Casas y departamentos en anticrético en ${zoneName}, ${zoneProperties[0].city}. Monto, plazo y contacto directo con el dueño, sin comisiones.`,
    path: `/anticretico/${city}/${zone}`,
    keywords: [`anticrético en ${zoneName}`, `anticretico ${zoneName}`, `casas en anticrético ${zoneName}`, "anticrético dueño directo"],
  });
}

export default async function AnticreticoZonePage({ params }: { params: Params }) {
  const { city, zone } = await params;
  const { cityProperties, zoneProperties } = await loadZone(city, zone);
  if (zoneProperties.length === 0) notFound();
  const zoneName = zoneProperties[0].zone;
  const cityName = zoneProperties[0].city;
  const breadcrumbs = breadcrumbJsonLd([
    { name: "Inicio", path: "/" },
    { name: `Anticrético en ${cityName}`, path: `/anticretico/${city}` },
    { name: zoneName, path: `/anticretico/${city}/${zone}` },
  ]);
  return (
    <main id="contenido" className="min-h-screen bg-white text-neutral-950">
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdScript(breadcrumbs)} />
      <div className="mx-auto max-w-[1500px] px-4 pb-4 pt-6 sm:px-6 lg:px-8">
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Anticrético en {zoneName}</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Directo con el dueño, sin comisión.{" "}
          <Link href={`/anticretico/${city}`} className="font-medium text-neutral-900 underline">Ver todos los anticréticos en {cityName}</Link>
        </p>
      </div>
      <DirectRentalExplorer properties={withoutOwnerContact(cityProperties)} initialFilters={{ zone: zoneName }} operation="Anticrético" />
    </main>
  );
}
