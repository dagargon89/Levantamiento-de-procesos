import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import { getCookie, setCookie } from 'hono/cookie';
import type { DatabaseSync } from 'node:sqlite';
import { esAdministrador, safeEqual, soloAdministrador, type AdminConfig } from './auth.js';
import { limpiarNombrePersona } from './services/procesosService.js';
import type { AccesoResumen, InvitacionActiva, PanelAccesos, SesionInfo } from '../shared/types.js';

/**
 * Acceso por invitación con aprobación:
 *  1. El administrador entra con su contraseña y abre una invitación (código que vence) que comparte como QR.
 *  2. Quien escanea escribe su nombre y queda en espera.
 *  3. El administrador aprueba o rechaza. Al aprobar, ese mismo dispositivo ya puede usar la app.
 * Sin una sesión aprobada (o la de administrador) no se entrega ningún dato de la API.
 */

export const COOKIE_ACCESO = 'acceso';
// Un acceso aprobado vale 30 días desde su ÚLTIMO uso: cada vez que la persona entra se renueva
// (como máximo una vez al día, para no escribir en la base en cada petición). Quien no entra en un mes
// vuelve a pedir acceso. Va atado al navegador (cookie), no a la IP: en el celular la IP cambia sin
// avisar (wifi ↔ datos) y en la oficina muchas personas comparten una.
const DURACION_ACCESO_MS = 30 * 24 * 60 * 60 * 1000;
const RENOVAR_DESPUES_MS = 24 * 60 * 60 * 1000;
const PENDIENTE_VIGENTE_MS = 2 * 60 * 60 * 1000;
const HISTORIAL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_PENDIENTES = 100;
const SOLICITUDES_POR_HORA_Y_IP = 10;
const HORAS_VALIDAS = [2, 8, 24];

const MENSAJE_SIN_ACCESO = 'Necesitas que el administrador apruebe tu acceso.';

export type Sesion =
  | { rol: 'admin' }
  | { rol: 'usuario'; accesoId: string; nombre: string }
  | { rol: 'pendiente'; accesoId: string; nombre: string }
  | { rol: 'rechazado'; nombre: string }
  | { rol: 'sin_acceso' };

type Ahora = () => number;
type FilaAcceso = {
  id: string;
  nombre: string;
  estado: 'pendiente' | 'aprobado' | 'rechazado' | 'revocado';
  secreto_hash: string;
  dispositivo: string;
  creado_en: string;
  resuelto_en: string | null;
  expira_en: string | null;
};

const iso = (ms: number) => new Date(ms).toISOString();
const hash = (secreto: string) => createHash('sha256').update(secreto).digest('hex');
const ipDe = (c: Context) => c.req.header('x-real-ip') || c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'desconocida';

/** "Chrome en Android": lo justo para distinguir dispositivos en la lista del administrador. */
export function resumirDispositivo(userAgent: string | undefined): string {
  const ua = userAgent ?? '';
  const so = /Android/i.test(ua)
    ? 'Android'
    : /iPhone|iPad|iPod/i.test(ua)
      ? 'iPhone/iPad'
      : /Windows/i.test(ua)
        ? 'Windows'
        : /Mac OS X|Macintosh/i.test(ua)
          ? 'Mac'
          : /Linux|X11/i.test(ua)
            ? 'Linux'
            : '';
  const nav = /Edg\//i.test(ua)
    ? 'Edge'
    : /OPR\/|Opera/i.test(ua)
      ? 'Opera'
      : /Firefox|FxiOS/i.test(ua)
        ? 'Firefox'
        : /Chrome|CriOS/i.test(ua)
          ? 'Chrome'
          : /Safari/i.test(ua)
            ? 'Safari'
            : '';
  return [nav, so].filter(Boolean).join(' en ');
}

// ---------------------------------------------------------------------------------------------
// Datos
// ---------------------------------------------------------------------------------------------

function limpiar(db: DatabaseSync, ahora: number) {
  db.prepare(
    `DELETE FROM accesos WHERE
       (estado = 'pendiente' AND creado_en < ?) OR
       (estado IN ('rechazado', 'revocado') AND resuelto_en < ?) OR
       (estado = 'aprobado' AND expira_en < ?)`
  ).run(iso(ahora - PENDIENTE_VIGENTE_MS), iso(ahora - HISTORIAL_MS), iso(ahora - HISTORIAL_MS));
}

function invitacionVigente(db: DatabaseSync, ahora: number): InvitacionActiva | null {
  const fila = db.prepare('SELECT token, creado_en, expira_en FROM invitacion WHERE id = 1').get() as InvitacionActiva | undefined;
  return fila && Date.parse(fila.expira_en) > ahora ? fila : null;
}

function abrirInvitacion(db: DatabaseSync, horas: number, ahora: number): InvitacionActiva {
  const invitacion: InvitacionActiva = {
    token: randomBytes(18).toString('base64url'),
    creado_en: iso(ahora),
    expira_en: iso(ahora + horas * 60 * 60 * 1000),
  };
  db.prepare(
    `INSERT INTO invitacion (id, token, creado_en, expira_en) VALUES (1, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET token = excluded.token, creado_en = excluded.creado_en, expira_en = excluded.expira_en`
  ).run(invitacion.token, invitacion.creado_en, invitacion.expira_en);
  return invitacion;
}

const resumen = (f: FilaAcceso): AccesoResumen => ({
  id: f.id,
  nombre: f.nombre,
  estado: f.estado,
  dispositivo: f.dispositivo,
  creado_en: f.creado_en,
  resuelto_en: f.resuelto_en,
  expira_en: f.expira_en,
});

function panel(db: DatabaseSync, ahora: number): PanelAccesos {
  limpiar(db, ahora);
  const pendientes = db.prepare("SELECT * FROM accesos WHERE estado = 'pendiente' ORDER BY creado_en").all() as FilaAcceso[];
  const activos = db
    .prepare("SELECT * FROM accesos WHERE estado = 'aprobado' AND expira_en > ? ORDER BY resuelto_en DESC")
    .all(iso(ahora)) as FilaAcceso[];
  return { invitacion: invitacionVigente(db, ahora), pendientes: pendientes.map(resumen), activos: activos.map(resumen) };
}

function filaDeCookie(db: DatabaseSync, c: Context): FilaAcceso | null {
  const valor = getCookie(c, COOKIE_ACCESO);
  if (!valor) return null;
  const punto = valor.indexOf('.');
  if (punto <= 0) return null;
  const fila = db.prepare('SELECT * FROM accesos WHERE id = ?').get(valor.slice(0, punto)) as FilaAcceso | undefined;
  if (!fila || !safeEqual(hash(valor.slice(punto + 1)), fila.secreto_hash)) return null;
  return fila;
}

function opcionesCookie(c: Context) {
  return {
    httpOnly: true,
    sameSite: 'Strict' as const,
    path: '/',
    maxAge: DURACION_ACCESO_MS / 1000,
    secure: c.req.header('x-forwarded-proto') === 'https',
  };
}

/**
 * Uso del acceso: lo extiende otros 30 días en la base (si ya pasó al menos un día desde la última vez) y
 * vuelve a emitir la cookie del navegador. La cookie también se reemite siempre que se abre la app
 * (`/api/sesion`): así un acceso que ya figura vigente 30 días no se queda con una cookie vieja más corta.
 */
function renovarAcceso(db: DatabaseSync, c: Context, fila: FilaAcceso, ahora: number) {
  const toca = !fila.expira_en || Date.parse(fila.expira_en) - ahora <= DURACION_ACCESO_MS - RENOVAR_DESPUES_MS;
  if (toca) {
    db.prepare("UPDATE accesos SET expira_en = ? WHERE id = ? AND estado = 'aprobado'").run(iso(ahora + DURACION_ACCESO_MS), fila.id);
  }
  const valor = getCookie(c, COOKIE_ACCESO);
  if (valor && (toca || c.req.path === '/api/sesion')) setCookie(c, COOKIE_ACCESO, valor, opcionesCookie(c));
}

/** Quién hace la petición: administrador, empleado aprobado, alguien en espera o nadie. */
export function resolverSesion(db: DatabaseSync, config: AdminConfig, c: Context, ahora: number): Sesion {
  if (esAdministrador(config, c, ahora)) return { rol: 'admin' };
  if (config.tipo === 'nadie') return { rol: 'sin_acceso' };
  const fila = filaDeCookie(db, c);
  if (!fila) return { rol: 'sin_acceso' };
  if (fila.estado === 'aprobado') {
    if (!fila.expira_en || Date.parse(fila.expira_en) <= ahora) return { rol: 'sin_acceso' };
    renovarAcceso(db, c, fila, ahora);
    return { rol: 'usuario', accesoId: fila.id, nombre: fila.nombre };
  }
  if (fila.estado === 'pendiente') return { rol: 'pendiente', accesoId: fila.id, nombre: fila.nombre };
  if (fila.estado === 'rechazado') return { rol: 'rechazado', nombre: fila.nombre };
  return { rol: 'sin_acceso' }; // revocado
}

// ---------------------------------------------------------------------------------------------
// Compuerta y rutas
// ---------------------------------------------------------------------------------------------

/** Rutas que no piden sesión: lo necesario para que alguien pueda pedir acceso o entrar como administrador. */
const RUTAS_PUBLICAS = new Set(['/api/health', '/api/sesion', '/api/admin/entrar', '/api/admin/salir', '/api/acceso/solicitar']);

/** Cierra toda la API a quien no sea administrador o empleado aprobado. */
export function compuertaApi(db: DatabaseSync, config: AdminConfig, ahora: Ahora): MiddlewareHandler {
  return async (c, next) => {
    if (config.tipo === 'todos' || RUTAS_PUBLICAS.has(c.req.path)) return next();
    const { rol } = resolverSesion(db, config, c, ahora());
    if (rol === 'admin' || rol === 'usuario') return next();
    return c.json({ error: MENSAJE_SIN_ACCESO, codigo: 'sin_acceso' }, 401);
  };
}

export function registrarRutasAcceso(app: Hono, db: DatabaseSync, config: AdminConfig, ahora: Ahora = Date.now) {
  const solicitudesPorIp = new Map<string, { n: number; hasta: number }>();
  const soloAdmin = soloAdministrador(config, ahora);

  app.get('/api/sesion', (c) => {
    const s = resolverSesion(db, config, c, ahora());
    const info: SesionInfo = {
      rol: s.rol,
      nombre: 'nombre' in s ? s.nombre : undefined,
      configurada: config.tipo !== 'nadie',
    };
    return c.json(info);
  });

  app.post('/api/acceso/solicitar', async (c) => {
    if (config.tipo === 'nadie') return c.json({ error: 'El acceso no está configurado en el servidor.' }, 503);
    if (config.tipo === 'todos') return c.json({ rol: 'admin' });

    const ip = ipDe(c);
    const t = ahora();
    const previo = solicitudesPorIp.get(ip);
    const vigente = previo && previo.hasta > t ? previo : null;
    if (vigente && vigente.n >= SOLICITUDES_POR_HORA_Y_IP) {
      return c.json({ error: 'Demasiados intentos desde este dispositivo. Espera un rato e inténtalo de nuevo.' }, 429);
    }
    solicitudesPorIp.set(ip, { n: (vigente?.n ?? 0) + 1, hasta: vigente?.hasta ?? t + 60 * 60 * 1000 });

    const body = (await c.req.json().catch(() => ({}))) as { token?: unknown; nombre?: unknown };
    const invitacion = invitacionVigente(db, t);
    const token = typeof body.token === 'string' ? body.token : '';
    if (!invitacion || !token || !safeEqual(token, invitacion.token)) {
      return c.json({ error: 'Este código venció o no es válido. Pide uno nuevo al administrador.', codigo: 'invitacion_invalida' }, 403);
    }
    const nombre = limpiarNombrePersona(body.nombre);
    if (nombre.length < 2) return c.json({ error: 'Escribe tu nombre.' }, 400);

    // Este mismo dispositivo ya tenía una solicitud o un acceso vigente: no se duplica.
    const existente = filaDeCookie(db, c);
    if (existente?.estado === 'pendiente') return c.json({ estado: 'pendiente' });
    if (existente?.estado === 'aprobado' && existente.expira_en && Date.parse(existente.expira_en) > t) {
      return c.json({ estado: 'aprobado' });
    }

    limpiar(db, t);
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM accesos WHERE estado = 'pendiente'").get() as { n: number };
    if (n >= MAX_PENDIENTES) {
      return c.json({ error: 'Hay demasiadas solicitudes en espera. Avisa al administrador.' }, 429);
    }

    const id = `acc-${randomUUID().slice(0, 12)}`;
    const secreto = randomBytes(24).toString('hex');
    db.prepare(
      `INSERT INTO accesos (id, nombre, estado, secreto_hash, dispositivo, creado_en)
       VALUES (?, ?, 'pendiente', ?, ?, ?)`
    ).run(id, nombre, hash(secreto), resumirDispositivo(c.req.header('user-agent')), iso(t));
    setCookie(c, COOKIE_ACCESO, `${id}.${secreto}`, opcionesCookie(c));
    return c.json({ estado: 'pendiente' });
  });

  // --- Solo administrador ---
  app.get('/api/admin/accesos', soloAdmin, (c) => c.json(panel(db, ahora())));

  app.post('/api/admin/invitacion', soloAdmin, async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { horas?: unknown };
    const horas = typeof body.horas === 'number' && HORAS_VALIDAS.includes(body.horas) ? body.horas : 8;
    return c.json(abrirInvitacion(db, horas, ahora()));
  });

  app.delete('/api/admin/invitacion', soloAdmin, (c) => {
    db.prepare('DELETE FROM invitacion WHERE id = 1').run();
    return c.json({ ok: true });
  });

  const resolver = (de: FilaAcceso['estado'], a: FilaAcceso['estado']) => (c: Context) => {
    const t = ahora();
    const expira = a === 'aprobado' ? iso(t + DURACION_ACCESO_MS) : null;
    const r = db
      .prepare('UPDATE accesos SET estado = ?, resuelto_en = ?, expira_en = COALESCE(?, expira_en) WHERE id = ? AND estado = ?')
      .run(a, iso(t), expira, c.req.param('id') ?? '', de);
    if (Number(r.changes) === 0) return c.json({ error: 'La solicitud ya no está disponible.' }, 404);
    return c.json(panel(db, t));
  };
  app.post('/api/admin/accesos/aprobar-todos', soloAdmin, (c) => {
    const t = ahora();
    db.prepare("UPDATE accesos SET estado = 'aprobado', resuelto_en = ?, expira_en = ? WHERE estado = 'pendiente'").run(
      iso(t),
      iso(t + DURACION_ACCESO_MS)
    );
    return c.json(panel(db, t));
  });
  app.post('/api/admin/accesos/:id/aprobar', soloAdmin, resolver('pendiente', 'aprobado'));
  app.post('/api/admin/accesos/:id/rechazar', soloAdmin, resolver('pendiente', 'rechazado'));
  app.post('/api/admin/accesos/:id/revocar', soloAdmin, resolver('aprobado', 'revocado'));

}
