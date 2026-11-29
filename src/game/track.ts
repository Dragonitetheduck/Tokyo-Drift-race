import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { ProceduralTextureSet } from './textures';
import { TimeOfDay } from './types';
import { applyAnimeToonShader } from './animeShader';

export interface TrackSample {
  t: number;
  point: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
}

export interface CircuitTrack {
  group: THREE.Group;
  curve: THREE.CatmullRomCurve3;
  samples: TrackSample[];
  totalLength: number;
  roadHalfWidth: number;
  barrierHalfWidth: number;
  svgPathPoints: { x: number; y: number }[];
  getClosestSample: (x: number, z: number, hintIndex?: number) => {
    index: number;
    t: number;
    distanceFromCenter: number;
    signedLateral: number;
    point: THREE.Vector3;
    tangent: THREE.Vector3;
    right: THREE.Vector3;
  };
  setCountdownLights: (stage: number) => void;
  setTimeOfDay: (preset: TimeOfDay) => void;
  notifyWallImpact: (sampleIndex: number, side: -1 | 1, intensity: number) => void;
  updateAnimation: (elapsed: number) => void;
  updateReflectorSize: (width: number, height: number) => void;
  dispose: () => void;
}

const SAMPLE_COUNT = 600;
const ROAD_HALF_WIDTH = 5.5; // Narrow authentic alleyway racing corridor (11m drivable width)
const CURB_WIDTH = 0.45;
const BARRIER_HALF_WIDTH = 5.85;
const SIDEWALK_OUTER = 7.6;

function createChamferedPolygonShape(
  width: number,
  depth: number,
  chamfer: number,
  wingMode: 'oct' | 'lshape' | 'hex'
): THREE.Shape {
  const hw = width * 0.5;
  const hd = depth * 0.5;
  const c = Math.min(chamfer, hw * 0.45, hd * 0.45);
  const s = new THREE.Shape();

  if (wingMode === 'lshape') {
    s.moveTo(-hw + c, -hd);
    s.lineTo(hw - c, -hd);
    s.lineTo(hw, -hd + c);
    s.lineTo(hw, 0);
    s.lineTo(0, 0);
    s.lineTo(0, hd - c);
    s.lineTo(-c, hd);
    s.lineTo(-hw + c, hd);
    s.lineTo(-hw, hd - c);
    s.lineTo(-hw, -hd + c);
    s.closePath();
    return s;
  }

  if (wingMode === 'hex') {
    s.moveTo(-hw * 0.65, -hd);
    s.lineTo(hw * 0.65, -hd);
    s.lineTo(hw, 0);
    s.lineTo(hw * 0.65, hd);
    s.lineTo(-hw * 0.65, hd);
    s.lineTo(-hw, 0);
    s.closePath();
    return s;
  }

  s.moveTo(-hw + c, -hd);
  s.lineTo(hw - c, -hd);
  s.lineTo(hw, -hd + c);
  s.lineTo(hw, hd - c);
  s.lineTo(hw - c, hd);
  s.lineTo(-hw + c, hd);
  s.lineTo(-hw, hd - c);
  s.lineTo(-hw, -hd + c);
  s.closePath();
  return s;
}

function createPitchedRoofGeometry(width: number, depth: number, peakHeight: number): THREE.BufferGeometry {
  const hw = width * 0.53;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, 0);
  shape.lineTo(hw, 0);
  shape.lineTo(0, peakHeight);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: depth * 1.05,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  geo.translate(0, 0, -(depth * 1.05) * 0.5);
  return geo;
}

function createAwningGeometry(width: number, projDepth: number, dropH: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, dropH);
  shape.lineTo(projDepth, 0);
  shape.lineTo(projDepth, -0.14);
  shape.lineTo(0, dropH - 0.16);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: width,
    bevelEnabled: false,
  });
  geo.translate(0, 0, -width * 0.5);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

function createLanternGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.0, -0.28),
    new THREE.Vector2(0.1, -0.24),
    new THREE.Vector2(0.19, -0.1),
    new THREE.Vector2(0.21, 0.0),
    new THREE.Vector2(0.19, 0.1),
    new THREE.Vector2(0.1, 0.24),
    new THREE.Vector2(0.0, 0.28),
  ];
  return new THREE.LatheGeometry(pts, 12);
}

function createJerseyBarrierGeometry(length = 2.25): THREE.BufferGeometry {
  const profile = new THREE.Shape();
  profile.moveTo(-0.31, 0);
  profile.lineTo(0.31, 0);
  profile.lineTo(0.28, 0.18);
  profile.lineTo(0.16, 0.34);
  profile.lineTo(0.11, 0.92);
  profile.lineTo(-0.11, 0.92);
  profile.lineTo(-0.16, 0.34);
  profile.lineTo(-0.28, 0.18);
  profile.closePath();

  const geo = new THREE.ExtrudeGeometry(profile, {
    depth: length,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.025,
    bevelSegments: 1,
  });
  geo.translate(0, 0, -length * 0.5);
  // Rotate so length spans along local X and narrow profile thickness faces Z
  geo.rotateY(Math.PI / 2);
  return geo;
}

function createTrafficConeGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.24, 0.0),
    new THREE.Vector2(0.24, 0.05),
    new THREE.Vector2(0.145, 0.07),
    new THREE.Vector2(0.04, 0.68),
    new THREE.Vector2(0.0, 0.68),
  ];
  return new THREE.LatheGeometry(pts, 12);
}

const WET_ROAD_FRAGMENT_COMMON = /* glsl */ `
  float hash12( vec2 p ) {
    vec3 p3 = fract( vec3( p.xyx ) * 0.1031 );
    p3 += dot( p3, p3.yzx + 33.33 );
    return fract( ( p3.x + p3.y ) * p3.z );
  }

  float noise2D( vec2 p ) {
    vec2 i = floor( p );
    vec2 f = fract( p );
    vec2 u = f * f * ( 3.0 - 2.0 * f );
    float a = hash12( i );
    float b = hash12( i + vec2( 1.0, 0.0 ) );
    float c = hash12( i + vec2( 0.0, 1.0 ) );
    float d = hash12( i + vec2( 1.0, 1.0 ) );
    return mix( mix( a, b, u.x ), mix( c, d, u.x ), u.y );
  }

  float fbm2D( vec2 p ) {
    float v = 0.0;
    float a = 0.5;
    for ( int i = 0; i < 3; i++ ) {
      v += a * noise2D( p );
      p = p * 2.03 + vec2( 17.1, 31.7 );
      a *= 0.5;
    }
    return v;
  }

  // Scattered small puddle pockets (~15% coverage) + darkened wet meniscus rim around each puddle
  vec2 computeSmallPuddles( vec2 worldXZ, float roadUvX ) {
    vec2 warp = vec2(
      fbm2D( worldXZ * 0.44 + vec2( 3.1, 7.4 ) ),
      fbm2D( worldXZ * 0.44 + vec2( 11.8, 2.9 ) )
    ) * 1.1;
    float largeSpots = fbm2D( worldXZ * 0.54 + warp ) / 0.875;
    float microSpots = fbm2D( worldXZ * 1.22 - warp * 0.5 ) / 0.875;
    float gutterPool = smoothstep( 0.065, 0.015, min( roadUvX, 1.0 - roadUvX ) ) * 0.11;
    float field = largeSpots * 0.68 + microSpots * 0.32 + gutterPool;
    float puddle = smoothstep( 0.67, 0.74, field );
    float rim = smoothstep( 0.62, 0.67, field ) * ( 1.0 - puddle );
    return vec2( puddle, rim );
  }

  // Tiny sparse micro water beads on damp asphalt (subtle wet darkening + micro normal distort, no white polka dots)
  vec3 computeSmallDroplets( vec2 worldXZ, float camDist ) {
    float distFade = smoothstep( 18.0, 2.5, camDist );
    if ( distFade <= 0.01 ) return vec3( 0.0 );

    vec2 accNorm = vec2( 0.0 );
    float beadMask = 0.0;

    for ( int i = 0; i < 2; i++ ) {
      float scale = i == 0 ? 14.0 : 24.0;
      vec2 grid = worldXZ * scale + vec2( float( i ) * 17.3, float( i ) * 29.1 );
      vec2 cell = floor( grid );
      vec2 f = fract( grid );
      float s1 = hash12( cell );
      if ( s1 > 0.72 ) {
        float s2 = hash12( cell + vec2( 13.7, 5.9 ) );
        vec2 center = vec2( 0.22 + 0.56 * s1, 0.22 + 0.56 * s2 );
        float rad = mix( 0.045, 0.085, hash12( cell + 41.2 ) );
        vec2 d = f - center;
        float dist = length( d );
        if ( dist < rad ) {
          float h = sqrt( max( 0.0, 1.0 - ( dist / rad ) * ( dist / rad ) ) );
          accNorm += ( d / max( rad, 0.001 ) ) * ( 1.0 - h * 0.3 );
          beadMask += h * ( 0.55 + 0.45 * s2 );
        }
      }
    }
    return vec3( accNorm * distFade, clamp( beadMask * distFade, 0.0, 1.0 ) );
  }

  // Subtle anisotropic liquid sheen glimmers along damp asphalt grain
  float computeWaterGlimmers( vec2 worldXZ, float t, float fresnel ) {
    float w1 = noise2D( worldXZ * vec2( 16.0, 6.5 ) + vec2( t * 0.18, -t * 0.14 ) );
    float w2 = noise2D( worldXZ * vec2( 28.0, 22.0 ) + vec2( -t * 0.22, t * 0.16 ) );
    float sparkle = pow( clamp( w1 * w2 * 1.45, 0.0, 1.0 ), 8.0 );
    return sparkle * ( 0.25 + 0.75 * fresnel );
  }

  // Subtle tiny circular raindrop splash ripples strictly inside small puddles
  vec3 computeRainRipples( vec2 worldXZ, float t ) {
    vec2 accNorm = vec2( 0.0 );
    float ringGlow = 0.0;
    for ( int i = 0; i < 2; i++ ) {
      float scale = i == 0 ? 2.8 : 4.6;
      vec2 grid = worldXZ * scale + vec2( float( i ) * 5.7, float( i ) * 9.3 );
      vec2 cell = floor( grid );
      vec2 f = fract( grid );
      float seed = hash12( cell );
      vec2 center = vec2( 0.24 + 0.52 * seed, 0.24 + 0.52 * hash12( cell + 19.3 ) );
      float phase = fract( t * ( 0.9 + 0.35 * seed ) + seed * 6.283 );
      float radius = phase * 0.42;
      vec2 d = f - center;
      float dist = length( d );
      float ring = exp( -pow( ( dist - radius ) * 46.0, 2.0 ) ) * ( 1.0 - phase );
      vec2 dir = dist > 0.001 ? d / dist : vec2( 0.0 );
      accNorm += dir * ring * sin( ( dist - radius ) * 72.0 );
      ringGlow += ring;
    }
    return vec3( accNorm, clamp( ringGlow, 0.0, 1.0 ) );
  }
`;

export function createCircuitTrack(
  textures: ProceduralTextureSet,
  enablePlanarReflector = true,
  initialWidth = 1280,
  initialHeight = 720
): CircuitTrack {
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

  // Level urban street circuit (y = 0) so planar wet-street reflections stay 100% flush across the entire loop
  const controlPoints = [
    new THREE.Vector3(0, 0.0, 62),
    new THREE.Vector3(0, 0.0, -56),
    new THREE.Vector3(26, 0.0, -138),
    new THREE.Vector3(102, 0.0, -168),
    new THREE.Vector3(182, 0.0, -126),
    new THREE.Vector3(212, 0.0, -38),
    new THREE.Vector3(182, 0.0, 42),
    new THREE.Vector3(118, 0.0, 60),
    new THREE.Vector3(124, 0.0, 134),
    new THREE.Vector3(68, 0.0, 182),
    new THREE.Vector3(8, 0.0, 152),
  ];

  const curve = new THREE.CatmullRomCurve3(controlPoints, true, 'catmullrom', 0.48);
  const totalLength = curve.getLength();

  const samples: TrackSample[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const t = i / SAMPLE_COUNT;
    const point = curve.getPointAt(t);
    const tangent = curve.getTangentAt(t).normalize();
    const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
    samples.push({ t, point, tangent, right });
  }

  let minX = Infinity,
    maxX = -Infinity,
    minZ = Infinity,
    maxZ = -Infinity;
  for (let i = 0; i < SAMPLE_COUNT; i += 4) {
    const p = samples[i].point;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const span = Math.max(maxX - minX, maxZ - minZ) || 1;
  const pad = 12;
  const svgSize = 140;
  const svgPathPoints: { x: number; y: number }[] = [];
  for (let i = 0; i < SAMPLE_COUNT; i += 4) {
    const p = samples[i].point;
    svgPathPoints.push({
      x: pad + ((p.x - minX) / span) * (svgSize - pad * 2),
      y: pad + ((p.z - minZ) / span) * (svgSize - pad * 2),
    });
  }

  // Select safe, collision-free intersecting cross-street slots around the circuit
  interface IntersectionBranch {
    sampleIndex: number;
    side: -1 | 1;
    halfGapSamples: number;
    mouthOrigin: THREE.Vector3;
    dir: THREE.Vector3;
    tangent: THREE.Vector3;
  }

  const circularSampleDist = (a: number, b: number) => {
    const d = Math.abs(a - b);
    return Math.min(d, SAMPLE_COUNT - d);
  };

  const protectedMarkers = [58, 66, 74, 365, 373, 381];
  const candidateSpecs: { idx: number; side: -1 | 1 }[] = [
    { idx: 34, side: -1 },
    { idx: 34, side: 1 },
    { idx: 92, side: -1 },
    { idx: 128, side: 1 },
    { idx: 170, side: -1 },
    { idx: 208, side: 1 },
    { idx: 252, side: -1 },
    { idx: 252, side: 1 },
    { idx: 296, side: -1 },
    { idx: 338, side: 1 },
    { idx: 410, side: -1 },
    { idx: 454, side: 1 },
    { idx: 500, side: -1 },
    { idx: 548, side: 1 },
  ];

  const intersections: IntersectionBranch[] = [];
  for (const cand of candidateSpecs) {
    if (cand.idx < 22 || cand.idx > SAMPLE_COUNT - 22) continue;
    if (protectedMarkers.some((m) => circularSampleDist(cand.idx, m) <= 5)) continue;

    const s = samples[cand.idx];
    const dir = s.right.clone().multiplyScalar(cand.side);
    const mouthOrigin = s.point.clone().addScaledVector(s.right, cand.side * ROAD_HALF_WIDTH);

    // Ensure the 38m cross street never intersects or clips another loop of the closed circuit
    let safe = true;
    for (const distOut of [10, 18, 26, 34, 42]) {
      const px = mouthOrigin.x + dir.x * distOut;
      const pz = mouthOrigin.z + dir.z * distOut;
      for (let k = 0; k < SAMPLE_COUNT; k += 2) {
        if (circularSampleDist(k, cand.idx) <= 16) continue;
        const sp = samples[k].point;
        if ((px - sp.x) ** 2 + (pz - sp.z) ** 2 < 21 * 21) {
          safe = false;
          break;
        }
      }
      if (!safe) break;
    }
    if (!safe) continue;

    const tooCloseSameSide = intersections.some(
      (b) => b.side === cand.side && b.mouthOrigin.distanceToSquared(mouthOrigin) < 22 * 22
    );
    if (tooCloseSameSide) continue;

    intersections.push({
      sampleIndex: cand.idx,
      side: cand.side,
      halfGapSamples: 3,
      mouthOrigin,
      dir,
      tangent: s.tangent.clone(),
    });
  }

  const isIntersectionQuad = (quadIdx: number, side: -1 | 1) =>
    intersections.some(
      (b) => b.side === side && quadIdx >= b.sampleIndex - b.halfGapSamples && quadIdx < b.sampleIndex + b.halfGapSamples
    );

  const isIntersectionSample = (sampleIdx: number, side: -1 | 1, extraMargin = 0) =>
    intersections.some(
      (b) => b.side === side && circularSampleDist(sampleIdx, b.sampleIndex) <= b.halfGapSamples + extraMargin
    );

  const buildRibbonGeometry = (
    offsetInner: number,
    offsetOuter: number,
    yOffset: number,
    vScale: number,
    skipQuad?: (i: number) => boolean
  ): THREE.BufferGeometry => {
    const vertCount = (SAMPLE_COUNT + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let i = 0; i <= SAMPLE_COUNT; i++) {
      const s = samples[i % SAMPLE_COUNT];
      const v = (i / SAMPLE_COUNT) * vScale;

      const pInner = s.point.clone().addScaledVector(s.right, offsetInner);
      const pOuter = s.point.clone().addScaledVector(s.right, offsetOuter);

      const baseIdx = i * 2;
      positions[baseIdx * 3] = pInner.x;
      positions[baseIdx * 3 + 1] = pInner.y + yOffset;
      positions[baseIdx * 3 + 2] = pInner.z;

      positions[(baseIdx + 1) * 3] = pOuter.x;
      positions[(baseIdx + 1) * 3 + 1] = pOuter.y + yOffset;
      positions[(baseIdx + 1) * 3 + 2] = pOuter.z;

      normals[baseIdx * 3] = 0;
      normals[baseIdx * 3 + 1] = 1;
      normals[baseIdx * 3 + 2] = 0;
      normals[(baseIdx + 1) * 3] = 0;
      normals[(baseIdx + 1) * 3 + 1] = 1;
      normals[(baseIdx + 1) * 3 + 2] = 0;

      uvs[baseIdx * 2] = 0;
      uvs[baseIdx * 2 + 1] = v;
      uvs[(baseIdx + 1) * 2] = 1;
      uvs[(baseIdx + 1) * 2 + 1] = v;

      if (i < SAMPLE_COUNT && !skipQuad?.(i)) {
        const a = baseIdx;
        const b = baseIdx + 1;
        const c = baseIdx + 2;
        const d = baseIdx + 3;
        // Winding (a, b, c) and (b, d, c) gives +Y upward-facing normals across the track ribbon
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return regGeo(geo);
  };

  // 1. Wet Asphalt with Painted Street Designs, Small Puddles, Water Glimmers & Small Droplets
  // Merge main circuit + every crossroad branch into one unified road geometry so crossroads
  // share the exact same wet asphalt, road markings, puddle reflections, glimmers, and droplets!
  const asphaltRepeats = Math.round(totalLength / 16);
  const mainRoadGeo = buildRibbonGeometry(-ROAD_HALF_WIDTH, ROAD_HALF_WIDTH, 0.0, asphaltRepeats);

  const appendCrossroadRoads = (baseGeo: THREE.BufferGeometry): THREE.BufferGeometry => {
    const basePos = baseGeo.getAttribute('position') as THREE.BufferAttribute;
    const baseNorm = baseGeo.getAttribute('normal') as THREE.BufferAttribute;
    const baseUv = baseGeo.getAttribute('uv') as THREE.BufferAttribute;
    const baseIdx = baseGeo.getIndex()!;

    const crossSegs = 10;
    const crossLen = 42.0;
    const crossRepeats = crossLen / 16.0;
    const vertsPerBranch = (crossSegs + 1) * 2;
    const trisPerBranch = crossSegs * 6;

    const totalVerts = basePos.count + intersections.length * vertsPerBranch;
    const totalIdx = baseIdx.count + intersections.length * trisPerBranch;

    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const indices = new Uint32Array(totalIdx);

    positions.set(basePos.array as Float32Array, 0);
    normals.set(baseNorm.array as Float32Array, 0);
    uvs.set(baseUv.array as Float32Array, 0);
    for (let k = 0; k < baseIdx.count; k++) {
      indices[k] = baseIdx.getX(k);
    }

    let vCursor = basePos.count;
    let iCursor = baseIdx.count;

    for (const branch of intersections) {
      const baseV = vCursor;
      const perp = branch.tangent;
      const dir = branch.dir;
      const origin = branch.mouthOrigin;

      // Determine winding sign so triangle normals always point +Y upward regardless of left/right side
      const p0x = origin.x - perp.x * ROAD_HALF_WIDTH;
      const p0z = origin.z - perp.z * ROAD_HALF_WIDTH;
      const p1x = origin.x + perp.x * ROAD_HALF_WIDTH;
      const p1z = origin.z + perp.z * ROAD_HALF_WIDTH;
      const p2x = p0x + dir.x * (crossLen / crossSegs);
      const p2z = p0z + dir.z * (crossLen / crossSegs);
      const ny = (p1z - p0z) * (p2x - p0x) - (p1x - p0x) * (p2z - p0z);
      const flipWinding = ny < 0;

      for (let s = 0; s <= crossSegs; s++) {
        const frac = s / crossSegs;
        const dist = frac * crossLen;
        const vCoord = frac * crossRepeats;

        const cx = origin.x + dir.x * dist;
        const cz = origin.z + dir.z * dist;

        const lx = cx - perp.x * ROAD_HALF_WIDTH;
        const lz = cz - perp.z * ROAD_HALF_WIDTH;
        const rx = cx + perp.x * ROAD_HALF_WIDTH;
        const rz = cz + perp.z * ROAD_HALF_WIDTH;

        positions[vCursor * 3] = lx;
        positions[vCursor * 3 + 1] = 0.0;
        positions[vCursor * 3 + 2] = lz;
        normals[vCursor * 3 + 1] = 1;
        uvs[vCursor * 2] = 0;
        uvs[vCursor * 2 + 1] = vCoord;
        vCursor++;

        positions[vCursor * 3] = rx;
        positions[vCursor * 3 + 1] = 0.0;
        positions[vCursor * 3 + 2] = rz;
        normals[vCursor * 3 + 1] = 1;
        uvs[vCursor * 2] = 1;
        uvs[vCursor * 2 + 1] = vCoord;
        vCursor++;
      }

      for (let s = 0; s < crossSegs; s++) {
        const a = baseV + s * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        if (!flipWinding) {
          indices[iCursor++] = a;
          indices[iCursor++] = b;
          indices[iCursor++] = c;
          indices[iCursor++] = b;
          indices[iCursor++] = d;
          indices[iCursor++] = c;
        } else {
          indices[iCursor++] = a;
          indices[iCursor++] = c;
          indices[iCursor++] = b;
          indices[iCursor++] = b;
          indices[iCursor++] = c;
          indices[iCursor++] = d;
        }
      }
    }

    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    merged.setIndex(new THREE.BufferAttribute(indices, 1));
    return regGeo(merged);
  };

  const roadGeo = appendCrossroadRoads(mainRoadGeo);

  let roadReflector: Reflector | null = null;
  let roadTimeUniform: { value: number };
  let roadFogColorUniform: { value: THREE.Color };
  let roadFogDensityUniform: { value: number };
  let roadPuddleBoostUniform: { value: number };
  let roadRainStrengthUniform: { value: number };

  if (enablePlanarReflector) {
    const reflGeo = regGeo(roadGeo.clone());
    reflGeo.rotateX(Math.PI / 2);

    const wetRoadShader = {
      name: 'WetAlleyReflectorShader',
      uniforms: {
        color: { value: new THREE.Color(0xffffff) },
        tDiffuse: { value: null },
        textureMatrix: { value: new THREE.Matrix4() },
        tAsphalt: { value: textures.asphaltMap },
        uTime: { value: 0 },
        uFogColor: { value: new THREE.Color(0x060911) },
        uFogDensity: { value: 0.0021 },
        uPuddleBoost: { value: 1.0 },
        uRainStrength: { value: 0.9 },
      },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix;
        varying vec4 vUv;
        varying vec2 vRoadUv;
        varying vec3 vWorldPos;
        void main() {
          vUv = textureMatrix * vec4( position, 1.0 );
          vRoadUv = uv;
          vec4 worldPosition = modelMatrix * vec4( position, 1.0 );
          vWorldPos = worldPosition.xyz;
          gl_Position = projectionMatrix * viewMatrix * worldPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform sampler2D tAsphalt;
        uniform float uTime;
        uniform vec3 uFogColor;
        uniform float uFogDensity;
        uniform float uPuddleBoost;
        uniform float uRainStrength;
        varying vec4 vUv;
        varying vec2 vRoadUv;
        varying vec3 vWorldPos;

        ${WET_ROAD_FRAGMENT_COMMON}

        void main() {
          vec3 asphalt = texture2D( tAsphalt, vRoadUv ).rgb;
          float camDist = length( cameraPosition - vWorldPos );
          vec3 viewDir = normalize( cameraPosition - vWorldPos );
          float fresnel = pow( 1.0 - clamp( viewDir.y, 0.0, 1.0 ), 2.2 );

          // Coarse micro-asphalt aggregate grit outside puddles
          float microGrit = noise2D( vWorldPos.xz * 26.0 ) * 0.55 + noise2D( vWorldPos.xz * 54.0 ) * 0.45;
          vec2 puddleData = computeSmallPuddles( vWorldPos.xz, vRoadUv.x );
          float puddleMask = puddleData.x;
          float puddleRim = puddleData.y;

          // Raindrop ripples inside small puddles + small beaded water droplets on asphalt
          vec3 ripples = computeRainRipples( vWorldPos.xz, uTime );
          vec3 droplets = computeSmallDroplets( vWorldPos.xz, camDist );
          float glimmers = computeWaterGlimmers( vWorldPos.xz, uTime, fresnel );

          vec4 projUv = vUv;
          vec2 distort =
            ripples.xy * ( 0.036 * puddleMask + 0.005 ) +
            droplets.xy * ( 0.022 * ( 1.0 - puddleMask ) ) +
            vec2( ( microGrit - 0.5 ) * 0.015 * ( 1.0 - puddleMask * 0.88 ) );
          projUv.xy += distort * projUv.w;

          vec3 refl = texture2DProj( tDiffuse, projUv ).rgb;

          // Textured asphalt outside puddles, darkened wet rim, smooth dark water pool inside small puddles
          float gritShade = mix( 0.92, 1.26, microGrit );
          vec3 dampAsphalt = asphalt * mix( gritShade, 0.38, puddleMask ) * ( 1.0 - puddleRim * 0.38 ) * ( 1.0 - droplets.z * 0.16 * ( 1.0 - puddleMask ) );

          // Subtle alley neon bounce near curb shoulders only
          float edgeProx = smoothstep( 0.45, 0.98, abs( vRoadUv.x - 0.5 ) * 2.0 );
          float neonPhase = sin( vRoadUv.y * 0.62 ) * 0.5 + 0.5;
          vec3 shopBounce = mix( vec3( 0.98, 0.24, 0.46 ), vec3( 0.14, 0.82, 1.0 ), neonPhase );
          dampAsphalt += shopBounce * ( 0.015 + edgeProx * 0.08 ) * ( 0.4 + 0.6 * fresnel );

          // Mirror reflections focused cleanly inside the small puddles; crisp textured asphalt outside!
          float reflAmount = clamp(
            mix( 0.02 + fresnel * 0.055, 0.78 + fresnel * 0.18, puddleMask ) * uPuddleBoost,
            0.0,
            0.92
          );
          vec3 col = mix( dampAsphalt, refl * 1.25, reflAmount );

          // Subtle liquid neon water glimmers & micro droplet specular catchlights (reflection-tinted, never white polka dots)
          vec3 glimmerTint = max( refl * 0.85, shopBounce * 0.28 );
          col += glimmerTint * glimmers * ( 0.45 + 0.55 * ( 1.0 - puddleMask ) ) * uRainStrength;
          col += mix( refl * 0.65, shopBounce * 0.32, 0.35 ) * droplets.z * ( 1.0 - puddleMask ) * 0.55 * uRainStrength;

          // Thin raindrop ripple rings strictly inside the small puddles
          col += mix( vec3( 0.35, 0.75, 0.95 ), refl, 0.55 ) * ripples.z * puddleMask * 0.28 * uRainStrength;

          float fogFactor = 1.0 - exp( -uFogDensity * uFogDensity * camDist * camDist );
          col = mix( col, uFogColor, clamp( fogFactor, 0.0, 1.0 ) );

          gl_FragColor = vec4( col, 1.0 );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    };

    roadReflector = new Reflector(reflGeo, {
      textureWidth: Math.max(480, Math.round(initialWidth * 0.72)),
      textureHeight: Math.max(320, Math.round(initialHeight * 0.72)),
      clipBias: 0.003,
      multisample: 0,
      shader: wetRoadShader,
    });
    roadReflector.rotation.x = -Math.PI / 2;
    roadReflector.position.y = 0.0;
    roadReflector.frustumCulled = false;
    group.add(roadReflector);

    const rMat = roadReflector.material as THREE.ShaderMaterial;
    roadTimeUniform = rMat.uniforms.uTime;
    roadFogColorUniform = rMat.uniforms.uFogColor;
    roadFogDensityUniform = rMat.uniforms.uFogDensity;
    roadPuddleBoostUniform = rMat.uniforms.uPuddleBoost;
    roadRainStrengthUniform = rMat.uniforms.uRainStrength;
  } else {
    roadTimeUniform = { value: 0 };
    roadFogColorUniform = { value: new THREE.Color(0x060911) };
    roadFogDensityUniform = { value: 0.0021 };
    roadPuddleBoostUniform = { value: 1.0 };
    roadRainStrengthUniform = { value: 0.9 };

    const fallbackRoadMat = regMat(
      new THREE.ShaderMaterial({
        uniforms: {
          tAsphalt: { value: textures.asphaltMap },
          uTime: roadTimeUniform,
          uFogColor: roadFogColorUniform,
          uFogDensity: roadFogDensityUniform,
          uRainStrength: roadRainStrengthUniform,
        },
        vertexShader: /* glsl */ `
          varying vec2 vRoadUv;
          varying vec3 vWorldPos;
          void main() {
            vRoadUv = uv;
            vWorldPos = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D tAsphalt;
          uniform float uTime;
          uniform vec3 uFogColor;
          uniform float uFogDensity;
          uniform float uRainStrength;
          varying vec2 vRoadUv;
          varying vec3 vWorldPos;
          ${WET_ROAD_FRAGMENT_COMMON}
          void main() {
            vec3 asphalt = texture2D( tAsphalt, vRoadUv ).rgb;
            float camDist = length( cameraPosition - vWorldPos );
            vec3 viewDir = normalize( cameraPosition - vWorldPos );
            float fresnel = pow( 1.0 - clamp( viewDir.y, 0.0, 1.0 ), 2.2 );

            float microGrit = noise2D( vWorldPos.xz * 26.0 ) * 0.55 + noise2D( vWorldPos.xz * 54.0 ) * 0.45;
            vec2 puddleData = computeSmallPuddles( vWorldPos.xz, vRoadUv.x );
            float puddleMask = puddleData.x;
            float puddleRim = puddleData.y;

            vec3 ripples = computeRainRipples( vWorldPos.xz, uTime );
            vec3 droplets = computeSmallDroplets( vWorldPos.xz, camDist );
            float glimmers = computeWaterGlimmers( vWorldPos.xz, uTime, fresnel );

            float edgeProx = smoothstep( 0.45, 0.98, abs( vRoadUv.x - 0.5 ) * 2.0 );
            float neonPhase = sin( vRoadUv.y * 0.62 ) * 0.5 + 0.5;
            vec3 shopBounce = mix( vec3( 0.98, 0.24, 0.46 ), vec3( 0.14, 0.82, 1.0 ), neonPhase );

            vec3 col = asphalt * mix( mix( 0.92, 1.26, microGrit ), 0.42, puddleMask ) * ( 1.0 - puddleRim * 0.38 ) * ( 1.0 - droplets.z * 0.16 * ( 1.0 - puddleMask ) );
            col += shopBounce * ( 0.02 + puddleMask * 0.46 + edgeProx * 0.10 );
            col += shopBounce * 0.42 * glimmers * uRainStrength;
            col += shopBounce * 0.28 * droplets.z * ( 1.0 - puddleMask ) * uRainStrength;
            col += vec3( 0.42, 0.82, 1.0 ) * ripples.z * puddleMask * 0.28 * uRainStrength;

            float fogFactor = 1.0 - exp( -uFogDensity * uFogDensity * camDist * camDist );
            col = mix( col, uFogColor, clamp( fogFactor, 0.0, 1.0 ) );
            gl_FragColor = vec4( col, 1.0 );
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }
        `,
      })
    );
    const roadMesh = new THREE.Mesh(roadGeo, fallbackRoadMat);
    group.add(roadMesh);
  }

  // 2. Street Curbs & Raised Wet Brick Alleyway Sidewalks
  const curbRepeats = Math.round(totalLength / 4.5);
  const curbMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({
        map: textures.curbMap,
        roughness: 0.32,
      }),
      { shadowTint: 0x161926, rimStrength: 0.2 }
    )
  );
  const leftCurb = new THREE.Mesh(
    buildRibbonGeometry(-(ROAD_HALF_WIDTH + CURB_WIDTH), -ROAD_HALF_WIDTH + 0.06, 0.03, curbRepeats, (i) =>
      isIntersectionQuad(i, -1)
    ),
    curbMat
  );
  const rightCurb = new THREE.Mesh(
    buildRibbonGeometry(ROAD_HALF_WIDTH - 0.06, ROAD_HALF_WIDTH + CURB_WIDTH, 0.03, curbRepeats, (i) =>
      isIntersectionQuad(i, 1)
    ),
    curbMat
  );
  group.add(leftCurb, rightCurb);

  const sidewalkMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({
        map: textures.urbanDeckMap,
        color: 0x8b95ab,
        roughness: 0.36,
        metalness: 0.14,
      }),
      { shadowTint: 0x11141e, rimStrength: 0.16 }
    )
  );
  const leftSidewalk = new THREE.Mesh(
    buildRibbonGeometry(-SIDEWALK_OUTER, -(ROAD_HALF_WIDTH + CURB_WIDTH) + 0.04, 0.11, 95, (i) =>
      isIntersectionQuad(i, -1)
    ),
    sidewalkMat
  );
  const rightSidewalk = new THREE.Mesh(
    buildRibbonGeometry(ROAD_HALF_WIDTH + CURB_WIDTH - 0.04, SIDEWALK_OUTER, 0.11, 95, (i) =>
      isIntersectionQuad(i, 1)
    ),
    sidewalkMat
  );
  leftSidewalk.receiveShadow = true;
  rightSidewalk.receiveShadow = true;
  group.add(leftSidewalk, rightSidewalk);

  // 3. Low Curb Guardrails (0.46m tall, cleanly opening at cross-street intersections)
  const buildWallRibbon = (
    lateralOffset: number,
    heightBottom: number,
    heightTop: number,
    skipQuad?: (i: number) => boolean
  ): THREE.BufferGeometry => {
    const vertCount = (SAMPLE_COUNT + 1) * 2;
    const positions = new Float32Array(vertCount * 3);
    const indices: number[] = [];

    for (let i = 0; i <= SAMPLE_COUNT; i++) {
      const s = samples[i % SAMPLE_COUNT];
      const p = s.point.clone().addScaledVector(s.right, lateralOffset);
      const baseIdx = i * 2;

      positions[baseIdx * 3] = p.x;
      positions[baseIdx * 3 + 1] = p.y + heightBottom;
      positions[baseIdx * 3 + 2] = p.z;

      positions[(baseIdx + 1) * 3] = p.x;
      positions[(baseIdx + 1) * 3 + 1] = p.y + heightTop;
      positions[(baseIdx + 1) * 3 + 2] = p.z;

      if (i < SAMPLE_COUNT && !skipQuad?.(i)) {
        const a = baseIdx;
        const b = baseIdx + 1;
        const c = baseIdx + 2;
        const d = baseIdx + 3;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return regGeo(geo);
  };

  const railMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({
        color: 0x2a3345,
        metalness: 0.45,
        roughness: 0.36,
        side: THREE.DoubleSide,
      }),
      { shadowTint: 0x10131e, rimColor: 0x38bdf8, rimStrength: 0.28 }
    )
  );
  const leftRail = new THREE.Mesh(
    buildWallRibbon(-BARRIER_HALF_WIDTH, 0.24, 0.46, (i) => isIntersectionQuad(i, -1)),
    railMat
  );
  const rightRail = new THREE.Mesh(
    buildWallRibbon(BARRIER_HALF_WIDTH, 0.24, 0.46, (i) => isIntersectionQuad(i, 1)),
    railMat
  );
  group.add(leftRail, rightRail);

  const cyanStripMat = regMat(new THREE.MeshBasicMaterial({ color: 0x22d3ee, side: THREE.DoubleSide }));
  const amberStripMat = regMat(new THREE.MeshBasicMaterial({ color: 0xf59e0b, side: THREE.DoubleSide }));
  group.add(
    new THREE.Mesh(
      buildWallRibbon(-BARRIER_HALF_WIDTH + 0.02, 0.42, 0.46, (i) => isIntersectionQuad(i, -1)),
      cyanStripMat
    ),
    new THREE.Mesh(
      buildWallRibbon(BARRIER_HALF_WIDTH - 0.02, 0.42, 0.46, (i) => isIntersectionQuad(i, 1)),
      amberStripMat
    )
  );

  const postStep = 6;
  const maxPostCount = Math.floor(SAMPLE_COUNT / postStep) * 2;
  const postGeo = regGeo(new THREE.CylinderGeometry(0.06, 0.08, 0.52, 8));
  const postMat = regMat(
    applyAnimeToonShader(new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.4 }), {
      shadowTint: 0x10131e,
    })
  );
  const postInst = new THREE.InstancedMesh(postGeo, postMat, maxPostCount);
  const dummy = new THREE.Object3D();
  let pIdx = 0;
  for (let i = 0; i < SAMPLE_COUNT; i += postStep) {
    const s = samples[i];
    for (const side of [-1, 1] as const) {
      if (pIdx >= maxPostCount) break;
      if (isIntersectionSample(i, side, -1)) continue;
      const pos = s.point.clone().addScaledVector(s.right, side * (BARRIER_HALF_WIDTH + 0.09));
      dummy.position.set(pos.x, pos.y + 0.27, pos.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      postInst.setMatrixAt(pIdx++, dummy.matrix);
    }
  }
  postInst.count = pIdx;
  postInst.instanceMatrix.needsUpdate = true;
  postInst.computeBoundingSphere();
  group.add(postInst);

  // 4. Checkered Start/Finish Line
  const startSample = samples[0];
  const startLineGeo = regGeo(new THREE.PlaneGeometry(ROAD_HALF_WIDTH * 2 - 0.35, 3.0));
  const startLineMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({
        map: textures.startLineMap,
        roughness: 0.35,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
      { shadowTint: 0x1a1e2e, rimStrength: 0.15 }
    )
  );
  const startLineMesh = new THREE.Mesh(startLineGeo, startLineMat);
  startLineMesh.position.copy(startSample.point).setY(0.02);
  startLineMesh.rotation.order = 'YXZ';
  startLineMesh.rotation.y = Math.atan2(startSample.tangent.x, startSample.tangent.z);
  startLineMesh.rotation.x = -Math.PI / 2;
  group.add(startLineMesh);

  // 5. Compact Alleyway Start/Finish Gantry Arch
  const gantryGroup = new THREE.Group();
  gantryGroup.position.copy(startSample.point);
  gantryGroup.rotation.y = Math.atan2(-startSample.tangent.x, -startSample.tangent.z);

  const gantrySteelMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: 0x181e2c, metalness: 0.45, roughness: 0.35 }),
      { shadowTint: 0x0d1018, rimColor: 0x38bdf8, rimStrength: 0.4 }
    )
  );
  const bannerMat = regMat(new THREE.MeshBasicMaterial({ map: textures.gantryBannerMap }));

  const gantryPillarShape = new THREE.Shape();
  gantryPillarShape.moveTo(-0.7, 0);
  gantryPillarShape.lineTo(0.7, 0);
  gantryPillarShape.lineTo(0.45, 7.6);
  gantryPillarShape.lineTo(-0.38, 7.6);
  gantryPillarShape.closePath();
  const pillarGeo = regGeo(
    new THREE.ExtrudeGeometry(gantryPillarShape, {
      depth: 1.1,
      bevelEnabled: true,
      bevelThickness: 0.1,
      bevelSize: 0.08,
      bevelSegments: 2,
    })
  );
  pillarGeo.translate(0, 0, -0.55);

  [-6.4, 6.4].forEach((px) => {
    const pillar = new THREE.Mesh(pillarGeo, gantrySteelMat);
    pillar.position.set(px, 0, 0);
    if (px > 0) pillar.scale.x = -1;
    pillar.castShadow = true;
    gantryGroup.add(pillar);
  });

  const bridgeShape = createChamferedPolygonShape(14.0, 1.4, 0.3, 'oct');
  const bridgeGeo = regGeo(
    new THREE.ExtrudeGeometry(bridgeShape, {
      depth: 2.0,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.08,
      bevelSegments: 2,
    })
  );
  bridgeGeo.rotateX(Math.PI / 2);
  const bridge = new THREE.Mesh(bridgeGeo, gantrySteelMat);
  bridge.position.set(0, 7.9, 0);
  gantryGroup.add(bridge);

  const bannerFaceGeo = regGeo(new THREE.PlaneGeometry(12.2, 1.75));
  const frontBanner = new THREE.Mesh(bannerFaceGeo, bannerMat);
  frontBanner.position.set(0, 6.9, 0.88);
  const rearBanner = new THREE.Mesh(bannerFaceGeo, bannerMat);
  rearBanner.position.set(0, 6.9, -0.88);
  rearBanner.rotation.y = Math.PI;
  gantryGroup.add(frontBanner, rearBanner);

  const podShape = createChamferedPolygonShape(3.8, 0.8, 0.16, 'hex');
  const podGeo = regGeo(
    new THREE.ExtrudeGeometry(podShape, { depth: 0.62, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2 })
  );
  podGeo.rotateX(Math.PI / 2);
  const podHousing = new THREE.Mesh(podGeo, gantrySteelMat);
  podHousing.position.set(0, 5.85, 0);
  gantryGroup.add(podHousing);

  const lightBulbGeo = regGeo(new THREE.SphereGeometry(0.2, 16, 16));
  const lightMaterials: THREE.MeshBasicMaterial[] = [];
  for (let i = 0; i < 3; i++) {
    const lm = regMat(new THREE.MeshBasicMaterial({ color: 0x1e293b }));
    lightMaterials.push(lm);
    const bulbFront = new THREE.Mesh(lightBulbGeo, lm);
    bulbFront.position.set((i - 1) * 1.05, 5.52, 0.45);
    const bulbRear = new THREE.Mesh(lightBulbGeo, lm);
    bulbRear.position.set((i - 1) * 1.05, 5.52, -0.45);
    gantryGroup.add(bulbFront, bulbRear);
  }
  group.add(gantryGroup);

  // 6. Dark Alley Ground Deck underneath sidewalks & buildings
  const deckGeo = regGeo(new THREE.PlaneGeometry(980, 980));
  deckGeo.rotateX(-Math.PI / 2);
  const deckMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({
        map: textures.urbanDeckMap,
        roughness: 0.46,
        metalness: 0.14,
      }),
      { shadowTint: 0x0b0e17, rimStrength: 0.08 }
    )
  );
  const deckMesh = new THREE.Mesh(deckGeo, deckMat);
  deckMesh.position.y = -0.05;
  deckMesh.receiveShadow = true;
  group.add(deckMesh);

  // 7. Dense Narrow Alleyway Buildings: Varied Heights, Textured Side Walls & 3D Depth Details
  const rand = (seed: number) => {
    const n = Math.sin(seed * 91.3458) * 47453.5453;
    return n - Math.floor(n);
  };

  const shopMaterials = textures.shopFrontMaps.map((tex) =>
    regMat(
      applyAnimeToonShader(
        new THREE.MeshStandardMaterial({
          map: tex,
          emissiveMap: tex,
          emissive: new THREE.Color(0xffe7c9),
          emissiveIntensity: 0.72,
          roughness: 0.42,
        }),
        { shadowTint: 0x141624, rimStrength: 0.2 }
      )
    )
  );

  const upperMaterials = textures.upperFloorMaps.map((tex) =>
    regMat(
      applyAnimeToonShader(
        new THREE.MeshStandardMaterial({
          map: tex,
          emissiveMap: tex,
          emissive: new THREE.Color(0xcde4ff),
          emissiveIntensity: 0.48,
          roughness: 0.5,
        }),
        { shadowTint: 0x111422, rimStrength: 0.18 }
      )
    )
  );

  const homeMaterials = textures.homeFacadeMaps.map((tex) =>
    regMat(
      applyAnimeToonShader(
        new THREE.MeshStandardMaterial({
          map: tex,
          emissiveMap: tex,
          emissive: new THREE.Color(0xfce1bd),
          emissiveIntensity: 0.56,
          roughness: 0.48,
        }),
        { shadowTint: 0x161420, rimStrength: 0.2 }
      )
    )
  );

  const sideWallMats = textures.sideWallMaps.map((tex) =>
    regMat(
      applyAnimeToonShader(
        new THREE.MeshStandardMaterial({
          map: tex,
          emissiveMap: tex,
          emissive: new THREE.Color(0x9fb8e0),
          emissiveIntensity: 0.28,
          roughness: 0.56,
        }),
        { shadowTint: 0x0c0e17, rimStrength: 0.15 }
      )
    )
  );

  const vertSignMaterials = textures.verticalSignMaps.map((tex) =>
    regMat(new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }))
  );
  const horizSignMaterials = textures.horizontalSignMaps.map((tex) =>
    regMat(new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }))
  );

  const darkWallMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: 0x1a1e2b, roughness: 0.65 }),
      { shadowTint: 0x0b0e17, rimStrength: 0.18 }
    )
  );
  const timberWallMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: 0x2d201c, roughness: 0.7 }),
      { shadowTint: 0x120e16, rimStrength: 0.16 }
    )
  );
  const roofTileMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: 0x202738, metalness: 0.28, roughness: 0.45 }),
      { shadowTint: 0x0d101b, rimColor: 0x38bdf8, rimStrength: 0.3 }
    )
  );
  const chromeDuctMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.72, roughness: 0.28 }),
      { shadowTint: 0x1e293b, rimColor: 0x38bdf8, rimStrength: 0.4 }
    )
  );

  const awningColors = [0x991b1b, 0x0e7490, 0xb45309, 0x1e3a8a, 0x334155, 0x9d174d];
  const awningMats = awningColors.map((col) =>
    regMat(
      applyAnimeToonShader(new THREE.MeshStandardMaterial({ color: col, roughness: 0.5 }), {
        shadowTint: 0x10121e,
        rimStrength: 0.25,
      })
    )
  );

  const lanternAmberMat = regMat(new THREE.MeshBasicMaterial({ color: 0xffb347 }));
  const lanternRedMat = regMat(new THREE.MeshBasicMaterial({ color: 0xf43f5e }));
  const lanternWhiteMat = regMat(new THREE.MeshBasicMaterial({ color: 0xfef3c7 }));

  const crateYellowMat = regMat(
    applyAnimeToonShader(new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.5 }), {
      shadowTint: 0x713f12,
    })
  );
  const crateRedMat = regMat(
    applyAnimeToonShader(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.5 }), {
      shadowTint: 0x7f1d1d,
    })
  );
  const vineMat = regMat(
    applyAnimeToonShader(new THREE.MeshStandardMaterial({ color: 0x2d4a36, roughness: 0.75 }), {
      shadowTint: 0x101c16,
      rimColor: 0xec4899,
      rimStrength: 0.22,
    })
  );
  const acUnitMat = regMat(
    applyAnimeToonShader(new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.48 }), {
      shadowTint: 0x1e293b,
    })
  );

  const unitBoxGeo = regGeo(new THREE.BoxGeometry(1, 1, 1));
  const facePlaneGeo = regGeo(new THREE.PlaneGeometry(1, 1));
  const awningGeo = regGeo(createAwningGeometry(1, 1.25, 0.58));
  const gableRoofGeo = regGeo(createPitchedRoofGeometry(1, 1, 1));
  const lanternGeo = regGeo(createLanternGeometry());
  const vertSignGeo = regGeo(new THREE.BoxGeometry(0.24, 3.0, 1.05));
  const horizSignGeo = regGeo(new THREE.BoxGeometry(3.5, 1.35, 0.26));
  const signBracketGeo = regGeo(new THREE.BoxGeometry(0.14, 0.14, 0.95));
  const poleGeo = regGeo(new THREE.CylinderGeometry(0.1, 0.14, 9.6, 8));
  const ductPipeGeo = regGeo(new THREE.CylinderGeometry(0.18, 0.18, 1, 10));
  const kegGeo = regGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.58, 10));
  const crateGeo = regGeo(new THREE.BoxGeometry(0.56, 0.36, 0.44));
  const acBoxGeo = regGeo(new THREE.BoxGeometry(0.88, 0.62, 0.42));
  const acFanGeo = regGeo(new THREE.CylinderGeometry(0.22, 0.22, 0.06, 12));
  acFanGeo.rotateX(Math.PI / 2);
  const waterTankGeo = regGeo(new THREE.CylinderGeometry(0.85, 0.85, 1.9, 12));
  const vendingGeo = regGeo(new THREE.BoxGeometry(1.0, 1.95, 0.78));
  const vendingFrontMat = regMat(new THREE.MeshBasicMaterial({ map: textures.vendingFrontMap }));
  const vendingSideMat = regMat(
    applyAnimeToonShader(new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4 }), {
      shadowTint: 0x0f172a,
    })
  );
  const menuStandMat = regMat(new THREE.MeshBasicMaterial({ map: textures.menuStandMap, side: THREE.DoubleSide }));
  const menuBoardGeo = regGeo(new THREE.BoxGeometry(0.68, 1.05, 0.08));

  // Reusable full-detail anime building generator (shared between main street & crossroads!)
  const buildAlleyBuildingGroup = (
    seed: number,
    width: number,
    depth: number,
    styleSeed: number
  ): THREE.Group => {
    const r1 = rand(seed);
    const r2 = rand(seed + 1);
    const r3 = rand(seed + 2);
    const r4 = rand(seed + 3);
    const r5 = rand(seed + 4);

    const bGrp = new THREE.Group();
    const sideMat = sideWallMats[Math.floor(r5 * sideWallMats.length)];
    const frameWallMat = r3 > 0.5 ? timberWallMat : darkWallMat;
    const archetype = Math.floor(r4 * 6);

    const addSideAndWallRelief = (bW: number, bH: number, bD: number) => {
      const pipeSide = r1 > 0.5 ? 1 : -1;
      const pipeX = pipeSide * (bW * 0.5 + 0.16);
      const pipeZ = bD * 0.25;
      const pipeH = Math.max(3.2, bH - 0.8);
      const duct = new THREE.Mesh(ductPipeGeo, chromeDuctMat);
      duct.scale.set(1, pipeH, 1);
      duct.position.set(pipeX, pipeH * 0.5 + 0.4, pipeZ);
      bGrp.add(duct);

      const elbow = new THREE.Mesh(ductPipeGeo, chromeDuctMat);
      elbow.rotation.z = Math.PI / 2;
      elbow.scale.set(0.85, 0.75, 0.85);
      elbow.position.set(pipeX - pipeSide * 0.28, 3.1, pipeZ);
      bGrp.add(elbow);

      const acCount = bH > 10 ? 3 : 2;
      for (let a = 0; a < acCount; a++) {
        const wallSide = a % 2 === 0 ? 1 : -1;
        const acY = 2.8 + a * 3.1;
        if (acY > bH - 1.0) break;
        const ac = new THREE.Mesh(acBoxGeo, acUnitMat);
        ac.rotation.y = wallSide > 0 ? Math.PI / 2 : -Math.PI / 2;
        ac.position.set(wallSide * (bW * 0.5 + 0.2), acY, (a - 0.5) * 1.1);
        const fan = new THREE.Mesh(acFanGeo, darkWallMat);
        fan.rotation.y = ac.rotation.y;
        fan.position.set(wallSide * (bW * 0.5 + 0.42), acY, ac.position.z - 0.12);
        bGrp.add(ac, fan);
      }

      if (r2 > 0.45) {
        const vSide = r3 > 0.5 ? -1 : 1;
        for (let v = 0; v < 3; v++) {
          const vine = new THREE.Mesh(unitBoxGeo, vineMat);
          vine.scale.set(0.24, 1.4 + v * 0.65, 0.65);
          vine.position.set(vSide * (bW * 0.5 + 0.08), 3.6 - v * 0.35, bD * 0.32 - v * 0.6);
          bGrp.add(vine);
        }
      }
    };

    if (archetype === 4) {
      const h = 7.4 + r2 * 2.8;
      const shellMats = [sideMat, sideMat, roofTileMat, darkWallMat, frameWallMat, sideMat];
      const shell = new THREE.Mesh(unitBoxGeo, shellMats);
      shell.scale.set(width, h, depth);
      shell.position.y = h * 0.5;
      shell.castShadow = true;
      shell.receiveShadow = true;
      bGrp.add(shell);

      const homeFace = new THREE.Mesh(
        facePlaneGeo,
        homeMaterials[Math.floor(r3 * homeMaterials.length)]
      );
      homeFace.scale.set(width * 0.94, h * 0.94, 1);
      homeFace.position.set(0, h * 0.49, depth * 0.5 + 0.03);
      bGrp.add(homeFace);

      const balcLedge = new THREE.Mesh(unitBoxGeo, darkWallMat);
      balcLedge.scale.set(width * 0.86, 0.16, 0.72);
      balcLedge.position.set(0, h * 0.52, depth * 0.5 + 0.34);
      const balcRail = new THREE.Mesh(unitBoxGeo, chromeDuctMat);
      balcRail.scale.set(width * 0.86, 0.08, 0.08);
      balcRail.position.set(0, h * 0.52 + 0.65, depth * 0.5 + 0.66);
      bGrp.add(balcLedge, balcRail);

      const roof = new THREE.Mesh(gableRoofGeo, roofTileMat);
      roof.scale.set(width, 2.0 + r1 * 0.8, depth);
      roof.position.set(0, h - 0.05, 0);
      bGrp.add(roof);

      const canopy = new THREE.Mesh(awningGeo, awningMats[Math.floor(r2 * awningMats.length)]);
      canopy.scale.set(width * 0.9, 1, 1);
      canopy.position.set(0, 2.95, depth * 0.5);
      bGrp.add(canopy);

      const lantern = new THREE.Mesh(lanternGeo, lanternAmberMat);
      lantern.position.set(width * 0.32, 2.6, depth * 0.5 + 0.45);
      bGrp.add(lantern);

      addSideAndWallRelief(width, h, depth);
    } else {
      const groundH = 3.8 + r1 * 0.7;
      const heightRoll = r5;
      const upperFloors =
        heightRoll < 0.2 ? 0 : heightRoll < 0.5 ? 1 : heightRoll < 0.8 ? 2 + Math.floor(r2 * 2) : 4 + Math.floor(r2 * 2);
      const upperH = upperFloors * 3.25;

      const baseMats = [sideMat, sideMat, roofTileMat, darkWallMat, frameWallMat, sideMat];
      const baseShell = new THREE.Mesh(unitBoxGeo, baseMats);
      baseShell.scale.set(width, groundH, depth);
      baseShell.position.y = groundH * 0.5;
      baseShell.castShadow = true;
      baseShell.receiveShadow = true;
      bGrp.add(baseShell);

      [-width * 0.48, width * 0.48].forEach((px) => {
        const pilaster = new THREE.Mesh(unitBoxGeo, frameWallMat);
        pilaster.scale.set(0.32, groundH, 0.36);
        pilaster.position.set(px, groundH * 0.5, depth * 0.5 + 0.14);
        bGrp.add(pilaster);
      });

      const shopPool =
        archetype === 0
          ? [0, 1]
          : archetype === 1
            ? [2, 3]
            : archetype === 2
              ? [4, 5]
              : archetype === 3
                ? [6, 7]
                : [0, 3, 4, 5];
      const shopIdx = shopPool[Math.floor(r4 * shopPool.length) % shopPool.length];
      const shopFace = new THREE.Mesh(facePlaneGeo, shopMaterials[shopIdx]);
      shopFace.scale.set(width * 0.92, groundH * 0.9, 1);
      shopFace.position.set(0, groundH * 0.48, depth * 0.5 + 0.03);
      bGrp.add(shopFace);

      const awning = new THREE.Mesh(awningGeo, awningMats[(shopIdx + styleSeed) % awningMats.length]);
      awning.scale.set(width * 0.96, 1, 1);
      awning.position.set(0, groundH - 0.5, depth * 0.5);
      bGrp.add(awning);

      const lanternCount = archetype <= 1 || archetype === 5 ? 4 : 2;
      for (let l = 0; l < lanternCount; l++) {
        const lx = ((l / Math.max(lanternCount - 1, 1)) - 0.5) * (width * 0.72);
        const lMat =
          l % 3 === 0 ? lanternRedMat : l % 3 === 1 ? lanternWhiteMat : lanternAmberMat;
        const lantern = new THREE.Mesh(lanternGeo, lMat);
        lantern.position.set(lx, groundH - 0.85, depth * 0.5 + 0.75);
        bGrp.add(lantern);
      }

      if (upperFloors > 0) {
        const upperW = width * (0.9 + r1 * 0.08);
        const upperD = depth * 0.94;
        const uMats = [sideMat, sideMat, roofTileMat, darkWallMat, darkWallMat, sideMat];
        const upperShell = new THREE.Mesh(unitBoxGeo, uMats);
        upperShell.scale.set(upperW, upperH, upperD);
        upperShell.position.set(0, groundH + upperH * 0.5, -0.15);
        upperShell.castShadow = true;
        bGrp.add(upperShell);

        const upperFace = new THREE.Mesh(
          facePlaneGeo,
          upperMaterials[Math.floor((r1 + r2) * 2) % upperMaterials.length]
        );
        upperFace.scale.set(upperW * 0.94, upperH * 0.94, 1);
        upperFace.position.set(0, groundH + upperH * 0.5, upperD * 0.5 - 0.12);
        bGrp.add(upperFace);

        const balc = new THREE.Mesh(unitBoxGeo, darkWallMat);
        balc.scale.set(upperW * 0.84, 0.14, 0.65);
        balc.position.set(0, groundH + 0.35, upperD * 0.5 + 0.18);
        const rail = new THREE.Mesh(unitBoxGeo, chromeDuctMat);
        rail.scale.set(upperW * 0.84, 0.08, 0.08);
        rail.position.set(0, groundH + 1.0, upperD * 0.5 + 0.46);
        bGrp.add(balc, rail);

        if (r3 > 0.56 && upperFloors <= 2) {
          const roof = new THREE.Mesh(gableRoofGeo, roofTileMat);
          roof.scale.set(upperW, 1.7 + r1 * 0.5, upperD);
          roof.position.set(0, groundH + upperH - 0.05, -0.15);
          bGrp.add(roof);
        } else {
          const parapet = new THREE.Mesh(unitBoxGeo, roofTileMat);
          parapet.scale.set(upperW * 1.03, 0.45, upperD * 1.03);
          parapet.position.set(0, groundH + upperH + 0.2, -0.15);
          bGrp.add(parapet);

          const tank = new THREE.Mesh(waterTankGeo, acUnitMat);
          tank.position.set(upperW * 0.2, groundH + upperH + 1.35, -0.15);
          bGrp.add(tank);
        }
      } else {
        const yataiRoof = new THREE.Mesh(gableRoofGeo, roofTileMat);
        yataiRoof.scale.set(width, 1.35, depth);
        yataiRoof.position.set(0, groundH - 0.04, 0);
        bGrp.add(yataiRoof);
      }

      const totalH = groundH + upperH;
      addSideAndWallRelief(width, totalH, depth);

      if (r4 > 0.14) {
        const hSign = new THREE.Mesh(
          horizSignGeo,
          horizSignMaterials[(Math.floor(r2 * 10) + styleSeed) % horizSignMaterials.length]
        );
        hSign.position.set(0, groundH + 0.55, depth * 0.5 + 0.42);
        bGrp.add(hSign);
      }

      if (totalH > 6.5) {
        const signCount = totalH > 13 ? 2 : 1;
        for (let sc = 0; sc < signCount; sc++) {
          const sideSign = sc === 0 ? (r3 > 0.5 ? 1 : -1) : -(r3 > 0.5 ? 1 : -1);
          const sx = sideSign * width * 0.42;
          const sy = groundH + 2.2 + sc * 4.2;
          const sz = depth * 0.5 + 0.92;

          const bracket = new THREE.Mesh(signBracketGeo, gantrySteelMat);
          bracket.position.set(sx, sy + 0.8, depth * 0.5 + 0.42);
          const bracketBot = new THREE.Mesh(signBracketGeo, gantrySteelMat);
          bracketBot.position.set(sx, sy - 0.8, depth * 0.5 + 0.42);

          const vSign = new THREE.Mesh(
            vertSignGeo,
            vertSignMaterials[(Math.floor(r2 * 8) + sc + styleSeed) % vertSignMaterials.length]
          );
          vSign.position.set(sx, sy, sz);
          bGrp.add(bracket, bracketBot, vSign);
        }
      }

      const propZ = depth * 0.5 + 0.56;
      if (archetype <= 1 || archetype === 5) {
        const standA = new THREE.Mesh(menuBoardGeo, menuStandMat);
        standA.position.set(-width * 0.3, 0.52, propZ);
        standA.rotation.set(-0.18, 0.25, 0);
        bGrp.add(standA);

        for (let c = 0; c < (r1 > 0.4 ? 3 : 2); c++) {
          const crate = new THREE.Mesh(crateGeo, c % 2 === 0 ? crateYellowMat : crateRedMat);
          crate.position.set(width * 0.32, 0.2 + c * 0.36, propZ - 0.08);
          crate.rotation.y = (c - 1) * 0.08;
          bGrp.add(crate);
        }
        const keg = new THREE.Mesh(kegGeo, chromeDuctMat);
        keg.position.set(width * 0.18, 0.31, propZ);
        bGrp.add(keg);
      }

      if (archetype === 2 || archetype === 3) {
        const vend = new THREE.Mesh(vendingGeo, vendingSideMat);
        vend.position.set(width * 0.36, 1.0, propZ - 0.1);
        const vScreen = new THREE.Mesh(facePlaneGeo, vendingFrontMat);
        vScreen.scale.set(0.88, 1.65, 1);
        vScreen.position.set(width * 0.36, 1.04, propZ + 0.3);
        bGrp.add(vend, vScreen);
      }
    }

    return bGrp;
  };

  // Tightly pack buildings continuously (~ every 7.0m along both sides)
  const buildingStep = 4;
  const placedBuildings: { x: number; z: number }[] = [];

  for (let i = 0; i < SAMPLE_COUNT; i += buildingStep) {
    const s = samples[i];
    if (i < 5 || i > SAMPLE_COUNT - 5) continue;

    for (const side of [-1, 1] as const) {
      if (isIntersectionSample(i, side, 1)) continue;

      const seed = i * 17 + (side > 0 ? 7 : 3);
      const r1 = rand(seed);
      const r2 = rand(seed + 1);
      const r3 = rand(seed + 2);

      const width = 5.6 + r1 * 2.8; // 5.6m..8.4m frontage
      const depth = 6.2 + r2 * 4.4;
      const frontOffset = 7.35 + r3 * 0.45; // Narrow alleyway walls right behind sidewalk!
      const centerLat = side * (frontOffset + depth * 0.5);

      const bx = s.point.x + s.right.x * centerLat;
      const bz = s.point.z + s.right.z * centerLat;

      // Keep main-alley buildings clear of the open cross-street corridor
      const blocksIntersection = intersections.some(
        (b) => b.side === side && Math.hypot(bx - b.mouthOrigin.x, bz - b.mouthOrigin.z) < 8.6
      );
      if (blocksIntersection) continue;

      let minRoadDistSq = Infinity;
      for (let k = 0; k < SAMPLE_COUNT; k += 3) {
        const sp = samples[k].point;
        const dSq = (bx - sp.x) ** 2 + (bz - sp.z) ** 2;
        if (dSq < minRoadDistSq) minRoadDistSq = dSq;
      }
      if (minRoadDistSq < 10.6 * 10.6) continue;

      const overlapsOther = placedBuildings.some((p) => Math.hypot(p.x - bx, p.z - bz) < 5.1);
      if (overlapsOther) continue;
      placedBuildings.push({ x: bx, z: bz });

      const bGrp = buildAlleyBuildingGroup(seed, width, depth, i);
      bGrp.position.set(bx, 0, bz);
      bGrp.rotation.y = Math.atan2(-side * s.right.x, -side * s.right.z);
      group.add(bGrp);
    }
  }

  // 8. Overhead Alleyway Utility Poles, Tangled Catenary Power Cables & Hanging Lantern Strands
  const cableMat = regMat(new THREE.MeshBasicMaterial({ color: 0x090d16 }));
  for (let i = 14; i < SAMPLE_COUNT - 14; i += 20) {
    const s = samples[i];
    const openLeft = isIntersectionSample(i, -1, 2);
    const openRight = isIntersectionSample(i, 1, 2);

    const pL = s.point.clone().addScaledVector(s.right, -(BARRIER_HALF_WIDTH + 0.95));
    const pR = s.point.clone().addScaledVector(s.right, BARRIER_HALF_WIDTH + 0.95);

    if (!openLeft) {
      const poleL = new THREE.Mesh(poleGeo, darkWallMat);
      poleL.position.set(pL.x, 4.8, pL.z);
      group.add(poleL);
    }
    if (!openRight) {
      const poleR = new THREE.Mesh(poleGeo, darkWallMat);
      poleR.position.set(pR.x, 4.8, pR.z);
      group.add(poleR);
    }

    if (!openLeft && !openRight) {
      [8.7, 8.1, 7.5].forEach((h, cIdx) => {
        const sagCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(pL.x, h, pL.z),
          new THREE.Vector3(
            (pL.x + pR.x) * 0.5 + s.tangent.x * (cIdx - 1) * 0.55,
            h - 0.85 - cIdx * 0.18,
            (pL.z + pR.z) * 0.5 + s.tangent.z * (cIdx - 1) * 0.55
          ),
          new THREE.Vector3(pR.x, h, pR.z),
        ]);
        const cableGeo = regGeo(new THREE.TubeGeometry(sagCurve, 12, 0.03, 5, false));
        group.add(new THREE.Mesh(cableGeo, cableMat));

        if (cIdx === 2 && i % 40 === 14) {
          for (let l = 1; l <= 4; l++) {
            const lp = sagCurve.getPointAt(l / 5);
            const lantern = new THREE.Mesh(
              lanternGeo,
              l % 2 === 0 ? lanternAmberMat : lanternRedMat
            );
            lantern.position.set(lp.x, lp.y - 0.3, lp.z);
            group.add(lantern);
          }
        }
      });
    }
  }

  // 8B. Branching Intersecting Cross-Streets & Street-Racing Blockades
  // (Uses unified wet-road shader above + exact same multi-story alley buildings & sidewalks!)
  const crossCurbGeo = regGeo(new THREE.PlaneGeometry(CURB_WIDTH, 42.0));
  crossCurbGeo.rotateX(-Math.PI / 2);
  const crossCurbUv = crossCurbGeo.getAttribute('uv') as THREE.BufferAttribute;
  for (let k = 0; k < crossCurbUv.count; k++) {
    crossCurbUv.setY(k, crossCurbUv.getY(k) * 9.0);
  }
  const crossSidewalkGeo = regGeo(new THREE.BoxGeometry(SIDEWALK_OUTER - ROAD_HALF_WIDTH - CURB_WIDTH + 0.04, 0.14, 42.0));
  const crossRailGeo = regGeo(new THREE.BoxGeometry(0.06, 0.22, 41.2));
  const crossNeonStripGeo = regGeo(new THREE.BoxGeometry(0.05, 0.045, 41.2));

  const jerseyGeo = regGeo(createJerseyBarrierGeometry(2.22));
  const jerseyMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({
        map: textures.jerseyBarrierMap,
        roughness: 0.42,
        metalness: 0.1,
      }),
      { shadowTint: 0x16141e, rimColor: 0xf87171, rimStrength: 0.25 }
    )
  );

  const coneGeo = regGeo(createTrafficConeGeometry());
  const coneOrangeMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.36 }),
      { shadowTint: 0x7c2d12, rimColor: 0xfdba74, rimStrength: 0.22 }
    )
  );
  const coneStripeGeo = regGeo(new THREE.CylinderGeometry(0.086, 0.114, 0.14, 12, 1, true));
  const coneStripeMat = regMat(new THREE.MeshBasicMaterial({ color: 0xf8fafc, side: THREE.DoubleSide }));

  const chevronPanelGeo = regGeo(new THREE.PlaneGeometry(3.85, 0.96));
  const chevronBackingGeo = regGeo(new THREE.BoxGeometry(3.92, 1.02, 0.12));
  const signLegGeo = regGeo(new THREE.CylinderGeometry(0.055, 0.065, 2.05, 8));
  const chevronRightMat = regMat(new THREE.MeshBasicMaterial({ map: textures.chevronRightMap }));
  const chevronLeftMat = regMat(new THREE.MeshBasicMaterial({ map: textures.chevronLeftMap }));

  const beaconGeo = regGeo(new THREE.SphereGeometry(0.11, 10, 10));
  const beaconMatA = regMat(new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
  const beaconMatB = regMat(new THREE.MeshBasicMaterial({ color: 0x22d3ee }));

  const branchLocalWorld = new THREE.Vector3();
  const blockadeRigs: {
    sampleIndex: number;
    side: -1 | 1;
    cones: THREE.Group[];
    boards: THREE.Group[];
    barriers: THREE.Mesh[];
    shake: number;
  }[] = [];

  intersections.forEach((branch, bIdx) => {
    const streetGrp = new THREE.Group();
    streetGrp.position.copy(branch.mouthOrigin);
    streetGrp.rotation.y = Math.atan2(branch.dir.x, branch.dir.z);

    // Matching street curbs, raised brick sidewalks & low neon-trimmed guardrails down both sides of crossroad
    const curbCenterX = ROAD_HALF_WIDTH + CURB_WIDTH * 0.5 - 0.03;
    const swWidth = SIDEWALK_OUTER - ROAD_HALF_WIDTH - CURB_WIDTH + 0.04;
    const swCenterX = ROAD_HALF_WIDTH + CURB_WIDTH - 0.04 + swWidth * 0.5;
    [-1, 1].forEach((flank) => {
      const curb = new THREE.Mesh(crossCurbGeo, curbMat);
      curb.position.set(flank * curbCenterX, 0.03, 21.0);
      const sw = new THREE.Mesh(crossSidewalkGeo, sidewalkMat);
      sw.position.set(flank * swCenterX, 0.04, 21.0);
      sw.receiveShadow = true;
      const rail = new THREE.Mesh(crossRailGeo, railMat);
      rail.position.set(flank * BARRIER_HALF_WIDTH, 0.35, 21.4);
      const strip = new THREE.Mesh(crossNeonStripGeo, flank < 0 ? cyanStripMat : amberStripMat);
      strip.position.set(flank * (BARRIER_HALF_WIDTH - 0.02), 0.44, 21.4);
      streetGrp.add(curb, sw, rail, strip);
    });

    // Full-detail anime shops, restaurants, homes & neon signs lining both sides of the crossroad
    const crossBuildingSteps = [5.4, 12.2, 19.0, 25.8, 32.6];
    crossBuildingSteps.forEach((cz, step) => {
      for (const flank of [-1, 1] as const) {
        const fSeed = bIdx * 53 + step * 13 + (flank > 0 ? 5 : 2) + 99;
        const r1 = rand(fSeed);
        const r2 = rand(fSeed + 1);
        const r3 = rand(fSeed + 2);

        const width = 5.8 + r1 * 1.4;
        const depth = 6.0 + r2 * 3.4;
        const frontOffset = 7.35 + r3 * 0.35;
        const cx = flank * (frontOffset + depth * 0.5);

        branchLocalWorld.set(cx, 0, cz).applyAxisAngle(up, streetGrp.rotation.y).add(branch.mouthOrigin);

        // Only reject if overlapping a distant loop of the main circuit or an existing main-street building
        let clear = true;
        for (let k = 0; k < SAMPLE_COUNT; k += 3) {
          if (circularSampleDist(k, branch.sampleIndex) <= 14) continue;
          const sp = samples[k].point;
          if ((branchLocalWorld.x - sp.x) ** 2 + (branchLocalWorld.z - sp.z) ** 2 < 10.6 * 10.6) {
            clear = false;
            break;
          }
        }
        if (clear && step === 0) {
          if (placedBuildings.some((p) => Math.hypot(p.x - branchLocalWorld.x, p.z - branchLocalWorld.z) < 5.6)) {
            clear = false;
          }
        }
        if (!clear) continue;

        placedBuildings.push({ x: branchLocalWorld.x, z: branchLocalWorld.z });
        const sb = buildAlleyBuildingGroup(fSeed, width, depth, bIdx * 10 + step);
        sb.position.set(cx, 0, cz);
        sb.rotation.y = flank > 0 ? -Math.PI / 2 : Math.PI / 2;
        streetGrp.add(sb);
      }
    });

    // Tall illuminated cross-alley end building closing the far horizon of the side street
    branchLocalWorld.set(0, 0, 41.5).applyAxisAngle(up, streetGrp.rotation.y).add(branch.mouthOrigin);
    let endClear = true;
    for (let k = 0; k < SAMPLE_COUNT; k += 3) {
      if (circularSampleDist(k, branch.sampleIndex) <= 14) continue;
      const sp = samples[k].point;
      if ((branchLocalWorld.x - sp.x) ** 2 + (branchLocalWorld.z - sp.z) ** 2 < 12.0 * 12.0) {
        endClear = false;
        break;
      }
    }
    if (endClear) {
      const endSeed = bIdx * 79 + 404;
      const endBldg = buildAlleyBuildingGroup(endSeed, 11.4, 7.6, bIdx + 7);
      endBldg.position.set(0, 0, 43.2);
      endBldg.rotation.y = Math.PI;
      streetGrp.add(endBldg);
    }

    // Cross-street utility poles, overhead power cables & lantern strands
    [10.5, 22.5, 34.5].forEach((lineZ, lIdx) => {
      const poleL = new THREE.Mesh(poleGeo, darkWallMat);
      poleL.position.set(-(BARRIER_HALF_WIDTH + 0.95), 4.8, lineZ);
      const poleR = new THREE.Mesh(poleGeo, darkWallMat);
      poleR.position.set(BARRIER_HALF_WIDTH + 0.95, 4.8, lineZ);
      streetGrp.add(poleL, poleR);

      [8.5, 7.8].forEach((h, cIdx) => {
        const cCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(-(BARRIER_HALF_WIDTH + 0.95), h, lineZ),
          new THREE.Vector3(0, h - 0.85 - cIdx * 0.2, lineZ + 0.35),
          new THREE.Vector3(BARRIER_HALF_WIDTH + 0.95, h, lineZ),
        ]);
        const cGeo = regGeo(new THREE.TubeGeometry(cCurve, 10, 0.028, 4, false));
        streetGrp.add(new THREE.Mesh(cGeo, cableMat));
        if (cIdx === 1 && lIdx < 2) {
          for (let l = 1; l <= 4; l++) {
            const lp = cCurve.getPointAt(l / 5);
            const lantern = new THREE.Mesh(lanternGeo, l % 2 === 0 ? lanternAmberMat : lanternRedMat);
            lantern.position.set(lp.x, lp.y - 0.28, lp.z);
            streetGrp.add(lantern);
          }
        }
      });
    });

    // AIRTIGHT RACING BLOCKADE across the intersection mouth (aligned at BARRIER_HALF_WIDTH = 5.85)
    const blockadeZ = BARRIER_HALF_WIDTH - ROAD_HALF_WIDTH + 0.14;
    const coneList: THREE.Group[] = [];
    const boardList: THREE.Group[] = [];
    const barrierList: THREE.Mesh[] = [];

    // 1. Five interlocking red-and-white Jersey barriers spanning corner-to-corner
    for (let j = -2; j <= 2; j++) {
      const jb = new THREE.Mesh(jerseyGeo, jerseyMat);
      jb.position.set(j * 2.28, 0, blockadeZ);
      jb.castShadow = true;
      jb.receiveShadow = true;
      streetGrp.add(jb);
      barrierList.push(jb);
    }

    // 2. Twin illuminated directional chevron arrow boards pointing along race direction (+s.tangent)
    const chevronMat = branch.side === -1 ? chevronRightMat : chevronLeftMat;
    [-2.45, 2.45].forEach((bx, boardIdx) => {
      const boardGrp = new THREE.Group();
      boardGrp.position.set(bx, 0, blockadeZ + 0.24);

      const legL = new THREE.Mesh(signLegGeo, gantrySteelMat);
      legL.position.set(-1.35, 1.02, 0.08);
      const legR = new THREE.Mesh(signLegGeo, gantrySteelMat);
      legR.position.set(1.35, 1.02, 0.08);

      const backing = new THREE.Mesh(chevronBackingGeo, gantrySteelMat);
      backing.position.set(0, 1.56, 0);

      const face = new THREE.Mesh(chevronPanelGeo, chevronMat);
      face.position.set(0, 1.56, -0.08);
      face.rotation.y = Math.PI; // Faces inward onto the track (-Z_street)

      const beaconL = new THREE.Mesh(beaconGeo, boardIdx === 0 ? beaconMatA : beaconMatB);
      beaconL.position.set(-1.55, 2.15, 0);
      const beaconR = new THREE.Mesh(beaconGeo, boardIdx === 0 ? beaconMatB : beaconMatA);
      beaconR.position.set(1.55, 2.15, 0);

      boardGrp.add(legL, legR, backing, face, beaconL, beaconR);
      streetGrp.add(boardGrp);
      boardList.push(boardGrp);
    });

    // 3. Stepped orange/white reflective traffic cones along the curb seam & corners
    [-5.35, -3.45, -1.14, 1.14, 3.45, 5.35].forEach((cx) => {
      const coneGrp = new THREE.Group();
      coneGrp.position.set(cx, 0, blockadeZ - 0.38);
      const cone = new THREE.Mesh(coneGeo, coneOrangeMat);
      const collar = new THREE.Mesh(coneStripeGeo, coneStripeMat);
      collar.position.set(0, 0.34, 0);
      coneGrp.add(cone, collar);
      streetGrp.add(coneGrp);
      coneList.push(coneGrp);
    });

    blockadeRigs.push({
      sampleIndex: branch.sampleIndex,
      side: branch.side,
      cones: coneList,
      boards: boardList,
      barriers: barrierList,
      shake: 0,
    });

    group.add(streetGrp);
  });

  // 9. Braking Marker Boards (150, 100, 50) tucked neatly along curb edge
  const boardGeo = regGeo(new THREE.PlaneGeometry(1.15, 1.15));
  const boardPostGeo = regGeo(new THREE.CylinderGeometry(0.06, 0.07, 1.85, 8));
  [58, 66, 74, 365, 373, 381].forEach((sIdx, idx) => {
    const s = samples[sIdx];
    const side = idx < 3 ? -1 : 1;
    const pos = s.point.clone().addScaledVector(s.right, side * (BARRIER_HALF_WIDTH + 0.45));
    const bGroup = new THREE.Group();
    bGroup.position.set(pos.x, 0, pos.z);
    bGroup.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);

    const post = new THREE.Mesh(boardPostGeo, gantrySteelMat);
    post.position.y = 0.92;
    const boardMat = regMat(
      new THREE.MeshBasicMaterial({
        map: textures.brakeBoardMaps[idx % 3],
        side: THREE.DoubleSide,
      })
    );
    const board = new THREE.Mesh(boardGeo, boardMat);
    board.position.y = 1.75;
    bGroup.add(post, board);
    group.add(bGroup);
  });

  // 10. Tall Background City Towers Looming High Behind the Narrow Alley Rooftops
  const towerFacadeMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({
        map: textures.facadeAtlasMap,
        emissiveMap: textures.facadeAtlasMap,
        emissive: new THREE.Color(0xb8c7e8),
        emissiveIntensity: 0.46,
        roughness: 0.4,
        metalness: 0.25,
      }),
      { shadowTint: 0x0e1222, rimColor: 0x38bdf8, rimStrength: 0.35 }
    )
  );
  const spireMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: 0x161c2c, metalness: 0.45, roughness: 0.34 }),
      { shadowTint: 0x0a0d17, rimColor: 0x38bdf8, rimStrength: 0.45 }
    )
  );
  const neonTrimMats = [
    regMat(new THREE.MeshBasicMaterial({ color: 0x22d3ee })),
    regMat(new THREE.MeshBasicMaterial({ color: 0xf43f5e })),
    regMat(new THREE.MeshBasicMaterial({ color: 0xf59e0b })),
  ];

  const modes: ('oct' | 'lshape' | 'hex')[] = ['oct', 'lshape', 'hex', 'oct'];
  const tierGeos = modes.map((mode, mIdx) => {
    const shape = createChamferedPolygonShape(18 + mIdx * 2, 18 + (mIdx % 2) * 3, 3.6, mode);
    const geo = regGeo(
      new THREE.ExtrudeGeometry(shape, {
        depth: 1,
        bevelEnabled: true,
        bevelThickness: 0.04,
        bevelSize: 0.45,
        bevelSegments: 2,
      })
    );
    geo.rotateX(-Math.PI / 2);
    return geo;
  });
  const crownGeo = regGeo(new THREE.ConeGeometry(4.6, 16, 6));
  const antennaGeo = regGeo(new THREE.CylinderGeometry(0.18, 0.38, 18, 6));
  const bandGeo = regGeo(
    new THREE.ExtrudeGeometry(createChamferedPolygonShape(19.2, 19.2, 3.6, 'oct'), {
      depth: 0.75,
      bevelEnabled: false,
    })
  );
  bandGeo.rotateX(-Math.PI / 2);

  const bgTowers: { x: number; z: number; h: number; w: number; seed: number }[] = [];
  for (let i = 0; i < 160; i++) {
    const ang = rand(i * 5 + 1) * Math.PI * 2;
    const rad = 32 + rand(i * 5 + 2) * 290;
    const tx = 86 + Math.cos(ang) * rad;
    const tz = Math.sin(ang) * rad;

    let minDistSq = Infinity;
    for (let s = 0; s < SAMPLE_COUNT; s += 4) {
      const sp = samples[s].point;
      const dSq = (tx - sp.x) ** 2 + (tz - sp.z) ** 2;
      if (dSq < minDistSq) minDistSq = dSq;
    }
    if (minDistSq < 30 * 30) continue;

    // Keep background towers out of branching cross-street corridors
    const inCrossStreet = intersections.some((b) => {
      const dx = tx - b.mouthOrigin.x;
      const dz = tz - b.mouthOrigin.z;
      const projOut = dx * b.dir.x + dz * b.dir.z;
      const projLat = dx * b.tangent.x + dz * b.tangent.z;
      return projOut > -4 && projOut < 48 && Math.abs(projLat) < 16;
    });
    if (inCrossStreet) continue;

    const tooClose = bgTowers.some((c) => Math.hypot(c.x - tx, c.z - tz) < 32);
    if (tooClose) continue;

    bgTowers.push({
      x: tx,
      z: tz,
      h: 48 + rand(i * 7 + 3) * 95 + (rad > 175 ? 36 : 0),
      w: 0.88 + rand(i * 11 + 4) * 0.72,
      seed: i,
    });
    if (bgTowers.length >= 44) break;
  }

  bgTowers.forEach((b, idx) => {
    const bGrp = new THREE.Group();
    bGrp.position.set(b.x, -1.0, b.z);
    bGrp.rotation.y = rand(b.seed * 3) * Math.PI * 2;

    const archetype = idx % tierGeos.length;
    const baseH = b.h * 0.34;
    const midH = b.h * 0.44;
    const topH = b.h * 0.22;

    const baseMesh = new THREE.Mesh(tierGeos[archetype], towerFacadeMat);
    baseMesh.scale.set(b.w * 1.18, baseH, b.w * 1.18);
    bGrp.add(baseMesh);

    const midMesh = new THREE.Mesh(tierGeos[(archetype + 1) % tierGeos.length], towerFacadeMat);
    midMesh.position.y = baseH;
    midMesh.scale.set(b.w * 0.86, midH, b.w * 0.86);
    bGrp.add(midMesh);

    const topMesh = new THREE.Mesh(tierGeos[(archetype + 2) % tierGeos.length], towerFacadeMat);
    topMesh.position.y = baseH + midH;
    topMesh.scale.set(b.w * 0.58, topH, b.w * 0.58);
    bGrp.add(topMesh);

    const trimMat = neonTrimMats[idx % neonTrimMats.length];
    const trimBand = new THREE.Mesh(bandGeo, trimMat);
    trimBand.position.y = baseH + midH - 0.6;
    trimBand.scale.set(b.w * 0.88, 1, b.w * 0.88);
    bGrp.add(trimBand);

    const crown = new THREE.Mesh(crownGeo, spireMat);
    crown.position.y = b.h + 7.5;
    crown.scale.set(b.w * 0.75, 1, b.w * 0.75);
    bGrp.add(crown);

    if (idx % 2 === 0) {
      const ant = new THREE.Mesh(antennaGeo, spireMat);
      ant.position.y = b.h + 20;
      const tipBeacon = new THREE.Mesh(lightBulbGeo, trimMat);
      tipBeacon.position.y = b.h + 29;
      bGrp.add(ant, tipBeacon);
    }

    group.add(bGrp);
  });

  // 11. Animated Elevated Monorail Viaduct
  const monorailCurve = new THREE.CatmullRomCurve3(
    [
      new THREE.Vector3(-42, 24, 110),
      new THREE.Vector3(-28, 24, -45),
      new THREE.Vector3(38, 26, -120),
      new THREE.Vector3(140, 27, -80),
      new THREE.Vector3(158, 25, 30),
      new THREE.Vector3(85, 24, 115),
    ],
    true
  );
  const viaductGeo = regGeo(new THREE.TubeGeometry(monorailCurve, 140, 0.78, 8, true));
  const viaductMesh = new THREE.Mesh(viaductGeo, spireMat);
  group.add(viaductMesh);

  const monoPylonGeo = regGeo(new THREE.CylinderGeometry(0.75, 1.35, 27, 8));
  for (let i = 0; i < 14; i++) {
    const t = i / 14;
    const p = monorailCurve.getPointAt(t);
    const pylon = new THREE.Mesh(monoPylonGeo, gantrySteelMat);
    pylon.position.set(p.x, p.y * 0.5 - 1.5, p.z);
    group.add(pylon);
  }

  const trainCars: THREE.Group[] = [];
  const coachShape = createChamferedPolygonShape(2.4, 9.2, 0.45, 'oct');
  const coachGeo = regGeo(
    new THREE.ExtrudeGeometry(coachShape, { depth: 2.4, bevelEnabled: true, bevelThickness: 0.16, bevelSize: 0.16, bevelSegments: 2 })
  );
  coachGeo.rotateX(Math.PI / 2);
  const trainBodyMat = regMat(
    applyAnimeToonShader(
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.3, roughness: 0.25 }),
      { shadowTint: 0x1e2538, rimColor: 0x22d3ee, rimStrength: 0.6 }
    )
  );
  const windowStripGeo = regGeo(new THREE.BoxGeometry(2.55, 0.45, 7.6));
  const windowGlowMat = regMat(new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));

  for (let c = 0; c < 4; c++) {
    const carGrp = new THREE.Group();
    const shell = new THREE.Mesh(coachGeo, trainBodyMat);
    shell.position.y = 2.0;
    const win = new THREE.Mesh(windowStripGeo, windowGlowMat);
    win.position.y = 1.4;
    carGrp.add(shell, win);
    group.add(carGrp);
    trainCars.push(carGrp);
  }

  const getClosestSample = (x: number, z: number, hintIndex?: number) => {
    let bestIdx = 0;
    let bestDistSq = Infinity;

    if (hintIndex !== undefined) {
      const windowRadius = 35;
      for (let offset = -windowRadius; offset <= windowRadius; offset++) {
        const idx = (hintIndex + offset + SAMPLE_COUNT) % SAMPLE_COUNT;
        const p = samples[idx].point;
        const dSq = (x - p.x) ** 2 + (z - p.z) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = idx;
        }
      }
      if (bestDistSq > 40 * 40) {
        bestDistSq = Infinity;
        for (let i = 0; i < SAMPLE_COUNT; i++) {
          const p = samples[i].point;
          const dSq = (x - p.x) ** 2 + (z - p.z) ** 2;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestIdx = i;
          }
        }
      }
    } else {
      for (let i = 0; i < SAMPLE_COUNT; i++) {
        const p = samples[i].point;
        const dSq = (x - p.x) ** 2 + (z - p.z) ** 2;
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          bestIdx = i;
        }
      }
    }

    const s = samples[bestIdx];
    const dx = x - s.point.x;
    const dz = z - s.point.z;
    const signedLateral = dx * s.right.x + dz * s.right.z;

    return {
      index: bestIdx,
      t: s.t,
      distanceFromCenter: Math.abs(signedLateral),
      signedLateral,
      point: s.point,
      tangent: s.tangent,
      right: s.right,
    };
  };

  const setCountdownLights = (stage: number) => {
    for (let i = 0; i < 3; i++) {
      const mat = lightMaterials[i];
      if (stage === 4) {
        mat.color.setHex(0x22c55e);
      } else if (stage >= i + 1) {
        mat.color.setHex(0xef4444);
      } else {
        mat.color.setHex(0x1e293b);
      }
    }
  };

  const setTimeOfDay = (preset: TimeOfDay) => {
    if (preset === 'midnight') {
      roadFogColorUniform.value.setHex(0x060911);
      roadFogDensityUniform.value = 0.0021;
      roadPuddleBoostUniform.value = 1.05;
      roadRainStrengthUniform.value = 0.9;
      deckMat.color.setHex(0x8a95ad);
    } else if (preset === 'rain') {
      roadFogColorUniform.value.setHex(0x070b13);
      roadFogDensityUniform.value = 0.0026;
      roadPuddleBoostUniform.value = 1.3;
      roadRainStrengthUniform.value = 1.3;
      deckMat.color.setHex(0x7c8ca8);
    } else {
      roadFogColorUniform.value.setHex(0x0a0c16);
      roadFogDensityUniform.value = 0.0019;
      roadPuddleBoostUniform.value = 0.95;
      roadRainStrengthUniform.value = 0.65;
      deckMat.color.setHex(0x9699ad);
    }
  };

  const notifyWallImpact = (sampleIndex: number, side: -1 | 1, intensity: number) => {
    for (const rig of blockadeRigs) {
      if (rig.side === side && circularSampleDist(sampleIndex, rig.sampleIndex) <= 4) {
        rig.shake = Math.min(1.0, Math.max(rig.shake, intensity));
      }
    }
  };

  const trainPos = new THREE.Vector3();
  const trainTan = new THREE.Vector3();
  let lastAnimElapsed = 0;
  const updateAnimation = (elapsed: number) => {
    const dtAnim = Math.min(0.05, Math.max(0.001, elapsed - lastAnimElapsed));
    lastAnimElapsed = elapsed;
    roadTimeUniform.value = elapsed;

    // Alternating night-race hazard beacon pulse on intersection blockades
    const pulseA = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(elapsed * 6.5));
    const pulseB = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(elapsed * 6.5 + Math.PI));
    beaconMatA.color.setRGB(1.0 * pulseA, 0.62 * pulseA, 0.08 * pulseA);
    beaconMatB.color.setRGB(0.14 * pulseB, 0.84 * pulseB, 1.0 * pulseB);

    // Physical impact jolt & rattle on hit intersection blockades & cones
    for (const rig of blockadeRigs) {
      if (rig.shake > 0.004) {
        rig.shake = THREE.MathUtils.damp(rig.shake, 0, 7.5, dtAnim);
        const s = rig.shake;
        rig.cones.forEach((cone, cIdx) => {
          cone.rotation.x = Math.sin(elapsed * 28 + cIdx * 1.4) * s * 0.42;
          cone.rotation.z = Math.cos(elapsed * 24 + cIdx * 1.9) * s * 0.35;
          cone.position.y = Math.abs(Math.sin(elapsed * 20 + cIdx)) * s * 0.22;
        });
        rig.boards.forEach((board, bIdx) => {
          board.rotation.x = Math.sin(elapsed * 22 + bIdx * 1.1) * s * 0.18;
        });
        rig.barriers.forEach((bar, jIdx) => {
          bar.rotation.x = Math.sin(elapsed * 18 + jIdx * 0.7) * s * 0.08;
        });
      }
    }

    const baseT = (elapsed * 0.035) % 1;
    for (let i = 0; i < trainCars.length; i++) {
      const carT = (baseT - i * 0.017 + 1) % 1;
      monorailCurve.getPointAt(carT, trainPos);
      monorailCurve.getTangentAt(carT, trainTan);
      const car = trainCars[i];
      car.position.copy(trainPos);
      car.position.y += 0.9;
      car.rotation.y = Math.atan2(trainTan.x, trainTan.z);
    }
  };

  const updateReflectorSize = (width: number, height: number) => {
    if (!roadReflector) return;
    const rt = roadReflector.getRenderTarget();
    rt.setSize(
      Math.max(480, Math.round(width * 0.72)),
      Math.max(320, Math.round(height * 0.72))
    );
  };

  return {
    group,
    curve,
    samples,
    totalLength,
    roadHalfWidth: ROAD_HALF_WIDTH,
    barrierHalfWidth: BARRIER_HALF_WIDTH,
    svgPathPoints,
    getClosestSample,
    setCountdownLights,
    setTimeOfDay,
    notifyWallImpact,
    updateAnimation,
    updateReflectorSize,
    dispose: () => {
      roadReflector?.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}
