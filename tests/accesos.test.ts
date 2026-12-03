import { describe, expect, it } from 'vitest';
import { createDatabase } from '../src/server/db/index.js';
import { seedDatabase } from '../src/server/db/seed.js';
import { createApp } from '../src/server/app.js';
import { COOKIE_ACCESO, resumirDispositivo } from '../src/server/accesos.js';
import type { PanelAccesos, ProcesoCompleto, SesionInfo } from '../src/shared/types.js';

const json = { 'Content-Type': 'application/json' };
const CONTRASENA = 's3creta-larga';
const HORA = 3600 * 1000;
const DIA = 24 * HORA;

/** Un servidor con reloj controlable y helpers para actuar como administrador o como empleado. */
function mundo() {
  let ahora = Date.parse('2026-12-01T12:00:00Z');
  const db = createDatabase(':memory:');
  seedDatabase(db);
  const app = createApp(db, { aiClient: null, admin: { tipo: 'contrasena', contrasena: CONTRASENA }, ahora: () => ahora });

  const cookieDe = (res: Response) => (res.headers.get('set-cookie') ?? '').split(';')[0];
  const pedir = (ruta: string, cookie: string | undefined, init: RequestInit = {}) =>
    app.request(ruta, { ...init, headers: { ...json, ...(cookie ? { Cookie: cookie } : {}), ...(init.headers as Record<string, string> | undefined) } });

  const w = {
    app,
    db,
    avanzar: (ms: number) => {
      ahora += ms;
    },
    pedir,
    cookieDe,
    admin: '',
    async entrarAdmin() {
      const res = await app.request('/api/admin/entrar', { method: 'POST', headers: json, body: JSON.stringify({ contrasena: CONTRASENA }) });
      w.admin = cookieDe(res);
      return w.admin;
    },
    async invitar(horas?: number) {
      const res = await pedir('/api/admin/invitacion', w.admin, { method: 'POST', body: JSON.stringify(horas ? { horas } : {}) });
      return (await res.json()) as { token: string; creado_en: string; expira_en: string };
    },
    /** Un empleado escanea el QR y pide entrar. Devuelve su cookie (la guarda su navegador). */
    async solicitar(token: string, nombre: string, ip = '198.51.100.1', cookie?: string) {
      const res = await pedir('/api/acceso/solicitar', cookie, {
        method: 'POST',
        body: JSON.stringify({ token, nombre }),
        headers: { 'x-real-ip': ip, 'user-agent': 'Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari/537.36' },
      });
      return { res, cookie: cookieDe(res) || cookie || '' };
    },
    async panel() {
      return (await (await pedir('/api/admin/accesos', w.admin)).json()) as PanelAccesos;
    },
    async sesion(cookie?: string) {
      return (await (await pedir('/api/sesion', cookie)).json()) as SesionInfo;
    },
    decidir: (accion: 'aprobar' | 'rechazar' | 'revocar', id: string) => pedir(`/api/admin/accesos/${id}/${accion}`, w.admin, { method: 'POST' }),
    /** Flujo completo: solicita y el administrador aprueba. */
    async conAcceso(token: string, nombre: string, ip?: string) {
      const { cookie } = await w.solicitar(token, nombre, ip);
      const { pendientes } = await w.panel();
      const fila = pendientes.find((p) => p.nombre === nombre)!;
      await w.decidir('aprobar', fila.id);
      return { cookie, id: fila.id };
    },
  };
  return w;
}

describe('Invitación (QR)', () => {
  it('sin invitación vigente nadie puede pedir acceso', async () => {
    const w = mundo();
    const { res } = await w.solicitar('cualquier-cosa', 'Ana');
    expect(res.status).toBe(403);
    expect(((await res.json()) as { codigo: string }).codigo).toBe('invitacion_invalida');
  });

  it('solo el administrador puede abrir, ver o cerrar la invitación', async () => {
    const w = mundo();
    expect((await w.pedir('/api/admin/invitacion', undefined, { method: 'POST', body: '{}' })).status).toBe(401);
    await w.entrarAdmin();
    const inv = await w.invitar();
    expect(inv.token.length).toBeGreaterThanOrEqual(20);
    expect((await w.panel()).invitacion?.token).toBe(inv.token);

    // Un empleado aprobado tampoco puede.
    const { cookie } = await w.conAcceso(inv.token, 'Ana');
    expect((await w.pedir('/api/admin/invitacion', cookie, { method: 'POST', body: '{}' })).status).toBe(403);
    expect((await w.pedir('/api/admin/accesos', cookie)).status).toBe(403);
    expect((await w.pedir('/api/admin/invitacion', cookie, { method: 'DELETE' })).status).toBe(403);
  });

  it('dura 8 horas por defecto y acepta 2 o 24; otros valores se ignoran', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const horas = async (h?: number) => {
      const i = await w.invitar(h);
      return (Date.parse(i.expira_en) - Date.parse(i.creado_en)) / HORA;
    };
    expect(await horas()).toBe(8);
    expect(await horas(2)).toBe(2);
    expect(await horas(24)).toBe(24);
    expect(await horas(999)).toBe(8);
  });

  it('vence con el tiempo', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const inv = await w.invitar(2);
    expect((await w.solicitar(inv.token, 'Ana')).res.status).toBe(200);
    w.avanzar(2 * HORA + 1000);
    expect((await w.solicitar(inv.token, 'Beto', '198.51.100.2')).res.status).toBe(403);
    expect((await w.panel()).invitacion).toBeNull();
  });

  it('generar otra invalida la anterior y cerrarla la invalida', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const vieja = await w.invitar();
    const nueva = await w.invitar();
    expect(nueva.token).not.toBe(vieja.token);
    expect((await w.solicitar(vieja.token, 'Ana')).res.status).toBe(403);
    expect((await w.solicitar(nueva.token, 'Ana')).res.status).toBe(200);

    await w.pedir('/api/admin/invitacion', w.admin, { method: 'DELETE' });
    expect((await w.solicitar(nueva.token, 'Beto', '198.51.100.2')).res.status).toBe(403);
  });
});

describe('Solicitar acceso y esperar aprobación', () => {
  it('quien escanea queda en espera y todavía no puede ver nada', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();

    const { res, cookie } = await w.solicitar(token, '  Ana   Pérez ');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ estado: 'pendiente' });
    expect(res.headers.get('set-cookie')).toMatch(/HttpOnly/i);
    expect(res.headers.get('set-cookie')).toMatch(/SameSite=Strict/i);

    expect(await w.sesion(cookie)).toEqual({ rol: 'pendiente', nombre: 'Ana Pérez', configurada: true });
    expect((await w.pedir('/api/procesos', cookie)).status).toBe(401);
    expect((await w.pedir('/api/procesos/proc-ejemplo-fcfn-adm-01/ia/pasos', cookie, { method: 'POST', body: '{}' })).status).toBe(401);

    const { pendientes } = await w.panel();
    expect(pendientes).toHaveLength(1);
    expect(pendientes[0]).toMatchObject({ nombre: 'Ana Pérez', estado: 'pendiente', dispositivo: 'Chrome en Android' });
  });

  it('exige un nombre y un código correcto', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();
    expect((await w.solicitar(token, '')).res.status).toBe(400);
    expect((await w.solicitar(token, 'A')).res.status).toBe(400);
    expect((await w.solicitar('token-equivocado', 'Ana')).res.status).toBe(403);
    expect((await w.panel()).pendientes).toHaveLength(0);
  });

  it('el mismo dispositivo no duplica su solicitud', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();
    const { cookie } = await w.solicitar(token, 'Ana');
    const otra = await w.solicitar(token, 'Ana', '198.51.100.1', cookie);
    expect(await otra.res.json()).toEqual({ estado: 'pendiente' });
    expect((await w.panel()).pendientes).toHaveLength(1);
  });

  it('un dispositivo ya aprobado que vuelve a escanear sigue aprobado', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();
    const { cookie } = await w.conAcceso(token, 'Ana');
    const otra = await w.solicitar(token, 'Ana', '198.51.100.1', cookie);
    expect(await otra.res.json()).toEqual({ estado: 'aprobado' });
    expect((await w.panel()).pendientes).toHaveLength(0);
  });
});

describe('Aprobar, rechazar y revocar', () => {
  it('al aprobar, ese dispositivo entra y puede crear y editar, pero no borrar ni administrar', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();
    const { cookie } = await w.conAcceso(token, 'Ana Pérez');

    expect(await w.sesion(cookie)).toEqual({ rol: 'usuario', nombre: 'Ana Pérez', configurada: true });
    expect((await w.pedir('/api/procesos', cookie)).status).toBe(200);
    expect((await w.pedir('/api/ia/estado', cookie)).status).toBe(200);

    // Crea un proceso: queda a su nombre aunque intente poner otro.
    const creado = (await (await w.pedir('/api/procesos', cookie, { method: 'POST', body: JSON.stringify({ nombre: 'X', creado_por: 'Otra Persona' }) })).json()) as ProcesoCompleto;
    expect(creado.ficha.creado_por).toBe('Ana Pérez');
    const editado = await w.pedir(`/api/procesos/${creado.ficha.id}`, cookie, {
      method: 'PUT',
      body: JSON.stringify({ ...creado, ficha: { ...creado.ficha, nombre: 'Editado' } }),
    });
    expect(editado.status).toBe(200);

    // No puede borrar.
    const borrar = await w.pedir(`/api/procesos/${creado.ficha.id}`, cookie, { method: 'DELETE' });
    expect(borrar.status).toBe(403);
    expect((await w.pedir(`/api/procesos/${creado.ficha.id}`, cookie)).status).toBe(200);

    // Y el administrador sí.
    expect((await w.pedir(`/api/procesos/${creado.ficha.id}`, w.admin, { method: 'DELETE' })).status).toBe(200);
  });

  it('al rechazar, no entra y la persona lo ve', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();
    const { cookie } = await w.solicitar(token, 'Ana');
    const [{ id }] = (await w.panel()).pendientes;
    expect((await w.decidir('rechazar', id)).status).toBe(200);

    expect(await w.sesion(cookie)).toEqual({ rol: 'rechazado', nombre: 'Ana', configurada: true });
    expect((await w.pedir('/api/procesos', cookie)).status).toBe(401);
    expect((await w.panel()).pendientes).toHaveLength(0);

    // Puede volver a pedirlo con el mismo código.
    const otra = await w.solicitar(token, 'Ana', '198.51.100.1', cookie);
    expect(otra.res.status).toBe(200);
    expect((await w.panel()).pendientes).toHaveLength(1);
  });

  it('al revocar, pierde el acceso de inmediato', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();
    const { cookie, id } = await w.conAcceso(token, 'Ana');
    expect((await w.pedir('/api/procesos', cookie)).status).toBe(200);
    expect((await w.decidir('revocar', id)).status).toBe(200);
    expect((await w.pedir('/api/procesos', cookie)).status).toBe(401);
    expect((await w.sesion(cookie)).rol).toBe('sin_acceso');
    expect((await w.panel()).activos).toHaveLength(0);
  });

  it('se puede aprobar a todos los que esperan de una vez', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();
    const a = await w.solicitar(token, 'Ana', '198.51.100.1');
    const b = await w.solicitar(token, 'Beto', '198.51.100.2');
    const c = await w.solicitar(token, 'Carla', '198.51.100.3');
    const res = await w.pedir('/api/admin/accesos/aprobar-todos', w.admin, { method: 'POST' });
    const panel = (await res.json()) as PanelAccesos;
    expect(panel.pendientes).toHaveLength(0);
    expect(panel.activos.map((x) => x.nombre).sort()).toEqual(['Ana', 'Beto', 'Carla']);
    for (const { cookie } of [a, b, c]) expect((await w.pedir('/api/procesos', cookie)).status).toBe(200);
  });

  it('aprobar algo que ya no está pendiente o no existe devuelve 404 sin cambiar nada', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();
    const { id } = await w.conAcceso(token, 'Ana');
    expect((await w.decidir('aprobar', id)).status).toBe(404); // ya estaba aprobada
    expect((await w.decidir('aprobar', 'acc-no-existe')).status).toBe(404);
    expect((await w.decidir('revocar', 'acc-no-existe')).status).toBe(404);
  });

  it('el acceso aprobado dura 30 días sin usarse y luego hay que pedirlo otra vez', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar(24);
    const { cookie } = await w.conAcceso(token, 'Ana');

    w.avanzar(29 * DIA);
    expect((await w.pedir('/api/procesos', cookie)).status).toBe(200);
    // Esa visita lo renovó: 29 días después de la última sigue vigente...
    w.avanzar(29 * DIA);
    expect((await w.pedir('/api/procesos', cookie)).status).toBe(200);
    // ...pero un mes entero sin entrar lo vence.
    w.avanzar(30 * DIA + HORA);
    expect((await w.pedir('/api/procesos', cookie)).status).toBe(401);
    expect((await w.sesion(cookie)).rol).toBe('sin_acceso');
  });

  it('usarlo renueva la cookie del navegador (30 días) y la fecha de vencimiento', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar(24);
    const { cookie, id } = await w.conAcceso(token, 'Ana');
    const vence = () => (w.db.prepare('SELECT expira_en FROM accesos WHERE id = ?').get(id) as { expira_en: string }).expira_en;

    // El mismo día no hay renovación (no se escribe en la base en cada petición).
    const primera = vence();
    w.avanzar(2 * HORA);
    const mismoDia = await w.pedir('/api/procesos', cookie);
    expect(mismoDia.headers.get('set-cookie')).toBeNull();
    expect(vence()).toBe(primera);

    // Al día siguiente sí: la cookie se vuelve a emitir con 30 días y la base también.
    w.avanzar(1 * DIA);
    const alDiaSiguiente = await w.pedir('/api/sesion', cookie);
    const setCookie = alDiaSiguiente.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(`${COOKIE_ACCESO}=`);
    expect(setCookie).toMatch(/Max-Age=2592000/);
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Strict/i);
    expect(Date.parse(vence())).toBeGreaterThan(Date.parse(primera));
    expect(Date.parse(vence()) - (Date.parse('2026-12-01T12:00:00Z') + 2 * HORA + DIA)).toBe(30 * DIA);
    expect(setCookie.split(';')[0]).toBe(cookie); // el mismo valor: no cambia el secreto
  });

  it('al abrir la app se reemite la cookie aunque el vencimiento ya esté extendido', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar(24);
    const { cookie, id } = await w.conAcceso(token, 'Ana');
    // Un acceso aprobado antes del cambio, cuyo vencimiento se extendió en la base pero cuya cookie sigue siendo la vieja.
    w.db.prepare('UPDATE accesos SET expira_en = ? WHERE id = ?').run(new Date(Date.parse('2026-12-01T12:00:00Z') + 30 * DIA).toISOString(), id);
    const abrir = await w.pedir('/api/sesion', cookie);
    expect(abrir.headers.get('set-cookie')).toMatch(/Max-Age=2592000/);
    // Las demás llamadas del día no la reemiten.
    expect((await w.pedir('/api/procesos', cookie)).headers.get('set-cookie')).toBeNull();
  });

  it('el acceso va atado al navegador, no a la IP: cambiar de red no lo afecta', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar(24);
    const { cookie } = await w.conAcceso(token, 'Ana', '198.51.100.1');
    for (const ip of ['203.0.113.50', '192.0.2.7']) {
      expect((await w.pedir('/api/procesos', cookie, { headers: { 'x-real-ip': ip } })).status).toBe(200);
    }
    // Otro navegador (sin la cookie) no entra aunque venga de la misma IP.
    expect((await w.pedir('/api/procesos', undefined, { headers: { 'x-real-ip': '198.51.100.1' } })).status).toBe(401);
  });

  it('quitar el acceso funciona aunque falten semanas para que venza', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar(24);
    const { cookie, id } = await w.conAcceso(token, 'Ana');
    w.avanzar(10 * DIA);
    expect((await w.pedir('/api/procesos', cookie)).status).toBe(200);
    await w.entrarAdmin(); // la sesión del administrador dura 12 h: vuelve a entrar
    expect((await w.decidir('revocar', id)).status).toBe(200);
    expect((await w.pedir('/api/procesos', cookie)).status).toBe(401);
    // Y no se puede "reactivar" usando la cookie vieja.
    expect((await w.pedir('/api/sesion', cookie)).headers.get('set-cookie')).toBeNull();
    expect((await w.sesion(cookie)).rol).toBe('sin_acceso');
  });

  it('la solicitud que nadie atiende caduca a las 2 horas', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar(24);
    const { cookie } = await w.solicitar(token, 'Ana');
    w.avanzar(2 * HORA + 1000);
    expect((await w.panel()).pendientes).toHaveLength(0);
    expect((await w.sesion(cookie)).rol).toBe('sin_acceso');
  });
});

describe('Seguridad', () => {
  it('una cookie con el id correcto pero otro secreto no sirve', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();
    const { cookie, id } = await w.conAcceso(token, 'Ana');
    expect((await w.pedir('/api/procesos', cookie)).status).toBe(200);
    expect((await w.pedir('/api/procesos', `${COOKIE_ACCESO}=${id}.${'0'.repeat(48)}`)).status).toBe(401);
    expect((await w.pedir('/api/procesos', `${COOKIE_ACCESO}=${id}`)).status).toBe(401);
    expect((await w.pedir('/api/procesos', `${COOKIE_ACCESO}=acc-otro.${'a'.repeat(48)}`)).status).toBe(401);
  });

  it('el secreto no se guarda en claro en la base', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();
    const { cookie } = await w.conAcceso(token, 'Ana');
    const secreto = cookie.split('=')[1].split('.')[1];
    const filas = JSON.stringify(w.db.prepare('SELECT * FROM accesos').all());
    expect(filas).not.toContain(secreto);
  });

  it('limita a 10 solicitudes por hora desde una misma IP', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();
    for (let i = 0; i < 10; i++) expect((await w.solicitar(token, `Persona ${i}`, '203.0.113.5')).res.status).toBe(200);
    expect((await w.solicitar(token, 'Una más', '203.0.113.5')).res.status).toBe(429);
    expect((await w.solicitar(token, 'Otra IP', '203.0.113.6')).res.status).toBe(200);
    w.avanzar(HORA + 1000);
    expect((await w.solicitar(token, 'Ya pasó la hora', '203.0.113.5')).res.status).toBe(200);
  });

  it('no deja crecer la cola de espera sin límite', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();
    for (let i = 0; i < 100; i++) expect((await w.solicitar(token, `Persona ${i}`, `10.0.${Math.floor(i / 250)}.${i}`)).res.status).toBe(200);
    expect((await w.solicitar(token, 'La 101', '10.9.9.9')).res.status).toBe(429);
  });

  it('el administrador sigue entrando aunque esté en medio de la cola de otras personas', async () => {
    const w = mundo();
    await w.entrarAdmin();
    const { token } = await w.invitar();
    await w.solicitar(token, 'Ana');
    expect((await w.pedir('/api/procesos', w.admin)).status).toBe(200);
    expect((await w.sesion(w.admin)).rol).toBe('admin');
  });
});

describe('Resumen de dispositivo', () => {
  it('describe navegador y sistema', () => {
    expect(resumirDispositivo('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit Version/17.0 Mobile Safari/604.1')).toBe('Safari en iPhone/iPad');
    expect(resumirDispositivo('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36 Edg/130.0')).toBe('Edge en Windows');
    expect(resumirDispositivo('Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0')).toBe('Firefox en Linux');
    expect(resumirDispositivo(undefined)).toBe('');
  });
});
