import * as THREE from "three";

export type StudioPresetId =
  | "dark-showroom"
  | "white-cyclorama"
  | "golden-studio"
  | "cool-blueprint"
  | "neon-rim";

export interface StudioPresetMeta {
  id: StudioPresetId;
  name: string;
  backgroundHex: string;
  floorColor: string;
  floorRoughness: number;
  floorMetalness: number;
  lightText: boolean;
  swatchGradient: string;
}

export const STUDIO_PRESETS: StudioPresetMeta[] = [
  {
    id: "dark-showroom",
    name: "Dark Showroom",
    backgroundHex: "#111318",
    floorColor: "#181c24",
    floorRoughness: 0.34,
    floorMetalness: 0.16,
    lightText: true,
    swatchGradient: "linear-gradient(135deg, #0d1017 0%, #232a38 55%, #4f5b70 100%)",
  },
  {
    id: "white-cyclorama",
    name: "White Cyclorama",
    backgroundHex: "#eef1f5",
    floorColor: "#f5f7fa",
    floorRoughness: 0.56,
    floorMetalness: 0.04,
    lightText: false,
    swatchGradient: "linear-gradient(135deg, #ffffff 0%, #e7ebf0 60%, #cfd6e0 100%)",
  },
  {
    id: "golden-studio",
    name: "Golden Studio",
    backgroundHex: "#1b1612",
    floorColor: "#261e18",
    floorRoughness: 0.38,
    floorMetalness: 0.14,
    lightText: true,
    swatchGradient: "linear-gradient(135deg, #241911 0%, #754b26 55%, #f2bc72 100%)",
  },
  {
    id: "cool-blueprint",
    name: "Cool Blueprint",
    backgroundHex: "#0d1726",
    floorColor: "#132238",
    floorRoughness: 0.42,
    floorMetalness: 0.18,
    lightText: true,
    swatchGradient: "linear-gradient(135deg, #0a1526 0%, #1c3e70 55%, #5ca8eb 100%)",
  },
  {
    id: "neon-rim",
    name: "Neon Rim",
    backgroundHex: "#0b0a14",
    floorColor: "#121022",
    floorRoughness: 0.26,
    floorMetalness: 0.24,
    lightText: true,
    swatchGradient: "linear-gradient(135deg, #0b0a14 0%, #00d4ff 48%, #ff2e97 100%)",
  },
];

interface SoftboxSpec {
  position: [number, number, number];
  lookAt: [number, number, number];
  size: [number, number];
  rgb: [number, number, number];
}

interface StudioRigSpec {
  ambientBg: [number, number, number];
  softboxes: SoftboxSpec[];
}

function getStudioRigSpec(preset: StudioPresetId): StudioRigSpec {
  switch (preset) {
    case "dark-showroom":
      return {
        ambientBg: [0.06, 0.07, 0.09],
        softboxes: [
          // Overhead crisp strip diffuser
          { position: [0, 12, 0], lookAt: [0, 0, 0], size: [14, 3.2], rgb: [3.8, 4.0, 4.3] },
          // Main key softbox (upper front-left)
          { position: [-10, 7, 8], lookAt: [0, 0, 0], size: [7.5, 5.5], rgb: [4.6, 4.5, 4.3] },
          // Subtle cool fill (right)
          { position: [11, 4.5, 5], lookAt: [0, 0, 0], size: [8.5, 5.5], rgb: [1.15, 1.4, 1.85] },
          // Rear rim strip for clean silhouette separation
          { position: [2, 6, -11], lookAt: [0, 0, 0], size: [12, 2.4], rgb: [3.2, 3.4, 3.8] },
          // Subtle dark floor bounce
          { position: [0, -8, 0], lookAt: [0, 0, 0], size: [22, 22], rgb: [0.14, 0.16, 0.2] },
        ],
      };

    case "white-cyclorama":
      return {
        ambientBg: [0.82, 0.85, 0.9],
        softboxes: [
          // Large overhead studio silk
          { position: [0, 12, 0], lookAt: [0, 0, 0], size: [18, 14], rgb: [3.2, 3.25, 3.35] },
          // Broad warm-neutral key
          { position: [-10, 7, 9], lookAt: [0, 0, 0], size: [11, 8], rgb: [3.9, 3.85, 3.75] },
          // Broad cool-white fill
          { position: [10, 6, 7], lookAt: [0, 0, 0], size: [11, 8], rgb: [2.4, 2.55, 2.75] },
          // Wrap-around bright cyclorama back wall
          { position: [0, 5, -12], lookAt: [0, 0, 0], size: [22, 12], rgb: [2.1, 2.15, 2.25] },
          // Bright floor bounce
          { position: [0, -8, 0], lookAt: [0, 0, 0], size: [24, 24], rgb: [1.15, 1.18, 1.22] },
        ],
      };

    case "golden-studio":
      return {
        ambientBg: [0.1, 0.075, 0.055],
        softboxes: [
          // Warm golden-hour key softbox
          { position: [-10, 6.5, 8], lookAt: [0, 0, 0], size: [8.5, 6], rgb: [5.4, 3.35, 1.45] },
          // Soft amber overhead bar
          { position: [0, 12, 1], lookAt: [0, 0, 0], size: [12, 3.6], rgb: [2.9, 2.15, 1.3] },
          // Cool slate counter-fill for warm/cool metallic richness
          { position: [11, 5, 5], lookAt: [0, 0, 0], size: [9, 6], rgb: [0.85, 1.15, 1.75] },
          // Fiery amber rim light
          { position: [4, 5.5, -11], lookAt: [0, 0, 0], size: [10, 2.6], rgb: [4.4, 2.35, 0.9] },
          // Warm dark floor bounce
          { position: [0, -8, 0], lookAt: [0, 0, 0], size: [22, 22], rgb: [0.3, 0.21, 0.14] },
        ],
      };

    case "cool-blueprint":
      return {
        ambientBg: [0.05, 0.09, 0.16],
        softboxes: [
          // Crisp cyan-white overhead light bar
          { position: [0, 12, 0], lookAt: [0, 0, 0], size: [15, 3], rgb: [2.7, 3.85, 5.1] },
          // Cool daylight technical key
          { position: [-10, 7, 8], lookAt: [0, 0, 0], size: [8, 5.5], rgb: [3.4, 4.2, 5.3] },
          // Electric blueprint rim
          { position: [3, 5.5, -11], lookAt: [0, 0, 0], size: [13, 2.4], rgb: [1.2, 3.5, 5.0] },
          // Deep indigo side fill
          { position: [11, 4.5, 5], lookAt: [0, 0, 0], size: [8, 6], rgb: [0.75, 1.25, 2.55] },
          // Slate-blue floor bounce
          { position: [0, -8, 0], lookAt: [0, 0, 0], size: [22, 22], rgb: [0.14, 0.24, 0.4] },
        ],
      };

    case "neon-rim":
      return {
        ambientBg: [0.035, 0.03, 0.065],
        softboxes: [
          // Electric cyan left rim strip
          { position: [-11, 5, -3], lookAt: [0, 0, 0], size: [4.5, 11], rgb: [0.35, 4.8, 6.0] },
          // Vivid magenta right rim strip
          { position: [11, 5, -2], lookAt: [0, 0, 0], size: [4.5, 11], rgb: [5.8, 0.55, 3.5] },
          // Overhead crisp key strip
          { position: [0, 12, 3], lookAt: [0, 0, 0], size: [11, 2.6], rgb: [2.7, 2.55, 3.45] },
          // Subtle violet rear fill
          { position: [0, 4, -12], lookAt: [0, 0, 0], size: [14, 4], rgb: [1.65, 0.45, 2.95] },
          // Dark indigo floor bounce
          { position: [0, -8, 0], lookAt: [0, 0, 0], size: [22, 22], rgb: [0.1, 0.08, 0.2] },
        ],
      };
  }
}

export function buildStudioEnvironment(
  renderer: THREE.WebGLRenderer,
  preset: StudioPresetId,
): { envRT: THREE.WebGLRenderTarget; pmrem: THREE.PMREMGenerator } {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileCubemapShader();

  const rig = getStudioRigSpec(preset);
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color().setRGB(
    rig.ambientBg[0],
    rig.ambientBg[1],
    rig.ambientBg[2],
  );

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  for (const spec of rig.softboxes) {
    const geom = new THREE.PlaneGeometry(spec.size[0], spec.size[1]);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color().setRGB(spec.rgb[0], spec.rgb[1], spec.rgb[2]),
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(spec.position[0], spec.position[1], spec.position[2]);
    mesh.lookAt(spec.lookAt[0], spec.lookAt[1], spec.lookAt[2]);
    envScene.add(mesh);

    geometries.push(geom);
    materials.push(mat);
  }

  const envRT = pmrem.fromScene(envScene, 0.04);

  for (const geom of geometries) {
    geom.dispose();
  }
  for (const mat of materials) {
    mat.dispose();
  }

  return { envRT, pmrem };
}

export function createRadialFloorAlphaMap(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");

  if (ctx) {
    const half = size / 2;
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, size, size);

    const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
    grad.addColorStop(0.0, "#ffffff");
    grad.addColorStop(0.32, "#f5f5f5");
    grad.addColorStop(0.55, "#b0b0b0");
    grad.addColorStop(0.75, "#4d4d4d");
    grad.addColorStop(0.9, "#141414");
    grad.addColorStop(1.0, "#000000");

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}
