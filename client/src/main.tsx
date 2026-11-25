/**
 * Point d’entrée du client Stério.
 * Charge la police Nunito embarquée (pas de CDN) puis monte l’application.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

/* Variantes Nunito nécessaires à l’UI — fichiers locaux via @fontsource. */
import '@fontsource/nunito/400.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';

import './theme/global.css';
import { App } from './App';

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Élément racine #root introuvable dans index.html.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
