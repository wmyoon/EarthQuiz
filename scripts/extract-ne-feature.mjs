#!/usr/bin/env node
// Extracts one Natural Earth Admin 0 feature from the shapefile (.shp + .dbf) into a small GeoJSON file,
// with no GIS tools needed. Used for Antarctica, which the registry leaves out (it would stretch the flat
// map) but the globe draws as land (WM, 7 Dec 2026).
//
//   node scripts/extract-ne-feature.mjs <ne_10m_admin_0_countries.shp> <….dbf> <out.geojson> [ADM0_A3]
//
// Natural Earth is public domain. Version used: 5.1.1 (10m).
import fs from 'node:fs';

const [shpPath, dbfPath, outPath, code = 'ATA'] = process.argv.slice(2);
if (!shpPath || !dbfPath || !outPath) {
  console.error('usage: node scripts/extract-ne-feature.mjs <shp> <dbf> <out.geojson> [ADM0_A3]');
  process.exit(1);
}

// dBase table: find the record whose ADM0_A3 is the code.
const dbf = fs.readFileSync(dbfPath);
const recordCount = dbf.readUInt32LE(4);
const headerLength = dbf.readUInt16LE(8);
const recordLength = dbf.readUInt16LE(10);
const fields = [];
for (let o = 32; dbf[o] !== 0x0d; o += 32) {
  fields.push({ name: dbf.toString('latin1', o, o + 11).replace(/\0.*$/, ''), length: dbf[o + 16] });
}
const rowAt = (i) => {
  const row = {};
  let p = headerLength + i * recordLength + 1;
  for (const f of fields) {
    row[f.name] = dbf.toString('utf8', p, p + f.length).replace(/\0+$/, '').trim();
    p += f.length;
  }
  return row;
};
let index = -1;
let props = null;
for (let i = 0; i < recordCount && index < 0; i += 1) {
  const row = rowAt(i);
  if (row.ADM0_A3 === code) {
    index = i;
    props = row;
  }
}
if (index < 0) throw new Error(`${code} not found`);

// Shapefile: walk to that record and read its polygon (type 5).
const shp = fs.readFileSync(shpPath);
let offset = 100;
let geometry = null;
for (let record = 0; offset < shp.length; record += 1) {
  const contentLength = shp.readUInt32BE(offset + 4) * 2;
  const c = offset + 8;
  if (record === index) {
    if (shp.readInt32LE(c) !== 5) throw new Error('not a polygon');
    const numParts = shp.readInt32LE(c + 36);
    const numPoints = shp.readInt32LE(c + 40);
    const starts = Array.from({ length: numParts }, (_, i) => shp.readInt32LE(c + 44 + i * 4));
    const points = c + 44 + numParts * 4;
    const rings = starts.map((start, i) => {
      const end = i + 1 < numParts ? starts[i + 1] : numPoints;
      const ring = [];
      for (let k = start; k < end; k += 1) {
        ring.push([Math.round(shp.readDoubleLE(points + k * 16) * 1e5) / 1e5, Math.round(shp.readDoubleLE(points + k * 16 + 8) * 1e5) / 1e5]);
      }
      return ring;
    });
    // Shapefile outer rings are clockwise and holes counter-clockwise; GeoJSON wants the opposite.
    const clockwise = (r) => r.reduce((s, [x1, y1], i) => s + (r[(i + 1) % r.length][0] - x1) * (r[(i + 1) % r.length][1] + y1), 0) > 0;
    const polygons = [];
    for (const ring of rings) {
      if (clockwise(ring)) polygons.push([ring.reverse()]);
      else if (polygons.length) polygons[polygons.length - 1].push(ring.reverse());
    }
    geometry = { type: 'MultiPolygon', coordinates: polygons };
    break;
  }
  offset = c + contentLength;
}

fs.writeFileSync(
  outPath,
  JSON.stringify({
    type: 'FeatureCollection',
    source: 'Natural Earth 10m Admin 0 Countries 5.1.1 (public domain), extracted by scripts/extract-ne-feature.mjs',
    features: [{ type: 'Feature', properties: { ADM0_A3: props.ADM0_A3, NAME_EN: props.NAME_EN }, geometry }],
  }),
);
console.log(`${props.NAME_EN} (${code}): ${geometry.coordinates.length} polygons, ${geometry.coordinates.flat(2).length} points`);
