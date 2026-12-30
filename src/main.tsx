import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { MASTER_ADDRESSES } from './lib/masterData';
import { setMasterAddress } from './lib/thaiAddress';
import './index.css';

// Initialize CMP Master Address once at startup
setMasterAddress(MASTER_ADDRESSES);

// Privacy cleanup: remove any legacy AI API key previously saved in localStorage
try {
  const keysToRemove: string[] = [];
  for (let i = 0; i < window.localStorage.length; i++) {
    const k = window.localStorage.key(i);
    if (k && /gemini|ai[_-]?key|apikey/i.test(k)) {
      keysToRemove.push(k);
    }
  }
  for (const k of keysToRemove) {
    window.localStorage.removeItem(k);
  }
} catch {
  // ignore storage access errors
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
