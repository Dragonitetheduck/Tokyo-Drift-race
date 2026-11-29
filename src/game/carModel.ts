import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { CarPaintOption } from './types';
import { ProceduralTextureSet } from './textures';
import { applyAnimeToonShader, createInkOutlineMaterial } from './animeShader';

export interface WheelAssembly {
  steerPivot: THREE.Group;
  spinPivot: THREE.Group;
  radius: number;
}

export interface GtCarModel {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  wheels: WheelAssembly[];
  headlightSpot: THREE.SpotLight | null;
  setPaint: (paint: CarPaintOption) => void;
  equipCustomGlb: (file: File) => Promise<void>;
  updateVisuals: (params: {
    speedMs: number;
    steerAngle: number;
    throttle: number;
    braking: boolean;
    boosting: boolean;
    lateralAccel: number;
    longitudinalAccel: number;
    crashPitch?: number;
    crashRoll?: number;
    crashFlash?: number;
    dt: number;
    elapsed: number;
  }) => void;
  dispose: () => void;
}

const DEFAULT_CAR_GLB_URL =
  'https://raw.githubusercontent.com/mrdoob/three.js/master/examples/models/gltf/ferrari.glb';

let sharedLoader: GLTFLoader | null = null;
let sharedFerrariPromise: Promise<THREE.Group> | null = null;

function getGltfLoader(): GLTFLoader {
  if (!sharedLoader) {
    const draco = new DRACOLoader();
    draco.setDecoderPath('/draco/');
    sharedLoader = new GLTFLoader();
    sharedLoader.setDRACOLoader(draco);
  }
  return sharedLoader;
}

function loadDefaultSupercarTemplate(): Promise<THREE.Group> {
  if (!sharedFerrariPromise) {
    const loader = getGltfLoader();
    sharedFerrariPromise = new Promise((resolve, reject) => {
      loader.load(
        DEFAULT_CAR_GLB_URL,
        (gltf) => resolve(gltf.scene),
        undefined,
        (err) => reject(err)
      );
    });
  }
  return sharedFerrariPromise;
}

/**
 * Builds a true 3-axis compound-curved GT chassis using multi-station cross-section
 * lofting (zero boxy ExtrudeGeometry slabs), with carved wheel arches and fastback haunches.
 */
function buildSculptedLoftedChassis(): THREE.BufferGeometry {
  interface Station {
    z: number;
    halfW: number;
    sillY: number;
    shoulderY: number;
    deckY: number;
    roofHalfW: number;
    roofY: number;
    archDip: number;
  }

  const stations: Station[] = [
    { z: -2.30, halfW: 0.78, sillY: 0.16, shoulderY: 0.34, deckY: 0.42, roofHalfW: 0.42, roofY: 0.44, archDip: 0.0 },
    { z: -2.02, halfW: 0.94, sillY: 0.16, shoulderY: 0.48, deckY: 0.56, roofHalfW: 0.54, roofY: 0.59, archDip: 0.0 },
    { z: -1.62, halfW: 1.00, sillY: 0.22, shoulderY: 0.62, deckY: 0.66, roofHalfW: 0.60, roofY: 0.69, archDip: 0.24 },
    { z: -1.36, halfW: 1.02, sillY: 0.46, shoulderY: 0.69, deckY: 0.71, roofHalfW: 0.62, roofY: 0.74, archDip: 0.34 },
    { z: -1.06, halfW: 1.00, sillY: 0.20, shoulderY: 0.67, deckY: 0.74, roofHalfW: 0.62, roofY: 0.77, archDip: 0.22 },
    { z: -0.62, halfW: 0.96, sillY: 0.16, shoulderY: 0.68, deckY: 0.78, roofHalfW: 0.60, roofY: 0.84, archDip: 0.0 },
    { z: -0.05, halfW: 0.94, sillY: 0.16, shoulderY: 0.70, deckY: 0.80, roofHalfW: 0.58, roofY: 0.88, archDip: 0.0 },
    { z: 0.55, halfW: 0.97, sillY: 0.16, shoulderY: 0.74, deckY: 0.83, roofHalfW: 0.62, roofY: 0.91, archDip: 0.0 },
    { z: 1.04, halfW: 1.02, sillY: 0.20, shoulderY: 0.78, deckY: 0.86, roofHalfW: 0.66, roofY: 0.92, archDip: 0.22 },
    { z: 1.38, halfW: 1.04, sillY: 0.48, shoulderY: 0.81, deckY: 0.87, roofHalfW: 0.68, roofY: 0.91, archDip: 0.36 },
    { z: 1.72, halfW: 1.01, sillY: 0.24, shoulderY: 0.78, deckY: 0.85, roofHalfW: 0.65, roofY: 0.88, archDip: 0.20 },
    { z: 2.08, halfW: 0.93, sillY: 0.24, shoulderY: 0.72, deckY: 0.80, roofHalfW: 0.58, roofY: 0.82, archDip: 0.0 },
    { z: 2.28, halfW: 0.82, sillY: 0.28, shoulderY: 0.66, deckY: 0.74, roofHalfW: 0.50, roofY: 0.75, archDip: 0.0 },
  ];

  const ringPoints = 14; // Closed loop around cross-section
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    const v = i / (stations.length - 1);
    const insetSide = s.archDip > 0 ? 0.14 : 0.0;
    const lowerX = s.halfW - insetSide;
    const sillLift = s.sillY + s.archDip * 0.45;

    const ring: [number, number][] = [
      [0, s.sillY],
      [lowerX * 0.65, s.sillY],
      [lowerX, sillLift],
      [s.halfW, (sillLift + s.shoulderY) * 0.52],
      [s.halfW * 0.97, s.shoulderY],
      [s.roofHalfW + (s.halfW - s.roofHalfW) * 0.45, s.deckY],
      [s.roofHalfW, s.roofY * 0.98],
      [0, s.roofY],
      [-s.roofHalfW, s.roofY * 0.98],
      [-(s.roofHalfW + (s.halfW - s.roofHalfW) * 0.45), s.deckY],
      [-s.halfW * 0.97, s.shoulderY],
      [-s.halfW, (sillLift + s.shoulderY) * 0.52],
      [-lowerX, sillLift],
      [-lowerX * 0.65, s.sillY],
    ];

    for (let j = 0; j < ringPoints; j++) {
      positions.push(ring[j][0], ring[j][1], s.z);
      uvs.push(j / ringPoints, v);
    }
  }

  for (let i = 0; i < stations.length - 1; i++) {
    const rowA = i * ringPoints;
    const rowB = (i + 1) * ringPoints;
    for (let j = 0; j < ringPoints; j++) {
      const nextJ = (j + 1) % ringPoints;
      const a = rowA + j;
      const b = rowA + nextJ;
      const c = rowB + j;
      const d = rowB + nextJ;
      indices.push(a, c, b, b, c, d);
    }
  }

  // Cap front & rear cleanly
  const frontCenterIdx = positions.length / 3;
  positions.push(0, 0.30, stations[0].z - 0.04);
  uvs.push(0.5, 0);
  for (let j = 0; j < ringPoints; j++) {
    const nextJ = (j + 1) % ringPoints;
    indices.push(frontCenterIdx, j, nextJ);
  }

  const rearCenterIdx = positions.length / 3;
  const lastRow = (stations.length - 1) * ringPoints;
  positions.push(0, 0.52, stations[stations.length - 1].z + 0.04);
  uvs.push(0.5, 1);
  for (let j = 0; j < ringPoints; j++) {
    const nextJ = (j + 1) % ringPoints;
    indices.push(rearCenterIdx, lastRow + nextJ, lastRow + j);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a sleek compound-curved fastback cabin canopy via multi-station lofting.
 */
function buildSculptedCanopyGeometry(): THREE.BufferGeometry {
  const stations = [
    { z: -0.92, halfW: 0.56, baseY: 0.72, topY: 0.76 },
    { z: -0.52, halfW: 0.62, baseY: 0.78, topY: 1.03 },
    { z: -0.05, halfW: 0.58, baseY: 0.83, topY: 1.18 },
    { z: 0.52, halfW: 0.56, baseY: 0.85, topY: 1.16 },
    { z: 1.05, halfW: 0.52, baseY: 0.86, topY: 1.01 },
    { z: 1.52, halfW: 0.44, baseY: 0.84, topY: 0.88 },
  ];

  const ringPoints = 10;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i < stations.length; i++) {
    const s = stations[i];
    const v = i / (stations.length - 1);
    const ring: [number, number][] = [
      [0, s.baseY],
      [s.halfW * 0.82, s.baseY],
      [s.halfW, (s.baseY + s.topY) * 0.46],
      [s.halfW * 0.78, s.topY * 0.96],
      [s.halfW * 0.25, s.topY],
      [0, s.topY * 0.99],
      [-s.halfW * 0.25, s.topY],
      [-s.halfW * 0.78, s.topY * 0.96],
      [-s.halfW, (s.baseY + s.topY) * 0.46],
      [-s.halfW * 0.82, s.baseY],
    ];
    for (let j = 0; j < ringPoints; j++) {
      positions.push(ring[j][0], ring[j][1], s.z);
      uvs.push(j / ringPoints, v);
    }
  }

  for (let i = 0; i < stations.length - 1; i++) {
    const rowA = i * ringPoints;
    const rowB = (i + 1) * ringPoints;
    for (let j = 0; j < ringPoints; j++) {
      const nextJ = (j + 1) % ringPoints;
      indices.push(rowA + j, rowB + j, rowA + nextJ, rowA + nextJ, rowB + j, rowB + nextJ);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds a lathe-profiled tire with sculpted curved sidewalls (no flat cylinder rims).
 */
function buildLatheTireGeometry(radius: number, width: number): THREE.BufferGeometry {
  const hw = width * 0.5;
  const rInner = radius * 0.65;
  const pts = [
    new THREE.Vector2(rInner, -hw * 0.88),
    new THREE.Vector2(radius * 0.86, -hw),
    new THREE.Vector2(radius, -hw * 0.78),
    new THREE.Vector2(radius, hw * 0.78),
    new THREE.Vector2(radius * 0.86, hw),
    new THREE.Vector2(rInner, hw * 0.88),
    new THREE.Vector2(rInner, -hw * 0.88),
  ];
  const geo = new THREE.LatheGeometry(pts, 28);
  geo.rotateZ(Math.PI / 2);
  geo.computeVertexNormals();
  return geo;
}

interface RigHandle {
  group: THREE.Group;
  wheels: WheelAssembly[];
  paintMaterials: THREE.MeshStandardMaterial[];
  caliperMaterials: THREE.MeshStandardMaterial[];
  headLightMaterials: THREE.MeshBasicMaterial[];
  tailLightMaterials: THREE.MeshBasicMaterial[];
  flameMeshes: THREE.Mesh[];
  dispose: () => void;
}

function createSculptedFallbackRig(initialPaint: CarPaintOption): RigHandle {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const regMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };

  const paintMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(initialPaint.hex),
        metalness: initialPaint.metalness,
        roughness: initialPaint.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.12,
      }),
      { shadowTint: 0x3b3375, rimColor: 0x38bdf8, rimStrength: 0.65 }
    )
  );

  const carbonMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: 0x1e2236, metalness: 0.2, roughness: 0.48 }),
      { shadowTint: 0x16192e, rimColor: 0x67e8f9, rimStrength: 0.35 }
    )
  );

  const glassMat = regMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x162244,
      metalness: 0.15,
      roughness: 0.08,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.88,
      envMapIntensity: 1.25,
    })
  );

  const tireMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: 0x1c1d2e, roughness: 0.82 }),
      { shadowTint: 0x101122, rimStrength: 0.2 }
    )
  );

  const rimMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.55, roughness: 0.25 }),
      { shadowTint: 0x475569, rimColor: 0x38bdf8, rimStrength: 0.45 }
    )
  );

  const caliperMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: new THREE.Color(initialPaint.caliperHex), roughness: 0.35 }),
      { shadowTint: 0x2a2550, rimStrength: 0.25 }
    )
  );

  const headMat = regMat(new THREE.MeshBasicMaterial({ color: 0xdff2ff }));
  const tailMat = regMat(new THREE.MeshBasicMaterial({ color: 0xa31624 }));

  const bodyOutlineMat = regMat(createInkOutlineMaterial(0.022, 0x0b091c, new THREE.Vector3(0, 0.55, 0), 0.25));
  const canopyOutlineMat = regMat(createInkOutlineMaterial(0.016, 0x0b091c, new THREE.Vector3(0, 0.92, 0.2), 0.25));

  const chassisGeo = regGeo(buildSculptedLoftedChassis());
  const chassis = new THREE.Mesh(chassisGeo, paintMat);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  const chassisOutline = new THREE.Mesh(chassisGeo, bodyOutlineMat);
  group.add(chassis, chassisOutline);

  const canopyGeo = regGeo(buildSculptedCanopyGeometry());
  const canopy = new THREE.Mesh(canopyGeo, glassMat);
  canopy.castShadow = true;
  const canopyOutline = new THREE.Mesh(canopyGeo, canopyOutlineMat);
  group.add(canopy, canopyOutline);

  // Curved front aerodynamic splitter via ExtrudeGeometry
  const splitterShape = new THREE.Shape();
  splitterShape.moveTo(-1.03, -0.05);
  splitterShape.quadraticCurveTo(0, -0.26, 1.03, -0.05);
  splitterShape.lineTo(0.95, 0.22);
  splitterShape.lineTo(-0.95, 0.22);
  splitterShape.closePath();
  const splitterGeo = regGeo(
    new THREE.ExtrudeGeometry(splitterShape, { depth: 0.045, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 2 })
  );
  splitterGeo.rotateX(Math.PI / 2);
  const splitter = new THREE.Mesh(splitterGeo, carbonMat);
  splitter.position.set(0, 0.16, -2.14);
  group.add(splitter);

  // Sculpted GT swan-neck rear wing
  const wingCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.02, 1.13, 2.08),
    new THREE.Vector3(-0.45, 1.19, 2.04),
    new THREE.Vector3(0, 1.21, 2.03),
    new THREE.Vector3(0.45, 1.19, 2.04),
    new THREE.Vector3(1.02, 1.13, 2.08),
  ]);
  const wingGeo = regGeo(new THREE.TubeGeometry(wingCurve, 24, 0.06, 8, false));
  wingGeo.scale(1, 0.45, 2.6);
  wingGeo.translate(0, 0.64, -3.26);
  const wing = new THREE.Mesh(wingGeo, carbonMat);
  wing.castShadow = true;
  group.add(wing);

  [-0.42, 0.42].forEach((px) => {
    const pylonCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(px, 0.78, 1.92),
      new THREE.Vector3(px, 1.0, 1.98),
      new THREE.Vector3(px, 1.16, 2.05),
    ]);
    const pylonGeo = regGeo(new THREE.TubeGeometry(pylonCurve, 10, 0.032, 6, false));
    group.add(new THREE.Mesh(pylonGeo, carbonMat));
  });

  // Crisp non-glaring anime LED blades
  const headCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.55, 0.48, -2.14),
    new THREE.Vector3(0.78, 0.51, -2.02),
  ]);
  const headGeo = regGeo(new THREE.TubeGeometry(headCurve, 8, 0.022, 6, false));
  const hlR = new THREE.Mesh(headGeo, headMat);
  const hlL = new THREE.Mesh(headGeo, headMat);
  hlL.scale.x = -1;
  group.add(hlR, hlL);

  const tailCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.76, 0.64, 2.27),
    new THREE.Vector3(0, 0.66, 2.31),
    new THREE.Vector3(0.76, 0.64, 2.27),
  ]);
  const tailGeo = regGeo(new THREE.TubeGeometry(tailCurve, 16, 0.022, 6, false));
  group.add(new THREE.Mesh(tailGeo, tailMat));

  // Nitro flames
  const flameGeo = regGeo(new THREE.ConeGeometry(0.085, 0.85, 10));
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.42);
  const flameMat = regMat(
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9, depthWrite: false })
  );
  const flameMeshes: THREE.Mesh[] = [];
  [-0.38, 0.38].forEach((fx) => {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(fx, 0.25, 2.3);
    flame.visible = false;
    group.add(flame);
    flameMeshes.push(flame);
  });

  // 4 Lathe-profiled sculpted wheels
  const wheelCoords: [number, number, number][] = [
    [-0.93, 0.36, -1.36],
    [0.93, 0.36, -1.36],
    [-0.95, 0.37, 1.38],
    [0.95, 0.37, 1.38],
  ];
  const tireGeo = regGeo(buildLatheTireGeometry(0.36, 0.3));
  const barrelGeo = regGeo(new THREE.CylinderGeometry(0.24, 0.24, 0.24, 20));
  barrelGeo.rotateZ(Math.PI / 2);
  const spokeGeo = regGeo(new THREE.BoxGeometry(0.035, 0.44, 0.038));
  const caliperGeo = regGeo(new THREE.BoxGeometry(0.08, 0.14, 0.11));

  const wheels: WheelAssembly[] = [];
  wheelCoords.forEach(([wx, wy, wz], idx) => {
    const isLeft = idx % 2 === 0;
    const isRear = idx >= 2;

    const steerPivot = new THREE.Group();
    steerPivot.position.set(wx, wy, wz);
    group.add(steerPivot);

    const caliper = new THREE.Mesh(caliperGeo, caliperMat);
    caliper.position.set(isLeft ? 0.02 : -0.02, 0.04, isRear ? -0.14 : 0.14);
    steerPivot.add(caliper);

    const spinPivot = new THREE.Group();
    steerPivot.add(spinPivot);

    const tire = new THREE.Mesh(tireGeo, tireMat);
    tire.castShadow = true;
    const barrel = new THREE.Mesh(barrelGeo, rimMat);
    spinPivot.add(tire, barrel);

    for (let s = 0; s < 5; s++) {
      const spoke = new THREE.Mesh(spokeGeo, rimMat);
      spoke.position.x = isLeft ? -0.12 : 0.12;
      spoke.rotation.x = (s / 5) * Math.PI;
      spinPivot.add(spoke);
    }

    wheels.push({ steerPivot, spinPivot, radius: 0.36 });
  });

  return {
    group,
    wheels,
    paintMaterials: [paintMat],
    caliperMaterials: [caliperMat],
    headLightMaterials: [headMat],
    tailLightMaterials: [tailMat],
    flameMeshes,
    dispose: () => {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/**
 * Converts any imported GLB supercar into an anime cel-PBR racing rig:
 * normalizes dimensions to ~4.68m facing -Z, grounds wheels at Y=0,
 * injects custom anime shader + ink contour outlines, and rigs steering/spinning wheels.
 */
function buildGlbCarRig(templateScene: THREE.Group, initialPaint: CarPaintOption): RigHandle {
  const root = new THREE.Group();
  const cloned = templateScene.clone(true);
  root.add(cloned);

  const createdMaterials: THREE.Material[] = [];
  const createdGeometries: THREE.BufferGeometry[] = [];
  const regMat = <T extends THREE.Material>(m: T): T => {
    createdMaterials.push(m);
    return m;
  };
  const regGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    createdGeometries.push(g);
    return g;
  };

  // 1. Auto-align and normalize scale & grounding
  root.updateMatrixWorld(true);
  const rawBox = new THREE.Box3().setFromObject(cloned);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  if (rawSize.x > rawSize.z * 1.15) {
    cloned.rotation.y = Math.PI / 2;
    root.updateMatrixWorld(true);
    rawBox.setFromObject(cloned);
    rawBox.getSize(rawSize);
  }

  const maxHoriz = Math.max(rawSize.x, rawSize.z, 0.001);
  const targetLen = 4.68;
  const normScale = targetLen / maxHoriz;
  cloned.scale.multiplyScalar(normScale);
  root.updateMatrixWorld(true);

  const normBox = new THREE.Box3().setFromObject(cloned);
  const normCenter = new THREE.Vector3();
  normBox.getCenter(normCenter);
  cloned.position.x -= normCenter.x;
  cloned.position.z -= normCenter.z;
  cloned.position.y -= normBox.min.y;
  root.updateMatrixWorld(true);

  // Shared anime materials for semantic groups
  const paintMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshPhysicalMaterial({
        color: new THREE.Color(initialPaint.hex),
        metalness: initialPaint.metalness,
        roughness: initialPaint.roughness,
        clearcoat: 1.0,
        clearcoatRoughness: 0.14,
        envMapIntensity: 0.9,
      }),
      { shadowTint: 0x3b3375, rimColor: 0x38bdf8, rimStrength: 0.68 }
    )
  );

  const trimMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({
        color: 0x1b1e33,
        metalness: 0.25,
        roughness: 0.52,
      }),
      { shadowTint: 0x15172c, rimColor: 0x67e8f9, rimStrength: 0.3 }
    )
  );

  const glassMat = regMat(
    new THREE.MeshPhysicalMaterial({
      color: 0x141d3d,
      metalness: 0.12,
      roughness: 0.08,
      clearcoat: 1.0,
      transparent: true,
      opacity: 0.86,
      envMapIntensity: 1.25,
    })
  );

  const tireMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: 0x1b1c2d, roughness: 0.84 }),
      { shadowTint: 0x0e0f1e, rimStrength: 0.18 }
    )
  );

  const rimMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: 0xdce6f5, metalness: 0.55, roughness: 0.26 }),
      { shadowTint: 0x475569, rimColor: 0x38bdf8, rimStrength: 0.45 }
    )
  );

  const caliperMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({
        color: new THREE.Color(initialPaint.caliperHex),
        roughness: 0.35,
      }),
      { shadowTint: 0x26214d, rimStrength: 0.3 }
    )
  );

  const tailLightMat = regMat(new THREE.MeshBasicMaterial({ color: 0xa31624 }));
  const headLightMat = regMat(new THREE.MeshBasicMaterial({ color: 0xdff2ff }));

  const paintMaterials: THREE.MeshStandardMaterial[] = [paintMat];
  const caliperMaterials: THREE.MeshStandardMaterial[] = [caliperMat];
  const headLightMaterials: THREE.MeshBasicMaterial[] = [headLightMat];
  const tailLightMaterials: THREE.MeshBasicMaterial[] = [tailLightMat];

  const tmpScale = new THREE.Vector3();
  const bodyCenterLocal = new THREE.Vector3(0, 0.55, 0);

  let matchedAnyBody = false;
  const genericMeshes: THREE.Mesh[] = [];
  const outlineAttachments: { parent: THREE.Object3D; mesh: THREE.Mesh }[] = [];

  cloned.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const origMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const meshName = (mesh.name || '').toLowerCase();
    const matName = (origMat?.name || '').toLowerCase();
    const tag = `${meshName} ${matName}`;

    // Skip shadow plane inside ferrari.glb if present
    if (tag.includes('shadow')) {
      mesh.visible = false;
      return;
    }

    if (tag.includes('glass') || tag.includes('window') || tag.includes('windshield')) {
      mesh.material = glassMat;
      return;
    }

    if (tag.includes('tail') || tag.includes('brake_light') || tag.includes('rear_light') || tag.includes('taillight')) {
      mesh.material = tailLightMat;
      return;
    }

    if (tag.includes('headlight') || tag.includes('front_light') || tag.includes('headlamp')) {
      mesh.material = headLightMat;
      return;
    }

    if (tag.includes('caliper') || tag.includes('brake')) {
      mesh.material = caliperMat;
      return;
    }

    if (tag.includes('tire') || tag.includes('tyre') || tag.includes('rubber')) {
      mesh.material = tireMat;
      return;
    }

    if (tag.includes('rim') || tag.includes('alloy') || tag.includes('chrome') || tag.includes('silver') || tag.includes('metal')) {
      mesh.material = rimMat;
      return;
    }

    if (tag.includes('body') || tag.includes('paint') || tag.includes('chassis') || tag.includes('carpaint')) {
      matchedAnyBody = true;
      mesh.material = paintMat;
      mesh.getWorldScale(tmpScale);
      const localThickness = 0.016 / Math.max(tmpScale.x, 0.001);
      const outlineMat = regMat(createInkOutlineMaterial(localThickness, 0x0b091c, bodyCenterLocal, 0.2));
      const outlineMesh = new THREE.Mesh(mesh.geometry, outlineMat);
      outlineMesh.position.copy(mesh.position);
      outlineMesh.rotation.copy(mesh.rotation);
      outlineMesh.scale.copy(mesh.scale);
      if (mesh.parent) {
        outlineAttachments.push({ parent: mesh.parent, mesh: outlineMesh });
      }
      return;
    }

    if (tag.includes('trim') || tag.includes('carbon') || tag.includes('interior') || tag.includes('grille') || tag.includes('leather') || tag.includes('details') || tag.includes('wheel')) {
      mesh.material = trimMat;
      return;
    }

    genericMeshes.push(mesh);
  });

  // For custom user GLBs with arbitrary material names: convert generic meshes cleanly to anime cel-PBR
  if (!matchedAnyBody && genericMeshes.length > 0) {
    let largestMesh: THREE.Mesh | null = null;
    let largestVol = -1;
    const tmpBox = new THREE.Box3();
    const tmpSz = new THREE.Vector3();

    genericMeshes.forEach((m) => {
      tmpBox.setFromObject(m);
      tmpBox.getSize(tmpSz);
      const vol = tmpSz.x * tmpSz.y * tmpSz.z;
      if (vol > largestVol) {
        largestVol = vol;
        largestMesh = m;
      }
    });

    genericMeshes.forEach((m) => {
      const orig = (Array.isArray(m.material) ? m.material[0] : m.material) as THREE.MeshStandardMaterial | undefined;
      if (m === largestMesh) {
        m.material = paintMat;
      } else if (orig && orig.isMeshStandardMaterial) {
        const clonedStd = regMat(orig.clone());
        applyAnimeToonShader(clonedStd, { shadowTint: 0x322b66, rimColor: 0x38bdf8, rimStrength: 0.45 });
        m.material = clonedStd;
      } else {
        m.material = trimMat;
      }
    });
  } else {
    genericMeshes.forEach((m) => {
      m.material = trimMat;
    });
  }

  // Attach outlines after traversal
  outlineAttachments.forEach(({ parent, mesh }) => {
    parent.add(mesh);
  });

  // 2. Rig 4 wheels cleanly via world-preserved Object3D.attach
  const wheelCandidates: THREE.Object3D[] = [];
  const exactWheelNames = ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr'];
  exactWheelNames.forEach((name) => {
    const found = cloned.getObjectByName(name);
    if (found) wheelCandidates.push(found);
  });

  if (wheelCandidates.length < 4) {
    wheelCandidates.length = 0;
    cloned.traverse((obj) => {
      if (wheelCandidates.length >= 4) return;
      const n = obj.name.toLowerCase();
      if (
        (n.includes('wheel') || n.includes('tire') || n.includes('tyre')) &&
        !n.includes('steering') &&
        obj !== cloned
      ) {
        // Avoid nested child if parent already picked
        const hasPickedAncestor = wheelCandidates.some((c) => {
          let p = obj.parent;
          while (p) {
            if (p === c) return true;
            p = p.parent;
          }
          return false;
        });
        if (!hasPickedAncestor) {
          wheelCandidates.push(obj);
        }
      }
    });
  }

  const wheels: WheelAssembly[] = [];
  const wBox = new THREE.Box3();
  const wCenter = new THREE.Vector3();
  const wSize = new THREE.Vector3();

  // Sort wheels front-to-back then left-to-right so indices 0,1 are front!
  const wheelEntries = wheelCandidates.map((node) => {
    root.updateMatrixWorld(true);
    wBox.setFromObject(node);
    wBox.getCenter(wCenter);
    wBox.getSize(wSize);
    return {
      node,
      center: wCenter.clone(),
      radius: Math.max(wSize.y * 0.5, 0.28),
    };
  });
  wheelEntries.sort((a, b) => a.center.z - b.center.z || a.center.x - b.center.x);

  wheelEntries.forEach((entry) => {
    const steerPivot = new THREE.Group();
    steerPivot.position.copy(entry.center);
    root.add(steerPivot);

    const spinPivot = new THREE.Group();
    steerPivot.add(spinPivot);
    root.updateMatrixWorld(true);
    spinPivot.attach(entry.node);

    wheels.push({ steerPivot, spinPivot, radius: entry.radius });
  });

  // 3. Attach non-glaring anime nitro exhaust flame cones at rear diffuser height
  const flameGeo = regGeo(new THREE.ConeGeometry(0.085, 0.85, 10));
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.42);
  const flameMat = regMat(
    new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.9, depthWrite: false })
  );
  const flameMeshes: THREE.Mesh[] = [];
  [-0.42, 0.42].forEach((fx) => {
    const flame = new THREE.Mesh(flameGeo, flameMat);
    flame.position.set(fx, 0.25, 2.25);
    flame.visible = false;
    root.add(flame);
    flameMeshes.push(flame);
  });

  return {
    group: root,
    wheels,
    paintMaterials,
    caliperMaterials,
    headLightMaterials,
    tailLightMaterials,
    flameMeshes,
    dispose: () => {
      createdGeometries.forEach((g) => g.dispose());
      createdMaterials.forEach((m) => m.dispose());
    },
  };
}

export function createGtCarModel(
  initialPaint: CarPaintOption,
  textures: ProceduralTextureSet,
  _withHeadlightSpot: boolean,
  onDefaultGlbReady?: () => void
): GtCarModel {
  const root = new THREE.Group();
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  let currentPaint = initialPaint;
  let disposed = false;

  // Soft cool-indigo ground contact shadow
  const shadowGeo = new THREE.PlaneGeometry(3.2, 5.7);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: textures.contactShadowMap,
    transparent: true,
    depthWrite: false,
    opacity: 0.88,
  });
  const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.03;
  root.add(contactShadow);

  // Start immediately with sculpted compound-curved lofted GT rig (zero primitive blocks)
  let activeRig: RigHandle = createSculptedFallbackRig(currentPaint);
  bodyGroup.add(activeRig.group);

  const swapRig = (newRig: RigHandle) => {
    if (disposed) {
      newRig.dispose();
      return;
    }
    bodyGroup.remove(activeRig.group);
    activeRig.dispose();
    activeRig = newRig;
    bodyGroup.add(activeRig.group);
  };

  // Load real Ferrari 3D GLB supercar asynchronously and upgrade seamlessly
  loadDefaultSupercarTemplate()
    .then((template) => {
      if (disposed) return;
      const glbRig = buildGlbCarRig(template, currentPaint);
      swapRig(glbRig);
      onDefaultGlbReady?.();
    })
    .catch(() => {
      // Sculpted spline-lofted GT rig remains active gracefully
    });

  let currentRoll = 0;
  let currentPitch = 0;
  let currentSteerVis = 0;

  return {
    root,
    bodyGroup,
    get wheels() {
      return activeRig.wheels;
    },
    headlightSpot: null,
    setPaint: (paint: CarPaintOption) => {
      currentPaint = paint;
      activeRig.paintMaterials.forEach((m) => {
        m.color.set(paint.hex);
        m.metalness = paint.metalness;
        m.roughness = paint.roughness;
      });
      activeRig.caliperMaterials.forEach((m) => {
        m.color.set(paint.caliperHex);
      });
    },
    equipCustomGlb: async (file: File) => {
      const loader = getGltfLoader();
      const buffer = await file.arrayBuffer();
      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        loader.parse(buffer, '', resolve, reject);
      });
      const customRig = buildGlbCarRig(gltf.scene, currentPaint);
      swapRig(customRig);
    },
    updateVisuals: ({
      speedMs,
      steerAngle,
      braking,
      boosting,
      lateralAccel,
      longitudinalAccel,
      crashPitch = 0,
      crashRoll = 0,
      crashFlash = 0,
      dt,
      elapsed,
    }) => {
      currentSteerVis = THREE.MathUtils.damp(currentSteerVis, steerAngle * 0.72, 14, dt);
      const wheels = activeRig.wheels;

      if (wheels.length >= 2) {
        wheels[0].steerPivot.rotation.y = currentSteerVis;
        wheels[1].steerPivot.rotation.y = currentSteerVis;
      }

      for (let i = 0; i < wheels.length; i++) {
        const angularVel = -speedMs / Math.max(wheels[i].radius, 0.25);
        wheels[i].spinPivot.rotation.x += angularVel * dt;
      }

      const targetRoll = THREE.MathUtils.clamp(-lateralAccel * 0.0022, -0.075, 0.075);
      const targetPitch = THREE.MathUtils.clamp(longitudinalAccel * 0.0014, -0.045, 0.045);
      currentRoll = THREE.MathUtils.damp(currentRoll, targetRoll, 10, dt);
      currentPitch = THREE.MathUtils.damp(currentPitch, targetPitch, 10, dt);
      bodyGroup.rotation.z = currentRoll + crashRoll;
      bodyGroup.rotation.x = currentPitch + crashPitch;
      bodyGroup.position.y = Math.sin(elapsed * 22) * Math.min(Math.abs(speedMs) * 0.00018, 0.008);

      const flickerDim = crashFlash > 0 && Math.sin(elapsed * 58) > 0.15;
      activeRig.headLightMaterials.forEach((m) => {
        m.color.setHex(flickerDim ? 0x3b4863 : 0xdff2ff);
      });
      activeRig.tailLightMaterials.forEach((m) => {
        m.color.setHex(flickerDim ? 0x380c12 : braking ? 0xff2b3a : 0xa31624);
      });

      activeRig.flameMeshes.forEach((flame, i) => {
        flame.visible = boosting;
        if (boosting) {
          const pulse = 0.85 + 0.35 * Math.sin(elapsed * 55 + i * 2.1);
          flame.scale.set(1.0, 1.0, pulse);
        }
      });
    },
    dispose: () => {
      disposed = true;
      shadowGeo.dispose();
      shadowMat.dispose();
      activeRig.dispose();
    },
  };
}
