import { ArrowRight, Building2, Car, Check, Home, KeyRound, Landmark, MapPin, PawPrint, SlidersHorizontal, Store } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { HomeRentalSearch } from "@/components/home-rental-search";
import { PropertyCard } from "@/components/property-card";
import { PixelNeighborhood } from "@/components/pixel-neighborhood";
import { RecentlyViewed } from "@/components/recently-viewed";
import { SupportWhatsAppButton } from "@/components/support-whatsapp-button";
import { getPublishedPropertiesData } from "@/lib/property-data";
import { getDirectAnticreticos, getDirectRentals, getRentalZones, toRentalSummaries } from "@/lib/rentals";
import { inSelectedDepartment } from "@/lib/region-server";
import { buildSeoMetadata } from "@/lib/seo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = buildSeoMetadata({
  title: "Zentro Urbano: alquiler directo con dueños en Santa Cruz",
  description: "Casas, departamentos y monoambientes en alquiler en Santa Cruz de la Sierra, directo con el dueño. Sin inmobiliarias ni comisiones.",
  path: "/", keywords: ["alquiler Santa Cruz de la Sierra", "alquiler dueño directo Santa Cruz", "alquiler directo Santa Cruz", "alquiler SCZ", "departamentos en alquiler Santa Cruz", "casas en alquiler Santa Cruz"],
});
const categories = [
  { label: "Todos", href: "/propiedades", icon: SlidersHorizontal },
  { label: "Casas", href: "/propiedades?type=Casa", icon: Home },
  { label: "Departamentos", href: "/propiedades?type=Departamento", icon: Building2 },
  { label: "Monoambientes", href: "/propiedades?type=Monoambiente", icon: KeyRound },
  { label: "Aceptan mascotas", href: "/propiedades?amenity=pets", icon: PawPrint },
  { label: "Con parqueo", href: "/propiedades?amenity=garage", icon: Car },
  { label: "Locales", href: "/propiedades?type=Local", icon: Store, badge: "Nuevo" },
  { label: "Anticrético", href: "/anticretico", icon: Landmark, badge: "Nuevo" },
];

// Only real listings reach this page (example listings are filtered out in getPublishedPropertiesData).
const homeListingLimit = 8;

export default async function HomePage() {
  const published = await getPublishedPropertiesData();
  const { department, properties: allRentals } = await inSelectedDepartment(getDirectRentals(published));
  // Locales live in their own sector (the "Locales" category), not in the homes list.
  const rentals = allRentals.filter((property) => property.type !== "Local");
  const { properties: featuredAnticreticos } = await inSelectedDepartment(getDirectAnticreticos(published).filter((property) => property.listingPlan === "featured"));
  // A short showcase: featured listings first (anticréticos included), then the most viewed.
  const showcase = [...rentals, ...featuredAnticreticos]
    .map((property, index) => ({ property, index }))
    .sort((a, b) => Number(b.property.listingPlan === "featured") - Number(a.property.listingPlan === "featured") || (b.property.publicViews ?? 0) - (a.property.publicViews ?? 0) || a.index - b.index)
    .map(({ property }) => property)
    .slice(0, homeListingLimit);
  return <main id="contenido" className="home-page">
    <section className="rental-heading home-hero">
      <div className="zu-container">
        <div className="home-hero-top">
          <div className="home-hero-lead"><p className="zu-eyebrow"><MapPin size={14} /> {department.name.toUpperCase()}, BOLIVIA</p><h1>Un nuevo lugar.<br /><span>Sin intermediarios.</span></h1><p className="heading-subtitle">Alquiler de casas y departamentos en {department.capital.replace(" · ", " y ")}, directo con el dueño.</p></div>
          <div className="home-hero-scene"><PixelNeighborhood scene department={department.slug} /></div>
        </div>
        <div className="home-hero-bottom">
          <HomeRentalSearch zones={getRentalZones(rentals)} />
          <ul className="home-trust">
            <li><Check size={15} />Sin comisiones</li>
            <li><Check size={15} />Hablas con el dueño por WhatsApp</li>
            <li><Check size={15} />Disponibilidad confirmada cada 21 días</li>
            <li><Link href="/bienvenida">Conoce Zentro Urbano<ArrowRight size={15} /></Link></li>
          </ul>
        </div>
      </div>
    </section>
    <section className="zu-container rental-catalog">
      {rentals.length > 0 && <>
        <nav className="rental-categories" aria-label="Tipos de alquiler">{categories.map(({label,href,icon: Icon,badge},index) => <Link href={href} key={label} className={index === 0 ? "is-active" : ""}><Icon size={22} strokeWidth={1.6} /><span>{label}</span>{badge ? <span className="catalog-check-badge">{badge}</span> : null}</Link>)}</nav>
        <RecentlyViewed properties={toRentalSummaries(rentals)} />
        <div className="catalog-heading"><div><h2>Lo más visto</h2><p>Primero los destacados, después los que más gente está mirando.</p></div><Link href="/mapa" className="zu-button zu-button-secondary"><MapPin size={17} /><span>Ver mapa</span></Link></div>
      </>}
      {rentals.length ? <div className="rental-grid">{showcase.map((property, index) => <PropertyCard key={property.slug} property={property} compact eagerImage={index < 2} />)}</div> : <div className="zu-empty"><Home size={32} /><h2>{`Aún no hay alquileres en ${department.name}`}</h2><p>Estamos empezando en Santa Cruz y abriremos más ciudades pronto. Puedes cambiar de ciudad desde el menú de arriba.</p><Link href="/publicar" className="zu-button zu-button-primary">Publicar mi vivienda</Link></div>}
      {rentals.length > 0 && <div className="catalog-more"><Link href="/propiedades" className="zu-button zu-button-secondary">Ver más <ArrowRight size={17} /></Link></div>}
    </section>
    <section className="owner-band"><div className="zu-container"><span className="owner-band-icon"><KeyRound size={28} /></span><div><h2>Tu vivienda, tu trato.</h2><p>Publica tu alquiler y recibe consultas directamente.</p></div><Link href="/publicar" className="zu-button zu-button-primary">Publicar alquiler <ArrowRight size={17} /></Link></div></section>
    <SupportWhatsAppButton floating />
  </main>;
}
