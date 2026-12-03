import { findVulgarInFields } from "@/lib/vulgar-words";
import { beforeVisitFields, parseBeforeVisitInput, readBeforeVisit, type BeforeVisit } from "@/lib/before-visit";
import { parseCurrencyAmount, parsePropertyExchangeRate } from "@/lib/currency";
import { findDepartment } from "@/lib/regions";

export const petsPolicies = ["allowed", "not_allowed", "consult"] as const;
export type PetsPolicy = (typeof petsPolicies)[number];
// "none": no expenses at all; "included": already in the rent; "separate": paid on top (commonExpenses).
// "consult": the ad did not say (imported listings); shown as "pendiente de consulta", never as 0.
export const expensesModes = ["included", "none", "separate", "consult"] as const;
export type ExpensesMode = (typeof expensesModes)[number];

// How the owner offers the home. Absent means "Alquiler" (every request sent before 2026-12).
export const publicationOperations = ["Alquiler", "Anticrético"] as const;
export type PublicationOperation = (typeof publicationOperations)[number];
// Anticrético terms the form offers, in months. "Otro" lets the owner type any 6 to 120.
export const anticreticoTermChoices = [12, 24, 36] as const;

export function publicationOperation(details: { operation?: string } | null | undefined): PublicationOperation {
  return details?.operation === "Anticrético" ? "Anticrético" : "Alquiler";
}

export function anticreticoTermLabel(months: number | null | undefined) {
  if (!months) return "Plazo a consultar";
  if (months % 12 === 0) return months === 12 ? "1 año" : `${months / 12} años`;
  return `${months} meses`;
}

export type PublicationDetails = {
  // Only set for anticrético; rentals leave it out so older requests stay identical.
  operation?: "Anticrético";
  // Anticrético: how long the owner keeps the money before returning it (months).
  anticreticoMonths?: number;
  // Anticrético only: the owner prefers to give the amount when contacted; price is stored as 0.
  priceOnRequest?: true;
  petsPolicy?: PetsPolicy;
  expensesMode?: ExpensesMode;
  parkingNote?:string; mediaNote?:string;
  title:string; type:"Casa"|"Departamento"|"Monoambiente"|"Local"; zone:string; address:string;
  // Department slug (regions.ts). Requests sent before departments existed are all in Santa Cruz.
  department?:string;
  // Only for locales: meters of street front, allowed business use and what the space has.
  frontage?:number; businessUse?:string; businessFeatures?:string[];
  // Only for locales: what kind of commercial space it is (tienda, oficina, galpón…).
  businessKind?:BusinessKind;
  bedrooms:number|null; bathrooms:number|null; garage:number; area:number|null;
  pets:boolean; furnished:boolean; security:boolean; pool:boolean; patio:boolean; grill:boolean; elevator:boolean;
  price:number; currency:"BOB"|"USD"; exchangeRate:number|null; commonExpenses:number;
  guarantee:string; guaranteeAmount:number|null; description:string;
  // Set only by the owner's "Verificar ubicación" in Mi cuenta, never from a request or a review.
  locationConfirmedAt?: string;
} & BeforeVisit;

// What an owner can mark for a local. The first five are also catalog filters ("Debe tener").
export const businessFeatureChoices = ["Vitrina a la calle", "Baño propio", "Depósito", "Parqueo para clientes", "Luz trifásica", "Se permite letrero", "Sin derecho de llave"] as const;

// Kinds of commercial space, in the words people use in Bolivia. Also the catalog filter "Tipo de local".
export const businessKindChoices = [
  "Tienda a la calle",
  "Local en galería",
  "Oficina",
  "Consultorio",
  "Galpón",
  "Depósito o almacén",
  "Kiosco o puesto",
  "Local para restaurante",
  "Canchón o lote comercial",
] as const;
export type BusinessKind = (typeof businessKindChoices)[number];
export function isBusinessKind(value: unknown): value is BusinessKind {
  return typeof value === "string" && (businessKindChoices as readonly string[]).includes(value);
}

export type PublicationFieldErrors = Partial<Record<keyof PublicationDetails | "contactName" | "whatsapp" | "details", string>>;

export function normalizePublicationPhone(value: unknown): string | null {
  if (typeof value !== "string" || !/^[+\d\s()-]+$/.test(value.trim())) return null;
  const digits = value.replace(/\D/g, "");
  return /^(591)?[67]\d{7}$/.test(digits) ? (digits.startsWith("591") ? digits : `591${digits}`) : null;
}

export function getPublicationContactErrors(contactName: unknown, whatsapp: unknown): PublicationFieldErrors {
  const errors: PublicationFieldErrors = {};
  if (typeof contactName !== "string" || !contactName.trim() || contactName.trim().length > 160) {
    errors.contactName = "Indica el nombre del propietario (máximo 160 caracteres).";
  }
  if (!normalizePublicationPhone(whatsapp)) {
    errors.whatsapp = "WhatsApp: escribe 8 dígitos que empiecen por 6 o 7, con o sin +591. Ejemplo: 78504969.";
  }
  return errors;
}

export function validatePublicationDetails(value: unknown): { details: PublicationDetails | null; fieldErrors: PublicationFieldErrors } {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { details: null, fieldErrors: { details: "Faltan los datos de la vivienda. Revisa el paso Información." } };
  }
  const input = value as Record<string,unknown>;
  const fieldErrors: PublicationFieldErrors = {};
  const text = (key:string,max:number) => typeof input[key] === "string" && input[key].trim().length <= max ? input[key].trim() : "";
  const number = (key:string,max:number,integer=false): number|null => {
    const raw = input[key];
    if (raw === null || raw === undefined || (typeof raw === "string" && !raw.trim()) || (typeof raw !== "string" && typeof raw !== "number")) return null;
    const number = ["price", "commonExpenses", "guaranteeAmount"].includes(key) ? parseCurrencyAmount(raw) : Number(raw);
    if (number === null) return null;
    return Number.isFinite(number) && number >= 0 && number <= max && (!integer || Number.isInteger(number)) ? number : null;
  };
  const title=text("title",220), zone=text("zone",160), address=text("address",255), description=text("description",10000);
  const expensesMode=input.expensesMode == null || input.expensesMode === "" ? undefined : String(input.expensesMode);
  const validExpensesMode=expensesMode === undefined || (expensesModes as readonly string[]).includes(expensesMode);
  // Included or not charged means nothing is paid on top of the rent, whatever the amount field says.
  const noExtraExpenses=expensesMode === "included" || expensesMode === "none" || expensesMode === "consult";
  const price=number("price",100_000_000), commonExpenses=noExtraExpenses ? 0 : number("commonExpenses",1_000_000), garage=number("garage",100,true);
  const guarantee=text("guarantee",80);
  const guaranteeAmount=number("guaranteeAmount",100_000_000);
  const exchangeRate=input.currency === "USD" ? parsePropertyExchangeRate(input.exchangeRate) : null;
  if (title.length < 8) fieldErrors.title = "Escribe un título de entre 8 y 220 caracteres.";
  const department=input.department == null || input.department === "" ? undefined : findDepartment(String(input.department))?.slug;
  if (input.department != null && input.department !== "" && !department) fieldErrors.department = "Elige el departamento donde está la vivienda.";
  if (!zone) fieldErrors.zone = "Indica la zona (máximo 160 caracteres).";
  if (!address) fieldErrors.address = "Indica una dirección aproximada (máximo 255 caracteres).";
  if (description.length < 30) fieldErrors.description = "La descripción debe tener entre 30 y 10.000 caracteres.";
  const isAnticretico=input.operation === "Anticrético";
  if (input.operation != null && input.operation !== "" && !(publicationOperations as readonly string[]).includes(String(input.operation))) fieldErrors.operation = "Elige si lo ofreces en alquiler o en anticrético.";
  // An anticrético can leave the amount to be told on contact ("Monto a consultar").
  const priceOnRequest=isAnticretico && input.priceOnRequest === true;
  if (!price && !priceOnRequest) fieldErrors.price = isAnticretico ? "Indica el monto del anticrético, mayor a 0 y de hasta 100.000.000." : "Indica un alquiler mensual mayor a 0 y de hasta 100.000.000.";
  const anticreticoMonths=isAnticretico ? number("anticreticoMonths",120,true) : null;
  if (isAnticretico && (anticreticoMonths === null || anticreticoMonths < 6)) fieldErrors.anticreticoMonths = "Indica el plazo del anticrético en meses, entre 6 y 120 (por ejemplo 24 para 2 años).";
  if (isAnticretico && input.type === "Local") fieldErrors.type = "Por ahora el anticrético es solo para casas, departamentos y monoambientes.";
  if (!validExpensesMode) fieldErrors.commonExpenses = "Elige si las expensas están incluidas, no se cobran o se pagan aparte.";
  else if (expensesMode === "separate" && !commonExpenses) fieldErrors.commonExpenses = "Indica el monto de las expensas por mes (mayor a 0 y hasta 1.000.000).";
  else if (commonExpenses === null) fieldErrors.commonExpenses = "Indica las expensas mensuales. Escribe 0 si están incluidas o no se cobran (máximo 1.000.000).";
  if (garage === null) fieldErrors.garage = "Indica entre 0 y 100 parqueos, sin decimales. Escribe 0 si no tiene.";
  if (!["Casa","Departamento","Monoambiente","Local"].includes(String(input.type))) fieldErrors.type = "Selecciona un tipo de vivienda o local válido.";
  const isLocal=input.type === "Local";
  const frontage=isLocal ? number("frontage",1000) : null;
  if (isLocal && input.frontage !== "" && input.frontage != null && frontage === null) fieldErrors.frontage = "Frente: indica los metros a la calle (hasta 1.000), o deja el campo vacío.";
  const businessKind=isLocal && isBusinessKind(input.businessKind) ? input.businessKind : undefined;
  if (isLocal && input.businessKind != null && input.businessKind !== "" && !businessKind) fieldErrors.businessKind = "Elige qué tipo de local es.";
  const businessFeatures=isLocal && Array.isArray(input.businessFeatures) ? input.businessFeatures.filter((item):item is string=>typeof item === "string" && (businessFeatureChoices as readonly string[]).includes(item)) : [];
  if (!["BOB","USD"].includes(String(input.currency))) fieldErrors.currency = "Selecciona bolivianos o dólares.";
  if (input.currency === "USD" && exchangeRate === null) fieldErrors.exchangeRate = "Indica un tipo de cambio mayor a 0 y de hasta 1.000 Bs por USD.";
  // An anticrético has no rental guarantee: the lump sum itself is what the owner returns.
  if (!isAnticretico && !["Sin garantía","1 mes de alquiler","2 meses de alquiler","Otro monto","Consultar con el propietario"].includes(guarantee)) fieldErrors.guarantee = "Selecciona la garantía del alquiler.";
  if (!isAnticretico && guarantee === "Otro monto" && guaranteeAmount === null) fieldErrors.guaranteeAmount = "Indica el monto de la garantía, entre 0 y 100.000.000.";
  const labels = { bedrooms: "Dormitorios", bathrooms: "Baños", area: "Superficie" };
  for (const key of ["bedrooms","bathrooms","area"] as const) {
    if (input[key] !== "" && input[key] != null && number(key,key === "area" ? 1_000_000 : 100,true) === null) {
      fieldErrors[key] = `${labels[key]}: indica un número entero entre 0 y ${key === "area" ? "1.000.000" : "100"}, o deja el campo vacío.`;
    }
  }
  // "Antes de visitar": optional, so requests sent before these questions keep validating.
  const beforeVisit=parseBeforeVisitInput(input);
  Object.assign(fieldErrors,beforeVisit.errors);
  const flags=["pets","furnished","security","pool","patio","grill","elevator"] as const;
  if (input.petsPolicy != null && !(petsPolicies as readonly string[]).includes(String(input.petsPolicy))) fieldErrors.pets = "Selecciona una condición válida para mascotas.";
  if (flags.some(key=>typeof input[key] !== "boolean")) fieldErrors.details = "Revisa las características de la vivienda en el paso Información.";
  if (Object.keys(fieldErrors).length || (price === null && !priceOnRequest) || commonExpenses === null || garage === null) return { details: null, fieldErrors };
  const petsPolicy=input.petsPolicy != null ? input.petsPolicy as PetsPolicy : undefined;
  return {fieldErrors,details:{...(isAnticretico && anticreticoMonths ? {operation:"Anticrético" as const,anticreticoMonths,...(priceOnRequest ? {priceOnRequest:true as const} : {})} : {}),title,type:input.type as PublicationDetails["type"],zone,...(department ? {department} : {}),address,description,price:priceOnRequest ? 0 : price ?? 0,currency:input.currency as "BOB"|"USD",exchangeRate,
    ...(petsPolicy ? {petsPolicy} : {}),
    ...(expensesMode ? {expensesMode: expensesMode as ExpensesMode} : {}),
    ...(text("parkingNote",120) ? {parkingNote:text("parkingNote",120)} : {}),
    ...(text("mediaNote",500) ? {mediaNote:text("mediaNote",500)} : {}),
    ...beforeVisit.values,
    ...(isLocal ? {...(businessKind ? {businessKind} : {}),...(frontage ? {frontage} : {}),...(text("businessUse",160) ? {businessUse:text("businessUse",160)} : {}),businessFeatures} : {}),
    bedrooms:number("bedrooms",100,true),bathrooms:number("bathrooms",100,true),area:number("area",1_000_000,true),garage,commonExpenses,guarantee:isAnticretico ? "" : guarantee,guaranteeAmount:isAnticretico ? null : guaranteeAmount,
    pets:petsPolicy ? petsPolicy === "allowed" : input.pets as boolean,furnished:input.furnished as boolean,security:input.security as boolean,pool:input.pool as boolean,patio:input.patio as boolean,grill:input.grill as boolean,elevator:input.elevator as boolean}};
}

const priceFields = new Set<string>(["operation", "anticreticoMonths", "price", "currency", "exchangeRate", "commonExpenses", "expensesMode", "guarantee", "guaranteeAmount", "contactName", "whatsapp", ...beforeVisitFields]);

export function publicationFieldStep(field: string): 1 | 2 {
  return priceFields.has(field) ? 2 : 1;
}

export function getPublicationStepErrors(step: number, value: unknown, contactName: unknown, whatsapp: unknown): PublicationFieldErrors {
  const errors: Record<string, string> = { ...validatePublicationDetails(value).fieldErrors, ...getPublicationContactErrors(contactName, whatsapp) };
  // A vulgar word stops the step it was written in (listings publish without an admin review).
  const vulgar = findVulgarInFields({ contactName, ...(value && typeof value === "object" ? value as Record<string, unknown> : {}) });
  if (vulgar && !errors[vulgar.field]) errors[vulgar.field] = vulgar.message;
  return Object.fromEntries(Object.entries(errors).filter(([field]) => publicationFieldStep(field) === step));
}

// Stored request details were normalized once already ("Ninguno" is stored as []), so their
// "Antes de visitar" answers are kept as stored instead of being parsed like form input again.
export function parsePublicationDetails(value: unknown): PublicationDetails | null {
  const details = validatePublicationDetails(value).details;
  return details ? { ...details, ...readBeforeVisit(value) } : null;
}

// Entry conditions shown on the listing. Only what the owner answered; nothing is assumed.
export function publicationRequirements(details: Pick<PublicationDetails, "currency" | "guarantee" | "guaranteeAmount" | "commonExpenses" | "expensesMode" | "operation" | "anticreticoMonths">) {
  const label = details.currency === "BOB" ? "Bs" : "USD";
  if (details.operation === "Anticrético") {
    const expenses = details.expensesMode === "included" ? "Expensas a cargo del propietario"
      : details.expensesMode === "none" ? "No se cobran expensas"
      : details.commonExpenses > 0 ? `Expensas: ${label} ${details.commonExpenses} por mes`
      : "Expensas: pendiente de consulta";
    return [`Plazo del anticrético: ${anticreticoTermLabel(details.anticreticoMonths)}`, "El monto se devuelve completo al terminar el plazo", expenses, "Sin comisión de intermediación"];
  }
  const guarantee = details.guarantee === "Sin garantía" ? "Sin garantía"
    : details.guarantee === "1 mes de alquiler" ? "1 mes de garantía"
    : details.guarantee === "2 meses de alquiler" ? "2 meses de garantía"
    : details.guarantee === "Otro monto" && details.guaranteeAmount !== null ? `Garantía: ${label} ${details.guaranteeAmount}`
    : "Garantía: pendiente de consulta";
  const expenses = details.expensesMode === "included" ? "Expensas incluidas en el alquiler"
    : details.expensesMode === "none" ? "No se cobran expensas"
    : details.commonExpenses > 0 ? `Expensas: ${label} ${details.commonExpenses} por mes`
    : details.expensesMode === "separate" || details.expensesMode === "consult" ? "Expensas: pendiente de consulta"
    // Older form: 0 meant "included or not charged", so only "nothing extra" is certain.
    : "Sin expensas aparte";
  return [guarantee, expenses, "Sin comisión de intermediación"];
}
