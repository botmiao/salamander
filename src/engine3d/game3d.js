// 3D Core Engine, 4-Perspective Cinematic Camera Rig, True 2-Pass Noir Bullet-Time,
// 3-Phase Procedural Sector Director & Full Combat Loop for SALAMANDER XXI.

import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import {
  BIOMES,
  WEAPONS,
  BUFF_POOL,
  SYNERGIES,
  DIFF_CONFIG,
  createDefaultLabSettings
} from '../shared/config.js';
import { audio } from '../shared/audio.js';
import { InputManager } from '../shared/input.js';
import { createPBRTextures, disposePBRTextures } from './textures.js';
import {
  buildPlayerShip,
  buildOptionPod,
  buildCockpitRig,
  buildEnemyModel,
  buildBossModel
} from './models.js';
import { BiomeEnvironment } from './biomes.js';
import { WeaponSystem, WORLD_LAYER, HERO_LAYER } from './weapons.js';

const BEST_SCORE_KEY = 'salamander_xxi_3d_best_v1';

// Flight arena bounds safely inside BiomeEnvironment corridor (HALF_W = 19, HALF_H = 12.5)
const ARENA_X = 13.8;
const ARENA_Y = 8.4;
const ARENA_Z_MIN = -16.0;
const ARENA_Z_MAX = 9.5;

const FWD_VEC = new THREE.Vector3(0, 0, -1);
const UP_VEC = new THREE.Vector3(0, 1, 0);

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _camTargetPos = new THREE.Vector3();
const _camTargetLook = new THREE.Vector3();
const _camTargetUp = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Custom Layer-Selective Render Pass (avoids Three.js RenderPass depth/bg bugs)
// ---------------------------------------------------------------------------
class LayerRenderPass extends Pass {
  constructor(scene, camera, layers, options = {}) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.layerList = Array.isArray(layers) ? layers : [layers];
    this.clear = options.clear !== undefined ? options.clear : true;
    this.clearDepth = !!options.clearDepth;
    this.suppressBackground = !!options.suppressBackground;
    this.needsSwap = false;
  }

  render(renderer, _writeBuffer, readBuffer) {
    const oldAutoClear = renderer.autoClear;
    const oldBg = this.scene.background;
    const oldMask = this.camera.layers.mask;

    renderer.autoClear = false;
    this.camera.layers.disableAll();
    for (let i = 0; i < this.layerList.length; i++) {
      this.camera.layers.enable(this.layerList[i]);
    }
    if (this.suppressBackground) {
      this.scene.background = null;
    }

    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    if (this.clear) {
      renderer.clear(true, true, true);
    } else if (this.clearDepth) {
      renderer.clearDepth();
    }
    renderer.render(this.scene, this.camera);

    this.camera.layers.mask = oldMask;
    this.scene.background = oldBg;
    renderer.autoClear = oldAutoClear;
  }
}

// ---------------------------------------------------------------------------
// True 3D Noir Monochrome Bullet-Time Post-Processing Shader
// Renders Layer 0 world in crisp high-contrast silver-noir grayscale +
// subtle cyan chrono-freeze edge vignette & time-dilation distortion.
// ---------------------------------------------------------------------------
const NoirBulletTimeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uAmount: { value: 0.0 },
    uTime: { value: 0.0 }
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uAmount;
    uniform float uTime;
    varying vec2 vUv;

    void main() {
      vec2 centered = vUv - 0.5;
      float dist = length(centered);

      // Subtle radial time-freeze refraction at screen edges
      float ripple = sin(dist * 26.0 - uTime * 5.0) * 0.0022 * uAmount * smoothstep(0.18, 0.72, dist);
      vec2 uvShift = vUv + normalize(centered + vec2(0.0001)) * ripple;

      vec4 src = texture2D(tDiffuse, clamp(uvShift, 0.001, 0.999));

      // High-contrast monochrome cinema Noir curve (HDR-safe)
      float luma = dot(src.rgb, vec3(0.2126, 0.7152, 0.0722));
      float contrast = pow(max(luma * 1.16, 0.0), 1.14);
      vec3 noir = vec3(contrast) * vec3(0.92, 0.96, 1.05);

      // Subtle filmic scanline micro-grain
      float scan = 0.975 + 0.025 * sin(vUv.y * 540.0 + uTime * 8.0);
      noir *= scan;

      // Cyan chrono-freeze edge vignette
      float vig = smoothstep(0.26, 0.88, dist);
      vec3 cyanFreeze = vec3(0.05, 0.24, 0.34) * vig * 0.42;
      noir = noir * (1.0 - vig * 0.48) + cyanFreeze;

      vec3 finalRgb = mix(src.rgb, noir, clamp(uAmount, 0.0, 1.0));
      gl_FragColor = vec4(finalRgb, src.a);
    }
  `
};

// ---------------------------------------------------------------------------
// Utility Helpers
// ---------------------------------------------------------------------------
function setLayerRecursive(obj, layer) {
  if (!obj) return;
  obj.layers.set(layer);
  if (obj.children && obj.children.length > 0) {
    for (let i = 0; i < obj.children.length; i++) {
      setLayerRecursive(obj.children[i], layer);
    }
  }
}

function enableAllLayersForLights(obj) {
  if (!obj) return;
  if (obj.isLight) {
    obj.layers.enable(WORLD_LAYER);
    obj.layers.enable(HERO_LAYER);
  }
  if (obj.children && obj.children.length > 0) {
    for (let i = 0; i < obj.children.length; i++) {
      enableAllLayersForLights(obj.children[i]);
    }
  }
}

function loadBestScore() {
  try {
    const raw = window.localStorage.getItem(BEST_SCORE_KEY);
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  } catch {
    return 0;
  }
}

function saveBestScore(score) {
  try {
    window.localStorage.setItem(BEST_SCORE_KEY, String(Math.floor(score)));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function isTouchDevice() {
  return (
    typeof window !== 'undefined' &&
    ('ontouchstart' in window || (navigator && navigator.maxTouchPoints > 0))
  );
}

// Biome-curated enemy rosters
const BIOME_ROSTERS = {
  bio: ['bio_eye', 'interceptor', 'gunship', 'meteor'],
  solar: ['meteor', 'interceptor', 'gunship', 'moai'],
  fortress: ['interceptor', 'gunship', 'moai', 'prism'],
  cryo: ['prism', 'interceptor', 'gunship', 'meteor'],
  void: ['prism', 'bio_eye', 'gunship', 'interceptor'],
  forge: ['meteor', 'gunship', 'moai', 'interceptor']
};

const ENEMY_SPECS = {
  interceptor: { name: '拦截机', hp: 28, score: 160, fireCd: 2.1, elite: false },
  gunship: { name: '重装炮艇', hp: 78, score: 420, fireCd: 1.55, elite: true },
  bio_eye: { name: '生体魔眼', hp: 52, score: 280, fireCd: 1.85, elite: false },
  moai: { name: '摩艾石碑', hp: 96, score: 520, fireCd: 1.7, elite: true },
  prism: { name: '晶棱要塞', hp: 82, score: 460, fireCd: 1.5, elite: true },
  meteor: { name: '熔岩陨石', hp: 46, score: 180, fireCd: 99, elite: false }
};

const CAPSULE_TYPES = [
  { type: 'shield', label: 'SHIELD +1', color: 0x38bdf8 },
  { type: 'option', label: 'OPTION POD', color: 0xf97316 },
  { type: 'weapon', label: 'WEAPON BOOST', color: 0xa855f7 },
  { type: 'speed', label: 'OVERDRIVE +35%', color: 0x22d3ee }
];

// ---------------------------------------------------------------------------
// Main 3D Engine Class
// ---------------------------------------------------------------------------
export class Salamander3DEngine {
  constructor(containerEl, callbacks = {}) {
    this.container = containerEl;
    this.callbacks = callbacks || {};
    this.settings = createDefaultLabSettings(isTouchDevice());

    this.destroyed = false;
    this.running = false;
    this.inMission = false;
    this.paused = false;
    this.rafId = null;
    this.lastTimestamp = 0;

    // Dimensions
    this.viewW = Math.max(320, containerEl?.clientWidth || window.innerWidth || 1280);
    this.viewH = Math.max(240, containerEl?.clientHeight || window.innerHeight || 720);

    // Three.js core
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(BIOMES[0].bgHex);

    this.camera = new THREE.PerspectiveCamera(58, this.viewW / this.viewH, 0.15, 420);
    this.camera.position.set(0, 4.2, 16.5);
    this.camera.lookAt(0, 0, -45);
    this.scene.add(this.camera);

    // Renderer
    this.renderer = new THREE.WebGLRenderer({
      antialias: this.settings.quality !== 'low',
      powerPreference: 'high-performance',
      alpha: false
    });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setSize(this.viewW, this.viewH, false);
    this._applyPixelRatio();

    const canvas = this.renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.touchAction = 'none';
    if (this.container) {
      this.container.innerHTML = '';
      this.container.appendChild(canvas);
    }

    // Handle WebGL context loss safely
    this._onContextLost = (e) => {
      e.preventDefault();
    };
    canvas.addEventListener('webglcontextlost', this._onContextLost, false);

    // Global PBR Lighting (enabled on BOTH Layer 0 and Layer 1!)
    this._setupLighting();

    // Post-processing Composer (Normal + True 2-Pass Noir Monochrome Bullet-Time)
    this._setupComposer();

    // Procedural PBR textures, Environment, Input, Weapons
    this.pbrTextures = createPBRTextures();
    this.biomeEnv = new BiomeEnvironment(this.scene, this.pbrTextures);
    this.input = new InputManager(canvas);
    this.weapons = new WeaponSystem(this.scene, null, audio, this.input, HERO_LAYER);

    // Entity groups
    this.heroRoot = new THREE.Group();
    this.worldRoot = new THREE.Group();
    this.scene.add(this.heroRoot);
    this.scene.add(this.worldRoot);

    // First-person cockpit rig attached directly to camera (HERO_LAYER)
    this.cockpitRig = null;
    this.cockpitShipType = null;
    this._ensureCockpitRig('vic_viper');

    // Showcase ship visible behind the lobby overlay
    this.showcaseShip = buildPlayerShip('vic_viper', this.pbrTextures);
    setLayerRecursive(this.showcaseShip.group, HERO_LAYER);
    enableAllLayersForLights(this.showcaseShip.group);
    this.showcaseShip.group.position.set(0, -0.8, 0);
    this.heroRoot.add(this.showcaseShip.group);

    // Dynamic Camera Rig state
    this.activeCameraMode = 'chase';
    this.cockpitOverride = false;
    this.camPos = new THREE.Vector3(0, 4.2, 16.5);
    this.camLook = new THREE.Vector3(0, 0, -45);
    this.camUp = new THREE.Vector3(0, 1, 0);
    this.camShake = 0;
    this.camShakeVec = new THREE.Vector3();
    this.camRoll = 0;
    this.hudPitch = 0;
    this.hudRoll = 0;

    // Campaign & Mission state
    this.score = 0;
    this.bestScore = loadBestScore();
    this.combo = 1;
    this.comboTimer = 0;
    this.maxCombo = 1;
    this.grazeCount = 0;
    this.kills = 0;
    this.bossPartsBroken = 0;
    this.sector = 1;
    this.biome = BIOMES[0];
    this.phase = 'lobby'; // 'lobby' | 'waves' | 'boss_intro' | 'boss' | 'escape' | 'draft' | 'gameover'

    // Bullet-Time Overdrive & Hitstop
    this.overdrive = 60; // 0..100
    this.slowMoTimer = 0;
    this.noirBlend = 0;
    this.hitstopTimer = 0;

    // Wave / Boss / Escape Director timers
    this.phaseTimer = 0;
    this.waveIndex = 0;
    this.wavesPerSector = 4;
    this.waveSpawnTimer = 0;
    this.escapeTimer = 0;
    this.escapeAlarmTick = 0;
    this.boss = null;
    this.enemies = [];
    this.capsules = [];
    this.players = [];
    this.enemyIdSeq = 1;

    // Roguelite state
    this.buffCounts = {};
    this.activeSynergies = [];
    this.draftChoices = [];

    // HUD throttle & live telemetry
    this.hudTimer = 0;
    this.elapsed = 0;
    this.lastLockReticles = [];
    this.lastLockWarning = { active: false, progress: 0, incomingCount: 0, screenMarkers: [] };

    // Load initial biome for rich live Lobby backdrop
    this.biomeEnv.loadBiome(this.biome, this.settings.quality);

    // Resize handling
    this._onResize = () => this._handleResize();
    window.addEventListener('resize', this._onResize);
    if (typeof ResizeObserver !== 'undefined' && this.container) {
      this._resizeObserver = new ResizeObserver(() => this._handleResize());
      this._resizeObserver.observe(this.container);
    }

    // Start loop immediately for live 3D showcase backdrop
    this.running = true;
    this.lastTimestamp = performance.now();
    this._loop = this._loop.bind(this);
    this.rafId = requestAnimationFrame(this._loop);
  }

  // -------------------------------------------------------------------------
  // Setup: Lighting, Post-Processing Composer & Cockpit Rig
  // -------------------------------------------------------------------------
  _setupLighting() {
    this.hemiLight = new THREE.HemisphereLight(0xa5d8ff, 0x1a1026, 1.25);
    this.hemiLight.layers.enable(WORLD_LAYER);
    this.hemiLight.layers.enable(HERO_LAYER);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffffff, 2.35);
    this.keyLight.position.set(16, 24, 18);
    this.keyLight.layers.enable(WORLD_LAYER);
    this.keyLight.layers.enable(HERO_LAYER);
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 1.55);
    this.rimLight.position.set(-18, -10, -24);
    this.rimLight.layers.enable(WORLD_LAYER);
    this.rimLight.layers.enable(HERO_LAYER);
    this.scene.add(this.rimLight);

    this.heroFillLight = new THREE.PointLight(0x7dd3fc, 2.2, 42, 1.4);
    this.heroFillLight.position.set(0, 6, 10);
    this.heroFillLight.layers.enable(WORLD_LAYER);
    this.heroFillLight.layers.enable(HERO_LAYER);
    this.scene.add(this.heroFillLight);
  }

  _setupComposer() {
    this.composer = new EffectComposer(this.renderer);
    this.composer.setSize(this.viewW, this.viewH);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());

    // Normal single-pass render (World + Hero together)
    this.normalPass = new LayerRenderPass(this.scene, this.camera, [WORLD_LAYER, HERO_LAYER], {
      clear: true,
      clearDepth: false,
      suppressBackground: false
    });

    // Noir Bullet-Time Pass 1: World Layer 0 only
    this.worldNoirPass = new LayerRenderPass(this.scene, this.camera, [WORLD_LAYER], {
      clear: true,
      clearDepth: false,
      suppressBackground: false
    });
    this.worldNoirPass.enabled = false;

    // Noir Bullet-Time Pass 2: Monochrome Noir + Cyan Time-Freeze Shader
    this.noirShaderPass = new ShaderPass(NoirBulletTimeShader);
    this.noirShaderPass.enabled = false;

    // Noir Bullet-Time Pass 3: Full-Color Hero Layer 1 on top (clears depth, keeps noir bg!)
    this.heroColorPass = new LayerRenderPass(this.scene, this.camera, [HERO_LAYER], {
      clear: false,
      clearDepth: true,
      suppressBackground: true
    });
    this.heroColorPass.enabled = false;

    // Cinema Unreal Bloom scaled by quality
    const bloomCfg = this._getBloomParams(this.settings.quality);
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(this.viewW, this.viewH),
      bloomCfg.strength,
      bloomCfg.radius,
      bloomCfg.threshold
    );
    this.bloomPass.enabled = this.settings.quality !== 'low';

    // Final ACES tone mapping + SRGB output
    this.outputPass = new OutputPass();

    this.composer.addPass(this.normalPass);
    this.composer.addPass(this.worldNoirPass);
    this.composer.addPass(this.noirShaderPass);
    this.composer.addPass(this.heroColorPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
  }

  _getBloomParams(quality) {
    switch (quality) {
      case 'ultra':
        return { strength: 0.72, radius: 0.42, threshold: 0.76 };
      case 'high':
        return { strength: 0.58, radius: 0.36, threshold: 0.8 };
      case 'medium':
        return { strength: 0.42, radius: 0.28, threshold: 0.85 };
      default:
        return { strength: 0.0, radius: 0.2, threshold: 1.0 };
    }
  }

  _applyPixelRatio() {
    const dpr = window.devicePixelRatio || 1;
    const cap =
      this.settings.quality === 'ultra'
        ? 2.0
        : this.settings.quality === 'high'
          ? 1.75
          : this.settings.quality === 'medium'
            ? 1.35
            : 1.1;
    const targetDpr = Math.min(dpr, cap);
    this.renderer.setPixelRatio(targetDpr);
    if (this.composer) {
      this.composer.setPixelRatio(targetDpr);
    }
  }

  _ensureCockpitRig(shipType) {
    const targetType = shipType === 'lord_british' ? 'lord_british' : 'vic_viper';
    if (this.cockpitRig && this.cockpitShipType === targetType) return;
    if (this.cockpitRig) {
      this.camera.remove(this.cockpitRig.group);
    }
    this.cockpitShipType = targetType;
    this.cockpitRig = buildCockpitRig(targetType, this.pbrTextures);
    setLayerRecursive(this.cockpitRig.group, HERO_LAYER);
    enableAllLayersForLights(this.cockpitRig.group);
    this.cockpitRig.group.visible = false;
    this.camera.add(this.cockpitRig.group);
  }

  _handleResize() {
    if (this.destroyed || !this.container) return;
    const w = Math.max(320, this.container.clientWidth || window.innerWidth || 1280);
    const h = Math.max(240, this.container.clientHeight || window.innerHeight || 720);
    if (w === this.viewW && h === this.viewH) return;
    this.viewW = w;
    this.viewH = h;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    if (this.bloomPass) {
      this.bloomPass.setSize(w, h);
    }
  }

  // -------------------------------------------------------------------------
  // Public API consumed by src/main.js
  // -------------------------------------------------------------------------
  startMission(labSettings = {}) {
    audio.init();
    this.settings = {
      ...createDefaultLabSettings(isTouchDevice()),
      ...this.settings,
      ...labSettings
    };
    this._applyQualitySettings();

    // Hide lobby showcase ship
    if (this.showcaseShip) {
      this.showcaseShip.group.visible = false;
    }

    // Clear previous mission entities
    this._clearMissionEntities();

    // Reset campaign stats
    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.maxCombo = 1;
    this.grazeCount = 0;
    this.kills = 0;
    this.bossPartsBroken = 0;
    this.sector = 1;
    this.overdrive = 60;
    this.slowMoTimer = 0;
    this.noirBlend = 0;
    this.hitstopTimer = 0;
    this.paused = false;
    this.inMission = true;

    this.buffCounts = {};
    this.activeSynergies = [];
    this.draftChoices = [];

    // Camera starting perspective
    this.cockpitOverride = this.settings.cameraMode === 'cockpit';
    this.activeCameraMode = this._resolveDesiredCameraMode();

    // Spawn 1P or 2P players
    this._spawnPlayers();

    // Load Sector 1
    this._startSector(1, false);
    this.callbacks.onPauseChange?.(false);
    this._emitHud(true);
  }

  applyLabSettings(labSettings = {}) {
    const prevQuality = this.settings.quality;
    const prevCamSetting = this.settings.cameraMode;
    this.settings = { ...this.settings, ...labSettings };

    if (prevQuality !== this.settings.quality) {
      this._applyQualitySettings();
      if (this.biomeEnv && this.biome) {
        this.biomeEnv.loadBiome(this.biome, this.settings.quality);
      }
    }

    if (prevCamSetting !== this.settings.cameraMode) {
      this.cockpitOverride = this.settings.cameraMode === 'cockpit';
      this.activeCameraMode = this._resolveDesiredCameraMode();
    }

    // If bullet-time was disabled mid-slowmo, exit cleanly
    if (!this.settings.enableBulletTime && this.slowMoTimer > 0) {
      this.slowMoTimer = 0;
      audio.setBulletTime(false);
    }

    this._emitHud(true);
  }

  pickBuff(buffId) {
    if (this.phase !== 'draft' || !this.inMission) return;
    const buff = BUFF_POOL.find((b) => b.id === buffId) || this.draftChoices[0];
    if (!buff) return;

    this.buffCounts[buff.id] = (this.buffCounts[buff.id] || 0) + 1;
    audio.sfxPowerup();

    // Immediate tactical effects on living players
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (buff.id === 'shield') {
        p.maxShield += 2;
        p.shield = p.maxShield;
      } else if (buff.id === 'overopt') {
        this._addOptionPod(p, 6);
      } else if (buff.id === 'flare_plus') {
        p.maxFlareAmmo = 3 + (this.buffCounts.flare_plus || 0) * 2;
        p.flareAmmo = p.maxFlareAmmo;
        p.flareCd = 0;
      } else if (buff.id === 'chrono') {
        this.overdrive = Math.min(100, this.overdrive + 35);
      }
    }

    // Check newly unlocked synergies
    const prevSynCount = this.activeSynergies.length;
    this._recomputeSynergies();
    if (this.activeSynergies.length > prevSynCount) {
      const newest = this.activeSynergies[this.activeSynergies.length - 1];
      audio.sfxKonami();
      this.callbacks.onBanner?.(
        `${newest.icon} 组合技觉醒 · ${newest.name}`,
        newest.desc,
        'gold'
      );
    } else {
      this.callbacks.onBanner?.(`${buff.icon} 已装载 · ${buff.name}`, buff.desc, 'cyan');
    }

    // Advance to next sector
    this._startSector(this.sector + 1, true);
    this._emitHud(true);
  }

  togglePause() {
    if (!this.inMission || this.phase === 'draft' || this.phase === 'gameover') return;
    this.setPaused(!this.paused);
  }

  setPaused(flag) {
    const next = !!flag;
    if (this.paused === next) return;
    this.paused = next;
    this.callbacks.onPauseChange?.(this.paused);
    this._emitHud(true);
  }

  toggleCockpit() {
    this.cockpitOverride = !this.cockpitOverride;
    this.activeCameraMode = this._resolveDesiredCameraMode();
    audio.sfxLockTick(this.cockpitOverride ? 6 : 2);
    const labelMap = {
      cockpit: '第一人称驾驶舱 · COCKPIT VIEW',
      chase: '3D 追尾视角 · CHASE CAM',
      side: '2.5D 横版侧视 · SIDE CAM',
      top: '2.5D 纵版俯视 · TOP CAM'
    };
    this.callbacks.onBanner?.(
      labelMap[this.activeCameraMode] || '视角切换',
      this.cockpitOverride ? '按 C 键或手柄 RS 退出驾驶舱' : '已切换战术外部镜头',
      'cyan'
    );
    this._emitHud(true);
  }

  selectWeapon(idx) {
    if (!this.inMission || this.players.length === 0) return;
    const clamped = ((Number(idx) || 0) % WEAPONS.length + WEAPONS.length) % WEAPONS.length;
    const p1 = this.players[0];
    if (!p1) return;
    if (!this.settings.enableSpecialWeapons && clamped !== 0) return;
    p1.weaponIdx = clamped;
    p1.weaponId = WEAPONS[clamped].id;
    audio.sfxLockTick(clamped + 1);
    this._emitHud(true);
  }

  triggerMobileAction(action, pressed) {
    if (!this.input) return;
    if (action === 'toggleCockpit' && pressed) {
      this.toggleCockpit();
      return;
    }
    this.input.triggerVirtualAction(action, pressed);
  }

  destroy() {
    this.destroyed = true;
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    window.removeEventListener('resize', this._onResize);
    if (this._resizeObserver) {
      this._resizeObserver.disconnect();
      this._resizeObserver = null;
    }
    if (this.renderer?.domElement) {
      this.renderer.domElement.removeEventListener('webglcontextlost', this._onContextLost);
    }
    audio.setBulletTime(false);
    this._clearMissionEntities();
    this.weapons?.dispose?.();
    this.biomeEnv?.dispose?.();
    this.input?.destroy?.();
    disposePBRTextures(this.pbrTextures);
    this.composer?.dispose?.();
    this.renderer?.dispose?.();
  }

  // -------------------------------------------------------------------------
  // Internal Setup & Cleanup Helpers
  // -------------------------------------------------------------------------
  _applyQualitySettings() {
    this._applyPixelRatio();
    if (this.bloomPass) {
      const cfg = this._getBloomParams(this.settings.quality);
      this.bloomPass.strength = cfg.strength;
      this.bloomPass.radius = cfg.radius;
      this.bloomPass.threshold = cfg.threshold;
      this.bloomPass.enabled = this.settings.quality !== 'low';
    }
  }

  _clearMissionEntities() {
    this.weapons?.clearAll?.();

    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (p.model?.group) this.heroRoot.remove(p.model.group);
      for (let k = 0; k < p.options.length; k++) {
        if (p.options[k].group) this.heroRoot.remove(p.options[k].group);
      }
    }
    this.players = [];

    for (let i = 0; i < this.enemies.length; i++) {
      if (this.enemies[i].group) this.worldRoot.remove(this.enemies[i].group);
    }
    this.enemies = [];

    if (this.boss?.group) {
      this.worldRoot.remove(this.boss.group);
    }
    this.boss = null;

    for (let i = 0; i < this.capsules.length; i++) {
      if (this.capsules[i].group) this.heroRoot.remove(this.capsules[i].group);
    }
    this.capsules = [];

    this.biomeEnv?.setEscapeMode?.(false);
    this.lastLockReticles = [];
    this.lastLockWarning = { active: false, progress: 0, incomingCount: 0, screenMarkers: [] };
  }

  _spawnPlayers() {
    const diff = DIFF_CONFIG[this.settings.diff] || DIFF_CONFIG.normal;
    const baseLives = this.settings.konami
      ? 30
      : Math.max(1, Number(this.settings.startLives ?? diff.startLives ?? 4));
    const baseShield = Math.max(0, Number(this.settings.startShield ?? diff.startShield ?? 2));
    const playerCount = Number(this.settings.players) === 2 ? 2 : 1;

    const p1Type = this.settings.p1Ship === 'lord_british' ? 'lord_british' : 'vic_viper';
    const p2Type = p1Type === 'vic_viper' ? 'lord_british' : 'vic_viper';
    this._ensureCockpitRig(p1Type);

    for (let i = 0; i < playerCount; i++) {
      const shipType = i === 0 ? p1Type : p2Type;
      const model = buildPlayerShip(shipType, this.pbrTextures);
      setLayerRecursive(model.group, HERO_LAYER);
      enableAllLayersForLights(model.group);
      this.heroRoot.add(model.group);

      const startX = playerCount === 2 ? (i === 0 ? -3.4 : 3.4) : 0;
      const pos = new THREE.Vector3(startX, 0, 0);
      model.group.position.copy(pos);

      const player = {
        idx: i,
        shipType,
        model,
        group: model.group,
        muzzlePoints: model.muzzlePoints,
        pos,
        vel: new THREE.Vector3(),
        radius: 1.05,
        alive: true,
        dead: false,
        lives: baseLives,
        shield: baseShield,
        maxShield: Math.max(3, baseShield + 1),
        invulnTimer: 2.0,
        respawnTimer: 0,
        hitFlash: 0,

        // Weapons & Combat
        weaponIdx: 0,
        weaponId: WEAPONS[0].id,
        weaponLevel: this.settings.konami ? 3 : 1,
        fireCd: 0,
        firingVisual: 0,
        lockedTargets: [],

        // Barrel Roll & Countermeasures
        barrelTimer: 0,
        barrelDuration: 0.48,
        barrelCd: 0,
        barrelMaxCd: 1.75,
        barrelDir: 1,
        barrelAngle: 0,

        flareAmmo: 3,
        maxFlareAmmo: 3,
        flareCd: 0,
        flareMaxCd: 4.2,

        // Banking visuals
        bankX: 0,
        bankY: 0,

        // Option pods + breadcrumb trail
        options: [],
        trail: [],
        overdriveActive: false
      };

      // Pre-seed breadcrumb trail for Option pods
      for (let t = 0; t < 48; t++) {
        player.trail.push(pos.clone().add(new THREE.Vector3(0, 0, t * 0.2)));
      }

      // Start with 1 iconic Option pod (2 if Konami code active!)
      this._addOptionPod(player, 4);
      if (this.settings.konami) {
        this._addOptionPod(player, 6);
      }

      this.players.push(player);
    }
  }

  _addOptionPod(player, maxCap = 4) {
    const cap = Math.max(maxCap, (this.buffCounts.overopt || 0) > 0 ? 6 : 4);
    if (player.options.length >= cap) return false;
    const podColor = player.shipType === 'lord_british' ? 0xfbbf24 : 0x38bdf8;
    const pod = buildOptionPod(podColor);
    setLayerRecursive(pod.group, HERO_LAYER);
    pod.group.position.copy(player.pos).add(new THREE.Vector3(0, 0, 2.2));
    this.heroRoot.add(pod.group);
    player.options.push({
      group: pod.group,
      update: pod.update,
      pos: pod.group.position
    });
    return true;
  }

  _recomputeSynergies() {
    const unlocked = [];
    for (let i = 0; i < SYNERGIES.length; i++) {
      const syn = SYNERGIES[i];
      if (syn.requires.every((req) => (this.buffCounts[req] || 0) > 0)) {
        unlocked.push(syn);
      }
    }
    this.activeSynergies = unlocked;
  }

  // -------------------------------------------------------------------------
  // 3-Phase Procedural Sector Director
  // -------------------------------------------------------------------------
  _startSector(sectorNum, healShields = false) {
    this.sector = sectorNum;
    const biomeIdx = (sectorNum - 1) % BIOMES.length;
    this.biome = BIOMES[biomeIdx];

    // Load 3D corridor environment for this biome
    this.biomeEnv.setEscapeMode(false);
    this.biomeEnv.loadBiome(this.biome, this.settings.quality);

    // Clear lingering enemies/bullets safely between sectors
    this.weapons.clearAll();
    for (let i = 0; i < this.enemies.length; i++) {
      if (this.enemies[i].group) this.worldRoot.remove(this.enemies[i].group);
    }
    this.enemies = [];
    if (this.boss?.group) this.worldRoot.remove(this.boss.group);
    this.boss = null;

    // Regenerate shields if player has Nano Regen Shield buff
    if (healShields) {
      const shieldBuff = this.buffCounts.shield || 0;
      for (let i = 0; i < this.players.length; i++) {
        const p = this.players[i];
        if (p.alive) {
          if (shieldBuff > 0) {
            p.shield = Math.min(p.maxShield, p.shield + 2);
          }
          p.flareAmmo = Math.min(p.maxFlareAmmo, p.flareAmmo + 1);
          p.invulnTimer = Math.max(p.invulnTimer, 1.5);
        }
      }
    }

    this.phase = 'waves';
    this.phaseTimer = 0;
    this.waveIndex = 0;
    this.wavesPerSector = Math.min(6, 4 + Math.floor((sectorNum - 1) / 2));
    this.waveSpawnTimer = 0.85;
    this.escapeTimer = 0;

    // Adapt camera perspective smoothly for this biome
    this.activeCameraMode = this._resolveDesiredCameraMode();

    audio.setTheme(this.biome.bgm || 'stage0');
    this.callbacks.onBanner?.(
      `SECTOR 0${sectorNum} · ${this.biome.short}`,
      `${this.biome.name} — 迎击敌军编队`,
      'cyan'
    );
  }

  _resolveDesiredCameraMode() {
    if (this.cockpitOverride) return 'cockpit';
    const pref = this.settings.cameraMode || 'auto';
    if (pref === 'cockpit') return 'cockpit';
    if (pref === 'chase' || pref === 'side' || pref === 'top') return pref;

    // Auto NieR-style cinematic camera director
    if (this.phase === 'escape') return 'chase';
    if (this.phase === 'boss' || this.phase === 'boss_intro') {
      return this.biome?.prefCamera === 'side' ? 'chase' : this.biome?.prefCamera || 'chase';
    }
    return this.biome?.prefCamera || 'chase';
  }

  _spawnNextWave() {
    this.waveIndex++;
    const diff = DIFF_CONFIG[this.settings.diff] || DIFF_CONFIG.normal;
    const density = clamp(Number(this.settings.enemyDensity ?? 1.0), 0.5, 1.8);
    const roster = BIOME_ROSTERS[this.biome.key] || BIOME_ROSTERS.bio;

    const baseCount = Math.max(3, Math.round((4 + Math.min(4, this.waveIndex) + (this.sector - 1) * 0.6) * density));
    const formation = this.waveIndex % 4;

    for (let i = 0; i < baseCount; i++) {
      const isEliteSlot = i === 0 && (this.waveIndex >= 2 || Math.random() < 0.45);
      const type = isEliteSlot
        ? roster[Math.min(roster.length - 1, 2)]
        : roster[i % roster.length];

      const tNorm = baseCount > 1 ? i / (baseCount - 1) - 0.5 : 0;
      let sx = tNorm * 22;
      let sy = Math.sin(i * 1.45) * 6.0;
      let sz = -95 - i * 9;
      let targetZ = -34 - (i % 3) * 9;

      if (this.activeCameraMode === 'side') {
        sx = (Math.random() - 0.5) * 2.2;
        sy = tNorm * 13.5;
        sz = -82 - i * 8;
        targetZ = -28 - (i % 3) * 8;
      } else if (this.activeCameraMode === 'top') {
        sx = tNorm * 22;
        sy = (Math.random() - 0.5) * 2.2;
        sz = -90 - i * 8;
        targetZ = -32 - (i % 3) * 8;
      } else if (formation === 1) {
        // V-Formation swoop
        sx = tNorm * 24;
        sy = 4.2 - Math.abs(tNorm) * 10;
        sz = -92 - Math.abs(tNorm) * 28;
      } else if (formation === 2) {
        // Ring / Helix squadron
        const ang = (i / baseCount) * Math.PI * 2;
        sx = Math.cos(ang) * 10.5;
        sy = Math.sin(ang) * 6.2;
        sz = -98 - i * 6;
      }

      this._spawnEnemy(type, new THREE.Vector3(sx, sy, sz), targetZ, formation, diff);
    }
  }

  _spawnEnemy(type, startPos, targetZ, pattern, diff) {
    const spec = ENEMY_SPECS[type] || ENEMY_SPECS.interceptor;
    const model = buildEnemyModel(type, this.biome, this.pbrTextures);
    setLayerRecursive(model.group, WORLD_LAYER);
    model.group.position.copy(startPos);
    this.worldRoot.add(model.group);

    const hpScale = (diff.enemyHp || 1.0) * (1 + (this.sector - 1) * 0.24);
    const maxHp = Math.round(spec.hp * hpScale);
    const fireRateScale = diff.fireRate || 1.0;

    const enemy = {
      id: `e_${this.enemyIdSeq++}`,
      type,
      name: spec.name,
      model,
      group: model.group,
      pos: startPos.clone(),
      vel: new THREE.Vector3(0, 0, type === 'meteor' ? 32 : 24),
      baseX: startPos.x,
      baseY: startPos.y,
      targetZ,
      pattern,
      radius: model.radius || 1.5,
      hp: maxHp,
      maxHp,
      score: spec.score,
      isElite: !!spec.elite,
      alive: true,
      dead: false,
      hitFlash: 0,
      age: Math.random() * 2.5,
      fireCd: (0.7 + Math.random() * spec.fireCd) / fireRateScale,
      fireInterval: spec.fireCd / fireRateScale
    };

    this.enemies.push(enemy);
    return enemy;
  }

  _startBossIntro() {
    this.phase = 'boss_intro';
    this.phaseTimer = 2.0;
    audio.sfxWarning();
    audio.setTheme('boss');
    this.callbacks.onBanner?.(
      `⚠ WARNING · BOSS APPROACHING`,
      this.biome.bossName,
      'danger'
    );
    this.activeCameraMode = this._resolveDesiredCameraMode();
  }

  _spawnBoss() {
    const diff = DIFF_CONFIG[this.settings.diff] || DIFF_CONFIG.normal;
    const bossModel = buildBossModel(this.biome.bossType, this.biome, this.pbrTextures);
    setLayerRecursive(bossModel.group, WORLD_LAYER);
    const startPos = new THREE.Vector3(0, 0.5, -135);
    bossModel.group.position.copy(startPos);
    this.worldRoot.add(bossModel.group);

    const hpScale = (diff.enemyHp || 1.0) * (1 + (this.sector - 1) * 0.38);
    const coreHp = Math.round(1350 * hpScale);

    // Scale destructible part HP cleanly
    const parts = Array.isArray(bossModel.parts) ? bossModel.parts : [];
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const scaled = Math.round((part.maxHp || 180) * hpScale);
      part.maxHp = scaled;
      part.hp = scaled;
      part.destroyed = !this.settings.enableBossParts;
      if (!this.settings.enableBossParts && part.mesh) {
        part.mesh.visible = true; // still show visually, core takes direct damage
      }
    }

    this.boss = {
      id: `boss_s${this.sector}`,
      name: this.biome.bossName,
      bossType: this.biome.bossType,
      model: bossModel,
      group: bossModel.group,
      coreMesh: bossModel.coreMesh,
      parts: this.settings.enableBossParts ? parts : [],
      allParts: parts,
      pos: startPos.clone(),
      targetZ: -44,
      radius: bossModel.radius || 5.2,
      hp: coreHp,
      maxHp: coreHp,
      alive: true,
      dead: false,
      hitFlash: 0,
      age: 0,
      attackTimer: 1.4,
      attackPhase: 0,
      patternIdx: 0
    };

    this.phase = 'boss';
    this.phaseTimer = 0;
  }

  _startEscapeSprint() {
    this.phase = 'escape';
    this.escapeTimer = 18.0;
    this.escapeAlarmTick = 0;
    this.biomeEnv.setEscapeMode(true);
    this.activeCameraMode = this._resolveDesiredCameraMode();
    audio.setTheme('escape');
    audio.sfxEscapeAlarm();
    this.callbacks.onBanner?.(
      '⚠ REACTOR CRITICAL · 18s ESCAPE!',
      '基地即将自爆！穿行绿色安全闸门，全速突围！',
      'danger'
    );
    this._addCameraShake(0.85);
    this._rumbleAll(0.75, 0.55, 380);
  }

  _finishEscapeSprint() {
    this.biomeEnv.setEscapeMode(false);
    this._addScore(5000, 0);
    this.weapons.spawnShockwave(new THREE.Vector3(0, 0, -20), 0x38bdf8, 22, true);
    audio.sfxExplode(true);
    this._addCameraShake(0.95);
    this._openDraftOrNextSector();
  }

  _openDraftOrNextSector() {
    if (!this.settings.enableRoguelite) {
      this._startSector(this.sector + 1, true);
      return;
    }

    this.phase = 'draft';
    this.slowMoTimer = 0;
    audio.setBulletTime(false);

    // Pick 3 distinct buffs, slightly prioritizing synergy completion!
    const pool = [...BUFF_POOL];
    const weighted = [];
    const wantedForSynergy = new Set();
    for (let i = 0; i < SYNERGIES.length; i++) {
      const syn = SYNERGIES[i];
      const owned = syn.requires.filter((r) => (this.buffCounts[r] || 0) > 0);
      if (owned.length === 1) {
        for (const r of syn.requires) {
          if (!this.buffCounts[r]) wantedForSynergy.add(r);
        }
      }
    }

    while (weighted.length < 3 && pool.length > 0) {
      let pickIdx = Math.floor(Math.random() * pool.length);
      if (weighted.length === 0 && wantedForSynergy.size > 0 && Math.random() < 0.6) {
        const synIdx = pool.findIndex((b) => wantedForSynergy.has(b.id));
        if (synIdx >= 0) pickIdx = synIdx;
      }
      const chosen = pool.splice(pickIdx, 1)[0];
      weighted.push({
        ...chosen,
        level: (this.buffCounts[chosen.id] || 0) + 1
      });
    }

    this.draftChoices = weighted;
    const activeBuffsList = Object.entries(this.buffCounts)
      .filter(([, lv]) => lv > 0)
      .map(([id, level]) => {
        const b = BUFF_POOL.find((x) => x.id === id);
        return b ? { ...b, level } : { id, name: id, icon: '★', level };
      });

    this.callbacks.onBuffDraft?.(
      this.draftChoices,
      activeBuffsList,
      this.activeSynergies,
      this.sector
    );
    this._emitHud(true);
  }

  _triggerGameOver() {
    this.phase = 'gameover';
    this.inMission = false;
    this.slowMoTimer = 0;
    audio.setBulletTime(false);
    audio.setTheme('title');
    this.biomeEnv.setEscapeMode(false);

    if (this.score > this.bestScore) {
      this.bestScore = Math.floor(this.score);
      saveBestScore(this.bestScore);
    }

    this.callbacks.onGameOver?.({
      score: Math.floor(this.score),
      bestScore: this.bestScore,
      sector: this.sector,
      kills: this.kills,
      maxCombo: this.maxCombo,
      graze: this.grazeCount,
      bossPartsBroken: this.bossPartsBroken,
      victory: false
    });
    this._emitHud(true);
  }

  // -------------------------------------------------------------------------
  // Main Animation Loop
  // -------------------------------------------------------------------------
  _loop(timestamp) {
    if (this.destroyed || !this.running) return;
    this.rafId = requestAnimationFrame(this._loop);

    const rawDt = Math.min(0.05, Math.max(0.001, (timestamp - this.lastTimestamp) / 1000));
    this.lastTimestamp = timestamp;
    this.elapsed += rawDt;

    // Poll input every frame (even while paused/lobby for Konami & pause toggle!)
    this.input.poll(rawDt);

    // Check Konami Code anywhere
    if (this.input.consumeKonami()) {
      this.settings.konami = true;
      audio.sfxKonami();
      for (let i = 0; i < this.players.length; i++) {
        this.players[i].lives = Math.max(this.players[i].lives, 30);
        this.players[i].shield = this.players[i].maxShield;
        this.players[i].weaponLevel = 3;
        this._addOptionPod(this.players[i], 6);
      }
      this.callbacks.onBanner?.('★ KONAMI CODE · 30 LIVES ★', '全副武装与 30 条生命已激活！', 'gold');
    }

    // Lobby / Showcase idle flythrough
    if (!this.inMission || this.phase === 'lobby' || this.phase === 'gameover') {
      this._updateShowcase(rawDt);
      this._renderScene();
      return;
    }

    // Check pause edge trigger from P1
    const p1In = this.input.getPlayerInput(0, this.settings);
    if (p1In.pause && this.phase !== 'draft') {
      this.togglePause();
    }

    // Paused or Draft modal open: keep scene gently rendering without stepping combat
    if (this.paused || this.phase === 'draft') {
      this._renderScene();
      return;
    }

    // Hitstop freeze frames (25-60ms cinema impact crunch!)
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
      this._updateCamera(rawDt * 0.25);
      this._renderScene();
      return;
    }

    // Bullet-Time Overdrive time dilation (Hero = 1.0x full speed, World = 0.22x!)
    const bulletTimeActive = this.slowMoTimer > 0 && this.settings.enableBulletTime;
    if (bulletTimeActive) {
      this.slowMoTimer = Math.max(0, this.slowMoTimer - rawDt);
      if (this.slowMoTimer <= 0) {
        audio.setBulletTime(false);
      }
    }
    const targetNoir = bulletTimeActive ? 1.0 : 0.0;
    this.noirBlend += (targetNoir - this.noirBlend) * Math.min(1, rawDt * 11.5);

    const heroDt = rawDt;
    const worldDt = bulletTimeActive ? rawDt * 0.22 : rawDt;

    // Combo decay
    if (this.combo > 1) {
      this.comboTimer -= worldDt;
      if (this.comboTimer <= 0) {
        this.combo = 1;
      }
    }

    // Passive overdrive trickle
    if (!bulletTimeActive) {
      const chronoBonus = 1 + (this.buffCounts.chrono || 0) * 0.35;
      this.overdrive = Math.min(100, this.overdrive + rawDt * 2.2 * chronoBonus);
    }

    // 1. Update Biome 3D Corridor & Escape Obstacles
    const scrollSpeed = this.phase === 'escape' ? 96 : this.phase === 'boss' ? 32 : 48;
    const escapeObstacles = this.biomeEnv.update(
      worldDt,
      scrollSpeed,
      this.activeCameraMode,
      this.phase === 'escape'
    );

    // 2. Update Players (controls, weapons, barrel roll, flares, lock-on, overdrive)
    this._updatePlayers(heroDt, worldDt);

    // 3. Update Sector Director (Waves -> Boss -> Escape -> Draft)
    this._updateDirector(worldDt, heroDt, escapeObstacles);

    // 4. Update Enemies & Boss AI
    this._updateEnemies(worldDt);
    this._updateBoss(worldDt);

    // 5. Update 3D Power-Up Capsules
    this._updateCapsules(heroDt);

    // 6. Enemy Radar Lock-On & Homing Missile Threat
    if (this.phase === 'waves' || this.phase === 'boss') {
      this.lastLockWarning = this.weapons.tryEnemyLockOn(
        worldDt,
        this.enemies,
        this.boss,
        this.players,
        this.settings,
        this.camera,
        this.viewW,
        this.viewH
      );
    } else {
      this.lastLockWarning = { active: false, progress: 0, incomingCount: 0, screenMarkers: [] };
    }

    // 7. Update Weapon System (projectiles, blackholes, lightning, flares, collisions, VFX)
    this.weapons.update(
      heroDt,
      worldDt,
      this.players,
      this.enemies,
      this.boss,
      this.camera,
      this.viewW,
      this.viewH,
      {
        onEnemyDamage: (enemy, dmg, isCrit, ownerIdx, hitPos) =>
          this._handleEnemyDamage(enemy, dmg, isCrit, ownerIdx, hitPos),
        onBossDamage: (partOrNull, dmg, isCrit, ownerIdx, hitPos) =>
          this._handleBossDamage(partOrNull, dmg, isCrit, ownerIdx, hitPos),
        onPlayerHit: (player, pos) => this._handlePlayerHit(player, pos),
        onGraze: (player, pos) => this._handleGraze(player, pos),
        onHitstop: (sec) => {
          this.hitstopTimer = Math.max(this.hitstopTimer, clamp(sec, 0.02, 0.065));
        }
      }
    );

    // 8. Update Cinematic 4-Mode Camera Rig & Cockpit Rig
    this._updateCamera(heroDt);

    // 9. Render Frame (Normal or True 2-Pass Noir Monochrome Bullet-Time)
    this._renderScene();

    // 10. Push HUD snapshot to UI shell (~30Hz for crisp bars & 3D-tracked lock boxes)
    this.hudTimer += rawDt;
    if (this.hudTimer >= 0.032) {
      this.hudTimer = 0;
      this._emitHud(false);
    }
  }

  _updateShowcase(dt) {
    this.biomeEnv.update(dt, 34, 'chase', false);
    if (this.cockpitRig) this.cockpitRig.group.visible = false;
    if (this.showcaseShip) {
      this.showcaseShip.group.visible = true;
      const sx = Math.sin(this.elapsed * 0.75) * 4.2;
      const sy = Math.cos(this.elapsed * 1.1) * 1.8 - 0.6;
      const bankX = Math.cos(this.elapsed * 0.75) * 0.65;
      const bankY = -Math.sin(this.elapsed * 1.1) * 0.45;
      this.showcaseShip.group.position.set(sx, sy, 0);
      this.showcaseShip.update(dt, bankX, bankY, false, 0.75, 0, 0);

      this.camera.position.set(
        sx * 0.35 + Math.sin(this.elapsed * 0.32) * 3.5,
        3.2 + Math.cos(this.elapsed * 0.4) * 1.2,
        14.2
      );
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(sx * 0.25, sy * 0.25, -42);
    }
    this.noirBlend = 0;
  }

  // -------------------------------------------------------------------------
  // Player Controls, Movement, Weapons, Lock-On, Barrel Roll, Flares, Overdrive
  // -------------------------------------------------------------------------
  _updatePlayers(heroDt, _worldDt) {
    const allReticles = [];
    const livingCount = this.players.filter((p) => p.alive).length;
    if (livingCount === 0 && this.players.every((p) => p.lives <= 0 && p.respawnTimer <= 0)) {
      this._triggerGameOver();
      return;
    }

    const rateBuff = this.buffCounts.firerate || 0;
    const chronoBuff = this.buffCounts.chrono || 0;
    const barrelBuff = this.buffCounts.barrel_master || 0;
    const flareBuff = this.buffCounts.flare_plus || 0;
    const hasChronoOver = this.activeSynergies.some((s) => s.id === 'chrono_overload');

    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      const inp = this.input.getPlayerInput(i, this.settings);

      // Respawn timer
      if (!p.alive) {
        if (p.lives > 0) {
          p.respawnTimer -= heroDt;
          if (p.respawnTimer <= 0) {
            p.alive = true;
            p.dead = false;
            p.shield = Math.max(1, Math.min(p.maxShield, this.settings.startShield ?? 2));
            p.invulnTimer = 2.6;
            p.pos.set(this.players.length === 2 ? (i === 0 ? -3 : 3) : 0, 0, 0);
            p.model.group.visible = !(this.activeCameraMode === 'cockpit' && i === 0);
            this.weapons.spawnShockwave(p.pos, 0x38bdf8, 6.5, true);
          }
        }
        continue;
      }

      // Cockpit toggle on P1
      if (i === 0 && inp.toggleCockpit) {
        this.toggleCockpit();
      }

      // Timers
      if (p.invulnTimer > 0) p.invulnTimer = Math.max(0, p.invulnTimer - heroDt);
      if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - heroDt * 5.0);
      if (p.fireCd > 0) p.fireCd = Math.max(0, p.fireCd - heroDt);
      if (p.firingVisual > 0) p.firingVisual = Math.max(0, p.firingVisual - heroDt);
      if (p.barrelCd > 0) p.barrelCd = Math.max(0, p.barrelCd - heroDt);
      if (p.flareCd > 0) {
        p.flareCd = Math.max(0, p.flareCd - heroDt);
        if (p.flareCd <= 0 && p.flareAmmo < p.maxFlareAmmo) {
          p.flareAmmo++;
          if (p.flareAmmo < p.maxFlareAmmo) {
            p.flareCd = p.flareMaxCd;
          }
        }
      }

      p.overdriveActive = this.slowMoTimer > 0;

      // Weapon Switching (5 distinct 3D weapons)
      if (this.settings.enableSpecialWeapons) {
        if (inp.weaponSlot >= 0 && inp.weaponSlot < WEAPONS.length) {
          p.weaponIdx = inp.weaponSlot;
          p.weaponId = WEAPONS[p.weaponIdx].id;
          audio.sfxLockTick(p.weaponIdx + 1);
        } else if (inp.nextWeapon) {
          p.weaponIdx = (p.weaponIdx + 1) % WEAPONS.length;
          p.weaponId = WEAPONS[p.weaponIdx].id;
          audio.sfxLockTick(p.weaponIdx + 1);
        } else if (inp.prevWeapon) {
          p.weaponIdx = (p.weaponIdx - 1 + WEAPONS.length) % WEAPONS.length;
          p.weaponId = WEAPONS[p.weaponIdx].id;
          audio.sfxLockTick(p.weaponIdx + 1);
        }
      } else {
        p.weaponIdx = 0;
        p.weaponId = WEAPONS[0].id;
      }

      // Unified Screen-Space Movement across all 4 camera angles
      const baseSpeed = inp.focus ? 15.5 : 27.5;
      let targetVx = 0;
      let targetVy = 0;
      let targetVz = 0;

      if (this.activeCameraMode === 'side') {
        // Screen right = -Z, screen up = +Y
        targetVz = -inp.moveX * baseSpeed;
        targetVy = -inp.moveY * baseSpeed * 0.92;
        const idealX = this.players.length === 2 ? (i === 0 ? -1.4 : 1.4) : 0;
        targetVx = (idealX - p.pos.x) * 6.5;
      } else if (this.activeCameraMode === 'top') {
        // Screen right = +X, screen up = -Z
        targetVx = inp.moveX * baseSpeed;
        targetVz = inp.moveY * baseSpeed * 0.92;
        targetVy = (0 - p.pos.y) * 6.5;
      } else {
        // 3D Chase & First-Person Cockpit: Screen right = +X, Screen up = +Y (or inverted)
        const ySign = this.settings.invertChaseY ? 1 : -1;
        targetVx = inp.moveX * baseSpeed;
        targetVy = inp.moveY * ySign * baseSpeed * 0.85;
        targetVz = (0 - p.pos.z) * 6.0;
      }

      const accel = Math.min(1, heroDt * 14.0);
      p.vel.x += (targetVx - p.vel.x) * accel;
      p.vel.y += (targetVy - p.vel.y) * accel;
      p.vel.z += (targetVz - p.vel.z) * accel;

      p.pos.addScaledVector(p.vel, heroDt);
      p.pos.x = clamp(p.pos.x, -ARENA_X, ARENA_X);
      p.pos.y = clamp(p.pos.y, -ARENA_Y, ARENA_Y);
      p.pos.z = clamp(p.pos.z, ARENA_Z_MIN, ARENA_Z_MAX);
      p.model.group.position.copy(p.pos);
      p.model.group.updateMatrixWorld(false);

      // Barrel Roll Dodge & Deflect!
      if (inp.barrelRoll && this.settings.enableBarrelRoll && p.barrelCd <= 0 && p.barrelTimer <= 0) {
        const durMult = 1 + 0.35 * barrelBuff;
        const cdMult = Math.pow(0.7, barrelBuff);
        p.barrelDuration = 0.48 * durMult;
        p.barrelTimer = p.barrelDuration;
        p.barrelMaxCd = 1.75 * cdMult;
        p.barrelCd = p.barrelMaxCd;
        p.barrelDir = inp.moveX < -0.15 ? -1 : 1;

        const deflectRes = this.weapons.triggerBarrelDeflect(
          p,
          this.buffCounts,
          this.activeSynergies,
          this.settings
        );
        if (deflectRes && deflectRes.deflectedCount > 0) {
          this._addScore(deflectRes.deflectedCount * 220, i);
          this._addCameraShake(0.35);
          this.callbacks.onBanner?.(
            `🪞 PERFECT DEFLECT ×${deflectRes.deflectedCount}`,
            '滚筒偏转弹幕反击！',
            'gold'
          );
        } else {
          audio.sfxBarrelRoll(false);
        }
      }

      if (p.barrelTimer > 0) {
        p.barrelTimer = Math.max(0, p.barrelTimer - heroDt);
        const prog = 1 - p.barrelTimer / Math.max(0.01, p.barrelDuration);
        p.barrelAngle = prog * Math.PI * 2 * p.barrelDir;
        // Continuously sweep deflect during first 60% of barrel roll!
        if (prog < 0.6) {
          const midDeflect = this.weapons.triggerBarrelDeflect(
            p,
            this.buffCounts,
            this.activeSynergies,
            this.settings
          );
          if (midDeflect && midDeflect.deflectedCount > 0) {
            this._addScore(midDeflect.deflectedCount * 220, i);
          }
        }
      } else {
        p.barrelAngle = 0;
      }

      // Chaff & Flare Countermeasure
      if (inp.flare && this.settings.enableFlares && p.flareAmmo > 0) {
        p.flareAmmo--;
        p.flareMaxCd = 4.2 * Math.pow(0.65, flareBuff);
        if (p.flareCd <= 0) p.flareCd = p.flareMaxCd;
        const flareRes = this.weapons.deployFlare(p, this.buffCounts, this.settings);
        if (flareRes && (flareRes.clearedLocks || flareRes.luredMissiles > 0)) {
          this._addScore(250 + flareRes.luredMissiles * 180, i);
        }
      }

      // Noir Monochrome Bullet-Time Overdrive
      if (inp.overdrive && this.settings.enableBulletTime && this.slowMoTimer <= 0 && this.overdrive >= 45) {
        const dur = 3.8 + chronoBuff * 1.5 + (this.overdrive / 100) * 1.6;
        this.slowMoTimer = dur;
        this.overdrive = 0;
        audio.sfxOverdrive();
        audio.setBulletTime(true);
        this.weapons.spawnShockwave(p.pos, 0x22d3ee, 18, true);
        this._addCameraShake(0.42);
        this._rumbleAll(0.65, 0.35, 240);

        // `purge` roguelite buff clears all enemy bullets into bonus score + 1 shield!
        if ((this.buffCounts.purge || 0) > 0) {
          const cleared = this.weapons.purgeEnemyBullets(p.pos);
          if (cleared > 0) {
            this._addScore(cleared * 120, i);
            p.shield = Math.min(p.maxShield, p.shield + 1);
            if (hasChronoOver) {
              this.overdrive = Math.min(100, this.overdrive + cleared * 2.5);
            }
          }
        }
      }

      // Primary Weapon Fire (STRICTLY MANUAL unless settings.autoFire === true!)
      if (inp.fire && p.fireCd <= 0) {
        const wCfg = WEAPONS[p.weaponIdx] || WEAPONS[0];
        let fireRateMult = (wCfg.fireRate || 1.0) * (1 + 0.22 * rateBuff);
        if (this.slowMoTimer > 0 && hasChronoOver) {
          fireRateMult *= 1.4;
        }
        const baseInterval = 0.145;
        p.fireCd = Math.max(0.055, baseInterval / fireRateMult);
        p.firingVisual = 0.14;

        this.weapons.firePrimary(
          p,
          p.weaponId,
          FWD_VEC,
          this.buffCounts,
          this.activeSynergies,
          this.settings
        );
      }

      // Multi-Target Macross Lock-On Salvo
      const reticles = this.weapons.updateLockOn(
        p,
        inp.lockHold,
        inp.lockReleased,
        this.enemies,
        this.boss,
        this.camera,
        this.viewW,
        this.viewH,
        this.buffCounts,
        this.activeSynergies,
        this.settings
      );
      if (Array.isArray(reticles) && reticles.length > 0) {
        for (let r = 0; r < reticles.length; r++) {
          allReticles.push(reticles[r]);
        }
      }

      // Update Ship 3D Model & Option Pods
      const targetBankX = clamp(p.vel.x / 24, -1, 1);
      const targetBankY = clamp(p.vel.y / 20, -1, 1);
      p.bankX += (targetBankX - p.bankX) * Math.min(1, heroDt * 12);
      p.bankY += (targetBankY - p.bankY) * Math.min(1, heroDt * 12);

      p.model.group.position.copy(p.pos);
      const isCockpitP1 = this.activeCameraMode === 'cockpit' && i === 0;
      const blinkHide = p.invulnTimer > 0 && Math.floor(this.elapsed * 20) % 2 === 0;
      p.model.group.visible = !isCockpitP1 && !blinkHide;

      const shieldRatio = p.maxShield > 0 ? p.shield / p.maxShield : 0;
      p.model.update(
        heroDt,
        p.bankX,
        p.bankY,
        p.firingVisual > 0,
        shieldRatio,
        p.barrelAngle,
        p.hitFlash
      );

      // Update breadcrumb trail & crystalline Option pods
      const head = p.trail[0];
      if (!head || head.distanceToSquared(p.pos) > 0.18) {
        p.trail.unshift(p.pos.clone());
        if (p.trail.length > 56) p.trail.pop();
      }
      for (let k = 0; k < p.options.length; k++) {
        const opt = p.options[k];
        const trailIdx = Math.min(p.trail.length - 1, (k + 1) * 7);
        const anchor = p.trail[trailIdx] || p.pos;
        const orbitAngle = this.elapsed * 2.8 + k * ((Math.PI * 2) / Math.max(1, p.options.length));
        _v1.set(
          anchor.x + Math.cos(orbitAngle) * 1.45,
          anchor.y + Math.sin(orbitAngle) * 1.15,
          anchor.z + 1.35 + k * 0.35
        );
        opt.group.position.lerp(_v1, Math.min(1, heroDt * 11));
        opt.group.visible = !(isCockpitP1 && opt.group.position.z > p.pos.z - 1.2);
        opt.update(heroDt);
      }
    }

    this.lastLockReticles = allReticles;
  }

  // -------------------------------------------------------------------------
  // Sector Director & Escape Obstacle Collisions
  // -------------------------------------------------------------------------
  _updateDirector(worldDt, heroDt, escapeObstacles) {
    this.phaseTimer += worldDt;

    if (this.phase === 'waves') {
      this.waveSpawnTimer -= worldDt;
      if (this.waveIndex < this.wavesPerSector && (this.waveSpawnTimer <= 0 || (this.enemies.length === 0 && this.waveIndex > 0))) {
        this._spawnNextWave();
        const diff = DIFF_CONFIG[this.settings.diff] || DIFF_CONFIG.normal;
        this.waveSpawnTimer = Math.max(3.6, (diff.waveGap || 1.65) * 3.4);
      } else if (this.waveIndex >= this.wavesPerSector && this.enemies.length === 0) {
        this._startBossIntro();
      }
    } else if (this.phase === 'boss_intro') {
      if (this.phaseTimer >= 2.0) {
        this._spawnBoss();
      }
    } else if (this.phase === 'escape') {
      this.escapeTimer = Math.max(0, this.escapeTimer - heroDt);
      this.escapeAlarmTick -= heroDt;
      if (this.escapeAlarmTick <= 0) {
        this.escapeAlarmTick = this.escapeTimer < 5.0 ? 0.62 : 1.15;
        audio.sfxEscapeAlarm();
      }
      this._checkEscapeCollisions(escapeObstacles);
      if (this.escapeTimer <= 0) {
        this._finishEscapeSprint();
      }
    }
  }

  _checkEscapeCollisions(obstacles) {
    if (!obstacles || obstacles.length === 0) return;
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      if (!p.alive || p.invulnTimer > 0 || p.barrelTimer > 0) continue;

      for (let j = 0; j < obstacles.length; j++) {
        const ob = obstacles[j];
        if (Math.abs(ob.z - p.pos.z) > (ob.rz || 1.5) + p.radius * 0.8) continue;

        if (ob.isGate) {
          const inX = Math.abs(p.pos.x - ob.gapX) <= ob.gapW * 0.5 - 0.55;
          const inY = Math.abs(p.pos.y - ob.gapY) <= ob.gapH * 0.5 - 0.55;
          if (!(inX && inY)) {
            this._handlePlayerHit(p, p.pos);
            break;
          }
        } else {
          const dx = p.pos.x - ob.x;
          const dy = p.pos.y - ob.y;
          const hitR = (ob.rx || 1.8) * 0.78 + p.radius * 0.7;
          if (dx * dx + dy * dy < hitR * hitR) {
            this._handlePlayerHit(p, p.pos);
            break;
          }
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // Enemy & Boss AI + Combat Callbacks
  // -------------------------------------------------------------------------
  _updateEnemies(worldDt) {
    const diff = DIFF_CONFIG[this.settings.diff] || DIFF_CONFIG.normal;
    const bulletSpd = 38 * (diff.bulletSpd || 1.0) * (this.settings.enemyBulletSpeed ?? 1.0);
    const livingPlayers = this.players.filter((p) => p.alive);

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (!e.alive || e.dead) {
        this.worldRoot.remove(e.group);
        this.enemies.splice(i, 1);
        continue;
      }

      e.age += worldDt;
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - worldDt * 6.5);

      // Move into engagement zone & weave smoothly
      if (e.type === 'meteor') {
        e.pos.z += e.vel.z * worldDt;
        e.group.rotation.x += worldDt * 1.4;
        e.group.rotation.y += worldDt * 1.1;
      } else {
        if (e.pos.z < e.targetZ) {
          e.pos.z += Math.min(e.targetZ - e.pos.z, 34 * worldDt);
        } else {
          // Gradually drift forward after lingering so waves never stall
          if (e.age > 9.5) {
            e.pos.z += 22 * worldDt;
          }
        }

        const swayAmp = e.isElite ? 3.4 : 4.8;
        if (this.activeCameraMode === 'side') {
          e.pos.y = clamp(e.baseY + Math.sin(e.age * 1.8) * swayAmp, -ARENA_Y, ARENA_Y);
          e.pos.x *= Math.max(0, 1 - worldDt * 3.0);
        } else if (this.activeCameraMode === 'top') {
          e.pos.x = clamp(e.baseX + Math.sin(e.age * 1.8) * swayAmp, -ARENA_X, ARENA_X);
          e.pos.y *= Math.max(0, 1 - worldDt * 3.0);
        } else {
          e.pos.x = clamp(e.baseX + Math.sin(e.age * 1.65) * swayAmp, -ARENA_X, ARENA_X);
          e.pos.y = clamp(e.baseY + Math.cos(e.age * 1.3) * 2.6, -ARENA_Y, ARENA_Y);
        }
      }

      e.group.position.copy(e.pos);
      e.model.update(worldDt, e.hitFlash, e.hp / Math.max(1, e.maxHp));

      // Enemy firing
      if (e.type !== 'meteor' && e.pos.z > -72 && e.pos.z < -8 && livingPlayers.length > 0) {
        e.fireCd -= worldDt;
        if (e.fireCd <= 0) {
          e.fireCd = e.fireInterval * (0.85 + Math.random() * 0.35);
          const target = livingPlayers[i % livingPlayers.length];
          _v1.subVectors(target.pos, e.pos).normalize();

          if (e.type === 'gunship' || e.type === 'prism') {
            // 3-way aimed fan
            for (let k = -1; k <= 1; k++) {
              _v2.copy(_v1);
              _v2.x += k * 0.14;
              if (this.activeCameraMode === 'side') {
                _v2.x = _v1.x;
                _v2.y += k * 0.14;
              }
              _v2.normalize().multiplyScalar(bulletSpd);
              this.weapons.spawnEnemyBullet(e.pos, _v2, this.biome.accentHex || 0xf43f5e, 0.48);
            }
          } else {
            _v2.copy(_v1).multiplyScalar(bulletSpd);
            this.weapons.spawnEnemyBullet(e.pos, _v2, 0xfb7185, 0.44);
          }
        }
      }

      // Check ramming collision with players
      for (let pIdx = 0; pIdx < livingPlayers.length; pIdx++) {
        const p = livingPlayers[pIdx];
        if (p.invulnTimer > 0 || p.barrelTimer > 0) continue;
        const hitR = e.radius * 0.72 + p.radius * 0.75;
        if (e.pos.distanceToSquared(p.pos) < hitR * hitR) {
          this._handlePlayerHit(p, p.pos);
          this._handleEnemyDamage(e, 45, false, p.idx, e.pos);
        }
      }

      // Despawn once past player
      if (e.pos.z > 24) {
        this.worldRoot.remove(e.group);
        this.enemies.splice(i, 1);
      }
    }
  }

  _updateBoss(worldDt) {
    if (!this.boss || !this.boss.alive) return;
    const b = this.boss;
    b.age += worldDt;
    if (b.hitFlash > 0) b.hitFlash = Math.max(0, b.hitFlash - worldDt * 6.0);

    // Fly into boss arena smoothly
    if (b.pos.z < b.targetZ) {
      b.pos.z += Math.min(b.targetZ - b.pos.z, 36 * worldDt);
    } else {
      const hpRatio = b.hp / Math.max(1, b.maxHp);
      const rage = hpRatio < 0.45 ? 1.45 : 1.0;
      b.attackPhase = hpRatio < 0.45 ? 1 : 0;

      if (this.activeCameraMode === 'side') {
        b.pos.y = Math.sin(b.age * 0.9 * rage) * 5.0;
        b.pos.x *= Math.max(0, 1 - worldDt * 3.0);
      } else if (this.activeCameraMode === 'top') {
        b.pos.x = Math.sin(b.age * 0.85 * rage) * 7.8;
        b.pos.y *= Math.max(0, 1 - worldDt * 3.0);
      } else {
        b.pos.x = Math.sin(b.age * 0.75 * rage) * 7.2;
        b.pos.y = Math.cos(b.age * 1.05 * rage) * 3.6;
      }
    }

    b.group.position.copy(b.pos);
    b.model.update(worldDt, b.attackPhase, b.hitFlash);
    b.group.updateMatrixWorld(true);

    // Boss choreographed attack patterns (weakened as destructible parts are broken!)
    const livingPlayers = this.players.filter((p) => p.alive);
    if (b.pos.z >= b.targetZ - 6 && livingPlayers.length > 0) {
      const diff = DIFF_CONFIG[this.settings.diff] || DIFF_CONFIG.normal;
      const intactParts = b.parts.filter((pt) => !pt.destroyed);
      const partFactor = b.parts.length > 0 ? 0.55 + 0.45 * (intactParts.length / b.parts.length) : 1.0;
      const fireRateScale = (diff.fireRate || 1.0) * (1 + b.attackPhase * 0.28);

      b.attackTimer -= worldDt * fireRateScale;
      if (b.attackTimer <= 0) {
        b.patternIdx = (b.patternIdx + 1) % 3;
        b.attackTimer = Math.max(0.85, 1.65 / Math.max(0.55, partFactor));
        const spd = 34 * (diff.bulletSpd || 1.0) * (this.settings.enemyBulletSpeed ?? 1.0);
        const target = livingPlayers[b.patternIdx % livingPlayers.length];

        if (b.patternIdx === 0) {
          // Radial star ring burst from core
          const count = Math.max(6, Math.round(10 * partFactor));
          for (let k = 0; k < count; k++) {
            const ang = (k / count) * Math.PI * 2 + b.age * 0.7;
            _v1.subVectors(target.pos, b.pos).normalize();
            _v2.set(Math.cos(ang) * 0.34, Math.sin(ang) * 0.28, 0);
            _v1.add(_v2).normalize().multiplyScalar(spd * 0.92);
            this.weapons.spawnEnemyBullet(b.pos, _v1, this.biome.accentHex || 0xf43f5e, 0.56);
          }
        } else if (b.patternIdx === 1 && intactParts.length > 0) {
          // Aimed volleys from each intact destructible Boss part!
          for (let k = 0; k < intactParts.length; k++) {
            const part = intactParts[k];
            if (part.mesh) {
              part.mesh.getWorldPosition(_v3);
            } else {
              _v3.copy(b.pos);
            }
            _v1.subVectors(target.pos, _v3).normalize().multiplyScalar(spd * 1.08);
            this.weapons.spawnEnemyBullet(_v3, _v1, 0xfbbf24, 0.52);
          }
        } else {
          // Sweeping 5-bolt aimed spread
          _v1.subVectors(target.pos, b.pos).normalize();
          for (let k = -2; k <= 2; k++) {
            _v2.copy(_v1);
            if (this.activeCameraMode === 'side') {
              _v2.y += k * 0.12;
            } else {
              _v2.x += k * 0.13;
            }
            _v2.normalize().multiplyScalar(spd);
            this.weapons.spawnEnemyBullet(b.pos, _v2, 0xf43f5e, 0.5);
          }
        }
      }
    }
  }

  _handleEnemyDamage(enemy, dmg, isCrit, ownerIdx, hitPos) {
    if (!enemy || !enemy.alive) return;
    enemy.hp -= dmg;
    enemy.hitFlash = 1.0;
    audio.sfxHit(isCrit || enemy.isElite, false, this.combo);

    if (enemy.hp <= 0) {
      enemy.alive = false;
      enemy.dead = true;
      this.kills++;
      this._addScore(enemy.score, ownerIdx);
      this._addOverdrive(enemy.isElite ? 9 : 4.5);

      const pos = hitPos || enemy.pos;
      this.weapons.spawnExplosion(pos, this.biome.accentHex || 0xf97316, enemy.isElite ? 28 : 18, false, enemy.isElite ? 10 : 6);
      this.weapons.spawnShockwave(pos, this.biome.accentHex || 0xf97316, enemy.isElite ? 6.5 : 3.8, false);
      audio.sfxExplode(enemy.isElite);
      if (enemy.isElite) {
        this._addCameraShake(0.28);
        this._rumblePlayer(ownerIdx, 0.25, 0.35, 110);
      }

      // `nova` roguelite buff triggers chain blast!
      if ((this.buffCounts.nova || 0) > 0) {
        this.weapons.triggerNova(
          pos,
          ownerIdx,
          36 * (1 + (this.buffCounts.nova - 1) * 0.4),
          this.enemies,
          this.boss,
          {
            onEnemyDamage: (e2, d2, c2, o2, hp2) => {
              if (e2 !== enemy) this._handleEnemyDamage(e2, d2, c2, o2, hp2);
            },
            onBossDamage: (pt2, d2, c2, o2, hp2) => this._handleBossDamage(pt2, d2, c2, o2, hp2)
          }
        );
      }

      // Drop 3D Power-Up Capsule from elites or ~16% of regular enemies
      if (enemy.isElite || Math.random() < 0.16) {
        this._spawnCapsule(enemy.pos);
      }
    }
  }

  _handleBossDamage(partOrNull, dmg, isCrit, ownerIdx, hitPos) {
    const b = this.boss;
    if (!b || !b.alive) return;

    const pos = hitPos || b.pos;

    if (partOrNull && !partOrNull.destroyed && this.settings.enableBossParts) {
      partOrNull.hp -= dmg;
      b.hitFlash = 0.45;
      audio.sfxHit(isCrit, true, this.combo);

      if (partOrNull.hp <= 0) {
        partOrNull.hp = 0;
        partOrNull.destroyed = true;
        if (partOrNull.mesh) partOrNull.mesh.visible = false;
        this.bossPartsBroken++;
        this._addScore(1500, ownerIdx);
        this._addOverdrive(16);

        // Cinema-grade part-break explosion + Hitstop + Rumble!
        this.weapons.spawnExplosion(pos, 0xfbbf24, 34, false, 14);
        this.weapons.spawnShockwave(pos, 0xfbbf24, 8.5, true);
        audio.sfxPartBreak();
        this.hitstopTimer = Math.max(this.hitstopTimer, 0.048);
        this._addCameraShake(0.55);
        this._rumbleAll(0.75, 0.55, 220);

        // Also deal bonus bleed damage to core on part break
        b.hp = Math.max(1, b.hp - b.maxHp * 0.06);

        const remaining = b.parts.filter((pt) => !pt.destroyed).length;
        this.callbacks.onBanner?.(
          `💥 部位破坏 · ${partOrNull.name || 'ARMOR PART'}`,
          remaining === 0 ? '核心护甲全破！对主核造成全额伤害！' : `剩余武装部位：${remaining}`,
          'gold'
        );
      }
      return;
    }

    // Core damage (armored if outer parts remain, exposed bonus once all broken!)
    const intactCount = b.parts.filter((pt) => !pt.destroyed).length;
    const armorMult = b.parts.length === 0 ? 1.0 : intactCount > 0 ? 0.58 : 1.25;
    b.hp -= dmg * armorMult;
    b.hitFlash = 1.0;
    audio.sfxHit(isCrit, intactCount > 0, this.combo);

    if (b.hp <= 0) {
      b.hp = 0;
      b.alive = false;
      b.dead = true;
      this.kills++;
      this._addScore(6000 + this.sector * 1500, ownerIdx);
      this._addOverdrive(30);

      // Massive multi-burst boss destruction
      this.weapons.spawnExplosion(b.pos, 0xf97316, 48, false, 20);
      this.weapons.spawnShockwave(b.pos, 0xfbbf24, 18, true);
      this.weapons.spawnShockwave(b.pos, 0x38bdf8, 13, true);
      audio.sfxExplode(true);
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.06);
      this._addCameraShake(0.95);
      this._rumbleAll(0.95, 0.75, 360);

      this.worldRoot.remove(b.group);
      this.boss = null;
      this.weapons.purgeEnemyBullets(pos);

      // Trigger Phase 3 Escape Sprint every 2nd sector or Fortress/Forge biomes!
      const shouldEscape =
        this.settings.enableEscape &&
        (this.sector % 2 === 0 || this.biome.key === 'fortress' || this.biome.key === 'forge');

      if (shouldEscape) {
        this._startEscapeSprint();
      } else {
        this._openDraftOrNextSector();
      }
    }
  }

  _handlePlayerHit(player, pos) {
    if (!player || !player.alive || player.invulnTimer > 0 || player.barrelTimer > 0) return;

    player.hitFlash = 1.0;
    this.combo = 1;
    this._addCameraShake(0.65);
    this._rumblePlayer(player.idx, 0.85, 0.65, 240);

    if (player.shield > 0) {
      player.shield--;
      player.invulnTimer = 1.65;
      this.weapons.spawnShockwave(pos || player.pos, 0x38bdf8, 6.2, true);
      this.weapons.spawnExplosion(pos || player.pos, 0x38bdf8, 16, true, 0);
      audio.sfxHit(true, true, 1);
      return;
    }

    // Ship destroyed — lose a life
    player.lives--;
    player.alive = false;
    player.dead = true;
    player.respawnTimer = 1.6;
    player.model.group.visible = false;
    this.weapons.spawnExplosion(player.pos, 0xf43f5e, 34, true, 12);
    this.weapons.spawnShockwave(player.pos, 0xf43f5e, 10.0, true);
    audio.sfxExplode(true);

    if (this.players.every((p) => !p.alive && p.lives <= 0)) {
      this._triggerGameOver();
    }
  }

  _handleGraze(player, pos) {
    if (!player || !player.alive) return;
    this.grazeCount++;
    const grazeBuff = this.buffCounts.graze || 0;
    const hasReflect = this.activeSynergies.some((s) => s.id === 'absolute_reflect');
    const odGain = (3.5 + grazeBuff * 4.0) * (hasReflect ? 1.75 : 1.0);
    this._addOverdrive(odGain);
    this._addScore(65, player.idx);
    audio.sfxGraze();
    this.weapons.spawnExplosion(pos || player.pos, 0x22d3ee, 4, true, 0);
  }

  // -------------------------------------------------------------------------
  // 3D Power-Up Capsules
  // -------------------------------------------------------------------------
  _spawnCapsule(origin) {
    const def = CAPSULE_TYPES[Math.floor(Math.random() * CAPSULE_TYPES.length)];
    const group = new THREE.Group();

    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.85, 0),
      new THREE.MeshStandardMaterial({
        color: def.color,
        emissive: def.color,
        emissiveIntensity: 2.2,
        metalness: 0.4,
        roughness: 0.2
      })
    );
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.18, 0.1, 8, 20),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85 })
    );
    group.add(core, ring);
    setLayerRecursive(group, HERO_LAYER);
    group.position.copy(origin);
    this.heroRoot.add(group);

    this.capsules.push({
      ...def,
      group,
      ring,
      pos: group.position,
      age: 0
    });
  }

  _updateCapsules(dt) {
    for (let i = this.capsules.length - 1; i >= 0; i--) {
      const c = this.capsules[i];
      c.age += dt;
      c.pos.z += 16.5 * dt;
      c.group.rotation.y += dt * 3.2;
      c.ring.rotation.x += dt * 4.1;

      // Magnetic pull toward nearest living player
      let collected = false;
      for (let pIdx = 0; pIdx < this.players.length; pIdx++) {
        const p = this.players[pIdx];
        if (!p.alive) continue;
        const dSq = c.pos.distanceToSquared(p.pos);
        if (dSq < 110) {
          c.pos.lerp(p.pos, Math.min(1, dt * 6.5));
        }
        if (dSq < 6.2) {
          this._applyCapsule(p, c);
          collected = true;
          break;
        }
      }

      if (collected || c.pos.z > 22 || c.age > 14) {
        this.heroRoot.remove(c.group);
        this.capsules.splice(i, 1);
      }
    }
  }

  _applyCapsule(player, capsule) {
    audio.sfxCapsule();
    this._addScore(350, player.idx);
    this.weapons.spawnShockwave(player.pos, capsule.color, 4.6, true);

    if (capsule.type === 'shield') {
      player.shield = Math.min(player.maxShield, player.shield + 1);
    } else if (capsule.type === 'option') {
      if (!this._addOptionPod(player)) {
        this._addScore(800, player.idx);
      }
    } else if (capsule.type === 'weapon') {
      player.weaponLevel = Math.min(3, player.weaponLevel + 1);
    } else if (capsule.type === 'speed') {
      this._addOverdrive(35);
    }
  }

  // -------------------------------------------------------------------------
  // 4-Perspective Cinematic Camera Rig & Cockpit Rig Update
  // -------------------------------------------------------------------------
  _updateCamera(dt) {
    const p1 = this.players[0];
    const living = this.players.filter((p) => p.alive);
    let avgX = 0;
    let avgY = 0;
    let avgZ = 0;
    if (living.length > 0) {
      for (let i = 0; i < living.length; i++) {
        avgX += living[i].pos.x;
        avgY += living[i].pos.y;
        avgZ += living[i].pos.z;
      }
      avgX /= living.length;
      avgY /= living.length;
      avgZ /= living.length;
    }

    const mode = this.activeCameraMode;
    let targetRoll = 0;

    if (mode === 'cockpit' && p1 && p1.alive) {
      // True First-Person Cockpit attached to P1's nose!
      _camTargetPos.set(p1.pos.x, p1.pos.y + 0.32, p1.pos.z - 0.55);
      _camTargetLook.set(
        p1.pos.x + p1.vel.x * 0.14,
        p1.pos.y + 0.32 + p1.vel.y * 0.11,
        p1.pos.z - 64
      );
      _camTargetUp.set(0, 1, 0);

      // Cockpit anti-nausea: cap roll to a sleek ±10° during barrel roll instead of 360° spin!
      if (p1.barrelTimer > 0 && !this.settings.cockpitAntiNausea) {
        targetRoll = p1.barrelAngle;
      } else if (p1.barrelTimer > 0) {
        targetRoll = Math.sin(p1.barrelAngle) * 0.17;
      } else {
        targetRoll = -p1.bankX * 0.14;
      }

      // Snap fast when entering cockpit so player immediately feels seated in the fighter
      const snap = Math.min(1, dt * 18);
      this.camPos.lerp(_camTargetPos, snap);
      this.camLook.lerp(_camTargetLook, snap);
      this.camUp.lerp(_camTargetUp, snap);
    } else if (mode === 'side') {
      // 2.5D Classic Salamander Side View (+X looking into corridor, -Z = screen right)
      _camTargetPos.set(31.0, avgY * 0.18 + 1.2, -14.5);
      _camTargetLook.set(0, avgY * 0.12, -16.5);
      _camTargetUp.set(0, 1, 0);
      const ease = Math.min(1, dt * 4.8);
      this.camPos.lerp(_camTargetPos, ease);
      this.camLook.lerp(_camTargetLook, ease);
      this.camUp.lerp(_camTargetUp, ease);
    } else if (mode === 'top') {
      // 2.5D Classic Salamander Vertical Top-Down View (+Y looking down, -Z = screen up)
      _camTargetPos.set(avgX * 0.18, 32.5, 4.5);
      _camTargetLook.set(avgX * 0.12, 0, -16.5);
      _camTargetUp.set(0, 1, 0);
      const ease = Math.min(1, dt * 4.8);
      this.camPos.lerp(_camTargetPos, ease);
      this.camLook.lerp(_camTargetLook, ease);
      this.camUp.lerp(_camTargetUp, ease);
    } else {
      // 3D Chase View behind ship flying into -Z corridor
      const escapePull = this.phase === 'escape' ? -2.2 : 0;
      _camTargetPos.set(avgX * 0.44, avgY * 0.4 + 4.1, 16.2 + escapePull);
      _camTargetLook.set(avgX * 0.28, avgY * 0.24, -46);
      _camTargetUp.set(0, 1, 0);
      targetRoll = p1 ? -p1.bankX * 0.065 : 0;
      const ease = Math.min(1, dt * 5.2);
      this.camPos.lerp(_camTargetPos, ease);
      this.camLook.lerp(_camTargetLook, ease);
      this.camUp.lerp(_camTargetUp, ease);
    }

    // Dynamic FOV surge during Escape Sprint or Bullet-Time
    const targetFov =
      mode === 'cockpit'
        ? this.phase === 'escape'
          ? 74
          : 66
        : this.phase === 'escape'
          ? 68
          : this.slowMoTimer > 0
            ? 54
            : 58;
    if (Math.abs(this.camera.fov - targetFov) > 0.05) {
      this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 6);
      this.camera.updateProjectionMatrix();
    }

    // Directional camera recoil shake
    if (this.camShake > 0.001) {
      this.camShake = Math.max(0, this.camShake - dt * 2.8);
      const amp = this.camShake * 0.72;
      this.camShakeVec.set(
        (Math.random() - 0.5) * amp,
        (Math.random() - 0.5) * amp,
        (Math.random() - 0.5) * amp * 0.4
      );
    } else {
      this.camShakeVec.set(0, 0, 0);
    }

    this.camRoll += (targetRoll - this.camRoll) * Math.min(1, dt * 11);

    this.camera.position.copy(this.camPos).add(this.camShakeVec);
    this.camera.up.copy(this.camUp).normalize();
    this.camera.lookAt(this.camLook);
    if (Math.abs(this.camRoll) > 0.0005) {
      this.camera.rotateZ(this.camRoll);
    }

    // Update Hero Fill Light position near active players
    this.heroFillLight.position.set(avgX, avgY + 6, avgZ + 10);

    // Update First-Person 3D Cockpit Rig attached to camera
    if (this.cockpitRig) {
      const showCockpit = mode === 'cockpit' && !!p1 && p1.alive;
      this.cockpitRig.group.visible = showCockpit;
      if (showCockpit) {
        const shieldRatio = p1.maxShield > 0 ? p1.shield / p1.maxShield : 0;
        const lockWarnVal = this.lastLockWarning.active
          ? Math.max(this.lastLockWarning.progress || 0, this.lastLockWarning.incomingCount > 0 ? 1 : 0)
          : 0;
        this.cockpitRig.update(
          dt,
          p1.bankX,
          p1.bankY,
          lockWarnVal,
          p1.firingVisual > 0,
          shieldRatio
        );
      }
    }

    // HUD horizon telemetry
    this.hudPitch = p1 ? p1.bankY : 0;
    this.hudRoll = p1 ? p1.bankX : 0;
  }

  // -------------------------------------------------------------------------
  // Render Frame: Normal vs True 2-Pass Noir Monochrome Bullet-Time
  // -------------------------------------------------------------------------
  _renderScene() {
    const useNoirPipeline = this.noirBlend > 0.015;

    if (useNoirPipeline) {
      // TRUE 2-PASS NOIR BULLET-TIME:
      // Pass 1: Layer 0 World -> Pass 2: Monochrome Noir Shader -> Pass 3: Layer 1 Full-Color Hero -> Bloom -> Output
      this.normalPass.enabled = false;
      this.worldNoirPass.enabled = true;
      this.noirShaderPass.enabled = true;
      this.noirShaderPass.uniforms.uAmount.value = this.noirBlend;
      this.noirShaderPass.uniforms.uTime.value = this.elapsed;
      this.heroColorPass.enabled = true;
      this.bloomPass.enabled = this.settings.quality !== 'low';
      this.composer.render();
      return;
    }

    // Fast path for Low quality on mobile when not in Bullet-Time
    if (this.settings.quality === 'low') {
      this.camera.layers.enable(WORLD_LAYER);
      this.camera.layers.enable(HERO_LAYER);
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
      return;
    }

    // Standard Cinema PBR + UnrealBloomPass
    this.normalPass.enabled = true;
    this.worldNoirPass.enabled = false;
    this.noirShaderPass.enabled = false;
    this.heroColorPass.enabled = false;
    this.bloomPass.enabled = true;
    this.composer.render();
  }

  // -------------------------------------------------------------------------
  // Scoring, Overdrive, Shake, Rumble & HUD Snapshot
  // -------------------------------------------------------------------------
  _addScore(pts, _ownerIdx = 0) {
    this.combo = Math.min(99, this.combo + 1);
    this.comboTimer = 3.2;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    const mult = 1 + Math.min(3.0, (this.combo - 1) * 0.05);
    this.score += Math.round(pts * mult);
    if (this.score > this.bestScore) {
      this.bestScore = Math.floor(this.score);
      saveBestScore(this.bestScore);
    }
  }

  _addOverdrive(amount) {
    const chronoBonus = 1 + (this.buffCounts.chrono || 0) * 0.35;
    this.overdrive = Math.min(100, this.overdrive + amount * chronoBonus);
  }

  _addCameraShake(amount) {
    this.camShake = Math.min(1.4, this.camShake + amount);
  }

  _rumblePlayer(playerIdx, strong, weak, ms) {
    const mult = Number(this.settings.rumbleStrength ?? 1.0);
    if (mult <= 0) return;
    this.input?.rumble?.(playerIdx, strong, weak, ms, mult);
  }

  _rumbleAll(strong, weak, ms) {
    for (let i = 0; i < this.players.length; i++) {
      this._rumblePlayer(i, strong, weak, ms);
    }
  }

  _serializePlayerHud(p) {
    if (!p) return null;
    const activeBuffsList = Object.entries(this.buffCounts)
      .filter(([, lv]) => lv > 0)
      .map(([id, level]) => {
        const b = BUFF_POOL.find((x) => x.id === id);
        return b ? { id: b.id, icon: b.icon, name: b.name, level } : { id, icon: '★', name: id, level };
      });
    return {
      alive: p.alive,
      lives: Math.max(0, p.lives),
      shield: p.shield,
      maxShield: p.maxShield,
      weaponId: p.weaponId,
      weaponIdx: p.weaponIdx,
      options: p.options.length,
      barrelCd: p.barrelCd,
      barrelMaxCd: p.barrelMaxCd,
      flareCd: p.flareCd,
      flareMaxCd: p.flareMaxCd,
      flareAmmo: p.flareAmmo,
      maxFlareAmmo: p.maxFlareAmmo,
      buffs: activeBuffsList,
      synergies: this.activeSynergies.map((s) => ({ id: s.id, name: s.name, icon: s.icon }))
    };
  }

  _emitHud(_force = false) {
    if (!this.callbacks.onHudUpdate) return;
    const bossHud =
      this.boss && this.boss.alive
        ? {
            name: this.boss.name,
            hp: Math.max(0, Math.ceil(this.boss.hp)),
            maxHp: Math.max(1, Math.ceil(this.boss.maxHp)),
            parts: this.boss.parts.map((pt) => ({
              id: pt.id,
              name: pt.name || pt.id,
              hp: Math.max(0, Math.ceil(pt.hp)),
              maxHp: Math.max(1, Math.ceil(pt.maxHp)),
              destroyed: !!pt.destroyed
            }))
          }
        : null;

    this.callbacks.onHudUpdate({
      score: Math.floor(this.score),
      bestScore: this.bestScore,
      combo: this.combo,
      graze: this.grazeCount,
      sector: this.sector,
      biomeName: this.biome?.name || '',
      biomeShort: this.biome?.short || '',
      biomeAccent: this.biome?.accent || '#38bdf8',
      cameraMode: this.activeCameraMode,
      phase: this.phase,
      gamepadCount: this.input?.getGamepadCount?.() || 0,
      slowMoActive: this.slowMoTimer > 0 && this.settings.enableBulletTime,
      overdrive: Math.round(this.overdrive),
      escapeActive: this.phase === 'escape',
      escapeTimer: Number(this.escapeTimer.toFixed(1)),
      p1: this._serializePlayerHud(this.players[0]),
      p2: this._serializePlayerHud(this.players[1]),
      boss: bossHud,
      lockReticles: this.lastLockReticles,
      lockWarning: this.lastLockWarning,
      pitch: this.hudPitch,
      roll: this.hudRoll,
      paused: this.paused
    });
  }
}
