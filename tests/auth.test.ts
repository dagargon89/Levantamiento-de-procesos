import { describe, expect, it } from 'vitest';
import { createDatabase } from '../src/server/db/index.js';
import { createApp } from '../src/server/app.js';
import { resolveAuthFromEnv, type AuthConfig } from '../src/server/auth.js';

const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

function setup(auth: AuthConfig | null) {
  return createApp(createDatabase(':memory:'), { aiClient: null, auth });
}

describe('Autenticación de la app', () => {
  it('sin configuración la app queda abierta (desarrollo)', async () => {
    const app = setup(null);
    expect((await app.request('/api/procesos')).status).toBe(200);
  });

  it('con credenciales configuradas exige usuario y contraseña', async () => {
    const app = setup({ user: 'admin', password: 's3creta' });

    const sin = await app.request('/api/procesos');
    expect(sin.status).toBe(401);
    expect(sin.headers.get('WWW-Authenticate')).toMatch(/^Basic realm=/);

    const mal = await app.request('/api/procesos', { headers: { Authorization: basic('admin', 'otra') } });
    expect(mal.status).toBe(401);
    const malUser = await app.request('/api/procesos', { headers: { Authorization: basic('root', 's3creta') } });
    expect(malUser.status).toBe(401);

    const bien = await app.request('/api/procesos', { headers: { Authorization: basic('admin', 's3creta') } });
    expect(bien.status).toBe(200);
  });

  it('acepta contraseñas con dos puntos', async () => {
    const app = setup({ user: 'admin', password: 'a:b:c' });
    const res = await app.request('/api/procesos', { headers: { Authorization: basic('admin', 'a:b:c') } });
    expect(res.status).toBe(200);
  });

  it('deja /api/health sin credenciales para los chequeos de salud', async () => {
    const app = setup({ user: 'admin', password: 's3creta' });
    expect((await app.request('/api/health')).status).toBe(200);
  });

  it('modo bloqueado: todo responde 503 salvo el chequeo de salud', async () => {
    const app = setup('locked');
    expect((await app.request('/api/procesos')).status).toBe(503);
    expect((await app.request('/')).status).toBe(503);
    expect((await app.request('/api/procesos', { headers: { Authorization: basic('admin', 'x') } })).status).toBe(503);
    expect((await app.request('/api/health')).status).toBe(200);
  });

  it('resolveAuthFromEnv: producción sin contraseña falla cerrado', () => {
    expect(resolveAuthFromEnv({})).toBeNull();
    expect(resolveAuthFromEnv({ NODE_ENV: 'production' })).toBe('locked');
    expect(resolveAuthFromEnv({ NODE_ENV: 'production', APP_PASSWORD: '' })).toBe('locked');
    expect(resolveAuthFromEnv({ APP_PASSWORD: 'x' })).toEqual({ user: 'admin', password: 'x' });
    expect(resolveAuthFromEnv({ APP_PASSWORD: 'x', APP_USER: 'ana' })).toEqual({ user: 'ana', password: 'x' });
  });
});
