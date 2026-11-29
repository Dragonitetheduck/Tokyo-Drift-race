import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TimeOfDay } from './types';

export interface SkyAndLightingRig {
  sunLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  rimLight: THREE.DirectionalLight;
  applyPreset: (preset: TimeOfDay, scene: THREE.Scene) => void;
  updateTime: (elapsed: number) => void;
  dispose: () => void;
}

interface LightingPresetConfig {
  zenithColor: string;
  midSkyColor: string;
  horizonColor: string;
  groundColor: string;
  starAlpha: number;
  cloudAlpha: number;
  sunColor: THREE.Color;
  sunDir: THREE.Vector3;
  sunIntensity: number;
  hemiSky: THREE.Color;
  hemiGround: THREE.Color;
  hemiIntensity: number;
  rimColor: THREE.Color;
  rimIntensity: number;
  fogColor: THREE.Color;
  fogDensity: number;
}

const PRESETS: Record<TimeOfDay, LightingPresetConfig> = {
  midnight: {
    zenithColor: '#020408',
    midSkyColor: '#050811',
    horizonColor: '#0a101d',
    groundColor: '#04060b',
    starAlpha: 0.45,
    cloudAlpha: 0.14,
    sunColor: new THREE.Color('#c8ddf5'),
    sunDir: new THREE.Vector3(-0.48, 0.72, -0.52).normalize(),
    sunIntensity: 1.9,
    hemiSky: new THREE.Color('#304160'),
    hemiGround: new THREE.Color('#14111c'),
    hemiIntensity: 1.0,
    rimColor: new THREE.Color('#38bdf8'),
    rimIntensity: 0.95,
    fogColor: new THREE.Color('#060911'),
    fogDensity: 0.0021,
  },
  rain: {
    zenithColor: '#020307',
    midSkyColor: '#060a13',
    horizonColor: '#0b1220',
    groundColor: '#04060a',
    starAlpha: 0.06,
    cloudAlpha: 0.28,
    sunColor: new THREE.Color('#a5e1f5'),
    sunDir: new THREE.Vector3(0.42, 0.76, -0.45).normalize(),
    sunIntensity: 1.7,
    hemiSky: new THREE.Color('#2a425c'),
    hemiGround: new THREE.Color('#111622'),
    hemiIntensity: 1.05,
    rimColor: new THREE.Color('#22d3ee'),
    rimIntensity: 1.0,
    fogColor: new THREE.Color('#070b13'),
    fogDensity: 0.0026,
  },
  dusk: {
    zenithColor: '#04060e',
    midSkyColor: '#0b1020',
    horizonColor: '#1c1828',
    groundColor: '#05060c',
    starAlpha: 0.28,
    cloudAlpha: 0.2,
    sunColor: new THREE.Color('#ffb884'),
    sunDir: new THREE.Vector3(0.72, 0.42, -0.55).normalize(),
    sunIntensity: 2.05,
    hemiSky: new THREE.Color('#475275'),
    hemiGround: new THREE.Color('#1a141d'),
    hemiIntensity: 1.05,
    rimColor: new THREE.Color('#fb7185'),
    rimIntensity: 0.9,
    fogColor: new THREE.Color('#0a0c16'),
    fogDensity: 0.0019,
  },
};

function buildDarkNightEquirectCanvas(cfg: LightingPresetConfig): HTMLCanvasElement {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, cfg.zenithColor);
  grad.addColorStop(0.32, cfg.midSkyColor);
  grad.addColorStop(0.5, cfg.horizonColor);
  grad.addColorStop(0.56, cfg.groundColor);
  grad.addColorStop(1.0, cfg.groundColor);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle dark drifting night cloud bands (never cartoonish purple)
  for (let i = 0; i < 42; i++) {
    const cx = ((Math.sin(i * 19.3) * 0.5 + 0.5) * w) % w;
    const cy = h * (0.14 + (Math.sin(i * 7.1) * 0.5 + 0.5) * 0.32);
    const rx = 90 + (i % 5) * 38;
    const ry = 14 + (i % 3) * 9;
    const cGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, rx);
    cGrad.addColorStop(0, `rgba(22, 32, 52, ${cfg.cloudAlpha})`);
    cGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(1, ry / rx);
    ctx.fillStyle = cGrad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Subtle dim stars high overhead
  if (cfg.starAlpha > 0.08) {
    for (let i = 0; i < 160; i++) {
      const sx = ((Math.sin(i * 127.1 + 3.1) * 43758.5453) % 1 + 1) % 1;
      const sy = ((Math.sin(i * 269.5 + 7.4) * 29713.1234) % 1 + 1) % 1;
      const x = sx * w;
      const y = sy * h * 0.42;
      const alpha = cfg.starAlpha * (0.3 + (i % 4) * 0.22);
      ctx.fillStyle = `rgba(215, 232, 255, ${alpha})`;
      ctx.fillRect(x, y, i % 7 === 0 ? 2 : 1.2, i % 7 === 0 ? 2 : 1.2);
    }
  }

  return canvas;
}

export function createSkyAndLighting(
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean
): SkyAndLightingRig {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const fallbackEnv = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = fallbackEnv;

  const envCache = new Map<TimeOfDay, { bgTex: THREE.Texture; envTex: THREE.Texture }>();

  const sunLight = new THREE.DirectionalLight(0xc8ddf5, 1.9);
  sunLight.castShadow = !isSoftwareGl;
  sunLight.shadow.mapSize.width = 2048;
  sunLight.shadow.mapSize.height = 2048;
  sunLight.shadow.camera.near = 5;
  sunLight.shadow.camera.far = 220;
  const d = 52;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  sunLight.shadow.normalBias = 0.025;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0x304160, 0x14111c, 1.0);
  scene.add(hemiLight);

  const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.95);
  rimLight.position.set(-40, 26, 40);
  scene.add(rimLight);

  const applyPreset = (preset: TimeOfDay, targetScene: THREE.Scene) => {
    const cfg = PRESETS[preset];

    sunLight.color.copy(cfg.sunColor);
    sunLight.intensity = cfg.sunIntensity;
    sunLight.position.copy(cfg.sunDir).multiplyScalar(110);

    hemiLight.color.copy(cfg.hemiSky);
    hemiLight.groundColor.copy(cfg.hemiGround);
    hemiLight.intensity = cfg.hemiIntensity;

    rimLight.color.copy(cfg.rimColor);
    rimLight.intensity = cfg.rimIntensity;

    targetScene.fog = new THREE.FogExp2(cfg.fogColor.getHex(), cfg.fogDensity);
    targetScene.environmentIntensity = 0.88;

    let cached = envCache.get(preset);
    if (!cached) {
      const equirectCanvas = buildDarkNightEquirectCanvas(cfg);
      const bgTex = new THREE.CanvasTexture(equirectCanvas);
      bgTex.mapping = THREE.EquirectangularReflectionMapping;
      bgTex.colorSpace = THREE.SRGBColorSpace;
      bgTex.needsUpdate = true;

      const envTex = pmrem.fromEquirectangular(bgTex).texture;
      cached = { bgTex, envTex };
      envCache.set(preset, cached);
    }

    targetScene.background = cached.bgTex;
    targetScene.environment = cached.envTex;
  };

  return {
    sunLight,
    hemiLight,
    rimLight,
    applyPreset,
    updateTime: () => {},
    dispose: () => {
      fallbackEnv.dispose();
      envCache.forEach(({ bgTex, envTex }) => {
        bgTex.dispose();
        envTex.dispose();
      });
      pmrem.dispose();
    },
  };
}
