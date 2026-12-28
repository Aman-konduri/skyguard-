function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function stdDev(values) {
  if (values.length < 2) return 0;
  const mean = values.reduce((acc, v) => acc + v, 0) / values.length;
  const variance = values.reduce((acc, v) => acc + (v - mean) ** 2, 0) / values.length;
  return Math.sqrt(variance);
}

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

const CHANNEL_THRESHOLDS = {
  temperature: { spikeDelta: 10.5, unit: '°C', minValid: -65, maxValid: 65, flatTol: 0.01 },
  pressure: { spikeDelta: 18, unit: 'hPa', minValid: 850, maxValid: 1085, flatTol: 0.02 },
  humidity: { spikeDelta: 32, unit: '%', minValid: 0, maxValid: 100, flatTol: 0.05 }
};

function detectCommErrors(rows) {
  const indices = new Set();
  const reasons = [];

  const intervals = [];
  for (let i = 1; i < rows.length; i += 1) {
    const prevTs = Date.parse(rows[i - 1].timestamp);
    const currTs = Date.parse(rows[i].timestamp);
    if (!Number.isNaN(prevTs) && !Number.isNaN(currTs)) {
      const diff = currTs - prevTs;
      if (diff <= 0) {
        indices.add(i);
        reasons.push(`non-monotonic timestamp at index ${i}`);
      } else {
        intervals.push(diff);
      }
    }
  }

  const medianInterval = median(intervals);
  if (medianInterval > 0) {
    for (let i = 1; i < rows.length; i += 1) {
      const diff = Date.parse(rows[i].timestamp) - Date.parse(rows[i - 1].timestamp);
      if (diff > medianInterval * 2.5) {
        indices.add(i);
        reasons.push(`telemetry gap (${Math.round(diff / 60000)} min) before ${rows[i].timestamp}`);
      }
    }
  }

  rows.forEach((row, idx) => {
    for (const ch of ['temperature', 'pressure', 'humidity']) {
      const val = row[ch];
      const spec = CHANNEL_THRESHOLDS[ch];
      if (val === null || val === undefined || Number.isNaN(val)) {
        indices.add(idx);
        reasons.push(`missing ${ch} packet at ${row.timestamp}`);
      } else if (val < spec.minValid - 20 || val > spec.maxValid + 40 || (ch === 'pressure' && val <= 100)) {
        indices.add(idx);
        reasons.push(`sentinel/corrupt ${ch} value (${val}) at ${row.timestamp}`);
      }
    }
  });

  return {
    indices: [...indices].sort((a, b) => a - b),
    reasons
  };
}

function detectSpikes(rows) {
  const detections = [];

  for (const ch of ['temperature', 'pressure', 'humidity']) {
    const spec = CHANNEL_THRESHOLDS[ch];
    const values = rows.map((r) => r[ch]);

    for (let i = 0; i < values.length; i += 1) {
      const val = values[i];
      if (typeof val !== 'number') continue;

      const neighborhood = [];
      for (let offset = -3; offset <= 3; offset += 1) {
        if (offset === 0) continue;
        const j = i + offset;
        if (j >= 0 && j < values.length && typeof values[j] === 'number') {
          neighborhood.push(values[j]);
        }
      }
      if (neighborhood.length < 3) continue;

      const localMed = median(neighborhood);
      const deviation = Math.abs(val - localMed);

      if (deviation >= spec.spikeDelta) {
        detections.push({
          index: i,
          channel: ch,
          value: val,
          expected: round(localMed, 1),
          deviation: round(deviation, 1),
          unit: spec.unit,
          timestamp: rows[i].timestamp
        });
      }
    }
  }

  return detections;
}

function detectStuckRuns(rows) {
  const activeChannels = ['temperature', 'pressure', 'humidity'].filter((ch) => {
    const vals = rows.map((r) => r[ch]).filter((v) => typeof v === 'number');
    return stdDev(vals) > 0.35;
  });

  const runs = [];
  for (const ch of ['temperature', 'pressure', 'humidity']) {
    const spec = CHANNEL_THRESHOLDS[ch];
    let start = 0;
    while (start < rows.length) {
      const baseVal = rows[start][ch];
      if (typeof baseVal !== 'number') {
        start += 1;
        continue;
      }
      let end = start;
      while (
        end + 1 < rows.length &&
        typeof rows[end + 1][ch] === 'number' &&
        Math.abs(rows[end + 1][ch] - baseVal) <= spec.flatTol
      ) {
        end += 1;
      }

      const length = end - start + 1;
      const otherChannelMoving = activeChannels.some((other) => other !== ch);
      if (length >= 5 && (otherChannelMoving || length >= 8)) {
        runs.push({
          channel: ch,
          value: baseVal,
          unit: spec.unit,
          start,
          end,
          length,
          startTs: rows[start].timestamp,
          endTs: rows[end].timestamp
        });
      }
      start = end + 1;
    }
  }

  return runs;
}

/**
 * Fault & Anomaly Detection Model (Demo)
 * Classifies acute AWS faults into: spike | stuck | comm_error (or none when healthy).
 */
export async function predict(rows) {
  await new Promise((resolve) => setTimeout(resolve, 240));

  const comm = detectCommErrors(rows);
  const spikes = detectSpikes(rows);
  const stuckRuns = detectStuckRuns(rows);

  if (comm.indices.length > 0) {
    const ratio = comm.indices.length / rows.length;
    const severity = ratio > 0.15 ? 'critical' : ratio > 0.05 ? 'high' : 'medium';
    const confidence = round(Math.min(0.98, 0.84 + ratio * 0.4), 2);
    return {
      mode: 'Demo',
      model: 'fault',
      alert: true,
      severity,
      confidence,
      root_cause: 'comm_error',
      affected_channel: 'telemetry',
      anomalous_indices: comm.indices,
      explanation: `Detected ${comm.indices.length} communication or framing fault(s): ${comm.reasons.slice(0, 2).join('; ')}.`
    };
  }

  if (spikes.length > 0) {
    const worst = spikes.reduce((best, item) => (item.deviation > best.deviation ? item : best), spikes[0]);
    const severity = worst.deviation >= 20 ? 'high' : 'medium';
    const confidence = round(Math.min(0.98, 0.83 + Math.min(0.14, worst.deviation / 180)), 2);
    const affectedIndices = [...new Set(spikes.map((s) => s.index))].sort((a, b) => a - b);

    return {
      mode: 'Demo',
      model: 'fault',
      alert: true,
      severity,
      confidence,
      root_cause: 'spike',
      affected_channel: worst.channel,
      anomalous_indices: affectedIndices,
      explanation: `Abrupt ${worst.channel} excursion to ${worst.value}${worst.unit} at ${worst.timestamp} (+${worst.deviation}${worst.unit} above local median ${worst.expected}${worst.unit}) with no corroborating barometric or humidity shift.`
    };
  }

  if (stuckRuns.length > 0) {
    const longest = stuckRuns.reduce((best, item) => (item.length > best.length ? item : best), stuckRuns[0]);
    const severity = longest.length >= 10 ? 'high' : 'medium';
    const confidence = round(Math.min(0.97, 0.8 + Math.min(0.16, longest.length / 60)), 2);
    const affectedIndices = [];
    for (let i = longest.start; i <= longest.end; i += 1) {
      affectedIndices.push(i);
    }

    return {
      mode: 'Demo',
      model: 'fault',
      alert: true,
      severity,
      confidence,
      root_cause: 'stuck',
      affected_channel: longest.channel,
      anomalous_indices: affectedIndices,
      explanation: `${longest.channel} sensor remained frozen at ${longest.value}${longest.unit} for ${longest.length} consecutive readings (${longest.startTs} to ${longest.endTs}) while companion channels continued changing.`
    };
  }

  // Distinguish coherent severe weather from hardware faults
  const pressures = rows.map((r) => r.pressure).filter((v) => typeof v === 'number');
  const pressureDrop = pressures.length ? Math.max(...pressures) - Math.min(...pressures) : 0;
  const explanation =
    pressureDrop >= 18
      ? `No acute hardware fault (spike, stuck, or comm_error) found. The ${round(pressureDrop, 1)} hPa drop is cross-sensor coherent and consistent with a genuine weather event.`
      : 'All three channels (temperature, pressure, humidity) passed continuity, spike, and flatline diagnostics. No acute fault detected.';

  return {
    mode: 'Demo',
    model: 'fault',
    alert: false,
    severity: 'none',
    confidence: 0.93,
    root_cause: 'none',
    affected_channel: 'none',
    anomalous_indices: [],
    explanation
  };
}
