import type {
  Area,
  CatalogoItem,
  Catalogos,
  EnlaceProceso,
  Entidad,
  ProcesoCompleto,
  ProcesoResumen,
  RamaEnlace,
  TipoEnlace,
  TipoProceso,
} from '@shared/types';
import { slugifyFilename } from '@shared/coding';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    ...init,
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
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
  }) =>
    apiJson<ProcesoCompleto>('/api/procesos', {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    }),

  saveProceso: (id: string, proceso: ProcesoCompleto) =>
    apiJson<ProcesoCompleto>(`/api/procesos/${id}`, {
      method: 'PUT',
      body: JSON.stringify(proceso),
    }),

  deleteProceso: (id: string) =>
    apiJson<{ nextProcesoId: string }>(`/api/procesos/${id}`, {
      method: 'DELETE',
    }),

  getCadena: (id: string) =>
    apiJson<{ processes: ProcesoCompleto[]; links: EnlaceProceso[] }>(
      `/api/procesos/${id}/cadena`
    ),

  listEnlaces: () => apiJson<EnlaceProceso[]>('/api/enlaces'),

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
