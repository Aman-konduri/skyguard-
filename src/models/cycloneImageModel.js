function loadImageFromInput(image) {
  return new Promise((resolve, reject) => {
    if (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement) {
      if (image.complete && image.naturalWidth > 0) {
        resolve(image);
        return;
      }
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not decode image element.'));
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    let objectUrl = null;

    img.onload = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode satellite frame image.'));
    };

    if (typeof image === 'string') {
      img.src = image;
    } else if (image instanceof Blob) {
      objectUrl = URL.createObjectURL(image);
      img.src = objectUrl;
    } else {
      reject(new Error('Unsupported image input. Pass a File, Blob, Image, or data URL.'));
    }
  });
}

function analyzeFramePixels(img) {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { cloudRatio: 0.42, eyeContrast: 0.35, radialSymmetry: 0.55, signal: 78 };
  }

  ctx.drawImage(img, 0, 0, size, size);
  const data = ctx.getImageData(0, 0, size, size).data;

  const half = size / 2;
  let brightPixels = 0;
  let coreSum = 0;
  let coreCount = 0;
  let ringSum = 0;
  let ringCount = 0;
  let outerSum = 0;
  let outerCount = 0;
  let lumSum = 0;
  let lumSqSum = 0;

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const lum = (0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]) / 255;
      lumSum += lum;
      lumSqSum += lum * lum;
      if (lum > 0.56) brightPixels += 1;

      const r = Math.hypot(x - half, y - half) / half;
      if (r < 0.18) {
        coreSum += lum;
        coreCount += 1;
      } else if (r < 0.58) {
        ringSum += lum;
        ringCount += 1;
      } else if (r < 0.95) {
        outerSum += lum;
        outerCount += 1;
      }
    }
  }

  const total = size * size;
  const mean = lumSum / total;
  const variance = Math.max(0, lumSqSum / total - mean * mean);
  const std = Math.sqrt(variance);

  const cloudRatio = brightPixels / total;
  const coreMean = coreSum / Math.max(1, coreCount);
  const ringMean = ringSum / Math.max(1, ringCount);
  const outerMean = outerSum / Math.max(1, outerCount);

  // Classic infrared satellite cyclone signature: bright dense eyewall ring surrounding a darker eye or central dense overcast
  const eyeWallDip = Math.max(0, ringMean - coreMean);
  const ringOverOuter = Math.max(0, ringMean - outerMean);
  const signal = Math.round(Math.min(99, Math.max(64, 68 + std * 95 + cloudRatio * 18)));

  return {
    cloudRatio,
    eyeWallDip,
    ringOverOuter,
    std,
    signal
  };
}

/**
 * HIMAWARI Satellite Frame Cyclone Model — predict(image)
 * Replace this body with your vision model API / ONNX / TF.js inference call when ready.
 * Accepts a File, Blob, HTMLImageElement, or data URL and returns structured JSON.
 */
export async function predict(image) {
  const start = performance.now();
  const img = await loadImageFromInput(image);
  const features = analyzeFramePixels(img);

  // Minimum cinematic scan window so the inward orbital swirl reads clearly
  const elapsed = performance.now() - start;
  const remaining = Math.max(0, 1250 - elapsed);
  if (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, remaining));
  }

  const score =
    features.cloudRatio * 0.44 +
    Math.min(1, features.eyeWallDip * 4.2) * 0.24 +
    Math.min(1, features.ringOverOuter * 3.4) * 0.2 +
    Math.min(1, features.std * 2.2) * 0.12;

  const probability = Math.round(Math.max(0.08, Math.min(0.97, score * 1.38)) * 1000) / 1000;
  const pct = Math.round(probability * 100);

  let verdict;
  let genuineEvent;
  if (probability >= 0.58) {
    verdict = `CYCLONE CORE · ${pct}%`;
    genuineEvent = true;
  } else if (probability >= 0.36) {
    verdict = `DISTURBANCE · ${pct}%`;
    genuineEvent = false;
  } else {
    verdict = `CLEAR SECTOR · ${pct}%`;
    genuineEvent = false;
  }

  return {
    mode: 'Demo',
    model: 'himawari-cyclone',
    verdict,
    probability,
    genuine_event: genuineEvent,
    signal: features.signal,
    cloud_density_pct: Math.round(features.cloudRatio * 100)
  };
}
