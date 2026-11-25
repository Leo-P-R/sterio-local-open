/**
 * Tests de bout en bout de l’application empaquetée.
 * Pas de navigateur Playwright : on pilote le binaire produit par `npm run pack`.
 */

import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  // Les captures de la fiche Store sont produites à la demande, puis
  // versionnées. La CI ne les régénère pas.
  testIgnore: process.env.STERIO_STORE_CAPTURES === '1' ? [] : ['**/store-captures.spec.ts'],
  timeout: 300_000,
  expect: { timeout: 30_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  outputDir: '../e2e-results/test-output',
});
