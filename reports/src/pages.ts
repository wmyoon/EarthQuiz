// The pages, as HTML. Plain links and forms: they work without the script, which only adds live updates and
// the chart's read-out.
import { addDays, mondayOf } from '../../server/time';
import { GAME_NAMES, type GameMode, type HelpPage } from '../../src/api/contract';
import type { Account, AccountRow, Entry, ErrorGroup, Measure, Overview, SignUps } from './data';
import { daysBack, DELETE_UNSEEN_DAYS, times } from './data';
import { html, Raw, type Content } from './html';

// The games are the app's own list (GAME_NAMES): this site had one of its own, which called Name It `choice` when its
// rounds say `nameit`, and never heard of Capital Flight. A game's "?" is its How to play; the other help pages
// are named here, and one added to the app's HELP_PAGES without a name here doesn't compile.
const OTHER_HELP: Record<Exclude<HelpPage, GameMode>, string> = {
  policy: 'Data policy', 'nameit-xp': 'Why? (Name It XP)', passport: 'How it works (Passport)', progress: 'Progress and data', learn: 'About the data (Learn)', globe: 'How to use the globe',
};
/** Where a Data policy was opened from, as the app says it (src/beta/policy.ts): `awards` is Settings, by the name it had on Results. */
const POLICY_FROM: Record<string, string> = { welcome: 'the join window', changed: 'the beta update window', awards: 'Settings', link: 'a link or its own address' };
const KINDS: Record<string, string> = { outline: 'Outline', location: 'Location', capital: 'Capital', population: 'Population', area: 'Area', chineseName: 'Chinese name' };
const label = (map: Record<string, string>, key: string): string => (Object.hasOwn(map, key) ? map[key] : key || '(unknown)');
/** A name the app no longer sends, or doesn't send yet, is shown as it came. */
export const game = (mode: string): string => label(GAME_NAMES, mode);
const help = (what: string): string => (Object.hasOwn(GAME_NAMES, what) ? `How to play (${game(what)})` : label(OTHER_HELP, what));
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

// ---- The frame -----------------------------------------------------------------------------------

export type Frame = { staging: boolean; rows: number; now: number };
const NAV: Array<[string, string]> = [['/', 'Overview'], ['/accounts', 'Accounts'], ['/errors', 'Errors']];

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

const tile = (m: Measure): Raw => html`<div class="tile">
<dt>${m.label}</dt>
<dd><span class="figure${m.bad && m.now ? ' bad' : ''}">${m.now === null ? '–' : num(m.now)}</span> <span class="meta">${m.before === null ? 'not counted the week before' : `${num(m.before)} the week before`}</span></dd>
</div>`;

const chart = (days: Overview['chart']): Raw => {
  const top = Math.max(4, ...days.map((d) => d.active));
  const [w, h, step] = [336, 90, 12];
  return html`<figure class="chart" data-chart>
<svg class="days" viewBox="0 0 ${w} ${h + 18}" role="img" aria-label="Active accounts each day for 28 days, highest ${Math.max(...days.map((d) => d.active))}. The table below has every day.">
<text x="0" y="10" class="axis">${top}</text>
<line x1="0" x2="${w}" y1="${h}" y2="${h}" class="base" />
${days.map((d, i) => {
    const size = d.active ? Math.max(4, (d.active / top) * (h - 16)) : 0;
    const x = i * step + 1;
    const r = Math.min(4, size);
    return html`<g data-tip="${date(d.day)}: ${plural(d.active, 'active account')}"><rect x="${i * step}" y="0" width="${step}" height="${h}" class="hit" />${
      size ? html`<path class="bar" d="M${x} ${h}V${(h - size + r).toFixed(1)}q0-${r.toFixed(1)} ${r.toFixed(1)}-${r.toFixed(1)}H${(x + step - 2 - r).toFixed(1)}q${r.toFixed(1)} 0 ${r.toFixed(1)} ${r.toFixed(1)}V${h}Z" />` : null
    }</g>`;
  })}
<text x="0" y="${h + 14}" class="axis">${date(days[0].day)}</text>
<text x="${w}" y="${h + 14}" class="axis" text-anchor="end">Today</text>
</svg>
<figcaption class="meta" data-readout data-rest="Accounts that finished a round or posted a Daily.">Accounts that finished a round or posted a Daily.</figcaption>
<details><summary>Show as a table</summary>
<table><thead><tr><th scope="col">Day</th><th scope="col" class="n">Active accounts</th></tr></thead>
<tbody>${[...days].reverse().map((d, i) => html`<tr><th scope="row">${i === 0 ? 'Today' : date(d.day)}</th><td class="n">${d.active}</td></tr>`)}</tbody></table></details>
</figure>`;
};

const signUps = (s: SignUps): Raw => {
  if (!s.from) return html`<p>The first full day of counting isn’t over yet: figures start the day after it begins.</p>`;
  // Percentages only from 20 visits: below that, one person moves them too much.
  const share = (n: number): string => (s.shown >= 20 ? `${Math.round((n / s.shown) * 100)}% of visits` : `of ${plural(s.shown, 'visit')}`);
  const part = (name: string, n: number): Raw => html`<div class="tile"><dt>${name}</dt><dd><span class="figure">${num(n)}</span> <span class="meta">${share(n)}</span></dd></div>`;
  return html`<dl class="tiles"><div class="tile"><dt>Saw the join window</dt><dd><span class="figure">${num(s.shown)}</span> <span class="meta">visits</span></dd></div>${part('Joined', s.joined)}${part('Not now', s.notNow)}${part('Left without choosing', s.leftUnanswered)}<div class="tile"><dt>Opened the Data policy</dt><dd><span class="figure">${num(s.policy)}</span> <span class="meta">visits, before joining or without</span></dd></div></dl>
<p class="meta">Since ${date(s.from)}. Approximate: these are visits, not people, and yours count too. Someone who visits twice before joining counts twice. The Data policy is counted when it’s opened by someone not in the beta: it can’t tell whether they read it, or went on to join.</p>`;
};

export const overviewLive = (o: Overview): Raw => html`<section aria-labelledby="attention">
<h2 id="attention">Needs attention</h2>
${o.attention.length ? html`<ul class="attention">${o.attention.map((a) => html`<li>${a.href ? html`<a href="${a.href}">${a.text}</a>` : a.text}</li>`)}</ul>` : html`<p>Nothing at the moment.</p>`}
</section>
<section aria-labelledby="week">
<h2 id="week">Last 7 days</h2>
<dl class="tiles"><div class="tile"><dt>Accounts in the beta</dt><dd><span class="figure">${num(o.accounts)}</span> <span class="meta">now</span></dd></div>${o.measures.map(tile)}</dl>
</section>
<section aria-labelledby="signups">
<h2 id="signups">Sign-ups, last 28 days</h2>
${signUps(o.signUps)}
</section>
<section aria-labelledby="active">
<h2 id="active">Active accounts, last 28 days</h2>
${chart(o.chart)}
</section>
<p class="meta">${ownNote(o.own)}</p>`;

const ownNote = (own: number): string =>
  own ? `Your own ${own === 1 ? 'account is' : `${own} accounts are`} left out, except from Joined, Left and sign-ups, which can’t tell who.` : 'Your own accounts are counted until you mark them: open one in Accounts and choose This is mine.';

export const overviewPage = (o: Overview, mark: string): Raw => html`<h1>Overview</h1>
<p class="meta" role="status" data-live-status>Updates every 30 seconds.</p>
<div data-live="${mark}">${overviewLive(o)}</div>`;

// ---- Accounts ------------------------------------------------------------------------------------

type Column = { key: string; name: string; number?: boolean; value: (a: AccountRow) => string | number; show: (a: AccountRow) => Content };
const COLUMNS: Column[] = [
  { key: 'name', name: 'Name', value: (a) => a.name.toLowerCase(), show: (a) => a.name },
  { key: 'joined', name: 'Joined', value: (a) => a.created_at, show: (a) => date(a.created_at, true) },
  { key: 'seen', name: 'Last seen', value: (a) => a.last_seen_day, show: (a) => date(a.last_seen_day, true) },
  { key: 'rounds', name: 'Rounds', number: true, value: (a) => a.rounds, show: (a) => num(a.rounds) },
  { key: 'dailies', name: 'Dailies', number: true, value: (a) => a.dailies, show: (a) => num(a.dailies) },
  { key: 'streak', name: 'Streak', number: true, value: (a) => a.streak, show: (a) => num(a.streak) },
  { key: 'leagues', name: 'Leagues', number: true, value: (a) => a.leagues, show: (a) => num(a.leagues) },
  { key: 'device', name: 'Device', value: (a) => a.device, show: (a) => a.device || '–' },
  { key: 'version', name: 'App', value: (a) => a.version, show: (a) => a.version || '–' },
];

export const accountsPage = (all: AccountRow[], days: number, search: string, sort: string, mine: boolean, done = ''): Raw => {
  const descending = sort.startsWith('-');
  const column = COLUMNS.find((c) => c.key === sort.replace(/^-/, '')) ?? COLUMNS[2];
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
    const next = c === column ? (descending ? c.key : `-${c.key}`) : c.number || c.key === 'joined' || c.key === 'seen' ? `-${c.key}` : c.key;
    return `/accounts?${address({ sort: next })}`;
  };
  return html`<h1>Accounts</h1>
${done === 'deleted' ? html`<p class="note" role="status">Account deleted.</p>` : done === 'gone' ? html`<p class="note" role="status">That account had already gone.</p>` : null}
<form class="search" role="search" action="/accounts"><label>Search names <input type="search" name="q" value="${search}" maxlength="40"></label><input type="hidden" name="days" value="${days}"><input type="hidden" name="sort" value="${sort}">${mine ? html`<input type="hidden" name="mine" value="1">` : null}<button>Search</button></form>
${period('/accounts', days, `&${new URLSearchParams({ q: search, sort, ...(mine ? { mine: '1' } : {}) }).toString()}`)}
<p class="meta">${search ? `${num(rows.length)} of ${plural(listed.length, 'account')}` : plural(listed.length, 'account')}${own ? (mine ? `, ${num(own)} of them yours` : `, and ${num(own)} of yours hidden`) : ''}. Rounds, Dailies, device and app are from the last ${days} days.</p>
${own ? html`<form action="/accounts"><input type="hidden" name="days" value="${days}"><input type="hidden" name="q" value="${search}"><input type="hidden" name="sort" value="${sort}">${mine ? null : html`<input type="hidden" name="mine" value="1">`}<button>${mine ? 'Hide mine' : `Show mine (${num(own)})`}</button></form>` : null}
${rows.length ? html`<div class="scroll" role="region" aria-label="Accounts" tabindex="0"><table class="accounts">
<thead><tr>${COLUMNS.map((c) => html`<th scope="col"${c.number ? new Raw(' class="n"') : null}${c === column ? new Raw(` aria-sort="${descending ? 'descending' : 'ascending'}"`) : null}><a href="${link(c)}">${c.name}${c === column ? html`<span aria-hidden="true"> ${descending ? '↓' : '↑'}</span>` : null}</a></th>`)}</tr></thead>
<tbody>${rows.map((a) => html`<tr>${COLUMNS.map((c, i) => i === 0
    ? html`<th scope="row"><a href="/account/${a.id}">${person(a.name)}</a>${a.own ? html` <span class="tag">Yours</span>` : null}${a.reported ? html` <span class="tag warn">Reported</span>` : null}</th>`
    : html`<td${c.number ? new Raw(' class="n"') : null}>${c.show(a)}</td>`)}</tr>`)}</tbody>
</table></div>` : html`<p>${search ? 'No account has a name like that.' : own && !mine ? 'No accounts but yours yet.' : 'No accounts yet.'}</p>`}`;
};

// ---- One account ---------------------------------------------------------------------------------

export type Filter = { type: string; game: string; scope: string; page: number };
export const PER_PAGE = 100;
const TYPES: Array<[string, string]> = [['', 'Everything'], ['round', 'Rounds'], ['unfinished', 'Unfinished rounds'], ['daily', 'Posted Dailies'], ['error', 'Errors'], ['open', 'Help and data policy'], ['account', 'Account']];

const matches = (e: Entry, f: Filter): boolean => {
  if (f.type && e.type !== f.type) return false;
  const mode = e.type === 'daily' ? 'daily' : 'mode' in e ? e.mode : null;
  if (f.game && mode !== f.game) return false;
  return !f.scope || ('scope' in e && e.scope === f.scope);
};

const entryView = (e: Entry): Raw => {
  const on = 'device' in e ? html`<span class="meta">${[e.device, e.version].filter(Boolean).join(' · ')}</span>` : null;
  const body = ((): Raw => {
    switch (e.type) {
      case 'round':
        return html`<strong>${game(e.mode)}</strong> · ${place(e.scope)}: ${num(e.score)}${e.max ? ` of ${num(e.max)}` : ''} <span class="meta">${[e.questions ? plural(e.questions, 'question') : '', took(e.seconds)].filter(Boolean).join(', ')}</span> ${on}`;
      case 'unfinished':
        return html`<strong>${game(e.mode)}</strong> · ${place(e.scope)}: <span class="tag">${e.abandoned ? 'Abandoned' : 'In progress'}</span> ${e.questions ? `${e.answered} of ${e.questions} answered` : `${e.answered} answered`} ${on}`;
      case 'daily':
        return html`<strong>Posted Daily</strong> · ${place(e.scope)}, ${date(e.day)}: ${num(e.score)} of ${num(e.max)} <span class="meta">${[took(e.seconds), e.untimed ? 'untimed, so off the board' : ''].filter(Boolean).join(', ')}</span>
<details><summary>The five questions</summary><div class="scroll" role="region" aria-label="The five questions" tabindex="0"><table><thead><tr><th scope="col">Asked</th><th scope="col">Kind</th><th scope="col">Answered</th><th scope="col" class="n">Points</th><th scope="col">Hint</th><th scope="col" class="n">Time</th></tr></thead><tbody>${e.rows.map((q) => html`<tr><th scope="row">${q.asked}</th><td>${label(KINDS, q.kind)}</td><td><bdi>${q.answer}</bdi></td><td class="n">${q.points === null ? '–' : num(q.points)}</td><td>${q.hint ? 'Yes' : 'No'}</td><td class="n">${took(q.seconds) || '–'}</td></tr>`)}</tbody></table></div></details>`;
      case 'error':
        return html`<strong class="bad">Error</strong>: <code>${e.message}</code> <span class="meta">on ${e.screen || '(unknown)'}</span> ${on}`;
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
  return html`<figure class="chart" data-chart>
<svg class="calendar" viewBox="0 0 216 126" role="img" aria-label="Active on ${count} of the last ${days.length} days.">${days.map((d, i) => html`<rect x="${Math.floor(i / 7) * 18 + 1}" y="${(i % 7) * 18 + 1}" width="16" height="16" rx="3" class="${active.has(d) ? 'on' : 'off'}" data-tip="${date(d)}: ${active.has(d) ? 'active' : 'not active'}" />`)}</svg>
<figcaption class="meta" data-readout data-rest="Active on ${count} of the last ${days.length} days. Each column is a week, from Monday.">Active on ${count} of the last ${days.length} days. Each column is a week, from Monday.</figcaption>
</figure>`;
};

const scores = (entries: Entry[]): Raw => {
  const groups = new Map<string, Array<Extract<Entry, { type: 'round' }>>>();
  for (const e of [...entries].reverse()) if (e.type === 'round') groups.set(`${e.mode}|${e.scope}`, [...(groups.get(`${e.mode}|${e.scope}`) ?? []), e]);
  if (!groups.size) return html`<p>No finished rounds yet.</p>`;
  return html`<ul class="scores">${[...groups.values()].sort((a, b) => b.length - a.length).map((rounds) => {
    // Size Off has no maximum, so its scores are shown against its own best.
    const top = Math.max(1, ...rounds.map((x) => x.max || x.score));
    const recent = rounds.slice(-30);
    const x = (i: number) => (recent.length === 1 ? 60 : 6 + (i * 108) / (recent.length - 1));
    const y = (score: number) => 34 - (Math.min(score, top) / top) * 28;
    const latest = recent[recent.length - 1];
    const best = Math.max(...rounds.map((g) => g.score));
    return html`<li><strong>${game(rounds[0].mode)} · ${place(rounds[0].scope)}</strong>
<svg viewBox="0 0 120 40" aria-hidden="true" class="line">${recent.length > 1 ? html`<polyline points="${recent.map((g, i) => `${x(i).toFixed(1)},${y(g.score).toFixed(1)}`).join(' ')}" />` : null}<circle cx="${x(recent.length - 1).toFixed(1)}" cy="${y(latest.score).toFixed(1)}" r="4" /></svg>
<span class="meta">${plural(rounds.length, 'round')} · latest ${num(latest.score)} · best ${num(best)}${latest.max ? ` of ${num(latest.max)}` : ''}</span></li>`;
  })}</ul>`;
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
<section aria-labelledby="days"><h2 id="days">Active days</h2>${calendar(a.activeDays, today)}</section>
<section aria-labelledby="scores"><h2 id="scores">Scores, oldest to newest</h2>${scores(a.entries)}</section>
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

export const errorsPage = (groups: ErrorGroup[], names: Map<string, string>, days: number): Raw => html`<h1>Errors</h1>
${period('/errors', days)}
<p class="meta">The errors that reach the most accounts come first.</p>
${groups.length ? html`<ul class="errors">${groups.slice(0, 100).map((g) => html`<li>
<p><code>${g.message}</code></p>
<p>${plural(g.count, 'time')}, ${plural(g.players.length, 'account')}, on <code>${g.screen}</code></p>
<p class="meta">First ${date(g.first)} ${clock(g.first)}, last ${date(g.last)} ${clock(g.last)} · ${g.devices.join(', ') || 'device unknown'} · app ${g.versions.join(', ')}</p>
<p class="meta">Seen by ${g.players.slice(0, 5).map((id, i) => html`${i ? ', ' : ''}<a href="/account/${id}">${person(names.get(id) ?? 'someone who left')}</a>`)}${g.players.length > 5 ? ` and ${g.players.length - 5} more` : ''}</p>
</li>`)}</ul>` : html`<p>No errors in the last ${days} days.</p>`}`;

export const messagePage = (title: string, text: string): Raw => html`<h1>${title}</h1><p>${text}</p><p><a href="/">Go to Overview</a></p>`;
