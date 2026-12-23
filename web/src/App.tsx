import { useCallback, useEffect, useRef, useState } from "react";
import { Box, Camera, Circle, Download, Eye, EyeOff, Layers, Sparkles } from "lucide-react";
import { createCadEngine, type EngineBridge } from "./engine";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Viewport } from "./components/Viewport";
import type { BodyMeshData, CadDocument } from "./types/cad";

export default function App() {
  const engineRef = useRef<EngineBridge | null>(null);
  const captureRef = useRef<(() => string) | null>(null);

  const [engineMode, setEngineMode] = useState<"wasm" | "preview">("preview");
  const [doc, setDoc] = useState<CadDocument | null>(null);
  const [bodies, setBodies] = useState<BodyMeshData[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(1);
  const [renderMode, setRenderMode] = useState(false);
  const [showEdges, setShowEdges] = useState(true);
  const [exposure, setExposure] = useState(1.1);

  const refresh = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    setDoc(engine.getDocument());
    setBodies(engine.tessellateScene());
  }, []);

  useEffect(() => {
    let cancelled = false;
    createCadEngine()
      .then((engine) => {
        if (cancelled) return;
        engineRef.current = engine;
        setEngineMode(engine.mode);
        setDoc(engine.getDocument());
        setBodies(engine.tessellateScene());
      })
      .catch((err) => {
        console.error("[CADify] Failed to initialize CAD engine:", err);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCaptureReady = useCallback((fn: () => string) => {
    captureRef.current = fn;
  }, []);

  const addBox = () => {
    const engine = engineRef.current;
    if (!engine || !doc) return;
    const offset = (doc.features.length - 1) * 18;
    engine.addBox(`Box ${doc.features.length + 1}`, 20, 14, 20, offset, 7, 0);
    refresh();
  };

  const addCylinder = () => {
    const engine = engineRef.current;
    if (!engine || !doc) return;
    const offset = (doc.features.length - 1) * 16;
    engine.addCylinder(`Cylinder ${doc.features.length + 1}`, 8, 24, -offset, 12, 0);
    refresh();
  };

  const downloadStl = () => {
    const engine = engineRef.current;
    if (!engine) return;
    const stl = engine.exportStl();
    const blob = new Blob([stl], { type: "model/stl" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "cadify-part.stl";
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadRenderPng = () => {
    if (!captureRef.current) return;
    const dataUrl = captureRef.current();
    if (!dataUrl) return;
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = "cadify-render.png";
    a.click();
  };

  const selectedFeature = doc?.features.find((f) => f.id === selectedId) ?? null;

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <Layers size={18} color="#3b82f6" />
          <span>CADify</span>
          <span className={`badge ${engineMode === "wasm" ? "wasm" : ""}`}>
            {engineMode === "wasm" ? "Rust WASM Kernel" : "Preview Kernel (run build:wasm)"}
          </span>
        </div>

        <div className="toolbar-group">
          <button className="btn" onClick={addBox}>
            <Box size={14} /> Box
          </button>
          <button className="btn" onClick={addCylinder}>
            <Circle size={14} /> Cylinder
          </button>
          <button className="btn" onClick={() => setShowEdges((v) => !v)}>
            Edges: {showEdges ? "On" : "Off"}
          </button>
        </div>

        <div className="toolbar-group">
          <button
            className={`btn ${renderMode ? "primary" : ""}`}
            onClick={() => setRenderMode((v) => !v)}
          >
            <Sparkles size={14} /> {renderMode ? "Exit Render Studio" : "Render Studio"}
          </button>
          <button className="btn" onClick={downloadRenderPng}>
            <Camera size={14} /> Render PNG
          </button>
          <button className="btn primary" onClick={downloadStl}>
            <Download size={14} /> Export STL
          </button>
        </div>
      </header>

      <aside className="sidebar">
        <div className="panel-title">Feature Tree</div>
        <div className="feature-list">
          {doc?.features.map((feat) => (
            <div
              key={feat.id}
              className={`feature-item ${selectedId === feat.id ? "active" : ""}`}
              onClick={() => setSelectedId(feat.id)}
            >
              <span>{feat.name}</span>
              <button
                className="btn"
                style={{ padding: "3px 5px" }}
                onClick={(e) => {
                  e.stopPropagation();
                  engineRef.current?.toggleFeatureVisibility(feat.id);
                  refresh();
                }}
                title="Toggle visibility"
              >
                {feat.visible ? <Eye size={12} /> : <EyeOff size={12} />}
              </button>
            </div>
          ))}
        </div>
      </aside>

      <main>
        <ErrorBoundary title="3D Viewport Error">
          <Viewport
            bodies={bodies}
            materials={doc?.materials ?? []}
            selectedFeatureId={selectedId}
            renderMode={renderMode}
            showEdges={showEdges}
            exposure={exposure}
            onCaptureReady={handleCaptureReady}
          />
        </ErrorBoundary>
      </main>

      <aside className="sidebar right">
        <div className="panel-title">{renderMode ? "Render Studio" : "Inspector"}</div>

        {renderMode ? (
          <div className="field">
            <label>Studio Exposure ({exposure.toFixed(2)})</label>
            <input
              type="range"
              min="0.5"
              max="2.0"
              step="0.05"
              value={exposure}
              onChange={(e) => setExposure(parseFloat(e.target.value))}
            />
          </div>
        ) : selectedFeature && doc ? (
          <>
            <div className="field">
              <label>Selected Feature</label>
              <div style={{ fontWeight: 600 }}>{selectedFeature.name}</div>
            </div>

            <div className="field">
              <label>Material</label>
              <div className="swatch-grid">
                {doc.materials.map((mat) => (
                  <button
                    key={mat.id}
                    className={`swatch ${selectedFeature.materialId === mat.id ? "active" : ""}`}
                    onClick={() => {
                      engineRef.current?.setFeatureMaterial(selectedFeature.id, mat.id);
                      refresh();
                    }}
                  >
                    <span className="swatch-dot" style={{ background: mat.baseColor }} />
                    <span>{mat.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </>
        ) : (
          <div style={{ fontSize: 12, color: "#64748b" }}>Select a feature from the tree to inspect it.</div>
        )}
      </aside>
    </div>
  );
}
