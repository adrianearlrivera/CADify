import { useMemo, useState } from "react";
import { Rotate3d, X } from "lucide-react";

export interface RevolveParams {
  name: string;
  profile: Array<[number, number]>;
  axis: "X" | "Y" | "Z";
  angleDeg: number;
  segments: number;
}

interface RevolveModalProps {
  defaultName: string;
  onClose: () => void;
  onSubmit: (params: RevolveParams) => void;
}

interface RevolvePreset {
  id: string;
  label: string;
  hint: string;
  profile: Array<[number, number]>;
}

const REVOLVE_PRESETS: RevolvePreset[] = [
  {
    id: "flanged-shaft",
    label: "Flanged Shaft",
    hint: "Stepped mounting shaft",
    profile: [
      [0, 0],
      [18, 0],
      [18, 4],
      [11, 4],
      [11, 18],
      [14, 18],
      [14, 23],
      [7, 23],
      [7, 32],
      [0, 32],
    ],
  },
  {
    id: "pulley",
    label: "Pulley",
    hint: "V-groove belt pulley",
    profile: [
      [6, 0],
      [19, 0],
      [19, 4],
      [12, 8],
      [12, 12],
      [19, 16],
      [19, 20],
      [6, 20],
      [6, 0],
    ],
  },
  {
    id: "collar-ring",
    label: "Collar / Ring",
    hint: "Stepped retaining collar",
    profile: [
      [9, 0],
      [19, 0],
      [19, 5],
      [15, 5],
      [15, 16],
      [9, 16],
      [9, 0],
    ],
  },
  {
    id: "nozzle",
    label: "Nozzle",
    hint: "Converging-diverging",
    profile: [
      [5, 0],
      [14, 0],
      [10, 10],
      [8, 16],
      [13, 28],
      [10.5, 28],
      [6, 16],
      [7.5, 10],
      [5, 0],
    ],
  },
];

export function RevolveModal({ defaultName, onClose, onSubmit }: RevolveModalProps) {
  const [presetId, setPresetId] = useState<string>(REVOLVE_PRESETS[0].id);
  const [name, setName] = useState(defaultName);
  const [axis, setAxis] = useState<"X" | "Y" | "Z">("Y");
  const [angleDeg, setAngleDeg] = useState(360);
  const [segments, setSegments] = useState(48);

  const activePreset =
    REVOLVE_PRESETS.find((p) => p.id === presetId) ?? REVOLVE_PRESETS[0];

  const { rightPoints, leftGhostPoints, maxR, maxY } = useMemo(() => {
    const pts = activePreset.profile;
    let mR = 1;
    let mY = 1;
    let minY = Infinity;
    for (const [r, y] of pts) {
      if (r > mR) mR = r;
      if (y > mY) mY = y;
      if (y < minY) minY = y;
    }
    const spanY = Math.max(1, mY - minY);
    const svgW = 240;
    const svgH = 160;
    const cx = svgW / 2;
    const padY = 20;
    const availH = svgH - padY * 2;
    const availHalfW = svgW / 2 - 28;
    const scale = Math.min(availHalfW / mR, availH / spanY);

    const toSvg = (r: number, y: number, side: 1 | -1): string => {
      const sx = cx + side * r * scale;
      const sy = svgH - padY - (y - minY) * scale;
      return `${sx.toFixed(1)},${sy.toFixed(1)}`;
    };

    return {
      rightPoints: pts.map(([r, y]) => toSvg(r, y, 1)).join(" "),
      leftGhostPoints: pts.map(([r, y]) => toSvg(r, y, -1)).join(" "),
      maxR: mR,
      maxY: spanY,
    };
  }, [activePreset]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmit({
      name: name.trim() || defaultName,
      profile: activePreset.profile.map(([r, y]) => [r, y]),
      axis,
      angleDeg: Math.max(15, Math.min(360, angleDeg)),
      segments: Math.max(12, Math.min(128, segments)),
    });
  };

  return (
    <div
      className="modal-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Revolved Boss"
    >
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <Rotate3d size={16} color="#3b82f6" />
            <span>Revolved Boss / Base</span>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close modal">
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          {/* 2D Half-Profile + Revolution Axis SVG Preview */}
          <div className="sketch-preview-box">
            <svg viewBox="0 0 240 160" className="sketch-svg">
              <defs>
                <pattern id="revolve-grid" width="16" height="16" patternUnits="userSpaceOnUse">
                  <path d="M 16 0 L 0 0 0 16" fill="none" stroke="#1e293b" strokeWidth="1" />
                </pattern>
              </defs>
              <rect width={240} height={160} fill="#080d1a" />
              <rect width={240} height={160} fill="url(#revolve-grid)" />

              {/* Mirrored revolved ghost silhouette */}
              <polygon
                points={leftGhostPoints}
                fill="rgba(59, 130, 246, 0.08)"
                stroke="rgba(96, 165, 250, 0.35)"
                strokeWidth="1.2"
                strokeDasharray="3 3"
              />

              {/* Active half-profile */}
              <polygon
                points={rightPoints}
                fill="rgba(59, 130, 246, 0.28)"
                stroke="#60a5fa"
                strokeWidth="2"
              />

              {/* Revolution Centerline Axis */}
              <line
                x1={120}
                y1={10}
                x2={120}
                y2={150}
                stroke="#f59e0b"
                strokeWidth="1.4"
                strokeDasharray="6 3 2 3"
              />
              <text x={125} y={19} fill="#fbbf24" fontSize="9.5" fontWeight="700">
                Axis {axis} ({angleDeg}°)
              </text>
            </svg>
            <div className="sketch-preview-meta">
              <span>{activePreset.label}</span>
              <span>
                Max R {maxR} mm · H {maxY} mm
              </span>
            </div>
          </div>

          {/* 4 One-Click Profile Presets */}
          <div className="field">
            <label>Profile Preset</label>
            <div className="revolve-preset-grid">
              {REVOLVE_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className={`preset-pill ${presetId === preset.id ? "active" : ""}`}
                  onClick={() => {
                    setPresetId(preset.id);
                    setName(preset.label);
                  }}
                >
                  <span className="preset-pill-title">{preset.label}</span>
                  <span className="preset-pill-sub">{preset.hint}</span>
                </button>
              ))}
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

            <div className="field">
              <label>Revolution Axis</label>
              <div className="segmented">
                {(["Y", "X", "Z"] as const).map((a) => (
                  <button
                    key={a}
                    type="button"
                    className={`seg-btn ${axis === a ? "active" : ""}`}
                    onClick={() => setAxis(a)}
                  >
                    {a}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="modal-row-2">
            <label className="slider-row">
              <div className="slider-head">
                <span>Revolve Angle</span>
                <span>{angleDeg}°</span>
              </div>
              <input
                type="range"
                min={15}
                max={360}
                step={5}
                value={angleDeg}
                onChange={(e) => setAngleDeg(parseInt(e.target.value, 10))}
              />
            </label>

            <div className="field">
              <label>Segments</label>
              <input
                type="number"
                className="num-input"
                min={12}
                max={128}
                step={4}
                value={segments}
                onChange={(e) => setSegments(parseInt(e.target.value, 10) || 48)}
              />
            </div>
          </div>

          <div className="modal-actions">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn primary">
              Create Revolved Boss
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
