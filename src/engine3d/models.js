import * as THREE from 'three';
import { BIOMES } from '../shared/config.js';

// ---------------------------------------------------------------------------
// Internal helpers: biome resolution, procedural sculpted geometry, hit flash
// ---------------------------------------------------------------------------
function resolveBiome(biome) {
  if (!biome) return BIOMES[0];
  if (typeof biome === 'string') {
    return BIOMES.find((b) => b.key === biome) || BIOMES[0];
  }
  return biome;
}

function getBiomeTexSet(biome, pbrTextures) {
  if (!pbrTextures) return null;
  const b = resolveBiome(biome);
  return pbrTextures[b.key] || pbrTextures.fortress || pbrTextures.hullMetal || null;
}

function makePBRMat(texSet, opts = {}) {
  const params = {
    color: opts.color !== undefined ? opts.color : 0xffffff,
    metalness: opts.metalness !== undefined ? opts.metalness : 0.72,
    roughness: opts.roughness !== undefined ? opts.roughness : 0.35,
    bumpScale: opts.bumpScale !== undefined ? opts.bumpScale : 0.06,
    emissive: opts.emissive !== undefined ? opts.emissive : 0x000000,
    emissiveIntensity: opts.emissiveIntensity !== undefined ? opts.emissiveIntensity : 0.0,
    flatShading: !!opts.flatShading,
    transparent: !!opts.transparent,
    opacity: opts.opacity !== undefined ? opts.opacity : 1.0,
    side: opts.side !== undefined ? opts.side : THREE.FrontSide
  };
  if (texSet) {
    if (texSet.map && opts.useMap !== false) params.map = texSet.map;
    if (texSet.bumpMap && opts.useBump !== false) params.bumpMap = texSet.bumpMap;
    if (texSet.roughnessMap && opts.useRoughness !== false) params.roughnessMap = texSet.roughnessMap;
    if (texSet.emissiveMap && opts.useEmissiveMap) params.emissiveMap = texSet.emissiveMap;
  }
  return new THREE.MeshStandardMaterial(params);
}

function makeGlowMat(color, intensity = 2.0, opacity = 1.0, additive = false) {
  return new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: intensity,
    roughness: 0.15,
    metalness: 0.1,
    transparent: opacity < 1.0 || additive,
    opacity,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    depthWrite: !additive && opacity >= 0.99
  });
}

function createExtrudedShape(points, depth, bevel = 0.05, bevelSegments = 2) {
  const shape = new THREE.Shape();
  shape.moveTo(points[0][0], points[0][1]);
  for (let i = 1; i < points.length; i++) {
    shape.lineTo(points[i][0], points[i][1]);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments
  });
  geo.translate(0, 0, -depth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

function createDisplacedRockGeometry(radius = 1.6, detail = 2, seed = 17, amp = 0.28) {
  const geo = new THREE.IcosahedronGeometry(radius, detail);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n1 = Math.sin(v.x * 2.1 + seed) * Math.cos(v.y * 2.3 - seed * 0.7) * Math.sin(v.z * 1.9 + seed * 1.3);
    const n2 = Math.sin(v.x * 4.7 - seed * 1.1) * Math.sin(v.y * 4.3 + seed * 0.4) * Math.cos(v.z * 5.1);
    const scale = 1.0 + n1 * amp + n2 * (amp * 0.42);
    v.multiplyScalar(scale);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

function registerHitMeshes(root, targetArray) {
  root.traverse((obj) => {
    if (obj.isMesh && obj.material && !obj.userData.ignoreHitFlash) {
      targetArray.push(obj);
    }
  });
}

function applyHitFlash(meshes, hitFlash) {
  const flash = Math.max(0, Math.min(1, hitFlash || 0));
  for (let i = 0; i < meshes.length; i++) {
    const mat = meshes[i].material;
    if (!mat || !mat.emissive) continue;
    if (mat.userData._origEmissiveHex === undefined) {
      mat.userData._origEmissiveHex = mat.emissive.getHex();
      mat.userData._origEmissiveInt = mat.emissiveIntensity !== undefined ? mat.emissiveIntensity : 0;
    }
    if (flash > 0.005) {
      mat.emissive.setHex(mat.userData._origEmissiveHex).lerp(WHITE_COLOR, flash);
      mat.emissiveIntensity = mat.userData._origEmissiveInt + flash * 2.1;
    } else if (mat.userData._wasFlashing) {
      mat.emissive.setHex(mat.userData._origEmissiveHex);
      mat.emissiveIntensity = mat.userData._origEmissiveInt;
    }
    mat.userData._wasFlashing = flash > 0.005;
  }
}

const WHITE_COLOR = new THREE.Color(0xffffff);

// ---------------------------------------------------------------------------
// 1. PLAYER STARFIGHTER (Vic Viper / Lord British) — 40+ sculpted PBR sub-meshes
// ---------------------------------------------------------------------------
export function buildPlayerShip(shipType = 'vic_viper', pbrTextures = null) {
  const isLordBritish = shipType === 'lord_british';
  const group = new THREE.Group();
  const body = new THREE.Group(); // inner body receives banking & barrel roll
  group.add(body);

  const hullTex = pbrTextures ? pbrTextures.hullMetal : null;
  const hexTex = pbrTextures ? pbrTextures.hexShield : null;

  const primaryHex = isLordBritish ? 0xe8edf5 : 0xf1f5f9;
  const accentHex = isLordBritish ? 0xe11d48 : 0x2563eb;
  const trimHex = isLordBritish ? 0xf59e0b : 0x38bdf8;
  const engineHex = isLordBritish ? 0xff7a1a : 0x38bdf8;
  const engineCoreHex = isLordBritish ? 0xfef08a : 0xe0f2fe;

  const hullMat = makePBRMat(hullTex, {
    color: primaryHex,
    metalness: 0.78,
    roughness: 0.28,
    bumpScale: 0.045,
    emissive: trimHex,
    emissiveIntensity: 0.14,
    useEmissiveMap: true
  });
  const accentMat = makePBRMat(hullTex, {
    color: accentHex,
    metalness: 0.68,
    roughness: 0.3,
    bumpScale: 0.04
  });
  const darkMetalMat = makePBRMat(hullTex, {
    color: 0x222938,
    metalness: 0.88,
    roughness: 0.34,
    bumpScale: 0.05
  });
  const gunmetalMat = makePBRMat(hullTex, {
    color: 0x475569,
    metalness: 0.85,
    roughness: 0.26,
    bumpScale: 0.035
  });
  const ventInteriorMat = new THREE.MeshStandardMaterial({
    color: 0x05080f,
    metalness: 0.4,
    roughness: 0.9
  });
  const glowTrimMat = makeGlowMat(trimHex, 2.2);
  const holoConsoleMat = makeGlowMat(0x22c55e, 2.4, 0.92);
  const muzzleGlowMat = makeGlowMat(isLordBritish ? 0xfbbf24 : 0x7dd3fc, 1.5);

  const hitMeshes = [];

  // --- Sculpted Fuselage Core (facing -Z) ---
  // 1. Aft main reactor hull block
  const aftHull = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.42, 1.8), hullMat);
  aftHull.position.set(0, 0.0, 0.75);
  body.add(aftHull);

  // 2. Sculpted mid-fuselage beveled spine deck
  const midCarapaceGeo = createExtrudedShape(
    [
      [-0.62, 0.95],
      [0.62, 0.95],
      [0.48, -0.55],
      [0.24, -1.65],
      [-0.24, -1.65],
      [-0.48, -0.55]
    ],
    0.26,
    0.05
  );
  midCarapaceGeo.rotateX(Math.PI / 2);
  const midCarapace = new THREE.Mesh(midCarapaceGeo, hullMat);
  midCarapace.position.set(0, 0.05, -0.15);
  body.add(midCarapace);

  // 3. Ventral aerodynamic armored keel
  const ventralKeel = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.16, 2.4), darkMetalMat);
  ventralKeel.position.set(0, -0.22, 0.15);
  body.add(ventralKeel);

  // 4. Ventral belly reactor intake scoop + glowing slit
  const bellyScoop = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.14, 0.72), gunmetalMat);
  bellyScoop.position.set(0, -0.3, -0.35);
  body.add(bellyScoop);
  const bellyGlow = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.08), glowTrimMat);
  bellyGlow.position.set(0, -0.3, -0.71);
  body.add(bellyGlow);

  // 5. Center tapered sensor nose cone
  const centerNose = new THREE.Mesh(new THREE.ConeGeometry(0.24, 1.25, 6), accentMat);
  centerNose.rotation.x = -Math.PI / 2;
  centerNose.scale.set(1.15, 1.0, 0.58);
  centerNose.position.set(0, 0.0, -2.05);
  body.add(centerNose);

  // 6. Recessed forward optical sensor dish on nose
  const noseSensor = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 0.12, 8), glowTrimMat);
  noseSensor.rotation.x = Math.PI / 2;
  noseSensor.position.set(0, -0.02, -1.62);
  body.add(noseSensor);

  // --- Twin Forward Prongs (Vic Viper) OR Twin Heavy Booms (Lord British) ---
  for (const side of [-1, 1]) {
    if (!isLordBritish) {
      // Iconic Vic Viper elongated twin nose prongs
      const prongGeo = createExtrudedShape(
        [
          [0.0, 0.0],
          [0.24, 0.0],
          [0.16, -2.15],
          [0.03, -2.52],
          [-0.04, -2.1]
        ],
        0.16,
        0.03
      );
      prongGeo.rotateX(Math.PI / 2);
      const prong = new THREE.Mesh(prongGeo, hullMat);
      prong.position.set(side * 0.34, -0.01, -0.45);
      if (side < 0) prong.scale.x = -1;
      body.add(prong);

      // Colored squadron stripe along outer prong edge
      const prongStripe = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.14, 1.85), accentMat);
      prongStripe.position.set(side * 0.52, 0.01, -1.45);
      body.add(prongStripe);

      // Glowing inner rail energy conduit between prongs
      const prongRail = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.055, 1.75), glowTrimMat);
      prongRail.position.set(side * 0.32, 0.02, -1.55);
      body.add(prongRail);

      // Forward tip emitter nib
      const prongTip = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.045, 0.25, 6), darkMetalMat);
      prongTip.rotation.x = Math.PI / 2;
      prongTip.position.set(side * 0.42, 0.0, -2.92);
      body.add(prongTip);
    } else {
      // Iconic Lord British heavy twin-boom assault hull
      const boomGeo = createExtrudedShape(
        [
          [0.0, 0.6],
          [0.36, 0.4],
          [0.32, -1.85],
          [0.12, -2.35],
          [-0.05, -1.95],
          [-0.05, 0.6]
        ],
        0.24,
        0.04
      );
      boomGeo.rotateX(Math.PI / 2);
      const boom = new THREE.Mesh(boomGeo, accentMat);
      boom.position.set(side * 0.54, 0.0, -0.15);
      if (side < 0) boom.scale.x = -1;
      body.add(boom);

      // Armored pearl dorsal cowling on each boom
      const boomPlate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.12, 1.7), hullMat);
      boomPlate.position.set(side * 0.72, 0.12, -0.82);
      body.add(boomPlate);

      // Golden heat conduit along boom
      const boomGlow = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 1.45), glowTrimMat);
      boomGlow.position.set(side * 0.56, 0.04, -1.05);
      body.add(boomGlow);

      // Heavy forward boom cannon barrel
      const boomCannon = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.065, 0.55, 8), darkMetalMat);
      boomCannon.rotation.x = Math.PI / 2;
      boomCannon.position.set(side * 0.7, -0.02, -2.55);
      body.add(boomCannon);
    }
  }

  // --- Dorsal Spine & Stepped Radiator Cooling Fins ---
  const dorsalSpine = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.18, 1.65), accentMat);
  dorsalSpine.position.set(0, 0.28, 0.78);
  body.add(dorsalSpine);

  for (let i = 0; i < 5; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.42 - i * 0.04, 0.09, 0.07), gunmetalMat);
    fin.position.set(0, 0.36 - i * 0.015, 0.25 + i * 0.24);
    fin.rotation.x = -0.35;
    body.add(fin);
  }

  // --- Translucent Tinted Glass Cockpit Canopy + Visible Interior ---
  const cockpitRecess = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 1.05), ventInteriorMat);
  cockpitRecess.position.set(0, 0.18, -0.58);
  body.add(cockpitRecess);

  // Pilot seat backrest & headrest
  const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.09), darkMetalMat);
  seatBack.position.set(0, 0.26, -0.34);
  seatBack.rotation.x = -0.25;
  body.add(seatBack);

  // Pilot helmet silhouette
  const pilotHelmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.085, 10, 8),
    new THREE.MeshStandardMaterial({ color: isLordBritish ? 0xfbbf24 : 0xe2e8f0, metalness: 0.6, roughness: 0.25 })
  );
  pilotHelmet.position.set(0, 0.31, -0.44);
  body.add(pilotHelmet);

  // Glowing green holographic interior HUD console + twin side gauges
  const holoConsole = new THREE.Mesh(new THREE.PlaneGeometry(0.26, 0.12), holoConsoleMat);
  holoConsole.position.set(0, 0.25, -0.84);
  holoConsole.rotation.x = -0.45;
  body.add(holoConsole);

  for (const side of [-1, 1]) {
    const sidePanel = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.36), holoConsoleMat);
    sidePanel.position.set(side * 0.18, 0.22, -0.64);
    body.add(sidePanel);
  }

  // Translucent physical glass canopy bubble
  const canopyGlassMat = new THREE.MeshPhysicalMaterial({
    color: isLordBritish ? 0xf59e0b : 0x38bdf8,
    emissive: isLordBritish ? 0x451a03 : 0x0c4a6e,
    emissiveIntensity: 0.35,
    metalness: 0.15,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.05,
    transparent: true,
    opacity: 0.44,
    depthWrite: false
  });
  const canopyGeo = new THREE.SphereGeometry(0.32, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
  canopyGeo.scale(0.92, 0.88, 2.25);
  const canopyGlass = new THREE.Mesh(canopyGeo, canopyGlassMat);
  canopyGlass.position.set(0, 0.16, -0.58);
  canopyGlass.userData.ignoreHitFlash = true;
  body.add(canopyGlass);

  // Canopy armored structural ribs
  const canopyArch = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.025, 6, 14, Math.PI), darkMetalMat);
  canopyArch.position.set(0, 0.18, -0.52);
  body.add(canopyArch);
  const canopyFrame = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, 1.32), darkMetalMat);
  canopyFrame.position.set(0, 0.17, -0.58);
  body.add(canopyFrame);

  // --- Side Air Intakes with Recessed Dark Vents & Compressor Glow ---
  for (const side of [-1, 1]) {
    const intakeHousing = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.28, 1.32), gunmetalMat);
    intakeHousing.position.set(side * 0.72, -0.02, 0.28);
    body.add(intakeHousing);

    const intakeRecess = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.12), ventInteriorMat);
    intakeRecess.position.set(side * 0.72, -0.02, -0.37);
    body.add(intakeRecess);

    const intakeVane = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.08), glowTrimMat);
    intakeVane.position.set(side * 0.72, -0.02, -0.33);
    body.add(intakeVane);
  }

  // --- Swept Delta Main Wings + Winglets + Articulated Aileron Flaps ---
  const ailerons = [];
  const muzzlePoints = [];
  const muzzleMeshes = [];
  const navStrobes = [];

  for (const side of [-1, 1]) {
    // Swept beveled delta wing
    const wingPts = isLordBritish
      ? [
          [0.0, 0.82],
          [0.55, 0.75],
          [2.15, 0.35],
          [2.05, -0.25],
          [0.95, -0.58],
          [0.0, -0.45]
        ]
      : [
          [0.0, 0.88],
          [0.52, 0.85],
          [2.12, 1.15],
          [2.02, 0.52],
          [0.95, -0.35],
          [0.0, -0.62]
        ];
    const wingGeo = createExtrudedShape(wingPts, 0.075, 0.022);
    wingGeo.rotateX(Math.PI / 2);
    const wing = new THREE.Mesh(wingGeo, hullMat);
    wing.position.set(side * 0.56, -0.04, 0.22);
    if (side < 0) wing.scale.x = -1;
    body.add(wing);

    // Colored wing accent panel
    const wingStripe = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.095, 0.24), accentMat);
    wingStripe.position.set(side * 1.48, -0.03, isLordBritish ? 0.25 : 0.62);
    wingStripe.rotation.y = side * (isLordBritish ? -0.18 : 0.28);
    body.add(wingStripe);

    // Upturned canted wingtip winglets
    const wingletGeo = createExtrudedShape(
      [
        [0, 0],
        [0.42, 0.05],
        [0.56, 0.42],
        [0.24, 0.46]
      ],
      0.04,
      0.015
    );
    wingletGeo.rotateY(Math.PI / 2);
    const winglet = new THREE.Mesh(wingletGeo, accentMat);
    winglet.position.set(side * 2.58, -0.02, isLordBritish ? 0.38 : 0.92);
    winglet.rotation.z = -side * 0.28;
    body.add(winglet);

    // Wingtip Navigation Strobe (Port = Red, Starboard = Cyan)
    const strobeHex = side < 0 ? 0xff2244 : 0x22f3ee;
    const strobeMat = makeGlowMat(strobeHex, 2.8);
    const strobe = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 6), strobeMat);
    strobe.position.set(side * 2.66, 0.28, isLordBritish ? 0.45 : 1.05);
    strobe.userData.ignoreHitFlash = true;
    strobe.userData.strobePhase = side < 0 ? 0 : Math.PI;
    body.add(strobe);
    navStrobes.push(strobe);

    // Articulated Aileron Flap mounted on trailing edge hinge pivot
    const aileronPivot = new THREE.Group();
    aileronPivot.position.set(side * 1.56, -0.04, isLordBritish ? 0.78 : 1.18);
    const aileronMesh = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.045, 0.24), gunmetalMat);
    aileronMesh.position.set(0, 0, 0.12);
    aileronPivot.add(aileronMesh);
    const aileronTrim = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.055, 0.05), glowTrimMat);
    aileronTrim.position.set(0, 0, 0.23);
    aileronPivot.add(aileronTrim);
    body.add(aileronPivot);
    ailerons.push(aileronPivot);

    // Twin Beveled Vertical Tail Stabilizers
    const stabGeo = createExtrudedShape(
      [
        [0.0, 0.0],
        [0.82, 0.0],
        [1.08, 0.68],
        [0.62, 0.72]
      ],
      0.045,
      0.015
    );
    stabGeo.rotateY(Math.PI / 2);
    const stab = new THREE.Mesh(stabGeo, hullMat);
    stab.position.set(side * 0.48, 0.14, 0.78);
    stab.rotation.z = -side * 0.34;
    body.add(stab);

    const stabTip = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.16, 0.48), accentMat);
    stabTip.position.set(side * 0.68, 0.68, 1.48);
    stabTip.rotation.z = -side * 0.34;
    body.add(stabTip);

    // Under-wing Weapon Pods with Pylon, Cooling Jacket & Glowing Muzzle Tip
    const podX = side * 1.28;
    const podY = -0.22;
    const podZ = 0.08;

    const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.16, 0.48), darkMetalMat);
    pylon.position.set(podX, -0.13, podZ + 0.06);
    body.add(pylon);

    const podBody = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.92, 10), gunmetalMat);
    podBody.rotation.x = Math.PI / 2;
    podBody.position.set(podX, podY, podZ);
    body.add(podBody);

    const podBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.068, 0.56, 8), darkMetalMat);
    podBarrel.rotation.x = Math.PI / 2;
    podBarrel.position.set(podX, podY, podZ - 0.64);
    body.add(podBarrel);

    const podMuzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.12, 8), muzzleGlowMat);
    podMuzzle.rotation.x = Math.PI / 2;
    podMuzzle.position.set(podX, podY, podZ - 0.94);
    podMuzzle.userData.ignoreHitFlash = true;
    body.add(podMuzzle);
    muzzleMeshes.push(podMuzzle);

    muzzlePoints.push(new THREE.Vector3(podX, podY, podZ - 1.08));
  }
  // Center nose muzzle point for single/laser beams
  muzzlePoints.push(new THREE.Vector3(0, -0.02, -2.85));

  // --- Dual Vectored Turbine Exhaust Nozzles + Mach-Diamond Plasma Cones ---
  const thrusters = [];
  const plasmaOuterMat = new THREE.MeshBasicMaterial({
    color: engineHex,
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const plasmaInnerMat = new THREE.MeshBasicMaterial({
    color: engineCoreHex,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  for (const side of [-1, 1]) {
    const tx = side * 0.34;
    const ty = -0.01;
    const tz = 1.68;

    const nozzleGroup = new THREE.Group();
    nozzleGroup.position.set(tx, ty, tz);

    // Outer armored turbine shroud
    const shroud = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.34, 12), gunmetalMat);
    shroud.rotation.x = Math.PI / 2;
    nozzleGroup.add(shroud);

    // Petaled vectored exhaust bell
    const bell = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.24, 10), darkMetalMat);
    bell.rotation.x = Math.PI / 2;
    bell.position.z = 0.22;
    nozzleGroup.add(bell);

    // Glowing afterburner ring inside nozzle
    const burnerRing = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.025, 6, 12), makeGlowMat(engineHex, 3.0));
    burnerRing.position.z = 0.26;
    burnerRing.userData.ignoreHitFlash = true;
    nozzleGroup.add(burnerRing);

    // Outer plasma exhaust cone
    const outerConeGeo = new THREE.ConeGeometry(0.17, 1.35, 10, 1, true);
    outerConeGeo.rotateX(Math.PI / 2);
    outerConeGeo.translate(0, 0, 0.68);
    const outerCone = new THREE.Mesh(outerConeGeo, plasmaOuterMat);
    outerCone.position.z = 0.28;
    outerCone.userData.ignoreHitFlash = true;
    nozzleGroup.add(outerCone);

    // Inner Mach-diamond white-hot core cone
    const innerConeGeo = new THREE.ConeGeometry(0.095, 0.85, 8);
    innerConeGeo.rotateX(Math.PI / 2);
    innerConeGeo.translate(0, 0, 0.42);
    const innerCone = new THREE.Mesh(innerConeGeo, plasmaInnerMat);
    innerCone.position.z = 0.28;
    innerCone.userData.ignoreHitFlash = true;
    nozzleGroup.add(innerCone);

    // Mach-diamond shock rings along exhaust plume
    const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), plasmaInnerMat);
    diamond.scale.set(0.85, 0.85, 2.2);
    diamond.position.z = 0.72;
    diamond.userData.ignoreHitFlash = true;
    nozzleGroup.add(diamond);

    body.add(nozzleGroup);
    thrusters.push({ nozzle: nozzleGroup, outer: outerCone, inner: innerCone, diamond });
  }

  // Dynamic rear engine PointLight
  const engineLight = new THREE.PointLight(engineHex, 3.2, 12, 1.8);
  engineLight.position.set(0, 0.0, 2.4);
  body.add(engineLight);

  // Register all armor/metallic sub-meshes for hitFlash before adding shield
  registerHitMeshes(body, hitMeshes);

  // --- 3D Icosahedral / Hexagonal Translucent Force Field Energy Shield Sphere ---
  const shieldMesh = new THREE.Group();
  const shieldBubbleMat = new THREE.MeshPhysicalMaterial({
    color: isLordBritish ? 0xfbbf24 : 0x38bdf8,
    emissive: isLordBritish ? 0xd97706 : 0x0284c7,
    emissiveIntensity: 0.75,
    map: hexTex || null,
    transparent: true,
    opacity: 0.24,
    roughness: 0.1,
    metalness: 0.1,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide
  });
  const shieldBubble = new THREE.Mesh(new THREE.IcosahedronGeometry(2.75, 2), shieldBubbleMat);
  shieldBubble.scale.set(1.06, 0.62, 1.24);
  shieldBubble.userData.ignoreHitFlash = true;
  shieldMesh.add(shieldBubble);

  const shieldWireMat = new THREE.MeshBasicMaterial({
    color: isLordBritish ? 0xfde68a : 0x7dd3fc,
    wireframe: true,
    transparent: true,
    opacity: 0.34,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const shieldWire = new THREE.Mesh(new THREE.IcosahedronGeometry(2.82, 1), shieldWireMat);
  shieldWire.scale.set(1.06, 0.62, 1.24);
  shieldWire.userData.ignoreHitFlash = true;
  shieldMesh.add(shieldWire);
  group.add(shieldMesh);

  let elapsed = 0;

  function update(dt = 0.016, bankX = 0, bankY = 0, firing = false, shieldRatio = 1, barrelAngle = 0, hitFlash = 0) {
    elapsed += dt;

    // Smooth visual banking + 360-degree barrel roll along Z
    const targetRoll = -bankX * 0.58 + (barrelAngle || 0);
    const targetPitch = bankY * 0.32;
    body.rotation.z = targetRoll;
    body.rotation.x = THREE.MathUtils.lerp(body.rotation.x, targetPitch, Math.min(1, dt * 12));
    body.rotation.y = THREE.MathUtils.lerp(body.rotation.y, -bankX * 0.14, Math.min(1, dt * 10));

    // Articulated aileron flaps respond differentially to roll & pitch
    if (ailerons.length >= 2) {
      ailerons[0].rotation.x = THREE.MathUtils.clamp(bankY * 0.45 + bankX * 0.55, -0.75, 0.75);
      ailerons[1].rotation.x = THREE.MathUtils.clamp(bankY * 0.45 - bankX * 0.55, -0.75, 0.75);
    }

    // Animate vectored nozzles & Mach-diamond plasma cones
    const thrustBoost = 1.0 + (Math.abs(bankX) + Math.abs(bankY)) * 0.25 + (firing ? 0.18 : 0);
    for (let i = 0; i < thrusters.length; i++) {
      const th = thrusters[i];
      const flicker = 0.88 + 0.24 * Math.sin(elapsed * 48 + i * 2.1);
      th.outer.scale.set(1, 1, thrustBoost * flicker);
      th.inner.scale.set(1, 1, thrustBoost * (0.9 + 0.2 * Math.cos(elapsed * 62 + i)));
      th.diamond.position.z = 0.62 + 0.18 * Math.sin(elapsed * 55 + i);
      th.nozzle.rotation.y = -bankX * 0.18;
      th.nozzle.rotation.x = bankY * 0.16;
    }
    engineLight.intensity = 2.6 + thrustBoost * 1.1 + 0.45 * Math.sin(elapsed * 42);

    // Weapon muzzle glow when firing
    muzzleGlowMat.emissiveIntensity = firing ? 3.8 + Math.sin(elapsed * 60) * 1.1 : 1.0;

    // Wingtip navigation strobes
    for (const s of navStrobes) {
      const pulse = Math.sin(elapsed * 6.5 + s.userData.strobePhase);
      s.material.emissiveIntensity = pulse > 0.72 ? 4.5 : 0.6;
    }

    // 3D Force Field Energy Shield sphere
    const sr = Math.max(0, Math.min(1, shieldRatio || 0));
    shieldMesh.visible = sr > 0.001;
    if (shieldMesh.visible) {
      shieldWire.rotation.y += dt * 0.55;
      shieldWire.rotation.x += dt * 0.24;
      if (hexTex) {
        hexTex.offset.y = (elapsed * 0.18) % 1;
      }
      const shimmer = 0.82 + 0.18 * Math.sin(elapsed * (sr < 0.35 ? 16 : 4.5));
      shieldBubbleMat.opacity = (0.1 + sr * 0.22) * shimmer + (hitFlash || 0) * 0.35;
      shieldWireMat.opacity = (0.14 + sr * 0.32) * shimmer + (hitFlash || 0) * 0.4;
      const warnTint = sr < 0.35 ? 0xff4455 : isLordBritish ? 0xfbbf24 : 0x38bdf8;
      shieldBubbleMat.color.setHex(warnTint);
      shieldWireMat.color.setHex(sr < 0.35 ? 0xff8899 : isLordBritish ? 0xfde68a : 0x7dd3fc);
    }

    applyHitFlash(hitMeshes, hitFlash);
  }

  return {
    group,
    ailerons,
    thrusters,
    shieldMesh,
    muzzlePoints,
    engineLight,
    update
  };
}

// ---------------------------------------------------------------------------
// 2. OPTION / MULTIPLE POD: Faceted octahedron core + tilted twin gyro rings
// ---------------------------------------------------------------------------
export function buildOptionPod(colorHex = 0xff7722) {
  const group = new THREE.Group();

  // Inner faceted glowing octahedron crystal core
  const coreMat = makeGlowMat(colorHex, 2.8);
  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.36, 0), coreMat);
  group.add(core);

  // Translucent energy halo shell
  const haloMat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  const halo = new THREE.Mesh(new THREE.IcosahedronGeometry(0.56, 1), haloMat);
  group.add(halo);

  // Metallic gyroscopic rings
  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xdbeafe,
    metalness: 0.88,
    roughness: 0.2,
    emissive: colorHex,
    emissiveIntensity: 0.45
  });

  const ringA = new THREE.Group();
  const torusA = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.04, 8, 24), ringMat);
  ringA.add(torusA);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const node = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.09), coreMat);
    node.position.set(Math.cos(a) * 0.62, Math.sin(a) * 0.62, 0);
    ringA.add(node);
  }
  ringA.rotation.x = 0.65;
  group.add(ringA);

  const ringB = new THREE.Group();
  const torusB = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.032, 8, 24), ringMat);
  ringB.add(torusB);
  ringB.rotation.y = 0.85;
  ringB.rotation.x = -0.5;
  group.add(ringB);

  let t = 0;
  function update(dt = 0.016) {
    t += dt;
    core.rotation.y += dt * 2.8;
    core.rotation.x += dt * 1.4;
    ringA.rotation.z += dt * 3.1;
    ringA.rotation.x = 0.65 + Math.sin(t * 2.2) * 0.35;
    ringB.rotation.z -= dt * 2.4;
    ringB.rotation.y += dt * 1.9;
    const s = 0.94 + 0.1 * Math.sin(t * 6.0);
    halo.scale.setScalar(s);
    coreMat.emissiveIntensity = 2.4 + 0.7 * Math.sin(t * 7.5);
  }

  return { group, update };
}

// ---------------------------------------------------------------------------
// 3. FIRST-PERSON 3D ARMORED COCKPIT RIG (attached to camera)
// ---------------------------------------------------------------------------
export function buildCockpitRig(shipType = 'vic_viper', pbrTextures = null) {
  const isLordBritish = shipType === 'lord_british';
  const group = new THREE.Group();
  const rigRoot = new THREE.Group();
  group.add(rigRoot);

  const hullTex = pbrTextures ? pbrTextures.hullMetal : null;
  const accentHex = isLordBritish ? 0xf59e0b : 0x38bdf8;
  const trimHex = isLordBritish ? 0xef4444 : 0x0ea5e9;

  const frameMat = makePBRMat(hullTex, {
    color: 0x1e2533,
    metalness: 0.86,
    roughness: 0.34,
    bumpScale: 0.04
  });
  const bevelMat = makePBRMat(hullTex, {
    color: 0x475569,
    metalness: 0.82,
    roughness: 0.28,
    bumpScale: 0.03
  });
  const dashMat = new THREE.MeshStandardMaterial({
    color: 0x0d121c,
    metalness: 0.65,
    roughness: 0.55
  });
  const stripMat = makeGlowMat(accentHex, 1.9);
  const greenStripMat = makeGlowMat(0x22c55e, 1.8);
  const shieldBarMat = makeGlowMat(0x38bdf8, 2.2);

  // --- Angled Left & Right Armored A-Pillar Canopy Struts ---
  for (const side of [-1, 1]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.38, 0.14), frameMat);
    strut.position.set(side * 1.18, 0.04, -1.22);
    strut.rotation.z = side * 0.28;
    strut.rotation.y = -side * 0.34;
    rigRoot.add(strut);

    // Inner beveled trim rail along strut
    const trim = new THREE.Mesh(new THREE.BoxGeometry(0.035, 1.32, 0.05), bevelMat);
    trim.position.set(side * 1.12, 0.04, -1.19);
    trim.rotation.z = side * 0.28;
    trim.rotation.y = -side * 0.34;
    rigRoot.add(trim);

    // Subtle cockpit status strip on inner strut
    const strutLed = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.24, 0.02), stripMat);
    strutLed.position.set(side * 1.09, -0.18, -1.16);
    strutLed.rotation.z = side * 0.28;
    rigRoot.add(strutLed);

    // Side lower sill framing bottom edges
    const sill = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.55), frameMat);
    sill.position.set(side * 0.92, -0.62, -1.06);
    sill.rotation.z = -side * 0.12;
    rigRoot.add(sill);
  }

  // --- Upper Overhead Canopy Arch & HUD Projector Brow ---
  const topBar = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.12, 0.18), frameMat);
  topBar.position.set(0, 0.72, -1.32);
  rigRoot.add(topBar);

  const topBrow = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.09, 0.22), bevelMat);
  topBrow.position.set(0, 0.66, -1.26);
  rigRoot.add(topBrow);

  const hudLens = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.025, 0.05), stripMat);
  hudLens.position.set(0, 0.61, -1.22);
  rigRoot.add(hudLens);

  // --- Lower Glare-Shield & Recessed Dashboard Console ---
  const glareShield = new THREE.Mesh(new THREE.BoxGeometry(1.62, 0.12, 0.42), frameMat);
  glareShield.position.set(0, -0.52, -1.12);
  glareShield.rotation.x = 0.2;
  rigRoot.add(glareShield);

  const dashDeck = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.26, 0.28), dashMat);
  dashDeck.position.set(0, -0.64, -1.06);
  dashDeck.rotation.x = -0.35;
  rigRoot.add(dashDeck);

  // Glowing Dashboard Instrument Strips (Center Shield Bar + Left/Right Telemetry)
  const shieldBarBack = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.035, 0.02), dashMat);
  shieldBarBack.position.set(0, -0.55, -0.96);
  rigRoot.add(shieldBarBack);

  const shieldBarMesh = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.026, 0.025), shieldBarMat);
  shieldBarMesh.position.set(0, -0.55, -0.95);
  rigRoot.add(shieldBarMesh);

  for (let i = 0; i < 6; i++) {
    const lx = -0.56 + i * 0.055;
    const barL = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.03 + (i % 3) * 0.015, 0.018), greenStripMat);
    barL.position.set(lx, -0.61, -0.93);
    rigRoot.add(barL);

    const rx = 0.28 + i * 0.055;
    const barR = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.03 + ((i + 1) % 3) * 0.015, 0.018), stripMat);
    barR.position.set(rx, -0.61, -0.93);
    rigRoot.add(barR);
  }

  // Subtle translucent holographic HUD corner brackets (keeps center aim crisp)
  const holoMat = new THREE.MeshBasicMaterial({
    color: accentHex,
    transparent: true,
    opacity: 0.28,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const hBar = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.008, 0.008), holoMat);
      hBar.position.set(sx * 0.28, sy * 0.18, -1.25);
      rigRoot.add(hBar);
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.008, 0.09, 0.008), holoMat);
      vBar.position.set(sx * 0.32, sy * 0.14, -1.25);
      rigRoot.add(vBar);
    }
  }

  // --- Visible Left & Right Forward Wingtip Weapon Barrels (Recoil + Flash!) ---
  const weaponBarrels = [];
  const muzzleFlashes = [];
  const flashMat = new THREE.MeshBasicMaterial({
    color: isLordBritish ? 0xfef08a : 0x7dd3fc,
    transparent: true,
    opacity: 0.0,
    blending: THREE.AdditiveBlending,
    depthWrite: false
  });

  for (const side of [-1, 1]) {
    const gunGroup = new THREE.Group();
    gunGroup.position.set(side * 0.88, -0.44, -1.48);
    gunGroup.rotation.y = side * 0.08;

    const shroud = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.56), bevelMat);
    gunGroup.add(shroud);

    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.048, 0.62, 8), frameMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.01, -0.42);
    gunGroup.add(barrel);

    const barrelRail = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.025, 0.48), makeGlowMat(trimHex, 2.2));
    barrelRail.position.set(-side * 0.055, 0.03, -0.35);
    gunGroup.add(barrelRail);

    const flashCone = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.36, 8), flashMat.clone());
    flashCone.rotation.x = -Math.PI / 2;
    flashCone.position.set(0, 0.01, -0.84);
    gunGroup.add(flashCone);

    rigRoot.add(gunGroup);
    weaponBarrels.push(gunGroup);
    muzzleFlashes.push(flashCone);
  }

  // --- Red Warning Strobe Beacons on Top-Left & Top-Right Struts ---
  const beacons = [];
  for (const side of [-1, 1]) {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.08, 0.09), frameMat);
    housing.position.set(side * 0.94, 0.55, -1.24);
    rigRoot.add(housing);

    const lensMat = makeGlowMat(0xff1122, 0.25);
    const lens = new THREE.Mesh(new THREE.SphereGeometry(0.042, 10, 8), lensMat);
    lens.position.set(side * 0.94, 0.54, -1.19);
    rigRoot.add(lens);
    beacons.push(lens);
  }

  // Interior subtle cockpit illumination + warning alert light
  const cockpitFill = new THREE.PointLight(accentHex, 0.9, 3.5);
  cockpitFill.position.set(0, -0.2, -0.8);
  rigRoot.add(cockpitFill);

  const warnLight = new THREE.PointLight(0xff1122, 0.0, 4.0);
  warnLight.position.set(0, 0.45, -1.0);
  rigRoot.add(warnLight);

  let elapsed = 0;
  let recoilOffset = 0;

  function update(dt = 0.016, bankX = 0, bankY = 0, lockWarning = 0, firing = false, shieldRatio = 1) {
    elapsed += dt;

    // Subtle cockpit inertia sway (gentle so anti-nausea feels rock solid)
    rigRoot.position.x = THREE.MathUtils.lerp(rigRoot.position.x, -bankX * 0.035, Math.min(1, dt * 10));
    rigRoot.position.y = THREE.MathUtils.lerp(rigRoot.position.y, -bankY * 0.025, Math.min(1, dt * 10));
    rigRoot.rotation.z = THREE.MathUtils.lerp(rigRoot.rotation.z, -bankX * 0.055, Math.min(1, dt * 10));

    // Weapon barrel recoil & muzzle flash when firing
    const targetRecoil = firing ? 0.08 + 0.04 * Math.sin(elapsed * 55) : 0;
    recoilOffset = THREE.MathUtils.lerp(recoilOffset, targetRecoil, Math.min(1, dt * 24));
    for (let i = 0; i < weaponBarrels.length; i++) {
      weaponBarrels[i].position.z = -1.48 + recoilOffset;
      const mf = muzzleFlashes[i];
      if (firing) {
        const pulse = 0.45 + 0.55 * Math.abs(Math.sin(elapsed * 52 + i * 1.4));
        mf.material.opacity = pulse;
        mf.scale.set(0.85 + pulse * 0.4, 0.85 + pulse * 0.4, 0.7 + pulse * 0.8);
      } else {
        mf.material.opacity = 0;
      }
    }

    // Shield integrity bar on dashboard
    const sr = Math.max(0.02, Math.min(1, shieldRatio || 0));
    shieldBarMesh.scale.x = sr;
    shieldBarMat.color.setHex(sr < 0.35 ? 0xef4444 : accentHex);
    shieldBarMat.emissive.setHex(sr < 0.35 ? 0xef4444 : accentHex);

    // Red warning strobe beacons flash rapidly when lockWarning > 0
    const lw = Math.max(0, Math.min(1, lockWarning || 0));
    if (lw > 0.01) {
      const freq = 10 + lw * 26;
      const flash = Math.sin(elapsed * freq) > 0 ? 1.0 : 0.15;
      for (let i = 0; i < beacons.length; i++) {
        const altFlash = i === 0 ? flash : 1.15 - flash;
        beacons[i].material.emissiveIntensity = 0.6 + altFlash * (3.5 + lw * 2.5);
      }
      warnLight.intensity = flash * (1.5 + lw * 2.8);
    } else {
      for (const b of beacons) b.material.emissiveIntensity = 0.18;
      warnLight.intensity = 0;
    }
  }

  return { group, update };
}

// ---------------------------------------------------------------------------
// 4. ENEMY MODELS (7 sculpted multi-part PBR archetypes)
// ---------------------------------------------------------------------------
export function buildEnemyModel(type = 'interceptor', biome = null, pbrTextures = null) {
  const b = resolveBiome(biome);
  const bTex = getBiomeTexSet(b, pbrTextures);
  const hullTex = pbrTextures ? pbrTextures.hullMetal : bTex;
  const group = new THREE.Group();
  const hitMeshes = [];
  let radius = 1.6;
  let animFn = null;
  let elapsed = 0;

  if (type === 'interceptor') {
    radius = 1.45;
    const armorMat = makePBRMat(hullTex, { color: 0x334155, metalness: 0.8, roughness: 0.32 });
    const trimMat = makePBRMat(hullTex, { color: b.accentHex, metalness: 0.65, roughness: 0.3 });
    const visorMat = makeGlowMat(0xff2a55, 2.8);
    const engineMat = makeGlowMat(0xff6b2b, 3.0);

    // Faceted wedge nose facing +Z
    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.48, 1.85, 5), armorMat);
    nose.rotation.x = Math.PI / 2;
    nose.scale.set(1.15, 1.0, 0.55);
    nose.position.z = 0.45;
    group.add(nose);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.14, 0.36), visorMat);
    visor.position.set(0, 0.16, 0.52);
    group.add(visor);

    const spine = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.34, 1.45), trimMat);
    spine.position.set(0, 0.08, -0.35);
    group.add(spine);

    // Twin forward-swept scissor wings + twin engines
    for (const side of [-1, 1]) {
      const wingGeo = createExtrudedShape(
        [
          [0, -0.6],
          [0.45, -0.45],
          [1.55, 0.65],
          [1.35, 0.92],
          [0.35, 0.15],
          [0, 0.3]
        ],
        0.07,
        0.02
      );
      wingGeo.rotateX(Math.PI / 2);
      const wing = new THREE.Mesh(wingGeo, armorMat);
      wing.position.set(side * 0.35, 0.0, 0.0);
      if (side < 0) wing.scale.x = -1;
      group.add(wing);

      const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.95, 8), trimMat);
      pod.rotation.x = Math.PI / 2;
      pod.position.set(side * 0.56, -0.04, -0.58);
      group.add(pod);

      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.72, 8), engineMat);
      flame.rotation.x = -Math.PI / 2;
      flame.position.set(side * 0.56, -0.04, -1.35);
      flame.userData.ignoreHitFlash = true;
      group.add(flame);

      const gun = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.05, 0.65, 6), armorMat);
      gun.rotation.x = Math.PI / 2;
      gun.position.set(side * 0.95, -0.14, 0.62);
      group.add(gun);
    }

    animFn = (dt) => {
      group.rotation.z = Math.sin(elapsed * 3.2) * 0.18;
    };
  } else if (type === 'gunship') {
    radius = 2.35;
    const fortTex = pbrTextures ? pbrTextures.fortress : bTex;
    const hullMat = makePBRMat(fortTex, {
      color: 0x64748b,
      metalness: 0.82,
      roughness: 0.38,
      emissive: b.accentHex,
      emissiveIntensity: 0.45,
      useEmissiveMap: true
    });
    const darkArmor = makePBRMat(hullTex, { color: 0x1e293b, metalness: 0.88, roughness: 0.35 });
    const coreMat = makeGlowMat(b.accentHex, 2.6);

    // Wide armored dreadnought-mini corvette body
    const mainBody = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.85, 2.7), hullMat);
    group.add(mainBody);

    const prow = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.62, 1.1), darkArmor);
    prow.position.set(0, -0.05, 1.55);
    group.add(prow);

    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.45, 0.95), darkArmor);
    bridge.position.set(0, 0.58, -0.35);
    group.add(bridge);

    const bridgeGlow = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.12, 0.12), coreMat);
    bridgeGlow.position.set(0, 0.62, 0.15);
    group.add(bridgeGlow);

    // Side armored sponsons + glowing reactor grilles + rear quad thrusters
    for (const side of [-1, 1]) {
      const sponson = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.62, 2.15), darkArmor);
      sponson.position.set(side * 1.48, -0.04, 0.05);
      group.add(sponson);

      const vent = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.32, 1.35), coreMat);
      vent.position.set(side * 1.85, -0.04, 0.05);
      group.add(vent);

      const thruster = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.32, 0.55, 10), darkArmor);
      thruster.rotation.x = Math.PI / 2;
      thruster.position.set(side * 0.78, 0.0, -1.55);
      group.add(thruster);
    }

    // Twin rotating dorsal & ventral dual-barrel laser turrets
    const turrets = [];
    for (const sy of [-1, 1]) {
      const turret = new THREE.Group();
      turret.position.set(0, sy * 0.54, 0.72);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 0.24, 10), darkArmor);
      turret.add(base);
      for (const sx of [-0.14, 0.14]) {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.05, 8), hullMat);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(sx, 0.02, 0.56);
        turret.add(barrel);
      }
      group.add(turret);
      turrets.push(turret);
    }

    animFn = () => {
      turrets[0].rotation.y = Math.sin(elapsed * 2.1) * 0.55;
      turrets[1].rotation.y = -Math.sin(elapsed * 2.1) * 0.55;
    };
  } else if (type === 'bio_eye') {
    radius = 1.85;
    const bioTex = pbrTextures ? pbrTextures.bio : bTex;
    const fleshMat = makePBRMat(bioTex, {
      color: 0xd8b4be,
      metalness: 0.12,
      roughness: 0.24,
      bumpScale: 0.12,
      emissive: 0xf43f5e,
      emissiveIntensity: 0.75,
      useEmissiveMap: true
    });
    const scleraMat = new THREE.MeshPhysicalMaterial({
      color: 0xfff1f2,
      roughness: 0.1,
      metalness: 0.05,
      clearcoat: 1.0
    });
    const irisMat = makeGlowMat(0xff4d00, 2.4);
    const pupilMat = new THREE.MeshStandardMaterial({ color: 0x050205, roughness: 0.05, metalness: 0.4 });

    // Organic ribbed eye socket shell
    const carapace = new THREE.Mesh(new THREE.SphereGeometry(1.25, 16, 14), fleshMat);
    carapace.scale.set(1.05, 1.0, 1.15);
    carapace.position.z = -0.25;
    group.add(carapace);

    // Tracking eyeball group
    const eyeball = new THREE.Group();
    eyeball.position.z = 0.28;
    const sclera = new THREE.Mesh(new THREE.SphereGeometry(0.95, 16, 14), scleraMat);
    eyeball.add(sclera);
    const iris = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.48, 0.12, 16), irisMat);
    iris.rotation.x = Math.PI / 2;
    iris.position.z = 0.88;
    eyeball.add(iris);
    const pupil = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.15, 12), pupilMat);
    pupil.rotation.x = Math.PI / 2;
    pupil.position.z = 0.91;
    eyeball.add(pupil);
    group.add(eyeball);

    // 6 segmented organic trailing tentacles
    const tentacles = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const tGroup = new THREE.Group();
      tGroup.position.set(Math.cos(a) * 0.78, Math.sin(a) * 0.78, -0.9);
      for (let s = 0; s < 3; s++) {
        const seg = new THREE.Mesh(new THREE.SphereGeometry(0.26 - s * 0.055, 8, 8), fleshMat);
        seg.scale.set(1, 1, 1.85);
        seg.position.z = -s * 0.52;
        tGroup.add(seg);
      }
      tGroup.userData.baseAngle = a;
      group.add(tGroup);
      tentacles.push(tGroup);
    }

    animFn = () => {
      eyeball.rotation.y = Math.sin(elapsed * 2.8) * 0.38;
      eyeball.rotation.x = Math.cos(elapsed * 2.1) * 0.28;
      fleshMat.emissiveIntensity = 0.6 + 0.45 * Math.sin(elapsed * 5.2);
      for (let i = 0; i < tentacles.length; i++) {
        const t = tentacles[i];
        t.rotation.x = Math.sin(elapsed * 4.2 + i) * 0.3;
        t.rotation.y = Math.cos(elapsed * 3.7 + i * 1.3) * 0.3;
      }
    };
  } else if (type === 'moai') {
    radius = 2.2;
    const stoneMat = makePBRMat(pbrTextures ? pbrTextures.solar : bTex, {
      color: 0x94a3b8,
      metalness: 0.25,
      roughness: 0.78,
      bumpScale: 0.14
    });
    const cyberMat = makePBRMat(hullTex, { color: 0x334155, metalness: 0.85, roughness: 0.3 });
    const visorMat = makeGlowMat(0x38bdf8, 2.8);
    const mouthGlowMat = makeGlowMat(0xf59e0b, 2.6);

    // Chiseled Moai cranium & tapered jaw
    const head = new THREE.Mesh(new THREE.BoxGeometry(1.55, 2.45, 1.35), stoneMat);
    group.add(head);

    // Prominent overhanging brow ridge
    const brow = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.44, 1.62), stoneMat);
    brow.position.set(0, 0.76, 0.22);
    group.add(brow);

    // Chiselled wedge nose bridge
    const noseGeo = createExtrudedShape(
      [
        [0, 0.55],
        [0.48, -0.35],
        [0.0, -0.45]
      ],
      0.42,
      0.04
    );
    noseGeo.rotateY(-Math.PI / 2);
    const nose = new THREE.Mesh(noseGeo, stoneMat);
    nose.position.set(0, 0.1, 0.72);
    group.add(nose);

    // Glowing cybernetic scanning visor recessed under brow
    const visor = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.22, 0.25), visorMat);
    visor.position.set(0, 0.42, 0.68);
    group.add(visor);

    // Recessed jaw / plasma ring cannon mouth
    const jawFrame = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.55, 0.45), cyberMat);
    jawFrame.position.set(0, -0.78, 0.58);
    group.add(jawFrame);
    const mouthCore = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.22, 12), mouthGlowMat);
    mouthCore.rotation.x = Math.PI / 2;
    mouthCore.position.set(0, -0.78, 0.76);
    group.add(mouthCore);

    // Cybernetic temple ear-plates & floating rune collar ring
    for (const side of [-1, 1]) {
      const temple = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.1, 0.68), cyberMat);
      temple.position.set(side * 0.88, 0.05, 0.05);
      group.add(temple);
    }
    const collar = new THREE.Mesh(new THREE.TorusGeometry(1.38, 0.075, 8, 24), cyberMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = -1.25;
    group.add(collar);

    animFn = () => {
      collar.rotation.z += 0.025;
      visorMat.emissiveIntensity = 2.2 + 0.9 * Math.sin(elapsed * 6.5);
    };
  } else if (type === 'prism') {
    radius = 2.05;
    const cryoTex = pbrTextures ? pbrTextures.cryo : bTex;
    const crystalMat = makePBRMat(cryoTex, {
      color: 0xbae6fd,
      metalness: 0.25,
      roughness: 0.12,
      bumpScale: 0.09,
      emissive: 0x22d3ee,
      emissiveIntensity: 0.85,
      useEmissiveMap: true,
      flatShading: true
    });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.18 });
    const coreMat = makeGlowMat(0x67e8f9, 3.0);

    // Central faceted bipyramidal crystal monolith
    const monolith = new THREE.Mesh(new THREE.OctahedronGeometry(1.15, 0), crystalMat);
    monolith.scale.set(0.88, 1.65, 0.88);
    group.add(monolith);

    const innerGlow = new THREE.Mesh(new THREE.OctahedronGeometry(0.58, 0), coreMat);
    group.add(innerGlow);

    // Counter-rotating metallic containment rings
    const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.52, 0.065, 8, 24), goldMat);
    const ring2 = new THREE.Mesh(new THREE.TorusGeometry(1.72, 0.05, 8, 24), goldMat);
    ring2.rotation.x = Math.PI / 2;
    group.add(ring1, ring2);

    // 4 orbiting satellite crystal shards
    const shardsGroup = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), crystalMat);
      shard.scale.set(0.6, 1.55, 0.6);
      shard.position.set(Math.cos(a) * 1.65, Math.sin(a * 2) * 0.28, Math.sin(a) * 1.65);
      shardsGroup.add(shard);
    }
    group.add(shardsGroup);

    animFn = (dt) => {
      monolith.rotation.y += dt * 1.1;
      ring1.rotation.x += dt * 1.4;
      ring1.rotation.y += dt * 0.9;
      ring2.rotation.z -= dt * 1.6;
      shardsGroup.rotation.y -= dt * 1.8;
    };
  } else if (type === 'meteor') {
    radius = 1.9;
    const solarTex = pbrTextures ? pbrTextures.solar : bTex;
    const rockMat = makePBRMat(solarTex, {
      color: 0xd6d3d1,
      metalness: 0.2,
      roughness: 0.85,
      bumpScale: 0.18,
      emissive: 0xff5500,
      emissiveIntensity: 1.1,
      useEmissiveMap: true,
      flatShading: true
    });

    const coreRock = new THREE.Mesh(createDisplacedRockGeometry(1.55, 2, 41, 0.3), rockMat);
    group.add(coreRock);

    // Embedded jutting volcanic basalt/crystal spurs
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const spur = new THREE.Mesh(new THREE.ConeGeometry(0.42, 1.1, 5), rockMat);
      spur.position.set(Math.cos(a) * 1.15, (i % 2 ? 0.5 : -0.5), Math.sin(a) * 1.15);
      spur.rotation.set(a, i * 1.1, a * 0.7);
      group.add(spur);
    }

    const rx = 0.65 + Math.random() * 0.8;
    const ry = 0.8 + Math.random() * 0.9;
    animFn = (dt) => {
      group.rotation.x += dt * rx;
      group.rotation.y += dt * ry;
    };
  } else {
    // 'missile': sleek enemy homing missile with glowing red tail
    radius = 0.78;
    const bodyMat = makePBRMat(hullTex, { color: 0x334155, metalness: 0.85, roughness: 0.28 });
    const bandMat = makeGlowMat(0xef4444, 2.2);
    const tailMat = makeGlowMat(0xff3311, 3.8);

    const fuselage = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 1.55, 10), bodyMat);
    fuselage.rotation.x = Math.PI / 2;
    group.add(fuselage);

    const warhead = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.55, 10), bandMat);
    warhead.rotation.x = Math.PI / 2;
    warhead.position.z = 1.02;
    group.add(warhead);

    const seeker = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), makeGlowMat(0xffffff, 3.0));
    seeker.position.z = 1.24;
    group.add(seeker);

    // 4 cruciform tail fins
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.04, 0.36), bodyMat);
      fin.position.z = -0.6;
      fin.rotation.z = (i * Math.PI) / 4;
      group.add(fin);
    }

    const plume = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.95, 8), tailMat);
    plume.rotation.x = -Math.PI / 2;
    plume.position.z = -1.25;
    plume.userData.ignoreHitFlash = true;
    group.add(plume);

    animFn = (dt) => {
      group.rotation.z += dt * 7.0;
      plume.scale.z = 0.85 + 0.35 * Math.sin(elapsed * 55);
    };
  }

  registerHitMeshes(group, hitMeshes);

  function update(dt = 0.016, hitFlash = 0, hpRatio = 1) {
    elapsed += dt;
    if (animFn) animFn(dt);
    // Subtle damaged tremor when low HP
    if (hpRatio !== undefined && hpRatio < 0.4 && hpRatio > 0) {
      const tremor = (0.4 - hpRatio) * 0.08;
      group.rotation.x += Math.sin(elapsed * 42) * tremor * dt * 10;
    }
    applyHitFlash(hitMeshes, hitFlash);
  }

  return { group, radius, hitMeshes, update };
}

// ---------------------------------------------------------------------------
// 5. FIVE MASSIVE MULTI-PART DESTRUCTIBLE 3D BOSSES
// ---------------------------------------------------------------------------
export function buildBossModel(bossType = 0, biome = null, pbrTextures = null) {
  const b = resolveBiome(biome);
  const group = new THREE.Group();
  const parts = [];
  const coreHitMeshes = [];
  let coreMesh = null;
  let radius = 6.2;
  let animFn = null;
  let elapsed = 0;

  const hullTex = pbrTextures ? pbrTextures.hullMetal : null;
  const bioTex = pbrTextures ? pbrTextures.bio : null;
  const solarTex = pbrTextures ? pbrTextures.solar : null;
  const fortTex = pbrTextures ? pbrTextures.fortress : null;
  const cryoTex = pbrTextures ? pbrTextures.cryo : null;
  const voidTex = pbrTextures ? pbrTextures.void : null;

  const addPart = (id, name, mesh, maxHp, partRadius, localPos) => {
    mesh.position.copy(localPos);
    group.add(mesh);
    parts.push({
      id,
      name,
      mesh,
      maxHp,
      hp: maxHp,
      radius: partRadius,
      destroyed: false,
      localPos: localPos.clone()
    });
  };

  if (bossType === 0) {
    // -----------------------------------------------------------------------
    // BOSS 0: BRAIN GOLEM (Wrinkled multi-lobe organic core + giant tracking eye + 4 articulated tentacle optic pods)
    // -----------------------------------------------------------------------
    radius = 5.8;
    const fleshMat = makePBRMat(bioTex, {
      color: 0xe2a8b8,
      metalness: 0.14,
      roughness: 0.25,
      bumpScale: 0.2,
      emissive: 0xf43f5e,
      emissiveIntensity: 0.85,
      useEmissiveMap: true
    });
    const boneMat = makePBRMat(hullTex, { color: 0x475569, metalness: 0.65, roughness: 0.42 });
    const opticGlow = makeGlowMat(0xf43f5e, 2.8);

    // Multi-lobe cerebral organic brain hemispheres
    const leftLobe = new THREE.Mesh(createDisplacedRockGeometry(3.2, 2, 7, 0.18), fleshMat);
    leftLobe.position.set(-1.55, 0.65, -0.8);
    leftLobe.scale.set(0.95, 1.15, 1.1);
    group.add(leftLobe);

    const rightLobe = new THREE.Mesh(createDisplacedRockGeometry(3.2, 2, 13, 0.18), fleshMat);
    rightLobe.position.set(1.55, 0.65, -0.8);
    rightLobe.scale.set(0.95, 1.15, 1.1);
    group.add(rightLobe);

    const lowerCortex = new THREE.Mesh(createDisplacedRockGeometry(2.8, 2, 29, 0.2), fleshMat);
    lowerCortex.position.set(0, -1.6, -1.2);
    lowerCortex.scale.set(1.25, 0.85, 1.0);
    group.add(lowerCortex);

    // Armored biomechanical cradle ribs hugging the brain
    for (let i = -2; i <= 2; i++) {
      const rib = new THREE.Mesh(new THREE.TorusGeometry(4.1, 0.24, 8, 20, Math.PI * 1.15), boneMat);
      rib.position.set(0, i * 1.15, -1.0);
      rib.rotation.x = Math.PI / 2 + i * 0.1;
      rib.rotation.z = Math.PI * 0.42;
      group.add(rib);
    }

    // Giant Striated Central Tracking Eye (coreMesh!)
    const eyePivot = new THREE.Group();
    eyePivot.position.set(0, 0.1, 1.75);
    const sclera = new THREE.Mesh(
      new THREE.SphereGeometry(2.15, 22, 18),
      new THREE.MeshPhysicalMaterial({ color: 0xffe4e6, roughness: 0.08, clearcoat: 1.0 })
    );
    eyePivot.add(sclera);

    const iris = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.24, 0.26, 20), makeGlowMat(0xf97316, 2.5));
    iris.rotation.x = Math.PI / 2;
    iris.position.z = 1.98;
    eyePivot.add(iris);

    const pupil = new THREE.Mesh(
      new THREE.CylinderGeometry(0.55, 0.55, 0.3, 14),
      new THREE.MeshStandardMaterial({ color: 0x050208, roughness: 0.05, metalness: 0.5 })
    );
    pupil.rotation.x = Math.PI / 2;
    pupil.position.z = 2.04;
    eyePivot.add(pupil);

    // Fleshy armored eyelid rings
    const lidTop = new THREE.Mesh(new THREE.TorusGeometry(2.26, 0.36, 8, 20, Math.PI), fleshMat);
    lidTop.position.set(0, 0.25, 0.2);
    eyePivot.add(lidTop);
    const lidBot = new THREE.Mesh(new THREE.TorusGeometry(2.26, 0.36, 8, 20, Math.PI), fleshMat);
    lidBot.rotation.z = Math.PI;
    lidBot.position.set(0, -0.25, 0.2);
    eyePivot.add(lidBot);

    group.add(eyePivot);
    coreMesh = sclera;

    // 4 Destructible Articulated Tentacle / Optic Weapon Pods
    const podConfigs = [
      { id: 'optic_tl', name: '左上位触手眼', pos: new THREE.Vector3(-4.8, 3.0, 1.5) },
      { id: 'optic_tr', name: '右上位触手眼', pos: new THREE.Vector3(4.8, 3.0, 1.5) },
      { id: 'optic_bl', name: '左下位触手眼', pos: new THREE.Vector3(-4.6, -2.8, 1.5) },
      { id: 'optic_br', name: '右下位触手眼', pos: new THREE.Vector3(4.6, -2.8, 1.5) }
    ];

    const podBasePos = [];
    for (const cfg of podConfigs) {
      const podGroup = new THREE.Group();
      const podMat = fleshMat.clone();
      // 3-segment curving tentacle arm leading back to body
      for (let s = 0; s < 3; s++) {
        const seg = new THREE.Mesh(new THREE.SphereGeometry(0.75 - s * 0.1, 10, 8), podMat);
        seg.scale.set(1, 1, 1.5);
        seg.position.set(-Math.sign(cfg.pos.x) * s * 0.75, -Math.sign(cfg.pos.y) * s * 0.35, -s * 0.85);
        podGroup.add(seg);
      }
      // Bulbous plasma optic emitter head
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(1.05, 14, 12), podMat);
      podGroup.add(bulb);
      const lens = new THREE.Mesh(new THREE.SphereGeometry(0.62, 12, 10), opticGlow);
      lens.position.z = 0.72;
      podGroup.add(lens);

      addPart(cfg.id, cfg.name, podGroup, 180, 1.55, cfg.pos);
      podBasePos.push(cfg.pos.clone());
    }

    animFn = (dt, phase) => {
      const speed = 1 + phase * 0.5;
      eyePivot.rotation.y = Math.sin(elapsed * 1.4 * speed) * 0.35;
      eyePivot.rotation.x = Math.cos(elapsed * 1.1 * speed) * 0.25;
      fleshMat.emissiveIntensity = 0.65 + 0.5 * Math.sin(elapsed * 4.5 * speed);
      const breathe = 1.0 + 0.035 * Math.sin(elapsed * 3.2);
      leftLobe.scale.set(0.95 * breathe, 1.15 * breathe, 1.1);
      rightLobe.scale.set(0.95 * breathe, 1.15 * breathe, 1.1);
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (!p.destroyed) {
          const base = podBasePos[i];
          p.mesh.position.x = base.x + Math.sin(elapsed * 2.2 + i * 1.7) * 0.65;
          p.mesh.position.y = base.y + Math.cos(elapsed * 2.6 + i * 1.3) * 0.55;
          p.localPos.copy(p.mesh.position);
        }
      }
    };
  } else if (bossType === 1) {
    // -----------------------------------------------------------------------
    // BOSS 1: SOLAR / VULCAN WYRM (Armored dragon head + glowing jaw reactor + destructible wing cannons + articulated tail)
    // -----------------------------------------------------------------------
    radius = 6.4;
    const magmaMat = makePBRMat(solarTex, {
      color: 0xb59b8e,
      metalness: 0.45,
      roughness: 0.55,
      bumpScale: 0.16,
      emissive: 0xff5500,
      emissiveIntensity: 1.15,
      useEmissiveMap: true
    });
    const dragonArmorMat = makePBRMat(hullTex, { color: 0x3b1a16, metalness: 0.84, roughness: 0.32 });
    const goldHornMat = makePBRMat(hullTex, { color: 0xd97706, metalness: 0.9, roughness: 0.22 });
    const reactorMat = makeGlowMat(0xfef08a, 3.4);

    // Upper sculpted dragon cranium
    const cranium = new THREE.Mesh(new THREE.BoxGeometry(3.8, 2.0, 4.8), dragonArmorMat);
    cranium.position.set(0, 1.15, 0.2);
    group.add(cranium);

    const snout = new THREE.Mesh(new THREE.ConeGeometry(1.9, 3.4, 4), magmaMat);
    snout.rotation.x = Math.PI / 2;
    snout.rotation.z = Math.PI / 4;
    snout.scale.set(1.15, 1.0, 0.55);
    snout.position.set(0, 1.15, 3.6);
    group.add(snout);

    // Swept golden dragon horn crests & blazing optical slits
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.45, 3.6, 6), goldHornMat);
      horn.position.set(side * 1.9, 2.55, -1.2);
      horn.rotation.x = -0.85;
      horn.rotation.z = -side * 0.42;
      group.add(horn);

      const eyeSlit = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.26, 0.45), reactorMat);
      eyeSlit.position.set(side * 1.42, 1.42, 2.15);
      eyeSlit.rotation.z = -side * 0.25;
      group.add(eyeSlit);
    }

    // Articulated Lower Jaw exposing Glowing Jaw Reactor (coreMesh!)
    const lowerJaw = new THREE.Group();
    lowerJaw.position.set(0, -0.35, -0.4);
    const jawBone = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.95, 4.4), dragonArmorMat);
    jawBone.position.set(0, -0.65, 2.0);
    lowerJaw.add(jawBone);
    for (const side of [-1, 1]) {
      const fang = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.95, 5), goldHornMat);
      fang.position.set(side * 1.1, 0.15, 3.5);
      lowerJaw.add(fang);
    }
    group.add(lowerJaw);

    const jawReactor = new THREE.Mesh(new THREE.OctahedronGeometry(1.55, 1), reactorMat);
    jawReactor.position.set(0, 0.1, 1.95);
    group.add(jawReactor);
    coreMesh = jawReactor;

    // Articulated 7-segment serpentine magma tail behind dragon head
    const tailSegments = [];
    for (let i = 0; i < 7; i++) {
      const s = 1.0 - i * 0.1;
      const seg = new THREE.Group();
      seg.position.set(0, 0, -2.8 - i * 2.1);
      const bodySeg = new THREE.Mesh(new THREE.BoxGeometry(2.7 * s, 1.9 * s, 1.8), magmaMat);
      seg.add(bodySeg);
      const dorsalFin = new THREE.Mesh(new THREE.ConeGeometry(0.35 * s, 1.45 * s, 4), goldHornMat);
      dorsalFin.position.y = 1.4 * s;
      dorsalFin.rotation.x = -0.35;
      seg.add(dorsalFin);
      group.add(seg);
      tailSegments.push(seg);
    }

    // 4 Destructible Parts: Left/Right Solar Wing Cannons + Left/Right Shoulder Flare Pylons
    for (const side of [-1, 1]) {
      const wingGroup = new THREE.Group();
      const wingMat = dragonArmorMat.clone();
      const vaneGeo = createExtrudedShape(
        [
          [0, -1.6],
          [4.2, -2.5],
          [5.0, 0.6],
          [2.4, 1.9],
          [0, 1.1]
        ],
        0.34,
        0.08
      );
      vaneGeo.rotateX(Math.PI / 2);
      const vane = new THREE.Mesh(vaneGeo, wingMat);
      if (side < 0) vane.scale.x = -1;
      wingGroup.add(vane);

      const magmaRail = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.18, 0.55), makeGlowMat(0xf97316, 2.4));
      magmaRail.position.set(side * 2.2, 0.18, 0.0);
      wingGroup.add(magmaRail);

      const cannonBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 3.1, 10), goldHornMat);
      cannonBarrel.rotation.x = Math.PI / 2;
      cannonBarrel.position.set(side * 2.6, -0.32, 1.75);
      wingGroup.add(cannonBarrel);

      addPart(
        side < 0 ? 'left_wing_cannon' : 'right_wing_cannon',
        side < 0 ? '左日珥翼炮' : '右日珥翼炮',
        wingGroup,
        220,
        2.3,
        new THREE.Vector3(side * 3.8, 0.4, -0.3)
      );

      // Shoulder Flare Pylons
      const pylonGroup = new THREE.Group();
      const pBody = new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.92, 1.9, 8), magmaMat.clone());
      pBody.rotation.x = Math.PI / 2;
      pylonGroup.add(pBody);
      const pCore = new THREE.Mesh(new THREE.SphereGeometry(0.55, 10, 8), makeGlowMat(0xfde047, 2.8));
      pCore.position.z = 0.85;
      pylonGroup.add(pCore);
      addPart(
        side < 0 ? 'left_flare_pod' : 'right_flare_pod',
        side < 0 ? '左熔核喷口' : '右熔核喷口',
        pylonGroup,
        150,
        1.35,
        new THREE.Vector3(side * 2.8, 2.35, 0.8)
      );
    }

    animFn = (dt, phase) => {
      const spd = 1 + phase * 0.45;
      // Jaw opens & closes dramatically
      lowerJaw.rotation.x = 0.22 + 0.26 * Math.sin(elapsed * 2.3 * spd);
      jawReactor.rotation.y += dt * 3.0;
      jawReactor.rotation.x += dt * 1.9;
      // Serpentine spine tail wave
      for (let i = 0; i < tailSegments.length; i++) {
        tailSegments[i].position.x = Math.sin(elapsed * 3.4 * spd - i * 0.65) * (0.55 + i * 0.26);
        tailSegments[i].position.y = Math.cos(elapsed * 2.2 * spd - i * 0.5) * (0.35 + i * 0.14);
      }
    };
  } else if (bossType === 2) {
    // -----------------------------------------------------------------------
    // BOSS 2: ZELOS CORE BATTLESHIP (Big Core dreadnought + 4 laser turrets + 3 energy shutters shielding central core!)
    // -----------------------------------------------------------------------
    radius = 6.8;
    const fortMat = makePBRMat(fortTex, {
      color: 0x94a3b8,
      metalness: 0.84,
      roughness: 0.34,
      bumpScale: 0.12,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.65,
      useEmissiveMap: true
    });
    const darkHull = makePBRMat(hullTex, { color: 0x1e293b, metalness: 0.88, roughness: 0.3 });
    const coreGlowMat = makeGlowMat(0x38bdf8, 3.6);

    // Massive twin armored forward prows flanking the recessed reactor trench
    for (const side of [-1, 1]) {
      const prow = new THREE.Mesh(new THREE.BoxGeometry(3.1, 3.2, 7.6), fortMat);
      prow.position.set(side * 3.55, 0, 0.3);
      group.add(prow);

      const bevelCap = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.65, 6.2), darkHull);
      bevelCap.position.set(side * 3.55, 1.85, -0.2);
      group.add(bevelCap);

      const lowerCap = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.65, 6.2), darkHull);
      lowerCap.position.set(side * 3.55, -1.85, -0.2);
      group.add(lowerCap);

      // Glowing radiator wing fins
      const radFin = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.28, 4.4), fortMat);
      radFin.position.set(side * 6.0, 0, -0.8);
      group.add(radFin);

      const radGlow = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.34, 0.4), coreGlowMat);
      radGlow.position.set(side * 6.0, 0, 1.45);
      group.add(radGlow);
    }

    // Rear main hull bulkhead & dorsal command bridge tower
    const rearBlock = new THREE.Mesh(new THREE.BoxGeometry(10.6, 3.6, 3.6), darkHull);
    rearBlock.position.set(0, 0, -3.4);
    group.add(rearBlock);

    const bridgeTower = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.2, 2.6), fortMat);
    bridgeTower.position.set(0, 2.75, -2.5);
    group.add(bridgeTower);

    // Recessed glowing Central Reactor Core (coreMesh!)
    const coreSphere = new THREE.Mesh(new THREE.SphereGeometry(1.55, 20, 16), coreGlowMat);
    coreSphere.position.set(0, 0, 0.65);
    group.add(coreSphere);

    const coreRing = new THREE.Mesh(new THREE.TorusGeometry(1.85, 0.14, 8, 24), makeGlowMat(0xe0f2fe, 2.4));
    coreRing.position.set(0, 0, 0.85);
    group.add(coreRing);
    coreMesh = coreSphere;

    // 3 Destructible Stacked Energy Shutters shielding the central core!
    const shutterMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 1.6,
      transparent: true,
      opacity: 0.72,
      roughness: 0.1,
      metalness: 0.25
    });
    for (let i = 0; i < 3; i++) {
      const shutter = new THREE.Group();
      const barrier = new THREE.Mesh(new THREE.BoxGeometry(3.6, 2.6, 0.22), shutterMat.clone());
      shutter.add(barrier);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(3.85, 0.26, 0.32), darkHull);
      frame.position.y = 1.25;
      shutter.add(frame);
      const frameBot = frame.clone();
      frameBot.position.y = -1.25;
      shutter.add(frameBot);
      addPart(
        `shutter_${i + 1}`,
        `能量护闸 #${i + 1}`,
        shutter,
        120,
        1.65,
        new THREE.Vector3(0, 0, 2.15 + i * 0.95)
      );
    }

    // 4 Destructible Outer Heavy Twin-Barrel Laser Turret Pods
    const turretCoords = [
      { id: 'turret_tl', name: '左舷上激光炮塔', pos: new THREE.Vector3(-4.2, 2.25, 2.5) },
      { id: 'turret_tr', name: '右舷上激光炮塔', pos: new THREE.Vector3(4.2, 2.25, 2.5) },
      { id: 'turret_bl', name: '左舷下激光炮塔', pos: new THREE.Vector3(-4.2, -2.25, 2.5) },
      { id: 'turret_br', name: '右舷下激光炮塔', pos: new THREE.Vector3(4.2, -2.25, 2.5) }
    ];
    for (const tc of turretCoords) {
      const tGroup = new THREE.Group();
      const tMat = fortMat.clone();
      const housing = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.0, 1.8), tMat);
      tGroup.add(housing);
      for (const bx of [-0.36, 0.36]) {
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 2.2, 8), darkHull);
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(bx, 0, 1.45);
        tGroup.add(barrel);
      }
      const emitter = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.28, 0.24), coreGlowMat);
      emitter.position.set(0, 0, 0.95);
      tGroup.add(emitter);
      addPart(tc.id, tc.name, tGroup, 165, 1.55, tc.pos);
    }

    animFn = (dt, phase) => {
      coreRing.rotation.z += dt * (2.2 + phase * 1.4);
      const pulse = 1.0 + 0.08 * Math.sin(elapsed * 7.5);
      coreSphere.scale.setScalar(pulse);
    };
  } else if (bossType === 3) {
    // -----------------------------------------------------------------------
    // BOSS 3: CRYO PRISM SOVEREIGN (Rotating crystalline star-citadel + 4 destructible orbiting prism pylons)
    // -----------------------------------------------------------------------
    radius = 6.2;
    const crystalMat = makePBRMat(cryoTex, {
      color: 0xe0f2fe,
      metalness: 0.32,
      roughness: 0.1,
      bumpScale: 0.12,
      emissive: 0x06b6d4,
      emissiveIntensity: 0.95,
      useEmissiveMap: true,
      flatShading: true
    });
    const chromeMat = makePBRMat(hullTex, { color: 0xcbd5e1, metalness: 0.92, roughness: 0.16 });
    const diamondCoreMat = makeGlowMat(0x67e8f9, 3.5);

    // Central faceted diamond core (coreMesh!)
    const coreCrystal = new THREE.Mesh(new THREE.OctahedronGeometry(2.35, 0), diamondCoreMat);
    coreCrystal.scale.set(1.0, 1.45, 1.0);
    group.add(coreCrystal);
    coreMesh = coreCrystal;

    // Rotating crystalline star-citadel carapace with 8 radiating ice spires
    const citadel = new THREE.Group();
    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(3.6, 0.26, 8, 24), chromeMat);
    citadel.add(haloRing);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.68, 3.2, 5), crystalMat);
      spire.position.set(Math.cos(a) * 3.8, Math.sin(a) * 3.8, 0);
      spire.rotation.z = a - Math.PI / 2;
      citadel.add(spire);
    }
    group.add(citadel);

    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(4.6, 0.15, 6, 32), crystalMat);
    outerRing.rotation.x = 0.45;
    group.add(outerRing);

    // 4 Destructible Orbiting Prism Pylons
    const pylonNames = ['北极棱晶塔', '东极棱晶塔', '南极棱晶塔', '西极棱晶塔'];
    const pylonIds = ['pylon_n', 'pylon_e', 'pylon_s', 'pylon_w'];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const pGroup = new THREE.Group();
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(1.35, 0), crystalMat.clone());
      shard.scale.set(0.75, 1.6, 0.75);
      pGroup.add(shard);
      const collar = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.1, 6, 16), chromeMat);
      collar.rotation.x = Math.PI / 2;
      pGroup.add(collar);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.42, 10, 8), diamondCoreMat);
      tip.position.z = 0.92;
      pGroup.add(tip);
      addPart(
        pylonIds[i],
        pylonNames[i],
        pGroup,
        175,
        1.65,
        new THREE.Vector3(Math.cos(a) * 5.6, Math.sin(a) * 5.6, 1.0)
      );
    }

    animFn = (dt, phase) => {
      const spd = 1 + phase * 0.55;
      coreCrystal.rotation.y += dt * 1.8 * spd;
      citadel.rotation.z -= dt * 0.85 * spd;
      outerRing.rotation.y += dt * 1.1 * spd;
      outerRing.rotation.z += dt * 0.5;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (!p.destroyed) {
          const a = (i / 4) * Math.PI * 2 + elapsed * 0.95 * spd;
          p.mesh.position.set(Math.cos(a) * 5.6, Math.sin(a) * 5.6, 1.1 + Math.sin(elapsed * 2.5 + i) * 0.65);
          p.mesh.rotation.y += dt * 2.4;
          p.localPos.copy(p.mesh.position);
        }
      }
    };
  } else {
    // -----------------------------------------------------------------------
    // BOSS 4: EVENT HORIZON SINGULARITY (Pitch-black core + tilted spinning accretion disk + 4 destructible gravity anchor rings)
    // -----------------------------------------------------------------------
    radius = 6.6;
    const voidMat = makePBRMat(voidTex, {
      color: 0x3b2468,
      metalness: 0.86,
      roughness: 0.24,
      bumpScale: 0.14,
      emissive: 0xa855f7,
      emissiveIntensity: 1.2,
      useEmissiveMap: true
    });
    const goldMat = new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.94, roughness: 0.16 });
    const blackHoleMat = new THREE.MeshBasicMaterial({ color: 0x020105 });

    // Pitch-black Event Horizon Core (coreMesh!)
    const singularity = new THREE.Mesh(new THREE.SphereGeometry(2.45, 24, 20), blackHoleMat);
    group.add(singularity);
    coreMesh = singularity;

    // Blazing Photon Ring Halo framing the black hole
    const photonRing = new THREE.Mesh(
      new THREE.TorusGeometry(2.62, 0.14, 12, 40),
      makeGlowMat(0xf5d0fe, 3.8)
    );
    group.add(photonRing);

    // Tilted Multi-Layer Spinning Accretion Disk
    const diskGroup = new THREE.Group();
    diskGroup.rotation.x = 1.18;
    diskGroup.rotation.z = 0.22;

    const innerDisk = new THREE.Mesh(
      new THREE.RingGeometry(2.85, 4.75, 40),
      new THREE.MeshBasicMaterial({
        color: 0xe879f9,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    diskGroup.add(innerDisk);

    const outerDisk = new THREE.Mesh(
      new THREE.RingGeometry(4.65, 7.6, 48),
      new THREE.MeshBasicMaterial({
        color: 0x7e22ce,
        transparent: true,
        opacity: 0.52,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false
      })
    );
    diskGroup.add(outerDisk);

    // Orbiting relativistic debris crystals inside accretion disk
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const r = 3.8 + (i % 3) * 1.1;
      const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), makeGlowMat(0xfde047, 2.4));
      shard.position.set(Math.cos(a) * r, Math.sin(a) * r, (i % 2 ? 0.25 : -0.25));
      diskGroup.add(shard);
    }
    group.add(diskGroup);

    // 4 Destructible Gravity Anchor Rings / Pylons
    const anchorNames = ['引力锚环 α', '引力锚环 β', '引力锚环 γ', '引力锚环 δ'];
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const aGroup = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.35, 0.22, 8, 20), voidMat.clone());
      aGroup.add(ring);
      const coreNode = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 0), makeGlowMat(0xc084fc, 3.0));
      aGroup.add(coreNode);
      const brace = new THREE.Mesh(new THREE.BoxGeometry(0.38, 2.9, 0.38), goldMat);
      aGroup.add(brace);

      addPart(
        `anchor_${i + 1}`,
        anchorNames[i],
        aGroup,
        195,
        1.75,
        new THREE.Vector3(Math.cos(a) * 5.8, Math.sin(a) * 4.4, 1.2)
      );
    }

    animFn = (dt, phase) => {
      const spd = 1 + phase * 0.6;
      diskGroup.rotation.z += dt * 1.8 * spd;
      photonRing.scale.setScalar(1.0 + 0.05 * Math.sin(elapsed * 9.0));
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (!p.destroyed) {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4 + elapsed * 0.72 * spd;
          p.mesh.position.set(Math.cos(a) * 5.8, Math.sin(a) * 4.4, 1.3 + Math.sin(elapsed * 2.1 + i) * 0.8);
          p.mesh.rotation.x += dt * 1.9;
          p.mesh.rotation.y += dt * 1.5;
          p.localPos.copy(p.mesh.position);
        }
      }
    };
  }

  // Collect core/hull meshes for hitFlash
  registerHitMeshes(group, coreHitMeshes);

  function update(dt = 0.016, phase = 0, hitFlash = 0) {
    elapsed += dt;
    // Sync destructible part visibility cleanly
    for (let i = 0; i < parts.length; i++) {
      parts[i].mesh.visible = !parts[i].destroyed;
    }
    if (animFn) animFn(dt, phase || 0);
    applyHitFlash(coreHitMeshes, hitFlash);
  }

  return {
    group,
    coreMesh,
    radius,
    parts,
    update
  };
}
