import * as THREE from 'three';

import wetStreetUrl from '../assets/images/wet_street_tex_1795932720085.jpg';
import cyberFacadeUrl from '../assets/images/cyber_facade_atlas_1795931936144.jpg';
import cyberHoloSignsUrl from '../assets/images/cyber_holo_signs_1795931936532.jpg';
import alleyShopsUrl from '../assets/images/alley_shops_atlas_1795932720570.jpg';
import alleyHomesUrl from '../assets/images/alley_homes_atlas_1795932721969.jpg';
import alleyNeonSignsUrl from '../assets/images/alley_neon_signs_1795932721163.jpg';

export interface ProceduralTextureSet {
  asphaltMap: THREE.CanvasTexture;
  curbMap: THREE.CanvasTexture;
  startLineMap: THREE.CanvasTexture;
  urbanDeckMap: THREE.CanvasTexture;
  facadeAtlasMap: THREE.CanvasTexture;
  gantryBannerMap: THREE.CanvasTexture;
  holoBillboardMaps: THREE.CanvasTexture[];
  shopFrontMaps: THREE.CanvasTexture[];
  upperFloorMaps: THREE.CanvasTexture[];
  homeFacadeMaps: THREE.CanvasTexture[];
  sideWallMaps: THREE.CanvasTexture[];
  vendingFrontMap: THREE.CanvasTexture;
  menuStandMap: THREE.CanvasTexture;
  chevronRightMap: THREE.CanvasTexture;
  chevronLeftMap: THREE.CanvasTexture;
  jerseyBarrierMap: THREE.CanvasTexture;
  sideStreetRoadMap: THREE.CanvasTexture;
  verticalSignMaps: THREE.CanvasTexture[];
  horizontalSignMaps: THREE.CanvasTexture[];
  brakeBoardMaps: [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture];
  contactShadowMap: THREE.CanvasTexture;
  particleMap: THREE.CanvasTexture;
  dispose: () => void;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const created: THREE.Texture[] = [];
  const register = <T extends THREE.Texture>(tex: T, isColor: boolean, repeatX = 1, repeatY = 1): T => {
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = maxAnisotropy;
    tex.needsUpdate = true;
    created.push(tex);
    return tex;
  };

  // 1. Real-Inspired Wet Asphalt with Painted Road Designs, Tar Cracks & Gutter Grates (1024x1024)
  const asphaltCanvas = document.createElement('canvas');
  asphaltCanvas.width = 1024;
  asphaltCanvas.height = 1024;
  const actx = asphaltCanvas.getContext('2d')!;

  const drawRealStreetLines = (ctx: CanvasRenderingContext2D, size: number) => {
    // Subtle coarse mineral aggregate stipple across asphalt
    for (let i = 0; i < 3200; i++) {
      const gx = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1 * size;
      const gy = ((Math.sin(i * 78.233) * 29431.123) % 1 + 1) % 1 * size;
      const light = i % 3 === 0;
      ctx.fillStyle = light ? 'rgba(185, 200, 224, 0.08)' : 'rgba(6, 8, 14, 0.18)';
      ctx.fillRect(gx, gy, 2.2, 2.2);
    }

    // Subtle sealed tar cracks meandering across asphalt
    ctx.strokeStyle = 'rgba(7, 9, 15, 0.65)';
    ctx.lineWidth = 3.5;
    for (let c = 0; c < 4; c++) {
      ctx.beginPath();
      let cx = size * (0.18 + c * 0.21);
      let cy = (c * 240) % size;
      ctx.moveTo(cx, cy);
      for (let seg = 0; seg < 6; seg++) {
        cx += Math.sin(c * 5.1 + seg * 2.3) * 32;
        cy += 42;
        ctx.lineTo(cx, cy);
      }
      ctx.stroke();
    }

    // Dark wet tire-wear tracks along left & right lanes
    for (const trackX of [size * 0.29, size * 0.71]) {
      const g = ctx.createLinearGradient(trackX - 85, 0, trackX + 85, 0);
      g.addColorStop(0, 'rgba(6, 9, 16, 0)');
      g.addColorStop(0.5, 'rgba(6, 9, 16, 0.36)');
      g.addColorStop(1, 'rgba(6, 9, 16, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(trackX - 85, 0, 170, size);
    }

    // Cast-iron gutter drain channels & grates along left & right curb edges
    const gutterW = Math.round(size * 0.045);
    ctx.fillStyle = 'rgba(8, 11, 18, 0.88)';
    ctx.fillRect(0, 0, gutterW, size);
    ctx.fillRect(size - gutterW, 0, gutterW, size);

    ctx.fillStyle = '#334155';
    for (let y = 32; y < size; y += 256) {
      for (const gx of [7, size - gutterW + 5]) {
        ctx.fillRect(gx, y, gutterW - 12, 68);
        ctx.fillStyle = '#070a12';
        for (let sl = 6; sl < 62; sl += 9) {
          ctx.fillRect(gx + 4, y + sl, gutterW - 20, 4.5);
        }
        ctx.fillStyle = '#334155';
      }
    }

    // Crisp painted asphalt shoulder lines
    const inset = gutterW + 10;
    const lineW = Math.round(size * 0.014);
    ctx.fillStyle = 'rgba(226, 232, 240, 0.84)';
    ctx.fillRect(inset, 0, lineW, size);
    ctx.fillRect(size - inset - lineW, 0, lineW, size);

    // Asphalt Designs: Japanese-style dashed yellow/white center divider + zebra stop bar + lane arrows & diamonds
    const mid = Math.round(size * 0.5);
    ctx.fillStyle = 'rgba(245, 180, 48, 0.78)';
    for (let y = 22; y < size; y += 128) {
      ctx.fillRect(mid - 14, y, 9, 72);
      ctx.fillRect(mid + 5, y, 9, 72);
    }

    // Zebra crosswalk / pedestrian strip across street band (scuffed slightly into asphalt)
    ctx.fillStyle = 'rgba(232, 238, 248, 0.62)';
    for (let x = inset + 38; x < size - inset - 54; x += 62) {
      ctx.fillRect(x, 68, 34, 96);
    }
    // Stop line before crosswalk
    ctx.fillRect(inset + 26, 188, size * 0.42 - inset, 12);

    // Painted asphalt diamond caution markers & forward lane arrows
    const drawDiamond = (dx: number, dy: number) => {
      ctx.save();
      ctx.strokeStyle = 'rgba(235, 241, 250, 0.68)';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(dx, dy - 46);
      ctx.lineTo(dx + 28, dy);
      ctx.lineTo(dx, dy + 46);
      ctx.lineTo(dx - 28, dy);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    };
    drawDiamond(size * 0.28, 360);
    drawDiamond(size * 0.72, 360);

    const drawArrow = (ax: number, ay: number, dir: 1 | -1) => {
      ctx.save();
      ctx.fillStyle = 'rgba(235, 241, 250, 0.66)';
      ctx.translate(ax, ay);
      ctx.scale(1, dir);
      ctx.fillRect(-10, -24, 20, 66);
      ctx.beginPath();
      ctx.moveTo(0, -64);
      ctx.lineTo(30, -20);
      ctx.lineTo(-30, -20);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    };
    drawArrow(size * 0.28, 720, -1);
    drawArrow(size * 0.72, 720, -1);

    // Scuff / darken paint slightly with fine asphalt speckles so markings sit naturally inside the asphalt
    for (let i = 0; i < 650; i++) {
      const sx = ((Math.sin(i * 45.12) * 31991.7) % 1 + 1) % 1 * size;
      const sy = ((Math.sin(i * 93.47) * 18437.3) % 1 + 1) % 1 * size;
      ctx.fillStyle = 'rgba(18, 22, 32, 0.36)';
      ctx.fillRect(sx, sy, 4, 4);
    }

    // Cast-iron manhole cover with subtle rust/wet edge
    const mx = size * 0.63;
    const my = size * 0.54;
    ctx.beginPath();
    ctx.arc(mx, my, 24, 0, Math.PI * 2);
    ctx.fillStyle = '#1f2937';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#090d16';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(mx, my, 15, 0, Math.PI * 2);
    ctx.strokeStyle = '#334155';
    ctx.stroke();
  };

  actx.fillStyle = '#252b3b';
  actx.fillRect(0, 0, 1024, 1024);
  drawRealStreetLines(actx, 1024);

  const asphaltMap = register(new THREE.CanvasTexture(asphaltCanvas), true, 1, 1);
  asphaltMap.wrapS = THREE.ClampToEdgeWrapping;
  asphaltMap.wrapT = THREE.RepeatWrapping;
  loadImage(wetStreetUrl)
    .then((img) => {
      actx.drawImage(img, 0, 0, 1024, 1024);
      actx.fillStyle = 'rgba(18, 22, 34, 0.14)';
      actx.fillRect(0, 0, 1024, 1024);
      drawRealStreetLines(actx, 1024);
      asphaltMap.needsUpdate = true;
    })
    .catch(() => {});

  // 2. Street Curbs — Concrete & Reflective Night Markers (128x256)
  const curbCanvas = document.createElement('canvas');
  curbCanvas.width = 128;
  curbCanvas.height = 256;
  const cctx = curbCanvas.getContext('2d')!;
  cctx.fillStyle = '#334155';
  cctx.fillRect(0, 0, 128, 128);
  cctx.fillStyle = '#1e293b';
  cctx.fillRect(0, 128, 128, 128);
  cctx.fillStyle = '#38bdf8';
  cctx.fillRect(22, 14, 84, 100);
  cctx.fillStyle = '#e2e8f0';
  cctx.fillRect(22, 142, 84, 100);
  cctx.fillStyle = '#090b18';
  cctx.fillRect(0, 0, 14, 256);
  cctx.fillRect(114, 0, 14, 256);
  cctx.fillRect(0, 124, 128, 8);
  const curbMap = register(new THREE.CanvasTexture(curbCanvas), true, 1, 1);

  // 3. Checkered Start/Finish Line (512x128)
  const startCanvas = document.createElement('canvas');
  startCanvas.width = 512;
  startCanvas.height = 128;
  const sctx = startCanvas.getContext('2d')!;
  const cell = 32;
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 16; col++) {
      sctx.fillStyle = (row + col) % 2 === 0 ? '#E2E8F0' : '#0F1326';
      sctx.fillRect(col * cell, row * cell, cell, cell);
    }
  }
  sctx.fillStyle = '#22D3EE';
  sctx.fillRect(0, 0, 512, 8);
  sctx.fillStyle = '#F59E0B';
  sctx.fillRect(0, 120, 512, 8);
  const startLineMap = register(new THREE.CanvasTexture(startCanvas), true, 1, 1);
  startLineMap.wrapS = THREE.ClampToEdgeWrapping;
  startLineMap.wrapT = THREE.ClampToEdgeWrapping;

  // 4. Wet Japanese Alleyway Brick/Block Sidewalk Tile Pattern (512x512)
  const deckCanvas = document.createElement('canvas');
  deckCanvas.width = 512;
  deckCanvas.height = 512;
  const dctx = deckCanvas.getContext('2d')!;
  dctx.fillStyle = '#141824';
  dctx.fillRect(0, 0, 512, 512);
  const bw = 64;
  const bh = 32;
  for (let row = 0; row < 16; row++) {
    const off = (row % 2) * 32;
    for (let col = -1; col < 9; col++) {
      const shade = 24 + ((row * 13 + col * 7) % 14);
      dctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 12})`;
      dctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
    }
  }
  const urbanDeckMap = register(new THREE.CanvasTexture(deckCanvas), true, 72, 72);

  // 5. High-Rise Background Skyscraper Facade Atlas (1024x1024)
  const facadeCanvas = document.createElement('canvas');
  facadeCanvas.width = 1024;
  facadeCanvas.height = 1024;
  const fctx = facadeCanvas.getContext('2d')!;
  fctx.fillStyle = '#182038';
  fctx.fillRect(0, 0, 1024, 1024);
  for (let r = 0; r < 16; r++) {
    for (let c = 0; c < 8; c++) {
      if ((r * 7 + c * 11) % 5 !== 0) {
        fctx.fillStyle = (r + c) % 3 === 0 ? '#38bdf8' : (r + c) % 4 === 0 ? '#f472b6' : '#fbbf24';
        fctx.fillRect(c * 128 + 20, r * 64 + 14, 88, 34);
      }
    }
  }
  const facadeAtlasMap = register(new THREE.CanvasTexture(facadeCanvas), true, 1, 2);
  loadImage(cyberFacadeUrl)
    .then((img) => {
      fctx.drawImage(img, 0, 0, 1024, 1024);
      facadeAtlasMap.needsUpdate = true;
    })
    .catch(() => {});

  // 6. Trackside Holographic Race Billboards & Start Gantry Banner
  const holoCropSpecs = [
    { sx: 0.06, sy: 0.08, sw: 0.275, sh: 0.23, title: 'TOKYO', color: '#22d3ee' },
    { sx: 0.365, sy: 0.08, sw: 0.275, sh: 0.23, title: 'DRIFT', color: '#f59e0b' },
    { sx: 0.68, sy: 0.08, sw: 0.275, sh: 0.23, title: 'SHADOW DRAGONS', color: '#e879f9' },
    { sx: 0.365, sy: 0.375, sw: 0.275, sh: 0.23, title: 'TOKYO DRIFT // GT', color: '#38bdf8' },
    { sx: 0.68, sy: 0.375, sw: 0.275, sh: 0.23, title: 'CYBER RUNNERS', color: '#f472b6' },
    { sx: 0.365, sy: 0.665, sw: 0.275, sh: 0.23, title: 'CYBER RUNNERS II', color: '#22d3ee' },
  ];

  const makeCropTex = (w: number, h: number, bg: string, accent: string, label: string) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, w - 20, h - 20);
    ctx.fillStyle = accent;
    ctx.font = `bold ${Math.round(Math.min(w, h) * 0.16)}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, w / 2, h / 2);
    const tex = register(new THREE.CanvasTexture(c), true, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  };

  const holoBillboardMaps = holoCropSpecs.map((s) => makeCropTex(512, 256, '#090d1e', s.color, s.title));

  const bannerCanvas = document.createElement('canvas');
  bannerCanvas.width = 1024;
  bannerCanvas.height = 256;
  const bctx = bannerCanvas.getContext('2d')!;
  bctx.fillStyle = '#090d1e';
  bctx.fillRect(0, 0, 1024, 256);
  bctx.fillStyle = '#22d3ee';
  bctx.fillRect(0, 0, 1024, 12);
  bctx.fillStyle = '#f59e0b';
  bctx.fillRect(0, 244, 1024, 12);
  bctx.fillStyle = '#f8fafc';
  bctx.font = 'bold 64px sans-serif';
  bctx.textAlign = 'center';
  bctx.textBaseline = 'middle';
  bctx.fillText('TOKYO DRIFT // ALLEY CIRCUIT', 512, 128);
  const gantryBannerMap = register(new THREE.CanvasTexture(bannerCanvas), true, 1, 1);
  gantryBannerMap.wrapS = THREE.ClampToEdgeWrapping;
  gantryBannerMap.wrapT = THREE.ClampToEdgeWrapping;

  loadImage(cyberHoloSignsUrl)
    .then((img) => {
      holoCropSpecs.forEach((spec, idx) => {
        const tex = holoBillboardMaps[idx];
        const canvas = tex.image as HTMLCanvasElement;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(
          img,
          img.width * spec.sx,
          img.height * spec.sy,
          img.width * spec.sw,
          img.height * spec.sh,
          0,
          0,
          canvas.width,
          canvas.height
        );
        tex.needsUpdate = true;
      });

      bctx.fillStyle = '#070a17';
      bctx.fillRect(0, 0, 1024, 256);
      bctx.drawImage(img, img.width * 0.06, img.height * 0.08, img.width * 0.275, img.height * 0.23, 24, 16, 468, 224);
      bctx.drawImage(img, img.width * 0.365, img.height * 0.08, img.width * 0.275, img.height * 0.23, 532, 16, 468, 224);
      bctx.fillStyle = '#22d3ee';
      bctx.fillRect(498, 28, 28, 200);
      gantryBannerMap.needsUpdate = true;
    })
    .catch(() => {});

  // 7. Anime Storefront, Restaurant, Cafe, Arcade & Home Crops
  const shopCropSpecs = [
    { sx: 0.015, sy: 0.015, sw: 0.24, sh: 0.215, label: 'RAMEN', color: '#f59e0b' },
    { sx: 0.385, sy: 0.015, sw: 0.235, sh: 0.215, label: 'YATAI', color: '#ef4444' },
    { sx: 0.645, sy: 0.015, sw: 0.20, sh: 0.215, label: 'BAR', color: '#fb923c' },
    { sx: 0.015, sy: 0.26, sw: 0.47, sh: 0.24, label: 'IZAKAYA', color: '#fbbf24' },
    { sx: 0.515, sy: 0.26, sw: 0.47, sh: 0.24, label: 'NEON CAFE', color: '#22d3ee' },
    { sx: 0.015, sy: 0.76, sw: 0.36, sh: 0.23, label: 'ARCADE', color: '#c084fc' },
    { sx: 0.405, sy: 0.76, sw: 0.33, sh: 0.23, label: '24H KONBINI', color: '#38bdf8' },
    { sx: 0.76, sy: 0.76, sw: 0.22, sh: 0.23, label: 'WORKSHOP', color: '#94a3b8' },
  ];
  const shopFrontMaps = shopCropSpecs.map((s) => makeCropTex(512, 320, '#171c30', s.color, s.label));

  const upperCropSpecs = [
    { sx: 0.015, sy: 0.515, sw: 0.22, sh: 0.225 },
    { sx: 0.265, sy: 0.515, sw: 0.22, sh: 0.225 },
    { sx: 0.515, sy: 0.515, sw: 0.22, sh: 0.225 },
    { sx: 0.765, sy: 0.515, sw: 0.22, sh: 0.225 },
  ];
  const upperFloorMaps = upperCropSpecs.map((_, idx) =>
    makeCropTex(384, 320, '#1e2438', idx % 2 === 0 ? '#fbbf24' : '#38bdf8', 'APT')
  );

  loadImage(alleyShopsUrl)
    .then((img) => {
      shopCropSpecs.forEach((spec, idx) => {
        const tex = shopFrontMaps[idx];
        const canvas = tex.image as HTMLCanvasElement;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(
          img,
          img.width * spec.sx,
          img.height * spec.sy,
          img.width * spec.sw,
          img.height * spec.sh,
          0,
          0,
          canvas.width,
          canvas.height
        );
        tex.needsUpdate = true;
      });
      upperCropSpecs.forEach((spec, idx) => {
        const tex = upperFloorMaps[idx];
        const canvas = tex.image as HTMLCanvasElement;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(
          img,
          img.width * spec.sx,
          img.height * spec.sy,
          img.width * spec.sw,
          img.height * spec.sh,
          0,
          0,
          canvas.width,
          canvas.height
        );
        tex.needsUpdate = true;
      });
    })
    .catch(() => {});

  // 8. Narrow Anime Townhouse / Small Home Facades
  const homeCropSpecs = [
    { sx: 0.005, sy: 0.11, sw: 0.20, sh: 0.87, label: 'HOME A' },
    { sx: 0.215, sy: 0.11, sw: 0.175, sh: 0.87, label: 'RAMEN HOME' },
    { sx: 0.395, sy: 0.11, sw: 0.205, sh: 0.87, label: 'HOME B' },
    { sx: 0.605, sy: 0.11, sw: 0.195, sh: 0.87, label: 'SNACK HOME' },
    { sx: 0.805, sy: 0.11, sw: 0.19, sh: 0.87, label: 'HOME C' },
  ];
  const homeFacadeMaps = homeCropSpecs.map((s) => makeCropTex(320, 640, '#1b1d2e', '#fbbf24', s.label));

  loadImage(alleyHomesUrl)
    .then((img) => {
      homeCropSpecs.forEach((spec, idx) => {
        const tex = homeFacadeMaps[idx];
        const canvas = tex.image as HTMLCanvasElement;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(
          img,
          img.width * spec.sx,
          img.height * spec.sy,
          img.width * spec.sw,
          img.height * spec.sh,
          0,
          0,
          canvas.width,
          canvas.height
        );
        tex.needsUpdate = true;
      });
    })
    .catch(() => {});

  // 9. Protruding Vertical & Horizontal Neon Alley Signs
  const vertSignSpecs = [
    { sx: 0.036, sy: 0.055, sw: 0.146, sh: 0.565, label: 'RAMEN', color: '#f59e0b' },
    { sx: 0.212, sy: 0.055, sw: 0.146, sh: 0.565, label: 'CAFE', color: '#22d3ee' },
    { sx: 0.388, sy: 0.43, sw: 0.095, sh: 0.415, label: 'DRINK', color: '#38bdf8' },
    { sx: 0.258, sy: 0.655, sw: 0.095, sh: 0.29, label: 'SUSHI', color: '#38bdf8' },
  ];
  const horizSignSpecs = [
    { sx: 0.39, sy: 0.06, sw: 0.222, sh: 0.155, label: 'IZAKAYA', color: '#ef4444' },
    { sx: 0.392, sy: 0.242, sw: 0.225, sh: 0.148, label: 'KONBINI', color: '#38bdf8' },
    { sx: 0.638, sy: 0.24, sw: 0.194, sh: 0.165, label: 'ARCADE', color: '#e879f9' },
    { sx: 0.635, sy: 0.452, sw: 0.178, sh: 0.175, label: 'TECH', color: '#22d3ee' },
    { sx: 0.755, sy: 0.655, sw: 0.21, sh: 0.175, label: 'PACHINKO', color: '#fbbf24' },
    { sx: 0.036, sy: 0.81, sw: 0.205, sh: 0.135, label: 'RAMEN', color: '#ef4444' },
  ];

  const verticalSignMaps = vertSignSpecs.map((s) => makeCropTex(192, 512, '#070a18', s.color, s.label));
  const horizontalSignMaps = horizSignSpecs.map((s) => makeCropTex(384, 192, '#070a18', s.color, s.label));

  loadImage(alleyNeonSignsUrl)
    .then((img) => {
      vertSignSpecs.forEach((spec, idx) => {
        const tex = verticalSignMaps[idx];
        const canvas = tex.image as HTMLCanvasElement;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(
          img,
          img.width * spec.sx,
          img.height * spec.sy,
          img.width * spec.sw,
          img.height * spec.sh,
          0,
          0,
          canvas.width,
          canvas.height
        );
        tex.needsUpdate = true;
      });
      horizSignSpecs.forEach((spec, idx) => {
        const tex = horizontalSignMaps[idx];
        const canvas = tex.image as HTMLCanvasElement;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(
          img,
          img.width * spec.sx,
          img.height * spec.sy,
          img.width * spec.sw,
          img.height * spec.sh,
          0,
          0,
          canvas.width,
          canvas.height
        );
        tex.needsUpdate = true;
      });
    })
    .catch(() => {});

  // 10. Braking Distance Marker Boards (150, 100, 50)
  const makeBrakeBoard = (label: string) => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0c1126';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#22d3ee';
    ctx.lineWidth = 14;
    ctx.strokeRect(12, 12, 232, 232);
    ctx.strokeStyle = '#f43f5e';
    ctx.lineWidth = 6;
    ctx.strokeRect(26, 26, 204, 204);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 104px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, 128, 134);
    const tex = register(new THREE.CanvasTexture(c), true, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  };
  const brakeBoardMaps: [THREE.CanvasTexture, THREE.CanvasTexture, THREE.CanvasTexture] = [
    makeBrakeBoard('150'),
    makeBrakeBoard('100'),
    makeBrakeBoard('50'),
  ];

  // 11. Soft Cool-Indigo Ground Contact Shadow
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const shctx = shadowCanvas.getContext('2d')!;
  shctx.clearRect(0, 0, 256, 256);
  const shGrad = shctx.createRadialGradient(128, 128, 20, 128, 128, 122);
  shGrad.addColorStop(0.0, 'rgba(6, 8, 22, 0.86)');
  shGrad.addColorStop(0.65, 'rgba(10, 12, 30, 0.45)');
  shGrad.addColorStop(1.0, 'rgba(10, 12, 30, 0.0)');
  shctx.fillStyle = shGrad;
  shctx.fillRect(0, 0, 256, 256);
  const contactShadowMap = register(new THREE.CanvasTexture(shadowCanvas), true, 1, 1);
  contactShadowMap.wrapS = THREE.ClampToEdgeWrapping;
  contactShadowMap.wrapT = THREE.ClampToEdgeWrapping;

  // 12. Crisp Soft Anime Particle Sprite
  const partCanvas = document.createElement('canvas');
  partCanvas.width = 64;
  partCanvas.height = 64;
  const pctx = partCanvas.getContext('2d')!;
  const pGrad = pctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  pGrad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  pGrad.addColorStop(0.6, 'rgba(255, 255, 255, 0.78)');
  pGrad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  pctx.fillStyle = pGrad;
  pctx.fillRect(0, 0, 64, 64);
  const particleMap = register(new THREE.CanvasTexture(partCanvas), true, 1, 1);
  particleMap.wrapS = THREE.ClampToEdgeWrapping;
  particleMap.wrapT = THREE.ClampToEdgeWrapping;

  // 13. Detailed Building Side-Wall Textures (brick, corrugated metal, side windows, conduit seams)
  const makeSideWall = (variant: 0 | 1) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 512;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = variant === 0 ? '#1b202e' : '#241c1d';
    ctx.fillRect(0, 0, 512, 512);

    // Corrugated metal ribbing or brick courses
    if (variant === 0) {
      for (let x = 0; x < 512; x += 16) {
        ctx.fillStyle = x % 32 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.22)';
        ctx.fillRect(x, 0, 6, 512);
      }
      for (let y = 0; y < 512; y += 128) {
        ctx.fillStyle = 'rgba(8, 10, 16, 0.55)';
        ctx.fillRect(0, y, 512, 6);
      }
    } else {
      for (let y = 0; y < 512; y += 24) {
        const off = (y / 24) % 2 === 0 ? 0 : 28;
        for (let x = -28; x < 512; x += 56) {
          const s = 26 + ((x * 7 + y * 3) % 16);
          ctx.fillStyle = `rgb(${s + 12}, ${s + 4}, ${s + 2})`;
          ctx.fillRect(x + off + 2, y + 2, 52, 20);
        }
      }
    }

    // Lit & dark side windows + louver vents + vertical conduit seams
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 2; col++) {
        const wx = 84 + col * 224;
        const wy = 48 + row * 154;
        ctx.fillStyle = '#0b0e17';
        ctx.fillRect(wx - 6, wy - 6, 128, 92);
        const lit = (row + col + variant) % 2 === 0;
        ctx.fillStyle = lit ? (row === 1 ? '#38bdf8' : '#fbbf24') : '#121826';
        ctx.fillRect(wx, wy, 116, 80);
        if (lit) {
          ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
          ctx.fillRect(wx + 6, wy + 6, 48, 32);
        }
        ctx.fillStyle = '#0e1320';
        ctx.fillRect(wx + 56, wy, 4, 80);
        ctx.fillRect(wx, wy + 38, 116, 4);
      }
    }

    // Rain weathering streaks
    for (let i = 0; i < 18; i++) {
      const sx = (i * 73) % 512;
      ctx.fillStyle = 'rgba(5, 7, 12, 0.32)';
      ctx.fillRect(sx, (i * 41) % 260, 5, 160);
    }

    const tex = register(new THREE.CanvasTexture(c), true, 1, 1);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return tex;
  };
  const sideWallMaps = [makeSideWall(0), makeSideWall(1)];

  // 14. Illuminated Japanese Drink Vending Machine Front (256x384)
  const vendCanvas = document.createElement('canvas');
  vendCanvas.width = 256;
  vendCanvas.height = 384;
  const vctx = vendCanvas.getContext('2d')!;
  vctx.fillStyle = '#e0f2fe';
  vctx.fillRect(10, 12, 236, 210);
  const canColors = ['#ef4444', '#22c55e', '#38bdf8', '#f59e0b', '#ec4899', '#a855f7'];
  for (let row = 0; row < 3; row++) {
    const ry = 26 + row * 64;
    vctx.fillStyle = '#0f172a';
    vctx.fillRect(16, ry + 42, 224, 12);
    for (let col = 0; col < 7; col++) {
      vctx.fillStyle = canColors[(row * 5 + col) % canColors.length];
      vctx.fillRect(24 + col * 30, ry + 8, 20, 32);
      vctx.fillStyle = 'rgba(255,255,255,0.6)';
      vctx.fillRect(28 + col * 30, ry + 12, 5, 22);
    }
  }
  vctx.fillStyle = '#0f172a';
  vctx.fillRect(14, 244, 228, 34);
  vctx.fillStyle = '#38bdf8';
  vctx.fillRect(24, 252, 130, 18);
  vctx.fillStyle = '#1e293b';
  vctx.fillRect(22, 304, 212, 56);
  const vendingFrontMap = register(new THREE.CanvasTexture(vendCanvas), true, 1, 1);
  vendingFrontMap.wrapS = THREE.ClampToEdgeWrapping;
  vendingFrontMap.wrapT = THREE.ClampToEdgeWrapping;

  // 15. Illuminated Sidewalk A-Frame Menu Stand (256x384)
  const menuCanvas = document.createElement('canvas');
  menuCanvas.width = 256;
  menuCanvas.height = 384;
  const mctx = menuCanvas.getContext('2d')!;
  mctx.fillStyle = '#141720';
  mctx.fillRect(0, 0, 256, 384);
  mctx.strokeStyle = '#fb923c';
  mctx.lineWidth = 14;
  mctx.strokeRect(10, 10, 236, 364);
  mctx.fillStyle = '#fef08a';
  mctx.font = 'bold 48px sans-serif';
  mctx.textAlign = 'center';
  mctx.fillText('生ビール', 128, 86);
  mctx.fillStyle = '#ef4444';
  mctx.fillRect(28, 122, 200, 110);
  mctx.fillStyle = '#ffffff';
  mctx.font = 'bold 84px sans-serif';
  mctx.fillText('290', 128, 206);
  mctx.fillStyle = '#38bdf8';
  mctx.font = 'bold 34px sans-serif';
  mctx.fillText('ラーメン • 焼鳥', 128, 300);
  const menuStandMap = register(new THREE.CanvasTexture(menuCanvas), true, 1, 1);
  menuStandMap.wrapS = THREE.ClampToEdgeWrapping;
  menuStandMap.wrapT = THREE.ClampToEdgeWrapping;

  // 16. Illuminated Directional Chevron Barricade Boards (512x128)
  const makeChevronBoard = (dir: 1 | -1) => {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#0b101d';
    ctx.fillRect(0, 0, 512, 128);

    // Top & bottom amber/black hazard trim strips
    for (let x = -32; x < 544; x += 32) {
      ctx.fillStyle = (Math.floor(x / 32) % 2 === 0) ? '#f59e0b' : '#111827';
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x + 22, 0);
      ctx.lineTo(x + 12, 14);
      ctx.lineTo(x - 10, 14);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.moveTo(x, 114);
      ctx.lineTo(x + 22, 114);
      ctx.lineTo(x + 12, 128);
      ctx.lineTo(x - 10, 128);
      ctx.closePath();
      ctx.fill();
    }

    // Crisp glowing cyan/amber chevrons pointing in travel direction
    for (let i = 0; i < 4; i++) {
      const cx = 76 + i * 116;
      const cy = 64;
      const tip = dir * 24;
      ctx.fillStyle = i % 2 === 0 ? '#22d3ee' : '#fbbf24';
      ctx.beginPath();
      ctx.moveTo(cx - tip, cy - 36);
      ctx.lineTo(cx - tip + dir * 26, cy - 36);
      ctx.lineTo(cx + tip, cy);
      ctx.lineTo(cx - tip + dir * 26, cy + 36);
      ctx.lineTo(cx - tip, cy + 36);
      ctx.lineTo(cx + tip - dir * 24, cy);
      ctx.closePath();
      ctx.fill();
    }

    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 4;
    ctx.strokeRect(2, 16, 508, 96);

    const tex = register(new THREE.CanvasTexture(c), true, 1, 1);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  };
  const chevronRightMap = makeChevronBoard(1);
  const chevronLeftMap = makeChevronBoard(-1);

  // 17. Red & White Racing Jersey Barrier Texture (256x128)
  const jbCanvas = document.createElement('canvas');
  jbCanvas.width = 256;
  jbCanvas.height = 128;
  const jctx = jbCanvas.getContext('2d')!;
  jctx.fillStyle = '#dc2626';
  jctx.fillRect(0, 0, 256, 128);
  // Diagonal reflective white hazard stripes & weathered lower curb grime
  jctx.fillStyle = '#e2e8f0';
  for (let x = -64; x < 320; x += 84) {
    jctx.beginPath();
    jctx.moveTo(x, 14);
    jctx.lineTo(x + 38, 14);
    jctx.lineTo(x + 18, 102);
    jctx.lineTo(x - 20, 102);
    jctx.closePath();
    jctx.fill();
  }
  jctx.fillStyle = '#1e293b';
  jctx.fillRect(0, 104, 256, 24);
  jctx.fillStyle = 'rgba(15, 23, 42, 0.22)';
  jctx.fillRect(0, 0, 256, 14);
  const jerseyBarrierMap = register(new THREE.CanvasTexture(jbCanvas), true, 1, 1);
  jerseyBarrierMap.wrapS = THREE.RepeatWrapping;
  jerseyBarrierMap.wrapT = THREE.ClampToEdgeWrapping;

  // 18. Branching Cross-Street Wet Asphalt (512x512)
  const sideCanvas = document.createElement('canvas');
  sideCanvas.width = 512;
  sideCanvas.height = 512;
  const stctx = sideCanvas.getContext('2d')!;
  stctx.fillStyle = '#1d2230';
  stctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 1600; i++) {
    const gx = ((Math.sin(i * 19.31) * 38123.1) % 1 + 1) % 1 * 512;
    const gy = ((Math.sin(i * 61.73) * 19412.7) % 1 + 1) % 1 * 512;
    stctx.fillStyle = i % 3 === 0 ? 'rgba(160, 180, 210, 0.08)' : 'rgba(6, 8, 14, 0.22)';
    stctx.fillRect(gx, gy, 2, 2);
  }
  // Subtle damp side gutters & dashed center line down the cross street
  stctx.fillStyle = 'rgba(8, 11, 18, 0.85)';
  stctx.fillRect(0, 0, 24, 512);
  stctx.fillRect(488, 0, 24, 512);
  stctx.fillStyle = 'rgba(226, 232, 240, 0.65)';
  stctx.fillRect(28, 0, 8, 512);
  stctx.fillRect(476, 0, 8, 512);
  stctx.fillStyle = 'rgba(245, 180, 48, 0.62)';
  for (let y = 16; y < 512; y += 96) {
    stctx.fillRect(252, y, 8, 48);
  }
  const sideStreetRoadMap = register(new THREE.CanvasTexture(sideCanvas), true, 1, 3);
  sideStreetRoadMap.wrapS = THREE.ClampToEdgeWrapping;
  sideStreetRoadMap.wrapT = THREE.RepeatWrapping;

  return {
    asphaltMap,
    curbMap,
    startLineMap,
    urbanDeckMap,
    facadeAtlasMap,
    gantryBannerMap,
    holoBillboardMaps,
    shopFrontMaps,
    upperFloorMaps,
    homeFacadeMaps,
    sideWallMaps,
    vendingFrontMap,
    menuStandMap,
    chevronRightMap,
    chevronLeftMap,
    jerseyBarrierMap,
    sideStreetRoadMap,
    verticalSignMaps,
    horizontalSignMaps,
    brakeBoardMaps,
    contactShadowMap,
    particleMap,
    dispose: () => {
      created.forEach((t) => t.dispose());
    },
  };
}
