import React from 'react';
import ReactDOM from 'react-dom/client';
// Self-hosted fonts (OFL), bundled: no requests to third-party font servers.
import '@fontsource-variable/source-serif-4/index.css';
import '@fontsource-variable/source-sans-3/index.css';
import './ui/tokens.css';
import './styles.css';
import './screens/home.css';
import Root from './Root';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
