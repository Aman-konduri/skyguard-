import { SAMPLES, getSampleById } from '../data/samples.js';
import { parseAndValidateCsv } from '../data/csvParser.js';
import { predict as predictFault } from '../models/faultModel.js';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[m - 1] + s[m]) / 2 : s[m];
}

const CHANNEL_UNIT = { temperature: '°C', pressure: 'hPa', humidity: '%' };

export class MihariViewController {
  constructor({ onBack }) {
    this.onBack = onBack;
    this.isOpen = false;
    this.phase = 'STANDBY';
    this.activeRows = [];
    this.activeSampleId = 'spike';
    this.activeLabel = '55°C spike';
    this.activeChannel = 'temperature';
    this.lastResult = null;
    this.faultEvents = [];
    this.selectedFaultIdx = null;

    this.rafId = null;
    this.lastTime = 0;
    this.sweepAngle = -Math.PI / 2;
    this.stripHitPoints = [];
    this.radarHitPoints = [];
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.els = {
      root: document.getElementById('view-mihari'),
      backBtn: document.getElementById('mihari-back-btn'),
      stateText: document.getElementById('mihari-state-text'),
      sampleBtns: document.getElementById('mihari-samples'),
      csvBtn: document.getElementById('mihari-csv-btn'),
      fileInput: document.getElementById('mihari-file-input'),
      feedback: document.getElementById('mihari-feedback'),
      radarCanvas: document.getElementById('mihari-radar-canvas'),
      radarMeta: document.getElementById('mihari-radar-meta'),
      severityVal: document.getElementById('mihari-severity'),
      confidenceVal: document.getElementById('mihari-confidence'),
      rootCauseVal: document.getElementById('mihari-root-cause'),
      alertStatusVal: document.getElementById('mihari-alert-status'),
      alertFeed: document.getElementById('mihari-alert-feed'),
      explanationBox: document.getElementById('mihari-explanation'),
      channelTabs: document.getElementById('mihari-channel-tabs'),
      stripCanvas: document.getElementById('mihari-strip-canvas'),
      stripCaption: document.getElementById('mihari-strip-caption')
    };

    this.radarCtx = this.els.radarCanvas ? this.els.radarCanvas.getContext('2d') : null;
    this.stripCtx = this.els.stripCanvas ? this.els.stripCanvas.getContext('2d') : null;

    this.renderSampleButtons();
    this.bindEvents();
  }

  renderSampleButtons() {
    if (!this.els.sampleBtns) return;
    this.els.sampleBtns.innerHTML = SAMPLES.map(
      (s) =>
        `<button type="button" class="inst-pill" data-sample="${escapeHtml(s.id)}">${escapeHtml(s.label)}</button>`
    ).join('');
  }

  bindEvents() {
    if (!this.els.root) return;

    this.els.backBtn.addEventListener('click', () => {
      if (this.onBack) this.onBack();
    });

    this.els.sampleBtns.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-sample]');
      if (!btn) return;
      this.loadSample(btn.dataset.sample, true);
    });

    this.els.csvBtn.addEventListener('click', () => this.els.fileInput.click());
    this.els.fileInput.addEventListener('change', (event) => {
      const file = event.target.files && event.target.files[0];
      if (file) this.handleCsvFile(file);
      event.target.value = '';
    });

    // Drag & drop CSV anywhere on MIHARI
    this.els.root.addEventListener('dragover', (event) => {
      event.preventDefault();
      this.els.root.classList.add('is-dragover');
    });
    this.els.root.addEventListener('dragleave', (event) => {
      if (!this.els.root.contains(event.relatedTarget)) {
        this.els.root.classList.remove('is-dragover');
      }
    });
    this.els.root.addEventListener('drop', (event) => {
      event.preventDefault();
      this.els.root.classList.remove('is-dragover');
      const file = event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files[0];
      if (file) this.handleCsvFile(file);
    });

    this.els.channelTabs.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-channel]');
      if (!btn) return;
      this.setChannel(btn.dataset.channel);
    });

    // Click an alert feed row to focus & explain that fault
    this.els.alertFeed.addEventListener('click', (event) => {
      const item = event.target.closest('[data-fault-idx]');
      if (!item) return;
      this.selectFault(Number(item.dataset.faultIdx));
    });

    // Click any fault marker on the bottom strip chart to explain it
    this.els.stripCanvas.addEventListener('click', (event) => {
      const rect = this.els.stripCanvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      let nearest = null;
      let bestDist = 28;
      for (const pt of this.stripHitPoints) {
        const d = Math.hypot(pt.x - x, pt.y - y);
        if (d < bestDist) {
          bestDist = d;
          nearest = pt.rowIdx;
        }
      }
      if (nearest !== null) {
        this.selectFault(nearest);
      }
    });

    // Click a fault blip on the radar to explain it
    this.els.radarCanvas.addEventListener('click', (event) => {
      const rect = this.els.radarCanvas.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      let nearest = null;
      let bestDist = 22;
      for (const pt of this.radarHitPoints) {
        if (!pt.isFault) continue;
        const d = Math.hypot(pt.x - x, pt.y - y);
        if (d < bestDist) {
          bestDist = d;
          nearest = pt.rowIdx;
        }
      }
      if (nearest !== null) {
        this.selectFault(nearest);
      }
    });

    this.onKeyDown = (event) => {
      if (!this.isOpen) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (this.onBack) this.onBack();
      }
    };

    this.onResize = () => {
      if (!this.isOpen) return;
      this.resizeCanvases();
      this.renderStripChart();
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('resize', this.onResize, { passive: true });
    window.addEventListener('orientationchange', this.onResize, { passive: true });
  }

  open() {
    this.isOpen = true;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.resizeCanvases();
    if (!this.activeRows.length) {
      this.loadSample('spike', true);
    } else {
      this.renderStripChart();
    }
    this.startRadarLoop();
  }

  close() {
    this.isOpen = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  setChannel(ch) {
    this.activeChannel = ch;
    this.els.channelTabs.querySelectorAll('[data-channel]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.channel === ch);
    });
    this.renderStripChart();
  }

  showFeedback(type, msg) {
    if (!msg) {
      this.els.feedback.hidden = true;
      this.els.feedback.textContent = '';
      return;
    }
    this.els.feedback.hidden = false;
    this.els.feedback.className = `inst-feedback is-${type}`;
    this.els.feedback.textContent = msg;
  }

  loadSample(sampleId, autoRun = true) {
    const sample = getSampleById(sampleId);
    this.activeSampleId = sample.id;
    this.activeLabel = sample.label;
    this.activeRows = sample.rows.map((r) => ({ ...r }));
    this.showFeedback(null, '');

    this.els.sampleBtns.querySelectorAll('[data-sample]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.sample === sample.id);
    });

    if (autoRun) {
      this.runScan();
    } else {
      this.phase = 'STANDBY';
      this.els.stateText.textContent = 'STANDBY';
      this.renderStripChart();
    }
  }

  async handleCsvFile(file) {
    try {
      const text = await file.text();
      const parsed = parseAndValidateCsv(text);
      if (!parsed.ok) {
        this.showFeedback('error', parsed.error);
        return;
      }
      this.activeSampleId = null;
      this.activeLabel = file.name;
      this.activeRows = parsed.rows;
      this.els.sampleBtns.querySelectorAll('[data-sample]').forEach((b) => b.classList.remove('is-active'));
      this.showFeedback(
        parsed.warnings.length ? 'warning' : 'success',
        parsed.warnings.length
          ? `Loaded ${file.name} (${parsed.rows.length} rows): ${parsed.warnings.join(' ')}`
          : `Validated ${file.name} (${parsed.rows.length} rows).`
      );
      this.runScan();
    } catch {
      this.showFeedback('error', 'Unable to read CSV file.');
    }
  }

  async runScan() {
    if (!this.activeRows.length) return;
    this.phase = 'SCANNING';
    this.els.stateText.textContent = 'SCANNING';
    this.els.root.classList.add('is-scanning');
    this.els.alertStatusVal.textContent = 'SCANNING...';
    this.els.explanationBox.textContent = `Sweeping ${this.activeRows.length} readings from "${this.activeLabel}"...`;

    const [result] = await Promise.all([
      predictFault(this.activeRows),
      new Promise((r) => setTimeout(r, this.reducedMotion ? 60 : 520))
    ]);

    this.lastResult = result;
    this.phase = result.alert ? 'ALERT' : 'CLEAR';
    this.els.stateText.textContent = this.phase;
    this.els.root.classList.remove('is-scanning');

    if (['temperature', 'pressure', 'humidity'].includes(result.affected_channel)) {
      this.setChannel(result.affected_channel);
    }

    this.buildFaultEvents(result);
    this.renderTelemetryAndFeed(result);
    this.renderStripChart();
  }

  buildFaultEvents(result) {
    const ch = ['temperature', 'pressure', 'humidity'].includes(result.affected_channel)
      ? result.affected_channel
      : this.activeChannel;
    const validVals = this.activeRows.map((r) => r[ch]).filter((v) => typeof v === 'number');
    const baseline = median(validVals);
    const unit = CHANNEL_UNIT[ch] || '';

    this.faultEvents = (result.anomalous_indices || []).map((idx) => {
      const row = this.activeRows[idx];
      const val = row ? row[ch] : null;
      const valText = val === null || val === undefined ? 'MISSING' : `${val}${unit}`;
      const delta = typeof val === 'number' ? val - baseline : null;
      const detail =
        result.root_cause === 'spike'
          ? `Reading at ${row.timestamp} jumped to ${valText} (${delta >= 0 ? '+' : ''}${delta.toFixed(1)}${unit} vs station median ${baseline.toFixed(1)}${unit}) without corroborating pressure or humidity change. Classified as electrical/ADC spike.`
          : result.root_cause === 'stuck'
            ? `Reading at ${row.timestamp} locked at ${valText} inside a zero-variance flatline while companion sensors continued shifting. Classified as frozen probe (stuck).`
            : `Telemetry framing fault at ${row.timestamp} (${valText}). Missing packet, sentinel value, or irregular timestamp interval detected (comm_error).`;

      return {
        rowIdx: idx,
        timestamp: row ? row.timestamp : `#${idx}`,
        channel: ch,
        valueText: valText,
        severity: result.severity,
        rootCause: result.root_cause,
        confidence: Math.round(result.confidence * 100),
        explanation: detail
      };
    });

    this.selectedFaultIdx = this.faultEvents.length ? this.faultEvents[0].rowIdx : null;
  }

  selectFault(rowIdx) {
    this.selectedFaultIdx = rowIdx;
    const found = this.faultEvents.find((f) => f.rowIdx === rowIdx);
    if (found) {
      this.els.explanationBox.innerHTML = `
        <div class="mihari-exp-head">
          <span>SELECTED FAULT · ${escapeHtml(found.timestamp.replace('T', ' ').replace('Z', ' UTC'))}</span>
          <span class="inst-demo-tag">Demo</span>
        </div>
        <p>${escapeHtml(found.explanation)}</p>
      `;
    }
    this.els.alertFeed.querySelectorAll('[data-fault-idx]').forEach((el) => {
      el.classList.toggle('is-selected', Number(el.dataset.faultIdx) === rowIdx);
    });
    this.renderStripChart();
  }

  renderTelemetryAndFeed(result) {
    this.els.alertStatusVal.textContent = result.alert ? 'FAULT ACTIVE' : 'NOMINAL';
    this.els.alertStatusVal.classList.toggle('is-danger', Boolean(result.alert));
    this.els.severityVal.textContent = String(result.severity || 'none').toUpperCase();
    this.els.severityVal.classList.toggle('is-danger', result.alert);
    this.els.confidenceVal.textContent = `${Math.round((result.confidence || 0) * 100)}%`;
    this.els.rootCauseVal.textContent = String(result.root_cause || 'none').toUpperCase();
    this.els.radarMeta.textContent = `${this.activeRows.length} READINGS · ${this.faultEvents.length} FAULT BLIPS · ${this.activeLabel.toUpperCase()}`;

    if (this.faultEvents.length === 0) {
      this.els.alertFeed.innerHTML = `
        <div class="mihari-feed-clear">
          NO ACUTE FAULTS DETECTED IN "${escapeHtml(this.activeLabel)}" · ALL CHANNELS NOMINAL
        </div>
      `;
      this.els.explanationBox.innerHTML = `
        <div class="mihari-exp-head">
          <span>SYSTEM ASSESSMENT</span>
          <span class="inst-demo-tag">${escapeHtml(result.mode || 'Demo')}</span>
        </div>
        <p>${escapeHtml(result.explanation)}</p>
      `;
      return;
    }

    this.els.alertFeed.innerHTML = this.faultEvents
      .map(
        (ev) => `
          <button
            type="button"
            class="mihari-feed-item ${ev.rowIdx === this.selectedFaultIdx ? 'is-selected' : ''}"
            data-fault-idx="${ev.rowIdx}"
          >
            <div class="mihari-feed-top">
              <span class="mihari-feed-cause">${escapeHtml(ev.rootCause.toUpperCase())}</span>
              <span class="mihari-feed-sev">${escapeHtml(ev.severity.toUpperCase())} · ${ev.confidence}%</span>
            </div>
            <div class="mihari-feed-sub">
              <span>${escapeHtml(ev.timestamp.replace('T', ' ').replace('Z', ' UTC'))}</span>
              <strong>${escapeHtml(ev.channel.toUpperCase())}: ${escapeHtml(ev.valueText)}</strong>
            </div>
          </button>
        `
      )
      .join('');

    this.selectFault(this.selectedFaultIdx);
  }

  resizeCanvases() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    if (this.els.radarCanvas && this.radarCtx) {
      const box = this.els.radarCanvas.parentElement.getBoundingClientRect();
      const size = Math.max(220, Math.min(Math.round(box.width), Math.round(box.height || box.width), 420));
      this.radarSize = size;
      this.els.radarCanvas.style.width = `${size}px`;
      this.els.radarCanvas.style.height = `${size}px`;
      this.els.radarCanvas.width = Math.round(size * dpr);
      this.els.radarCanvas.height = Math.round(size * dpr);
      this.radarCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    if (this.els.stripCanvas && this.stripCtx) {
      const box = this.els.stripCanvas.parentElement.getBoundingClientRect();
      const w = Math.max(280, Math.round(box.width));
      const h = Math.max(130, Math.round(box.height || 156));
      this.stripW = w;
      this.stripH = h;
      this.els.stripCanvas.width = Math.round(w * dpr);
      this.els.stripCanvas.height = Math.round(h * dpr);
      this.stripCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  startRadarLoop() {
    if (this.rafId) return;
    this.lastTime = performance.now();
    const tick = (now) => {
      if (!this.isOpen) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;
      this.renderRadar(dt);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  renderRadar(dt) {
    if (!this.radarCtx || !this.radarSize) return;
    const ctx = this.radarCtx;
    const size = this.radarSize;
    const cx = size * 0.5;
    const cy = size * 0.5;
    const maxR = size * 0.44;

    const sweepSpeed = this.reducedMotion ? 0.15 : this.phase === 'SCANNING' ? 3.8 : 1.15;
    this.sweepAngle = (this.sweepAngle + dt * sweepSpeed) % (Math.PI * 2);

    ctx.clearRect(0, 0, size, size);

    // Subtle radar disc background
    ctx.fillStyle = 'rgba(18, 16, 15, 0.92)';
    ctx.beginPath();
    ctx.arc(cx, cy, maxR, 0, Math.PI * 2);
    ctx.fill();

    // Concentric range rings
    ctx.strokeStyle = 'rgba(232, 227, 213, 0.13)';
    ctx.lineWidth = 1;
    for (let ring = 1; ring <= 4; ring += 1) {
      ctx.beginPath();
      ctx.arc(cx, cy, (maxR * ring) / 4, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crosshairs
    ctx.strokeStyle = 'rgba(232, 227, 213, 0.1)';
    ctx.beginPath();
    ctx.moveTo(cx - maxR, cy);
    ctx.lineTo(cx + maxR, cy);
    ctx.moveTo(cx, cy - maxR);
    ctx.lineTo(cx, cy + maxR);
    ctx.stroke();

    // Rotating phosphor sweep wedge
    const sweepSpan = 0.72;
    const steps = 16;
    for (let s = 0; s < steps; s += 1) {
      const a0 = this.sweepAngle - (sweepSpan * (s + 1)) / steps;
      const a1 = this.sweepAngle - (sweepSpan * s) / steps;
      const alpha = ((steps - s) / steps) * (this.phase === 'SCANNING' ? 0.24 : 0.14);
      ctx.fillStyle = `rgba(255, 59, 59, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, maxR, a0, a1);
      ctx.closePath();
      ctx.fill();
    }

    // Leading sweep beam
    ctx.strokeStyle = 'rgba(255, 59, 59, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(this.sweepAngle) * maxR, cy + Math.sin(this.sweepAngle) * maxR);
    ctx.stroke();

    // Plot incoming readings as radar blips
    const faultSet = new Set((this.lastResult && this.lastResult.anomalous_indices) || []);
    const vals = this.activeRows.map((r) => r[this.activeChannel]).filter((v) => typeof v === 'number');
    const med = median(vals);
    const maxDev = Math.max(1, ...vals.map((v) => Math.abs(v - med)));

    this.radarHitPoints = [];
    const n = this.activeRows.length;
    for (let i = 0; i < n; i += 1) {
      const angle = (i / Math.max(1, n)) * Math.PI * 2 - Math.PI / 2;
      const val = this.activeRows[i][this.activeChannel];
      const isFault = faultSet.has(i);
      const normDev = typeof val === 'number' ? Math.min(1, Math.abs(val - med) / maxDev) : 0.94;
      const r = maxR * (isFault ? 0.56 + normDev * 0.34 : 0.24 + normDev * 0.52);

      const x = cx + Math.cos(angle) * r;
      const y = cy + Math.sin(angle) * r;

      // Angular proximity to sweep highlights dot
      let diff = this.sweepAngle - angle;
      while (diff < 0) diff += Math.PI * 2;
      while (diff >= Math.PI * 2) diff -= Math.PI * 2;
      const ping = Math.max(0, 1 - diff / 1.4);

      this.radarHitPoints.push({ x, y, rowIdx: i, isFault });

      if (isFault) {
        const isSelected = i === this.selectedFaultIdx;
        ctx.fillStyle = `rgba(255, 59, 59, ${0.7 + ping * 0.3})`;
        ctx.beginPath();
        ctx.arc(x, y, isSelected ? 5.2 : 3.8 + ping * 1.2, 0, Math.PI * 2);
        ctx.fill();

        if (isSelected || ping > 0.3) {
          ctx.strokeStyle = isSelected ? '#FF3B3B' : `rgba(255, 59, 59, ${(ping * 0.7).toFixed(2)})`;
          ctx.lineWidth = isSelected ? 1.5 : 1;
          ctx.beginPath();
          ctx.arc(x, y, isSelected ? 10 : 7 + (1 - ping) * 5, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else {
        ctx.fillStyle = `rgba(232, 227, 213, ${(0.28 + ping * 0.62).toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(x, y, 2.2 + ping * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Center pivot
    ctx.fillStyle = '#FF3B3B';
    ctx.beginPath();
    ctx.arc(cx, cy, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  renderStripChart() {
    if (!this.stripCtx || !this.stripW || !this.stripH || !this.activeRows.length) return;
    const ctx = this.stripCtx;
    const w = this.stripW;
    const h = this.stripH;
    const padL = 46;
    const padR = 16;
    const padT = 16;
    const padB = 26;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;

    ctx.clearRect(0, 0, w, h);

    const ch = this.activeChannel;
    const unit = CHANNEL_UNIT[ch] || '';
    const values = this.activeRows.map((r) => r[ch]);
    const numeric = values.filter((v) => typeof v === 'number');
    const minVal = numeric.length ? Math.min(...numeric) : 0;
    const maxVal = numeric.length ? Math.max(...numeric) : 100;
    const range = Math.max(1, maxVal - minVal);
    const padMin = minVal - range * 0.12;
    const padMax = maxVal + range * 0.12;

    const toX = (i) => padL + (i / Math.max(1, values.length - 1)) * plotW;
    const toY = (v) => padT + (1 - (v - padMin) / Math.max(0.001, padMax - padMin)) * plotH;

    // Horizontal grid & Y labels
    ctx.strokeStyle = 'rgba(232, 227, 213, 0.08)';
    ctx.fillStyle = '#8C867B';
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (let g = 0; g <= 3; g += 1) {
      const y = padT + (plotH * g) / 3;
      const val = padMax - ((padMax - padMin) * g) / 3;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(w - padR, y);
      ctx.stroke();
      ctx.fillText(val.toFixed(0), padL - 8, y);
    }

    const faultSet = new Set((this.lastResult && this.lastResult.anomalous_indices) || []);

    // Vertical fault bands
    faultSet.forEach((idx) => {
      const x = toX(idx);
      const isSelected = idx === this.selectedFaultIdx;
      ctx.fillStyle = isSelected ? 'rgba(255, 59, 59, 0.22)' : 'rgba(255, 59, 59, 0.1)';
      ctx.fillRect(x - 10, padT, 20, plotH);
    });

    // Main strip waveform
    ctx.strokeStyle = '#E8E3D5';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    let started = false;
    values.forEach((val, idx) => {
      if (typeof val !== 'number') {
        started = false;
        return;
      }
      const x = toX(idx);
      const y = toY(val);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();

    // Points & clickable fault nodes
    this.stripHitPoints = [];
    values.forEach((val, idx) => {
      const x = toX(idx);
      const y = typeof val === 'number' ? toY(val) : padT + plotH * 0.5;
      const isFault = faultSet.has(idx);
      if (isFault) {
        const isSelected = idx === this.selectedFaultIdx;
        this.stripHitPoints.push({ x, y, rowIdx: idx });
        ctx.fillStyle = '#FF3B3B';
        ctx.beginPath();
        ctx.arc(x, y, isSelected ? 6.5 : 5, 0, Math.PI * 2);
        ctx.fill();
        if (isSelected) {
          ctx.strokeStyle = '#E8E3D5';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(x, y, 10, 0, Math.PI * 2);
          ctx.stroke();
        }
      } else if (typeof val === 'number') {
        ctx.fillStyle = 'rgba(232, 227, 213, 0.65)';
        ctx.beginPath();
        ctx.arc(x, y, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    // X-axis time ticks
    ctx.fillStyle = '#8C867B';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const tickStep = Math.max(1, Math.floor(values.length / 5));
    for (let i = 0; i < values.length; i += tickStep) {
      const ts = this.activeRows[i].timestamp;
      const shortTs = ts.length >= 16 ? ts.slice(11, 16) : ts.slice(0, 8);
      ctx.fillText(shortTs, toX(i), h - padB + 8);
    }

    this.els.stripCaption.textContent =
      this.faultEvents.length > 0
        ? `${ch.toUpperCase()} (${unit}) · CLICK ANY RED FAULT MARKER TO INSPECT`
        : `${ch.toUpperCase()} (${unit}) · CONTINUOUS STRIP TELEMETRY`;
  }
}
