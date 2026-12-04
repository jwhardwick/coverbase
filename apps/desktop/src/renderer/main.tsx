import { createRoot } from 'react-dom/client';
import type { Bridge } from '../shared/ipc.ts';
import { App } from './app.tsx';
import { startPreferences } from './hooks/preferences.ts';
import '../tokens/tokens.css';
import './styles/base.css';

declare global {
  interface Window {
    app: Bridge;
  }
}

startPreferences();
createRoot(document.getElementById('root')!).render(
  <App bridge={window.app} />,
);
