// Adds to the list of days the Daily has already asked (src/engine/dailyRecord.json), which the app and the server
// read in place of working those days out again. README, "The Daily's questions".
//
//   npx tsx scripts/build-daily-record.ts              # through a week from today
//   npx tsx scripts/build-daily-record.ts --through 2027-02-01
//   npx tsx scripts/build-daily-record.ts --live refs/remotes/origin/staging
//
// Run it when the unit tests ask for it: they fail when a change to the places' data changes what the draw reads
// (a population, an area across 2,500 km², a capital, a place added). Run `git fetch origin` first.
//
// What it does. The live site is the measure of what was asked: its list (`--live`, by default origin/master) and,
// for the days after that list's last, its data. So the days from the live list's last one to a week from today are
// drawn with the LIVE data, whatever this folder's data says, and added; the list is then marked with this folder's
// data, which draws every day after it. The week is for the phones that take a few days to get the new copy: until
// it is over, old copies and new ones draw the same five.
//
// A day once listed is never changed. Run it again at any time; if the release that carries a change to the data
// comes more than a week after this was run, run it again on the release branch, or the days in between are drawn
// afresh for the copies that update (what every change to the data did before there was a list).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Scope } from '../src/api/contract.ts';
import type { DailyRecord } from '../src/engine/daily.ts';
import { isDayText, shiftDay, utcDayOf } from '../src/lib/days.ts';
import { REGISTRY_FILES, registryFromBytes } from './answer-keys.ts';
import { emptyRecord, extendRecord, lastDayOf, RECORD_PATH, RECORD_SCOPES, recordText, WEEK_TO_COME } from './daily-record.ts';

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : undefined;
};
const ref = option('--live') ?? 'refs/remotes/origin/master';
const today = utcDayOf(Date.now());
const through = option('--through') ?? shiftDay(today, WEEK_TO_COME);
if (!isDayText(through)) {
  console.error(`--through takes a day, YYYY-MM-DD; got "${through}".`);
  process.exit(1);
}

const fromGit = (file: string): Buffer | null => {
  try {
    return execFileSync('git', ['show', `${ref}:${file}`], { maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
};
const liveLists = fromGit(RECORD_PATH);
const liveRecord = liveLists ? (JSON.parse(liveLists.toString('utf8')) as Record<Scope, DailyRecord>) : null;
const nowRecord = JSON.parse(fs.readFileSync(path.resolve(RECORD_PATH), 'utf8')) as Record<Scope, DailyRecord>;
const commit = execFileSync('git', ['log', '-1', '--format=%h, %cd', '--date=short', ref]).toString().trim();
console.log(`The live site: ${ref} (${commit})${liveRecord ? '' : ', which has no list yet'}. Listing through ${through}.`);

const out = {} as Record<Scope, DailyRecord>;
for (const scope of RECORD_SCOPES) {
  const file = `public/data/${REGISTRY_FILES[scope]}`;
  const liveBytes = fromGit(file);
  if (!liveBytes) {
    console.error(`${ref} has no ${file}. Run "git fetch origin", or name the live site's branch with --live.`);
    process.exit(1);
  }
  const result = extendRecord(
    scope,
    { list: liveRecord?.[scope] ?? emptyRecord(), units: registryFromBytes(scope, liveBytes).units },
    { list: nowRecord[scope] ?? emptyRecord(), units: registryFromBytes(scope, fs.readFileSync(path.resolve(file))).units },
    through,
  );
  out[scope] = result.list;
  const last = lastDayOf(result.list);
  console.log(
    `  ${scope}: ${result.list.days.length} days, ${result.list.from} to ${last} (${result.added} added). ` +
      (result.dataChanged ? `This folder's data draws differently from the live site's: it draws the days after ${last}.` : 'The data draws as the live site\'s does.'),
  );
}
fs.writeFileSync(path.resolve(RECORD_PATH), recordText(out));
console.log(`Wrote ${RECORD_PATH}. Commit it with the change that needed it.`);
