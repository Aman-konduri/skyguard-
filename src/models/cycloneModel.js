function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function round(value, digits = 3) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function pearsonCorrelation(xs, ys) {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let num = 0;
  let denX = 0;
  let denY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }
  const den = Math.sqrt(denX * denY);
  return den < 1e-6 ? 0 : num / den;
}

function hasIsolatedTempSpike(temps) {
  for (let i = 1; i < temps.length - 1; i += 1) {
    const prev = temps[i - 1];
    const curr = temps[i];
    const next = temps[i + 1];
    if (curr === null || prev === null || next === null) continue;
    const jump = Math.abs(curr - prev);
    if (jump > 14 && (curr > 45 || curr < -40)) {
      return true;
    }
  }
  return false;
}

/**
 * Cyclone & Severe Weather Model (Demo)
 * Replace this body with an API call or ONNX/TF.js inference when connecting the trained model.
 */
export async function predict(rows) {
  await new Promise((resolve) => setTimeout(resolve, 260));

  const validRows = rows.filter(
    (r) =>
      typeof r.pressure === 'number' &&
      typeof r.humidity === 'number' &&
      typeof r.temperature === 'number'
  );

  if (validRows.length < 3) {
    return {
      mode: 'Demo',
      model: 'cyclone',
      probability: 0,
      genuine_event: false,
      summary: {
        pressure_drop_hpa: 0,
        min_pressure_hpa: null,
        peak_humidity_pct: null,
        coherence_score: 0
      },
      anomalous_indices: [],
      explanation: 'Insufficient complete T/P/RH rows to assess barometric cyclone signatures.'
    };
  }

  const pressures = validRows.map((r) => r.pressure);
  const humidities = validRows.map((r) => r.humidity);
  const temps = validRows.map((r) => r.temperature);

  const maxP = Math.max(...pressures);
  const minP = Math.min(...pressures);
  const pressureDrop = maxP - minP;
  const peakHumidity = Math.max(...humidities);

  // Max rolling drop rate per step
  let maxStepDrop = 0;
  for (let i = 1; i < pressures.length; i += 1) {
    maxStepDrop = Math.max(maxStepDrop, pressures[i - 1] - pressures[i]);
  }

  // Genuine cyclones exhibit strong negative correlation between pressure and humidity
  const phCorr = pearsonCorrelation(pressures, humidities);
  const coherence = clamp((-phCorr + 0.1) / 1.1, 0, 1);

  const dropScore = clamp((pressureDrop - 6) / 30, 0, 1);
  const lowPressureScore = clamp((1005 - minP) / 35, 0, 1);
  const humidityScore = clamp((peakHumidity - 75) / 22, 0, 1);
  const rateScore = clamp((maxStepDrop - 1.5) / 6, 0, 1);

  const spikePenalty = hasIsolatedTempSpike(temps) && pressureDrop < 12 ? 0.25 : 0;

  let rawProbability =
    dropScore * 0.42 +
    lowPressureScore * 0.24 +
    humidityScore * 0.16 +
    coherence * 0.12 +
    rateScore * 0.06 -
    spikePenalty;

  rawProbability = clamp(rawProbability, 0.02, 0.98);
  const probability = round(rawProbability, 3);
  const genuineEvent = probability >= 0.55 && pressureDrop >= 14 && coherence >= 0.45;

  const anomalousIndices = [];
  rows.forEach((row, idx) => {
    if (typeof row.pressure === 'number' && (row.pressure <= 996 || maxP - row.pressure >= 14)) {
      anomalousIndices.push(idx);
    }
  });

  const explanation = genuineEvent
    ? `Detected a ${round(pressureDrop, 1)} hPa barometric collapse down to ${round(minP, 1)} hPa paired with ${round(peakHumidity, 1)}% peak humidity and high cross-channel coherence (${Math.round(coherence * 100)}%). Signature matches a genuine cyclonic weather system.`
    : `Barometric excursion (${round(pressureDrop, 1)} hPa, floor ${round(minP, 1)} hPa) and cross-sensor coherence (${Math.round(coherence * 100)}%) remain below severe cyclonic thresholds. No genuine severe storm event flagged.`;

  return {
    mode: 'Demo',
    model: 'cyclone',
    probability,
    genuine_event: genuineEvent,
    summary: {
      pressure_drop_hpa: round(pressureDrop, 1),
      min_pressure_hpa: round(minP, 1),
      peak_humidity_pct: round(peakHumidity, 1),
      coherence_score: round(coherence, 2)
    },
    anomalous_indices: anomalousIndices,
    explanation
  };
}
