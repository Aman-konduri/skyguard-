import './styles.css';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { Observer } from 'gsap/Observer';
import { MODELS, getModelById } from './config/models.js';
import { ParticleStorm } from './scene/ParticleStorm.js';
import { initCustomCursor } from './ui/cursor.js';
import { DetailViewController } from './ui/detailView.js';
import { HimawariViewController } from './ui/himawariView.js';
import { revealHeadingLetters, bindMagneticButtons } from './ui/motion.js';
import { initTheme, subscribeTheme } from './ui/theme.js';

gsap.registerPlugin(ScrollTrigger, Observer);

const TRANSITION_DURATION_SEC = 1.2;
const POST_TRANSITION_HOLD_MS = 600;

const state = {
  currentView: 'hero',
  activeModelId: null,
  activeShapeIndex: 0,
  transitioning: false
};

// Discrete Observer + ScrollTrigger state for the Model Selection section
let selectorObserver = null;
let selectorOutroTrigger = null;
let selectorTransitionTween = null;
let selectorHoldTimer = null;
let selectorLocked = false;
let selectorInOutro = false;

// Trackpad momentum decay guard so leftover inertia never fires a second card jump
let wheelTailGuardActive = false;
let lastWheelTime = 0;
let lastWheelAbsDelta = 0;

const views = {
  hero: document.getElementById('view-hero'),
  selector: document.getElementById('view-selector'),
  detail: document.getElementById('view-detail'),
  himawari: document.getElementById('view-himawari')
};

const heroTitle = document.getElementById('hero-title');
const navHeroBtn = document.getElementById('nav-hero-btn');
const navModelsBtn = document.getElementById('nav-models-btn');
const brandHomeBtn = document.getElementById('brand-home-btn');
const exploreBtn = document.getElementById('explore-models-btn');
const selectorStage = document.getElementById('selector-stage');
const selectorOutro = document.getElementById('selector-outro');
const outroReturnModelsBtn = document.getElementById('outro-return-models-btn');
const outroReturnHeroBtn = document.getElementById('outro-return-hero-btn');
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

subscribeTheme((theme, tokens) => {
  storm.applyTheme(theme, tokens);
  detailController.refreshTheme();
});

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
 * Sets one exact model card fully visible with zero blur/scale offset.
 */
function setStaticSelectorCard(activeIdx) {
  const slots = cardsGrid.querySelectorAll('.selector-card-slot');
  slots.forEach((slot, idx) => {
    const isCurrent = idx === activeIdx;
    const button = slot.querySelector('.model-card');
    slot.classList.toggle('is-current', isCurrent);
    slot.setAttribute('aria-hidden', String(!isCurrent));
    if (button) button.tabIndex = isCurrent ? 0 : -1;
    slot.style.opacity = isCurrent ? '1' : '0';
    slot.style.transform = 'translate3d(0, 0, 0) scale(1)';
    slot.style.filter = 'none';
  });
  updateSelectorDots(activeIdx);
}

/**
 * Animates outgoing card (scale-down + blur fade-out) and incoming card (delayed fade-in + de-blur)
 * across a normalized 0..1 transition progress t.
 */
function applyCardTransitionState(fromIdx, toIdx, t) {
  const slots = cardsGrid.querySelectorAll('.selector-card-slot');
  const currentActive = t >= 0.5 ? toIdx : fromIdx;

  slots.forEach((slot, idx) => {
    const button = slot.querySelector('.model-card');
    const isCurrent = idx === currentActive;
    slot.classList.toggle('is-current', isCurrent);
    slot.setAttribute('aria-hidden', String(!isCurrent));
    if (button) button.tabIndex = isCurrent ? 0 : -1;

    if (idx === fromIdx) {
      const p = Math.min(1, t / 0.36);
      const eased = p * p * (3 - 2 * p);
      const opacity = 1 - eased;
      const scale = 1 - eased * 0.07;
      const blurPx = eased * 8;
      slot.style.opacity = opacity.toFixed(3);
      slot.style.transform = `translate3d(0, 0, 0) scale(${scale.toFixed(3)})`;
      slot.style.filter = blurPx > 0.15 ? `blur(${blurPx.toFixed(1)}px)` : 'none';
    } else if (idx === toIdx) {
      const p = Math.max(0, (t - 0.54) / 0.46);
      const eased = p * p * (3 - 2 * p);
      const opacity = eased;
      const scale = 0.93 + eased * 0.07;
      const blurPx = (1 - eased) * 8;
      slot.style.opacity = opacity.toFixed(3);
      slot.style.transform = `translate3d(0, 0, 0) scale(${scale.toFixed(3)})`;
      slot.style.filter = blurPx > 0.15 ? `blur(${blurPx.toFixed(1)}px)` : 'none';
    } else {
      slot.style.opacity = '0';
      slot.style.transform = 'translate3d(0, 0, 0) scale(0.93)';
      slot.style.filter = 'none';
    }
  });
}

function clearSelectorTimers() {
  if (selectorTransitionTween) {
    selectorTransitionTween.kill();
    selectorTransitionTween = null;
  }
  if (selectorHoldTimer) {
    clearTimeout(selectorHoldTimer);
    selectorHoldTimer = null;
  }
}

function engageCooldownHold(ms = POST_TRANSITION_HOLD_MS) {
  selectorLocked = true;
  if (selectorHoldTimer) clearTimeout(selectorHoldTimer);
  selectorHoldTimer = setTimeout(() => {
    selectorLocked = false;
    selectorHoldTimer = null;
  }, ms);
}

/**
 * Transitions cleanly from current model to targetIdx over ~1.2s using the existing
 * depth-tunnel particle morph, then holds input locked for 600ms after arrival.
 */
function transitionToModel(targetIdx, { fromWheel = false } = {}) {
  const clamped = Math.max(0, Math.min(MODELS.length - 1, targetIdx));
  const fromIdx = state.activeShapeIndex;
  if (clamped === fromIdx) return;

  clearSelectorTimers();
  selectorLocked = true;
  wheelTailGuardActive = fromWheel;

  const direction = clamped > fromIdx ? 1 : -1;
  const fromModel = MODELS[fromIdx];
  const toModel = MODELS[clamped];

  // Immediately highlight the destination dot
  updateSelectorDots(clamped);

  if (reducedMotion()) {
    setStaticSelectorCard(clamped);
    storm.morphToShape(toModel.id, { duration: 0.01, opacityPreset: 'hero' });
    engageCooldownHold(200);
    return;
  }

  const proxy = { t: 0 };

  selectorTransitionTween = gsap.to(proxy, {
    t: 1,
    duration: TRANSITION_DURATION_SEC,
    ease: 'power2.inOut',
    onUpdate: () => {
      const t = proxy.t;
      const totalProgress = (fromIdx + (clamped - fromIdx) * t) / (MODELS.length - 1);

      if (direction > 0) {
        // Forward flight: departing shape rushes around viewer, approaching shape assembles from distance
        storm.setScrollMorph(fromModel.id, toModel.id, t, { totalProgress });
      } else {
        // Reverse flight: runs exact same depth tunnel cleanly in reverse (1 -> 0)
        storm.setScrollMorph(toModel.id, fromModel.id, 1 - t, { totalProgress });
      }

      // Smooth velocity bell curve drives radial particle stretch during transition
      const stretchVel = Math.sin(t * Math.PI) * direction * 1.15;
      storm.setScrollVelocity(stretchVel);
      applyCardTransitionState(fromIdx, clamped, t);
    },
    onComplete: () => {
      selectorTransitionTween = null;
      storm.setScrollVelocity(0);
      setStaticSelectorCard(clamped);
      syncCardMaskToStorm();
      // Hold card fully visible & ignore scroll/momentum for 600ms after transition finishes
      engageCooldownHold(POST_TRANSITION_HOLD_MS);
    }
  });
}

function releaseDownToOutro() {
  selectorInOutro = true;
  selectorLocked = true;
  if (selectorObserver) selectorObserver.disable();
  storm.setScrollVelocity(0);

  if (selectorOutro) {
    const targetY = selectorOutro.offsetTop;
    window.scrollTo({ top: targetY, behavior: reducedMotion() ? 'auto' : 'smooth' });
  }
  engageCooldownHold(POST_TRANSITION_HOLD_MS);
}

function reenterFromOutro() {
  if (state.currentView !== 'selector' || !selectorInOutro) return;
  selectorInOutro = false;
  window.scrollTo({ top: 0, behavior: 'auto' });
  setStaticSelectorCard(MODELS.length - 1);
  storm.setScrollMorph(MODELS[MODELS.length - 2].id, MODELS[MODELS.length - 1].id, 1, { totalProgress: 1 });
  syncCardMaskToStorm();
  if (selectorObserver) selectorObserver.enable();
  engageCooldownHold(POST_TRANSITION_HOLD_MS);
}

/**
 * Handles a single discrete step (+1 next model, -1 previous model) from wheel, trackpad, touch, or keys.
 */
function handleSelectorGesture(direction, observerSelf) {
  if (state.currentView !== 'selector' || state.transitioning || selectorInOutro) return;

  const isWheel = Boolean(observerSelf && observerSelf.event && observerSelf.event.type === 'wheel');
  const now = performance.now();

  if (isWheel) {
    const absDelta = Math.abs(observerSelf.event.deltaY || observerSelf.deltaY || 0);
    const gap = now - lastWheelTime;

    if (selectorLocked) {
      // Absorb all wheel/momentum ticks while transitioning + during 600ms cooldown
      lastWheelTime = now;
      lastWheelAbsDelta = absDelta;
      return;
    }

    // After cooldown: ignore decaying residual trackpad momentum tail until pause (>120ms) or fresh gesture surge
    if (wheelTailGuardActive) {
      const isFreshSurge = absDelta > lastWheelAbsDelta * 1.35 && absDelta >= 18;
      if (gap < 120 && !isFreshSurge) {
        lastWheelTime = now;
        lastWheelAbsDelta = absDelta;
        return;
      }
      wheelTailGuardActive = false;
    }

    lastWheelTime = now;
    lastWheelAbsDelta = absDelta;
  } else if (selectorLocked) {
    return;
  }

  const currentIdx = state.activeShapeIndex;

  if (direction > 0) {
    if (currentIdx < MODELS.length - 1) {
      transitionToModel(currentIdx + 1, { fromWheel: isWheel });
    } else {
      // After Card 4, next downward gesture continues down the page
      releaseDownToOutro();
    }
  } else if (direction < 0) {
    if (currentIdx > 0) {
      transitionToModel(currentIdx - 1, { fromWheel: isWheel });
    } else {
      // Scrolling up from Card 1 returns cleanly to the Hero
      navigateTo('hero');
    }
  }
}

function jumpToSelectorModel(idx) {
  const clamped = Math.max(0, Math.min(MODELS.length - 1, idx));
  if (selectorInOutro) {
    selectorInOutro = false;
    window.scrollTo({ top: 0, behavior: 'auto' });
    if (selectorObserver) selectorObserver.enable();
  }
  if (clamped === state.activeShapeIndex && !selectorTransitionTween) {
    setStaticSelectorCard(clamped);
    return;
  }
  // Clicking a side dot jumps straight to that card
  wheelTailGuardActive = false;
  transitionToModel(clamped, { fromWheel: false });
}

function destroySelectorControls() {
  clearSelectorTimers();
  selectorLocked = false;
  selectorInOutro = false;
  wheelTailGuardActive = false;

  if (selectorObserver) {
    selectorObserver.kill();
    selectorObserver = null;
  }
  if (selectorOutroTrigger) {
    selectorOutroTrigger.kill();
    selectorOutroTrigger = null;
  }
  storm.setScrollVelocity(0);
}

/**
 * Uses GSAP ScrollTrigger + Observer for discrete 1-gesture-per-model navigation.
 * Lenis and ScrollTrigger snapping are intentionally disabled here so there is zero conflict.
 */
function initSelectorControls(initialIndex = 0) {
  destroySelectorControls();
  if (!selectorStage) return;

  window.scrollTo({ top: 0, behavior: 'auto' });
  setStaticSelectorCard(initialIndex);

  // Set starting particle formation crisply at rest (no accidental motion on arrival)
  if (initialIndex === 0) {
    storm.setScrollMorph(MODELS[0].id, MODELS[1].id, 0, { totalProgress: 0 });
  } else {
    const prevIdx = Math.max(0, initialIndex - 1);
    storm.setScrollMorph(MODELS[prevIdx].id, MODELS[initialIndex].id, 1, {
      totalProgress: initialIndex / (MODELS.length - 1)
    });
  }

  // Short entry settle lock so Card 1 stays fully visible until the user makes a fresh gesture
  engageCooldownHold(450);

  // ScrollTrigger monitors the continuation section below Card 4 so scrolling back up re-locks on Card 4
  if (selectorOutro) {
    selectorOutroTrigger = ScrollTrigger.create({
      trigger: selectorOutro,
      start: 'top bottom-=40',
      onLeaveBack: () => {
        reenterFromOutro();
      }
    });
  }

  // GSAP Observer intercepts wheel, trackpad swipe, and touch swipe:
  // wheelSpeed: -1 aligns wheel-down and touch-swipe-up -> onUp (next model),
  // and wheel-up and touch-swipe-down -> onDown (previous model).
  selectorObserver = Observer.create({
    target: window,
    type: 'wheel,touch',
    wheelSpeed: -1,
    tolerance: 22,
    preventDefault: true,
    onUp: (self) => handleSelectorGesture(1, self),
    onDown: (self) => handleSelectorGesture(-1, self)
  });

  ScrollTrigger.refresh();
  requestAnimationFrame(syncCardMaskToStorm);
}

function updateNavActive(viewName) {
  navHeroBtn.classList.toggle('is-active', viewName === 'hero');
  navModelsBtn.classList.toggle(
    'is-active',
    viewName === 'selector' || viewName === 'detail' || viewName === 'himawari'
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
    destroySelectorControls();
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
    storm.morphToShape(MODELS[0].id, { duration: 0.85, breakAmount: 0.8, opacityPreset: 'hero' });
    switchView('selector', {
      onRevealed: () => {
        initSelectorControls(0);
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
      destroySelectorControls();
      prevEl.hidden = true;
      prevEl.classList.remove('is-active');
      prevEl.style.opacity = '';
      prevEl.style.transform = '';
    }
  });

  storm.triggerCycloneToHimawari(() => {
    state.currentView = 'himawari';
    updateNavActive('himawari');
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
          initSelectorControls(0);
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

/**
 * Selecting a model: Cyclone opens full-screen HIMAWARI; other 3 models open existing Detail View
 */
function openModelDetail(modelId) {
  if (state.transitioning) return;
  if (modelId === 'cyclone') {
    openHimawariView();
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
      destroySelectorControls();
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

  if (outroReturnModelsBtn) {
    outroReturnModelsBtn.addEventListener('click', () => reenterFromOutro());
  }
  if (outroReturnHeroBtn) {
    outroReturnHeroBtn.addEventListener('click', () => navigateTo('hero'));
  }

  window.addEventListener('resize', () => {
    if (state.currentView === 'selector') {
      syncCardMaskToStorm();
    }
  }, { passive: true });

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
        handleSelectorGesture(1, null);
      } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
        event.preventDefault();
        handleSelectorGesture(-1, null);
      }
    }
  });
}

renderModelCardsAndDots();
bindGlobalControls();
updateNavActive('hero');
runLoaderAndIntro();
