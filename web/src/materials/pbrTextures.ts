import * as THREE from "three";

export type PbrTextureId =
  | "brushed-steel"
  | "carbon-fiber"
  | "walnut-wood"
  | "concrete"
  | "knurled-steel"
  | "matte-abs"
  | "hammered-copper"
  | "polished-marble"
  | "pebbled-leather";

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  normalScale: number;
}

const TEX_SIZE = 512;
const textureCache = new Map<PbrTextureId, PbrTextureSet>();

// ---------------------------------------------------------------------------
// Deterministic tileable noise primitives (all strictly periodic on [0, 1))
// ---------------------------------------------------------------------------

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampByte(v: number): number {
  const n = Math.round(v);
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function fract(x: number): number {
  return x - Math.floor(x);
}

function wrapInt(i: number, period: number): number {
  const m = i % period;
  return m < 0 ? m + period : m;
}

/** Deterministic integer hash returning [0, 1). */
function hash2i(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177);
  h = (h ^ (h >>> 16)) >>> 0;
  return h / 4294967296;
}

/** Tileable 2D value noise on u, v in [0, 1) with integer periods. */
function tileValueNoise(
  u: number,
  v: number,
  periodX: number,
  periodY: number,
  seed: number,
): number {
  const gx = u * periodX;
  const gy = v * periodY;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const fx = gx - x0;
  const fy = gy - y0;

  // Quintic interpolation for smooth derivatives
  const sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);

  const ix0 = wrapInt(x0, periodX);
  const iy0 = wrapInt(y0, periodY);
  const ix1 = wrapInt(x0 + 1, periodX);
  const iy1 = wrapInt(y0 + 1, periodY);

  const n00 = hash2i(ix0, iy0, seed);
  const n10 = hash2i(ix1, iy0, seed);
  const n01 = hash2i(ix0, iy1, seed);
  const n11 = hash2i(ix1, iy1, seed);

  const nx0 = lerp(n00, n10, sx);
  const nx1 = lerp(n01, n11, sx);
  return lerp(nx0, nx1, sy);
}

/** Tileable multi-octave fBm returning values normalized to [0, 1]. */
function tileFbm(
  u: number,
  v: number,
  basePeriodX: number,
  basePeriodY: number,
  octaves: number,
  seed: number,
  persistence = 0.5,
): number {
  let sum = 0;
  let amp = 1;
  let norm = 0;
  let px = basePeriodX;
  let py = basePeriodY;

  for (let o = 0; o < octaves; o++) {
    sum += tileValueNoise(u, v, px, py, seed + o * 97) * amp;
    norm += amp;
    amp *= persistence;
    px *= 2;
    py *= 2;
  }
  return sum / norm;
}

interface WorleySample {
  f1: number;
  f2: number;
  cellHash: number;
}

/** Tileable 2D Worley / cellular noise returning F1, F2 distances and nearest cell hash. */
function tileWorley(
  u: number,
  v: number,
  cellsX: number,
  cellsY: number,
  jitter: number,
  seed: number,
): WorleySample {
  const gx = u * cellsX;
  const gy = v * cellsY;
  const cx = Math.floor(gx);
  const cy = Math.floor(gy);
  const fx = gx - cx;
  const fy = gy - cy;

  let f1 = 1e9;
  let f2 = 1e9;
  let cellHash = 0;

  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nx = wrapInt(cx + dx, cellsX);
      const ny = wrapInt(cy + dy, cellsY);
      const rx = 0.5 + (hash2i(nx, ny, seed) - 0.5) * jitter;
      const ry = 0.5 + (hash2i(nx, ny, seed + 131) - 0.5) * jitter;
      const ddx = dx + rx - fx;
      const ddy = dy + ry - fy;
      const dist = Math.hypot(ddx, ddy);

      if (dist < f1) {
        f2 = f1;
        f1 = dist;
        cellHash = hash2i(nx, ny, seed + 263);
      } else if (dist < f2) {
        f2 = dist;
      }
    }
  }

  return { f1, f2, cellHash };
}

// ---------------------------------------------------------------------------
// Shared Sobel Height-to-Normal Filter (seamless wrapping)
// ---------------------------------------------------------------------------

export function heightToNormalCanvas(
  heightData: Float32Array,
  size: number,
  strength: number,
): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return canvas;
  }

  const img = ctx.createImageData(size, size);
  const out = img.data;

  const sample = (x: number, y: number): number => {
    const wx = (x + size) % size;
    const wy = (y + size) % size;
    return heightData[wy * size + wx];
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      // Sobel gradients; +Y in canvas corresponds to -V in Three.js (flipY=true)
      const dx = tr + 2 * r + br - (tl + 2 * l + bl);
      const dy = bl + 2 * b + br - (tl + 2 * t + tr);

      let nx = -dx * strength;
      let ny = dy * strength;
      let nz = 1.0;

      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (y * size + x) * 4;
      out[idx] = clampByte((nx * 0.5 + 0.5) * 255);
      out[idx + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      out[idx + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      out[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

// ---------------------------------------------------------------------------
// Material Generators
// ---------------------------------------------------------------------------

interface GeneratedMaps {
  albedoCanvas: HTMLCanvasElement;
  roughnessCanvas: HTMLCanvasElement;
  heightData: Float32Array;
  normalStrength: number;
  normalScale: number;
}

function createCanvasPair(size: number): {
  albedoCanvas: HTMLCanvasElement;
  albedoCtx: CanvasRenderingContext2D;
  albedoImg: ImageData;
  roughnessCanvas: HTMLCanvasElement;
  roughnessCtx: CanvasRenderingContext2D;
  roughnessImg: ImageData;
  heightData: Float32Array;
} {
  const albedoCanvas = document.createElement("canvas");
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const albedoCtx = albedoCanvas.getContext("2d")!;
  const albedoImg = albedoCtx.createImageData(size, size);

  const roughnessCanvas = document.createElement("canvas");
  roughnessCanvas.width = size;
  roughnessCanvas.height = size;
  const roughnessCtx = roughnessCanvas.getContext("2d")!;
  const roughnessImg = roughnessCtx.createImageData(size, size);

  const heightData = new Float32Array(size * size);
  return {
    albedoCanvas,
    albedoCtx,
    albedoImg,
    roughnessCanvas,
    roughnessCtx,
    roughnessImg,
    heightData,
  };
}

function setPixel(
  albedo: Uint8ClampedArray,
  rough: Uint8ClampedArray,
  height: Float32Array,
  pixelIndex: number,
  r: number,
  g: number,
  b: number,
  roughness01: number,
  h: number,
): void {
  const idx = pixelIndex * 4;
  albedo[idx] = clampByte(r);
  albedo[idx + 1] = clampByte(g);
  albedo[idx + 2] = clampByte(b);
  albedo[idx + 3] = 255;

  const rv = clampByte(roughness01 * 255);
  rough[idx] = rv;
  rough[idx + 1] = rv;
  rough[idx + 2] = rv;
  rough[idx + 3] = 255;

  height[pixelIndex] = h;
}

function generateBrushedSteel(size: number): GeneratedMaps {
  const pair = createCanvasPair(size);
  const ad = pair.albedoImg.data;
  const rd = pair.roughnessImg.data;
  const hd = pair.heightData;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    // Fine horizontal band modulation
    const rowStreak = tileValueNoise(0.25, v, 1, 256, 17);
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const microStreak = tileFbm(u, v, 4, 128, 3, 41, 0.55);
      const fineScratch = tileValueNoise(u, v, 8, 512, 83);
      const broadSheen = tileFbm(u, v, 2, 16, 2, 109, 0.5);

      const h = microStreak * 0.55 + fineScratch * 0.3 + rowStreak * 0.15;
      const lum = 192 + (h - 0.5) * 44 + (broadSheen - 0.5) * 14;
      const rough = clamp01(0.28 + (1 - h) * 0.18 + (broadSheen - 0.5) * 0.06);

      setPixel(ad, rd, hd, y * size + x, lum * 0.97, lum * 0.99, lum * 1.02, rough, h);
    }
  }

  pair.albedoCtx.putImageData(pair.albedoImg, 0, 0);
  pair.roughnessCtx.putImageData(pair.roughnessImg, 0, 0);
  return {
    albedoCanvas: pair.albedoCanvas,
    roughnessCanvas: pair.roughnessCanvas,
    heightData: hd,
    normalStrength: 1.6,
    normalScale: 0.35,
  };
}

function generateCarbonFiber(size: number): GeneratedMaps {
  const pair = createCanvasPair(size);
  const ad = pair.albedoImg.data;
  const rd = pair.roughnessImg.data;
  const hd = pair.heightData;

  // 32 strands across 512px = 8 full 2x2 diagonal twill repeats (16px/strand)
  const strands = 32;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    const gy = v * strands;
    const iy = Math.floor(gy);
    const fy = gy - iy;

    for (let x = 0; x < size; x++) {
      const u = x / size;
      const gx = u * strands;
      const ix = Math.floor(gx);
      const fx = gx - ix;

      // 2x2 twill pattern: warp on top for phase 0,1; weft on top for phase 2,3
      const phase = (ix + iy) & 3;
      const isWarp = phase < 2;

      const across = isWarp ? fx : fy;
      const alongCell = isWarp ? fy : fx;
      const floatHalf = isWarp ? phase : phase - 2;
      const along = (floatHalf + alongCell) * 0.5; // [0, 1) across 2-cell float

      // Pillowed strand profile across width + gentle arch along 2-cell float
      const acrossProfile = Math.pow(Math.sin(Math.PI * across), 0.65);
      const alongArch = 0.72 + 0.28 * Math.sin(Math.PI * along);

      // Micro-filament striations running along the fiber bundle
      const filaments = 0.5 + 0.5 * Math.sin(across * Math.PI * 10);
      const microNoise = tileValueNoise(u, v, 64, 64, 211);

      const gapMask = smoothstep(0.03, 0.14, across) * smoothstep(0.03, 0.14, 1 - across);
      const h = gapMask * acrossProfile * alongArch * (0.92 + 0.08 * filaments);

      // Distinct directional highlight contrast between warp and weft bundles
      const dirSheen = isWarp
        ? 0.72 + 0.28 * Math.sin(Math.PI * along)
        : 0.42 + 0.22 * Math.sin(Math.PI * along);
      const base = 16 + h * (28 + dirSheen * 46) + (filaments - 0.5) * 6 * gapMask + (microNoise - 0.5) * 3;
      const rough = clamp01(lerp(0.66, isWarp ? 0.22 : 0.3, h));

      setPixel(ad, rd, hd, y * size + x, base * 0.96, base * 0.98, base * 1.04, rough, h);
    }
  }

  pair.albedoCtx.putImageData(pair.albedoImg, 0, 0);
  pair.roughnessCtx.putImageData(pair.roughnessImg, 0, 0);
  return {
    albedoCanvas: pair.albedoCanvas,
    roughnessCanvas: pair.roughnessCanvas,
    heightData: hd,
    normalStrength: 2.8,
    normalScale: 0.85,
  };
}

function generateWalnutWood(size: number): GeneratedMaps {
  const pair = createCanvasPair(size);
  const ad = pair.albedoImg.data;
  const rd = pair.roughnessImg.data;
  const hd = pair.heightData;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Domain warp for organic cathedral / straight walnut grain
      const warpX = tileFbm(u, v, 3, 2, 4, 307, 0.55);
      const warpFine = tileFbm(u, v, 12, 4, 3, 353, 0.5);

      const ringCoord = u * 10 + (warpX - 0.5) * 2.4 + (warpFine - 0.5) * 0.35;
      const ringWave = 0.5 + 0.5 * Math.sin(ringCoord * Math.PI * 2);
      const ringSharp = Math.pow(ringWave, 1.8);

      // Longitudinal fibrous grain
      const fibers = tileFbm(u, v, 48, 8, 3, 401, 0.5);

      // Fine open walnut pores (short dark dashes along grain)
      const poreNoise = tileValueNoise(u, v, 128, 32, 449);
      const pore = smoothstep(0.84, 0.95, poreNoise);

      const macroTone = tileFbm(u, v, 2, 2, 2, 499, 0.5);

      // Blend warm heartwood & darker latewood
      const grainT = clamp01(ringSharp * 0.72 + fibers * 0.28);
      let r = lerp(62, 138, grainT) + (macroTone - 0.5) * 18;
      let g = lerp(38, 92, grainT) + (macroTone - 0.5) * 12;
      let b = lerp(22, 56, grainT) + (macroTone - 0.5) * 8;

      // Darken inside open pores
      const poreDarken = 1 - pore * 0.45;
      r *= poreDarken;
      g *= poreDarken;
      b *= poreDarken;

      const h = clamp01(0.55 + (ringSharp - 0.5) * 0.22 + (fibers - 0.5) * 0.18 - pore * 0.42);
      const rough = clamp01(0.42 + (1 - ringSharp) * 0.14 + pore * 0.28 + (fibers - 0.5) * 0.06);

      setPixel(ad, rd, hd, y * size + x, r, g, b, rough, h);
    }
  }

  pair.albedoCtx.putImageData(pair.albedoImg, 0, 0);
  pair.roughnessCtx.putImageData(pair.roughnessImg, 0, 0);
  return {
    albedoCanvas: pair.albedoCanvas,
    roughnessCanvas: pair.roughnessCanvas,
    heightData: hd,
    normalStrength: 1.9,
    normalScale: 0.45,
  };
}

function generateConcrete(size: number): GeneratedMaps {
  const pair = createCanvasPair(size);
  const ad = pair.albedoImg.data;
  const rd = pair.roughnessImg.data;
  const hd = pair.heightData;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      const macro = tileFbm(u, v, 4, 4, 4, 547, 0.55);
      const grit = tileFbm(u, v, 32, 32, 3, 593, 0.6);
      const speckle = tileValueNoise(u, v, 128, 128, 641);

      // Subtle architectural air-bubble pitting
      const pitCell = tileWorley(u, v, 20, 20, 0.9, 683);
      const pitRadius = 0.06 + pitCell.cellHash * 0.09;
      const isPit = pitCell.cellHash > 0.62 ? 1 - smoothstep(pitRadius * 0.4, pitRadius, pitCell.f1) : 0;

      const h = clamp01(macro * 0.45 + grit * 0.42 + speckle * 0.13 - isPit * 0.55);
      const baseLum = 152 + (macro - 0.5) * 34 + (grit - 0.5) * 26 + (speckle - 0.5) * 18 - isPit * 48;
      const rough = clamp01(0.76 + (1 - macro) * 0.12 + grit * 0.08 + isPit * 0.12);

      setPixel(ad, rd, hd, y * size + x, baseLum * 1.0, baseLum * 0.99, baseLum * 0.96, rough, h);
    }
  }

  pair.albedoCtx.putImageData(pair.albedoImg, 0, 0);
  pair.roughnessCtx.putImageData(pair.roughnessImg, 0, 0);
  return {
    albedoCanvas: pair.albedoCanvas,
    roughnessCanvas: pair.roughnessCanvas,
    heightData: hd,
    normalStrength: 2.5,
    normalScale: 0.65,
  };
}

function generateKnurledSteel(size: number): GeneratedMaps {
  const pair = createCanvasPair(size);
  const ad = pair.albedoImg.data;
  const rd = pair.roughnessImg.data;
  const hd = pair.heightData;

  // Integer diagonal frequency guarantees exact periodicity at u, v in [0, 1)
  const freq = 24;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      const a = (u + v) * freq;
      const b = (u - v) * freq;

      const pa = 1 - Math.abs(fract(a) * 2 - 1);
      const pb = 1 - Math.abs(fract(b) * 2 - 1);

      // Crisp 45-degree diamond pyramid with realistic flat-machined crown
      const rawPyr = Math.min(pa, pb);
      const pyramid = Math.min(rawPyr * 1.18, 1.0);
      const micro = tileValueNoise(u, v, 128, 128, 727);

      const h = clamp01(pyramid * 0.95 + micro * 0.05);
      const lum = lerp(96, 220, Math.pow(pyramid, 0.75)) + (micro - 0.5) * 10;
      const rough = clamp01(lerp(0.64, 0.24, pyramid) + (micro - 0.5) * 0.05);

      setPixel(ad, rd, hd, y * size + x, lum * 0.97, lum * 0.99, lum * 1.02, rough, h);
    }
  }

  pair.albedoCtx.putImageData(pair.albedoImg, 0, 0);
  pair.roughnessCtx.putImageData(pair.roughnessImg, 0, 0);
  return {
    albedoCanvas: pair.albedoCanvas,
    roughnessCanvas: pair.roughnessCanvas,
    heightData: hd,
    normalStrength: 3.4,
    normalScale: 1.15,
  };
}

function generateMatteAbs(size: number): GeneratedMaps {
  const pair = createCanvasPair(size);
  const ad = pair.albedoImg.data;
  const rd = pair.roughnessImg.data;
  const hd = pair.heightData;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Ultra-fine Mold-Tech / VDI micro-bead engineering polymer stipple
      const beadA = tileValueNoise(u, v, 128, 128, 769);
      const beadB = tileValueNoise(u, v, 256, 256, 811);
      const macro = tileFbm(u, v, 8, 8, 2, 853, 0.5);

      const h = clamp01(beadA * 0.55 + beadB * 0.35 + macro * 0.1);
      const lum = 222 + (h - 0.5) * 18;
      const rough = clamp01(0.6 + (1 - h) * 0.12 + (macro - 0.5) * 0.04);

      setPixel(ad, rd, hd, y * size + x, lum, lum, lum, rough, h);
    }
  }

  pair.albedoCtx.putImageData(pair.albedoImg, 0, 0);
  pair.roughnessCtx.putImageData(pair.roughnessImg, 0, 0);
  return {
    albedoCanvas: pair.albedoCanvas,
    roughnessCanvas: pair.roughnessCanvas,
    heightData: hd,
    normalStrength: 1.8,
    normalScale: 0.4,
  };
}

function generateHammeredCopper(size: number): GeneratedMaps {
  const pair = createCanvasPair(size);
  const ad = pair.albedoImg.data;
  const rd = pair.roughnessImg.data;
  const hd = pair.heightData;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      // Primary cellular hammer dimples (concave bowls with raised ridges)
      const w1 = tileWorley(u, v, 14, 14, 0.82, 907);
      const w2 = tileWorley(u, v, 28, 28, 0.78, 953);
      const tarnish = tileFbm(u, v, 6, 6, 3, 997, 0.55);

      const bowl = clamp01(w1.f1 * w1.f1 * 1.45);
      const subBowl = clamp01(w2.f1 * w2.f1 * 1.35);
      const ridge = 1 - smoothstep(0.0, 0.18, w1.f2 - w1.f1);

      const h = clamp01(bowl * 0.72 + subBowl * 0.16 + ridge * 0.18);

      // Warm copper variation: bright burnished dimples, slightly darker ridges
      const cellTint = (w1.cellHash - 0.5) * 16;
      const oxidize = ridge * 0.28 + (tarnish - 0.5) * 0.2;
      const r = 222 - oxidize * 42 + cellTint;
      const g = 132 - oxidize * 34 + cellTint * 0.65;
      const b = 88 - oxidize * 26 + cellTint * 0.45;

      const rough = clamp01(0.22 + ridge * 0.2 + tarnish * 0.12);

      setPixel(ad, rd, hd, y * size + x, r, g, b, rough, h);
    }
  }

  pair.albedoCtx.putImageData(pair.albedoImg, 0, 0);
  pair.roughnessCtx.putImageData(pair.roughnessImg, 0, 0);
  return {
    albedoCanvas: pair.albedoCanvas,
    roughnessCanvas: pair.roughnessCanvas,
    heightData: hd,
    normalStrength: 3.0,
    normalScale: 0.9,
  };
}

function generatePolishedMarble(size: number): GeneratedMaps {
  const pair = createCanvasPair(size);
  const ad = pair.albedoImg.data;
  const rd = pair.roughnessImg.data;
  const hd = pair.heightData;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      const warp1 = tileFbm(u, v, 3, 3, 5, 1039, 0.55);
      const warp2 = tileFbm(u, v, 6, 6, 4, 1087, 0.52);
      const cloud = tileFbm(u, v, 4, 4, 3, 1129, 0.5);

      // Primary mineral veins
      const phase1 = (u * 2 + v * 2 + (warp1 - 0.5) * 2.2) * Math.PI;
      const vein1 = Math.pow(1 - Math.abs(Math.sin(phase1)), 9);

      // Secondary delicate wispy veins
      const phase2 = (u * 3 - v * 2 + (warp2 - 0.5) * 1.9) * Math.PI;
      const vein2 = Math.pow(1 - Math.abs(Math.sin(phase2)), 14) * 0.6;

      const vein = clamp01(vein1 + vein2);

      // Ivory/white stone base with warm-grey mineral veining
      const baseR = 242 - (1 - cloud) * 12;
      const baseG = 239 - (1 - cloud) * 12;
      const baseB = 233 - (1 - cloud) * 11;

      const r = lerp(baseR, 146, vein * 0.72);
      const g = lerp(baseG, 142, vein * 0.72);
      const b = lerp(baseB, 138, vein * 0.7);

      const h = clamp01(0.6 - vein * 0.35 + (cloud - 0.5) * 0.08);
      const rough = clamp01(0.09 + vein * 0.22 + (1 - cloud) * 0.05);

      setPixel(ad, rd, hd, y * size + x, r, g, b, rough, h);
    }
  }

  pair.albedoCtx.putImageData(pair.albedoImg, 0, 0);
  pair.roughnessCtx.putImageData(pair.roughnessImg, 0, 0);
  return {
    albedoCanvas: pair.albedoCanvas,
    roughnessCanvas: pair.roughnessCanvas,
    heightData: hd,
    normalStrength: 1.2,
    normalScale: 0.2,
  };
}

function generatePebbledLeather(size: number): GeneratedMaps {
  const pair = createCanvasPair(size);
  const ad = pair.albedoImg.data;
  const rd = pair.roughnessImg.data;
  const hd = pair.heightData;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;

      const w = tileWorley(u, v, 26, 26, 0.88, 1181);
      const micro = tileFbm(u, v, 64, 64, 2, 1223, 0.5);

      // Tight organic cellular pebble domes separated by crisp creases
      const edge = w.f2 - w.f1;
      const pebbleMask = smoothstep(0.015, 0.2, edge);
      const dome = Math.sqrt(clamp01(1 - w.f1 * w.f1 * 1.25));
      const h = clamp01(pebbleMask * (0.55 + dome * 0.4) + (micro - 0.5) * 0.07);

      const cellVar = (w.cellHash - 0.5) * 14;
      const lum = lerp(30, 74, h) + cellVar * pebbleMask;
      const rough = clamp01(lerp(0.84, 0.38, pebbleMask) + (micro - 0.5) * 0.08);

      setPixel(ad, rd, hd, y * size + x, lum * 1.04, lum * 0.99, lum * 0.95, rough, h);
    }
  }

  pair.albedoCtx.putImageData(pair.albedoImg, 0, 0);
  pair.roughnessCtx.putImageData(pair.roughnessImg, 0, 0);
  return {
    albedoCanvas: pair.albedoCanvas,
    roughnessCanvas: pair.roughnessCanvas,
    heightData: hd,
    normalStrength: 2.9,
    normalScale: 0.85,
  };
}

function generateMaterialMaps(id: PbrTextureId, size: number): GeneratedMaps {
  switch (id) {
    case "brushed-steel":
      return generateBrushedSteel(size);
    case "carbon-fiber":
      return generateCarbonFiber(size);
    case "walnut-wood":
      return generateWalnutWood(size);
    case "concrete":
      return generateConcrete(size);
    case "knurled-steel":
      return generateKnurledSteel(size);
    case "matte-abs":
      return generateMatteAbs(size);
    case "hammered-copper":
      return generateHammeredCopper(size);
    case "polished-marble":
      return generatePolishedMarble(size);
    case "pebbled-leather":
      return generatePebbledLeather(size);
  }
}

function configureTexture(
  canvas: HTMLCanvasElement,
  colorSpace: THREE.ColorSpace,
  anisotropy: number,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = colorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function getPbrTextureSet(
  id: PbrTextureId,
  maxAnisotropy?: number,
): PbrTextureSet {
  const cached = textureCache.get(id);
  if (cached) {
    return cached;
  }

  const anisotropy = Math.min(maxAnisotropy ?? 8, 8);
  const generated = generateMaterialMaps(id, TEX_SIZE);
  const normalCanvas = heightToNormalCanvas(
    generated.heightData,
    TEX_SIZE,
    generated.normalStrength,
  );

  const set: PbrTextureSet = {
    map: configureTexture(generated.albedoCanvas, THREE.SRGBColorSpace, anisotropy),
    normalMap: configureTexture(normalCanvas, THREE.NoColorSpace, anisotropy),
    roughnessMap: configureTexture(generated.roughnessCanvas, THREE.NoColorSpace, anisotropy),
    normalScale: generated.normalScale,
  };

  textureCache.set(id, set);
  return set;
}

export function applyBoxProjectionUVs(
  geometry: THREE.BufferGeometry,
  tileSizeMm = 45,
): void {
  const posAttr = geometry.getAttribute("position");
  if (!posAttr) {
    return;
  }

  let normAttr = geometry.getAttribute("normal");
  if (!normAttr) {
    geometry.computeVertexNormals();
    normAttr = geometry.getAttribute("normal");
  }
  if (!normAttr) {
    return;
  }

  const invTile = 1 / Math.max(tileSizeMm, 1e-4);
  const count = posAttr.count;
  const uvs = new Float32Array(count * 2);

  for (let i = 0; i < count; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);

    const nx = normAttr.getX(i);
    const ny = normAttr.getY(i);
    const nz = normAttr.getZ(i);

    const ax = Math.abs(nx);
    const ay = Math.abs(ny);
    const az = Math.abs(nz);

    let u: number;
    let v: number;

    if (ax >= ay && ax >= az) {
      // X-dominant face -> project onto ZY plane
      u = (nx >= 0 ? -z : z) * invTile;
      v = y * invTile;
    } else if (ay >= ax && ay >= az) {
      // Y-dominant face -> project onto XZ plane
      u = x * invTile;
      v = (ny >= 0 ? -z : z) * invTile;
    } else {
      // Z-dominant face -> project onto XY plane
      u = (nz >= 0 ? x : -x) * invTile;
      v = y * invTile;
    }

    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;
  }

  const uvAttr = new THREE.BufferAttribute(uvs, 2);
  uvAttr.needsUpdate = true;
  geometry.setAttribute("uv", uvAttr);
}

export function disposePbrTextureCache(): void {
  for (const set of textureCache.values()) {
    set.map.dispose();
    set.normalMap.dispose();
    set.roughnessMap.dispose();
  }
  textureCache.clear();
}
