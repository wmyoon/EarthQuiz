// About EarthQuiz (/about): what it is, how the Daily works, how to improve (pages/Improve.tsx), where the facts and
// borders come from, and common questions. Neutral about borders and disputed places, like the rest of the app (engine/facts.ts).
//
// The app shows the same words on a screen of its own, opened from Settings (screens/About.tsx; WM, 26 Dec 2026):
// `aboutText` is all of it but the two buttons at the foot, which lead into the app.
import type { ReactNode } from 'react';
import { IMPROVE_HEADING, improveText } from './Improve';
import type { PublicPage } from './render';

// What the data holds: scripts/tests/pages.test.ts checks each of these, and the years below, against public/data.
const WORLD_PLACES = 212;
const CHINA_PLACES = 34;

export const ABOUT_HEADING = 'About EarthQuiz';

export const aboutText: ReactNode = (
    <>
      {/* The first sentences are the home page's own (index.html): the same words wherever EarthQuiz is described. */}
      <p className="page-lead">
        EarthQuiz is the daily geography quiz at earthquiz.org. It’s free and runs in your browser, with games for the
        countries of the world and for China’s provinces.
      </p>
      <p>It’s made by one person, and it’s in beta testing, for adults (18+).</p>

      <h2>What’s in it</h2>
      <p>
        <a href="/world">World</a> covers {WORLD_PLACES} countries and territories, and <a href="/china">China</a> {CHINA_PLACES} places.
        Both have their own Daily, and games you can play as often as you like. <a href="/how-to-play">How to play</a> explains them all.
      </p>
      <p>
        Learn has a page for every place, with its outline, capital, population, area and neighbours, and tables to study
        from.
      </p>

      <h2>How the Daily works</h2>
      <p>
        Everyone gets the same five questions. The date alone decides them, so nothing about you or how you’ve played
        changes what comes up. You get one go.
      </p>
      <p>
        A new Daily starts at 00:00 UTC. That’s midnight in London in winter and 1am in summer, 8am in Beijing, and 7pm
        the evening before in New York (8pm in summer).
      </p>

      <h2>{IMPROVE_HEADING}</h2>
      {improveText}

      <h2>Where the facts come from</h2>
      <h3>World</h3>
      <ul>
        <li>
          <strong>Population:</strong> <a href="https://data.worldbank.org/indicator/SP.POP.TOTL">World Bank</a>, 2024
          (2022 for Kosovo and South Sudan)
        </li>
        <li>
          <strong>Area:</strong> <a href="https://data.worldbank.org/indicator/AG.SRF.TOTL.K2">World Bank</a>, with some
          figures corrected from the CIA World Factbook
        </li>
        <li>
          <strong>Borders:</strong> <a href="https://www.naturalearthdata.com/">Natural Earth</a>, and OpenStreetMap for
          Monaco
        </li>
        <li>
          <strong>Outlines:</strong> OpenStreetMap’s coasts and the U.S. Department of State’s borders, joined by{' '}
          <a href="https://fieldmaps.io/data">FieldMaps</a>
        </li>
      </ul>
      <h3>China</h3>
      <ul>
        <li>
          <strong>Population:</strong> official figures for the end of 2025; the mainland’s are rounded to the nearest
          10,000
        </li>
        <li>
          <strong>Area:</strong> official figures, most of them from China’s National Bureau of Statistics
        </li>
        <li>
          <strong>Borders:</strong> World Bank Official Boundaries
        </li>
        <li>
          <strong>Outlines:</strong> the same, and OpenStreetMap for Beijing, Tianjin, Shanghai, Hong Kong and Macau
        </li>
      </ul>
      <p>In Learn, every population has its year and every fact its source.</p>
      <p className="page-small">
        Countries’ outlines are © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>, U.S.
        Department of State, FieldMaps, under the <a href="/data/outlines/LICENSE.txt">Open Database Licence</a>. Monaco
        on the maps, and the outlines of Beijing, Tianjin, Shanghai, Hong Kong and Macau, are © OpenStreetMap contributors,
        under the same licence. Monaco comes by way of geoBoundaries.
      </p>

      <h2>How borders are drawn</h2>
      <p>
        On the world map, borders follow Natural Earth, which draws them as they stand in practice (de facto), not as they
        are claimed. On the China map, they follow World Bank Official Boundaries. Shapes are simplified so that maps load
        quickly, which leaves out the smallest details.
      </p>
      <p>
        A country’s outline on its own is more detailed, with disputed borders where the map has them. Grey in an outline
        is land on the same island that the games don’t ask about.
      </p>

      <h2>Common questions</h2>
      <h3>Is EarthQuiz free?</h3>
      <p>Yes. There are no ads, and your data is never sold.</p>
      <h3>Do I need an account?</h3>
      <p>No email or password. You join the beta test without giving a name. You choose a player name, which can be made up, only for a league.</p>
      <h3>What do I need to play?</h3>
      <p>A web browser, on a phone, tablet or computer. There’s nothing to install.</p>
      <h3>Can I play without a connection?</h3>
      <p>Yes, after your first visit: EarthQuiz keeps a copy of itself on your device. Leagues need a connection.</p>
      <h3>What does EarthQuiz record?</h3>
      <p>
        Each visit, and a score sheet for each game, under a random ID number. EarthQuiz never asks who you are, and uses no cookies. The{' '}
        <a href="/#/beta">data policy</a> has the details.
      </p>
      <h3>Is this the EarthQuiz with satellite images?</h3>
      <p>
        No. That’s an earlier project of the same name, for teaching geoscience with Street View, satellite and other
        online images. The two aren’t connected.
      </p>
    </>
);

export const about: PublicPage = {
  path: 'about',
  type: 'AboutPage',
  title: 'About EarthQuiz, the daily geography quiz',
  description:
    'What EarthQuiz is, how its daily geography quiz works, where its populations, areas and borders come from, and answers to common questions.',
  name: ABOUT_HEADING,
  group: 'EarthQuiz',
  heading: ABOUT_HEADING,
  body: (
    <>
      {aboutText}

      <p className="page-buttons">
        <a className="button secondary" href="/how-to-play">
          How to play
        </a>
        <a className="button primary" href="/">
          Play EarthQuiz
        </a>
      </p>
    </>
  ),
};
