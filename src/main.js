import './styles.css';
import gsap from 'gsap';
import { MODELS, getModelById } from './config/models.js';
import { ParticleStorm } from './scene/ParticleStorm.js';
import { initCustomCursor } from './ui/cursor.js';
import { DetailViewController } from './ui/detailView.js';
import { revealHeadingLetters, bindMagneticButtons, animateCardsStagger } from './ui/motion.js';
import { initTheme, subscribeTheme } from './ui/theme.js';

const state = {
  currentView: 'hero',
  activeModelId: null,
  activeShapeIndex: 0,
  transitioning: false
};

const views = {
  hero: document.getElementById('view-hero'),
  selector: document.getElementById('view-selector'),
  detail: document.getElementById('view-detail')
};

const heroTitle = document.getElementById('hero-title');
const selectorTitle = document.getElementById('selector-title');
const navHeroBtn = document.getElementById('nav-hero-btn');
const navModelsBtn = document.getElementById('nav-models-btn');
const brandHomeBtn = document.getElementById('brand-home-btn');
const exploreBtn = document.getElementById('explore-models-btn');
const cardsGrid = document.getElementById('model-cards-grid');
const shapeHudSteps = document.getElementById('shape-hud-steps');
const shapeHudFill = document.getElementById('shape-hud-fill');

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

subscribeTheme((theme, tokens) => {
  storm.applyTheme(theme, tokens);
  detailController.refreshTheme();
});

function renderModelCardsAndHud() {
  cardsGrid.innerHTML = MODELS.map(
    (model, idx) => `
      <div class="model-card-slot ${idx % 2 === 1 ? 'is-right' : 'is-left'}" role="listitem" data-shape-index="${idx}">
        <button
          type="button"
          class="model-card ${model.accent === 'alert' ? 'is-alert-accent' : ''}"
          data-model-id="${model.id}"
          data-shape-index="${idx}"
          aria-label="Open ${model.name} model"
        >
          <div class="model-card-top">
            <span class="model-card-code">${model.code} · ${model.shapeLabel.toUpperCase()}</span>
            <span class="model-card-arrow" aria-hidden="true">↗</span>
          </div>
          <h3 class="model-card-title">${model.name}</h3>
          <p class="model-card-tagline">${model.tagline}</p>
          <div class="model-card-tags">
            ${model.outputTags.map((tag) => `<span class="tag-chip">${tag}</span>`).join('')}
          </div>
        </button>
      </div>
    `
  ).join('');

  shapeHudSteps.innerHTML = MODELS.map(
    (model, idx) => `
      <button
        type="button"
        class="shape-step-btn ${idx === 0 ? 'is-active' : ''}"
        data-step-index="${idx}"
        aria-label="Morph to ${model.shapeLabel}"
      >
        <span class="shape-step-dot" aria-hidden="true"></span>
        <span>${model.shapeLabel}</span>
      </button>
    `
  ).join('');

  cardsGrid.querySelectorAll('.model-card').forEach((card) => {
    const id = card.dataset.modelId;
    const idx = Number(card.dataset.shapeIndex);
    card.addEventListener('pointerenter', () => {
      if (isMobileViewport()) return;
      if (state.currentView === 'selector' && !state.transitioning) {
        state.activeShapeIndex = idx;
        updateShapeHud(idx, idx / (MODELS.length - 1));
        storm.morphToShape(id, { duration: 0.85, breakAmount: 0.72, opacityPreset: 'hero' });
      }
    });
    card.addEventListener('focus', () => {
      if (isMobileViewport()) return;
      if (state.currentView === 'selector' && !state.transitioning) {
        state.activeShapeIndex = idx;
        updateShapeHud(idx, idx / (MODELS.length - 1));
        storm.morphToShape(id, { duration: 0.85, breakAmount: 0.72, opacityPreset: 'hero' });
      }
    });
    card.addEventListener('click', () => openModelDetail(id));
  });

  shapeHudSteps.querySelectorAll('.shape-step-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.stepIndex);
      const slot = cardsGrid.querySelector(`[data-shape-index="${idx}"]`);
      if (slot) {
        slot.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'center' });
      }
      state.activeShapeIndex = idx;
      updateShapeHud(idx, idx / (MODELS.length - 1));
      storm.morphToShape(MODELS[idx].id, { duration: 0.85, breakAmount: 0.85, opacityPreset: 'hero' });
    });
  });

  bindMagneticButtons(document);
}

function updateShapeHud(activeIndex, normalizedScroll) {
  const buttons = shapeHudSteps.querySelectorAll('.shape-step-btn');
  buttons.forEach((btn, idx) => {
    btn.classList.toggle('is-active', idx === activeIndex);
  });
  if (shapeHudFill) {
    const clamped = Math.max(0.06, Math.min(1, normalizedScroll));
    shapeHudFill.style.transform = `scaleX(${clamped})`;
  }
}

/**
 * Scroll-driven particle break-apart & reassembly across all 4 model formations
 */
function handleSelectorScroll() {
  if (state.currentView !== 'selector' || state.transitioning) return;

  const viewportH =
    isMobileViewport() && window.visualViewport ? window.visualViewport.height : window.innerHeight;
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - viewportH);
  const scrollProgress = Math.max(0, Math.min(1, window.scrollY / maxScroll));
  const scaled = scrollProgress * (MODELS.length - 1);
  const fromIdx = Math.min(MODELS.length - 2, Math.floor(scaled));
  const toIdx = fromIdx + 1;
  const segmentT = Math.max(0, Math.min(1, scaled - fromIdx));

  const nearestIdx = Math.round(scaled);
  state.activeShapeIndex = nearestIdx;
  updateShapeHud(nearestIdx, scrollProgress);

  storm.setScrollMorph(MODELS[fromIdx].id, MODELS[toIdx].id, segmentT);
}

function updateNavActive(viewName) {
  navHeroBtn.classList.toggle('is-active', viewName === 'hero');
  navModelsBtn.classList.toggle('is-active', viewName === 'selector' || viewName === 'detail');
}

function focusViewControl(viewName) {
  const focusMap = {
    hero: exploreBtn,
    selector: cardsGrid.querySelector('.model-card'),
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
          duration: 0.44,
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
    storm.morphToShape(MODELS[0].id, { duration: 1.0, breakAmount: 0.9, opacityPreset: 'hero' });
    updateShapeHud(0, 0);
    switchView('selector', {
      onRevealed: () => {
        revealHeadingLetters(selectorTitle, { delay: 0.02, stagger: 0.018 });
        animateCardsStagger(cardsGrid.querySelectorAll('.model-card'));
      }
    });
  }
}

/**
 * Selecting a model: particles burst outward, camera flies through them, then detail view fades in
 */
function openModelDetail(modelId) {
  if (state.transitioning) return;
  const model = getModelById(modelId);
  if (!model) return;

  state.activeModelId = model.id;
  state.transitioning = true;

  const prevEl = views[state.currentView];
  const detailEl = views.detail;

  // Fade out selector cards as particles burst outward & camera accelerates forward
  gsap.to(prevEl, {
    opacity: 0,
    scale: 0.96,
    duration: reducedMotion() ? 0.01 : 0.3,
    ease: 'power2.in',
    onComplete: () => {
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

  window.addEventListener('scroll', handleSelectorScroll, { passive: true });

  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      if (state.currentView === 'detail') {
        navigateTo('selector');
      } else if (state.currentView === 'selector') {
        navigateTo('hero');
      }
    }
  });
}

renderModelCardsAndHud();
bindGlobalControls();
updateNavActive('hero');
runLoaderAndIntro();
