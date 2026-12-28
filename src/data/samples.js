function buildHourlyTimestamps(startIso, count, stepHours = 1) {
  const start = Date.parse(startIso);
  return Array.from({ length: count }, (_, idx) => {
    const d = new Date(start + idx * stepHours * 3600 * 1000);
    return d.toISOString().slice(0, 16) + 'Z';
  });
}

function round1(value) {
  return Math.round(value * 10) / 10;
}

function createNormalDay() {
  const timestamps = buildHourlyTimestamps('2026-06-14T00:00:00Z', 24, 1);
  return timestamps.map((timestamp, i) => {
    const phase = ((i - 5) / 24) * Math.PI * 2;
    const temperature = round1(22.4 + Math.sin(phase - Math.PI / 2) * 4.2 + Math.cos(i * 0.9) * 0.15);
    const pressure = round1(1013.4 + Math.sin((i / 24) * Math.PI * 2 + 0.4) * 1.1);
    const humidity = round1(62.5 - Math.sin(phase - Math.PI / 2) * 14.5 + Math.sin(i * 0.7) * 0.8);
    return { timestamp, temperature, pressure, humidity };
  });
}

function createCyclone() {
  const timestamps = buildHourlyTimestamps('2026-09-18T00:00:00Z', 24, 1);
  return timestamps.map((timestamp, i) => {
    // Realistic landfalling tropical cyclone pressure core near hour 16
    const eyeDistance = Math.abs(i - 16);
    const stormDepth = Math.exp(-(eyeDistance * eyeDistance) / 26);
    const preDrop = Math.min(1, i / 16) * 8.5;
    const pressure = round1(1011.4 - preDrop - stormDepth * 39.2);
    const temperature = round1(28.3 - stormDepth * 4.8 - (i / 24) * 1.1);
    const humidity = round1(Math.min(98.5, 72.0 + stormDepth * 23.8 + Math.min(1, i / 14) * 3.0));
    return { timestamp, temperature, pressure, humidity };
  });
}

function createSpike55() {
  const base = createNormalDay();
  return base.map((row, i) => {
    if (i === 11) {
      return { ...row, temperature: 55.4 };
    }
    if (i === 12) {
      return { ...row, temperature: 51.2 };
    }
    return row;
  });
}

function createFrozenSensor() {
  const base = createNormalDay();
  return base.map((row, i) => {
    if (i >= 6 && i <= 18) {
      return { ...row, temperature: 22.4 };
    }
    return row;
  });
}

function createSlowDrift() {
  const timestamps = buildHourlyTimestamps('2026-07-01T00:00:00Z', 28, 6);
  return timestamps.map((timestamp, i) => {
    const diurnal = Math.sin(((i % 4) / 4) * Math.PI * 2 - Math.PI / 3);
    const driftT = i * 0.34;
    const jitterT = Math.sin(i * 2.7) * (0.15 + i * 0.028);
    const temperature = round1(21.2 + diurnal * 2.1 + driftT + jitterT);

    const driftP = -i * 0.14;
    const pressure = round1(1014.2 + Math.cos(i * 0.8) * 0.9 + driftP);

    const driftH = -i * 0.72;
    const humidity = round1(Math.max(18, 69.0 - diurnal * 6.5 + driftH + Math.cos(i * 2.3) * (0.4 + i * 0.05)));
    return { timestamp, temperature, pressure, humidity };
  });
}

export const SAMPLES = [
  {
    id: 'normal',
    label: 'Normal day',
    summary: '24h nominal diurnal cycle across temperature, pressure, and humidity.',
    rows: createNormalDay()
  },
  {
    id: 'cyclone',
    label: 'Cyclone',
    summary: 'Deep 47 hPa barometric collapse with coherent cooling and 97% humidity surge.',
    rows: createCyclone()
  },
  {
    id: 'spike',
    label: '55°C spike',
    summary: 'Sudden unphysical 55.4°C thermistor impulse while pressure and humidity stay calm.',
    rows: createSpike55()
  },
  {
    id: 'frozen',
    label: 'Frozen sensor',
    summary: 'Temperature channel locked flat at 22.4°C for 13 hours during active weather.',
    rows: createFrozenSensor()
  },
  {
    id: 'drift',
    label: 'Slow drift',
    summary: '7-day progressive calibration bias (+9.2°C temperature drift & humidity decay).',
    rows: createSlowDrift()
  }
];

export function getSampleById(id) {
  return SAMPLES.find((sample) => sample.id === id) || SAMPLES[0];
}
