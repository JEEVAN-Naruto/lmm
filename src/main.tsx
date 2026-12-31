import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Recover cleanly if a previous SPA fallback rendered the app shell on an /assets/* or /ocr/* URL
if (
  typeof window !== 'undefined' &&
  (window.location.pathname.startsWith('/assets/') || window.location.pathname.startsWith('/ocr/'))
) {
  window.history.replaceState(null, '', '/');
}

// Guard against stale Vite asset preload mismatches across rebuilds
if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    if (!sessionStorage.getItem('lm_chunk_reload_once')) {
      sessionStorage.setItem('lm_chunk_reload_once', '1');
      window.location.replace('/');
    }
  });
}

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        reg.update().catch(() => {});
      })
      .catch((err) => {
        console.warn('Service worker registration skipped:', err);
      });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
