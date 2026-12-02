import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import * as store from './state/store';
import * as actions from './state/actions';
import * as session from './persist/session';
import * as exporter from './export/exporter';
import { player } from './engine/player';

createRoot(document.getElementById('root')!).render(<App />);

// Outils de diagnostic accessibles depuis la console du navigateur avec ?debug dans l'adresse.
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
  (window as unknown as Record<string, unknown>).atelier = { store, actions, session, exporter, player };
}
