import * as THREE from 'three';
import gsap from 'gsap';

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  uniform vec2 uMouse;
  uniform float uMotionScale;
  uniform float uSpread;

  attribute float aScale;
  attribute float aSpeed;
  attribute float aPhase;
  attribute float aBand;

  varying float vAlpha;
  varying float vBand;

  void main() {
    vec3 pos = position;

    // Swirling cyclonic drift around the Z-depth axis
    float angle = uTime * aSpeed * 0.22 * uMotionScale + aPhase;
    float radius = length(pos.xy);
    float swirl = 0.28 / (0.65 + radius * 0.14);

    float cosA = cos(angle * swirl);
    float sinA = sin(angle * swirl);
    vec2 rotated = vec2(
      pos.x * cosA - pos.y * sinA,
      pos.x * sinA + pos.y * cosA
    );
    pos.x = rotated.x;
    pos.y = rotated.y;

    // Gentle barometric wave oscillation
    pos.z += sin(uTime * 0.45 * uMotionScale + aPhase * 2.0 + radius * 0.35) * 0.55;

    // Reactive aerodynamic deflection near mouse projection
    vec2 mouseWorld = uMouse * uSpread;
    vec2 delta = pos.xy - mouseWorld;
    float dist = length(delta);
    float influence = smoothstep(5.8, 0.0, dist) * uMotionScale;
    vec2 dir = dist > 0.001 ? normalize(delta) : vec2(0.0, 1.0);
    vec2 tangent = vec2(-dir.y, dir.x);
    pos.xy += (dir * 1.15 + tangent * 0.85) * influence;
    pos.z += influence * 1.4;

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float depthScale = 24.0 / max(-mvPosition.z, 2.5);
    gl_PointSize = clamp(aScale * depthScale * uPixelRatio, 1.2, 26.0);

    float depthFade = smoothstep(-34.0, -4.0, mvPosition.z);
    vAlpha = depthFade * (0.32 + 0.55 * (1.0 - aBand * 0.45) + influence * 0.3);
    vBand = aBand;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform vec3 uPrimaryColor;
  uniform vec3 uSecondaryColor;
  uniform vec3 uAlertColor;
  uniform float uAlertMix;

  varying float vAlpha;
  varying float vBand;

  void main() {
    vec2 uv = gl_PointCoord - vec2(0.5);
    float d = length(uv);
    if (d > 0.5) discard;

    float core = smoothstep(0.5, 0.04, d);
    float glow = pow(core, 1.9);

    vec3 baseColor = mix(uPrimaryColor, uSecondaryColor, vBand);
    vec3 finalColor = mix(baseColor, uAlertColor, uAlertMix * (0.45 + 0.55 * vBand));

    gl_FragColor = vec4(finalColor, glow * vAlpha);
  }
`;

function detectWeakDevice() {
  const lowCores = typeof navigator.hardwareConcurrency === 'number' && navigator.hardwareConcurrency <= 4;
  const lowMemory = typeof navigator.deviceMemory === 'number' && navigator.deviceMemory <= 4;
  const narrowScreen = window.innerWidth < 768;
  return lowCores || lowMemory || narrowScreen;
}

export class ParticleStorm {
  constructor(container, modelsConfig) {
    this.container = container;
    this.modelsConfig = modelsConfig;
    this.isWeakDevice = detectWeakDevice();
    this.motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reducedMotion = this.motionQuery.matches;

    this.mouseTarget = new THREE.Vector2(0, 0);
    this.mouseCurrent = new THREE.Vector2(0, 0);
    this.lookTarget = new THREE.Vector3(0, 0, -2);
    this.baseCameraPos = new THREE.Vector3(0, 0.2, 16.5);
    this.currentCameraAnchor = this.baseCameraPos.clone();

    this.beacons = new Map();
    this.hoveredModelId = null;
    this.activeModelId = null;
    this.rafId = null;
    this.isDestroyed = false;
    this.clock = new THREE.Clock();
    this.elapsedTime = 0;

    this.cameraTween = null;
    this.lookTween = null;
    this.alertMixTween = null;

    this.init();
  }

  init() {
    if (!this.container) return;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x05070a, 0.022);

    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 720;

    this.camera = new THREE.PerspectiveCamera(52, width / height, 0.1, 100);
    this.camera.position.copy(this.baseCameraPos);
    this.camera.lookAt(this.lookTarget);

    try {
      this.renderer = new THREE.WebGLRenderer({
        antialias: !this.isWeakDevice,
        alpha: true,
        powerPreference: this.isWeakDevice ? 'low-power' : 'high-performance'
      });
    } catch {
      this.renderer = null;
      return;
    }

    const maxDpr = this.isWeakDevice ? 1 : 1.75;
    this.pixelRatio = Math.min(window.devicePixelRatio || 1, maxDpr);
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(width, height);
    this.renderer.setClearColor(0x05070a, 1);

    this.container.appendChild(this.renderer.domElement);

    this.buildParticles();
    this.buildModelBeacons();
    this.bindEvents();
    this.animate();
  }

  buildParticles() {
    const count = this.reducedMotion ? 700 : this.isWeakDevice ? 950 : 3200;
    const positions = new Float32Array(count * 3);
    const scales = new Float32Array(count);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);
    const bands = new Float32Array(count);

    for (let i = 0; i < count; i += 1) {
      const i3 = i * 3;
      const isVortex = i < count * 0.65;

      if (isVortex) {
        const arm = i % 3;
        const radius = 1.6 + Math.pow(Math.random(), 0.72) * 15.5;
        const angle = (arm * Math.PI * 2) / 3 + radius * 0.34 + (Math.random() - 0.5) * 1.1;
        positions[i3] = Math.cos(angle) * radius;
        positions[i3 + 1] = Math.sin(angle) * radius * 0.72;
        positions[i3 + 2] = (Math.random() - 0.5) * 14 - 4.5;
        bands[i] = Math.min(1, radius / 16.5);
      } else {
        positions[i3] = (Math.random() - 0.5) * 34;
        positions[i3 + 1] = (Math.random() - 0.5) * 22;
        positions[i3 + 2] = (Math.random() - 0.5) * 22 - 5;
        bands[i] = 0.65 + Math.random() * 0.35;
      }

      scales[i] = 0.65 + Math.random() * 2.1;
      speeds[i] = 0.35 + Math.random() * 0.9;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aScale', new THREE.BufferAttribute(scales, 1));
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aBand', new THREE.BufferAttribute(bands, 1));

    this.uniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: this.pixelRatio },
      uMouse: { value: new THREE.Vector2(0, 0) },
      uMotionScale: { value: this.reducedMotion ? 0.08 : 1.0 },
      uSpread: { value: 11.5 },
      uPrimaryColor: { value: new THREE.Color('#5CE1FF') },
      uSecondaryColor: { value: new THREE.Color('#8BA8C7') },
      uAlertColor: { value: new THREE.Color('#FF6B5C') },
      uAlertMix: { value: 0.06 }
    };

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending
    });

    this.particleField = new THREE.Points(geometry, material);
    this.scene.add(this.particleField);
  }

  buildModelBeacons() {
    this.beaconGroup = new THREE.Group();
    const ringSegments = this.isWeakDevice ? 36 : 72;

    this.modelsConfig.forEach((model, idx) => {
      const group = new THREE.Group();
      const [x, y, z] = model.sceneTarget.position;
      group.position.set(x, y, z);

      const accent = new THREE.Color(model.accent === 'alert' ? '#FF6B5C' : '#5CE1FF');

      const coreGeo = new THREE.IcosahedronGeometry(0.75, 1);
      const coreMat = new THREE.MeshBasicMaterial({
        color: accent,
        wireframe: true,
        transparent: true,
        opacity: 0.28
      });
      const coreMesh = new THREE.Mesh(coreGeo, coreMat);

      const ringGeo = new THREE.TorusGeometry(1.42, 0.018, 8, ringSegments);
      const ringMat = new THREE.MeshBasicMaterial({
        color: accent,
        transparent: true,
        opacity: 0.34
      });
      const ringMesh = new THREE.Mesh(ringGeo, ringMat);
      ringMesh.rotation.x = Math.PI * 0.38 + idx * 0.2;
      ringMesh.rotation.y = idx * 0.65;

      const outerGeo = new THREE.TorusGeometry(2.05, 0.01, 6, ringSegments);
      const outerMat = new THREE.MeshBasicMaterial({
        color: 0xf2f5f7,
        transparent: true,
        opacity: 0.14
      });
      const outerMesh = new THREE.Mesh(outerGeo, outerMat);
      outerMesh.rotation.x = Math.PI * 0.55;
      outerMesh.rotation.z = idx * 0.5;

      group.add(coreMesh, ringMesh, outerMesh);
      this.beaconGroup.add(group);

      this.beacons.set(model.id, {
        group,
        coreMesh,
        ringMesh,
        outerMesh,
        baseOpacity: 0.28,
        targetScale: 1
      });
    });

    this.scene.add(this.beaconGroup);
  }

  setViewPreset(viewName) {
    if (!this.renderer) return;

    this.activeModelId = null;
    const duration = this.reducedMotion ? 0.01 : 0.95;

    if (viewName === 'hero') {
      this.moveCameraTo(new THREE.Vector3(0, 0.2, 16.5), new THREE.Vector3(0, 0, -2), duration);
      this.setAlertTint(0.06, duration);
    } else if (viewName === 'selector') {
      this.moveCameraTo(new THREE.Vector3(0, 0.35, 13.8), new THREE.Vector3(0, 0, -3.5), duration);
      this.setAlertTint(0.1, duration);
    }
  }

  focusModel(modelConfig) {
    if (!this.renderer || !modelConfig) return;

    this.activeModelId = modelConfig.id;
    const [tx, ty, tz] = modelConfig.sceneTarget.position;
    const [cx, cy, cz] = modelConfig.sceneTarget.camera;
    const duration = this.reducedMotion ? 0.01 : 1.05;

    this.moveCameraTo(new THREE.Vector3(cx, cy, cz), new THREE.Vector3(tx, ty, tz), duration);
    this.setAlertTint(modelConfig.accent === 'alert' ? 0.42 : 0.08, duration);
  }

  setHoveredModel(modelId) {
    this.hoveredModelId = modelId;
    this.beacons.forEach((beacon, id) => {
      const isHighlighted = id === modelId || id === this.activeModelId;
      beacon.targetScale = isHighlighted ? 1.24 : 1.0;
      beacon.coreMesh.material.opacity = isHighlighted ? 0.62 : 0.26;
      beacon.ringMesh.material.opacity = isHighlighted ? 0.72 : 0.32;
    });
  }

  setAlertTint(amount, duration = 0.7) {
    if (!this.uniforms) return;
    if (this.alertMixTween) this.alertMixTween.kill();
    this.alertMixTween = gsap.to(this.uniforms.uAlertMix, {
      value: amount,
      duration: this.reducedMotion ? 0.01 : duration,
      ease: 'power2.out'
    });
  }

  moveCameraTo(destinationPos, destinationLook, duration) {
    if (this.cameraTween) this.cameraTween.kill();
    if (this.lookTween) this.lookTween.kill();

    this.cameraTween = gsap.to(this.currentCameraAnchor, {
      x: destinationPos.x,
      y: destinationPos.y,
      z: destinationPos.z,
      duration,
      ease: 'power3.inOut'
    });

    this.lookTween = gsap.to(this.lookTarget, {
      x: destinationLook.x,
      y: destinationLook.y,
      z: destinationLook.z,
      duration,
      ease: 'power3.inOut'
    });
  }

  bindEvents() {
    this.onPointerMove = (event) => {
      const nx = (event.clientX / window.innerWidth) * 2 - 1;
      const ny = -(event.clientY / window.innerHeight) * 2 + 1;
      this.mouseTarget.set(nx, ny);
    };

    this.onResize = () => {
      if (!this.renderer || !this.camera) return;
      const width = window.innerWidth || 1280;
      const height = window.innerHeight || 720;
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
      const maxDpr = this.isWeakDevice ? 1 : 1.75;
      this.pixelRatio = Math.min(window.devicePixelRatio || 1, maxDpr);
      this.renderer.setPixelRatio(this.pixelRatio);
      this.renderer.setSize(width, height);
      if (this.uniforms) {
        this.uniforms.uPixelRatio.value = this.pixelRatio;
      }
    };

    this.onVisibilityChange = () => {
      if (document.hidden) {
        if (this.rafId) {
          cancelAnimationFrame(this.rafId);
          this.rafId = null;
        }
      } else if (!this.isDestroyed && !this.rafId) {
        this.clock.getDelta();
        this.animate();
      }
    };

    this.onMotionPreferenceChange = (event) => {
      this.reducedMotion = event.matches;
      if (this.uniforms) {
        this.uniforms.uMotionScale.value = this.reducedMotion ? 0.08 : 1.0;
      }
    };

    window.addEventListener('pointermove', this.onPointerMove, { passive: true });
    window.addEventListener('resize', this.onResize, { passive: true });
    document.addEventListener('visibilitychange', this.onVisibilityChange);
    if (this.motionQuery.addEventListener) {
      this.motionQuery.addEventListener('change', this.onMotionPreferenceChange);
    }
  }

  animate() {
    if (this.isDestroyed || !this.renderer) return;
    this.rafId = requestAnimationFrame(() => this.animate());

    const delta = Math.min(this.clock.getDelta(), 0.05);
    const speedFactor = this.reducedMotion ? 0.08 : 1.0;
    this.elapsedTime += delta * speedFactor;

    // Smooth mouse inertia
    this.mouseCurrent.lerp(this.mouseTarget, this.reducedMotion ? 0.04 : 0.075);

    if (this.uniforms) {
      this.uniforms.uTime.value = this.elapsedTime;
      this.uniforms.uMouse.value.copy(this.mouseCurrent);
    }

    // Subtle camera parallax over GSAP anchor
    const parallaxStrength = this.reducedMotion ? 0.06 : 0.55;
    this.camera.position.set(
      this.currentCameraAnchor.x + this.mouseCurrent.x * parallaxStrength,
      this.currentCameraAnchor.y + this.mouseCurrent.y * (parallaxStrength * 0.65),
      this.currentCameraAnchor.z
    );
    this.camera.lookAt(this.lookTarget);

    // Animate 4 model beacons
    this.beacons.forEach((beacon, id) => {
      const isFocused = id === this.activeModelId;
      const rotSpeed = (isFocused ? 0.55 : 0.25) * speedFactor;
      beacon.coreMesh.rotation.y += delta * rotSpeed;
      beacon.coreMesh.rotation.x += delta * rotSpeed * 0.55;
      beacon.ringMesh.rotation.z -= delta * rotSpeed * 0.7;
      beacon.outerMesh.rotation.y += delta * rotSpeed * 0.35;

      const nextScale = THREE.MathUtils.lerp(beacon.group.scale.x, beacon.targetScale, 0.08);
      beacon.group.scale.setScalar(nextScale);
    });

    this.renderer.render(this.scene, this.camera);
  }

  destroy() {
    this.isDestroyed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('resize', this.onResize);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);
    if (this.motionQuery.removeEventListener) {
      this.motionQuery.removeEventListener('change', this.onMotionPreferenceChange);
    }
    if (this.renderer) {
      this.renderer.dispose();
    }
  }
}
