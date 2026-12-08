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

// After a deploy, an open tab asks for screen files that no longer exist. Reload once to get the new
// version (B1); if that already happened moments ago, the error boundary shows a Reload button.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnce()) event.preventDefault();
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <Root />
    </ErrorBoundary>
  </React.StrictMode>,
);
