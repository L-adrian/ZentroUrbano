import "server-only";
import { randomBytes, randomUUID } from "node:crypto";
import sharp from "sharp";
import { revalidatePath } from "next/cache";
import type { PoolConnection, RowDataPacket } from "mysql2/promise";
import { queryOne, queryRows, withTransaction } from "@/lib/mysql";
import { parsePublicationDetails, publicationOperation, publicationRequirements, type PublicationDetails } from "@/lib/publication-input";
import type { PublicationRequest } from "@/lib/publication-requests";
import { parseCurrencyAmount } from "@/lib/currency";
import { replaceDemoForPublication } from "@/lib/demo-replacements";
import { getCuratedRentalBySlug } from "@/lib/curated-rentals";
import { generatedMapUrl, isGeneratedMapUrl } from "@/lib/owner-location";
import { defaultDepartment, findDepartment } from "@/lib/regions";
import type { StoredUploadPhoto } from "@/lib/upload-photos";

// "Pedir corrección" (P8): the request stays out of the catalog and the owner fixes it from Mi cuenta.
export const correctableRequestStatuses = ["changes_requested", "rejected"];
export type UploadedPhoto = StoredUploadPhoto & { originalName: string; category: string };

export class PublicationError extends Error {
  constructor(public status:number,message:string,public code?:string) { super(message); }
}
export function parseDbJson<T>(value:unknown): T {
  return (typeof value === "string" ? JSON.parse(value) : value) as T;
}

type RequestRow = {id:string;account_id:string;status:string;payload:unknown;property_slug:string|null;review_reason:string|null;reviewed_by:string|null;reviewed_at:Date|null;created_at:Date};
function mapRequest(row:RequestRow): PublicationRequest {
  return {...parseDbJson<PublicationRequest>(row.payload),id:row.id,accountId:row.account_id,status:row.status,propertySlug:row.property_slug,reviewReason:row.review_reason,reviewedBy:row.reviewed_by,reviewedAt:row.reviewed_at ? row.reviewed_at.toISOString() : null,createdAt:row.created_at.toISOString()};
}
export async function databaseRequest(id:string) {
  const row=await queryOne<RequestRow>("SELECT * FROM publication_requests WHERE id=:id",{id});
  return row ? mapRequest(row) : null;
}
export async function databaseRequests(accountId?:string) {
  // Every request still waiting for review, plus the latest 200 others, so a busy week never hides one.
  const rows=await queryRows<RequestRow>(accountId
    ? "SELECT * FROM publication_requests WHERE account_id=:accountId ORDER BY created_at DESC LIMIT 200"
    : "(SELECT * FROM publication_requests WHERE status='pending_review') UNION (SELECT * FROM publication_requests ORDER BY created_at DESC LIMIT 200) ORDER BY created_at DESC",accountId ? {accountId} : {});
  return (rows || []).map(mapRequest);
}
// Set when an Aliado Zentro loaded the home for its owner: Zentro pays the aliado per approved listing.
// direct: published at once without the admin review (the aliado marked the map point).
export type PublicationAliado = {memberId:string;name:string;direct?:boolean};
type StoredRecord = {id:string;accountId:string;accountEmail:string;contactName:string;whatsapp:string;sourceText:string;details:PublicationDetails;price:number;currency:string;exchangeRate:number|null;correctionOf?:string;aliado?:PublicationAliado};
export async function storeDatabaseRequest(record:StoredRecord,photos:UploadedPhoto[],key:string) {
  return withTransaction(connection=>insertRequest(connection,record,photos,key));
}

// An aliado publishes for an owner who has no account yet: the owner's account (login with their
// WhatsApp number, and email when given) and the request are saved together, or neither is.
export async function storeAliadoRequest(record:Omit<StoredRecord,"accountId"|"accountEmail"|"aliado">&{aliado:PublicationAliado},owner:{name:string;username:string;email:string|null;passwordHash:string},photos:UploadedPhoto[],key:string) {
  return withTransaction(async connection=>{
    // A retry of the same envío (lost answer) finds the request this aliado already sent.
    const [sent]=await connection.execute<RowDataPacket[]>("SELECT id,status,account_id,payload FROM publication_requests WHERE idempotency_key=? AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.aliado.memberId'))=? LIMIT 1",[key,record.aliado.memberId]);
    if (sent.length) return insertRequest(connection,{...record,accountId:sent[0].account_id,accountEmail:owner.email ?? ""},photos,key);
    const [taken]=await connection.execute<RowDataPacket[]>("SELECT username,email FROM morada_users WHERE username=? OR (? IS NOT NULL AND email=?) LIMIT 1",[owner.username,owner.email,owner.email]);
    if (taken.length) throw new PublicationError(409,taken[0].username === owner.username
      ? "Ese WhatsApp ya tiene una cuenta en Zentro. Pídele al dueño que entre con su número y publique desde su cuenta, o escríbele a Zentro."
      : "Ese correo ya tiene una cuenta en Zentro. Deja el correo vacío o pídele al dueño que publique desde su cuenta.","OWNER_EXISTS");
    const accountId=`acct_${randomBytes(18).toString("hex")}`;
    const initials=owner.name.split(/\s+/).slice(0,2).map(word=>word[0]).join("").toUpperCase();
    await connection.execute("INSERT INTO client_accounts (id,kind,display_name,email,phone,avatar_initials,role_label,location) VALUES (?,'owner',?,?,?,?,'Propietario','Bolivia')",[accountId,owner.name,owner.email,record.whatsapp,initials]);
    await connection.execute("INSERT INTO morada_users (id,account_id,email,username,password_hash) VALUES (?,?,?,?,?)",[`user_${randomBytes(18).toString("hex")}`,accountId,owner.email,owner.username,owner.passwordHash]);
    return insertRequest(connection,{...record,accountId,accountEmail:owner.email ?? ""},photos,key);
  });
}

// The homes an aliado loaded for owners, newest first, so they can follow each review.
export async function aliadoRequests(memberId:string) {
  const rows=await queryRows<RequestRow>("SELECT * FROM publication_requests WHERE JSON_UNQUOTE(JSON_EXTRACT(payload,'$.aliado.memberId'))=:memberId ORDER BY created_at DESC LIMIT 100",{memberId});
  return (rows || []).map(mapRequest);
}

// Whether each home an aliado loaded is still on the site (the owner or Zentro may hide it).
export async function aliadoListingStates(slugs:string[]) {
  const states=new Map<string,{published:boolean;accountStatus:string}>();
  if (!slugs.length) return states;
  const values:Record<string,string>={};
  const placeholders=slugs.slice(0,100).map((slug,index)=>{values[`s${index}`]=slug;return `:s${index}`;});
  const rows=await queryRows<{slug:string;published:number;status:string|null}>(`SELECT p.slug,p.published,cap.status FROM properties p LEFT JOIN client_account_properties cap ON cap.property_slug=p.slug WHERE p.slug IN (${placeholders.join(",")})`,values);
  for (const row of rows || []) states.set(row.slug,{published:Boolean(Number(row.published)),accountStatus:row.status ?? "active"});
  return states;
}

async function insertRequest(connection:PoolConnection,record:StoredRecord,photos:UploadedPhoto[],key:string) {
  {
    // Serializing each owner's submissions makes retries idempotent, even across processes.
    const [accounts]=await connection.execute<RowDataPacket[]>("SELECT id FROM client_accounts WHERE id=? AND kind='owner' AND status='active' FOR UPDATE",[record.accountId]);
    if (!accounts.length) throw new PublicationError(403,"Tu cuenta no puede publicar.");
    const [existing]=await connection.execute<RowDataPacket[]>("SELECT id,status,payload FROM publication_requests WHERE account_id=? AND idempotency_key=?",[record.accountId,key]);
    if (existing.length) {
      const payload=parseDbJson<{details?:unknown;price?:number;currency?:string;photos:{size?:number}[]}>(existing[0].payload);
      // A retry of the same envío gets the same answer. If the owner changed the data or photos after
      // a lost answer, saying "recibido" would silently drop the changes: the browser starts a new envío.
      const same=JSON.stringify(payload.details) === JSON.stringify(record.details) && payload.price === record.price && payload.currency === record.currency
        && payload.photos.map(photo=>photo.size).join(",") === photos.map(photo=>photo.size).join(",");
      if (!same) throw new PublicationError(409,`Ya habíamos recibido una versión anterior (referencia ${existing[0].id}). Toca «Enviar para revisión» otra vez para mandar esta versión con tus cambios.`,"REQUEST_KEY_USED");
      return {requestId:existing[0].id as string,status:existing[0].status as string,photosStored:payload.photos.length};
    }
    // One correction per request: a second tab or device would otherwise queue a duplicate listing.
    if (record.correctionOf) {
      const [corrections]=await connection.execute<RowDataPacket[]>("SELECT id FROM publication_requests WHERE account_id=? AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.correctionOf'))=? LIMIT 1",[record.accountId,record.correctionOf]);
      if (corrections.length) throw new PublicationError(409,"Ya enviaste la corrección de esta solicitud. Revisa su estado en Mi cuenta.");
    }
    // Photos arrive already shrunk (shrinkUploadPhoto); the room label travels with each one.
    const storedPhotos=photos.map((photo,index)=>({originalName:photo.originalName.slice(0,255),storedName:`${String(index+1).padStart(2,"0")}.${photo.extension}`,size:photo.size,type:photo.type,...(photo.category ? {category:photo.category} : {})}));
    await connection.execute("INSERT INTO publication_requests (id,account_id,idempotency_key,payload) VALUES (?,?,?,?)",[record.id,record.accountId,key,JSON.stringify({...record,photos:storedPhotos})]);
    for (const [index,photo] of photos.entries()) {
      const stored=storedPhotos[index];
      await connection.execute("INSERT INTO publication_photos (request_id,filename,original_name,content_type,byte_size,original_data) VALUES (?,?,?,?,?,?)",[record.id,stored.storedName,stored.originalName,photo.type,photo.size,photo.bytes]);
    }
    return {requestId:record.id as string,status:"pending_review",photosStored:photos.length};
  }
}

export async function readDatabasePhoto(id:string,filename:string,publicOnly=false) {
  return queryOne<{bytes:Buffer;content_type:string}>(publicOnly
    ? "SELECT f.public_data AS bytes, 'image/webp' AS content_type FROM publication_photos f JOIN publication_requests r ON r.id=f.request_id JOIN properties p ON p.slug=r.property_slug WHERE f.request_id=:id AND f.filename=:filename AND r.status='approved' AND p.published=1 AND f.public_data IS NOT NULL"
    : "SELECT original_data AS bytes,content_type FROM publication_photos WHERE request_id=:id AND filename=:filename",{id,filename});
}

export async function reviewDatabaseRequest(id:string,admin:string,input:Record<string,unknown>) {
  const decision=input.decision;
  const reason=typeof input.reason === "string" ? input.reason.trim() : "";
  if (!["approve","reject","changes"].includes(String(decision)) || reason.length > 1000 || (decision !== "approve" && reason.length < 5)) {
    throw new PublicationError(400,decision === "changes" ? "Escribe qué debe corregir el propietario (mínimo 5 caracteres)." : "Indica una decisión válida y un motivo para rechazar.");
  }
  const lat=Number(input.latitude),lng=Number(input.longitude);
  return withTransaction(async connection=>{
    const [rows]=await connection.execute<RowDataPacket[]>("SELECT * FROM publication_requests WHERE id=? FOR UPDATE",[id]);
    if (!rows.length) throw new PublicationError(404,"Solicitud no encontrada.");
    if (rows[0].status !== "pending_review") throw new PublicationError(409,"Esta solicitud ya fue revisada. Actualiza la página.");
    const record=mapRequest(rows[0] as RequestRow);
    let slug:string|null=null;
    if (decision === "changes" && record.kind === "republish") throw new PublicationError(400,"Para «Volver a publicar», aprueba o mantén oculto el anuncio.");
    if (decision === "changes") {
      // Nothing is published or changed: the owner sees the message and sends a corrected request.
    } else if (record.kind === "republish") {
      if (decision === "approve" && input.confirmed !== true) throw new PublicationError(400,"Confirma que revisaste el anuncio antes de aprobar.");
      slug=await reviewRepublish(connection,record,decision === "approve");
    } else if (decision === "approve" && (input.confirmed !== true || input.latitude === "" || input.longitude === "" || !Number.isFinite(lat) || !Number.isFinite(lng) || lat < -23 || lat > -9 || lng < -70 || lng > -57)) {
      throw new PublicationError(400,"Confirma la revisión y una ubicación válida dentro de Bolivia.");
    } else if (decision === "approve") {
      const details=parsePublicationDetails(record.details);
      if (!details) throw new PublicationError(400,"Faltan datos estructurados. Solicita al propietario un nuevo envío completo.");
      // The administrator can fix the zone the owner typed ("equipetrol norte" → "Equipetrol").
      const zone=typeof input.zone === "string" ? input.zone.trim().slice(0,160) : "";
      if (zone) details.zone=zone;
      const [owners]=await connection.execute<RowDataPacket[]>("SELECT * FROM client_accounts WHERE id=? AND kind='owner' AND status='active'",[record.accountId]);
      if (!owners.length) throw new PublicationError(409,"El propietario ya no tiene una cuenta activa.");
      const [photos]=await connection.execute<RowDataPacket[]>("SELECT filename,original_data FROM publication_photos WHERE request_id=? ORDER BY filename",[id]);
      if (!photos.length) throw new PublicationError(400,"La solicitud no tiene fotos.");
      // Publish re-encoded derivatives without EXIF/GPS; originals stay admin-only.
      for (const photo of photos) {
        const bytes=await sharp(photo.original_data).rotate().resize({width:1920,height:1920,fit:"inside",withoutEnlargement:true}).webp({quality:85}).toBuffer();
        await connection.execute("UPDATE publication_photos SET public_data=? WHERE request_id=? AND filename=?",[bytes,id,photo.filename]);
      }
      slug=`${details.title.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,100) || (publicationOperation(details) === "Anticrético" ? "anticretico" : "alquiler")}-${id.slice(-12)}`;
      const owner=owners[0];
      const profile={name:record.contactName,email:record.accountEmail,phone:record.whatsapp,avatar:owner.avatar_url || "",verified:false};
      const images=photos.map(photo=>`/media/propiedades/${id}/${photo.filename}`);
      const requirements=[...publicationRequirements(details),...(details.type === "Local" && details.businessUse ? [`Rubro permitido: ${details.businessUse}`] : [])];
      const columns=["id","slug","title","type","operation","price","currency","exchange_rate","city","zone","address","bedrooms","bathrooms","garage","area","pets","furnished","security","pool","patio","grill","elevator","short_description","long_description","requirements","images","whatsapp","ideal_for","tags","coordinates","neighborhood_highlights","published","availability_confirmed_at","owner_profile","rental_details"];
      const values=[`prop_${randomUUID().replaceAll("-","")}`,slug,details.title,details.type === "Casa" ? "Casa" : details.type === "Local" ? "Local" : "Departamento",publicationOperation(details),details.price,details.currency,details.exchangeRate,(findDepartment(details.department) ?? defaultDepartment).city,details.zone,details.address,details.bedrooms ?? 0,details.bathrooms ?? 0,details.garage,details.area ?? 0,details.pets,details.furnished,details.security,details.pool,details.patio,details.grill,details.elevator,details.description.slice(0,240),details.description,JSON.stringify(requirements),JSON.stringify(images),record.whatsapp,"[]",JSON.stringify(details.type === "Monoambiente" ? ["Monoambiente"] : details.type === "Local" ? [...(details.businessFeatures ?? []), ...(details.frontage ? [`Frente ${details.frontage} m`] : [])] : []),JSON.stringify({lat,lng}),"[]",true,new Date(),JSON.stringify(profile),JSON.stringify(details)];
      await connection.execute(`INSERT INTO properties (${columns.join(",")}) VALUES (${columns.map(()=>"?").join(",")})`,values);
      await connection.execute("INSERT INTO client_account_properties (id,account_id,property_slug,status) VALUES (?,?,?,'active')",[`cap_${randomUUID().replaceAll("-","")}`,record.accountId,slug]);
      await replaceDemoForPublication(connection, slug);
      // The aliado who loaded it works on this home and sees it in their panel.
      if (record.aliado?.memberId) await connection.execute("INSERT IGNORE INTO property_team (property_slug,member_id,role,handles_visits) SELECT ?,id,'colaborador',0 FROM team_members WHERE id=?",[slug,record.aliado.memberId]);
    }
    const status=decision === "approve" ? "approved" : decision === "changes" ? "changes_requested" : "rejected";
    await connection.execute("UPDATE publication_requests SET status=?,property_slug=?,reviewed_by=?,review_reason=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=?",[status,slug,admin,reason,id]);
    await connection.execute("INSERT INTO publication_review_audit (request_id,admin_user,decision,reason) VALUES (?,?,?,?)",[id,admin,status,reason]);
    return {status,slug};
  });
}

export async function correctApprovedPublicationPrice(id:string,admin:string,input:Record<string,unknown>) {
  const price = parseCurrencyAmount(input.price);
  const expectedPrice = typeof input.expectedPrice === "number" ? input.expectedPrice : NaN;
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (price === null || price <= 0 || price > 100_000_000 || !Number.isFinite(expectedPrice) || expectedPrice < 0 ||
    !["BOB","USD"].includes(String(input.currency)) || reason.length < 10 || reason.length > 700) {
    throw new PublicationError(400,"Indica el precio correcto, la moneda, el precio anterior y el motivo de la corrección.");
  }
  return withTransaction(async connection => {
    const [requests] = await connection.execute<RowDataPacket[]>("SELECT property_slug,status FROM publication_requests WHERE id=? FOR UPDATE",[id]);
    if (!requests.length) throw new PublicationError(404,"Solicitud no encontrada.");
    if (requests[0].status !== "approved" || !requests[0].property_slug) throw new PublicationError(409,"La ficha debe estar aprobada antes de corregir su precio.");
    const slug = String(requests[0].property_slug);
    const [rows] = await connection.execute<RowDataPacket[]>("SELECT price,currency,rental_details FROM properties WHERE slug=? FOR UPDATE",[slug]);
    if (!rows.length) throw new PublicationError(404,"Ficha no encontrada.");
    const current = rows[0];
    const previousPrice = Number(current.price);
    if (current.currency !== input.currency) throw new PublicationError(409,"La moneda no coincide; no se modificó la ficha.");
    if (previousPrice === price) return {slug,price,currency:current.currency,changed:false};
    if (previousPrice !== expectedPrice) throw new PublicationError(409,`El precio cambió desde la revisión. Precio actual: ${previousPrice} ${current.currency}.`);
    const details = parseDbJson<PublicationDetails>(current.rental_details);
    if (!details || typeof details !== "object") throw new PublicationError(409,"La ficha no tiene condiciones estructuradas para corregir su precio.");
    await connection.execute("UPDATE properties SET price=?,rental_details=?,updated_at=CURRENT_TIMESTAMP WHERE slug=?",[price,JSON.stringify({...details,price}),slug]);
    // Keep the original submission intact; the audit records the correction separately.
    await connection.execute("INSERT INTO publication_review_audit (request_id,admin_user,decision,reason) VALUES (?,?,'price_corrected',?)",[id,admin,JSON.stringify({previousPrice,price,currency:current.currency,reason})]);
    return {slug,price,currency:current.currency,previousPrice,changed:true};
  });
}

// A hidden listing goes live again only here, after an admin approves it; nothing else is touched.
async function reviewRepublish(connection:PoolConnection,record:PublicationRequest,approve:boolean) {
  const slug=record.propertySlug;
  if (!slug) throw new PublicationError(409,"La solicitud no indica qué anuncio volver a publicar.");
  const [links]=await connection.execute<RowDataPacket[]>("SELECT id,status FROM client_account_properties WHERE account_id=? AND property_slug=? FOR UPDATE",[record.accountId,slug]);
  const [properties]=await connection.execute<RowDataPacket[]>("SELECT published FROM properties WHERE slug=? FOR UPDATE",[slug]);
  if (!links.length || !properties.length || links[0].status === "closed") throw new PublicationError(409,"Este anuncio ya no está vinculado a la cuenta del propietario.");
  if (approve) {
    const [owners]=await connection.execute<RowDataPacket[]>("SELECT id FROM client_accounts WHERE id=? AND kind='owner' AND status='active'",[record.accountId]);
    if (!owners.length) throw new PublicationError(409,"El propietario ya no tiene una cuenta activa.");
    await connection.execute("UPDATE properties SET published=1,availability_confirmed_at=CURRENT_TIMESTAMP WHERE slug=?",[slug]);
    await connection.execute("UPDATE client_account_properties SET status='active' WHERE id=?",[links[0].id]);
  } else {
    const previous=record.listing?.previousStatus === "rented" ? "rented" : "paused";
    await connection.execute("UPDATE client_account_properties SET status=? WHERE id=? AND status='review'",[previous,links[0].id]);
  }
  return slug;
}

export type ListingAction = "confirm" | "rented";

// Every page that can show a listing or its availability.
export function revalidateListingPages(slug:string|null) {
  for (const route of ["/","/bienvenida","/propiedades","/mapa","/cliente","/cliente/solicitudes","/admin","/admin/solicitudes","/sitemap.xml"]) revalidatePath(route);
  revalidatePath("/[operation]/[city]/[zone]","page");
  revalidatePath("/departamentos/[zone]","page");
  if (slug) revalidatePath(`/propiedades/${slug}`);
}

// "Sigue disponible" renews the confirmation date; "Ya se alquiló" hides the listing without deleting it.
// accountId limits the change to that owner's listing; null is the administrator.
export async function updateListingAvailability(slug:string,action:ListingAction,accountId:string|null) {
  return withTransaction(async connection=>{
    if (accountId) {
      const [links]=await connection.execute<RowDataPacket[]>("SELECT id FROM client_account_properties WHERE account_id=? AND property_slug=? AND status<>'closed' FOR UPDATE",[accountId,slug]);
      if (!links.length) throw new PublicationError(403,"No tienes permiso para cambiar este anuncio.");
    }
    const [rows]=await connection.execute<RowDataPacket[]>("SELECT published FROM properties WHERE slug=? FOR UPDATE",[slug]);
    if (!rows.length) throw new PublicationError(409,"Esta ficha no está guardada en la base de datos; no se puede cambiar desde aquí.");
    if (!rows[0].published) throw new PublicationError(409,"Este anuncio ya está oculto. Actualiza la página.");
    if (action === "confirm") {
      // Confirming is not an edit of the listing, so its update date stays as it was.
      await connection.execute("UPDATE properties SET availability_confirmed_at=CURRENT_TIMESTAMP,updated_at=updated_at WHERE slug=?",[slug]);
    } else {
      // Listings written in the site's code would keep showing from there; a developer retires them.
      if (getCuratedRentalBySlug(slug)) throw new PublicationError(409,"Esta ficha está cargada en el código del sitio. Pide a desarrollo que la retire.");
      await connection.execute("UPDATE properties SET published=0 WHERE slug=?",[slug]);
      await connection.execute(`UPDATE client_account_properties SET status='rented' WHERE property_slug=? AND status<>'closed'${accountId ? " AND account_id=?" : ""}`,accountId ? [slug,accountId] : [slug]);
    }
    return {slug,action};
  });
}

// "Volver a publicar": shown again right away (no admin review since 2026-12). The request is kept,
// already approved, so /admin/solicitudes still lists who brought a listing back. Its texts were
// already public, so there is nothing new to check for vulgar words.
export async function requestListingRepublish(accountId:string,slug:string) {
  return withTransaction(async connection=>{
    const [rows]=await connection.execute<RowDataPacket[]>(
      `SELECT cap.id AS link_id,cap.status,p.published,p.title,p.zone,p.price,p.currency,p.images,p.whatsapp,p.availability_confirmed_at,ca.display_name,ca.email
         FROM client_account_properties cap
         JOIN properties p ON p.slug=cap.property_slug
         JOIN client_accounts ca ON ca.id=cap.account_id AND ca.kind='owner' AND ca.status='active'
        WHERE cap.account_id=? AND cap.property_slug=? AND cap.status<>'closed' FOR UPDATE`,[accountId,slug]);
    if (!rows.length) throw new PublicationError(403,"No tienes permiso para cambiar este anuncio.");
    const row=rows[0];
    const publish=async (requestId:string)=>{
      await connection.execute("UPDATE properties SET published=1,availability_confirmed_at=CURRENT_TIMESTAMP WHERE slug=?",[slug]);
      await connection.execute("UPDATE client_account_properties SET status='active' WHERE id=?",[row.link_id]);
      await connection.execute("UPDATE publication_requests SET status='approved',reviewed_by='auto',review_reason=?,reviewed_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending_review'",["Vuelto a publicar por el dueño.",requestId]);
      await connection.execute("INSERT INTO publication_review_audit (request_id,admin_user,decision,reason) VALUES (?,?,?,?)",[requestId,"auto","approved","Vuelto a publicar por el dueño."]);
      return {requestId,status:"approved"};
    };
    if (row.status === "review") {
      // Sent before reviews were dropped: publish that waiting request now.
      const [pending]=await connection.execute<RowDataPacket[]>("SELECT id FROM publication_requests WHERE account_id=? AND property_slug=? AND status='pending_review' ORDER BY created_at DESC LIMIT 1",[accountId,slug]);
      if (pending[0]?.id) return publish(pending[0].id as string);
    } else if (row.published) throw new PublicationError(409,"Tu anuncio ya está publicado.");
    const id=`publication_${randomUUID().replaceAll("-","").slice(0,24)}`;
    const images=parseDbJson<unknown>(row.images);
    const payload:Omit<PublicationRequest,"id"|"accountId"|"status"|"createdAt">={
      kind:"republish",accountEmail:row.email ?? "",contactName:row.display_name,whatsapp:row.whatsapp ?? "",
      sourceText:`El propietario pidió volver a publicar «${row.title}».`,photos:[],
      listing:{title:row.title,zone:row.zone,price:Number(row.price),currency:row.currency,
        images:Array.isArray(images) ? images.filter((image):image is string=>typeof image === "string").slice(0,15) : [],
        previousStatus:row.status,availabilityConfirmedAt:row.availability_confirmed_at ? new Date(row.availability_confirmed_at).toISOString() : null},
    };
    await connection.execute("INSERT INTO publication_requests (id,account_id,idempotency_key,payload,property_slug) VALUES (?,?,?,?,?)",[id,accountId,`republish_${id.slice(12)}`,JSON.stringify(payload),slug]);
    return publish(id);
  });
}

// "Verificar ubicación": the owner's own point replaces the approximate one and the listing says
// "Ubicación confirmada por el dueño". No new review; the update date stays as it was.
// Only listings with reviewed conditions (rental_details) can store the confirmation.
export async function confirmListingLocation(accountId:string,slug:string,point:{lat:number;lng:number}) {
  return withTransaction(async connection=>{
    const [links]=await connection.execute<RowDataPacket[]>("SELECT id FROM client_account_properties WHERE account_id=? AND property_slug=? AND status<>'closed' FOR UPDATE",[accountId,slug]);
    if (!links.length) throw new PublicationError(403,"No tienes permiso para cambiar este anuncio.");
    const [rows]=await connection.execute<RowDataPacket[]>("SELECT rental_details,map_url FROM properties WHERE slug=? FOR UPDATE",[slug]);
    if (!rows.length) throw new PublicationError(404,"Anuncio no encontrado.");
    if (!rows[0].rental_details) throw new PublicationError(409,"Este anuncio todavía no puede confirmar su ubicación desde aquí. Escríbenos por WhatsApp y lo hacemos contigo.");
    const confirmedAt=new Date().toISOString();
    const mapUrl=isGeneratedMapUrl(rows[0].map_url) ? (rows[0].map_url ? generatedMapUrl(point) : null) : rows[0].map_url;
    await connection.execute(
      "UPDATE properties SET coordinates=?,map_url=?,rental_details=JSON_SET(rental_details,'$.locationConfirmedAt',?),updated_at=updated_at WHERE slug=?",
      [JSON.stringify(point),mapUrl,confirmedAt,slug],
    );
    return {slug,locationConfirmedAt:confirmedAt};
  });
}

// Administrator's fix of a published listing's zone and map point. A moved point is no longer the
// one the owner confirmed, so "Ubicación confirmada por el dueño" goes away.
export async function updateListingPlace(slug:string,zone:string,point:{lat:number;lng:number}) {
  return withTransaction(async connection=>{
    const [rows]=await connection.execute<RowDataPacket[]>("SELECT coordinates,map_url,rental_details FROM properties WHERE slug=? FOR UPDATE",[slug]);
    if (!rows.length) throw new PublicationError(404,"Este anuncio no está en la base de datos; se edita en el código del sitio.");
    const current=parseDbJson<{lat:number;lng:number}>(rows[0].coordinates);
    const moved=!current || current.lat !== point.lat || current.lng !== point.lng;
    const mapUrl=moved && isGeneratedMapUrl(rows[0].map_url) ? (rows[0].map_url ? generatedMapUrl(point) : null) : rows[0].map_url;
    let details=rows[0].rental_details ? parseDbJson<Record<string,unknown>>(rows[0].rental_details) : null;
    if (details) {
      details={...details,zone};
      if (moved) delete details.locationConfirmedAt;
    }
    await connection.execute("UPDATE properties SET zone=?,coordinates=?,map_url=?,rental_details=?,updated_at=updated_at WHERE slug=?",[zone,JSON.stringify(point),mapUrl,details ? JSON.stringify(details) : rows[0].rental_details,slug]);
    return {slug,zone,point};
  });
}

// A request its owner can open in /publicar to fix and send again ("Corregir y reenviar").
export async function ownerCorrectableRequest(accountId:string,id:string) {
  const record=await databaseRequest(id);
  if (!record || record.accountId !== accountId || record.kind === "republish" || !correctableRequestStatuses.includes(record.status)) return null;
  const details=parsePublicationDetails(record.details);
  return details ? {record,details} : null;
}

// Photos of the owner's own request while it waits for a correction. Same bytes the admin reviewed.
export async function readOwnerRequestPhoto(accountId:string,id:string,filename:string) {
  return queryOne<{bytes:Buffer;content_type:string}>(
    `SELECT f.original_data AS bytes,f.content_type FROM publication_photos f
       JOIN publication_requests r ON r.id=f.request_id AND r.account_id=:accountId AND r.status IN ('changes_requested','rejected')
      WHERE f.request_id=:id AND f.filename=:filename LIMIT 1`,{accountId,id,filename});
}

// Photos of an owner's own listing, also while it is hidden from the public.
export async function readOwnerPhoto(accountId:string,id:string,filename:string) {
  return queryOne<{bytes:Buffer}>(
    `SELECT f.public_data AS bytes FROM publication_photos f
       JOIN publication_requests r ON r.id=f.request_id AND r.status='approved'
       JOIN client_account_properties cap ON cap.property_slug=r.property_slug AND cap.account_id=:accountId AND cap.status<>'closed'
      WHERE f.request_id=:id AND f.filename=:filename AND f.public_data IS NOT NULL LIMIT 1`,{accountId,id,filename});
}
