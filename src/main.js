import './styles.css';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import { MODELS, getModelById } from './config/models.js';
import { ParticleStorm } from './scene/ParticleStorm.js';
import { initCustomCursor } from './ui/cursor.js';
import { DetailViewController } from './ui/detailView.js';
import { HimawariViewController } from './ui/himawariView.js';
import { MihariViewController } from './ui/mihariView.js';
import { KotobukiViewController } from './ui/kotobukiView.js';
import { KintsugiViewController } from './ui/kintsugiView.js';
import { revealHeadingLetters, bindMagneticButtons } from './ui/motion.js';
import { initTheme, subscribeTheme } from './ui/theme.js';

gsap.registerPlugin(ScrollTrigger);

const state = {
  currentView: 'hero',
  activeModelId: null,
  activeShapeIndex: 0,
  transitioning: false
};

let selectorTrigger = null;
let lenis = null;
let lenisTickerFn = null;

const views = {
  hero: document.getElementById('view-hero'),
  selector: document.getElementById('view-selector'),
  detail: document.getElementById('view-detail'),
  himawari: document.getElementById('view-himawari'),
  mihari: document.getElementById('view-mihari'),
  kotobuki: document.getElementById('view-kotobuki'),
  kintsugi: document.getElementById('view-kintsugi')
};

const heroTitle = document.getElementById('hero-title');
const navHeroBtn = document.getElementById('nav-hero-btn');
const navModelsBtn = document.getElementById('nav-models-btn');
const brandHomeBtn = document.getElementById('brand-home-btn');
const exploreBtn = document.getElementById('explore-models-btn');
const selectorStage = document.getElementById('selector-stage');
const cardsGrid = document.getElementById('model-cards-grid');
const selectorDots = document.getElementById('selector-dots');

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isMobileViewport = () => window.matchMedia('(max-width: 768px)').matches;

initTheme();

const storm = new ParticleStorm(document.getElementById('scene-container'));
initCustomCursor();

const detailController = new DetailViewController({
  onBack: () => navigateTo('selector'),
  onParticleStateChange: (mode) => {
    storm.setFaultState(mode);
  }
});

const himawariController = new HimawariViewController({
  onBack: () => closeHimawariToSelector()
});

const mihariController = new MihariViewController({
  onBack: () => closeInstrumentToSelector('mihari', 1)
});

const kotobukiController = new KotobukiViewController({
  onBack: () => closeInstrumentToSelector('kotobuki', 2)
});

const kintsugiController = new KintsugiViewController({
  onBack: () => closeInstrumentToSelector('kintsugi', 3)
});

const INSTRUMENT_MAP = {
  fault: { viewKey: 'mihari', controller: mihariController, index: 1, focusId: 'mihari-back-btn' },
  degradation: { viewKey: 'kotobuki', controller: kotobukiController, index: 2, focusId: 'kotobuki-back-btn' },
  imputation: { viewKey: 'kintsugi', controller: kintsugiController, index: 3, focusId: 'kintsugi-back-btn' }
};

subscribeTheme((theme, tokens) => {
  storm.applyTheme(theme, tokens);
  detailController.refreshTheme();
});

function initLenis() {
  destroyLenis();
  if (reducedMotion()) return;

  lenis = new Lenis({
    duration: 1.15,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    wheelMultiplier: 0.9,
    touchMultiplier: 1.15
  });

  lenis.on('scroll', (evt) => {
    ScrollTrigger.update();
    if (state.currentView === 'selector' && !state.transitioning) {
      storm.setScrollVelocity((evt.velocity || 0) * 0.045);
    }
  });

  lenisTickerFn = (time) => {
    if (lenis) lenis.raf(time * 1000);
  };
  gsap.ticker.add(lenisTickerFn);
  gsap.ticker.lagSmoothing(0);
  lenis.resize();
}

function destroyLenis() {
  if (lenisTickerFn) {
    gsap.ticker.remove(lenisTickerFn);
    lenisTickerFn = null;
  }
  if (lenis) {
    lenis.destroy();
    lenis = null;
  }
  storm.setScrollVelocity(0);
}

function renderModelCardsAndDots() {
  cardsGrid.innerHTML = MODELS.map(
    (model, idx) => `
      <div
        class="selector-card-slot ${idx === 0 ? 'is-current' : ''}"
        role="listitem"
        data-card-index="${idx}"
        aria-hidden="${idx === 0 ? 'false' : 'true'}"
      >
        <button
          type="button"
          class="model-card ${model.accent === 'alert' ? 'is-alert-accent' : ''}"
          data-model-id="${model.id}"
          data-shape-index="${idx}"
          tabindex="${idx === 0 ? '0' : '-1'}"
          aria-label="Open ${model.name} model"
        >
          <div class="card-suite-bar">
            <span class="card-suite-label">DIAGNOSTIC SUITE</span>
            <span class="card-suite-step">0${idx + 1} / 0${MODELS.length}</span>
          </div>
          <div class="model-card-top">
            <span class="model-card-code">${model.code} · ${model.shapeLabel.toUpperCase()}</span>
            <span class="model-card-arrow" aria-hidden="true">↗</span>
          </div>
          <h3 class="model-card-title">${model.name}</h3>
          <p class="model-card-tagline">${model.tagline}</p>
          <div class="model-card-tags">
            ${model.outputTags.map((tag) => `<span class="tag-chip">${tag}</span>`).join('')}
          </div>
          <div class="card-footer-row" aria-hidden="true">
            <span class="model-card-cta">Open diagnostics →</span>
            <span class="card-scroll-hint">Scroll to explore</span>
          </div>
        </button>
      </div>
    `
  ).join('');

  selectorDots.innerHTML = MODELS.map(
    (model, idx) => `
      <button
        type="button"
        class="selector-dot-btn ${idx === 0 ? 'is-active' : ''}"
        data-dot-index="${idx}"
        aria-label="Jump to ${model.name}"
        aria-current="${idx === 0 ? 'step' : 'false'}"
      >
        <span class="selector-dot-label">${model.name}</span>
        <span class="selector-dot-pip" aria-hidden="true"></span>
      </button>
    `
  ).join('');

  cardsGrid.querySelectorAll('.model-card').forEach((card) => {
    const id = card.dataset.modelId;
    card.addEventListener('click', () => openModelDetail(id));
  });

  selectorDots.querySelectorAll('.selector-dot-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.dotIndex);
      jumpToSelectorModel(idx);
    });
  });

  bindMagneticButtons(document);
}

function updateSelectorDots(activeIndex) {
  state.activeShapeIndex = activeIndex;
  const dots = selectorDots.querySelectorAll('.selector-dot-btn');
  dots.forEach((btn, idx) => {
    const isMatch = idx === activeIndex;
    btn.classList.toggle('is-active', isMatch);
    btn.setAttribute('aria-current', isMatch ? 'step' : 'false');
  });
}

function syncCardMaskToStorm() {
  if (state.currentView !== 'selector' || !cardsGrid) return;
  const rect = cardsGrid.getBoundingClientRect();
  if (rect.width > 0 && rect.height > 0) {
    storm.setCardExclusionRect(rect);
  }
}

/**
 * Cinematic card transitions tied to ScrollTrigger progress (0..3):
 * - Outgoing card fades out with subtle scale-down & blur as its shape rushes past the camera.
 * - Brief breathing gap while the next shape begins assembling from the distance.
 * - Incoming card fades in with gentle scale-up & de-blur after its shape starts forming.
 * - Reverses smoothly when scrolling backward.
 */
function updateSelectorCards(scaledProgress) {
  const slots = cardsGrid.querySelectorAll('.selector-card-slot');
  const nearestIdx = Math.max(0, Math.min(MODELS.length - 1, Math.round(scaledProgress)));
  const reduced = reducedMotion();

  slots.forEach((slot, idx) => {
    const button = slot.querySelector('.model-card');
    const isCurrent = idx === nearestIdx;
    slot.classList.toggle('is-current', isCurrent);
    slot.setAttribute('aria-hidden', String(!isCurrent));
    if (button) {
      button.tabIndex = isCurrent ? 0 : -1;
    }

    if (reduced) {
      slot.style.opacity = isCurrent ? '1' : '0';
      slot.style.transform = 'translate3d(0, 0, 0) scale(1)';
      slot.style.filter = 'none';
      return;
    }

    const delta = scaledProgress - idx;
    let opacity = 0;
    let scale = 0.93;
    let blurPx = 8;

    if (delta >= 0 && delta < 1) {
      // Outgoing card: fades out quickly (0..0.36) with slight scale & blur
      const p = Math.min(1, delta / 0.36);
      const eased = p * p * (3 - 2 * p);
      opacity = 1 - eased;
      scale = 1 - eased * 0.07;
      blurPx = eased * 8;
    } else if (delta < 0 && delta > -1) {
      // Incoming card: stays hidden until shape starts forming (delta > -0.46), then fades in smoothly
      const p = Math.max(0, 1 + delta / 0.46);
      const eased = p * p * (3 - 2 * p);
      opacity = eased;
      scale = 0.93 + eased * 0.07;
      blurPx = (1 - eased) * 8;
    }

    slot.style.opacity = opacity.toFixed(3);
    slot.style.transform = `translate3d(0, 0, 0) scale(${scale.toFixed(3)})`;
    slot.style.filter = blurPx > 0.15 ? `blur(${blurPx.toFixed(1)}px)` : 'none';
  });

  updateSelectorDots(nearestIdx);
}

const HOLD_FRACTION = 0.4;
const MODEL_SCROLL_VH = 1.8; // ~180vh per model
const TOTAL_SCROLL_SLOTS = MODELS.length - 1 + HOLD_FRACTION; // 3 full model slots + final card hold

function mapScrollProgressToModelState(progress) {
  const rawSlot = Math.max(0, Math.min(TOTAL_SCROLL_SLOTS, progress * TOTAL_SCROLL_SLOTS));

  if (rawSlot >= MODELS.length - 1) {
    // Final card hold (Model 4)
    return {
      fromIdx: MODELS.length - 2,
      toIdx: MODELS.length - 1,
      segmentT: 1,
      scaledCardProgress: MODELS.length - 1,
      inHold: true
    };
  }

  const fromIdx = Math.floor(rawSlot);
  const toIdx = fromIdx + 1;
  const local = rawSlot - fromIdx;

  if (local <= HOLD_FRACTION) {
    // First 40%: full hold on current card & shape (idle particle motion continues)
    return {
      fromIdx,
      toIdx,
      segmentT: 0,
      scaledCardProgress: fromIdx,
      inHold: true
    };
  }

  // Remaining 60%: full depth flythrough & card transition (0 -> 1)
  const transitionT = Math.max(0, Math.min(1, (local - HOLD_FRACTION) / (1 - HOLD_FRACTION)));
  return {
    fromIdx,
    toIdx,
    segmentT: transitionT,
    scaledCardProgress: fromIdx + transitionT,
    inHold: false
  };
}

function jumpToSelectorModel(idx) {
  const clamped = Math.max(0, Math.min(MODELS.length - 1, idx));

  if (selectorTrigger && !reducedMotion()) {
    const targetSlot = clamped === 0 ? 0 : clamped + 0.06;
    const targetProgress = Math.min(1, targetSlot / TOTAL_SCROLL_SLOTS);
    const targetScroll =
      selectorTrigger.start + targetProgress * (selectorTrigger.end - selectorTrigger.start);
    if (lenis) {
      lenis.resize();
      lenis.scrollTo(targetScroll, { duration: 1.0, force: true });
    } else {
      window.scrollTo({ top: targetScroll, behavior: 'smooth' });
    }
    return;
  }

  updateSelectorCards(clamped);
  storm.morphToShape(MODELS[clamped].id, { duration: 0.01, opacityPreset: 'hero' });
}

function destroySelectorScrollTrigger() {
  destroyLenis();
  if (selectorTrigger) {
    selectorTrigger.kill(true);
    selectorTrigger = null;
  }
}

function initSelectorScrollTrigger(initialIndex = 0) {
  destroySelectorScrollTrigger();
  if (!selectorStage) return;

  const clampedIdx = Math.max(0, Math.min(MODELS.length - 1, initialIndex));
  updateSelectorCards(clampedIdx);

  if (reducedMotion()) {
    storm.morphToShape(MODELS[clampedIdx].id, { duration: 0.01, opacityPreset: 'hero' });
    return;
  }

  selectorTrigger = ScrollTrigger.create({
    trigger: selectorStage,
    start: 'top top',
    end: () => `+=${Math.round(window.innerHeight * MODEL_SCROLL_VH * TOTAL_SCROLL_SLOTS)}`,
    pin: true,
    pinSpacing: true,
    anticipatePin: 1,
    scrub: 0.25,
    invalidateOnRefresh: true,
    snap: {
      snapTo: (value) => {
        const rawSlot = value * TOTAL_SCROLL_SLOTS;
        if (rawSlot >= MODELS.length - 1) return value;
        const idx = Math.floor(rawSlot);
        const local = rawSlot - idx;
        // Stay still inside any card's 40% hold zone
        if (local <= HOLD_FRACTION) return value;
        // Gently snap to nearest model when released mid-transition
        const transitionT = (local - HOLD_FRACTION) / (1 - HOLD_FRACTION);
        const targetSlot = transitionT < 0.5 ? idx + HOLD_FRACTION * 0.5 : idx + 1 + 0.06;
        return Math.max(0, Math.min(1, targetSlot / TOTAL_SCROLL_SLOTS));
      },
      duration: { min: 0.3, max: 0.6 },
      delay: 0.1,
      ease: 'power2.inOut'
    },
    onRefresh: () => {
      if (lenis) lenis.resize();
      syncCardMaskToStorm();
    },
    onUpdate: (self) => {
      if (state.currentView !== 'selector' || state.transitioning) return;
      const mapped = mapScrollProgressToModelState(self.progress);

      if (mapped.inHold) {
        storm.setScrollVelocity(0);
      }

      storm.setScrollMorph(MODELS[mapped.fromIdx].id, MODELS[mapped.toIdx].id, mapped.segmentT, {
        totalProgress: mapped.scaledCardProgress / (MODELS.length - 1)
      });
      updateSelectorCards(mapped.scaledCardProgress);
    }
  });

  ScrollTrigger.refresh();
  initLenis();

  if (clampedIdx > 0 && selectorTrigger) {
    const targetSlot = clampedIdx + 0.06;
    const targetProgress = Math.min(1, targetSlot / TOTAL_SCROLL_SLOTS);
    const targetScroll =
      selectorTrigger.start + targetProgress * (selectorTrigger.end - selectorTrigger.start);
    window.scrollTo(0, targetScroll);
    if (lenis) {
      lenis.resize();
      lenis.scrollTo(targetScroll, { immediate: true, force: true });
    }
    ScrollTrigger.update();
    const mapped = mapScrollProgressToModelState(targetProgress);
    storm.setScrollVelocity(0);
    storm.setScrollMorph(MODELS[mapped.fromIdx].id, MODELS[mapped.toIdx].id, mapped.segmentT, {
      totalProgress: mapped.scaledCardProgress / (MODELS.length - 1)
    });
    updateSelectorCards(mapped.scaledCardProgress);
  }

  requestAnimationFrame(syncCardMaskToStorm);
}

function updateNavActive(viewName) {
  navHeroBtn.classList.toggle('is-active', viewName === 'hero');
  navModelsBtn.classList.toggle(
    'is-active',
    ['selector', 'detail', 'himawari', 'mihari', 'kotobuki', 'kintsugi'].includes(viewName)
  );
}

function focusViewControl(viewName) {
  const focusMap = {
    hero: exploreBtn,
    selector: cardsGrid.querySelector('.selector-card-slot.is-current .model-card'),
    detail: document.getElementById('detail-back-btn')
  };
  const target = focusMap[viewName];
  if (target) {
    target.focus({ preventScroll: true });
  }
}

function switchView(nextView, { onRevealed } = {}) {
  const prevEl = views[state.currentView];
  const nextEl = views[nextView];
  if (!nextEl || state.currentView === nextView) return;

  if (state.currentView === 'selector') {
    destroySelectorScrollTrigger();
  }

  state.currentView = nextView;
  updateNavActive(nextView);

  if (reducedMotion()) {
    Object.values(views).forEach((el) => {
      el.hidden = el !== nextEl;
      el.classList.toggle('is-active', el === nextEl);
      el.style.opacity = '';
      el.style.transform = '';
    });
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (onRevealed) onRevealed();
    focusViewControl(nextView);
    return;
  }

  state.transitioning = true;
  gsap.to(prevEl, {
    opacity: 0,
    y: -14,
    duration: 0.26,
    ease: 'power2.in',
    onComplete: () => {
      prevEl.hidden = true;
      prevEl.classList.remove('is-active');
      prevEl.style.opacity = '';
      prevEl.style.transform = '';

      window.scrollTo({ top: 0, behavior: 'auto' });
      nextEl.hidden = false;
      nextEl.classList.add('is-active');

      gsap.fromTo(
        nextEl,
        { opacity: 0, y: 18 },
        {
          opacity: 1,
          y: 0,
          duration: 0.42,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          onComplete: () => {
            state.transitioning = false;
            if (onRevealed) onRevealed();
            focusViewControl(nextView);
          }
        }
      );
    }
  });
}

function navigateTo(viewName) {
  if (state.transitioning) return;

  if (viewName === 'hero') {
    state.activeModelId = null;
    storm.setFaultState('neutral');
    storm.setSelectorLayout(false);
    storm.setViewCamera('hero');
    storm.morphToShape('title', { duration: 1.0, breakAmount: 0.85, opacityPreset: 'hero' });
    switchView('hero', {
      onRevealed: () => {
        revealHeadingLetters(heroTitle, { delay: 0.05 });
      }
    });
  } else if (viewName === 'selector') {
    state.activeModelId = null;
    state.activeShapeIndex = 0;
    storm.setFaultState('neutral');
    storm.setViewCamera('selector');
    storm.setSelectorLayout(true);
    storm.morphToShape(MODELS[0].id, { duration: 0.9, breakAmount: 0.85, opacityPreset: 'hero' });
    switchView('selector', {
      onRevealed: () => {
        initSelectorScrollTrigger();
      }
    });
  }
}

function openHimawariView() {
  if (state.transitioning) return;
  state.activeModelId = 'cyclone';
  state.transitioning = true;

  const prevEl = views[state.currentView];
  const himawariEl = views.himawari;

  gsap.to(prevEl, {
    opacity: 0,
    scale: 0.96,
    duration: reducedMotion() ? 0.01 : 0.28,
    ease: 'power2.in',
    onComplete: () => {
      destroySelectorScrollTrigger();
      prevEl.hidden = true;
      prevEl.classList.remove('is-active');
      prevEl.style.opacity = '';
      prevEl.style.transform = '';
    }
  });

  // Cyclone shape bursts apart, regathers into the ring of dots, then HIMAWARI fades in (~1s total)
  storm.triggerCycloneToHimawari(() => {
    state.currentView = 'himawari';
    updateNavActive('detail');
    window.scrollTo({ top: 0, behavior: 'auto' });

    himawariEl.hidden = false;
    himawariEl.classList.add('is-active');
    himawariController.open();

    if (reducedMotion()) {
      himawariEl.style.opacity = '';
      state.transitioning = false;
      const reticle = document.getElementById('himawari-reticle');
      if (reticle) reticle.focus({ preventScroll: true });
      return;
    }

    gsap.fromTo(
      himawariEl,
      { opacity: 0 },
      {
        opacity: 1,
        duration: 0.34,
        ease: 'power2.out',
        clearProps: 'opacity',
        onComplete: () => {
          state.transitioning = false;
          const reticle = document.getElementById('himawari-reticle');
          if (reticle) reticle.focus({ preventScroll: true });
        }
      }
    );
  });
}

function closeHimawariToSelector() {
  if (state.transitioning || state.currentView !== 'himawari') return;
  state.transitioning = true;
  const himawariEl = views.himawari;
  const selectorEl = views.selector;

  const finishClose = () => {
    himawariController.close();
    himawariEl.hidden = true;
    himawariEl.classList.remove('is-active');
    himawariEl.style.opacity = '';

    state.currentView = 'selector';
    state.activeModelId = null;
    state.activeShapeIndex = 0;
    updateNavActive('selector');
    window.scrollTo({ top: 0, behavior: 'auto' });

    selectorEl.hidden = false;
    selectorEl.classList.add('is-active');

    storm.setFaultState('neutral');
    storm.setViewCamera('selector');
    storm.setSelectorLayout(true);
    storm.morphToShape(MODELS[0].id, { duration: 0.85, breakAmount: 0.8, opacityPreset: 'hero' });

    gsap.fromTo(
      selectorEl,
      { opacity: 0, y: 14 },
      {
        opacity: 1,
        y: 0,
        duration: reducedMotion() ? 0.01 : 0.38,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        onComplete: () => {
          state.transitioning = false;
          initSelectorScrollTrigger();
          focusViewControl('selector');
        }
      }
    );
  };

  if (reducedMotion()) {
    finishClose();
    return;
  }

  gsap.to(himawariEl, {
    opacity: 0,
    duration: 0.28,
    ease: 'power2.in',
    onComplete: finishClose
  });
}

function openInstrumentView(modelId) {
  const entry = INSTRUMENT_MAP[modelId];
  const model = getModelById(modelId);
  if (!entry || !model || state.transitioning) return;

  state.activeModelId = model.id;
  state.activeShapeIndex = entry.index;
  state.transitioning = true;

  const prevEl = views[state.currentView];
  const nextEl = views[entry.viewKey];

  gsap.to(prevEl, {
    opacity: 0,
    scale: 0.96,
    duration: reducedMotion() ? 0.01 : 0.28,
    ease: 'power2.in',
    onComplete: () => {
      destroySelectorScrollTrigger();
      prevEl.hidden = true;
      prevEl.classList.remove('is-active');
      prevEl.style.opacity = '';
      prevEl.style.transform = '';
    }
  });

  storm.triggerModelFlythrough(model, () => {
    state.currentView = entry.viewKey;
    updateNavActive(entry.viewKey);
    window.scrollTo({ top: 0, behavior: 'auto' });

    nextEl.hidden = false;
    nextEl.classList.add('is-active');
    entry.controller.open();

    if (reducedMotion()) {
      nextEl.style.opacity = '';
      state.transitioning = false;
      const focusEl = document.getElementById(entry.focusId);
      if (focusEl) focusEl.focus({ preventScroll: true });
      return;
    }

    gsap.fromTo(
      nextEl,
      { opacity: 0 },
      {
        opacity: 1,
        duration: 0.34,
        ease: 'power2.out',
        clearProps: 'opacity',
        onComplete: () => {
          state.transitioning = false;
          const focusEl = document.getElementById(entry.focusId);
          if (focusEl) focusEl.focus({ preventScroll: true });
        }
      }
    );
  });
}

function closeInstrumentToSelector(viewKey, returnIndex) {
  if (state.transitioning || state.currentView !== viewKey) return;
  const entry = Object.values(INSTRUMENT_MAP).find((item) => item.viewKey === viewKey);
  if (!entry) return;

  state.transitioning = true;
  const instEl = views[viewKey];
  const selectorEl = views.selector;

  const finishClose = () => {
    entry.controller.close();
    instEl.hidden = true;
    instEl.classList.remove('is-active');
    instEl.style.opacity = '';

    state.currentView = 'selector';
    state.activeModelId = null;
    state.activeShapeIndex = returnIndex;
    updateNavActive('selector');
    window.scrollTo({ top: 0, behavior: 'auto' });

    selectorEl.hidden = false;
    selectorEl.classList.add('is-active');
    updateSelectorCards(returnIndex);

    storm.setFaultState('neutral');
    storm.setViewCamera('selector');
    storm.setSelectorLayout(true);
    storm.morphToShape(MODELS[returnIndex].id, { duration: 0.75, breakAmount: 0.75, opacityPreset: 'hero' });

    gsap.fromTo(
      selectorEl,
      { opacity: 0, y: 14 },
      {
        opacity: 1,
        y: 0,
        duration: reducedMotion() ? 0.01 : 0.38,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        onComplete: () => {
          state.transitioning = false;
          initSelectorScrollTrigger(returnIndex);
          focusViewControl('selector');
        }
      }
    );
  };

  if (reducedMotion()) {
    finishClose();
    return;
  }

  gsap.to(instEl, {
    opacity: 0,
    duration: 0.28,
    ease: 'power2.in',
    onComplete: finishClose
  });
}

/**
 * Selecting a model: Each of the 4 cards opens its own full-screen view
 * (Cyclone -> HIMAWARI, Fault -> MIHARI, Degradation -> KOTOBUKI, Imputation -> KINTSUGI).
 */
function openModelDetail(modelId) {
  if (state.transitioning) return;
  if (modelId === 'cyclone') {
    openHimawariView();
    return;
  }
  if (INSTRUMENT_MAP[modelId]) {
    openInstrumentView(modelId);
    return;
  }
  const model = getModelById(modelId);
  if (!model) return;

  state.activeModelId = model.id;
  state.transitioning = true;

  const prevEl = views[state.currentView];
  const detailEl = views.detail;

  gsap.to(prevEl, {
    opacity: 0,
    scale: 0.96,
    duration: reducedMotion() ? 0.01 : 0.28,
    ease: 'power2.in',
    onComplete: () => {
      destroySelectorScrollTrigger();
      prevEl.hidden = true;
      prevEl.classList.remove('is-active');
      prevEl.style.opacity = '';
      prevEl.style.transform = '';
    }
  });

  detailController.openModel(model);

  storm.triggerModelFlythrough(model, () => {
    state.currentView = 'detail';
    updateNavActive('detail');
    window.scrollTo({ top: 0, behavior: 'auto' });

    detailEl.hidden = false;
    detailEl.classList.add('is-active');

    if (reducedMotion()) {
      detailEl.style.opacity = '';
      state.transitioning = false;
      focusViewControl('detail');
      return;
    }

    gsap.fromTo(
      detailEl,
      { opacity: 0, y: 24 },
      {
        opacity: 1,
        y: 0,
        duration: 0.52,
        ease: 'power3.out',
        clearProps: 'transform,opacity',
        onComplete: () => {
          state.transitioning = false;
          detailController.animateHeadingIn();
          focusViewControl('detail');
        }
      }
    );
  });
}

function runLoaderAndIntro() {
  const loader = document.getElementById('app-loader');
  const bar = document.getElementById('loader-bar-fill');

  const startIntro = () => {
    storm.playIntroAssembly();
    revealHeadingLetters(heroTitle, { delay: 0.35, stagger: 0.032 });
  };

  if (!loader) {
    startIntro();
    return;
  }

  if (reducedMotion()) {
    loader.remove();
    startIntro();
    return;
  }

  gsap.to(bar, {
    scaleX: 1,
    duration: 0.48,
    ease: 'power2.inOut',
    onComplete: () => {
      startIntro();
      gsap.to(loader, {
        opacity: 0,
        duration: 0.34,
        ease: 'power2.out',
        onComplete: () => loader.remove()
      });
    }
  });
}

function bindGlobalControls() {
  exploreBtn.addEventListener('click', () => navigateTo('selector'));
  brandHomeBtn.addEventListener('click', () => navigateTo('hero'));
  navHeroBtn.addEventListener('click', () => navigateTo('hero'));
  navModelsBtn.addEventListener('click', () => navigateTo('selector'));

  if (isMobileViewport()) {
    const hint = document.querySelector('.hero-interaction-hint');
    if (hint) {
      hint.textContent = 'Touch and drag to scatter particles · Tap anywhere for a shockwave burst';
    }
  }

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (state.currentView === 'detail') {
        navigateTo('selector');
      } else if (state.currentView === 'selector') {
        navigateTo('hero');
      }
    } else if (state.currentView === 'selector' && !state.transitioning) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
        event.preventDefault();
        jumpToSelectorModel(state.activeShapeIndex + 1);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault();
        jumpToSelectorModel(state.activeShapeIndex - 1);
      }
    }
  });
}

renderModelCardsAndDots();
bindGlobalControls();
updateNavActive('hero');
runLoaderAndIntro();
