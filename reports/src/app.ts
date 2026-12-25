// Every request to the reports site. `allowed` decides who gets in (src/access.ts on the real site). Pages only
// read; three buttons write (src/actions.ts): two on an account's page, of which one marks it as WM's own and the other
// deletes it, and one on Feedback, which deletes the reports of a question that has been dealt with.
import type { D1Database } from '../../server/types';
import { utcDay } from '../../server/time';
import { dealtWith, deleteAccount, fromThisSite, setMine } from './actions';
import { CSS, JS } from './assets';
import { GAME_NAMES } from '../../src/api/contract';
import { account, accounts, errorsReport, feedback, overview, overviewMark, questions, Reader, type Memory } from './data';
import type { Raw } from './html';
import { accountPage, accountsPage, errorsPage, feedbackPage, messagePage, overviewLive, overviewPage, page, questionsPage } from './pages';

/** `memory`: what Overview and Questions keep between requests, for as long as the site runs (src/data.ts, Memory). */
export type Site = { db?: D1Database; staging: boolean; now: number; allowed: (request: Request) => Promise<boolean>; memory?: Memory };

const SECURITY: Record<string, string> = {
  'Cache-Control': 'private, no-store',
  'Content-Security-Policy': "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  // Not no-referrer: browsers would then hide where a posted form came from, and fromThisSite needs it.
  'Referrer-Policy': 'same-origin',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
};
const reply = (body: string | null, status: number, type: string, extra: Record<string, string> = {}): Response =>
  new Response(body, { status, headers: { ...SECURITY, 'Content-Type': `${type}; charset=utf-8`, ...extra } });

const daysOf = (url: URL): number => (url.searchParams.get('days') === '90' ? 90 : 28);

export const handleReports = async (request: Request, site: Site): Promise<Response> => {
  try {
    if (!(await site.allowed(request))) return reply('This site is private.', 403, 'text/plain');
    const url = new URL(request.url);
    const path = url.pathname;
    const mark = /^\/account\/([0-9a-f]{16})\/(mine|not-mine|delete)$/.exec(path);
    if (mark && request.method === 'POST') {
      if (!fromThisSite(request)) return reply('Not allowed.', 403, 'text/plain');
      if (!site.db) return reply('The database isn’t connected.', 503, 'text/plain');
      if (mark[2] === 'delete') {
        const typed = (await request.formData().catch(() => null))?.get('name');
        const result = await deleteAccount(site.db, new Reader(site.db, site.now), mark[1], typeof typed === 'string' ? typed : '');
        const gone = result === 'deleted' || result === 'gone';
        return new Response(null, { status: 303, headers: { ...SECURITY, Location: gone ? `/accounts?done=${result}` : `/account/${mark[1]}?delete=${result}#delete` } });
      }
      await setMine(site.db, mark[1], mark[2] === 'mine');
      // Back to the account, or to "No such account" if it has just left.
      return new Response(null, { status: 303, headers: { ...SECURITY, Location: `/account/${mark[1]}` } });
    }
    if (path === '/feedback/dealt' && request.method === 'POST') {
      if (!fromThisSite(request)) return reply('Not allowed.', 403, 'text/plain');
      if (!site.db) return reply('The database isn’t connected.', 503, 'text/plain');
      const form = await request.formData().catch(() => null);
      const sent = (name: string): string => {
        const value = form?.get(name);
        return typeof value === 'string' ? value : '';
      };
      const [mode, scope, place, asking, until] = ['mode', 'scope', 'place', 'asking', 'until'].map(sent);
      // The page's own button sends the question and the time of its latest report, as the database holds them. A
      // question that isn't there deletes nothing by itself; a time that isn't one could reach past what the page
      // showed, so nothing is deleted then either.
      const timed = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(until);
      const gone = timed ? await dealtWith(site.db, { mode, scope, place, asking }, until) : 0;
      // Back to the list as it was: whichever of the two lists showed all of it still does.
      const lists = (form?.getAll('all') ?? []).filter((list) => list === 'written' || list === 'mistakes');
      const back = new URLSearchParams([['done', gone ? 'dealt' : 'nothing'], ...lists.map((list) => ['all', String(list)])]);
      return new Response(null, { status: 303, headers: { ...SECURITY, Location: `/feedback?${back.toString()}#mistakes` } });
    }
    if (request.method !== 'GET') return reply('Not allowed.', 405, 'text/plain', { Allow: 'GET' });
    if (path === '/style.css') return reply(CSS, 200, 'text/css');
    if (path === '/app.js') return reply(JS, 200, 'text/javascript');
    if (!site.db) return reply('The database isn’t connected.', 503, 'text/plain');

    const reader = new Reader(site.db, site.now);
    const today = utcDay(site.now);
    const send = (title: string, current: string, body: Raw, status = 200): Response =>
      reply(page(title, current, body, { staging: site.staging, rows: reader.rows, now: site.now }), status, 'text/html');

    if (path === '/') {
      const mark = await overviewMark(reader);
      const report = await overview(reader, site.memory);
      return send('Overview', '/', overviewPage(report, mark));
    }
    if (path === '/live') {
      const mark = await overviewMark(reader);
      if (url.searchParams.get('seen') === mark) return new Response(null, { status: 204, headers: SECURITY });
      return reply(overviewLive(await overview(reader, site.memory)).text, 200, 'text/html', { 'X-Mark': mark });
    }
    if (path === '/accounts') {
      const days = daysOf(url);
      const search = (url.searchParams.get('q') ?? '').trim().slice(0, 40);
      return send('Accounts', '/accounts', accountsPage(await accounts(reader, days), days, search, url.searchParams.get('sort') || '-seen', url.searchParams.get('mine') === '1', today, url.searchParams.get('done') ?? ''));
    }
    if (path === '/questions') {
      const get = (key: string): string => url.searchParams.get(key) ?? '';
      // The Daily first: it's the one everyone plays. Characters is played on 中国 only.
      const mode = Object.hasOwn(GAME_NAMES, get('game')) ? get('game') : 'daily';
      const scope = mode === 'characters' || get('scope') === 'china' ? 'china' : 'world';
      const report = await questions(reader, mode, scope, get('level'), get('kind'), site.memory);
      return send('Questions', '/questions', questionsPage(report, { sort: get('sort') || 'marks', all: get('all') === '1' }, site.now));
    }
    if (path === '/feedback') return send('Feedback', '/feedback', feedbackPage(await feedback(reader), today, new Set(url.searchParams.getAll('all')), url.searchParams.get('done') ?? ''));
    if (path === '/errors') {
      const days = daysOf(url);
      const { groups, names, early } = await errorsReport(reader, days);
      return send('Errors', '/errors', errorsPage(groups, names, days, today, early));
    }
    const id = /^\/account\/([0-9a-f]{16})$/.exec(path)?.[1];
    if (id) {
      const found = await account(reader, id);
      if (!found) return send('No such account', '/accounts', messagePage('No such account', 'It may have left the beta, or been deleted here: either way, everything about it goes.'), 404);
      const get = (key: string): string => url.searchParams.get(key) ?? '';
      const filter = { type: get('type'), game: get('game'), scope: get('scope'), page: Math.max(1, Math.floor(Number(get('page'))) || 1) };
      return send(found.player.name, '/accounts', accountPage(found, filter, today, get('delete')));
    }
    return send('Not found', '', messagePage('Not found', 'There’s no report at this address.'), 404);
  } catch (error) {
    console.error('reports error:', String(error instanceof Error ? error.message : error).slice(0, 200));
    return reply('Something went wrong. Please try again.', 500, 'text/plain');
  }
};
