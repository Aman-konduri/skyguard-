import {
  Chart,
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Filler,
  Tooltip,
  Legend
} from 'chart.js';

Chart.register(
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  CategoryScale,
  Filler,
  Tooltip,
  Legend
);

const METRIC_META = {
  temperature: { label: 'Temperature', unit: '°C' },
  pressure: { label: 'Pressure', unit: 'hPa' },
  humidity: { label: 'Relative Humidity', unit: '%' }
};

function formatTimestamps(timestamps) {
  if (!timestamps.length) return [];
  const firstDay = timestamps[0].slice(0, 10);
  const spansMultipleDays = timestamps.some((ts) => ts.slice(0, 10) !== firstDay);

  return timestamps.map((ts) => {
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return ts;
    const hh = String(d.getUTCHours()).padStart(2, '0');
    const mm = String(d.getUTCMinutes()).padStart(2, '0');
    if (spansMultipleDays) {
      const month = d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' });
      const day = String(d.getUTCDate()).padStart(2, '0');
      return `${month} ${day} ${hh}:${mm}`;
    }
    return `${hh}:${mm}`;
  });
}

function buildProgressiveLineAnimation(pointCount, reducedMotion) {
  if (reducedMotion || pointCount < 2) {
    return false;
  }

  const totalDuration = 880;
  const delayBetweenPoints = totalDuration / pointCount;

  const previousY = (ctx) => {
    if (ctx.index === 0) {
      return ctx.chart.scales.y.getPixelForValue(100);
    }
    const meta = ctx.chart.getDatasetMeta(ctx.datasetIndex);
    const prev = meta && meta.data && meta.data[ctx.index - 1];
    return prev ? prev.getProps(['y'], true).y : ctx.chart.scales.y.getPixelForValue(0);
  };

  return {
    x: {
      type: 'number',
      easing: 'linear',
      duration: delayBetweenPoints,
      from: NaN,
      delay(ctx) {
        if (ctx.type !== 'data' || ctx.xStarted) return 0;
        ctx.xStarted = true;
        return ctx.index * delayBetweenPoints;
      }
    },
    y: {
      type: 'number',
      easing: 'linear',
      duration: delayBetweenPoints,
      from: previousY,
      delay(ctx) {
        if (ctx.type !== 'data' || ctx.yStarted) return 0;
        ctx.yStarted = true;
        return ctx.index * delayBetweenPoints;
      }
    }
  };
}

export class TelemetryChartManager {
  constructor(canvas) {
    this.canvas = canvas;
    this.chart = null;
    this.onOrientationResize = () => {
      if (!window.matchMedia('(max-width: 768px)').matches || !this.chart) return;
      setTimeout(() => {
        if (this.chart) this.chart.resize();
      }, 180);
    };
    window.addEventListener('orientationchange', this.onOrientationResize, { passive: true });
  }

  render({ rows, metric = 'temperature', result = null, modelId = null }) {
    if (!this.canvas || !rows || !rows.length) return;

    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;

    if (this.chart) {
      this.chart.destroy();
      this.chart = null;
    }

    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const isMobile = window.matchMedia('(max-width: 768px)').matches;
    const meta = METRIC_META[metric] || METRIC_META.temperature;
    const labels = formatTimestamps(rows.map((r) => r.timestamp));

    const cyanFill = ctx.createLinearGradient(0, 0, 0, 280);
    cyanFill.addColorStop(0, 'rgba(92, 225, 255, 0.24)');
    cyanFill.addColorStop(1, 'rgba(92, 225, 255, 0.0)');

    const datasets = [];

    if (modelId === 'imputation' && result && result.original && result.corrected) {
      const origSeries = result.original[metric] || [];
      const corrSeries = result.corrected[metric] || [];
      const imputedSet = new Set((result.imputed_indices && result.imputed_indices[metric]) || []);

      datasets.push({
        label: `Original ${meta.label} (${meta.unit})`,
        data: origSeries,
        borderColor: '#FF6B5C',
        backgroundColor: 'rgba(255, 107, 92, 0.08)',
        borderWidth: 2,
        borderDash: [6, 4],
        tension: 0.26,
        spanGaps: false,
        pointRadius: origSeries.map((_, idx) => (imputedSet.has(idx) ? 5 : 2)),
        pointHoverRadius: 6,
        pointBackgroundColor: origSeries.map((_, idx) => (imputedSet.has(idx) ? '#FF6B5C' : 'rgba(255, 107, 92, 0.45)')),
        pointBorderColor: '#05070A',
        pointBorderWidth: 1.5
      });

      datasets.push({
        label: `Corrected ${meta.label} (${meta.unit})`,
        data: corrSeries,
        borderColor: '#5CE1FF',
        backgroundColor: cyanFill,
        fill: true,
        borderWidth: 2.4,
        tension: 0.3,
        spanGaps: true,
        pointRadius: corrSeries.map((_, idx) => (imputedSet.has(idx) ? 4.5 : 2)),
        pointHoverRadius: 6,
        pointBackgroundColor: corrSeries.map((_, idx) => (imputedSet.has(idx) ? '#5CE1FF' : '#05070A')),
        pointBorderColor: '#5CE1FF',
        pointBorderWidth: 1.6
      });
    } else {
      const values = rows.map((r) => r[metric]);
      const anomalySet = new Set((result && result.anomalous_indices) || []);

      datasets.push({
        label: `${meta.label} (${meta.unit})`,
        data: values,
        borderColor: '#5CE1FF',
        backgroundColor: cyanFill,
        fill: true,
        borderWidth: 2.3,
        tension: 0.28,
        spanGaps: false,
        pointRadius: values.map((_, idx) => (anomalySet.has(idx) ? 5.5 : 2.5)),
        pointHoverRadius: 7,
        pointBackgroundColor: values.map((_, idx) => (anomalySet.has(idx) ? '#FF6B5C' : '#5CE1FF')),
        pointBorderColor: values.map((_, idx) => (anomalySet.has(idx) ? '#F2F5F7' : '#05070A')),
        pointBorderWidth: values.map((_, idx) => (anomalySet.has(idx) ? 2 : 1.2))
      });
    }

    const progressiveAnim = buildProgressiveLineAnimation(labels.length, reducedMotion);

    this.chart = new Chart(ctx, {
      type: 'line',
      data: {
        labels,
        datasets
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: reducedMotion ? false : undefined,
        animations: progressiveAnim || undefined,
        interaction: {
          mode: 'index',
          intersect: false
        },
        plugins: {
          legend: {
            display: datasets.length > 1,
            position: 'top',
            align: isMobile ? 'start' : 'end',
            labels: {
              color: '#F2F5F7',
              usePointStyle: true,
              pointStyle: 'circle',
              boxWidth: 8,
              padding: isMobile ? 10 : 16,
              font: {
                family: "'Space Grotesk', system-ui, sans-serif",
                size: isMobile ? 12 : 12,
                weight: '500'
              }
            }
          },
          tooltip: {
            backgroundColor: 'rgba(8, 12, 18, 0.94)',
            titleColor: '#F2F5F7',
            bodyColor: '#D6E2EC',
            borderColor: 'rgba(92, 225, 255, 0.3)',
            borderWidth: 1,
            padding: 12,
            cornerRadius: 10,
            titleFont: {
              family: "'Space Grotesk', system-ui, sans-serif",
              size: 12,
              weight: '600'
            },
            bodyFont: {
              family: "'Space Grotesk', system-ui, sans-serif",
              size: 12
            },
            callbacks: {
              label: (context) => {
                const rawVal = context.parsed.y;
                if (rawVal === null || rawVal === undefined) {
                  return `${context.dataset.label}: missing`;
                }
                return `${context.dataset.label}: ${rawVal} ${meta.unit}`;
              }
            }
          }
        },
        scales: {
          x: {
            grid: {
              color: 'rgba(242, 245, 247, 0.05)',
              drawBorder: false
            },
            ticks: {
              color: isMobile ? 'rgba(242, 245, 247, 0.78)' : 'rgba(242, 245, 247, 0.58)',
              maxRotation: 0,
              autoSkip: true,
              maxTicksLimit: isMobile ? (window.innerWidth <= 430 ? 4 : 5) : 7,
              font: {
                family: "'Space Grotesk', system-ui, sans-serif",
                size: isMobile ? 12 : 11
              }
            }
          },
          y: {
            grid: {
              color: 'rgba(242, 245, 247, 0.07)',
              drawBorder: false
            },
            ticks: {
              color: isMobile ? 'rgba(242, 245, 247, 0.82)' : 'rgba(242, 245, 247, 0.68)',
              maxTicksLimit: isMobile ? 5 : undefined,
              font: {
                family: "'Space Grotesk', system-ui, sans-serif",
                size: isMobile ? 12 : 11
              },
              callback: (val) => `${val}${meta.unit === '%' ? '%' : ''}`
            }
          }
        }
      }
    });
  }

  destroy() {
    if (this.chart) {
      this.chart.destroy();
      this.chart = null;
    }
  }
}
