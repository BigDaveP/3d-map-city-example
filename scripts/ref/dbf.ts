// Lecture d'une table DBF (dBase III, UTF-8), écrite à la main : fichier non fiable, simple analyse.
import { readFileSync } from "node:fs";

/** Table DBF → lignes { champ: valeur }, sans les enregistrements supprimés. */
export function readDbf(file: string): Record<string, string>[] {
  const b = readFileSync(file);
  const n = b.readUInt32LE(4);
  const header = b.readUInt16LE(8);
  const size = b.readUInt16LE(10);
  const fields: { name: string; len: number }[] = [];
  for (let o = 32; b[o] !== 0x0d; o += 32) fields.push({ name: b.toString("latin1", o, o + 11).replace(/\0.*$/s, ""), len: b[o + 16] });
  const rows: Record<string, string>[] = [];
  for (let k = 0; k < n; k++) {
    let o = header + k * size;
    if (b[o] === 0x2a) continue; // enregistrement supprimé
    o++;
    const row: Record<string, string> = {};
    for (const f of fields) {
      row[f.name] = b.toString("utf8", o, o + f.len).trim();
      o += f.len;
    }
    rows.push(row);
  }
  return rows;
}

/** Domaine de valeurs du MAMH (champs CODE, DESCRIPTIO) → code : description. */
export const domaine = (file: string) => new Map(readDbf(file).map((r) => [r.CODE, r.DESCRIPTIO]));
