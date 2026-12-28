import { SAMPLES, getSampleById } from '../data/samples.js';
import { parseAndValidateCsv } from '../data/csvParser.js';
import { predict as predictImputation } from '../models/imputationModel.js';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const CHANNEL_UNIT = { temperature: '°C', pressure: 'hPa', humidity: '%' };

export class KintsugiViewController {
  constructor({ onBack }) {
    this.onBack = onBack;
    this.isOpen = false;
    this.phase = 'STANDBY';
    this.activeRows = [];
    this.activeLabel = '55°C spike';
    this.activeChannel = 'temperature';
    this.lastResult = null;
    this.splitRatio = 0.5; // 0.1..0.9 draggable divider position
    this.dragging = false;

    this.goldDots = [];
    this.rafId = null;
    this.lastTime = 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.els = {
      root: document.getElementById('view-kintsugi'),
      backBtn: document.getElementById('kintsugi-back-btn'),
      stateText: document.getElementById('kintsugi-state-text'),
      sampleBtns: document.getElementById('kintsugi-samples'),
      csvBtn: document.getElementById('kintsugi-csv-btn'),
      fileInput: document.getElementById('kintsugi-file-input'),
      feedback: document.getElementById('kintsugi-feedback'),
      channelTabs: document.getElementById('kintsugi-channel-tabs'),
      stage: document.getElementById('kintsugi-split-stage'),
      canvas: document.getElementById('kintsugi-canvas'),
      divider: document.getElementById('kintsugi-divider'),
      mobileSlider: document.getElementById('kintsugi-mobile-slider'),
      repairedCount: document.getElementById('kintsugi-repaired-count'),
      peakDelta: document.getElementById('kintsugi-peak-delta'),
      explanation: document.getElementById('kintsugi-explanation'),
      seamList: document.getElementById('kintsugi-seam-list')
    };

    this.ctx = this.els.canvas ? this.els.canvas.getContext('2d') : null;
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
      this.loadSample(btn.dataset.sample);
    });

    this.els.csvBtn.addEventListener('click', () => this.els.fileInput.click());
    this.els.fileInput.addEventListener('change', (event) => {
      const file = event.target.files && event.target.files[0];
      if (file) this.handleCsvFile(file);
      event.target.value = '';
    });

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

    // Draggable split divider (pointer + keyboard + mobile range slider)
    const updateSplitFromClientX = (clientX) => {
      const rect = this.els.stage.getBoundingClientRect();
      if (!rect.width) return;
      const ratio = Math.max(0.08, Math.min(0.92, (clientX - rect.left) / rect.width));
      this.setSplitRatio(ratio);
    };

    this.els.divider.addEventListener('pointerdown', (event) => {
      this.dragging = true;
      this.els.divider.setPointerCapture(event.pointerId);
      updateSplitFromClientX(event.clientX);
    });

    this.els.divider.addEventListener('pointermove', (event) => {
      if (!this.dragging) return;
      updateSplitFromClientX(event.clientX);
    });

    const endDrag = () => {
      this.dragging = false;
    };
    this.els.divider.addEventListener('pointerup', endDrag);
    this.els.divider.addEventListener('pointercancel', endDrag);

    this.els.divider.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        this.setSplitRatio(Math.max(0.08, this.splitRatio - 0.05));
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        this.setSplitRatio(Math.min(0.92, this.splitRatio + 0.05));
      }
    });

    if (this.els.mobileSlider) {
      this.els.mobileSlider.addEventListener('input', (event) => {
        this.setSplitRatio(Number(event.target.value) / 100);
      });
    }

    this.onKeyDown = (event) => {
      if (!this.isOpen) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (this.onBack) this.onBack();
      }
    };

    this.onResize = () => {
      if (!this.isOpen) return;
      this.resizeCanvas();
      this.spawnGoldRepairDots();
    };

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('resize', this.onResize, { passive: true });
    window.addEventListener('orientationchange', this.onResize, { passive: true });
  }

  setSplitRatio(ratio) {
    this.splitRatio = ratio;
    const pct = Math.round(ratio * 100);
    this.els.divider.style.left = `${(ratio * 100).toFixed(2)}%`;
    this.els.divider.setAttribute('aria-valuenow', String(pct));
    if (this.els.mobileSlider) {
      this.els.mobileSlider.value = String(pct);
    }
  }

  open() {
    this.isOpen = true;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.resizeCanvas();
    this.setSplitRatio(this.splitRatio);
    if (!this.activeRows.length) {
      this.loadSample('spike');
    }
    this.startLoop();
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
    this.renderSeamLedger();
    this.spawnGoldRepairDots();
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

  loadSample(sampleId) {
    const sample = getSampleById(sampleId);
    this.activeLabel = sample.label;
    this.activeRows = sample.rows.map((r) => ({ ...r }));
    this.showFeedback(null, '');
    this.els.sampleBtns.querySelectorAll('[data-sample]').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.sample === sample.id);
    });
    this.runRepair();
  }

  async handleCsvFile(file) {
    try {
      const text = await file.text();
      const parsed = parseAndValidateCsv(text);
      if (!parsed.ok) {
        this.showFeedback('error', parsed.error);
        return;
      }
      this.activeLabel = file.name;
      this.activeRows = parsed.rows;
      this.els.sampleBtns.querySelectorAll('[data-sample]').forEach((b) => b.classList.remove('is-active'));
      this.showFeedback('success', `Validated ${file.name} (${parsed.rows.length} rows).`);
      this.runRepair();
    } catch {
      this.showFeedback('error', 'Unable to read CSV file.');
    }
  }

  async runRepair() {
    if (!this.activeRows.length) return;
    this.phase = 'SCANNING';
    this.els.stateText.textContent = 'REPAIRING';
    this.els.explanation.textContent = `Locating gaps, spikes, and calibration breaks in "${this.activeLabel}"...`;

    const [result] = await Promise.all([
      predictImputation(this.activeRows),
      new Promise((r) => setTimeout(r, this.reducedMotion ? 60 : 520))
    ]);

    this.lastResult = result;
    this.phase = 'RESTORED';
    this.els.stateText.textContent = result.imputed_count > 0 ? 'RESTORED' : 'INTACT';

    if (result.primary_channel) {
      this.activeChannel = result.primary_channel;
      this.els.channelTabs.querySelectorAll('[data-channel]').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.channel === this.activeChannel);
      });
    }

    const unit = CHANNEL_UNIT[this.activeChannel] || '';
    this.els.repairedCount.textContent = `${result.imputed_count} JOINTS`;
    this.els.peakDelta.textContent = `${result.max_correction} ${unit}`;
    this.els.explanation.textContent = `${result.explanation} [${result.mode}]`;

    this.renderSeamLedger();
    this.spawnGoldRepairDots();
  }

  renderSeamLedger() {
    if (!this.lastResult) return;
    const ch = this.activeChannel;
    const unit = CHANNEL_UNIT[ch] || '';
    const indices = (this.lastResult.imputed_indices && this.lastResult.imputed_indices[ch]) || [];
    if (!indices.length) {
      this.els.seamList.innerHTML = `<span class="kintsugi-seam-empty">No broken seams on ${ch} — original signal is continuous.</span>`;
      return;
    }

    this.els.seamList.innerHTML = indices
      .slice(0, 6)
      .map((idx) => {
        const ts = this.lastResult.original.timestamps[idx].slice(11, 16);
        const orig = this.lastResult.original[ch][idx];
        const corr = this.lastResult.corrected[ch][idx];
        const origLabel = orig === null || orig === undefined ? 'GAP' : `${orig}${unit}`;
        return `
          <div class="kintsugi-seam-chip">
            <span class="kintsugi-seam-ts">${escapeHtml(ts)}</span>
            <span class="kintsugi-seam-old">${escapeHtml(origLabel)}</span>
            <span class="kintsugi-seam-arrow">→</span>
            <strong class="kintsugi-seam-new">${escapeHtml(corr)}${unit}</strong>
          </div>
        `;
      })
      .join('');
  }

  getChartGeometry() {
    const w = this.canvasW || 600;
    const h = this.canvasH || 360;
    const padL = 50;
    const padR = 20;
    const padT = 44;
    const padB = 34;
    const plotW = Math.max(120, w - padL - padR);
    const plotH = Math.max(100, h - padT - padB);

    const ch = this.activeChannel;
    const orig = this.lastResult ? this.lastResult.original[ch] : this.activeRows.map((r) => r[ch]);
    const corr = this.lastResult ? this.lastResult.corrected[ch] : orig;
    const allNums = [...orig, ...corr].filter((v) => typeof v === 'number');
    const minVal = allNums.length ? Math.min(...allNums) : 0;
    const maxVal = allNums.length ? Math.max(...allNums) : 100;
    const span = Math.max(1, maxVal - minVal);
    const lo = minVal - span * 0.14;
    const hi = maxVal + span * 0.14;

    const n = Math.max(2, orig.length);
    const toX = (i) => padL + (i / (n - 1)) * plotW;
    const toY = (v) => padT + (1 - (v - lo) / Math.max(0.001, hi - lo)) * plotH;

    return { w, h, padL, padR, padT, padB, plotW, plotH, orig, corr, lo, hi, toX, toY };
  }

  spawnGoldRepairDots() {
    this.goldDots = [];
    if (!this.lastResult || !this.canvasW) return;
    const geom = this.getChartGeometry();
    const ch = this.activeChannel;
    const indices = (this.lastResult.imputed_indices && this.lastResult.imputed_indices[ch]) || [];

    // Spawn flying gold droplets converging into every repaired point!
    indices.forEach((rowIdx, order) => {
      const targetVal = geom.corr[rowIdx];
      if (typeof targetVal !== 'number') return;
      const tx = geom.toX(rowIdx);
      const ty = geom.toY(targetVal);

      const perJoint = 6;
      for (let k = 0; k < perJoint; k += 1) {
        const angle = (k / perJoint) * Math.PI * 2 + Math.random() * 0.9;
        const dist = 75 + Math.random() * 140;
        this.goldDots.push({
          sx: tx + Math.cos(angle) * dist,
          sy: ty + Math.sin(angle) * dist - 28,
          tx,
          ty,
          progress: this.reducedMotion ? 1 : 0,
          delay: Math.min(0.65, order * 0.045 + k * 0.03),
          duration: 0.72 + Math.random() * 0.45,
          size: 2.2 + Math.random() * 2.4,
          pulsePhase: Math.random() * Math.PI * 2
        });
      }
    });
  }

  resizeCanvas() {
    if (!this.els.canvas || !this.ctx) return;
    const rect = this.els.stage.getBoundingClientRect();
    const w = Math.max(280, Math.round(rect.width));
    const h = Math.max(260, Math.round(rect.height || 360));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvasW = w;
    this.canvasH = h;
    this.els.canvas.width = Math.round(w * dpr);
    this.els.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  startLoop() {
    if (this.rafId) return;
    this.lastTime = performance.now();
    const tick = (now) => {
      if (!this.isOpen) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;
      this.renderSplitChart(dt, now * 0.001);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  renderSplitChart(dt, tSec) {
    if (!this.ctx || !this.canvasW || !this.activeRows.length) return;
    const ctx = this.ctx;
    const g = this.getChartGeometry();
    const splitX = g.w * this.splitRatio;
    const ch = this.activeChannel;
    const imputedSet = new Set((this.lastResult && this.lastResult.imputed_indices && this.lastResult.imputed_indices[ch]) || []);

    ctx.clearRect(0, 0, g.w, g.h);

    // Subtle distinct tint on left (broken) vs right (golden repaired)
    ctx.fillStyle = 'rgba(20, 17, 16, 0.55)';
    ctx.fillRect(0, 0, splitX, g.h);
    ctx.fillStyle = 'rgba(217, 164, 65, 0.045)';
    ctx.fillRect(splitX, 0, g.w - splitX, g.h);

    // Shared Y grid & labels
    ctx.strokeStyle = 'rgba(232, 227, 213, 0.08)';
    ctx.fillStyle = '#8C867B';
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (let i = 0; i <= 4; i += 1) {
      const y = g.padT + (g.plotH * i) / 4;
      const val = g.hi - ((g.hi - g.lo) * i) / 4;
      ctx.beginPath();
      ctx.moveTo(g.padL, y);
      ctx.lineTo(g.w - g.padR, y);
      ctx.stroke();
      ctx.fillText(val.toFixed(0), g.padL - 8, y);
    }

    // X-axis time labels
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const step = Math.max(1, Math.floor(g.orig.length / 5));
    for (let i = 0; i < g.orig.length; i += step) {
      const ts = this.activeRows[i].timestamp;
      ctx.fillText(ts.length >= 16 ? ts.slice(11, 16) : ts.slice(0, 8), g.toX(i), g.h - g.padB + 10);
    }

    // === LEFT CLIP: BROKEN DATA (gaps + spikes) ===
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, splitX, g.h);
    ctx.clip();

    // Vertical markers for broken/missing indices
    imputedSet.forEach((idx) => {
      const x = g.toX(idx);
      ctx.fillStyle = 'rgba(255, 77, 31, 0.12)';
      ctx.fillRect(x - 7, g.padT, 14, g.plotH);
    });

    // Broken raw line
    ctx.strokeStyle = '#E8E3D5';
    ctx.lineWidth = 2;
    ctx.beginPath();
    let started = false;
    g.orig.forEach((val, idx) => {
      if (typeof val !== 'number') {
        started = false;
        return;
      }
      const x = g.toX(idx);
      const y = g.toY(val);
      if (!started) {
        ctx.moveTo(x, y);
        started = true;
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();

    // Highlight broken/spiked/missing points on left
    g.orig.forEach((val, idx) => {
      if (!imputedSet.has(idx)) return;
      const x = g.toX(idx);
      if (typeof val === 'number') {
        const y = g.toY(val);
        ctx.fillStyle = '#FF5C3A';
        ctx.beginPath();
        ctx.arc(x, y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Explicit gap marker
        ctx.strokeStyle = '#FF5C3A';
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x, g.padT);
        ctx.lineTo(x, g.padT + g.plotH);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    });

    ctx.restore();

    // === RIGHT CLIP: REPAIRED DATA WITH GOLDEN KINTSUGI SEAMS ===
    ctx.save();
    ctx.beginPath();
    ctx.rect(splitX, 0, g.w - splitX, g.h);
    ctx.clip();

    // Ghost outline of original broken data for instant comparison
    ctx.strokeStyle = 'rgba(232, 227, 213, 0.16)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    let ghostStarted = false;
    g.orig.forEach((val, idx) => {
      if (typeof val !== 'number') {
        ghostStarted = false;
        return;
      }
      const x = g.toX(idx);
      const y = g.toY(val);
      if (!ghostStarted) {
        ctx.moveTo(x, y);
        ghostStarted = true;
      } else {
        ctx.lineTo(x, y);
      }
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Repaired continuous line — base off-white, golden #D9A441 wherever repaired!
    for (let i = 1; i < g.corr.length; i += 1) {
      const v0 = g.corr[i - 1];
      const v1 = g.corr[i];
      if (typeof v0 !== 'number' || typeof v1 !== 'number') continue;
      const isGoldenSeam = imputedSet.has(i) || imputedSet.has(i - 1);
      ctx.strokeStyle = isGoldenSeam ? '#D9A441' : '#E8E3D5';
      ctx.lineWidth = isGoldenSeam ? 2.8 : 2;
      ctx.beginPath();
      ctx.moveTo(g.toX(i - 1), g.toY(v0));
      ctx.lineTo(g.toX(i), g.toY(v1));
      ctx.stroke();
    }

    // Gleaming settled gold joints
    imputedSet.forEach((idx) => {
      const val = g.corr[idx];
      if (typeof val !== 'number') return;
      const x = g.toX(idx);
      const y = g.toY(val);
      ctx.fillStyle = 'rgba(217, 164, 65, 0.28)';
      ctx.beginPath();
      ctx.arc(x, y, 8 + Math.sin(tSec * 3 + idx) * 1.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#F3D37A';
      ctx.beginPath();
      ctx.arc(x, y, 3.6, 0, Math.PI * 2);
      ctx.fill();
    });

    // Flying gold dots converging into each repaired gap/spike!
    for (let i = 0; i < this.goldDots.length; i += 1) {
      const d = this.goldDots[i];
      if (d.delay > 0) {
        d.delay = Math.max(0, d.delay - dt);
        continue;
      }
      if (d.progress < 1) {
        d.progress = Math.min(1, d.progress + dt / d.duration);
      }
      const p = d.progress;
      const eased = 1 - Math.pow(1 - p, 3);
      const arc = Math.sin(p * Math.PI) * 24;
      const x = d.sx + (d.tx - d.sx) * eased;
      const y = d.sy + (d.ty - d.sy) * eased - arc;
      const alpha = p < 1 ? 0.95 : 0.45 + Math.sin(tSec * 2.5 + d.pulsePhase) * 0.25;

      ctx.fillStyle = `rgba(217, 164, 65, ${alpha.toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x, y, d.size * (1 - eased * 0.35), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }
}
