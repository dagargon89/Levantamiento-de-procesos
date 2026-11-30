import './env.js';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from './db/index.js';
import { seedDatabase } from './db/seed.js';
import { createApp } from './app.js';
import { resolveAdminFromEnv } from './auth.js';

const db = getDb();
seedDatabase(db);

const admin = resolveAdminFromEnv();
const app = createApp(db, { admin });
if (admin.tipo === 'nadie') {
  console.warn('APP_PASSWORD no está definido: nadie podrá entrar a la app (ni como administrador).');
} else if (admin.tipo === 'contrasena') {
  console.log('Acceso por invitación: el administrador (con contraseña) aprueba a cada persona y es el único que puede borrar procesos.');
} else {
  console.log('Modo de desarrollo sin APP_PASSWORD: no se pide acceso y cualquiera cuenta como administrador.');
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
