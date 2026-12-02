"use client";

import { Building2, MapPin, Search, Wallet, LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useCurrencyPreference } from "@/components/currency-preference";
import { formatPriceBound, parsePriceInput } from "@/lib/property-search";
import { businessKindChoices } from "@/lib/publication-input";

export function HomeRentalSearch({ zones }: { zones: string[] }) {
  const currency = useCurrencyPreference();
  const [searching, setSearching] = useState(false);
  const [query, setQuery] = useState("");
  const [zone, setZone] = useState("");
  const [budget, setBudget] = useState("");
  const [type, setType] = useState("");
  // "3.000", "3 mil" or "3k" all mean three thousand; only the understood amount is sent.
  const maxPrice = parsePriceInput(budget, currency);
  // A kind of local travels as "Local:Galpón": type=Local plus tipo_local=Galpón.
  // "Anticretico" opens the anticrético sector instead of the rental catalog.
  const isAnticretico = type === "Anticretico";
  const [typeValue, businessKind] = isAnticretico ? ["", undefined] : type.split(":");
  useEffect(() => {
    const restore = () => setSearching(false);
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);
  // Zone has its own field, so the first question is the kind of home; free text goes last and hides on narrow screens.
  return <form action={isAnticretico ? "/anticretico" : "/propiedades"} method="get" className="home-search" onSubmit={() => setSearching(true)}>
    {typeValue ? <input type="hidden" name="type" value={typeValue} /> : null}
    {businessKind ? <input type="hidden" name="tipo_local" value={businessKind} /> : null}
    {maxPrice ? <><input type="hidden" name="maxPrice" value={maxPrice.amount} /><input type="hidden" name="currency" value={maxPrice.currency} /></> : null}
    <label className="search-query"><span><Building2 size={16} />¿Qué estás buscando?</span><select value={type} onChange={event => setType(event.target.value)}><option value="">Casa o departamento</option><optgroup label="Vivienda"><option>Casa</option><option>Departamento</option><option>Monoambiente</option></optgroup><optgroup label="Para tu negocio (nuevo)"><option value="Local">Todos los locales</option>{businessKindChoices.map(kind => <option key={kind} value={`Local:${kind}`}>{kind}</option>)}</optgroup><optgroup label="Otra forma de entrar (nuevo)"><option value="Anticretico">Anticrético</option></optgroup></select></label>
    <label><span><MapPin size={16} />Zona</span><select name={zone ? "zone" : undefined} value={zone} onChange={event => setZone(event.target.value)}><option value="">Todas las zonas</option>{zones.map(item => <option key={item}>{item}</option>)}</select></label>
    <label><span><Wallet size={16} />{isAnticretico ? "Monto máximo" : "Presupuesto mensual"}</span><input value={budget} onChange={event => setBudget(event.target.value)} type="text" inputMode="numeric" autoComplete="off" aria-describedby="home-budget-hint" placeholder={currency === "USD" ? "Hasta $us" : "Hasta Bs"} /></label>
    <label><span><Search size={16} />Algo más</span><input name={query.trim() ? "q" : undefined} value={query} onChange={event => setQuery(event.target.value)} type="search" autoComplete="off" placeholder="Ej. mascotas, piscina" /></label>
    <button type="submit" className="zu-button zu-button-primary" disabled={searching}>{searching ? <LoaderCircle size={18} className="zu-spin" /> : <Search size={18} />}<span>{searching ? "Buscando" : "Buscar"}</span></button>
    <p id="home-budget-hint" className={`home-search-hint${budget.trim() && !maxPrice ? " is-error" : ""}`} aria-live="polite" hidden={!budget.trim()}>{maxPrice ? `Hasta ${formatPriceBound(maxPrice)}${isAnticretico ? "" : " por mes"}` : budget.trim() ? "Escribe solo el monto, por ejemplo 3.000" : null}</p>
  </form>;
}
