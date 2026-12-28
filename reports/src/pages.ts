// The pages, as HTML. Plain links and forms: they work without the script, which only adds live updates and
// the chart's read-out.
import { addDays, mondayOf } from '../../server/time';
import { DAY_EDGES, GAME_NAMES, TIME_EDGES, type DeviceClass, type GameMode, type HelpPage, type LoadName, type NextStep, type Press, type ScreenName, type SystemKind, type WayIn } from '../../src/api/contract';
import type { Problem } from '../../src/beta/noticed';
import { CHARACTER_LEVEL_LABEL } from '../../src/engine/characters';
import { CHOICE_LEVEL_LABEL } from '../../src/engine/choice';
import { FLIGHT_LEVEL_LABEL } from '../../src/engine/flight';
import { regionLabel, TIER_LABEL } from '../../src/engine/pinpoint';
import { MARK_MAX } from '../../src/engine/scoring';
import { OUTLINE_LEVEL_LABEL } from '../../src/engine/silhouette';
import type { Account, AccountRow, Attention, EarlyError, Entry, ErrorDetail, ErrorGroup, Feedback, Measure, MeasureKey, Overview, PlaceTally, Questions, Reported, Reporter, RoundDetail, Said, SignUps, Tally } from './data';
import { daysBack, DELETE_UNSEEN_DAYS, FEWEST_LISTED, middleBand, times, TOTALS_KEPT_MS } from './data';
import { html, Raw, type Content } from './html';
import { placeFact, placeName } from './places';

// The games are the app's own list (GAME_NAMES): this site had one of its own, which called Quick Pick `choice` when its
// rounds say `nameit`, and never heard of Capital Flight. A game's "?" is its How to play; the other help pages
// are named here, and one added to the app's HELP_PAGES without a name here doesn't compile.
const OTHER_HELP: Record<Exclude<HelpPage, GameMode>, string> = {
  policy: 'Data policy', 'nameit-xp': 'Why? (Quick Pick XP)', passport: 'How it works (Passport)', progress: 'Progress and data', learn: 'About the data (Learn)', globe: 'How to use the globe',
};
/** Where a Data policy was opened from, as the app says it (src/beta/policy.ts): `awards` is Settings, by the name it had on Results. */
const POLICY_FROM: Record<string, string> = { welcome: 'the join window', changed: 'the beta update window', awards: 'Settings', link: 'a link or its own address' };
const KINDS: Record<string, string> = { outline: 'Outline', location: 'Location', capital: 'Capital', population: 'Population', area: 'Area', chineseName: 'Chinese name' };
const label = (map: Record<string, string>, key: string): string => (Object.hasOwn(map, key) ? map[key] : key || '(unknown)');
/** A name the app no longer sends, or doesn't send yet, is shown as it came. */
export const game = (mode: string): string => label(GAME_NAMES, mode);
const help = (what: string): string => (Object.hasOwn(GAME_NAMES, what) ? `How to play (${game(what)})` : label(OTHER_HELP, what));

// What a round, a visit and an error say from version 3 of the beta text (WM, 23 Dec 2026). Each list is typed by the
// app's own, so one added there without its words here doesn't compile.
const DEVICES: Record<DeviceClass, string> = { small: 'small phone', phone: 'phone', tablet: 'tablet', desktop: 'desktop' };
const deviceWord = (device: string): string => (device ? label(DEVICES, device) : '');
const SYSTEMS: Record<SystemKind, string> = { ios: 'iPhone or iPad', android: 'Android', mac: 'Mac', windows: 'Windows', other: 'another system' };
const SCREENS: Record<Exclude<ScreenName, GameMode>, string> = {
  home: 'Home', games: 'Games', learn: 'Learn', passport: 'Passport', results: 'Results', history: 'Daily History', settings: 'Settings', policy: 'Data policy', boards: 'Leagues', league: 'a league', invitation: 'an invitation',
};
const screenWord = (screen: string): string => (Object.hasOwn(GAME_NAMES, screen) ? game(screen) : label(SCREENS, screen));
const NEXT: Record<NextStep, string> = { again: 'played again', practised: 'practised the misses', shared: 'shared', learn: 'opened Learn' };
const PRESSED: Record<Press, string> = {
  league: 'Looked at a league', share: 'Pressed Share on a result', invite: 'Pressed Share or Copy on a league’s invitation', export: 'Exported their progress', import: 'Imported their progress',
};
const CAME: Record<WayIn, string> = { invite: 'by a league’s invitation', shared: 'by a shared result', link: 'by a link on another site' };
const LOADED: Record<LoadName, string> = { app: 'EarthQuiz', map: 'the maps', globe: 'the globe' };
const PROBLEMS: Record<Exclude<Problem, `api-${string}`>, string> = {
  map: 'a map wouldn’t load', 'globe-slow': 'the globe was too slow', 'globe-error': 'the globe broke', 'globe-no-webgl': 'the device can’t draw the globe', 'globe-low-power': 'the device is too weak for the globe',
  save: 'progress couldn’t be saved', 'round-dropped': 'a kept round could no longer be played', 'daily-restarted': 'a Daily had to begin again', reload: 'the page had to load itself again', 'update-stuck': 'an update didn’t take over',
  upright: 'asked to turn the phone upright', 'errors-more': 'more errors than are sent', 'records-lost': 'some records were lost',
};
/** 'api-events-server_error': which request, and what the server said. */
const problemWord = (what: string): string => {
  const [, asked, said] = /^api-([a-z-]+)-([a-z_]+)$/.exec(what) ?? [];
  return asked ? `a request was refused (${asked}: ${said.replace(/_/g, ' ')})` : label(PROBLEMS, what);
};
/** 'zh' is Chinese. One with no name is shown as it came. */
const languageName = (code: string): string => {
  try {
    return new Intl.DisplayNames(['en-GB'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
};
/**
 * A game's difficulties by their codes, as the player sees them named today: Easy, Normal and Hard in every game
 * (28 Dec 2026). The codes are older than the names, and a code may be called differently from one game to the next:
 * Pinpoint's `hard` in the World is Normal, Quick Pick's `easy` is Normal. A round recorded under an earlier name is
 * shown by today's.
 */
const levelNames = (mode: string, map: 'world' | 'china'): Record<string, string> =>
  mode === 'characters'
    ? CHARACTER_LEVEL_LABEL
    : mode === 'silhouette'
      ? OUTLINE_LEVEL_LABEL
      : mode === 'flight'
        ? FLIGHT_LEVEL_LABEL[map]
        : mode === 'pinpoint'
          ? TIER_LABEL[map]
          : mode === 'nameit' && map === 'world'
            ? CHOICE_LEVEL_LABEL
            : {};
/** How a round was set up, in the words the player chose from: 'easy:europe' is "Easy, Europe".
 * One not known here is shown as it came. */
const setupWords = (mode: string, scope: string, setup: string | undefined): string => {
  if (!setup) return '';
  const map = scope === 'china' ? 'china' : 'world';
  const levels = levelNames(mode, map);
  const [first, region] = setup.split(':');
  // Quick Pick asked about one region has no level: the region is all there is.
  const level = Object.hasOwn(levels, first) ? levels[first] : mode === 'nameit' ? regionLabel(first, map) : first;
  return region ? `${level}, ${regionLabel(region, map)}` : level;
};
export const place = (scope: string): string => (scope === 'china' ? '中国' : scope === 'world' ? 'World' : scope);

const date = (day: string, year = false): string =>
  new Date(`${day.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: year ? undefined : 'short', day: 'numeric', month: 'short', year: year ? 'numeric' : undefined, timeZone: 'UTC' });
const clock = (at: string): string => at.slice(11, 16);
const num = (n: number): string => n.toLocaleString('en-GB');
const plural = (n: number, one: string, many = `${one}s`): string => `${num(n)} ${n === 1 ? one : many}`;
const took = (seconds: number | null): string => {
  if (!seconds) return '';
  const s = Math.round(seconds);
  return s < 60 ? `${s} s` : s < 3600 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
};
const person = (name: string): Raw => html`<bdi>${name}</bdi>`;
const daysAgo = (day: string, today: string): number => Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${day.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
/** How long ago, in days: easier to scan down a column than dates are. Past a month it's the date. */
const seen = (day: string, today: string): string => {
  const ago = daysAgo(day, today);
  return ago <= 0 ? 'Today' : ago === 1 ? 'Yesterday' : ago <= 30 ? `${ago} days ago` : date(day, true);
};

// ---- The pieces every page is built from -------------------------------------------------------------
//
// A page leads with its few key figures, large; what supports them sits beneath, small. Nothing is a figure among
// fifteen others of the same size (WM, 22 Dec 2026).

/** A row of figures that head a page: a name, the figure, and a few words about it. */
const stat = (name: string, value: Content, note: Content = null): Raw => html`<div><dt>${name}</dt><dd><span class="figure">${value}</span>${note ? html` <span class="meta">${note}</span>` : null}</dd></div>`;

/**
 * A day's column in a chart of 28 days. Charts are laid out in percentages of their width, not drawn to a fixed size and
 * stretched to fit: that way their labels stay the size of the page's other small text, on a phone and on a desk. A
 * column is round at its top and square at its foot: it runs on below the baseline, where the chart covers it.
 */
const STEP = 100 / 28;
/** `gap`: between two columns, as a percentage of the chart's width. `round`: the corners of a column's top. */
type Columns = { gap: number; round: number };
const WIDE: Columns = { gap: 1.2, round: 3 };
const SMALL: Columns = { gap: 1.4, round: 1.5 };
const column = (i: number, top: number, floor: number, { gap, round }: Columns, name: string): Raw =>
  html`<rect class="${name}" x="${(i * STEP + gap / 2).toFixed(2)}%" y="${top.toFixed(1)}" width="${(STEP - gap).toFixed(2)}%" height="${(floor - top + 4).toFixed(1)}" rx="${round}" />`;
const dayHit = (i: number, height: number): Raw => html`<rect class="hit" x="${(i * STEP).toFixed(2)}%" y="0" width="${STEP.toFixed(2)}%" height="${height}" />`;

type Part = { name: string; n: number };
/**
 * One whole split into its parts, to take in at a glance: a bar with each part's number on it where there's room, and
 * the names beneath. The first part is the one that matters and has the colour; the others are grey. `share`: say each
 * part's percentage too (not for small numbers, where one visit moves it too much).
 */
const split = (parts: Part[], whole: string, share: boolean): Raw => {
  const total = parts.reduce((n, part) => n + part.n, 0);
  if (!total) return html``;
  let from = 0;
  const blocks = parts.map((part, i) => {
    const block = { ...part, slot: i + 1, from, width: (part.n / total) * 100 };
    from += block.width;
    // Room for the number: the bar may be as narrow as a phone, so this goes by its share, not by pixels.
    return { ...block, printed: block.width >= 5 + 4 * num(part.n).length };
  });
  const percent = (n: number): string => `${Math.round((n / total) * 100)}%`;
  return html`<svg class="split" width="100%" height="28" role="img" aria-label="${whole}: ${parts.map((part) => `${part.name} ${num(part.n)}`).join(', ')}.">${blocks.filter((b) => b.n).map(
    (b) => html`<rect class="p${b.slot}" x="${b.from.toFixed(2)}%" width="${b.width.toFixed(2)}%" height="28" rx="4"><title>${b.name}: ${num(b.n)} of ${num(total)}${share ? ` (${percent(b.n)})` : ''}</title></rect>${b.printed ? html`<text class="on${b.slot}" x="${b.from.toFixed(2)}%" dx="8" y="19">${num(b.n)}</text>` : null}`,
  )}</svg>
<ul class="legend">${blocks.map((b) => html`<li><span class="key p${b.slot}"></span>${b.name}${b.printed ? null : html` <strong>${num(b.n)}</strong>`}${share ? html` <span class="meta">${percent(b.n)}</span>` : null}</li>`)}</ul>`;
};

// ---- The frame -----------------------------------------------------------------------------------

export type Frame = { staging: boolean; rows: number; now: number };
const NAV: Array<[string, string]> = [['/', 'Overview'], ['/accounts', 'Accounts'], ['/questions', 'Questions'], ['/feedback', 'Feedback'], ['/errors', 'Errors']];

export const page = (title: string, current: string, body: Raw, frame: Frame): string =>
  html`<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${title} · EarthQuiz reports</title>
<link rel="stylesheet" href="/style.css">
<script src="/app.js" defer></script>
</head>
<body>
<a class="skip" href="#main">Skip to the report</a>
<header>
<p class="site">EarthQuiz reports${frame.staging ? html` <span class="tag">Staging</span>` : null}</p>
<nav aria-label="Reports">${NAV.map(([href, name]) => html`<a href="${href}"${href === current ? new Raw(' aria-current="page"') : null}>${name}</a>`)}</nav>
</header>
<main id="main" tabindex="-1">
${body}
</main>
<footer>
<p>Days and times are UTC. One account is one device. Read ${plural(frame.rows, 'database row')} at ${clock(new Date(frame.now).toISOString())}. <a href="">Refresh</a></p>
</footer>
</body>
</html>`.text;

const period = (path: string, days: number, extra = ''): Raw =>
  html`<p class="choices">Last ${[28, 90].map((d) => (d === days ? html`<strong aria-current="true">${d} days</strong> ` : html`<a href="${path}?days=${d}${extra}">${d} days</a> `))}</p>`;

// ---- Overview ------------------------------------------------------------------------------------
//
// Needs attention, then the last 7 days: one figure leads (active accounts, with its 28 days beside it), four more each
// head a card, and what supports each sits under it in small rows. Before, all fifteen were tiles of one size.

const KINDS_OF_ATTENTION: Record<Attention['kind'], string> = { cleanup: 'Clean-up', name: 'Name reported', mistake: 'Mistake reported', feedback: 'Feedback', error: 'Error', quiet: 'No play', stopped: 'Stopped playing' };

const pick = (o: Overview, key: MeasureKey): Measure => o.measures.find((m) => m.key === key)!;
/** A figure, or a dash where it isn't counted yet. */
const figure = (n: number | null): string => (n === null ? '–' : num(n));

/**
 * How a figure moved against the 7 days before, in words: an arrow by itself would need explaining. The colour says
 * whether the move is for the better (more rounds, fewer errors) or the worse; the words say which way it went.
 */
const change = (m: Measure, long: boolean): Raw => {
  if (m.now === null) return html`<span class="change">Not counted yet</span>`;
  if (m.before === null) return html`<span class="change">Not counted the week before</span>`;
  const by = m.now - m.before;
  if (!by) return html`<span class="change">${long ? 'The same as the week before' : 'No change'}</span>`;
  const better = by > 0 !== Boolean(m.bad);
  return html`<span class="change"><strong class="${better ? 'better' : 'worse'}"><span aria-hidden="true">${by > 0 ? '▲' : '▼'}</span> ${num(Math.abs(by))} ${by > 0 ? 'more' : 'fewer'}</strong> ${long ? 'than the week before' : html`<span class="sr">than the week before</span>`}</span>`;
};

const LAST = 21; // the first of the last 7 of the 28 days

/** Active accounts, each day for 28 days: the last 7 in colour, the three weeks before them pale. */
const chart = (o: Overview): Raw => {
  const days = o.chart.map((d) => d.day);
  const top = Math.max(4, ...o.chart.map((d) => d.active));
  const [head, floor, height] = [20, 130, 150];
  const columns: Array<[string, MeasureKey]> = [['Active accounts', 'active'], ['Rounds finished', 'rounds'], ['Dailies finished', 'dailies'], ['Joined', 'joined'], ['Errors', 'errors']];
  return html`<figure class="chart" data-chart>
<svg class="days" width="100%" height="${height}" role="img" aria-label="Active accounts each day for 28 days, highest ${Math.max(...o.chart.map((d) => d.active))}. The table below has every day.">
${o.chart.map((d, i) => html`<g data-tip="${date(d.day)}: ${plural(d.active, 'active account')}">${dayHit(i, floor)}${d.active ? column(i, floor - Math.max(4, (d.active / top) * (floor - head)), floor, WIDE, i >= LAST ? 'bar' : 'old') : null}</g>`)}
<rect class="cover" x="0" y="${floor}" width="100%" height="${height - floor}" />
<line x1="${(LAST * STEP).toFixed(2)}%" x2="${(LAST * STEP).toFixed(2)}%" y1="0" y2="${floor}" class="base" />
<line x1="0" x2="100%" y1="${floor}" y2="${floor}" class="base" />
<text x="0" y="11" class="axis">${top}</text>
<text x="${(LAST * STEP).toFixed(2)}%" dx="5" y="11" class="axis">Last 7 days</text>
<text x="0" y="${height - 4}" class="axis">${date(days[0])}</text>
<text x="100%" y="${height - 4}" class="axis" text-anchor="end">Today</text>
</svg>
<figcaption class="meta" data-readout data-rest="Accounts that finished a round or posted a Daily, each day.">Accounts that finished a round or posted a Daily, each day.</figcaption>
<details><summary>Show each day as a table</summary>
<div class="scroll" role="region" aria-label="Each day" tabindex="0"><table><thead><tr><th scope="col">Day</th>${columns.map(([name]) => html`<th scope="col" class="n">${name}</th>`)}</tr></thead>
<tbody>${[...days].reverse().map((day, i) => html`<tr><th scope="row">${i === 0 ? 'Today' : date(day)}</th>${columns.map(([, key]) => html`<td class="n">${figure(pick(o, key).days[days.length - 1 - i])}</td>`)}</tr>`)}</tbody></table></div></details>
</figure>`;
};

/** A figure's 28 days, small: the same two tones as the chart beside the leading figure. A day pointed at is read out below it. */
const spark = (m: Measure, days: string[], unit: (n: number) => string): Raw => {
  const top = Math.max(1, ...m.days.map((n) => n ?? 0));
  const [floor, height] = [31, 34];
  return html`<svg class="spark" width="100%" height="${height}" aria-hidden="true">${m.days.map(
    (n, i) => html`<g data-tip="${date(days[i])}: ${n === null ? 'not counted' : unit(n)}">${dayHit(i, floor)}${n ? column(i, floor - Math.max(2, (n / top) * (floor - 1)), floor, SMALL, i >= LAST ? 'bar' : 'old') : null}</g>`,
  )}<rect class="cover" x="0" y="${floor}" width="100%" height="${height - floor}" /><line x1="0" x2="100%" y1="${floor + 0.5}" y2="${floor + 0.5}" class="base" /></svg>`;
};

/** One key figure and what supports it: the figure large, how it moved, its 28 days, then the rest in small rows. */
const card = (o: Overview, key: MeasureKey, unit: (n: number) => string, rows: Array<[string, MeasureKey]>, href = ''): Raw => {
  const m = pick(o, key);
  return html`<div class="card" data-chart>
<h3>${href ? html`<a href="${href}">${m.label}</a>` : m.label}</h3>
<p class="figure">${figure(m.now)}</p>
<p class="moved">${change(m, true)}</p>
${spark(m, o.chart.map((d) => d.day), unit)}
<p class="meta read" data-readout data-rest=""></p>
<dl class="rows">${rows.map(([name, k]) => html`<div><dt>${name}</dt><dd><b>${figure(pick(o, k).now)}</b> ${change(pick(o, k), false)}</dd></div>`)}</dl>
</div>`;
};

const signUps = (s: SignUps): Raw => {
  if (!s.from) return html`<p>The first full day of counting isn’t over yet: figures start the day after it begins.</p>`;
  return html`<div class="panel">
<p class="says"><strong>${num(s.joined)}</strong> joined, of ${plural(s.shown, 'visit')} that saw the join window</p>
${
  // Percentages only from 20 visits: below that, one person moves them too much.
  split([{ name: 'Joined', n: s.joined }, { name: 'Not now', n: s.notNow }, { name: 'Left without choosing', n: s.leftUnanswered }], `Of ${plural(s.shown, 'visit')} that saw the join window`, s.shown >= 20)
}
<p>The Data policy was opened in <strong>${num(s.policy)}</strong> ${s.policy === 1 ? 'visit' : 'visits'} by someone not in the beta.</p>
${
  // Counted only from version 3 of the beta text: until something is, there's nothing to say.
  s.invite || s.shared ? html`<p><strong>${num(s.invite)}</strong> ${s.invite === 1 ? 'visit' : 'visits'} by someone not in the beta began at a league’s invitation, and <strong>${num(s.shared)}</strong> at a shared result.</p>` : null
}
</div>
<p class="meta">Since ${date(s.from)}. Approximate: these are visits, not people, and yours count too. Someone who visits twice before joining counts twice. The Data policy is counted when it’s opened by someone not in the beta: it can’t tell whether they read it, or went on to join.</p>`;
};

export const overviewLive = (o: Overview): Raw => {
  const active = pick(o, 'active');
  return html`<section aria-labelledby="attention">
<h2 id="attention">Needs attention${o.attention.length ? html` <span class="count">${o.attention.length}</span>` : null}</h2>
${o.attention.length ? html`<ul class="attention">${o.attention.map((a) => html`<li><span class="tag">${KINDS_OF_ATTENTION[a.kind]}</span> <span>${a.href ? html`<a href="${a.href}">${a.text}</a>` : a.text}</span></li>`)}</ul>` : html`<p>Nothing at the moment.</p>`}
</section>
<section aria-labelledby="week">
<h2 id="week">Last 7 days</h2>
<div class="lead">
<div>
<h3>${active.label}</h3>
<p class="hero">${figure(active.now)}</p>
<p class="moved">${change(active, true)}</p>
<p class="meta">of <a href="/accounts">${plural(o.accounts, 'account')}</a> in the beta</p>
</div>
${chart(o)}
</div>
<div class="cards">
${card(o, 'rounds', (n) => `${plural(n, 'round')} finished`, [['Abandoned', 'abandoned']])}
${card(o, 'dailies', (n) => `${plural(n, 'Daily', 'Dailies')} finished`, [['World', 'dailyWorld'], ['中国', 'dailyChina'], ['Posted', 'posted']])}
${card(o, 'joined', (n) => `${num(n)} joined`, [['Left', 'left']])}
${card(o, 'errors', (n) => plural(n, 'error'), [['Accounts affected', 'errorAccounts']], '/errors')}
</div>
<p class="meta">In each chart a column is a day: <span class="key bar"></span>the last 7 days, <span class="key old"></span>the three weeks before them. Point at a column, or tap it, to read its figure. A finished Daily counts as a round too.</p>
</section>
<section aria-labelledby="signups">
<h2 id="signups">Sign-ups, last 28 days</h2>
${signUps(o.signUps)}
</section>
<p class="meta">${ownNote(o.own)}</p>`;
};

const ownNote = (own: number): string =>
  own ? `Your own ${own === 1 ? 'account is' : `${own} accounts are`} left out, except from Joined, Left and sign-ups, which can’t tell who.` : 'Your own accounts are counted until you mark them: open one in Accounts and choose This is mine.';

export const overviewPage = (o: Overview, mark: string): Raw => html`<h1>Overview</h1>
<p class="meta" role="status" data-live-status>Updates every 30 seconds.</p>
<div data-live="${mark}">${overviewLive(o)}</div>`;

// ---- Accounts ------------------------------------------------------------------------------------

/** `number`: figures, set to the right. `highFirst`: a first tap on its heading starts with the most, or the latest. */
type Column = { key: string; name: string; number?: boolean; highFirst?: boolean; value: (a: AccountRow) => string | number; show: (a: AccountRow, today: string) => Content };

/** How many of its days an account was active, as a bar and in figures: the eye runs down the bars. */
const activeDays = (a: AccountRow): Raw => {
  const width = 56;
  const filled = a.activeDays ? Math.max(8, Math.min(1, a.activeDays / a.possibleDays) * width) : 0;
  return html`<svg class="meter" width="${width}" height="8" aria-hidden="true"><rect class="track" width="${width}" height="8" rx="4" />${filled ? html`<rect class="fill" width="${filled.toFixed(1)}" height="8" rx="4" />` : null}</svg>${num(a.activeDays)} <span class="meta">of ${num(a.possibleDays)}</span>`;
};

// What says who is playing comes first: when an account was last seen, and on how many days it played.
const COLUMNS: Column[] = [
  { key: 'name', name: 'Name', value: (a) => a.name.toLowerCase(), show: (a) => a.name },
  { key: 'seen', name: 'Last seen', highFirst: true, value: (a) => a.last_seen_day, show: (a, today) => seen(a.last_seen_day, today) },
  { key: 'active', name: 'Active days', highFirst: true, value: (a) => a.activeDays, show: activeDays },
  { key: 'rounds', name: 'Rounds', number: true, highFirst: true, value: (a) => a.rounds, show: (a) => num(a.rounds) },
  { key: 'dailies', name: 'Dailies', number: true, highFirst: true, value: (a) => a.dailies, show: (a) => num(a.dailies) },
  { key: 'streak', name: 'Streak', number: true, highFirst: true, value: (a) => a.streak, show: (a) => num(a.streak) },
  { key: 'joined', name: 'Joined', highFirst: true, value: (a) => a.created_at, show: (a) => date(a.created_at, true) },
  { key: 'leagues', name: 'Leagues', number: true, highFirst: true, value: (a) => a.leagues, show: (a) => num(a.leagues) },
  { key: 'device', name: 'Device', value: (a) => deviceWord(a.device), show: (a) => deviceWord(a.device) || '–' },
  { key: 'version', name: 'App', value: (a) => a.version, show: (a) => a.version || '–' },
];

export const accountsPage = (all: AccountRow[], days: number, search: string, sort: string, mine: boolean, today: string, done = ''): Raw => {
  const descending = sort.startsWith('-');
  const column = COLUMNS.find((c) => c.key === sort.replace(/^-/, '')) ?? COLUMNS.find((c) => c.key === 'seen')!;
  const compare = (a: AccountRow, b: AccountRow): number => {
    const [x, y] = [column.value(a), column.value(b)];
    return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
  };
  // WM's own are hidden until asked for.
  const own = all.filter((a) => a.own).length;
  const listed = mine ? all : all.filter((a) => !a.own);
  const address = (more: Record<string, string>): string => new URLSearchParams({ days: String(days), q: search, sort, ...(mine ? { mine: '1' } : {}), ...more }).toString();
  // An account with no name yet is called by the start of its id, so that finds it; so does more of the id.
  const rows = listed.filter((a) => a.name.toLowerCase().includes(search.toLowerCase()) || (search.length >= 4 && a.id.startsWith(search.toLowerCase()))).sort((a, b) => (descending ? -1 : 1) * compare(a, b) || a.id.localeCompare(b.id));
  const link = (c: Column): string => {
    // Numbers and dates start with the highest; names and devices at A.
    const next = c === column ? (descending ? c.key : `-${c.key}`) : c.highFirst ? `-${c.key}` : c.key;
    return `/accounts?${address({ sort: next })}`;
  };
  // Who is still about: everyone listed, by when the server last heard from their device.
  const lately = listed.filter((a) => daysAgo(a.last_seen_day, today) <= 6).length;
  const quiet = listed.filter((a) => daysAgo(a.last_seen_day, today) > 6 && daysAgo(a.last_seen_day, today) <= DELETE_UNSEEN_DAYS).length;
  return html`<h1>Accounts</h1>
${done === 'deleted' ? html`<p class="note" role="status">Account deleted.</p>` : done === 'gone' ? html`<p class="note" role="status">That account had already gone.</p>` : null}
${listed.length ? html`<div class="panel">
<p class="says"><strong>${num(lately)}</strong> of ${plural(listed.length, 'account')} seen in the last 7 days</p>
${split([{ name: 'Seen in the last 7 days', n: lately }, { name: `7 to ${DELETE_UNSEEN_DAYS} days ago`, n: quiet }, { name: `Over ${DELETE_UNSEEN_DAYS} days ago`, n: listed.length - lately - quiet }], `Of ${plural(listed.length, 'account')}, by when each was last seen`, false)}
</div>` : null}
<form class="search" role="search" action="/accounts"><label>Search names <input type="search" name="q" value="${search}" maxlength="40"></label><input type="hidden" name="days" value="${days}"><input type="hidden" name="sort" value="${sort}">${mine ? html`<input type="hidden" name="mine" value="1">` : null}<button>Search</button></form>
${period('/accounts', days, `&${new URLSearchParams({ q: search, sort, ...(mine ? { mine: '1' } : {}) }).toString()}`)}
<p class="meta">${search ? `${num(rows.length)} of ${plural(listed.length, 'account')}` : plural(listed.length, 'account')}${own ? (mine ? `, ${num(own)} of them yours` : `, and ${num(own)} of yours hidden`) : ''}. Active days, rounds, Dailies, device and app are from the last ${days} days: active days are out of those the account has existed.</p>
${own ? html`<form action="/accounts"><input type="hidden" name="days" value="${days}"><input type="hidden" name="q" value="${search}"><input type="hidden" name="sort" value="${sort}">${mine ? null : html`<input type="hidden" name="mine" value="1">`}<button>${mine ? 'Hide mine' : `Show mine (${num(own)})`}</button></form>` : null}
${rows.length ? html`<div class="scroll" role="region" aria-label="Accounts" tabindex="0"><table class="accounts">
<thead><tr>${COLUMNS.map((c) => html`<th scope="col"${c.number ? new Raw(' class="n"') : null}${c === column ? new Raw(` aria-sort="${descending ? 'descending' : 'ascending'}"`) : null}><a href="${link(c)}">${c.name}${c === column ? html`<span aria-hidden="true"> ${descending ? '↓' : '↑'}</span>` : null}</a></th>`)}</tr></thead>
<tbody>${rows.map((a) => html`<tr>${COLUMNS.map((c, i) => i === 0
    ? html`<th scope="row"><a href="/account/${a.id}">${person(a.name)}</a>${a.own ? html` <span class="tag">Yours</span>` : null}${a.reported ? html` <span class="tag warn">Reported</span>` : null}</th>`
    : html`<td${c.number ? new Raw(' class="n"') : null}>${c.show(a, today)}</td>`)}</tr>`)}</tbody>
</table></div>` : html`<p>${search ? 'No account has a name like that.' : own && !mine ? 'No accounts but yours yet.' : 'No accounts yet.'}</p>`}`;
};

// ---- One account ---------------------------------------------------------------------------------

export type Filter = { type: string; game: string; scope: string; page: number };
export const PER_PAGE = 100;
const TYPES: Array<[Entry['type'] | '', string]> = [
  ['', 'Everything'], ['visit', 'Visits'], ['round', 'Rounds'], ['unfinished', 'Unfinished rounds'], ['daily', 'Posted Dailies'], ['error', 'Errors'], ['feedback', 'Feedback'], ['mistake', 'Reported mistakes'], ['open', 'Help and data policy'], ['press', 'Leagues, sharing and export'], ['account', 'Account'],
];

const matches = (e: Entry, f: Filter): boolean => {
  if (f.type && e.type !== f.type) return false;
  const mode = e.type === 'daily' ? 'daily' : 'mode' in e ? e.mode : null;
  if (f.game && mode !== f.game) return false;
  return !f.scope || ('scope' in e && e.scope === f.scope);
};

/**
 * What a tester typed, set apart from this site's own words by a rule down its side, with its line breaks kept. It may
 * be in any script, so the browser decides which way it runs.
 */
// A run of empty lines is shown as one: a thousand characters can be nearly all line breaks.
const words = (text: string): Raw => html`<p class="said" dir="auto">${text.replace(/\n(?:[^\S\n]*\n){2,}/g, '\n\n')}</p>`;
/** A question, by what it asks about: "Paraguay, Capital". */
const asked = (q: { place: string; asking: string }): Raw => html`<strong>${placeName(q.place)}</strong>, ${label(KINDS, q.asking)}`;

/** What's known beside an entry's own line, small beneath it: nothing at all for a record from before it was kept. */
const beneath = (parts: Array<string | false | undefined>): Raw | null => {
  const said = parts.filter(Boolean);
  return said.length ? html`<div class="meta">${said.join(' · ')}</div>` : null;
};
const onMap = (map: string | undefined): string => (map === 'globe' ? 'on the globe' : map === 'flat' ? 'on the flat map' : '');
const takenUp = (back: number | undefined): string => (back ? `taken up again ${times(back)}` : '');
const hourOf = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;

const roundDetail = (d: RoundDetail): Raw | null => {
  const medals = d.medals?.map((n, i) => (n ? `${num(n)} ${['gold', 'silver', 'bronze'][i]}` : '')).filter(Boolean).join(', ');
  const next = (Object.keys(NEXT) as NextStep[]).filter((step) => d[step]).map((step) => NEXT[step]);
  return beneath([
    medals === undefined ? '' : medals || 'no medals',
    d.hints ? plural(d.hints, 'hint') : '',
    d.skips ? `${num(d.skips)} skipped` : '',
    onMap(d.map),
    takenUp(d.back),
    d.hour === undefined ? '' : `their clock: ${hourOf(d.hour)} to ${hourOf((d.hour + 1) % 24)}`,
    next.length ? `then ${next.join(', ')}` : '',
  ]);
};

/** Where in the code an error was: names of files and numbers of lines, so it's set as the message is. */
const errorDetail = (d: ErrorDetail, mode: string): Raw | null => {
  const asking = d.asking ? `at ${label(KINDS, d.asking)}` : '';
  const said = [mode ? [`in ${game(mode)}`, asking].filter(Boolean).join(', ') : '', d.system ? label(SYSTEMS, d.system) : '', d.offline ? 'no connection' : ''].filter(Boolean).join(' · ');
  return said || d.where ? html`<div class="meta">${said}${said && d.where ? ' · ' : ''}${d.where ? html`<code>${d.where}</code>` : null}</div>` : null;
};

const visitView = (e: Extract<Entry, { type: 'visit' }>): Raw => {
  const d = e.detail;
  const how = [d.home ? 'from the Home Screen' : '', d.via ? label(CAME, d.via) : '', d.offline ? 'without a connection for some of it' : '', deviceWord(e.device), e.version].filter(Boolean).join(' · ');
  const problems = Object.entries(d.problems ?? {});
  const line = (name: string, what: string): Raw | null => (what ? html`<p><strong>${name}:</strong> ${what}</p>` : null);
  const s = d.settings;
  return html`<strong>Visit</strong>: ${took(e.seconds) || '0 s'} on screen <span class="meta">${how}</span>${problems.length ? html` <span class="tag warn">${plural(problems.length, 'problem')}</span>` : null}
<details><summary>Screens, settings and how it ran</summary>
${line('Screens', (d.screens ?? []).map(([screen, on]) => `${screenWord(screen)} ${took(on) || '0 s'}`).join(', '))}
${line('Problems', problems.map(([what, n]) => `${problemWord(what)} (${times(n)})`).join(', '))}
${line('Loading', (Object.entries(d.loads ?? {}) as Array<[string, number]>).map(([what, ms]) => `${label(LOADED, what)} ${(ms / 1000).toFixed(1)} s`).join(', '))}
${line('Settings', s ? [s.sound ? 'sound on' : 'sound off', s.miles ? 'miles' : 'kilometres', s.flat?.length ? `the flat map in ${s.flat.map(screenWord).join(', ')}` : '', s.skip?.length ? `no start window in ${s.skip.map(screenWord).join(', ')}` : ''].filter(Boolean).join('; ') : '')}
${line('Language', d.language ? languageName(d.language) : '')}
</details>`;
};

const entryView = (e: Entry): Raw => {
  const on = 'device' in e ? html`<span class="meta">${[deviceWord(e.device), e.version].filter(Boolean).join(' · ')}</span>` : null;
  /** The game, how it was set up and its map: "Pinpoint · All but the smallest, Europe · World". */
  const played = (mode: string, scope: string, detail: RoundDetail): Raw => {
    const setup = setupWords(mode, scope, detail.setup);
    return html`<strong>${game(mode)}</strong>${setup ? ` · ${setup}` : ''} · ${place(scope)}`;
  };
  const body = ((): Raw => {
    switch (e.type) {
      case 'round':
        return html`${played(e.mode, e.scope, e.detail)}: ${num(e.score)}${e.max ? ` of ${num(e.max)}` : ''} <span class="meta">${[e.questions ? plural(e.questions, 'question') : '', took(e.seconds)].filter(Boolean).join(', ')}</span> ${on}${roundDetail(e.detail)}`;
      case 'unfinished':
        return html`${played(e.mode, e.scope, e.detail)}: <span class="tag">${e.abandoned ? 'Abandoned' : 'In progress'}</span> ${e.questions ? `${e.answered} of ${e.questions} answered` : `${e.answered} answered`} ${on}${beneath([
          e.asking ? `last question: ${label(KINDS, e.asking)}` : '',
          e.left === 'saved' ? 'pressed Save and leave' : e.left === 'quit' ? 'pressed Quit round' : '',
          onMap(e.detail.map),
          takenUp(e.detail.back),
        ])}`;
      case 'daily':
        return html`<strong>Posted Daily</strong> · ${place(e.scope)}, ${date(e.day)}: ${num(e.score)} of ${num(e.max)} <span class="meta">${took(e.seconds)}</span>
<details><summary>The five questions</summary><div class="scroll" role="region" aria-label="The five questions" tabindex="0"><table><thead><tr><th scope="col">Asked</th><th scope="col">Kind</th><th scope="col">Answered</th><th scope="col" class="n">Points</th><th scope="col">Hint</th><th scope="col" class="n">Time</th></tr></thead><tbody>${e.rows.map((q) => html`<tr><th scope="row">${q.asked}</th><td>${label(KINDS, q.kind)}</td><td><bdi>${q.answer}</bdi></td><td class="n">${q.points === null ? '–' : num(q.points)}</td><td>${q.hint ? 'Yes' : 'No'}</td><td class="n">${took(q.seconds) || '–'}</td></tr>`)}</tbody></table></div></details>`;
      case 'error':
        return html`<strong class="bad">Error</strong>: <code>${e.message}</code> <span class="meta">on ${e.screen || '(unknown)'}</span> ${on}${errorDetail(e.detail, e.mode)}`;
      case 'visit':
        return visitView(e);
      case 'feedback':
        return html`<strong>Feedback</strong> ${on}${words(e.text)}`;
      case 'mistake':
        return html`Reported a mistake: ${asked(e)} · ${game(e.mode)}, ${place(e.scope)} ${on}${e.note ? words(e.note) : null}`;
      case 'press':
        return html`${label(PRESSED, e.what)}`;
      case 'open':
        return html`Opened <strong>${help(e.what)}</strong> <span class="meta">from ${label(POLICY_FROM, e.screen)}${e.before ? ', before joining' : ''}</span>`;
      case 'account':
        return html`${e.text}`;
    }
  })();
  return html`<li><time datetime="${e.at}">${clock(e.at)}</time><div>${body}</div></li>`;
};

const calendar = (active: Set<string>, today: string): Raw => {
  const first = addDays(mondayOf(today), -77);
  const days = daysBack(addDays(first, 83), 84).filter((d) => d <= today);
  const count = days.filter((d) => active.has(d)).length;
  return html`<figure class="chart small" data-chart>
<svg class="calendar" viewBox="0 0 216 126" role="img" aria-label="Active on ${count} of the last ${days.length} days.">${days.map((d, i) => html`<rect x="${Math.floor(i / 7) * 18 + 1}" y="${(i % 7) * 18 + 1}" width="16" height="16" rx="3" class="${active.has(d) ? 'on' : 'off'}" data-tip="${date(d)}: ${active.has(d) ? 'active' : 'not active'}" />`)}</svg>
<figcaption class="meta" data-readout data-rest="Active on ${count} of the last ${days.length} days. Each column is a week, from Monday.">Active on ${count} of the last ${days.length} days. Each column is a week, from Monday.</figcaption>
</figure>`;
};

/** Each game the account has played, most played first: a row to read across, where there were as many cards as games. */
const games = (entries: Entry[], today: string): Raw => {
  const groups = new Map<string, Array<Extract<Entry, { type: 'round' }>>>();
  for (const e of [...entries].reverse()) if (e.type === 'round') groups.set(`${e.mode}|${e.scope}`, [...(groups.get(`${e.mode}|${e.scope}`) ?? []), e]);
  if (!groups.size) return html`<p>No finished rounds yet.</p>`;
  return html`<div class="scroll" role="region" aria-label="Games" tabindex="0"><table>
<thead><tr><th scope="col">Game</th><th scope="col" class="n">Rounds</th><th scope="col" class="n">Latest</th><th scope="col" class="n">Best</th><th scope="col" class="n">Out of</th><th scope="col">Scores, oldest to newest</th><th scope="col">Last played</th></tr></thead>
<tbody>${[...groups.values()].sort((a, b) => b.length - a.length).map((rounds) => {
    // Size Off has no maximum, so its scores are shown against its own best.
    const top = Math.max(1, ...rounds.map((x) => x.max || x.score));
    const recent = rounds.slice(-30);
    const x = (i: number) => (recent.length === 1 ? 60 : 6 + (i * 108) / (recent.length - 1));
    const y = (score: number) => 24 - (Math.min(score, top) / top) * 18;
    const latest = recent[recent.length - 1];
    const best = Math.max(...rounds.map((g) => g.score));
    return html`<tr><th scope="row">${game(rounds[0].mode)} · ${place(rounds[0].scope)}</th><td class="n">${num(rounds.length)}</td><td class="n">${num(latest.score)}</td><td class="n">${num(best)}</td><td class="n">${latest.max ? num(latest.max) : '–'}</td>
<td><svg viewBox="0 0 120 30" aria-hidden="true" class="line">${recent.length > 1 ? html`<polyline points="${recent.map((g, i) => `${x(i).toFixed(1)},${y(g.score).toFixed(1)}`).join(' ')}" />` : null}<circle cx="${x(recent.length - 1).toFixed(1)}" cy="${y(latest.score).toFixed(1)}" r="4" /></svg></td>
<td>${seen(latest.at, today)}</td></tr>`;
  })}</tbody></table></div>`;
};

/** What heads an account's page: whether it's still about, how much it has played, and whether anything went wrong for it. */
const summary = (a: Account, today: string): Raw => {
  const count = (type: Entry['type']): number => a.entries.filter((e) => e.type === type).length;
  const unfinished = a.entries.flatMap((e) => (e.type === 'unfinished' ? [e] : []));
  const abandoned = unfinished.filter((e) => e.abandoned).length;
  const going = unfinished.length - abandoned;
  return html`<dl class="stats">
${stat('Last seen', seen(a.player.last_seen_day, today))}
${stat('Active days', num(a.activeDays.size), `of ${num(Math.max(a.activeDays.size, daysAgo(a.player.created_at, today) + 1))} since joining`)}
${stat('Rounds finished', num(count('round')), [abandoned ? `${num(abandoned)} abandoned` : '', going ? `${num(going)} in progress` : ''].filter(Boolean).join(', '))}
${stat('Dailies posted', num(count('daily')))}
${stat('Errors', num(count('error')))}
</dl>`;
};

/**
 * Delete account (WM, 19 Dec 2026): last on the page, folded, and only for an account nobody seems to use. What goes is
 * listed, and its name has to be typed. `tried`: why the last try deleted nothing.
 */
const deletion = (a: Account, tried: string): Raw | null => {
  const { player } = a;
  if (a.own) return null;
  const kept = tried === 'kept' ? html`<p class="warn" role="alert">Nothing was deleted: this account has been used again, or is no longer a duplicate.</p>` : null;
  if (!a.deletable) {
    return html`<section aria-labelledby="delete"><h2 id="delete">Delete account</h2>${kept}
<p class="meta">Only for an account that hasn’t been seen for ${DELETE_UNSEEN_DAYS} days, or a duplicate: the same name in the same league as one seen more recently.</p></section>`;
  }
  const dailies = a.entries.filter((e) => e.type === 'daily').length;
  const rounds = a.entries.filter((e) => e.type === 'round').length;
  const why = a.deletable.why === 'unseen'
    ? html`<p>Not seen since ${date(player.last_seen_day, true)}. Its player may only be having a break.</p>`
    : html`<p>Looks like a duplicate of <a href="/account/${a.deletable.twin.id}">the other ${person(a.deletable.twin.name)}</a> in “${a.deletable.twin.league}”, last seen ${date(a.deletable.twin.last_seen_day, true)}. Two people can have the same name: check before deleting.</p>`;
  return html`<section aria-labelledby="delete"><h2 id="delete">Delete account</h2>${kept}${why}
<details${tried === 'name' ? new Raw(' open') : null}><summary>Delete this account…</summary>
<p>This deletes the name, ${plural(dailies, 'posted Daily', 'posted Dailies')}, ${plural(rounds, 'round')} and every other record of it${a.leagues.length ? html`, and takes it out of ${a.leagues.map((name, i) => html`${i ? ', ' : ''}“${name}”`)}` : null}. If its player comes back, they join again as someone new; progress on their device stays. <strong>It can’t be undone.</strong></p>
<form class="delete" method="post" action="/account/${player.id}/delete"><label for="delete-name">${player.named ? 'Type the player’s name to confirm' : 'This player has no name yet. To confirm, type'}: ${person(player.name)}</label>
<input id="delete-name" name="name" required maxlength="80" autocomplete="off" autocapitalize="none" spellcheck="false"${tried === 'name' ? new Raw(' aria-invalid="true" aria-describedby="delete-error"') : null}><button class="danger">Delete account</button>
${tried === 'name' ? html`<p class="warn" id="delete-error" role="alert">That isn’t the name. Nothing was deleted.</p>` : null}</form></details></section>`;
};

export const accountPage = (a: Account, f: Filter, today: string, tried = ''): Raw => {
  const { player } = a;
  const base = `/account/${player.id}`;
  const found = a.entries.filter((e) => matches(e, f));
  const pages = Math.max(1, Math.ceil(found.length / PER_PAGE));
  const current = Math.min(f.page, pages);
  const shown = found.slice((current - 1) * PER_PAGE, current * PER_PAGE);
  const days = new Map<string, Entry[]>();
  for (const e of shown) days.set(e.at.slice(0, 10), [...(days.get(e.at.slice(0, 10)) ?? []), e]);
  const at = (n: number): string => `${base}?${new URLSearchParams({ type: f.type, game: f.game, scope: f.scope, page: String(n) }).toString()}#history`;
  const option = (value: string, name: string, chosen: string): Raw => html`<option value="${value}"${value === chosen ? new Raw(' selected') : null}>${name}</option>`;
  return html`<p class="steps"><a href="/accounts">All accounts</a>${a.previous ? html` <a href="/account/${a.previous.id}">Previous: ${person(a.previous.name)}</a>` : null}${a.next ? html` <a href="/account/${a.next.id}">Next: ${person(a.next.name)}</a>` : null}</p>
<h1>${person(player.name)}${a.own ? html` <span class="tag">Yours</span>` : null}${player.reported ? html` <span class="tag warn">Reported</span>` : null}</h1>
<p class="meta">Joined ${date(player.created_at, true)} · last seen ${date(player.last_seen_day, true)} · ${!player.named ? 'no name yet' : player.name_kind === 'own' ? 'chose their own name' : 'made-up name'} · beta text ${player.terms_version}${a.reports ? ` · name reported ${times(a.reports)}` : ''} · id <code>${player.id}</code></p>
<form class="mine" method="post" action="${base}/${a.own ? 'not-mine' : 'mine'}"><button>${a.own ? 'Not mine' : 'This is mine'}</button> <span class="meta">${a.own ? 'Left out of the totals, and hidden in Accounts.' : 'Leaves it out of the totals, and hides it in Accounts.'}</span></form>
${summary(a, today)}
<section aria-labelledby="days"><h2 id="days">Active days</h2>${calendar(a.activeDays, today)}</section>
<section aria-labelledby="games"><h2 id="games">Games</h2>${games(a.entries, today)}</section>
<section aria-labelledby="history"><h2 id="history">History</h2>
<form class="filters" action="${base}#history">
<label>Show <select name="type">${TYPES.map(([v, n]) => option(v, n, f.type))}</select></label>
<label>Game <select name="game">${option('', 'All games', f.game)}${Object.entries(GAME_NAMES).map(([v, n]) => option(v, n, f.game))}</select></label>
<label>Map <select name="scope">${option('', 'World and 中国', f.scope)}${option('world', 'World', f.scope)}${option('china', '中国', f.scope)}</select></label>
<button>Show</button></form>
<p class="meta">${plural(found.length, 'entry', 'entries')}, newest first${pages > 1 ? `, page ${current} of ${pages}` : ''}.</p>
${[...days].map(([day, entries]) => html`<h3>${day === today ? 'Today' : date(day, true)}</h3><ul class="history">${entries.map(entryView)}</ul>`)}
${pages > 1 ? html`<p class="steps">${current > 1 ? html`<a href="${at(current - 1)}">Newer</a> ` : null}${current < pages ? html`<a href="${at(current + 1)}">Older</a>` : null}</p>` : null}
</section>
${deletion(a, tried)}`;
};

// ---- Errors --------------------------------------------------------------------------------------

/** Errors met by people not in the beta: a message, and how many times. There's nothing about who, so nothing to follow. */
const earlyErrors = (early: EarlyError[], days: number, today: string): Raw => html`<section aria-labelledby="early"><h2 id="early">Before joining</h2>
${early.length ? html`<p class="meta">Met by people not in the beta. Only the message is counted, each day, with nothing about who.</p>
<ul class="errors">${early.map((e) => html`<li><p class="reach">${times(e.count).replace(/^[a-z]/, (c) => c.toUpperCase())} · last seen ${seen(e.last, today).replace(/^[TY]/, (c) => c.toLowerCase())}</p><p><code>${e.message}</code></p></li>`)}</ul>` : html`<p>None in the last ${days} days.</p>`}
</section>`;

export const errorsPage = (groups: ErrorGroup[], names: Map<string, string>, days: number, today: string, early: EarlyError[]): Raw => {
  const fresh = (g: ErrorGroup): boolean => daysAgo(g.first, today) <= 6;
  return html`<h1>Errors</h1>
${period('/errors', days)}
${groups.length ? html`<dl class="stats">
${stat('Accounts affected', num(new Set(groups.flatMap((g) => g.players)).size))}
${stat('Different errors', num(groups.length), groups.some(fresh) ? `${num(groups.filter(fresh).length)} new in the last 7 days` : 'none new in the last 7 days')}
${stat('Times in all', num(groups.reduce((n, g) => n + g.count, 0)))}
</dl>
<p class="meta">The errors that reach the most accounts come first.</p>
<ul class="errors">${groups.slice(0, 100).map((g) => html`<li>
<p class="reach"><strong>${plural(g.players.length, 'account')}</strong> · ${times(g.count)} · last seen ${seen(g.last, today).replace(/^[TY]/, (c) => c.toLowerCase())}${fresh(g) ? html` <span class="tag warn">New</span>` : null}</p>
<p><code>${g.message}</code></p>
<p class="meta">On <code>${g.screen}</code> · ${g.devices.map(deviceWord).join(', ') || 'device unknown'}${g.systems.length ? ` · ${g.systems.map((system) => label(SYSTEMS, system)).join(', ')}` : ''} · app ${g.versions.join(', ')}</p>
${g.games.length || g.offline ? html`<p class="meta">${[g.games.length ? `In ${g.games.map(game).join(', ')}` : '', g.offline ? `${times(g.offline)} with no connection` : ''].filter(Boolean).join(' · ')}</p>` : null}
${g.where ? html`<p class="meta">In the code: <code>${g.where}</code></p>` : null}
<p class="meta">First ${date(g.first)} ${clock(g.first)}, last ${date(g.last)} ${clock(g.last)} · seen by ${g.players.slice(0, 5).map((id, i) => html`${i ? ', ' : ''}<a href="/account/${id}">${person(names.get(id) ?? 'someone who left')}</a>`)}${g.players.length > 5 ? ` and ${g.players.length - 5} more` : ''}</p>
</li>`)}</ul>` : html`<p>No errors in the last ${days} days.</p>`}
${earlyErrors(early, days, today)}`;
};

// ---- Feedback ------------------------------------------------------------------------------------
//
// What testers sent in their own words (src/data.ts, feedback): what they wrote in Settings, then the questions they
// reported a mistake in. The newest come first, and a few of each are listed until all are asked for: the page is for
// reading what has come in. A question that has been dealt with can have its reports deleted (src/actions.ts): the one
// thing here that changes the database.

/** How many of each are listed before "Show all" is pressed. */
export const FEEDBACK_LISTED = 10;
export const MISTAKES_LISTED = 25;

/** Sent in the last 7 days, today among them: marked New, and counted at the top. */
const lately = (at: string, today: string): boolean => daysAgo(at, today) <= 6;
const when = (at: string): string => `${date(at, true)}, ${clock(at)}`;
const sentOn = (who: { device: string; version: string }): string => [deviceWord(who.device), who.version ? `app ${who.version}` : ''].filter(Boolean).join(' · ');
const by = (who: { player: string; name: string }): Raw => html`<a href="/account/${who.player}">${person(who.name)}</a>`;

const saidItem = (f: Said, today: string): Raw => html`<li>
<p class="reach">${by(f)} <span class="meta">${when(f.at)}</span>${lately(f.at, today) ? html` <span class="tag warn">New</span>` : null}</p>
${words(f.text)}
<p class="meta">${sentOn(f)}</p>
</li>`;

/** `kept`: which lists show all of theirs, for the way back after Dealt with. */
const reportedItem = (q: Reported, today: string, kept: Raw[]): Raw => {
  const fact = placeFact(q.place, q.asking);
  const noted = q.reporters.filter((who) => who.note);
  const silent = q.reporters.filter((who) => !who.note);
  const line = (who: Reporter): Raw => html`${by(who)} <span class="meta">${when(who.at)}${sentOn(who) ? ` · ${sentOn(who)}` : ''}</span>`;
  return html`<li>
<p class="reach">${asked(q)}${lately(q.last, today) ? html` <span class="tag warn">New</span>` : null}</p>
<p><a href="/questions?${new URLSearchParams({ game: q.mode, scope: q.scope, kind: q.asking }).toString()}">${game(q.mode)}, ${place(q.scope)}</a> · <strong>${plural(q.reporters.length, 'account')}</strong> · last reported ${seen(q.last, today).replace(/^[TY]/, (c) => c.toLowerCase())}</p>
${fact ? html`<p class="meta">In the data: <bdi>${fact}</bdi></p>` : null}
${noted.map((who) => html`${words(who.note)}<p class="meta from">${line(who)}</p>`)}
${silent.length ? html`<p class="meta">With no note: ${silent.map((who, i) => html`${i ? '; ' : ''}${line(who)}`)}</p>` : null}
<details><summary>Dealt with…</summary>
<p>This deletes every report of this question, and what was said with them. A report sent after this page was opened is kept. <strong>It can’t be undone.</strong></p>
<form method="post" action="/feedback/dealt"><input type="hidden" name="mode" value="${q.mode}"><input type="hidden" name="scope" value="${q.scope}"><input type="hidden" name="place" value="${q.place}"><input type="hidden" name="asking" value="${q.asking}"><input type="hidden" name="until" value="${q.last}">${kept}<button class="danger">Delete the reports</button></form></details>
</li>`;
};

/** The two lists, by the name each has in the address: `/feedback?all=written&all=mistakes` asks for all of both. */
type FeedbackList = 'written' | 'mistakes';

export const feedbackPage = (f: Feedback, today: string, all: ReadonlySet<string>, done = ''): Raw => {
  const count = f.said.length;
  const recent = f.said.filter((piece) => lately(piece.at, today)).length;
  const recentlyReported = f.reported.filter((q) => lately(q.last, today)).length;
  const shared = f.reported.filter((q) => q.reporters.length > 1).length;
  const week = (n: number): string => (n ? `${num(n)} in the last 7 days` : 'none in the last 7 days');
  const kept = (['written', 'mistakes'] as const).filter((list) => all.has(list)).map((list) => html`<input type="hidden" name="all" value="${list}">`);
  /** The button under a list longer than what's shown: all of that list, or back to its newest. The other list stays as it is. */
  const more = (listed: number, total: number, id: FeedbackList, things: string): Raw | null =>
    total > listed
      ? html`<form action="/feedback#${id}">${(['written', 'mistakes'] as const).filter((list) => all.has(list) !== (list === id)).map((list) => html`<input type="hidden" name="all" value="${list}">`)}<button>${all.has(id) ? `Show only the newest ${listed}` : `Show all ${num(total)} ${things}`}</button></form>`
      : null;
  return html`<h1>Feedback</h1>
<dl class="stats">
${stat('Feedback', num(count), week(recent))}
${stat('Questions reported', num(f.reported.length), [week(recentlyReported), shared ? `${num(shared)} by more than one account` : ''].filter(Boolean).join(', '))}
${stat('Accounts that wrote or reported', num(f.senders), `of ${num(f.accounts)} in the beta`)}
</dl>
<p class="meta">What testers wrote in Settings, and the questions they reported a mistake in. Each is deleted 12 months after it was sent, or with its account. ${f.own ? `Your own ${f.own === 1 ? 'account is' : `${f.own} accounts are`} left out.` : 'Your own accounts are counted until you mark them: open one in Accounts and choose This is mine.'}</p>
<section aria-labelledby="written"><h2 id="written">What testers wrote</h2>
${count ? html`<p class="meta">The newest first.</p>
<ul class="errors">${(all.has('written') ? f.said : f.said.slice(0, FEEDBACK_LISTED)).map((piece) => saidItem(piece, today))}</ul>
${more(FEEDBACK_LISTED, count, 'written', 'pieces of feedback')}` : html`<p>Nobody has written any yet.</p>`}
</section>
<section aria-labelledby="mistakes"><h2 id="mistakes">Reported mistakes</h2>
${done === 'dealt' ? html`<p class="note" role="status">The reports of that question have been deleted.</p>` : done === 'nothing' ? html`<p class="note" role="status">Nothing was deleted: those reports had already gone.</p>` : null}
${f.reported.length ? html`<p class="meta">Each question once, with everyone who reported it: the one reported most lately comes first. A question’s game leads to how it is answered, in Questions.</p>
<ul class="errors">${(all.has('mistakes') ? f.reported : f.reported.slice(0, MISTAKES_LISTED)).map((q) => reportedItem(q, today, kept))}</ul>
${more(MISTAKES_LISTED, f.reported.length, 'mistakes', 'reported questions')}` : html`<p>No mistake has been reported yet.</p>`}
</section>`;
};

// ---- Questions -----------------------------------------------------------------------------------
//
// What the answers add up to, for one game on one map (src/data.ts, questions). The totals have no dates, so nothing
// here is "the last 7 days": every figure is everything counted so far.

/**
 * A level in the words its game uses. Capital Flight's are Easy, Normal and Hard since a game is all of one (WM, 26 Dec
 * 2026); until then a question's level was told by its marks ("Worth 10"), which no longer differ.
 */
const levelWord = (mode: string, scope: string, level: string): string => {
  return label(levelNames(mode, scope === 'china' ? 'china' : 'world'), level);
};

const LAST_EDGE = TIME_EDGES[TIME_EDGES.length - 1];
/** A band of seconds, in words and as short as a chart's axis needs. */
const bandWords = (band: number): string => (band <= 0 ? `Under ${TIME_EDGES[0]} s` : band >= TIME_EDGES.length ? `${LAST_EDGE} s or more` : `${TIME_EDGES[band - 1]} to ${TIME_EDGES[band]} s`);
const bandShort = (band: number): string => (band <= 0 ? `<${TIME_EDGES[0]}` : band >= TIME_EDGES.length ? `${LAST_EDGE}+` : `${TIME_EDGES[band - 1]}–${TIME_EDGES[band]}`);
/** Half of the timed answers took no longer than this. */
const halfIn = (t: Tally): string => {
  const band = middleBand(t);
  return band < 0 ? '–' : band >= TIME_EDGES.length ? `${LAST_EDGE} s or more` : `Under ${TIME_EDGES[band]} s`;
};
/** Review: how long since the place was last asked. */
const sinceWords = (band: number): string => {
  if (band <= 0) return 'The same day';
  if (band >= DAY_EDGES.length) return `${DAY_EDGES[DAY_EDGES.length - 1]} days or more`;
  const [from, to] = [DAY_EDGES[band - 1], DAY_EDGES[band] - 1];
  return from === to ? plural(from, 'day') : `${from} to ${to} days`;
};

const average = (t: Tally): number => (t.answers ? t.marks / t.answers : 0);
const answersWord = (n: number): string => plural(n, 'answer');
/** A bar the eye can run down, and the figure: `n` of `of`. */
const meter = (n: number, of: number): Raw => {
  const width = 56;
  const filled = n > 0 && of > 0 ? Math.max(8, Math.min(1, n / of) * width) : 0;
  return html`<svg class="meter" width="${width}" height="8" aria-hidden="true"><rect class="track" width="${width}" height="8" rx="4" />${filled ? html`<rect class="fill" width="${filled.toFixed(1)}" height="8" rx="4" />` : null}</svg>`;
};

/** What every table here says of a set of answers. `highFirst`: as in Accounts. */
type Figure = { key: string; name: string; number?: boolean; highFirst?: boolean; value: (t: Tally) => number; show: (t: Tally) => Content };
const FIGURES: Figure[] = [
  { key: 'answers', name: 'Answers', number: true, highFirst: true, value: (t) => t.answers, show: (t) => num(t.answers) },
  { key: 'marks', name: 'Average marks', value: average, show: (t) => html`${meter(average(t), MARK_MAX)}${average(t).toFixed(1)}` },
  { key: 'full', name: 'Full marks', number: true, highFirst: true, value: (t) => t.full, show: (t) => num(t.full) },
  { key: 'none', name: 'No marks', number: true, highFirst: true, value: (t) => t.none, show: (t) => num(t.none) },
  { key: 'skipped', name: 'Skipped', number: true, highFirst: true, value: (t) => t.skipped, show: (t) => num(t.skipped) },
  { key: 'hints', name: 'With a hint', number: true, highFirst: true, value: (t) => t.hints, show: (t) => num(t.hints) },
  { key: 'time', name: 'Half answered in', highFirst: true, value: middleBand, show: halfIn },
];
const figureCells = (t: Tally): Raw => html`${FIGURES.map((f) => html`<td${f.number ? new Raw(' class="n"') : null}>${f.show(t)}</td>`)}`;
const figureHeads = (): Raw => html`${FIGURES.map((f) => html`<th scope="col"${f.number ? new Raw(' class="n"') : null}>${f.name}</th>`)}`;

/**
 * A few steps side by side, each a column with its name beneath: marks from 0 to 10, or bands of seconds. Laid out in
 * percentages of its width like the charts of days, and read out the same way: the step pointed at, in words below.
 */
const steps = (title: string, values: number[], names: string[], words: (i: number) => string, rest: string): Raw => {
  const step = 100 / values.length;
  const gap = Math.min(3, step / 4);
  const top = Math.max(1, ...values);
  const [head, floor, height] = [20, 86, 106];
  return html`<figure class="chart" data-chart>
<h3>${title}</h3>
<svg width="100%" height="${height}" role="img" aria-label="${title}: ${values.map((n, i) => `${words(i)}, ${num(n)}`).join('; ')}.">
${values.map((n, i) => html`<g data-tip="${words(i)}: ${answersWord(n)}"><rect class="hit" x="${(i * step).toFixed(2)}%" y="0" width="${step.toFixed(2)}%" height="${floor}" />${n ? html`<rect class="bar" x="${(i * step + gap / 2).toFixed(2)}%" y="${(floor - Math.max(3, (n / top) * (floor - head))).toFixed(1)}" width="${(step - gap).toFixed(2)}%" height="${(Math.max(3, (n / top) * (floor - head)) + 4).toFixed(1)}" rx="3" />` : null}</g>`)}
<rect class="cover" x="0" y="${floor}" width="100%" height="${height - floor}" />
<line x1="0" x2="100%" y1="${floor}" y2="${floor}" class="base" />
<text x="0" y="11" class="axis">${num(top)}</text>
${names.map((name, i) => html`<text x="${((i + 0.5) * step).toFixed(2)}%" y="${height - 4}" class="axis" text-anchor="middle">${name}</text>`)}
</svg>
<figcaption class="meta" data-readout data-rest="${rest}">${rest}</figcaption>
</figure>`;
};
const marksChart = (title: string, t: Tally): Raw =>
  steps(title, t.byMarks, t.byMarks.map((_, mark) => String(mark)), (mark) => plural(mark, 'mark'), `${answersWord(t.answers)}, by marks from 0 to ${MARK_MAX}.`);
const timeChart = (t: Tally): Raw =>
  steps('Seconds to answer', t.took, t.took.map((_, band) => bandShort(band)), bandWords, `${answersWord(t.timed)} timed${t.answers > t.timed ? `, ${num(t.answers - t.timed)} not` : ''}.`);

export type QuestionsView = { sort: string; all: boolean };
/** The places listed before "Show all" is pressed. */
export const PLACES_LISTED = 25;

type PlaceColumn = { key: string; name: string; number?: boolean; highFirst?: boolean; value: (line: PlaceTally) => string | number; show: (line: PlaceTally) => Content };

export const questionsPage = (q: Questions, view: QuestionsView, now: number): Raw => {
  const option = (value: string, name: string, chosen: string): Raw => html`<option value="${value}"${value === chosen ? new Raw(' selected') : null}>${name}</option>`;
  const kindWord = (asking: string): string => label(KINDS, asking);
  const level = (name: string): string => levelWord(q.game, q.scope, name);
  const t = q.all;
  const which = `${game(q.game)}, ${place(q.scope)}${q.level ? `, ${level(q.level)}` : ''}${q.kind ? `, ${kindWord(q.kind)}` : ''}`;
  const form = html`<form class="filters" action="/questions">
<label>Game <select name="game">${Object.entries(GAME_NAMES).map(([v, n]) => option(v, n, q.game))}</select></label>
<label>Map <select name="scope">${option('world', 'World', q.scope)}${option('china', '中国', q.scope)}</select></label>
${q.levels.length > 1 ? html`<label>Level <select name="level">${option('', 'Every level', q.level)}${q.levels.map((name) => option(name, level(name), q.level))}</select></label>` : null}
${q.asked.length > 1 ? html`<label>Kind of question <select name="kind">${option('', 'Every kind', q.kind)}${q.asked.map((asking) => option(asking, kindWord(asking), q.kind))}</select></label>` : null}
<button>Show</button></form>`;
  if (!t.answers) return html`<h1>Questions</h1>
${form}
<p>No answers have been counted for ${game(q.game)}, ${place(q.scope)} yet.</p>
<p class="meta">An answer is counted when its round is finished, from version 3 of the beta text on.</p>`;

  const some = t.answers - t.full - t.none;
  const shownKinds = !q.kind && q.kinds.length > 1;
  const shownLevels = !q.level && q.byLevel.length > 1;
  const estimates = q.kinds.filter((k) => (!q.kind || k.asking === q.kind) && k.over + k.under > 0);

  // The places: hardest first, until a heading is tapped.
  const columns: PlaceColumn[] = [
    { key: 'place', name: 'Place', value: (line) => placeName(line.place).toLowerCase(), show: (line) => placeName(line.place) },
    ...(shownKinds ? [{ key: 'kind', name: 'Kind', value: (line: PlaceTally) => kindWord(line.asking), show: (line: PlaceTally) => kindWord(line.asking) }] : []),
    ...FIGURES.map((f) => ({ ...f, value: (line: PlaceTally) => f.value(line), show: (line: PlaceTally) => f.show(line) })),
    { key: 'instead', name: 'Given instead', highFirst: true, value: (line) => line.picked[0]?.count ?? 0, show: (line) => (line.picked[0] ? html`${placeName(line.picked[0].picked)} <span class="meta">${num(line.picked[0].count)}</span>` : '–') },
  ];
  const descending = view.sort.startsWith('-');
  const column = columns.find((c) => c.key === view.sort.replace(/^-/, '')) ?? columns.find((c) => c.key === 'marks')!;
  const compare = (a: PlaceTally, b: PlaceTally): number => {
    const [x, y] = [column.value(a), column.value(b)];
    return typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
  };
  const sorted = [...q.lines].sort((a, b) => (descending ? -1 : 1) * compare(a, b) || b.answers - a.answers || placeName(a.place).localeCompare(placeName(b.place)) || a.asking.localeCompare(b.asking));
  const listed = view.all ? sorted : sorted.slice(0, PLACES_LISTED);
  const params = (more: Record<string, string> = {}, all = view.all): URLSearchParams =>
    new URLSearchParams({ game: q.game, scope: q.scope, ...(q.level ? { level: q.level } : {}), ...(q.kind ? { kind: q.kind } : {}), sort: view.sort, ...(all ? { all: '1' } : {}), ...more });
  const address = (more: Record<string, string>): string => params(more).toString();
  const link = (c: PlaceColumn): string => `/questions?${address({ sort: c === column ? (descending ? c.key : `-${c.key}`) : c.highFirst ? `-${c.key}` : c.key })}#places`;
  const hidden = (all: boolean): Raw => html`${[...params({}, all)].map(([name, value]) => html`<input type="hidden" name="${name}" value="${value}">`)}`;

  return html`<h1>Questions</h1>
${form}
<div class="panel">
<p class="says"><strong>${num(t.full)}</strong> of ${answersWord(t.answers)} had full marks</p>
${split([{ name: 'Full marks', n: t.full }, { name: 'Some marks', n: some }, { name: 'No marks', n: t.none }], `Of ${answersWord(t.answers)}, by their marks`, false)}
</div>
<dl class="stats">
${stat('Average marks', average(t).toFixed(1), `out of ${MARK_MAX}`)}
${stat('Skipped', num(t.skipped), 'or given up, or out of time')}
${stat('With a hint', num(t.hints))}
${stat('Half answered in', halfIn(t), t.timed ? `of ${num(t.timed)} timed` : 'none was timed')}
</dl>
<p class="meta">${which}: every answer of a finished round. ${plural(q.places, 'place')} ${q.places === 1 ? 'has' : 'have'} been asked. The totals carry no dates, so nothing here is by day.${q.readAt !== now ? ` Read at ${clock(new Date(q.readAt).toISOString())}, and kept for ${TOTALS_KEPT_MS / 60_000} minutes.` : ''}</p>
<div class="charts">
${marksChart('Marks', t)}
${t.timed ? timeChart(t) : null}
</div>
${shownKinds ? html`<section aria-labelledby="kinds"><h2 id="kinds">Kinds of question</h2>
<div class="scroll" role="region" aria-label="Kinds of question" tabindex="0"><table>
<thead><tr><th scope="col">Kind</th>${figureHeads()}</tr></thead>
<tbody>${q.kinds.map((k) => html`<tr><th scope="row"><a href="/questions?${address({ kind: k.asking })}">${kindWord(k.asking)}</a></th>${figureCells(k)}</tr>`)}</tbody>
</table></div>
<div class="charts">${q.kinds.map((k) => marksChart(kindWord(k.asking), k))}</div>
</section>` : null}
${shownLevels ? html`<section aria-labelledby="levels"><h2 id="levels">Levels</h2>
<div class="scroll" role="region" aria-label="Levels" tabindex="0"><table>
<thead><tr><th scope="col">Level</th>${figureHeads()}</tr></thead>
<tbody>${q.byLevel.map((l) => html`<tr><th scope="row"><a href="/questions?${address({ level: l.level })}">${level(l.level)}</a></th>${figureCells(l)}</tr>`)}</tbody>
</table></div>
</section>` : null}
<section aria-labelledby="places"><h2 id="places">Places</h2>
<p class="meta">A place is listed from ${FEWEST_LISTED} answers${shownKinds ? ' of one kind' : ''}: fewer could all be one player’s.${q.few ? ` ${num(q.few)} more ${q.few === 1 ? 'has' : 'have'} fewer.` : ''}${column.key === 'marks' && !descending ? ' The lowest average marks come first.' : ''} Given instead: the wrong place given most often${q.level ? ', over every level' : ''}.</p>
${sorted.length ? html`<div class="scroll" role="region" aria-label="Places" tabindex="0"><table class="places">
<thead><tr>${columns.map((c) => html`<th scope="col"${c.number ? new Raw(' class="n"') : null}${c === column ? new Raw(` aria-sort="${descending ? 'descending' : 'ascending'}"`) : null}><a href="${link(c)}">${c.name}${c === column ? html`<span aria-hidden="true"> ${descending ? '↓' : '↑'}</span>` : null}</a></th>`)}</tr></thead>
<tbody>${listed.map((line) => html`<tr>${columns.map((c, i) => (i === 0 ? html`<th scope="row">${c.show(line)}</th>` : html`<td${c.number ? new Raw(' class="n"') : null}>${c.show(line)}</td>`))}</tr>`)}</tbody>
</table></div>
${sorted.length > PLACES_LISTED ? html`<form action="/questions#places">${hidden(!view.all)}<button>${view.all ? `Show the first ${PLACES_LISTED}` : `Show all ${num(sorted.length)}`}</button></form>` : null}` : html`<p>No place has ${FEWEST_LISTED} answers yet.</p>`}
</section>
${q.mixed.length ? html`<section aria-labelledby="mixed"><h2 id="mixed">Given instead</h2>
<p class="meta">The wrong places named, pointed at or picked most often, from ${FEWEST_LISTED} times.${q.level ? ' Counted over every level.' : ''}</p>
<div class="scroll" role="region" aria-label="Given instead" tabindex="0"><table>
<thead><tr><th scope="col">Asked for</th>${shownKinds ? html`<th scope="col">Kind</th>` : null}<th scope="col">Given instead</th><th scope="col" class="n">Times</th></tr></thead>
<tbody>${q.mixed.slice(0, 15).map((m) => html`<tr><th scope="row">${placeName(m.place)}</th>${shownKinds ? html`<td>${kindWord(m.asking)}</td>` : null}<td>${placeName(m.picked)}</td><td class="n">${num(m.count)}</td></tr>`)}</tbody>
</table></div>
</section>` : null}
${estimates.length ? html`<section aria-labelledby="estimates"><h2 id="estimates">Estimates</h2>
<p class="meta">Of the estimates that missed the figure.</p>
<div class="charts">${estimates.map((k) => html`<div class="chart"><h3>${kindWord(k.asking)}</h3>${split([{ name: 'Too low', n: k.under }, { name: 'Too high', n: k.over }], `${kindWord(k.asking)}: of ${plural(k.under + k.over, 'estimate')} that missed the figure`, false)}</div>`)}</div>
</section>` : null}
${q.review.length ? html`<section aria-labelledby="review"><h2 id="review">Remembered</h2>
<p class="meta">By how long since the place was last asked.</p>
<div class="scroll" role="region" aria-label="Remembered" tabindex="0"><table>
<thead><tr><th scope="col">Since last asked</th><th scope="col" class="n">Answers</th><th scope="col">Remembered</th><th scope="col" class="n">Forgotten</th></tr></thead>
<tbody>${q.review.map((line) => html`<tr><th scope="row">${sinceWords(line.days)}</th><td class="n">${num(line.remembered + line.forgotten)}</td><td>${meter(line.remembered, line.remembered + line.forgotten)}${num(line.remembered)}</td><td class="n">${num(line.forgotten)}</td></tr>`)}</tbody>
</table></div>
</section>` : null}`;
};

export const messagePage = (title: string, text: string): Raw => html`<h1>${title}</h1><p>${text}</p><p><a href="/">Go to Overview</a></p>`;
