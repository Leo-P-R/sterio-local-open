/**
 * Configuration Drizzle Kit — génération des migrations PostgreSQL.
 *
 * Les fichiers SQL générés vivent dans `src/db/migrations/`.
 * Le schéma source de vérité est `src/db/schema.ts`.
 * La génération ne se connecte pas : aucun identifiant de base n'est déclaré.
 */
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
  dialect: 'postgresql',
});
