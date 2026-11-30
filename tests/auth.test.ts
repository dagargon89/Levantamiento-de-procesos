import { describe, expect, it } from 'vitest';
import { createDatabase } from '../src/server/db/index.js';
import { seedDatabase } from '../src/server/db/seed.js';
import { createApp } from '../src/server/app.js';
import {
  COOKIE_ADMIN,
  crearSesion,
  resolveAdminFromEnv,
  sesionValida,
  type AdminConfig,
} from '../src/server/auth.js';
import type { ProcesoCompleto, SesionInfo } from '../src/shared/types.js';

const json = { 'Content-Type': 'application/json' };
const CONTRASENA = 's3creta-larga';

function setup(admin?: AdminConfig) {
  const db = createDatabase(':memory:');
  seedDatabase(db);
  return createApp(db, { aiClient: null, admin });
}

const conContrasena = () => setup({ tipo: 'contrasena', contrasena: CONTRASENA });

const entrar = (app: ReturnType<typeof setup>, contrasena: string, extra: Record<string, string> = {}) =>
  app.request('/api/admin/entrar', { method: 'POST', headers: { ...json, ...extra }, body: JSON.stringify({ contrasena }) });

/** Cookie `admin_session=...` lista para mandarse de vuelta. */
const cookieDe = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0];

const sesion = async (app: ReturnType<typeof setup>, cookie?: string) =>
  (await (await app.request('/api/sesion', { headers: cookie ? { Cookie: cookie } : {} })).json()) as SesionInfo;

async function crear(app: ReturnType<typeof setup>, cookie: string): Promise<ProcesoCompleto> {
  const res = await app.request('/api/procesos', {
    method: 'POST',
    headers: { ...json, Cookie: cookie },
    body: JSON.stringify({ nombre: 'Prueba' }),
  });
  return (await res.json()) as ProcesoCompleto;
}

describe('La API está cerrada para quien no tenga sesión', () => {
  it('sin sesión no se entrega ningún dato ni se puede escribir', async () => {
    const app = conContrasena();
    for (const [metodo, ruta] of [
      ['GET', '/api/procesos'],
      ['GET', '/api/procesos/proc-ejemplo-fcfn-adm-01'],
      ['GET', '/api/catalogos'],
      ['GET', '/api/enlaces'],
      ['GET', '/api/export/area'],
      ['GET', '/api/ia/estado'],
      ['POST', '/api/procesos'],
      ['POST', '/api/procesos/proc-ejemplo-fcfn-adm-01/ia/pasos'],
      ['PUT', '/api/procesos/proc-ejemplo-fcfn-adm-01'],
      ['DELETE', '/api/procesos/proc-ejemplo-fcfn-adm-01'],
      ['GET', '/api/admin/accesos'],
    ] as const) {
      const res = await app.request(ruta, { method: metodo, headers: json, body: metodo === 'GET' || metodo === 'DELETE' ? undefined : '{}' });
      expect(res.status, `${metodo} ${ruta}`).toBe(401);
      expect(((await res.json()) as { codigo: string }).codigo).toBe('sin_acceso');
    }
  });

  it('solo quedan abiertas la salud del servicio, la sesión y las entradas', async () => {
    const app = conContrasena();
    expect((await app.request('/api/health')).status).toBe(200);
    expect(await sesion(app)).toEqual({ rol: 'sin_acceso', configurada: true });
    expect((await entrar(app, 'mal')).status).toBe(401);
  });
});

describe('Administradora', () => {
  it('entra con su contraseña, usa la app y puede borrar', async () => {
    const app = conContrasena();
    const login = await entrar(app, CONTRASENA);
    expect(login.status).toBe(200);
    const setCookie = login.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${COOKIE_ADMIN}=`);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    expect(setCookie).not.toMatch(/Secure/i); // solo se marca Secure detrás de HTTPS

    const cookie = cookieDe(login);
    expect(await sesion(app, cookie)).toEqual({ rol: 'admin', configurada: true });
    const creado = await crear(app, cookie);
    expect((await app.request(`/api/procesos/${creado.ficha.id}`, { headers: { Cookie: cookie } })).status).toBe(200);
    expect((await app.request(`/api/procesos/${creado.ficha.id}`, { method: 'DELETE', headers: { Cookie: cookie } })).status).toBe(200);
  });

  it('detrás de HTTPS la cookie se marca Secure', async () => {
    const login = await entrar(conContrasena(), CONTRASENA, { 'x-forwarded-proto': 'https' });
    expect(login.headers.get('set-cookie')).toMatch(/Secure/i);
  });

  it('una contraseña incorrecta o vacía no da sesión', async () => {
    const app = conContrasena();
    const res = await entrar(app, 'otra');
    expect(res.status).toBe(401);
    expect(res.headers.get('set-cookie')).toBeNull();
    expect((await entrar(app, '')).status).toBe(401);
  });

  it('la sesión se puede cerrar', async () => {
    const app = conContrasena();
    const cookie = cookieDe(await entrar(app, CONTRASENA));
    const salir = await app.request('/api/admin/salir', { method: 'POST', headers: { Cookie: cookie } });
    expect(salir.status).toBe(200);
    expect(salir.headers.get('set-cookie')).toMatch(/Max-Age=0|Expires=/i);
    // El navegador descarta la cookie; sin ella vuelve a no tener acceso.
    expect((await sesion(app)).rol).toBe('sin_acceso');
  });

  it('rechaza cookies falsificadas, vencidas o firmadas con otra contraseña', async () => {
    const app = conContrasena();
    const intentar = (cookie: string) => app.request('/api/procesos', { headers: { Cookie: cookie } });

    expect((await intentar(`${COOKIE_ADMIN}=inventada`)).status).toBe(401);
    expect((await intentar(`${COOKIE_ADMIN}=${Date.now() + 100000}.${'0'.repeat(64)}`)).status).toBe(401);
    expect((await intentar(`${COOKIE_ADMIN}=${crearSesion('otra-contrasena')}`)).status).toBe(401);
    expect((await intentar(`${COOKIE_ADMIN}=${crearSesion(CONTRASENA, Date.now() - 13 * 3600 * 1000)}`)).status).toBe(401);
    expect((await intentar(`${COOKIE_ADMIN}=${crearSesion(CONTRASENA)}`)).status).toBe(200);
  });

  it('tras 5 intentos fallidos bloquea nuevos intentos, incluso con la contraseña correcta', async () => {
    const app = conContrasena();
    const ip = { 'x-real-ip': '203.0.113.7' };
    for (let i = 0; i < 5; i++) expect((await entrar(app, `mal${i}`, ip)).status).toBe(401);
    expect((await entrar(app, CONTRASENA, ip)).status).toBe(429);
    expect((await entrar(app, CONTRASENA, { 'x-real-ip': '198.51.100.9' })).status).toBe(200); // otra IP no se ve afectada
  });

  it('un acierto antes del límite reinicia el conteo', async () => {
    const app = conContrasena();
    const ip = { 'x-real-ip': '203.0.113.8' };
    for (let i = 0; i < 4; i++) await entrar(app, 'mal', ip);
    expect((await entrar(app, CONTRASENA, ip)).status).toBe(200);
    for (let i = 0; i < 4; i++) expect((await entrar(app, 'mal', ip)).status).toBe(401);
  });
});

describe('Producción sin APP_PASSWORD: nadie entra (falla cerrado)', () => {
  it('toda la API responde 401, no se puede entrar y la sesión avisa que no está configurado', async () => {
    const app = setup({ tipo: 'nadie' });
    expect((await app.request('/api/procesos')).status).toBe(401);
    expect((await entrar(app, 'lo-que-sea')).status).toBe(503);
    expect(await sesion(app)).toEqual({ rol: 'sin_acceso', configurada: false });
    expect((await app.request('/api/health')).status).toBe(200);
  });
});

describe('Desarrollo local sin contraseña', () => {
  it('no hay compuerta y cualquiera cuenta como administradora', async () => {
    const app = setup();
    expect((await app.request('/api/procesos')).status).toBe(200);
    expect(await sesion(app)).toMatchObject({ rol: 'admin' });
    const creado = (await (await app.request('/api/procesos', { method: 'POST', headers: json, body: '{}' })).json()) as ProcesoCompleto;
    expect((await app.request(`/api/procesos/${creado.ficha.id}`, { method: 'DELETE' })).status).toBe(200);
  });
});

describe('Sesiones y configuración', () => {
  it('una sesión vale mientras no venza y solo con la contraseña que la firmó', () => {
    const ahora = 1_000_000;
    const token = crearSesion('a', ahora);
    expect(sesionValida('a', token, ahora + 1000)).toBe(true);
    expect(sesionValida('b', token, ahora + 1000)).toBe(false);
    expect(sesionValida('a', token, ahora + 13 * 3600 * 1000)).toBe(false);
    expect(sesionValida('a', undefined)).toBe(false);
    expect(sesionValida('a', 'sin-punto')).toBe(false);
  });

  it('resolveAdminFromEnv: producción sin contraseña falla cerrado', () => {
    expect(resolveAdminFromEnv({})).toEqual({ tipo: 'todos' });
    expect(resolveAdminFromEnv({ NODE_ENV: 'production' })).toEqual({ tipo: 'nadie' });
    expect(resolveAdminFromEnv({ NODE_ENV: 'production', APP_PASSWORD: '' })).toEqual({ tipo: 'nadie' });
    expect(resolveAdminFromEnv({ NODE_ENV: 'production', APP_PASSWORD: 'x' })).toEqual({ tipo: 'contrasena', contrasena: 'x' });
    expect(resolveAdminFromEnv({ APP_PASSWORD: 'x' })).toEqual({ tipo: 'contrasena', contrasena: 'x' });
  });
});
