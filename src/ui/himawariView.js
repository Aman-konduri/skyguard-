import { predict } from '../models/cycloneImageModel.js';
import { HimawariAudio } from './himawariSound.js';

const FRAGMENT_COUNT = 360;

function createRingDots(count) {
  const dots = [];
  for (let i = 0; i < count; i += 1) {
    const angle = (i / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
    // Organic Gaussian-like radial band outside the central reticle
    const band = (Math.random() + Math.random()) * 0.5; // 0..1 clustered in middle
    const baseRadiusNorm = 0.42 + band * 0.58; // relative to max ring radius
    const rPick = Math.random();
    const colorType = rPick < 0.18 ? 'accent' : rPick < 0.5 ? 'muted' : 'bone';
    const size = colorType === 'accent' ? 2.1 + Math.random() * 2.5 : 1.4 + Math.random() * 3.1;
    const speed = (0.045 + Math.random() * 0.085) * (Math.random() < 0.12 ? -1 : 1);
    const wobbleAmp = 0.014 + Math.random() * 0.03;
    const wobblePhase = Math.random() * Math.PI * 2;
    const alpha = colorType === 'muted' ? 0.35 + Math.random() * 0.32 : 0.68 + Math.random() * 0.32;

    dots.push({
      angle,
      baseRadiusNorm,
      currentRadiusNorm: baseRadiusNorm,
      size,
      speed,
      wobbleAmp,
      wobblePhase,
      colorType,
      alpha
    });
  }
  return dots;
}

export class HimawariViewController {
  constructor({ onBack }) {
    this.onBack = onBack;
    this.audio = new HimawariAudio();

    this.isOpen = false;
    this.mode = 'ABYSS'; // 'ABYSS' | 'SURFACE'
    this.phase = 'STANDBY'; // 'STANDBY' | 'SCANNING' | 'VERDICT'
    this.currentFile = null;
    this.currentFrameName = '—';
    this.currentPreviewUrl = null;
    this.lastResult = null;
    this.signalValue = 70;

    this.dots = createRingDots(FRAGMENT_COUNT);
    this.rafId = null;
    this.lastTime = 0;
    this.elapsed = 0;
    this.scanPull = 0; // 0 in standby, 1 while scanning (swirls faster & pulls inward)
    this.verdictPulse = 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    this.els = {
      root: document.getElementById('view-himawari'),
      canvas: document.getElementById('himawari-canvas'),
      stateText: document.getElementById('himawari-state-text'),
      modeBanner: document.getElementById('himawari-mode-banner'),
      backBtn: document.getElementById('himawari-back-btn'),
      modeBtn: document.getElementById('himawari-mode-btn'),
      soundBtn: document.getElementById('himawari-sound-btn'),
      reticle: document.getElementById('himawari-reticle'),
      reticlePreview: document.getElementById('himawari-reticle-preview'),
      reticleCopy: document.getElementById('himawari-reticle-copy'),
      reticleTitle: document.getElementById('himawari-reticle-title'),
      reticleSub: document.getElementById('himawari-reticle-sub'),
      reticleBadge: document.getElementById('himawari-demo-pill'),
      fileInput: document.getElementById('himawari-file-input'),
      phaseVal: document.getElementById('himawari-phase'),
      fragmentsVal: document.getElementById('himawari-fragments'),
      frameVal: document.getElementById('himawari-frame'),
      modeVal: document.getElementById('himawari-mode-val'),
      signalFill: document.getElementById('himawari-signal-fill'),
      signalPct: document.getElementById('himawari-signal-pct'),
      verdictVal: document.getElementById('himawari-verdict'),
      mobileActions: document.getElementById('himawari-mobile-actions')
    };

    this.ctx = this.els.canvas ? this.els.canvas.getContext('2d') : null;
    this.bindEvents();
    this.syncTelemetryUI();
  }

  bindEvents() {
    if (!this.els.root) return;

    this.els.backBtn.addEventListener('click', () => {
      this.audio.playClick(420);
      if (this.onBack) this.onBack();
    });

    this.els.modeBtn.addEventListener('click', () => this.toggleMode());
    this.els.soundBtn.addEventListener('click', () => this.toggleSound());

    this.els.reticle.addEventListener('click', () => {
      if (this.phase === 'SCANNING') return;
      this.audio.playClick(540);
      this.els.fileInput.click();
    });

    this.els.reticle.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        if (this.phase !== 'SCANNING') {
          this.els.fileInput.click();
        }
      }
    });

    this.els.fileInput.addEventListener('change', (event) => {
      const file = event.target.files && event.target.files[0];
      if (file) this.ingestImageFile(file, file.name);
      event.target.value = '';
    });

    // Full-screen drag & drop while HIMAWARI is open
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
      if (file) {
        this.ingestImageFile(file, file.name);
      }
    });

    // Mobile action buttons replacing keyboard shortcuts
    if (this.els.mobileActions) {
      this.els.mobileActions.addEventListener('click', (event) => {
        const btn = event.target.closest('[data-himawari-action]');
        if (!btn) return;
        const action = btn.dataset.himawariAction;
        if (action === 'replay') this.replayVerdict();
        else if (action === 'rescan') this.scanAgain();
        else if (action === 'mode') this.toggleMode();
        else if (action === 'sound') this.toggleSound();
      });
    }

    // Clipboard paste & keyboard shortcuts while HIMAWARI is open
    this.onPaste = (event) => {
      if (!this.isOpen) return;
      const items = event.clipboardData && event.clipboardData.items;
      if (!items) return;
      for (const item of items) {
        if (item.type && item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            event.preventDefault();
            this.ingestImageFile(blob, `PASTED_${Date.now().toString().slice(-4)}.PNG`);
            break;
          }
        }
      }
    };

    this.onKeyDown = (event) => {
      if (!this.isOpen) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();

      if (key === 'escape') {
        event.preventDefault();
        if (this.onBack) this.onBack();
      } else if (key === 'r') {
        event.preventDefault();
        this.replayVerdict();
      } else if (key === 'f') {
        event.preventDefault();
        this.scanAgain();
      } else if (key === 't') {
        event.preventDefault();
        this.toggleMode();
      } else if (key === 's') {
        event.preventDefault();
        this.toggleSound();
      }
    };

    this.onResize = () => {
      if (this.isOpen) this.resizeCanvas();
    };

    window.addEventListener('paste', this.onPaste);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('resize', this.onResize, { passive: true });
    window.addEventListener('orientationchange', this.onResize, { passive: true });
  }

  open() {
    this.isOpen = true;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.resizeCanvas();
    this.syncTelemetryUI();
    this.startLoop();
  }

  close() {
    this.isOpen = false;
    this.stopLoop();
  }

  toggleMode() {
    this.mode = this.mode === 'ABYSS' ? 'SURFACE' : 'ABYSS';
    this.audio.playClick(this.mode === 'ABYSS' ? 460 : 620);
    this.els.root.classList.toggle('is-surface-mode', this.mode === 'SURFACE');
    this.els.modeBtn.classList.toggle('is-active', this.mode === 'ABYSS');
    this.syncTelemetryUI();
  }

  toggleSound() {
    const enabled = this.audio.toggle();
    this.els.soundBtn.classList.toggle('is-muted', !enabled);
    this.els.soundBtn.setAttribute('aria-pressed', String(enabled));
    this.els.soundBtn.setAttribute('aria-label', enabled ? 'Mute sound' : 'Enable sound');
  }

  async ingestImageFile(file, labelName) {
    if (!file || (file.type && !file.type.startsWith('image/'))) {
      this.els.reticleTitle.textContent = 'INVALID FILE';
      this.els.reticleSub.textContent = 'DROP PNG · JPG · WEBP';
      return;
    }

    if (this.currentPreviewUrl) {
      URL.revokeObjectURL(this.currentPreviewUrl);
    }
    this.currentFile = file;
    this.currentFrameName = (labelName || 'FRAME.PNG').toUpperCase().slice(0, 22);
    this.currentPreviewUrl = URL.createObjectURL(file);

    if (this.els.reticlePreview) {
      this.els.reticlePreview.style.backgroundImage = `url("${this.currentPreviewUrl}")`;
      this.els.reticlePreview.classList.add('has-image');
    }

    await this.runScan(file);
  }

  async runScan(file) {
    if (!file || this.phase === 'SCANNING') return;

    this.phase = 'SCANNING';
    this.lastResult = null;
    this.els.root.classList.add('is-scanning');
    this.els.root.classList.remove('is-verdict-alert', 'is-verdict-clear');
    this.els.reticleTitle.textContent = 'SCANNING FRAME';
    this.els.reticleSub.textContent = 'ANALYZING CLOUD SPIRAL';
    this.els.reticleBadge.hidden = true;
    this.audio.playScanStart();
    this.syncTelemetryUI();

    try {
      const result = await predict(file);
      this.lastResult = result;
      this.phase = 'VERDICT';
      this.signalValue = result.signal || 88;
      this.verdictPulse = 1.0;

      this.els.root.classList.remove('is-scanning');
      this.els.root.classList.toggle('is-verdict-alert', Boolean(result.genuine_event));
      this.els.root.classList.toggle('is-verdict-clear', !result.genuine_event);

      this.els.reticleTitle.textContent = result.verdict;
      this.els.reticleSub.textContent = `CLOUD DENSITY ${result.cloud_density_pct}% · CLICK TO RESCAN`;
      this.els.reticleBadge.textContent = result.mode || 'Demo';
      this.els.reticleBadge.hidden = false;

      this.audio.playVerdict(Boolean(result.genuine_event));
      this.syncTelemetryUI();
    } catch {
      this.phase = 'STANDBY';
      this.els.root.classList.remove('is-scanning');
      this.els.reticleTitle.textContent = 'DECODE ERROR';
      this.els.reticleSub.textContent = 'DROP ANOTHER IMAGE';
      this.syncTelemetryUI();
    }
  }

  replayVerdict() {
    if (!this.lastResult || this.phase === 'SCANNING') {
      this.audio.playClick(340);
      return;
    }
    this.verdictPulse = 1.0;
    this.audio.playVerdict(Boolean(this.lastResult.genuine_event));
    this.els.reticleCopy.classList.remove('is-replaying');
    void this.els.reticleCopy.offsetWidth;
    this.els.reticleCopy.classList.add('is-replaying');
  }

  scanAgain() {
    if (this.phase === 'SCANNING') return;
    if (this.currentFile) {
      this.runScan(this.currentFile);
    } else {
      this.audio.playClick(540);
      this.els.fileInput.click();
    }
  }

  syncTelemetryUI() {
    const stateLabel = this.phase === 'VERDICT' && this.lastResult ? this.lastResult.verdict.split(' · ')[0] : this.phase;
    this.els.stateText.textContent = stateLabel;
    this.els.modeBanner.textContent = `${this.mode} MODE ENGAGED`;
    this.els.phaseVal.textContent = this.phase;
    this.els.fragmentsVal.textContent = String(FRAGMENT_COUNT).padStart(4, '0');
    this.els.frameVal.textContent = this.currentFrameName;
    this.els.modeVal.textContent = this.mode;
    this.els.signalFill.style.width = `${this.signalValue}%`;
    this.els.signalPct.textContent = `${this.signalValue}%`;
    this.els.verdictVal.textContent = this.lastResult
      ? `${this.lastResult.verdict} (${this.lastResult.mode})`
      : '—';
    this.els.verdictVal.classList.toggle('is-alert', Boolean(this.lastResult && this.lastResult.genuine_event));
  }

  resizeCanvas() {
    if (!this.els.canvas || !this.ctx) return;
    const rect = this.els.root.getBoundingClientRect();
    const width = Math.max(300, Math.round(rect.width || window.innerWidth));
    const height = Math.max(300, Math.round(rect.height || window.innerHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvasW = width;
    this.canvasH = height;
    this.els.canvas.width = Math.round(width * dpr);
    this.els.canvas.height = Math.round(height * dpr);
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
      this.renderFrame(dt);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stopLoop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  renderFrame(dt) {
    if (!this.ctx || !this.canvasW || !this.canvasH) return;
    const ctx = this.ctx;
    const motion = this.reducedMotion ? 0.1 : 1.0;
    this.elapsed += dt * motion;

    // Smooth inward swirl pull while scanning
    const targetPull = this.phase === 'SCANNING' ? 1.0 : 0.0;
    this.scanPull += (targetPull - this.scanPull) * Math.min(1, dt * 4.2);
    if (this.verdictPulse > 0.001) {
      this.verdictPulse = Math.max(0, this.verdictPulse - dt * 1.15);
    }

    ctx.clearRect(0, 0, this.canvasW, this.canvasH);

    // Center the orbital ring over the reticle (exact center on desktop, upper-middle on mobile)
    const reticleRect = this.els.reticle.getBoundingClientRect();
    const rootRect = this.els.root.getBoundingClientRect();
    const cx = reticleRect.width > 0 ? reticleRect.left - rootRect.left + reticleRect.width * 0.5 : this.canvasW * 0.5;
    const cy = reticleRect.height > 0 ? reticleRect.top - rootRect.top + reticleRect.height * 0.5 : this.canvasH * 0.5;

    const minDim = Math.min(this.canvasW, this.canvasH);
    const maxRingR = Math.min(minDim * 0.41, 315);
    const isSurface = this.mode === 'SURFACE';
    const isAlertVerdict = this.phase === 'VERDICT' && this.lastResult && this.lastResult.genuine_event;

    // Subtle atmospheric orbital guide ring in SURFACE mode
    if (isSurface) {
      ctx.save();
      ctx.strokeStyle = 'rgba(232, 227, 213, 0.09)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, maxRingR * 0.78, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Orbit speed multiplier: calm slow orbit in standby, accelerated inward vortex during scanning
    const speedMult = (1 + this.scanPull * 7.8 + this.verdictPulse * 2.2) * motion;

    for (let i = 0; i < this.dots.length; i += 1) {
      const dot = this.dots[i];
      dot.angle += dot.speed * speedMult * dt;

      // Pull dots inward toward the reticle edge when scanning; pulse slightly outward on verdict
      const inwardTarget = dot.baseRadiusNorm * (1 - this.scanPull * 0.34) + this.verdictPulse * 0.08;
      dot.currentRadiusNorm += (inwardTarget - dot.currentRadiusNorm) * Math.min(1, dt * 5.0);

      const wobble = Math.sin(this.elapsed * 0.85 + dot.wobblePhase) * dot.wobbleAmp * (1 - this.scanPull * 0.5);
      const r = Math.max(reticleRect.width * 0.42, (dot.currentRadiusNorm + wobble) * maxRingR);

      // Subtle vertical elliptical balance matching the screenshot
      const x = cx + Math.cos(dot.angle) * r;
      const y = cy + Math.sin(dot.angle) * r * 0.96;

      let fill;
      if (dot.colorType === 'accent' || (isAlertVerdict && i % 4 === 0)) {
        fill = `rgba(255, 77, 31, ${Math.min(1, dot.alpha + this.scanPull * 0.18)})`;
      } else if (dot.colorType === 'muted') {
        fill = isSurface
          ? `rgba(176, 170, 158, ${dot.alpha})`
          : `rgba(116, 110, 102, ${dot.alpha})`;
      } else {
        fill = `rgba(232, 227, 213, ${Math.min(1, dot.alpha + this.verdictPulse * 0.15)})`;
      }

      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(x, y, dot.size * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
