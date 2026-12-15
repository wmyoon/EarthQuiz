// The public pages (src/pages) as the build makes them, and how their tests read them: shared by pages.test.ts and
// places.test.ts.
import { buildPages } from '../pages.ts';
import { stageMetaTags } from '../stage.ts';
import { assert } from './harness.ts';

export const unescape = (text: string): string =>
  text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** The words of a page, as read: no head, tags or comments, single spaces. */
export const wordsOf = (html: string): string =>
  unescape(html.slice(html.indexOf('<body>')).replace(/<!--[\s\S]*?-->/g, '').replace(/<\/?(?:strong|span|small|em)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
/** The one tag that matches, and one of its attributes. */
export const attr = (html: string, tag: RegExp, name: string): string => {
  const [found, ...more] = html.match(new RegExp(tag, 'g')) ?? [];
  assert(found && !more.length, `there should be one tag like ${tag}`);
  return unescape(new RegExp(`\\b${name}="([^"]*)"`).exec(found)?.[1] ?? '');
};

/** The rows of the table under a heading, each as its cells' words (less the mark that lets a long word break). */
export const rowsUnder = (html: string, id: string): string[][] => {
  const table = /<tbody>([\s\S]*?)<\/tbody>/.exec(html.slice(html.indexOf(`id="${id}"`)))?.[1] ?? '';
  return [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(([, row]) =>
    [...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/g)].map(([, cell]) => unescape(cell.replace(/<span class="page-local"/g, ' $&').replace(/<[^>]+>|\u00ad/g, '')).trim()),
  );
};

/** One page of each kind, drawn as a pull request's preview has it too. */
export const PREVIEWED = ['about', 'europe', 'world/capitals', 'china/guangdong'];

/** Built once for both suites: the live site's pages, and those few of a preview's. */
let built: ReturnType<typeof build> | undefined;
const build = async () => {
  const asset = (url: string): string => `/assets/${url.split('/').pop()}`;
  const live = await buildPages({ asset, tags: [] });
  const preview = await buildPages({ asset, tags: stageMetaTags('preview', '0123456789abcdef') }, PREVIEWED.map((path) => `${path}.html`));
  return { ...live, preview: preview.files };
};
export const drawn = () => (built ??= build());
