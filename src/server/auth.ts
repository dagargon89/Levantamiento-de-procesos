import { createHmac, timingSafeEqual, createHash } from 'node:crypto';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';

/**
 * Acceso a la app: todas las personas entran sin contraseña. Solo la administradora (con contraseña)
 * puede hacer lo que está marcado como "solo administradora" (borrar procesos).
 *
 * - `contrasena`: la administradora entra con esta contraseña.
 * - `todos`: desarrollo local sin contraseña; cualquiera cuenta como administradora.
 * - `nadie`: producción sin `APP_PASSWORD`; nadie puede hacer acciones de administradora (falla cerrado).
 */
export type AdminConfig =
  | { tipo: 'contrasena'; contrasena: string }
  | { tipo: 'todos' }
  | { tipo: 'nadie' };

export const COOKIE_ADMIN = 'admin_session';
const DURACION_SESION_MS = 12 * 60 * 60 * 1000;
const MAX_INTENTOS_FALLIDOS = 5;
const VENTANA_INTENTOS_MS = 15 * 60 * 1000;

export function resolveAdminFromEnv(env: NodeJS.ProcessEnv = process.env): AdminConfig {
  const contrasena = env.APP_PASSWORD ?? '';
  if (contrasena) return { tipo: 'contrasena', contrasena };
  return env.NODE_ENV === 'production' ? { tipo: 'nadie' } : { tipo: 'todos' };
}

const digest = (value: string) => createHash('sha256').update(value).digest();
export const safeEqual = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

/** La clave de las sesiones sale de la contraseña: si se cambia, todas las sesiones dejan de valer. */
const claveDeSesion = (contrasena: string) =>
  createHmac('sha256', contrasena).update('levantamiento-procesos/sesion-admin/v1').digest();

const firmar = (contrasena: string, expiraEn: number) =>
  createHmac('sha256', claveDeSesion(contrasena)).update(`admin:${expiraEn}`).digest('hex');

export function crearSesion(contrasena: string, ahora = Date.now()): string {
  const expiraEn = ahora + DURACION_SESION_MS;
  return `${expiraEn}.${firmar(contrasena, expiraEn)}`;
}

export function sesionValida(contrasena: string, token: string | undefined, ahora = Date.now()): boolean {
  if (!token) return false;
  const [exp, firma] = token.split('.');
  const expiraEn = Number(exp);
  if (!firma || !Number.isFinite(expiraEn) || expiraEn <= ahora) return false;
  return safeEqual(firma, firmar(contrasena, expiraEn));
}

/** ¿Esta petición viene de la administradora? */
export function esAdministradora(config: AdminConfig, c: Context, ahora: number = Date.now()): boolean {
  if (config.tipo === 'todos') return true;
  if (config.tipo === 'nadie') return false;
  return sesionValida(config.contrasena, getCookie(c, COOKIE_ADMIN), ahora);
}

/** Protege una ruta: solo la administradora pasa. */
export function soloAdministradora(config: AdminConfig, ahora: () => number = Date.now): MiddlewareHandler {
  return async (c, next) => {
    if (esAdministradora(config, c, ahora())) return next();
    return c.json({ error: 'Solo la administradora puede hacer esto.', codigo: 'solo_admin' }, 403);
  };
}

const ipDe = (c: Context) => c.req.header('x-real-ip') || c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'desconocida';

/** Rutas para entrar y salir como administradora. */
export function registrarRutasAdmin(app: Hono, config: AdminConfig, ahora: () => number = Date.now) {
  const fallos = new Map<string, { n: number; hasta: number }>();

  app.post('/api/admin/entrar', async (c) => {
    if (config.tipo === 'nadie') {
      return c.json({ error: 'La contraseña de administradora no está configurada en el servidor.' }, 503);
    }
    if (config.tipo === 'todos') return c.json({ admin: true });

    const ip = ipDe(c);
    const previo = fallos.get(ip);
    if (previo && previo.hasta > ahora() && previo.n >= MAX_INTENTOS_FALLIDOS) {
      return c.json({ error: 'Demasiados intentos fallidos. Espera unos minutos e inténtalo de nuevo.' }, 429);
    }

    const body = (await c.req.json().catch(() => ({}))) as { contrasena?: unknown };
    const intento = typeof body.contrasena === 'string' ? body.contrasena : '';
    if (!safeEqual(intento, config.contrasena)) {
      const vigente = previo && previo.hasta > ahora();
      fallos.set(ip, { n: (vigente ? previo.n : 0) + 1, hasta: vigente ? previo.hasta : ahora() + VENTANA_INTENTOS_MS });
      return c.json({ error: 'Contraseña incorrecta.' }, 401);
    }

    fallos.delete(ip);
    setCookie(c, COOKIE_ADMIN, crearSesion(config.contrasena, ahora()), {
      httpOnly: true,
      sameSite: 'Strict',
      path: '/',
      maxAge: DURACION_SESION_MS / 1000,
      secure: c.req.header('x-forwarded-proto') === 'https',
    });
    return c.json({ admin: true });
  });

  app.post('/api/admin/salir', (c) => {
    deleteCookie(c, COOKIE_ADMIN, { path: '/' });
    return c.json({ admin: false });
  });
}
