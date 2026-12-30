import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { MASTER_ADDRESSES } from './lib/masterData';
import { setMasterAddress } from './lib/thaiAddress';
import './index.css';

// Initialize CMP Master Address once at startup
setMasterAddress(MASTER_ADDRESSES);

// Developer credit banner in DevTools Console (static non-PII text only)
console.info(
  '%c CMP SMART SCANNER \n%cFunction & Idea by AUM\n%cBetter by Design by Gamelnwzaaa007',
  'background:#D31924;color:#FFFFFF;font-size:22px;font-weight:800;padding:8px 16px;border-radius:10px;line-height:2;',
  'color:#010101;font-size:18px;font-weight:700;padding:4px 0;',
  'color:#D31924;font-size:18px;font-weight:700;padding:2px 0;',
);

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
