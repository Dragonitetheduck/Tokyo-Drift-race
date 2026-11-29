import * as THREE from 'three';
import { ProceduralTextureSet } from './textures';

interface Particle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  sizeStart: number;
  sizeEnd: number;
  r: number;
  g: number;
  b: number;
  gravity: number;
}

const MAX_PARTICLES = 420;

export interface ParticleSystem {
  points: THREE.Points;
  emitSmoke: (x: number, y: number, z: number, vx: number, vy: number, vz: number) => void;
  emitNitro: (x: number, y: number, z: number, vx: number, vy: number, vz: number) => void;
  emitSpark: (x: number, y: number, z: number, vx: number, vy: number, vz: number) => void;
  emitDebris: (x: number, y: number, z: number, vx: number, vy: number, vz: number, isRed?: boolean) => void;
  emitCyberMote: (x: number, y: number, z: number) => void;
  emitRaindrop: (x: number, y: number, z: number) => void;
  update: (dt: number) => void;
  dispose: () => void;
}

export function createParticleSystem(textures: ProceduralTextureSet): ParticleSystem {
  const particles: Particle[] = Array.from({ length: MAX_PARTICLES }, () => ({
    active: false,
    x: 0,
    y: -999,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
    maxLife: 1,
    sizeStart: 1,
    sizeEnd: 2,
    r: 1,
    g: 1,
    b: 1,
    gravity: 0,
  }));

  const positions = new Float32Array(MAX_PARTICLES * 3);
  const colors = new Float32Array(MAX_PARTICLES * 3);
  const sizes = new Float32Array(MAX_PARTICLES);
  const alphas = new Float32Array(MAX_PARTICLES);

  for (let i = 0; i < MAX_PARTICLES; i++) {
    positions[i * 3 + 1] = -999;
    sizes[i] = 0;
    alphas[i] = 0;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));

  const material = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: textures.particleMap },
      uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) },
    },
    vertexShader: `
      attribute float aSize;
      attribute float aAlpha;
      varying vec3 vColor;
      varying float vAlpha;
      uniform float uPixelRatio;

      void main() {
        vColor = color;
        vAlpha = aAlpha;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = aSize * uPixelRatio * (320.0 / max(-mvPosition.z, 1.0));
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      varying vec3 vColor;
      varying float vAlpha;

      void main() {
        vec4 tex = texture2D(uMap, gl_PointCoord);
        float alpha = tex.a * vAlpha;
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(vColor, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    vertexColors: true,
    blending: THREE.NormalBlending,
  });

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;

  let cursor = 0;
  const spawn = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    maxLife: number,
    sizeStart: number,
    sizeEnd: number,
    r: number,
    g: number,
    b: number,
    gravity = 0
  ) => {
    const p = particles[cursor];
    cursor = (cursor + 1) % MAX_PARTICLES;
    p.active = true;
    p.x = x;
    p.y = y;
    p.z = z;
    p.vx = vx;
    p.vy = vy;
    p.vz = vz;
    p.life = 0;
    p.maxLife = maxLife;
    p.sizeStart = sizeStart;
    p.sizeEnd = sizeEnd;
    p.r = r;
    p.g = g;
    p.b = b;
    p.gravity = gravity;
  };

  const emitSmoke = (x: number, y: number, z: number, vx: number, vy: number, vz: number) => {
    spawn(x, y, z, vx, vy, vz, 0.5 + Math.random() * 0.25, 0.45, 2.1, 0.72, 0.82, 0.96, 0);
  };

  const emitNitro = (x: number, y: number, z: number, vx: number, vy: number, vz: number) => {
    const cyan = Math.random() > 0.35;
    spawn(
      x,
      y,
      z,
      vx,
      vy,
      vz,
      0.22 + Math.random() * 0.12,
      0.42,
      0.95,
      cyan ? 0.22 : 1.0,
      cyan ? 0.86 : 0.65,
      cyan ? 1.0 : 0.2,
      0
    );
  };

  const emitSpark = (x: number, y: number, z: number, vx: number, vy: number, vz: number) => {
    const hot = Math.random() > 0.25;
    spawn(
      x,
      y,
      z,
      vx,
      vy,
      vz,
      0.32 + Math.random() * 0.22,
      0.3,
      0.06,
      1.0,
      hot ? 0.76 : 0.42,
      hot ? 0.28 : 0.12,
      18
    );
  };

  const emitDebris = (x: number, y: number, z: number, vx: number, vy: number, vz: number, isRed = false) => {
    spawn(
      x,
      y,
      z,
      vx,
      vy,
      vz,
      0.55 + Math.random() * 0.35,
      0.38,
      0.22,
      isRed ? 0.95 : 0.35,
      isRed ? 0.24 : 0.42,
      isRed ? 0.2 : 0.52,
      24
    );
  };

  const emitCyberMote = (x: number, y: number, z: number) => {
    const r = Math.random();
    const isCyan = r < 0.5;
    const isMagenta = r >= 0.5 && r < 0.82;
    spawn(
      x,
      y,
      z,
      (Math.random() - 0.5) * 1.8,
      0.25 + Math.random() * 0.5,
      (Math.random() - 0.5) * 1.8,
      2.2 + Math.random() * 1.4,
      0.18,
      0.1,
      isCyan ? 0.25 : isMagenta ? 0.96 : 1.0,
      isCyan ? 0.9 : isMagenta ? 0.42 : 0.82,
      isCyan ? 1.0 : isMagenta ? 0.85 : 0.25
    );
  };

  const emitRaindrop = (x: number, y: number, z: number) => {
    const cyanTint = Math.random() > 0.45;
    spawn(
      x,
      y,
      z,
      (Math.random() - 0.5) * 0.6,
      -(16 + Math.random() * 8),
      (Math.random() - 0.5) * 0.6,
      0.48 + Math.random() * 0.2,
      0.13,
      0.09,
      cyanTint ? 0.65 : 0.92,
      cyanTint ? 0.9 : 0.78,
      1.0
    );
  };

  const update = (dt: number) => {
    const posAttr = geometry.attributes.position as THREE.BufferAttribute;
    const colAttr = geometry.attributes.color as THREE.BufferAttribute;
    const sizeAttr = geometry.attributes.aSize as THREE.BufferAttribute;
    const alphaAttr = geometry.attributes.aAlpha as THREE.BufferAttribute;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = particles[i];
      if (!p.active) {
        alphas[i] = 0;
        continue;
      }

      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        alphas[i] = 0;
        positions[i * 3 + 1] = -999;
        continue;
      }

      const t = p.life / p.maxLife;
      if (p.gravity > 0) {
        p.vy -= p.gravity * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.gravity > 0 && p.y < 0.06) {
        p.y = 0.06;
        p.vy = Math.abs(p.vy) * 0.42;
      }
      p.vx *= 0.96;
      p.vz *= 0.96;

      positions[i * 3] = p.x;
      positions[i * 3 + 1] = p.y;
      positions[i * 3 + 2] = p.z;

      colors[i * 3] = p.r;
      colors[i * 3 + 1] = p.g;
      colors[i * 3 + 2] = p.b;

      sizes[i] = THREE.MathUtils.lerp(p.sizeStart, p.sizeEnd, t);
      alphas[i] = (1 - t) * (1 - t) * 0.65;
    }

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    sizeAttr.needsUpdate = true;
    alphaAttr.needsUpdate = true;
  };

  return {
    points,
    emitSmoke,
    emitNitro,
    emitSpark,
    emitDebris,
    emitCyberMote,
    emitRaindrop,
    update,
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
