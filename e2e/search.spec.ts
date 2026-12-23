// What search engines and AI crawlers get, as the built site serves it (search and AI visibility audit,
// 15 Dec 2026): the page's own words, the files written for crawlers, and the title each screen gives the tab.
// The words themselves are checked by scripts/tests/page.test.ts.
import { expect, test } from './fixtures';

const TITLE = 'EarthQuiz: daily geography quiz and map games';

test.describe('search', () => {
  test('the page as served has its title, structured data and own words, and the app replaces the words', async ({ page, request }) => {
    const html = await (await request.get('/')).text();
    expect(html).toContain(`<title>${TITLE}</title>`);
    expect(html).toContain('EarthQuiz is the daily geography quiz at earthquiz.org.');
    const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? 'null') as { '@graph': Array<{ '@type': string }> };
    expect(data['@graph'].map((node) => node['@type'])).toEqual(['WebSite', 'WebApplication']);

    // The bare address, as a search engine asks for it: with nothing saved it opens on Home (src/app/frontDoor.ts).
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /^Home/ })).toBeVisible();
    await expect(page.locator('.site-about')).toHaveCount(0);
    await expect(page.getByText('EarthQuiz is the daily geography quiz')).toHaveCount(0);
  });

  test('robots.txt, sitemap.xml and llms.txt are served as themselves', async ({ request }) => {
    const files: Array<[string, RegExp, string]> = [
      ['/robots.txt', /text\/plain/, 'Content-Signal: search=yes, ai-input=yes'],
      ['/sitemap.xml', /xml/, '<loc>https://earthquiz.org/</loc>'],
      ['/llms.txt', /text\/plain/, '# EarthQuiz'],
    ];
    for (const [path, type, line] of files) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      expect(response.headers()['content-type'], path).toMatch(type);
      expect(await response.text(), path).toContain(line);
    }
  });

  test('each screen names the browser tab', async ({ page }) => {
    // The page the site opens on (Home, for a visitor with nothing saved) keeps the site's own title, the one a
    // search result shows.
    await page.goto('/');
    await expect(page).toHaveURL(/#\/home$/);
    await expect(page).toHaveTitle(TITLE);
    // A link straight to a place: World at first, then the place's name once the maps have loaded.
    await page.goto('/#/learn/world/FRA');
    await expect(page).toHaveTitle('Learn: France · EarthQuiz');
    const tabs = page.getByRole('navigation', { name: 'Main' });
    const scopes = page.getByRole('group', { name: 'World or China' });
    await tabs.getByRole('link', { name: 'Passport' }).click();
    await expect(page).toHaveTitle('Passport: World · EarthQuiz');
    await scopes.getByRole('button', { name: 'China' }).click();
    await expect(page).toHaveTitle('Passport: China · EarthQuiz');
    await tabs.getByRole('link', { name: 'Games' }).click();
    await expect(page).toHaveTitle('Games: China · EarthQuiz');
    await scopes.getByRole('button', { name: 'World' }).click();
    await expect(page).toHaveTitle('Games: World · EarthQuiz');
    // Home again, by the logo: the site's own title, and 中国's Home has its own.
    await page.getByRole('link', { name: 'EarthQuiz, Home' }).click();
    await expect(page).toHaveTitle(TITLE);
    await scopes.getByRole('button', { name: 'China' }).click();
    await expect(page).toHaveTitle('Home: China · EarthQuiz');
  });
});

test.describe('search, with scripts off', () => {
  test.use({ javaScriptEnabled: false });

  test('the page shows its own words', async ({ page }) => {
    await page.goto('/');
    const about = page.locator('.site-about');
    await expect(about.getByRole('heading', { name: 'EarthQuiz' })).toBeVisible();
    // Clear until needed (src/ui/shell.css): shown at once where the browser says scripts are off, and after
    // three seconds anywhere the app hasn't started.
    await expect(about).toHaveCSS('opacity', '1');
    // By its own element: Playwright leaves <noscript> out of the text of anything around it.
    const line = about.locator('noscript p');
    await expect(line).toBeVisible();
    await expect(line).toHaveText('EarthQuiz needs JavaScript. Turn it on, then reload this page.');
  });
});
