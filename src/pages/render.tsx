// The public pages (search and AI visibility audit, 15 Dec 2026, Stage 2): plain files with addresses of their own,
// for search engines to list and AI assistants to read. Every screen of the app is a #/ address, which both take for
// Home. They are drawn when the site is built (scripts/pages.ts), in the app's own wording, colours and fonts. They
// have no scripts of their own: no join window, and no play to record. None of this is in the app's bundle.
import { Fragment, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sans from '@fontsource-variable/source-sans-3/index.css?inline';
import serif from '@fontsource-variable/source-serif-4/index.css?inline';
import rules from '../app/daily-rules.css?inline';
import logo from '../ui/logo.webp';
import tokens from '../ui/tokens.css?inline';
import { about } from './About';
import { siteData } from './data';
import { howToPlay, oneDown } from './HowToPlay';
import { mapQuizzes } from './MapQuizzes';
import { otherQuizzes } from './OtherQuizzes';
import { placePages } from './Places';
import own from './pages.css?inline';
import { tables } from './Tables';

export const SITE = 'https://earthquiz.org/';

export type PublicPage = {
  /** Its address after the site's: 'about' is https://earthquiz.org/about, the file about.html. */
  path: string;
  /** The two lines a search result shows. */
  title: string;
  description: string;
  /** What it is to a machine (schema.org). */
  type: 'AboutPage' | 'WebPage';
  /** What links to it call it. */
  name: string;
  /** Which of the two lists at the foot of each page it's in. The places and the tables aren't: the pages they're within lead to them. */
  group?: 'Quizzes' | 'EarthQuiz';
  /** The pages it belongs to, widest first: World, then Europe. Shown above its heading. */
  within?: Array<Pick<PublicPage, 'path' | 'name'>>;
  heading: string;
  body: ReactNode;
};

/**
 * Every public page, its figures from the app's own data: `read` gives a file of public/data. The site map and the
 * links at the foot of each page come from this list.
 */
export const allPages = (read: (file: string) => unknown): PublicPage[] => {
  const data = siteData(read);
  const main = [...mapQuizzes(data), ...otherQuizzes(data), about, howToPlay];
  return [...main, ...tables(data, main), ...placePages(data, main)];
};

export type Build = {
  /** The built address of one of the app's files (a font, the logo), from its address in development. */
  asset: (url: string) => string;
  /** On staging and previews, the tags that keep a page out of search (scripts/stage.ts). */
  tags: Array<{ name: string; content: string }>;
};

/** The fonts' Latin letters: the pages have no Greek, Cyrillic or Vietnamese. */
const FACES = [serif, sans].flatMap((css) => css.match(/@font-face\s*{[^}]*-latin(?:-ext)?-wght-normal[^}]*}/g) ?? []);
const URL_IN_CSS = /url\(["']?([^"')]+)["']?\)/;
/** The plain Latin files, which every page uses: fetched at once, so the words don't shift when they arrive. */
const FIRST_FONTS = FACES.map((face) => URL_IN_CSS.exec(face)![1]).filter((url) => /-latin-wght-normal/.test(url));

/** Every page's styles, written into the page itself: it needs no other file to be readable. */
export const pageStyles = (asset: Build['asset']): string =>
  [...FACES.map((face) => face.replace(URL_IN_CSS, (_, url: string) => `url(${asset(url)})`)), tokens, oneDown(rules), own].join('\n');

const structuredData = (page: PublicPage): string =>
  JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': `${SITE}#website`, url: SITE, name: 'EarthQuiz' },
      {
        '@type': page.type,
        '@id': `${SITE}${page.path}`,
        url: `${SITE}${page.path}`,
        name: page.title,
        description: page.description,
        inLanguage: 'en',
        isPartOf: { '@id': `${SITE}#website` },
        ...(page.within && {
          breadcrumb: {
            '@type': 'BreadcrumbList',
            itemListElement: [...page.within, page].map(({ path, name }, index) => ({ '@type': 'ListItem', position: index + 1, name, item: `${SITE}${path}` })),
          },
        }),
      },
    ],
  }).replace(/</g, '\\u003c');

/** One of the pages, as the file that is served. `styles` is pageStyles, made smaller by the build. */
export const renderPage = (page: PublicPage, pages: PublicPage[], styles: string, { asset, tags }: Build): string => {
  const url = `${SITE}${page.path}`;
  const html = renderToStaticMarkup(
    <html lang="en">
      <head>
        <meta charSet="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover" />
        <title>{page.title}</title>
        <meta name="description" content={page.description} />
        {tags.map((tag) => (
          <meta key={tag.name} {...tag} />
        ))}
        <meta name="theme-color" content="#fff1e5" media="(prefers-color-scheme: light)" />
        <meta name="theme-color" content="#1c1f24" media="(prefers-color-scheme: dark)" />
        <link rel="canonical" href={url} />
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
        <link rel="icon" type="image/png" sizes="192x192" href="/favicon.png" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        {FIRST_FONTS.map((font) => (
          <link key={font} rel="preload" href={asset(font)} as="font" type="font/woff2" crossOrigin="" />
        ))}
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="EarthQuiz" />
        <meta property="og:title" content={page.title} />
        <meta property="og:description" content={page.description} />
        <meta property="og:url" content={url} />
        <meta property="og:image" content={`${SITE}og-image.png`} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta name="twitter:card" content="summary_large_image" />
        <style dangerouslySetInnerHTML={{ __html: styles }} />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData(page) }} />
      </head>
      <body>
        <header className="page-bar">
          <a className="page-home" href="/">
            <img src={asset(logo)} alt="" width={40} height={40} />
            EarthQuiz
          </a>
          <a className="button primary" href="/">
            Play
          </a>
        </header>
        <main>
          {page.within ? (
            <nav className="page-within" aria-label="You are in">
              <ul>
                {page.within.map(({ path, name }) => (
                  <li key={path}>
                    <a href={`/${path}`}>{name}</a>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
          <h1>{page.heading}</h1>
          {page.body}
        </main>
        <footer>
          <nav aria-label="EarthQuiz pages">
            {(['Quizzes', 'EarthQuiz'] as const).map((group) => (
              <Fragment key={group}>
                <p id={`in-${group}`}>{group}</p>
                <ul aria-labelledby={`in-${group}`}>
                  {pages
                    .filter((other) => other.group === group)
                    .map(({ path, name }) => (
                      <li key={path}>
                        <a href={`/${path}`} aria-current={path === page.path ? 'page' : undefined}>
                          {name}
                        </a>
                      </li>
                    ))}
                  {group === 'EarthQuiz' ? (
                    <li>
                      <a href="/#/beta">Data policy</a>
                    </li>
                  ) : null}
                </ul>
              </Fragment>
            ))}
          </nav>
        </footer>
      </body>
    </html>,
  );
  return `<!doctype html>\n${html}\n`;
};

/** sitemap.xml: every address a search engine can list. The app's screens are all #/ addresses, which it reads as one. */
export const siteMap = (pages: PublicPage[]): string =>
  [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...['', ...pages.map(({ path }) => path)].map((path) => `  <url><loc>${SITE}${path}</loc></url>`),
    '</urlset>',
    '',
  ].join('\n');
