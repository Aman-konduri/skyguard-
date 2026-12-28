/**
 * Single shared visual configuration for all particle effects across SkyGuard AI
 * (loader, intro, hero, cursor scatter, click bursts, all 4 model shapes,
 * scroll transitions, model selection flythrough, detail views, fault/correction,
 * and idle drift — on both desktop and mobile).
 */
export const PARTICLE_STYLE = {
  size: {
    perspectiveDesktop: 23.5,
    perspectiveMobile: 25.0,
    scaleDesktop: 1.0,
    scaleMobile: 1.32,
    rangeDesktop: [0.82, 1.85],
    rangeMobile: [1.22, 2.32],
    minPx: 1.5,
    maxPx: 16.0
  },
  colors: {
    cyan: '#6BE8FF',
    ice: '#FFFFFF',
    fault: '#FF4B3E',
    faultHot: '#FF9E8A',
    blue: '#38B6FF'
  },
  opacity: {
    // Open canvas sections (loader, flythrough burst)
    fullDesktop: 0.96,
    fullMobile: 0.78,
    // Sections with text/cards over particles (hero, selector, scroll transitions)
    behindHeroDesktop: 0.88,
    behindHeroMobile: 0.56,
    // Dense detail workspace (cards, KPIs, tables, charts)
    behindDetailDesktop: 0.6,
    behindDetailMobile: 0.4,
    // Click / tap shockwave ring
    shockwaveRing: 0.95
  },
  glow: {
    falloff: 1.35,
    coreHighlight: 0.48,
    energyHighlight: 0.28
  },
  bloom: {
    intensity: 0.52,
    brightnessBoost: 1.38
  }
};
