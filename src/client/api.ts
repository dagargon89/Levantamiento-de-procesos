import type {
  Area,
  ConflictoGuardado,
  CatalogoItem,
  Catalogos,
  EnlaceProceso,
  Entidad,
  EstadoIA,
  GenerarPasosRequest,
  GenerarPasosResponse,
  InvitacionActiva,
  PanelAccesos,
  ProcesoCompleto,
  ProcesoResumen,
  RamaEnlace,
  SesionInfo,
  TipoEnlace,
  TipoProceso,
  VersionPasos,
  VersionPasosDetalle,
} from '@shared/types';
import { slugifyFilename } from '@shared/coding';

/** Se dispara cuando el servidor responde que ya no hay sesión válida. */
export const EVENTO_SIN_ACCESO = 'procesos:sin-acceso';

/** El servidor rechazó un guardado porque otra persona guardó antes. Trae el estado actual del proceso. */
export class ConflictoGuardadoError extends Error {
  constructor(
    message: string,
    public readonly actual: ProcesoCompleto
  ) {
    super(message);
    this.name = 'ConflictoGuardadoError';
  }
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    // La sesión se perdió (revocada, vencida): la app vuelve a la pantalla de acceso.
    if (res.status === 401 && (data as { codigo?: string }).codigo === 'sin_acceso') {
      window.dispatchEvent(new Event(EVENTO_SIN_ACCESO));
    }
    if (res.status === 409 && (data as Partial<ConflictoGuardado>).codigo === 'conflicto') {
      const c = data as ConflictoGuardado;
      throw new ConflictoGuardadoError(c.error, c.actual);
    }
    throw new Error((data as { error?: string }).error || `Error ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getCatalogos: () => apiJson<Catalogos>('/api/catalogos'),

  createEntidad: (nombre: string, abreviatura?: string) =>
    apiJson<Entidad>('/api/catalogos/entidades', {
      method: 'POST',
      body: JSON.stringify({ nombre, abreviatura }),
    }),

  createArea: (nombre: string, abreviatura?: string) =>
    apiJson<{ area: Area; abbrCollisionWith?: string }>('/api/catalogos/areas', {
      method: 'POST',
      body: JSON.stringify({ nombre, abreviatura }),
    }),

  createCatalogoItem: (tipo: 'rol' | 'herramienta' | 'financiador', nombre: string) =>
    apiJson<CatalogoItem>('/api/catalogos/items', {
      method: 'POST',
      body: JSON.stringify({ tipo, nombre }),
    }),

  listProcesos: () => apiJson<ProcesoResumen[]>('/api/procesos'),

  getProceso: (id: string) => apiJson<ProcesoCompleto>(`/api/procesos/${id}`),

  createProceso: (body?: {
    nombre?: string;
    entidad_id?: string | null;
    area_id?: string | null;
    tipo?: TipoProceso;
    estado?: 'borrador' | 'en_captura' | 'validado';
    withInitialStep?: boolean;
    creado_por?: string;
  }) =>
    apiJson<ProcesoCompleto>('/api/procesos', {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    }),

  saveProceso: (id: string, proceso: ProcesoCompleto) => {
    // Links are managed through /api/enlaces and ignored by this endpoint: don't send them.
    const { enlaces_salientes: _out, enlaces_entrantes: _in, ...payload } = proceso;
    return apiJson<ProcesoCompleto>(`/api/procesos/${id}`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  getSesion: () => apiJson<SesionInfo>('/api/sesion'),

  solicitarAcceso: (token: string, nombre: string) =>
    apiJson<{ estado: 'pendiente' | 'aprobado' }>('/api/acceso/solicitar', {
      method: 'POST',
      body: JSON.stringify({ token, nombre }),
    }),

  adminAccesos: () => apiJson<PanelAccesos>('/api/admin/accesos'),

  crearInvitacion: (horas: number) =>
    apiJson<InvitacionActiva>('/api/admin/invitacion', { method: 'POST', body: JSON.stringify({ horas }) }),

  cerrarInvitacion: () => apiJson<{ ok: boolean }>('/api/admin/invitacion', { method: 'DELETE' }),

  decidirAcceso: (id: string, accion: 'aprobar' | 'rechazar' | 'revocar') =>
    apiJson<PanelAccesos>(`/api/admin/accesos/${id}/${accion}`, { method: 'POST' }),

  aprobarTodosAccesos: () => apiJson<PanelAccesos>('/api/admin/accesos/aprobar-todos', { method: 'POST' }),

  entrarAdmin: (contrasena: string) =>
    apiJson<{ admin: boolean }>('/api/admin/entrar', { method: 'POST', body: JSON.stringify({ contrasena }) }),

  salirAdmin: () => apiJson<{ admin: boolean }>('/api/admin/salir', { method: 'POST' }),

  deleteProceso: (id: string) =>
    apiJson<{ nextProcesoId: string }>(`/api/procesos/${id}`, {
      method: 'DELETE',
    }),

  getCadena: (id: string, signal?: AbortSignal) =>
    apiJson<{ processes: ProcesoCompleto[]; links: EnlaceProceso[] }>(`/api/procesos/${id}/cadena`, {
      signal,
    }),

  listEnlaces: () => apiJson<EnlaceProceso[]>('/api/enlaces'),

  listVersiones: (procesoId: string) => apiJson<VersionPasos[]>(`/api/procesos/${procesoId}/versiones`),

  getVersion: (procesoId: string, versionId: string) =>
    apiJson<VersionPasosDetalle>(`/api/procesos/${procesoId}/versiones/${versionId}`),

  guardarVersion: (procesoId: string, body: { origen: 'manual' | 'importacion' | 'ia'; descripcion?: string }) =>
    apiJson<{ version: VersionPasos | null }>(`/api/procesos/${procesoId}/versiones`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  restaurarVersion: (procesoId: string, versionId: string) =>
    apiJson<ProcesoCompleto>(`/api/procesos/${procesoId}/versiones/${versionId}/restaurar`, { method: 'POST' }),

  eliminarVersion: (procesoId: string, versionId: string) =>
    apiJson<{ ok: boolean }>(`/api/procesos/${procesoId}/versiones/${versionId}`, { method: 'DELETE' }),

  getEstadoIA: () => apiJson<EstadoIA>('/api/ia/estado'),

  generarPasosIA: (procesoId: string, body: GenerarPasosRequest, signal?: AbortSignal) =>
    apiJson<GenerarPasosResponse>(`/api/procesos/${procesoId}/ia/pasos`, {
      method: 'POST',
      body: JSON.stringify(body),
      signal,
    }),

  createEnlace: (body: {
    origen_proceso_id: string;
    origen_paso_id: string | null;
    rama?: RamaEnlace;
    destino_proceso_id: string;
    tipo_enlace: TipoEnlace;
    nota?: string;
  }) =>
    apiJson<EnlaceProceso>('/api/enlaces', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  deleteEnlace: (id: string) =>
    apiJson<{ ok: boolean }>(`/api/enlaces/${id}`, {
      method: 'DELETE',
    }),
};

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadSvgFile(svgString: string, baseName: string): void {
  const safe = baseName || slugifyFilename('proceso');
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  triggerBlobDownload(blob, `${safe}-diagrama.svg`);
}

export async function downloadPng2xFile(
  svgString: string,
  width: number,
  height: number,
  baseName: string
): Promise<void> {
  const safe = baseName || slugifyFilename('proceso');
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = (err) => reject(err);
      image.src = url;
    });

    const scale = 2;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No se pudo inicializar el lienzo PNG');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('No se pudo generar el PNG'))),
        'image/png'
      );
    });
    triggerBlobDownload(pngBlob, `${safe}-diagrama.png`);
  } finally {
    URL.revokeObjectURL(url);
  }
}
