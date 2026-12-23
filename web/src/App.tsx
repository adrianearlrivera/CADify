import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import {
  ArrowDownToLine,
  ArrowUpDown,
  Box,
  Camera,
  Circle,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileDown,
  Globe,
  Layers,
  Magnet,
  Maximize2,
  MousePointer2,
  Move,
  PenTool,
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Shapes,
  Sparkles,
  Trash2,
  Triangle,
  Undo2,
  Upload,
} from "lucide-react";
import {
  buildTransformMatrix,
  createCadEngine,
  createStarterDocument,
  tessellateFeature,
  type EngineBridge,
} from "./engine";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { SketchModal, type SketchExtrudeParams } from "./components/SketchModal";
import { Viewport } from "./components/Viewport";
import {
  createDefaultTransform,
  type BodyMeshData,
  type CadDocument,
  type CameraPreset,
  type FeatureDef,
  type FeatureKindDef,
  type FeaturePatchDef,
  type GizmoMode,
  type HistoryState,
  type MaterialDef,
  type SelectedFace,
  type TransformDef,
  type WorkplaneDef,
} from "./types/cad";
import { applyFacePushPull } from "./faceEditing";

const AUTOSAVE_KEY = "cadify.autosave.v1";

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
    case "mesh":
      return <Shapes size={13} className="feat-icon" />;
  }
}

export default function App() {
  const engineRef = useRef<EngineBridge | null>(null);
  const captureRef = useRef<(() => string) | null>(null);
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
  const [showEdges, setShowEdges] = useState(true);
  const [exposure, setExposure] = useState(1.1);
  const [sketchModalOpen, setSketchModalOpen] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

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
        setShowEdges(initialDoc.renderSettings.showEdges);
        setExposure(initialDoc.renderSettings.exposure);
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

  const handleCaptureReady = useCallback((fn: () => string) => {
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
    const id =
      params.shape === "rectangle"
        ? engine.extrudeRect(params.name, params.plane, params.offset, params.width, params.height, params.depth)
        : engine.extrudeCircle(params.name, params.plane, params.offset, params.radius, params.depth, 48);
    setSelectedId(id);
    setSketchModalOpen(false);
    refreshFull();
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
    const dataUrl = captureRef.current();
    if (!dataUrl) return;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = "cadify-render.png";
    a.click();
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

  return (
    <div className="app-shell">
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.stl,.obj"
        style={{ display: "none" }}
        onChange={handleImportFile}
      />

      <header className="topbar">
        <div className="brand">
          <Layers size={18} color="#3b82f6" />
          <span>CADify</span>
          <span className={`badge ${engineMode === "wasm" ? "wasm" : ""}`}>
            {engineMode === "wasm" ? "Rust WASM Kernel" : "Preview Kernel"}
          </span>
        </div>

        <div className="toolbar-group">
          <button
            className="btn icon-only"
            onClick={handleUndo}
            disabled={!history.canUndo}
            title="Undo (Cmd/Ctrl+Z)"
          >
            <Undo2 size={14} />
          </button>
          <button
            className="btn icon-only"
            onClick={handleRedo}
            disabled={!history.canRedo}
            title="Redo (Cmd/Ctrl+Shift+Z)"
          >
            <Redo2 size={14} />
          </button>

          <span className="toolbar-sep" />

          <button
            className={`btn ${gizmoMode === "select" ? "active" : ""}`}
            onClick={() => setGizmoMode("select")}
            title="Select (Q)"
          >
            <MousePointer2 size={13} /> Select
          </button>
          <button
            className={`btn ${gizmoMode === "face" ? "active" : ""}`}
            onClick={() => setGizmoMode("face")}
            title="Push/Pull Face (P) — click & drag any face to grow or shrink"
          >
            <ArrowUpDown size={13} /> Face
          </button>
          <button
            className={`btn ${gizmoMode === "translate" ? "active" : ""}`}
            onClick={() => setGizmoMode("translate")}
            title="Move (W / G)"
          >
            <Move size={13} /> Move
          </button>
          <button
            className={`btn ${gizmoMode === "rotate" ? "active" : ""}`}
            onClick={() => setGizmoMode("rotate")}
            title="Rotate (E / R)"
          >
            <RotateCw size={13} /> Rotate
          </button>
          <button
            className={`btn ${gizmoMode === "scale" ? "active" : ""}`}
            onClick={() => setGizmoMode("scale")}
            title="Scale (S)"
          >
            <Maximize2 size={13} /> Scale
          </button>
          <button
            className={`btn ${snapEnabled ? "active" : ""}`}
            onClick={() => setSnapEnabled((v) => !v)}
            title="Toggle Grid Snapping (5mm / 15° / 0.1x)"
          >
            <Magnet size={13} /> Snap
          </button>
        </div>

        <div className="toolbar-group">
          <button className="btn" onClick={handleAddBox} title="Add Box">
            <Box size={13} /> Box
          </button>
          <button className="btn" onClick={handleAddCylinder} title="Add Cylinder">
            <Circle size={13} /> Cylinder
          </button>
          <button className="btn" onClick={handleAddSphere} title="Add Sphere">
            <Globe size={13} /> Sphere
          </button>
          <button className="btn" onClick={handleAddCone} title="Add Cone">
            <Triangle size={13} /> Cone
          </button>
          <button className="btn" onClick={() => setSketchModalOpen(true)} title="2D Sketch Extrude">
            <PenTool size={13} /> Sketch
          </button>
        </div>

        <div className="toolbar-group">
          <button className="btn" onClick={() => fileInputRef.current?.click()} title="Import JSON, STL, or OBJ">
            <Upload size={13} /> Import
          </button>
          <button className="btn" onClick={handleSaveJson} title="Save CADify JSON">
            <FileDown size={13} /> Save JSON
          </button>
          <button className="btn" onClick={handleExportStl} title="Export ASCII STL">
            <Download size={13} /> STL
          </button>
          <button className="btn" onClick={handleExportObj} title="Export Wavefront OBJ">
            <Download size={13} /> OBJ
          </button>
          <button
            className={`btn ${renderMode ? "primary" : ""}`}
            onClick={() => setRenderMode((v) => !v)}
          >
            <Sparkles size={13} /> {renderMode ? "Exit Studio" : "Render Studio"}
          </button>
          <button className="btn primary" onClick={handleDownloadRenderPng} title="Capture PNG Screenshot">
            <Camera size={13} /> Render PNG
          </button>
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
        {statusMessage && <div className="status-toast">{statusMessage}</div>}
      </main>

      <aside className="sidebar right">
        <div className="panel-title">{renderMode ? "Render Studio" : "Inspector"}</div>

        {renderMode ? (
          <div className="inspector-stack">
            <div className="field">
              <label>Studio Exposure ({exposure.toFixed(2)})</label>
              <input
                type="range"
                min="0.5"
                max="2.2"
                step="0.05"
                value={exposure}
                onChange={(e) => {
                  const val = parseFloat(e.target.value);
                  setExposure(val);
                  engineRef.current?.setRenderSettings({ exposure: val });
                }}
              />
            </div>
            <div className="field">
              <label>Wireframe Edges (Design Mode)</label>
              <button
                className="btn"
                onClick={() => {
                  const next = !showEdges;
                  setShowEdges(next);
                  engineRef.current?.setRenderSettings({ showEdges: next });
                }}
              >
                Edges: {showEdges ? "Visible" : "Hidden"}
              </button>
            </div>
            <button className="btn primary full-width" onClick={handleDownloadRenderPng}>
              <Camera size={14} /> Capture Render PNG
            </button>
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
              <div className="section-label">Dimensions ({selectedFeature.kind.type})</div>

              {selectedFeature.kind.type === "box" && (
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

            {/* Materials */}
            <div className="inspector-section">
              <div className="panel-header">
                <span className="section-label">Material</span>
                <button
                  className="link-btn"
                  onClick={() => handleCreateCustomMaterial(selectedFeature)}
                  title="Add new custom PBR material"
                >
                  <Plus size={12} /> New Material
                </button>
              </div>

              <div className="swatch-grid">
                {doc.materials.map((mat) => (
                  <button
                    key={mat.id}
                    className={`swatch ${selectedFeature.materialId === mat.id ? "active" : ""}`}
                    onClick={() => {
                      engineRef.current?.setFeatureMaterial(selectedFeature.id, mat.id);
                      refreshDocOnly();
                    }}
                  >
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

      {sketchModalOpen && (
        <SketchModal
          defaultName={`Extrude ${(doc?.features.length ?? 0) + 1}`}
          onClose={() => setSketchModalOpen(false)}
          onSubmit={handleSketchSubmit}
        />
      )}
    </div>
  );
}
