import * as THREE from "three";
import type { BodyMeshData, CadDocument } from "./types/cad";

export interface EngineBridge {
  mode: "wasm" | "preview";
  getDocument(): CadDocument;
  tessellateScene(): BodyMeshData[];
  addBox(name: string, w: number, h: number, d: number, cx: number, cy: number, cz: number): void;
  addCylinder(name: string, r: number, h: number, cx: number, cy: number, cz: number): void;
  toggleFeatureVisibility(id: number): void;
  setFeatureMaterial(id: number, materialId: string): void;
  exportStl(): string;
}

interface WasmCadEngineInstance {
  get_document_json(): string;
  tessellate_scene_json(): string;
  add_box(name: string, w: number, h: number, d: number, cx: number, cy: number, cz: number): void;
  add_cylinder(name: string, r: number, h: number, cx: number, cy: number, cz: number): void;
  load_document_json(json: string): void;
  export_stl(): string;
}

interface WasmCadModule {
  default(): Promise<unknown>;
  CadEngine: new (name: string) => WasmCadEngineInstance;
}

// Vite resolves this glob at build time: empty when `build:wasm` has not been run,
// preventing runtime 404 / MIME-type errors from dynamic imports of missing files.
const wasmModules = import.meta.glob<WasmCadModule>("./wasm/pkg/cad_wasm.js");

function cloneDocument(doc: CadDocument): CadDocument {
  if (typeof structuredClone === "function") {
    return structuredClone(doc);
  }
  return JSON.parse(JSON.stringify(doc)) as CadDocument;
}

/**
 * Loads the compiled Rust WASM kernel (`cad-wasm`) when available, and falls back
 * to a lightweight TypeScript preview bridge so the UI runs before `wasm-pack` is built.
 */
export async function createCadEngine(): Promise<EngineBridge> {
  const loader = Object.values(wasmModules)[0];
  if (!loader) {
    return createPreviewEngine();
  }

  try {
    const wasmModule = await loader();
    await wasmModule.default();
    const rawEngine = new wasmModule.CadEngine("CADify Starter Part");

    const syncDoc = (): CadDocument => JSON.parse(rawEngine.get_document_json());

    return {
      mode: "wasm",
      getDocument: syncDoc,
      tessellateScene: () => JSON.parse(rawEngine.tessellate_scene_json()),
      addBox(name, w, h, d, cx, cy, cz) {
        rawEngine.add_box(name, w, h, d, cx, cy, cz);
      },
      addCylinder(name, r, h, cx, cy, cz) {
        rawEngine.add_cylinder(name, r, h, cx, cy, cz);
      },
      toggleFeatureVisibility(id) {
        const doc = syncDoc();
        const feat = doc.features.find((f) => f.id === id);
        if (feat) {
          feat.visible = !feat.visible;
          rawEngine.load_document_json(JSON.stringify(doc));
        }
      },
      setFeatureMaterial(id, materialId) {
        const doc = syncDoc();
        const feat = doc.features.find((f) => f.id === id);
        if (feat) {
          feat.materialId = materialId;
          rawEngine.load_document_json(JSON.stringify(doc));
        }
      },
      exportStl: () => rawEngine.export_stl(),
    };
  } catch (err) {
    console.warn("[CADify] Falling back to preview kernel:", err);
    return createPreviewEngine();
  }
}

function geometryToMeshData(geom: THREE.BufferGeometry, center: [number, number, number]): BodyMeshData["mesh"] {
  const nonIndexed = geom.index ? geom.toNonIndexed() : geom;
  nonIndexed.translate(center[0], center[1], center[2]);
  nonIndexed.computeVertexNormals();
  const pos = Array.from(nonIndexed.attributes.position.array as Float32Array);
  const norm = Array.from(nonIndexed.attributes.normal.array as Float32Array);
  const vertCount = pos.length / 3;
  const indices = Array.from({ length: vertCount }, (_, i) => i);
  const faceIds = Array.from({ length: vertCount / 3 }, () => 0);
  nonIndexed.dispose();
  geom.dispose();
  return { positions: pos, normals: norm, indices, faceIds };
}

function createPreviewEngine(): EngineBridge {
  let nextId = 3;
  const doc: CadDocument = {
    name: "CADify Starter Part",
    units: "mm",
    materials: [
      { id: "anodized-aluminum", name: "Aluminum", baseColor: "#c8d0da", metallic: 0.78, roughness: 0.26, opacity: 1 },
      { id: "cobalt-anodized", name: "Cobalt", baseColor: "#3b82f6", metallic: 0.85, roughness: 0.22, opacity: 1 },
      { id: "matte-charcoal", name: "Charcoal", baseColor: "#334155", metallic: 0.12, roughness: 0.72, opacity: 1 },
    ],
    renderSettings: {
      environment: "studio",
      exposure: 1.1,
      showEdges: true,
      backgroundColor: "#0b1120",
    },
    features: [
      {
        id: 1,
        name: "Base Plate",
        visible: true,
        materialId: "anodized-aluminum",
        kind: { type: "box", width: 60, height: 8, depth: 40, center: [0, 4, 0] },
      },
      {
        id: 2,
        name: "Center Boss",
        visible: true,
        materialId: "cobalt-anodized",
        kind: { type: "cylinder", radius: 12, height: 22, segments: 48, center: [0, 19, 0] },
      },
    ],
  };

  const tessellateScene = (): BodyMeshData[] =>
    doc.features
      .filter((f) => f.visible)
      .map((f) => {
        if (f.kind.type === "box") {
          return {
            featureId: f.id,
            name: f.name,
            materialId: f.materialId,
            mesh: geometryToMeshData(
              new THREE.BoxGeometry(f.kind.width, f.kind.height, f.kind.depth),
              f.kind.center
            ),
          };
        }
        if (f.kind.type === "cylinder") {
          return {
            featureId: f.id,
            name: f.name,
            materialId: f.materialId,
            mesh: geometryToMeshData(
              new THREE.CylinderGeometry(f.kind.radius, f.kind.radius, f.kind.height, f.kind.segments),
              f.kind.center
            ),
          };
        }
        return {
          featureId: f.id,
          name: f.name,
          materialId: f.materialId,
          mesh: geometryToMeshData(new THREE.BoxGeometry(20, 20, 20), [0, 10, 0]),
        };
      });

  return {
    mode: "preview",
    getDocument: () => cloneDocument(doc),
    tessellateScene,
    addBox(name, width, height, depth, cx, cy, cz) {
      doc.features.push({
        id: nextId++,
        name,
        visible: true,
        materialId: "anodized-aluminum",
        kind: { type: "box", width, height, depth, center: [cx, cy, cz] },
      });
    },
    addCylinder(name, radius, height, cx, cy, cz) {
      doc.features.push({
        id: nextId++,
        name,
        visible: true,
        materialId: "cobalt-anodized",
        kind: { type: "cylinder", radius, height, segments: 48, center: [cx, cy, cz] },
      });
    },
    toggleFeatureVisibility(id) {
      const f = doc.features.find((item) => item.id === id);
      if (f) f.visible = !f.visible;
    },
    setFeatureMaterial(id, materialId) {
      const f = doc.features.find((item) => item.id === id);
      if (f) f.materialId = materialId;
    },
    exportStl() {
      const bodies = tessellateScene();
      const lines = ["solid CADify_Part"];
      for (const body of bodies) {
        const { positions, normals, indices } = body.mesh;
        for (let i = 0; i < indices.length; i += 3) {
          const i0 = indices[i] * 3;
          const i1 = indices[i + 1] * 3;
          const i2 = indices[i + 2] * 3;
          lines.push(`  facet normal ${normals[i0]} ${normals[i0 + 1]} ${normals[i0 + 2]}`);
          lines.push("    outer loop");
          lines.push(`      vertex ${positions[i0]} ${positions[i0 + 1]} ${positions[i0 + 2]}`);
          lines.push(`      vertex ${positions[i1]} ${positions[i1 + 1]} ${positions[i1 + 2]}`);
          lines.push(`      vertex ${positions[i2]} ${positions[i2 + 1]} ${positions[i2 + 2]}`);
          lines.push("    endloop");
          lines.push("  endfacet");
        }
      }
      lines.push("endsolid CADify_Part");
      return lines.join("\n");
    },
  };
}
