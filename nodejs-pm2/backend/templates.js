// Modèles d'un nouveau projet créé sans archive. Chaque serveur écoute sur `process.env.PORT`.
import { PmError } from './validate.js';

const listen = (what) => `const port = Number(process.env.PORT) || 3000;\n${what}.listen(port, () => console.log(\`Écoute sur le port \${port}\`));\n`;

const TEMPLATES = {
  http: {
    index: `const http = require('node:http');\n\nconst server = http.createServer((req, res) => {\n  res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });\n  res.end('Bonjour depuis Node.js\\n');\n});\n\n${listen('server')}`,
  },
  express: {
    dependencies: { express: '^5.1.0' },
    index: `const express = require('express');\n\nconst app = express();\napp.get('/', (req, res) => res.send('Bonjour depuis Express'));\n\n${listen('app')}`,
  },
  // Sans minuterie, le processus s'arrêterait aussitôt et le contrôle de santé échouerait.
  empty: { index: '// Écrivez votre application ici.\nsetInterval(() => {}, 60_000);\n' },
};

export const TEMPLATE_IDS = Object.keys(TEMPLATES);

/** → [[nom, contenu]] ; `name` est déjà validé par `appName`. */
export function templateFiles(id, name) {
  if (!Object.hasOwn(TEMPLATES, id)) throw new PmError('invalid_template');
  const { index, dependencies } = TEMPLATES[id];
  const pkg = { name, version: '1.0.0', private: true, main: 'index.js', scripts: { start: 'node index.js' }, ...(dependencies ? { dependencies } : {}) };
  return [['package.json', `${JSON.stringify(pkg, null, 2)}\n`], ['index.js', index]];
}
