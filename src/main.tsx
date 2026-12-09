import React from 'react';
import ReactDOM from 'react-dom/client';
// Self-hosted fonts (OFL), bundled: no requests to third-party font servers.
import '@fontsource-variable/source-serif-4/index.css';
import '@fontsource-variable/source-sans-3/index.css';
import './ui/tokens.css';
import './styles.css';
import './screens/home.css';
import Root from './Root';
import { ErrorBoundary, reloadOnce } from './ui/Recovery';
import { installRecords } from './beta/records';
import { BETA_ON } from './beta/switch';
import { installTabletFit } from './app/tabletFit';
import { isOldHost, MoveArrival, MoveAway, redirectFromOldHost, takeMoveData } from './app/move';

// After a deploy, an open tab asks for screen files that no longer exist. Reload once to get the new
// version (B1); if that already happened moments ago, the error boundary shows a Reload button.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnce()) event.preventDefault();
});

// On a tablet held upright, the column is drawn larger to fill the screen (src/app/tabletFit.ts).
installTabletFit();

// The rename to EarthQuiz (docs/RENAME-EARTHQUIZ.md): the old address only moves progress, and the new
// one takes it in. Read before anything renders.
const oldHost = isOldHost();
const leaving = oldHost && redirectFromOldHost();
const moveData = oldHost ? null : takeMoveData();

// Beta records of play: uncaught errors, and sending what's queued (nothing at all unless joined; never
// from the old address, which only moves progress).
if (!oldHost && BETA_ON) installRecords();

if (!leaving) {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary>
        {oldHost ? (
          <MoveAway />
        ) : (
          <>
            <Root />
            {moveData ? <MoveArrival data={moveData} /> : null}
          </>
        )}
      </ErrorBoundary>
    </React.StrictMode>,
  );
}
