import { predict as predictCyclone } from '../models/cycloneModel.js';
import { predict as predictFault } from '../models/faultModel.js';
import { predict as predictDegradation } from '../models/degradationModel.js';
import { predict as predictImputation } from '../models/imputationModel.js';

/**
 * Single configuration manifest describing all 4 SkyGuard AI models.
 * To connect a production model, update the corresponding module in src/models/*.js
 * so its exported `async predict(rows)` calls your inference endpoint or runtime.
 */
export const MODELS = [
  {
    id: 'cyclone',
    code: 'MODEL 01',
    shapeLabel: 'Cyclone Spiral',
    name: 'Cyclone & Severe Weather',
    shortName: 'Cyclone Detection',
    tagline: 'Separates genuine barometric storm cores from isolated sensor glitches.',
    description:
      'Evaluates barometric pressure drop rates, humidity saturation, and cross-channel coherence across temperature, pressure, and relative humidity to score genuine severe weather events.',
    accent: 'accent',
    outputTags: ['probability', 'genuine_event'],
    defaultSample: 'cyclone',
    defaultMetric: 'pressure',
    sceneTarget: {
      position: [-5.6, 2.2, -3.2],
      camera: [-3.9, 1.8, 3.2]
    },
    predict: predictCyclone
  },
  {
    id: 'fault',
    code: 'MODEL 02',
    shapeLabel: 'Warning Triangle',
    name: 'Fault & Anomaly',
    shortName: 'Fault Diagnostics',
    tagline: 'Pinpoints electrical spikes, frozen probes, and telemetry dropouts.',
    description:
      'Classifies acute Automatic Weather Station malfunctions with severity, confidence, and root cause (spike, stuck, or comm_error) while avoiding false alarms during real storms.',
    accent: 'alert',
    outputTags: ['alert', 'severity', 'confidence', 'root_cause'],
    defaultSample: 'spike',
    defaultMetric: 'temperature',
    sceneTarget: {
      position: [5.6, 2.3, -3.8],
      camera: [3.8, 1.9, 2.7]
    },
    predict: predictFault
  },
  {
    id: 'degradation',
    code: 'MODEL 03',
    shapeLabel: 'Sensor Chip',
    name: 'Sensor Degradation',
    shortName: 'Health & Drift',
    tagline: 'Forecasts calibration drift and remaining days until maintenance.',
    description:
      'Tracks long-term baseline drift, signal-to-noise degradation, and probe responsiveness to output a 0–100 station health score and estimated days to maintenance.',
    accent: 'accent',
    outputTags: ['health_score', 'days_to_maintenance'],
    defaultSample: 'drift',
    defaultMetric: 'temperature',
    sceneTarget: {
      position: [-5.2, -2.1, -4.4],
      camera: [-3.5, -1.6, 2.2]
    },
    predict: predictDegradation
  },
  {
    id: 'imputation',
    code: 'MODEL 04',
    shapeLabel: 'Repair Helix',
    name: 'Data Imputation',
    shortName: 'Signal Recovery',
    tagline: 'Reconstructs corrupted spikes, flatlines, and calibration bias.',
    description:
      'Repairs corrupted weather station series and overlays the original and corrected telemetry curves together so meteorologists can audit every reconstructed reading.',
    accent: 'accent',
    outputTags: ['original', 'corrected'],
    defaultSample: 'spike',
    defaultMetric: 'temperature',
    sceneTarget: {
      position: [5.4, -2.0, -3.5],
      camera: [3.6, -1.5, 2.9]
    },
    predict: predictImputation
  }
];

export function getModelById(id) {
  return MODELS.find((model) => model.id === id) || null;
}
