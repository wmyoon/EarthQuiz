#!/usr/bin/env node
// Two places that share an island are each drawn with the whole of it, the other's part in grey, as Cyprus is
// (WM, 27 Dec 2026): Sint Maarten and Saint Martin.
//
// scripts/build-outlines.py gives each place its own land. This joins the two along the border they share: in each
// file `polygons` becomes the whole island (with the place's own islets, as before) and `counted` the place's own
// land, which is what `polygons` was. The lines themselves are untouched, so both keep the coast and the border they
// had. Run it after build-outlines.py; safe to run again.
//
//   node scripts/share-island-outlines.mjs
//
// Writes public/data/outlines/{ID}.json for the places below, and public/data/outlines.json. The format is described
// in src/data/outlines.ts.
import fs from 'node:fs';
import path from 'node:path';

const DATA = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../public/data');
/** Each pair has one island between them, and no third place on it. */
const PAIRS = [['SXM', 'MAF']];

/** A place's own land: `counted` once this has run, `polygons` before. */
const own = (file) => file.counted ?? file.polygons;
/** A ring the other way round: its lines in the opposite order, each run the opposite way. */
const turned = (ring) => [...ring].reverse().map(([text, reversed]) => (reversed ? [text] : [text, 1]));
/** A ring from just after one of its lines, round to just before it. */
const without = (ring, text) => {
  const at = ring.findIndex((line) => line[0] === text);
  return [...ring.slice(at + 1), ...ring.slice(0, at)];
};

/** The two places' own land, with every piece of one that borders a piece of the other joined to it. */
const share = (a, b) => {
  const [landA, landB] = [own(a), own(b)];
  const [wholeA, wholeB] = [[...landA], [...landB]];
  let joined = 0;
  landA.forEach((pieceA, i) => {
    const j = landB.findIndex((pieceB) => pieceB[0].some((line) => pieceA[0].some((other) => other[0] === line[0])));
    if (j < 0) return; // an islet of its own
    const pieceB = landB[j];
    const border = pieceA[0].filter((line) => pieceB[0].some((other) => other[0] === line[0]));
    // One stretch of border between the two pieces, and no lake in either: anything else needs more than this does.
    if (border.length !== 1 || pieceA.length !== 1 || pieceB.length !== 1) throw new Error(`${a.id} and ${b.id}: piece ${i} and piece ${j} don't meet along one line`);
    const [text, reversed] = border[0];
    // Two neighbours that run the same way round follow their border in opposite directions.
    const sameWay = Boolean(pieceB[0].find((line) => line[0] === text)[1]) !== Boolean(reversed);
    const island = [[...without(pieceA[0], text), ...without(sameWay ? pieceB[0] : turned(pieceB[0]), text)]];
    wholeA[i] = island;
    wholeB[j] = island;
    joined += 1;
  });
  if (!joined) throw new Error(`${a.id} and ${b.id} share no line`);
  const file = ({ id, near, away }, polygons, counted) => ({ id, near, polygons, counted, ...(away ? { away } : {}) });
  return [file(a, wholeA, landA), file(b, wholeB, landB)];
};

const all = JSON.parse(fs.readFileSync(path.join(DATA, 'outlines.json'), 'utf8'));
for (const pair of PAIRS) {
  for (const file of share(all[pair[0]], all[pair[1]])) {
    all[file.id] = file;
    fs.writeFileSync(path.join(DATA, 'outlines', `${file.id}.json`), JSON.stringify(file));
    console.log(`${file.id}: ${file.polygons.length} pieces drawn, ${file.polygons.filter((piece, i) => piece !== file.counted[i]).length} of them shared with ${pair.find((id) => id !== file.id)}`);
  }
}
fs.writeFileSync(path.join(DATA, 'outlines.json'), JSON.stringify(all));
