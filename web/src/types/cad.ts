export interface MaterialDef {
  id: string;
  name: string;
  baseColor: string;
  metallic: number;
  roughness: number;
  opacity: number;
  textureId?: string;
  clearcoat?: number;
  clearcoatRoughness?: number;
}

export interface TransformDef {
  position: [number, number, number];
  rotation: [number, number, number]; // Euler XYZ in degrees
  scale: [number, number, number];
}

export const DEFAULT_TRANSFORM: TransformDef = {
  position: [0, 0, 0],
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
};

export function createDefaultTransform(
  position: [number, number, number] = [0, 0, 0]
): TransformDef {
  return {
    position: [position[0], position[1], position[2]],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
  };
}

export interface TriangleMeshData {
  positions: number[];
  normals: number[];
  indices: number[];
  faceIds: number[];
}

export interface BodyMeshData {
  featureId: number;
  name: string;
  materialId: string;
  transform: TransformDef;
  mesh: TriangleMeshData;
}

export type WorkplaneDef = "XZ" | "XY" | "YZ";

export type SketchProfileDef =
  | { type: "rectangle"; width: number; height: number }
  | { type: "circle"; radius: number; segments?: number };

export interface SketchDef {
  plane: WorkplaneDef;
  offset: number;
  profile: SketchProfileDef;
}

export type FeatureKindDef =
  | {
      type: "box";
      width: number;
      height: number;
      depth: number;
      center: [number, number, number];
      bevelRadius?: number;
      bevelStyle?: "fillet" | "chamfer";
    }
  | {
      type: "cylinder";
      radius: number;
      height: number;
      segments: number;
      center: [number, number, number];
    }
  | {
      type: "sphere";
      radius: number;
      segments: number;
      center: [number, number, number];
    }
  | {
      type: "cone";
      bottomRadius: number;
      topRadius: number;
      height: number;
      segments: number;
      center: [number, number, number];
    }
  | {
      type: "extrude";
      sketch: SketchDef;
      depth: number;
      operation?: "boss" | "cut";
      targetId?: number;
      bevelRadius?: number;
      bevelStyle?: "fillet" | "chamfer";
    }
  | {
      type: "revolve";
      profile: Array<[number, number]>;
      axis: "X" | "Y" | "Z";
      angleDeg: number;
      segments: number;
    }
  | {
      type: "boolean";
      operation: "subtract" | "union" | "intersect";
      targetId: number;
      toolId: number;
    }
  | {
      type: "linearPattern";
      sourceId: number;
      count: number;
      spacing: [number, number, number];
    }
  | {
      type: "circularPattern";
      sourceId: number;
      count: number;
      axis: "X" | "Y" | "Z";
      angleDeg: number;
    }
  | {
      type: "mirror";
      sourceId: number;
      plane: WorkplaneDef;
      offset: number;
    }
  | {
      type: "mesh";
      mesh: TriangleMeshData;
    };

export interface FeatureDef {
  id: number;
  name: string;
  visible: boolean;
  materialId: string;
  transform: TransformDef;
  kind: FeatureKindDef;
}

export interface FeaturePatchDef {
  name?: string;
  visible?: boolean;
  materialId?: string;
  transform?: TransformDef;
  kind?: FeatureKindDef;
}

export type StudioPreset =
  | "dark-showroom"
  | "white-cyclorama"
  | "golden-studio"
  | "cool-blueprint"
  | "neon-rim";

export type FloorStyle = "satin" | "glossy" | "matte" | "off";

export interface RenderSettingsDef {
  environment: string;
  exposure: number;
  showEdges: boolean;
  backgroundColor: string;
  studioPreset?: StudioPreset;
  envRotation?: number;
  envIntensity?: number;
  shadowOpacity?: number;
  floorStyle?: FloorStyle;
  focalLength?: 24 | 35 | 50 | 85;
  turntableSpeed?: 0 | 0.25 | 0.6;
  renderScale?: 1 | 2 | 4;
  transparentBg?: boolean;
}

export interface SectionViewState {
  enabled: boolean;
  axis: "X" | "Y" | "Z";
  offset: number;
  flipped: boolean;
}

export interface CadDocument {
  name: string;
  units: string;
  features: FeatureDef[];
  materials: MaterialDef[];
  renderSettings: RenderSettingsDef;
}

export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
}

export type GizmoMode = "select" | "face" | "translate" | "rotate" | "scale";

export type LogicalFaceId =
  | "+x"
  | "-x"
  | "+y"
  | "-y"
  | "+z"
  | "-z"
  | "top"
  | "bottom"
  | "side"
  | "surface";

export interface SelectedFace {
  featureId: number;
  faceId: LogicalFaceId;
  label: string;
  localNormal: [number, number, number];
}

export type CameraPreset = "iso" | "top" | "front" | "right" | "fit";
