const STORAGE_KEY = 'skyguard-theme';
const listeners = new Set();

function getSavedTheme() {
  try {
    const val = window.localStorage.getItem(STORAGE_KEY);
    return val === 'light' || val === 'dark' ? val : null;
  } catch {
    return null;
  }
}

function saveTheme(theme) {
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    // Ignore storage quota / private-mode restrictions
  }
}

function getSystemTheme() {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function getTheme() {
  const attr = document.documentElement.dataset.theme;
  if (attr === 'light' || attr === 'dark') return attr;
  return getSavedTheme() || getSystemTheme();
}

/**
 * Reads all theme color variables directly from live CSS custom properties
 * so Three.js particles and Chart.js share the exact same palette as CSS.
 */
export function readThemeColors() {
  const styles = getComputedStyle(document.documentElement);
  const read = (name, fallback) => {
    const value = styles.getPropertyValue(name).trim();
    return value || fallback;
  };

  const isLight = getTheme() === 'light';

  return {
    theme: isLight ? 'light' : 'dark',
    isLight,
    bg: read('--bg', isLight ? '#F4F2EC' : '#05070A'),
    text: read('--text', isLight ? '#14181F' : '#F2F5F7'),
    textMuted: read('--text-muted', isLight ? '#4A5563' : 'rgba(242, 245, 247, 0.74)'),
    accent: read('--accent', isLight ? '#0B6E99' : '#5CE1FF'),
    alert: read('--alert', isLight ? '#C2410C' : '#FF6B5C'),
    particles: {
      primary: read('--particle-primary', isLight ? '#059669' : '#6BE8FF'),
      secondary: read('--particle-secondary', isLight ? '#065F46' : '#FFFFFF'),
      highlight: read('--particle-highlight', isLight ? '#10B981' : '#FFFFFF'),
      fault: read('--particle-fault', isLight ? '#C2410C' : '#FF4B3E'),
      faultHot: read('--particle-fault-hot', isLight ? '#EA580C' : '#FF9E8A'),
      settled: read('--particle-settled', isLight ? '#10B981' : '#38B6FF')
    },
    chart: {
      line: read('--chart-line', isLight ? '#0B6E99' : '#5CE1FF'),
      fillTop: read('--chart-fill-top', isLight ? 'rgba(11, 110, 153, 0.18)' : 'rgba(92, 225, 255, 0.24)'),
      fillBottom: read('--chart-fill-bottom', isLight ? 'rgba(11, 110, 153, 0.0)' : 'rgba(92, 225, 255, 0.0)'),
      alert: read('--chart-alert', isLight ? '#C2410C' : '#FF6B5C'),
      alertFill: read('--chart-alert-fill', isLight ? 'rgba(194, 65, 12, 0.08)' : 'rgba(255, 107, 92, 0.08)'),
      alertSoft: read('--chart-alert-soft', isLight ? 'rgba(194, 65, 12, 0.45)' : 'rgba(255, 107, 92, 0.45)'),
      grid: read('--chart-grid', isLight ? 'rgba(20, 24, 31, 0.08)' : 'rgba(242, 245, 247, 0.06)'),
      tick: read('--chart-tick', isLight ? '#4A5563' : 'rgba(242, 245, 247, 0.68)'),
      tickMobile: read('--chart-tick-mobile', isLight ? '#14181F' : 'rgba(242, 245, 247, 0.82)'),
      legend: read('--chart-legend', isLight ? '#14181F' : '#F2F5F7'),
      tooltipBg: read('--chart-tooltip-bg', isLight ? 'rgba(251, 250, 246, 0.96)' : 'rgba(8, 12, 18, 0.94)'),
      tooltipTitle: read('--chart-tooltip-title', isLight ? '#14181F' : '#F2F5F7'),
      tooltipBody: read('--chart-tooltip-body', isLight ? '#4A5563' : '#D6E2EC'),
      tooltipBorder: read('--chart-tooltip-border', isLight ? '#DDD8CC' : 'rgba(92, 225, 255, 0.3)'),
      pointBorder: read('--chart-point-border', isLight ? '#FBFAF6' : '#05070A'),
      anomalyPointBorder: read('--chart-anomaly-border', isLight ? '#FBFAF6' : '#F2F5F7')
    }
  };
}

function updateToggleButton(theme) {
  const btn = document.getElementById('theme-toggle-btn');
  if (!btn) return;
  const isLight = theme === 'light';
  btn.setAttribute('aria-pressed', String(isLight));
  btn.setAttribute('aria-label', isLight ? 'Switch to dark mode' : 'Switch to light mode');
  btn.title = isLight ? 'Switch to dark mode' : 'Switch to light mode';
}

function updateMetaThemeColor(theme) {
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', theme === 'light' ? '#F4F2EC' : '#05070A');
  }
}

export function applyTheme(theme, { persist = false } = {}) {
  const normalized = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = normalized;
  if (persist) {
    saveTheme(normalized);
  }
  updateToggleButton(normalized);
  updateMetaThemeColor(normalized);

  const tokens = readThemeColors();
  listeners.forEach((fn) => fn(normalized, tokens));
  return tokens;
}

export function toggleTheme() {
  const next = getTheme() === 'light' ? 'dark' : 'light';
  return applyTheme(next, { persist: true });
}

export function subscribeTheme(callback) {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export function initTheme() {
  const initial = getSavedTheme() || getSystemTheme();
  applyTheme(initial, { persist: false });

  const btn = document.getElementById('theme-toggle-btn');
  if (btn) {
    btn.addEventListener('click', () => {
      toggleTheme();
    });
  }

  // Follow device theme changes unless the user has explicitly saved a preference
  if (window.matchMedia) {
    const schemeQuery = window.matchMedia('(prefers-color-scheme: light)');
    const onSchemeChange = (event) => {
      if (!getSavedTheme()) {
        applyTheme(event.matches ? 'light' : 'dark', { persist: false });
      }
    };
    if (schemeQuery.addEventListener) {
      schemeQuery.addEventListener('change', onSchemeChange);
    }
  }

  return readThemeColors();
}
