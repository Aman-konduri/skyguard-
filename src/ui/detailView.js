import { SAMPLES, getSampleById } from '../data/samples.js';
import { parseAndValidateCsv, rowsToCsv } from '../data/csvParser.js';
import { TelemetryChartManager } from './chartManager.js';
import { revealHeadingLetters, bindMagneticButtons, animateCountUp } from './motion.js';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function summarizeChannel(rows, key) {
  const vals = rows.map((r) => r[key]).filter((v) => typeof v === 'number');
  if (!vals.length) return 'N/A';
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  return `${min.toFixed(1)} – ${max.toFixed(1)}`;
}

const FAULT_SAMPLES = new Set(['spike', 'frozen', 'drift']);

export class DetailViewController {
  constructor({ onBack, onParticleStateChange }) {
    this.onBack = onBack;
    this.onParticleStateChange = onParticleStateChange;

    this.activeModel = null;
    this.activeRows = [];
    this.activeDatasetLabel = '';
    this.activeSampleId = null;
    this.activeMetric = 'temperature';
    this.lastResult = null;
    this.isRunning = false;

    this.els = {
      backBtn: document.getElementById('detail-back-btn'),
      modelCode: document.getElementById('detail-model-code'),
      stateBadge: document.getElementById('particle-state-badge'),
      title: document.getElementById('detail-title'),
      description: document.getElementById('detail-description'),
      sampleButtons: document.getElementById('sample-buttons'),
      dropzone: document.getElementById('csv-dropzone'),
      fileInput: document.getElementById('csv-file-input'),
      csvFeedback: document.getElementById('csv-feedback'),
      datasetSummary: document.getElementById('dataset-summary'),
      runBtn: document.getElementById('run-model-btn'),
      downloadBtn: document.getElementById('download-sample-btn'),
      inferenceTimestamp: document.getElementById('inference-timestamp'),
      resultsContainer: document.getElementById('results-container'),
      jsonDrawer: document.getElementById('json-drawer'),
      rawJsonOutput: document.getElementById('raw-json-output'),
      chartTitle: document.getElementById('chart-title'),
      chartSubtitle: document.getElementById('chart-subtitle'),
      metricTabs: document.getElementById('chart-metric-tabs'),
      canvas: document.getElementById('telemetry-chart')
    };

    this.chartManager = new TelemetryChartManager(this.els.canvas);
    this.renderSampleButtons();
    this.bindEvents();
  }

  renderSampleButtons() {
    this.els.sampleButtons.innerHTML = SAMPLES.map(
      (sample) => `
        <button
          type="button"
          class="sample-pill"
          data-sample-id="${escapeHtml(sample.id)}"
          aria-pressed="false"
        >
          ${escapeHtml(sample.label)}
        </button>
      `
    ).join('');
    bindMagneticButtons(this.els.sampleButtons);
  }

  bindEvents() {
    this.els.backBtn.addEventListener('click', () => {
      if (this.onBack) this.onBack();
    });

    this.els.sampleButtons.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-sample-id]');
      if (!btn) return;
      this.loadSample(btn.dataset.sampleId);
    });

    this.els.dropzone.addEventListener('click', () => {
      this.els.fileInput.click();
    });

    this.els.dropzone.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        this.els.fileInput.click();
      }
    });

    this.els.dropzone.addEventListener('dragover', (event) => {
      event.preventDefault();
      this.els.dropzone.classList.add('is-dragover');
    });

    this.els.dropzone.addEventListener('dragleave', () => {
      this.els.dropzone.classList.remove('is-dragover');
    });

    this.els.dropzone.addEventListener('drop', (event) => {
      event.preventDefault();
      this.els.dropzone.classList.remove('is-dragover');
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) {
        this.handleFileUpload(file);
      }
    });

    this.els.fileInput.addEventListener('change', (event) => {
      const file = event.target.files && event.target.files[0];
      if (file) {
        this.handleFileUpload(file);
      }
      event.target.value = '';
    });

    this.els.runBtn.addEventListener('click', () => {
      this.runPrediction();
    });

    this.els.downloadBtn.addEventListener('click', () => {
      if (!this.activeRows.length) return;
      const csv = rowsToCsv(this.activeRows);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `skyguard-${this.activeSampleId || 'custom'}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    });

    this.els.metricTabs.addEventListener('click', (event) => {
      const tab = event.target.closest('[data-metric]');
      if (!tab) return;
      this.setActiveMetric(tab.dataset.metric);
    });
  }

  setParticleState(mode, label) {
    if (this.els.stateBadge) {
      this.els.stateBadge.textContent = label;
      this.els.stateBadge.className = `badge badge-state is-${mode}`;
    }
    if (this.onParticleStateChange) {
      this.onParticleStateChange(mode);
    }
  }

  openModel(modelConfig) {
    this.activeModel = modelConfig;
    this.els.modelCode.textContent = modelConfig.code;
    this.els.title.dataset.originalText = modelConfig.name;
    this.els.title.textContent = modelConfig.name;
    this.els.description.textContent = modelConfig.description;

    this.setActiveMetric(modelConfig.defaultMetric || 'temperature', false);
    this.loadSample(modelConfig.defaultSample || 'normal');
    this.clearFeedback();
  }

  animateHeadingIn() {
    revealHeadingLetters(this.els.title, { delay: 0.08, stagger: 0.022 });
  }

  refreshTheme() {
    if (this.chartManager) {
      this.chartManager.updateTheme();
    }
  }

  loadSample(sampleId) {
    const sample = getSampleById(sampleId);
    this.activeSampleId = sample.id;
    this.activeDatasetLabel = sample.label;
    this.activeRows = sample.rows.map((r) => ({ ...r }));
    this.lastResult = null;

    this.updateSampleButtonStates(sample.id);
    this.clearFeedback();
    this.renderDatasetSummary(sample.summary);

    // Injected fault samples immediately turn particles red & jitter; normal day settles calmly
    if (FAULT_SAMPLES.has(sample.id)) {
      this.setParticleState('fault', 'FAULT INJECTED · JITTER');
    } else if (sample.id === 'cyclone') {
      this.setParticleState('fault', 'STORM ALERT · JITTER');
    } else {
      this.setParticleState('corrected', 'NOMINAL · SETTLED');
    }

    this.resetResultsPrompt(`Loaded "${sample.label}" (${this.activeRows.length} rows). Click Run to execute Demo inference.`);
    this.updateChartHeaders();
    this.chartManager.render({
      rows: this.activeRows,
      metric: this.activeMetric,
      result: null,
      modelId: this.activeModel ? this.activeModel.id : null
    });
  }

  updateSampleButtonStates(activeId) {
    const buttons = this.els.sampleButtons.querySelectorAll('[data-sample-id]');
    buttons.forEach((btn) => {
      const isMatch = btn.dataset.sampleId === activeId;
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    });
  }

  async handleFileUpload(file) {
    const isCsvName = file.name.toLowerCase().endsWith('.csv');
    const isCsvMime = file.type === 'text/csv' || file.type === 'application/vnd.ms-excel' || file.type === '';
    if (!isCsvName && !isCsvMime) {
      this.showFeedback('error', `Unsupported file "${file.name}". Please upload a .csv file.`);
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      this.showFeedback('error', 'File exceeds the 5 MB browser upload limit.');
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseAndValidateCsv(text);

      if (!parsed.ok) {
        this.showFeedback('error', parsed.error);
        return;
      }

      this.activeSampleId = null;
      this.activeDatasetLabel = file.name;
      this.activeRows = parsed.rows;
      this.lastResult = null;
      this.updateSampleButtonStates(null);

      if (parsed.warnings.length > 0) {
        this.showFeedback('warning', `Loaded "${file.name}" (${parsed.rows.length} rows). Note: ${parsed.warnings.join(' ')}`);
        this.setParticleState('fault', 'MISSING DATA · JITTER');
      } else {
        this.showFeedback('success', `Validated "${file.name}" — ${parsed.rows.length} telemetry rows ready.`);
        this.setParticleState('neutral', 'CUSTOM CSV · READY');
      }

      this.renderDatasetSummary(`Uploaded CSV file (${parsed.rows.length} valid observations).`);
      this.resetResultsPrompt(`Loaded "${file.name}". Click Run to evaluate with ${this.activeModel.name}.`);
      this.updateChartHeaders();
      this.chartManager.render({
        rows: this.activeRows,
        metric: this.activeMetric,
        result: null,
        modelId: this.activeModel ? this.activeModel.id : null
      });
    } catch {
      this.showFeedback('error', `Could not read "${file.name}". Ensure the file is valid UTF-8 CSV text.`);
    }
  }

  showFeedback(type, message) {
    this.els.csvFeedback.hidden = false;
    this.els.csvFeedback.className = `csv-feedback is-${type}`;
    this.els.csvFeedback.textContent = message;
  }

  clearFeedback() {
    this.els.csvFeedback.hidden = true;
    this.els.csvFeedback.textContent = '';
    this.els.csvFeedback.className = 'csv-feedback';
  }

  renderDatasetSummary(note) {
    if (!this.activeRows.length) {
      this.els.datasetSummary.innerHTML = '';
      return;
    }
    const firstTs = this.activeRows[0].timestamp.replace('T', ' ').replace('Z', ' UTC');
    const lastTs = this.activeRows[this.activeRows.length - 1].timestamp.replace('T', ' ').replace('Z', ' UTC');

    this.els.datasetSummary.innerHTML = `
      <div class="summary-top">
        <span class="summary-name">${escapeHtml(this.activeDatasetLabel)}</span>
        <span class="summary-count">${this.activeRows.length} rows</span>
      </div>
      <p class="summary-note">${escapeHtml(note)}</p>
      <div class="summary-metrics">
        <div><span>Temp</span><strong>${summarizeChannel(this.activeRows, 'temperature')} °C</strong></div>
        <div><span>Pressure</span><strong>${summarizeChannel(this.activeRows, 'pressure')} hPa</strong></div>
        <div><span>Humidity</span><strong>${summarizeChannel(this.activeRows, 'humidity')} %</strong></div>
      </div>
      <p class="summary-range">${escapeHtml(firstTs)} → ${escapeHtml(lastTs)}</p>
    `;
  }

  resetResultsPrompt(message) {
    this.els.inferenceTimestamp.textContent = 'Awaiting run';
    this.els.resultsContainer.innerHTML = `<p class="empty-state">${escapeHtml(message)}</p>`;
    this.els.jsonDrawer.hidden = true;
    this.els.jsonDrawer.open = false;
  }

  setActiveMetric(metric, rerender = true) {
    this.activeMetric = metric;
    const tabs = this.els.metricTabs.querySelectorAll('[data-metric]');
    tabs.forEach((tab) => {
      const isSelected = tab.dataset.metric === metric;
      tab.classList.toggle('is-active', isSelected);
      tab.setAttribute('aria-selected', String(isSelected));
    });

    if (rerender && this.activeRows.length) {
      this.updateChartHeaders();
      this.chartManager.render({
        rows: this.activeRows,
        metric: this.activeMetric,
        result: this.lastResult,
        modelId: this.activeModel ? this.activeModel.id : null
      });
    }
  }

  updateChartHeaders() {
    if (this.activeModel && this.activeModel.id === 'imputation' && this.lastResult) {
      this.els.chartTitle.textContent = 'Original vs Corrected Series';
      this.els.chartSubtitle.textContent = `Dashed coral = raw input · Solid cyan = reconstructed output (${this.activeDatasetLabel})`;
    } else {
      this.els.chartTitle.textContent = 'Telemetry Series';
      this.els.chartSubtitle.textContent = this.lastResult
        ? `Anomalous points highlighted in alert coral (${this.activeDatasetLabel})`
        : `Previewing ${this.activeDatasetLabel}`;
    }
  }

  async runPrediction() {
    if (!this.activeModel || !this.activeRows.length || this.isRunning) return;

    this.isRunning = true;
    this.els.runBtn.disabled = true;
    this.els.runBtn.classList.add('is-loading');
    const labelEl = this.els.runBtn.querySelector('.run-btn-label');
    if (labelEl) labelEl.textContent = 'Running...';

    const startTime = performance.now();

    try {
      const result = await this.activeModel.predict(this.activeRows);
      const elapsed = Math.round(performance.now() - startTime);

      this.lastResult = result;
      this.els.inferenceTimestamp.textContent = `Demo · ${elapsed} ms`;

      if (this.activeModel.id === 'imputation' && result.primary_channel) {
        this.setActiveMetric(result.primary_channel, false);
      } else if (
        this.activeModel.id === 'fault' &&
        ['temperature', 'pressure', 'humidity'].includes(result.affected_channel)
      ) {
        this.setActiveMetric(result.affected_channel, false);
      } else if (this.activeModel.id === 'cyclone') {
        this.setActiveMetric('pressure', false);
      }

      this.renderResultCards(this.activeModel.id, result);
      animateCountUp(this.els.resultsContainer);

      this.els.rawJsonOutput.textContent = JSON.stringify(result, null, 2);
      this.els.jsonDrawer.hidden = false;

      this.updateChartHeaders();
      this.chartManager.render({
        rows: this.activeRows,
        metric: this.activeMetric,
        result,
        modelId: this.activeModel.id
      });

      // After Data Imputation corrects a fault -> particles settle and turn blue!
      // Active fault / storm alert / severe degradation -> particles turn red and jitter!
      if (this.activeModel.id === 'imputation') {
        this.setParticleState(
          'corrected',
          result.imputed_count > 0 ? 'CORRECTED · SETTLED BLUE' : 'VERIFIED · SETTLED BLUE'
        );
      } else if (this.activeModel.id === 'cyclone') {
        this.setParticleState(
          result.genuine_event ? 'fault' : 'corrected',
          result.genuine_event ? 'CYCLONE ALERT · JITTER' : 'CLEAR · SETTLED BLUE'
        );
      } else if (this.activeModel.id === 'fault') {
        this.setParticleState(
          result.alert ? 'fault' : 'corrected',
          result.alert ? `FAULT (${result.root_cause.toUpperCase()}) · JITTER` : 'CLEAR · SETTLED BLUE'
        );
      } else if (this.activeModel.id === 'degradation') {
        this.setParticleState(
          result.health_score < 60 ? 'fault' : 'corrected',
          result.health_score < 60 ? 'DEGRADATION · JITTER' : 'HEALTHY · SETTLED BLUE'
        );
      }
    } catch (err) {
      this.els.resultsContainer.innerHTML = `
        <div class="csv-feedback is-error">
          Model execution failed: ${escapeHtml(err && err.message ? err.message : 'Unexpected error')}
        </div>
      `;
    } finally {
      this.isRunning = false;
      this.els.runBtn.disabled = false;
      this.els.runBtn.classList.remove('is-loading');
      if (labelEl) labelEl.textContent = 'Run';
    }
  }

  renderResultCards(modelId, result) {
    if (modelId === 'cyclone') {
      const pct = Math.round(result.probability * 1000) / 10;
      const tone = result.genuine_event ? 'is-alert' : 'is-nominal';
      this.els.resultsContainer.innerHTML = `
        <div class="kpi-grid kpi-grid-2">
          <div class="kpi-card ${tone}">
            <span class="kpi-label">Cyclone Probability</span>
            <strong class="kpi-value" data-countup="${pct}" data-decimals="1" data-suffix="%">${pct.toFixed(1)}%</strong>
            <span class="kpi-sub">probability: ${result.probability}</span>
          </div>
          <div class="kpi-card ${tone}">
            <span class="kpi-label">Genuine Event</span>
            <strong class="kpi-value">${result.genuine_event ? 'TRUE' : 'FALSE'}</strong>
            <span class="kpi-sub">${result.genuine_event ? 'Confirmed severe weather core' : 'No severe cyclonic core'}</span>
          </div>
        </div>
        <div class="mini-stat-row">
          <span>Pressure drop: <strong>${result.summary.pressure_drop_hpa} hPa</strong></span>
          <span>Min pressure: <strong>${result.summary.min_pressure_hpa ?? 'N/A'} hPa</strong></span>
          <span>Peak humidity: <strong>${result.summary.peak_humidity_pct ?? 'N/A'}%</strong></span>
        </div>
        <p class="result-explanation">${escapeHtml(result.explanation)}</p>
      `;
      return;
    }

    if (modelId === 'fault') {
      const tone = result.alert ? 'is-alert' : 'is-nominal';
      const confPct = Math.round(result.confidence * 100);
      this.els.resultsContainer.innerHTML = `
        <div class="kpi-grid kpi-grid-4">
          <div class="kpi-card ${tone}">
            <span class="kpi-label">Alert</span>
            <strong class="kpi-value">${result.alert ? 'ACTIVE' : 'CLEAR'}</strong>
            <span class="kpi-sub">alert: ${String(result.alert)}</span>
          </div>
          <div class="kpi-card ${tone}">
            <span class="kpi-label">Severity</span>
            <strong class="kpi-value kpi-cap">${escapeHtml(result.severity)}</strong>
            <span class="kpi-sub">fault tier</span>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Confidence</span>
            <strong class="kpi-value" data-countup="${confPct}" data-decimals="0" data-suffix="%">${confPct}%</strong>
            <span class="kpi-sub">score: ${result.confidence}</span>
          </div>
          <div class="kpi-card ${result.root_cause !== 'none' ? 'is-alert' : ''}">
            <span class="kpi-label">Root Cause</span>
            <strong class="kpi-value kpi-mono">${escapeHtml(result.root_cause)}</strong>
            <span class="kpi-sub">spike / stuck / comm_error</span>
          </div>
        </div>
        <p class="result-explanation">${escapeHtml(result.explanation)}</p>
      `;
      return;
    }

    if (modelId === 'degradation') {
      const tone = result.health_score < 55 ? 'is-alert' : result.health_score < 80 ? 'is-watch' : 'is-nominal';
      this.els.resultsContainer.innerHTML = `
        <div class="kpi-grid kpi-grid-2">
          <div class="kpi-card ${tone}">
            <span class="kpi-label">Sensor Health Score</span>
            <strong class="kpi-value"><span data-countup="${result.health_score}" data-decimals="0">${result.health_score}</span><span class="kpi-unit">/100</span></strong>
            <div class="health-meter" role="progressbar" aria-valuenow="${result.health_score}" aria-valuemin="0" aria-valuemax="100" aria-label="Sensor health score">
              <div class="health-meter-fill ${tone}" style="width: ${result.health_score}%"></div>
            </div>
          </div>
          <div class="kpi-card ${tone}">
            <span class="kpi-label">Days to Maintenance</span>
            <strong class="kpi-value"><span data-countup="${result.days_to_maintenance}" data-decimals="0">${result.days_to_maintenance}</span><span class="kpi-unit"> days</span></strong>
            <span class="kpi-sub">Status: ${escapeHtml(result.status)}</span>
          </div>
        </div>
        <div class="mini-stat-row">
          <span>Temp drift: <strong>${result.metrics.temp_drift_c} °C</strong></span>
          <span>Linearity R²: <strong>${result.metrics.drift_r2}</strong></span>
          <span>Noise index: <strong>${result.metrics.noise_index}</strong></span>
        </div>
        <p class="result-explanation">${escapeHtml(result.explanation)}</p>
      `;
      return;
    }

    if (modelId === 'imputation') {
      const ch = result.primary_channel;
      const unit = ch === 'temperature' ? '°C' : ch === 'pressure' ? 'hPa' : '%';
      const modIndices = (result.imputed_indices && result.imputed_indices[ch]) || [];
      const previewRows = modIndices.slice(0, 4).map((idx) => {
        const ts = result.original.timestamps[idx].replace('T', ' ').replace('Z', '');
        const orig = result.original[ch][idx];
        const corr = result.corrected[ch][idx];
        return `
          <tr>
            <td>${escapeHtml(ts)}</td>
            <td class="text-alert">${orig === null || orig === undefined ? 'missing' : `${orig} ${unit}`}</td>
            <td class="text-accent">${corr} ${unit}</td>
          </tr>
        `;
      });

      this.els.resultsContainer.innerHTML = `
        <div class="kpi-grid kpi-grid-3">
          <div class="kpi-card ${result.imputed_count > 0 ? 'is-accent' : 'is-nominal'}">
            <span class="kpi-label">Corrected Readings</span>
            <strong class="kpi-value" data-countup="${result.imputed_count}" data-decimals="0">${result.imputed_count}</strong>
            <span class="kpi-sub">across T · P · RH</span>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Primary Channel</span>
            <strong class="kpi-value kpi-cap">${escapeHtml(ch)}</strong>
            <span class="kpi-sub">shown on chart below</span>
          </div>
          <div class="kpi-card">
            <span class="kpi-label">Peak Adjustment</span>
            <strong class="kpi-value"><span data-countup="${result.max_correction}" data-decimals="1">${result.max_correction}</span><span class="kpi-unit"> ${unit}</span></strong>
            <span class="kpi-sub">original vs corrected</span>
          </div>
        </div>
        ${
          previewRows.length
            ? `
          <div class="imputation-table-wrap">
            <table class="imputation-table">
              <thead>
                <tr>
                  <th>Timestamp (UTC)</th>
                  <th>Original</th>
                  <th>Corrected</th>
                </tr>
              </thead>
              <tbody>${previewRows.join('')}</tbody>
            </table>
          </div>
        `
            : ''
        }
        <p class="result-explanation">${escapeHtml(result.explanation)}</p>
      `;
    }
  }
}
