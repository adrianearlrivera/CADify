use cad_io::{document_from_json, document_to_json, export_ascii_stl, export_obj};
use cad_kernel::{Document, FeatureKind};
use cad_sketch::{Sketch, SketchEntity, SketchPlane};
use wasm_bindgen::prelude::*;

/// Stateful CADify engine exposed to the browser via WebAssembly.
#[wasm_bindgen]
pub struct CadEngine {
    doc: Document,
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
        Self { doc }
    }

    pub fn add_box(&mut self, name: &str, width: f32, height: f32, depth: f32, cx: f32, cy: f32, cz: f32) -> u32 {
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

    pub fn add_cylinder(&mut self, name: &str, radius: f32, height: f32, cx: f32, cy: f32, cz: f32) -> u32 {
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

    pub fn extrude_rect(&mut self, name: &str, width: f32, height: f32, depth: f32, offset: f32) -> u32 {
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

    pub fn get_document_json(&self) -> Result<String, JsValue> {
        document_to_json(&self.doc).map_err(|e| JsValue::from_str(&e.to_string()))
    }

    pub fn load_document_json(&mut self, raw: &str) -> Result<(), JsValue> {
        self.doc = document_from_json(raw).map_err(|e| JsValue::from_str(&e.to_string()))?;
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
