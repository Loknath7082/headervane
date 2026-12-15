import React from 'react';
import { createRoot } from 'react-dom/client';

// Self-hosted variable fonts: zero third-party requests, CSP `font-src 'self'`.
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';

import App from './App';
import './index.css';
import { applyTheme, readStoredTheme } from './utils/theme';

// Paint the stored theme before React mounts so there is no light flash.
applyTheme(readStoredTheme());

const container = document.getElementById('root');
if (!container) {
  throw new Error('Root element not found');
}

const root = createRoot(container);
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
