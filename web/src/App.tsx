import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import {
  ArrowDownToLine,
  ArrowUpDown,
  Box,
  Camera,
  Circle,
  Combine,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileDown,
  FlipHorizontal2,
  Globe,
  Grid2x2,
  Layers,
  Magnet,
  Maximize2,
  MinusSquare,
  MousePointer2,
  Move,
  PenTool,
  Plus,
  PlusSquare,
  Redo2,
  RefreshCw,
  Rotate3d,
  RotateCcw,
  RotateCw,
  Scissors,
  Shapes,
  Sparkles,
  Trash2,
  Triangle,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import {
  buildTransformMatrix,
  createCadEngine,
  createStarterDocument,
  tessellateFeature,
  type EngineBridge,
} from "./engine";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { RevolveModal, type RevolveParams } from "./components/RevolveModal";
import { SketchModal, type SketchExtrudeParams } from "./components/SketchModal";
import { Viewport } from "./components/Viewport";
import { STUDIO_PRESETS } from "./materials/studioEnvironments";
import {
  createDefaultTransform,
  type BodyMeshData,
  type CadDocument,
  type CameraPreset,
  type FeatureDef,
  type FeatureKindDef,
  type FeaturePatchDef,
  type FloorStyle,
  type GizmoMode,
  type HistoryState,
  type MaterialDef,
  type RenderSettingsDef,
  type SectionViewState,
  type SelectedFace,
  type SketchProfileDef,
  type StudioPreset,
  type TransformDef,
  type WorkplaneDef,
} from "./types/cad";
import { applyFacePushPull } from "./faceEditing";

const AUTOSAVE_KEY = "cadify.autosave.v1";

type RibbonTab = "features" | "sketch" | "view" | "render";

type CaptureFn = (options?: { scale?: 1 | 2 | 4; transparentBg?: boolean }) => string;

const DEFAULT_RENDER_SETTINGS: RenderSettingsDef = {
  environment: "studio",
  exposure: 1.1,
  showEdges: true,
  backgroundColor: "#0b1120",
  studioPreset: "dark-showroom",
  envRotation: 0,
  envIntensity: 1.0,
  shadowOpacity: 0.45,
  floorStyle: "satin",
  focalLength: 50,
  turntableSpeed: 0,
  renderScale: 2,
  transparentBg: false,
};

function FeatureIcon({ kind }: { kind: FeatureKindDef["type"] }) {
  switch (kind) {
    case "box":
      return <Box size={13} className="feat-icon" />;
    case "cylinder":
      return <Circle size={13} className="feat-icon" />;
    case "sphere":
      return <Globe size={13} className="feat-icon" />;
    case "cone":
      return <Triangle size={13} className="feat-icon" />;
    case "extrude":
      return <PenTool size={13} className="feat-icon" />;
    case "revolve":
      return <Rotate3d size={13} className="feat-icon" />;
    case "boolean":
      return <Combine size={13} className="feat-icon" />;
    case "linearPattern":
      return <Grid2x2 size={13} className="feat-icon" />;
    case "circularPattern":
      return <RefreshCw size={13} className="feat-icon" />;
    case "mirror":
      return <FlipHorizontal2 size={13} className="feat-icon" />;
    case "mesh":
      return <Shapes size={13} className="feat-icon" />;
  }
}

export default function App() {
  const engineRef = useRef<EngineBridge | null>(null);
  const captureRef = useRef<CaptureFn | null>(null);
  const cameraPresetRef = useRef<((preset: CameraPreset) => void) | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);

  const [engineMode, setEngineMode] = useState<"wasm" | "preview">("preview");
  const [doc, setDoc] = useState<CadDocument | null>(null);
  const [bodies, setBodies] = useState<BodyMeshData[]>([]);
  const [history, setHistory] = useState<HistoryState>({
    canUndo: false,
    canRedo: false,
    undoCount: 0,
    redoCount: 0,
  });
  const [selectedId, setSelectedId] = useState<number | null>(1);
  const [selectedFace, setSelectedFace] = useState<SelectedFace | null>(null);
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>("face");
  const [faceStepInput, setFaceStepInput] = useState<number>(5);
  const [snapEnabled, setSnapEnabled] = useState(false);
  const [renderMode, setRenderMode] = useState(false);
  const [activeTab, setActiveTab] = useState<RibbonTab>("features");
  const [sectionView, setSectionView] = useState<SectionViewState>({
    enabled: false,
    axis: "Y",
    offset: 0,
    flipped: false,
  });
  const [sketchModal, setSketchModal] = useState<{
    open: boolean;
    operation: "boss" | "cut";
    plane: WorkplaneDef;
  }>({ open: false, operation: "boss", plane: "XZ" });
  const [revolveModalOpen, setRevolveModalOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const renderSettings: RenderSettingsDef = useMemo(
    () => ({
      ...DEFAULT_RENDER_SETTINGS,
      ...(doc?.renderSettings ?? {}),
    }),
    [doc?.renderSettings]
  );

  const showEdges = renderSettings.showEdges;
  const exposure = renderSettings.exposure;

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const scheduleAutosave = useCallback(() => {
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
    }
    autosaveTimerRef.current = window.setTimeout(() => {
      const engine = engineRef.current;
      if (!engine) return;
      try {
        window.localStorage.setItem(AUTOSAVE_KEY, engine.exportJson());
      } catch {
        // Ignore quota or private-mode localStorage errors
      }
    }, 450);
  }, []);

  const refreshFull = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const nextDoc = engine.getDocument();
    setDoc(nextDoc);
    setBodies(engine.tessellateScene());
    setHistory(engine.getHistoryState());
    scheduleAutosave();
  }, [scheduleAutosave]);

  const refreshDocOnly = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setDoc(engine.getDocument());
    setHistory(engine.getHistoryState());
    scheduleAutosave();
  }, [scheduleAutosave]);

  const updateRenderSettings = useCallback(
    (patch: Partial<RenderSettingsDef>) => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.setRenderSettings(patch);
      refreshDocOnly();
    },
    [refreshDocOnly]
  );

  useEffect(() => {
    let cancelled = false;
    createCadEngine()
      .then((engine) => {
        if (cancelled) return;
        engineRef.current = engine;
        setEngineMode(engine.mode);

        // Restore debounced autosave if valid
        try {
          const saved = window.localStorage.getItem(AUTOSAVE_KEY);
          if (saved) {
            engine.importJson(saved);
          }
        } catch {
          try {
            window.localStorage.removeItem(AUTOSAVE_KEY);
          } catch {
            // ignore
          }
        }

        const initialDoc = engine.getDocument();
        setDoc(initialDoc);
        setBodies(engine.tessellateScene());
        setHistory(engine.getHistoryState());
        setSelectedId(initialDoc.features[0]?.id ?? null);
      })
      .catch((err) => {
        console.error("[CADify] Failed to initialize CAD engine:", err);
      });
    return () => {
      cancelled = true;
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
      }
    };
  }, []);

  const handleCaptureReady = useCallback((fn: CaptureFn) => {
    captureRef.current = fn;
  }, []);

  const handleCameraActionsReady = useCallback((fn: (preset: CameraPreset) => void) => {
    cameraPresetRef.current = fn;
  }, []);

  const handleTransformStart = useCallback(() => {
    engineRef.current?.pushUndoSnapshot();
  }, []);

  const handleTransformChange = useCallback(
    (featureId: number, transform: TransformDef) => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.setFeatureTransform(featureId, transform);
      refreshDocOnly();
    },
    [refreshDocOnly]
  );

  const handleFacePushPullStart = useCallback(() => {
    engineRef.current?.pushUndoSnapshot();
  }, []);

  const handleFacePushPull = useCallback(
    (featureId: number, patch: FeaturePatchDef) => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.updateFeature(featureId, patch);
      refreshFull();
    },
    [refreshFull]
  );

  const handleRequestFaceMode = useCallback(() => {
    setGizmoMode("face");
  }, []);

  const handleNudgeSelectedFace = useCallback(
    (delta: number) => {
      const engine = engineRef.current;
      if (!engine || !selectedFace || !doc) return;
      const feat = doc.features.find((f) => f.id === selectedFace.featureId);
      if (!feat) return;
      const patch = applyFacePushPull(feat, selectedFace.faceId, delta);
      if (!patch) return;
      engine.pushUndoSnapshot();
      engine.updateFeature(feat.id, patch);
      refreshFull();
    },
    [doc, selectedFace, refreshFull]
  );

  const openSketchModal = (operation: "boss" | "cut", plane: WorkplaneDef = "XZ") => {
    setSketchModal({ open: true, operation, plane });
  };

  const handleSwitchTab = (tab: RibbonTab) => {
    setActiveTab(tab);
    if (tab === "render") {
      setRenderMode(true);
    } else if (renderMode) {
      setRenderMode(false);
    }
  };

  const handleToggleRenderMode = () => {
    setRenderMode((prev) => {
      const next = !prev;
      setActiveTab(next ? "render" : "features");
      return next;
    });
  };

  // Add primitives
  const handleAddBox = () => {
    const engine = engineRef.current;
    if (!engine || !doc) return;
    const offset = ((doc.features.length % 5) - 2) * 16;
    const id = engine.addBox(`Box ${doc.features.length + 1}`, 20, 14, 20, offset, 7, 0);
    setSelectedId(id);
    refreshFull();
  };

  const handleAddCylinder = () => {
    const engine = engineRef.current;
    if (!engine || !doc) return;
    const offset = ((doc.features.length % 5) - 2) * 16;
    const id = engine.addCylinder(`Cylinder ${doc.features.length + 1}`, 10, 24, offset, 12, 0, 48);
    setSelectedId(id);
    refreshFull();
  };

  const handleAddSphere = () => {
    const engine = engineRef.current;
    if (!engine || !doc) return;
    const offset = ((doc.features.length % 5) - 2) * 16;
    const id = engine.addSphere(`Sphere ${doc.features.length + 1}`, 11, offset, 11, 0, 36);
    setSelectedId(id);
    refreshFull();
  };

  const handleAddCone = () => {
    const engine = engineRef.current;
    if (!engine || !doc) return;
    const offset = ((doc.features.length % 5) - 2) * 16;
    const id = engine.addCone(`Cone ${doc.features.length + 1}`, 12, 0, 24, offset, 12, 0, 48);
    setSelectedId(id);
    refreshFull();
  };

  const handleSketchSubmit = (params: SketchExtrudeParams) => {
    const engine = engineRef.current;
    if (!engine) return;

    let id: number;
    if (params.operation === "cut") {
      const profile: SketchProfileDef =
        params.shape === "rectangle"
          ? { type: "rectangle", width: params.width, height: params.height }
          : { type: "circle", radius: params.radius, segments: 48 };
      id = engine.extrudeCut(
        params.name,
        params.plane,
        params.offset,
        profile,
        params.depth,
        params.targetId
      );
      flashStatus(`Created Extruded Cut: ${params.name}`);
    } else {
      id =
        params.shape === "rectangle"
          ? engine.extrudeRect(
              params.name,
              params.plane,
              params.offset,
              params.width,
              params.height,
              params.depth
            )
          : engine.extrudeCircle(
              params.name,
              params.plane,
              params.offset,
              params.radius,
              params.depth,
              48
            );
      flashStatus(`Created Extruded Boss: ${params.name}`);
    }

    if (params.bevelRadius > 0) {
      const created = engine.getDocument().features.find((f) => f.id === id);
      if (created && created.kind.type === "extrude") {
        engine.updateFeature(id, {
          kind: {
            ...created.kind,
            bevelRadius: params.bevelRadius,
            bevelStyle: params.bevelStyle,
          },
        });
      }
    }

    setSelectedId(id);
    setSketchModal((prev) => ({ ...prev, open: false }));
    refreshFull();
  };

  const handleRevolveSubmit = (params: RevolveParams) => {
    const engine = engineRef.current;
    if (!engine) return;
    const id = engine.addRevolve(
      params.name,
      params.profile,
      params.axis,
      params.angleDeg,
      params.segments
    );
    setSelectedId(id);
    setRevolveModalOpen(false);
    refreshFull();
    flashStatus(`Created Revolved Boss: ${params.name}`);
  };

  const handleBoolean = (operation: "subtract" | "union" | "intersect") => {
    const engine = engineRef.current;
    if (!engine || !doc) return;
    const solidBodies = doc.features.filter(
      (f) => !(f.kind.type === "extrude" && f.kind.operation === "cut")
    );
    if (solidBodies.length < 2) {
      flashStatus("Need at least 2 solid bodies for a Boolean operation.");
      return;
    }

    const selIdx = solidBodies.findIndex((f) => f.id === selectedId);
    let target: FeatureDef;
    let tool: FeatureDef;
    if (selIdx > 0) {
      target = solidBodies[selIdx - 1];
      tool = solidBodies[selIdx];
    } else if (selIdx === 0) {
      target = solidBodies[0];
      tool = solidBodies[1];
    } else {
      target = solidBodies[solidBodies.length - 2];
      tool = solidBodies[solidBodies.length - 1];
    }

    const label =
      operation === "subtract" ? "Subtract" : operation === "union" ? "Union" : "Intersect";
    const id = engine.addBoolean(
      `Boolean ${label} ${doc.features.length + 1}`,
      operation,
      target.id,
      tool.id
    );
    setSelectedId(id);
    refreshFull();
    flashStatus(`Boolean ${label}: ${target.name} & ${tool.name}`);
  };

  const handleAddLinearPattern = () => {
    const engine = engineRef.current;
    if (!engine || !doc) return;
    const source = doc.features.find((f) => f.id === selectedId) ?? doc.features[0];
    if (!source) {
      flashStatus("Select a body first to create a Linear Pattern.");
      return;
    }
    const id = engine.addLinearPattern(
      `Linear Pattern ${doc.features.length + 1}`,
      source.id,
      3,
      [28, 0, 0]
    );
    setSelectedId(id);
    refreshFull();
    flashStatus(`Created Linear Pattern of ${source.name}`);
  };

  const handleAddCircularPattern = () => {
    const engine = engineRef.current;
    if (!engine || !doc) return;
    const source = doc.features.find((f) => f.id === selectedId) ?? doc.features[0];
    if (!source) {
      flashStatus("Select a body first to create a Circular Pattern.");
      return;
    }
    const id = engine.addCircularPattern(
      `Circular Pattern ${doc.features.length + 1}`,
      source.id,
      6,
      "Y",
      360
    );
    setSelectedId(id);
    refreshFull();
    flashStatus(`Created Circular Pattern of ${source.name}`);
  };

  const handleAddMirror = () => {
    const engine = engineRef.current;
    if (!engine || !doc) return;
    const source = doc.features.find((f) => f.id === selectedId) ?? doc.features[0];
    if (!source) {
      flashStatus("Select a body first to create a Mirror.");
      return;
    }
    const id = engine.addMirror(`Mirror ${doc.features.length + 1}`, source.id, "YZ", 0);
    setSelectedId(id);
    refreshFull();
    flashStatus(`Mirrored ${source.name} across YZ plane`);
  };

  // Undo / Redo
  const handleUndo = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.undo()) {
      const nextDoc = engine.getDocument();
      setDoc(nextDoc);
      setBodies(engine.tessellateScene());
      setHistory(engine.getHistoryState());
      setSelectedId((prev) =>
        prev !== null && nextDoc.features.some((f) => f.id === prev)
          ? prev
          : (nextDoc.features[0]?.id ?? null)
      );
      scheduleAutosave();
    }
  }, [scheduleAutosave]);

  const handleRedo = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.redo()) {
      const nextDoc = engine.getDocument();
      setDoc(nextDoc);
      setBodies(engine.tessellateScene());
      setHistory(engine.getHistoryState());
      setSelectedId((prev) =>
        prev !== null && nextDoc.features.some((f) => f.id === prev)
          ? prev
          : (nextDoc.features[0]?.id ?? null)
      );
      scheduleAutosave();
    }
  }, [scheduleAutosave]);

  // Feature operations
  const handleDuplicate = useCallback(
    (id: number) => {
      const engine = engineRef.current;
      if (!engine) return;
      const newId = engine.duplicateFeature(id);
      if (newId !== null) {
        setSelectedId(newId);
        refreshFull();
      }
    },
    [refreshFull]
  );

  const handleDelete = useCallback(
    (id: number) => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.deleteFeature(id);
      const nextDoc = engine.getDocument();
      setDoc(nextDoc);
      setBodies(engine.tessellateScene());
      setHistory(engine.getHistoryState());
      setSelectedId((prev) => (prev === id ? (nextDoc.features[0]?.id ?? null) : prev));
      scheduleAutosave();
    },
    [scheduleAutosave]
  );

  const handleToggleVisibility = useCallback(
    (id: number) => {
      const engine = engineRef.current;
      if (!engine) return;
      engine.toggleFeatureVisibility(id);
      refreshFull();
    },
    [refreshFull]
  );

  const handleDropToGround = (feat: FeatureDef) => {
    const engine = engineRef.current;
    if (!engine) return;
    const meshData = tessellateFeature(feat);
    const matrix = buildTransformMatrix(feat.transform);
    const v = new THREE.Vector3();
    let minY = Infinity;
    for (let i = 0; i < meshData.positions.length; i += 3) {
      v.set(meshData.positions[i], meshData.positions[i + 1], meshData.positions[i + 2]).applyMatrix4(matrix);
      if (v.y < minY) minY = v.y;
    }
    if (!Number.isFinite(minY)) return;
    engine.pushUndoSnapshot();
    const nextPos: [number, number, number] = [
      feat.transform.position[0],
      Math.round((feat.transform.position[1] - minY) * 100) / 100,
      feat.transform.position[2],
    ];
    engine.setFeatureTransform(feat.id, { ...feat.transform, position: nextPos });
    refreshDocOnly();
  };

  const handleResetTransform = (feat: FeatureDef) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.pushUndoSnapshot();
    engine.setFeatureTransform(feat.id, createDefaultTransform([0, 0, 0]));
    refreshDocOnly();
  };

  const handleResetStarter = () => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.importJson(JSON.stringify(createStarterDocument()));
    const nextDoc = engine.getDocument();
    setSelectedId(nextDoc.features[0]?.id ?? null);
    refreshFull();
    flashStatus("Reset to starter part");
  };

  // File import/export
  const downloadFile = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveJson = () => {
    const engine = engineRef.current;
    if (!engine) return;
    downloadFile(engine.exportJson(), "cadify-document.json", "application/json");
    flashStatus("Saved JSON document");
  };

  const handleExportStl = () => {
    const engine = engineRef.current;
    if (!engine) return;
    downloadFile(engine.exportStl(), "cadify-part.stl", "model/stl");
    flashStatus("Exported STL mesh");
  };

  const handleExportObj = () => {
    const engine = engineRef.current;
    if (!engine) return;
    downloadFile(engine.exportObj(), "cadify-part.obj", "text/plain");
    flashStatus("Exported OBJ mesh");
  };

  const handleDownloadRenderPng = () => {
    if (!captureRef.current) return;
    const scale = renderSettings.renderScale ?? (renderMode ? 2 : 1);
    const transparentBg = renderMode ? (renderSettings.transparentBg ?? false) : false;
    const dataUrl = captureRef.current({ scale, transparentBg });
    if (!dataUrl) return;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `cadify-render-${scale === 4 ? "4k" : `${scale}x`}.png`;
    a.click();
    flashStatus(`Captured ${scale === 4 ? "4K" : `${scale}×`} PNG render`);
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const engine = engineRef.current;
    if (!file || !engine) return;

    const lower = file.name.toLowerCase();
    const baseName = file.name.replace(/\.[^.]+$/, "") || "Imported Mesh";
    try {
      if (lower.endsWith(".json")) {
        const text = await file.text();
        engine.importJson(text);
        const nextDoc = engine.getDocument();
        setSelectedId(nextDoc.features[0]?.id ?? null);
        refreshFull();
        flashStatus(`Loaded ${file.name}`);
      } else if (lower.endsWith(".stl")) {
        const buf = await file.arrayBuffer();
        const id = engine.importStl(baseName, buf);
        setSelectedId(id);
        refreshFull();
        flashStatus(`Imported STL: ${baseName}`);
      } else if (lower.endsWith(".obj")) {
        const text = await file.text();
        const id = engine.importObj(baseName, text);
        setSelectedId(id);
        refreshFull();
        flashStatus(`Imported OBJ: ${baseName}`);
      } else {
        flashStatus("Unsupported file type. Use .json, .stl, or .obj");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to import file";
      flashStatus(`Import error: ${msg}`);
    }
  };

  // Parametric updates
  const updateFeatureKind = (feat: FeatureDef, nextKind: FeatureKindDef) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.pushUndoSnapshot();
    engine.updateFeature(feat.id, { kind: nextKind });
    refreshFull();
  };

  const updateTransformAxis = (
    feat: FeatureDef,
    key: "position" | "rotation" | "scale",
    axis: 0 | 1 | 2,
    rawVal: string
  ) => {
    const engine = engineRef.current;
    if (!engine) return;
    const num = parseFloat(rawVal);
    if (!Number.isFinite(num)) return;
    const next: TransformDef = {
      position: [...feat.transform.position] as [number, number, number],
      rotation: [...feat.transform.rotation] as [number, number, number],
      scale: [...feat.transform.scale] as [number, number, number],
    };
    next[key][axis] = key === "scale" ? Math.max(0.01, num) : num;
    engine.setFeatureTransform(feat.id, next);
    refreshDocOnly();
  };

  const handleUpdateMaterial = (mat: MaterialDef, patch: Partial<MaterialDef>) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.upsertMaterial({ ...mat, ...patch });
    refreshDocOnly();
  };

  const handleCreateCustomMaterial = (feat: FeatureDef) => {
    const engine = engineRef.current;
    if (!engine || !doc) return;
    const id = `custom-${Date.now()}`;
    const newMat: MaterialDef = {
      id,
      name: `Custom ${doc.materials.length + 1}`,
      baseColor: "#10b981",
      metallic: 0.45,
      roughness: 0.35,
      clearcoat: 0,
      opacity: 1,
    };
    engine.upsertMaterial(newMat);
    engine.setFeatureMaterial(feat.id, id);
    refreshDocOnly();
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      if (mod && key === "z") {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if (mod && key === "y") {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (mod && key === "d") {
        e.preventDefault();
        if (selectedId !== null) handleDuplicate(selectedId);
        return;
      }

      if (mod || e.altKey) return;

      if (key === "q") {
        setGizmoMode("select");
      } else if (key === "p") {
        setGizmoMode("face");
      } else if (key === "w" || key === "g") {
        setGizmoMode("translate");
      } else if (key === "e" || key === "r") {
        setGizmoMode("rotate");
      } else if (key === "s") {
        setGizmoMode("scale");
      } else if (key === "f") {
        cameraPresetRef.current?.("fit");
      } else if (key === "h") {
        if (selectedId !== null) handleToggleVisibility(selectedId);
      } else if (key === "delete" || key === "backspace") {
        if (selectedId !== null) {
          e.preventDefault();
          handleDelete(selectedId);
        }
      } else if (key === "1") {
        cameraPresetRef.current?.("iso");
      } else if (key === "2") {
        cameraPresetRef.current?.("top");
      } else if (key === "3") {
        cameraPresetRef.current?.("front");
      } else if (key === "4") {
        cameraPresetRef.current?.("right");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId, handleUndo, handleRedo, handleDuplicate, handleDelete, handleToggleVisibility]);

  const selectedFeature = doc?.features.find((f) => f.id === selectedId) ?? null;
  const activeMaterial =
    selectedFeature && doc
      ? (doc.materials.find((m) => m.id === selectedFeature.materialId) ?? doc.materials[0] ?? null)
      : null;

  const availableCutTargets = useMemo(
    () =>
      (doc?.features ?? [])
        .filter((f) => !(f.kind.type === "extrude" && f.kind.operation === "cut"))
        .map((f) => ({ id: f.id, name: f.name })),
    [doc?.features]
  );

  const cycleTurntable = () => {
    const current = renderSettings.turntableSpeed ?? 0;
    const next: 0 | 0.25 | 0.6 = current === 0 ? 0.25 : current === 0.25 ? 0.6 : 0;
    updateRenderSettings({ turntableSpeed: next });
  };

  return (
    <div className="app-shell">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.stl,.obj"
        style={{ display: "none" }}
        onChange={handleImportFile}
      />

      {/* 2-Tier SolidWorks-style CommandManager Header */}
      <header className="command-header">
        {/* Row 1: Slim Global Bar */}
        <div className="global-bar">
          <div className="brand">
            <Layers size={17} color="#3b82f6" />
            <span>CADify</span>
            <span className={`badge ${engineMode === "wasm" ? "wasm" : ""}`}>
              {engineMode === "wasm" ? "Rust WASM Kernel" : "Preview Kernel"}
            </span>
          </div>

          <div className="toolbar-group">
            <button
              className="btn icon-only compact"
              onClick={handleUndo}
              disabled={!history.canUndo}
              title="Undo (Cmd/Ctrl+Z)"
            >
              <Undo2 size={13} />
            </button>
            <button
              className="btn icon-only compact"
              onClick={handleRedo}
              disabled={!history.canRedo}
              title="Redo (Cmd/Ctrl+Shift+Z)"
            >
              <Redo2 size={13} />
            </button>

            <span className="toolbar-sep" />

            <button
              className="btn compact"
              onClick={() => fileInputRef.current?.click()}
              title="Import JSON, STL, or OBJ"
            >
              <Upload size={12} /> Import
            </button>
            <button className="btn compact" onClick={handleSaveJson} title="Save CADify JSON">
              <FileDown size={12} /> Save JSON
            </button>
            <button className="btn compact" onClick={handleExportStl} title="Export ASCII STL">
              <Download size={12} /> STL
            </button>
            <button className="btn compact" onClick={handleExportObj} title="Export Wavefront OBJ">
              <Download size={12} /> OBJ
            </button>

            <span className="toolbar-sep" />

            <button
              className={`btn compact ${renderMode ? "studio-active" : ""}`}
              onClick={handleToggleRenderMode}
            >
              <Sparkles size={12} /> {renderMode ? "Exit Studio" : "Render Studio"}
            </button>
            <button
              className="btn primary compact"
              onClick={handleDownloadRenderPng}
              title="Capture PNG Render"
            >
              <Camera size={12} /> Render PNG
            </button>
          </div>
        </div>

        {/* Row 2: CommandManager Tabs + Active Ribbon */}
        <div className="command-manager">
          <nav className="cm-tabs" role="tablist" aria-label="CommandManager Tabs">
            <button
              role="tab"
              aria-selected={activeTab === "features"}
              className={`cm-tab ${activeTab === "features" ? "active" : ""}`}
              onClick={() => handleSwitchTab("features")}
            >
              Features
            </button>
            <button
              role="tab"
              aria-selected={activeTab === "sketch"}
              className={`cm-tab ${activeTab === "sketch" ? "active" : ""}`}
              onClick={() => handleSwitchTab("sketch")}
            >
              Sketch
            </button>
            <button
              role="tab"
              aria-selected={activeTab === "view"}
              className={`cm-tab ${activeTab === "view" ? "active" : ""}`}
              onClick={() => handleSwitchTab("view")}
            >
              Transform &amp; View
            </button>
            <button
              role="tab"
              aria-selected={activeTab === "render"}
              className={`cm-tab studio-tab ${activeTab === "render" ? "active" : ""}`}
              onClick={() => handleSwitchTab("render")}
            >
              <Sparkles size={11} /> Render Studio
            </button>
          </nav>

          <div className="cm-ribbon">
            {activeTab === "features" && (
              <>
                <div className="ribbon-group">
                  <button
                    className="btn compact accent-subtle"
                    onClick={() => openSketchModal("boss", "XZ")}
                    title="Extruded Boss (Add Material)"
                  >
                    <PlusSquare size={13} /> Extruded Boss
                  </button>
                  <button
                    className="btn compact cut-subtle"
                    onClick={() => openSketchModal("cut", "XZ")}
                    title="Extruded Cut (Subtract Material)"
                  >
                    <MinusSquare size={13} /> Extruded Cut
                  </button>
                  <button
                    className="btn compact"
                    onClick={() => setRevolveModalOpen(true)}
                    title="Revolved Boss / Base"
                  >
                    <Rotate3d size={13} /> Revolved Boss
                  </button>
                </div>

                <span className="toolbar-sep" />

                <div className="ribbon-group">
                  <button className="btn compact" onClick={handleAddBox} title="Add Box">
                    <Box size={13} /> Box
                  </button>
                  <button className="btn compact" onClick={handleAddCylinder} title="Add Cylinder">
                    <Circle size={13} /> Cylinder
                  </button>
                  <button className="btn compact" onClick={handleAddSphere} title="Add Sphere">
                    <Globe size={13} /> Sphere
                  </button>
                  <button className="btn compact" onClick={handleAddCone} title="Add Cone">
                    <Triangle size={13} /> Cone
                  </button>
                </div>

                <span className="toolbar-sep" />

                <div className="ribbon-group">
                  <button
                    className="btn compact"
                    onClick={() => handleBoolean("subtract")}
                    title="Boolean Subtract (Target − Tool)"
                  >
                    <Combine size={13} /> Subtract
                  </button>
                  <button
                    className="btn compact"
                    onClick={() => handleBoolean("union")}
                    title="Boolean Union (Combine Solids)"
                  >
                    <Combine size={13} /> Union
                  </button>
                  <button
                    className="btn compact"
                    onClick={() => handleBoolean("intersect")}
                    title="Boolean Intersect (Common Volume)"
                  >
                    <Combine size={13} /> Intersect
                  </button>
                </div>

                <span className="toolbar-sep" />

                <div className="ribbon-group">
                  <button
                    className="btn compact"
                    onClick={handleAddLinearPattern}
                    title="Linear Pattern of selected body"
                  >
                    <Grid2x2 size={13} /> Linear Pattern
                  </button>
                  <button
                    className="btn compact"
                    onClick={handleAddCircularPattern}
                    title="Circular Pattern of selected body"
                  >
                    <RefreshCw size={13} /> Circular Pattern
                  </button>
                  <button
                    className="btn compact"
                    onClick={handleAddMirror}
                    title="Mirror selected body"
                  >
                    <FlipHorizontal2 size={13} /> Mirror
                  </button>
                </div>
              </>
            )}

            {activeTab === "sketch" && (
              <>
                <div className="ribbon-group">
                  <span className="ribbon-label">Boss Sketch</span>
                  <button
                    className="btn compact accent-subtle"
                    onClick={() => openSketchModal("boss", "XZ")}
                  >
                    <PenTool size={12} /> Boss XZ (Top)
                  </button>
                  <button
                    className="btn compact accent-subtle"
                    onClick={() => openSketchModal("boss", "XY")}
                  >
                    <PenTool size={12} /> Boss XY (Front)
                  </button>
                  <button
                    className="btn compact accent-subtle"
                    onClick={() => openSketchModal("boss", "YZ")}
                  >
                    <PenTool size={12} /> Boss YZ (Right)
                  </button>
                </div>

                <span className="toolbar-sep" />

                <div className="ribbon-group">
                  <span className="ribbon-label">Cut Sketch</span>
                  <button
                    className="btn compact cut-subtle"
                    onClick={() => openSketchModal("cut", "XZ")}
                  >
                    <MinusSquare size={12} /> Cut XZ (Top)
                  </button>
                  <button
                    className="btn compact cut-subtle"
                    onClick={() => openSketchModal("cut", "XY")}
                  >
                    <MinusSquare size={12} /> Cut XY (Front)
                  </button>
                  <button
                    className="btn compact cut-subtle"
                    onClick={() => openSketchModal("cut", "YZ")}
                  >
                    <MinusSquare size={12} /> Cut YZ (Right)
                  </button>
                </div>
              </>
            )}

            {activeTab === "view" && (
              <>
                <div className="ribbon-group">
                  <button
                    className={`btn compact ${gizmoMode === "select" ? "active" : ""}`}
                    onClick={() => setGizmoMode("select")}
                    title="Select (Q)"
                  >
                    <MousePointer2 size={12} /> Select (Q)
                  </button>
                  <button
                    className={`btn compact ${gizmoMode === "face" ? "active" : ""}`}
                    onClick={() => setGizmoMode("face")}
                    title="Push/Pull Face (P)"
                  >
                    <ArrowUpDown size={12} /> Face Push/Pull (P)
                  </button>
                  <button
                    className={`btn compact ${gizmoMode === "translate" ? "active" : ""}`}
                    onClick={() => setGizmoMode("translate")}
                    title="Move (W)"
                  >
                    <Move size={12} /> Move (W)
                  </button>
                  <button
                    className={`btn compact ${gizmoMode === "rotate" ? "active" : ""}`}
                    onClick={() => setGizmoMode("rotate")}
                    title="Rotate (E)"
                  >
                    <RotateCw size={12} /> Rotate (E)
                  </button>
                  <button
                    className={`btn compact ${gizmoMode === "scale" ? "active" : ""}`}
                    onClick={() => setGizmoMode("scale")}
                    title="Scale (S)"
                  >
                    <Maximize2 size={12} /> Scale (S)
                  </button>
                </div>

                <span className="toolbar-sep" />

                <div className="ribbon-group">
                  <button
                    className={`btn compact ${snapEnabled ? "active" : ""}`}
                    onClick={() => setSnapEnabled((v) => !v)}
                    title="Toggle Grid Snapping (5mm / 15° / 0.1x)"
                  >
                    <Magnet size={12} /> Snap
                  </button>
                  <button
                    className={`btn compact ${sectionView.enabled ? "active" : ""}`}
                    onClick={() =>
                      setSectionView((prev) => ({ ...prev, enabled: !prev.enabled }))
                    }
                    title="Toggle Cross-Section Clipping Plane"
                  >
                    <Scissors size={12} /> Section View
                  </button>
                  <button
                    className={`btn compact ${showEdges ? "active" : ""}`}
                    onClick={() => updateRenderSettings({ showEdges: !showEdges })}
                    title="Toggle Shaded Edge Lines"
                  >
                    <Eye size={12} /> Edges
                  </button>
                </div>
              </>
            )}

            {activeTab === "render" && (
              <>
                <div className="ribbon-group">
                  <span className="ribbon-label">Studio</span>
                  {STUDIO_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      className={`btn compact ${(renderSettings.studioPreset ?? "dark-showroom") === preset.id ? "active" : ""}`}
                      onClick={() =>
                        updateRenderSettings({
                          studioPreset: preset.id as StudioPreset,
                          backgroundColor: preset.backgroundHex,
                        })
                      }
                    >
                      <span
                        className="mini-preset-dot"
                        style={{ background: preset.swatchGradient }}
                      />
                      {preset.name}
                    </button>
                  ))}
                </div>

                <span className="toolbar-sep" />

                <div className="ribbon-group">
                  <span className="ribbon-label">Lens</span>
                  {([24, 35, 50, 85] as const).map((mm) => (
                    <button
                      key={mm}
                      className={`btn compact ${(renderSettings.focalLength ?? 50) === mm ? "active" : ""}`}
                      onClick={() => updateRenderSettings({ focalLength: mm })}
                    >
                      {mm}mm
                    </button>
                  ))}
                </div>

                <span className="toolbar-sep" />

                <div className="ribbon-group">
                  <button
                    className={`btn compact ${(renderSettings.turntableSpeed ?? 0) > 0 ? "active" : ""}`}
                    onClick={cycleTurntable}
                    title="Cycle Turntable Rotation (Off / Slow / Medium)"
                  >
                    <RefreshCw size={12} />
                    {(renderSettings.turntableSpeed ?? 0) === 0
                      ? "Turntable: Off"
                      : renderSettings.turntableSpeed === 0.25
                        ? "Turntable: Slow"
                        : "Turntable: Med"}
                  </button>

                  {([1, 2, 4] as const).map((sc) => (
                    <button
                      key={sc}
                      className={`btn compact ${(renderSettings.renderScale ?? 2) === sc ? "active" : ""}`}
                      onClick={() => updateRenderSettings({ renderScale: sc })}
                    >
                      {sc === 4 ? "4K" : `${sc}×`}
                    </button>
                  ))}

                  <button
                    className={`btn compact ${renderSettings.transparentBg ? "active" : ""}`}
                    onClick={() =>
                      updateRenderSettings({ transparentBg: !renderSettings.transparentBg })
                    }
                    title="Toggle Transparent PNG Background"
                  >
                    Alpha BG
                  </button>

                  <button className="btn primary compact" onClick={handleDownloadRenderPng}>
                    <Camera size={12} /> Render PNG
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      <aside className="sidebar">
        <div className="panel-header">
          <span className="panel-title">Feature Tree</span>
          <span className="panel-count">{doc?.features.length ?? 0}</span>
        </div>

        <div className="feature-list">
          {doc?.features.map((feat) => (
            <div
              key={feat.id}
              className={`feature-item ${selectedId === feat.id ? "active" : ""} ${!feat.visible ? "muted" : ""}`}
              onClick={() => setSelectedId(feat.id)}
            >
              <div className="feature-item-label">
                <FeatureIcon kind={feat.kind.type} />
                <span className="feature-name-text">{feat.name}</span>
              </div>
              <div className="feature-item-actions" onClick={(e) => e.stopPropagation()}>
                <button
                  className="icon-btn"
                  onClick={() => handleDuplicate(feat.id)}
                  title="Duplicate (Cmd/Ctrl+D)"
                >
                  <Copy size={12} />
                </button>
                <button
                  className="icon-btn"
                  onClick={() => handleToggleVisibility(feat.id)}
                  title="Toggle visibility (H)"
                >
                  {feat.visible ? <Eye size={12} /> : <EyeOff size={12} />}
                </button>
                <button
                  className="icon-btn danger"
                  onClick={() => handleDelete(feat.id)}
                  title="Delete (Del)"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          ))}
        </div>

        <div className="sidebar-footer">
          <button className="btn full-width" onClick={handleResetStarter}>
            <RotateCcw size={13} /> Reset Starter
          </button>
        </div>
      </aside>

      <main>
        <ErrorBoundary title="3D Viewport Error">
          <Viewport
            bodies={bodies}
            features={doc?.features ?? []}
            materials={doc?.materials ?? []}
            selectedFeatureId={selectedId}
            selectedFace={selectedFace}
            gizmoMode={gizmoMode}
            snapEnabled={snapEnabled}
            renderMode={renderMode}
            showEdges={showEdges}
            exposure={exposure}
            sectionView={sectionView}
            renderSettings={renderSettings}
            onSelectFeature={setSelectedId}
            onSelectFace={setSelectedFace}
            onRequestFaceMode={handleRequestFaceMode}
            onFacePushPullStart={handleFacePushPullStart}
            onFacePushPull={handleFacePushPull}
            onTransformStart={handleTransformStart}
            onTransformChange={handleTransformChange}
            onCaptureReady={handleCaptureReady}
            onCameraActionsReady={handleCameraActionsReady}
          />
        </ErrorBoundary>

        {/* Floating Section View Bar */}
        {sectionView.enabled && !renderMode && (
          <div className="section-view-bar" role="region" aria-label="Section View Controls">
            <div className="section-view-title">
              <Scissors size={13} color="#38bdf8" />
              <span>Section</span>
            </div>
            <div className="segmented section-axis-seg">
              {(["X", "Y", "Z"] as const).map((ax) => (
                <button
                  key={ax}
                  type="button"
                  className={`seg-btn ${sectionView.axis === ax ? "active" : ""}`}
                  onClick={() => setSectionView((prev) => ({ ...prev, axis: ax }))}
                >
                  {ax}
                </button>
              ))}
            </div>
            <div className="section-slider-wrap">
              <input
                type="range"
                min={-60}
                max={60}
                step={1}
                value={sectionView.offset}
                onChange={(e) =>
                  setSectionView((prev) => ({ ...prev, offset: parseFloat(e.target.value) }))
                }
                aria-label="Section plane offset"
              />
              <span className="section-offset-val">{sectionView.offset} mm</span>
            </div>
            <button
              className={`btn compact ${sectionView.flipped ? "active" : ""}`}
              onClick={() => setSectionView((prev) => ({ ...prev, flipped: !prev.flipped }))}
              title="Flip Section Direction"
            >
              Flip
            </button>
            <button
              className="icon-btn"
              onClick={() => setSectionView((prev) => ({ ...prev, enabled: false }))}
              title="Close Section View"
              aria-label="Close Section View"
            >
              <X size={14} />
            </button>
          </div>
        )}

        {statusMessage && <div className="status-toast">{statusMessage}</div>}
      </main>

      <aside className="sidebar right">
        <div className="panel-title">{renderMode ? "Render Studio" : "Inspector"}</div>

        {renderMode ? (
          <div className="inspector-stack">
            {/* 5 Studio Environment Preset Cards */}
            <div className="field">
              <label>Studio Environment</label>
              <div className="studio-preset-grid">
                {STUDIO_PRESETS.map((preset) => {
                  const isActive =
                    (renderSettings.studioPreset ?? "dark-showroom") === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      className={`studio-card ${isActive ? "active" : ""}`}
                      onClick={() =>
                        updateRenderSettings({
                          studioPreset: preset.id as StudioPreset,
                          backgroundColor: preset.backgroundHex,
                        })
                      }
                    >
                      <span
                        className="studio-card-swatch"
                        style={{ background: preset.swatchGradient }}
                      />
                      <span className="studio-card-name">{preset.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Lighting & Environment Sliders */}
            <div className="inspector-section">
              <div className="section-label">Lighting &amp; Tone</div>

              <label className="slider-row">
                <div className="slider-head">
                  <span>Env Rotation</span>
                  <span>{Math.round(renderSettings.envRotation ?? 0)}°</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={360}
                  step={5}
                  value={renderSettings.envRotation ?? 0}
                  onChange={(e) =>
                    updateRenderSettings({ envRotation: parseFloat(e.target.value) })
                  }
                />
              </label>

              <label className="slider-row">
                <div className="slider-head">
                  <span>Env Intensity</span>
                  <span>{(renderSettings.envIntensity ?? 1.0).toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.4}
                  max={2.0}
                  step={0.05}
                  value={renderSettings.envIntensity ?? 1.0}
                  onChange={(e) =>
                    updateRenderSettings({ envIntensity: parseFloat(e.target.value) })
                  }
                />
              </label>

              <label className="slider-row">
                <div className="slider-head">
                  <span>Exposure</span>
                  <span>{exposure.toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.2}
                  step={0.05}
                  value={exposure}
                  onChange={(e) =>
                    updateRenderSettings({ exposure: parseFloat(e.target.value) })
                  }
                />
              </label>

              <label className="slider-row">
                <div className="slider-head">
                  <span>Shadow Opacity</span>
                  <span>{(renderSettings.shadowOpacity ?? 0.45).toFixed(2)}</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={0.8}
                  step={0.02}
                  value={renderSettings.shadowOpacity ?? 0.45}
                  onChange={(e) =>
                    updateRenderSettings({ shadowOpacity: parseFloat(e.target.value) })
                  }
                />
              </label>
            </div>

            {/* Floor Reflection */}
            <div className="inspector-section">
              <div className="section-label">Stage &amp; Camera</div>

              <div className="field">
                <label>Floor Reflection</label>
                <div className="segmented">
                  {(
                    [
                      ["satin", "Satin"],
                      ["glossy", "Glossy"],
                      ["matte", "Matte"],
                      ["off", "Off"],
                    ] as Array<[FloorStyle, string]>
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      className={`seg-btn ${(renderSettings.floorStyle ?? "satin") === val ? "active" : ""}`}
                      onClick={() => updateRenderSettings({ floorStyle: val })}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label>Camera Lens</label>
                <div className="segmented">
                  {([24, 35, 50, 85] as const).map((mm) => (
                    <button
                      key={mm}
                      type="button"
                      className={`seg-btn ${(renderSettings.focalLength ?? 50) === mm ? "active" : ""}`}
                      onClick={() => updateRenderSettings({ focalLength: mm })}
                    >
                      {mm}mm
                    </button>
                  ))}
                </div>
              </div>

              <div className="field">
                <label>Turntable</label>
                <div className="segmented">
                  {(
                    [
                      [0, "Off"],
                      [0.25, "Slow"],
                      [0.6, "Medium"],
                    ] as Array<[0 | 0.25 | 0.6, string]>
                  ).map(([spd, lbl]) => (
                    <button
                      key={lbl}
                      type="button"
                      className={`seg-btn ${(renderSettings.turntableSpeed ?? 0) === spd ? "active" : ""}`}
                      onClick={() => updateRenderSettings({ turntableSpeed: spd })}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Output Settings */}
            <div className="inspector-section">
              <div className="section-label">Output</div>

              <div className="field">
                <label>Resolution</label>
                <div className="segmented">
                  {(
                    [
                      [1, "1×"],
                      [2, "2×"],
                      [4, "4K"],
                    ] as Array<[1 | 2 | 4, string]>
                  ).map(([sc, lbl]) => (
                    <button
                      key={sc}
                      type="button"
                      className={`seg-btn ${(renderSettings.renderScale ?? 2) === sc ? "active" : ""}`}
                      onClick={() => updateRenderSettings({ renderScale: sc })}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={Boolean(renderSettings.transparentBg)}
                  onChange={(e) =>
                    updateRenderSettings({ transparentBg: e.target.checked })
                  }
                />
                <span>Transparent Background (Alpha PNG)</span>
              </label>

              <button className="btn primary full-width" onClick={handleDownloadRenderPng}>
                <Camera size={14} /> Render Studio PNG
              </button>
            </div>
          </div>
        ) : selectedFeature && doc ? (
          <div className="inspector-stack">
            {gizmoMode === "face" && selectedFace && selectedFace.featureId === selectedFeature.id && (
              <div className="face-nudge-card">
                <div className="face-nudge-header">
                  <span className="panel-title" style={{ color: "#38bdf8" }}>
                    Face Push / Pull
                  </span>
                  <span className="face-badge">{selectedFace.label}</span>
                </div>
                <div className="face-nudge-row">
                  <button className="btn compact" onClick={() => handleNudgeSelectedFace(-5)}>
                    -5
                  </button>
                  <button className="btn compact" onClick={() => handleNudgeSelectedFace(-1)}>
                    -1
                  </button>
                  <button className="btn compact" onClick={() => handleNudgeSelectedFace(1)}>
                    +1
                  </button>
                  <button className="btn compact" onClick={() => handleNudgeSelectedFace(5)}>
                    +5
                  </button>
                </div>
                <div className="face-nudge-exact">
                  <input
                    type="number"
                    className="num-input"
                    value={faceStepInput}
                    step={1}
                    onChange={(e) => setFaceStepInput(parseFloat(e.target.value) || 0)}
                    aria-label="Exact push/pull distance in mm"
                  />
                  <button
                    className="btn primary compact"
                    onClick={() => handleNudgeSelectedFace(faceStepInput)}
                  >
                    Pull mm
                  </button>
                </div>
              </div>
            )}

            {/* Name & Quick Actions */}
            <div className="field">
              <label>Feature Name</label>
              <input
                type="text"
                className="text-input"
                value={selectedFeature.name}
                onChange={(e) => {
                  engineRef.current?.renameFeature(selectedFeature.id, e.target.value);
                  refreshDocOnly();
                }}
              />
            </div>

            <div className="quick-actions-grid">
              <button
                className="btn compact"
                onClick={() => handleDuplicate(selectedFeature.id)}
                title="Duplicate feature"
              >
                <Copy size={12} /> Duplicate
              </button>
              <button
                className="btn compact"
                onClick={() => handleDropToGround(selectedFeature)}
                title="Align bottom of feature to Y = 0"
              >
                <ArrowDownToLine size={12} /> Drop Y=0
              </button>
              <button
                className="btn compact"
                onClick={() => handleResetTransform(selectedFeature)}
                title="Reset position, rotation, and scale"
              >
                <RotateCcw size={12} /> Reset Xform
              </button>
              <button
                className="btn compact danger"
                onClick={() => handleDelete(selectedFeature.id)}
                title="Delete feature"
              >
                <Trash2 size={12} /> Delete
              </button>
            </div>

            {/* Parametric Dimensions */}
            <div className="inspector-section">
              <div className="panel-header">
                <span className="section-label">Parameters ({selectedFeature.kind.type})</span>
                {selectedFeature.kind.type === "extrude" && (
                  <span
                    className={`op-badge ${selectedFeature.kind.operation === "cut" ? "cut" : "boss"}`}
                  >
                    {selectedFeature.kind.operation === "cut" ? "Cut" : "Boss"}
                  </span>
                )}
              </div>

              {selectedFeature.kind.type === "box" && (
                <div className="inspector-subgrid">
                  <div className="xyz-grid">
                    <label className="mini-field">
                      <span>W</span>
                      <input
                        type="number"
                        className="num-input"
                        min={0.5}
                        step={1}
                        value={selectedFeature.kind.width}
                        onChange={(e) => {
                          const v = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                          if (selectedFeature.kind.type === "box") {
                            updateFeatureKind(selectedFeature, { ...selectedFeature.kind, width: v });
                          }
                        }}
                      />
                    </label>
                    <label className="mini-field">
                      <span>H</span>
                      <input
                        type="number"
                        className="num-input"
                        min={0.5}
                        step={1}
                        value={selectedFeature.kind.height}
                        onChange={(e) => {
                          const v = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                          if (selectedFeature.kind.type === "box") {
                            updateFeatureKind(selectedFeature, { ...selectedFeature.kind, height: v });
                          }
                        }}
                      />
                    </label>
                    <label className="mini-field">
                      <span>D</span>
                      <input
                        type="number"
                        className="num-input"
                        min={0.5}
                        step={1}
                        value={selectedFeature.kind.depth}
                        onChange={(e) => {
                          const v = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                          if (selectedFeature.kind.type === "box") {
                            updateFeatureKind(selectedFeature, { ...selectedFeature.kind, depth: v });
                          }
                        }}
                      />
                    </label>
                  </div>

                  {/* Box Edge Fillet / Chamfer */}
                  <div className="bevel-box">
                    <div className="slider-head">
                      <span>Edge Fillet / Chamfer</span>
                      <span>{(selectedFeature.kind.bevelRadius ?? 0).toFixed(1)} mm</span>
                    </div>
                    <div className="bevel-controls">
                      <input
                        type="range"
                        min={0}
                        max={Math.max(
                          1,
                          Math.round(
                            Math.min(
                              selectedFeature.kind.width,
                              selectedFeature.kind.height,
                              selectedFeature.kind.depth
                            ) * 4.5
                          ) / 10
                        )}
                        step={0.5}
                        value={selectedFeature.kind.bevelRadius ?? 0}
                        onChange={(e) => {
                          const v = Math.max(0, parseFloat(e.target.value) || 0);
                          if (selectedFeature.kind.type === "box") {
                            updateFeatureKind(selectedFeature, {
                              ...selectedFeature.kind,
                              bevelRadius: v,
                              bevelStyle: selectedFeature.kind.bevelStyle ?? "fillet",
                            });
                          }
                        }}
                      />
                      <input
                        type="number"
                        className="num-input bevel-num"
                        min={0}
                        step={0.5}
                        value={selectedFeature.kind.bevelRadius ?? 0}
                        onChange={(e) => {
                          const v = Math.max(0, parseFloat(e.target.value) || 0);
                          if (selectedFeature.kind.type === "box") {
                            updateFeatureKind(selectedFeature, {
                              ...selectedFeature.kind,
                              bevelRadius: v,
                              bevelStyle: selectedFeature.kind.bevelStyle ?? "fillet",
                            });
                          }
                        }}
                      />
                    </div>
                    <div className="segmented">
                      {(["fillet", "chamfer"] as const).map((style) => (
                        <button
                          key={style}
                          type="button"
                          className={`seg-btn ${(selectedFeature.kind.type === "box" ? (selectedFeature.kind.bevelStyle ?? "fillet") : "fillet") === style ? "active" : ""}`}
                          onClick={() => {
                            if (selectedFeature.kind.type === "box") {
                              updateFeatureKind(selectedFeature, {
                                ...selectedFeature.kind,
                                bevelStyle: style,
                              });
                            }
                          }}
                        >
                          {style === "fillet" ? "Fillet" : "Chamfer"}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {selectedFeature.kind.type === "cylinder" && (
                <div className="xyz-grid">
                  <label className="mini-field">
                    <span>R</span>
                    <input
                      type="number"
                      className="num-input"
                      min={0.5}
                      step={1}
                      value={selectedFeature.kind.radius}
                      onChange={(e) => {
                        const v = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                        if (selectedFeature.kind.type === "cylinder") {
                          updateFeatureKind(selectedFeature, { ...selectedFeature.kind, radius: v });
                        }
                      }}
                    />
                  </label>
                  <label className="mini-field">
                    <span>H</span>
                    <input
                      type="number"
                      className="num-input"
                      min={0.5}
                      step={1}
                      value={selectedFeature.kind.height}
                      onChange={(e) => {
                        const v = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                        if (selectedFeature.kind.type === "cylinder") {
                          updateFeatureKind(selectedFeature, { ...selectedFeature.kind, height: v });
                        }
                      }}
                    />
                  </label>
                  <label className="mini-field">
                    <span>Seg</span>
                    <input
                      type="number"
                      className="num-input"
                      min={6}
                      max={128}
                      step={4}
                      value={selectedFeature.kind.segments}
                      onChange={(e) => {
                        const v = Math.max(6, Math.min(128, parseInt(e.target.value, 10) || 24));
                        if (selectedFeature.kind.type === "cylinder") {
                          updateFeatureKind(selectedFeature, { ...selectedFeature.kind, segments: v });
                        }
                      }}
                    />
                  </label>
                </div>
              )}

              {selectedFeature.kind.type === "sphere" && (
                <div className="modal-row-2">
                  <label className="mini-field">
                    <span>Radius</span>
                    <input
                      type="number"
                      className="num-input"
                      min={0.5}
                      step={1}
                      value={selectedFeature.kind.radius}
                      onChange={(e) => {
                        const v = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                        if (selectedFeature.kind.type === "sphere") {
                          updateFeatureKind(selectedFeature, { ...selectedFeature.kind, radius: v });
                        }
                      }}
                    />
                  </label>
                  <label className="mini-field">
                    <span>Segments</span>
                    <input
                      type="number"
                      className="num-input"
                      min={8}
                      max={96}
                      step={4}
                      value={selectedFeature.kind.segments}
                      onChange={(e) => {
                        const v = Math.max(8, Math.min(96, parseInt(e.target.value, 10) || 24));
                        if (selectedFeature.kind.type === "sphere") {
                          updateFeatureKind(selectedFeature, { ...selectedFeature.kind, segments: v });
                        }
                      }}
                    />
                  </label>
                </div>
              )}

              {selectedFeature.kind.type === "cone" && (
                <div className="modal-row-2">
                  <label className="mini-field">
                    <span>Bottom R</span>
                    <input
                      type="number"
                      className="num-input"
                      min={0.5}
                      step={1}
                      value={selectedFeature.kind.bottomRadius}
                      onChange={(e) => {
                        const v = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                        if (selectedFeature.kind.type === "cone") {
                          updateFeatureKind(selectedFeature, { ...selectedFeature.kind, bottomRadius: v });
                        }
                      }}
                    />
                  </label>
                  <label className="mini-field">
                    <span>Top R</span>
                    <input
                      type="number"
                      className="num-input"
                      min={0}
                      step={1}
                      value={selectedFeature.kind.topRadius}
                      onChange={(e) => {
                        const v = Math.max(0, parseFloat(e.target.value) || 0);
                        if (selectedFeature.kind.type === "cone") {
                          updateFeatureKind(selectedFeature, { ...selectedFeature.kind, topRadius: v });
                        }
                      }}
                    />
                  </label>
                  <label className="mini-field">
                    <span>Height</span>
                    <input
                      type="number"
                      className="num-input"
                      min={0.5}
                      step={1}
                      value={selectedFeature.kind.height}
                      onChange={(e) => {
                        const v = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                        if (selectedFeature.kind.type === "cone") {
                          updateFeatureKind(selectedFeature, { ...selectedFeature.kind, height: v });
                        }
                      }}
                    />
                  </label>
                  <label className="mini-field">
                    <span>Segments</span>
                    <input
                      type="number"
                      className="num-input"
                      min={6}
                      max={128}
                      step={4}
                      value={selectedFeature.kind.segments}
                      onChange={(e) => {
                        const v = Math.max(6, Math.min(128, parseInt(e.target.value, 10) || 32));
                        if (selectedFeature.kind.type === "cone") {
                          updateFeatureKind(selectedFeature, { ...selectedFeature.kind, segments: v });
                        }
                      }}
                    />
                  </label>
                </div>
              )}

              {selectedFeature.kind.type === "extrude" && (
                <div className="inspector-subgrid">
                  <div className="modal-row-2">
                    <label className="mini-field">
                      <span>Depth</span>
                      <input
                        type="number"
                        className="num-input"
                        min={0.5}
                        step={1}
                        value={selectedFeature.kind.depth}
                        onChange={(e) => {
                          const v = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                          if (selectedFeature.kind.type === "extrude") {
                            updateFeatureKind(selectedFeature, { ...selectedFeature.kind, depth: v });
                          }
                        }}
                      />
                    </label>
                    <label className="mini-field">
                      <span>Plane</span>
                      <select
                        className="num-input"
                        value={selectedFeature.kind.sketch.plane}
                        onChange={(e) => {
                          const plane = e.target.value as WorkplaneDef;
                          if (selectedFeature.kind.type === "extrude") {
                            updateFeatureKind(selectedFeature, {
                              ...selectedFeature.kind,
                              sketch: { ...selectedFeature.kind.sketch, plane },
                            });
                          }
                        }}
                      >
                        <option value="XZ">XZ</option>
                        <option value="XY">XY</option>
                        <option value="YZ">YZ</option>
                      </select>
                    </label>
                  </div>

                  {selectedFeature.kind.sketch.profile.type === "rectangle" ? (
                    <div className="modal-row-2">
                      <label className="mini-field">
                        <span>Width</span>
                        <input
                          type="number"
                          className="num-input"
                          min={0.5}
                          step={1}
                          value={selectedFeature.kind.sketch.profile.width}
                          onChange={(e) => {
                            const v = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                            if (
                              selectedFeature.kind.type === "extrude" &&
                              selectedFeature.kind.sketch.profile.type === "rectangle"
                            ) {
                              updateFeatureKind(selectedFeature, {
                                ...selectedFeature.kind,
                                sketch: {
                                  ...selectedFeature.kind.sketch,
                                  profile: { ...selectedFeature.kind.sketch.profile, width: v },
                                },
                              });
                            }
                          }}
                        />
                      </label>
                      <label className="mini-field">
                        <span>Height</span>
                        <input
                          type="number"
                          className="num-input"
                          min={0.5}
                          step={1}
                          value={selectedFeature.kind.sketch.profile.height}
                          onChange={(e) => {
                            const v = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                            if (
                              selectedFeature.kind.type === "extrude" &&
                              selectedFeature.kind.sketch.profile.type === "rectangle"
                            ) {
                              updateFeatureKind(selectedFeature, {
                                ...selectedFeature.kind,
                                sketch: {
                                  ...selectedFeature.kind.sketch,
                                  profile: { ...selectedFeature.kind.sketch.profile, height: v },
                                },
                              });
                            }
                          }}
                        />
                      </label>
                    </div>
                  ) : (
                    <label className="mini-field">
                      <span>Radius</span>
                      <input
                        type="number"
                        className="num-input"
                        min={0.5}
                        step={1}
                        value={selectedFeature.kind.sketch.profile.radius}
                        onChange={(e) => {
                          const v = Math.max(0.5, parseFloat(e.target.value) || 0.5);
                          if (
                            selectedFeature.kind.type === "extrude" &&
                            selectedFeature.kind.sketch.profile.type === "circle"
                          ) {
                            updateFeatureKind(selectedFeature, {
                              ...selectedFeature.kind,
                              sketch: {
                                ...selectedFeature.kind.sketch,
                                profile: { ...selectedFeature.kind.sketch.profile, radius: v },
                              },
                            });
                          }
                        }}
                      />
                    </label>
                  )}

                  {/* Extrude Edge Fillet / Chamfer */}
                  <div className="bevel-box">
                    <div className="slider-head">
                      <span>Edge Fillet / Chamfer</span>
                      <span>{(selectedFeature.kind.bevelRadius ?? 0).toFixed(1)} mm</span>
                    </div>
                    <div className="bevel-controls">
                      <input
                        type="range"
                        min={0}
                        max={Math.max(1, Math.round(selectedFeature.kind.depth * 4) / 10)}
                        step={0.5}
                        value={selectedFeature.kind.bevelRadius ?? 0}
                        onChange={(e) => {
                          const v = Math.max(0, parseFloat(e.target.value) || 0);
                          if (selectedFeature.kind.type === "extrude") {
                            updateFeatureKind(selectedFeature, {
                              ...selectedFeature.kind,
                              bevelRadius: v,
                              bevelStyle: selectedFeature.kind.bevelStyle ?? "fillet",
                            });
                          }
                        }}
                      />
                      <input
                        type="number"
                        className="num-input bevel-num"
                        min={0}
                        step={0.5}
                        value={selectedFeature.kind.bevelRadius ?? 0}
                        onChange={(e) => {
                          const v = Math.max(0, parseFloat(e.target.value) || 0);
                          if (selectedFeature.kind.type === "extrude") {
                            updateFeatureKind(selectedFeature, {
                              ...selectedFeature.kind,
                              bevelRadius: v,
                              bevelStyle: selectedFeature.kind.bevelStyle ?? "fillet",
                            });
                          }
                        }}
                      />
                    </div>
                    <div className="segmented">
                      {(["fillet", "chamfer"] as const).map((style) => (
                        <button
                          key={style}
                          type="button"
                          className={`seg-btn ${(selectedFeature.kind.type === "extrude" ? (selectedFeature.kind.bevelStyle ?? "fillet") : "fillet") === style ? "active" : ""}`}
                          onClick={() => {
                            if (selectedFeature.kind.type === "extrude") {
                              updateFeatureKind(selectedFeature, {
                                ...selectedFeature.kind,
                                bevelStyle: style,
                              });
                            }
                          }}
                        >
                          {style === "fillet" ? "Fillet" : "Chamfer"}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {selectedFeature.kind.type === "revolve" && (
                <div className="inspector-subgrid">
                  <div className="field">
                    <label>Revolution Axis</label>
                    <div className="segmented">
                      {(["X", "Y", "Z"] as const).map((ax) => (
                        <button
                          key={ax}
                          type="button"
                          className={`seg-btn ${selectedFeature.kind.type === "revolve" && selectedFeature.kind.axis === ax ? "active" : ""}`}
                          onClick={() => {
                            if (selectedFeature.kind.type === "revolve") {
                              updateFeatureKind(selectedFeature, { ...selectedFeature.kind, axis: ax });
                            }
                          }}
                        >
                          {ax}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="slider-row">
                    <div className="slider-head">
                      <span>Revolve Angle</span>
                      <span>{selectedFeature.kind.angleDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={15}
                      max={360}
                      step={5}
                      value={selectedFeature.kind.angleDeg}
                      onChange={(e) => {
                        const v = Math.max(15, Math.min(360, parseInt(e.target.value, 10) || 360));
                        if (selectedFeature.kind.type === "revolve") {
                          updateFeatureKind(selectedFeature, { ...selectedFeature.kind, angleDeg: v });
                        }
                      }}
                    />
                  </label>
                  <label className="mini-field">
                    <span>Segments</span>
                    <input
                      type="number"
                      className="num-input"
                      min={8}
                      max={128}
                      step={4}
                      value={selectedFeature.kind.segments}
                      onChange={(e) => {
                        const v = Math.max(8, Math.min(128, parseInt(e.target.value, 10) || 36));
                        if (selectedFeature.kind.type === "revolve") {
                          updateFeatureKind(selectedFeature, { ...selectedFeature.kind, segments: v });
                        }
                      }}
                    />
                  </label>
                </div>
              )}

              {selectedFeature.kind.type === "boolean" && (
                <div className="field">
                  <label>Operation</label>
                  <div className="segmented">
                    {(["subtract", "union", "intersect"] as const).map((op) => (
                      <button
                        key={op}
                        type="button"
                        className={`seg-btn ${selectedFeature.kind.type === "boolean" && selectedFeature.kind.operation === op ? "active" : ""}`}
                        onClick={() => {
                          if (selectedFeature.kind.type === "boolean") {
                            updateFeatureKind(selectedFeature, {
                              ...selectedFeature.kind,
                              operation: op,
                            });
                          }
                        }}
                      >
                        {op[0].toUpperCase() + op.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {selectedFeature.kind.type === "linearPattern" && (
                <div className="inspector-subgrid">
                  <label className="slider-row">
                    <div className="slider-head">
                      <span>Instance Count</span>
                      <span>{selectedFeature.kind.count}</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={20}
                      step={1}
                      value={selectedFeature.kind.count}
                      onChange={(e) => {
                        const v = Math.max(2, Math.min(20, parseInt(e.target.value, 10) || 2));
                        if (selectedFeature.kind.type === "linearPattern") {
                          updateFeatureKind(selectedFeature, { ...selectedFeature.kind, count: v });
                        }
                      }}
                    />
                  </label>
                  <div className="transform-group">
                    <span className="sub-label">Spacing (mm)</span>
                    <div className="xyz-grid">
                      {(["X", "Y", "Z"] as const).map((axis, idx) => (
                        <label key={axis} className="mini-field">
                          <span className={`axis-tag axis-${axis.toLowerCase()}`}>{axis}</span>
                          <input
                            type="number"
                            className="num-input"
                            step={2}
                            value={selectedFeature.kind.type === "linearPattern" ? selectedFeature.kind.spacing[idx] : 0}
                            onChange={(e) => {
                              const val = parseFloat(e.target.value);
                              if (!Number.isFinite(val)) return;
                              if (selectedFeature.kind.type === "linearPattern") {
                                const nextSpacing: [number, number, number] = [
                                  ...selectedFeature.kind.spacing,
                                ] as [number, number, number];
                                nextSpacing[idx] = val;
                                updateFeatureKind(selectedFeature, {
                                  ...selectedFeature.kind,
                                  spacing: nextSpacing,
                                });
                              }
                            }}
                          />
                        </label>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {selectedFeature.kind.type === "circularPattern" && (
                <div className="inspector-subgrid">
                  <label className="slider-row">
                    <div className="slider-head">
                      <span>Instance Count</span>
                      <span>{selectedFeature.kind.count}</span>
                    </div>
                    <input
                      type="range"
                      min={2}
                      max={36}
                      step={1}
                      value={selectedFeature.kind.count}
                      onChange={(e) => {
                        const v = Math.max(2, Math.min(36, parseInt(e.target.value, 10) || 2));
                        if (selectedFeature.kind.type === "circularPattern") {
                          updateFeatureKind(selectedFeature, { ...selectedFeature.kind, count: v });
                        }
                      }}
                    />
                  </label>
                  <div className="field">
                    <label>Pattern Axis</label>
                    <div className="segmented">
                      {(["X", "Y", "Z"] as const).map((ax) => (
                        <button
                          key={ax}
                          type="button"
                          className={`seg-btn ${selectedFeature.kind.type === "circularPattern" && selectedFeature.kind.axis === ax ? "active" : ""}`}
                          onClick={() => {
                            if (selectedFeature.kind.type === "circularPattern") {
                              updateFeatureKind(selectedFeature, {
                                ...selectedFeature.kind,
                                axis: ax,
                              });
                            }
                          }}
                        >
                          {ax}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="slider-row">
                    <div className="slider-head">
                      <span>Total Angle</span>
                      <span>{selectedFeature.kind.angleDeg}°</span>
                    </div>
                    <input
                      type="range"
                      min={30}
                      max={360}
                      step={15}
                      value={selectedFeature.kind.angleDeg}
                      onChange={(e) => {
                        const v = Math.max(30, Math.min(360, parseInt(e.target.value, 10) || 360));
                        if (selectedFeature.kind.type === "circularPattern") {
                          updateFeatureKind(selectedFeature, {
                            ...selectedFeature.kind,
                            angleDeg: v,
                          });
                        }
                      }}
                    />
                  </label>
                </div>
              )}

              {selectedFeature.kind.type === "mirror" && (
                <div className="inspector-subgrid">
                  <div className="field">
                    <label>Mirror Plane</label>
                    <div className="segmented">
                      {(["XY", "XZ", "YZ"] as WorkplaneDef[]).map((pl) => (
                        <button
                          key={pl}
                          type="button"
                          className={`seg-btn ${selectedFeature.kind.type === "mirror" && selectedFeature.kind.plane === pl ? "active" : ""}`}
                          onClick={() => {
                            if (selectedFeature.kind.type === "mirror") {
                              updateFeatureKind(selectedFeature, {
                                ...selectedFeature.kind,
                                plane: pl,
                              });
                            }
                          }}
                        >
                          {pl}
                        </button>
                      ))}
                    </div>
                  </div>
                  <label className="mini-field">
                    <span>Plane Offset (mm)</span>
                    <input
                      type="number"
                      className="num-input"
                      step={2}
                      value={selectedFeature.kind.offset}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        if (!Number.isFinite(v)) return;
                        if (selectedFeature.kind.type === "mirror") {
                          updateFeatureKind(selectedFeature, {
                            ...selectedFeature.kind,
                            offset: v,
                          });
                        }
                      }}
                    />
                  </label>
                </div>
              )}

              {selectedFeature.kind.type === "mesh" && (
                <div className="mesh-stats">
                  <span>Triangles: {Math.floor(selectedFeature.kind.mesh.indices.length / 3).toLocaleString()}</span>
                  <span>Vertices: {Math.floor(selectedFeature.kind.mesh.positions.length / 3).toLocaleString()}</span>
                </div>
              )}
            </div>

            {/* Transform */}
            <div className="inspector-section">
              <div className="section-label">Transform</div>

              <div className="transform-group">
                <span className="sub-label">Position (mm)</span>
                <div className="xyz-grid">
                  {(["X", "Y", "Z"] as const).map((axis, idx) => (
                    <label key={axis} className="mini-field">
                      <span className={`axis-tag axis-${axis.toLowerCase()}`}>{axis}</span>
                      <input
                        type="number"
                        className="num-input"
                        step={1}
                        value={selectedFeature.transform.position[idx]}
                        onFocus={() => engineRef.current?.pushUndoSnapshot()}
                        onChange={(e) =>
                          updateTransformAxis(selectedFeature, "position", idx as 0 | 1 | 2, e.target.value)
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="transform-group">
                <span className="sub-label">Rotation (°)</span>
                <div className="xyz-grid">
                  {(["X", "Y", "Z"] as const).map((axis, idx) => (
                    <label key={axis} className="mini-field">
                      <span className={`axis-tag axis-${axis.toLowerCase()}`}>{axis}</span>
                      <input
                        type="number"
                        className="num-input"
                        step={5}
                        value={selectedFeature.transform.rotation[idx]}
                        onFocus={() => engineRef.current?.pushUndoSnapshot()}
                        onChange={(e) =>
                          updateTransformAxis(selectedFeature, "rotation", idx as 0 | 1 | 2, e.target.value)
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="transform-group">
                <span className="sub-label">Scale</span>
                <div className="xyz-grid">
                  {(["X", "Y", "Z"] as const).map((axis, idx) => (
                    <label key={axis} className="mini-field">
                      <span className={`axis-tag axis-${axis.toLowerCase()}`}>{axis}</span>
                      <input
                        type="number"
                        className="num-input"
                        min={0.01}
                        step={0.1}
                        value={selectedFeature.transform.scale[idx]}
                        onFocus={() => engineRef.current?.pushUndoSnapshot()}
                        onChange={(e) =>
                          updateTransformAxis(selectedFeature, "scale", idx as 0 | 1 | 2, e.target.value)
                        }
                      />
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* Materials (13 CC0 PBR & Anodized Swatches) */}
            <div className="inspector-section">
              <div className="panel-header">
                <span className="section-label">Materials ({doc.materials.length})</span>
                <button
                  className="link-btn"
                  onClick={() => handleCreateCustomMaterial(selectedFeature)}
                  title="Add new custom PBR material"
                >
                  <Plus size={12} /> New Material
                </button>
              </div>

              <div className="swatch-grid swatch-scroll">
                {doc.materials.map((mat) => (
                  <button
                    key={mat.id}
                    className={`swatch ${selectedFeature.materialId === mat.id ? "active" : ""}`}
                    onClick={() => {
                      engineRef.current?.setFeatureMaterial(selectedFeature.id, mat.id);
                      refreshDocOnly();
                    }}
                    title={mat.textureId ? `${mat.name} (CC0 PBR Texture)` : mat.name}
                  >
                    {mat.textureId && <span className="pbr-tag">PBR</span>}
                    <span
                      className="swatch-dot"
                      style={{
                        background: mat.baseColor,
                        opacity: Math.max(0.35, mat.opacity),
                      }}
                    />
                    <span className="swatch-name">{mat.name}</span>
                  </button>
                ))}
              </div>

              {activeMaterial && (
                <div className="material-editor">
                  <div className="color-row">
                    <span>Color</span>
                    <label className="color-picker-wrap">
                      <input
                        type="color"
                        value={activeMaterial.baseColor}
                        onChange={(e) =>
                          handleUpdateMaterial(activeMaterial, { baseColor: e.target.value })
                        }
                      />
                      <span>{activeMaterial.baseColor.toUpperCase()}</span>
                    </label>
                  </div>

                  <label className="slider-row">
                    <div className="slider-head">
                      <span>Metallic</span>
                      <span>{activeMaterial.metallic.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.02}
                      value={activeMaterial.metallic}
                      onChange={(e) =>
                        handleUpdateMaterial(activeMaterial, { metallic: parseFloat(e.target.value) })
                      }
                    />
                  </label>

                  <label className="slider-row">
                    <div className="slider-head">
                      <span>Roughness</span>
                      <span>{activeMaterial.roughness.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.04}
                      max={1}
                      step={0.02}
                      value={activeMaterial.roughness}
                      onChange={(e) =>
                        handleUpdateMaterial(activeMaterial, { roughness: parseFloat(e.target.value) })
                      }
                    />
                  </label>

                  <label className="slider-row">
                    <div className="slider-head">
                      <span>Clearcoat</span>
                      <span>{(activeMaterial.clearcoat ?? 0).toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={activeMaterial.clearcoat ?? 0}
                      onChange={(e) =>
                        handleUpdateMaterial(activeMaterial, { clearcoat: parseFloat(e.target.value) })
                      }
                    />
                  </label>

                  <label className="slider-row">
                    <div className="slider-head">
                      <span>Opacity</span>
                      <span>{activeMaterial.opacity.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.15}
                      max={1}
                      step={0.05}
                      value={activeMaterial.opacity}
                      onChange={(e) =>
                        handleUpdateMaterial(activeMaterial, { opacity: parseFloat(e.target.value) })
                      }
                    />
                  </label>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="empty-hint">
            Click a 3D body in the viewport or pick a feature from the tree to inspect and edit it.
          </div>
        )}
      </aside>

      {sketchModal.open && (
        <SketchModal
          defaultName={
            sketchModal.operation === "cut"
              ? `Cut-Extrude ${(doc?.features.length ?? 0) + 1}`
              : `Boss-Extrude ${(doc?.features.length ?? 0) + 1}`
          }
          initialOperation={sketchModal.operation}
          initialPlane={sketchModal.plane}
          availableTargets={availableCutTargets}
          defaultTargetId={selectedId}
          onClose={() => setSketchModal((prev) => ({ ...prev, open: false }))}
          onSubmit={handleSketchSubmit}
        />
      )}

      {revolveModalOpen && (
        <RevolveModal
          defaultName={`Revolve ${(doc?.features.length ?? 0) + 1}`}
          onClose={() => setRevolveModalOpen(false)}
          onSubmit={handleRevolveSubmit}
        />
      )}
    </div>
  );
}
