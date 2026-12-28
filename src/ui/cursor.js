export function initCustomCursor() {
  const ring = document.getElementById('cursor-ring');
  const dot = document.getElementById('cursor-dot');
  if (!ring || !dot) return () => {};

  const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;
  const isMobileViewport = window.matchMedia('(max-width: 768px)').matches;
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');

  if (isCoarsePointer || isMobileViewport || reducedMotionQuery.matches) {
    ring.style.display = 'none';
    dot.style.display = 'none';
    return () => {};
  }

  let targetX = window.innerWidth / 2;
  let targetY = window.innerHeight / 2;
  let currentX = targetX;
  let currentY = targetY;
  let visible = false;
  let rafId = null;

  const interactiveSelector = 'a, button, [role="button"], input, summary, .model-card, .csv-dropzone';

  const setActiveState = (target) => {
    const isInteractive = Boolean(target && target.closest && target.closest(interactiveSelector));
    ring.classList.toggle('is-hovering', isInteractive);
    dot.classList.toggle('is-hovering', isInteractive);
  };

  const onPointerMove = (event) => {
    if (event.pointerType === 'touch') return;
    targetX = event.clientX;
    targetY = event.clientY;
    if (!visible) {
      visible = true;
      document.body.classList.add('has-custom-cursor');
      ring.classList.add('is-visible');
      dot.classList.add('is-visible');
    }
    setActiveState(event.target);
  };

  const onPointerDown = () => {
    ring.classList.add('is-pressed');
  };

  const onPointerUp = () => {
    ring.classList.remove('is-pressed');
  };

  const onPointerLeave = () => {
    visible = false;
    ring.classList.remove('is-visible');
    dot.classList.remove('is-visible');
  };

  const onKeyDown = (event) => {
    if (event.key === 'Tab') {
      ring.classList.remove('is-visible');
      dot.classList.remove('is-visible');
      visible = false;
    }
  };

  const tick = () => {
    currentX += (targetX - currentX) * 0.18;
    currentY += (targetY - currentY) * 0.18;

    dot.style.transform = `translate3d(${targetX}px, ${targetY}px, 0)`;
    ring.style.transform = `translate3d(${currentX}px, ${currentY}px, 0)`;

    rafId = requestAnimationFrame(tick);
  };

  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('pointerdown', onPointerDown, { passive: true });
  window.addEventListener('pointerup', onPointerUp, { passive: true });
  document.addEventListener('mouseleave', onPointerLeave);
  window.addEventListener('keydown', onKeyDown, { passive: true });

  rafId = requestAnimationFrame(tick);

  return () => {
    if (rafId) cancelAnimationFrame(rafId);
    document.body.classList.remove('has-custom-cursor');
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointerup', onPointerUp);
    document.removeEventListener('mouseleave', onPointerLeave);
    window.removeEventListener('keydown', onKeyDown);
  };
}
