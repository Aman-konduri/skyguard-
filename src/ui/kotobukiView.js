import { SAMPLES, getSampleById } from '../data/samples.js';
import { parseAndValidateCsv } from '../data/csvParser.js';
import { predict as predictDegradation } from '../models/degradationModel.js';

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function computeChannelHealth(rows, channel, overallScore) {
  const vals = rows.map((r) => r[channel]).filter((v) => typeof v === 'number');
  if (vals.length < 4) return clamp(overallScore, 15, 98);

  const missingRatio = (rows.length - vals.length) / rows.length;
  const n = vals.length;

  // Drift check (end mean vs start mean + linearity)
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += i;
    sumY += vals[i];
  }
  const mx = sumX / n;
  const my = sumY / n;
  let cov = 0;
  let vx = 0;
  let vy = 0;
  for (let i = 0; i < n; i += 1) {
    cov += (i - mx) * (vals[i] - my);
    vx += (i - mx) ** 2;
    vy += (vals[i] - my) ** 2;
  }
  const r2 = vx > 1e-6 && vy > 1e-6 ? (cov * cov) / (vx * vy) : 0;
  const edge = Math.min(4, Math.floor(n / 3));
  const startMean = vals.slice(0, edge).reduce((a, b) => a + b, 0) / edge;
  const endMean = vals.slice(n - edge).reduce((a, b) => a + b, 0) / edge;
  const netShift = Math.abs(endMean - startMean);

  // Flatline run check
  let maxFlat = 1;
  let curFlat = 1;
  for (let i = 1; i < n; i += 1) {
    if (Math.abs(vals[i] - vals[i - 1]) <= (channel === 'humidity' ? 0.05 : 0.01)) {
      curFlat += 1;
      maxFlat = Math.max(maxFlat, curFlat);
    } else {
      curFlat = 1;
    }
  }

  // Spike check
  let spikes = 0;
  const spikeThreshold = channel === 'temperature' ? 10 : channel === 'pressure' ? 18 : 30;
  for (let i = 1; i < n - 1; i += 1) {
    const avg = (vals[i - 1] + vals[i + 1]) / 2;
    if (Math.abs(vals[i] - avg) > spikeThreshold) spikes += 1;
  }

  const pressures = rows.map((r) => r.pressure).filter((v) => typeof v === 'number');
  const isStorm = pressures.length && Math.max(...pressures) - Math.min(...pressures) >= 18;

  let penalty = missingRatio * 60;
  if (!isStorm) {
    const shiftThresh = channel === 'temperature' ? 4.0 : channel === 'pressure' ? 2.5 : 10.0;
    if (r2 > 0.65 && netShift > shiftThresh) {
      penalty += clamp((netShift / shiftThresh) * 24 * r2, 0, 52);
    }
  }
  if (maxFlat >= 5) penalty += clamp(maxFlat * 3.8, 18, 52);
  if (spikes > 0) penalty += clamp(18 + spikes * 10, 18, 38);

  const score = Math.round(clamp(97 - penalty, 16, 98));
  // Keep channel score harmonized when overall score is degraded
  return score;
}

function createGaugeDots(count = 110) {
  return Array.from({ length: count }, (_, i) => ({
    baseAngle: (i / count) * Math.PI * 2 - Math.PI / 2,
    ringOffset: (Math.random() - 0.5) * 9,
    size: 1.8 + Math.random() * 1.9,
    erodeOrder: Math.random(),
    driftProgress: Math.random(),
    driftSpeed: 0.16 + Math.random() * 0.24,
    driftAngle: (Math.random() - 0.5) * 1.1 + Math.PI * 0.5, // gently drifts outward/downward
    wobblePhase: Math.random() * Math.PI * 2
  }));
}

function formatDateShort(date) {
  return date.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }).toUpperCase();
}

export class KotobukiViewController {
  constructor({ onBack }) {
    this.onBack = onBack;
    this.isOpen = false;
    this.phase = 'STANDBY';
    this.activeRows = [];
    this.activeLabel = 'Slow drift';
    this.lastResult = null;
    this.rafId = null;
    this.lastTime = 0;
    this.elapsed = 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.gauges = {
      temperature: { target: 96, current: 96, dots: createGaugeDots(112) },
      pressure: { target: 96, current: 96, dots: createGaugeDots(112) },
      humidity: { target: 96, current: 96, dots: createGaugeDots(112) }
    };

    this.els = {
      root: document.getElementById('view-kotobuki'),
      backBtn: document.getElementById('kotobuki-back-btn'),
      stateText: document.getElementById('kotobuki-state-text'),
      sampleBtns: document.getElementById('kotobuki-samples'),
      csvBtn: document.getElementById('kotobuki-csv-btn'),
      fileInput: document.getElementById('kotobuki-file-input'),
      feedback: document.getElementById('kotobuki-feedback'),
      canvases: {
        temperature: document.getElementById('kotobuki-gauge-temp'),
        pressure: document.getElementById('kotobuki-gauge-press'),
        humidity: document.getElementById('kotobuki-gauge-hum')
      },
      scores: {
        temperature: document.getElementById('kotobuki-score-temp'),
        pressure: document.getElementById('kotobuki-score-press'),
        humidity: document.getElementById('kotobuki-score-hum')
      },
      statuses: {
        temperature: document.getElementById('kotobuki-status-temp'),
        pressure: document.getElementById('kotobuki-status-press'),
        humidity: document.getElementById('kotobuki-status-hum')
      },
      overallHealth: document.getElementById('kotobuki-overall-health'),
      daysVal: document.getElementById('kotobuki-days-val'),
      todayDate: document.getElementById('kotobuki-today-date'),
      nextDate: document.getElementById('kotobuki-next-date'),
      timelineFill: document.getElementById('kotobuki-timeline-fill'),
      timelineMarker: document.getElementById('kotobuki-timeline-marker'),
      timelineNote: document.getElementById('kotobuki-timeline-note')
    };

    this.ctxs = {};
    for (const ch of ['temperature', 'pressure', 'humidity']) {
      this.ctxs[ch] = this.els.canvases[ch] ? this.els.canvases[ch].getContext('2d') : null;
    }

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

    this.onKeyDown = (event) => {
      if (!this.isOpen) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (this.onBack) this.onBack();
      }
    };

    this.onResize = () => {
      if (this.isOpen) this.resizeCanvases();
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
      this.loadSample('drift');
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
    this.runScan();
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
      this.runScan();
    } catch {
      this.showFeedback('error', 'Unable to read CSV file.');
    }
  }

  async runScan() {
    if (!this.activeRows.length) return;
    this.phase = 'SCANNING';
    this.els.stateText.textContent = 'SCANNING';
    this.els.timelineNote.textContent = `Evaluating calibration drift & probe wear for "${this.activeLabel}"...`;

    const [result] = await Promise.all([
      predictDegradation(this.activeRows),
      new Promise((r) => setTimeout(r, this.reducedMotion ? 60 : 520))
    ]);

    this.lastResult = result;
    this.phase = result.health_score < 60 ? 'DEGRADED' : 'NOMINAL';
    this.els.stateText.textContent = this.phase;

    const scores = {
      temperature: computeChannelHealth(this.activeRows, 'temperature', result.health_score),
      pressure: computeChannelHealth(this.activeRows, 'pressure', result.health_score),
      humidity: computeChannelHealth(this.activeRows, 'humidity', result.health_score)
    };

    for (const ch of ['temperature', 'pressure', 'humidity']) {
      const sc = scores[ch];
      this.gauges[ch].target = sc;
      this.els.scores[ch].textContent = `${sc}%`;
      const tier = sc >= 80 ? 'NOMINAL' : sc >= 58 ? 'WATCH' : 'ERODING';
      this.els.statuses[ch].textContent = tier;
      this.els.statuses[ch].className = `kotobuki-gauge-status is-${tier.toLowerCase()}`;
    }

    // Update maintenance timeline from Today → Next Maintenance Date
    const today = new Date();
    const days = result.days_to_maintenance;
    const nextMaint = new Date(today.getTime() + days * 86400 * 1000);
    const horizonMax = 185;
    const pct = clamp((days / horizonMax) * 100, 5, 96);

    this.els.overallHealth.textContent = `${result.health_score} / 100`;
    this.els.daysVal.textContent = `IN ${days} DAYS`;
    this.els.todayDate.textContent = `TODAY · ${formatDateShort(today)}`;
    this.els.nextDate.textContent = `SERVICE · ${formatDateShort(nextMaint)}`;
    this.els.timelineFill.style.width = `${pct.toFixed(1)}%`;
    this.els.timelineMarker.style.left = `${pct.toFixed(1)}%`;
    this.els.timelineNote.textContent = `${result.explanation} [${result.mode}]`;
  }

  resizeCanvases() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const ch of ['temperature', 'pressure', 'humidity']) {
      const canvas = this.els.canvases[ch];
      const ctx = this.ctxs[ch];
      if (!canvas || !ctx) continue;
      const box = canvas.parentElement.getBoundingClientRect();
      const size = Math.max(168, Math.min(Math.round(box.width), 220));
      this.gauges[ch].size = size;
      canvas.style.width = `${size}px`;
      canvas.style.height = `${size}px`;
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
  }

  startLoop() {
    if (this.rafId) return;
    this.lastTime = performance.now();
    const tick = (now) => {
      if (!this.isOpen) return;
      this.rafId = requestAnimationFrame(tick);
      const dt = Math.min((now - this.lastTime) / 1000, 0.05);
      this.lastTime = now;
      this.elapsed += dt * (this.reducedMotion ? 0.1 : 1);
      this.renderAllGauges(dt);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  renderAllGauges(dt) {
    for (const ch of ['temperature', 'pressure', 'humidity']) {
      const g = this.gauges[ch];
      const ctx = this.ctxs[ch];
      if (!ctx || !g.size) continue;

      g.current += (g.target - g.current) * Math.min(1, dt * 4.5);
      const healthNorm = clamp(g.current / 100, 0.1, 1.0);
      const erosionRatio = 1 - healthNorm; // 0 when 100%, 0.55 when 45%

      const size = g.size;
      const cx = size * 0.5;
      const cy = size * 0.5;
      const ringR = size * 0.36;

      ctx.clearRect(0, 0, size, size);

      // Base thin circular guide track
      ctx.strokeStyle = 'rgba(232, 227, 213, 0.11)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, ringR, 0, Math.PI * 2);
      ctx.stroke();

      // Scanning shimmer rotation
      const scanSpin = this.phase === 'SCANNING' ? this.elapsed * 2.4 : this.elapsed * 0.18;

      for (let i = 0; i < g.dots.length; i += 1) {
        const dot = g.dots[i];
        const isEroding = dot.erodeOrder < erosionRatio * 1.12;
        const angle = dot.baseAngle + scanSpin * (isEroding ? 0.25 : 0.4);

        let x;
        let y;
        let alpha;

        if (isEroding && !this.reducedMotion) {
          // Dots physically erode off the gauge ring and drift outward/downward as health drops
          dot.driftProgress = (dot.driftProgress + dt * dot.driftSpeed * (0.65 + erosionRatio * 1.5)) % 1;
          const p = dot.driftProgress;
          const baseX = cx + Math.cos(angle) * (ringR + dot.ringOffset);
          const baseY = cy + Math.sin(angle) * (ringR + dot.ringOffset);
          const driftDist = p * (22 + erosionRatio * 34);
          x = baseX + Math.cos(dot.driftAngle) * driftDist * 0.65 + Math.sin(this.elapsed * 2 + dot.wobblePhase) * 3;
          y = baseY + Math.sin(dot.driftAngle) * driftDist;
          alpha = (1 - p) * 0.72;
          ctx.fillStyle = `rgba(255, 118, 42, ${alpha.toFixed(3)})`;
        } else if (isEroding) {
          // Reduced motion: static sparse faded dots
          const r = ringR + dot.ringOffset + 12;
          x = cx + Math.cos(angle) * r;
          y = cy + Math.sin(angle) * r;
          ctx.fillStyle = 'rgba(255, 118, 42, 0.28)';
        } else {
          // Intact healthy amber/bone dot on the gauge ring
          const breathe = Math.sin(this.elapsed * 1.4 + dot.wobblePhase) * 1.6;
          const r = ringR + dot.ringOffset + breathe;
          x = cx + Math.cos(angle) * r;
          y = cy + Math.sin(angle) * r;
          const isAmber = i % 3 !== 0;
          ctx.fillStyle = isAmber ? 'rgba(255, 176, 32, 0.92)' : 'rgba(232, 227, 213, 0.78)';
        }

        ctx.beginPath();
        ctx.arc(x, y, dot.size * 0.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}
