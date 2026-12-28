function createSeededRandom(seed = 1337) {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

/**
 * Deterministic Fisher-Yates shuffle on XYZ triples so dynamic drawRange
 * throttling thins every particle formation evenly without clipping regions.
 */
function shuffleTriples(arr, seed = 42) {
  const rand = createSeededRandom(seed);
  const count = arr.length / 3;
  for (let i = count - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    const i3 = i * 3;
    const j3 = j * 3;
    const tx = arr[i3];
    const ty = arr[i3 + 1];
    const tz = arr[i3 + 2];
    arr[i3] = arr[j3];
    arr[i3 + 1] = arr[j3 + 1];
    arr[i3 + 2] = arr[j3 + 2];
    arr[j3] = tx;
    arr[j3 + 1] = ty;
    arr[j3 + 2] = tz;
  }
  return arr;
}

/**
 * Wide 3D scatter cloud used for the intro fly-in and morph break-apart vectors.
 */
export function sampleScatterCloud(count) {
  const rand = createSeededRandom(101);
  const positions = new Float32Array(count * 3);

  for (let i = 0; i < count; i += 1) {
    const i3 = i * 3;
    const u = rand() * 2 - 1;
    const theta = rand() * Math.PI * 2;
    const radius = 10 + Math.pow(rand(), 0.55) * 18;
    const s = Math.sqrt(1 - u * u);

    positions[i3] = radius * s * Math.cos(theta) * 1.45;
    positions[i3 + 1] = radius * s * Math.sin(theta) * 0.95;
    positions[i3 + 2] = radius * u * 1.1;
  }

  return shuffleTriples(positions, 102);
}

/**
 * Intro shape: samples "SkyGuard AI" rendered on an offscreen 2D canvas
 * into crisp 3D particle coordinates.
 */
export function sampleTitleText(count, text = 'SkyGuard AI') {
  const rand = createSeededRandom(202);
  const positions = new Float32Array(count * 3);
  const sampled = [];

  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    const width = 1024;
    const height = 240;
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    if (ctx) {
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 132px "Space Grotesk", system-ui, -apple-system, sans-serif';
      ctx.fillText(text, width / 2, height / 2 + 4);

      const imageData = ctx.getImageData(0, 0, width, height).data;
      const step = 2;
      for (let y = 0; y < height; y += step) {
        for (let x = 0; x < width; x += step) {
          const alpha = imageData[(y * width + x) * 4 + 3];
          if (alpha > 110) {
            const nx = (x / width - 0.5) * 16.4;
            const ny = -(y / height - 0.5) * 4.2 + 1.55;
            sampled.push(nx, ny);
          }
        }
      }
    }
  }

  const ambientCount = Math.floor(count * 0.16);
  const textCount = count - ambientCount;

  if (sampled.length >= 20) {
    const totalPixels = sampled.length / 2;
    for (let i = 0; i < textCount; i += 1) {
      const pick = Math.floor(rand() * totalPixels) * 2;
      const i3 = i * 3;
      positions[i3] = sampled[pick] + (rand() - 0.5) * 0.055;
      positions[i3 + 1] = sampled[pick + 1] + (rand() - 0.5) * 0.055;
      positions[i3 + 2] = (rand() - 0.5) * 0.55;
    }
  } else {
    // Fallback luminous atmospheric arc if offscreen canvas is unavailable
    for (let i = 0; i < textCount; i += 1) {
      const i3 = i * 3;
      const t = (i / textCount) * Math.PI * 2;
      const r = 3.5 + rand() * 3.2;
      positions[i3] = Math.cos(t) * r * 1.4;
      positions[i3 + 1] = Math.sin(t) * r * 0.5 + 1.4;
      positions[i3 + 2] = (rand() - 0.5) * 1.2;
    }
  }

  // Soft ambient atmospheric dust halo around the title
  for (let i = textCount; i < count; i += 1) {
    const i3 = i * 3;
    const angle = rand() * Math.PI * 2;
    const r = 5.5 + rand() * 9.5;
    positions[i3] = Math.cos(angle) * r * 1.3;
    positions[i3 + 1] = Math.sin(angle) * r * 0.65;
    positions[i3 + 2] = (rand() - 0.5) * 7.5 - 2.0;
  }

  return shuffleTriples(positions, 203);
}

/**
 * Model 01 — Cyclone Spiral (logarithmic 3-arm hurricane vortex + eye wall)
 */
export function sampleCycloneSpiral(count) {
  const rand = createSeededRandom(303);
  const positions = new Float32Array(count * 3);

  for (let i = 0; i < count; i += 1) {
    const i3 = i * 3;
    const isEyeWall = i < count * 0.14;

    if (isEyeWall) {
      const angle = rand() * Math.PI * 2;
      const r = 1.2 + rand() * 0.48;
      positions[i3] = Math.cos(angle) * r;
      positions[i3 + 1] = Math.sin(angle) * r;
      positions[i3 + 2] = (rand() - 0.5) * 2.2;
    } else {
      const arm = i % 3;
      const t = Math.pow(rand(), 0.72);
      const radius = 1.35 + t * 6.8;
      const spiralAngle = arm * ((Math.PI * 2) / 3) + radius * 0.85 + (rand() - 0.5) * (0.28 + t * 0.52);
      const funnelZ = (1 - t) * 2.4 - 1.1 + (rand() - 0.5) * (0.35 + t * 0.9);

      positions[i3] = Math.cos(spiralAngle) * radius * 1.06;
      positions[i3 + 1] = Math.sin(spiralAngle) * radius * 0.84;
      positions[i3 + 2] = funnelZ;
    }
  }

  return shuffleTriples(positions, 304);
}

/**
 * Model 02 — Warning Triangle (sharp glowing 3D hazard triangle + exclamation mark)
 */
export function sampleWarningTriangle(count) {
  const rand = createSeededRandom(404);
  const positions = new Float32Array(count * 3);

  const verts = [
    [0, 4.9],
    [-5.4, -3.9],
    [5.4, -3.9]
  ];

  const outerCount = Math.floor(count * 0.58);
  const innerRimCount = Math.floor(count * 0.16);
  const barCount = Math.floor(count * 0.18);

  for (let i = 0; i < count; i += 1) {
    const i3 = i * 3;

    if (i < outerCount) {
      // Main thick hazard triangle edges
      const edge = i % 3;
      const [x1, y1] = verts[edge];
      const [x2, y2] = verts[(edge + 1) % 3];
      const t = rand();
      const spread = (rand() - 0.5) * 0.42;
      positions[i3] = x1 + (x2 - x1) * t + spread;
      positions[i3 + 1] = y1 + (y2 - y1) * t + (rand() - 0.5) * 0.36;
      positions[i3 + 2] = (rand() - 0.5) * 0.9;
    } else if (i < outerCount + innerRimCount) {
      // Secondary concentric warning bezel
      const edge = i % 3;
      const scale = 0.78;
      const [x1, y1] = verts[edge];
      const [x2, y2] = verts[(edge + 1) % 3];
      const t = rand();
      positions[i3] = (x1 + (x2 - x1) * t) * scale + (rand() - 0.5) * 0.16;
      positions[i3 + 1] = (y1 + (y2 - y1) * t) * scale - 0.15 + (rand() - 0.5) * 0.16;
      positions[i3 + 2] = (rand() - 0.5) * 0.45;
    } else if (i < outerCount + innerRimCount + barCount) {
      // Exclamation vertical stem
      const h = rand();
      const halfWidth = 0.22 + h * 0.16;
      positions[i3] = (rand() * 2 - 1) * halfWidth;
      positions[i3 + 1] = -0.95 + h * 3.35;
      positions[i3 + 2] = (rand() - 0.5) * 0.65;
    } else {
      // Exclamation bottom dot
      const angle = rand() * Math.PI * 2;
      const r = Math.sqrt(rand()) * 0.48;
      positions[i3] = Math.cos(angle) * r;
      positions[i3 + 1] = -2.25 + Math.sin(angle) * r;
      positions[i3 + 2] = (rand() - 0.5) * 0.65;
    }
  }

  return shuffleTriples(positions, 405);
}

/**
 * Model 03 — Sensor Chip (square IC package, silicon core traces, and pins on all 4 sides)
 */
export function sampleSensorChip(count) {
  const rand = createSeededRandom(505);
  const positions = new Float32Array(count * 3);

  const halfOuter = 3.55;
  const halfInner = 1.95;
  const pinsPerSide = 8;

  const frameCount = Math.floor(count * 0.36);
  const coreCount = Math.floor(count * 0.28);
  const traceCount = Math.floor(count * 0.16);

  for (let i = 0; i < count; i += 1) {
    const i3 = i * 3;

    if (i < frameCount) {
      // Outer IC package square frame
      const side = i % 4;
      const t = (rand() * 2 - 1) * halfOuter;
      const band = (rand() - 0.5) * 0.34;
      if (side === 0) {
        positions[i3] = t;
        positions[i3 + 1] = halfOuter + band;
      } else if (side === 1) {
        positions[i3] = t;
        positions[i3 + 1] = -halfOuter + band;
      } else if (side === 2) {
        positions[i3] = -halfOuter + band;
        positions[i3 + 1] = t;
      } else {
        positions[i3] = halfOuter + band;
        positions[i3 + 1] = t;
      }
      positions[i3 + 2] = (rand() - 0.5) * 0.7;
    } else if (i < frameCount + coreCount) {
      // Inner silicon sensor die grid
      const gx = (rand() * 2 - 1) * halfInner;
      const gy = (rand() * 2 - 1) * halfInner;
      const snap = rand() < 0.55;
      positions[i3] = snap ? Math.round(gx * 2.2) / 2.2 + (rand() - 0.5) * 0.08 : gx;
      positions[i3 + 1] = snap ? gy : Math.round(gy * 2.2) / 2.2 + (rand() - 0.5) * 0.08;
      positions[i3 + 2] = 0.25 + (rand() - 0.5) * 0.35;
    } else if (i < frameCount + coreCount + traceCount) {
      // Diagonal bus traces connecting core to outer package
      const corner = i % 4;
      const sx = corner === 0 || corner === 3 ? 1 : -1;
      const sy = corner < 2 ? 1 : -1;
      const d = halfInner + rand() * (halfOuter - halfInner);
      positions[i3] = sx * d + (rand() - 0.5) * 0.14;
      positions[i3 + 1] = sy * d + (rand() - 0.5) * 0.14;
      positions[i3 + 2] = (rand() - 0.5) * 0.3;
    } else {
      // 32 metallic IC pins extending outward on all 4 sides
      const side = i % 4;
      const pinIndex = Math.floor(rand() * pinsPerSide);
      const pinPos = -2.65 + (pinIndex / (pinsPerSide - 1)) * 5.3;
      const pinReach = halfOuter + 0.15 + rand() * 1.45;
      const pinWidth = (rand() - 0.5) * 0.16;

      if (side === 0) {
        positions[i3] = pinPos + pinWidth;
        positions[i3 + 1] = pinReach;
      } else if (side === 1) {
        positions[i3] = pinPos + pinWidth;
        positions[i3 + 1] = -pinReach;
      } else if (side === 2) {
        positions[i3] = -pinReach;
        positions[i3 + 1] = pinPos + pinWidth;
      } else {
        positions[i3] = pinReach;
        positions[i3 + 1] = pinPos + pinWidth;
      }
      positions[i3 + 2] = (rand() - 0.5) * 0.38;
    }
  }

  return shuffleTriples(positions, 506);
}

/**
 * Model 04 — DNA-Like Repair Helix (tilted double helix + connecting base-pair rungs)
 */
export function sampleRepairHelix(count) {
  const rand = createSeededRandom(606);
  const positions = new Float32Array(count * 3);

  const strandCount = Math.floor(count * 0.74);
  const rungSteps = 22;
  const tilt = 0.28; // subtle diagonal heroic tilt
  const cosT = Math.cos(tilt);
  const sinT = Math.sin(tilt);

  for (let i = 0; i < count; i += 1) {
    const i3 = i * 3;
    let lx;
    let ly;
    let lz;

    if (i < strandCount) {
      const strand = i % 2;
      const u = rand() * 2 - 1; // -1..1 along helix axis
      const y = u * 5.6;
      const angle = u * Math.PI * 3.1 + strand * Math.PI;
      const radius = 2.05 + (rand() - 0.5) * 0.28;

      lx = Math.cos(angle) * radius;
      ly = y + (rand() - 0.5) * 0.18;
      lz = Math.sin(angle) * radius;
    } else {
      // Base-pair repair bridges joining the two strands
      const rungIdx = Math.floor(rand() * rungSteps);
      const u = -0.92 + (rungIdx / (rungSteps - 1)) * 1.84;
      const y = u * 5.6;
      const angle = u * Math.PI * 3.1;
      const radius = 2.0;

      const xA = Math.cos(angle) * radius;
      const zA = Math.sin(angle) * radius;
      const xB = Math.cos(angle + Math.PI) * radius;
      const zB = Math.sin(angle + Math.PI) * radius;
      const bridgeT = rand();

      lx = xA + (xB - xA) * bridgeT + (rand() - 0.5) * 0.1;
      ly = y + (rand() - 0.5) * 0.14;
      lz = zA + (zB - zA) * bridgeT + (rand() - 0.5) * 0.1;
    }

    // Apply subtle tilt
    positions[i3] = lx * cosT - ly * sinT;
    positions[i3 + 1] = lx * sinT + ly * cosT;
    positions[i3 + 2] = lz;
  }

  return shuffleTriples(positions, 607);
}

/**
 * HIMAWARI transition ring — annular orbital band around the center scan reticle
 */
export function sampleHimawariRing(count) {
  const rand = createSeededRandom(707);
  const positions = new Float32Array(count * 3);

  for (let i = 0; i < count; i += 1) {
    const i3 = i * 3;
    const angle = rand() * Math.PI * 2;
    const band = (rand() + rand()) * 0.5; // organically dense annular band
    const radius = 1.95 + band * 2.95;

    positions[i3] = Math.cos(angle) * radius;
    positions[i3 + 1] = Math.sin(angle) * radius * 0.96;
    positions[i3 + 2] = (rand() - 0.5) * 0.45;
  }

  return shuffleTriples(positions, 708);
}
