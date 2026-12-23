use glam::Vec2;
use serde::{Deserialize, Serialize};

pub type EntityId = u32;

/// 2D sketch plane orientation in 3D space.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
pub enum SketchPlane {
    XY,
    XZ,
    YZ,
}

/// 2D geometric primitives inside a sketch.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum SketchEntity {
    Point {
        id: EntityId,
        position: [f32; 2],
    },
    Line {
        id: EntityId,
        start: [f32; 2],
        end: [f32; 2],
    },
    Rectangle {
        id: EntityId,
        center: [f32; 2],
        width: f32,
        height: f32,
    },
    Circle {
        id: EntityId,
        center: [f32; 2],
        radius: f32,
    },
}

/// Geometric and dimensional constraints for the 2D constraint solver.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum Constraint {
    Horizontal { entity: EntityId },
    Vertical { entity: EntityId },
    Coincident { a: EntityId, b: EntityId },
    Distance { a: EntityId, b: EntityId, value: f32 },
    Radius { entity: EntityId, value: f32 },
}

/// A parametric 2D sketch living on a workplane.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sketch {
    pub plane: SketchPlane,
    pub offset: f32,
    pub entities: Vec<SketchEntity>,
    pub constraints: Vec<Constraint>,
}

impl Sketch {
    pub fn new(plane: SketchPlane, offset: f32) -> Self {
        Self {
            plane,
            offset,
            entities: Vec::new(),
            constraints: Vec::new(),
        }
    }

    /// Samples closed 2D profiles from the sketch into ordered counter-clockwise loops
    /// suitable for extrusion or revolution in `cad-kernel`.
    pub fn extract_profiles(&self, circle_segments: usize) -> Vec<Vec<Vec2>> {
        let mut profiles = Vec::new();
        for entity in &self.entities {
            match *entity {
                SketchEntity::Rectangle {
                    center,
                    width,
                    height,
                } => {
                    let hw = width * 0.5;
                    let hh = height * 0.5;
                    let cx = center[0];
                    let cy = center[1];
                    profiles.push(vec![
                        Vec2::new(cx - hw, cy - hh),
                        Vec2::new(cx + hw, cy - hh),
                        Vec2::new(cx + hw, cy + hh),
                        Vec2::new(cx - hw, cy + hh),
                    ]);
                }
                SketchEntity::Circle { center, radius } => {
                    let segs = circle_segments.max(12);
                    let mut loop_pts = Vec::with_capacity(segs);
                    for i in 0..segs {
                        let angle = (i as f32 / segs as f32) * std::f32::consts::TAU;
                        loop_pts.push(Vec2::new(
                            center[0] + radius * angle.cos(),
                            center[1] + radius * angle.sin(),
                        ));
                    }
                    profiles.push(loop_pts);
                }
                _ => {}
            }
        }
        profiles
    }
}
