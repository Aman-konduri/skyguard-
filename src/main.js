import './styles.css';
import gsap from 'gsap';
import { MODELS, getModelById } from './config/models.js';
import { ParticleStorm } from './scene/ParticleStorm.js';
import { initCustomCursor } from './ui/cursor.js';
import { DetailViewController } from './ui/detailView.js';

const state = {
  currentView: 'hero',
  activeModelId: null,
  transitioning: false
};

const views = {
  hero: document.getElementById('view-hero'),
  selector: document.getElementById('view-selector'),
  detail: document.getElementById('view-detail')
};

const navHeroBtn = document.getElementById('nav-hero-btn');
const navModelsBtn = document.getElementById('nav-models-btn');
const brandHomeBtn = document.getElementById('brand-home-btn');
const exploreBtn = document.getElementById('explore-models-btn');
const cardsGrid = document.getElementById('model-cards-grid');

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const storm = new ParticleStorm(document.getElementById('scene-container'), MODELS);
initCustomCursor();

const detailController = new DetailViewController({
  onBack: () => navigateTo('selector'),
  onAlertStateChange: (isAlert) => {
    storm.setAlertTint(isAlert ? 0.52 : 0.1, 0.75);
  }
});

function renderModelCards() {
  cardsGrid.innerHTML = MODELS.map(
    (model) => `
      <div class="model-card-slot" role="listitem">
        <button
          type="button"
          class="model-card ${model.accent === 'alert' ? 'is-alert-accent' : ''}"
          data-model-id="${model.id}"
          aria-label="Open ${model.name} model"
        >
          <div class="model-card-top">
            <span class="model-card-code">${model.code}</span>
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

  cardsGrid.querySelectorAll('.model-card').forEach((card) => {
    const id = card.dataset.modelId;
    card.addEventListener('pointerenter', () => storm.setHoveredModel(id));
    card.addEventListener('pointerleave', () => storm.setHoveredModel(null));
    card.addEventListener('focus', () => storm.setHoveredModel(id));
    card.addEventListener('blur', () => storm.setHoveredModel(null));
    card.addEventListener('click', () => openModelDetail(id));
  });
}

function updateNavActive(viewName) {
  navHeroBtn.classList.toggle('is-active', viewName === 'hero');
  navModelsBtn.classList.toggle('is-active', viewName === 'selector' || viewName === 'detail');
}

function focusViewHeading(viewName) {
  const focusMap = {
    hero: document.getElementById('explore-models-btn'),
    selector: cardsGrid.querySelector('.model-card'),
    detail: document.getElementById('detail-back-btn')
  };
  const target = focusMap[viewName];
  if (target) {
    target.focus({ preventScroll: true });
  }
}

function switchView(nextView, { delayReveal = 0 } = {}) {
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
    focusViewHeading(nextView);
    return;
  }

  state.transitioning = true;
  gsap.to(prevEl, {
    opacity: 0,
    y: -14,
    duration: 0.28,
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
        { opacity: 0, y: 20 },
        {
          opacity: 1,
          y: 0,
          delay: delayReveal,
          duration: 0.45,
          ease: 'power3.out',
          clearProps: 'transform,opacity',
          onComplete: () => {
            state.transitioning = false;
            focusViewHeading(nextView);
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
    storm.setHoveredModel(null);
    storm.setViewPreset('hero');
    switchView('hero');
  } else if (viewName === 'selector') {
    state.activeModelId = null;
    storm.setHoveredModel(null);
    storm.setViewPreset('selector');
    switchView('selector');
  }
}

function openModelDetail(modelId) {
  if (state.transitioning) return;
  const model = getModelById(modelId);
  if (!model) return;

  state.activeModelId = model.id;
  storm.focusModel(model);
  detailController.openModel(model);

  // Brief pause while the 1s camera swoop accelerates toward the chosen 3D model cluster
  switchView('detail', { delayReveal: reducedMotion() ? 0 : 0.28 });
}

function runLoaderSequence() {
  const loader = document.getElementById('app-loader');
  const bar = document.getElementById('loader-bar-fill');
  if (!loader) return;

  if (reducedMotion()) {
    loader.remove();
    return;
  }

  gsap.to(bar, {
    scaleX: 1,
    duration: 0.55,
    ease: 'power2.inOut',
    onComplete: () => {
      gsap.to(loader, {
        opacity: 0,
        duration: 0.35,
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

renderModelCards();
bindGlobalControls();
updateNavActive('hero');
runLoaderSequence();
