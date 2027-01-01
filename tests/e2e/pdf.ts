/**
 * Pages d'un PDF de rapport (poppler) : nombre de pages et format, texte page par page, et pied de
 * page à l'abri sur l'image de chaque page (F19). Partagé par la vérification de bout en bout
 * (`rapportsPrint`) et les preuves des rapports (`scripts/territoire-proofs.ts`, lot 3).
 */
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** Nombre de pages et `/MediaBox` de chaque page d'un PDF (Chromium : dictionnaires de page en clair). */
export function pdfPages(pdf: Buffer) {
  const s = pdf.toString("latin1");
  return {
    pages: (s.match(/\/Type\s*\/Page(?![a-z])/g) ?? []).length,
    boxes: [...s.matchAll(/\/MediaBox\s*\[([^\]]*)\]/g)].map((m) => m[1].trim().split(/\s+/).map(Number).join(" ")),
  };
}

/** poppler (`pdftotext`, `pdftoppm`, `pdfimages`) : requis par `rapportsPrint` et les preuves des rapports ; son absence y est un échec. */
export const POPPLER = ["pdftotext", "pdftoppm", "pdfimages"].every((tool) => {
  try {
    execFileSync(tool, ["-v"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
});

/** Texte de chaque page d'un PDF (poppler, `pdftotext`), page par page. */
export function pdfTexts(file: string, pages: number): string[] {
  return Array.from({ length: pages }, (_, i) => execFileSync("pdftotext", ["-f", String(i + 1), "-l", String(i + 1), "-layout", file, "-"], { encoding: "utf8" }));
}

/**
 * Pied de page à l'abri, page par page (F19), sur les images des pages (`pdftoppm`, 100 dpi, gris) et
 * les boîtes des mots (`pdftotext -bbox`) : la ligne du pied (la dernière qui commence par « Démo »)
 * est la seule chose dans la bande qui va de 20 pt au-dessus d'elle au bas de la page ; aucun autre
 * mot ne descend sous son haut. Rend, par page, le défaut trouvé (vide : page saine).
 */
export function footerClear(file: string, dir: string, pages: number): string[] {
  const html = execFileSync("pdftotext", ["-bbox", file, "-"], { encoding: "utf8" });
  const pageHtml = html.split(/<page /).slice(1);
  execFileSync("pdftoppm", ["-r", "100", "-gray", file, join(dir, "page")]);
  const images = readdirSync(dir).filter((f) => f.startsWith("page") && f.endsWith(".pgm")).sort();
  const DPI = 100 / 72;
  return Array.from({ length: pages }, (_, i) => {
    const words = [...(pageHtml[i] ?? "").matchAll(/<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)<\/word>/g)].map((m) => ({
      x0: +m[1],
      y0: +m[2],
      x1: +m[3],
      y1: +m[4],
      w: m[5],
    }));
    const starts = words.filter((w) => w.w === "Démo");
    if (!starts.length) return "pied de page absent";
    const line = starts.reduce((a, c) => (c.y0 > a.y0 ? c : a)).y0;
    const foot = words.filter((w) => Math.abs(w.y0 - line) < 1.5);
    const top = Math.min(...foot.map((w) => w.y0));
    const bottom = Math.max(...foot.map((w) => w.y1));
    const under = words.filter((w) => !foot.includes(w) && w.y1 > top);
    if (under.length) return `mots sous le haut du pied : ${under.map((w) => w.w).join(" ")}`;
    // image : rien de sombre entre 20 pt au-dessus du pied et le bas, hors de la ligne du pied
    const img = readFileSync(join(dir, images[i]));
    const head = /^P5\s+(\d+)\s+(\d+)\s+255\s/.exec(img.toString("latin1", 0, 40));
    if (!head) return "image illisible";
    const [W, H] = [+head[1], +head[2]];
    const data = img.subarray(head[0].length);
    const yA = Math.floor((top - 20) * DPI);
    const [fA, fB] = [Math.floor((top - 1) * DPI), Math.ceil((bottom + 1) * DPI)];
    let dark = 0;
    let first = -1;
    for (let y = Math.max(0, yA); y < H; y++) {
      if (y >= fA && y <= fB) continue;
      for (let x = 0; x < W; x++)
        if (data[y * W + x] < 200) {
          dark++;
          if (first < 0) first = y;
        }
    }
    return dark ? `${dark} pixels sombres dans la bande du pied (première rangée à ${(first / DPI).toFixed(1)} pt, pied ${top.toFixed(1)}–${bottom.toFixed(1)} pt)` : "";
  });
}

/** Page (1, 2…) de chaque image 1600 × 900 d'un PDF (`pdfimages -list`). */
export const figurePages = (file: string) =>
  execFileSync("pdfimages", ["-list", file], { encoding: "utf8" })
    .split("\n")
    .slice(2)
    .map((l) => /^\s*(\d+)\s+\d+\s+image\s+1600\s+900\b/.exec(l))
    .filter((m) => m !== null)
    .map((m) => Number(m![1]));
