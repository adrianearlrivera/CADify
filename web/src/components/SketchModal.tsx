import { useState } from "react";
import { X, Layers } from "lucide-react";
import type { WorkplaneDef } from "../types/cad";

export interface SketchExtrudeParams {
  name: string;
  plane: WorkplaneDef;
  shape: "rectangle" | "circle";
  width: number;
  height: number;
  radius: number;
  offset: number;
  depth: number;
}

interface SketchModalProps {
  defaultName: string;
  onClose: () => void;
  onSubmit: (params: SketchExtrudeParams) => void;
}

const PLANE_LABELS: Record<WorkplaneDef, { hAxis: string; vAxis: string; normal: string; hint: string }> = {
  XZ: { hAxis: "X", vAxis: "Z", normal: "+Y", hint: "Ground Plane" },
  XY: { hAxis: "X", vAxis: "Y", normal: "+Z", hint: "Front Plane" },
  YZ: { hAxis: "Z", vAxis: "Y", normal: "+X", hint: "Right Plane" },
};

export function SketchModal({ defaultName, onClose, onSubmit }: SketchModalProps) {
  const [name, setName] = useState(defaultName);
  const [plane, setPlane] = useState<WorkplaneDef>("XZ");
  const [shape, setShape] = useState<"rectangle" | "circle">("rectangle");
  const [width, setWidth] = useState(32);
  const [height, setHeight] = useState(24);
  const [radius, setRadius] = useState(14);
  const [offset, setOffset] = useState(0);
  const [depth, setDepth] = useState(16);

  const axisInfo = PLANE_LABELS[plane];

  // Scale profile cleanly into 220x160 SVG viewport
  const svgW = 240;
  const svgH = 170;
  const cx = svgW / 2;
  const cy = svgH / 2;
  const maxExtent =
    shape === "rectangle" ? Math.max(width, height, 10) : Math.max(radius * 2, 10);
  const scale = 104 / maxExtent;
  const rectW = Math.max(8, width * scale);
  const rectH = Math.max(8, height * scale);
  const circR = Math.max(6, radius * scale);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      name: name.trim() || defaultName,
      plane,
      shape,
      width: Math.max(0.5, width),
      height: Math.max(0.5, height),
      radius: Math.max(0.5, radius),
      offset,
      depth: Math.max(0.5, depth),
    });
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true" aria-label="2D Sketch Extrude">
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <Layers size={16} color="#3b82f6" />
            <span>2D Sketch Extrude</span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          <div className="sketch-preview-box">
            <svg viewBox={`0 0 ${svgW} ${svgH}`} className="sketch-svg">
              <defs>
                <pattern id="sketch-grid" width="16" height="16" patternUnits="userSpaceOnUse">
                  <path d="M 16 0 L 0 0 0 16" fill="none" stroke="#1e293b" strokeWidth="1" />
                </pattern>
              </defs>
              <rect width={svgW} height={svgH} fill="#080d1a" />
              <rect width={svgW} height={svgH} fill="url(#sketch-grid)" />

              {/* Axes */}
              <line x1="12" y1={cy} x2={svgW - 12} y2={cy} stroke="#334155" strokeWidth="1" strokeDasharray="3 3" />
              <line x1={cx} y1="12" x2={cx} y2={svgH - 12} stroke="#334155" strokeWidth="1" strokeDasharray="3 3" />
              <text x={svgW - 18} y={cy - 5} fill="#64748b" fontSize="10" fontWeight="600">
                {axisInfo.hAxis}
              </text>
              <text x={cx + 5} y="20" fill="#64748b" fontSize="10" fontWeight="600">
                {axisInfo.vAxis}
              </text>

              {/* Profile */}
              {shape === "rectangle" ? (
                <>
                  <rect
                    x={cx - rectW / 2}
                    y={cy - rectH / 2}
                    width={rectW}
                    height={rectH}
                    fill="rgba(59, 130, 246, 0.22)"
                    stroke="#60a5fa"
                    strokeWidth="2"
                  />
                  <text x={cx} y={cy - rectH / 2 - 6} textAnchor="middle" fill="#93c5fd" fontSize="10">
                    {width} mm
                  </text>
                  <text
                    x={cx + rectW / 2 + 6}
                    y={cy + 3}
                    textAnchor="start"
                    fill="#93c5fd"
                    fontSize="10"
                  >
                    {height} mm
                  </text>
                </>
              ) : (
                <>
                  <circle
                    cx={cx}
                    cy={cy}
                    r={circR}
                    fill="rgba(59, 130, 246, 0.22)"
                    stroke="#60a5fa"
                    strokeWidth="2"
                  />
                  <line x1={cx} y1={cy} x2={cx + circR} y2={cy} stroke="#93c5fd" strokeWidth="1.2" />
                  <circle cx={cx} cy={cy} r="2.2" fill="#93c5fd" />
                  <text x={cx + circR / 2} y={cy - 5} textAnchor="middle" fill="#93c5fd" fontSize="10">
                    R{radius}
                  </text>
                </>
              )}
            </svg>
            <div className="sketch-preview-meta">
              <span>{plane} ({axisInfo.hint})</span>
              <span>Extrude {depth} mm along {axisInfo.normal}</span>
            </div>
          </div>

          <div className="field">
            <label>Feature Name</label>
            <input
              type="text"
              className="text-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>

          <div className="modal-row-2">
            <div className="field">
              <label>Workplane</label>
              <div className="segmented">
                {(["XZ", "XY", "YZ"] as WorkplaneDef[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    className={`seg-btn ${plane === p ? "active" : ""}`}
                    onClick={() => setPlane(p)}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>

            <div className="field">
              <label>Profile Shape</label>
              <div className="segmented">
                <button
                  type="button"
                  className={`seg-btn ${shape === "rectangle" ? "active" : ""}`}
                  onClick={() => setShape("rectangle")}
                >
                  Rectangle
                </button>
                <button
                  type="button"
                  className={`seg-btn ${shape === "circle" ? "active" : ""}`}
                  onClick={() => setShape("circle")}
                >
                  Circle
                </button>
              </div>
            </div>
          </div>

          {shape === "rectangle" ? (
            <div className="modal-row-2">
              <div className="field">
                <label>Width (mm)</label>
                <input
                  type="number"
                  className="num-input"
                  min={0.5}
                  step={1}
                  value={width}
                  onChange={(e) => setWidth(parseFloat(e.target.value) || 0)}
                />
              </div>
              <div className="field">
                <label>Height (mm)</label>
                <input
                  type="number"
                  className="num-input"
                  min={0.5}
                  step={1}
                  value={height}
                  onChange={(e) => setHeight(parseFloat(e.target.value) || 0)}
                />
              </div>
            </div>
          ) : (
            <div className="field">
              <label>Radius (mm)</label>
              <input
                type="number"
                className="num-input"
                min={0.5}
                step={1}
                value={radius}
                onChange={(e) => setRadius(parseFloat(e.target.value) || 0)}
              />
            </div>
          )}

          <div className="modal-row-2">
            <div className="field">
              <label>Plane Offset (mm)</label>
              <input
                type="number"
                className="num-input"
                step={1}
                value={offset}
                onChange={(e) => setOffset(parseFloat(e.target.value) || 0)}
              />
            </div>
            <div className="field">
              <label>Extrude Depth (mm)</label>
              <input
                type="number"
                className="num-input"
                min={0.5}
                step={1}
                value={depth}
                onChange={(e) => setDepth(parseFloat(e.target.value) || 0)}
              />
            </div>
          </div>

          <div className="modal-actions">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn primary">
              Extrude Solid
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
