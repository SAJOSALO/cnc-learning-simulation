# Despliegue en Google Cloud Run (`cnc-learning-sim`)

Documentación operativa persistente del despliegue de producción en **Google Cloud Run (Starter Tier)** para evitar pérdida de contexto entre sesiones.

> No incluir nunca tokens, claves de cuenta de servicio ni correos personales en este archivo.

---

## 1. Datos de producción verificados

| Parámetro | Valor |
| --- | --- |
| Plataforma | Google Cloud Run (**Starter Tier**) |
| Proyecto (`project`) | `vital-spring-v4flp` |
| Región (`region`) | `us-east1` |
| Servicio | `cnc-learning-sim` |
| URL pública (determinista) | https://cnc-learning-sim-606741242552.us-east1.run.app |
| URL de estado del servicio | https://cnc-learning-sim-urbej4asxq-ue.a.run.app |
| Runtime base | `nodejs22` (`us-east1-docker.pkg.dev/serverless-runtimes/google-22/runtimes/nodejs22`) |
| Entorno / recursos | `gen2` · `1000m` CPU · `512Mi` RAM · puerto `8080` · concurrencia `80` · timeout `300s` |
| Escalado / arranque | `--max=1` · `--no-cpu-boost` (`startup-cpu-boost: 'false'`) |
| Acceso | Público (`--allow-unauthenticated`) |
| Etiqueta | `managed-by=antigravity` |
| Última revisión verificada | `cnc-learning-sim-00009-p8r` (HTTP `200`, 2027-01-02) |

---

## 2. Arquitectura y archivos requeridos

La app se compila localmente con Vite (`dist/`) y se sirve en Cloud Run con un servidor HTTP Node.js sin dependencias externas ni paso de build remoto (`--no-build --run-upload`).

| Archivo | Función en el despliegue |
| --- | --- |
| [`server.mjs`](../server.mjs) | Servidor estático SPA cero-dependencias que escucha en `0.0.0.0:$PORT` (default `8080`), asigna MIME types (incluyendo `.woff2`, `.glb`, `.wasm`), sirve assets con `Cache-Control: public, max-age=31536000, immutable`, `index.html` con `no-cache` y fallback SPA a `index.html`. |
| [`package.json`](../package.json) | Incluye `"start": "node server.mjs"`, invocado automáticamente por el runtime `nodejs22` de Cloud Run. |
| [`.gcloudignore`](../.gcloudignore) | Excluye `.git/`, `src/`, `tests/`, `docs/`, `node_modules/`, mapas y cachés para que solo se suba el bundle compilado (`dist/`), `server.mjs` y `package.json`. **Mantener `dist/` fuera de `.gcloudignore`.** |
| [`.firebaserc`](../.firebaserc) | Fija el proyecto `default` y `production` en `vital-spring-v4flp`. |

---

## 3. Procedimiento estándar de redespliegue

### Paso 1 — Validar y compilar localmente
Cloud Run usa `--no-build`, por lo que **siempre** se debe ejecutar `npm run build` antes de desplegar:

```bash
npm run lint && npx vitest run && npm run build
```

> En Windows PowerShell (donde `npm.ps1` suele estar bloqueado), usar `npm.cmd` y `npx.cmd`.

### Paso 2 — Desplegar en Cloud Run (Starter Tier)

**Linux / macOS / bash (entorno remoto Antigravity):**
```bash
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy cnc-learning-sim \
  --project=vital-spring-v4flp \
  --source . \
  --no-build \
  --base-image=nodejs22 \
  --run-upload \
  --region=us-east1 \
  --allow-unauthenticated \
  --max=1 \
  --no-cpu-boost \
  --labels=managed-by=antigravity \
  --quiet
```

**Windows PowerShell (una sola línea):**
```powershell
$env:CLOUDSDK_CORE_INTERACTIVE_UX_STYLE="OFF"; gcloud alpha run deploy cnc-learning-sim --project=vital-spring-v4flp --source . --no-build --base-image=nodejs22 --run-upload --region=us-east1 --allow-unauthenticated --max=1 --no-cpu-boost --labels=managed-by=antigravity --quiet
```

### Paso 3 — Verificar el servicio y detener servidores locales temporales

```bash
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud run services describe cnc-learning-sim \
  --project=vital-spring-v4flp \
  --region=us-east1 \
  --format="value(status.url,status.latestReadyRevisionName)" \
  --quiet

curl -s -o /dev/null -w "HTTP %{http_code}\n" https://cnc-learning-sim-606741242552.us-east1.run.app
```

En sesiones remotas con Vite temporal para QA visual, cerrarlo tras publicar:
```bash
lsof -ti :5173 | xargs kill -9 2>/dev/null || true
```

---

## 4. Historial de revisiones

| Revisión | Fecha (UTC) | Estado | Contenido principal |
| --- | --- | --- | --- |
| `cnc-learning-sim-00009-p8r` | 2027-01-02 16:06 | Activa (`100%`) | Eliminación de torreta `Delantera` (`front`) en UI/estado/rig, auto-migración IndexedDB → `rear`, cámara ST-20 ampliada, límites reales `X:[-10,110] Z:[-200,140]`, invariante de 6 paredes + topes físicos (`a57ee01`). |
| `cnc-learning-sim-00008-drv` | 2027-01-02 15:26 | Lista | Renovación fotorrealista: cero niebla, estudio HDR industrial (`Estudio` default), aceros `MeshPhysicalMaterial` + mapas `1024×1024`, brocas y fresas helicoidales talladas reales (`T02`–`T05`), contacto `CAT40` `0.000 mm`, SMTC radial, servo BMT trasero, barril de contrapunto, `EdgesGeometry` sin rayas, encuadres `General` completos y render idle-aware (`428db03`). |
| `cnc-learning-sim-00007-lzt` | 2027-01-02 10:02 | Lista | Milestone 4: Guía de usuario en app (`UserGuideModal`), `docs/USER_GUIDE.md`, atajos de teclado (`Space`, `←/→`, `R`, `1–4`, `?`), IndexedDB independiente por máquina y auditoría visual multimáquina (`e34634c`). |
| `cnc-learning-sim-00006-z2h` | 2027-01-02 08:45 | Lista | Milestone 3: Fresadora CNC 5 ejes A/C Trunnion Haas UMC-750, SDF 3D `Int16Array`, Surface Nets, SMTC 12 cavidades CAT40, TCPC `G43.4` y Z-slice SDF (`60d4ead`). |
| `cnc-learning-sim-00005-4vx` | 2027-01-02 06:35 | Lista | Milestone 2: Fresadora CNC 3 ejes Haas VF-2, heightfield 2.5D continuo, herramental CAT40, SMTC 20 estaciones, prensa Kurt D688 y UI multimáquina (`e34aad7`). |
| `cnc-learning-sim-00004-md4` | 2027-01-02 06:10 | Lista | Milestone 1: Torno Haas ST-20 con bancada/guías/guardas grounded, gabinete sellado, chip auger en mm reales y graduaciones `T06` corregidas (`2594330`). |
| `cnc-learning-sim-00003-dzh` | 2026-12-26 23:05 | Lista | Remoción progresiva continua (`ADVANCE_TIME`), velocidades `0.25×–10×`, herramental de catálogo `T01`–`T06` (broca helicoidal bicolor `T05`, plaquitas con agujero pasante y rompevirutas, lama CoroCut `T03`, `16ER AG60` `T04`, barra `S16Q-SCLCR 09` `T06`). |
| `cnc-learning-sim-00002-7d4` | 2026-12-26 21:58 | Lista | Torno CNC bancada inclinada 35°, torreta BMT lateral de 12 estaciones, cabina exterior con puerta telescópica de 2 hojas. |
| `cnc-learning-sim-00001-p9d` | 2026-12-26 20:24 | Lista | Despliegue inicial en Cloud Run (rediseño UI/UX). |

---

## 5. Rollback rápido y diagnóstico

**Listar revisiones:**
```bash
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud run revisions list \
  --service=cnc-learning-sim \
  --project=vital-spring-v4flp \
  --region=us-east1 \
  --quiet
```

**Revertir tráfico a una revisión anterior:**
```bash
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud run services update-traffic cnc-learning-sim \
  --project=vital-spring-v4flp \
  --region=us-east1 \
  --to-revisions=cnc-learning-sim-00002-7d4=100 \
  --quiet
```

**Reglas críticas de Starter Tier / Antigravity:**
- **NO** ejecutar `gcloud services enable` en proyectos Starter Tier.
- Pasar siempre `--quiet`, `--project=vital-spring-v4flp`, `--region=us-east1` y `CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF`.
- Mantener la misma cuenta personal de Google conectada en el plugin de Google Cloud (no cuentas Workspace ni claves manuales de service account).
- Si se despliegan cambios y no se reflejan en vivo, verificar que `npm run build` corrió **antes** del comando `--no-build` y que `dist/` no fue añadido a `.gcloudignore`.
- En `server.mjs`, conservar el encabezado `/* global process, console */` para que `npm run lint` pase sin errores.
- Al hacer pruebas locales o builds, recordar que `dist/` está en `.gitignore` (no se commitea a GitHub), pero **sí** se sube a Cloud Run.
