use cad_sketch::{Sketch, SketchPlane};
use glam::{EulerRot, Mat3, Mat4, Quat, Vec2, Vec3};
use serde::{Deserialize, Serialize};
use thiserror::Error;

#[derive(Debug, Error)]
pub enum KernelError {
    #[error("feature not found: {0}")]
    FeatureNotFound(u32),
    #[error("invalid geometry parameter: {0}")]
    InvalidParameter(String),
}

fn default_scale() -> [f32; 3] {
    [1.0, 1.0, 1.0]
}

fn default_emissive() -> String {
    "#000000".to_string()
}

fn default_opacity() -> f32 {
    1.0
}

fn default_visible() -> bool {
    true
}

fn default_units() -> String {
    "mm".to_string()
}

fn default_next_id() -> u32 {
    1
}

/// 3D rigid + scale transform applied to a feature's tessellated geometry.
/// `rotation` uses Euler XYZ angles in degrees.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Transform {
    #[serde(default)]
    pub position: [f32; 3],
    #[serde(default)]
    pub rotation: [f32; 3],
    #[serde(default = "default_scale")]
    pub scale: [f32; 3],
}

impl Default for Transform {
    fn default() -> Self {
        Self {
            position: [0.0, 0.0, 0.0],
            rotation: [0.0, 0.0, 0.0],
            scale: default_scale(),
        }
    }
}

impl Transform {
    pub fn is_identity(&self) -> bool {
        const EPS: f32 = 1e-6;
        self.position.iter().all(|v| v.abs() < EPS)
            && self.rotation.iter().all(|v| v.abs() < EPS)
            && self.scale.iter().all(|v| (*v - 1.0).abs() < EPS)
    }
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
    #[serde(default = "default_opacity")]
    pub opacity: f32,
    #[serde(default = "default_emissive")]
    pub emissive: String,
    #[serde(default)]
    pub emissive_intensity: f32,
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
            emissive: default_emissive(),
            emissive_intensity: 0.0,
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
    #[serde(rename_all = "camelCase")]
    Sphere {
        radius: f32,
        width_segments: u32,
        height_segments: u32,
        center: [f32; 3],
    },
    #[serde(rename_all = "camelCase")]
    Cone {
        radius_bottom: f32,
        radius_top: f32,
        height: f32,
        segments: u32,
        center: [f32; 3],
    },
    Extrude {
        sketch: Sketch,
        depth: f32,
    },
    Mesh {
        mesh: TriangleMesh,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Feature {
    pub id: u32,
    pub name: String,
    #[serde(default = "default_visible")]
    pub visible: bool,
    pub material_id: String,
    #[serde(default)]
    pub transform: Transform,
    pub kind: FeatureKind,
}

/// Partial update payload for editing an existing feature.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeaturePatch {
    pub name: Option<String>,
    pub visible: Option<bool>,
    pub material_id: Option<String>,
    pub transform: Option<Transform>,
    pub kind: Option<FeatureKind>,
}

/// Top-level parametric CADify document.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Document {
    #[serde(default)]
    pub name: String,
    #[serde(default = "default_units")]
    pub units: String,
    #[serde(default)]
    pub features: Vec<Feature>,
    #[serde(default)]
    pub materials: Vec<Material>,
    #[serde(default)]
    pub render_settings: RenderSettings,
    #[serde(default = "default_next_id")]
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
            emissive: default_emissive(),
            emissive_intensity: 0.0,
        };
        let matte_mat = Material {
            id: "matte-charcoal".to_string(),
            name: "Matte Charcoal".to_string(),
            base_color: "#334155".to_string(),
            metallic: 0.1,
            roughness: 0.72,
            opacity: 1.0,
            emissive: default_emissive(),
            emissive_intensity: 0.0,
        };

        Self {
            name: name.into(),
            units: default_units(),
            features: Vec::new(),
            materials: vec![default_mat, accent_mat, matte_mat],
            render_settings: RenderSettings::default(),
            next_id: 1,
        }
    }

    pub fn add_feature(
        &mut self,
        name: impl Into<String>,
        material_id: impl Into<String>,
        kind: FeatureKind,
    ) -> u32 {
        self.add_feature_with_transform(name, material_id, kind, Transform::default())
    }

    pub fn add_feature_with_transform(
        &mut self,
        name: impl Into<String>,
        material_id: impl Into<String>,
        kind: FeatureKind,
        transform: Transform,
    ) -> u32 {
        self.reconcile_next_id();
        let id = self.next_id;
        self.next_id += 1;
        self.features.push(Feature {
            id,
            name: name.into(),
            visible: true,
            material_id: material_id.into(),
            transform,
            kind,
        });
        id
    }

    /// Ensures `next_id` is strictly greater than any existing feature ID.
    pub fn reconcile_next_id(&mut self) {
        let max_id = self.features.iter().map(|f| f.id).max().unwrap_or(0);
        if self.next_id <= max_id {
            self.next_id = max_id + 1;
        }
    }

    pub fn update_feature(&mut self, id: u32, patch: FeaturePatch) -> Result<(), KernelError> {
        let feature = self
            .features
            .iter_mut()
            .find(|f| f.id == id)
            .ok_or(KernelError::FeatureNotFound(id))?;

        if let Some(name) = patch.name {
            feature.name = name;
        }
        if let Some(visible) = patch.visible {
            feature.visible = visible;
        }
        if let Some(material_id) = patch.material_id {
            feature.material_id = material_id;
        }
        if let Some(transform) = patch.transform {
            feature.transform = transform;
        }
        if let Some(kind) = patch.kind {
            feature.kind = kind;
        }

        Ok(())
    }

    pub fn set_feature_transform(
        &mut self,
        id: u32,
        transform: Transform,
    ) -> Result<(), KernelError> {
        let feature = self
            .features
            .iter_mut()
            .find(|f| f.id == id)
            .ok_or(KernelError::FeatureNotFound(id))?;
        feature.transform = transform;
        Ok(())
    }

    pub fn rename_feature(
        &mut self,
        id: u32,
        name: impl Into<String>,
    ) -> Result<(), KernelError> {
        let feature = self
            .features
            .iter_mut()
            .find(|f| f.id == id)
            .ok_or(KernelError::FeatureNotFound(id))?;
        feature.name = name.into();
        Ok(())
    }

    pub fn duplicate_feature(&mut self, id: u32) -> Result<u32, KernelError> {
        let mut cloned = self
            .features
            .iter()
            .find(|f| f.id == id)
            .cloned()
            .ok_or(KernelError::FeatureNotFound(id))?;

        self.reconcile_next_id();
        let new_id = self.next_id;
        self.next_id += 1;

        cloned.id = new_id;
        cloned.name = format!("{} Copy", cloned.name);
        cloned.transform.position[0] += 10.0;
        self.features.push(cloned);
        Ok(new_id)
    }

    pub fn delete_feature(&mut self, id: u32) -> Result<(), KernelError> {
        let idx = self
            .features
            .iter()
            .position(|f| f.id == id)
            .ok_or(KernelError::FeatureNotFound(id))?;
        self.features.remove(idx);
        Ok(())
    }

    pub fn upsert_material(&mut self, material: Material) {
        if let Some(existing) = self.materials.iter_mut().find(|m| m.id == material.id) {
            *existing = material;
        } else {
            self.materials.push(material);
        }
    }

    pub fn delete_material(&mut self, id: &str) -> bool {
        if self.materials.len() <= 1 {
            return false;
        }
        let Some(idx) = self.materials.iter().position(|m| m.id == id) else {
            return false;
        };
        self.materials.remove(idx);

        if let Some(fallback_id) = self.materials.first().map(|m| m.id.clone()) {
            for feature in &mut self.features {
                if feature.material_id == id {
                    feature.material_id = fallback_id.clone();
                }
            }
        }
        true
    }

    pub fn set_render_settings(&mut self, settings: RenderSettings) {
        self.render_settings = settings;
    }

    pub fn tessellate_all(&self) -> Vec<BodyMesh> {
        self.features
            .iter()
            .filter(|f| f.visible)
            .filter_map(|f| {
                let mut mesh = tessellate_feature(&f.kind).ok()?;
                apply_transform(&mut mesh, &f.transform);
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
            self.normals
                .extend_from_slice(&[normal.x, normal.y, normal.z]);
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
            self.normals
                .extend_from_slice(&[normal.x, normal.y, normal.z]);
        }
        self.indices.extend_from_slice(&[base, base + 1, base + 2]);
        self.face_ids.push(face_id);
    }
}

/// Applies a 3D transform (Euler XYZ degrees + non-uniform scale + translation) to a mesh in place.
/// Uses the inverse-transpose normal matrix for non-uniform scale and flips triangle winding
/// when the transform has a negative determinant (mirrored scale).
pub fn apply_transform(mesh: &mut TriangleMesh, t: &Transform) {
    if t.is_identity() {
        return;
    }

    let rot = Quat::from_euler(
        EulerRot::XYZ,
        t.rotation[0].to_radians(),
        t.rotation[1].to_radians(),
        t.rotation[2].to_radians(),
    );
    let scale = Vec3::from_array(t.scale);
    let translation = Vec3::from_array(t.position);
    let model = Mat4::from_scale_rotation_translation(scale, rot, translation);

    let linear = Mat3::from_mat4(model);
    let det = linear.determinant();
    let normal_mat = if det.abs() > 1e-12 {
        linear.inverse().transpose()
    } else {
        Mat3::from_quat(rot)
    };

    for pos in mesh.positions.chunks_exact_mut(3) {
        let p = model.transform_point3(Vec3::new(pos[0], pos[1], pos[2]));
        pos[0] = p.x;
        pos[1] = p.y;
        pos[2] = p.z;
    }

    for norm in mesh.normals.chunks_exact_mut(3) {
        let n = (normal_mat * Vec3::new(norm[0], norm[1], norm[2])).normalize_or_zero();
        norm[0] = n.x;
        norm[1] = n.y;
        norm[2] = n.z;
    }

    if det < 0.0 {
        for tri in mesh.indices.chunks_exact_mut(3) {
            tri.swap(1, 2);
        }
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
                return Err(KernelError::InvalidParameter(
                    "box dimensions must be > 0".into(),
                ));
            }
            Ok(tessellate_box(
                *width,
                *height,
                *depth,
                Vec3::from_array(*center),
            ))
        }
        FeatureKind::Cylinder {
            radius,
            height,
            segments,
            center,
        } => {
            if *radius <= 0.0 || *height <= 0.0 {
                return Err(KernelError::InvalidParameter(
                    "cylinder dimensions must be > 0".into(),
                ));
            }
            Ok(tessellate_cylinder(
                *radius,
                *height,
                (*segments).max(12),
                Vec3::from_array(*center),
            ))
        }
        FeatureKind::Sphere {
            radius,
            width_segments,
            height_segments,
            center,
        } => {
            if *radius <= 0.0 {
                return Err(KernelError::InvalidParameter(
                    "sphere radius must be > 0".into(),
                ));
            }
            Ok(tessellate_sphere(
                *radius,
                (*width_segments).max(8),
                (*height_segments).max(6),
                Vec3::from_array(*center),
            ))
        }
        FeatureKind::Cone {
            radius_bottom,
            radius_top,
            height,
            segments,
            center,
        } => {
            if *height <= 0.0
                || *radius_bottom < 0.0
                || *radius_top < 0.0
                || (*radius_bottom <= 0.0 && *radius_top <= 0.0)
            {
                return Err(KernelError::InvalidParameter(
                    "cone height must be > 0 and at least one radius must be > 0".into(),
                ));
            }
            Ok(tessellate_cone(
                *radius_bottom,
                *radius_top,
                *height,
                (*segments).max(12),
                Vec3::from_array(*center),
            ))
        }
        FeatureKind::Extrude { sketch, depth } => {
            if depth.abs() <= f32::EPSILON {
                return Err(KernelError::InvalidParameter(
                    "extrude depth must be non-zero".into(),
                ));
            }
            Ok(tessellate_extrude(sketch, *depth))
        }
        FeatureKind::Mesh { mesh } => Ok(mesh.clone()),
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

pub fn tessellate_sphere(
    radius: f32,
    width_segments: u32,
    height_segments: u32,
    c: Vec3,
) -> TriangleMesh {
    let ws = width_segments.max(8);
    let hs = height_segments.max(6);
    let mut mesh = TriangleMesh::default();

    let vert_count = ((ws + 1) * (hs + 1)) as usize;
    mesh.positions.reserve(vert_count * 3);
    mesh.normals.reserve(vert_count * 3);

    for iy in 0..=hs {
        let phi = (iy as f32 / hs as f32) * std::f32::consts::PI;
        let (sin_phi, cos_phi) = phi.sin_cos();
        for ix in 0..=ws {
            let theta = (ix as f32 / ws as f32) * std::f32::consts::TAU;
            let (sin_theta, cos_theta) = theta.sin_cos();
            let n = Vec3::new(sin_phi * cos_theta, cos_phi, sin_phi * sin_theta);
            let p = c + n * radius;
            mesh.positions.extend_from_slice(&[p.x, p.y, p.z]);
            mesh.normals.extend_from_slice(&[n.x, n.y, n.z]);
        }
    }

    let stride = ws + 1;
    for iy in 0..hs {
        for ix in 0..ws {
            let a = iy * stride + ix;
            let b = (iy + 1) * stride + ix;
            let d = iy * stride + (ix + 1);
            let e = (iy + 1) * stride + (ix + 1);

            if iy != 0 {
                mesh.indices.extend_from_slice(&[a, d, b]);
                mesh.face_ids.push(0);
            }
            if iy != hs - 1 {
                mesh.indices.extend_from_slice(&[d, e, b]);
                mesh.face_ids.push(0);
            }
        }
    }

    mesh
}

pub fn tessellate_cone(
    radius_bottom: f32,
    radius_top: f32,
    height: f32,
    segments: u32,
    c: Vec3,
) -> TriangleMesh {
    let segs = segments.max(12);
    let mut mesh = TriangleMesh::default();
    let hy = height * 0.5;
    let top_center = c + Vec3::new(0.0, hy, 0.0);
    let bot_center = c + Vec3::new(0.0, -hy, 0.0);
    let slope_y = radius_bottom - radius_top;

    for i in 0..segs {
        let a0 = (i as f32 / segs as f32) * std::f32::consts::TAU;
        let a1 = ((i + 1) as f32 / segs as f32) * std::f32::consts::TAU;
        let (s0, c0) = a0.sin_cos();
        let (s1, c1) = a1.sin_cos();

        let b0 = c + Vec3::new(radius_bottom * c0, -hy, radius_bottom * s0);
        let b1 = c + Vec3::new(radius_bottom * c1, -hy, radius_bottom * s1);
        let t0 = c + Vec3::new(radius_top * c0, hy, radius_top * s0);
        let t1 = c + Vec3::new(radius_top * c1, hy, radius_top * s1);

        let (ms, mc) = ((a0 + a1) * 0.5).sin_cos();
        let side_n = Vec3::new(height * mc, slope_y, height * ms).normalize_or_zero();

        if radius_bottom > 0.0 && radius_top > 0.0 {
            mesh.push_quad(b1, b0, t0, t1, side_n, 0);
        } else if radius_top <= 0.0 {
            mesh.push_tri(b1, b0, top_center, side_n, 0);
        } else {
            mesh.push_tri(bot_center, t0, t1, side_n, 0);
        }

        if radius_top > 0.0 {
            mesh.push_tri(top_center, t1, t0, Vec3::Y, 1);
        }
        if radius_bottom > 0.0 {
            mesh.push_tri(bot_center, b0, b1, Vec3::NEG_Y, 2);
        }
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
