import './env.js';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from './db/index.js';
import { seedDatabase } from './db/seed.js';
import { createApp } from './app.js';
import { resolveAuthFromEnv } from './auth.js';

const db = getDb();
seedDatabase(db);

const auth = resolveAuthFromEnv();
const app = createApp(db, { auth });
if (auth === 'locked') {
  console.warn('APP_PASSWORD no está definido: la app responde 503 hasta configurarlo.');
} else if (auth) {
  console.log(`Acceso protegido con usuario "${auth.user}".`);
}

// Serve built frontend in production if dist/client exists
const clientDistDir = path.resolve(process.cwd(), 'dist', 'client');
if (fs.existsSync(clientDistDir)) {
  app.use('/*', serveStatic({ root: './dist/client' }));
  app.get('*', (c) => {
    const html = fs.readFileSync(path.join(clientDistDir, 'index.html'), 'utf-8');
    return c.html(html);
  });
}

const port = Number(process.env.PORT ?? 3001);
console.log(`API Levantamiento de Procesos escuchando en http://localhost:${port}`);
serve({ fetch: app.fetch, port });
