use cad_sketch::{Sketch, SketchPlane};
use glam::{Vec2, Vec3};
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum KernelError {
    #[error("feature not found: {0}")]
    FeatureNotFound(u32),
    #[error("invalid geometry parameter: {0}")]
    InvalidParameter(String),
}

/// PBR material definition shared between the real-time viewport and Render Studio.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Material {
    pub id: String,
    pub name: String,
    /// Hex color string, e.g. "#cbd5e1"
    pub base_color: String,
    pub metallic: f32,
    pub roughness: f32,
    pub opacity: f32,
}

impl Default for Material {
    fn default() -> Self {
        Self {
            id: "anodized-aluminum".to_string(),
            name: "Anodized Aluminum".to_string(),
            base_color: "#c8d0da".to_string(),
            metallic: 0.75,
            roughness: 0.28,
            opacity: 1.0,
        }
    }
}

/// Render Studio environment & camera settings stored in the native CADify document.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RenderSettings {
    pub environment: String,
    pub exposure: f32,
    pub show_edges: bool,
    pub background_color: String,
}

impl Default for RenderSettings {
    fn default() -> Self {
        Self {
            environment: "studio".to_string(),
            exposure: 1.0,
            show_edges: true,
            background_color: "#0f172a".to_string(),
        }
    }
}

/// Parametric feature operations stored in the feature tree.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum FeatureKind {
    Box {
        width: f32,
        height: f32,
        depth: f32,
        center: [f32; 3],
    },
    Cylinder {
        radius: f32,
        height: f32,
        segments: u32,
        center: [f32; 3],
    },
    Extrude {
        sketch: Sketch,
        depth: f32,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Feature {
    pub id: u32,
    pub name: String,
    pub visible: bool,
    pub material_id: String,
    pub kind: FeatureKind,
}

/// Top-level parametric CADify document.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    pub name: String,
    pub units: String,
    pub features: Vec<Feature>,
    pub materials: Vec<Material>,
    pub render_settings: RenderSettings,
    next_id: u32,
}

impl Default for Document {
    fn default() -> Self {
        Self::new("Untitled Part")
    }
}

impl Document {
    pub fn new(name: impl Into<String>) -> Self {
        let default_mat = Material::default();
        let accent_mat = Material {
            id: "cobalt-anodized".to_string(),
            name: "Cobalt Anodized".to_string(),
            base_color: "#3b82f6".to_string(),
            metallic: 0.85,
            roughness: 0.22,
            opacity: 1.0,
        };
        let matte_mat = Material {
            id: "matte-charcoal".to_string(),
            name: "Matte Charcoal".to_string(),
            base_color: "#334155".to_string(),
            metallic: 0.1,
            roughness: 0.72,
            opacity: 1.0,
        };

        Self {
            name: name.into(),
            units: "mm".to_string(),
            features: Vec::new(),
            materials: vec![default_mat, accent_mat, matte_mat],
            render_settings: RenderSettings::default(),
            next_id: 1,
        }
    }

    pub fn add_feature(&mut self, name: impl Into<String>, material_id: impl Into<String>, kind: FeatureKind) -> u32 {
        let id = self.next_id;
        self.next_id += 1;
        self.features.push(Feature {
            id,
            name: name.into(),
            visible: true,
            material_id: material_id.into(),
            kind,
        });
        id
    }

    pub fn tessellate_all(&self) -> Vec<BodyMesh> {
        self.features
            .iter()
            .filter(|f| f.visible)
            .filter_map(|f| {
                let mesh = tessellate_feature(&f.kind).ok()?;
                Some(BodyMesh {
                    feature_id: f.id,
                    name: f.name.clone(),
                    material_id: f.material_id.clone(),
                    mesh,
                })
            })
            .collect()
    }
}

/// Tessellated triangle mesh with flat vertex buffers ready for GPU upload and face picking.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TriangleMesh {
    /// Flat [x, y, z, ...]
    pub positions: Vec<f32>,
    /// Flat [nx, ny, nz, ...]
    pub normals: Vec<f32>,
    /// Triangle index buffer
    pub indices: Vec<u32>,
    /// Per-triangle logical CAD face ID (for face picking & per-face materials)
    pub face_ids: Vec<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BodyMesh {
    pub feature_id: u32,
    pub name: String,
    pub material_id: String,
    pub mesh: TriangleMesh,
}

impl TriangleMesh {
    fn push_quad(&mut self, a: Vec3, b: Vec3, c: Vec3, d: Vec3, normal: Vec3, face_id: u32) {
        let base = (self.positions.len() / 3) as u32;
        for v in [a, b, c, d] {
            self.positions.extend_from_slice(&[v.x, v.y, v.z]);
            self.normals.extend_from_slice(&[normal.x, normal.y, normal.z]);
        }
        self.indices
            .extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
        self.face_ids.push(face_id);
        self.face_ids.push(face_id);
    }

    fn push_tri(&mut self, a: Vec3, b: Vec3, c: Vec3, normal: Vec3, face_id: u32) {
        let base = (self.positions.len() / 3) as u32;
        for v in [a, b, c] {
            self.positions.extend_from_slice(&[v.x, v.y, v.z]);
            self.normals.extend_from_slice(&[normal.x, normal.y, normal.z]);
        }
        self.indices.extend_from_slice(&[base, base + 1, base + 2]);
        self.face_ids.push(face_id);
    }
}

pub fn tessellate_feature(kind: &FeatureKind) -> Result<TriangleMesh, KernelError> {
    match kind {
        FeatureKind::Box {
            width,
            height,
            depth,
            center,
        } => {
            if *width <= 0.0 || *height <= 0.0 || *depth <= 0.0 {
                return Err(KernelError::InvalidParameter("box dimensions must be > 0".into()));
            }
            Ok(tessellate_box(*width, *height, *depth, Vec3::from_array(*center)))
        }
        FeatureKind::Cylinder {
            radius,
            height,
            segments,
            center,
        } => {
            if *radius <= 0.0 || *height <= 0.0 {
                return Err(KernelError::InvalidParameter("cylinder dimensions must be > 0".into()));
            }
            Ok(tessellate_cylinder(*radius, *height, (*segments).max(12), Vec3::from_array(*center)))
        }
        FeatureKind::Extrude { sketch, depth } => {
            if depth.abs() <= f32::EPSILON {
                return Err(KernelError::InvalidParameter("extrude depth must be non-zero".into()));
            }
            Ok(tessellate_extrude(sketch, *depth))
        }
    }
}

pub fn tessellate_box(w: f32, h: f32, d: f32, c: Vec3) -> TriangleMesh {
    let mut mesh = TriangleMesh::default();
    let (hx, hy, hz) = (w * 0.5, h * 0.5, d * 0.5);

    let p000 = c + Vec3::new(-hx, -hy, -hz);
    let p100 = c + Vec3::new(hx, -hy, -hz);
    let p110 = c + Vec3::new(hx, hy, -hz);
    let p010 = c + Vec3::new(-hx, hy, -hz);
    let p001 = c + Vec3::new(-hx, -hy, hz);
    let p101 = c + Vec3::new(hx, -hy, hz);
    let p111 = c + Vec3::new(hx, hy, hz);
    let p011 = c + Vec3::new(-hx, hy, hz);

    mesh.push_quad(p001, p101, p111, p011, Vec3::Z, 0); // +Z
    mesh.push_quad(p100, p000, p010, p110, Vec3::NEG_Z, 1); // -Z
    mesh.push_quad(p101, p100, p110, p111, Vec3::X, 2); // +X
    mesh.push_quad(p000, p001, p011, p010, Vec3::NEG_X, 3); // -X
    mesh.push_quad(p011, p111, p110, p010, Vec3::Y, 4); // +Y
    mesh.push_quad(p000, p100, p101, p001, Vec3::NEG_Y, 5); // -Y

    mesh
}

pub fn tessellate_cylinder(radius: f32, height: f32, segments: u32, c: Vec3) -> TriangleMesh {
    let mut mesh = TriangleMesh::default();
    let hy = height * 0.5;
    let top_center = c + Vec3::new(0.0, hy, 0.0);
    let bot_center = c + Vec3::new(0.0, -hy, 0.0);

    for i in 0..segments {
        let a0 = (i as f32 / segments as f32) * std::f32::consts::TAU;
        let a1 = ((i + 1) as f32 / segments as f32) * std::f32::consts::TAU;
        let (c0, s0) = (a0.cos(), a0.sin());
        let (c1, s1) = (a1.cos(), a1.sin());

        let b0 = c + Vec3::new(radius * c0, -hy, radius * s0);
        let b1 = c + Vec3::new(radius * c1, -hy, radius * s1);
        let t0 = c + Vec3::new(radius * c0, hy, radius * s0);
        let t1 = c + Vec3::new(radius * c1, hy, radius * s1);

        let mid = ((a0 + a1) * 0.5).sin_cos();
        let side_n = Vec3::new(mid.1, 0.0, mid.0).normalize();

        mesh.push_quad(b1, b0, t0, t1, side_n, 0);
        mesh.push_tri(top_center, t1, t0, Vec3::Y, 1);
        mesh.push_tri(bot_center, b0, b1, Vec3::NEG_Y, 2);
    }

    mesh
}

fn plane_to_3d(plane: SketchPlane, p: Vec2, offset: f32) -> Vec3 {
    match plane {
        SketchPlane::XY => Vec3::new(p.x, p.y, offset),
        SketchPlane::XZ => Vec3::new(p.x, offset, p.y),
        SketchPlane::YZ => Vec3::new(offset, p.x, p.y),
    }
}

fn plane_normal(plane: SketchPlane) -> Vec3 {
    match plane {
        SketchPlane::XY => Vec3::Z,
        SketchPlane::XZ => Vec3::Y,
        SketchPlane::YZ => Vec3::X,
    }
}

/// Extrudes convex 2D sketch profiles along the sketch plane normal.
pub fn tessellate_extrude(sketch: &Sketch, depth: f32) -> TriangleMesh {
    let mut mesh = TriangleMesh::default();
    let profiles = sketch.extract_profiles(48);
    let n = plane_normal(sketch.plane);
    let dir = if depth >= 0.0 { n } else { -n };
    let z0 = sketch.offset;
    let z1 = sketch.offset + depth;

    for loop_pts in profiles {
        if loop_pts.len() < 3 {
            continue;
        }
        let len = loop_pts.len();
        let centroid_2d = loop_pts.iter().copied().fold(Vec2::ZERO, |a, b| a + b) / len as f32;
        let cap_bot = plane_to_3d(sketch.plane, centroid_2d, z0);
        let cap_top = plane_to_3d(sketch.plane, centroid_2d, z1);

        for i in 0..len {
            let p0 = loop_pts[i];
            let p1 = loop_pts[(i + 1) % len];
            let b0 = plane_to_3d(sketch.plane, p0, z0);
            let b1 = plane_to_3d(sketch.plane, p1, z0);
            let t0 = plane_to_3d(sketch.plane, p0, z1);
            let t1 = plane_to_3d(sketch.plane, p1, z1);

            let edge = b1 - b0;
            let side_n = edge.cross(dir).normalize_or_zero();
            mesh.push_quad(b0, b1, t1, t0, side_n, 2 + i as u32);
            mesh.push_tri(cap_top, t0, t1, dir, 0);
            mesh.push_tri(cap_bot, b1, b0, -dir, 1);
        }
    }

    mesh
}
