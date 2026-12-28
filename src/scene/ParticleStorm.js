import * as THREE from 'three';
import gsap from 'gsap';
import {
  sampleScatterCloud,
  sampleTitleText,
  sampleCycloneSpiral,
  sampleWarningTriangle,
  sampleSensorChip,
  sampleRepairHelix,
  sampleHimawariRing
} from './shapeGenerators.js';
import { PARTICLE_STYLE } from '../config/particleStyle.js';
import { readThemeColors } from '../ui/theme.js';

// Adjust this single value (in screen pixels) to change the cursor particle scatter radius
export const CURSOR_SCATTER_RADIUS_PX = 135;

const PARTICLE_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform float uMorphProgress;
  uniform float uBreakAmount;
  uniform float uFlyBurst;
  uniform float uMotionScale;
  uniform float uPointSizeScale;
  uniform float uPerspectiveSize;
  uniform float uMinPointPx;
  uniform float uMaxPointPx;

  uniform vec3 uMouseWorld;
  uniform vec2 uMouseVel;
  uniform float uCursorActive;
  uniform float uCursorRadius;

  uniform vec3 uShockOrigin;
  uniform float uShockProgress;
  uniform float uShockStrength;

  uniform float uJitter;
  uniform float uShapeSpin;
  uniform float uSpinMode;
  uniform vec3 uShapeOffset;
  uniform float uShapeScale;
  uniform float uSwirlAmount;
  uniform float uTunnelMode;
  uniform float uScrollVelocity;
  uniform float uScrollAngle;

  attribute vec3 aPosFrom;
  attribute vec3 aPosTo;
  attribute vec3 aScatter;
  attribute float aSeed;
  attribute float aSize;

  varying float vSeed;
  varying float vEnergy;
  varying float vDepth;
  varying vec2 vStretchDir;
  varying float vStretchAmt;
  varying float vNearFade;
  varying vec2 vScreenUv;

  float hash11(float p) {
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
  }

  vec3 rotateY(vec3 v, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
  }

  vec3 rotateZ(vec3 v, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec3(v.x * c - v.y * s, v.x * s + v.y * c, v.z);
  }

  void main() {
    vec3 pos;
    float energy = 0.0;

    if (uTunnelMode > 0.5) {
      // Cinematic depth flythrough: departing shape grows & rushes around the viewer,
      // while the next shape assembles from deep distance and approaches smoothly.
      float splitPoint = 0.28 + aSeed * 0.34;

      if (uMorphProgress <= 0.0005) {
        pos = aPosFrom;
        if (uSpinMode > 0.5 && uSpinMode < 1.5) {
          pos = rotateZ(pos, uShapeSpin * 0.55);
        } else if (uSpinMode >= 1.5) {
          pos = rotateY(pos, sin(uTime * 0.42 * uMotionScale) * 0.28 + uShapeSpin * 0.18 + uScrollAngle);
        }
      } else if (uMorphProgress >= 0.9995) {
        pos = aPosTo;
        if (uSpinMode > 0.5 && uSpinMode < 1.5) {
          pos = rotateZ(pos, uShapeSpin * 0.55);
        } else if (uSpinMode >= 1.5) {
          pos = rotateY(pos, sin(uTime * 0.42 * uMotionScale) * 0.28 + uShapeSpin * 0.18 + uScrollAngle);
        }
      } else if (uMorphProgress < splitPoint) {
        // Departing shape: grows, rotates gently, flies forward past the viewer & scatters outward
        float dep = clamp(uMorphProgress / max(splitPoint, 0.001), 0.0, 1.0);
        float depEase = dep * dep;
        vec3 dPos = aPosFrom;
        if (uSpinMode > 0.5 && uSpinMode < 1.5) {
          dPos = rotateZ(dPos, uShapeSpin * 0.55 + dep * 0.45);
        }
        dPos = rotateY(dPos, uScrollAngle + sin(uTime * 0.38 * uMotionScale) * 0.22 + dep * 0.38);

        vec2 radDir = length(dPos.xy) > 0.01 ? normalize(dPos.xy) : vec2(cos(aSeed * 6.28318), sin(aSeed * 6.28318));
        dPos.xy = dPos.xy * (1.0 + depEase * 1.45) + radDir * depEase * (1.5 + aSeed * 2.4);
        dPos += normalize(aScatter + vec3(0.001)) * depEase * (1.1 + aSeed * 2.1);
        dPos.z += depEase * 15.8;

        pos = dPos;
        energy += depEase * 0.72;
      } else {
        // Approaching shape: materializes from far distance (-Z) and assembles cleanly into shape
        float arr = clamp((uMorphProgress - splitPoint) / max(1.0 - splitPoint, 0.001), 0.0, 1.0);
        float arrEase = 1.0 - pow(1.0 - arr, 2.6);
        float invArr = 1.0 - arrEase;
        vec3 aPos = aPosTo;
        if (uSpinMode > 0.5 && uSpinMode < 1.5) {
          aPos = rotateZ(aPos, uShapeSpin * 0.55 - invArr * 0.45);
        }
        aPos = rotateY(aPos, uScrollAngle + sin(uTime * 0.38 * uMotionScale) * 0.22 - invArr * 0.52);

        vec3 gatherScatter = normalize(aScatter + vec3(0.001)) * pow(invArr, 1.75) * (3.0 + aSeed * 4.2);
        aPos = aPos * mix(0.32, 1.0, arrEase) + gatherScatter;
        aPos.z -= invArr * 23.0;

        pos = aPos;
        energy += invArr * 0.52;
      }

      // Subtle Z warp & radial drift with Lenis scroll velocity
      pos.z -= uScrollVelocity * (0.35 + aSeed * 1.15);
      pos = pos * uShapeScale + uShapeOffset;
    } else {
      // Standard morph path (Hero intro & discrete transitions — unchanged)
      float stagger = (aSeed - 0.5) * 0.16;
      float t = clamp((uMorphProgress - stagger) / 0.84, 0.0, 1.0);
      float smoothT = t * t * (3.0 - 2.0 * t);

      pos = mix(aPosFrom, aPosTo, smoothT);

      if (uSpinMode > 0.5 && uSpinMode < 1.5) {
        pos = rotateZ(pos, uShapeSpin * 0.65);
      } else if (uSpinMode >= 1.5) {
        pos = rotateY(pos, sin(uTime * 0.42 * uMotionScale) * 0.34 + uShapeSpin * 0.22);
      }

      float breakWave = sin(smoothT * 3.14159265) * uBreakAmount;
      if (breakWave > 0.001) {
        vec3 breakDir = normalize(aScatter + vec3(0.001));
        pos += breakDir * breakWave * (3.2 + aSeed * 5.2);
      }

      pos = pos * uShapeScale + uShapeOffset;
      energy += breakWave * 0.65;
    }

    // Outward radial explosion burst on model selection flythrough
    if (uFlyBurst > 0.001) {
      vec3 burstDir = normalize((pos - uShapeOffset) + aScatter * 0.65 + vec3(0.001));
      pos += burstDir * uFlyBurst * (6.5 + aSeed * 11.5);
    }

    // Continuous slow idle drift so the screen is never completely still
    float driftPhase = uTime * (0.48 + aSeed * 0.35) * uMotionScale + aSeed * 6.28318;
    pos.x += sin(driftPhase) * 0.11;
    pos.y += cos(driftPhase * 0.85 + 1.1) * 0.11;
    pos.z += sin(driftPhase * 0.65 + 2.4) * 0.14;

    energy += uFlyBurst * 0.8;

    // Cursor repulsion: strongest at the cursor, fading smoothly to zero at uCursorRadius (no hard ring)
    if (uCursorActive > 0.001 && uCursorRadius > 0.001) {
      vec2 toParticle = pos.xy - uMouseWorld.xy;
      float dist = length(toParticle);
      if (dist < uCursorRadius) {
        float norm = dist / uCursorRadius;
        float falloff = pow(1.0 - norm, 2.1);
        float softPush = falloff * uCursorActive;
        vec2 dir = dist > 0.001 ? normalize(toParticle) : vec2(cos(aSeed * 6.28), sin(aSeed * 6.28));
        vec2 tangent = vec2(-dir.y, dir.x);
        pos.xy += (dir * (uCursorRadius * 0.58) + tangent * (uCursorRadius * 0.15) + uMouseVel * 0.38) * softPush;
        pos.z += softPush * 0.62;
        energy += softPush * 0.22;
      }
    }

    // Click / tap explosion burst with expanding shockwave front
    if (uShockStrength > 0.001) {
      vec3 delta = pos - uShockOrigin;
      float dist = length(delta.xy);
      float waveRadius = uShockProgress * 12.5;
      float band = exp(-pow((dist - waveRadius) / 1.45, 2.0));
      float coreBlast = smoothstep(2.6, 0.0, dist) * (1.0 - uShockProgress);
      float shockForce = (band * 1.35 + coreBlast * 1.1) * uShockStrength;
      vec2 radialDir = dist > 0.001 ? normalize(delta.xy) : vec2(cos(aSeed * 6.28), sin(aSeed * 6.28));
      pos.xy += radialDir * shockForce * (2.6 + aSeed * 1.6);
      pos.z += shockForce * (1.5 + (aSeed - 0.5) * 2.2);
      energy += shockForce * 1.25;
    }

    // Injected fault high-frequency jitter
    if (uJitter > 0.001) {
      float tTick = floor(uTime * 34.0);
      vec3 jitterVec = vec3(
        hash11(aSeed * 91.7 + tTick * 0.37) - 0.5,
        hash11(aSeed * 53.3 + tTick * 0.71) - 0.5,
        hash11(aSeed * 27.9 + tTick * 0.53) - 0.5
      );
      pos += jitterVec * uJitter * 0.55;
      energy += uJitter * 0.5;
    }

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float rawDepth = -mvPosition.z;
    float depth = max(rawDepth, 1.4);
    float stretchAmt = uTunnelMode > 0.5 ? clamp(abs(uScrollVelocity) * 0.65, 0.0, 1.0) : 0.0;
    float perspectiveSize = (uPerspectiveSize / depth) * aSize * uPointSizeScale * uPixelRatio;
    gl_PointSize = clamp(
      perspectiveSize * (1.0 + min(energy, 1.2) * 0.28 + stretchAmt * 0.55),
      uMinPointPx,
      uMaxPointPx * (1.0 + stretchAmt * 0.45)
    );

    vec2 screenRadial = length(mvPosition.xy) > 0.01 ? normalize(mvPosition.xy) : vec2(0.0, 1.0);
    vStretchDir = vec2(screenRadial.x, -screenRadial.y);
    vStretchAmt = stretchAmt;
    vNearFade = uTunnelMode > 0.5 ? smoothstep(0.6, 3.2, rawDepth) : 1.0;
    vScreenUv = (gl_Position.xy / max(gl_Position.w, 0.0001)) * 0.5 + 0.5;

    vSeed = aSeed;
    vEnergy = clamp(energy, 0.0, 1.6);
    vDepth = smoothstep(32.0, 2.0, depth);
  }
`;

const PARTICLE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColorCyan;
  uniform vec3 uColorIce;
  uniform vec3 uColorHighlight;
  uniform vec3 uColorFault;
  uniform vec3 uColorFaultHot;
  uniform vec3 uColorBlue;
  uniform float uFaultMix;
  uniform float uBlueMix;
  uniform float uOpacityScale;
  uniform float uGlowFalloff;
  uniform float uCoreHighlight;
  uniform float uEnergyHighlight;
  uniform float uBloomIntensity;
  uniform float uBrightnessBoost;
  uniform float uLightMode;
  uniform vec4 uCardBox;
  uniform float uCardFadeEnabled;

  varying float vSeed;
  varying float vEnergy;
  varying float vDepth;
  varying vec2 vStretchDir;
  varying float vStretchAmt;
  varying float vNearFade;
  varying vec2 vScreenUv;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);

    // Subtle radial micro-streak stretch proportional to scroll speed
    if (vStretchAmt > 0.01) {
      float along = dot(uv, vStretchDir);
      vec2 perpDir = vec2(-vStretchDir.y, vStretchDir.x);
      float across = dot(uv, perpDir) * (1.0 + vStretchAmt * 1.45);
      uv = vStretchDir * along + perpDir * across;
    }

    float d = length(uv);
    if (d > 0.5 || vNearFade <= 0.005) discard;

    // Smoothly fade particles to ~20% around the centered selector card edges for readability
    float cardMask = 1.0;
    if (uCardFadeEnabled > 0.5) {
      vec2 dCard = abs(vScreenUv - uCardBox.xy) - uCardBox.zw;
      float outsideDist = length(max(dCard, vec2(0.0)));
      cardMask = mix(0.20, 1.0, smoothstep(0.0, 0.095, outsideDist));
    }

    if (uLightMode > 0.5) {
      // Light mode: crisp round particles with soft edges, normal blending, no bloom
      float motionShift = sin(uTime * 0.45 + vSeed * 6.28318) * 0.065 + min(vEnergy, 1.0) * 0.16;
      float band = clamp(vSeed + (vDepth - 0.5) * 0.14 + motionShift, 0.0, 1.0);

      vec3 greenMix = mix(uColorIce, uColorCyan, smoothstep(0.18, 0.42, band));
      greenMix = mix(greenMix, uColorHighlight, smoothstep(0.72, 0.92, band));

      vec3 correctedGreen = mix(uColorCyan, uColorBlue, 0.45 + vSeed * 0.35);
      vec3 faultColor = mix(uColorFault, uColorFaultHot, vSeed * 0.25);

      vec3 color = mix(greenMix, correctedGreen, uBlueMix);
      color = mix(color, faultColor, uFaultMix);

      float disc = smoothstep(0.5, 0.2, d);
      float alpha = disc * (0.85 + vDepth * 0.1) * uOpacityScale * vNearFade * cardMask;
      gl_FragColor = vec4(color, clamp(alpha, 0.0, 0.95));
      return;
    }

    // Dark mode: shared punchy core + soft radial bloom halo across all sections
    float core = smoothstep(0.32, 0.0, d);
    float glow = pow(smoothstep(0.5, 0.04, d), uGlowFalloff);
    float bloom = exp(-d * d * 14.0) * uBloomIntensity;

    vec3 baseColor = mix(uColorCyan, uColorIce, vSeed * 0.45);
    vec3 blueColor = mix(uColorBlue, uColorIce, vSeed * 0.4);
    vec3 faultColor = mix(uColorFault, uColorFaultHot, vSeed * 0.42);

    vec3 color = mix(baseColor, blueColor, uBlueMix);
    color = mix(color, faultColor, uFaultMix);

    color = mix(color, vec3(1.0), core * uCoreHighlight + min(vEnergy * uEnergyHighlight, 0.42));
    color *= uBrightnessBoost;

    float shapeAlpha = clamp(glow + bloom, 0.0, 1.0);
    float alpha = shapeAlpha * (0.42 + vDepth * 0.46 + min(vEnergy, 1.0) * 0.25) * uOpacityScale * vNearFade * cardMask;
    gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
  }
`;

const SHOCKWAVE_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SHOCKWAVE_FRAGMENT_SHADER = /* glsl */ `
  uniform float uOpacity;
  uniform vec3 uColor;
  uniform float uBloomIntensity;
  uniform float uBrightnessBoost;
  uniform float uLightMode;
  varying vec2 vUv;

  void main() {
    vec2 centered = vUv - vec2(0.5);
    float r = length(centered) * 2.0;
    float ring = smoothstep(0.7, 0.91, r) * (1.0 - smoothstep(0.91, 1.0, r));
    if (uLightMode > 0.5) {
      float alpha = clamp(ring * uOpacity * 0.72, 0.0, 0.85);
      if (alpha < 0.005) discard;
      gl_FragColor = vec4(uColor, alpha);
      return;
    }
    float innerHalo = smoothstep(0.4, 0.9, r) * (1.0 - smoothstep(0.9, 1.0, r)) * uBloomIntensity;
    float alpha = clamp((ring + innerHalo) * uOpacity, 0.0, 1.0);
    if (alpha < 0.005) discard;
    vec3 finalColor = mix(uColor, vec3(1.0), ring * 0.35) * uBrightnessBoost;
    gl_FragColor = vec4(finalColor, alpha);
  }
`;

function isMobileViewport() {
  return typeof window !== 'undefined' && window.matchMedia('(max-width: 768px)').matches;
}

function detectMobileOrWeak() {
  const narrow = isMobileViewport();
  const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  const lowCores = typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
  const lowMem = typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4;
  return narrow || coarse || lowCores || lowMem;
}

export class ParticleStorm {
  constructor(container) {
    this.container = container;
    this.isMobileOrWeak = detectMobileOrWeak();
    this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = this.motionQuery.matches;

    // 40,000 particles on desktop, 8,000 on mobile/weak devices
    this.maxCount = this.isMobileOrWeak ? 8000 : 40000;
    this.minCount = this.isMobileOrWeak ? 2500 : 8000;
    this.activeCount = this.maxCount;

    this.shapes = {};
    this.currentFromKey = 'scatter';
    this.currentToKey = 'title';
    this.activeShapeKey = 'title';
    this.currentOpacityPreset = 'full';
    this.currentFaultMode = 'neutral';
    this.selectorLayoutActive = false;
    this.layoutTween = null;
    this.scrollVelocityTarget = 0;
    this.scrollVelocityCurrent = 0;
    this.themeTokens = readThemeColors();
    this.isLightMode = this.themeTokens.isLight;

    this.cameraAnchor = new THREE.Vector3(0, 0, 14.5);
    this.lookTarget = new THREE.Vector3(0, 0, 0);

    // Cursor spring state in world space
    this.mouseNdc = new THREE.Vector2(99, 99);
    this.mouseWorldTarget = new THREE.Vector3(99, 99, 0);
    this.mouseWorldCurrent = new THREE.Vector3(99, 99, 0);
    this.mouseVel = new THREE.Vector2(0, 0);
    this.cursorActive = 0;
    this.pointerInside = false;

    // FPS adaptive governor
    this.fpsFrames = 0;
    this.fpsWindowStart = performance.now();
    this.lowFpsStreak = 0;

    this.clock = new THREE.Clock();
    this.elapsedTime = 0;
    this.shapeSpin = 0;
    this.rafId = null;
    this.isDestroyed = false;

    this.morphTween = null;
    this.cameraTween = null;
    this.lookTween = null;
    this.shockTween = null;
    this.faultTween = null;

    this.init();
  }

  init() {
    if (!this.container) return;

    this.scene = new THREE.Scene();
    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 720;

    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.1, 100);
    this.camera.position.copy(this.cameraAnchor);
    this.camera.lookAt(this.lookTarget);

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: true,
        powerPreference: this.isMobileOrWeak ? 'low-power' : 'high-performance'
      });
    } catch {
      this.renderer = null;
      return;
    }

    const maxDpr = isMobileViewport() ? 1.0 : this.isMobileOrWeak ? 1.15 : 1.5;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.setClearColor(new THREE.Color(this.themeTokens.bg), 1);

    this.lastTouchTime = 0;
    this.orientationTimers = [];

    this.container.appendChild(this.renderer.domElement);

    this.buildShapes();
    this.buildParticleSystem();
    this.buildShockwaveRing();
    this.bindEvents();
    this.animate();

    // Refresh title typography once Space Grotesk finishes loading
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (this.isDestroyed || !this.geometry) return;
        this.shapes.title = sampleTitleText(this.maxCount, 'SkyGuard AI');
        if (this.currentToKey === 'title') {
          this.uploadAttribute('aPosTo', this.shapes.title);
        }
      });
    }
  }

  buildShapes() {
    const n = this.maxCount;
    this.shapes = {
      scatter: sampleScatterCloud(n),
      title: sampleTitleText(n, 'SkyGuard AI'),
      cyclone: sampleCycloneSpiral(n),
      fault: sampleWarningTriangle(n),
      degradation: sampleSensorChip(n),
      imputation: sampleRepairHelix(n),
      himawariRing: sampleHimawariRing(n)
    };
  }

  buildParticleSystem() {
    const n = this.maxCount;
    const seeds = new Float32Array(n);
    const sizes = new Float32Array(n);

    const [minSize, maxSize] = this.isMobileOrWeak
      ? PARTICLE_STYLE.size.rangeMobile
      : PARTICLE_STYLE.size.rangeDesktop;

    for (let i = 0; i < n; i += 1) {
      seeds[i] = Math.random();
      sizes[i] = minSize + Math.random() * (maxSize - minSize);
    }

    this.geometry = new THREE.BufferGeometry();
    // Base position attribute required by Three.js frustum culling; real positions come from aPosFrom/aPosTo
    this.geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(this.shapes.title), 3));
    this.geometry.setAttribute('aPosFrom', new THREE.BufferAttribute(new Float32Array(this.shapes.scatter), 3));
    this.geometry.setAttribute('aPosTo', new THREE.BufferAttribute(new Float32Array(this.shapes.title), 3));
    this.geometry.setAttribute('aScatter', new THREE.BufferAttribute(new Float32Array(this.shapes.scatter), 3));
    this.geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    this.geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    this.geometry.setDrawRange(0, this.activeCount);

    this.uniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: this.pixelRatio },
      uMorphProgress: { value: this.reducedMotion ? 1.0 : 0.0 },
      uBreakAmount: { value: 0.45 },
      uFlyBurst: { value: 0.0 },
      uMotionScale: { value: this.reducedMotion ? 0.08 : 1.0 },
      uPointSizeScale: {
        value: this.isMobileOrWeak ? PARTICLE_STYLE.size.scaleMobile : PARTICLE_STYLE.size.scaleDesktop
      },
      uPerspectiveSize: {
        value: this.isMobileOrWeak ? PARTICLE_STYLE.size.perspectiveMobile : PARTICLE_STYLE.size.perspectiveDesktop
      },
      uMinPointPx: { value: PARTICLE_STYLE.size.minPx },
      uMaxPointPx: { value: PARTICLE_STYLE.size.maxPx },

      uMouseWorld: { value: new THREE.Vector3(99, 99, 0) },
      uMouseVel: { value: new THREE.Vector2(0, 0) },
      uCursorActive: { value: 0.0 },
      uCursorRadius: { value: 1.0 },

      uShockOrigin: { value: new THREE.Vector3(0, 0, 0) },
      uShockProgress: { value: 0.0 },
      uShockStrength: { value: 0.0 },

      uJitter: { value: 0.0 },
      uShapeSpin: { value: 0.0 },
      uSpinMode: { value: 0.0 },
      uShapeOffset: { value: new THREE.Vector3(0, 0, 0) },
      uShapeScale: { value: 1.0 },
      uSwirlAmount: { value: 0.0 },
      uTunnelMode: { value: 0.0 },
      uScrollVelocity: { value: 0.0 },
      uScrollAngle: { value: 0.0 },

      uColorCyan: { value: new THREE.Color(this.themeTokens.particles.primary) },
      uColorIce: { value: new THREE.Color(this.themeTokens.particles.secondary) },
      uColorHighlight: { value: new THREE.Color(this.themeTokens.particles.highlight) },
      uColorFault: { value: new THREE.Color(this.themeTokens.particles.fault) },
      uColorFaultHot: { value: new THREE.Color(this.themeTokens.particles.faultHot) },
      uColorBlue: { value: new THREE.Color(this.themeTokens.particles.settled) },
      uFaultMix: { value: 0.0 },
      uBlueMix: { value: 0.0 },
      uOpacityScale: { value: this.getOpacityPreset('full') },
      uGlowFalloff: { value: PARTICLE_STYLE.glow.falloff },
      uCoreHighlight: { value: this.isLightMode ? 0.0 : PARTICLE_STYLE.glow.coreHighlight },
      uEnergyHighlight: { value: PARTICLE_STYLE.glow.energyHighlight },
      uBloomIntensity: { value: this.isLightMode ? 0.0 : PARTICLE_STYLE.bloom.intensity },
      uBrightnessBoost: { value: this.isLightMode ? 1.0 : PARTICLE_STYLE.bloom.brightnessBoost },
      uLightMode: { value: this.isLightMode ? 1.0 : 0.0 },
      uCardBox: { value: new THREE.Vector4(0.5, 0.5, 0.15, 0.2) },
      uCardFadeEnabled: { value: 0.0 }
    };

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: PARTICLE_VERTEX_SHADER,
      fragmentShader: PARTICLE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: this.isLightMode ? THREE.NormalBlending : THREE.AdditiveBlending
    });

    this.points = new THREE.Points(this.geometry, material);
    this.points.frustumCulled = false;
    this.scene.add(this.points);
  }

  buildShockwaveRing() {
    const ringGeo = new THREE.PlaneGeometry(2.4, 2.4);
    this.shockRingUniforms = {
      uOpacity: { value: 0.0 },
      uColor: { value: new THREE.Color(this.themeTokens.particles.primary) },
      uBloomIntensity: { value: this.isLightMode ? 0.0 : PARTICLE_STYLE.bloom.intensity },
      uBrightnessBoost: { value: this.isLightMode ? 1.0 : PARTICLE_STYLE.bloom.brightnessBoost },
      uLightMode: { value: this.isLightMode ? 1.0 : 0.0 },
      uCardBox: { value: new THREE.Vector4(0.5, 0.5, 0.15, 0.2) },
      uCardFadeEnabled: { value: 0.0 }
    };
    const ringMat = new THREE.ShaderMaterial({
      uniforms: this.shockRingUniforms,
      vertexShader: SHOCKWAVE_VERTEX_SHADER,
      fragmentShader: SHOCKWAVE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: this.isLightMode ? THREE.NormalBlending : THREE.AdditiveBlending
    });
    this.shockRing = new THREE.Mesh(ringGeo, ringMat);
    this.shockRing.visible = false;
    this.scene.add(this.shockRing);
  }

  uploadAttribute(attrName, floatArray) {
    const attr = this.geometry.getAttribute(attrName);
    if (!attr) return;
    attr.array.set(floatArray);
    attr.needsUpdate = true;
  }

  getSpinModeForShape(shapeKey) {
    if (shapeKey === 'cyclone') return 1.0;
    if (shapeKey === 'fault' || shapeKey === 'degradation' || shapeKey === 'imputation') return 2.0;
    return 0.0;
  }

  getOpacityPreset(preset = 'hero') {
    const mobile = isMobileViewport();
    if (this.isLightMode) {
      if (preset === 'full') return 0.95;
      if (preset === 'detail') return mobile ? 0.52 : 0.64;
      return mobile ? 0.85 : 0.9;
    }
    if (preset === 'full') {
      return mobile ? PARTICLE_STYLE.opacity.fullMobile : PARTICLE_STYLE.opacity.fullDesktop;
    }
    if (preset === 'detail') {
      return mobile ? PARTICLE_STYLE.opacity.behindDetailMobile : PARTICLE_STYLE.opacity.behindDetailDesktop;
    }
    return mobile ? PARTICLE_STYLE.opacity.behindHeroMobile : PARTICLE_STYLE.opacity.behindHeroDesktop;
  }

  /**
   * Live theme switch without restarting animations or morph states.
   * Reads colors directly from CSS variables via tokens.
   */
  applyTheme(theme, tokens = readThemeColors()) {
    this.themeTokens = tokens;
    this.isLightMode = theme === 'light';
    if (!this.renderer || !this.uniforms) return;

    this.renderer.setClearColor(new THREE.Color(tokens.bg), 1);

    this.uniforms.uColorCyan.value.set(tokens.particles.primary);
    this.uniforms.uColorIce.value.set(tokens.particles.secondary);
    this.uniforms.uColorHighlight.value.set(tokens.particles.highlight);
    this.uniforms.uColorFault.value.set(tokens.particles.fault);
    this.uniforms.uColorFaultHot.value.set(tokens.particles.faultHot);
    this.uniforms.uColorBlue.value.set(tokens.particles.settled);

    this.uniforms.uLightMode.value = this.isLightMode ? 1.0 : 0.0;
    this.uniforms.uBloomIntensity.value = this.isLightMode ? 0.0 : PARTICLE_STYLE.bloom.intensity;
    this.uniforms.uBrightnessBoost.value = this.isLightMode ? 1.0 : PARTICLE_STYLE.bloom.brightnessBoost;
    this.uniforms.uCoreHighlight.value = this.isLightMode ? 0.0 : PARTICLE_STYLE.glow.coreHighlight;
    this.uniforms.uOpacityScale.value = this.getOpacityPreset(this.currentOpacityPreset);

    const blending = this.isLightMode ? THREE.NormalBlending : THREE.AdditiveBlending;
    if (this.points && this.points.material) {
      this.points.material.blending = blending;
      this.points.material.needsUpdate = true;
    }

    if (this.shockRing && this.shockRing.material && this.shockRingUniforms) {
      this.shockRing.material.blending = blending;
      this.shockRing.material.needsUpdate = true;
      this.shockRingUniforms.uLightMode.value = this.isLightMode ? 1.0 : 0.0;
      this.shockRingUniforms.uBloomIntensity.value = this.isLightMode ? 0.0 : PARTICLE_STYLE.bloom.intensity;
      this.shockRingUniforms.uBrightnessBoost.value = this.isLightMode ? 1.0 : PARTICLE_STYLE.bloom.brightnessBoost;

      const activeRingColor =
        this.currentFaultMode === 'fault'
          ? tokens.particles.fault
          : this.currentFaultMode === 'corrected'
            ? tokens.particles.settled
            : tokens.particles.primary;
      this.shockRingUniforms.uColor.value.set(activeRingColor);
    }
  }

  /**
   * Intro: scattered particles fly together to form "SkyGuard AI"
   */
  playIntroAssembly() {
    if (!this.renderer || !this.uniforms) return;
    this.currentFromKey = 'scatter';
    this.currentToKey = 'title';
    this.activeShapeKey = 'title';
    this.currentOpacityPreset = 'full';
    this.currentFaultMode = 'neutral';
    this.selectorLayoutActive = false;
    this.layoutTween = null;
    this.scrollVelocityTarget = 0;
    this.scrollVelocityCurrent = 0;
    this.themeTokens = readThemeColors();
    this.isLightMode = this.themeTokens.isLight;
    this.uploadAttribute('aPosFrom', this.shapes.scatter);
    this.uploadAttribute('aPosTo', this.shapes.title);
    this.uniforms.uSpinMode.value = 0.0;
    this.uniforms.uBreakAmount.value = 0.35;
    this.setReadabilityOpacity('hero', 0.45);
    this.setFaultState('neutral');

    if (this.reducedMotion) {
      this.uniforms.uMorphProgress.value = 1.0;
      return;
    }

    this.uniforms.uMorphProgress.value = 0.0;
    if (this.morphTween) this.morphTween.kill();
    this.morphTween = gsap.to(this.uniforms.uMorphProgress, {
      value: 1.0,
      duration: 1.65,
      ease: 'expo.out'
    });
  }

  /**
   * Discrete transition between any two sculpted formations (breaks apart then reassembles)
   */
  morphToShape(targetKey, { duration = 0.95, breakAmount = 0.88, opacityPreset = 'hero' } = {}) {
    if (!this.renderer || !this.shapes[targetKey]) return;
    if (this.activeShapeKey === targetKey && this.uniforms.uMorphProgress.value >= 0.99) {
      this.setReadabilityOpacity(opacityPreset);
      return;
    }

    const fromKey = this.activeShapeKey || 'title';
    this.currentFromKey = fromKey;
    this.currentToKey = targetKey;
    this.activeShapeKey = targetKey;

    this.uploadAttribute('aPosFrom', this.shapes[fromKey]);
    this.uploadAttribute('aPosTo', this.shapes[targetKey]);

    this.uniforms.uSpinMode.value = this.getSpinModeForShape(targetKey);
    this.uniforms.uBreakAmount.value = breakAmount;
    this.uniforms.uSwirlAmount.value = 0.0;
    this.uniforms.uTunnelMode.value = 0.0;
    this.setReadabilityOpacity(opacityPreset);

    if (this.morphTween) this.morphTween.kill();

    if (this.reducedMotion) {
      this.uniforms.uMorphProgress.value = 1.0;
      return;
    }

    this.uniforms.uMorphProgress.value = 0.0;
    this.morphTween = gsap.to(this.uniforms.uMorphProgress, {
      value: 1.0,
      duration,
      ease: 'power2.inOut'
    });
  }

  getSelectorTransform() {
    if (!this.camera) {
      return { x: 0, y: 0, z: 0, scale: 1 };
    }
    const mobile = isMobileViewport();
    const w = (mobile && window.visualViewport ? window.visualViewport.width : window.innerWidth) || 1280;
    const h = (mobile && window.visualViewport ? window.visualViewport.height : window.innerHeight) || 720;
    const aspect = w / Math.max(1, h);
    const targetZ = 13.6;
    const visibleH = 2 * targetZ * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const visibleW = visibleH * aspect;

    if (mobile) {
      // Mobile: large sculpted shape in upper ~65% above the lower-third card
      const scale = Math.min((visibleH * 0.6) / 10.6, (visibleW * 0.94) / 10.2);
      return {
        x: 0,
        y: visibleH * 0.145,
        z: 0,
        scale: Math.max(0.36, scale)
      };
    }

    // Desktop: centered full-bleed shape scaled generously (~88% height) so it clearly surrounds the 420px card
    const scale = (visibleH * 0.88) / 10.6;
    return {
      x: 0,
      y: 0,
      z: 0,
      scale: Math.max(0.86, scale)
    };
  }

  /**
   * Feeds the live Selector card's viewport rect into the GPU shader so particles
   * fade smoothly to ~20% around the card edges while staying full strength outside it.
   */
  setCardExclusionRect(domRect) {
    if (!this.uniforms || !domRect) return;
    const w = window.innerWidth || 1280;
    const h = window.innerHeight || 720;
    const cx = (domRect.left + domRect.width * 0.5) / w;
    // WebGL UV y=0 is bottom, y=1 is top
    const cy = 1.0 - (domRect.top + domRect.height * 0.5) / h;
    const halfW = (domRect.width * 0.5) / w;
    const halfH = (domRect.height * 0.5) / h;
    this.uniforms.uCardBox.value.set(cx, cy, halfW, halfH);
    this.uniforms.uCardFadeEnabled.value = this.selectorLayoutActive ? 1.0 : 0.0;
  }

  /**
   * Positions sculpted model shapes cleanly centered (surrounding the 420px card on desktop,
   * upper area on mobile) when inside Selector, and resets to standard Hero/Detail when leaving.
   */
  setSelectorLayout(active, { immediate = false } = {}) {
    this.selectorLayoutActive = Boolean(active);
    if (!this.uniforms) return;
    if (this.layoutTween) this.layoutTween.kill();

    this.uniforms.uCardFadeEnabled.value = this.selectorLayoutActive ? 1.0 : 0.0;

    if (!this.selectorLayoutActive) {
      this.uniforms.uTunnelMode.value = 0.0;
      this.scrollVelocityTarget = 0;
      this.uniforms.uScrollAngle.value = 0;
    }

    const target = this.selectorLayoutActive
      ? this.getSelectorTransform()
      : { x: 0, y: 0, z: 0, scale: 1.0 };

    if (immediate || this.reducedMotion) {
      this.uniforms.uShapeOffset.value.set(target.x, target.y, target.z);
      this.uniforms.uShapeScale.value = target.scale;
      return;
    }

    const dur = 0.72;
    this.layoutTween = gsap.timeline()
      .to(this.uniforms.uShapeOffset.value, {
        x: target.x,
        y: target.y,
        z: target.z,
        duration: dur,
        ease: 'power3.out'
      }, 0)
      .to(this.uniforms.uShapeScale, {
        value: target.scale,
        duration: dur,
        ease: 'power3.out'
      }, 0);
  }

  setScrollVelocity(velocity) {
    if (this.reducedMotion) {
      this.scrollVelocityTarget = 0;
      return;
    }
    this.scrollVelocityTarget = THREE.MathUtils.clamp(velocity, -1.6, 1.6);
  }

  /**
   * Continuous depth-tunnel scroll morph between two model shapes:
   * departing shape rushes past viewer, approaching shape assembles from distance,
   * and reverses cleanly when scrolling backward.
   */
  setScrollMorph(fromKey, toKey, progress, { totalProgress = 0 } = {}) {
    if (!this.renderer || !this.shapes[fromKey] || !this.shapes[toKey]) return;
    if (this.morphTween) {
      this.morphTween.kill();
      this.morphTween = null;
    }

    if (this.currentFromKey !== fromKey) {
      this.currentFromKey = fromKey;
      this.uploadAttribute('aPosFrom', this.shapes[fromKey]);
    }
    if (this.currentToKey !== toKey) {
      this.currentToKey = toKey;
      this.uploadAttribute('aPosTo', this.shapes[toKey]);
    }

    const clamped = Math.max(0, Math.min(1, progress));
    this.activeShapeKey = clamped >= 0.5 ? toKey : fromKey;
    this.currentOpacityPreset = 'hero';
    this.uniforms.uTunnelMode.value = this.reducedMotion ? 0.0 : 1.0;
    this.uniforms.uMorphProgress.value = clamped;
    this.uniforms.uScrollAngle.value = totalProgress * Math.PI * 0.45;
    this.uniforms.uBreakAmount.value = this.reducedMotion ? 0.06 : 0.85;
    this.uniforms.uSpinMode.value = this.getSpinModeForShape(this.activeShapeKey);
    this.uniforms.uOpacityScale.value = this.getOpacityPreset('hero');
  }

  /**
   * Selecting a model: particles burst outward, camera flies through them, then callback fades in detail view
   */
  triggerModelFlythrough(modelConfig, onRevealDetail) {
    if (!this.renderer || !modelConfig) {
      if (onRevealDetail) onRevealDetail();
      return;
    }

    const targetShape = this.shapes[modelConfig.id] ? modelConfig.id : 'cyclone';

    if (this.reducedMotion) {
      this.setSelectorLayout(false, { immediate: true });
      this.morphToShape(targetShape, { duration: 0.01, opacityPreset: 'detail' });
      this.cameraAnchor.set(0, 0, 14.5);
      if (onRevealDetail) onRevealDetail();
      return;
    }

    // Lock current shape as the burst source, then load target model shape behind the flythrough
    if (this.morphTween) this.morphTween.kill();
    if (this.cameraTween) this.cameraTween.kill();
    this.selectorLayoutActive = false;
    if (this.layoutTween) this.layoutTween.kill();
    if (this.uniforms) {
      this.uniforms.uTunnelMode.value = 0.0;
      this.uniforms.uCardFadeEnabled.value = 0.0;
      this.scrollVelocityTarget = 0;
    }

    const tl = gsap.timeline();

    // 1. Particles burst outward at full shared brightness + camera flies through them
    tl.to(this.uniforms.uShapeOffset.value, {
      x: 0,
      y: 0,
      z: 0,
      duration: 0.5,
      ease: 'power2.inOut'
    }, 0);

    tl.to(this.uniforms.uShapeScale, {
      value: 1.0,
      duration: 0.5,
      ease: 'power2.inOut'
    }, 0);

    tl.to(this.uniforms.uOpacityScale, {
      value: this.getOpacityPreset('full'),
      duration: 0.28,
      ease: 'power2.out'
    }, 0);

    tl.to(this.uniforms.uFlyBurst, {
      value: 1.0,
      duration: 0.48,
      ease: 'power2.out'
    }, 0);

    tl.to(this.cameraAnchor, {
      x: modelConfig.sceneTarget.camera[0] * 0.25,
      y: modelConfig.sceneTarget.camera[1] * 0.25,
      z: 2.2,
      duration: 0.56,
      ease: 'power3.in'
    }, 0);

    // 2. Mid-flythrough swap to the selected model's sculpted shape & begin revealing detail view
    tl.add(() => {
      this.currentFromKey = targetShape;
      this.currentToKey = targetShape;
      this.activeShapeKey = targetShape;
      this.uploadAttribute('aPosFrom', this.shapes[targetShape]);
      this.uploadAttribute('aPosTo', this.shapes[targetShape]);
      this.uniforms.uMorphProgress.value = 1.0;
      this.uniforms.uSpinMode.value = this.getSpinModeForShape(targetShape);
      if (onRevealDetail) onRevealDetail();
    }, 0.54);

    // 3. Camera settles smoothly into detail overview while particles dim slightly behind cards for readability
    tl.to(this.cameraAnchor, {
      x: 0,
      y: 0.25,
      z: 15.8,
      duration: 0.58,
      ease: 'power3.out'
    }, 0.56);

    tl.to(this.uniforms.uFlyBurst, {
      value: 0.0,
      duration: 0.65,
      ease: 'power3.out'
    }, 0.54);

    this.currentOpacityPreset = 'detail';
    tl.to(this.uniforms.uOpacityScale, {
      value: this.getOpacityPreset('detail'),
      duration: 0.5,
      ease: 'power2.out'
    }, 0.54);

    this.cameraTween = tl;
  }

  /**
   * Cyclone → HIMAWARI transition (~1s):
   * Cyclone particle shape bursts apart, regathers into the ring of dots, then fades in HIMAWARI UI.
   */
  triggerCycloneToHimawari(onReveal) {
    if (!this.renderer || !this.shapes.himawariRing) {
      if (onReveal) onReveal();
      return;
    }

    if (this.morphTween) this.morphTween.kill();
    if (this.cameraTween) this.cameraTween.kill();
    if (this.layoutTween) this.layoutTween.kill();
    this.selectorLayoutActive = false;

    if (this.reducedMotion) {
      this.uniforms.uTunnelMode.value = 0.0;
      this.uniforms.uCardFadeEnabled.value = 0.0;
      this.uniforms.uShapeOffset.value.set(0, 0, 0);
      this.uniforms.uShapeScale.value = 1.0;
      if (onReveal) onReveal();
      return;
    }

    this.uniforms.uTunnelMode.value = 0.0;
    this.uniforms.uCardFadeEnabled.value = 0.0;
    this.scrollVelocityTarget = 0;

    // Set current cyclone shape as departure, HIMAWARI ring as destination
    this.currentFromKey = 'cyclone';
    this.currentToKey = 'himawariRing';
    this.activeShapeKey = 'himawariRing';
    this.uploadAttribute('aPosFrom', this.shapes.cyclone);
    this.uploadAttribute('aPosTo', this.shapes.himawariRing);
    this.uniforms.uMorphProgress.value = 0.0;
    this.uniforms.uBreakAmount.value = 0.6;
    this.uniforms.uSpinMode.value = 1.0;

    const tl = gsap.timeline();

    // 1. Burst cyclone particles outward (0.00s - 0.38s)
    tl.to(this.uniforms.uFlyBurst, {
      value: 0.78,
      duration: 0.36,
      ease: 'power2.out'
    }, 0);

    tl.to(this.uniforms.uShapeOffset.value, {
      x: 0,
      y: 0,
      z: 0,
      duration: 0.42,
      ease: 'power2.inOut'
    }, 0);

    tl.to(this.uniforms.uShapeScale, {
      value: 1.0,
      duration: 0.42,
      ease: 'power2.inOut'
    }, 0);

    // 2. Regather smoothly into the HIMAWARI ring of dots (0.34s - 0.86s)
    tl.to(this.uniforms.uMorphProgress, {
      value: 1.0,
      duration: 0.54,
      ease: 'power3.out'
    }, 0.32);

    tl.to(this.uniforms.uFlyBurst, {
      value: 0.0,
      duration: 0.5,
      ease: 'power3.out'
    }, 0.36);

    // 3. Fade in HIMAWARI full-screen interface (~0.78s mark, completing ~1.05s)
    tl.add(() => {
      if (onReveal) onReveal();
    }, 0.78);

    this.cameraTween = tl;
  }

  setViewCamera(viewName) {
    if (!this.renderer) return;
    if (this.cameraTween) this.cameraTween.kill();
    const duration = this.reducedMotion ? 0.01 : 0.9;

    const targetZ = viewName === 'hero' ? 14.2 : viewName === 'selector' ? 13.6 : 15.8;
    const opacityPreset = viewName === 'detail' ? 'detail' : 'hero';

    this.cameraTween = gsap.to(this.cameraAnchor, {
      x: 0,
      y: 0,
      z: targetZ,
      duration,
      ease: 'power3.out'
    });
    this.setReadabilityOpacity(opacityPreset, duration);
  }

  setReadabilityOpacity(preset = 'hero', duration = 0.5) {
    if (!this.uniforms) return;
    this.currentOpacityPreset = preset;
    gsap.to(this.uniforms.uOpacityScale, {
      value: this.getOpacityPreset(preset),
      duration: this.reducedMotion ? 0.01 : duration,
      ease: 'power2.out'
    });
  }

  /**
   * Injected fault -> red + energetic jitter
   * After correction -> settle + calm blue
   * Neutral -> standard SkyGuard cyan
   */
  setFaultState(mode) {
    if (!this.uniforms) return;
    this.currentFaultMode = mode;
    if (this.faultTween) this.faultTween.kill();

    const duration = this.reducedMotion ? 0.01 : 0.65;
    const pColors = this.themeTokens ? this.themeTokens.particles : PARTICLE_STYLE.colors;

    if (mode === 'fault') {
      this.faultTween = gsap.timeline()
        .to(this.uniforms.uFaultMix, { value: 1.0, duration, ease: 'power2.out' }, 0)
        .to(this.uniforms.uBlueMix, { value: 0.0, duration, ease: 'power2.out' }, 0)
        .to(this.uniforms.uJitter, { value: this.reducedMotion ? 0.08 : 1.0, duration: 0.35, ease: 'power2.out' }, 0);
      if (this.shockRingUniforms) {
        this.shockRingUniforms.uColor.value.set(pColors.fault);
      }
    } else if (mode === 'corrected') {
      this.faultTween = gsap.timeline()
        .to(this.uniforms.uJitter, { value: 0.0, duration: 0.45, ease: 'power3.out' }, 0)
        .to(this.uniforms.uFaultMix, { value: 0.0, duration: 0.75, ease: 'power2.out' }, 0)
        .to(this.uniforms.uBlueMix, { value: 1.0, duration: 0.75, ease: 'power2.out' }, 0);
      if (this.shockRingUniforms) {
        this.shockRingUniforms.uColor.value.set(pColors.settled || pColors.blue);
      }
    } else {
      this.faultTween = gsap.timeline()
        .to(this.uniforms.uJitter, { value: 0.0, duration, ease: 'power2.out' }, 0)
        .to(this.uniforms.uFaultMix, { value: 0.0, duration, ease: 'power2.out' }, 0)
        .to(this.uniforms.uBlueMix, { value: 0.0, duration, ease: 'power2.out' }, 0);
      if (this.shockRingUniforms) {
        this.shockRingUniforms.uColor.value.set(pColors.primary || pColors.cyan);
      }
    }
  }

  /**
   * Project screen coordinates onto the z = 0 plane in world space
   */
  screenToWorld(clientX, clientY) {
    const mobile = isMobileViewport();
    const w = (mobile && window.visualViewport ? window.visualViewport.width : window.innerWidth) || 1280;
    const h = (mobile && window.visualViewport ? window.visualViewport.height : window.innerHeight) || 720;
    const ndcX = (clientX / w) * 2 - 1;
    const ndcY = -(clientY / h) * 2 + 1;
    const vec = new THREE.Vector3(ndcX, ndcY, 0.5).unproject(this.camera);
    const dir = vec.sub(this.camera.position).normalize();
    const distance = -this.camera.position.z / (dir.z || -1);
    return this.camera.position.clone().add(dir.multiplyScalar(distance));
  }

  /**
   * Click or tap: explosion-style burst + expanding glowing shockwave ring
   */
  triggerClickExplosion(clientX, clientY) {
    if (!this.renderer || this.reducedMotion) return;

    const origin = this.screenToWorld(clientX, clientY);
    this.uniforms.uShockOrigin.value.copy(origin);
    this.uniforms.uShockProgress.value = 0.0;
    this.uniforms.uShockStrength.value = 1.0;

    if (this.shockTween) this.shockTween.kill();

    if (this.shockRing) {
      this.shockRing.position.set(origin.x, origin.y, 0.4);
      this.shockRing.scale.setScalar(0.25);
      this.shockRing.visible = true;
      this.shockRingUniforms.uOpacity.value = PARTICLE_STYLE.opacity.shockwaveRing;
    }

    this.shockTween = gsap.timeline({
      onComplete: () => {
        if (this.shockRing) this.shockRing.visible = false;
      }
    });

    this.shockTween
      .to(this.uniforms.uShockProgress, { value: 1.0, duration: 0.95, ease: 'power2.out' }, 0)
      .to(this.uniforms.uShockStrength, { value: 0.0, duration: 1.05, ease: 'power3.out' }, 0.08);

    if (this.shockRing) {
      this.shockTween
        .to(this.shockRing.scale, { x: 8.5, y: 8.5, z: 1, duration: 0.85, ease: 'power2.out' }, 0)
        .to(this.shockRingUniforms.uOpacity, { value: 0.0, duration: 0.78, ease: 'power2.out' }, 0.06);
    }
  }

  bindEvents() {
    this.onPointerMove = (event) => {
      if (isMobileViewport() && event.pointerType === 'touch') return;
      this.pointerInside = true;
      const nx = (event.clientX / window.innerWidth) * 2 - 1;
      const ny = -(event.clientY / window.innerHeight) * 2 + 1;
      this.mouseNdc.set(nx, ny);

      const worldPos = this.screenToWorld(event.clientX, event.clientY);
      this.mouseVel.set(
        THREE.MathUtils.clamp(worldPos.x - this.mouseWorldTarget.x, -2.5, 2.5),
        THREE.MathUtils.clamp(worldPos.y - this.mouseWorldTarget.y, -2.5, 2.5)
      );
      this.mouseWorldTarget.copy(worldPos);
      this.cursorActive = 1.0;
    };

    this.onPointerLeave = () => {
      this.pointerInside = false;
    };

    this.onPointerDown = (event) => {
      if (isMobileViewport() && (event.pointerType === 'touch' || performance.now() - this.lastTouchTime < 400)) {
        return;
      }
      this.triggerClickExplosion(event.clientX, event.clientY);
    };

    // Mobile-only passive touch scattering & tap shockwave (preserves native page scrolling)
    this.onTouchStart = (event) => {
      if (!isMobileViewport()) return;
      const touch = event.touches && event.touches[0];
      if (!touch) return;
      this.lastTouchTime = performance.now();
      this.pointerInside = true;
      const nx = (touch.clientX / window.innerWidth) * 2 - 1;
      const ny = -(touch.clientY / window.innerHeight) * 2 + 1;
      this.mouseNdc.set(nx, ny);
      const worldPos = this.screenToWorld(touch.clientX, touch.clientY);
      this.mouseWorldTarget.copy(worldPos);
      this.mouseWorldCurrent.copy(worldPos);
      this.cursorActive = 1.0;
      this.triggerClickExplosion(touch.clientX, touch.clientY);
    };

    this.onTouchMove = (event) => {
      if (!isMobileViewport()) return;
      const touch = event.touches && event.touches[0];
      if (!touch) return;
      this.pointerInside = true;
      const nx = (touch.clientX / window.innerWidth) * 2 - 1;
      const ny = -(touch.clientY / window.innerHeight) * 2 + 1;
      this.mouseNdc.set(nx, ny);
      const worldPos = this.screenToWorld(touch.clientX, touch.clientY);
      this.mouseVel.set(
        THREE.MathUtils.clamp(worldPos.x - this.mouseWorldTarget.x, -2.5, 2.5),
        THREE.MathUtils.clamp(worldPos.y - this.mouseWorldTarget.y, -2.5, 2.5)
      );
      this.mouseWorldTarget.copy(worldPos);
      this.cursorActive = 1.0;
    };

    this.onTouchEnd = () => {
      if (!isMobileViewport()) return;
      this.pointerInside = false;
    };

    this.onResize = () => {
      if (!this.renderer || !this.camera) return;
      const mobile = isMobileViewport();
      const width = (mobile && window.visualViewport ? Math.round(window.visualViewport.width) : window.innerWidth) || 1280;
      const height = (mobile && window.visualViewport ? Math.round(window.visualViewport.height) : window.innerHeight) || 720;
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      const maxDpr = mobile ? 1.0 : this.isMobileOrWeak ? 1.15 : 1.5;
      this.pixelRatio = Math.min(window.devicePixelRatio || 1, maxDpr);
      this.renderer.setPixelRatio(this.pixelRatio);
      this.renderer.setSize(width, height);
      if (this.uniforms) {
        this.uniforms.uPixelRatio.value = this.pixelRatio;
        this.uniforms.uOpacityScale.value = this.getOpacityPreset(this.currentOpacityPreset);
        if (this.selectorLayoutActive) {
          const target = this.getSelectorTransform();
          this.uniforms.uShapeOffset.value.set(target.x, target.y, target.z);
          this.uniforms.uShapeScale.value = target.scale;
        }
      }
    };

    this.onOrientationChange = () => {
      if (!isMobileViewport()) return;
      this.onResize();
      this.orientationTimers.forEach((id) => clearTimeout(id));
      this.orientationTimers = [
        setTimeout(() => this.onResize(), 120),
        setTimeout(() => this.onResize(), 350)
      ];
    };

    this.onVisibilityChange = () => {
      if (document.hidden) {
        if (this.rafId) {
          cancelAnimationFrame(this.rafId);
          this.rafId = null;
        }
      } else if (!this.isDestroyed && !this.rafId) {
        this.clock.getDelta();
        this.fpsFrames = 0;
        this.fpsWindowStart = performance.now();
        this.animate();
      }
    };

    this.onMotionChange = (event) => {
      this.reducedMotion = event.matches;
      if (this.uniforms) {
        this.uniforms.uMotionScale.value = this.reducedMotion ? 0.08 : 1.0;
      }
    };

    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    document.addEventListener('mouseleave', this.onPointerLeave);
    window.addEventListener('pointerdown', this.onPointerDown, { passive: true });
    window.addEventListener('touchstart', this.onTouchStart, { passive: true });
    window.addEventListener('touchmove', this.onTouchMove, { passive: true });
    window.addEventListener('touchend', this.onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', this.onTouchEnd, { passive: true });
    window.addEventListener('resize', this.onResize, { passive: true });
    window.addEventListener('orientationchange', this.onOrientationChange, { passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', this.onResize, { passive: true });
    }
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    if (this.motionQuery.addEventListener) {
      this.motionQuery.addEventListener('change', this.onMotionChange);
    }
  }

  /**
   * Automatically lowers active particle count via drawRange if FPS drops below ~50 fps
   */
  monitorPerformance(now) {
    this.fpsFrames += 1;
    const elapsed = now - this.fpsWindowStart;
    if (elapsed < 750) return;

    const fps = (this.fpsFrames * 1000) / elapsed;
    this.fpsFrames = 0;
    this.fpsWindowStart = now;

    if (fps < 50 && this.activeCount > this.minCount) {
      this.lowFpsStreak += 1;
      if (this.lowFpsStreak >= 2) {
        this.activeCount = Math.max(this.minCount, Math.floor(this.activeCount * 0.78));
        this.geometry.setDrawRange(0, this.activeCount);
        if (this.pixelRatio > 1.0) {
          this.pixelRatio = 1.0;
          this.renderer.setPixelRatio(1.0);
          this.uniforms.uPixelRatio.value = 1.0;
        }
        this.lowFpsStreak = 0;
      }
    } else if (fps >= 56) {
      this.lowFpsStreak = 0;
    }
  }

  animate() {
    if (this.isDestroyed || !this.renderer) return;
    this.rafId = requestAnimationFrame(() => this.animate());

    const now = performance.now();
    this.monitorPerformance(now);

    const delta = Math.min(this.clock.getDelta(), 0.05);
    const motionFactor = this.reducedMotion ? 0.08 : 1.0;
    this.elapsedTime += delta * motionFactor;
    this.shapeSpin += delta * motionFactor;

    // Smooth cursor world tracking & spring-back decay when pointer stops or leaves
    this.mouseWorldCurrent.lerp(this.mouseWorldTarget, 0.22);
    this.mouseVel.multiplyScalar(0.84);
    const pointerSpeed = this.mouseVel.length();
    const targetActive = this.pointerInside && !this.reducedMotion ? Math.min(1.0, 0.55 + pointerSpeed * 0.6) : 0.0;
    this.cursorActive += (targetActive - this.cursorActive) * (this.pointerInside ? 0.14 : 0.08);

    const viewportH =
      (isMobileViewport() && window.visualViewport ? window.visualViewport.height : window.innerHeight) || 720;
    const visibleWorldH = 2 * Math.abs(this.camera.position.z) * Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    const cursorWorldRadius = (CURSOR_SCATTER_RADIUS_PX / viewportH) * visibleWorldH;

    this.uniforms.uTime.value = this.elapsedTime;
    this.uniforms.uShapeSpin.value = this.shapeSpin;
    this.uniforms.uMouseWorld.value.copy(this.mouseWorldCurrent);
    this.uniforms.uMouseVel.value.copy(this.mouseVel);
    this.uniforms.uCursorActive.value = this.cursorActive;
    this.uniforms.uCursorRadius.value = cursorWorldRadius;

    // Smooth scroll-velocity decay for radial particle stretch
    this.scrollVelocityCurrent += (this.scrollVelocityTarget - this.scrollVelocityCurrent) * 0.14;
    this.scrollVelocityTarget *= 0.86;
    this.uniforms.uScrollVelocity.value = this.scrollVelocityCurrent;

    // Gentle idle breathing + subtle mouse camera parallax
    const idleX = Math.sin(this.elapsedTime * 0.34) * 0.24 * motionFactor;
    const idleY = Math.cos(this.elapsedTime * 0.27) * 0.18 * motionFactor;
    const parallaxX = this.pointerInside ? this.mouseNdc.x * 0.42 * motionFactor : 0;
    const parallaxY = this.pointerInside ? this.mouseNdc.y * 0.28 * motionFactor : 0;

    this.camera.position.set(
      this.cameraAnchor.x + idleX + parallaxX,
      this.cameraAnchor.y + idleY + parallaxY,
      this.cameraAnchor.z
    );
    this.camera.lookAt(this.lookTarget);

    this.renderer.render(this.scene, this.camera);
  }

  destroy() {
    this.isDestroyed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.orientationTimers) {
      this.orientationTimers.forEach((id) => clearTimeout(id));
    }
    window.removeEventListener('pointermove', this.onPointerMove);
    document.removeEventListener('mouseleave', this.onPointerLeave);
    window.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('touchstart', this.onTouchStart);
    window.removeEventListener('touchmove', this.onTouchMove);
    window.removeEventListener('touchend', this.onTouchEnd);
    window.removeEventListener('touchcancel', this.onTouchEnd);
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('orientationchange', this.onOrientationChange);
    if (window.visualViewport) {
      window.visualViewport.removeEventListener('resize', this.onResize);
    }
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    if (this.motionQuery.removeEventListener) {
      this.motionQuery.removeEventListener('change', this.onMotionChange);
    }
    if (this.renderer) {
      this.renderer.dispose();
    }
  }
}
