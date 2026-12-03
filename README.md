# Levantamiento de Procesos

Herramienta para capturar procesos en junta (contexto, SIPOC, pasos, excepciones, gestión y validación) con un **diagrama de carriles en vivo**.

- Frontend: React 19 + Vite + Tailwind (`src/client`)
- API: Hono sobre `node:sqlite` (`src/server`), base de datos en `data/procesos.db`
- Lógica compartida y pura (validación, diagramas, importación): `src/shared`

## Requisitos

Node.js **22.5 o superior** (usa el módulo `node:sqlite`). La versión está fijada en `.nvmrc`.

```bash
nvm install
nvm use
npm install
```

## Desarrollo

```bash
npm run dev
```

- App: http://localhost:5173
- API: http://localhost:3001 (Vite redirige `/api` a este puerto)

Otros comandos: `npm test`, `npm run typecheck`, `npm run build` y `npm start`.

### Si usas WSL

Si `npm run dev` muestra `UNC paths are not supported` o `'concurrently' is not recognized`, se está ejecutando el **npm de Windows** (`/mnt/c/Program Files/nodejs`) en lugar del de Linux. Revísalo con:

```bash
which node npm
```

Ambos deben apuntar a `~/.nvm/...`. Para que siempre sea así:

1. Haz que nvm cargue antes que las rutas de Windows. En `~/.bashrc`, las líneas de nvm deben ir **antes** del bloque `case $- in *i*) ;; *) return;; esac`, o bien muévelas a `~/.profile`. Así también las ven las terminales no interactivas (VS Code, Claude Code y scripts).
2. Opcionalmente, quita las rutas de Windows del `PATH` de WSL agregando a `/etc/wsl.conf`:

   ```ini
   [interop]
   appendWindowsPath = false
   ```

   Después ejecuta `wsl --shutdown` desde Windows.

## Generar pasos con IA

En el bloque **3. Pasos** puedes elegir **Manual** (como siempre) o **Con IA**. En modo IA:

1. Describes el proceso como te lo cuentan: notas de la junta, una transcripción o viñetas.
2. La IA (Claude Sonnet 5.5) arma los pasos con rol, herramienta, evidencia, decisiones y ramas. También usa lo ya capturado en Contexto, SIPOC y los roles registrados.
3. Revisas el resultado en una vista previa, junto con los **supuestos** que la IA anotó para confirmar con el área. Al aplicarlo eliges reemplazar los pasos, agregarlos al final o crear un proceso nuevo.

Opcionalmente puedes marcar *Usar los pasos actuales como base* para que corrija y complete lo que ya capturaste.

**Configuración:** copia `.env.example` como `.env` y escribe tu API key de Anthropic:

```bash
cp .env.example .env
```

Después reinicia `npm run dev`. El archivo `.env` está en `.gitignore`. La variable opcional `ANTHROPIC_MODEL` cambia el modelo (por defecto es `claude-sonnet-5-5`).

## Historial del diagrama

El botón **Historial** del panel *Diagrama en vivo* muestra las versiones anteriores de los pasos. Cada versión tiene una vista previa y se puede **restaurar** o eliminar.

Las versiones se guardan solas en estos casos:
- Antes de importar pasos o de aplicar pasos generados con IA.
- Antes de restaurar otra versión, así que una restauración también se puede deshacer.
- Mientras editas los pasos, como máximo una vez cada 10 minutos.

Además puedes usar **Guardar versión actual** con un nombre, por ejemplo «Validado en junta». Se conservan las últimas 60 versiones de cada proceso; las autoguardadas más viejas se borran primero.

## Despliegue (producción)

Producción corre en un VPS de Hostinger, en `https://procesos.participajuarez.org`.

**Flujo automático:** cada push a `main` ejecuta `.github/workflows/deploy.yml`: typecheck + pruebas, construye la imagen Docker y la publica en `ghcr.io/dagargon89/levantamiento-de-procesos`. En el VPS, Watchtower revisa la imagen cada minuto y reinicia solo la app, así que el cambio se ve en producción unos 2–4 minutos después del push. Las ramas y los PR solo corren las pruebas.

**En el servidor** (`docker-compose.prod.yml`):
- La app escucha en `127.0.0.1:3010` y el nginx del VPS la publica con HTTPS (`deploy/nginx-procesos.conf`).
- La base SQLite vive en el volumen `procesos-data` (`DB_PATH=/data/procesos.db`), así que sobrevive a las actualizaciones.
- Variables, definidas en el servidor y nunca en el repo: `APP_PASSWORD` (la contraseña del administrador; sin ella nadie puede entrar) y `ANTHROPIC_API_KEY` (opcional, para la IA).
- **Acceso por invitación con aprobación.** El administrador entra con `APP_PASSWORD`, abre una invitación desde el botón *Acceso* (QR con un código que vence en 2, 8 o 24 h) y aprueba o rechaza a quien la escanee. Sin sesión aprobada no se entrega ningún dato de la API (incluida la IA); solo `/api/health`, `/api/sesion` y las entradas son públicas. Un acceso aprobado dura 30 días desde el último uso y se renueva cada vez que la persona entra; va atado al navegador (cookie), no a la IP, y el administrador puede quitarlo cuando quiera. Solo el administrador puede borrar procesos.

**Respaldo de la base:** `docker run --rm -v levantamiento-procesos_procesos-data:/data -v "$PWD":/out alpine tar czf /out/procesos-data.tgz -C /data .`

**Probar la imagen en local:** `docker build -t procesos . && docker run --rm -p 3001:3001 -e APP_PASSWORD=prueba procesos`

## Importar un diagrama

En el panel **Diagrama en vivo**, el botón **Importar** carga pasos desde:

- **JSON**. Es el formato que genera *Descargar → JSON*, y también acepta el JSON completo de un proceso o de la exportación por área. El botón *Descargar plantilla* del diálogo trae un ejemplo.
- **Mermaid** (`flowchart` / `graph`):
  - `A[Tarea]` es una tarea y `B{¿Pregunta?}` es una decisión.
  - Las aristas `-->|Sí|` y `-->|No|` definen las ramas.
  - `subgraph Rol … end` define el carril (rol).
  - `([Inicio])` y `([Fin])` son los terminales.

Antes de aplicar se muestra una vista previa con advertencias, y puedes elegir entre reemplazar los pasos, agregarlos al final o crear un proceso nuevo. Los pasos importados siempre reciben identificadores nuevos. Los enlaces a otros procesos no se importan: se vuelven a crear desde el bloque Pasos.

<!-- Prueba de despliegue automático: 2026-11-27 -->
