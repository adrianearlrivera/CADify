# CADify

An online parametric 3D CAD application powered by a **Rust + WebAssembly** geometry kernel and a **React + Three.js** viewport & Render Studio.

**Live Demo:** https://cadify.adrianearlrivera.workers.dev

## Architecture

```text
CADify/
├── Cargo.toml                 # Rust workspace root
├── crates/
│   ├── cad-sketch/            # 2D sketch entities & constraint solver
│   ├── cad-kernel/            # Parametric feature tree, materials & tessellator
│   ├── cad-io/                # Native JSON format + STL & OBJ exporters
│   └── cad-wasm/              # wasm-bindgen bridge for the browser
└── web/                       # Vite + React + TypeScript + Three.js UI & Render Studio
```

## Getting Started

### 1. Install Prerequisites (Rust + WASM + Node)
```bash
# Install Rust toolchain if you don't have it yet
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
rustup target add wasm32-unknown-unknown
cargo install wasm-pack
```

### 2. Build the Rust WASM Kernel
```bash
cd web
npm install
npm run build:wasm
```

### 3. Run the Dev Server
```bash
npm run dev
```

Open `http://localhost:5173`. (If `build:wasm` hasn't been run yet, the frontend automatically boots in Preview Mode so you can explore the viewport and UI immediately.)

### 4. Deploy to Cloudflare Workers
```bash
cd web
npm run deploy
```

## Roadmap
- [x] **Phase 1**: Cargo workspace, `cad-sketch`, `cad-kernel`, `cad-io`, `cad-wasm`, Three.js PBR viewport, Render Studio mode, STL export
- [ ] **Phase 2**: Interactive 2D sketcher on workplanes, extrude/cut live preview, parametric feature editing
- [ ] **Phase 3**: 2D constraint solver, B-Rep booleans, fillets/chamfers, face/edge picking, STEP export
- [ ] **Phase 4**: GPU path-traced Render Studio, local/cloud save, and shareable links
