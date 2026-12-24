import * as THREE from "three";
import type { FeatureDef, FeaturePatchDef, LogicalFaceId, WorkplaneDef } from "./types/cad";

export interface ClassifiedFace {
  faceId: LogicalFaceId;
  label: string;
  canonicalNormal: THREE.Vector3;
}

function planeNormal(plane: WorkplaneDef): THREE.Vector3 {
  if (plane === "XY") return new THREE.Vector3(0, 0, 1);
  if (plane === "YZ") return new THREE.Vector3(1, 0, 0);
  return new THREE.Vector3(0, 1, 0); // XZ
}

function classifyDominantAxis(n: THREE.Vector3): ClassifiedFace {
  const ax = Math.abs(n.x);
  const ay = Math.abs(n.y);
  const az = Math.abs(n.z);

  if (ax >= ay && ax >= az) {
    return n.x >= 0
      ? { faceId: "+x", label: "Right (+X)", canonicalNormal: new THREE.Vector3(1, 0, 0) }
      : { faceId: "-x", label: "Left (-X)", canonicalNormal: new THREE.Vector3(-1, 0, 0) };
  }
  if (ay >= ax && ay >= az) {
    return n.y >= 0
      ? { faceId: "+y", label: "Top (+Y)", canonicalNormal: new THREE.Vector3(0, 1, 0) }
      : { faceId: "-y", label: "Bottom (-Y)", canonicalNormal: new THREE.Vector3(0, -1, 0) };
  }
  return n.z >= 0
    ? { faceId: "+z", label: "Front (+Z)", canonicalNormal: new THREE.Vector3(0, 0, 1) }
    : { faceId: "-z", label: "Back (-Z)", canonicalNormal: new THREE.Vector3(0, 0, -1) };
}

export function classifyFace(feature: FeatureDef, localNormal: THREE.Vector3): ClassifiedFace {
  const n = localNormal.clone().normalize();
  switch (feature.kind.type) {
    case "box":
    case "mesh":
    case "boolean":
    case "linearPattern":
    case "circularPattern":
    case "mirror":
      return classifyDominantAxis(n);

    case "revolve": {
      const axisVec =
        feature.kind.axis === "X"
          ? new THREE.Vector3(1, 0, 0)
          : feature.kind.axis === "Z"
            ? new THREE.Vector3(0, 0, 1)
            : new THREE.Vector3(0, 1, 0);
      const dot = n.dot(axisVec);
      if (dot > 0.72) {
        return { faceId: "top", label: "Revolve Top Cap", canonicalNormal: axisVec.clone() };
      }
      if (dot < -0.72) {
        return { faceId: "bottom", label: "Revolve Bottom Cap", canonicalNormal: axisVec.clone().negate() };
      }
      const radial = n.clone().addScaledVector(axisVec, -dot);
      if (radial.lengthSq() < 0.0001) radial.set(1, 0, 0);
      radial.normalize();
      return { faceId: "side", label: "Revolve Surface (Radius)", canonicalNormal: radial };
    }

    case "cylinder":
    case "cone": {
      if (n.y > 0.72) {
        return { faceId: "top", label: "Top Cap", canonicalNormal: new THREE.Vector3(0, 1, 0) };
      }
      if (n.y < -0.72) {
        return { faceId: "bottom", label: "Bottom Cap", canonicalNormal: new THREE.Vector3(0, -1, 0) };
      }
      const radial = new THREE.Vector3(n.x, 0, n.z);
      if (radial.lengthSq() < 0.0001) radial.set(1, 0, 0);
      radial.normalize();
      return { faceId: "side", label: "Side Wall (Radius)", canonicalNormal: radial };
    }

    case "sphere":
      return { faceId: "surface", label: "Sphere Surface (Radius)", canonicalNormal: n };

    case "extrude": {
      const pn = planeNormal(feature.kind.sketch.plane);
      const dot = n.dot(pn);
      const isCut = feature.kind.operation === "cut";
      if (dot > 0.75) {
        return { faceId: "top", label: isCut ? "Cut Top" : "Extrude Top", canonicalNormal: pn.clone() };
      }
      if (dot < -0.75) {
        return {
          faceId: "bottom",
          label: isCut ? "Cut Bottom" : "Extrude Bottom",
          canonicalNormal: pn.clone().negate(),
        };
      }
      if (feature.kind.sketch.profile.type === "rectangle") {
        return classifyDominantAxis(n);
      }
      const sideN = n.clone().addScaledVector(pn, -dot);
      if (sideN.lengthSq() < 0.0001) sideN.set(1, 0, 0);
      sideN.normalize();
      return { faceId: "side", label: "Side Wall (Radius)", canonicalNormal: sideN };
    }
  }
}

export interface FaceOverlayData {
  geometry: THREE.BufferGeometry;
  centroid: THREE.Vector3;
  normal: THREE.Vector3;
}

/**
 * Extracts all triangles belonging to `faceId` from `geom`, offsets them slightly along
 * their normal to avoid z-fighting, and returns their centroid + average normal in local space.
 */
export function buildFaceOverlayGeometry(
  geom: THREE.BufferGeometry,
  feature: FeatureDef,
  faceId: LogicalFaceId,
  preferredNormal?: THREE.Vector3
): FaceOverlayData | null {
  const posAttr = geom.getAttribute("position");
  if (!posAttr) return null;

  const indexAttr = geom.getIndex();
  const triCount = indexAttr ? indexAttr.count / 3 : posAttr.count / 3;

  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vC = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const triNormal = new THREE.Vector3();

  const outPositions: number[] = [];
  const centroid = new THREE.Vector3();
  const normalSum = new THREE.Vector3();
  let matchedTris = 0;

  for (let t = 0; t < triCount; t++) {
    const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
    const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
    const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;

    vA.fromBufferAttribute(posAttr, i0);
    vB.fromBufferAttribute(posAttr, i1);
    vC.fromBufferAttribute(posAttr, i2);

    ab.subVectors(vB, vA);
    ac.subVectors(vC, vA);
    triNormal.crossVectors(ab, ac);
    if (triNormal.lengthSq() < 1e-10) continue;
    triNormal.normalize();

    const classified = classifyFace(feature, triNormal);
    if (classified.faceId !== faceId) continue;

    const offset = 0.08;
    outPositions.push(
      vA.x + triNormal.x * offset,
      vA.y + triNormal.y * offset,
      vA.z + triNormal.z * offset,
      vB.x + triNormal.x * offset,
      vB.y + triNormal.y * offset,
      vB.z + triNormal.z * offset,
      vC.x + triNormal.x * offset,
      vC.y + triNormal.y * offset,
      vC.z + triNormal.z * offset
    );

    centroid.add(vA).add(vB).add(vC);
    normalSum.add(triNormal);
    matchedTris++;
  }

  if (matchedTris === 0) return null;

  centroid.divideScalar(matchedTris * 3);
  const overlayGeom = new THREE.BufferGeometry();
  overlayGeom.setAttribute("position", new THREE.Float32BufferAttribute(outPositions, 3));
  overlayGeom.computeVertexNormals();

  let finalNormal = normalSum.lengthSq() > 1e-6 ? normalSum.normalize() : new THREE.Vector3(0, 1, 0);
  if ((faceId === "side" || faceId === "surface") && preferredNormal && preferredNormal.lengthSq() > 1e-6) {
    finalNormal = preferredNormal.clone().normalize();
    // Place handle on the outer surface along preferredNormal instead of the hollow center
    geom.computeBoundingBox();
    const bb = geom.boundingBox;
    if (bb) {
      const size = bb.getSize(new THREE.Vector3());
      const r =
        faceId === "side"
          ? Math.max(size.x, size.z) * 0.5
          : Math.max(size.x, size.y, size.z) * 0.5;
      const boxCenter = bb.getCenter(new THREE.Vector3());
      centroid.copy(boxCenter).addScaledVector(finalNormal, r);
    }
  }

  return {
    geometry: overlayGeom,
    centroid,
    normal: finalNormal,
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function shiftPositionAlongLocalAxis(
  base: FeatureDef,
  localDir: THREE.Vector3,
  localShift: number
): [number, number, number] {
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(base.transform.rotation[0]),
    THREE.MathUtils.degToRad(base.transform.rotation[1]),
    THREE.MathUtils.degToRad(base.transform.rotation[2]),
    "XYZ"
  );
  const quat = new THREE.Quaternion().setFromEuler(euler);
  const scaledDir = new THREE.Vector3(
    localDir.x * base.transform.scale[0],
    localDir.y * base.transform.scale[1],
    localDir.z * base.transform.scale[2]
  ).applyQuaternion(quat);

  return [
    round2(base.transform.position[0] + scaledDir.x * localShift),
    round2(base.transform.position[1] + scaledDir.y * localShift),
    round2(base.transform.position[2] + scaledDir.z * localShift),
  ];
}

/**
 * Computes a parametric FeaturePatchDef for pushing/pulling `faceId` by `delta` mm
 * relative to `baseFeature`, keeping the opposite face anchored in place.
 */
export function applyFacePushPull(
  baseFeature: FeatureDef,
  faceId: LogicalFaceId,
  delta: number
): FeaturePatchDef | null {
  const MIN_DIM = 1;
  const kind = baseFeature.kind;

  if (kind.type === "box") {
    if (faceId === "+x" || faceId === "-x") {
      const nextW = round2(Math.max(MIN_DIM, kind.width + delta));
      const actualDelta = nextW - kind.width;
      const dir = new THREE.Vector3(faceId === "+x" ? 1 : -1, 0, 0);
      return {
        kind: { ...kind, width: nextW },
        transform: {
          ...baseFeature.transform,
          position: shiftPositionAlongLocalAxis(baseFeature, dir, actualDelta * 0.5),
        },
      };
    }
    if (faceId === "+y" || faceId === "-y") {
      const nextH = round2(Math.max(MIN_DIM, kind.height + delta));
      const actualDelta = nextH - kind.height;
      const dir = new THREE.Vector3(0, faceId === "+y" ? 1 : -1, 0);
      return {
        kind: { ...kind, height: nextH },
        transform: {
          ...baseFeature.transform,
          position: shiftPositionAlongLocalAxis(baseFeature, dir, actualDelta * 0.5),
        },
      };
    }
    if (faceId === "+z" || faceId === "-z") {
      const nextD = round2(Math.max(MIN_DIM, kind.depth + delta));
      const actualDelta = nextD - kind.depth;
      const dir = new THREE.Vector3(0, 0, faceId === "+z" ? 1 : -1);
      return {
        kind: { ...kind, depth: nextD },
        transform: {
          ...baseFeature.transform,
          position: shiftPositionAlongLocalAxis(baseFeature, dir, actualDelta * 0.5),
        },
      };
    }
  }

  if (kind.type === "cylinder") {
    if (faceId === "top" || faceId === "bottom") {
      const nextH = round2(Math.max(MIN_DIM, kind.height + delta));
      const actualDelta = nextH - kind.height;
      const dir = new THREE.Vector3(0, faceId === "top" ? 1 : -1, 0);
      return {
        kind: { ...kind, height: nextH },
        transform: {
          ...baseFeature.transform,
          position: shiftPositionAlongLocalAxis(baseFeature, dir, actualDelta * 0.5),
        },
      };
    }
    if (faceId === "side") {
      const nextR = round2(Math.max(MIN_DIM, kind.radius + delta));
      return { kind: { ...kind, radius: nextR } };
    }
  }

  if (kind.type === "cone") {
    if (faceId === "top" || faceId === "bottom") {
      const nextH = round2(Math.max(MIN_DIM, kind.height + delta));
      const actualDelta = nextH - kind.height;
      const dir = new THREE.Vector3(0, faceId === "top" ? 1 : -1, 0);
      return {
        kind: { ...kind, height: nextH },
        transform: {
          ...baseFeature.transform,
          position: shiftPositionAlongLocalAxis(baseFeature, dir, actualDelta * 0.5),
        },
      };
    }
    if (faceId === "side") {
      const nextBottom = round2(Math.max(MIN_DIM, kind.bottomRadius + delta));
      const nextTop = kind.topRadius > 0 ? round2(Math.max(0, kind.topRadius + delta)) : 0;
      return { kind: { ...kind, bottomRadius: nextBottom, topRadius: nextTop } };
    }
  }

  if (kind.type === "sphere") {
    const nextR = round2(Math.max(MIN_DIM, kind.radius + delta));
    return { kind: { ...kind, radius: nextR } };
  }

  if (kind.type === "extrude") {
    const pn = planeNormal(kind.sketch.plane);
    if (faceId === "top") {
      const nextDepth = round2(Math.max(MIN_DIM, kind.depth + delta));
      return { kind: { ...kind, depth: nextDepth } };
    }
    if (faceId === "bottom") {
      const nextDepth = round2(Math.max(MIN_DIM, kind.depth + delta));
      const actualDelta = nextDepth - kind.depth;
      return {
        kind: {
          ...kind,
          depth: nextDepth,
          sketch: { ...kind.sketch, offset: round2(kind.sketch.offset - actualDelta) },
        },
      };
    }
    if (kind.sketch.profile.type === "circle" && faceId === "side") {
      const nextR = round2(Math.max(MIN_DIM, kind.sketch.profile.radius + delta));
      return {
        kind: {
          ...kind,
          sketch: { ...kind.sketch, profile: { ...kind.sketch.profile, radius: nextR } },
        },
      };
    }
    if (kind.sketch.profile.type === "rectangle") {
      const isX = faceId === "+x" || faceId === "-x";
      const isZ = faceId === "+z" || faceId === "-z";
      const isY = faceId === "+y" || faceId === "-y";
      const plane = kind.sketch.plane;

      // Map world axis to sketch (width, height)
      const editWidth = (plane === "XZ" && isX) || (plane === "XY" && isX) || (plane === "YZ" && isY);
      const editHeight = (plane === "XZ" && isZ) || (plane === "XY" && isY) || (plane === "YZ" && isZ);

      if (editWidth) {
        const nextW = round2(Math.max(MIN_DIM, kind.sketch.profile.width + delta));
        const actualDelta = nextW - kind.sketch.profile.width;
        const dir =
          faceId === "+x" ? new THREE.Vector3(1, 0, 0)
            : faceId === "-x" ? new THREE.Vector3(-1, 0, 0)
              : faceId === "+y" ? new THREE.Vector3(0, 1, 0)
                : new THREE.Vector3(0, -1, 0);
        return {
          kind: {
            ...kind,
            sketch: { ...kind.sketch, profile: { ...kind.sketch.profile, width: nextW } },
          },
          transform: {
            ...baseFeature.transform,
            position: shiftPositionAlongLocalAxis(baseFeature, dir, actualDelta * 0.5),
          },
        };
      }
      if (editHeight) {
        const nextH = round2(Math.max(MIN_DIM, kind.sketch.profile.height + delta));
        const actualDelta = nextH - kind.sketch.profile.height;
        const dir =
          faceId === "+z" ? new THREE.Vector3(0, 0, 1)
            : faceId === "-z" ? new THREE.Vector3(0, 0, -1)
              : faceId === "+y" ? new THREE.Vector3(0, 1, 0)
                : new THREE.Vector3(0, -1, 0);
        return {
          kind: {
            ...kind,
            sketch: { ...kind.sketch, profile: { ...kind.sketch.profile, height: nextH } },
          },
          transform: {
            ...baseFeature.transform,
            position: shiftPositionAlongLocalAxis(baseFeature, dir, actualDelta * 0.5),
          },
        };
      }
    }
    void pn;
  }

  if (kind.type === "revolve") {
    if (faceId === "side" || faceId === "surface") {
      const nextProfile: Array<[number, number]> = kind.profile.map(([r, y]) => [
        r > 0.01 ? round2(Math.max(MIN_DIM, r + delta)) : r,
        y,
      ]);
      return { kind: { ...kind, profile: nextProfile } };
    }
    if (faceId === "top" || faceId === "bottom") {
      const scaleFactor = Math.max(0.1, 1 + delta / 30);
      const nextScale: [number, number, number] = [...baseFeature.transform.scale];
      const axisIdx = kind.axis === "X" ? 0 : kind.axis === "Z" ? 2 : 1;
      nextScale[axisIdx] = round2(baseFeature.transform.scale[axisIdx] * scaleFactor);
      return {
        transform: { ...baseFeature.transform, scale: nextScale },
      };
    }
  }

  if (
    kind.type === "mesh" ||
    kind.type === "boolean" ||
    kind.type === "linearPattern" ||
    kind.type === "circularPattern" ||
    kind.type === "mirror"
  ) {
    const scaleFactor = Math.max(0.1, 1 + delta / 30);
    const nextScale: [number, number, number] = [...baseFeature.transform.scale];
    if (faceId === "+x" || faceId === "-x") nextScale[0] = round2(baseFeature.transform.scale[0] * scaleFactor);
    if (faceId === "+y" || faceId === "-y") nextScale[1] = round2(baseFeature.transform.scale[1] * scaleFactor);
    if (faceId === "+z" || faceId === "-z") nextScale[2] = round2(baseFeature.transform.scale[2] * scaleFactor);
    return {
      transform: { ...baseFeature.transform, scale: nextScale },
    };
  }

  return null;
}

/**
 * Projects a mouse ray onto a 3D axis line (origin + t * axisDir) and returns `t`.
 */
export function projectRayOntoAxis(
  ray: THREE.Ray,
  axisOrigin: THREE.Vector3,
  axisDir: THREE.Vector3
): number {
  const u = axisDir.clone().normalize();
  const v = ray.direction.clone().normalize();
  const w0 = axisOrigin.clone().sub(ray.origin);
  const b = u.dot(v);
  const d = u.dot(w0);
  const e = v.dot(w0);
  const denom = 1 - b * b;
  if (Math.abs(denom) < 1e-5) return 0;
  return (b * e - d) / denom;
}
