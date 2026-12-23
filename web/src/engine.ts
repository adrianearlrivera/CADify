import * as THREE from "three";
import {
  createDefaultTransform,
  type BodyMeshData,
  type CadDocument,
  type FeatureDef,
  type FeatureKindDef,
  type FeaturePatchDef,
  type HistoryState,
  type MaterialDef,
  type RenderSettingsDef,
  type TransformDef,
  type TriangleMeshData,
  type WorkplaneDef,
} from "./types/cad";

export interface EngineBridge {
  mode: "wasm" | "preview";
  getDocument(): CadDocument;
  tessellateScene(): BodyMeshData[];
  addBox(name: string, w: number, h: number, d: number, cx: number, cy: number, cz: number): number;
  addCylinder(name: string, r: number, h: number, cx: number, cy: number, cz: number, segments?: number): number;
  addSphere(name: string, r: number, cx: number, cy: number, cz: number, segments?: number): number;
  addCone(
    name: string,
    bottomR: number,
    topR: number,
    h: number,
    cx: number,
    cy: number,
    cz: number,
    segments?: number
  ): number;
  extrudeRect(
    name: string,
    plane: WorkplaneDef,
    offset: number,
    width: number,
    height: number,
    depth: number
  ): number;
  extrudeCircle(
    name: string,
    plane: WorkplaneDef,
    offset: number,
    radius: number,
    depth: number,
    segments?: number
  ): number;
  updateFeature(id: number, patch: FeaturePatchDef): void;
  setFeatureTransform(id: number, transform: TransformDef): void;
  toggleFeatureVisibility(id: number): void;
  setFeatureMaterial(id: number, materialId: string): void;
  renameFeature(id: number, name: string): void;
  duplicateFeature(id: number): number | null;
  deleteFeature(id: number): void;
  upsertMaterial(material: MaterialDef): void;
  deleteMaterial(id: string): void;
  setRenderSettings(patch: Partial<RenderSettingsDef>): void;
  setDocumentName(name: string): void;
  pushUndoSnapshot(): void;
  undo(): boolean;
  redo(): boolean;
  getHistoryState(): HistoryState;
  exportJson(): string;
  importJson(json: string): void;
  exportStl(): string;
  exportObj(): string;
  importStl(name: string, data: string | ArrayBuffer): number;
  importObj(name: string, data: string): number;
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

export const BUILTIN_MATERIALS: MaterialDef[] = [
  { id: "anodized-aluminum", name: "Aluminum", baseColor: "#c8d0da", metallic: 0.78, roughness: 0.26, opacity: 1 },
  { id: "cobalt-anodized", name: "Cobalt", baseColor: "#3b82f6", metallic: 0.85, roughness: 0.22, opacity: 1 },
  { id: "matte-charcoal", name: "Charcoal", baseColor: "#334155", metallic: 0.12, roughness: 0.72, opacity: 1 },
  { id: "brushed-brass", name: "Brass", baseColor: "#d4a843", metallic: 0.9, roughness: 0.28, opacity: 1 },
  { id: "matte-white", name: "Matte White", baseColor: "#f1f5f9", metallic: 0.05, roughness: 0.82, opacity: 1 },
  { id: "translucent-acrylic", name: "Acrylic", baseColor: "#93c5fd", metallic: 0.05, roughness: 0.12, opacity: 0.45 },
];

export function createStarterDocument(): CadDocument {
  return {
    name: "CADify Starter Part",
    units: "mm",
    materials: BUILTIN_MATERIALS.map((m) => ({ ...m })),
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
        transform: createDefaultTransform([0, 4, 0]),
        kind: { type: "box", width: 60, height: 8, depth: 40, center: [0, 0, 0] },
      },
      {
        id: 2,
        name: "Center Boss",
        visible: true,
        materialId: "cobalt-anodized",
        transform: createDefaultTransform([0, 19, 0]),
        kind: { type: "cylinder", radius: 12, height: 22, segments: 48, center: [0, 0, 0] },
      },
    ],
  };
}

function cloneDocument(doc: CadDocument): CadDocument {
  if (typeof structuredClone === "function") {
    return structuredClone(doc);
  }
  return JSON.parse(JSON.stringify(doc)) as CadDocument;
}

function cloneTransform(t?: Partial<TransformDef>): TransformDef {
  const pos = Array.isArray(t?.position) && t.position.length === 3 ? t.position : [0, 0, 0];
  const rot = Array.isArray(t?.rotation) && t.rotation.length === 3 ? t.rotation : [0, 0, 0];
  const scl = Array.isArray(t?.scale) && t.scale.length === 3 ? t.scale : [1, 1, 1];
  return {
    position: [Number(pos[0]) || 0, Number(pos[1]) || 0, Number(pos[2]) || 0],
    rotation: [Number(rot[0]) || 0, Number(rot[1]) || 0, Number(rot[2]) || 0],
    scale: [
      Math.max(0.01, Number(scl[0]) || 1),
      Math.max(0.01, Number(scl[1]) || 1),
      Math.max(0.01, Number(scl[2]) || 1),
    ],
  };
}

function normalizeDocument(raw: Partial<CadDocument>): CadDocument {
  const starter = createStarterDocument();
  const materials: MaterialDef[] =
    Array.isArray(raw.materials) && raw.materials.length > 0
      ? raw.materials.map((m) => ({
          id: String(m.id || `mat-${Date.now()}`),
          name: String(m.name || "Material"),
          baseColor: String(m.baseColor || "#c8d0da"),
          metallic: typeof m.metallic === "number" ? m.metallic : 0.5,
          roughness: typeof m.roughness === "number" ? m.roughness : 0.3,
          opacity: typeof m.opacity === "number" ? m.opacity : 1,
        }))
      : starter.materials;

  // Ensure built-in materials are available if an older doc only had 3
  for (const builtin of BUILTIN_MATERIALS) {
    if (!materials.some((m) => m.id === builtin.id)) {
      materials.push({ ...builtin });
    }
  }

  const features: FeatureDef[] = Array.isArray(raw.features)
    ? raw.features.map((f, idx) => {
        const transform = cloneTransform(f.transform);
        let kind: FeatureKindDef = f.kind as FeatureKindDef;
        if (!kind || typeof kind !== "object" || !("type" in kind)) {
          kind = { type: "box", width: 20, height: 20, depth: 20, center: [0, 0, 0] };
        } else if (kind.type === "extrude" && !("sketch" in kind && kind.sketch)) {
          kind = {
            type: "extrude",
            depth: Number((kind as { depth?: number }).depth) || 12,
            sketch: {
              plane: "XZ",
              offset: 0,
              profile: { type: "rectangle", width: 24, height: 24 },
            },
          };
        }
        return {
          id: typeof f.id === "number" ? f.id : idx + 1,
          name: String(f.name || `Feature ${idx + 1}`),
          visible: typeof f.visible === "boolean" ? f.visible : true,
          materialId: String(f.materialId || materials[0].id),
          transform,
          kind,
        };
      })
    : [];

  return {
    name: String(raw.name || starter.name),
    units: String(raw.units || "mm"),
    materials,
    renderSettings: {
      environment: raw.renderSettings?.environment ?? starter.renderSettings.environment,
      exposure: typeof raw.renderSettings?.exposure === "number" ? raw.renderSettings.exposure : 1.1,
      showEdges: typeof raw.renderSettings?.showEdges === "boolean" ? raw.renderSettings.showEdges : true,
      backgroundColor: raw.renderSettings?.backgroundColor ?? "#0b1120",
    },
    features,
  };
}

export function buildTransformMatrix(transform: TransformDef): THREE.Matrix4 {
  const pos = new THREE.Vector3(transform.position[0], transform.position[1], transform.position[2]);
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(transform.rotation[0]),
    THREE.MathUtils.degToRad(transform.rotation[1]),
    THREE.MathUtils.degToRad(transform.rotation[2]),
    "XYZ"
  );
  const quat = new THREE.Quaternion().setFromEuler(euler);
  const scl = new THREE.Vector3(transform.scale[0], transform.scale[1], transform.scale[2]);
  return new THREE.Matrix4().compose(pos, quat, scl);
}

function geometryToMeshData(
  geom: THREE.BufferGeometry,
  center: [number, number, number] = [0, 0, 0]
): TriangleMeshData {
  const nonIndexed = geom.index ? geom.toNonIndexed() : geom;
  if (center[0] !== 0 || center[1] !== 0 || center[2] !== 0) {
    nonIndexed.translate(center[0], center[1], center[2]);
  }
  nonIndexed.computeVertexNormals();
  const pos = Array.from(nonIndexed.attributes.position.array as Float32Array);
  const norm = Array.from(nonIndexed.attributes.normal.array as Float32Array);
  const vertCount = pos.length / 3;
  const indices = Array.from({ length: vertCount }, (_, i) => i);
  const faceIds = Array.from({ length: Math.floor(vertCount / 3) }, () => 0);
  if (nonIndexed !== geom) {
    nonIndexed.dispose();
  }
  geom.dispose();
  return { positions: pos, normals: norm, indices, faceIds };
}

function tessellateExtrude(kind: Extract<FeatureKindDef, { type: "extrude" }>): TriangleMeshData {
  const { sketch, depth } = kind;
  const safeDepth = Math.max(0.2, depth);
  const shape = new THREE.Shape();

  if (sketch.profile.type === "rectangle") {
    const w = Math.max(0.2, sketch.profile.width);
    const h = Math.max(0.2, sketch.profile.height);
    const hw = w / 2;
    const hh = h / 2;
    shape.moveTo(-hw, -hh);
    shape.lineTo(hw, -hh);
    shape.lineTo(hw, hh);
    shape.lineTo(-hw, hh);
    shape.closePath();
  } else {
    const r = Math.max(0.2, sketch.profile.radius);
    shape.absarc(0, 0, r, 0, Math.PI * 2, false);
  }

  const curveSegments =
    sketch.profile.type === "circle" ? Math.max(8, Math.min(128, sketch.profile.segments ?? 48)) : 12;

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: safeDepth,
    bevelEnabled: false,
    curveSegments,
  });

  // Shift along +Z by sketch.offset in local sketch coordinates before orienting workplane
  if (sketch.offset !== 0) {
    geom.translate(0, 0, sketch.offset);
  }

  if (sketch.plane === "XZ") {
    // Rotate -90 deg around X so sketch lies on XZ and extrudes upward along +Y
    geom.rotateX(-Math.PI / 2);
  } else if (sketch.plane === "YZ") {
    // Rotate +90 deg around Y so sketch lies on YZ and extrudes along +X
    geom.rotateY(Math.PI / 2);
  }
  // XY stays as-is (extrudes along +Z)

  return geometryToMeshData(geom, [0, 0, 0]);
}

export function tessellateFeature(f: FeatureDef): TriangleMeshData {
  const kind = f.kind;
  switch (kind.type) {
    case "box":
      return geometryToMeshData(
        new THREE.BoxGeometry(
          Math.max(0.2, kind.width),
          Math.max(0.2, kind.height),
          Math.max(0.2, kind.depth)
        ),
        kind.center
      );
    case "cylinder":
      return geometryToMeshData(
        new THREE.CylinderGeometry(
          Math.max(0.2, kind.radius),
          Math.max(0.2, kind.radius),
          Math.max(0.2, kind.height),
          Math.max(6, Math.round(kind.segments))
        ),
        kind.center
      );
    case "sphere": {
      const seg = Math.max(8, Math.round(kind.segments));
      return geometryToMeshData(
        new THREE.SphereGeometry(Math.max(0.2, kind.radius), seg, Math.max(6, Math.round(seg * 0.75))),
        kind.center
      );
    }
    case "cone":
      return geometryToMeshData(
        new THREE.CylinderGeometry(
          Math.max(0, kind.topRadius),
          Math.max(0.2, kind.bottomRadius),
          Math.max(0.2, kind.height),
          Math.max(6, Math.round(kind.segments))
        ),
        kind.center
      );
    case "extrude":
      return tessellateExtrude(kind);
    case "mesh":
      return {
        positions: [...kind.mesh.positions],
        normals: [...kind.mesh.normals],
        indices: [...kind.mesh.indices],
        faceIds: [...kind.mesh.faceIds],
      };
  }
}

function parseBinaryStl(buffer: ArrayBuffer): TriangleMeshData {
  const view = new DataView(buffer);
  const triCount = view.getUint32(80, true);
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const faceIds: number[] = [];

  let offset = 84;
  for (let t = 0; t < triCount; t++) {
    if (offset + 50 > buffer.byteLength) break;
    const nx = view.getFloat32(offset, true);
    const ny = view.getFloat32(offset + 4, true);
    const nz = view.getFloat32(offset + 8, true);
    offset += 12;

    const baseIdx = positions.length / 3;
    for (let v = 0; v < 3; v++) {
      positions.push(
        view.getFloat32(offset, true),
        view.getFloat32(offset + 4, true),
        view.getFloat32(offset + 8, true)
      );
      normals.push(nx, ny, nz);
      indices.push(baseIdx + v);
      offset += 12;
    }
    faceIds.push(t);
    offset += 2; // attribute byte count
  }

  return normalizeImportedMesh(positions, normals, indices, faceIds);
}

function parseAsciiStl(text: string): TriangleMeshData {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const faceIds: number[] = [];

  const facetRegex =
    /facet\s+normal\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)[\s\S]*?vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)[\s\S]*?vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)[\s\S]*?vertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/gi;

  let match: RegExpExecArray | null;
  let faceIdx = 0;
  while ((match = facetRegex.exec(text)) !== null) {
    const nx = parseFloat(match[1]) || 0;
    const ny = parseFloat(match[2]) || 0;
    const nz = parseFloat(match[3]) || 0;
    const baseIdx = positions.length / 3;

    for (let v = 0; v < 3; v++) {
      const i = 4 + v * 3;
      positions.push(parseFloat(match[i]) || 0, parseFloat(match[i + 1]) || 0, parseFloat(match[i + 2]) || 0);
      normals.push(nx, ny, nz);
      indices.push(baseIdx + v);
    }
    faceIds.push(faceIdx++);
  }

  return normalizeImportedMesh(positions, normals, indices, faceIds);
}

function parseStl(data: string | ArrayBuffer): TriangleMeshData {
  if (typeof data === "string") {
    return parseAsciiStl(data);
  }
  // Check if binary STL (84 + 50 * triCount === byteLength)
  if (data.byteLength >= 84) {
    const view = new DataView(data);
    const triCount = view.getUint32(80, true);
    if (84 + triCount * 50 === data.byteLength) {
      return parseBinaryStl(data);
    }
  }
  const text = new TextDecoder("utf-8").decode(data);
  if (/^\s*solid\b/i.test(text) && /facet\s+normal/i.test(text)) {
    return parseAsciiStl(text);
  }
  return parseBinaryStl(data);
}

function parseObj(text: string): TriangleMeshData {
  const rawVerts: [number, number, number][] = [];
  const positions: number[] = [];
  const indices: number[] = [];
  const faceIds: number[] = [];

  const lines = text.split(/\r?\n/);
  let faceIdx = 0;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const parts = line.split(/\s+/);
    if (parts[0] === "v" && parts.length >= 4) {
      rawVerts.push([parseFloat(parts[1]) || 0, parseFloat(parts[2]) || 0, parseFloat(parts[3]) || 0]);
    } else if (parts[0] === "f" && parts.length >= 4) {
      const faceVertIndices: number[] = [];
      for (let i = 1; i < parts.length; i++) {
        const token = parts[i].split("/")[0];
        let idx = parseInt(token, 10);
        if (Number.isNaN(idx)) continue;
        idx = idx < 0 ? rawVerts.length + idx : idx - 1;
        if (idx >= 0 && idx < rawVerts.length) {
          faceVertIndices.push(idx);
        }
      }
      // Fan triangulation for triangles, quads, and n-gons
      for (let i = 1; i + 1 < faceVertIndices.length; i++) {
        const tri = [faceVertIndices[0], faceVertIndices[i], faceVertIndices[i + 1]];
        const base = positions.length / 3;
        for (let k = 0; k < 3; k++) {
          const v = rawVerts[tri[k]];
          positions.push(v[0], v[1], v[2]);
          indices.push(base + k);
        }
        faceIds.push(faceIdx++);
      }
    }
  }

  return normalizeImportedMesh(positions, [], indices, faceIds);
}

function normalizeImportedMesh(
  positions: number[],
  normals: number[],
  indices: number[],
  faceIds: number[]
): TriangleMeshData {
  if (positions.length < 9) {
    throw new Error("Imported mesh contains no valid triangles.");
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.computeBoundingBox();
  if (geom.boundingBox) {
    const center = new THREE.Vector3();
    geom.boundingBox.getCenter(center);
    // Center X/Z at 0 and sit bottom at Y=0 in local space
    geom.translate(-center.x, -geom.boundingBox.min.y, -center.z);
  }
  if (normals.length === positions.length) {
    geom.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  } else {
    geom.computeVertexNormals();
  }
  const finalPos = Array.from(geom.attributes.position.array as Float32Array);
  const finalNorm = Array.from(geom.attributes.normal.array as Float32Array);
  geom.dispose();
  return {
    positions: finalPos,
    normals: finalNorm,
    indices,
    faceIds,
  };
}

function exportBodiesToStl(docName: string, bodies: BodyMeshData[]): string {
  const safeName = docName.replace(/[^a-zA-Z0-9_-]/g, "_") || "CADify_Part";
  const lines = [`solid ${safeName}`];
  const v0 = new THREE.Vector3();
  const v1 = new THREE.Vector3();
  const v2 = new THREE.Vector3();
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (const body of bodies) {
    const matrix = buildTransformMatrix(body.transform);
    const { positions, indices } = body.mesh;
    for (let i = 0; i < indices.length; i += 3) {
      const i0 = indices[i] * 3;
      const i1 = indices[i + 1] * 3;
      const i2 = indices[i + 2] * 3;

      v0.set(positions[i0], positions[i0 + 1], positions[i0 + 2]).applyMatrix4(matrix);
      v1.set(positions[i1], positions[i1 + 1], positions[i1 + 2]).applyMatrix4(matrix);
      v2.set(positions[i2], positions[i2 + 1], positions[i2 + 2]).applyMatrix4(matrix);

      e1.subVectors(v1, v0);
      e2.subVectors(v2, v0);
      n.crossVectors(e1, e2).normalize();
      if (!Number.isFinite(n.x)) n.set(0, 1, 0);

      lines.push(`  facet normal ${n.x} ${n.y} ${n.z}`);
      lines.push("    outer loop");
      lines.push(`      vertex ${v0.x} ${v0.y} ${v0.z}`);
      lines.push(`      vertex ${v1.x} ${v1.y} ${v1.z}`);
      lines.push(`      vertex ${v2.x} ${v2.y} ${v2.z}`);
      lines.push("    endloop");
      lines.push("  endfacet");
    }
  }
  lines.push(`endsolid ${safeName}`);
  return lines.join("\n");
}

function exportBodiesToObj(docName: string, bodies: BodyMeshData[]): string {
  const lines = [`# Exported by CADify — ${docName}`];
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  let vertexOffset = 1;

  for (const body of bodies) {
    const matrix = buildTransformMatrix(body.transform);
    normalMatrix.getNormalMatrix(matrix);
    const safeObjName = body.name.replace(/[^a-zA-Z0-9_-]/g, "_") || `Feature_${body.featureId}`;
    lines.push(`o ${safeObjName}`);

    const { positions, normals, indices } = body.mesh;
    const vertCount = positions.length / 3;

    for (let i = 0; i < vertCount; i++) {
      const idx = i * 3;
      v.set(positions[idx], positions[idx + 1], positions[idx + 2]).applyMatrix4(matrix);
      lines.push(`v ${v.x.toFixed(5)} ${v.y.toFixed(5)} ${v.z.toFixed(5)}`);
    }

    for (let i = 0; i < vertCount; i++) {
      const idx = i * 3;
      n.set(normals[idx] ?? 0, normals[idx + 1] ?? 1, normals[idx + 2] ?? 0)
        .applyMatrix3(normalMatrix)
        .normalize();
      lines.push(`vn ${n.x.toFixed(5)} ${n.y.toFixed(5)} ${n.z.toFixed(5)}`);
    }

    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i] + vertexOffset;
      const b = indices[i + 1] + vertexOffset;
      const c = indices[i + 2] + vertexOffset;
      lines.push(`f ${a}//${a} ${b}//${b} ${c}//${c}`);
    }

    vertexOffset += vertCount;
  }

  return lines.join("\n");
}

const MAX_HISTORY = 60;

function createDocumentEngine(mode: "wasm" | "preview", rawWasm?: WasmCadEngineInstance): EngineBridge {
  let doc: CadDocument = createStarterDocument();
  if (rawWasm) {
    try {
      const initial = JSON.parse(rawWasm.get_document_json()) as Partial<CadDocument>;
      doc = normalizeDocument(initial);
    } catch {
      doc = createStarterDocument();
    }
  }

  let nextId = doc.features.reduce((max, f) => Math.max(max, f.id), 0) + 1;
  const undoStack: CadDocument[] = [];
  const redoStack: CadDocument[] = [];

  const syncToWasm = () => {
    if (!rawWasm) return;
    try {
      rawWasm.load_document_json(JSON.stringify(doc));
    } catch {
      // WASM schema may not support newer feature kinds; preview tessellation handles them seamlessly
    }
  };

  const pushUndoSnapshot = () => {
    undoStack.push(cloneDocument(doc));
    if (undoStack.length > MAX_HISTORY) {
      undoStack.shift();
    }
    redoStack.length = 0;
  };

  const tessellateScene = (): BodyMeshData[] =>
    doc.features
      .filter((f) => f.visible)
      .map((f) => ({
        featureId: f.id,
        name: f.name,
        materialId: f.materialId,
        transform: cloneTransform(f.transform),
        mesh: tessellateFeature(f),
      }));

  return {
    mode,
    getDocument: () => cloneDocument(doc),
    tessellateScene,

    addBox(name, width, height, depth, cx, cy, cz) {
      pushUndoSnapshot();
      const id = nextId++;
      doc.features.push({
        id,
        name,
        visible: true,
        materialId: "anodized-aluminum",
        transform: createDefaultTransform([cx, cy, cz]),
        kind: { type: "box", width, height, depth, center: [0, 0, 0] },
      });
      syncToWasm();
      return id;
    },

    addCylinder(name, radius, height, cx, cy, cz, segments = 48) {
      pushUndoSnapshot();
      const id = nextId++;
      doc.features.push({
        id,
        name,
        visible: true,
        materialId: "cobalt-anodized",
        transform: createDefaultTransform([cx, cy, cz]),
        kind: { type: "cylinder", radius, height, segments, center: [0, 0, 0] },
      });
      syncToWasm();
      return id;
    },

    addSphere(name, radius, cx, cy, cz, segments = 36) {
      pushUndoSnapshot();
      const id = nextId++;
      doc.features.push({
        id,
        name,
        visible: true,
        materialId: "brushed-brass",
        transform: createDefaultTransform([cx, cy, cz]),
        kind: { type: "sphere", radius, segments, center: [0, 0, 0] },
      });
      syncToWasm();
      return id;
    },

    addCone(name, bottomRadius, topRadius, height, cx, cy, cz, segments = 48) {
      pushUndoSnapshot();
      const id = nextId++;
      doc.features.push({
        id,
        name,
        visible: true,
        materialId: "matte-charcoal",
        transform: createDefaultTransform([cx, cy, cz]),
        kind: { type: "cone", bottomRadius, topRadius, height, segments, center: [0, 0, 0] },
      });
      syncToWasm();
      return id;
    },

    extrudeRect(name, plane, offset, width, height, depth) {
      pushUndoSnapshot();
      const id = nextId++;
      doc.features.push({
        id,
        name,
        visible: true,
        materialId: "cobalt-anodized",
        transform: createDefaultTransform([0, 0, 0]),
        kind: {
          type: "extrude",
          depth,
          sketch: {
            plane,
            offset,
            profile: { type: "rectangle", width, height },
          },
        },
      });
      syncToWasm();
      return id;
    },

    extrudeCircle(name, plane, offset, radius, depth, segments = 48) {
      pushUndoSnapshot();
      const id = nextId++;
      doc.features.push({
        id,
        name,
        visible: true,
        materialId: "cobalt-anodized",
        transform: createDefaultTransform([0, 0, 0]),
        kind: {
          type: "extrude",
          depth,
          sketch: {
            plane,
            offset,
            profile: { type: "circle", radius, segments },
          },
        },
      });
      syncToWasm();
      return id;
    },

    updateFeature(id, patch) {
      const f = doc.features.find((item) => item.id === id);
      if (!f) return;
      if (patch.name !== undefined) f.name = patch.name;
      if (patch.visible !== undefined) f.visible = patch.visible;
      if (patch.materialId !== undefined) f.materialId = patch.materialId;
      if (patch.transform !== undefined) f.transform = cloneTransform(patch.transform);
      if (patch.kind !== undefined) f.kind = patch.kind;
      syncToWasm();
    },

    setFeatureTransform(id, transform) {
      const f = doc.features.find((item) => item.id === id);
      if (!f) return;
      f.transform = cloneTransform(transform);
      syncToWasm();
    },

    toggleFeatureVisibility(id) {
      const f = doc.features.find((item) => item.id === id);
      if (!f) return;
      pushUndoSnapshot();
      f.visible = !f.visible;
      syncToWasm();
    },

    setFeatureMaterial(id, materialId) {
      const f = doc.features.find((item) => item.id === id);
      if (!f) return;
      pushUndoSnapshot();
      f.materialId = materialId;
      syncToWasm();
    },

    renameFeature(id, name) {
      const f = doc.features.find((item) => item.id === id);
      if (!f) return;
      f.name = name;
      syncToWasm();
    },

    duplicateFeature(id) {
      const source = doc.features.find((item) => item.id === id);
      if (!source) return null;
      pushUndoSnapshot();
      const copy = cloneDocument({ ...doc, features: [source] }).features[0];
      const newId = nextId++;
      copy.id = newId;
      copy.name = `${source.name} Copy`;
      copy.transform = cloneTransform({
        ...source.transform,
        position: [source.transform.position[0] + 15, source.transform.position[1], source.transform.position[2]],
      });
      doc.features.push(copy);
      syncToWasm();
      return newId;
    },

    deleteFeature(id) {
      const idx = doc.features.findIndex((item) => item.id === id);
      if (idx === -1) return;
      pushUndoSnapshot();
      doc.features.splice(idx, 1);
      syncToWasm();
    },

    upsertMaterial(material) {
      const idx = doc.materials.findIndex((m) => m.id === material.id);
      if (idx >= 0) {
        doc.materials[idx] = { ...material };
      } else {
        pushUndoSnapshot();
        doc.materials.push({ ...material });
      }
      syncToWasm();
    },

    deleteMaterial(id) {
      if (doc.materials.length <= 1) return;
      const idx = doc.materials.findIndex((m) => m.id === id);
      if (idx === -1) return;
      pushUndoSnapshot();
      doc.materials.splice(idx, 1);
      const fallbackId = doc.materials[0].id;
      for (const f of doc.features) {
        if (f.materialId === id) f.materialId = fallbackId;
      }
      syncToWasm();
    },

    setRenderSettings(patch) {
      doc.renderSettings = { ...doc.renderSettings, ...patch };
      syncToWasm();
    },

    setDocumentName(name) {
      doc.name = name;
      syncToWasm();
    },

    pushUndoSnapshot,

    undo() {
      const prev = undoStack.pop();
      if (!prev) return false;
      redoStack.push(cloneDocument(doc));
      doc = prev;
      nextId = Math.max(nextId, doc.features.reduce((max, f) => Math.max(max, f.id), 0) + 1);
      syncToWasm();
      return true;
    },

    redo() {
      const next = redoStack.pop();
      if (!next) return false;
      undoStack.push(cloneDocument(doc));
      doc = next;
      nextId = Math.max(nextId, doc.features.reduce((max, f) => Math.max(max, f.id), 0) + 1);
      syncToWasm();
      return true;
    },

    getHistoryState(): HistoryState {
      return {
        canUndo: undoStack.length > 0,
        canRedo: redoStack.length > 0,
        undoCount: undoStack.length,
        redoCount: redoStack.length,
      };
    },

    exportJson() {
      return JSON.stringify(doc, null, 2);
    },

    importJson(json) {
      const parsed = JSON.parse(json) as Partial<CadDocument>;
      if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.features)) {
        throw new Error("Invalid CADify JSON document.");
      }
      pushUndoSnapshot();
      doc = normalizeDocument(parsed);
      nextId = doc.features.reduce((max, f) => Math.max(max, f.id), 0) + 1;
      syncToWasm();
    },

    exportStl() {
      return exportBodiesToStl(doc.name, tessellateScene());
    },

    exportObj() {
      return exportBodiesToObj(doc.name, tessellateScene());
    },

    importStl(name, data) {
      const mesh = parseStl(data);
      pushUndoSnapshot();
      const id = nextId++;
      doc.features.push({
        id,
        name,
        visible: true,
        materialId: "anodized-aluminum",
        transform: createDefaultTransform([0, 0, 0]),
        kind: { type: "mesh", mesh },
      });
      syncToWasm();
      return id;
    },

    importObj(name, data) {
      const mesh = parseObj(data);
      pushUndoSnapshot();
      const id = nextId++;
      doc.features.push({
        id,
        name,
        visible: true,
        materialId: "anodized-aluminum",
        transform: createDefaultTransform([0, 0, 0]),
        kind: { type: "mesh", mesh },
      });
      syncToWasm();
      return id;
    },
  };
}

/**
 * Loads the compiled Rust WASM kernel (`cad-wasm`) when available, and falls back
 * to a lightweight TypeScript preview bridge so the UI runs before `wasm-pack` is built.
 */
export async function createCadEngine(): Promise<EngineBridge> {
  const loader = Object.values(wasmModules)[0];
  if (!loader) {
    return createDocumentEngine("preview");
  }

  try {
    const wasmModule = await loader();
    await wasmModule.default();
    const rawEngine = new wasmModule.CadEngine("CADify Starter Part");
    return createDocumentEngine("wasm", rawEngine);
  } catch (err) {
    console.warn("[CADify] Falling back to preview kernel:", err);
    return createDocumentEngine("preview");
  }
}
