// modus.js — welcher Kalender laeuft: der eigene (/kalender) oder der
// gemeinsame mit Sophia (/kalender-mit-sophia).
//
// Beide Seiten laden denselben Code. Die gemeinsame Seite setzt
// <html data-modus="sophia">; daraus folgt hier alles, was sich unterscheidet:
// eigener Speicher, eigener Abgleich (eigener Block auf dem Server, eigene
// Passphrase), nur die Kalenderseite K, und die Uebernahme von Leos Terminen.

import { PROFILE } from './sync.js';

const sophia = typeof document !== 'undefined'
  && document.documentElement
  && document.documentElement.dataset.modus === 'sophia';

export const MODUS = sophia
  ? {
      name: 'sophia',
      speicher: 'sophia.v1',
      prefix: 'sophia.',                // Ansichts-Einstellungen dieses Browsers
      seiten: ['kalender'],
      sync: PROFILE.sophia,
    }
  : {
      name: 'kalender',
      speicher: 'kalender.v1',
      prefix: 'kalender.',
      seiten: null,                     // alle
      sync: PROFILE.kalender,
    };

/** Schluessel fuer eine Ansichts-Einstellung, getrennt je Kalender. */
export const pref = (k) => `${MODUS.prefix}${k}`;
