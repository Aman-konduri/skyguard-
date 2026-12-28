const REQUIRED_FIELDS = ['timestamp', 'temperature', 'pressure', 'humidity'];
const MIN_ROWS = 5;
const MAX_ROWS = 10000;

const HEADER_ALIASES = {
  timestamp: 'timestamp',
  time: 'timestamp',
  datetime: 'timestamp',
  date: 'timestamp',
  ts: 'timestamp',
  temperature: 'temperature',
  temp: 'temperature',
  temp_c: 'temperature',
  temperature_c: 'temperature',
  t: 'temperature',
  pressure: 'pressure',
  press: 'pressure',
  pressure_hpa: 'pressure',
  barometric_pressure: 'pressure',
  p: 'pressure',
  humidity: 'humidity',
  rh: 'humidity',
  relative_humidity: 'humidity',
  humidity_pct: 'humidity',
  rel_humidity: 'humidity'
};

function normalizeHeader(raw) {
  const cleaned = raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return HEADER_ALIASES[cleaned] || cleaned;
}

function splitCsvLine(line) {
  const cells = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function parseNumericCell(raw, rowNumber, fieldName) {
  const normalized = raw.trim().toLowerCase();
  if (normalized === '' || normalized === 'null' || normalized === 'nan' || normalized === 'na') {
    return { value: null, isMissing: true };
  }

  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    throw new Error(`Row ${rowNumber}, column "${fieldName}": "${raw}" is not a valid number.`);
  }
  return { value: parsed, isMissing: false };
}

export function parseAndValidateCsv(csvText) {
  if (typeof csvText !== 'string' || csvText.trim().length === 0) {
    return {
      ok: false,
      error: 'The uploaded CSV file is empty. Expected columns: timestamp, temperature, pressure, humidity.'
    };
  }

  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length < 2) {
    return {
      ok: false,
      error: 'CSV must include a header row and at least 5 data rows.'
    };
  }

  const rawHeaders = splitCsvLine(lines[0]);
  const mappedHeaders = rawHeaders.map(normalizeHeader);

  const indexMap = {};
  mappedHeaders.forEach((name, idx) => {
    if (REQUIRED_FIELDS.includes(name) && indexMap[name] === undefined) {
      indexMap[name] = idx;
    }
  });

  const missingColumns = REQUIRED_FIELDS.filter((field) => indexMap[field] === undefined);
  if (missingColumns.length > 0) {
    return {
      ok: false,
      error: `Missing required column(s): ${missingColumns.join(', ')}. Found headers: ${rawHeaders.join(', ')}.`
    };
  }

  const dataLineCount = lines.length - 1;
  if (dataLineCount < MIN_ROWS) {
    return {
      ok: false,
      error: `At least ${MIN_ROWS} time-series rows are required for analysis (found ${dataLineCount}).`
    };
  }
  if (dataLineCount > MAX_ROWS) {
    return {
      ok: false,
      error: `CSV has ${dataLineCount} rows, exceeding the ${MAX_ROWS.toLocaleString()}-row client limit.`
    };
  }

  const rows = [];
  const missingCounts = { temperature: 0, pressure: 0, humidity: 0 };
  const warnings = [];

  for (let i = 1; i < lines.length; i += 1) {
    const rowNumber = i + 1;
    const cells = splitCsvLine(lines[i]);

    if (cells.length !== rawHeaders.length) {
      return {
        ok: false,
        error: `Row ${rowNumber} has ${cells.length} column(s) instead of ${rawHeaders.length}. Check for missing commas or extra delimiters.`
      };
    }

    const rawTimestamp = cells[indexMap.timestamp];
    const parsedTime = Date.parse(rawTimestamp);
    if (!rawTimestamp || Number.isNaN(parsedTime)) {
      return {
        ok: false,
        error: `Row ${rowNumber}, column "timestamp": "${rawTimestamp || '(empty)'}" is not a valid timestamp. Use ISO format such as 2026-06-14T08:00Z.`
      };
    }

    try {
      const tempCell = parseNumericCell(cells[indexMap.temperature], rowNumber, 'temperature');
      const pressCell = parseNumericCell(cells[indexMap.pressure], rowNumber, 'pressure');
      const humCell = parseNumericCell(cells[indexMap.humidity], rowNumber, 'humidity');

      if (tempCell.isMissing) missingCounts.temperature += 1;
      if (pressCell.isMissing) missingCounts.pressure += 1;
      if (humCell.isMissing) missingCounts.humidity += 1;

      rows.push({
        timestamp: rawTimestamp,
        temperature: tempCell.value,
        pressure: pressCell.value,
        humidity: humCell.value
      });
    } catch (err) {
      return {
        ok: false,
        error: err.message
      };
    }
  }

  for (const channel of ['temperature', 'pressure', 'humidity']) {
    const missingRatio = missingCounts[channel] / rows.length;
    if (missingRatio > 0.4) {
      return {
        ok: false,
        error: `Column "${channel}" is missing ${Math.round(missingRatio * 100)}% of values (maximum 40% allowed).`
      };
    }
    if (missingCounts[channel] > 0) {
      warnings.push(`${missingCounts[channel]} missing ${channel} value(s) detected — will be flagged or imputed.`);
    }
  }

  return {
    ok: true,
    rows,
    warnings
  };
}

export function rowsToCsv(rows) {
  const header = 'timestamp,temperature,pressure,humidity';
  const body = rows.map((row) =>
    [
      row.timestamp,
      row.temperature === null || row.temperature === undefined ? '' : row.temperature,
      row.pressure === null || row.pressure === undefined ? '' : row.pressure,
      row.humidity === null || row.humidity === undefined ? '' : row.humidity
    ].join(',')
  );
  return [header, ...body].join('\n');
}
