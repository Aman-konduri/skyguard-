# SkyGuard AI

Front-end anomaly detection workbench for **Automatic Weather Stations (AWS)** using only **temperature (°C)**, **barometric pressure (hPa)**, and **relative humidity (%)**.

## Stack

- **Vite** (`6.0.11`) + vanilla ES modules
- **Three.js** (`0.170.0`) — interactive mouse-reactive GLSL particle storm & 3D model clusters
- **GSAP** (`3.12.5`) — smooth ~1s camera focus transitions & view choreography
- **Chart.js** (`4.4.8`) — anomaly-highlighted telemetry charts & original-vs-corrected imputation overlay

## Models (Demo Engine Ready for Live Integration)

1. **Cyclone & Severe Weather** (`src/models/cycloneModel.js`) — `probability`, `genuine_event`
2. **Fault & Anomaly** (`src/models/faultModel.js`) — `alert`, `severity`, `confidence`, `root_cause` (`spike` / `stuck` / `comm_error`), `explanation`
3. **Sensor Degradation** (`src/models/degradationModel.js`) — `health_score` (0–100), `days_to_maintenance`
4. **Data Imputation** (`src/models/imputationModel.js`) — `original` and `corrected` curves plotted together

All 4 models are described in a single manifest at `src/config/models.js`, and each model exports `async predict(rows)`.

## Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

## Production Build

```bash
npm run build
npm run preview
```

## Plugging In a Real Model

Replace the body of `export async function predict(rows)` inside the target file in `src/models/` with your API call or browser runtime (ONNX / TensorFlow.js), returning the same JSON keys with `mode: "Live"`.
