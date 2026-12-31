// Décodage des géométries GeoPackage (en-tête GP, enveloppe, WKB), sans GDAL.

/** Point d'une géométrie GeoPackage MULTIPOINT ou POINT : le premier point [x, y]. */
export function gpkgFirstPoint(buf: Uint8Array): [number, number] {
  if (buf[0] !== 0x47 || buf[1] !== 0x50) throw new Error("Géométrie GPKG invalide");
  const env = [0, 32, 48, 48, 64][(buf[3] >> 1) & 7];
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let o = 8 + env;
  let le = buf[o] === 1;
  let type = dv.getUint32(o + 1, le) % 1000;
  if (type === 4) {
    if (dv.getUint32(o + 5, le) < 1) throw new Error("MULTIPOINT vide");
    o += 9;
    le = buf[o] === 1;
    type = dv.getUint32(o + 1, le) % 1000;
  }
  if (type !== 1) throw new Error(`Type WKB inattendu : ${type}`);
  return [dv.getFloat64(o + 5, le), dv.getFloat64(o + 13, le)];
}
