import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type {
  BodyMeshData,
  CameraPreset,
  FeatureDef,
  GizmoMode,
  MaterialDef,
  TransformDef,
} from "../types/cad";

interface ViewportProps {
  bodies: BodyMeshData[];
  features: FeatureDef[];
  materials: MaterialDef[];
  selectedFeatureId: number | null;
  gizmoMode: GizmoMode;
  snapEnabled: boolean;
  renderMode: boolean;
  showEdges: boolean;
  exposure: number;
  onSelectFeature: (id: number | null) => void;
  onTransformStart: () => void;
  onTransformChange: (featureId: number, transform: TransformDef) => void;
  onCaptureReady: (captureFn: () => string) => void;
  onCameraActionsReady?: (applyPreset: (preset: CameraPreset) => void) => void;
}

export function Viewport({
  bodies,
  features,
  materials,
  selectedFeatureId,
  gizmoMode,
  snapEnabled,
  renderMode,
  showEdges,
  exposure,
  onSelectFeature,
  onTransformStart,
  onTransformChange,
  onCaptureReady,
  onCameraActionsReady,
}: ViewportProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const orbitRef = useRef<OrbitControls | null>(null);
  const transformRef = useRef<TransformControls | null>(null);
  const gizmoHelperRef = useRef<THREE.Object3D | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const meshMapRef = useRef<Map<number, THREE.Mesh>>(new Map());
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const axesRef = useRef<THREE.AxesHelper | null>(null);

  const isGizmoDraggingRef = useRef(false);
  const justFinishedDragRef = useRef(false);
  const hoveredIdRef = useRef<number | null>(null);

  // Latest-value refs for event handlers inside mount effect
  const selectedIdRef = useRef<number | null>(selectedFeatureId);
  const renderModeRef = useRef<boolean>(renderMode);
  const onSelectRef = useRef(onSelectFeature);
  const onTransformStartRef = useRef(onTransformStart);
  const onTransformChangeRef = useRef(onTransformChange);

  selectedIdRef.current = selectedFeatureId;
  renderModeRef.current = renderMode;
  onSelectRef.current = onSelectFeature;
  onTransformStartRef.current = onTransformStart;
  onTransformChangeRef.current = onTransformChange;

  const [viewportError, setViewportError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const applyCameraPreset = useCallback((preset: CameraPreset) => {
    const camera = cameraRef.current;
    const controls = orbitRef.current;
    const group = groupRef.current;
    if (!camera || !controls) return;

    const targetBox = new THREE.Box3();
    const selId = selectedIdRef.current;
    const selectedMesh = selId !== null ? meshMapRef.current.get(selId) : undefined;

    if (preset === "fit" && selectedMesh) {
      targetBox.setFromObject(selectedMesh);
    } else if (group && group.children.length > 0) {
      targetBox.setFromObject(group);
    }

    const hasBounds = !targetBox.isEmpty();
    const center = hasBounds ? targetBox.getCenter(new THREE.Vector3()) : new THREE.Vector3(0, 10, 0);
    const size = hasBounds ? targetBox.getSize(new THREE.Vector3()) : new THREE.Vector3(60, 30, 60);
    const maxDim = Math.max(size.x, size.y, size.z, 24);
    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    const dist = Math.max((maxDim / (2 * Math.tan(fovRad / 2))) * 1.55, 45);

    if (preset === "fit") {
      const dir = camera.position.clone().sub(controls.target);
      if (dir.lengthSq() < 0.0001) {
        dir.set(1, 0.75, 1);
      }
      dir.normalize();
      camera.position.copy(center).addScaledVector(dir, dist);
    } else if (preset === "iso") {
      camera.position.set(center.x + dist * 0.72, center.y + dist * 0.58, center.z + dist * 0.78);
    } else if (preset === "top") {
      camera.position.set(center.x, center.y + dist * 1.15, center.z + 0.01);
    } else if (preset === "front") {
      camera.position.set(center.x, center.y, center.z + dist * 1.15);
    } else if (preset === "right") {
      camera.position.set(center.x + dist * 1.15, center.y, center.z);
    }

    controls.target.copy(center);
    camera.lookAt(center);
    controls.update();
  }, []);

  useEffect(() => {
    onCameraActionsReady?.(applyCameraPreset);
  }, [applyCameraPreset, onCameraActionsReady]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    setViewportError(null);

    const scene = new THREE.Scene();
    scene.background = null;
    sceneRef.current = scene;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 2500);
    camera.position.set(85, 65, 95);
    cameraRef.current = camera;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "WebGL is not available in this browser.";
      console.error("[CADify Viewport] Failed to initialize WebGLRenderer:", err);
      setViewportError(`3D WebGL viewport unavailable: ${msg}`);
      onCaptureReady(() => "");
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.setClearColor(0x000000, 0);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = exposure;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    let pmrem: THREE.PMREMGenerator | null = null;
    let envTex: THREE.Texture | null = null;
    try {
      pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envTex = pmrem.fromScene(roomEnv, 0.04).texture;
      scene.environment = envTex;
      roomEnv.dispose();
    } catch (err) {
      console.warn("[CADify Viewport] PMREM/RoomEnvironment unavailable, using direct studio lights:", err);
      pmrem?.dispose();
      pmrem = null;
      envTex = null;
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 10, 0);
    orbitRef.current = controls;

    // TransformControls (Three.js 0.172+: add getHelper() to scene, NOT TransformControls itself)
    const transformControls = new TransformControls(camera, renderer.domElement);
    transformControls.setSize(0.85);
    const gizmoHelper = transformControls.getHelper();
    gizmoHelper.visible = false;
    scene.add(gizmoHelper);
    transformRef.current = transformControls;
    gizmoHelperRef.current = gizmoHelper;

    const onDraggingChanged = (event: { value: unknown }) => {
      const dragging = Boolean(event.value);
      controls.enabled = !dragging;
      isGizmoDraggingRef.current = dragging;
      if (dragging) {
        onTransformStartRef.current();
      } else {
        justFinishedDragRef.current = true;
        window.setTimeout(() => {
          justFinishedDragRef.current = false;
        }, 60);
      }
    };

    const onObjectChange = () => {
      if (!isGizmoDraggingRef.current) return;
      const obj = transformControls.object;
      if (!obj) return;
      const featureId = obj.userData.featureId as number | undefined;
      if (typeof featureId !== "number") return;
      const round2 = (n: number) => Math.round(n * 100) / 100;
      const nextTransform: TransformDef = {
        position: [round2(obj.position.x), round2(obj.position.y), round2(obj.position.z)],
        rotation: [
          round2(THREE.MathUtils.radToDeg(obj.rotation.x)),
          round2(THREE.MathUtils.radToDeg(obj.rotation.y)),
          round2(THREE.MathUtils.radToDeg(obj.rotation.z)),
        ],
        scale: [
          round2(Math.max(0.01, obj.scale.x)),
          round2(Math.max(0.01, obj.scale.y)),
          round2(Math.max(0.01, obj.scale.z)),
        ],
      };
      onTransformChangeRef.current(featureId, nextTransform);
    };

    transformControls.addEventListener("dragging-changed", onDraggingChanged);
    transformControls.addEventListener("objectChange", onObjectChange);

    // Studio three-point lighting
    const hemi = new THREE.HemisphereLight(0xe2e8f0, 0x1e293b, 0.85);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
    keyLight.position.set(80, 120, 70);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x93c5fd, 0.9);
    rimLight.position.set(-90, 50, -80);
    scene.add(rimLight);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.ShadowMaterial({ opacity: 0.25 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    const grid = new THREE.GridHelper(200, 20, 0x334155, 0x1e293b);
    gridRef.current = grid;
    scene.add(grid);

    const axes = new THREE.AxesHelper(24);
    axesRef.current = axes;
    scene.add(axes);

    const bodiesGroup = new THREE.Group();
    groupRef.current = bodiesGroup;
    scene.add(bodiesGroup);

    // Raycaster for 3D click-to-select & hover highlight
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downPos: { x: number; y: number } | null = null;

    const getHitMesh = (clientX: number, clientY: number): THREE.Mesh | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const meshes = Array.from(meshMapRef.current.values());
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length > 0 && hits[0].object instanceof THREE.Mesh) {
        return hits[0].object;
      }
      return null;
    };

    const setHoveredMesh = (nextId: number | null) => {
      const prevId = hoveredIdRef.current;
      if (prevId === nextId) return;
      hoveredIdRef.current = nextId;

      const updateHighlight = (id: number | null) => {
        if (id === null) return;
        const mesh = meshMapRef.current.get(id);
        if (!mesh || !(mesh.material instanceof THREE.MeshStandardMaterial)) return;
        const isSelected = !renderModeRef.current && selectedIdRef.current === id;
        const isHovered = !renderModeRef.current && hoveredIdRef.current === id;
        if (isSelected) {
          mesh.material.emissive.set("#1d4ed8");
          mesh.material.emissiveIntensity = 0.22;
        } else if (isHovered) {
          mesh.material.emissive.set("#38bdf8");
          mesh.material.emissiveIntensity = 0.1;
        } else {
          mesh.material.emissive.set("#000000");
          mesh.material.emissiveIntensity = 0;
        }
      };

      updateHighlight(prevId);
      updateHighlight(nextId);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      downPos = { x: e.clientX, y: e.clientY };
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0 || !downPos) return;
      const dx = e.clientX - downPos.x;
      const dy = e.clientY - downPos.y;
      downPos = null;

      if (Math.hypot(dx, dy) >= 4) return;
      if (isGizmoDraggingRef.current || justFinishedDragRef.current) return;
      if (renderModeRef.current) return;

      const hit = getHitMesh(e.clientX, e.clientY);
      if (hit && typeof hit.userData.featureId === "number") {
        onSelectRef.current(hit.userData.featureId);
      } else {
        onSelectRef.current(null);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isGizmoDraggingRef.current || renderModeRef.current) {
        setHoveredMesh(null);
        renderer.domElement.style.cursor = isGizmoDraggingRef.current ? "grabbing" : "grab";
        return;
      }
      const hit = getHitMesh(e.clientX, e.clientY);
      const hitId = hit && typeof hit.userData.featureId === "number" ? hit.userData.featureId : null;
      setHoveredMesh(hitId);
      renderer.domElement.style.cursor = hitId !== null ? "pointer" : "grab";
    };

    const onPointerLeave = () => {
      setHoveredMesh(null);
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    renderer.domElement.addEventListener("pointerup", onPointerUp);
    renderer.domElement.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("pointerleave", onPointerLeave);

    onCaptureReady(() => {
      try {
        const prevGizmoVis = gizmoHelper.visible;
        gizmoHelper.visible = false;
        renderer.render(scene, camera);
        const url = renderer.domElement.toDataURL("image/png");
        gizmoHelper.visible = prevGizmoVis;
        return url;
      } catch (err) {
        console.error("[CADify Viewport] Failed to capture render:", err);
        return "";
      }
    });

    const onResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const resizeObserver =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(onResize) : null;
    resizeObserver?.observe(container);
    window.addEventListener("resize", onResize);

    let raf = 0;
    let isContextLost = false;

    const handleContextLost = (event: Event) => {
      event.preventDefault();
      isContextLost = true;
      cancelAnimationFrame(raf);
      renderer.domElement.style.visibility = "hidden";
      setViewportError("WebGL graphics context was lost. Click Retry to restore the 3D viewport.");
    };

    const handleContextRestored = () => {
      isContextLost = false;
      renderer.domElement.style.visibility = "visible";
      setViewportError(null);
      animate();
    };

    renderer.domElement.addEventListener("webglcontextlost", handleContextLost, false);
    renderer.domElement.addEventListener("webglcontextrestored", handleContextRestored, false);

    const animate = () => {
      if (isContextLost) return;
      raf = requestAnimationFrame(animate);
      try {
        controls.update();
        renderer.render(scene, camera);
      } catch (err) {
        cancelAnimationFrame(raf);
        renderer.domElement.style.visibility = "hidden";
        const msg = err instanceof Error ? err.message : "Render loop failed";
        console.error("[CADify Viewport] Render error:", err);
        setViewportError(`3D rendering error: ${msg}`);
      }
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      resizeObserver?.disconnect();
      window.removeEventListener("resize", onResize);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      renderer.domElement.removeEventListener("pointerup", onPointerUp);
      renderer.domElement.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
      renderer.domElement.removeEventListener("webglcontextlost", handleContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", handleContextRestored);
      transformControls.removeEventListener("dragging-changed", onDraggingChanged);
      transformControls.removeEventListener("objectChange", onObjectChange);
      transformControls.detach();
      scene.remove(gizmoHelper);
      transformControls.dispose();
      controls.dispose();
      envTex?.dispose();
      pmrem?.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      meshMapRef.current.clear();
      rendererRef.current = null;
      sceneRef.current = null;
      cameraRef.current = null;
      orbitRef.current = null;
      transformRef.current = null;
      gizmoHelperRef.current = null;
      groupRef.current = null;
      gridRef.current = null;
      axesRef.current = null;
    };
  }, [onCaptureReady, retryCount]);

  // Sync exposure & studio visibility
  useEffect(() => {
    if (rendererRef.current) {
      rendererRef.current.toneMappingExposure = exposure;
    }
    if (gridRef.current) gridRef.current.visible = !renderMode;
    if (axesRef.current) axesRef.current.visible = !renderMode;
  }, [renderMode, exposure]);

  // Rebuild geometry meshes only when tessellated bodies, edges, or renderMode change
  useEffect(() => {
    const group = groupRef.current;
    const tc = transformRef.current;
    if (!group) return;

    tc?.detach();
    meshMapRef.current.clear();

    while (group.children.length > 0) {
      const child = group.children.pop()!;
      if (child instanceof THREE.Mesh) {
        for (const sub of child.children) {
          if (sub instanceof THREE.LineSegments) {
            sub.geometry.dispose();
            (sub.material as THREE.Material).dispose();
          }
        }
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    }

    for (const body of bodies) {
      try {
        const geom = new THREE.BufferGeometry();
        geom.setAttribute("position", new THREE.Float32BufferAttribute(body.mesh.positions, 3));
        geom.setAttribute("normal", new THREE.Float32BufferAttribute(body.mesh.normals, 3));
        geom.setIndex(body.mesh.indices);

        const mat = new THREE.MeshStandardMaterial({
          color: new THREE.Color("#c8d0da"),
          metalness: 0.7,
          roughness: 0.3,
        });

        const mesh = new THREE.Mesh(geom, mat);
        mesh.userData.featureId = body.featureId;
        mesh.castShadow = true;
        mesh.receiveShadow = true;

        // Apply initial transform
        mesh.position.set(
          body.transform.position[0],
          body.transform.position[1],
          body.transform.position[2]
        );
        mesh.rotation.set(
          THREE.MathUtils.degToRad(body.transform.rotation[0]),
          THREE.MathUtils.degToRad(body.transform.rotation[1]),
          THREE.MathUtils.degToRad(body.transform.rotation[2]),
          "XYZ"
        );
        mesh.scale.set(body.transform.scale[0], body.transform.scale[1], body.transform.scale[2]);

        if (showEdges && !renderMode) {
          const edges = new THREE.EdgesGeometry(geom, 24);
          const line = new THREE.LineSegments(
            edges,
            new THREE.LineBasicMaterial({ color: 0x0f172a, opacity: 0.65, transparent: true })
          );
          line.userData.isEdgeOverlay = true;
          mesh.add(line);
        }

        group.add(mesh);
        meshMapRef.current.set(body.featureId, mesh);
      } catch (err) {
        console.error(`[CADify Viewport] Failed to build mesh for body "${body.name}":`, err);
      }
    }
  }, [bodies, renderMode, showEdges, retryCount]);

  // Update transforms & PBR materials in-place (keeps 60fps during TransformControls drag)
  useEffect(() => {
    for (const feat of features) {
      const mesh = meshMapRef.current.get(feat.id);
      if (!mesh) continue;

      // Skip overwriting transform on the actively dragged object so TransformControls owns it
      const isActivelyDragged =
        isGizmoDraggingRef.current && transformRef.current?.object === mesh;
      if (!isActivelyDragged) {
        mesh.position.set(
          feat.transform.position[0],
          feat.transform.position[1],
          feat.transform.position[2]
        );
        mesh.rotation.set(
          THREE.MathUtils.degToRad(feat.transform.rotation[0]),
          THREE.MathUtils.degToRad(feat.transform.rotation[1]),
          THREE.MathUtils.degToRad(feat.transform.rotation[2]),
          "XYZ"
        );
        mesh.scale.set(feat.transform.scale[0], feat.transform.scale[1], feat.transform.scale[2]);
      }

      const matDef = materials.find((m) => m.id === feat.materialId) ?? materials[0];
      const isSelected = !renderMode && selectedFeatureId === feat.id;
      const isHovered = !renderMode && hoveredIdRef.current === feat.id;
      const opacity = matDef?.opacity ?? 1;

      if (mesh.material instanceof THREE.MeshStandardMaterial) {
        mesh.material.color.set(matDef?.baseColor ?? "#c8d0da");
        mesh.material.metalness = matDef?.metallic ?? 0.7;
        mesh.material.roughness = matDef?.roughness ?? 0.3;
        mesh.material.opacity = opacity;
        mesh.material.transparent = opacity < 1;
        mesh.material.depthWrite = opacity >= 1;
        mesh.material.side = opacity < 1 ? THREE.DoubleSide : THREE.FrontSide;

        if (isSelected) {
          mesh.material.emissive.set("#1d4ed8");
          mesh.material.emissiveIntensity = 0.22;
        } else if (isHovered) {
          mesh.material.emissive.set("#38bdf8");
          mesh.material.emissiveIntensity = 0.1;
        } else {
          mesh.material.emissive.set("#000000");
          mesh.material.emissiveIntensity = 0;
        }
        mesh.material.needsUpdate = true;
      }

      for (const child of mesh.children) {
        if (child instanceof THREE.LineSegments && child.material instanceof THREE.LineBasicMaterial) {
          child.material.color.setHex(isSelected ? 0x60a5fa : 0x0f172a);
        }
      }
    }
  }, [features, materials, selectedFeatureId, renderMode, bodies, showEdges, retryCount]);

  // Attach/detach TransformControls & sync gizmo mode / snapping
  useEffect(() => {
    const tc = transformRef.current;
    const helper = gizmoHelperRef.current;
    if (!tc || !helper) return;

    tc.setTranslationSnap(snapEnabled ? 5 : null);
    tc.setRotationSnap(snapEnabled ? THREE.MathUtils.degToRad(15) : null);
    tc.setScaleSnap(snapEnabled ? 0.1 : null);

    if (renderMode || gizmoMode === "select" || selectedFeatureId === null) {
      tc.detach();
      helper.visible = false;
      return;
    }

    const mesh = meshMapRef.current.get(selectedFeatureId);
    if (!mesh) {
      tc.detach();
      helper.visible = false;
      return;
    }

    tc.setMode(gizmoMode);
    if (tc.object !== mesh) {
      tc.attach(mesh);
    }
    helper.visible = true;
  }, [selectedFeatureId, gizmoMode, snapEnabled, renderMode, bodies, retryCount]);

  return (
    <div className="viewport" ref={containerRef}>
      {!viewportError && (
        <div className="camera-presets" role="toolbar" aria-label="Camera views">
          <button className="cam-btn" onClick={() => applyCameraPreset("iso")} title="Isometric (1)">
            Iso
          </button>
          <button className="cam-btn" onClick={() => applyCameraPreset("top")} title="Top View (2)">
            Top
          </button>
          <button className="cam-btn" onClick={() => applyCameraPreset("front")} title="Front View (3)">
            Front
          </button>
          <button className="cam-btn" onClick={() => applyCameraPreset("right")} title="Right View (4)">
            Right
          </button>
          <button className="cam-btn accent" onClick={() => applyCameraPreset("fit")} title="Fit Selection / Scene (F)">
            Fit
          </button>
        </div>
      )}

      {viewportError ? (
        <div className="viewport-fallback" role="status">
          <div className="viewport-fallback-card">
            <h3>3D Viewport Unavailable</h3>
            <p>{viewportError}</p>
            <button className="btn primary" onClick={() => setRetryCount((c) => c + 1)}>
              Retry 3D Viewport
            </button>
          </div>
        </div>
      ) : (
        <div className="viewport-hud">
          {renderMode
            ? "Render Studio • Drag to orbit • Scroll to zoom • Click Render PNG to export"
            : `Design Mode (${gizmoMode.toUpperCase()}${snapEnabled ? " • SNAP" : ""}) • Click to select • Q/W/E/S: Tools • F: Fit • 1–4: Views`}
        </div>
      )}
    </div>
  );
}
