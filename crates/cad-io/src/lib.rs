use cad_kernel::{BodyMesh, Document};
use std::fmt::Write;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum IoError {
    #[error("serialization error: {0}")]
    Serde(#[from] serde_json::Error),
}

pub fn document_to_json(doc: &Document) -> Result<String, IoError> {
    Ok(serde_json::to_string_pretty(doc)?)
}

pub fn document_from_json(raw: &str) -> Result<Document, IoError> {
    Ok(serde_json::from_str(raw)?)
}

/// Exports tessellated CAD bodies as ASCII STL.
pub fn export_ascii_stl(name: &str, bodies: &[BodyMesh]) -> String {
    let mut out = String::new();
    let _ = writeln!(out, "solid {}", name.replace(' ', "_"));

    for body in bodies {
        let m = &body.mesh;
        for tri in m.indices.chunks_exact(3) {
            let (i0, i1, i2) = (tri[0] as usize * 3, tri[1] as usize * 3, tri[2] as usize * 3);
            let nx = m.normals[i0];
            let ny = m.normals[i0 + 1];
            let nz = m.normals[i0 + 2];

            let _ = writeln!(out, "  facet normal {nx:.6} {ny:.6} {nz:.6}");
            let _ = writeln!(out, "    outer loop");
            for idx in [i0, i1, i2] {
                let _ = writeln!(
                    out,
                    "      vertex {:.6} {:.6} {:.6}",
                    m.positions[idx],
                    m.positions[idx + 1],
                    m.positions[idx + 2]
                );
            }
            let _ = writeln!(out, "    endloop");
            let _ = writeln!(out, "  endfacet");
        }
    }

    let _ = writeln!(out, "endsolid {}", name.replace(' ', "_"));
    out
}

/// Exports tessellated CAD bodies as Wavefront OBJ.
pub fn export_obj(bodies: &[BodyMesh]) -> String {
    let mut out = String::from("# Exported by CADify\n");
    let mut vertex_offset: u32 = 1;

    for body in bodies {
        let _ = writeln!(out, "o {}", body.name.replace(' ', "_"));
        let m = &body.mesh;
        for pos in m.positions.chunks_exact(3) {
            let _ = writeln!(out, "v {:.6} {:.6} {:.6}", pos[0], pos[1], pos[2]);
        }
        for norm in m.normals.chunks_exact(3) {
            let _ = writeln!(out, "vn {:.6} {:.6} {:.6}", norm[0], norm[1], norm[2]);
        }
        for tri in m.indices.chunks_exact(3) {
            let a = tri[0] + vertex_offset;
            let b = tri[1] + vertex_offset;
            let c = tri[2] + vertex_offset;
            let _ = writeln!(out, "f {a}//{a} {b}//{b} {c}//{c}");
        }
        vertex_offset += (m.positions.len() / 3) as u32;
    }

    out
}
