import gsap from 'gsap';

const isReducedMotion = () =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const isCoarsePointer = () =>
  typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;

const isMobileViewport = () =>
  typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches;

/**
 * Splits a heading into accessible word/letter spans and reveals letters sequentially.
 */
export function revealHeadingLetters(element, { delay = 0, stagger = 0.026 } = {}) {
  if (!element) return;
  const rawText = (element.dataset.originalText || element.textContent || '').trim();
  if (!rawText) return;
  element.dataset.originalText = rawText;
  element.setAttribute('aria-label', rawText);

  if (isReducedMotion()) {
    element.textContent = rawText;
    return;
  }

  const words = rawText.split(/\s+/);
  element.innerHTML = words
    .map((word) => {
      const letters = [...word]
        .map((ch) => `<span class="split-char" aria-hidden="true">${ch === ' ' ? '&nbsp;' : ch}</span>`)
        .join('');
      return `<span class="split-word" aria-hidden="true">${letters}</span>`;
    })
    .join('<span class="split-space" aria-hidden="true"> </span>');

  const chars = element.querySelectorAll('.split-char');
  gsap.killTweensOf(chars);
  gsap.fromTo(
    chars,
    { y: 24, opacity: 0, rotateX: -32 },
    {
      y: 0,
      opacity: 1,
      rotateX: 0,
      delay,
      duration: 0.56,
      stagger,
      ease: 'power3.out',
      clearProps: 'transform'
    }
  );
}

/**
 * Attaches smooth magnetic pull + elastic snapback to buttons on fine-pointer desktops,
 * and replaces hover with tactile tap feedback on mobile (<= 768px).
 */
export function bindMagneticButtons(root = document) {
  if (isReducedMotion()) return;

  if (isMobileViewport()) {
    const tapTargets = root.querySelectorAll('.btn, .sample-pill, .selector-dot-btn, .model-card, .metric-tab');
    tapTargets.forEach((el) => {
      if (el.dataset.tapBound === 'true') return;
      el.dataset.tapBound = 'true';

      const press = () => {
        if (el.disabled) return;
        el.classList.add('is-tapped');
        gsap.to(el, { scale: 0.97, duration: 0.12, ease: 'power2.out', overwrite: 'auto' });
      };

      const release = () => {
        el.classList.remove('is-tapped');
        gsap.to(el, { scale: 1, duration: 0.35, ease: 'elastic.out(1, 0.5)', overwrite: 'auto', clearProps: 'transform' });
      };

      el.addEventListener('touchstart', press, { passive: true });
      el.addEventListener('touchend', release, { passive: true });
      el.addEventListener('touchcancel', release, { passive: true });
    });
    return;
  }

  if (isCoarsePointer()) return;

  const buttons = root.querySelectorAll('.btn, .sample-pill, .shape-step-btn');
  buttons.forEach((btn) => {
    if (btn.dataset.magneticBound === 'true') return;
    btn.dataset.magneticBound = 'true';

    const strength = btn.classList.contains('btn-lg') ? 0.28 : 0.2;

    btn.addEventListener('pointermove', (event) => {
      if (event.pointerType === 'touch' || btn.disabled) return;
      const rect = btn.getBoundingClientRect();
      const dx = (event.clientX - (rect.left + rect.width / 2)) * strength;
      const dy = (event.clientY - (rect.top + rect.height / 2)) * strength;
      gsap.to(btn, {
        x: Math.max(-14, Math.min(14, dx)),
        y: Math.max(-10, Math.min(10, dy)),
        duration: 0.24,
        ease: 'power2.out',
        overwrite: 'auto'
      });
    });

    btn.addEventListener('pointerleave', () => {
      gsap.to(btn, {
        x: 0,
        y: 0,
        duration: 0.55,
        ease: 'elastic.out(1, 0.42)',
        overwrite: 'auto'
      });
    });
  });
}

/**
 * Slides cards in sequentially one after another.
 */
export function animateCardsStagger(cards) {
  const list = Array.from(cards || []);
  if (!list.length) return;

  if (isReducedMotion()) {
    gsap.set(list, { opacity: 1, y: 0 });
    return;
  }

  gsap.killTweensOf(list);
  gsap.fromTo(
    list,
    { y: 38, opacity: 0, scale: 0.97 },
    {
      y: 0,
      opacity: 1,
      scale: 1,
      duration: 0.62,
      stagger: 0.11,
      ease: 'power3.out',
      clearProps: 'transform,opacity'
    }
  );
}

/**
 * Counts up any numeric KPI readout smoothly from 0 to target value.
 */
export function animateCountUp(container) {
  if (!container) return;
  const targets = container.querySelectorAll('[data-countup]');

  targets.forEach((el) => {
    const endVal = Number(el.dataset.countup);
    if (!Number.isFinite(endVal)) return;
    const decimals = Number(el.dataset.decimals || 0);
    const suffix = el.dataset.suffix || '';
    const prefix = el.dataset.prefix || '';

    const format = (num) => `${prefix}${num.toFixed(decimals)}${suffix}`;

    if (isReducedMotion()) {
      el.textContent = format(endVal);
      return;
    }

    const proxy = { value: 0 };
    gsap.to(proxy, {
      value: endVal,
      duration: 0.78,
      ease: 'power3.out',
      onUpdate: () => {
        el.textContent = format(proxy.value);
      },
      onComplete: () => {
        el.textContent = format(endVal);
      }
    });
  });
}
