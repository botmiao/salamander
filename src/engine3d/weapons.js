// 3D Combat, 5 Switchable Primary Weapons, Multi-Target Macross Lock-On Salvo,
// Enemy Radar Lock-On + Homing Missiles, Golden Chaff & Flares, Barrel Roll Deflect,
// Roguelite Synergies, and 3D Debris / Spark / Shockwave VFX for SALAMANDER XXI.

import * as THREE from 'three';
import { WEAPONS } from '../shared/config.js';

export const WORLD_LAYER = 0;
export const HERO_LAYER = 1;

const UP_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const DEFAULT_FWD = new THREE.Vector3(0, 0, -1);

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _ndc = new THREE.Vector3();

const WEAPON_MAP = new Map(WEAPONS.map((w) => [w.id, w]));

const MAX_PARTICLES = 260;
const MAX_DEBRIS = 110;
const MAX_SHOCKWAVES = 36;
const MAX_ENEMY_BULLETS = 280;
const MAX_PLAYER_PROJECTILES = 220;
const TRAIL_SEGMENTS = 18;

function setLayerRecursive(obj, layer) {
  if (!obj) return;
  obj.layers.set(layer);
  if (obj.children && obj.children.length > 0) {
    for (let i = 0; i < obj.children.length; i++) {
      setLayerRecursive(obj.children[i], layer);
    }
  }
}

function getBuffLevel(buffs, id) {
  if (!buffs) return 0;
  if (buffs instanceof Map) return Number(buffs.get(id) || 0);
  if (buffs instanceof Set) return buffs.has(id) ? 1 : 0;
  if (Array.isArray(buffs)) {
    let count = 0;
    for (let i = 0; i < buffs.length; i++) {
      const item = buffs[i];
      if (item === id || (item && item.id === id)) count++;
    }
    return count;
  }
  return Number(buffs[id] || 0);
}

function hasSynergy(synergies, id) {
  if (!synergies) return false;
  if (synergies instanceof Set) return synergies.has(id);
  if (synergies instanceof Map) return !!synergies.get(id);
  if (Array.isArray(synergies)) {
    for (let i = 0; i < synergies.length; i++) {
      const s = synergies[i];
      if (s === id || (s && s.id === id)) return true;
    }
    return false;
  }
  return !!synergies[id];
}

function readPos(obj, out) {
  if (!obj) return out.set(0, 0, 0);
  if (obj.isVector3) return out.copy(obj);
  if (obj.pos && obj.pos.isVector3) return out.copy(obj.pos);
  if (obj.pos && typeof obj.pos.x === 'number') return out.set(obj.pos.x, obj.pos.y || 0, obj.pos.z || 0);
  if (obj.position && obj.position.isVector3) return out.copy(obj.position);
  if (obj.position && typeof obj.position.x === 'number') {
    return out.set(obj.position.x, obj.position.y || 0, obj.position.z || 0);
  }
  if (obj.group && obj.group.position) return out.copy(obj.group.position);
  if (obj.mesh && obj.mesh.position) return out.copy(obj.mesh.position);
  if (typeof obj.x === 'number') return out.set(obj.x, obj.y || 0, obj.z || 0);
  return out.set(0, 0, 0);
}

function applyPosDelta(obj, dx, dy, dz) {
  if (!obj) return;
  let movedPos = null;
  if (obj.pos && obj.pos.isVector3) {
    obj.pos.x += dx;
    obj.pos.y += dy;
    obj.pos.z += dz;
    movedPos = obj.pos;
  } else if (obj.pos && typeof obj.pos.x === 'number') {
    obj.pos.x += dx;
    obj.pos.y += dy;
    obj.pos.z += dz;
    movedPos = obj.pos;
  } else if (obj.position && obj.position.isVector3) {
    obj.position.x += dx;
    obj.position.y += dy;
    obj.position.z += dz;
    movedPos = obj.position;
  } else if (typeof obj.x === 'number') {
    obj.x += dx;
    obj.y = (obj.y || 0) + dy;
    obj.z = (obj.z || 0) + dz;
  }
  if (obj.group && obj.group.position && obj.group.position !== movedPos) {
    if (movedPos) obj.group.position.set(movedPos.x, movedPos.y, movedPos.z);
    else {
      obj.group.position.x += dx;
      obj.group.position.y += dy;
      obj.group.position.z += dz;
    }
  }
  if (obj.mesh && obj.mesh.position && obj.mesh.position !== movedPos && (!obj.group || obj.mesh.parent !== obj.group)) {
    if (movedPos) obj.mesh.position.set(movedPos.x, movedPos.y, movedPos.z);
    else {
      obj.mesh.position.x += dx;
      obj.mesh.position.y += dy;
      obj.mesh.position.z += dz;
    }
  }
}

function isAlivePlayer(p) {
  if (!p || p.dead) return false;
  if (p.alive === false) return false;
  if (typeof p.lives === 'number' && p.lives <= 0 && p.alive !== true) return false;
  return true;
}

function isPlayerInvuln(p) {
  if (!p) return false;
  return !!(
    p.invuln > 0 ||
    p.invulnTimer > 0 ||
    p.barrelTimer > 0 ||
    p.isBarrelRolling ||
    p.barrelRollTimer > 0
  );
}

function isAliveEnemy(e) {
  if (!e || e.dead || e.alive === false) return false;
  if (typeof e.hp === 'number' && e.hp <= 0) return false;
  return true;
}

function isAliveBoss(boss) {
  if (!boss || boss.dead || boss.alive === false) return false;
  if (typeof boss.hp === 'number' && boss.hp <= 0) return false;
  return true;
}

function getBossParts(boss) {
  if (!boss) return [];
  if (Array.isArray(boss.parts)) return boss.parts;
  if (boss.model && Array.isArray(boss.model.parts)) return boss.model.parts;
  return [];
}

function getBossPartWorldPos(boss, part, out) {
  if (part && part.mesh && typeof part.mesh.getWorldPosition === 'function') {
    part.mesh.getWorldPosition(out);
    // Guard against unattached meshes stuck at origin when boss is far away
    if (out.lengthSq() > 0.0001 || readPos(boss, _v4).lengthSq() < 1) {
      return out;
    }
  }
  readPos(boss, out);
  if (part && part.localPos) {
    out.x += part.localPos.x || 0;
    out.y += part.localPos.y || 0;
    out.z += part.localPos.z || 0;
  }
  return out;
}

function computeBasis(dir, outFwd, outRight, outUp) {
  outFwd.copy(dir || DEFAULT_FWD);
  if (outFwd.lengthSq() < 1e-6) outFwd.copy(DEFAULT_FWD);
  else outFwd.normalize();
  const refUp = Math.abs(outFwd.y) > 0.92 ? Z_AXIS : UP_AXIS;
  outRight.crossVectors(outFwd, refUp).normalize();
  outUp.crossVectors(outRight, outFwd).normalize();
}

function projectToScreen(worldPos, camera, viewW, viewH, out) {
  if (!camera || !viewW || !viewH) return null;
  _ndc.copy(worldPos).project(camera);
  if (_ndc.z < -1 || _ndc.z > 1) return null;
  const screenX = (_ndc.x * 0.5 + 0.5) * viewW;
  const screenY = (-_ndc.y * 0.5 + 0.5) * viewH;
  if (out) {
    out.x = screenX;
    out.y = screenY;
    out.z = _ndc.z;
    return out;
  }
  return { screenX, screenY, ndcX: _ndc.x, ndcY: _ndc.y, ndcZ: _ndc.z };
}

function createTrailRibbon(startPos, headColorHex, tailColorHex, layer, segments = TRAIL_SEGMENTS) {
  const positions = new Float32Array(segments * 3);
  const colors = new Float32Array(segments * 3);
  const cHead = new THREE.Color(headColorHex);
  const cTail = new THREE.Color(tailColorHex);
  const cTmp = new THREE.Color();

  for (let i = 0; i < segments; i++) {
    const idx = i * 3;
    positions[idx] = startPos.x;
    positions[idx + 1] = startPos.y;
    positions[idx + 2] = startPos.z;
    const t = i / Math.max(1, segments - 1);
    const fade = (1 - t) * (1 - t);
    cTmp.copy(cHead).lerp(cTail, t).multiplyScalar(fade);
    colors[idx] = cTmp.r;
    colors[idx + 1] = cTmp.g;
    colors[idx + 2] = cTmp.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  const line = new THREE.Line(geo, mat);
  line.frustumCulled = false;
  line.layers.set(layer);
  return { line, geo, mat, positions, segments };
}

function pushTrailPoint(trail, pos) {
  const arr = trail.positions;
  for (let i = (trail.segments - 1) * 3; i >= 3; i -= 3) {
    arr[i] = arr[i - 3];
    arr[i + 1] = arr[i - 2];
    arr[i + 2] = arr[i - 1];
  }
  arr[0] = pos.x;
  arr[1] = pos.y;
  arr[2] = pos.z;
  trail.geo.attributes.position.needsUpdate = true;
}

export class WeaponSystem {
  constructor(scene, heroScene, audio, input, heroLayer = HERO_LAYER) {
    this.scene = scene;
    this.worldScene = scene;
    this.heroScene = heroScene || scene;
    this.audio = audio || null;
    this.input = input || null;
    this.heroLayer = heroLayer;
    this.worldLayer = WORLD_LAYER;

    this._uid = 1;
    this._time = 0;
    this._bulletTimeActive = false;
    this._pendingHitstop = 0;

    // Cached view state for screen-space markers
    this._lastCamera = null;
    this._lastViewW = 1280;
    this._lastViewH = 720;

    // Active combat collections
    this.playerProjectiles = [];
    this.blackHoles = [];
    this.lightningBolts = [];
    this._pendingLightning = [];
    this.flares = [];
    this.enemyBullets = [];
    this.enemyMissiles = [];

    // VFX pools
    this.particles = [];
    this.debris = [];
    this.shockwaves = [];
    this.muzzleFlashes = [];

    // Enemy lock-on warning state
    this._enemyLockActive = false;
    this._enemyLockProgress = 0;
    this._enemyLockCooldown = 3.6;
    this._enemyLockBeepTimer = 0;
    this._enemyLockSource = null;
    this._enemyLockTargetIdx = 0;

    // Per-player lock-on & swarm timers
    this._lockScanTimers = new Map();
    this._swarmTimers = new Map();
    this._lastBuffs = null;
    this._lastSynergies = null;
    this._lastSettings = null;

    this._initSharedAssets();
  }

  _initSharedAssets() {
    this._geo = {
      pulseOuter: new THREE.CapsuleGeometry(0.18, 1.45, 4, 8),
      pulseCore: new THREE.CapsuleGeometry(0.09, 1.25, 4, 6),
      laserOuter: new THREE.CylinderGeometry(0.28, 0.28, 6.2, 8, 1, true),
      laserCore: new THREE.CylinderGeometry(0.11, 0.11, 6.0, 6),
      laserCollar: new THREE.TorusGeometry(0.38, 0.06, 6, 12),
      rippleOuter: new THREE.TorusGeometry(1.0, 0.11, 8, 28),
      rippleInner: new THREE.TorusGeometry(0.84, 0.05, 6, 24),
      bhCore: new THREE.SphereGeometry(1.15, 16, 14),
      bhDisk: new THREE.TorusGeometry(2.35, 0.24, 10, 32),
      bhHalo: new THREE.TorusGeometry(3.25, 0.09, 8, 32),
      missileBody: new THREE.ConeGeometry(0.22, 1.35, 6),
      missileThruster: new THREE.ConeGeometry(0.18, 0.7, 6),
      enemyMissileBody: new THREE.ConeGeometry(0.32, 1.8, 7),
      enemyMissileFin: new THREE.BoxGeometry(0.85, 0.08, 0.35),
      deflectSpear: new THREE.OctahedronGeometry(0.45, 0),
      flareCore: new THREE.OctahedronGeometry(0.42, 1),
      flareHalo: new THREE.SphereGeometry(0.95, 10, 8),
      enemyBulletCore: new THREE.SphereGeometry(0.55, 8, 8),
      enemyBulletShell: new THREE.SphereGeometry(1.0, 10, 8),
      spark: new THREE.BoxGeometry(0.11, 0.11, 0.85),
      debrisTetra: new THREE.TetrahedronGeometry(0.42, 0),
      debrisPlate: new THREE.BoxGeometry(0.62, 0.14, 0.44),
      shockwave: new THREE.TorusGeometry(1.0, 0.09, 8, 32),
      flash: new THREE.OctahedronGeometry(0.65, 0)
    };

    this._mat = {
      whiteCore: new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.96
      }),
      pulseGlow: new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }),
      pulseGoldGlow: new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }),
      laserOuter: new THREE.MeshBasicMaterial({
        color: 0x60a5fa,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false
      }),
      laserPrismA: new THREE.MeshBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false
      }),
      laserPrismB: new THREE.MeshBasicMaterial({
        color: 0xe879f9,
        transparent: true,
        opacity: 0.78,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false
      }),
      bhCore: new THREE.MeshBasicMaterial({ color: 0x05020a }),
      bhDisk: new THREE.MeshBasicMaterial({
        color: 0xc084fc,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }),
      bhHalo: new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }),
      missileBody: new THREE.MeshStandardMaterial({
        color: 0xe0f2fe,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.85,
        metalness: 0.7,
        roughness: 0.25
      }),
      missileFlame: new THREE.MeshBasicMaterial({
        color: 0xfde047,
        transparent: true,
        opacity: 0.92,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }),
      enemyMissileBody: new THREE.MeshStandardMaterial({
        color: 0xfecdd3,
        emissive: 0xe11d48,
        emissiveIntensity: 0.75,
        metalness: 0.55,
        roughness: 0.3
      }),
      enemyMissileFlame: new THREE.MeshBasicMaterial({
        color: 0xff2a55,
        transparent: true,
        opacity: 0.95,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }),
      deflectOuter: new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }),
      flareCore: new THREE.MeshBasicMaterial({
        color: 0xfffbeb
      }),
      flareHalo: new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.72,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      }),
      enemyBulletCore: new THREE.MeshBasicMaterial({ color: 0xffffff })
    };
  }

  _addObject(obj, isHero) {
    const layer = isHero ? this.heroLayer : this.worldLayer;
    setLayerRecursive(obj, layer);
    const targetScene = isHero ? this.heroScene : this.worldScene;
    if (targetScene) targetScene.add(obj);
  }

  _removeObject(obj, isHero) {
    if (!obj) return;
    if (obj.parent) obj.parent.remove(obj);
    else {
      const targetScene = isHero ? this.heroScene : this.worldScene;
      if (targetScene) targetScene.remove(obj);
    }
  }

  _getRumbleMult(settings) {
    if (settings && typeof settings.rumbleStrength === 'number') return settings.rumbleStrength;
    if (this._lastSettings && typeof this._lastSettings.rumbleStrength === 'number') {
      return this._lastSettings.rumbleStrength;
    }
    return 1.0;
  }

  _getMuzzlePositions(player, forwardDir) {
    const pPos = readPos(player, _v1).clone();
    computeBasis(forwardDir, _fwd, _right, _up);

    const rawMuzzles = player?.muzzlePoints || player?.model?.muzzlePoints;
    if (Array.isArray(rawMuzzles) && rawMuzzles.length > 0) {
      const out = [];
      for (let i = 0; i < rawMuzzles.length; i++) {
        const m = rawMuzzles[i];
        if (!m) continue;
        const w = new THREE.Vector3(m.x || 0, m.y || 0, m.z || 0);
        if (player.group && typeof player.group.localToWorld === 'function') {
          player.group.updateMatrixWorld?.(false);
          player.group.localToWorld(w);
        } else {
          w.add(pPos);
        }
        out.push(w);
      }
      if (out.length > 0) return out;
    }

    const left = pPos.clone().addScaledVector(_right, -0.95).addScaledVector(_fwd, 1.35);
    const right = pPos.clone().addScaledVector(_right, 0.95).addScaledVector(_fwd, 1.35);
    return [left, right];
  }

  _spawnMuzzleFlash(pos, colorHex, scale = 1.0) {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(this._geo.flash, mat);
    mesh.position.copy(pos);
    mesh.scale.setScalar(scale * 0.75);
    mesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    this._addObject(mesh, true);
    this.muzzleFlashes.push({
      mesh,
      mat,
      life: 0.065,
      maxLife: 0.065,
      baseScale: scale
    });
  }

  // =========================================================================
  // 1. PRIMARY WEAPONS (5 dramatically distinct 3D weapon archetypes)
  // =========================================================================
  firePrimary(player, weaponId = 'pulse', forwardDir = DEFAULT_FWD, buffs = null, synergies = null, settings = null) {
    if (!player || !isAlivePlayer(player)) return;

    this._lastBuffs = buffs;
    this._lastSynergies = synergies;
    if (settings) this._lastSettings = settings;

    const wId = WEAPON_MAP.has(weaponId) ? weaponId : 'pulse';
    const wCfg = WEAPON_MAP.get(wId) || WEAPONS[0];
    const pIdx = player.idx ?? player.index ?? 0;
    const rumbleMult = this._getRumbleMult(settings);

    const dmgBuff = getBuffLevel(buffs, 'damage');
    const rateBuff = getBuffLevel(buffs, 'firerate');
    const critBuff = getBuffLevel(buffs, 'crit');
    const overoptBuff = getBuffLevel(buffs, 'overopt');
    const hasPrism = hasSynergy(synergies, 'prism_singularity');
    const hasStorm = hasSynergy(synergies, 'storm_swarm');
    const hasChronoOver = hasSynergy(synergies, 'chrono_overload');

    const weaponLevel = Math.max(1, Number(player.weaponLevel || player.powerLevel || 1));
    let dmgMult = (settings?.playerDamageMult ?? 1.0) * (1 + 0.28 * dmgBuff) * (1 + (weaponLevel - 1) * 0.14);
    if ((this._bulletTimeActive || player.overdriveActive) && hasChronoOver) {
      dmgMult *= 1.4;
    }

    const spdMult = 1 + 0.15 * rateBuff;
    const critChance = Math.min(0.85, 0.08 + 0.22 * critBuff);
    const baseDmg = 18 * (wCfg.dmg || 1.0) * dmgMult;

    computeBasis(forwardDir, _fwd, _right, _up);
    const fwd = _fwd.clone();
    const right = _right.clone();
    const up = _up.clone();
    const pPos = readPos(player, _v1).clone();
    const muzzles = this._getMuzzlePositions(player, fwd);

    this.audio?.sfxShoot?.(wId);

    if (wId === 'pulse') {
      // Rapid glowing twin/triple plasma bolts with elongated capsules
      const speed = 148 * spdMult;
      const fireTriple = weaponLevel >= 2 || rateBuff >= 1;
      for (let i = 0; i < muzzles.length; i++) {
        this._spawnPulseBolt(muzzles[i], fwd, speed, baseDmg * 0.62, critChance, pIdx, hasPrism, wCfg.hex);
        this._spawnMuzzleFlash(muzzles[i], wCfg.hex, 0.75);
      }
      if (fireTriple) {
        const centerOrigin = pPos.clone().addScaledVector(fwd, 1.75);
        this._spawnPulseBolt(centerOrigin, fwd, speed * 1.08, baseDmg * 0.75, critChance, pIdx, hasPrism, 0x7dd3fc);
        this._spawnMuzzleFlash(centerOrigin, 0xffffff, 0.9);
      }
      if (weaponLevel >= 3) {
        const spreadL = fwd.clone().addScaledVector(right, -0.11).normalize();
        const spreadR = fwd.clone().addScaledVector(right, 0.11).normalize();
        this._spawnPulseBolt(muzzles[0], spreadL, speed * 0.96, baseDmg * 0.5, critChance, pIdx, hasPrism, wCfg.hex);
        this._spawnPulseBolt(
          muzzles[muzzles.length - 1],
          spreadR,
          speed * 0.96,
          baseDmg * 0.5,
          critChance,
          pIdx,
          hasPrism,
          wCfg.hex
        );
      }
      this.input?.rumble?.(pIdx, 0.05, 0.11, 32, rumbleMult);
    } else if (wId === 'laser') {
      // Piercing high-intensity beam cylinder + refraction bounce; splits into prismatic twins with prism_singularity
      const speed = 188 * spdMult;
      const centerOrigin = pPos.clone().addScaledVector(fwd, 3.0);
      if (hasPrism) {
        const dirA = fwd.clone().addScaledVector(right, -0.055).normalize();
        const dirB = fwd.clone().addScaledVector(right, 0.055).normalize();
        this._spawnLaserBeam(
          centerOrigin.clone().addScaledVector(right, -0.55),
          dirA,
          speed,
          baseDmg * 1.05,
          critChance,
          pIdx,
          true,
          this._mat.laserPrismA,
          0x22d3ee,
          1
        );
        this._spawnLaserBeam(
          centerOrigin.clone().addScaledVector(right, 0.55),
          dirB,
          speed,
          baseDmg * 1.05,
          critChance,
          pIdx,
          true,
          this._mat.laserPrismB,
          0xe879f9,
          1
        );
        this._spawnMuzzleFlash(centerOrigin, 0xe879f9, 1.35);
      } else {
        this._spawnLaserBeam(
          centerOrigin,
          fwd,
          speed,
          baseDmg * 1.35,
          critChance,
          pIdx,
          false,
          this._mat.laserOuter,
          wCfg.hex,
          1
        );
        this._spawnMuzzleFlash(centerOrigin, 0x60a5fa, 1.25);
      }
      this.input?.rumble?.(pIdx, 0.14, 0.22, 55, rumbleMult);
    } else if (wId === 'lightning') {
      // Instant jagged 3D arc lightning chaining up to 4 targets (5 with storm_swarm/firerate)
      const origin = pPos.clone().addScaledVector(fwd, 1.6);
      this._spawnMuzzleFlash(origin, 0xc084fc, 1.15);
      this._pendingLightning.push({
        origin,
        forward: fwd,
        ownerIdx: pIdx,
        dmg: baseDmg * 1.12,
        critChance,
        maxChains: 4 + (hasStorm ? 2 : 0) + (rateBuff >= 2 ? 1 : 0),
        hasPrism,
        colorHex: wCfg.hex
      });
      this.input?.rumble?.(pIdx, 0.12, 0.28, 60, rumbleMult);
    } else if (wId === 'blackhole') {
      // Slow gravitational singularity orb with spinning violet accretion ring pulling enemies inward
      const origin = pPos.clone().addScaledVector(fwd, 2.2);
      this._spawnBlackHole(origin, fwd, 26 * spdMult, baseDmg, critChance, pIdx, hasPrism, dmgBuff);
      this._spawnMuzzleFlash(origin, 0xc084fc, 1.55);
      this.input?.rumble?.(pIdx, 0.32, 0.4, 110, rumbleMult);
    } else if (wId === 'ripple') {
      // Expanding translucent glowing 3D torus wave rings that widen as they fly
      const origin = pPos.clone().addScaledVector(fwd, 1.8);
      this._spawnRippleRing(origin, fwd, 76 * spdMult, baseDmg * 1.05, critChance, pIdx, hasPrism, dmgBuff, wCfg.hex);
      this._spawnMuzzleFlash(origin, wCfg.hex, 1.1);
      this.input?.rumble?.(pIdx, 0.1, 0.18, 45, rumbleMult);
    }

    // Companion Option Pod fire (classic Salamander multi-Option firepower!)
    if (Array.isArray(player.options) && player.options.length > 0) {
      const optDmgMult = overoptBuff > 0 ? 1.0 : 0.45;
      for (let i = 0; i < player.options.length; i++) {
        const opt = player.options[i];
        const optPos = readPos(opt, _v2).clone().addScaledVector(fwd, 0.9);
        if (wId === 'laser') {
          this._spawnLaserBeam(
            optPos,
            fwd,
            175 * spdMult,
            baseDmg * 0.65 * optDmgMult,
            critChance,
            pIdx,
            hasPrism,
            this._mat.laserOuter,
            0x38bdf8,
            0
          );
        } else if (wId === 'ripple') {
          this._spawnRippleRing(
            optPos,
            fwd,
            74 * spdMult,
            baseDmg * 0.55 * optDmgMult,
            critChance,
            pIdx,
            hasPrism,
            Math.max(0, dmgBuff - 1),
            0x22d3ee,
            0.72
          );
        } else {
          this._spawnPulseBolt(
            optPos,
            fwd,
            142 * spdMult,
            baseDmg * 0.55 * optDmgMult,
            critChance,
            pIdx,
            hasPrism,
            wCfg.hex
          );
        }
        this._spawnMuzzleFlash(optPos, wCfg.hex, 0.5);
      }
    }
  }

  _spawnPulseBolt(origin, dir, speed, dmg, critChance, ownerIdx, hasPrism, colorHex = 0x38bdf8) {
    if (this.playerProjectiles.length >= MAX_PLAYER_PROJECTILES) {
      this._removePlayerProjectileAt(0);
    }
    const group = new THREE.Group();
    const core = new THREE.Mesh(this._geo.pulseCore, this._mat.whiteCore);
    const outerMat = colorHex === 0xfde047 ? this._mat.pulseGoldGlow : this._mat.pulseGlow;
    const outer = new THREE.Mesh(this._geo.pulseOuter, outerMat);
    group.add(core, outer);
    group.position.copy(origin);
    group.quaternion.setFromUnitVectors(UP_AXIS, dir);
    this._addObject(group, true);

    this.playerProjectiles.push({
      kind: 'pulse',
      mesh: group,
      pos: group.position,
      vel: dir.clone().multiplyScalar(speed),
      radius: 0.72,
      dmg,
      critChance,
      ownerIdx,
      hasPrism,
      colorHex,
      life: 1.9,
      pierce: false,
      hitIds: null
    });
  }

  _spawnLaserBeam(origin, dir, speed, dmg, critChance, ownerIdx, hasPrism, outerMat, colorHex, bouncesLeft = 1) {
    if (this.playerProjectiles.length >= MAX_PLAYER_PROJECTILES) {
      this._removePlayerProjectileAt(0);
    }
    const group = new THREE.Group();
    const core = new THREE.Mesh(this._geo.laserCore, this._mat.whiteCore);
    const outer = new THREE.Mesh(this._geo.laserOuter, outerMat || this._mat.laserOuter);
    const collar = new THREE.Mesh(this._geo.laserCollar, outerMat || this._mat.laserOuter);
    collar.rotation.x = Math.PI * 0.5;
    collar.position.y = 2.0;
    group.add(core, outer, collar);
    group.position.copy(origin);
    group.quaternion.setFromUnitVectors(UP_AXIS, dir);
    this._addObject(group, true);

    this.playerProjectiles.push({
      kind: 'laser',
      mesh: group,
      pos: group.position,
      vel: dir.clone().multiplyScalar(speed),
      radius: 1.05,
      dmg,
      critChance,
      ownerIdx,
      hasPrism,
      colorHex,
      life: 1.5,
      pierce: true,
      bouncesLeft,
      hitIds: new Set()
    });
  }

  _spawnRippleRing(origin, dir, speed, dmg, critChance, ownerIdx, hasPrism, dmgBuff, colorHex = 0x22d3ee, scaleFactor = 1.0) {
    if (this.playerProjectiles.length >= MAX_PLAYER_PROJECTILES) {
      this._removePlayerProjectileAt(0);
    }
    const group = new THREE.Group();
    const outerMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.82,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const innerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const outer = new THREE.Mesh(this._geo.rippleOuter, outerMat);
    const inner = new THREE.Mesh(this._geo.rippleInner, innerMat);
    group.add(outer, inner);
    group.position.copy(origin);
    group.quaternion.setFromUnitVectors(Z_AXIS, dir);
    const startRadius = 1.05 * scaleFactor;
    group.scale.set(startRadius, startRadius, 1);
    this._addObject(group, true);

    this.playerProjectiles.push({
      kind: 'ripple',
      mesh: group,
      pos: group.position,
      vel: dir.clone().multiplyScalar(speed),
      radius: startRadius,
      maxRadius: (8.6 + dmgBuff * 1.15) * scaleFactor,
      growRate: 6.4 * scaleFactor,
      dmg,
      critChance,
      ownerIdx,
      hasPrism,
      colorHex,
      life: 1.65,
      maxLife: 1.65,
      pierce: true,
      hitIds: new Set(),
      ownMats: [outerMat, innerMat]
    });
  }

  _spawnBlackHole(origin, dir, speed, dmg, critChance, ownerIdx, hasPrism, dmgBuff) {
    const group = new THREE.Group();
    const core = new THREE.Mesh(this._geo.bhCore, this._mat.bhCore);
    const disk = new THREE.Mesh(this._geo.bhDisk, this._mat.bhDisk);
    disk.rotation.x = Math.PI * 0.42;
    const halo = new THREE.Mesh(this._geo.bhHalo, this._mat.bhHalo);
    halo.rotation.y = Math.PI * 0.25;
    group.add(core, disk, halo);
    group.position.copy(origin);
    this._addObject(group, true);

    this.blackHoles.push({
      mesh: group,
      disk,
      halo,
      pos: group.position,
      vel: dir.clone().multiplyScalar(speed),
      pullRadius: 27 + dmgBuff * 3.0,
      damageRadius: 9.8 + dmgBuff * 0.9,
      tickDmg: dmg * 0.34,
      collapseDmg: dmg * 2.15,
      critChance,
      ownerIdx,
      hasPrism,
      tickTimer: 0.05,
      life: 3.35,
      maxLife: 3.35
    });
  }

  _spawnLightningVisual(pA, pB, colorHex = 0xa855f7) {
    const segs = 9;
    const corePositions = new Float32Array((segs + 1) * 3);
    const glowPositions = new Float32Array((segs + 1) * 3);
    const fillJagged = (arr, amp) => {
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const j = i === 0 || i === segs ? 0 : Math.sin(t * Math.PI) * amp;
        arr[i * 3] = pA.x + (pB.x - pA.x) * t + (Math.random() - 0.5) * j;
        arr[i * 3 + 1] = pA.y + (pB.y - pA.y) * t + (Math.random() - 0.5) * j;
        arr[i * 3 + 2] = pA.z + (pB.z - pA.z) * t + (Math.random() - 0.5) * j;
      }
    };
    fillJagged(corePositions, 1.35);
    fillJagged(glowPositions, 2.15);

    const coreGeo = new THREE.BufferGeometry();
    coreGeo.setAttribute('position', new THREE.BufferAttribute(corePositions, 3));
    const coreMat = new THREE.LineBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const coreLine = new THREE.Line(coreGeo, coreMat);
    coreLine.frustumCulled = false;

    const glowGeo = new THREE.BufferGeometry();
    glowGeo.setAttribute('position', new THREE.BufferAttribute(glowPositions, 3));
    const glowMat = new THREE.LineBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const glowLine = new THREE.Line(glowGeo, glowMat);
    glowLine.frustumCulled = false;

    const group = new THREE.Group();
    group.add(coreLine, glowLine);
    this._addObject(group, true);

    this.lightningBolts.push({
      group,
      pA: pA.clone(),
      pB: pB.clone(),
      segs,
      coreGeo,
      glowGeo,
      coreMat,
      glowMat,
      corePositions,
      glowPositions,
      life: 0.17,
      maxLife: 0.17
    });
  }

  _collectTargets(enemies, boss, includeEnemyMissiles = true) {
    const list = [];
    if (Array.isArray(enemies)) {
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!isAliveEnemy(e)) continue;
        const pos = readPos(e, new THREE.Vector3());
        list.push({
          kind: 'enemy',
          id: e.id ?? (e._wid || (e._wid = `e_${++this._uid}`)),
          ref: e,
          pos,
          radius: e.radius ?? 1.5,
          label: e.label || e.name || (e.type ? String(e.type).toUpperCase() : 'HOSTILE')
        });
      }
    }
    if (isAliveBoss(boss)) {
      const parts = getBossParts(boss);
      let intactParts = 0;
      for (let i = 0; i < parts.length; i++) {
        const pt = parts[i];
        if (!pt || pt.destroyed || (typeof pt.hp === 'number' && pt.hp <= 0)) continue;
        intactParts++;
        const pos = getBossPartWorldPos(boss, pt, new THREE.Vector3());
        list.push({
          kind: 'bossPart',
          id: pt.id || `bpart_${i}`,
          ref: pt,
          boss,
          pos,
          radius: pt.radius ?? 2.2,
          label: pt.name || `PART-${i + 1}`
        });
      }
      const corePos = readPos(boss, new THREE.Vector3());
      list.push({
        kind: 'bossCore',
        id: boss.id || 'boss_core',
        ref: boss,
        boss,
        pos: corePos,
        radius: boss.radius ?? boss.model?.radius ?? 4.2,
        label: intactParts > 0 ? 'CORE' : 'BOSS CORE'
      });
    }
    if (includeEnemyMissiles && this.enemyMissiles.length > 0) {
      for (let i = 0; i < this.enemyMissiles.length; i++) {
        const m = this.enemyMissiles[i];
        if (!m || m.dead) continue;
        list.push({
          kind: 'enemyMissile',
          id: m.id,
          ref: m,
          pos: m.pos.clone(),
          radius: m.radius + 0.5,
          label: 'MISSILE'
        });
      }
    }
    return list;
  }

  _resolveLightningStrike(strike, enemies, boss, callbacks) {
    const targets = this._collectTargets(enemies, boss, true);
    const hitIds = new Set();
    let curOrigin = strike.origin.clone();
    let curDir = strike.forward.clone().normalize();
    let chainDmg = strike.dmg;

    for (let hop = 0; hop < strike.maxChains; hop++) {
      let best = null;
      let bestScore = Infinity;
      const maxRange = hop === 0 ? 115 : 38;

      for (let i = 0; i < targets.length; i++) {
        const t = targets[i];
        if (hitIds.has(t.id)) continue;
        _v2.subVectors(t.pos, curOrigin);
        const dist = _v2.length();
        if (dist > maxRange || dist < 0.01) continue;

        if (hop === 0) {
          const dot = _v2.dot(curDir) / dist;
          if (dot < 0.35) continue; // Forward targeting cone
          const score = dist * (1.45 - dot);
          if (score < bestScore) {
            bestScore = score;
            best = t;
          }
        } else {
          if (dist < bestScore) {
            bestScore = dist;
            best = t;
          }
        }
      }

      if (!best) {
        if (hop === 0) {
          // Dramatic forward crackling arc even into empty space
          const endPt = curOrigin.clone().addScaledVector(curDir, 54);
          this._spawnLightningVisual(curOrigin, endPt, strike.colorHex);
          this.spawnExplosion(endPt, strike.colorHex, 5, true, 0);
        }
        break;
      }

      hitIds.add(best.id);
      this._spawnLightningVisual(curOrigin, best.pos, strike.colorHex);
      this.spawnExplosion(best.pos, strike.colorHex, 8, true, 1);

      const isCrit = Math.random() < strike.critChance;
      const finalDmg = chainDmg * (isCrit ? 2.1 : 1.0);
      this._applyTargetDamage(best, finalDmg, isCrit, strike.ownerIdx, best.pos, strike.hasPrism, enemies, boss, callbacks);

      curOrigin = best.pos.clone();
      chainDmg *= 0.84;
    }
  }

  _applyTargetDamage(target, dmg, isCrit, ownerIdx, hitPos, hasPrism, enemies, boss, callbacks) {
    if (target.kind === 'enemyMissile') {
      const m = target.ref;
      if (m && !m.dead) {
        m.hp -= dmg;
        if (m.hp <= 0) {
          this._destroyEnemyMissile(m, true, ownerIdx);
        }
      }
      return;
    }

    if (target.kind === 'enemy') {
      callbacks?.onEnemyDamage?.(target.ref, dmg, isCrit, ownerIdx, hitPos.clone());
    } else if (target.kind === 'bossPart') {
      callbacks?.onBossDamage?.(target.ref, dmg, isCrit, ownerIdx, hitPos.clone());
    } else if (target.kind === 'bossCore') {
      callbacks?.onBossDamage?.(null, dmg, isCrit, ownerIdx, hitPos.clone());
    }

    // Golden crit spark burst
    if (isCrit) {
      this.spawnExplosion(hitPos, 0xfde047, 10, true, 2);
      // Prism Singularity Synergy: crit rips a local gravity-burst AoE!
      if (hasPrism) {
        this.spawnShockwave(hitPos, 0xe879f9, 8.5, true);
        const splashDmg = dmg * 0.45;
        if (Array.isArray(enemies)) {
          for (let i = 0; i < enemies.length; i++) {
            const e = enemies[i];
            if (!isAliveEnemy(e) || e === target.ref) continue;
            const ePos = readPos(e, _v3);
            if (ePos.distanceToSquared(hitPos) <= 10.5 * 10.5) {
              callbacks?.onEnemyDamage?.(e, splashDmg, false, ownerIdx, ePos.clone());
            }
          }
        }
      }
    }
  }

  // =========================================================================
  // 2. MULTI-TARGET HOLOGRAPHIC LOCK-ON MISSILE SALVO (MACROSS / PANZER DRAGOON)
  // =========================================================================
  updateLockOn(player, lockHold, lockReleased, enemies, boss, camera, viewW, viewH, buffs, synergies, settings) {
    if (camera) this._lastCamera = camera;
    if (viewW) this._lastViewW = viewW;
    if (viewH) this._lastViewH = viewH;
    if (buffs) this._lastBuffs = buffs;
    if (synergies) this._lastSynergies = synergies;
    if (settings) this._lastSettings = settings;

    if (!player || !isAlivePlayer(player)) return [];
    if (!Array.isArray(player.lockedTargets)) player.lockedTargets = [];

    const pIdx = player.idx ?? player.index ?? 0;
    const enabled = settings?.enableLockOn !== false;
    const rumbleMult = this._getRumbleMult(settings);

    // Fallback edge-detect if caller stopped holding without passing lockReleased
    let effectiveRelease = !!lockReleased;
    if (!lockHold && !effectiveRelease && player._wasLockHolding && player.lockedTargets.length > 0) {
      effectiveRelease = true;
    }
    player._wasLockHolding = !!lockHold;

    // Prune dead / destroyed targets from lock list
    for (let i = player.lockedTargets.length - 1; i >= 0; i--) {
      const entry = player.lockedTargets[i];
      if (!this._isLockEntryAlive(entry, boss)) {
        player.lockedTargets.splice(i, 1);
      }
    }

    const maxLocks = 8 + (getBuffLevel(buffs, 'swarm') > 0 ? 2 : 0);
    const prevCd = this._lockScanTimers.get(pIdx) || 0;
    const scanCd = Math.max(0, prevCd - 0.016);

    if (enabled && lockHold && camera && player.lockedTargets.length < maxLocks) {
      if (scanCd <= 0) {
        const candidates = this._collectTargets(enemies, boss, false);
        const cx = viewW * 0.5;
        const cy = viewH * 0.5;
        const lockZoneR = Math.min(viewW, viewH) * 0.36;

        // Count existing locks per targetId
        const lockCounts = new Map();
        for (let i = 0; i < player.lockedTargets.length; i++) {
          const tid = player.lockedTargets[i].targetId;
          lockCounts.set(tid, (lockCounts.get(tid) || 0) + 1);
        }

        let bestFresh = null;
        let bestFreshDist = Infinity;
        let bestBossStack = null;
        let bestBossDist = Infinity;

        for (let i = 0; i < candidates.length; i++) {
          const c = candidates[i];
          const proj = projectToScreen(c.pos, camera, viewW, viewH);
          if (!proj) continue;
          const dx = proj.screenX - cx;
          const dy = proj.screenY - cy;
          const screenDist = Math.hypot(dx, dy);
          if (screenDist > lockZoneR) continue;

          const count = lockCounts.get(c.id) || 0;
          if (count === 0) {
            if (screenDist < bestFreshDist) {
              bestFreshDist = screenDist;
              bestFresh = c;
            }
          } else if ((c.kind === 'bossCore' || c.kind === 'bossPart') && count < 4) {
            if (screenDist < bestBossDist) {
              bestBossDist = screenDist;
              bestBossStack = c;
            }
          }
        }

        const pick = bestFresh || bestBossStack;
        if (pick) {
          player.lockedTargets.push({
            targetId: pick.id,
            kind: pick.kind,
            ref: pick.ref,
            boss: pick.boss || null,
            label: pick.label
          });
          this._lockScanTimers.set(pIdx, 0.085);
          this.audio?.sfxLockTick?.(player.lockedTargets.length);
          this.input?.rumble?.(pIdx, 0.1, 0.24, 48, rumbleMult);
        } else {
          this._lockScanTimers.set(pIdx, 0.03);
        }
      } else {
        this._lockScanTimers.set(pIdx, scanCd);
      }
    } else if (!lockHold) {
      this._lockScanTimers.set(pIdx, 0);
    }

    // Release launches Macross-style curving smoke-trail homing missile salvo!
    if (effectiveRelease && player.lockedTargets.length > 0) {
      const dmgBuff = getBuffLevel(buffs, 'damage');
      const critBuff = getBuffLevel(buffs, 'crit');
      const hasStorm = hasSynergy(synergies, 'storm_swarm');
      const hasPrism = hasSynergy(synergies, 'prism_singularity');
      const dmgMult = (settings?.playerDamageMult ?? 1.0) * (1 + 0.28 * dmgBuff);
      const missileDmg = 34 * dmgMult;
      const critChance = Math.min(0.85, 0.12 + 0.22 * critBuff);

      const pPos = readPos(player, _v1).clone();
      const total = player.lockedTargets.length;

      this.audio?.sfxMissileSalvo?.();
      this.input?.rumble?.(pIdx, 0.45, 0.58, 165, rumbleMult);
      this.spawnShockwave(pPos, 0x38bdf8, 5.2, true);

      for (let i = 0; i < total; i++) {
        const entry = player.lockedTargets[i];
        const angle = (i / Math.max(1, total)) * Math.PI * 2 + 0.35;
        const arcDir = new THREE.Vector3(
          Math.cos(angle) * 0.95,
          Math.sin(angle) * 0.78 + 0.22,
          -0.38
        ).normalize();
        const spawnPos = pPos.clone().addScaledVector(arcDir, 1.25);

        this._spawnHomingMissile(
          spawnPos,
          arcDir,
          entry,
          missileDmg,
          critChance,
          pIdx,
          hasStorm,
          hasPrism,
          false
        );
      }

      player.lockedTargets.length = 0;
      return [];
    }

    // Project active lock reticles for crisp HUD diamonds
    const lockReticles = [];
    if (camera && player.lockedTargets.length > 0) {
      const posTmp = new THREE.Vector3();
      for (let i = 0; i < player.lockedTargets.length; i++) {
        const entry = player.lockedTargets[i];
        this._getLockEntryPos(entry, boss, posTmp);
        const proj = projectToScreen(posTmp, camera, viewW, viewH);
        if (!proj) continue;
        lockReticles.push({
          screenX: proj.screenX,
          screenY: proj.screenY,
          label: entry.label || 'LOCK',
          targetId: entry.targetId,
          index: i + 1,
          total: player.lockedTargets.length
        });
      }
    }
    return lockReticles;
  }

  _isLockEntryAlive(entry, boss) {
    if (!entry) return false;
    if (entry.kind === 'enemy') return isAliveEnemy(entry.ref);
    if (entry.kind === 'bossPart') {
      const b = entry.boss || boss;
      return isAliveBoss(b) && entry.ref && !entry.ref.destroyed && (entry.ref.hp === undefined || entry.ref.hp > 0);
    }
    if (entry.kind === 'bossCore') return isAliveBoss(entry.ref || boss);
    return false;
  }

  _getLockEntryPos(entry, boss, out) {
    if (!entry) return out.set(0, 0, -60);
    if (entry.kind === 'enemy') return readPos(entry.ref, out);
    if (entry.kind === 'bossPart') return getBossPartWorldPos(entry.boss || boss, entry.ref, out);
    if (entry.kind === 'bossCore') return readPos(entry.ref || boss, out);
    return out.set(0, 0, -60);
  }

  _spawnHomingMissile(origin, ejectDir, targetEntry, dmg, critChance, ownerIdx, hasStormSwarm, hasPrism, isMini = false) {
    if (this.playerProjectiles.length >= MAX_PLAYER_PROJECTILES) {
      this._removePlayerProjectileAt(0);
    }

    const group = new THREE.Group();
    const body = new THREE.Mesh(this._geo.missileBody, this._mat.missileBody);
    const flame = new THREE.Mesh(this._geo.missileThruster, this._mat.missileFlame);
    flame.rotation.x = Math.PI;
    flame.position.y = -0.88;
    group.add(body, flame);
    if (isMini) group.scale.setScalar(0.75);
    group.position.copy(origin);
    group.quaternion.setFromUnitVectors(UP_AXIS, ejectDir);
    this._addObject(group, true);

    const trail = createTrailRibbon(
      origin,
      isMini ? 0xfde047 : 0xffffff,
      hasStormSwarm ? 0xa855f7 : 0x22d3ee,
      this.heroLayer,
      isMini ? 12 : TRAIL_SEGMENTS
    );
    if (this.heroScene) this.heroScene.add(trail.line);

    const speed = isMini ? 82 : 96;
    this.playerProjectiles.push({
      kind: 'missile',
      mesh: group,
      flame,
      trail,
      pos: group.position,
      vel: ejectDir.clone().multiplyScalar(speed * 0.58),
      speed,
      turnRate: isMini ? 7.8 : 9.2,
      arcPhase: Math.random() * Math.PI * 2,
      arcGrace: isMini ? 0.14 : 0.22,
      targetEntry,
      radius: isMini ? 0.9 : 1.25,
      dmg,
      critChance,
      ownerIdx,
      hasStormSwarm,
      hasPrism,
      colorHex: hasStormSwarm ? 0xa855f7 : 0x38bdf8,
      life: 3.6,
      pierce: false,
      smokeTimer: 0
    });
  }

  // =========================================================================
  // 3. ENEMY RADAR LOCK-ON WARNING + ENEMY HOMING MISSILES
  // =========================================================================
  tryEnemyLockOn(dt, enemies, boss, players, settings, camera = null, viewW = 0, viewH = 0) {
    if (camera) this._lastCamera = camera;
    if (viewW) this._lastViewW = viewW;
    if (viewH) this._lastViewH = viewH;
    if (settings) this._lastSettings = settings;

    const cam = camera || this._lastCamera;
    const vw = viewW || this._lastViewW;
    const vh = viewH || this._lastViewH;
    const rumbleMult = this._getRumbleMult(settings);

    const livingPlayers = Array.isArray(players) ? players.filter(isAlivePlayer) : [];

    if (settings?.enableEnemyLock === false || livingPlayers.length === 0) {
      this._enemyLockActive = false;
      this._enemyLockProgress = 0;
      this._enemyLockSource = null;
      return this._buildLockWarningReport(livingPlayers, cam, vw, vh);
    }

    if (this._enemyLockActive) {
      // Verify locking enemy or boss is still alive
      const srcAlive =
        this._enemyLockSource === boss
          ? isAliveBoss(boss)
          : isAliveEnemy(this._enemyLockSource);

      if (!srcAlive) {
        this._enemyLockActive = false;
        this._enemyLockProgress = 0;
        this._enemyLockSource = null;
        this._enemyLockCooldown = 2.0;
      } else {
        const lockDuration = this._enemyLockSource === boss ? 2.05 : 2.25;
        this._enemyLockProgress = Math.min(1.0, this._enemyLockProgress + dt / lockDuration);

        // Escalating Ace Combat radar lock warning beep & heartbeat rumble
        this._enemyLockBeepTimer -= dt;
        if (this._enemyLockBeepTimer <= 0) {
          const p = this._enemyLockProgress;
          this.audio?.sfxEnemyLockWarn?.(p);
          this.input?.rumble?.(
            this._enemyLockTargetIdx,
            0.14 + p * 0.34,
            0.2 + p * 0.42,
            68,
            rumbleMult
          );
          this._enemyLockBeepTimer = Math.max(0.11, 0.42 - p * 0.31);
        }

        if (this._enemyLockProgress >= 1.0) {
          const targetPlayer = livingPlayers[this._enemyLockTargetIdx % livingPlayers.length] || livingPlayers[0];
          const srcPos = readPos(this._enemyLockSource, _v1).clone();
          const pPos = readPos(targetPlayer, _v2).clone();
          const launchDir = pPos.clone().sub(srcPos).normalize();
          const spdScale = settings?.enemyBulletSpeed ?? 1.0;

          if (this._enemyLockSource === boss) {
            // Boss fires a menacing pair of flanking homing missiles
            const leftDir = launchDir.clone().add(new THREE.Vector3(-0.38, 0.25, 0)).normalize();
            const rightDir = launchDir.clone().add(new THREE.Vector3(0.38, 0.25, 0)).normalize();
            this._spawnEnemyHomingMissile(srcPos.clone().add(new THREE.Vector3(-2.4, 0.8, 1.5)), leftDir, targetPlayer, spdScale);
            this._spawnEnemyHomingMissile(srcPos.clone().add(new THREE.Vector3(2.4, 0.8, 1.5)), rightDir, targetPlayer, spdScale);
          } else {
            this._spawnEnemyHomingMissile(srcPos.clone().add(new THREE.Vector3(0, 0.6, 1.2)), launchDir, targetPlayer, spdScale);
          }

          this.audio?.sfxMissileSalvo?.();
          this._enemyLockActive = false;
          this._enemyLockProgress = 0;
          this._enemyLockSource = null;
          this._enemyLockCooldown = isAliveBoss(boss) ? 3.4 : 4.8;
        }
      }
    } else {
      this._enemyLockCooldown -= dt;
      if (this._enemyLockCooldown <= 0 && this.enemyMissiles.length < 4) {
        let locker = null;
        if (isAliveBoss(boss)) {
          locker = boss;
        } else if (Array.isArray(enemies) && enemies.length > 0) {
          const elites = [];
          const regulars = [];
          for (let i = 0; i < enemies.length; i++) {
            const e = enemies[i];
            if (!isAliveEnemy(e)) continue;
            const pos = readPos(e, _v3);
            if (pos.z > 8 || pos.z < -165) continue;
            if (
              e.elite ||
              e.isElite ||
              e.type === 'gunship' ||
              e.type === 'prism' ||
              e.type === 'moai' ||
              (e.maxHp && e.maxHp >= 55)
            ) {
              elites.push(e);
            } else {
              regulars.push(e);
            }
          }
          if (elites.length > 0) {
            locker = elites[Math.floor(Math.random() * elites.length)];
          } else if (regulars.length >= 2) {
            locker = regulars[Math.floor(Math.random() * regulars.length)];
          }
        }

        if (locker) {
          this._enemyLockActive = true;
          this._enemyLockProgress = 0.02;
          this._enemyLockBeepTimer = 0;
          this._enemyLockSource = locker;
          const picked = livingPlayers[Math.floor(Math.random() * livingPlayers.length)];
          this._enemyLockTargetIdx = picked.idx ?? picked.index ?? 0;
        } else {
          this._enemyLockCooldown = 1.1;
        }
      }
    }

    return this._buildLockWarningReport(livingPlayers, cam, vw, vh);
  }

  _buildLockWarningReport(livingPlayers, camera, viewW, viewH) {
    const screenMarkers = [];
    const refPlayerPos = livingPlayers.length > 0 ? readPos(livingPlayers[0], _v4) : _v4.set(0, 0, 0);

    for (let i = 0; i < this.enemyMissiles.length; i++) {
      const m = this.enemyMissiles[i];
      if (!m || m.dead) continue;
      const dist = m.pos.distanceTo(refPlayerPos);
      const proj = projectToScreen(m.pos, camera, viewW, viewH);
      if (proj) {
        screenMarkers.push({
          screenX: proj.screenX,
          screenY: proj.screenY,
          dist: Math.round(dist),
          id: m.id
        });
      }
    }

    return {
      active: this._enemyLockActive || this.enemyMissiles.length > 0,
      locking: this._enemyLockActive,
      progress: this._enemyLockActive ? this._enemyLockProgress : 0,
      incomingCount: this.enemyMissiles.length,
      screenMarkers
    };
  }

  _spawnEnemyHomingMissile(origin, dir, targetPlayer, spdScale = 1.0) {
    const group = new THREE.Group();
    const body = new THREE.Mesh(this._geo.enemyMissileBody, this._mat.enemyMissileBody);
    const fins = new THREE.Mesh(this._geo.enemyMissileFin, this._mat.enemyMissileBody);
    fins.position.y = -0.55;
    const flame = new THREE.Mesh(this._geo.missileThruster, this._mat.enemyMissileFlame);
    flame.rotation.x = Math.PI;
    flame.position.y = -1.15;
    flame.scale.setScalar(1.3);
    group.add(body, fins, flame);
    group.position.copy(origin);
    group.quaternion.setFromUnitVectors(UP_AXIS, dir);
    // Layer 0 (WORLD_LAYER) so in Noir Bullet-Time enemy missiles become slow-mo monochrome targets!
    this._addObject(group, false);

    const trail = createTrailRibbon(origin, 0xff2a55, 0x991b1b, this.worldLayer, TRAIL_SEGMENTS);
    if (this.worldScene) this.worldScene.add(trail.line);

    const baseSpeed = 42 * Math.max(0.55, Math.min(1.8, spdScale));
    this.enemyMissiles.push({
      id: `em_${++this._uid}`,
      mesh: group,
      flame,
      trail,
      pos: group.position,
      vel: dir.clone().multiplyScalar(baseSpeed * 0.72),
      speed: baseSpeed,
      turnRate: 3.1,
      radius: 1.05,
      hp: 20,
      maxHp: 20,
      targetPlayer,
      luredFlare: null,
      lureFuse: 0,
      grazed: false,
      dead: false,
      life: 6.5
    });
  }

  // =========================================================================
  // 4. GOLDEN CHAFF & FLARE COUNTERMEASURE
  // =========================================================================
  deployFlare(player, buffs = null, settings = null) {
    if (!player || !isAlivePlayer(player)) {
      return { clearedLocks: false, luredMissiles: 0 };
    }
    const pIdx = player.idx ?? player.index ?? 0;
    const pPos = readPos(player, _v1).clone();
    const flarePlus = getBuffLevel(buffs, 'flare_plus');
    const rumbleMult = this._getRumbleMult(settings);

    const flareCount = flareCountForBuff(flarePlus);
    const createdFlares = [];

    for (let i = 0; i < flareCount; i++) {
      const frac = i / Math.max(1, flareCount - 1) - 0.5;
      const spreadAngle = frac * Math.PI * 1.15 + (Math.random() - 0.5) * 0.25;
      const vel = new THREE.Vector3(
        Math.sin(spreadAngle) * (16 + Math.random() * 10),
        (Math.random() - 0.42) * 14,
        14 + Math.random() * 11
      );

      const group = new THREE.Group();
      const core = new THREE.Mesh(this._geo.flareCore, this._mat.flareCore);
      const haloMat = this._mat.flareHalo.clone();
      const halo = new THREE.Mesh(this._geo.flareHalo, haloMat);
      group.add(core, halo);
      group.position.copy(pPos).add(new THREE.Vector3(frac * 1.8, -0.35, 1.0));
      // Layer 1 (HERO_LAYER) — blazing gold even in Noir Bullet-Time!
      this._addObject(group, true);

      const flareObj = {
        mesh: group,
        haloMat,
        pos: group.position,
        vel,
        life: 1.75 + Math.random() * 0.55,
        maxLife: 2.3,
        smokeTimer: 0
      };
      this.flares.push(flareObj);
      createdFlares.push(flareObj);
    }

    // Spark burst of golden chaff behind ship
    this.spawnExplosion(pPos, 0xfbbf24, 16, true, 0);
    this.spawnShockwave(pPos, 0xfde047, flarePlus > 0 ? 18 : 10, true);

    // Immediately cancel ALL active enemy radar locks!
    const clearedLocks = this._enemyLockActive;
    this._enemyLockActive = false;
    this._enemyLockProgress = 0;
    this._enemyLockSource = null;
    this._enemyLockCooldown = Math.max(this._enemyLockCooldown, 3.8);

    // Lure & detonate all incoming enemy homing missiles within range!
    const lureRange = flarePlus > 0 ? 90 : 62;
    const lureRangeSq = lureRange * lureRange;
    let luredMissiles = 0;

    for (let i = 0; i < this.enemyMissiles.length; i++) {
      const m = this.enemyMissiles[i];
      if (!m || m.dead) continue;
      if (m.pos.distanceToSquared(pPos) <= lureRangeSq) {
        m.luredFlare = createdFlares[luredMissiles % createdFlares.length];
        m.lureFuse = 0.24 + Math.random() * 0.22;
        m.turnRate = 12.0;
        luredMissiles++;
      }
    }

    // With flare_plus buff: EMP burst also vaporizes nearby enemy bullets!
    if (flarePlus > 0) {
      const empR2 = 15.5 * 15.5;
      for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
        const b = this.enemyBullets[i];
        if (b.pos.distanceToSquared(pPos) <= empR2) {
          this.spawnExplosion(b.pos, 0xfde047, 4, true, 0);
          this._removeEnemyBulletAt(i);
        }
      }
    }

    this.audio?.sfxFlare?.();
    this.input?.rumble?.(pIdx, 0.55, 0.72, 220, rumbleMult);

    return { clearedLocks, luredMissiles };
  }

  // =========================================================================
  // 5. BARREL ROLL DODGE / PERFECT DEFLECT
  // =========================================================================
  triggerBarrelDeflect(player, buffs = null, synergies = null, settings = null) {
    if (!player || !isAlivePlayer(player)) {
      return { deflectedCount: 0, hitstop: 0 };
    }
    const pIdx = player.idx ?? player.index ?? 0;
    const pPos = readPos(player, _v1).clone();
    const rumbleMult = this._getRumbleMult(settings);

    const barrelBuff = getBuffLevel(buffs, 'barrel_master');
    const hasAbsReflect = hasSynergy(synergies, 'absolute_reflect');
    const dmgBuff = getBuffLevel(buffs, 'damage');
    const critBuff = getBuffLevel(buffs, 'crit');
    const hasPrism = hasSynergy(synergies, 'prism_singularity');

    const sweepRadius = 9.8 * (1 + 0.35 * barrelBuff) * (hasAbsReflect ? 1.65 : 1.0);
    const sweepR2 = sweepRadius * sweepRadius;
    const dmgMult =
      (settings?.playerDamageMult ?? 1.0) *
      (1 + 0.28 * dmgBuff) *
      (barrelBuff > 0 ? 2.0 : 1.0) *
      (hasAbsReflect ? 1.4 : 1.0);
    const critChance = Math.min(0.95, 0.25 + 0.22 * critBuff + (hasAbsReflect ? 0.25 : 0));

    let deflectedCount = 0;

    // Deflect enemy bullets into golden homing counter-spears
    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const b = this.enemyBullets[i];
      if (b.pos.distanceToSquared(pPos) <= sweepR2) {
        const spawnPos = b.pos.clone();
        const initDir = spawnPos.clone().sub(pPos).setZ(-1.6).normalize();
        this._removeEnemyBulletAt(i);
        this._spawnDeflectedProjectile(spawnPos, initDir, 54 * dmgMult, critChance, pIdx, hasAbsReflect, hasPrism, false);
        this.spawnExplosion(spawnPos, 0xfde047, 6, true, 0);
        deflectedCount++;
      }
    }

    // Deflect enemy homing missiles straight back with massive damage!
    for (let i = this.enemyMissiles.length - 1; i >= 0; i--) {
      const m = this.enemyMissiles[i];
      if (!m || m.dead) continue;
      if (m.pos.distanceToSquared(pPos) <= (sweepRadius + 2.5) * (sweepRadius + 2.5)) {
        const spawnPos = m.pos.clone();
        const initDir = new THREE.Vector3(0, 0, -1);
        this._removeEnemyMissileAt(i);
        this._spawnDeflectedProjectile(spawnPos, initDir, 115 * dmgMult, critChance, pIdx, hasAbsReflect, hasPrism, true);
        this.spawnExplosion(spawnPos, 0xfde047, 14, true, 4);
        deflectedCount++;
      }
    }

    if (deflectedCount > 0) {
      this.audio?.sfxBarrelRoll?.(true);
      this.spawnShockwave(pPos, 0xfde047, Math.min(16, 7.5 + deflectedCount * 1.1), true);
      this.input?.rumble?.(pIdx, 0.85, 0.9, 180, rumbleMult);
      const hitstop = Math.min(0.06, 0.036 + deflectedCount * 0.005);
      this._pendingHitstop = Math.max(this._pendingHitstop, hitstop);
      return { deflectedCount, hitstop };
    }

    // Aerodynamic dodge swoosh even when no bullet was in deflect range
    this.audio?.sfxBarrelRoll?.(false);
    this.spawnShockwave(pPos, 0x38bdf8, 4.2, true);
    this.input?.rumble?.(pIdx, 0.14, 0.22, 65, rumbleMult);
    return { deflectedCount: 0, hitstop: 0 };
  }

  _spawnDeflectedProjectile(origin, dir, dmg, critChance, ownerIdx, superHoming, hasPrism, isFromMissile) {
    if (this.playerProjectiles.length >= MAX_PLAYER_PROJECTILES) {
      this._removePlayerProjectileAt(0);
    }
    const group = new THREE.Group();
    const core = new THREE.Mesh(this._geo.deflectSpear, this._mat.whiteCore);
    core.scale.set(0.55, 1.45, 0.55);
    const outer = new THREE.Mesh(this._geo.deflectSpear, this._mat.deflectOuter);
    outer.scale.set(isFromMissile ? 1.55 : 1.05, isFromMissile ? 2.4 : 1.85, isFromMissile ? 1.55 : 1.05);
    group.add(core, outer);
    group.position.copy(origin);
    group.quaternion.setFromUnitVectors(UP_AXIS, dir);
    this._addObject(group, true);

    const trail = createTrailRibbon(origin, 0xffffff, 0xf59e0b, this.heroLayer, 14);
    if (this.heroScene) this.heroScene.add(trail.line);

    const speed = superHoming ? 156 : 132;
    this.playerProjectiles.push({
      kind: 'deflected',
      mesh: group,
      trail,
      pos: group.position,
      vel: dir.clone().multiplyScalar(speed),
      speed,
      turnRate: superHoming ? 14.0 : 9.5,
      radius: isFromMissile ? 1.5 : 1.1,
      dmg,
      critChance,
      ownerIdx,
      hasPrism,
      colorHex: 0xfde047,
      life: 2.5,
      pierce: false
    });
  }

  // =========================================================================
  // 6. 3D EXPLOSIONS, ARMOR DEBRIS SHARDS, SPARK SHOWERS & SHOCKWAVE RINGS
  // =========================================================================
  spawnExplosion(pos, colorHex = 0xf97316, count = 18, isHeroLayer = false, debrisCount = 8) {
    const origin = readPos(pos, _v1).clone();

    // Central bright fireball flash
    this._spawnFlashBurst(origin, colorHex, isHeroLayer, Math.min(2.8, 1.0 + count * 0.05));

    // Directional glowing spark streaks
    const sparkCount = Math.max(0, Math.min(48, Math.round(count)));
    for (let i = 0; i < sparkCount; i++) {
      if (this.particles.length >= MAX_PARTICLES) {
        this._removeParticleAt(0);
      }
      const mat = new THREE.MeshBasicMaterial({
        color: i % 4 === 0 ? 0xffffff : colorHex,
        transparent: true,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(this._geo.spark, mat);
      mesh.position.copy(origin);

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const spd = 12 + Math.random() * 34;
      const vel = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * spd,
        Math.sin(phi) * Math.sin(theta) * spd,
        Math.cos(phi) * spd
      );
      mesh.lookAt(origin.x + vel.x, origin.y + vel.y, origin.z + vel.z);
      const scale = 0.7 + Math.random() * 1.1;
      mesh.scale.set(scale, scale, scale * (0.9 + Math.random() * 1.1));
      this._addObject(mesh, isHeroLayer);

      const maxLife = 0.28 + Math.random() * 0.42;
      this.particles.push({
        mesh,
        mat,
        pos: mesh.position,
        vel,
        drag: 2.8 + Math.random() * 1.4,
        gravity: -8.0,
        life: maxLife,
        maxLife,
        isHero: isHeroLayer
      });
    }

    // 3D tumbling metallic armor debris chunks
    const chunks = Math.max(0, Math.min(22, Math.round(debrisCount)));
    for (let i = 0; i < chunks; i++) {
      if (this.debris.length >= MAX_DEBRIS) {
        this._removeDebrisAt(0);
      }
      const mat = new THREE.MeshStandardMaterial({
        color: i % 2 === 0 ? 0x64748b : 0x334155,
        emissive: colorHex,
        emissiveIntensity: 0.7,
        metalness: 0.78,
        roughness: 0.32,
        transparent: true,
        opacity: 1.0
      });
      const geo = i % 2 === 0 ? this._geo.debrisPlate : this._geo.debrisTetra;
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(origin);
      const s = 0.55 + Math.random() * 1.05;
      mesh.scale.setScalar(s);

      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 32,
        (Math.random() - 0.35) * 28,
        (Math.random() - 0.5) * 32
      );
      const rotVel = new THREE.Vector3(
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 14
      );
      this._addObject(mesh, isHeroLayer);

      const maxLife = 0.65 + Math.random() * 0.65;
      this.debris.push({
        mesh,
        mat,
        pos: mesh.position,
        vel,
        rotVel,
        life: maxLife,
        maxLife,
        isHero: isHeroLayer
      });
    }
  }

  _spawnFlashBurst(origin, colorHex, isHeroLayer, scale = 1.2) {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(this._geo.flash, mat);
    mesh.position.copy(origin);
    mesh.scale.setScalar(scale * 0.6);
    this._addObject(mesh, isHeroLayer);

    this.muzzleFlashes.push({
      mesh,
      mat,
      life: 0.16,
      maxLife: 0.16,
      baseScale: scale * 2.1,
      isHero: isHeroLayer
    });
  }

  spawnShockwave(pos, colorHex = 0x38bdf8, maxRadius = 10, isHeroLayer = true) {
    if (this.shockwaves.length >= MAX_SHOCKWAVES) {
      this._removeShockwaveAt(0);
    }
    const origin = readPos(pos, _v1).clone();
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(this._geo.shockwave, mat);
    mesh.position.copy(origin);
    mesh.scale.setScalar(0.45);
    this._addObject(mesh, isHeroLayer);

    this.shockwaves.push({
      mesh,
      mat,
      startRadius: 0.45,
      maxRadius: Math.max(1.5, maxRadius),
      life: 0.36,
      maxLife: 0.36,
      isHero: isHeroLayer
    });
  }

  // =========================================================================
  // 7. ENEMY BULLETS (WORLD_LAYER = 0)
  // =========================================================================
  spawnEnemyBullet(pos, vel, colorHex = 0xf43f5e, radius = 0.45) {
    if (this.enemyBullets.length >= MAX_ENEMY_BULLETS) {
      this._removeEnemyBulletAt(0);
    }
    const origin = readPos(pos, _v1).clone();
    const velocity = new THREE.Vector3(vel?.x || 0, vel?.y || 0, vel?.z || 0);
    const r = Math.max(0.22, Number(radius || 0.45));

    const group = new THREE.Group();
    const core = new THREE.Mesh(this._geo.enemyBulletCore, this._mat.enemyBulletCore);
    const shellMat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const shell = new THREE.Mesh(this._geo.enemyBulletShell, shellMat);
    group.add(core, shell);
    group.scale.setScalar(r);
    group.position.copy(origin);
    // Layer 0 (WORLD_LAYER) so enemy bullets turn dramatic monochrome in Noir Bullet-Time
    this._addObject(group, false);

    this.enemyBullets.push({
      mesh: group,
      shellMat,
      pos: group.position,
      vel: velocity,
      radius: r,
      colorHex,
      grazed: false,
      life: 7.5
    });
  }

  // =========================================================================
  // BONUS ROGUELITE HELPERS (Purge, Nova, Graze Counter)
  // =========================================================================
  purgeEnemyBullets(centerPos = null) {
    let cleared = 0;
    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const b = this.enemyBullets[i];
      if (i % 2 === 0) this.spawnExplosion(b.pos, 0xfde047, 4, true, 0);
      this._removeEnemyBulletAt(i);
      cleared++;
    }
    for (let i = this.enemyMissiles.length - 1; i >= 0; i--) {
      const m = this.enemyMissiles[i];
      this.spawnExplosion(m.pos, 0xfde047, 10, true, 2);
      this._removeEnemyMissileAt(i);
      cleared++;
    }
    if (centerPos) {
      this.spawnShockwave(centerPos, 0x38bdf8, 28, true);
    }
    return cleared;
  }

  triggerNova(pos, ownerIdx = 0, baseDmg = 36, enemies = null, boss = null, callbacks = null) {
    const origin = readPos(pos, _v1).clone();
    this.spawnShockwave(origin, 0xf97316, 13.5, true);
    this.spawnExplosion(origin, 0xfb923c, 14, true, 4);
    if (!callbacks) return;
    const r2 = 13.5 * 13.5;
    if (Array.isArray(enemies)) {
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!isAliveEnemy(e)) continue;
        const ePos = readPos(e, _v2);
        if (ePos.distanceToSquared(origin) <= r2) {
          callbacks.onEnemyDamage?.(e, baseDmg, false, ownerIdx, ePos.clone());
        }
      }
    }
    if (isAliveBoss(boss)) {
      const bPos = readPos(boss, _v2);
      if (bPos.distanceToSquared(origin) <= (13.5 + (boss.radius || 4)) ** 2) {
        callbacks.onBossDamage?.(null, baseDmg * 0.7, false, ownerIdx, bPos.clone());
      }
    }
  }

  // =========================================================================
  // 8. MAIN FRAME UPDATE (Hero `dt` vs World Bullet-Time `worldDt`)
  // =========================================================================
  update(dt, worldDt, players, enemies, boss, camera, viewW, viewH, callbacks = {}) {
    const safeDt = Math.min(0.05, Math.max(0, dt || 0));
    const safeWorldDt = Math.min(0.05, Math.max(0, worldDt ?? safeDt));
    this._time += safeDt;
    this._bulletTimeActive = safeDt > 0 && safeWorldDt < safeDt * 0.85;

    if (camera) this._lastCamera = camera;
    if (viewW) this._lastViewW = viewW;
    if (viewH) this._lastViewH = viewH;

    // 1. Flush pending hitstop to engine
    if (this._pendingHitstop > 0) {
      const hs = this._pendingHitstop;
      this._pendingHitstop = 0;
      callbacks?.onHitstop?.(hs);
    }

    // 2. Resolve queued instant 3D lightning chain strikes on the very same frame
    if (this._pendingLightning.length > 0) {
      for (let i = 0; i < this._pendingLightning.length; i++) {
        this._resolveLightningStrike(this._pendingLightning[i], enemies, boss, callbacks);
      }
      this._pendingLightning.length = 0;
    }

    const livingPlayers = Array.isArray(players) ? players.filter(isAlivePlayer) : [];

    // 3. Auto-Swarm micro-missiles when player has the `swarm` roguelite buff
    this._updateAutoSwarm(safeDt, livingPlayers, enemies, boss);

    // 4. Update all player projectiles (full speed `safeDt` even during Noir Bullet-Time!)
    this._updatePlayerProjectiles(safeDt, enemies, boss, callbacks);

    // 5. Update gravitational Black Holes (pull enemies inward + vortex ticks + supernova collapse)
    this._updateBlackHoles(safeDt, safeWorldDt, enemies, boss, callbacks);

    // 6. Update jagged 3D lightning visuals
    this._updateLightningBolts(safeDt);

    // 7. Update Golden Chaff & Flares (full speed `safeDt`)
    this._updateFlares(safeDt);

    // 8. Update Enemy Bullets (slowed `safeWorldDt` during Bullet-Time!)
    this._updateEnemyBullets(safeWorldDt, livingPlayers, callbacks);

    // 9. Update Enemy Homing Missiles (slowed `safeWorldDt` during Bullet-Time!)
    this._updateEnemyMissiles(safeWorldDt, livingPlayers, callbacks);

    // 10. Update VFX (sparks, 3D armor debris, shockwaves, muzzle flashes)
    this._updateVfx(safeDt, safeWorldDt);
  }

  _updateAutoSwarm(dt, livingPlayers, enemies, boss) {
    if (livingPlayers.length === 0) return;
    const buffs = this._lastBuffs;
    const swarmLvl = getBuffLevel(buffs, 'swarm');
    if (swarmLvl <= 0) return;

    const hasStorm = hasSynergy(this._lastSynergies, 'storm_swarm');
    const hasPrism = hasSynergy(this._lastSynergies, 'prism_singularity');
    const targets = this._collectTargets(enemies, boss, false);
    if (targets.length === 0) return;

    const interval = Math.max(0.75, 1.85 - (swarmLvl - 1) * 0.25);
    const dmgMult = (this._lastSettings?.playerDamageMult ?? 1.0) * (1 + 0.28 * getBuffLevel(buffs, 'damage'));
    const critChance = Math.min(0.8, 0.08 + 0.22 * getBuffLevel(buffs, 'crit'));

    for (let i = 0; i < livingPlayers.length; i++) {
      const p = livingPlayers[i];
      const pIdx = p.idx ?? p.index ?? i;
      let t = (this._swarmTimers.get(pIdx) || interval * 0.5) - dt;
      if (t <= 0) {
        t = interval;
        const pPos = readPos(p, _v1).clone();
        const count = Math.min(4, 1 + swarmLvl);
        for (let k = 0; k < count; k++) {
          const tgt = targets[(k + Math.floor(Math.random() * targets.length)) % targets.length];
          const side = k % 2 === 0 ? -1 : 1;
          const dir = new THREE.Vector3(side * 0.8, 0.45 + Math.random() * 0.4, -0.5).normalize();
          this._spawnHomingMissile(
            pPos.clone().add(new THREE.Vector3(side * 1.1, 0.2, 0)),
            dir,
            {
              targetId: tgt.id,
              kind: tgt.kind,
              ref: tgt.ref,
              boss: tgt.boss || null,
              label: tgt.label
            },
            18 * dmgMult,
            critChance,
            pIdx,
            hasStorm,
            hasPrism,
            true
          );
        }
      }
      this._swarmTimers.set(pIdx, t);
    }
  }

  _updatePlayerProjectiles(dt, enemies, boss, callbacks) {
    const bossAlive = isAliveBoss(boss);
    const bossParts = bossAlive ? getBossParts(boss) : [];
    const bossPos = bossAlive ? readPos(boss, new THREE.Vector3()) : null;
    const bossRadius = bossAlive ? boss.radius ?? boss.model?.radius ?? 4.2 : 0;

    for (let i = this.playerProjectiles.length - 1; i >= 0; i--) {
      const p = this.playerProjectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this._removePlayerProjectileAt(i);
        continue;
      }

      // Homing steering for Lock-On Missiles & Deflected Golden Counter-Projectiles
      if (p.kind === 'missile') {
        p.arcGrace = Math.max(0, p.arcGrace - dt);
        const goal = new THREE.Vector3();
        let hasGoal = false;

        if (this._isLockEntryAlive(p.targetEntry, boss)) {
          this._getLockEntryPos(p.targetEntry, boss, goal);
          hasGoal = true;
        } else {
          // Re-acquire nearest living target so salvo missiles never go to waste!
          const reTarget = this._findNearestTarget(p.pos, enemies, boss);
          if (reTarget) {
            p.targetEntry = {
              targetId: reTarget.id,
              kind: reTarget.kind,
              ref: reTarget.ref,
              boss: reTarget.boss || null
            };
            goal.copy(reTarget.pos);
            hasGoal = true;
          }
        }

        if (hasGoal && p.arcGrace <= 0) {
          const desired = _v2.subVectors(goal, p.pos);
          if (desired.lengthSq() > 0.01) {
            desired.normalize();
            // Subtle Macross corkscrew weave far from target
            const dist = p.pos.distanceTo(goal);
            if (dist > 10) {
              const w = Math.sin(this._time * 16 + p.arcPhase) * 0.18;
              const h = Math.cos(this._time * 16 + p.arcPhase) * 0.18;
              desired.x += w;
              desired.y += h;
              desired.normalize();
            }
            const curDir = _v3.copy(p.vel).normalize();
            curDir.lerp(desired, Math.min(1, p.turnRate * dt)).normalize();
            p.vel.copy(curDir).multiplyScalar(p.speed);
            p.mesh.quaternion.setFromUnitVectors(UP_AXIS, curDir);
          }
        }

        if (p.flame) {
          p.flame.scale.y = 0.8 + Math.random() * 0.7;
        }
        p.pos.addScaledVector(p.vel, dt);
        if (p.trail) pushTrailPoint(p.trail, p.pos);

        // Occasional smoke puff spark behind missile
        p.smokeTimer -= dt;
        if (p.smokeTimer <= 0 && this.particles.length < MAX_PARTICLES - 20) {
          p.smokeTimer = 0.055;
          this._spawnSmokeSpark(p.pos, p.colorHex, true);
        }
      } else if (p.kind === 'deflected') {
        const nearest = this._findNearestTarget(p.pos, enemies, boss);
        if (nearest) {
          const desired = _v2.subVectors(nearest.pos, p.pos).normalize();
          const curDir = _v3.copy(p.vel).normalize();
          curDir.lerp(desired, Math.min(1, p.turnRate * dt)).normalize();
          p.vel.copy(curDir).multiplyScalar(p.speed);
          p.mesh.quaternion.setFromUnitVectors(UP_AXIS, curDir);
        }
        p.pos.addScaledVector(p.vel, dt);
        if (p.trail) pushTrailPoint(p.trail, p.pos);
      } else if (p.kind === 'ripple') {
        p.pos.addScaledVector(p.vel, dt);
        p.radius = Math.min(p.maxRadius, p.radius + p.growRate * dt);
        p.mesh.scale.set(p.radius, p.radius, 1);
        const alpha = Math.max(0.15, p.life / p.maxLife);
        if (p.ownMats) {
          p.ownMats[0].opacity = 0.8 * alpha;
          p.ownMats[1].opacity = 0.7 * alpha;
        }
      } else {
        // pulse & laser
        p.pos.addScaledVector(p.vel, dt);
      }

      // Out of bounds culling
      if (p.pos.z < -265 || p.pos.z > 80 || Math.abs(p.pos.x) > 95 || Math.abs(p.pos.y) > 75) {
        this._removePlayerProjectileAt(i);
        continue;
      }

      // A) Check intercept against incoming Enemy Homing Missiles (Counterplay #3!)
      let consumed = false;
      for (let mIdx = this.enemyMissiles.length - 1; mIdx >= 0; mIdx--) {
        const m = this.enemyMissiles[mIdx];
        if (!m || m.dead) continue;
        const hitR = p.radius + m.radius + 0.55;
        if (p.pos.distanceToSquared(m.pos) <= hitR * hitR) {
          if (p.hitIds && p.hitIds.has(m.id)) continue;
          if (p.hitIds) p.hitIds.add(m.id);

          m.hp -= p.dmg;
          this.spawnExplosion(m.pos, 0x38bdf8, 8, true, 1);
          if (m.hp <= 0) {
            this._destroyEnemyMissile(m, true, p.ownerIdx);
          }
          if (!p.pierce) {
            consumed = true;
            break;
          }
        }
      }
      if (consumed) {
        this._removePlayerProjectileAt(i);
        continue;
      }

      // B) Check collision against intact Boss Parts first, then Boss Core
      if (bossAlive) {
        let hitBossPart = false;
        for (let bIdx = 0; bIdx < bossParts.length; bIdx++) {
          const pt = bossParts[bIdx];
          if (!pt || pt.destroyed || (typeof pt.hp === 'number' && pt.hp <= 0)) continue;
          const ptId = pt.id || `bpart_${bIdx}`;
          if (p.hitIds && p.hitIds.has(ptId)) continue;

          const ptPos = getBossPartWorldPos(boss, pt, _v2);
          const hitR = p.radius + (pt.radius ?? 2.2);
          if (p.pos.distanceToSquared(ptPos) <= hitR * hitR) {
            if (p.hitIds) p.hitIds.add(ptId);
            const isCrit = Math.random() < p.critChance;
            const finalDmg = p.dmg * (isCrit ? 2.1 : 1.0);
            this._onProjectileImpact(p, { kind: 'bossPart', id: ptId, ref: pt, boss, pos: ptPos.clone() }, finalDmg, isCrit, enemies, boss, callbacks);
            hitBossPart = true;
            if (!p.pierce) {
              consumed = true;
              break;
            }
          }
        }
        if (consumed) {
          this._removePlayerProjectileAt(i);
          continue;
        }

        if (!hitBossPart) {
          const coreId = boss.id || 'boss_core';
          if (!p.hitIds || !p.hitIds.has(coreId)) {
            const hitR = p.radius + bossRadius;
            if (p.pos.distanceToSquared(bossPos) <= hitR * hitR) {
              if (p.hitIds) p.hitIds.add(coreId);
              const isCrit = Math.random() < p.critChance;
              const finalDmg = p.dmg * (isCrit ? 2.1 : 1.0);
              this._onProjectileImpact(p, { kind: 'bossCore', id: coreId, ref: boss, boss, pos: p.pos.clone() }, finalDmg, isCrit, enemies, boss, callbacks);
              if (!p.pierce) {
                consumed = true;
              }
            }
          }
        }
      }
      if (consumed) {
        this._removePlayerProjectileAt(i);
        continue;
      }

      // C) Check collision against Enemies
      if (Array.isArray(enemies)) {
        for (let eIdx = 0; eIdx < enemies.length; eIdx++) {
          const e = enemies[eIdx];
          if (!isAliveEnemy(e)) continue;
          const eId = e.id ?? (e._wid || (e._wid = `e_${++this._uid}`));
          if (p.hitIds && p.hitIds.has(eId)) continue;

          const ePos = readPos(e, _v2);
          const hitR = p.radius + (e.radius ?? 1.5);
          if (p.pos.distanceToSquared(ePos) <= hitR * hitR) {
            if (p.hitIds) p.hitIds.add(eId);
            const isCrit = Math.random() < p.critChance;
            const finalDmg = p.dmg * (isCrit ? 2.1 : 1.0);
            this._onProjectileImpact(p, { kind: 'enemy', id: eId, ref: e, pos: ePos.clone() }, finalDmg, isCrit, enemies, boss, callbacks);
            if (!p.pierce) {
              consumed = true;
              break;
            }
          }
        }
      }
      if (consumed) {
        this._removePlayerProjectileAt(i);
      }
    }
  }

  _onProjectileImpact(proj, target, finalDmg, isCrit, enemies, boss, callbacks) {
    const hitPos = proj.pos.clone();
    this._applyTargetDamage(target, finalDmg, isCrit, proj.ownerIdx, hitPos, proj.hasPrism, enemies, boss, callbacks);

    // Impact sparks & special weapon effects
    if (proj.kind === 'missile') {
      this.spawnExplosion(hitPos, proj.colorHex, 12, true, 3);
      this.spawnShockwave(hitPos, proj.colorHex, 5.0, true);
      // Storm Swarm Synergy: missile impacts trigger chain lightning to up to 3 nearby enemies!
      if (proj.hasStormSwarm) {
        this._pendingLightning.push({
          origin: hitPos.clone(),
          forward: proj.vel.clone().normalize(),
          ownerIdx: proj.ownerIdx,
          dmg: finalDmg * 0.65,
          critChance: proj.critChance,
          maxChains: 3,
          hasPrism: proj.hasPrism,
          colorHex: 0xa855f7
        });
      }
    } else if (proj.kind === 'deflected') {
      this.spawnExplosion(hitPos, 0xfde047, 14, true, 3);
      this.spawnShockwave(hitPos, 0xfbbf24, 6.2, true);
    } else if (proj.kind === 'laser') {
      this.spawnExplosion(hitPos, proj.colorHex, 7, true, 1);
      // Laser Refraction Bounce toward nearest other target!
      if (proj.bouncesLeft > 0) {
        proj.bouncesLeft--;
        const secondary = this._findNearestTarget(hitPos, enemies, boss, target.id, 34);
        if (secondary) {
          const bounceDir = secondary.pos.clone().sub(hitPos).normalize();
          this._spawnLaserBeam(
            hitPos,
            bounceDir,
            175,
            proj.dmg * 0.72,
            proj.critChance,
            proj.ownerIdx,
            proj.hasPrism,
            this._mat.laserPrismA,
            0x22d3ee,
            0
          );
          this.spawnShockwave(hitPos, 0x7dd3fc, 3.2, true);
        }
      }
    } else {
      this.spawnExplosion(hitPos, proj.colorHex, 6, true, 0);
    }
  }

  _findNearestTarget(origin, enemies, boss, excludeId = null, maxRange = 160) {
    let best = null;
    let bestD2 = maxRange * maxRange;

    if (Array.isArray(enemies)) {
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!isAliveEnemy(e)) continue;
        const eId = e.id ?? (e._wid || (e._wid = `e_${++this._uid}`));
        if (eId === excludeId) continue;
        const ePos = readPos(e, _v3);
        const d2 = ePos.distanceToSquared(origin);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = { kind: 'enemy', id: eId, ref: e, pos: ePos.clone() };
        }
      }
    }

    if (isAliveBoss(boss)) {
      const parts = getBossParts(boss);
      for (let i = 0; i < parts.length; i++) {
        const pt = parts[i];
        if (!pt || pt.destroyed || (typeof pt.hp === 'number' && pt.hp <= 0)) continue;
        const ptId = pt.id || `bpart_${i}`;
        if (ptId === excludeId) continue;
        const ptPos = getBossPartWorldPos(boss, pt, _v3);
        const d2 = ptPos.distanceToSquared(origin);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = { kind: 'bossPart', id: ptId, ref: pt, boss, pos: ptPos.clone() };
        }
      }
      const coreId = boss.id || 'boss_core';
      if (coreId !== excludeId) {
        const bPos = readPos(boss, _v3);
        const d2 = bPos.distanceToSquared(origin);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = { kind: 'bossCore', id: coreId, ref: boss, boss, pos: bPos.clone() };
        }
      }
    }
    return best;
  }

  _updateBlackHoles(dt, worldDt, enemies, boss, callbacks) {
    const pullDt = Math.max(worldDt, dt * 0.65);

    for (let i = this.blackHoles.length - 1; i >= 0; i--) {
      const bh = this.blackHoles[i];
      bh.life -= dt;
      bh.pos.addScaledVector(bh.vel, dt);

      // Dramatic spinning accretion disk & pulsing singularity core
      bh.disk.rotation.z += dt * 7.5;
      bh.halo.rotation.x += dt * 4.2;
      bh.halo.rotation.y -= dt * 5.8;
      const pulse = 1.0 + Math.sin(this._time * 14) * 0.08;
      bh.mesh.scale.setScalar(pulse);

      // Physically pull nearby enemies & enemy missiles inward!
      const pullR2 = bh.pullRadius * bh.pullRadius;
      if (Array.isArray(enemies)) {
        for (let j = 0; j < enemies.length; j++) {
          const e = enemies[j];
          if (!isAliveEnemy(e)) continue;
          const ePos = readPos(e, _v2);
          _v3.subVectors(bh.pos, ePos);
          const d2 = _v3.lengthSq();
          if (d2 > 1.2 && d2 < pullR2) {
            const dist = Math.sqrt(d2);
            const strength = (1 - dist / bh.pullRadius) * 24 * pullDt;
            _v3.multiplyScalar(strength / dist);
            applyPosDelta(e, _v3.x, _v3.y, _v3.z);
          }
        }
      }
      for (let mIdx = 0; mIdx < this.enemyMissiles.length; mIdx++) {
        const m = this.enemyMissiles[mIdx];
        if (!m || m.dead) continue;
        _v3.subVectors(bh.pos, m.pos);
        const d2 = _v3.lengthSq();
        if (d2 > 0.5 && d2 < pullR2) {
          const dist = Math.sqrt(d2);
          const pull = (1 - dist / bh.pullRadius) * 38 * pullDt;
          m.pos.addScaledVector(_v3, pull / dist);
        }
      }

      // Continuous gravitational vortex damage ticks
      bh.tickTimer -= dt;
      if (bh.tickTimer <= 0) {
        bh.tickTimer = 0.18;
        this._applyBlackHoleAreaDamage(bh, bh.damageRadius, bh.tickDmg, enemies, boss, callbacks);
        if (this.particles.length < MAX_PARTICLES - 15) {
          this._spawnSmokeSpark(
            bh.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4, (Math.random() - 0.5) * 4)),
            0xc084fc,
            true
          );
        }
      }

      // Timeout or far out of bounds: Gravitational Supernova Collapse!
      if (bh.life <= 0 || bh.pos.z < -230) {
        this._applyBlackHoleAreaDamage(bh, bh.damageRadius * 1.65, bh.collapseDmg, enemies, boss, callbacks);
        this.spawnExplosion(bh.pos, 0xc084fc, 26, true, 8);
        this.spawnShockwave(bh.pos, 0xa855f7, 17, true);
        this.spawnShockwave(bh.pos, 0xfde047, 11, true);
        this.audio?.sfxExplode?.(true);
        this._removeObject(bh.mesh, true);
        this.blackHoles.splice(i, 1);
      }
    }
  }

  _applyBlackHoleAreaDamage(bh, radius, dmg, enemies, boss, callbacks) {
    const r2 = radius * radius;
    if (Array.isArray(enemies)) {
      for (let i = 0; i < enemies.length; i++) {
        const e = enemies[i];
        if (!isAliveEnemy(e)) continue;
        const ePos = readPos(e, _v2);
        if (ePos.distanceToSquared(bh.pos) <= (radius + (e.radius ?? 1.4)) ** 2) {
          const isCrit = Math.random() < bh.critChance;
          callbacks?.onEnemyDamage?.(e, dmg * (isCrit ? 2.1 : 1.0), isCrit, bh.ownerIdx, ePos.clone());
        }
      }
    }
    if (isAliveBoss(boss)) {
      const parts = getBossParts(boss);
      let hitAnyPart = false;
      for (let i = 0; i < parts.length; i++) {
        const pt = parts[i];
        if (!pt || pt.destroyed || (typeof pt.hp === 'number' && pt.hp <= 0)) continue;
        const ptPos = getBossPartWorldPos(boss, pt, _v2);
        if (ptPos.distanceToSquared(bh.pos) <= (radius + (pt.radius ?? 2.2)) ** 2) {
          const isCrit = Math.random() < bh.critChance;
          callbacks?.onBossDamage?.(pt, dmg * (isCrit ? 2.1 : 1.0), isCrit, bh.ownerIdx, ptPos.clone());
          hitAnyPart = true;
        }
      }
      if (!hitAnyPart) {
        const bPos = readPos(boss, _v2);
        if (bPos.distanceToSquared(bh.pos) <= (radius + (boss.radius ?? 4.2)) ** 2) {
          const isCrit = Math.random() < bh.critChance;
          callbacks?.onBossDamage?.(null, dmg * (isCrit ? 2.1 : 1.0), isCrit, bh.ownerIdx, bPos.clone());
        }
      }
    }
    for (let mIdx = this.enemyMissiles.length - 1; mIdx >= 0; mIdx--) {
      const m = this.enemyMissiles[mIdx];
      if (!m || m.dead) continue;
      if (m.pos.distanceToSquared(bh.pos) <= r2) {
        m.hp -= dmg;
        if (m.hp <= 0) this._destroyEnemyMissile(m, true, bh.ownerIdx);
      }
    }
  }

  _updateLightningBolts(dt) {
    for (let i = this.lightningBolts.length - 1; i >= 0; i--) {
      const b = this.lightningBolts[i];
      b.life -= dt;
      if (b.life <= 0) {
        this._removeObject(b.group, true);
        b.coreGeo.dispose();
        b.glowGeo.dispose();
        b.coreMat.dispose();
        b.glowMat.dispose();
        this.lightningBolts.splice(i, 1);
        continue;
      }
      const alpha = b.life / b.maxLife;
      b.coreMat.opacity = alpha;
      b.glowMat.opacity = alpha * 0.9;

      // Live high-voltage crackle jitter
      for (let k = 1; k < b.segs; k++) {
        const t = k / b.segs;
        const amp = Math.sin(t * Math.PI) * 1.65;
        const bx = b.pA.x + (b.pB.x - b.pA.x) * t;
        const by = b.pA.y + (b.pB.y - b.pA.y) * t;
        const bz = b.pA.z + (b.pB.z - b.pA.z) * t;
        b.corePositions[k * 3] = bx + (Math.random() - 0.5) * amp;
        b.corePositions[k * 3 + 1] = by + (Math.random() - 0.5) * amp;
        b.corePositions[k * 3 + 2] = bz + (Math.random() - 0.5) * amp;
        b.glowPositions[k * 3] = bx + (Math.random() - 0.5) * amp * 1.5;
        b.glowPositions[k * 3 + 1] = by + (Math.random() - 0.5) * amp * 1.5;
        b.glowPositions[k * 3 + 2] = bz + (Math.random() - 0.5) * amp * 1.5;
      }
      b.coreGeo.attributes.position.needsUpdate = true;
      b.glowGeo.attributes.position.needsUpdate = true;
    }
  }

  _updateFlares(dt) {
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.life -= dt;
      if (f.life <= 0) {
        this._removeObject(f.mesh, true);
        f.haloMat.dispose();
        this.flares.splice(i, 1);
        continue;
      }
      // Aerodynamic drag + slight float
      const drag = Math.exp(-1.55 * dt);
      f.vel.multiplyScalar(drag);
      f.vel.y -= 2.2 * dt;
      f.pos.addScaledVector(f.vel, dt);

      const alpha = Math.min(1, f.life / 0.65);
      f.haloMat.opacity = 0.72 * alpha * (0.8 + Math.random() * 0.35);
      const s = (0.75 + Math.sin(this._time * 24 + i) * 0.18) * alpha;
      f.mesh.scale.setScalar(Math.max(0.2, s));

      f.smokeTimer -= dt;
      if (f.smokeTimer <= 0 && this.particles.length < MAX_PARTICLES - 25) {
        f.smokeTimer = 0.085;
        this._spawnSmokeSpark(f.pos, 0xfde047, true);
      }
    }
  }

  _updateEnemyBullets(worldDt, livingPlayers, callbacks) {
    const grazeBuff = getBuffLevel(this._lastBuffs, 'graze');
    const hasAbsReflect = hasSynergy(this._lastSynergies, 'absolute_reflect');
    const grazeMult = (1 + 0.4 * grazeBuff) * (hasAbsReflect ? 1.5 : 1.0);

    for (let i = this.enemyBullets.length - 1; i >= 0; i--) {
      const b = this.enemyBullets[i];
      b.life -= worldDt;
      b.pos.addScaledVector(b.vel, worldDt);

      if (b.life <= 0 || b.pos.z > 65 || b.pos.z < -265 || Math.abs(b.pos.x) > 95 || Math.abs(b.pos.y) > 75) {
        this._removeEnemyBulletAt(i);
        continue;
      }

      const pulse = 1 + Math.sin(this._time * 18 + i) * 0.12;
      b.mesh.scale.setScalar(b.radius * pulse);

      let hitPlayer = false;
      for (let pIdx = 0; pIdx < livingPlayers.length; pIdx++) {
        const p = livingPlayers[pIdx];
        const pPos = readPos(p, _v2);
        const d2 = b.pos.distanceToSquared(pPos);
        const hitR = b.radius + (p.radius ?? 0.82);

        if (d2 <= hitR * hitR && !isPlayerInvuln(p)) {
          const hitPos = b.pos.clone();
          this._removeEnemyBulletAt(i);
          callbacks?.onPlayerHit?.(p, hitPos);
          hitPlayer = true;
          break;
        }

        if (!b.grazed) {
          const grazeR = (p.grazeRadius ?? 2.7) * grazeMult + b.radius;
          if (d2 <= grazeR * grazeR) {
            b.grazed = true;
            this.spawnExplosion(b.pos, 0x38bdf8, 4, true, 0);
            this.audio?.sfxGraze?.();
            callbacks?.onGraze?.(p, b.pos.clone());
          }
        }
      }
      if (hitPlayer) continue;
    }
  }

  _updateEnemyMissiles(worldDt, livingPlayers, callbacks) {
    const grazeBuff = getBuffLevel(this._lastBuffs, 'graze');
    const hasAbsReflect = hasSynergy(this._lastSynergies, 'absolute_reflect');
    const grazeMult = (1 + 0.4 * grazeBuff) * (hasAbsReflect ? 1.5 : 1.0);

    for (let i = this.enemyMissiles.length - 1; i >= 0; i--) {
      const m = this.enemyMissiles[i];
      if (!m || m.dead) {
        this._removeEnemyMissileAt(i);
        continue;
      }

      m.life -= worldDt;
      if (m.life <= 0 || m.pos.z > 55 || m.pos.z < -265 || Math.abs(m.pos.x) > 105 || Math.abs(m.pos.y) > 85) {
        this._removeEnemyMissileAt(i);
        continue;
      }

      // Check if lured by a Golden Chaff & Flare!
      if (m.luredFlare) {
        m.lureFuse -= worldDt;
        const flarePos = m.luredFlare.pos;
        const toFlare = _v2.subVectors(flarePos, m.pos);
        const distSq = toFlare.lengthSq();
        if (distSq > 0.01) {
          toFlare.normalize();
          const curDir = _v3.copy(m.vel).normalize();
          curDir.lerp(toFlare, Math.min(1, m.turnRate * worldDt)).normalize();
          m.vel.copy(curDir).multiplyScalar(m.speed * 1.15);
          m.mesh.quaternion.setFromUnitVectors(UP_AXIS, curDir);
        }
        m.pos.addScaledVector(m.vel, worldDt);
        if (m.trail) pushTrailPoint(m.trail, m.pos);

        if (m.lureFuse <= 0 || distSq <= 4.5) {
          this.spawnExplosion(m.pos, 0xf59e0b, 18, true, 5);
          this.spawnShockwave(m.pos, 0xfde047, 7.2, true);
          this.audio?.sfxExplode?.(false);
          this._removeEnemyMissileAt(i);
        }
        continue;
      }

      // Normal homing toward target player
      let tgt = m.targetPlayer;
      if (!isAlivePlayer(tgt) && livingPlayers.length > 0) {
        tgt = livingPlayers[0];
        m.targetPlayer = tgt;
      }

      if (tgt && isAlivePlayer(tgt)) {
        const pPos = readPos(tgt, _v2);
        // Stop sharp turning once missile has flown past the player so dodging feels fair
        if (m.pos.z < pPos.z + 3.0) {
          const desired = _v3.subVectors(pPos, m.pos);
          if (desired.lengthSq() > 0.01) {
            desired.normalize();
            const curDir = _v4.copy(m.vel).normalize();
            curDir.lerp(desired, Math.min(1, m.turnRate * worldDt)).normalize();
            m.vel.copy(curDir).multiplyScalar(m.speed);
            m.mesh.quaternion.setFromUnitVectors(UP_AXIS, curDir);
          }
        }
      }

      if (m.flame) m.flame.scale.y = 0.9 + Math.random() * 0.85;
      m.pos.addScaledVector(m.vel, worldDt);
      if (m.trail) pushTrailPoint(m.trail, m.pos);

      // Check collision / graze with living players
      let hit = false;
      for (let pIdx = 0; pIdx < livingPlayers.length; pIdx++) {
        const p = livingPlayers[pIdx];
        const pPos = readPos(p, _v2);
        const d2 = m.pos.distanceToSquared(pPos);
        const hitR = m.radius + (p.radius ?? 0.85);

        if (d2 <= hitR * hitR && !isPlayerInvuln(p)) {
          const hitPos = m.pos.clone();
          this.spawnExplosion(hitPos, 0xf43f5e, 20, false, 6);
          this.spawnShockwave(hitPos, 0xf43f5e, 8.0, false);
          this._removeEnemyMissileAt(i);
          callbacks?.onPlayerHit?.(p, hitPos);
          hit = true;
          break;
        }

        if (!m.grazed) {
          const grazeR = (p.grazeRadius ?? 3.1) * grazeMult + m.radius;
          if (d2 <= grazeR * grazeR) {
            m.grazed = true;
            this.spawnExplosion(m.pos, 0x38bdf8, 6, true, 0);
            this.audio?.sfxGraze?.();
            callbacks?.onGraze?.(p, m.pos.clone());
          }
        }
      }
      if (hit) continue;
    }
  }

  _destroyEnemyMissile(missile, byPlayer = true, ownerIdx = 0) {
    if (!missile || missile.dead) return;
    missile.dead = true;
    this.spawnExplosion(missile.pos, byPlayer ? 0x38bdf8 : 0xf43f5e, 16, byPlayer, 5);
    this.spawnShockwave(missile.pos, byPlayer ? 0x7dd3fc : 0xf43f5e, 6.5, byPlayer);
    this.audio?.sfxExplode?.(false);
    if (byPlayer) {
      this.input?.rumble?.(ownerIdx, 0.25, 0.35, 90, this._getRumbleMult(null));
    }
    const idx = this.enemyMissiles.indexOf(missile);
    if (idx !== -1) this._removeEnemyMissileAt(idx);
  }

  _spawnSmokeSpark(origin, colorHex, isHero) {
    const mat = new THREE.MeshBasicMaterial({
      color: colorHex,
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false
    });
    const mesh = new THREE.Mesh(this._geo.flash, mat);
    mesh.position.copy(origin);
    mesh.scale.setScalar(0.32);
    this._addObject(mesh, isHero);
    this.particles.push({
      mesh,
      mat,
      pos: mesh.position,
      vel: new THREE.Vector3((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3),
      drag: 3.5,
      gravity: 0,
      life: 0.26,
      maxLife: 0.26,
      isHero
    });
  }

  _updateVfx(dt, worldDt) {
    // Sparks
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      const step = p.isHero ? dt : worldDt;
      p.life -= step;
      if (p.life <= 0) {
        this._removeParticleAt(i);
        continue;
      }
      const drag = Math.exp(-p.drag * step);
      p.vel.multiplyScalar(drag);
      p.vel.y += p.gravity * step;
      p.pos.addScaledVector(p.vel, step);
      const t = p.life / p.maxLife;
      p.mat.opacity = t;
      p.mesh.scale.z = Math.max(0.15, t * 1.4);
    }

    // 3D tumbling armor debris shards
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      const step = d.isHero ? dt : worldDt;
      d.life -= step;
      if (d.life <= 0) {
        this._removeDebrisAt(i);
        continue;
      }
      d.vel.y -= 14.0 * step;
      d.pos.addScaledVector(d.vel, step);
      d.mesh.rotation.x += d.rotVel.x * step;
      d.mesh.rotation.y += d.rotVel.y * step;
      d.mesh.rotation.z += d.rotVel.z * step;
      const t = d.life / d.maxLife;
      d.mat.opacity = Math.min(1, t * 1.8);
      d.mat.emissiveIntensity = 0.75 * t;
    }

    // Expanding 3D shockwave rings
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      const step = s.isHero ? dt : worldDt;
      s.life -= step;
      if (s.life <= 0) {
        this._removeShockwaveAt(i);
        continue;
      }
      const progress = 1 - s.life / s.maxLife;
      const eased = 1 - (1 - progress) * (1 - progress);
      const radius = s.startRadius + (s.maxRadius - s.startRadius) * eased;
      s.mesh.scale.setScalar(radius);
      s.mat.opacity = (1 - progress) * 0.92;
    }

    // Muzzle & core explosion flashes
    for (let i = this.muzzleFlashes.length - 1; i >= 0; i--) {
      const f = this.muzzleFlashes[i];
      const step = f.isHero === false ? worldDt : dt;
      f.life -= step;
      if (f.life <= 0) {
        this._removeObject(f.mesh, f.isHero !== false);
        f.mat.dispose();
        this.muzzleFlashes.splice(i, 1);
        continue;
      }
      const progress = 1 - f.life / f.maxLife;
      f.mesh.scale.setScalar(f.baseScale * (0.45 + progress * 0.95));
      f.mat.opacity = (1 - progress) * 0.95;
    }
  }

  _removePlayerProjectileAt(idx) {
    const p = this.playerProjectiles[idx];
    if (!p) return;
    this._removeObject(p.mesh, true);
    if (p.trail) {
      if (p.trail.line.parent) p.trail.line.parent.remove(p.trail.line);
      p.trail.geo.dispose();
      p.trail.mat.dispose();
    }
    if (p.ownMats) {
      for (let i = 0; i < p.ownMats.length; i++) p.ownMats[i].dispose();
    }
    this.playerProjectiles.splice(idx, 1);
  }

  _removeEnemyBulletAt(idx) {
    const b = this.enemyBullets[idx];
    if (!b) return;
    this._removeObject(b.mesh, false);
    b.shellMat?.dispose();
    this.enemyBullets.splice(idx, 1);
  }

  _removeEnemyMissileAt(idx) {
    const m = this.enemyMissiles[idx];
    if (!m) return;
    this._removeObject(m.mesh, false);
    if (m.trail) {
      if (m.trail.line.parent) m.trail.line.parent.remove(m.trail.line);
      m.trail.geo.dispose();
      m.trail.mat.dispose();
    }
    this.enemyMissiles.splice(idx, 1);
  }

  _removeParticleAt(idx) {
    const p = this.particles[idx];
    if (!p) return;
    this._removeObject(p.mesh, p.isHero);
    p.mat.dispose();
    this.particles.splice(idx, 1);
  }

  _removeDebrisAt(idx) {
    const d = this.debris[idx];
    if (!d) return;
    this._removeObject(d.mesh, d.isHero);
    d.mat.dispose();
    this.debris.splice(idx, 1);
  }

  _removeShockwaveAt(idx) {
    const s = this.shockwaves[idx];
    if (!s) return;
    this._removeObject(s.mesh, s.isHero);
    s.mat.dispose();
    this.shockwaves.splice(idx, 1);
  }

  // =========================================================================
  // 9. CLEAR & DISPOSE
  // =========================================================================
  clearAll() {
    while (this.playerProjectiles.length > 0) this._removePlayerProjectileAt(this.playerProjectiles.length - 1);
    while (this.blackHoles.length > 0) {
      const bh = this.blackHoles.pop();
      this._removeObject(bh.mesh, true);
    }
    while (this.lightningBolts.length > 0) {
      const b = this.lightningBolts.pop();
      this._removeObject(b.group, true);
      b.coreGeo.dispose();
      b.glowGeo.dispose();
      b.coreMat.dispose();
      b.glowMat.dispose();
    }
    this._pendingLightning.length = 0;

    while (this.flares.length > 0) {
      const f = this.flares.pop();
      this._removeObject(f.mesh, true);
      f.haloMat.dispose();
    }
    while (this.enemyBullets.length > 0) this._removeEnemyBulletAt(this.enemyBullets.length - 1);
    while (this.enemyMissiles.length > 0) this._removeEnemyMissileAt(this.enemyMissiles.length - 1);
    while (this.particles.length > 0) this._removeParticleAt(this.particles.length - 1);
    while (this.debris.length > 0) this._removeDebrisAt(this.debris.length - 1);
    while (this.shockwaves.length > 0) this._removeShockwaveAt(this.shockwaves.length - 1);
    while (this.muzzleFlashes.length > 0) {
      const f = this.muzzleFlashes.pop();
      this._removeObject(f.mesh, f.isHero !== false);
      f.mat.dispose();
    }

    this._enemyLockActive = false;
    this._enemyLockProgress = 0;
    this._enemyLockCooldown = 3.6;
    this._enemyLockBeepTimer = 0;
    this._enemyLockSource = null;
    this._pendingHitstop = 0;
    this._lockScanTimers.clear();
    this._swarmTimers.clear();
  }

  dispose() {
    this.clearAll();
    for (const key of Object.keys(this._geo)) {
      this._geo[key]?.dispose?.();
    }
    for (const key of Object.keys(this._mat)) {
      this._mat[key]?.dispose?.();
    }
  }
}

function flareCountForBuff(flarePlusLevel) {
  return 10 + Math.min(6, flarePlusLevel * 4);
}
