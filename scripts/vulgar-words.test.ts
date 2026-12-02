import assert from "node:assert/strict";
import test from "node:test";
import { findVulgarInFields, findVulgarWord } from "../src/lib/vulgar-words";

test("finds vulgar words, also disguised", () => {
  for (const [text, word] of [
    ["Depa lindo, nada de cojudeces", "cojudeces"],
    ["Que mierda de vecinos", "mierda"],
    ["vergaaa que barato", "vergaaa"],
    ["m1erda", "m1erda"],
    ["no seas p.u.t.o", "p.u.t.o"],
    ["CARAJO", "CARAJO"],
    ["Huevón el que no alquila", "Huevón"],
    ["qué coño", "coño"],
    ["hdp", "hdp"],
  ] as const) assert.equal(findVulgarWord(text), word, text);
});

test("leaves normal rental texts alone", () => {
  for (const text of [
    "Computadora y escritorio incluidos, sin disputas con el vecino.",
    "Casa en Equipetrol con techo de paja y churrasquera, cono de helado gratis.",
    "Calle Concepción, zona Pampa de la Isla, frente al colegio. Garantía 2 meses.",
    "Departamento de 3 dormitorios, carro entra al garaje, pago retrasado no se acepta.",
    "Monoambiente cerca de la UAGRM, ideal estudiantes. Precio Bs 1.500",
    "Cocina americana, pijama party prohibida 😅",
  ]) assert.equal(findVulgarWord(text), null, text);
});

test("says which field has the word", () => {
  const match = findVulgarInFields({ title: "Casa linda", description: "sin pendejadas" });
  assert.equal(match?.field, "description");
  assert.match(match!.message, /«pendejadas» en la descripción/);
});
