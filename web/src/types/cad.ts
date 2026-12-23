export interface MaterialDef {
  id: string;
  name: string;
  baseColor: string;
  metallic: number;
  roughness: number;
  opacity: number;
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
  mesh: TriangleMeshData;
}

export interface FeatureDef {
  id: number;
  name: string;
  visible: boolean;
  materialId: string;
  kind:
    | { type: "box"; width: number; height: number; depth: number; center: [number, number, number] }
    | { type: "cylinder"; radius: number; height: number; segments: number; center: [number, number, number] }
    | { type: "extrude"; depth: number };
}

export interface CadDocument {
  name: string;
  units: string;
  features: FeatureDef[];
  materials: MaterialDef[];
  renderSettings: {
    environment: string;
    exposure: number;
    showEdges: boolean;
    backgroundColor: string;
  };
}
