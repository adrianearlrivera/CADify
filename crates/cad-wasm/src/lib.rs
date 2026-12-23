use cad_io::{
    document_from_json, document_to_json, export_ascii_stl, export_obj, import_obj as io_import_obj,
    import_stl as io_import_stl,
};
use cad_kernel::{Document, FeatureKind, FeaturePatch, Material, RenderSettings, Transform};
use cad_sketch::{Sketch, SketchEntity, SketchPlane};
use serde::Serialize;
use wasm_bindgen::prelude::*;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryState {
    pub can_undo: bool,
    pub can_redo: bool,
    pub undo_count: usize,
    pub redo_count: usize,
}

/// Stateful CADify engine exposed to the browser via WebAssembly.
#[wasm_bindgen]
pub struct CadEngine {
    doc: Document,
    undo_stack: Vec<Document>,
    redo_stack: Vec<Document>,
    max_history: usize,
}

impl CadEngine {
    fn push_previous(&mut self, prev: Document) {
        self.undo_stack.push(prev);
        if self.undo_stack.len() > self.max_history {
            self.undo_stack.remove(0);
        }
        self.redo_stack.clear();
    }
}

#[wasm_bindgen]
impl CadEngine {
    #[wasm_bindgen(constructor)]
    pub fn new(name: &str) -> Self {
        let mut doc = Document::new(name);
        // Seed with a starter parametric flange + boss so the viewport opens with a live solid.
        doc.add_feature(
            "Base Plate",
            "anodized-aluminum",
            FeatureKind::Box {
                width: 60.0,
                height: 8.0,
                depth: 40.0,
                center: [0.0, 4.0, 0.0],
            },
        );
        doc.add_feature(
            "Center Boss",
            "cobalt-anodized",
            FeatureKind::Cylinder {
                radius: 12.0,
                height: 22.0,
                segments: 48,
                center: [0.0, 19.0, 0.0],
            },
        );
        Self {
            doc,
            undo_stack: Vec::new(),
            redo_stack: Vec::new(),
            max_history: 50,
        }
    }

    pub fn add_box(
        &mut self,
        name: &str,
        width: f32,
        height: f32,
        depth: f32,
        cx: f32,
        cy: f32,
        cz: f32,
    ) -> u32 {
        let prev = self.doc.clone();
        self.push_previous(prev);
        self.doc.add_feature(
            name,
            "anodized-aluminum",
            FeatureKind::Box {
                width,
                height,
                depth,
                center: [cx, cy, cz],
            },
        )
    }

    pub fn add_cylinder(
        &mut self,
        name: &str,
        radius: f32,
        height: f32,
        cx: f32,
        cy: f32,
        cz: f32,
    ) -> u32 {
        let prev = self.doc.clone();
        self.push_previous(prev);
        self.doc.add_feature(
            name,
            "cobalt-anodized",
            FeatureKind::Cylinder {
                radius,
                height,
                segments: 48,
                center: [cx, cy, cz],
            },
        )
    }

    pub fn add_sphere(
        &mut self,
        name: &str,
        radius: f32,
        width_segments: u32,
        height_segments: u32,
        cx: f32,
        cy: f32,
        cz: f32,
    ) -> u32 {
        let prev = self.doc.clone();
        self.push_previous(prev);
        self.doc.add_feature(
            name,
            "anodized-aluminum",
            FeatureKind::Sphere {
                radius,
                width_segments,
                height_segments,
                center: [cx, cy, cz],
            },
        )
    }

    pub fn add_cone(
        &mut self,
        name: &str,
        radius_bottom: f32,
        radius_top: f32,
        height: f32,
        segments: u32,
        cx: f32,
        cy: f32,
        cz: f32,
    ) -> u32 {
        let prev = self.doc.clone();
        self.push_previous(prev);
        self.doc.add_feature(
            name,
            "cobalt-anodized",
            FeatureKind::Cone {
                radius_bottom,
                radius_top,
                height,
                segments,
                center: [cx, cy, cz],
            },
        )
    }

    pub fn extrude_rect(
        &mut self,
        name: &str,
        width: f32,
        height: f32,
        depth: f32,
        offset: f32,
    ) -> u32 {
        let prev = self.doc.clone();
        self.push_previous(prev);
        let mut sketch = Sketch::new(SketchPlane::XZ, offset);
        sketch.entities.push(SketchEntity::Rectangle {
            id: 1,
            center: [0.0, 0.0],
            width,
            height,
        });
        self.doc.add_feature(
            name,
            "matte-charcoal",
            FeatureKind::Extrude { sketch, depth },
        )
    }

    pub fn extrude_circle(&mut self, name: &str, radius: f32, depth: f32, offset: f32) -> u32 {
        let prev = self.doc.clone();
        self.push_previous(prev);
        let mut sketch = Sketch::new(SketchPlane::XZ, offset);
        sketch.entities.push(SketchEntity::Circle {
            id: 1,
            center: [0.0, 0.0],
            radius,
        });
        self.doc.add_feature(
            name,
            "matte-charcoal",
            FeatureKind::Extrude { sketch, depth },
        )
    }

    pub fn update_feature_json(&mut self, id: u32, patch_json: &str) -> Result<(), JsValue> {
        let patch: FeaturePatch =
            serde_json::from_str(patch_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
        let prev = self.doc.clone();
        self.doc
            .update_feature(id, patch)
            .map_err(|e| JsValue::from_str(&e.to_string()))?;
        self.push_previous(prev);
        Ok(())
    }

    #[allow(clippy::too_many_arguments)]
    pub fn set_feature_transform(
        &mut self,
        id: u32,
        px: f32,
        py: f32,
        pz: f32,
        rx: f32,
        ry: f32,
        rz: f32,
        sx: f32,
        sy: f32,
        sz: f32,
    ) -> Result<(), JsValue> {
        let transform = Transform {
            position: [px, py, pz],
            rotation: [rx, ry, rz],
            scale: [sx, sy, sz],
        };
        let prev = self.doc.clone();
        self.doc
            .set_feature_transform(id, transform)
            .map_err(|e| JsValue::from_str(&e.to_string()))?;
        self.push_previous(prev);
        Ok(())
    }

    pub fn rename_feature(&mut self, id: u32, name: &str) -> Result<(), JsValue> {
        let prev = self.doc.clone();
        self.doc
            .rename_feature(id, name)
            .map_err(|e| JsValue::from_str(&e.to_string()))?;
        self.push_previous(prev);
        Ok(())
    }

    pub fn duplicate_feature(&mut self, id: u32) -> Result<u32, JsValue> {
        let prev = self.doc.clone();
        let new_id = self
            .doc
            .duplicate_feature(id)
            .map_err(|e| JsValue::from_str(&e.to_string()))?;
        self.push_previous(prev);
        Ok(new_id)
    }

    pub fn delete_feature(&mut self, id: u32) -> Result<(), JsValue> {
        let prev = self.doc.clone();
        self.doc
            .delete_feature(id)
            .map_err(|e| JsValue::from_str(&e.to_string()))?;
        self.push_previous(prev);
        Ok(())
    }

    pub fn upsert_material_json(&mut self, material_json: &str) -> Result<(), JsValue> {
        let material: Material =
            serde_json::from_str(material_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
        let prev = self.doc.clone();
        self.doc.upsert_material(material);
        self.push_previous(prev);
        Ok(())
    }

    pub fn delete_material(&mut self, id: &str) -> bool {
        let prev = self.doc.clone();
        if self.doc.delete_material(id) {
            self.push_previous(prev);
            true
        } else {
            false
        }
    }

    pub fn set_render_settings_json(&mut self, settings_json: &str) -> Result<(), JsValue> {
        let settings: RenderSettings =
            serde_json::from_str(settings_json).map_err(|e| JsValue::from_str(&e.to_string()))?;
        let prev = self.doc.clone();
        self.doc.set_render_settings(settings);
        self.push_previous(prev);
        Ok(())
    }

    pub fn set_document_name(&mut self, name: &str) {
        let prev = self.doc.clone();
        self.doc.name = name.to_string();
        self.push_previous(prev);
    }

    pub fn push_undo_snapshot(&mut self) {
        let snap = self.doc.clone();
        self.push_previous(snap);
    }

    pub fn undo(&mut self) -> bool {
        if let Some(prev) = self.undo_stack.pop() {
            let current = std::mem::replace(&mut self.doc, prev);
            self.redo_stack.push(current);
            true
        } else {
            false
        }
    }

    pub fn redo(&mut self) -> bool {
        if let Some(next) = self.redo_stack.pop() {
            let current = std::mem::replace(&mut self.doc, next);
            self.undo_stack.push(current);
            if self.undo_stack.len() > self.max_history {
                self.undo_stack.remove(0);
            }
            true
        } else {
            false
        }
    }

    pub fn get_history_state_json(&self) -> Result<String, JsValue> {
        let state = HistoryState {
            can_undo: !self.undo_stack.is_empty(),
            can_redo: !self.redo_stack.is_empty(),
            undo_count: self.undo_stack.len(),
            redo_count: self.redo_stack.len(),
        };
        serde_json::to_string(&state).map_err(|e| JsValue::from_str(&e.to_string()))
    }

    pub fn clear_history(&mut self) {
        self.undo_stack.clear();
        self.redo_stack.clear();
    }

    pub fn import_stl(&mut self, name: &str, bytes: &[u8]) -> Result<u32, JsValue> {
        let mesh = io_import_stl(bytes).map_err(|e| JsValue::from_str(&e.to_string()))?;
        let prev = self.doc.clone();
        let id = self
            .doc
            .add_feature(name, "anodized-aluminum", FeatureKind::Mesh { mesh });
        self.push_previous(prev);
        Ok(id)
    }

    pub fn import_obj(&mut self, name: &str, raw: &str) -> Result<u32, JsValue> {
        let mesh = io_import_obj(raw).map_err(|e| JsValue::from_str(&e.to_string()))?;
        let prev = self.doc.clone();
        let id = self
            .doc
            .add_feature(name, "anodized-aluminum", FeatureKind::Mesh { mesh });
        self.push_previous(prev);
        Ok(id)
    }

    pub fn get_document_json(&self) -> Result<String, JsValue> {
        document_to_json(&self.doc).map_err(|e| JsValue::from_str(&e.to_string()))
    }

    pub fn load_document_json(&mut self, raw: &str) -> Result<(), JsValue> {
        self.doc = document_from_json(raw).map_err(|e| JsValue::from_str(&e.to_string()))?;
        self.clear_history();
        Ok(())
    }

    pub fn tessellate_scene_json(&self) -> Result<String, JsValue> {
        let bodies = self.doc.tessellate_all();
        serde_json::to_string(&bodies).map_err(|e| JsValue::from_str(&e.to_string()))
    }

    pub fn export_stl(&self) -> String {
        let bodies = self.doc.tessellate_all();
        export_ascii_stl(&self.doc.name, &bodies)
    }

    pub fn export_obj(&self) -> String {
        let bodies = self.doc.tessellate_all();
        export_obj(&bodies)
    }
}
