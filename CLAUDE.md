# Notas para agentes

- Entorno WSL: las shells no interactivas no cargan nvm y `npm` resuelve al de Windows, que falla con rutas UNC. Antepón el Node de nvm:
  `export PATH="$HOME/.nvm/versions/node/v22.23.5/bin:$PATH"` y luego `npm run dev` / `npx vitest run` / `npx tsc --noEmit`.
- Levantar la app: `npm run dev` arranca la API (:3001, `tsx watch src/server/index.ts`) y Vite (:5173). Comprobar con `curl localhost:5173/api/health`.
- El diagrama en vivo se deriva de `proceso.pasos` (`src/shared/diagram.ts`). La importación y exportación JSON/Mermaid está en `src/shared/diagramImport.ts`.
- Los ids de `pasos` son llave primaria global y `saveProceso` hace upsert por id. Nunca reutilices ids de pasos de otro proceso: genera ids nuevos (`importDiagram` ya lo hace).
- Servidor: usa `prepared(db, sql)` y `withTransaction` de `src/server/db/stmt.ts`. Para cargar procesos completos usa `getProcesosByIds` (en lote, sin N+1).
- IA: `src/server/services/aiService.ts` (Claude `claude-sonnet-5-5`, structured outputs, `fallbacks: 'default'`). La key se lee de `.env` (`src/server/env.ts`). El resultado es JSON en el formato de importación y se revisa en `DiagramImportModal` antes de aplicarlo. En las pruebas se inyecta un cliente falso con `createApp(db, { aiClient })`; nunca llames a la API real.
- Historial: tabla `pasos_versiones` y `src/server/services/versionesService.ts`. `saveProceso` toma una instantánea automática (como máximo cada 10 min) y rechaza los ids de pasos que pertenecen a otro proceso. `restaurarVersion` guarda antes el estado actual.
- Pruebas: `tests/*.test.ts` (vitest; la API se prueba con SQLite `:memory:`).
- Conflictos de guardado: `procesos.revision` sube en cada `saveProceso`. El cliente devuelve `ficha.revision` en el `PUT`; si no coincide, el servidor responde 409 (`ConflictoGuardado` con el estado `actual`) sin escribir nada. En `App.tsx`, `conflictoRef` bloquea el autoguardado hasta que la persona elige en `ConflictoModal` (cargar lo guardado o sobrescribir; al sobrescribir se guarda antes la versión ajena en el Historial). Todo guardado nuevo debe partir de la `revision` que devolvió el servidor (ver `mergeServerFields`). Pruebas: `tests/conflicto.test.ts`.
