# Notices des composants tiers

Stério est distribué sous la licence AGPL-3.0-only, dont le texte est dans `LICENSE`.
Les composants ci-dessous sont embarqués dans l’application. Chacun reste sous sa propre licence.
Aucune de ces licences n’interdit de distribuer le composant avec un programme sous AGPL-3.0.

La liste vient des dépendances de production de `client`, `server` et `desktop`,
y compris leurs dépendances transitives, aux versions figées dans `package-lock.json` pour la 1.0.0.
S’y ajoutent le binaire Electron et les polices copiées dans `server/assets/fonts/`.
Les outils utilisés seulement pour développer ou construire (TypeScript, Vite, esbuild,
electron-builder, Playwright, les paquets `@types`) ne sont pas dans l’application : ils ne sont pas listés.

## Polices

### DejaVu Sans

Fichiers embarqués pour les PDF : `server/assets/fonts/DejaVuSans.ttf` et `server/assets/fonts/DejaVuSans-Bold.ttf`.

- Copyright (c) 2003 Bitstream, Inc. Police Bitstream Vera. Bitstream Vera est une marque de Bitstream, Inc.
- Copyright (c) 2006 Tavmjong Bah. Glyphes importés des polices Arev.
- Modifications DejaVu : domaine public.
- Licence : licence DejaVu, fondée sur la licence Bitstream Vera. Elle est permissive.
  Une police modifiée ne peut pas reprendre les noms « Bitstream » ou « Vera ».
  Les fichiers distribués ici s’appellent DejaVu.
- Texte : <https://dejavu-fonts.github.io/License.html>

### Nunito

Paquet `@fontsource/nunito` 5.3.0, intégré à l’interface.

- Copyright 2014 The Nunito Project Authors (<https://github.com/googlefonts/nunito>).
- Licence : SIL Open Font License 1.1 (OFL-1.1).
- Le nom de police réservé est Nunito. La police reste sous l’OFL : elle n’est pas replacée sous l’AGPL.
  L’OFL autorise à l’embarquer dans un logiciel.
- Texte : <https://scripts.sil.org/OFL>

## Exécution

### Electron 45.4.1

Licence du paquet : MIT. Auteur : Electron Community.

L’application empaquetée contient le binaire Electron. Ce binaire inclut Chromium, Node.js
et d’autres composants, sous leurs propres licences (notamment BSD pour Chromium).
Leurs notices sont livrées avec ce binaire, dans `LICENSES.chromium.html`.

### @electric-sql/pglite 0.5.17

Le paquet npm est sous Apache-2.0. Le moteur PostgreSQL compilé en WebAssembly
et les modifications de ses sources sont sous la licence PostgreSQL, qui est une licence
permissive de type BSD. Les deux sont compatibles avec une distribution AGPL-3.0.
Le dépôt amont publie les deux textes et permet de choisir :
<https://github.com/electric-sql/pglite/blob/main/LICENSE> et
<https://github.com/electric-sql/pglite/blob/main/POSTGRES-LICENSE>.

PGlite est aussi dans le tableau suivant, avec la licence déclarée par le paquet (Apache-2.0).

## Bibliothèques JavaScript

Chaque ligne est un paquet dont le code est embarqué (regroupé dans l’interface,
regroupé dans le processus principal, ou copié hors de l’archive pour PGlite).

| Composant | Version | Licence |
|---|---|---|
| `@dnd-kit/accessibility` | 3.1.1 | MIT |
| `@dnd-kit/core` | 6.3.1 | MIT |
| `@dnd-kit/sortable` | 10.0.0 | MIT |
| `@dnd-kit/utilities` | 3.2.2 | MIT |
| `@electric-sql/pglite` | 0.5.17 | Apache-2.0 |
| `@fastify/accept-negotiator` | 2.1.2 | MIT |
| `@fastify/ajv-compiler` | 4.0.8 | MIT |
| `@fastify/busboy` | 3.2.6 | MIT |
| `@fastify/deepmerge` | 3.2.4 | MIT |
| `@fastify/error` | 4.3.0 | MIT |
| `@fastify/fast-json-stringify-compiler` | 5.2.0 | MIT |
| `@fastify/forwarded` | 3.1.2 | MIT |
| `@fastify/merge-json-schemas` | 0.2.2 | MIT |
| `@fastify/multipart` | 10.1.9 | MIT |
| `@fastify/proxy-addr` | 5.1.3 | MIT |
| `@fastify/send` | 4.2.1 | MIT |
| `@fastify/static` | 10.1.12 | MIT |
| `@fontsource/nunito` | 5.3.0 | OFL-1.1 |
| `@isaacs/nonrecursive-glob-match` | 1.1.0 | BlueOak-1.0.0 |
| `@lukeed/ms` | 2.0.2 | MIT |
| `@pdf-lib/fontkit` | 1.1.1 | MIT |
| `@pdf-lib/standard-fonts` | 1.0.0 | MIT |
| `@pdf-lib/upng` | 1.0.1 | MIT |
| `@pinojs/redact` | 0.4.0 | MIT |
| `@remix-run/router` | 1.23.4 | MIT |
| `abort-controller` | 3.0.0 | MIT |
| `abstract-logging` | 2.0.1 | MIT |
| `ajv` | 8.20.0 | MIT |
| `ajv-formats` | 3.0.1 | MIT |
| `ansi-regex` | 5.0.1 | MIT |
| `ansi-styles` | 4.3.0 | MIT |
| `archiver` | 8.0.0 | MIT |
| `async` | 3.2.6 | MIT |
| `atomic-sleep` | 1.0.0 | MIT |
| `avvio` | 9.3.1 | MIT |
| `b4a` | 1.9.0 | Apache-2.0 |
| `balanced-match` | 4.0.4 | MIT |
| `bare-buffer` | 3.7.3 | Apache-2.0 |
| `bare-events` | 2.9.2 | Apache-2.0 |
| `bare-fs` | 4.8.5 | Apache-2.0 |
| `bare-path` | 3.1.3 | Apache-2.0 |
| `bare-stream` | 2.13.4 | Apache-2.0 |
| `bare-url` | 2.5.8 | Apache-2.0 |
| `base64-js` | 1.5.1 | MIT |
| `brace-expansion` | 5.0.13 | MIT |
| `buffer` | 6.0.3 | MIT |
| `buffer-crc32` | 1.0.0 | MIT |
| `bwip-js` | 4.11.4 | MIT |
| `camelcase` | 5.3.1 | MIT |
| `cliui` | 6.0.0 | ISC |
| `color-convert` | 2.0.1 | MIT |
| `color-name` | 1.1.4 | MIT |
| `compress-commons` | 7.0.1 | MIT |
| `content-disposition` | 3.1.0 | MIT |
| `cookie` | 2.0.2 | MIT |
| `core-util-is` | 1.0.3 | MIT |
| `crc-32` | 1.2.2 | Apache-2.0 |
| `crc32-stream` | 7.0.1 | MIT |
| `decamelize` | 1.2.0 | MIT |
| `depd` | 2.0.0 | MIT |
| `dequal` | 2.0.3 | MIT |
| `dijkstrajs` | 1.0.3 | MIT |
| `drizzle-orm` | 0.44.7 | Apache-2.0 |
| `emoji-regex` | 8.0.0 | MIT |
| `escape-html` | 1.0.3 | MIT |
| `event-target-shim` | 5.0.1 | MIT |
| `events` | 3.3.0 | MIT |
| `events-universal` | 1.0.1 | Apache-2.0 |
| `fast-decode-uri-component` | 1.0.1 | MIT |
| `fast-deep-equal` | 3.1.3 | MIT |
| `fast-fifo` | 1.3.2 | MIT |
| `fast-json-stringify` | 7.3.9 | MIT |
| `fast-querystring` | 1.1.2 | MIT |
| `fast-uri` | 3.1.9 | BSD-3-Clause |
| `fast-uri` | 4.2.3 | BSD-3-Clause |
| `fastify` | 5.12.8 | MIT |
| `fastify-plugin` | 6.0.1 | MIT |
| `fastq` | 1.20.3 | ISC |
| `find-my-way` | 9.10.2 | MIT |
| `find-up` | 4.1.0 | MIT |
| `get-caller-file` | 2.0.5 | ISC |
| `glob` | 14.0.6 | BlueOak-1.0.0 |
| `http-errors` | 2.0.1 | MIT |
| `ieee754` | 1.2.1 | BSD-3-Clause |
| `inherits` | 2.0.4 | ISC |
| `ipaddr.js` | 2.5.0 | MIT |
| `is-fullwidth-code-point` | 3.0.0 | MIT |
| `is-stream` | 4.0.1 | MIT |
| `isarray` | 1.0.0 | MIT |
| `js-tokens` | 4.0.0 | MIT |
| `json-schema-ref-resolver` | 3.0.1 | MIT |
| `json-schema-traverse` | 1.0.0 | MIT |
| `lazystream` | 1.0.1 | MIT |
| `light-my-request` | 6.8.1 | BSD-3-Clause |
| `locate-path` | 5.0.0 | MIT |
| `loose-envify` | 1.4.0 | MIT |
| `lru-cache` | 11.5.3 | BlueOak-1.0.0 |
| `lucide-react` | 1.77.0 | ISC |
| `mime` | 3.0.0 | MIT |
| `minimatch` | 11.0.9 | BlueOak-1.0.0 |
| `minimatch` | 10.2.6 | BlueOak-1.0.0 |
| `minipass` | 7.1.3 | BlueOak-1.0.0 |
| `normalize-path` | 3.0.0 | MIT |
| `on-exit-leak-free` | 2.1.2 | MIT |
| `p-limit` | 2.3.0 | MIT |
| `p-locate` | 4.1.0 | MIT |
| `p-try` | 2.2.0 | MIT |
| `pako` | 1.0.11 | (MIT AND Zlib) |
| `path-exists` | 4.0.0 | MIT |
| `path-scurry` | 3.0.0 | BlueOak-1.0.0 |
| `pdf-lib` | 1.17.1 | MIT |
| `pend` | 1.2.0 | MIT |
| `pino` | 10.4.0 | MIT |
| `pino-abstract-transport` | 3.0.0 | MIT |
| `pino-std-serializers` | 7.1.0 | MIT |
| `pngjs` | 5.0.0 | MIT |
| `process` | 0.11.10 | MIT |
| `process-nextick-args` | 2.0.1 | MIT |
| `process-warning` | 5.1.1 | MIT |
| `qrcode` | 1.5.4 | MIT |
| `quick-format-unescaped` | 4.0.4 | MIT |
| `react` | 18.3.1 | MIT |
| `react-dom` | 18.3.1 | MIT |
| `react-router` | 6.30.6 | MIT |
| `react-router-dom` | 6.30.6 | MIT |
| `readable-stream` | 2.3.8 | MIT |
| `readable-stream` | 4.8.0 | MIT |
| `readdir-glob` | 3.0.0 | Apache-2.0 |
| `real-require` | 1.0.0 | MIT |
| `require-directory` | 2.1.1 | MIT |
| `require-from-string` | 2.0.2 | MIT |
| `require-main-filename` | 2.0.0 | ISC |
| `ret` | 0.5.1 | MIT |
| `reusify` | 1.1.0 | MIT |
| `rfdc` | 1.4.1 | MIT |
| `safe-buffer` | 5.1.2 | MIT |
| `safe-buffer` | 5.2.1 | MIT |
| `safe-regex2` | 5.1.2 | MIT |
| `safe-stable-stringify` | 2.5.0 | MIT |
| `scheduler` | 0.23.2 | MIT |
| `secure-json-parse` | 4.1.1 | BSD-3-Clause |
| `semver` | 7.8.6 | ISC |
| `set-blocking` | 2.0.0 | ISC |
| `set-cookie-parser` | 3.2.3 | MIT |
| `setprototypeof` | 1.2.0 | ISC |
| `sonic-boom` | 4.2.1 | MIT |
| `split2` | 4.2.0 | ISC |
| `statuses` | 2.0.2 | MIT |
| `streamx` | 2.28.1 | MIT |
| `string-width` | 4.2.3 | MIT |
| `string_decoder` | 1.1.1 | MIT |
| `string_decoder` | 1.3.0 | MIT |
| `strip-ansi` | 6.0.1 | MIT |
| `tar-stream` | 3.2.2 | MIT |
| `teex` | 1.0.1 | MIT |
| `text-decoder` | 1.2.7 | Apache-2.0 |
| `thread-stream` | 4.2.1 | MIT |
| `toad-cache` | 3.7.4 | MIT |
| `toidentifier` | 1.0.1 | MIT |
| `tslib` | 2.9.1 | 0BSD |
| `tslib` | 1.14.1 | 0BSD |
| `util-deprecate` | 1.0.2 | MIT |
| `which-module` | 2.0.1 | ISC |
| `wrap-ansi` | 6.2.0 | MIT |
| `y18n` | 4.0.3 | ISC |
| `yargs` | 15.4.1 | MIT |
| `yargs-parser` | 18.1.3 | ISC |
| `yauzl` | 3.4.0 | MIT |
| `zip-stream` | 7.0.5 | MIT |

## Lecture des licences du tableau

- MIT, ISC, BSD-3-Clause, 0BSD, Apache-2.0 et BlueOak-1.0.0 sont des licences permissives.
- BlueOak-1.0.0 : <https://blueoakcouncil.org/license/1.0.0>.
- `(MIT AND Zlib)` : les deux licences s’appliquent ; toutes deux sont permissives. C’est le cas de `pako`.
- OFL-1.1 : police Nunito, détaillée plus haut. Elle reste sous l’OFL.

Aucune entrée n’est sous une licence propriétaire, sous GPL-2.0 seule,
sous une clause non commerciale, ni sous une licence qui interdirait
de la distribuer avec un programme AGPL-3.0.
