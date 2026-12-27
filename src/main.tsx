import React from 'react';
import ReactDOM from 'react-dom/client';
// Self-hosted fonts (OFL), bundled: no requests to third-party font servers.
import '@fontsource-variable/source-serif-4/index.css';
import '@fontsource-variable/source-sans-3/index.css';
import './ui/tokens.css';
// The app's own styles, in this order: where two rules weigh the same, the later one wins.
import './styles/base.css';
import './styles/question.css';
import './styles/map.css';
import './styles/tables.css';
import './styles/feedback.css';
import './styles/globe.css';
import './styles/summary.css';
import './styles/learn.css';
import './styles/silhouette-guesses.css';
import './styles/passport.css';
import './styles/round.css';
import './styles/silhouette.css';
import './styles/quick-pick.css';
import './styles/size-off.css';
import './styles/capital-flight.css';
import './styles/round-phone.css';
import './styles/size-off-chain.css';
import './screens/home.css';
import Root from './Root';
import { ErrorBoundary, reloadOnce } from './ui/Recovery';
import { checkAccountOnOpen } from './beta/accountCheck';
import { installRecords } from './beta/records';
import { installSending } from './beta/send';
import { noteWayIn } from './beta/visitRecord';
import { BETA_ON } from './beta/switch';
import { installTabletFit } from './app/tabletFit';
import { registerServiceWorker } from './app/serviceWorker';
import { openFrontDoor } from './app/frontDoor';

// After a deploy, an open tab asks for screen files that no longer exist. Reload once to get the new
// version (B1); if that already happened moments ago, the error boundary shows a Reload button. Safari also
// sends this for files cancelled by leaving the page: reloadOnce tells the two apart.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnce(event.payload)) event.preventDefault();
});

// On a tablet held upright, the column is drawn larger to fill the screen (src/app/tabletFit.ts).
installTabletFit();

// The old address (Geofusion, before the rename) forwards to the same screen on earthquiz.org. Moving
// progress across was retired once everyone had moved (WM, 10 Dec 2026). Staging and previews (other
// hosts under geofusion.pages.dev) are left alone.
const oldHost = window.location.hostname === 'geofusion.pages.dev';
if (oldHost) {
  const { pathname, search, hash } = window.location;
  window.location.replace(`https://earthquiz.org${pathname}${search}${hash}`);
} else {
  // Beta records of play: uncaught errors, and sending what's queued (nothing at all unless joined).
  if (BETA_ON) {
    checkAccountOnOpen(); // first: it goes by when this device last saved anything
    installRecords();
    installSending(); // a league member's Daily that couldn't be sent when it was finished
    noteWayIn(); // before the address changes, below
  }
  // The offline copy (src/app/serviceWorker.ts). Not on the old address, which only forwards.
  registerServiceWorker();
  // A new player opens on Home, the screen with the globe (src/app/frontDoor.ts). Before the first draw, so the
  // app starts on that screen and never shows another first.
  openFrontDoor();
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ErrorBoundary>
        <Root />
      </ErrorBoundary>
    </React.StrictMode>,
  );
}
