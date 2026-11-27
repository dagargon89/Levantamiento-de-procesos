import { createHash, timingSafeEqual } from 'node:crypto';
import type { MiddlewareHandler } from 'hono';

/**
 * Autenticación HTTP Basic opcional para proteger toda la app (frontend + API).
 * - `{ user, password }`: pide credenciales.
 * - `'locked'`: producción sin contraseña configurada; todo responde 503 (falla cerrado).
 */
export type AuthConfig = { user: string; password: string } | 'locked';

const REALM = 'Levantamiento de procesos';
/** Se deja pasar sin credenciales para que Docker / el proxy puedan comprobar que el servicio vive. */
const PUBLIC_PATHS = new Set(['/api/health']);

/**
 * Producción (NODE_ENV=production) sin APP_PASSWORD queda bloqueada, para no exponer los datos por descuido.
 * En desarrollo, sin APP_PASSWORD, la app queda abierta como siempre.
 */
export function resolveAuthFromEnv(env: NodeJS.ProcessEnv = process.env): AuthConfig | null {
  const password = env.APP_PASSWORD ?? '';
  if (password) return { user: env.APP_USER || 'admin', password };
  return env.NODE_ENV === 'production' ? 'locked' : null;
}

const digest = (value: string) => createHash('sha256').update(value).digest();
const safeEqual = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));

function parseBasic(header: string | undefined): { user: string; password: string } | null {
  const match = /^Basic\s+(.+)$/i.exec(header ?? '');
  if (!match) return null;
  const decoded = Buffer.from(match[1], 'base64').toString('utf8');
  const sep = decoded.indexOf(':');
  if (sep < 0) return null;
  return { user: decoded.slice(0, sep), password: decoded.slice(sep + 1) };
}

export function authMiddleware(config: AuthConfig): MiddlewareHandler {
  return async (c, next) => {
    if (PUBLIC_PATHS.has(c.req.path)) return next();

    if (config === 'locked') {
      return c.text('Acceso no configurado: define APP_PASSWORD en el servidor.', 503);
    }

    const credentials = parseBasic(c.req.header('Authorization'));
    // Se comparan ambos campos siempre, para no revelar cuál falló.
    const userOk = safeEqual(credentials?.user ?? '', config.user);
    const passwordOk = safeEqual(credentials?.password ?? '', config.password);
    if (credentials && userOk && passwordOk) return next();

    return c.text('Se requiere autenticación', 401, {
      'WWW-Authenticate': `Basic realm="${REALM}", charset="UTF-8"`,
    });
  };
}
