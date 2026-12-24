import { useState } from "react";
import { X, Layers, MinusSquare, PlusSquare } from "lucide-react";
import type { WorkplaneDef } from "../types/cad";

export interface SketchExtrudeParams {
  name: string;
  operation: "boss" | "cut";
  targetId?: number;
  plane: WorkplaneDef;
  shape: "rectangle" | "circle";
  width: number;
  height: number;
  radius: number;
  offset: number;
  depth: number;
  bevelRadius: number;
  bevelStyle: "fillet" | "chamfer";
}

interface SketchModalProps {
  defaultName: string;
  initialOperation?: "boss" | "cut";
  initialPlane?: WorkplaneDef;
  availableTargets?: Array<{ id: number; name: string }>;
  defaultTargetId?: number | null;
  onClose: () => void;
  onSubmit: (params: SketchExtrudeParams) => void;
}

const PLANE_LABELS: Record<WorkplaneDef, { hAxis: string; vAxis: string; normal: string; hint: string }> = {
  XZ: { hAxis: "X", vAxis: "Z", normal: "+Y", hint: "Top / Ground" },
  XY: { hAxis: "X", vAxis: "Y", normal: "+Z", hint: "Front Plane" },
  YZ: { hAxis: "Z", vAxis: "Y", normal: "+X", hint: "Right Plane" },
};

export function SketchModal({
  defaultName,
  initialOperation = "boss",
  initialPlane = "XZ",
  availableTargets = [],
  defaultTargetId = null,
  onClose,
  onSubmit,
}: SketchModalProps) {
  const [operation, setOperation] = useState<"boss" | "cut">(initialOperation);
  const [name, setName] = useState(defaultName);
  const [targetId, setTargetId] = useState<number | undefined>(() => {
    if (defaultTargetId !== null && availableTargets.some((t) => t.id === defaultTargetId)) {
      return defaultTargetId;
    }
    return availableTargets[0]?.id;
  });
  const [plane, setPlane] = useState<WorkplaneDef>(initialPlane);
  const [shape, setShape] = useState<"rectangle" | "circle">(
    initialOperation === "cut" ? "circle" : "rectangle"
  );
  const [width, setWidth] = useState(initialOperation === "cut" ? 16 : 32);
  const [height, setHeight] = useState(initialOperation === "cut" ? 16 : 24);
  const [radius, setRadius] = useState(initialOperation === "cut" ? 8 : 14);
  const [offset, setOffset] = useState(0);
  const [depth, setDepth] = useState(initialOperation === "cut" ? 30 : 16);
  const [bevelRadius, setBevelRadius] = useState(0);
  const [bevelStyle, setBevelStyle] = useState<"fillet" | "chamfer">("fillet");

  const axisInfo = PLANE_LABELS[plane];
  const isCut = operation === "cut";

  // Scale profile cleanly into 240x160 SVG viewport
  const svgW = 240;
  const svgH = 160;
  const cx = svgW / 2;
  const cy = svgH / 2;
  const maxExtent =
    shape === "rectangle" ? Math.max(width, height, 10) : Math.max(radius * 2, 10);
  const scale = 98 / maxExtent;
  const rectW = Math.max(8, width * scale);
  const rectH = Math.max(8, height * scale);
  const circR = Math.max(6, radius * scale);
  const previewRx =
    bevelRadius > 0
      ? Math.min(rectW / 2, rectH / 2, bevelRadius * scale * (bevelStyle === "chamfer" ? 0.5 : 1))
      : 0;

  const strokeColor = isCut ? "#f87171" : "#60a5fa";
  const fillColor = isCut ? "rgba(239, 68, 68, 0.22)" : "rgba(59, 130, 246, 0.22)";
  const textColor = isCut ? "#fca5a5" : "#93c5fd";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      name: name.trim() || defaultName,
      operation,
      targetId: isCut ? targetId : undefined,
      plane,
      shape,
      width: Math.max(0.5, width),
      height: Math.max(0.5, height),
      radius: Math.max(0.5, radius),
      offset,
      depth: Math.max(0.5, depth),
      bevelRadius: Math.max(0, bevelRadius),
      bevelStyle,
    });
  };

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={isCut ? "Extruded Cut" : "Extruded Boss"}
    >
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <Layers size={16} color={isCut ? "#f87171" : "#3b82f6"} />
            <span>{isCut ? "Extruded Cut (Subtract)" : "Extruded Boss (Add)"}</span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          {/* Operation Switcher */}
          <div className="segmented">
            <button
              type="button"
              className={`seg-btn ${operation === "boss" ? "active" : ""}`}
              onClick={() => setOperation("boss")}
            >
              <PlusSquare size={12} style={{ marginRight: 4, verticalAlign: "-2px" }} />
              Extruded Boss (Add)
            </button>
            <button
              type="button"
              className={`seg-btn ${operation === "cut" ? "active cut-active" : ""}`}
              onClick={() => setOperation("cut")}
            >
              <MinusSquare size={12} style={{ marginRight: 4, verticalAlign: "-2px" }} />
              Extruded Cut (Subtract)
            </button>
          </div>

          {/* 2D Sketch Preview */}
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
                    rx={previewRx}
                    ry={previewRx}
                    fill={fillColor}
                    stroke={strokeColor}
                    strokeWidth="2"
                    strokeDasharray={isCut ? "5 3" : undefined}
                  />
                  <text x={cx} y={cy - rectH / 2 - 6} textAnchor="middle" fill={textColor} fontSize="10">
                    {width} mm
                  </text>
                  <text
                    x={cx + rectW / 2 + 6}
                    y={cy + 3}
                    textAnchor="start"
                    fill={textColor}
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
                    fill={fillColor}
                    stroke={strokeColor}
                    strokeWidth="2"
                    strokeDasharray={isCut ? "5 3" : undefined}
                  />
                  <line x1={cx} y1={cy} x2={cx + circR} y2={cy} stroke={textColor} strokeWidth="1.2" />
                  <circle cx={cx} cy={cy} r="2.2" fill={textColor} />
                  <text x={cx + circR / 2} y={cy - 5} textAnchor="middle" fill={textColor} fontSize="10">
                    R{radius}
                  </text>
                </>
              )}
            </svg>
            <div className="sketch-preview-meta">
              <span>
                {plane} ({axisInfo.hint})
              </span>
              <span>
                {isCut ? "Cut" : "Extrude"} {depth} mm along {axisInfo.normal}
                {bevelRadius > 0 ? ` · ${bevelStyle} ${bevelRadius}mm` : ""}
              </span>
            </div>
          </div>

          <div className="modal-row-2">
            <div className="field">
              <label>Feature Name</label>
              <input
                type="text"
                className="text-input"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            {isCut ? (
              <div className="field">
                <label>Target Body</label>
                {availableTargets.length > 0 ? (
                  <select
                    className="num-input"
                    value={targetId ?? ""}
                    onChange={(e) => setTargetId(parseInt(e.target.value, 10))}
                  >
                    {availableTargets.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="empty-hint" style={{ fontSize: 11, paddingTop: 4 }}>
                    No solid bodies available
                  </div>
                )}
              </div>
            ) : (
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
            )}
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

            {isCut && (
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
            )}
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

          {/* Edge Bevel (Fillet / Chamfer) */}
          <div className="modal-row-2">
            <div className="field">
              <label>Edge Bevel (mm)</label>
              <input
                type="number"
                className="num-input"
                min={0}
                max={20}
                step={0.5}
                value={bevelRadius}
                onChange={(e) => setBevelRadius(Math.max(0, parseFloat(e.target.value) || 0))}
              />
            </div>
            <div className="field">
              <label>Bevel Style</label>
              <div className="segmented">
                <button
                  type="button"
                  className={`seg-btn ${bevelStyle === "fillet" ? "active" : ""}`}
                  onClick={() => setBevelStyle("fillet")}
                >
                  Fillet
                </button>
                <button
                  type="button"
                  className={`seg-btn ${bevelStyle === "chamfer" ? "active" : ""}`}
                  onClick={() => setBevelStyle("chamfer")}
                >
                  Chamfer
                </button>
              </div>
            </div>
          </div>

          <div className="modal-actions">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="submit"
              className={`btn ${isCut ? "danger-solid" : "primary"}`}
              disabled={isCut && availableTargets.length === 0}
            >
              {isCut ? "Extrude Cut" : "Extrude Boss"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
