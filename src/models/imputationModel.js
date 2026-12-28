function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function linearRegression(values) {
  const n = values.length;
  if (n < 4) return { slope: 0, r2: 0, totalShift: 0 };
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

const CHANNEL_LIMITS = {
  temperature: { spikeDelta: 10.5, flatTol: 0.01, min: -65, max: 65, driftMinShift: 4.0 },
  pressure: { spikeDelta: 18.0, flatTol: 0.02, min: 850, max: 1085, driftMinShift: 4.5 },
  humidity: { spikeDelta: 30.0, flatTol: 0.05, min: 0, max: 100, driftMinShift: 12.0 }
};

function interpolateMissingAndBad(series, badMask, guideSeries) {
  const n = series.length;
  const out = [...series];

  const isClean = (idx) => !badMask[idx] && typeof series[idx] === 'number';

  let i = 0;
  while (i < n) {
    if (isClean(i)) {
      i += 1;
      continue;
    }

    const runStart = i;
    while (i < n && !isClean(i)) {
      i += 1;
    }
    const runEnd = i - 1;

    const leftIdx = runStart - 1;
    const rightIdx = runEnd + 1;
    const hasLeft = leftIdx >= 0 && isClean(leftIdx);
    const hasRight = rightIdx < n && isClean(rightIdx);

    const leftVal = hasLeft ? series[leftIdx] : hasRight ? series[rightIdx] : 0;
    const rightVal = hasRight ? series[rightIdx] : leftVal;

    // Optional inverse-humidity diurnal modulation for long frozen runs
    const leftGuide = guideSeries && hasLeft && typeof guideSeries[leftIdx] === 'number' ? guideSeries[leftIdx] : null;
    const rightGuide = guideSeries && hasRight && typeof guideSeries[rightIdx] === 'number' ? guideSeries[rightIdx] : null;

    for (let k = runStart; k <= runEnd; k += 1) {
      const span = Math.max(1, rightIdx - leftIdx);
      const t = hasLeft && hasRight ? (k - leftIdx) / span : 0.5;
      let est = leftVal + (rightVal - leftVal) * t;

      if (guideSeries && leftGuide !== null && rightGuide !== null && typeof guideSeries[k] === 'number') {
        const expectedGuide = leftGuide + (rightGuide - leftGuide) * t;
        const guideDelta = guideSeries[k] - expectedGuide;
        est += guideDelta * -0.26;
      }

      out[k] = round1(est);
    }
  }

  return out;
}

function cleanChannel(rows, channel, isLikelyStorm) {
  const spec = CHANNEL_LIMITS[channel];
  const original = rows.map((r) => r[channel]);
  const n = original.length;
  const badMask = new Array(n).fill(false);
  const imputedSet = new Set();

  // 1. Flag missing or out-of-range sentinel values
  for (let i = 0; i < n; i += 1) {
    const val = original[i];
    if (typeof val !== 'number' || Number.isNaN(val) || val < spec.min || val > spec.max) {
      badMask[i] = true;
      imputedSet.add(i);
    }
  }

  // 2. Flag isolated spikes against local neighborhood median
  for (let i = 0; i < n; i += 1) {
    if (badMask[i]) continue;
    const neighbors = [];
    for (let offset = -3; offset <= 3; offset += 1) {
      if (offset === 0) continue;
      const j = i + offset;
      if (j >= 0 && j < n && !badMask[j] && typeof original[j] === 'number') {
        neighbors.push(original[j]);
      }
    }
    if (neighbors.length >= 3) {
      const localMed = median(neighbors);
      if (Math.abs(original[i] - localMed) >= spec.spikeDelta) {
        badMask[i] = true;
        imputedSet.add(i);
      }
    }
  }

  // 3. Flag frozen flatline runs (>= 5 consecutive identical readings)
  let s = 0;
  while (s < n) {
    if (badMask[s]) {
      s += 1;
      continue;
    }
    let e = s;
    while (e + 1 < n && !badMask[e + 1] && Math.abs(original[e + 1] - original[s]) <= spec.flatTol) {
      e += 1;
    }
    if (e - s + 1 >= 5) {
      for (let k = s; k <= e; k += 1) {
        badMask[k] = true;
        imputedSet.add(k);
      }
    }
    s = e + 1;
  }

  const guideSeries = channel === 'temperature' ? rows.map((r) => r.humidity) : null;
  let corrected = interpolateMissingAndBad(original, badMask, guideSeries);

  // 4. Correct progressive linear calibration drift (excluding genuine storms & diurnal cycles)
  if (!isLikelyStorm && imputedSet.size === 0) {
    const reg = linearRegression(corrected);
    if (reg.r2 >= 0.72 && reg.netShift >= spec.driftMinShift) {
      corrected = corrected.map((val, idx) => {
        const detrended = round1(val - reg.slope * idx);
        if (Math.abs(detrended - val) >= 0.4) {
          imputedSet.add(idx);
        }
        return detrended;
      });
    }
  }

  return {
    original,
    corrected,
    indices: [...imputedSet].sort((a, b) => a - b)
  };
}

/**
 * Data Imputation & Reconstruction Model (Demo)
 * Returns original and corrected series across temperature, pressure, and humidity.
 */
export async function predict(rows) {
  await new Promise((resolve) => setTimeout(resolve, 260));

  const pressures = rows.map((r) => r.pressure).filter((v) => typeof v === 'number');
  const humidities = rows.map((r) => r.humidity).filter((v) => typeof v === 'number');
  const pressureRange = pressures.length ? Math.max(...pressures) - Math.min(...pressures) : 0;
  const peakHumidity = humidities.length ? Math.max(...humidities) : 0;
  const isLikelyStorm = pressureRange >= 18 && peakHumidity >= 88;

  const tempResult = cleanChannel(rows, 'temperature', isLikelyStorm);
  const pressResult = cleanChannel(rows, 'pressure', isLikelyStorm);
  const humResult = cleanChannel(rows, 'humidity', isLikelyStorm);

  const counts = {
    temperature: tempResult.indices.length,
    pressure: pressResult.indices.length,
    humidity: humResult.indices.length
  };

  const totalImputed = counts.temperature + counts.pressure + counts.humidity;

  // Choose channel with most corrections to display first on the chart
  let primaryChannel = 'temperature';
  if (counts.pressure > counts[primaryChannel]) primaryChannel = 'pressure';
  if (counts.humidity > counts[primaryChannel]) primaryChannel = 'humidity';

  const primaryOrig = primaryChannel === 'temperature' ? tempResult.original : primaryChannel === 'pressure' ? pressResult.original : humResult.original;
  const primaryCorr = primaryChannel === 'temperature' ? tempResult.corrected : primaryChannel === 'pressure' ? pressResult.corrected : humResult.corrected;

  let maxCorrection = 0;
  for (let i = 0; i < primaryOrig.length; i += 1) {
    if (typeof primaryOrig[i] === 'number' && typeof primaryCorr[i] === 'number') {
      maxCorrection = Math.max(maxCorrection, Math.abs(primaryCorr[i] - primaryOrig[i]));
    }
  }

  const timestamps = rows.map((r) => r.timestamp);
  const explanation =
    totalImputed > 0
      ? `Reconstructed ${totalImputed} reading(s) (Temp: ${counts.temperature}, Pressure: ${counts.pressure}, Humidity: ${counts.humidity}). Peak correction on ${primaryChannel}: ${round1(maxCorrection)}.`
      : isLikelyStorm
        ? 'Preserved all readings without modification — severe barometric changes are physically consistent with a genuine storm.'
        : 'All readings are continuous and physically consistent; original and corrected series align cleanly.';

  return {
    mode: 'Demo',
    model: 'imputation',
    primary_channel: primaryChannel,
    imputed_count: totalImputed,
    max_correction: round1(maxCorrection),
    original: {
      timestamps,
      temperature: tempResult.original,
      pressure: pressResult.original,
      humidity: humResult.original
    },
    corrected: {
      timestamps,
      temperature: tempResult.corrected,
      pressure: pressResult.corrected,
      humidity: humResult.corrected
    },
    imputed_indices: {
      temperature: tempResult.indices,
      pressure: pressResult.indices,
      humidity: humResult.indices
    },
    explanation
  };
}
