function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function linearRegression(values) {
  const n = values.length;
  if (n < 3) return { slope: 0, r2: 0, totalShift: 0 };

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += i;
    sumY += values[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let cov = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i += 1) {
    const dx = i - meanX;
    const dy = values[i] - meanY;
    cov += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }

  const slope = varX < 1e-6 ? 0 : cov / varX;
  const r2 = varX < 1e-6 || varY < 1e-6 ? 0 : (cov * cov) / (varX * varY);
  const edgeCount = Math.min(4, Math.floor(n / 3));
  const startMean = values.slice(0, edgeCount).reduce((a, b) => a + b, 0) / edgeCount;
  const endMean = values.slice(n - edgeCount).reduce((a, b) => a + b, 0) / edgeCount;
  return {
    slope,
    r2,
    totalShift: Math.abs(slope * (n - 1)),
    netShift: Math.abs(endMean - startMean)
  };
}

function secondDiffNoise(values) {
  if (values.length < 4) return 0;
  let total = 0;
  for (let i = 1; i < values.length - 1; i += 1) {
    total += Math.abs(values[i + 1] - 2 * values[i] + values[i - 1]);
  }
  return total / (values.length - 2);
}

/**
 * Sensor Degradation & Predictive Maintenance Model (Demo)
 * Estimates long-term calibration health (0-100) and days until maintenance.
 */
export async function predict(rows) {
  await new Promise((resolve) => setTimeout(resolve, 250));

  const temps = rows.map((r) => r.temperature).filter((v) => typeof v === 'number');
  const pressures = rows.map((r) => r.pressure).filter((v) => typeof v === 'number');
  const humidities = rows.map((r) => r.humidity).filter((v) => typeof v === 'number');

  const missingCount = rows.reduce((acc, r) => {
    let m = 0;
    if (typeof r.temperature !== 'number') m += 1;
    if (typeof r.pressure !== 'number') m += 1;
    if (typeof r.humidity !== 'number') m += 1;
    return acc + m;
  }, 0);

  const pressureRange = pressures.length ? Math.max(...pressures) - Math.min(...pressures) : 0;
  const peakHumidity = humidities.length ? Math.max(...humidities) : 0;
  const isLikelyStorm = pressureRange >= 18 && peakHumidity >= 88;

  // Drift analysis (discounted if series is a genuine cyclone storm)
  const tempReg = linearRegression(temps);
  const humReg = linearRegression(humidities);
  const pressReg = linearRegression(pressures);

  let driftPenalty = 0;
  if (!isLikelyStorm) {
    if (tempReg.r2 > 0.7 && tempReg.netShift > 4.2) {
      driftPenalty += clamp((tempReg.netShift - 2.5) * 8.2 * tempReg.r2, 0, 48);
    }
    if (humReg.r2 > 0.65 && humReg.netShift > 10.0) {
      driftPenalty += clamp((humReg.netShift - 8.0) * 2.2 * humReg.r2, 0, 26);
    }
    if (pressReg.r2 > 0.72 && pressReg.netShift > 2.5 && pressReg.netShift < 16) {
      driftPenalty += clamp((pressReg.netShift - 2.0) * 3.5, 0, 14);
    }
  }

  // Stuck flatline penalty
  let longestFlat = 1;
  let currentFlat = 1;
  for (let i = 1; i < temps.length; i += 1) {
    if (Math.abs(temps[i] - temps[i - 1]) <= 0.01) {
      currentFlat += 1;
      longestFlat = Math.max(longestFlat, currentFlat);
    } else {
      currentFlat = 1;
    }
  }
  const flatPenalty = longestFlat >= 5 ? clamp(longestFlat * 3.4, 16, 48) : 0;

  // Spike / electrical stress penalty
  let spikeCount = 0;
  for (let i = 1; i < temps.length - 1; i += 1) {
    const localAvg = (temps[i - 1] + temps[i + 1]) / 2;
    if (Math.abs(temps[i] - localAvg) > 10) {
      spikeCount += 1;
    }
  }
  const spikePenalty = spikeCount > 0 ? clamp(18 + spikeCount * 8, 18, 34) : 0;

  // Missing packet & noise penalty
  const missingPenalty = clamp((missingCount / Math.max(1, rows.length)) * 60, 0, 35);
  const noiseLevel = secondDiffNoise(temps);
  const noisePenalty = !isLikelyStorm && spikeCount === 0 ? clamp((noiseLevel - 1.1) * 6, 0, 12) : 0;

  const totalPenalty = driftPenalty + flatPenalty + spikePenalty + missingPenalty + noisePenalty;
  const healthScore = Math.round(clamp(97 - totalPenalty, 12, 98));

  // Map health score smoothly to realistic days_to_maintenance
  let daysToMaintenance;
  if (healthScore >= 85) {
    daysToMaintenance = Math.round(110 + (healthScore - 85) * 6);
  } else if (healthScore >= 65) {
    daysToMaintenance = Math.round(25 + (healthScore - 65) * 3.4);
  } else if (healthScore >= 45) {
    daysToMaintenance = Math.round(9 + (healthScore - 45) * 0.8);
  } else {
    daysToMaintenance = Math.max(2, Math.round(healthScore * 0.18));
  }

  const status = healthScore >= 80 ? 'Nominal' : healthScore >= 55 ? 'Watch' : 'Maintenance Due';

  const anomalousIndices = [];
  if (driftPenalty >= 18) {
    // Highlight tail segment where cumulative calibration offset diverges
    const tailStart = Math.floor(rows.length * 0.55);
    for (let i = tailStart; i < rows.length; i += 1) anomalousIndices.push(i);
  } else if (flatPenalty > 0) {
    for (let i = 1; i < rows.length; i += 1) {
      if (
        typeof rows[i].temperature === 'number' &&
        typeof rows[i - 1].temperature === 'number' &&
        Math.abs(rows[i].temperature - rows[i - 1].temperature) <= 0.01
      ) {
        anomalousIndices.push(i);
      }
    }
  } else if (spikePenalty > 0) {
    for (let i = 1; i < rows.length - 1; i += 1) {
      const avg = (rows[i - 1].temperature + rows[i + 1].temperature) / 2;
      if (Math.abs(rows[i].temperature - avg) > 10) anomalousIndices.push(i);
    }
  }

  let explanation;
  if (driftPenalty >= 18) {
    explanation = `Progressive calibration drift detected (+${round(tempReg.totalShift, 1)}°C linear shift, R²=${round(tempReg.r2, 2)}). Recalibration recommended within ${daysToMaintenance} days.`;
  } else if (flatPenalty > 0) {
    explanation = `Thermistor responsiveness degraded (${longestFlat} consecutive flat readings). Inspect probe wiring within ${daysToMaintenance} days.`;
  } else if (spikePenalty > 0) {
    explanation = `Intermittent electrical impulse anomalies (${spikeCount} spike event(s)) lowering sensor reliability score to ${healthScore}/100.`;
  } else if (isLikelyStorm) {
    explanation = `Sensors tracked severe barometric excursion (${round(pressureRange, 1)} hPa) cleanly with coherent cross-channel response. Hardware health remains nominal.`;
  } else {
    explanation = `Calibration baseline and signal-to-noise profile remain stable across all three channels. Next routine maintenance window in ~${daysToMaintenance} days.`;
  }

  return {
    mode: 'Demo',
    model: 'degradation',
    health_score: healthScore,
    days_to_maintenance: daysToMaintenance,
    status,
    metrics: {
      temp_drift_c: round(tempReg.totalShift, 1),
      drift_r2: round(tempReg.r2, 2),
      noise_index: round(noiseLevel, 2)
    },
    anomalous_indices: anomalousIndices,
    explanation
  };
}
