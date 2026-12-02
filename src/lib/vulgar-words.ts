// Listings publish without an admin review, as long as their texts have nothing vulgar.
// A vulgar word blocks the envío and the form says which word to change.
// Whole words only: "computadora" or "disputa" never match "puta".

// Roots in Spanish as written in Bolivia, without accents. Each also matches its usual endings
// (plural, feminine, -ito, -azo…), after letters repeated for emphasis are collapsed.
const roots = [
  "puta", "puto", "putamadre", "putisima", "putisimo", "puteada", "putear",
  "mierda", "mierdero", "mierdoso",
  "carajo", "carajazo",
  "cojudo", "cojuda", "cojudez", "cojudeces", "cojudear",
  "pendejo", "pendeja", "pendejada",
  "verga", "vergazo", "vergudo",
  "pinga", "pingudo", "chupapinga",
  "huevon", "huevona", "huevonada", "weon", "wevon", "guevon", "webon",
  "chucha", "chuchamadre", "chuchatumadre", "conchudo", "conchuda", "conchatumadre", "conchesumadre",
  "cabron", "cabrona", "cabronazo",
  "joder", "jodete", "jodido", "jodida", "jodan", "jodas",
  "cono", "culo", "culero", "culera", "culiao", "culiado", "culear",
  "marica", "maricon", "maricona", "maraco", "mariconada",
  "boludo", "boluda", "pelotudo", "pelotuda",
  "mamaguevo", "mamahuevo", "mamahuevos", "mamon", "mamona",
  "zorra", "zorras", "prostituta", "ramera",
  "tetona", "pija", "pajero", "pajera",
  "imbecil", "idiota", "estupido", "estupida", "tarado",
  "hdp", "hdpm", "ctm", "ptm", "csm", "lpm", "lpmqtp", "mrd", "qlo",
];

// Common words that a root ending would otherwise catch.
// ("paja" is a straw roof in the Oriente and "teta" too ambiguous, so neither is a root.)
const allowed = new Set(["pijama", "pijamas"]);

const endings = ["", "s", "a", "as", "o", "os", "ito", "ita", "itos", "itas", "azo", "azos", "ada", "adas", "ote", "otes", "es"];

const collapse = (word: string) => word.replace(/(.)\1+/g, "$1");
const blocked = new Set<string>();
for (const root of roots) for (const ending of endings) {
  const word = collapse(root + ending);
  if (!allowed.has(word)) blocked.add(word);
}
// Accents are removed before comparing, so "coño" becomes "cono": keep it only when written with ñ.
blocked.delete("cono");
blocked.delete("conos");

const leet: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s" };

function normalize(text: string) {
  return text.toLowerCase().replace(/[013457@$]/g, (char) => leet[char] ?? char);
}

function plain(word: string) {
  return collapse(word.replace(/ñ/g, "\u0000").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\u0000/g, "ñ"));
}

function isBlocked(word: string) {
  const value = plain(word);
  if (!value) return false;
  if (value === "coño" || value === "coños") return true;
  const asN = value.replace(/ñ/g, "n");
  return blocked.has(asN);
}

/** The first vulgar word in a text, as the person wrote it, or null. */
export function findVulgarWord(text: string): string | null {
  if (!text) return null;
  const source = normalize(text);
  // Words: letters (and leet digits already turned into letters).
  const tokens = [...source.matchAll(/[a-záéíóúüñ]+/gi)];
  for (const token of tokens) {
    if (isBlocked(token[0])) return text.slice(token.index!, token.index! + token[0].length);
  }
  // Letters split on purpose: "p.u.t.a", "p u t a", "m-i-e-r-d-a".
  for (const match of source.matchAll(/(?:^|[^a-záéíóúüñ])((?:[a-záéíóúüñ][\s.\-_*·,]+){2,}[a-záéíóúüñ])(?![a-záéíóúüñ])/gi)) {
    const joined = match[1].replace(/[^a-záéíóúüñ]/gi, "");
    if (isBlocked(joined)) return match[1].trim();
  }
  return null;
}

export const vulgarFieldLabels: Record<string, string> = {
  title: "el título",
  description: "la descripción",
  zone: "la zona",
  address: "la dirección",
  contactName: "el nombre",
  ownerName: "el nombre",
  guarantee: "la garantía",
  businessUse: "el rubro permitido",
  parkingNote: "la nota del parqueo",
  mediaNote: "la nota de fotos y videos",
  shortDescription: "la descripción corta",
  longDescription: "la descripción",
  requirements: "los requisitos",
};

export type VulgarMatch = { field: string; word: string; message: string };

export function vulgarMessage(word: string, field?: string) {
  const where = field && vulgarFieldLabels[field] ? ` en ${vulgarFieldLabels[field]}` : "";
  return `No se permiten palabras vulgares. Cambia «${word}»${where} para poder publicar.`;
}

/** Checks every text field of a form or listing (strings and lists of strings). */
export function findVulgarInFields(fields: Record<string, unknown>): VulgarMatch | null {
  for (const [field, value] of Object.entries(fields)) {
    const texts = typeof value === "string" ? [value] : Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
    for (const text of texts) {
      const word = findVulgarWord(text);
      if (word) return { field, word, message: vulgarMessage(word, field) };
    }
  }
  return null;
}
