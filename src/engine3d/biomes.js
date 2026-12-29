import * as THREE from 'three';
import { BIOMES } from '../shared/config.js';

const HALF_W = 19.0;
const HALF_H = 12.5;
const RING_LEN = 22.0;
const RING_COUNT = 13; // spans ~286 units from z = +34 to z = -252
const Z_NEAR_WRAP = 36.0;
const Z_SPAN = RING_LEN * RING_COUNT;

function resolveBiome(biome) {
  if (!biome) return BIOMES[0];
  if (typeof biome === 'string') {
    return BIOMES.find((b) => b.key === biome) || BIOMES[0];
  }
  return biome;
}

function createDisplacedBoulderGeo(radius = 2.2, seed = 11) {
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n =
      Math.sin(v.x * 1.9 + seed) * Math.cos(v.y * 2.2 - seed * 0.6) * Math.sin(v.z * 2.1 + seed) * 0.28 +
      Math.cos(v.x * 4.1 - v.z * 3.7) * 0.12;
    v.multiplyScalar(1 + n);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

export class BiomeEnvironment {
  constructor(scene, pbrTextures = null) {
    this.scene = scene;
    this.pbrTextures = pbrTextures;

    this.root = new THREE.Group();
    this.scene.add(this.root);

    this.biome = BIOMES[0];
    this.quality = 'high';
    this.rings = [];
    this.lights = [];
    this.baseLightColor = new THREE.Color(0x7dd3fc);
    this.baseFogColor = new THREE.Color(0x061124);
    this.alertColor = new THREE.Color(0xff1122);
    this.tempColor = new THREE.Color();

    this.starPoints = null;
    this.dustPoints = null;
    this.wallMaterials = [];
    this.disposableGeos = [];
    this.disposableMats = [];

    // Escape sequence state
    this.escapeMode = false;
    this.escapeSpawnTimer = 0;
    this.escapeWaveIndex = 0;
    this.obstacles = [];
    this.obstacleRoot = new THREE.Group();
    this.root.add(this.obstacleRoot);

    this.elapsed = 0;
  }

  _trackGeo(geo) {
    this.disposableGeos.push(geo);
    return geo;
  }

  _trackMat(mat) {
    this.disposableMats.push(mat);
    return mat;
  }

  _clearBiome() {
    for (const r of this.rings) {
      this.root.remove(r.group);
    }
    this.rings = [];

    for (const l of this.lights) {
      this.root.remove(l.light);
    }
    this.lights = [];

    if (this.starPoints) {
      this.root.remove(this.starPoints);
      this.starPoints = null;
    }
    if (this.dustPoints) {
      this.root.remove(this.dustPoints);
      this.dustPoints = null;
    }

    this._clearObstacles();

    for (const g of this.disposableGeos) g.dispose();
    for (const m of this.disposableMats) m.dispose();
    this.disposableGeos = [];
    this.disposableMats = [];
    this.wallMaterials = [];
  }

  _clearObstacles() {
    for (const ob of this.obstacles) {
      this.obstacleRoot.remove(ob.group);
    }
    this.obstacles = [];
  }

  loadBiome(biome, quality = 'high') {
    this._clearBiome();
    this.biome = resolveBiome(biome);
    this.quality = quality || 'high';

    const key = this.biome.key;
    const texSet = this.pbrTextures
      ? this.pbrTextures[key] || this.pbrTextures.fortress
      : null;
    const hullTex = this.pbrTextures ? this.pbrTextures.hullMetal : texSet;

    // Atmosphere: background color & exponential depth fog
    this.baseFogColor.setHex(this.biome.fogHex || 0x061124);
    this.baseLightColor.setHex(this.biome.lightHex || this.biome.accentHex || 0x38bdf8);
    this.scene.background = new THREE.Color(this.biome.bgHex || this.biome.fogHex || 0x030712);
    this.scene.fog = new THREE.FogExp2(this.baseFogColor.getHex(), 0.0085);

    // Clone texture instances with tunnel UV repeat if available (keeps shared base textures clean)
    const repeatTex = (src, rx, ry) => {
      if (!src) return null;
      const t = src.clone();
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.needsUpdate = true;
      return t;
    };

    const wallMap = repeatTex(texSet && texSet.map, 3, 2);
    const wallBump = repeatTex(texSet && texSet.bumpMap, 3, 2);
    const wallRough = repeatTex(texSet && texSet.roughnessMap, 3, 2);
    const wallEmis = repeatTex(texSet && texSet.emissiveMap, 3, 2);

    const wallMat = this._trackMat(
      new THREE.MeshStandardMaterial({
        color: key === 'cryo' ? 0xdbeafe : key === 'void' ? 0xc4b5fd : 0xcbd5e1,
        map: wallMap,
        bumpMap: wallBump,
        bumpScale: key === 'solar' || key === 'bio' ? 0.24 : 0.14,
        roughnessMap: wallRough,
        roughness: key === 'cryo' ? 0.22 : key === 'bio' ? 0.34 : 0.6,
        metalness: key === 'fortress' || key === 'forge' || key === 'void' ? 0.72 : 0.25,
        emissive: new THREE.Color(this.biome.accentHex),
        emissiveMap: wallEmis,
        emissiveIntensity: key === 'solar' || key === 'forge' ? 1.25 : 0.85
      })
    );
    this.wallMaterials.push(wallMat);

    const ribMat = this._trackMat(
      new THREE.MeshStandardMaterial({
        color: key === 'bio' ? 0x6b1d35 : key === 'cryo' ? 0x93c5fd : 0x334155,
        map: hullTex && hullTex.map ? hullTex.map : null,
        bumpMap: hullTex && hullTex.bumpMap ? hullTex.bumpMap : null,
        bumpScale: 0.08,
        metalness: key === 'bio' ? 0.2 : 0.82,
        roughness: key === 'cryo' ? 0.15 : 0.38,
        emissive: new THREE.Color(this.biome.accentHex),
        emissiveIntensity: 0.2
      })
    );

    const accentGlowMat = this._trackMat(
      new THREE.MeshStandardMaterial({
        color: this.biome.accentHex,
        emissive: this.biome.accentHex,
        emissiveIntensity: 2.2,
        roughness: 0.2,
        metalness: 0.2
      })
    );

    const crystalMat = this._trackMat(
      new THREE.MeshPhysicalMaterial({
        color: key === 'cryo' ? 0x67e8f9 : this.biome.accentHex,
        emissive: this.biome.accentHex,
        emissiveIntensity: 0.65,
        roughness: 0.1,
        metalness: 0.18,
        clearcoat: 1.0,
        transparent: true,
        opacity: 0.84,
        flatShading: true
      })
    );

    // Shared modular geometries for high FPS across desktop & mobile
    const floorGeo = this._trackGeo(new THREE.PlaneGeometry(HALF_W * 2, RING_LEN + 0.4));
    const sideWallGeo = this._trackGeo(new THREE.PlaneGeometry(RING_LEN + 0.4, HALF_H * 2));
    const hBeamGeo = this._trackGeo(new THREE.BoxGeometry(HALF_W * 2 + 1.4, 1.35, 1.8));
    const vBeamGeo = this._trackGeo(new THREE.BoxGeometry(1.45, HALF_H * 2 + 1.0, 1.8));
    const railStripGeo = this._trackGeo(new THREE.BoxGeometry(0.32, 0.32, RING_LEN));
    const pillarGeo = this._trackGeo(new THREE.ConeGeometry(1.45, 7.2, key === 'cryo' ? 5 : 7));
    const noduleGeo = this._trackGeo(new THREE.SphereGeometry(1.75, 10, 8));
    const obeliskGeo = this._trackGeo(new THREE.BoxGeometry(1.8, 6.5, 1.8));

    const detailLevel = this.quality === 'low' ? 0 : this.quality === 'medium' ? 1 : 2;

    // Build 13 repeating modular corridor ring segments along -Z
    for (let i = 0; i < RING_COUNT; i++) {
      const ringGroup = new THREE.Group();
      ringGroup.position.z = Z_NEAR_WRAP - i * RING_LEN - RING_LEN * 0.5;

      // Separate sub-groups so 2.5D Side and 2.5D Top views never get occluded!
      const floorGrp = new THREE.Group();
      const ceilGrp = new THREE.Group();
      const leftGrp = new THREE.Group();
      const rightGrp = new THREE.Group();

      // Floor (-Y)
      const floor = new THREE.Mesh(floorGeo, wallMat);
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -HALF_H;
      floorGrp.add(floor);

      // Floor structural rib & glowing guide rails
      const floorRib = new THREE.Mesh(hBeamGeo, ribMat);
      floorRib.position.set(0, -HALF_H + 0.35, 0);
      floorGrp.add(floorRib);

      for (const sx of [-1, 1]) {
        const rail = new THREE.Mesh(railStripGeo, accentGlowMat);
        rail.position.set(sx * (HALF_W - 2.6), -HALF_H + 0.25, 0);
        floorGrp.add(rail);
      }

      // Ceiling (+Y)
      const ceil = new THREE.Mesh(floorGeo, wallMat);
      ceil.rotation.x = Math.PI / 2;
      ceil.position.y = HALF_H;
      ceilGrp.add(ceil);

      const ceilRib = new THREE.Mesh(hBeamGeo, ribMat);
      ceilRib.position.set(0, HALF_H - 0.35, 0);
      ceilGrp.add(ceilRib);

      // Left Wall (-X)
      const leftWall = new THREE.Mesh(sideWallGeo, wallMat);
      leftWall.rotation.y = Math.PI / 2;
      leftWall.position.x = -HALF_W;
      leftGrp.add(leftWall);

      const leftRib = new THREE.Mesh(vBeamGeo, ribMat);
      leftRib.position.set(-HALF_W + 0.4, 0, 0);
      leftGrp.add(leftRib);

      const leftConduit = new THREE.Mesh(railStripGeo, accentGlowMat);
      leftConduit.position.set(-HALF_W + 0.9, 0, 0);
      leftGrp.add(leftConduit);

      // Right Wall (+X)
      const rightWall = new THREE.Mesh(sideWallGeo, wallMat);
      rightWall.rotation.y = -Math.PI / 2;
      rightWall.position.x = HALF_W;
      rightGrp.add(rightWall);

      const rightRib = new THREE.Mesh(vBeamGeo, ribMat);
      rightRib.position.set(HALF_W - 0.4, 0, 0);
      rightGrp.add(rightRib);

      const rightConduit = new THREE.Mesh(railStripGeo, accentGlowMat);
      rightConduit.position.set(HALF_W - 0.9, 0, 0);
      rightGrp.add(rightConduit);

      // Biome-specific sculpted parallax props along ribs & alcoves
      if (detailLevel >= 1) {
        const alt = i % 2 === 0 ? 1 : -1;
        if (key === 'bio') {
          // Pulsing organic spore-nodules & curved fleshy ribs
          const nFloor = new THREE.Mesh(noduleGeo, wallMat);
          nFloor.scale.set(1.3, 0.75, 1.4);
          nFloor.position.set(alt * 11.5, -HALF_H + 0.8, 4.0);
          floorGrp.add(nFloor);

          const nLeft = new THREE.Mesh(noduleGeo, crystalMat);
          nLeft.scale.set(0.65, 1.35, 1.2);
          nLeft.position.set(-HALF_W + 1.0, alt * 5.2, -4.5);
          leftGrp.add(nLeft);

          if (detailLevel >= 2) {
            const nCeil = new THREE.Mesh(noduleGeo, wallMat);
            nCeil.scale.set(1.2, 0.85, 1.3);
            nCeil.position.set(-alt * 10.5, HALF_H - 0.9, -3.5);
            ceilGrp.add(nCeil);
          }
        } else if (key === 'solar' || key === 'forge') {
          // Jagged volcanic stalagmites / foundry furnace gantries
          const spireF = new THREE.Mesh(pillarGeo, ribMat);
          spireF.position.set(alt * 12.2, -HALF_H + 3.2, 3.0);
          spireF.rotation.z = -alt * 0.2;
          floorGrp.add(spireF);

          const spireC = new THREE.Mesh(pillarGeo, ribMat);
          spireC.position.set(-alt * 12.8, HALF_H - 3.2, -4.0);
          spireC.rotation.z = Math.PI + alt * 0.22;
          ceilGrp.add(spireC);

          // Molten center trench / furnace strip on floor
          const lavaStrip = new THREE.Mesh(railStripGeo, accentGlowMat);
          lavaStrip.scale.set(5.5, 0.4, 1.0);
          lavaStrip.position.set(0, -HALF_H + 0.08, 0);
          floorGrp.add(lavaStrip);
        } else if (key === 'cryo') {
          // Towering angled translucent ice crystal clusters
          for (const sx of [-1, 1]) {
            const cFloor = new THREE.Mesh(pillarGeo, crystalMat);
            cFloor.position.set(sx * 13.4, -HALF_H + 3.1, sx * 3.5);
            cFloor.rotation.z = sx * 0.34;
            cFloor.rotation.x = alt * 0.18;
            floorGrp.add(cFloor);

            if (detailLevel >= 2) {
              const cCeil = new THREE.Mesh(pillarGeo, crystalMat);
              cCeil.position.set(-sx * 13.8, HALF_H - 3.0, -sx * 3.0);
              cCeil.rotation.z = Math.PI - sx * 0.36;
              ceilGrp.add(cCeil);
            }
          }
        } else if (key === 'void') {
          // Floating hovering obsidian quantum obelisks along walls
          const obL = new THREE.Mesh(obeliskGeo, ribMat);
          obL.position.set(-HALF_W + 2.8, alt * 4.2, 2.5);
          obL.rotation.z = 0.28;
          leftGrp.add(obL);

          const obR = new THREE.Mesh(obeliskGeo, ribMat);
          obR.position.set(HALF_W - 2.8, -alt * 4.2, -2.5);
          obR.rotation.z = -0.28;
          rightGrp.add(obR);
        } else {
          // Fortress: heavy angled diagonal corner truss buttresses
          for (const sx of [-1, 1]) {
            const brace = new THREE.Mesh(obeliskGeo, ribMat);
            brace.scale.set(0.7, 0.9, 0.7);
            brace.position.set(sx * (HALF_W - 2.2), -HALF_H + 2.4, 0);
            brace.rotation.z = sx * 0.78;
            floorGrp.add(brace);

            if (detailLevel >= 2) {
              const topBrace = new THREE.Mesh(obeliskGeo, ribMat);
              topBrace.scale.set(0.7, 0.9, 0.7);
              topBrace.position.set(sx * (HALF_W - 2.2), HALF_H - 2.4, 0);
              topBrace.rotation.z = -sx * 0.78;
              ceilGrp.add(topBrace);
            }
          }
        }
      }

      ringGroup.add(floorGrp, ceilGrp, leftGrp, rightGrp);
      this.root.add(ringGroup);
      this.rings.push({
        group: ringGroup,
        floor: floorGrp,
        ceil: ceilGrp,
        left: leftGrp,
        right: rightGrp
      });
    }

    // Dynamic scrolling corridor point lights
    const lightCount = this.quality === 'low' ? 2 : this.quality === 'medium' ? 3 : 4;
    for (let i = 0; i < lightCount; i++) {
      const zPos = 10 - (i / lightCount) * 220;
      const pl = new THREE.PointLight(this.baseLightColor.getHex(), 28, 95, 1.5);
      pl.position.set(i % 2 === 0 ? -5.5 : 5.5, i % 2 === 0 ? 4.5 : -4.5, zPos);
      this.root.add(pl);
      this.lights.push({ light: pl, phase: i * 1.6 });
    }

    // Deep 3D rushing starfield along the corridor horizon
    const starCount = this.quality === 'low' ? 320 : this.quality === 'medium' ? 560 : 850;
    const starPos = new Float32Array(starCount * 3);
    const starCols = new Float32Array(starCount * 3);
    const accentC = new THREE.Color(this.biome.accentHex);
    const lightC = new THREE.Color(this.biome.lightHex || 0xffffff);
    for (let i = 0; i < starCount; i++) {
      starPos[i * 3] = (Math.random() - 0.5) * 76;
      starPos[i * 3 + 1] = (Math.random() - 0.5) * 52;
      starPos[i * 3 + 2] = 28 - Math.random() * 270;
      const mix = Math.random();
      const c = mix > 0.75 ? accentC : mix > 0.4 ? lightC : WHITE;
      starCols[i * 3] = c.r;
      starCols[i * 3 + 1] = c.g;
      starCols[i * 3 + 2] = c.b;
    }
    const starGeo = this._trackGeo(new THREE.BufferGeometry());
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCols, 3));
    const starMat = this._trackMat(
      new THREE.PointsMaterial({
        size: 0.65,
        vertexColors: true,
        transparent: true,
        opacity: 0.88,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.starPoints = new THREE.Points(starGeo, starMat);
    this.root.add(this.starPoints);

    // Drifting volumetric corridor dust / ember sparks
    const dustCount = this.quality === 'low' ? 120 : this.quality === 'medium' ? 220 : 360;
    const dustPos = new Float32Array(dustCount * 3);
    for (let i = 0; i < dustCount; i++) {
      dustPos[i * 3] = (Math.random() - 0.5) * (HALF_W * 1.85);
      dustPos[i * 3 + 1] = (Math.random() - 0.5) * (HALF_H * 1.85);
      dustPos[i * 3 + 2] = 24 - Math.random() * 230;
    }
    const dustGeo = this._trackGeo(new THREE.BufferGeometry());
    dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
    const dustMat = this._trackMat(
      new THREE.PointsMaterial({
        color: this.biome.lightHex || this.biome.accentHex,
        size: 0.42,
        transparent: true,
        opacity: 0.58,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    this.dustPoints = new THREE.Points(dustGeo, dustMat);
    this.root.add(this.dustPoints);
  }

  setEscapeMode(active) {
    const next = !!active;
    if (this.escapeMode === next) return;
    this.escapeMode = next;
    if (!next) {
      this._clearObstacles();
      if (this.scene.fog) {
        this.scene.fog.color.copy(this.baseFogColor);
      }
      for (const l of this.lights) {
        l.light.color.copy(this.baseLightColor);
        l.light.intensity = 28;
      }
    } else {
      this.escapeSpawnTimer = 0.25;
      this.escapeWaveIndex = 0;
    }
  }

  _spawnEscapeGate() {
    const isHorizontalClosing = this.escapeWaveIndex % 2 === 0;
    const group = new THREE.Group();
    const zStart = -210;

    const fortTex = this.pbrTextures ? this.pbrTextures.fortress : null;
    const doorMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      map: fortTex && fortTex.map ? fortTex.map : null,
      bumpMap: fortTex && fortTex.bumpMap ? fortTex.bumpMap : null,
      bumpScale: 0.14,
      metalness: 0.85,
      roughness: 0.35,
      emissive: 0xef4444,
      emissiveIntensity: 0.45
    });
    const safeRailMat = new THREE.MeshStandardMaterial({
      color: 0x34d399,
      emissive: 0x10b981,
      emissiveIntensity: 3.2,
      roughness: 0.2
    });

    let gapX = 0;
    let gapY = 0;
    let gapW = HALF_W * 2;
    let gapH = HALF_H * 2;
    let doorA = null;
    let doorB = null;

    if (isHorizontalClosing) {
      // Left & right armored blast doors closing around a clear vertical safe slot!
      gapX = (Math.random() - 0.5) * 11.0;
      gapW = 7.6;
      gapH = HALF_H * 2;

      const doorW = HALF_W * 1.4;
      const doorGeo = new THREE.BoxGeometry(doorW, HALF_H * 2, 2.2);
      doorA = new THREE.Group();
      const meshL = new THREE.Mesh(doorGeo, doorMat);
      meshL.position.x = -doorW * 0.5;
      doorA.add(meshL);
      const railL = new THREE.Mesh(new THREE.BoxGeometry(0.45, HALF_H * 1.92, 2.5), safeRailMat);
      doorA.add(railL);

      doorB = new THREE.Group();
      const meshR = new THREE.Mesh(doorGeo, doorMat);
      meshR.position.x = doorW * 0.5;
      doorB.add(meshR);
      const railR = new THREE.Mesh(new THREE.BoxGeometry(0.45, HALF_H * 1.92, 2.5), safeRailMat);
      doorB.add(railR);

      doorA.position.x = gapX - gapW * 0.5 - 3.0;
      doorB.position.x = gapX + gapW * 0.5 + 3.0;
      group.add(doorA, doorB);
    } else {
      // Top & bottom armored blast shutters closing around a clear horizontal safe slot!
      gapY = (Math.random() - 0.5) * 7.5;
      gapH = 6.6;
      gapW = HALF_W * 2;

      const doorH = HALF_H * 1.4;
      const doorGeo = new THREE.BoxGeometry(HALF_W * 2, doorH, 2.2);
      doorA = new THREE.Group();
      const meshBot = new THREE.Mesh(doorGeo, doorMat);
      meshBot.position.y = -doorH * 0.5;
      doorA.add(meshBot);
      const railBot = new THREE.Mesh(new THREE.BoxGeometry(HALF_W * 1.92, 0.45, 2.5), safeRailMat);
      doorA.add(railBot);

      doorB = new THREE.Group();
      const meshTop = new THREE.Mesh(doorGeo, doorMat);
      meshTop.position.y = doorH * 0.5;
      doorB.add(meshTop);
      const railTop = new THREE.Mesh(new THREE.BoxGeometry(HALF_W * 1.92, 0.45, 2.5), safeRailMat);
      doorB.add(railTop);

      doorA.position.y = gapY - gapH * 0.5 - 2.6;
      doorB.position.y = gapY + gapH * 0.5 + 2.6;
      group.add(doorA, doorB);
    }

    group.position.set(0, 0, zStart);
    this.obstacleRoot.add(group);
    this.obstacles.push({
      group,
      isGate: true,
      horizontal: isHorizontalClosing,
      doorA,
      doorB,
      x: 0,
      y: 0,
      z: zStart,
      rx: HALF_W,
      ry: HALF_H,
      rz: 1.4,
      gapX,
      gapY,
      gapW,
      gapH,
      closeProgress: 0
    });
  }

  _spawnEscapeBoulder() {
    const r = 1.7 + Math.random() * 1.35;
    const x = (Math.random() - 0.5) * 21.0;
    const y = (Math.random() - 0.5) * 13.5;
    const zStart = -205 - Math.random() * 20;

    const solarTex = this.pbrTextures ? this.pbrTextures.solar : null;
    const mat = new THREE.MeshStandardMaterial({
      color: 0xb4a298,
      map: solarTex && solarTex.map ? solarTex.map : null,
      bumpMap: solarTex && solarTex.bumpMap ? solarTex.bumpMap : null,
      bumpScale: 0.2,
      emissive: 0xff3b11,
      emissiveMap: solarTex && solarTex.emissiveMap ? solarTex.emissiveMap : null,
      emissiveIntensity: 1.45,
      roughness: 0.78,
      metalness: 0.25,
      flatShading: true
    });

    const group = new THREE.Group();
    const rock = new THREE.Mesh(createDisplacedBoulderGeo(r, Math.floor(Math.random() * 999)), mat);
    group.add(rock);
    group.position.set(x, y, zStart);
    this.obstacleRoot.add(group);

    this.obstacles.push({
      group,
      isGate: false,
      x,
      y,
      z: zStart,
      rx: r * 0.92,
      ry: r * 0.92,
      rz: r * 0.92,
      gapX: 0,
      gapY: 0,
      gapW: 0,
      gapH: 0,
      spinX: (Math.random() - 0.5) * 3.0,
      spinY: (Math.random() - 0.5) * 3.0,
      vx: (Math.random() - 0.5) * 2.4,
      vy: (Math.random() - 0.5) * 1.8
    });
  }

  update(dt = 0.016, scrollSpeed = 42, cameraMode = 'chase', escapeActive = false) {
    this.elapsed += dt;
    if (escapeActive !== undefined && !!escapeActive !== this.escapeMode) {
      this.setEscapeMode(!!escapeActive);
    }

    const dz = scrollSpeed * dt;
    const hideRightWall = cameraMode === 'side';
    const hideCeiling = cameraMode === 'top';

    // Scroll modular corridor rings seamlessly & adapt visibility to camera mode
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      r.group.position.z += dz;
      if (r.group.position.z > Z_NEAR_WRAP) {
        r.group.position.z -= Z_SPAN;
      }
      r.right.visible = !hideRightWall;
      r.ceil.visible = !hideCeiling;
    }

    // Scroll & pulse dynamic corridor lighting
    for (let i = 0; i < this.lights.length; i++) {
      const l = this.lights[i];
      l.light.position.z += dz * 0.85;
      if (l.light.position.z > Z_NEAR_WRAP) {
        l.light.position.z -= 235;
      }
      if (this.escapeMode) {
        const strobe = 0.35 + 0.65 * Math.abs(Math.sin(this.elapsed * 9.5 + l.phase));
        l.light.color.copy(this.alertColor);
        l.light.intensity = 20 + strobe * 42;
      } else {
        l.light.color.copy(this.baseLightColor);
        l.light.intensity = 24 + 6 * Math.sin(this.elapsed * 2.4 + l.phase);
      }
    }

    // Fog crimson pulse during escape sequence
    if (this.scene.fog) {
      if (this.escapeMode) {
        const pulse = 0.4 + 0.35 * Math.sin(this.elapsed * 8.5);
        this.tempColor.copy(this.baseFogColor).lerp(new THREE.Color(0x3b040a), pulse);
        this.scene.fog.color.copy(this.tempColor);
      } else {
        this.scene.fog.color.copy(this.baseFogColor);
      }
    }

    // Subtle biome emissive breathing on corridor walls
    for (let i = 0; i < this.wallMaterials.length; i++) {
      const baseInt = this.biome.key === 'solar' || this.biome.key === 'forge' ? 1.2 : 0.85;
      this.wallMaterials[i].emissiveIntensity = this.escapeMode
        ? 1.0 + 0.7 * Math.abs(Math.sin(this.elapsed * 10))
        : baseInt + 0.18 * Math.sin(this.elapsed * 2.6);
    }

    // Scroll deep starfield
    if (this.starPoints) {
      const pos = this.starPoints.geometry.attributes.position;
      const starDz = dz * 1.15;
      for (let i = 0; i < pos.count; i++) {
        let z = pos.getZ(i) + starDz;
        if (z > 30) z -= 270;
        pos.setZ(i, z);
      }
      pos.needsUpdate = true;
    }

    // Scroll volumetric dust / ember sparks
    if (this.dustPoints) {
      const pos = this.dustPoints.geometry.attributes.position;
      const dustDz = dz * 1.55;
      for (let i = 0; i < pos.count; i++) {
        let z = pos.getZ(i) + dustDz;
        let y = pos.getY(i) + Math.sin(this.elapsed * 2.0 + i) * dt * 0.45;
        if (z > 26) z -= 230;
        pos.setY(i, y);
        pos.setZ(i, z);
      }
      pos.needsUpdate = true;
    }

    // Escape Mode: spawn & advance collapsing boulders and closing blast gates
    const activeObstacles = [];
    if (this.escapeMode) {
      this.escapeSpawnTimer -= dt;
      if (this.escapeSpawnTimer <= 0) {
        this.escapeWaveIndex++;
        if (this.escapeWaveIndex % 3 === 0) {
          this._spawnEscapeGate();
          this.escapeSpawnTimer = 1.55;
        } else {
          this._spawnEscapeBoulder();
          if (Math.random() > 0.45) this._spawnEscapeBoulder();
          this.escapeSpawnTimer = 0.68;
        }
      }
    }

    for (let i = this.obstacles.length - 1; i >= 0; i--) {
      const ob = this.obstacles[i];
      ob.z += dz * (ob.isGate ? 1.08 : 1.32);

      if (ob.isGate) {
        // Dramatically close doors as gate approaches player, stopping cleanly at guaranteed safe gap
        const distT = THREE.MathUtils.clamp((ob.z + 210) / 170, 0, 1);
        const extraOpen = (1 - distT) * 3.0;
        if (ob.horizontal) {
          ob.doorA.position.x = ob.gapX - ob.gapW * 0.5 - extraOpen;
          ob.doorB.position.x = ob.gapX + ob.gapW * 0.5 + extraOpen;
        } else {
          ob.doorA.position.y = ob.gapY - ob.gapH * 0.5 - extraOpen * 0.85;
          ob.doorB.position.y = ob.gapY + ob.gapH * 0.5 + extraOpen * 0.85;
        }
        ob.group.position.z = ob.z;
      } else {
        ob.x += ob.vx * dt;
        ob.y += ob.vy * dt;
        ob.group.position.set(ob.x, ob.y, ob.z);
        ob.group.rotation.x += ob.spinX * dt;
        ob.group.rotation.y += ob.spinY * dt;
      }

      if (ob.z > 28) {
        this.obstacleRoot.remove(ob.group);
        this.obstacles.splice(i, 1);
        continue;
      }

      activeObstacles.push({
        x: ob.x,
        y: ob.y,
        z: ob.z,
        rx: ob.rx,
        ry: ob.ry,
        rz: ob.rz,
        isGate: ob.isGate,
        gapX: ob.gapX,
        gapY: ob.gapY,
        gapW: ob.gapW,
        gapH: ob.gapH
      });
    }

    return activeObstacles;
  }

  dispose() {
    this._clearBiome();
    this.scene.remove(this.root);
  }
}

const WHITE = new THREE.Color(0xffffff);
