"use client";

import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bath,
  BedDouble,
  Building2,
  Check,
  CircleDollarSign,
  DoorOpen,
  Home,
  ImagePlus,
  Images,
  KeyRound,
  Landmark,
  ListChecks,
  Save,
  LoaderCircle,
  MapPin,
  MessageSquareText,
  PawPrint,
  Phone,
  Plus,
  Ruler,
  ShieldCheck,
  Store,
  X,
} from "lucide-react";
import NextImage from "next/image";
import Link from "next/link";
import type { ChangeEvent, ReactNode } from "react";
import { startTransition, useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import { BeforeVisitFields, type BeforeVisitFormValue } from "@/components/before-visit-fields";
import { beforeVisitRows, includedServiceOptions, noServicesValue, parseBeforeVisitInput } from "@/lib/before-visit";
import { advanceRentMonths, getPublicationCosts } from "@/lib/publication-costs";
import { ZoneSuggestions } from "@/components/zone-suggestions";
import { bolivia, defaultDepartment, findDepartment } from "@/lib/regions";
import { distanceKm, isValidCoordinates } from "@/lib/catalog-geo";
import { anticreticoTermChoices, anticreticoTermLabel, businessFeatureChoices, businessKindChoices, isBusinessKind, expensesModes, getPublicationStepErrors, normalizePublicationPhone, petsPolicies, publicationFieldStep, type ExpensesMode, type PetsPolicy, type PublicationFieldErrors } from "@/lib/publication-input";
import { minUploadPhotos, maxUploadPhotos, maxTotalPhotoBytes } from "@/lib/photo-upload-limits";
import { maxSelectedPhotoBytes, uploadMaxSide } from "@/lib/photo-resize";
import { currencyExchangeRateBobPerUsd, maxPropertyExchangeRate, parseCurrencyAmount, parsePropertyExchangeRate } from "@/lib/currency";
import {
  isPhotoTechnicallyValid,
  photoCategories,
  preparePhotoFile,
  type PhotoAnalysis,
  type PhotoCategory,
} from "@/lib/photo-quality";
import {
  clearDraftPhotos,
  deleteDraftPhotoFiles,
  draftPhotosAvailable,
  loadDraftPhotos,
  saveDraftPhotoFiles,
  saveDraftPhotoList,
} from "@/lib/photo-draft-store";
import { validPhotoCategory, type PrefillPhoto, type PublishPrefill } from "@/lib/publish-prefill";
import { OwnerLocationDialog } from "@/components/owner-location-dialog";

const steps = ["Fotos", "Información", "Precio", "Confirmación"] as const;
const stepIcons = [Images, Home, CircleDollarSign, ListChecks];

type PropertyForm = {
  // "Anticrético": a lump sum the owner returns at the end of the term (homes only, not locales).
  operation: "Alquiler" | "Anticrético";
  anticreticoMonths: string;
  // Anticrético only: show "Monto a consultar" instead of the amount.
  priceOnRequest: boolean;
  ownerName: string;
  phone: string;
  title: string;
  type: "Casa" | "Departamento" | "Monoambiente" | "Local";
  // False until the owner taps Casa, Departamento or Monoambiente: a preselected type got published by mistake.
  typeConfirmed: boolean;
  department: string;
  zone: string;
  businessKind: string;
  frontage: string;
  businessUse: string;
  businessFeatures: string[];
  address: string;
  bedrooms: string;
  bathrooms: string;
  garage: string;
  area: string;
  pets: boolean;
  petsPolicy: PetsPolicy;
  furnished: boolean;
  security: boolean;
  pool: boolean;
  patio: boolean;
  grill: boolean;
  elevator: boolean;
  price: string;
  currency: "BOB" | "USD";
  exchangeRate: string;
  expensesMode: ExpensesMode | "";
  commonExpenses: string;
  guarantee: string;
  guaranteeAmount: string;
  description: string;
} & BeforeVisitFormValue;

type UploadPhoto = {
  id: string;
  // Name, size and date of the file the owner picked, to skip picking it twice.
  sourceKey: string;
  // What is sent: the lighter copy made in the browser, or the original if it could not be made.
  file: File;
  preview: Blob | null;
  url: string;
  category: PhotoCategory;
  analysis: PhotoAnalysis | null;
  analyzing: boolean;
};

const initialForm: PropertyForm = {
  operation: "Alquiler",
  anticreticoMonths: "",
  priceOnRequest: false,
  ownerName: "",
  phone: "",
  title: "",
  type: "Departamento",
  typeConfirmed: false,
  department: defaultDepartment.slug,
  zone: "",
  businessKind: "",
  frontage: "",
  businessUse: "",
  businessFeatures: [],
  address: "",
  bedrooms: "",
  bathrooms: "",
  garage: "0",
  area: "",
  pets: false,
  petsPolicy: "consult",
  furnished: false,
  security: false,
  pool: false,
  patio: false,
  grill: false,
  elevator: false,
  price: "",
  currency: "BOB",
  exchangeRate: String(currencyExchangeRateBobPerUsd),
  expensesMode: "",
  commonExpenses: "",
  guarantee: "",
  guaranteeAmount: "",
  description: "",
  availableFrom: "",
  minContractMonths: "",
  advanceMonths: "",
  includedServices: [],
};

const petsOptions: Array<[PetsPolicy, string]> = [["allowed", "Sí"], ["not_allowed", "No"], ["consult", "A consultar"]];
const petsLabels: Record<PetsPolicy, string> = { allowed: "Sí acepta", not_allowed: "No acepta", consult: "A consultar" };
const expensesLabels: Record<PropertyForm["expensesMode"], string> = { "": "Sin indicar", included: "Incluidas en el alquiler", none: "No se cobran", separate: "Se pagan aparte", consult: "Pendiente de consulta" };
const serviceValues = new Set<string>([...includedServiceOptions.map(([key]) => key), noServicesValue]);

// The server accepts older forms without the expenses question; this form always asks it.
function wizardStepErrors(step: number, form: PropertyForm): PublicationFieldErrors {
  const errors = getPublicationStepErrors(step, form, form.ownerName, form.phone);
  if (step === 1 && form.type === "Local" && !form.businessKind) return { ...errors, businessKind: "Elige qué tipo de local es: tienda, oficina, galpón…" };
  if (step === 1 && form.type !== "Local" && !form.typeConfirmed) return { type: "Toca si es casa, departamento o monoambiente.", ...errors };
  if (step === 2 && !form.expensesMode) return { ...errors, commonExpenses: "Elige si las expensas están incluidas, no se cobran o se pagan aparte." };
  return errors;
}

// The same checks in plain words for a first-time owner: no character counts or limits.
const plainMessages: Array<[RegExp, string]> = [
  [/^Escribe un título de entre/, "Escribe un título corto. Ejemplo: Casa de 2 dormitorios en Urbarí."],
  [/^Indica la zona \(/, "Escribe el barrio o la zona."],
  [/^Indica una dirección aproximada/, "Escribe una calle o una referencia cercana."],
  [/^La descripción debe tener entre/, "Cuenta un poco más de tu vivienda, una o dos líneas. Puedes tocar las frases de abajo."],
  [/^Indica un alquiler mensual mayor/, "Escribe cuánto cobras por mes. Ejemplo: 3.400."],
  [/^Indica el monto del anticrético/, "Escribe el monto del anticrético. Ejemplo: 140.000."],
  [/^Selecciona la garantía/, "Elige la garantía."],
];
function plainStepErrors(errors: PublicationFieldErrors): PublicationFieldErrors {
  return Object.fromEntries(Object.entries(errors).map(([field, message]) => [field, plainMessages.find(([pattern]) => pattern.test(String(message)))?.[1] ?? message]));
}

// A title the owner can take with one tap, from what they already answered.
function suggestTitle(form: PropertyForm) {
  const zone = form.zone.trim();
  if (form.type === "Local" || !form.typeConfirmed || !zone) return "";
  const bedrooms = Number(form.bedrooms);
  if (form.type === "Monoambiente") return `Monoambiente en ${zone}`;
  return bedrooms > 0 ? `${form.type} de ${bedrooms} ${bedrooms === 1 ? "dormitorio" : "dormitorios"} en ${zone}` : `${form.type} en ${zone}`;
}

// A saved draft or data loaded from Mi cuenta: only known fields with the right type are used.
function restoreForm(saved: Record<string, unknown>, base: PropertyForm): PropertyForm {
  const restored = { ...base };
  for (const key of Object.keys(initialForm) as (keyof PropertyForm)[]) {
    if (key === "includedServices" || key === "businessFeatures") continue;
    if (typeof saved[key] === typeof initialForm[key]) Object.assign(restored, { [key]: saved[key] });
  }
  if (Array.isArray(saved.includedServices)) {
    restored.includedServices = saved.includedServices.filter((item): item is string => typeof item === "string" && serviceValues.has(item));
  }
  if (Array.isArray(saved.businessFeatures)) {
    restored.businessFeatures = saved.businessFeatures.filter((item): item is string => typeof item === "string" && (businessFeatureChoices as readonly string[]).includes(item));
  }
  if (!["Casa", "Departamento", "Monoambiente", "Local"].includes(restored.type)) restored.type = "Departamento";
  // Data saved before this question existed (a draft, a correction or a similar unit) already had its type.
  if (typeof saved.typeConfirmed !== "boolean" && typeof saved.type === "string") restored.typeConfirmed = true;
  if (restored.operation !== "Anticrético" || restored.type === "Local") restored.operation = "Alquiler";
  if (!isBusinessKind(restored.businessKind)) restored.businessKind = "";
  if (!["BOB", "USD"].includes(restored.currency)) restored.currency = "BOB";
  // Drafts saved before the pets and expenses questions keep what the owner had answered.
  if (!(petsPolicies as readonly string[]).includes(restored.petsPolicy) || typeof saved.petsPolicy !== "string") restored.petsPolicy = restored.pets ? "allowed" : "consult";
  restored.pets = restored.petsPolicy === "allowed";
  if (!(expensesModes as readonly string[]).includes(restored.expensesMode)) restored.expensesMode = (parseCurrencyAmount(restored.commonExpenses) ?? 0) > 0 ? "separate" : "";
  return restored;
}

type SendResult = { status: number; data: { ok?: boolean; code?: string; message?: string; fieldErrors?: PublicationFieldErrors; requestId?: string; photosStored?: number; ownerLogin?: string; status?: string; propertySlug?: string | null } };

// An Aliado Zentro loading a home for its owner: the same form, plus the owner's own account.
export type ForOwner = { aliadoName: string; roleLabel: string };
type OwnerAccess = { email: string; password: string; location: { lat: number; lng: number } | null };

// Easy to read aloud and type on a phone, like "Patio4821".
function suggestOwnerPassword() {
  const words = ["Casa", "Patio", "Luna", "Verde", "Norte", "Palma", "Lago", "Cielo", "Monte", "Brisa"];
  const values = crypto.getRandomValues(new Uint32Array(2));
  return `${words[values[0] % words.length]}${String(1000 + (values[1] % 9000))}`;
}

// XMLHttpRequest instead of fetch: it reports how much of the upload has been sent.
function sendPublication(body: FormData, key: string, onProgress: (fraction: number) => void) {
  return new Promise<SendResult>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", "/api/publication-requests");
    request.setRequestHeader("Idempotency-Key", key);
    request.timeout = 120_000;
    request.upload.onprogress = (event) => { if (event.lengthComputable && event.total > 0) onProgress(event.loaded / event.total); };
    request.onload = () => {
      let data: SendResult["data"] = {};
      try { data = JSON.parse(request.responseText); } catch { /* An empty or HTML answer is handled as an error below. */ }
      resolve({ status: request.status, data });
    };
    request.onerror = () => reject(new Error("No se pudo conectar. Conservamos tus datos y fotos; revisa tu conexión e intenta nuevamente."));
    request.ontimeout = () => { const error = new Error("timeout"); error.name = "TimeoutError"; reject(error); };
    request.send(body);
  });
}

// department: the one the visitor picked in the header, preselected for a new listing.
export function PublishWizard({ account, prefill, department = defaultDepartment.slug, forOwner, operation = "Alquiler" }: { account: { id: string; name: string; phone: string }; prefill?: PublishPrefill; department?: string; forOwner?: ForOwner; operation?: PropertyForm["operation"] }) {
  // A form opened from Mi cuenta has its own draft, so it never overwrites the regular one.
  const draftKey = `zu-publication-draft-v2:${account.id}${prefill ? `:${prefill.id}` : ""}`;
  const [step, setStep] = useState(0);
  // Errors show only after the owner taps Continuar on that step, never before typing.
  const [triedStep, setTriedStep] = useState<number | null>(null);
  // The furthest step the owner has opened, so they can jump back to it after fixing an earlier one.
  const [furthestStep, setFurthestStep] = useState(0);
  const [form, setForm] = useState<PropertyForm>(() => ({ ...initialForm, department, operation, ownerName: account.name, phone: account.phone }));
  const [sessionExpired, setSessionExpired] = useState(false);
  const [photos, setPhotos] = useState<UploadPhoto[]>([]);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [status, setStatus] = useState<"idle" | "sending" | "success" | "error">("idle");
  const [message, setMessage] = useState("");
  const [receipt, setReceipt] = useState<OwnerReceiptData | null>(null);
  // Never saved with the draft: the password stays only in this page until it is sent.
  const [ownerAccess, setOwnerAccess] = useState<OwnerAccess>({ email: "", password: "", location: null });
  const [processingPhotos, setProcessingPhotos] = useState(false);
  const [photoProgress, setPhotoProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [draftReady, setDraftReady] = useState(false);
  const [draftSaved, setDraftSaved] = useState(false);
  const [photosReady, setPhotosReady] = useState(false);
  const [photoStorage, setPhotoStorage] = useState(false);
  const objectUrls = useRef(new Set<string>());
  const persistedPhotos = useRef(new Set<string>());
  const mounted = useRef(true);
  const wizardRef = useRef<HTMLFormElement>(null);
  const receiptRef = useRef<HTMLDivElement>(null);
  const previousStep = useRef(step);
  const submissionKey = useRef("");
  const restoreRun = useRef(0);

  useEffect(() => {
    if (status === "success") {
      receiptRef.current?.focus({ preventScroll: true });
      receiptRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
    } else if (previousStep.current !== step) {
      wizardRef.current?.focus({ preventScroll: true });
      wizardRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
    }
    previousStep.current = step;
  }, [step, status]);

  // Photos saved in this browser come back first; a correction without them loads what was sent.
  const restorePhotos = useEffectEvent(async (run: number) => {
    const stored = await loadDraftPhotos(draftKey);
    // Only the latest run restores, so photos are never added twice.
    if (!mounted.current || restoreRun.current !== run) return;
    if (stored.length > 0) {
      const restored = stored.slice(0, maxUploadPhotos).map((photo): UploadPhoto => {
        const url = URL.createObjectURL(photo.preview ?? photo.file);
        objectUrls.current.add(url);
        persistedPhotos.current.add(photo.id);
        const file = photo.file instanceof File ? photo.file : new File([photo.file], photo.name, { type: photo.type });
        const analyzed = Boolean(photo.analysis);
        return { id: photo.id, sourceKey: photo.sourceKey, file, preview: photo.preview, url, category: validPhotoCategory(photo.category) as PhotoCategory, analysis: photo.analysis, analyzing: !analyzed };
      });
      setPhotos(restored);
      setPhotosReady(true);
      // A photo saved before its check finished is checked again.
      const unchecked = restored.filter((photo) => photo.analyzing);
      for (const photo of unchecked) await finishPhoto(photo, photo.file);
      return;
    }
    setPhotosReady(true);
    if (prefill?.photos.length) await loadPrefillPhotos(prefill.photos);
  });

  useEffect(() => {
    mounted.current = true;
    submissionKey.current = crypto.randomUUID();
    let restoredDraft = false;
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) || "null");
      if (saved && typeof saved === "object") {
        if (typeof saved.requestKey === "string" && /^[a-zA-Z0-9_-]{32,64}$/.test(saved.requestKey)) submissionKey.current = saved.requestKey;
        const restored = restoreForm(saved, initialForm);
        if (operation === "Anticrético" && restored.type !== "Local") restored.operation = "Anticrético";
        restoredDraft = true;
        startTransition(() => { setForm(restored); setDraftSaved(true); });
      }
    } catch { /* A stale draft must not block publication. */ }
    if (!restoredDraft && prefill) {
      const restored = restoreForm(prefill.form, { ...initialForm, ownerName: account.name, phone: account.phone });
      startTransition(() => setForm(restored));
    }
    startTransition(() => setDraftReady(true));
    void draftPhotosAvailable().then((available) => { if (mounted.current) setPhotoStorage(available); });
    void restorePhotos(++restoreRun.current);
    const urls = objectUrls.current;
    return () => { mounted.current = false; urls.forEach(url => URL.revokeObjectURL(url)); urls.clear(); };
  }, [draftKey, prefill, account.name, account.phone, operation]);

  useEffect(() => {
    if (!draftReady || status === "success") return;
    const timer = window.setTimeout(() => {
      try {
        if (JSON.stringify(form) === JSON.stringify(initialForm)) return;
        localStorage.setItem(draftKey, JSON.stringify({...form,requestKey:submissionKey.current}));
        setDraftSaved(true);
      } catch { setDraftSaved(false); }
    }, 650);
    return () => window.clearTimeout(timer);
  }, [form, draftReady, status, draftKey]);

  // Each photo's bytes are stored once; the list with order and room labels on every change.
  useEffect(() => {
    if (!photosReady || !photoStorage || status === "success") return;
    const timer = window.setTimeout(() => {
      const ready = photos.filter((photo) => !photo.analyzing);
      const added = ready.filter((photo) => !persistedPhotos.current.has(photo.id));
      const removed = Array.from(persistedPhotos.current).filter((id) => !photos.some((photo) => photo.id === id));
      void (async () => {
        if (await saveDraftPhotoFiles(draftKey, added.map((photo) => ({ id: photo.id, file: photo.file, preview: photo.preview })))) {
          added.forEach((photo) => persistedPhotos.current.add(photo.id));
        }
        await saveDraftPhotoList(draftKey, ready.filter((photo) => persistedPhotos.current.has(photo.id)).map((photo) => ({
          id: photo.id,
          sourceKey: photo.sourceKey,
          name: photo.file.name,
          type: photo.file.type,
          category: photo.category,
          analysis: photo.analysis ? { ...photo.analysis, previewUrl: undefined } : null,
        })));
        await deleteDraftPhotoFiles(draftKey, removed);
        removed.forEach((id) => persistedPhotos.current.delete(id));
      })();
    }, 400);
    return () => window.clearTimeout(timer);
  }, [photos, photosReady, photoStorage, status, draftKey]);

  const quality = useMemo(() => calculateQuality(form, photos), [form, photos]);
  const canContinue = canAdvanceStep(step, form, photos);
  // A step can be opened when every step before it is complete; nothing typed is lost on the way.
  const firstIncompleteStep = [0, 1, 2].find((index) => !canAdvanceStep(index, form, photos)) ?? steps.length - 1;
  const canOpenStep = (index: number) => index <= firstIncompleteStep;

  function goToStep(index: number) {
    if (index === step || status === "sending" || !canOpenStep(index)) return;
    setStep(index);
    setFurthestStep((current) => Math.max(current, index));
  }
  const stepErrors = step === 1 || step === 2 ? plainStepErrors(wizardStepErrors(step, form)) : {};
  // An empty title with a ready suggestion is not an error: Continuar fills it in.
  const visibleErrors = step === 1 && !form.title.trim() && suggestTitle(form) ? Object.fromEntries(Object.entries(stepErrors).filter(([field]) => field !== "title")) : stepErrors;
  const shownErrors = triedStep === step ? visibleErrors : {};

  // Continuar is always tappable: if something is missing it says what and scrolls to it.
  function continueStep() {
    if (status === "sending" || processingPhotos) return;
    let current = form;
    if (step === 1 && !form.title.trim() && suggestTitle(form)) {
      current = { ...form, title: suggestTitle(form) };
      setForm(current);
    }
    if (!canAdvanceStep(step, current, photos)) {
      setTriedStep(step);
      window.requestAnimationFrame(() => wizardRef.current?.querySelector("[data-invalid='true']")?.scrollIntoView({ block: "center", behavior: "smooth" }));
      return;
    }
    setTriedStep(null);
    setStep(step + 1);
    setFurthestStep((value) => Math.max(value, step + 1));
  }

  function updateField<TKey extends keyof PropertyForm>(key: TKey, value: PropertyForm[TKey]) {
    setForm((current) => ({ ...current, [key]: value }));
    if (status === "error") { setStatus("idle"); setMessage(""); }
  }

  // Checks one photo and swaps in its lighter copy and thumbnail.
  async function finishPhoto(photo: UploadPhoto, source: File) {
    const prepared = await preparePhotoFile(source);
    if (!mounted.current || !objectUrls.current.has(photo.url)) return;
    const previewUrl = prepared.preview ? URL.createObjectURL(prepared.preview) : photo.url;
    if (previewUrl !== photo.url) {
      objectUrls.current.add(previewUrl);
      URL.revokeObjectURL(photo.url);
      objectUrls.current.delete(photo.url);
    }
    setPhotos((current) =>
      current.map((item) =>
        item.id === photo.id ? { ...item, file: prepared.file, preview: prepared.preview, url: previewUrl, analysis: prepared.analysis, analyzing: false } : item,
      ),
    );
  }

  async function addFiles(selectedFiles: File[], categories: string[] = [], label = "Preparando fotos") {
    const availableSlots = Math.max(0, maxUploadPhotos - photos.length);
    const seen = new Set(photos.map(photo => photo.sourceKey));
    const accepted = selectedFiles.flatMap((file, index) => {
      const sourceKey = `${file.name}:${file.size}:${file.lastModified}`;
      if (seen.has(sourceKey) || !["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size === 0 || file.size > maxSelectedPhotoBytes) return [];
      seen.add(sourceKey);
      return [{ file, sourceKey, category: validPhotoCategory(categories[index]) as PhotoCategory }];
    }).slice(0, availableSlots);
    if (accepted.length !== selectedFiles.length) { setMessage(`Se omitieron archivos repetidos o no compatibles. Máximo ${maxUploadPhotos} fotos JPG, PNG o WebP de hasta 30 MB cada una.`); setStatus("error"); }
    else { setMessage(""); setStatus("idle"); }
    if (!accepted.length) return;
    setProcessingPhotos(true);
    setPhotoProgress({ done: 0, total: accepted.length, label });

    const pending = accepted.map(({ file, sourceKey, category }): UploadPhoto => ({
      id: createUploadId(file),
      sourceKey,
      file,
      preview: null,
      url: URL.createObjectURL(file),
      category,
      analysis: null,
      analyzing: true,
    }));

    setPhotos((current) => [...current, ...pending]);
    pending.forEach(photo => objectUrls.current.add(photo.url));
    // One photo at a time limits peak memory on older phones.
    for (const [index, photo] of pending.entries()) {
      await finishPhoto(photo, photo.file);
      if (!mounted.current) return;
      setPhotoProgress({ done: index + 1, total: pending.length, label });
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    setProcessingPhotos(false);
    setPhotoProgress(null);
  }

  async function handlePhotos(event: ChangeEvent<HTMLInputElement>) {
    if (processingPhotos) return;
    const selectedFiles = Array.from(event.target.files ?? []);
    event.target.value = "";
    await addFiles(selectedFiles);
  }

  // "Corregir y reenviar": the photos already sent come back from the server with their rooms.
  async function loadPrefillPhotos(list: PrefillPhoto[]) {
    setProcessingPhotos(true);
    setPhotoProgress({ done: 0, total: list.length, label: "Cargando las fotos que enviaste" });
    const files: File[] = [];
    const categories: string[] = [];
    for (const [index, photo] of list.entries()) {
      try {
        const response = await fetch(photo.url, { credentials: "same-origin" });
        if (!response.ok) continue;
        const blob = await response.blob();
        files.push(new File([blob], photo.name, { type: blob.type || "image/jpeg", lastModified: index + 1 }));
        categories.push(photo.category);
      } catch { /* A photo that cannot be read is chosen again by the owner. */ }
      if (!mounted.current) return;
      setPhotoProgress({ done: index + 1, total: list.length, label: "Cargando las fotos que enviaste" });
    }
    setProcessingPhotos(false);
    setPhotoProgress(null);
    await addFiles(files, categories, "Revisando las fotos");
    // After addFiles, which clears the message when every photo it got is fine.
    if (mounted.current && files.length < list.length) { setMessage("Algunas fotos no se pudieron cargar. Agrégalas de nuevo."); setStatus("error"); }
  }

  function removePhoto(index: number) {
    setPhotos((current) => {
      const removed = current[index];
      if (removed) {
        URL.revokeObjectURL(removed.url);
        objectUrls.current.delete(removed.url);
      }
      return current.filter((_, photoIndex) => photoIndex !== index);
    });
  }

  function updatePhotoCategory(id: string, category: PhotoCategory) {
    setPhotos((current) =>
      current.map((photo) => (photo.id === id ? { ...photo, category } : photo)),
    );
  }

  function clearDraft() {
    if (!window.confirm("¿Borrar los datos y las fotos de este borrador?")) return;
    try { localStorage.removeItem(draftKey); } catch {}
    void clearDraftPhotos(draftKey);
    persistedPhotos.current.clear();
    photos.forEach((photo) => { URL.revokeObjectURL(photo.url); objectUrls.current.delete(photo.url); });
    setPhotos([]);
    setForm({ ...initialForm, ownerName: account.name, phone: account.phone });
    setDraftSaved(false);
    setAcceptedTerms(false);
    setStep(0);
    setFurthestStep(0);
  }

  // Sent only by the "Enviar" button on the last step. The form never submits on its own (Enter
  // in a field, or a button that changes under the pointer), so nothing is sent by accident.
  async function sendRequest() {
    if (step !== steps.length - 1 || !acceptedTerms || status === "sending") {
      return;
    }
    const invalidStep = [0, 1, 2].find(index => !canAdvanceStep(index, form, photos));
    if (invalidStep !== undefined) {
      setStep(invalidStep); setStatus("error");
      setMessage(Object.values(wizardStepErrors(invalidStep, form)).join(" ") || "Revisa las fotos y sus categorías antes de enviar.");
      return;
    }
    if (!ownerAccess.location) {
      setStatus("error");
      setMessage("Marca en el mapa dónde está la vivienda. Así se publica al momento.");
      return;
    }
    if (forOwner && ownerAccess.password.length < 8) {
      setStatus("error");
      setMessage("Crea la contraseña del dueño (8 caracteres como mínimo). Puedes tocar «Crear una».");
      return;
    }
    if (photos.reduce((sum, photo) => sum + photo.file.size, 0) > maxTotalPhotoBytes) {
      setStatus("error");
      setMessage("Las fotos pesan más de 60 MB en total. Quita alguna o elige fotos más livianas.");
      return;
    }

    setStatus("sending");
    setMessage("");
    setUploadProgress(0);

    try {
      const payload = {
        details: form,
        operation: form.operation,
        propertyType: form.type === "Monoambiente" ? "Departamento" : form.type,
        publisherKind: "owner",
        ownerConfirmed: acceptedTerms,
        contactName: form.ownerName,
        whatsapp: form.phone,
        price: form.operation === "Anticrético" && form.priceOnRequest ? 0 : parseCurrencyAmount(form.price),
        currency: form.currency,
        exchangeRate: form.currency === "USD" ? parsePropertyExchangeRate(form.exchangeRate) : null,
        sourcePlatform: "owner_wizard",
        sourceText: buildSubmissionText(form, photos),
        notes: `Solicitud de publicación directa. Calidad ${quality.score}%.`,
        website: "",
        ...(prefill?.kind === "correction" && prefill.requestId ? { correctionOf: prefill.requestId } : {}),
        location: ownerAccess.location,
        ...(forOwner ? { ownerAccount: { email: ownerAccess.email.trim(), password: ownerAccess.password } } : {}),
        photoReport: photos.map((photo) => ({
          fileName: photo.file.name,
          category: photo.category,
          width: photo.analysis?.width ?? 0,
          height: photo.analysis?.height ?? 0,
          issues: [...(photo.analysis?.blockingIssues ?? []), ...(photo.analysis?.issues ?? [])],
        })),
      };
      const body = new FormData();
      body.append("payload", JSON.stringify(payload));
      photos.forEach((photo) => body.append("photos", photo.file, photo.file.name));
      if (!/^[a-zA-Z0-9_-]{32,64}$/.test(submissionKey.current)) submissionKey.current = crypto.randomUUID();

      const { status: responseStatus, data } = await sendPublication(body, submissionKey.current, (fraction) => setUploadProgress(Math.round(fraction * 100)));

      if (responseStatus === 401) setSessionExpired(true);

      if (responseStatus < 200 || responseStatus >= 300 || !data.ok || !data.requestId || data.photosStored !== photos.length) {
        const invalidField = Object.keys(data.fieldErrors ?? {})[0];
        if (invalidField) setStep(publicationFieldStep(invalidField));
        if (data.code === "INVALID_REQUEST_KEY" || data.code === "REQUEST_KEY_USED") submissionKey.current = crypto.randomUUID();
        throw new Error(data.message ?? "No se pudo guardar la solicitud.");
      }

      setReceipt({ requestId: data.requestId, photosStored: data.photosStored, propertySlug: data.status === "approved" ? data.propertySlug ?? null : null, ...(forOwner ? { ownerLogin: data.ownerLogin, ownerPassword: ownerAccess.password, ownerName: form.ownerName.trim(), ownerPhone: normalizePublicationPhone(form.phone) ?? "" } : {}) });
      setOwnerAccess({ email: "", password: "", location: null });
      setStatus("success");
      // The next publication from this page is a new envío, not a retry of this one.
      submissionKey.current = crypto.randomUUID();
      try { localStorage.removeItem(draftKey); } catch { /* Submission already succeeded. */ }
      void clearDraftPhotos(draftKey);
      setMessage(data.status === "approved"
        ? `${form.type === "Local" ? "Tu local ya aparece" : "Tu vivienda ya aparece"} en Zentro Urbano. La gente ya puede verla y escribirte por WhatsApp.`
        : `Recibimos ${form.type === "Local" ? "tu local" : "tu vivienda"}. Lo publicamos en unos minutos; verás el estado en Mi cuenta.`);
    } catch (error) {
      setStatus("error");
      setMessage(error instanceof Error && error.name === "TimeoutError" ? "El envío tardó demasiado. Conservamos tus datos y fotos. Antes de reenviar, consulta a soporte si recibimos la solicitud." : error instanceof Error ? error.message : "No se pudo enviar la solicitud.");
    } finally {
      setUploadProgress(null);
    }
  }

  if (status === "success" && forOwner && receipt) {
    return <OwnerReceipt receipt={receipt} aliado={forOwner} isLocal={form.type === "Local"} onAnother={() => { setReceipt(null); setStatus("idle"); setMessage(""); setPhotos([]); setForm({ ...initialForm, department }); setAcceptedTerms(false); setStep(0); setFurthestStep(0); }} />;
  }

  if (status === "success") {
    return (
      <div ref={receiptRef} tabIndex={-1} className="publication-receipt mx-auto max-w-2xl border border-neutral-300 bg-white p-6 sm:p-8" role="status">
        <span className="flex h-10 w-10 items-center justify-center bg-[#edf7f2] text-[#176b4d]">
          <Check className="h-5 w-5" aria-hidden="true" />
        </span>
        <h2 className="mt-5 text-2xl font-semibold tracking-tight">{receipt?.propertySlug ? "¡Ya está publicada!" : "Recibimos tu propiedad"}</h2>
        <p className="mt-2 text-sm leading-6 text-neutral-600">{message}</p>
        {receipt && <p className="mt-3 text-sm text-neutral-600">{receipt.photosStored} {receipt.photosStored === 1 ? "foto guardada" : "fotos guardadas"}. Referencia: <strong className="break-all">{receipt.requestId}</strong></p>}
        <div className="mt-6 border-t border-neutral-200 pt-5 text-sm text-neutral-600">
          <p className="font-semibold text-neutral-900">Siguiente paso</p>
          <p className="mt-1">Cada 21 días te preguntamos si sigue libre. Desde Mi cuenta puedes editarla, pausarla o marcarla como alquilada.</p>
        </div>
        <div className="mt-6 flex flex-wrap gap-3">
          {receipt?.propertySlug ? <Link href={`/propiedades/${receipt.propertySlug}`} className="zu-button zu-button-primary">Ver mi anuncio<ArrowRight size={17} /></Link> : null}
          <Link href="/cliente" className={`zu-button ${receipt?.propertySlug ? "zu-button-secondary" : "zu-button-primary"}`}>Ir a Mi cuenta{receipt?.propertySlug ? null : <ArrowRight size={17} />}</Link>
        </div>
      </div>
    );
  }

  return (
    <form ref={wizardRef} tabIndex={-1} onSubmit={(event) => event.preventDefault()} noValidate className="publish-wizard grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px] lg:items-start">
      <div className="border border-neutral-300 bg-white">
        <div className="border-b border-neutral-200 px-4 py-4 sm:px-6">
          <ol className="publish-steps" aria-label="Pasos de la publicación">
            {steps.map((label, index) => {
              const Icon = index < step || (index < steps.length - 1 && index < furthestStep && canAdvanceStep(index, form, photos)) ? Check : stepIcons[index];
              const open = canOpenStep(index);
              return (
              <li key={label}>
                <button
                  type="button"
                  onClick={() => goToStep(index)}
                  disabled={!open || status === "sending"}
                  aria-current={index === step ? "step" : undefined}
                  data-state={index === step ? "current" : open ? "open" : "locked"}
                  title={open ? undefined : "Completa los pasos anteriores"}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              </li>
            ); })}
          </ol>
        </div>

        <div className="p-4 sm:p-6">
          {prefill ? <PrefillNotice prefill={prefill} /> : null}
          {sessionExpired && <div role="alert" className="publish-draft-notice"><span>{photoStorage ? "Tu sesión venció. Tus datos y fotos quedan guardados en este dispositivo." : "Tu sesión venció. Los datos quedan guardados; tendrás que adjuntar las fotos nuevamente."}</span><Link href={`/login?next=${encodeURIComponent(forOwner ? "/cliente/publicar-dueno" : currentPublishPath(prefill))}`}>Volver a iniciar sesión</Link></div>}
          {(draftSaved || (photoStorage && photos.length > 0)) && <div className="publish-draft-notice"><span className="flex items-center gap-2"><Save size={14} />{photoStorage ? "Datos y fotos guardados en este dispositivo." : "Datos guardados en este dispositivo. Las fotos deben volver a adjuntarse al recargar."}</span><button type="button" onClick={clearDraft} disabled={processingPhotos || status === "sending"}>Borrar datos</button></div>}
          {step === 0 ? <ListingKindChooser form={form} updateField={updateField} /> : null}
          {step === 0 ? (
            <PhotoStep
              isLocal={form.type === "Local"}
              photos={photos}
              onPhotos={handlePhotos}
              onRemove={removePhoto}
              onCategoryChange={updatePhotoCategory}
              processing={processingPhotos}
              progress={photoProgress}
              onCover={(id) => setPhotos(current => [...current.filter(photo => photo.id === id), ...current.filter(photo => photo.id !== id)])}
              showErrors={triedStep === 0}
            />
          ) : null}


          {step === 1 ? <InformationStep form={form} updateField={updateField} errors={shownErrors} /> : null}
          {step === 2 ? <PriceStep form={form} updateField={updateField} errors={shownErrors} /> : null}
          {step === 3 ? (
            <ConfirmationStep
              form={form}
              photos={photos}
              onEdit={goToStep}
              acceptedTerms={acceptedTerms}
              onAcceptedTermsChange={setAcceptedTerms}
              place={{ access: ownerAccess, onChange: setOwnerAccess, showError: status === "error" && !ownerAccess.location }}
              forOwner={Boolean(forOwner)}
            />
          ) : null}

          {message && status === "error" ? (
            <p role="alert" className="mt-5 border border-red-200 bg-red-50 p-3 text-sm font-medium text-red-700">
              {message}
            </p>
          ) : null}

          {uploadProgress !== null ? (
            <div className="publish-upload-progress mt-5" role="status">
              <span>{uploadProgress >= 100 ? "Fotos enviadas. Guardando tu solicitud…" : `Enviando fotos: ${uploadProgress}%`}</span>
              <div role="progressbar" aria-label="Envío de fotos" aria-valuenow={uploadProgress} aria-valuemin={0} aria-valuemax={100}><div style={{ width: `${uploadProgress}%` }} /></div>
            </div>
          ) : null}

          {step < steps.length - 1 && !canContinue && triedStep === step && (step === 0 || Object.keys(visibleErrors).length > 0) ? (
            <div className="publish-missing" role="alert">
              <p className="font-semibold">Te falta completar:</p>
              {Object.keys(visibleErrors).length ? (
                <ul>{Object.entries(visibleErrors).map(([field, error]) => <li key={field}>{error}</li>)}</ul>
              ) : <p>{photoStepMissing(photos)}</p>}
            </div>
          ) : null}

          <div className="publish-nav">
            <button
              key="back"
              type="button"
              onClick={() => goToStep(step - 1)}
              disabled={step === 0 || status === "sending"}
              className="inline-flex h-11 cursor-pointer items-center gap-2 px-2 text-sm font-semibold text-neutral-700 disabled:cursor-default disabled:opacity-0"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              Volver
            </button>

            {step < steps.length - 1 && furthestStep === steps.length - 1 && step < steps.length - 2 ? (
              <button
                key="review"
                type="button"
                onClick={() => goToStep(steps.length - 1)}
                disabled={!canOpenStep(steps.length - 1)}
                className="publish-nav-review"
              >
                Ir a la revisión
              </button>
            ) : null}

            {step < steps.length - 1 ? (
              <button
                key="next"
                type="button"
                onClick={continueStep}
                disabled={status === "sending" || processingPhotos}
                className={`inline-flex h-11 cursor-pointer items-center gap-2 px-5 text-sm font-semibold text-white disabled:cursor-wait disabled:bg-neutral-300 ${canContinue ? "bg-[#176b4d] hover:bg-[#10533b]" : "bg-neutral-950 hover:bg-neutral-800"}`}
              >
                Continuar
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            ) : (
              <button
                key="send"
                type="button"
                onClick={() => void sendRequest()}
                disabled={!acceptedTerms || status === "sending"}
                className="inline-flex h-11 cursor-pointer items-center gap-2 bg-[#176b4d] px-5 text-sm font-semibold text-white hover:bg-[#10533b] disabled:cursor-not-allowed disabled:bg-neutral-300"
              >
                {status === "sending" ? "Publicando..." : "Publicar ahora"}
                {status === "sending" ? <LoaderCircle className="zu-spin h-4 w-4" aria-hidden="true" /> : <Check className="h-4 w-4" aria-hidden="true" />}
              </button>
            )}
          </div>
        </div>
      </div>

      <QualityPanel quality={quality} />
    </form>
  );
}

// What still blocks the photos step, counted so the owner knows exactly what to do.
function photoStepMissing(photos: UploadPhoto[]) {
  if (photos.length < minUploadPhotos) return `Agrega ${minUploadPhotos - photos.length} ${minUploadPhotos - photos.length === 1 ? "foto más" : "fotos más"} (mínimo ${minUploadPhotos}).`;
  if (photos.some((photo) => photo.analyzing)) return "Espera un momento: estamos revisando las fotos.";
  const unclassified = photos.filter((photo) => !photo.category).length;
  if (unclassified) return `Elige qué muestra cada foto (sala, cocina, baño…). ${unclassified === 1 ? "Falta 1 foto" : `Faltan ${unclassified} fotos`}, están marcadas en rojo.`;
  return "Cambia las fotos marcadas en rojo por otras más claras.";
}

function currentPublishPath(prefill?: PublishPrefill) {
  if (prefill?.kind === "correction" && prefill.requestId) return `/publicar?corregir=${prefill.requestId}`;
  if (prefill?.kind === "similar") return `/publicar?parecida=${prefill.id.replace(/^parecida-/, "")}`;
  return "/publicar";
}

function PrefillNotice({ prefill }: { prefill: PublishPrefill }) {
  if (prefill.kind === "correction") {
    return (
      <div className="publish-prefill-notice" role="note">
        <p className="font-semibold">Estás corrigiendo «{prefill.sourceTitle}».</p>
        {prefill.reason ? <p><span className="font-semibold">Lo que te pedimos:</span> {prefill.reason}</p> : null}
        <p>Tus datos y fotos ya están cargados. Cambia lo necesario y vuelve a enviarlo.</p>
      </div>
    );
  }
  return (
    <div className="publish-prefill-notice" role="note">
      <p className="font-semibold">Otra unidad parecida a «{prefill.sourceTitle}».</p>
      <p>Copiamos la zona, la dirección, las expensas, la garantía, las comodidades y las mascotas. Agrega el título, el precio y las fotos de esta unidad, y revisa lo copiado.</p>
    </div>
  );
}

function ListingKindChooser({
  form,
  updateField,
}: {
  form: PropertyForm;
  updateField: <TKey extends keyof PropertyForm>(key: TKey, value: PropertyForm[TKey]) => void;
}) {
  const isLocal = form.type === "Local";
  const isAnticretico = form.operation === "Anticrético";
  return (
    <>
    <fieldset className="publish-kind publish-block tone-green">
      <legend>¿Qué vas a publicar?</legend>
      <div className="publish-kind-options">
        <button type="button" aria-pressed={!isLocal} onClick={() => { if (isLocal) { updateField("type", "Departamento"); updateField("typeConfirmed", false); } }}>
          <Home size={20} aria-hidden="true" /><span><strong>Vivienda</strong><small>Casa, departamento o monoambiente</small></span>
        </button>
        <button type="button" aria-pressed={isLocal} onClick={() => { updateField("type", "Local"); updateField("operation", "Alquiler"); }}>
          <Store size={20} aria-hidden="true" /><span><strong>Local o tienda <em>Nuevo</em></strong><small>Tienda, oficina, galpón, depósito y más</small></span>
        </button>
      </div>
    </fieldset>
    {isLocal ? null : <fieldset className="publish-kind publish-block tone-blue">
      <legend>¿Cómo la ofreces?</legend>
      <div className="publish-kind-options">
        <button type="button" aria-pressed={!isAnticretico} onClick={() => updateField("operation", "Alquiler")}>
          <KeyRound size={20} aria-hidden="true" /><span><strong>Alquiler</strong><small>El inquilino paga cada mes</small></span>
        </button>
        <button type="button" aria-pressed={isAnticretico} onClick={() => updateField("operation", "Anticrético")}>
          <Landmark size={20} aria-hidden="true" /><span><strong>Anticrético <em>Nuevo</em></strong><small>Recibes un monto que devuelves al terminar el plazo</small></span>
        </button>
      </div>
    </fieldset>}
    </>
  );
}

function PhotoStep({
  photos,
  onPhotos,
  onRemove,
  onCategoryChange,
  processing,
  progress,
  onCover,
  isLocal = false,
  showErrors = false,
}: {
  isLocal?: boolean;
  showErrors?: boolean;
  photos: UploadPhoto[];
  onPhotos: (event: ChangeEvent<HTMLInputElement>) => void;
  onRemove: (index: number) => void;
  onCategoryChange: (id: string, category: PhotoCategory) => void;
  processing: boolean;
  progress: { done: number; total: number; label: string } | null;
  onCover: (id: string) => void;
}) {
  const analyzingCount = photos.filter((photo) => photo.analyzing).length;
  const warningCount = photos.filter(
    (photo) =>
      photo.analysis &&
      (photo.analysis.blockingIssues.length > 0 || photo.analysis.issues.length > 0),
  ).length;

  return (
    <section className="publish-block tone-amber">
      <StepHeading
        title="Agrega fotos claras"
        copy={isLocal ? "Muestra la fachada o vitrina, el interior, el baño y el depósito. Elige una foto de portada." : "Muestra los ambientes principales. Elige una foto de portada y clasifica cada ambiente."}
      />

      <label data-invalid={showErrors && photos.length < minUploadPhotos ? "true" : undefined} className="publish-dropzone mt-6 flex min-h-40 cursor-pointer flex-col items-center justify-center border border-dashed border-neutral-400 bg-white p-5 text-center hover:border-[#176b4d]">
        <ImagePlus className="h-6 w-6 text-[#176b4d]" aria-hidden="true" />
        <span className="mt-3 text-sm font-semibold text-neutral-900">Seleccionar fotos</span>
        <span className="mt-1 text-xs text-neutral-500">Mínimo {minUploadPhotos} y máximo {maxUploadPhotos} fotos. JPG, PNG o WebP. Las achicamos a {uploadMaxSide} px antes de enviarlas para que suban rápido.</span>
        <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={processing || photos.length >= maxUploadPhotos} onChange={onPhotos} className="sr-only" />
      </label>

      {progress ? (
        <div className="publish-upload-progress mt-3" role="status">
          <span>{progress.label}: {progress.done} de {progress.total}</span>
          <div role="progressbar" aria-label={progress.label} aria-valuenow={progress.done} aria-valuemin={0} aria-valuemax={progress.total}><div style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} /></div>
        </div>
      ) : null}

      <p role="status" className="mt-3 text-sm text-neutral-600">
        {photos.length < minUploadPhotos
          ? `Falta${minUploadPhotos - photos.length === 1 ? "" : "n"} ${minUploadPhotos - photos.length} foto${minUploadPhotos - photos.length === 1 ? "" : "s"} para completar el mínimo obligatorio.`
          : `${photos.length} de ${maxUploadPhotos} fotos. Mínimo obligatorio completo.`}
      </p>

      {photos.length > 0 ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {photos.map((photo, index) => (
            <div key={photo.id} className="border border-neutral-200 bg-white p-2">
              <div className="relative aspect-[4/3] overflow-hidden bg-neutral-100">
                {photo.analyzing ? <div className="zu-skeleton absolute inset-0" /> : <NextImage src={photo.url} alt={`Foto ${index + 1}`} fill unoptimized className="object-cover" />}
                <button
                  type="button"
                  onClick={() => onRemove(index)}
                  className="absolute right-2 top-2 inline-flex h-8 w-8 cursor-pointer items-center justify-center bg-white text-neutral-950"
                  aria-label={`Eliminar foto ${index + 1}`}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
                {index === 0 ? (
                  <span className="absolute bottom-2 left-2 bg-white px-2 py-1 text-[11px] font-semibold">Portada</span>
                ) : <button type="button" className="photo-cover-button" onClick={() => onCover(photo.id)}>Usar como portada</button>}
              </div>
              <select
                data-invalid={showErrors && !photo.category ? "true" : undefined}
                value={photo.category}
                onChange={(event) => onCategoryChange(photo.id, event.target.value as PhotoCategory)}
                className="mt-2 h-10 w-full cursor-pointer border border-neutral-300 bg-white px-2 text-xs font-semibold text-neutral-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus:border-[#176b4d]"
                aria-label={`Ambiente de la foto ${index + 1}`}
              >
                <option value="">¿Qué ambiente muestra?</option>
                {photoCategories.filter((category) => !isLocal || !localHiddenCategories.has(category.value)).map((category) => (
                  <option key={category.value} value={category.value}>{(isLocal && localCategoryLabels[category.value]) || category.label}</option>
                ))}
              </select>
              <PhotoAnalysisStatus photo={photo} />
            </div>
          ))}
        </div>
      ) : null}

      {photos.length > 0 ? (
        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border border-neutral-200 bg-neutral-50 p-3 text-xs font-semibold text-neutral-700">
          <span>{photos.length}/{maxUploadPhotos} fotos</span>
          <span>{photos.filter((photo) => photo.category).length} clasificadas</span>
          {analyzingCount > 0 ? <span>{analyzingCount} analizando</span> : null}
          {warningCount > 0 ? <span className="text-amber-700">{warningCount} con observaciones</span> : null}
          <span>{formatMegabytes(photos.reduce((sum, photo) => sum + (photo.analyzing ? 0 : photo.file.size), 0))} para enviar</span>
        </div>
      ) : null}
    </section>
  );
}

// A local has no bedrooms or patio: the same categories, named the way a business owner would.
const localHiddenCategories = new Set<string>(["bedroom", "patio"]);
const localCategoryLabels: Partial<Record<string, string>> = { exterior: "Fachada / vitrina", living: "Interior del local", kitchen: "Cocina / kitchenette", garage: "Parqueo para clientes", amenity: "Depósito", other: "Otro espacio" };

function formatMegabytes(bytes: number) {
  return `${(bytes / 1024 / 1024).toLocaleString("es-BO", { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;
}

function PhotoAnalysisStatus({ photo }: { photo: UploadPhoto }) {
  if (photo.analyzing || !photo.analysis) {
    return (
      <p className="mt-2 flex items-center gap-2 text-xs font-medium text-neutral-500">
        <LoaderCircle className="h-3.5 w-3.5 zu-spin" aria-hidden="true" />
        Revisando y achicando la foto...
      </p>
    );
  }

  const issues = [...photo.analysis.blockingIssues, ...photo.analysis.issues];

  if (issues.length === 0) {
    return (
      <p className="mt-2 flex items-center gap-2 text-xs font-semibold text-[#176b4d]">
        <Check className="h-3.5 w-3.5" aria-hidden="true" />
        Foto apta · {photo.analysis.width} × {photo.analysis.height}px
      </p>
    );
  }

  return (
    <div className="mt-2 text-xs text-amber-800">
      <p className="flex items-center gap-2 font-semibold">
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
        Revisar foto
      </p>
      <p className="mt-1 leading-5">{issues[0]}</p>
    </div>
  );
}

const homeTypes: Array<{ value: "Casa" | "Departamento" | "Monoambiente"; label: string; hint: string; icon: typeof Home }> = [
  { value: "Casa", label: "Casa", hint: "Con su propia entrada", icon: Home },
  { value: "Departamento", label: "Departamento", hint: "En un edificio o condominio", icon: Building2 },
  { value: "Monoambiente", label: "Monoambiente", hint: "Un solo ambiente", icon: DoorOpen },
];

// Phrases an owner can add with one tap, so the description is not a blank box.
const descriptionPhrases = ["Agua y luz al día", "Zona tranquila", "Cerca de mercado y transporte", "Recién pintada", "Tiene garaje", "Tiene patio", "Cocina amplia", "Lista para entrar a vivir"];

function InformationStep({
  form,
  updateField,
  errors,
}: {
  form: PropertyForm;
  updateField: <TKey extends keyof PropertyForm>(key: TKey, value: PropertyForm[TKey]) => void;
  errors: PublicationFieldErrors;
}) {
  if (form.type === "Local") return <LocalInformationStep form={form} updateField={updateField} />;
  const titleSuggestion = suggestTitle(form);
  const addPhrase = (phrase: string) => {
    const current = form.description.trim();
    if (current.toLocaleLowerCase("es").includes(phrase.toLocaleLowerCase("es"))) return;
    updateField("description", current ? `${current.replace(/[.\s]*$/, "")}. ${phrase}.` : `${phrase}.`);
  };
  return (
    <section>
      <StepHeading title="Describe la vivienda" copy="Cada color es una pregunta. Responde de arriba hacia abajo." />

      <QuestionBlock tone="green" icon={<Home className="h-5 w-5" />} title="¿Qué tipo de vivienda es?" error={errors.type}>
        <div className="publish-type-options" role="radiogroup" aria-label="Tipo de vivienda">
          {homeTypes.map(({ value, label, hint, icon: Icon }) => {
            const selected = form.typeConfirmed && form.type === value;
            return (
              <button key={value} type="button" role="radio" aria-checked={selected} onClick={() => {
                updateField("type", value);
                updateField("typeConfirmed", true);
                if (value === "Monoambiente") updateField("bedrooms", "1");
              }}>
                <Icon size={22} aria-hidden="true" />
                <strong>{label}</strong>
                <small>{hint}</small>
                {selected ? <Check className="publish-type-check" size={16} aria-hidden="true" /> : null}
              </button>
            );
          })}
        </div>
      </QuestionBlock>

      <QuestionBlock tone="blue" icon={<MapPin className="h-5 w-5" />} title="¿Dónde está?">
        <div className="grid gap-4 sm:grid-cols-2">
          <DepartmentField form={form} updateField={updateField} />
          <ZoneField form={form} updateField={updateField} error={errors.zone} />
          <Field label="Calle o referencia" className="sm:col-span-2" error={errors.address}>
            <input value={form.address} onChange={(event) => updateField("address", event.target.value)} placeholder="Ej. Calle Los Pinos, a media cuadra del 3er anillo" className={inputClassName} />
          </Field>
        </div>
      </QuestionBlock>

      <QuestionBlock tone="violet" icon={<BedDouble className="h-5 w-5" />} title="¿Cómo es por dentro?">
        <div className="grid grid-cols-2 gap-4">
          <Field label="Dormitorios" error={errors.bedrooms}>
            <input value={form.bedrooms} onChange={(event) => updateField("bedrooms", event.target.value)} type="number" min="0" inputMode="numeric" placeholder="Ej. 2" className={inputClassName} />
          </Field>
          <Field label="Baños (opcional)" icon={<Bath className="h-4 w-4" />} error={errors.bathrooms}>
            <input value={form.bathrooms} onChange={(event) => updateField("bathrooms", event.target.value)} type="number" min="0" inputMode="numeric" placeholder="Ej. 1" className={inputClassName} />
          </Field>
          <Field label="Parqueos" error={errors.garage}>
            <input value={form.garage} onChange={(event) => updateField("garage", event.target.value)} type="number" min="0" inputMode="numeric" className={inputClassName} />
          </Field>
          <Field label="Metros² (opcional)" icon={<Ruler className="h-4 w-4" />} error={errors.area}>
            <input value={form.area} onChange={(event) => updateField("area", event.target.value)} type="number" min="0" inputMode="numeric" className={inputClassName} />
          </Field>
        </div>
      </QuestionBlock>

      <QuestionBlock tone="amber" icon={<PawPrint className="h-5 w-5" />} title="¿Qué tiene y qué acepta?">
        <fieldset className="grid gap-2">
          <legend className="text-sm font-semibold text-neutral-800">¿Acepta mascotas?</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {petsOptions.map(([value, label]) => (
              <label key={value} className="inline-flex min-h-9 cursor-pointer items-center gap-2 text-sm font-medium text-neutral-700">
                <input type="radio" name="petsPolicy" value={value} checked={form.petsPolicy === value} onChange={() => { updateField("petsPolicy", value); updateField("pets", value === "allowed"); }} className="h-4 w-4 accent-[#176b4d]" />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        <p className="mt-4 text-sm font-semibold text-neutral-800">Marca lo que tiene</p>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-3">
          <SimpleCheckbox checked={form.furnished} onChange={(value) => updateField("furnished", value)} label="Amoblado" />
          <SimpleCheckbox checked={form.security} onChange={(value) => updateField("security", value)} label="Seguridad" />
          <SimpleCheckbox checked={form.pool} onChange={(value) => updateField("pool", value)} label="Piscina" />
          <SimpleCheckbox checked={form.patio} onChange={(value) => updateField("patio", value)} label="Patio o balcón" />
          <SimpleCheckbox checked={form.grill} onChange={(value) => updateField("grill", value)} label="Churrasquera" />
          <SimpleCheckbox checked={form.elevator} onChange={(value) => updateField("elevator", value)} label="Ascensor" />
        </div>
      </QuestionBlock>

      <QuestionBlock tone="rose" icon={<MessageSquareText className="h-5 w-5" />} title="Cuéntala con tus palabras">
        <div className="grid gap-4">
          <Field label="Título del anuncio" error={errors.title}>
            <input value={form.title} onChange={(event) => updateField("title", event.target.value)} placeholder={titleSuggestion || `Ej. Casa de 2 dormitorios en ${(findDepartment(form.department) ?? defaultDepartment).zoneExample}`} className={inputClassName} />
          </Field>
          {titleSuggestion && form.title.trim() !== titleSuggestion ? (
            <button type="button" className="publish-suggestion" onClick={() => updateField("title", titleSuggestion)}>
              <Plus size={15} aria-hidden="true" />Usar «{titleSuggestion}»
            </button>
          ) : null}
          <Field label="Descripción" error={errors.description}>
            <textarea value={form.description} onChange={(event) => updateField("description", event.target.value)} rows={4} placeholder="Ej. Casa amplia con patio. Agua y luz al día. Cerca del mercado." className={`${inputClassName} h-auto resize-y py-3`} />
          </Field>
          <div>
            <p className="text-xs font-semibold text-neutral-600">Toca para agregar:</p>
            <div className="publish-phrases">
              {descriptionPhrases.map((phrase) => (
                <button key={phrase} type="button" onClick={() => addPhrase(phrase)} aria-pressed={form.description.toLocaleLowerCase("es").includes(phrase.toLocaleLowerCase("es"))}>
                  <Plus size={13} aria-hidden="true" />{phrase}
                </button>
              ))}
            </div>
          </div>
        </div>
      </QuestionBlock>
    </section>
  );
}

// One question of the form, with its own color so each question reads apart from the next one.
type Tone = "green" | "blue" | "violet" | "amber" | "rose" | "orange";
function QuestionBlock({ tone, icon, title, hint, error, children }: { tone: Tone; icon: ReactNode; title: string; hint?: string; error?: string; children: ReactNode }) {
  return (
    <div className={`publish-block publish-question tone-${tone}`} data-invalid={error ? "true" : undefined}>
      <div className="publish-question-heading">
        <span className="publish-question-icon" aria-hidden="true">{icon}</span>
        <div>
          <h3>{title}</h3>
          {hint ? <p>{hint}</p> : null}
        </div>
      </div>
      {children}
      {error ? <p className="publish-field-error" role="alert">{error}</p> : null}
    </div>
  );
}

// Where the home is. Santa Cruz has a list of barrios to suggest; elsewhere the owner types the zone.
function DepartmentField({ form, updateField }: { form: PropertyForm; updateField: <TKey extends keyof PropertyForm>(key: TKey, value: PropertyForm[TKey]) => void }) {
  return (
    <Field label="¿En qué departamento está?">
      <select value={form.department} onChange={(event) => updateField("department", event.target.value)} className={inputClassName}>
        {bolivia.departments.map((item) => <option key={item.slug} value={item.slug}>{departmentLabel(item.slug)}</option>)}
      </select>
    </Field>
  );
}

function ZoneField({ form, updateField, example, error }: { form: PropertyForm; updateField: <TKey extends keyof PropertyForm>(key: TKey, value: PropertyForm[TKey]) => void; example?: string; error?: string }) {
  const department = findDepartment(form.department) ?? defaultDepartment;
  const inSantaCruz = department.slug === defaultDepartment.slug;
  return (
    <Field label="Zona o barrio" icon={<MapPin className="h-4 w-4" />} error={error}>
      <input value={form.zone} onChange={(event) => updateField("zone", event.target.value)} placeholder={`Ej. ${inSantaCruz && example ? example : department.zoneExample}`} list={inSantaCruz ? "publish-zone-suggestions" : undefined} autoComplete="off" className={inputClassName} />
      {inSantaCruz ? <ZoneSuggestions id="publish-zone-suggestions" /> : null}
    </Field>
  );
}

function LocalInformationStep({
  form,
  updateField,
}: {
  form: PropertyForm;
  updateField: <TKey extends keyof PropertyForm>(key: TKey, value: PropertyForm[TKey]) => void;
}) {
  return (
    <section>
      <StepHeading title="Describe el local" copy="Lo que un comerciante pregunta primero: metros, frente a la calle y qué negocio se permite." />
      <div className="mt-6 grid gap-4 sm:grid-cols-2">
        <Field label="¿Qué tipo de local es?" className="sm:col-span-2" icon={<Store className="h-4 w-4" />}>
          <select value={form.businessKind} onChange={(event) => updateField("businessKind", event.target.value)} className={inputClassName}>
            <option value="">Elige una opción</option>
            {businessKindChoices.map((kind) => <option key={kind}>{kind}</option>)}
          </select>
        </Field>
        <Field label="Título" className="sm:col-span-2">
          <input value={form.title} onChange={(event) => updateField("title", event.target.value)} placeholder={form.department === defaultDepartment.slug ? "Ej. Local a calle con vitrina en Av. Banzer" : "Ej. Local a calle con vitrina en avenida principal"} className={inputClassName} />
        </Field>
        <DepartmentField form={form} updateField={updateField} />
        <ZoneField form={form} updateField={updateField} example="Equipetrol" />
        <Field label="Dirección aproximada" className="sm:col-span-2">
          <input value={form.address} onChange={(event) => updateField("address", event.target.value)} placeholder="Avenida, calle o galería" className={inputClassName} />
        </Field>
        <Field label="Superficie (m²)" icon={<Ruler className="h-4 w-4" />}>
          <input value={form.area} onChange={(event) => updateField("area", event.target.value)} type="number" min="0" inputMode="numeric" placeholder="Ej. 85" className={inputClassName} />
        </Field>
        <Field label="Frente a la calle (m, opcional)">
          <input value={form.frontage} onChange={(event) => updateField("frontage", event.target.value)} type="number" min="0" inputMode="decimal" placeholder="Ej. 7" className={inputClassName} />
        </Field>
        <Field label="Baños (opcional)" icon={<Bath className="h-4 w-4" />}>
          <input value={form.bathrooms} onChange={(event) => updateField("bathrooms", event.target.value)} type="number" min="0" inputMode="numeric" placeholder="Consultar" className={inputClassName} />
        </Field>
        <Field label="Parqueo para clientes">
          <input value={form.garage} onChange={(event) => updateField("garage", event.target.value)} type="number" min="0" inputMode="numeric" className={inputClassName} />
        </Field>
        <Field label="Rubro permitido (opcional)" className="sm:col-span-2">
          <input value={form.businessUse} onChange={(event) => updateField("businessUse", event.target.value)} placeholder="Ej. comida, ropa, oficina. Vacío si se permite cualquier rubro" className={inputClassName} />
        </Field>
        <fieldset className="grid gap-2 sm:col-span-2">
          <legend className="text-sm font-semibold text-neutral-800">¿Qué tiene el local?</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-3 border-y border-neutral-200 py-4">
            {businessFeatureChoices.map((feature) => (
              <SimpleCheckbox
                key={feature}
                checked={form.businessFeatures.includes(feature)}
                onChange={(value) => updateField("businessFeatures", value ? [...form.businessFeatures.filter((item) => item !== feature), feature] : form.businessFeatures.filter((item) => item !== feature))}
                label={feature}
              />
            ))}
          </div>
        </fieldset>
        <Field label="Descripción" className="sm:col-span-2">
          <textarea value={form.description} onChange={(event) => updateField("description", event.target.value)} rows={5} placeholder="Estado del local, para qué negocio sirve, horarios de carga, si se permite letrero y lo que el inquilino debe saber." className={`${inputClassName} h-auto resize-y py-3`} />
        </Field>
      </div>
    </section>
  );
}

function PriceStep({
  form,
  updateField,
  errors,
}: {
  form: PropertyForm;
  updateField: <TKey extends keyof PropertyForm>(key: TKey, value: PropertyForm[TKey]) => void;
  errors: PublicationFieldErrors;
}) {
  const isAnticretico = form.operation === "Anticrético";
  const hidePrice = isAnticretico && form.priceOnRequest;
  const termChoice = anticreticoTermChoices.map(String).includes(form.anticreticoMonths) ? form.anticreticoMonths : form.anticreticoMonths ? "otro" : "";
  const [customTerm, setCustomTerm] = useState(termChoice === "otro");
  return (
    <section>
      <StepHeading title={isAnticretico ? "Define el anticrético" : "Define el costo real"} copy={isAnticretico ? "El interesado verá el monto que entrega, el plazo y lo que paga cada mes." : "El inquilino verá el alquiler mensual y cuánto necesita para ingresar."} />
      <QuestionBlock tone="green" icon={<CircleDollarSign className="h-5 w-5" />} title={isAnticretico ? "¿Cuánto pides de anticrético?" : "¿Cuánto cobras?"}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={isAnticretico ? "Monto del anticrético" : "Alquiler por mes"} error={errors.price}>
          <input value={hidePrice ? "" : form.price} onChange={(event) => updateField("price", event.target.value)} disabled={hidePrice} type="text" inputMode="decimal" placeholder={hidePrice ? "Monto a consultar" : isAnticretico ? "Ej. 140.000" : "Ej. 3.400"} aria-describedby="publication-price-help" aria-invalid={Boolean(errors.price)} className={inputClassName} />
          <span id="publication-price-help" className="text-xs text-neutral-600">{hidePrice ? "El anuncio dirá \"Monto a consultar\"." : isAnticretico ? "Puedes escribir 140000 o 140.000." : "Puedes escribir 3400 o 3.400. Para centavos: 3.400,50."}</span>
          {isAnticretico ? <label className="mt-1 flex items-center gap-2 text-sm text-neutral-800">
            <input type="checkbox" checked={form.priceOnRequest} onChange={(event) => updateField("priceOnRequest", event.target.checked)} className="h-4 w-4 accent-[#176b4d]" />
            Prefiero no mostrar el monto; lo digo cuando me contacten
          </label> : null}
        </Field>
        <Field label="Moneda">
          <select value={form.currency} onChange={(event) => updateField("currency", event.target.value as PropertyForm["currency"])} className={inputClassName}>
            <option value="BOB">Bolivianos (Bs)</option>
            <option value="USD">Dólares ($us)</option>
          </select>
        </Field>
        {isAnticretico ? <Field label="Plazo" error={customTerm ? undefined : errors.anticreticoMonths}>
          <select value={customTerm ? "otro" : termChoice} onChange={(event) => { const value = event.target.value; setCustomTerm(value === "otro"); updateField("anticreticoMonths", value === "otro" ? "" : value); }} required aria-invalid={Boolean(errors.anticreticoMonths)} className={inputClassName}>
            <option value="">Seleccionar</option>
            {anticreticoTermChoices.map((months) => <option key={months} value={String(months)}>{anticreticoTermLabel(months)}</option>)}
            <option value="otro">Otro plazo</option>
          </select>
        </Field> : null}
        {isAnticretico && customTerm ? <Field label="Plazo en meses" error={errors.anticreticoMonths}>
          <input value={form.anticreticoMonths} onChange={(event) => updateField("anticreticoMonths", event.target.value)} type="number" min="6" max="120" step="1" inputMode="numeric" placeholder="Ej. 18" required aria-invalid={Boolean(errors.anticreticoMonths)} className={inputClassName} />
        </Field> : null}
        <Field label="Expensas" error={form.expensesMode === "separate" ? undefined : errors.commonExpenses}>
          <select value={form.expensesMode} onChange={(event) => updateField("expensesMode", event.target.value as PropertyForm["expensesMode"])} required aria-invalid={Boolean(errors.commonExpenses)} className={inputClassName}>
            <option value="">Seleccionar</option>
            <option value="included">{isAnticretico ? "Las paga el propietario" : "Incluidas en el alquiler"}</option>
            <option value="none">No se cobran</option>
            <option value="separate">Se pagan aparte</option>
          </select>
        </Field>
        {form.expensesMode === "separate" && <Field label="Expensas por mes" error={errors.commonExpenses}>
          <input value={form.commonExpenses} onChange={(event) => updateField("commonExpenses", event.target.value)} type="text" inputMode="decimal" required aria-invalid={Boolean(errors.commonExpenses)} aria-describedby="publication-expenses-help" placeholder="Ej. 300" className={inputClassName} />
          <span id="publication-expenses-help" className="text-xs text-neutral-600">{isAnticretico ? "En la misma moneda del monto." : "En la misma moneda del alquiler."}</span>
        </Field>}
        {form.currency === "USD" && <Field label="Tipo de cambio (Bs por USD)" error={errors.exchangeRate}>
          <input value={form.exchangeRate} onChange={event => updateField("exchangeRate", event.target.value)} type="number" min="0.0001" max={maxPropertyExchangeRate} step="0.0001" inputMode="decimal" required className={inputClassName} />
          <span className="exchange-rate-note">1 USD = {form.exchangeRate || "..."} Bs para este {isAnticretico ? "anticrético" : "alquiler"}.</span>
        </Field>}
        {isAnticretico ? null : <><Field label="Garantía" error={errors.guarantee}>
          <select value={form.guarantee} onChange={(event) => updateField("guarantee", event.target.value)} className={inputClassName}>
            <option value="">Seleccionar</option>
            <option value="Sin garantía">Sin garantía</option>
            <option value="1 mes de alquiler">1 mes de alquiler</option>
            <option value="2 meses de alquiler">2 meses de alquiler</option>
            <option value="Otro monto">Otro monto</option>
          </select>
        </Field>
        {form.guarantee === "Otro monto" && <Field label="Monto de la garantía" error={errors.guaranteeAmount}><input type="text" inputMode="decimal" value={form.guaranteeAmount} onChange={event => updateField("guaranteeAmount", event.target.value)} className={inputClassName} /></Field>}
        </>}
      </div>
      </QuestionBlock>
      {isAnticretico ? null : <QuestionBlock tone="blue" icon={<ListChecks className="h-5 w-5" />} title="Antes de visitar (opcional)">
        <BeforeVisitFields value={form} onChange={(field, next) => updateField(field, next as PropertyForm[typeof field])} idPrefix="publication" inputClassName={inputClassName} />
      </QuestionBlock>}
      <QuestionBlock tone="orange" icon={<Phone className="h-5 w-5" />} title="¿Cómo te contactan?">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre del propietario" icon={<ShieldCheck className="h-4 w-4" />} error={errors.contactName}>
          <input value={form.ownerName} onChange={(event) => updateField("ownerName", event.target.value)} autoComplete="name" placeholder="Nombre completo" className={inputClassName} />
        </Field>
        <Field label="WhatsApp" error={errors.whatsapp}>
          <input value={form.phone} onChange={(event) => updateField("phone", event.target.value)} type="tel" inputMode="tel" autoComplete="tel" placeholder="Ej. 78504969" required aria-invalid={Boolean(errors.whatsapp)} aria-describedby="publication-phone-help" className={inputClassName} />
          <span id="publication-phone-help" className="text-xs text-neutral-600">8 dígitos que empiecen por 6 o 7. Puedes agregar +591.</span>
        </Field>
      </div>
      </QuestionBlock>
      <CostSummary form={form} />
    </section>
  );
}

function ConfirmationStep({
  form,
  photos,
  onEdit,
  acceptedTerms,
  onAcceptedTermsChange,
  place,
  forOwner,
}: {
  form: PropertyForm;
  photos: UploadPhoto[];
  onEdit: (step: number) => void;
  acceptedTerms: boolean;
  onAcceptedTermsChange: (value: boolean) => void;
  place: { access: OwnerAccess; onChange: (value: OwnerAccess) => void; showError: boolean };
  forOwner: boolean;
}) {
  const symbol = form.currency === "BOB" ? "Bs" : "$us";
  const beforeVisit = beforeVisitRows(parseBeforeVisitInput(form).values) ?? [];
  const extras = ([["furnished", "Amoblado"], ["security", "Seguridad"], ["pool", "Piscina"], ["patio", "Patio o balcón"], ["grill", "Churrasquera"], ["elevator", "Ascensor"]] as const)
    .filter(([key]) => form[key]).map(([, label]) => label);
  return (
    <section>
      <StepHeading title="Revisa antes de publicar" copy="Así se verá tu anuncio. Se publica al momento, sin esperar aprobación, siempre que los textos no tengan palabras vulgares. Por ahora no verificamos identidad." />

      <ReviewSection title={`Fotos (${photos.length})`} onEdit={() => onEdit(0)}>
        <ul className="review-photos">
          {photos.map((photo, index) => (
            <li key={photo.id}>
              <div className="review-photo-frame">
                <NextImage src={photo.url} alt={`Foto ${index + 1}: ${photoCategoryLabel(photo.category)}`} fill unoptimized sizes="160px" className="object-cover" />
                {index === 0 ? <span>Portada</span> : null}
              </div>
              <p>{photoCategoryLabel(photo.category)}</p>
            </li>
          ))}
        </ul>
      </ReviewSection>

      {form.type === "Local" ? <ReviewSection title="El local" onEdit={() => onEdit(1)}>
        <dl className="review-summary">
          <SummaryRow label="Título" value={form.title || "Sin título"} />
          <SummaryRow label="Tipo" value={form.businessKind || "Sin elegir"} />
          <SummaryRow label="Ubicación" value={[form.zone, form.address].filter(Boolean).join(" · ") || "Sin ubicación"} />
          <SummaryRow label="Departamento" value={departmentLabel(form.department)} />
          <SummaryRow label="Superficie" value={[form.area ? `${form.area} m²` : "Sin indicar", form.frontage ? `frente ${form.frontage} m` : ""].filter(Boolean).join(" · ")} />
          <SummaryRow label="Baños y parqueo" value={[form.bathrooms ? countLabel(Number(form.bathrooms), "baño", "baños") : "", countLabel(Number(form.garage) || 0, "parqueo para clientes", "parqueos para clientes")].filter(Boolean).join(" · ")} />
          <SummaryRow label="Rubro permitido" value={form.businessUse.trim() || "Cualquier rubro"} />
          <SummaryRow label="Tiene" value={form.businessFeatures.join(", ") || "Nada marcado"} />
          {form.description.trim() ? <SummaryRow label="Descripción" value={form.description.trim()} /> : null}
        </dl>
      </ReviewSection> : <ReviewSection title="La vivienda" onEdit={() => onEdit(1)}>
        <dl className="review-summary">
          <SummaryRow label="Título" value={form.title || "Sin título"} />
          <SummaryRow label="Tipo" value={form.typeConfirmed ? form.type : "Sin elegir"} />
          <SummaryRow label="Ubicación" value={[form.zone, form.address].filter(Boolean).join(" · ") || "Sin ubicación"} />
          <SummaryRow label="Departamento" value={departmentLabel(form.department)} />
          <SummaryRow label="Ambientes" value={[countLabel(Number(form.bedrooms) || 0, "dormitorio", "dormitorios"), form.bathrooms ? countLabel(Number(form.bathrooms), "baño", "baños") : "", countLabel(Number(form.garage) || 0, "parqueo", "parqueos")].filter(Boolean).join(" · ")} />
          <SummaryRow label="Superficie" value={form.area ? `${form.area} m²` : "Sin indicar"} />
          <SummaryRow label="Mascotas" value={petsLabels[form.petsPolicy]} />
          <SummaryRow label="Comodidades" value={extras.join(", ") || "Ninguna marcada"} />
          {form.description.trim() ? <SummaryRow label="Descripción" value={form.description.trim()} /> : null}
        </dl>
      </ReviewSection>}

      <ReviewSection title="Precio y contacto" onEdit={() => onEdit(2)}>
        <dl className="review-summary">
          <SummaryRow label="Contrato" value={form.operation === "Anticrético" ? "Anticrético directo con el propietario" : "Alquiler directo con el propietario"} />
          {form.operation === "Anticrético" ? <>
            <SummaryRow label="Monto" value={form.priceOnRequest ? "Monto a consultar" : form.price ? `${symbol} ${form.price}` : "Sin monto"} />
            <SummaryRow label="Plazo" value={anticreticoTermLabel(Number(form.anticreticoMonths) || null)} />
          </> : <SummaryRow label="Alquiler" value={form.price ? `${symbol} ${form.price}/mes` : "Sin precio"} />}
          {form.currency === "USD" && <SummaryRow label="Tipo de cambio" value={`1 USD = ${form.exchangeRate} Bs`} />}
          <SummaryRow label="Expensas" value={form.expensesMode === "separate" ? `${symbol} ${form.commonExpenses}/mes` : expensesLabels[form.expensesMode]} />
          {form.operation === "Anticrético" ? null : <SummaryRow label="Garantía" value={form.guarantee === "Otro monto" ? `${symbol} ${form.guaranteeAmount}` : form.guarantee || "No indicada"} />}
          {beforeVisit.map((row) => <SummaryRow key={row.label} label={row.label} value={row.value ?? "Sin indicar"} />)}
          <SummaryRow label="Propietario" value={form.ownerName || "Sin nombre"} />
          <SummaryRow label="WhatsApp" value={form.phone || "Sin WhatsApp"} />
        </dl>
        <CostSummary form={form} />
      </ReviewSection>

      <PlaceField form={form} access={place.access} onChange={place.onChange} forOwner={forOwner} showError={place.showError} />
      {forOwner ? <OwnerAccessFields form={form} access={place.access} onChange={place.onChange} /> : null}

      <label className="mt-6 flex cursor-pointer items-start gap-3 border border-neutral-300 p-4">
        <input type="checkbox" checked={acceptedTerms} onChange={(event) => onAcceptedTermsChange(event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[#176b4d]" />
        <span className="text-sm leading-6 text-neutral-700">
          {forOwner
            ? `Confirmo que el dueño me pidió publicar su vivienda, que el contrato de ${form.operation === "Anticrético" ? "anticrético" : "alquiler"} será directo con el dueño y que nadie cobra comisión. La información es correcta.`
            : `Confirmo que soy propietario, que el contrato de ${form.operation === "Anticrético" ? "anticrético" : "alquiler"} será directo conmigo y que no cobro comisión de intermediación. La información es correcta.`}
        </span>
      </label>
    </section>
  );
}

// Where the home is: marked by whoever publishes, so it goes live without an admin placing it.
// The zone's point from OpenStreetMap, only if it falls inside the department; otherwise its center.
async function findZoneCenter(zone: string, departmentName: string, fallback: { lat: number; lng: number }) {
  try {
    const query = new URLSearchParams({ format: "json", limit: "1", countrycodes: "bo", q: `${zone.trim()}, ${departmentName}, Bolivia` });
    const response = await fetch(`https://nominatim.openstreetmap.org/search?${query}`, { signal: AbortSignal.timeout(4000), headers: { "Accept-Language": "es" } });
    const [place] = response.ok ? await response.json() as Array<{ lat: string; lon: string }> : [];
    const point = place ? { lat: Number(place.lat), lng: Number(place.lon) } : null;
    return point && isValidCoordinates(point) && distanceKm(point, fallback) <= 60 ? point : fallback;
  } catch {
    return fallback;
  }
}

function PlaceField({ form, access, onChange, forOwner, showError }: { form: PropertyForm; access: OwnerAccess; onChange: (value: OwnerAccess) => void; forOwner: boolean; showError: boolean }) {
  const [picking, setPicking] = useState(false);
  const [searching, setSearching] = useState(false);
  const department = findDepartment(form.department) ?? defaultDepartment;
  const [start, setStart] = useState(department.center);
  // The map opens on the zone the owner typed (OpenStreetMap search), not the city's main square.
  async function openMap() {
    if (access.location || !form.zone.trim()) { setStart(access.location ?? department.center); setPicking(true); return; }
    setSearching(true);
    setStart(await findZoneCenter(form.zone, department.city, department.center));
    setSearching(false);
    setPicking(true);
  }
  return (
    <div className="review-section owner-access-place publish-block publish-question tone-blue" data-invalid={showError && !access.location ? "true" : undefined}>
      <div className="publish-question-heading">
        <span className="publish-question-icon" aria-hidden="true"><MapPin className="h-5 w-5" /></span>
        <div><h3>¿Dónde está en el mapa?</h3></div>
      </div>
      <p className="text-sm leading-6 text-neutral-600">{forOwner ? "Marca dónde está la vivienda para que aparezca en el mapa." : `Marca dónde está ${form.type === "Local" ? "tu local" : "tu vivienda"} para que aparezca en el mapa. Puedes mover el punto unas cuadras si prefieres no mostrar la casa exacta.`}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => void openMap()} disabled={searching} className="inline-flex h-11 cursor-pointer items-center gap-2 border border-neutral-300 bg-white px-4 text-sm font-semibold text-neutral-800 hover:border-neutral-950 disabled:cursor-wait">
          {searching ? <LoaderCircle className="zu-spin h-4 w-4" aria-hidden="true" /> : <MapPin className="h-4 w-4" aria-hidden="true" />}{searching ? `Buscando ${form.zone.trim()}…` : access.location ? "Cambiar el punto" : "Marcar en el mapa"}
        </button>
        <span className={`text-sm font-medium ${access.location ? "text-[#176b4d]" : "text-neutral-600"}`}>{access.location ? "Punto marcado ✓" : "Falta marcar el punto"}</span>
      </div>
      {picking ? (
        <OwnerLocationDialog
          forNewHome
          property={{ slug: "nueva", title: [form.title, form.zone].filter(Boolean).join(" · ") || "Vivienda nueva", coordinates: start, locationConfirmedAt: undefined }}
          onClose={() => setPicking(false)}
          onConfirm={async (point) => { onChange({ ...access, location: point }); setPicking(false); }}
        />
      ) : null}
    </div>
  );
}

// The owner's sign-in: their WhatsApp number (or email, when given) and a password the aliado
// passes on to them. The owner can change it later in Mi cuenta.
function OwnerAccessFields({ form, access, onChange }: { form: PropertyForm; access: OwnerAccess; onChange: (value: OwnerAccess) => void }) {
  const login = normalizePublicationPhone(form.phone)?.slice(3) ?? "";
  return (
    <div className="review-section owner-access">
      <div className="review-section-heading"><h3>Cuenta del dueño</h3></div>
      <p className="text-sm leading-6 text-neutral-600">Se crea al enviar, sin Google. Con ella el dueño entra en zentrourbano.com/login para ver visitas, pausar o editar su anuncio.</p>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        <Field label="Usuario para entrar">
          <input value={login || "Falta el WhatsApp del dueño"} readOnly aria-readonly="true" className={`${inputClassName} bg-neutral-50 text-neutral-700`} />
          <span className="text-xs text-neutral-600">Es su número de WhatsApp, sin +591.</span>
        </Field>
        <Field label="Correo del dueño (opcional)">
          <input value={access.email} onChange={(event) => onChange({ ...access, email: event.target.value })} type="email" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="dueno@gmail.com" className={inputClassName} />
          <span className="text-xs text-neutral-600">Si lo pones, también puede entrar con su correo.</span>
        </Field>
        <Field label="Contraseña del dueño">
          <div className="flex gap-2">
            <input value={access.password} onChange={(event) => onChange({ ...access, password: event.target.value })} type="text" autoComplete="new-password" autoCapitalize="none" spellCheck={false} placeholder="8 caracteres o más" className={`${inputClassName} min-w-0 flex-1`} />
            <button type="button" onClick={() => onChange({ ...access, password: suggestOwnerPassword() })} className="shrink-0 border border-neutral-300 bg-white px-3 text-sm font-semibold text-neutral-800 hover:border-neutral-950">Crear una</button>
          </div>
          <span className="text-xs text-neutral-600">Muéstrasela al dueño. Al final te damos un mensaje para mandársela por WhatsApp.</span>
        </Field>
      </div>
    </div>
  );
}

// After an aliado sends a home: the owner's sign-in, ready to send to the owner by WhatsApp.
type OwnerReceiptData = { requestId: string; photosStored: number; ownerLogin?: string; ownerPassword?: string; ownerName?: string; ownerPhone?: string; propertySlug?: string | null };

function OwnerReceipt({ receipt, aliado, isLocal, onAnother }: { receipt: OwnerReceiptData; aliado: ForOwner; isLocal: boolean; onAnother: () => void }) {
  const firstName = receipt.ownerName?.split(" ")[0] ?? "";
  const home = isLocal ? "tu local" : "tu vivienda";
  const listingUrl = receipt.propertySlug ? `zentrourbano.com/propiedades/${receipt.propertySlug}` : null;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); ref.current?.scrollIntoView({ block: "start", behavior: "instant" }); }, []);
  const text = `Hola ${firstName}, soy ${aliado.aliadoName}, ${aliado.roleLabel}. ${listingUrl ? `Ya publicamos ${home} en Zentro Urbano: ${listingUrl}` : `Ya enviamos ${home} a revisión en Zentro Urbano. Te aviso cuando esté publicada.`}\n\nTu cuenta para manejar tu anuncio:\nEntra en zentrourbano.com/login\nUsuario: ${receipt.ownerLogin ?? ""}\nContraseña: ${receipt.ownerPassword ?? ""}\n\nPuedes cambiar la contraseña en Mi cuenta. Publicar es gratis y nadie te cobra comisión.`;
  return (
    <div ref={ref} tabIndex={-1} className="publication-receipt mx-auto max-w-2xl scroll-mt-24 border border-neutral-300 bg-white p-6 sm:p-8" role="status">
      <span className="flex h-10 w-10 items-center justify-center bg-[#edf7f2] text-[#176b4d]">
        <Check className="h-5 w-5" aria-hidden="true" />
      </span>
      <h2 className="mt-5 text-2xl font-semibold tracking-tight">{listingUrl ? "¡Publicado!" : "Enviado a revisión"}</h2>
      <p className="mt-2 text-sm leading-6 text-neutral-600">{listingUrl
        ? `Creamos la cuenta de ${receipt.ownerName} y su anuncio ya está en Zentro. Ya aparece en tu panel con sus vistas y contactos.`
        : `Creamos la cuenta de ${receipt.ownerName} y su anuncio quedó a revisión. Cuando se apruebe, aparece en tu panel.`}</p>
      <p className="mt-3 text-sm text-neutral-600">{receipt.photosStored} {receipt.photosStored === 1 ? "foto guardada" : "fotos guardadas"}. Referencia: <strong className="break-all">{receipt.requestId}</strong></p>
      <dl className="owner-access-card mt-5">
        <div><dt>Entra en</dt><dd>zentrourbano.com/login</dd></div>
        <div><dt>Usuario</dt><dd>{receipt.ownerLogin}</dd></div>
        <div><dt>Contraseña</dt><dd>{receipt.ownerPassword}</dd></div>
      </dl>
      <p className="mt-2 text-xs text-neutral-500">Anótala o mándasela ahora: por seguridad no la volvemos a mostrar.</p>
      <div className="mt-6 flex flex-wrap gap-3">
        {receipt.ownerPhone ? <a href={`https://wa.me/${receipt.ownerPhone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className="zu-button zu-button-primary"><Phone size={17} aria-hidden="true" />Mandarle sus datos por WhatsApp</a> : null}
        {receipt.propertySlug ? <Link href={`/propiedades/${receipt.propertySlug}`} className="zu-button zu-button-secondary">Ver el anuncio</Link> : null}
        <button type="button" onClick={onAnother} className="zu-button zu-button-secondary">Publicar otra vivienda</button>
        <Link href="/cliente#anuncios" className="zu-button zu-button-secondary">Volver a mi panel</Link>
      </div>
    </div>
  );
}

function countLabel(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function photoCategoryLabel(category: PhotoCategory) {
  return photoCategories.find((item) => item.value === category)?.label ?? "Sin clasificar";
}

function ReviewSection({ title, onEdit, children }: { title: string; onEdit: () => void; children: ReactNode }) {
  return (
    <div className="review-section">
      <div className="review-section-heading">
        <h3>{title}</h3>
        <button type="button" onClick={onEdit}>Editar</button>
      </div>
      {children}
    </div>
  );
}

function QualityPanel({ quality }: { quality: ReturnType<typeof calculateQuality> }) {
  return (
    <aside className="border border-neutral-300 bg-white p-5 lg:sticky lg:top-24">
      <p className="text-sm font-semibold text-neutral-950">Calidad del anuncio</p>
      <div className="mt-3 flex items-end justify-between gap-3">
        <strong className="text-3xl font-semibold tracking-tight">{quality.score}%</strong>
        <span className="text-xs font-semibold text-neutral-500">{quality.score >= 80 ? "Buena" : "Incompleta"}</span>
      </div>
      <div className="mt-3 h-2 bg-neutral-100" role="progressbar" aria-label="Calidad del anuncio" aria-valuenow={quality.score} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full bg-[#176b4d] transition-[width]" style={{ width: `${quality.score}%` }} />
      </div>
      {quality.missing.length > 0 ? (
        <div className="mt-5 border-t border-neutral-200 pt-4">
          <p className="text-xs font-semibold uppercase text-neutral-500">Falta</p>
          <ul className="mt-3 grid gap-2">
            {quality.missing.slice(0, 5).map((item) => (
              <li key={item} className="flex gap-2 text-sm text-neutral-700">
                <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-neutral-400" />
                {item}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="mt-5 border-t border-neutral-200 pt-4 text-sm text-[#176b4d]">El anuncio tiene la información principal completa.</p>
      )}
    </aside>
  );
}

function StepHeading({ title, copy }: { title: string; copy: string }) {
  return (
    <div>
      <h2 className="text-2xl font-semibold tracking-tight text-neutral-950">{title}</h2>
      <p className="mt-1 text-sm leading-6 text-neutral-600">{copy}</p>
    </div>
  );
}

function Field({ label, icon, children, className = "", error }: { label: string; icon?: ReactNode; children: ReactNode; className?: string; error?: string }) {
  return (
    <label className={`publish-field grid min-w-0 content-start gap-1.5 ${className}`} data-invalid={error ? "true" : undefined}>
      <span className="inline-flex min-h-5 items-center gap-1.5 text-sm font-semibold leading-5 text-neutral-800">
        {icon ? <span className="publish-field-icon" aria-hidden="true">{icon}</span> : null}
        {label}
      </span>
      {children}
      {error ? <span className="publish-field-error">{error}</span> : null}
    </label>
  );
}

function SimpleCheckbox({ checked, onChange, label }: { checked: boolean; onChange: (value: boolean) => void; label: string }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm font-medium text-neutral-700">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="h-4 w-4 accent-[#176b4d]" />
      {label}
    </label>
  );
}

function SummaryRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="review-summary-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function calculateQuality(form: PropertyForm, photos: UploadPhoto[]) {
  const categorizedPhotos = photos.filter((photo) => photo.category);
  const technicallyValidPhotos = photos.filter(
    (photo) => photo.analysis && isPhotoTechnicallyValid(photo.analysis),
  );
  const hasBathroomPhoto = photos.some((photo) => photo.category === "bathroom");
  const hasBedroomPhoto =
    form.type === "Monoambiente" || form.type === "Local" || photos.some((photo) => photo.category === "bedroom");
  const rules = [
    { complete: photos.length >= minUploadPhotos, points: 15, missing: `Agregar al menos ${minUploadPhotos} fotos` },
    { complete: photos.length > 0 && categorizedPhotos.length === photos.length, points: 10, missing: "Clasificar todas las fotos" },
    { complete: hasBathroomPhoto, points: 8, missing: "Agregar y clasificar una foto del baño" },
    { complete: hasBedroomPhoto, points: 5, missing: "Agregar una foto de dormitorio" },
    { complete: photos.length > 0 && technicallyValidPhotos.length / photos.length >= 0.8, points: 7, missing: "Reemplazar fotos oscuras, borrosas o pequeñas" },
    { complete: form.title.trim().length >= 15, points: 7, missing: "Escribir un título claro" },
    { complete: Boolean(form.zone.trim() && form.address.trim()), points: 8, missing: "Completar zona y referencia" },
    form.type === "Local"
      ? { complete: Number(form.bathrooms) > 0 && form.businessFeatures.length > 0, points: 8, missing: "Indicar baños y lo que tiene el local" }
      : { complete: Number(form.bedrooms) > 0 || form.type === "Monoambiente", points: 5, missing: "Indicar los dormitorios" },
    ...(form.type === "Local" ? [] : [{ complete: Number(form.bathrooms) > 0, points: 3, missing: "Indicar cuántos baños tiene" }]),
    { complete: Number(form.area) > 0, points: 5, missing: "Agregar superficie" },
    { complete: form.description.trim().length >= 60, points: 7, missing: "Describir distribución y servicios" },
    { complete: (form.operation === "Anticrético" && form.priceOnRequest) || (parseCurrencyAmount(form.price) ?? 0) > 0, points: 10, missing: form.operation === "Anticrético" ? "Indicar el monto del anticrético" : "Indicar precio mensual" },
    form.operation === "Anticrético"
      ? { complete: Number(form.anticreticoMonths) >= 6, points: 5, missing: "Indicar el plazo del anticrético" }
      : { complete: Boolean(form.guarantee), points: 5, missing: "Indicar garantía" },
    { complete: Boolean(form.ownerName.trim() && normalizePublicationPhone(form.phone)), points: 5, missing: "Completar propietario y WhatsApp" },
  ];

  return {
    score: rules.reduce((total, rule) => total + (rule.complete ? rule.points : 0), 0),
    missing: rules.filter((rule) => !rule.complete).map((rule) => rule.missing),
  };
}

function canAdvanceStep(step: number, form: PropertyForm, photos: UploadPhoto[]) {
  if (step === 0) {
    return (
      photos.length >= minUploadPhotos && photos.length <= maxUploadPhotos &&
      photos.every((photo) => !photo.analyzing && photo.category) &&
      photos.every((photo) => (photo.analysis?.blockingIssues.length ?? 1) === 0)
    );
  }

  if (step === 1 || step === 2) {
    return Object.keys(wizardStepErrors(step, form)).length === 0;
  }

  return true;
}

// "Santa Cruz", "La Paz", "Chuquisaca · Sucre": the city is added only when its name differs.
function departmentLabel(slug: string) {
  const department = findDepartment(slug) ?? defaultDepartment;
  return department.city.startsWith(department.name) ? department.name : `${department.name} · ${department.city}`;
}

function buildSubmissionText(form: PropertyForm, photos: UploadPhoto[]) {
  const beforeVisit = beforeVisitRows(parseBeforeVisitInput(form).values) ?? [];
  return [
    "Solicitud de publicación directa en Zentro Urbano",
    `Propietario: ${form.ownerName}`,
    `WhatsApp: ${form.phone}`,
    `Título: ${form.title}`,
    `Tipo: ${form.type}`,
    `Departamento: ${departmentLabel(form.department)}`,
    `Zona: ${form.zone}`,
    `Dirección: ${form.address}`,
    `Dormitorios: ${form.bedrooms}`,
    `Baños: ${form.bathrooms || "Consultar"}`,
    `Parqueos: ${form.garage}`,
    `Superficie: ${form.area} m2`,
    `Mascotas: ${petsLabels[form.petsPolicy]}`,
    `Amoblado: ${form.furnished ? "Sí" : "No"}`,
    `Seguridad: ${form.security ? "Sí" : "No"}`,
    `Piscina: ${form.pool ? "Sí" : "No"}`,
    `Patio o balcón: ${form.patio ? "Sí" : "No"}`,
    `Churrasquera: ${form.grill ? "Sí" : "No"}`,
    `Ascensor: ${form.elevator ? "Sí" : "No"}`,
    `Operación: ${form.operation}`,
    ...(form.operation === "Anticrético" ? [`Plazo del anticrético: ${anticreticoTermLabel(Number(form.anticreticoMonths) || null)}`] : []),
    form.operation === "Anticrético" && form.priceOnRequest ? "Precio: monto a consultar" : `Precio: ${form.currency} ${form.price}`,
    ...(form.currency === "USD" ? [`Tipo de cambio del propietario: 1 USD = ${form.exchangeRate} Bs`] : []),
    `Expensas: ${form.expensesMode === "separate" ? `${form.currency} ${form.commonExpenses} por mes` : expensesLabels[form.expensesMode]}`,
    ...(form.operation === "Anticrético" ? [] : [`Garantía: ${form.guarantee === "Otro monto" ? `${form.currency} ${form.guaranteeAmount}` : form.guarantee}`]),
    ...beforeVisit.map((row) => `${row.label}: ${row.value ?? "sin indicar"}`),
    `Descripción: ${form.description}`,
    `Fotos seleccionadas: ${photos.map((photo) => `${photo.file.name} [${photo.category || "sin clasificar"}]`).join(", ") || "Ninguna"}`,
  ].join("\n");
}

const inputClassName =
  "h-11 w-full border border-neutral-300 bg-white px-3 text-sm font-medium text-neutral-950 focus-visible:outline-2 focus-visible:outline-offset-2 placeholder:text-neutral-400 focus:border-[#176b4d]";

function createUploadId(file: File) {
  return `${file.name}-${file.size}-${file.lastModified}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

function CostSummary({ form }: { form: PropertyForm }) {
  if (form.operation === "Anticrético") {
    const amountValue = form.priceOnRequest ? null : parseCurrencyAmount(form.price);
    const expenses = form.expensesMode === "separate" ? parseCurrencyAmount(form.commonExpenses) : 0;
    const symbol = form.currency === "BOB" ? "Bs" : "$us";
    const format = (value: number | null) => value === null || value === undefined ? "Por definir" : `${symbol} ${value.toLocaleString("es-BO")}`;
    return <div className="monthly-summary" aria-live="polite"><div><span>Entrega única, se devuelve al final ({anticreticoTermLabel(Number(form.anticreticoMonths) || null).toLocaleLowerCase("es")})</span><strong>{form.priceOnRequest ? "Monto a consultar" : format(amountValue)}</strong></div><div><span>Cada mes paga</span><strong>{form.expensesMode === "separate" ? `${format(expenses)} de expensas` : form.expensesMode ? "Solo sus servicios" : "Por definir"}</strong></div><div><span>Comisión de intermediación</span><strong>Sin comisión</strong></div></div>;
  }
  const costs = getPublicationCosts({ ...form, commonExpenses: form.expensesMode === "separate" ? form.commonExpenses : "0" });
  const months = advanceRentMonths(form.advanceMonths);
  const format = (value: number | null) => value === null ? "Por definir" : `${form.currency === "BOB" ? "Bs" : "$us"} ${value.toLocaleString("es-BO")}`;
  return <div className="monthly-summary" aria-live="polite"><div><span>Mensual, incluidas expensas</span><strong>{format(costs.monthly)}</strong></div><div><span>{months > 1 ? `Ingreso: ${months} meses de adelanto + expensas + garantía` : "Ingreso: primer mes + expensas + garantía"}</span><strong>{format(costs.entry)}</strong></div><div><span>Comisión de intermediación</span><strong>Sin comisión</strong></div></div>;
}
