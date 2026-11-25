/**
 * Process enfant du test de durabilité.
 *
 * Arguments : `<dataDir> <compteur> <migrationsDir> <appVersion>`.
 * Ouvre le dossier avec la même fonction que le démarrage, insère des
 * lignes une par une (chaque `await` est un commit confirmé), puis publie
 * le compteur. Le fichier n'est remplacé qu'après `fsync`, pour qu'un
 * SIGKILL pendant l'écriture laisse le dernier compteur intact.
 */

import fs from 'node:fs';

import { openPersistentDatabase } from './index.js';
import { users } from './schema.js';

const [dataDir, counterPath, migrationsDir, appVersion] = process.argv.slice(2);

if (!dataDir || !counterPath || !migrationsDir || !appVersion) {
  console.error('Arguments attendus : <dataDir> <compteur> <migrationsDir> <appVersion>');
  process.exit(1);
}

const opened = await openPersistentDatabase({ dataDir, migrationsDir, appVersion });

let confirmed = 0;
for (;;) {
  await opened.db.insert(users).values({});
  confirmed += 1;

  const temporary = `${counterPath}.tmp`;
  const fd = fs.openSync(temporary, 'w');
  try {
    fs.writeSync(fd, `${confirmed}\n`);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(temporary, counterPath);
}
