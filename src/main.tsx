import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';
import * as store from './state/store';
import * as actions from './state/actions';
import * as session from './persist/session';
import * as exporter from './export/exporter';
import { player } from './engine/player';
import * as effects from './engine/effects';
import * as gltransitions from './engine/gltransitions';
import * as compositor from './engine/compositor';
import * as aiTools from './ai/tools';
import * as assistant from './ai/assistant';

createRoot(document.getElementById('root')!).render(<App />);

// Outils de diagnostic accessibles depuis la console du navigateur avec ?debug dans l'adresse.
if (import.meta.env.DEV || new URLSearchParams(location.search).has('debug')) {
  (window as unknown as Record<string, unknown>).atelier = { store, actions, session, exporter, player, effects, gltransitions, compositor, aiTools, assistant };
}
