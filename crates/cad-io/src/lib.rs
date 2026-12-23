use cad_kernel::{BodyMesh, Document, TriangleMesh};
use std::fmt::Write;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum IoError {
    #[error("serialization error: {0}")]
    Serde(#[from] serde_json::Error),
    #[error("invalid mesh format: {0}")]
    InvalidFormat(String),
}

pub fn document_to_json(doc: &Document) -> Result<String, IoError> {
    Ok(serde_json::to_string_pretty(doc)?)
}

pub fn document_from_json(raw: &str) -> Result<Document, IoError> {
    let mut doc: Document = serde_json::from_str(raw)?;
    doc.reconcile_next_id();
    Ok(doc)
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

fn compute_face_normal(a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> [f32; 3] {
    let ux = b[0] - a[0];
    let uy = b[1] - a[1];
    let uz = b[2] - a[2];
    let vx = c[0] - a[0];
    let vy = c[1] - a[1];
    let vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    let len = (nx * nx + ny * ny + nz * nz).sqrt();
    if len > 1e-12 {
        [nx / len, ny / len, nz / len]
    } else {
        [0.0, 1.0, 0.0]
    }
}

fn normalize_or_fallback(n: [f32; 3], a: [f32; 3], b: [f32; 3], c: [f32; 3]) -> [f32; 3] {
    let len_sq = n[0] * n[0] + n[1] * n[1] + n[2] * n[2];
    if len_sq > 1e-12 && len_sq.is_finite() {
        let inv = len_sq.sqrt().recip();
        [n[0] * inv, n[1] * inv, n[2] * inv]
    } else {
        compute_face_normal(a, b, c)
    }
}

fn read_le_f32(bytes: &[u8]) -> f32 {
    f32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]])
}

fn push_triangle(
    mesh: &mut TriangleMesh,
    a: [f32; 3],
    b: [f32; 3],
    c: [f32; 3],
    na: [f32; 3],
    nb: [f32; 3],
    nc: [f32; 3],
) {
    let base = (mesh.positions.len() / 3) as u32;
    mesh.positions.extend_from_slice(&a);
    mesh.positions.extend_from_slice(&b);
    mesh.positions.extend_from_slice(&c);
    mesh.normals.extend_from_slice(&na);
    mesh.normals.extend_from_slice(&nb);
    mesh.normals.extend_from_slice(&nc);
    mesh.indices.extend_from_slice(&[base, base + 1, base + 2]);
    mesh.face_ids.push(0);
}

fn parse_ascii_stl(raw: &str) -> Result<TriangleMesh, IoError> {
    let mut mesh = TriangleMesh::default();
    let mut current_normal: Option<[f32; 3]> = None;
    let mut verts: Vec<[f32; 3]> = Vec::with_capacity(3);

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let Some(head) = parts.next() else {
            continue;
        };

        if head.eq_ignore_ascii_case("facet") {
            verts.clear();
            current_normal = None;
            if let Some(next_tok) = parts.next() {
                if next_tok.eq_ignore_ascii_case("normal") {
                    if let (Some(x), Some(y), Some(z)) = (parts.next(), parts.next(), parts.next())
                    {
                        if let (Ok(nx), Ok(ny), Ok(nz)) =
                            (x.parse::<f32>(), y.parse::<f32>(), z.parse::<f32>())
                        {
                            current_normal = Some([nx, ny, nz]);
                        }
                    }
                }
            }
        } else if head.eq_ignore_ascii_case("vertex") {
            let (Some(x), Some(y), Some(z)) = (parts.next(), parts.next(), parts.next()) else {
                return Err(IoError::InvalidFormat(
                    "malformed vertex line in ASCII STL".into(),
                ));
            };
            let (Ok(vx), Ok(vy), Ok(vz)) = (x.parse::<f32>(), y.parse::<f32>(), z.parse::<f32>())
            else {
                return Err(IoError::InvalidFormat(
                    "invalid float in ASCII STL vertex".into(),
                ));
            };
            verts.push([vx, vy, vz]);
        } else if head.eq_ignore_ascii_case("endfacet") {
            if verts.len() >= 3 {
                let a = verts[0];
                for i in 1..(verts.len() - 1) {
                    let b = verts[i];
                    let c = verts[i + 1];
                    let n = match current_normal {
                        Some(raw_n) => normalize_or_fallback(raw_n, a, b, c),
                        None => compute_face_normal(a, b, c),
                    };
                    push_triangle(&mut mesh, a, b, c, n, n, n);
                }
            }
            verts.clear();
            current_normal = None;
        }
    }

    if mesh.indices.is_empty() {
        return Err(IoError::InvalidFormat(
            "ASCII STL contains no triangles".into(),
        ));
    }

    Ok(mesh)
}

fn parse_binary_stl(bytes: &[u8]) -> Result<TriangleMesh, IoError> {
    if bytes.len() < 84 {
        return Err(IoError::InvalidFormat(
            "binary STL is shorter than 84-byte header".into(),
        ));
    }

    let tri_count = u32::from_le_bytes([bytes[80], bytes[81], bytes[82], bytes[83]]) as usize;
    let data_bytes = tri_count
        .checked_mul(50)
        .and_then(|n| n.checked_add(84))
        .ok_or_else(|| IoError::InvalidFormat("binary STL triangle count overflow".into()))?;

    if bytes.len() < data_bytes {
        return Err(IoError::InvalidFormat(format!(
            "binary STL truncated: expected at least {data_bytes} bytes, got {}",
            bytes.len()
        )));
    }

    if tri_count == 0 {
        return Err(IoError::InvalidFormat(
            "binary STL contains no triangles".into(),
        ));
    }

    let mut mesh = TriangleMesh {
        positions: Vec::with_capacity(tri_count * 9),
        normals: Vec::with_capacity(tri_count * 9),
        indices: Vec::with_capacity(tri_count * 3),
        face_ids: Vec::with_capacity(tri_count),
    };

    for i in 0..tri_count {
        let offset = 84 + i * 50;
        let raw_n = [
            read_le_f32(&bytes[offset..offset + 4]),
            read_le_f32(&bytes[offset + 4..offset + 8]),
            read_le_f32(&bytes[offset + 8..offset + 12]),
        ];
        let a = [
            read_le_f32(&bytes[offset + 12..offset + 16]),
            read_le_f32(&bytes[offset + 16..offset + 20]),
            read_le_f32(&bytes[offset + 20..offset + 24]),
        ];
        let b = [
            read_le_f32(&bytes[offset + 24..offset + 28]),
            read_le_f32(&bytes[offset + 28..offset + 32]),
            read_le_f32(&bytes[offset + 32..offset + 36]),
        ];
        let c = [
            read_le_f32(&bytes[offset + 36..offset + 40]),
            read_le_f32(&bytes[offset + 40..offset + 44]),
            read_le_f32(&bytes[offset + 44..offset + 48]),
        ];
        let n = normalize_or_fallback(raw_n, a, b, c);
        push_triangle(&mut mesh, a, b, c, n, n, n);
    }

    Ok(mesh)
}

/// Imports an ASCII or binary STL byte buffer into a `TriangleMesh`.
pub fn import_stl(bytes: &[u8]) -> Result<TriangleMesh, IoError> {
    if bytes.is_empty() {
        return Err(IoError::InvalidFormat("empty STL buffer".into()));
    }

    if let Ok(text) = std::str::from_utf8(bytes) {
        let trimmed = text.trim_start();
        if trimmed
            .as_bytes()
            .get(..5)
            .map_or(false, |b| b.eq_ignore_ascii_case(b"solid"))
            && text.contains("facet")
            && text.contains("vertex")
        {
            if let Ok(mesh) = parse_ascii_stl(text) {
                return Ok(mesh);
            }
        }
    }

    parse_binary_stl(bytes)
}

fn resolve_obj_index(raw: i64, len: usize) -> Option<usize> {
    if raw > 0 {
        let idx = (raw as usize).checked_sub(1)?;
        if idx < len {
            Some(idx)
        } else {
            None
        }
    } else if raw < 0 {
        let offset = usize::try_from(raw.unsigned_abs()).ok()?;
        len.checked_sub(offset)
    } else {
        None
    }
}

/// Imports a Wavefront OBJ string (`v`, `vn`, `f` with fan triangulation for quads/n-gons).
pub fn import_obj(raw: &str) -> Result<TriangleMesh, IoError> {
    let mut positions: Vec<[f32; 3]> = Vec::new();
    let mut normals: Vec<[f32; 3]> = Vec::new();
    let mut mesh = TriangleMesh::default();

    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }

        let mut parts = trimmed.split_whitespace();
        let Some(head) = parts.next() else {
            continue;
        };

        match head {
            "v" => {
                let (Some(x), Some(y), Some(z)) = (parts.next(), parts.next(), parts.next()) else {
                    continue;
                };
                if let (Ok(px), Ok(py), Ok(pz)) =
                    (x.parse::<f32>(), y.parse::<f32>(), z.parse::<f32>())
                {
                    positions.push([px, py, pz]);
                }
            }
            "vn" => {
                let (Some(x), Some(y), Some(z)) = (parts.next(), parts.next(), parts.next()) else {
                    continue;
                };
                if let (Ok(nx), Ok(ny), Ok(nz)) =
                    (x.parse::<f32>(), y.parse::<f32>(), z.parse::<f32>())
                {
                    normals.push([nx, ny, nz]);
                }
            }
            "f" => {
                let mut face_verts: Vec<(usize, Option<usize>)> = Vec::new();
                for token in parts {
                    let mut comps = token.split('/');
                    let Some(v_str) = comps.next() else {
                        continue;
                    };
                    let Ok(v_raw) = v_str.parse::<i64>() else {
                        continue;
                    };
                    let Some(v_idx) = resolve_obj_index(v_raw, positions.len()) else {
                        continue;
                    };

                    // Skip optional vt, read optional vn
                    let _vt = comps.next();
                    let vn_idx = comps
                        .next()
                        .filter(|s| !s.is_empty())
                        .and_then(|s| s.parse::<i64>().ok())
                        .and_then(|n_raw| resolve_obj_index(n_raw, normals.len()));

                    face_verts.push((v_idx, vn_idx));
                }

                if face_verts.len() < 3 {
                    continue;
                }

                let (i0, n0_opt) = face_verts[0];
                let p0 = positions[i0];

                for i in 1..(face_verts.len() - 1) {
                    let (i1, n1_opt) = face_verts[i];
                    let (i2, n2_opt) = face_verts[i + 1];
                    let p1 = positions[i1];
                    let p2 = positions[i2];

                    let fallback = compute_face_normal(p0, p1, p2);
                    let na = n0_opt.map(|idx| normals[idx]).unwrap_or(fallback);
                    let nb = n1_opt.map(|idx| normals[idx]).unwrap_or(fallback);
                    let nc = n2_opt.map(|idx| normals[idx]).unwrap_or(fallback);

                    push_triangle(&mut mesh, p0, p1, p2, na, nb, nc);
                }
            }
            _ => {}
        }
    }

    if mesh.indices.is_empty() {
        return Err(IoError::InvalidFormat("OBJ contains no valid faces".into()));
    }

    Ok(mesh)
}
