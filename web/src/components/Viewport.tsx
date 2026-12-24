import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type {
  BodyMeshData,
  CameraPreset,
  FeatureDef,
  FeaturePatchDef,
  GizmoMode,
  MaterialDef,
  RenderSettingsDef,
  SectionViewState,
  SelectedFace,
  TransformDef,
} from "../types/cad";
import {
  applyFacePushPull,
  buildFaceOverlayGeometry,
  classifyFace,
  projectRayOntoAxis,
} from "../faceEditing";
import {
  applyBoxProjectionUVs,
  getPbrTextureSet,
  type PbrTextureId,
} from "../materials/pbrTextures";
import {
  buildStudioEnvironment,
  createRadialFloorAlphaMap,
  STUDIO_PRESETS,
  type StudioPresetId,
} from "../materials/studioEnvironments";

const VALID_PBR_TEXTURE_IDS = new Set<PbrTextureId>([
  "brushed-steel",
  "carbon-fiber",
  "walnut-wood",
  "concrete",
  "knurled-steel",
  "matte-abs",
  "hammered-copper",
  "polished-marble",
  "pebbled-leather",
]);

function isValidPbrTextureId(id: string | undefined): id is PbrTextureId {
  return typeof id === "string" && VALID_PBR_TEXTURE_IDS.has(id as PbrTextureId);
}

export interface RenderCaptureOptions {
  scale?: 1 | 2 | 4;
  transparentBg?: boolean;
}

interface ViewportProps {
  bodies: BodyMeshData[];
  features: FeatureDef[];
  materials: MaterialDef[];
  selectedFeatureId: number | null;
  selectedFace: SelectedFace | null;
  gizmoMode: GizmoMode;
  snapEnabled: boolean;
  renderMode: boolean;
  showEdges: boolean;
  exposure: number;
  sectionView: SectionViewState;
  renderSettings: RenderSettingsDef;
  onSelectFeature: (id: number | null) => void;
  onSelectFace: (face: SelectedFace | null) => void;
  onRequestFaceMode: () => void;
  onFacePushPullStart: () => void;
  onFacePushPull: (featureId: number, patch: FeaturePatchDef) => void;
  onTransformStart: () => void;
  onTransformChange: (featureId: number, transform: TransformDef) => void;
  onCaptureReady: (captureFn: (options?: RenderCaptureOptions) => string) => void;
  onCameraActionsReady?: (applyPreset: (preset: CameraPreset) => void) => void;
}

export function Viewport({
  bodies,
  features,
  materials,
  selectedFeatureId,
  selectedFace,
  gizmoMode,
  snapEnabled,
  renderMode,
  showEdges,
  exposure,
  sectionView,
  renderSettings,
  onSelectFeature,
  onSelectFace,
  onRequestFaceMode,
  onFacePushPullStart,
  onFacePushPull,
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
  const roomEnvTexRef = useRef<THREE.Texture | null>(null);
  const studioEnvRef = useRef<{
    envRT: THREE.WebGLRenderTarget;
    pmrem: THREE.PMREMGenerator;
  } | null>(null);
  const groundShadowMatRef = useRef<THREE.ShadowMaterial | null>(null);
  const studioFloorRef = useRef<THREE.Mesh | null>(null);
  const studioFloorMatRef = useRef<THREE.MeshPhysicalMaterial | null>(null);
  const clipPlaneRef = useRef<THREE.Plane>(new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0));
  const sectionHelperRef = useRef<THREE.Group | null>(null);
  const lastFocalLengthRef = useRef<number | null>(null);

  const isGizmoDraggingRef = useRef(false);
  const justFinishedDragRef = useRef(false);
  const hoveredIdRef = useRef<number | null>(null);
  const hoverFaceOverlayRef = useRef<THREE.Mesh | null>(null);
  const selectedFaceOverlayRef = useRef<THREE.Mesh | null>(null);
  const pushPullHandleRef = useRef<THREE.Group | null>(null);
  const faceDragRef = useRef<{
    feature: FeatureDef;
    face: SelectedFace;
    axisOrigin: THREE.Vector3;
    axisDir: THREE.Vector3;
    startT: number;
    downClientX: number;
    downClientY: number;
    hasMoved: boolean;
  } | null>(null);

  // Latest-value refs for event handlers inside mount effect
  const featuresRef = useRef<FeatureDef[]>(features);
  const selectedIdRef = useRef<number | null>(selectedFeatureId);
  const selectedFaceRef = useRef<SelectedFace | null>(selectedFace);
  const gizmoModeRef = useRef<GizmoMode>(gizmoMode);
  const snapEnabledRef = useRef<boolean>(snapEnabled);
  const renderModeRef = useRef<boolean>(renderMode);
  const renderSettingsRef = useRef<RenderSettingsDef>(renderSettings);
  const sectionViewRef = useRef<SectionViewState>(sectionView);
  const onSelectRef = useRef(onSelectFeature);
  const onSelectFaceRef = useRef(onSelectFace);
  const onRequestFaceModeRef = useRef(onRequestFaceMode);
  const onFacePushPullStartRef = useRef(onFacePushPullStart);
  const onFacePushPullRef = useRef(onFacePushPull);
  const onTransformStartRef = useRef(onTransformStart);
  const onTransformChangeRef = useRef(onTransformChange);

  featuresRef.current = features;
  selectedIdRef.current = selectedFeatureId;
  selectedFaceRef.current = selectedFace;
  gizmoModeRef.current = gizmoMode;
  snapEnabledRef.current = snapEnabled;
  renderModeRef.current = renderMode;
  renderSettingsRef.current = renderSettings;
  sectionViewRef.current = sectionView;
  onSelectRef.current = onSelectFeature;
  onSelectFaceRef.current = onSelectFace;
  onRequestFaceModeRef.current = onRequestFaceMode;
  onFacePushPullStartRef.current = onFacePushPullStart;
  onFacePushPullRef.current = onFacePushPull;
  onTransformStartRef.current = onTransformStart;
  onTransformChangeRef.current = onTransformChange;

  const [viewportError, setViewportError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [liveFaceDelta, setLiveFaceDelta] = useState<{ label: string; delta: number } | null>(null);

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
    const initialFocal = renderSettingsRef.current.focalLength ?? 50;
    camera.setFocalLength(initialFocal);
    camera.updateProjectionMatrix();
    lastFocalLengthRef.current = initialFocal;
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
    renderer.localClippingEnabled = true;
    renderer.toneMapping = renderModeRef.current
      ? THREE.AgXToneMapping
      : THREE.ACESFilmicToneMapping;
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
      roomEnvTexRef.current = envTex;
      scene.environment = envTex;
      roomEnv.dispose();
    } catch (err) {
      console.warn("[CADify Viewport] PMREM/RoomEnvironment unavailable, using direct studio lights:", err);
      pmrem?.dispose();
      pmrem = null;
      envTex = null;
      roomEnvTexRef.current = null;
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

    const groundGeo = new THREE.PlaneGeometry(400, 400);
    const groundShadowMat = new THREE.ShadowMaterial({ opacity: 0.25 });
    groundShadowMatRef.current = groundShadowMat;
    const ground = new THREE.Mesh(groundGeo, groundShadowMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Reflective Studio Floor Disc (Render Studio)
    const floorAlphaMap = createRadialFloorAlphaMap();
    const studioFloorGeo = new THREE.CircleGeometry(180, 64);
    const studioFloorMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color("#181c24"),
      roughness: 0.34,
      metalness: 0.16,
      clearcoat: 0.35,
      clearcoatRoughness: 0.22,
      alphaMap: floorAlphaMap,
      transparent: true,
      depthWrite: false,
    });
    const studioFloor = new THREE.Mesh(studioFloorGeo, studioFloorMat);
    studioFloor.rotation.x = -Math.PI / 2;
    studioFloor.position.y = -0.02;
    studioFloor.receiveShadow = true;
    studioFloor.visible = false;
    scene.add(studioFloor);
    studioFloorRef.current = studioFloor;
    studioFloorMatRef.current = studioFloorMat;

    // SolidWorks Section View Plane Helper
    const sectionHelperGroup = new THREE.Group();
    const sectionPlaneGeo = new THREE.PlaneGeometry(140, 140);
    const sectionPlaneMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      opacity: 0.14,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const sectionPlaneMesh = new THREE.Mesh(sectionPlaneGeo, sectionPlaneMat);
    const sectionBorderGeo = new THREE.EdgesGeometry(sectionPlaneGeo);
    const sectionBorderMat = new THREE.LineBasicMaterial({
      color: 0x22d3ee,
      opacity: 0.85,
      transparent: true,
    });
    const sectionBorderLines = new THREE.LineSegments(sectionBorderGeo, sectionBorderMat);
    sectionHelperGroup.add(sectionPlaneMesh, sectionBorderLines);
    sectionHelperGroup.visible = false;
    sectionHelperGroup.renderOrder = 1;
    scene.add(sectionHelperGroup);
    sectionHelperRef.current = sectionHelperGroup;

    const grid = new THREE.GridHelper(200, 20, 0x334155, 0x1e293b);
    gridRef.current = grid;
    scene.add(grid);

    const axes = new THREE.AxesHelper(24);
    axesRef.current = axes;
    scene.add(axes);

    const bodiesGroup = new THREE.Group();
    groupRef.current = bodiesGroup;
    scene.add(bodiesGroup);

    // Face Push/Pull overlays + 3D arrow handle
    const hoverFaceMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      opacity: 0.32,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const hoverFaceOverlay = new THREE.Mesh(new THREE.BufferGeometry(), hoverFaceMat);
    hoverFaceOverlay.visible = false;
    hoverFaceOverlay.renderOrder = 2;
    scene.add(hoverFaceOverlay);
    hoverFaceOverlayRef.current = hoverFaceOverlay;

    const selectedFaceMat = new THREE.MeshBasicMaterial({
      color: 0x0ea5e9,
      opacity: 0.45,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const selectedFaceOverlay = new THREE.Mesh(new THREE.BufferGeometry(), selectedFaceMat);
    selectedFaceOverlay.visible = false;
    selectedFaceOverlay.renderOrder = 3;
    scene.add(selectedFaceOverlay);
    selectedFaceOverlayRef.current = selectedFaceOverlay;

    const pushPullHandle = new THREE.Group();
    pushPullHandle.visible = false;
    pushPullHandle.renderOrder = 10;
    const handleMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, depthTest: false });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 14, 16), handleMat);
    shaft.position.y = 7;
    shaft.userData.isPushPullHandle = true;
    const tip = new THREE.Mesh(new THREE.ConeGeometry(1.6, 4.4, 20), handleMat);
    tip.position.y = 15.6;
    tip.userData.isPushPullHandle = true;
    const baseDisc = new THREE.Mesh(new THREE.SphereGeometry(1.1, 16, 12), handleMat);
    baseDisc.position.y = 0.6;
    baseDisc.userData.isPushPullHandle = true;
    // Invisible wider grab collider for effortless dragging
    const grabCollider = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.2, 20, 12),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    grabCollider.position.y = 9;
    grabCollider.userData.isPushPullHandle = true;
    pushPullHandle.add(shaft, tip, baseDisc, grabCollider);
    scene.add(pushPullHandle);
    pushPullHandleRef.current = pushPullHandle;

    // Raycaster for 3D click-to-select, hover highlight, and Face Push/Pull
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downPos: { x: number; y: number } | null = null;

    const updateRayFromClient = (clientX: number, clientY: number): boolean => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return false;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      return true;
    };

    const getHitResult = (clientX: number, clientY: number): THREE.Intersection<THREE.Mesh> | null => {
      if (!updateRayFromClient(clientX, clientY)) return null;
      const meshes = Array.from(meshMapRef.current.values());
      const hits = raycaster.intersectObjects(meshes, false);
      if (hits.length > 0 && hits[0].object instanceof THREE.Mesh) {
        return hits[0] as THREE.Intersection<THREE.Mesh>;
      }
      return null;
    };

    const isHittingPushPullHandle = (clientX: number, clientY: number): boolean => {
      if (!pushPullHandle.visible) return false;
      if (!updateRayFromClient(clientX, clientY)) return false;
      const hits = raycaster.intersectObjects(pushPullHandle.children, false);
      return hits.length > 0;
    };

    const resolveFaceFromHit = (
      hit: THREE.Intersection<THREE.Mesh>
    ): { feature: FeatureDef; face: SelectedFace; mesh: THREE.Mesh } | null => {
      const mesh = hit.object;
      const featureId = mesh.userData.featureId as number | undefined;
      if (typeof featureId !== "number" || !hit.face) return null;
      const feature = featuresRef.current.find((f) => f.id === featureId);
      if (!feature) return null;
      const classified = classifyFace(feature, hit.face.normal);
      return {
        feature,
        mesh,
        face: {
          featureId,
          faceId: classified.faceId,
          label: classified.label,
          localNormal: [
            classified.canonicalNormal.x,
            classified.canonicalNormal.y,
            classified.canonicalNormal.z,
          ],
        },
      };
    };

    const updateHoverFaceOverlay = (clientX: number, clientY: number) => {
      if (gizmoModeRef.current !== "face" || renderModeRef.current || faceDragRef.current) {
        hoverFaceOverlay.visible = false;
        return;
      }
      const hit = getHitResult(clientX, clientY);
      const resolved = hit ? resolveFaceFromHit(hit) : null;
      if (!resolved) {
        hoverFaceOverlay.visible = false;
        return;
      }
      const prefN = new THREE.Vector3(...resolved.face.localNormal);
      const overlay = buildFaceOverlayGeometry(
        resolved.mesh.geometry,
        resolved.feature,
        resolved.face.faceId,
        prefN
      );
      if (!overlay) {
        hoverFaceOverlay.visible = false;
        return;
      }
      hoverFaceOverlay.geometry.dispose();
      hoverFaceOverlay.geometry = overlay.geometry;
      resolved.mesh.updateMatrixWorld(true);
      hoverFaceOverlay.matrixAutoUpdate = false;
      hoverFaceOverlay.matrix.copy(resolved.mesh.matrixWorld);
      hoverFaceOverlay.matrixWorldNeedsUpdate = true;
      hoverFaceOverlay.visible = true;
    };

    const startFaceDrag = (
      feature: FeatureDef,
      face: SelectedFace,
      mesh: THREE.Mesh,
      clientX: number,
      clientY: number
    ) => {
      if (!updateRayFromClient(clientX, clientY)) return;
      const prefN = new THREE.Vector3(...face.localNormal);
      const overlay = buildFaceOverlayGeometry(mesh.geometry, feature, face.faceId, prefN);
      mesh.updateMatrixWorld(true);
      const localOrigin = overlay ? overlay.centroid : new THREE.Vector3();
      const localNorm = overlay ? overlay.normal : prefN;
      overlay?.geometry.dispose();

      const worldOrigin = localOrigin.clone().applyMatrix4(mesh.matrixWorld);
      const worldQuat = new THREE.Quaternion();
      mesh.getWorldQuaternion(worldQuat);
      const worldNormal = localNorm.clone().applyQuaternion(worldQuat).normalize();

      const startT = projectRayOntoAxis(raycaster.ray, worldOrigin, worldNormal);
      const clonedFeature: FeatureDef = JSON.parse(JSON.stringify(feature));

      faceDragRef.current = {
        feature: clonedFeature,
        face,
        axisOrigin: worldOrigin,
        axisDir: worldNormal,
        startT,
        downClientX: clientX,
        downClientY: clientY,
        hasMoved: false,
      };
      controls.enabled = false;
      hoverFaceOverlay.visible = false;
      renderer.domElement.style.cursor = "grabbing";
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

      if (!renderModeRef.current && gizmoModeRef.current === "face") {
        // 1. Check if grabbing the 3D Push/Pull arrow handle
        if (isHittingPushPullHandle(e.clientX, e.clientY) && selectedFaceRef.current) {
          const sf = selectedFaceRef.current;
          const feat = featuresRef.current.find((f) => f.id === sf.featureId);
          const mesh = meshMapRef.current.get(sf.featureId);
          if (feat && mesh) {
            startFaceDrag(feat, sf, mesh, e.clientX, e.clientY);
            return;
          }
        }

        // 2. Check if pressing directly on a face — selects it and allows immediate drag!
        const hit = getHitResult(e.clientX, e.clientY);
        const resolved = hit ? resolveFaceFromHit(hit) : null;
        if (resolved) {
          onSelectRef.current(resolved.feature.id);
          onSelectFaceRef.current(resolved.face);
          startFaceDrag(resolved.feature, resolved.face, resolved.mesh, e.clientX, e.clientY);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return;

      if (faceDragRef.current) {
        const hadMoved = faceDragRef.current.hasMoved;
        faceDragRef.current = null;
        controls.enabled = true;
        setLiveFaceDelta(null);
        renderer.domElement.style.cursor = "pointer";
        if (hadMoved) {
          downPos = null;
          return;
        }
      }

      if (!downPos) return;
      const dx = e.clientX - downPos.x;
      const dy = e.clientY - downPos.y;
      downPos = null;

      if (Math.hypot(dx, dy) >= 4) return;
      if (isGizmoDraggingRef.current || justFinishedDragRef.current) return;
      if (renderModeRef.current) return;

      const hit = getHitResult(e.clientX, e.clientY);
      if (hit && typeof hit.object.userData.featureId === "number") {
        if (gizmoModeRef.current === "face") {
          const resolved = resolveFaceFromHit(hit);
          if (resolved) {
            onSelectRef.current(resolved.feature.id);
            onSelectFaceRef.current(resolved.face);
          }
        } else {
          onSelectRef.current(hit.object.userData.featureId);
        }
      } else {
        onSelectRef.current(null);
        onSelectFaceRef.current(null);
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (faceDragRef.current) {
        const drag = faceDragRef.current;
        const moveDist = Math.hypot(e.clientX - drag.downClientX, e.clientY - drag.downClientY);
        if (!drag.hasMoved && moveDist < 3) return;
        if (!drag.hasMoved) {
          drag.hasMoved = true;
          onFacePushPullStartRef.current();
        }
        if (!updateRayFromClient(e.clientX, e.clientY)) return;
        const currT = projectRayOntoAxis(raycaster.ray, drag.axisOrigin, drag.axisDir);
        let delta = currT - drag.startT;
        if (snapEnabledRef.current) {
          delta = Math.round(delta / 5) * 5;
        } else {
          delta = Math.round(delta * 2) / 2;
        }
        const patch = applyFacePushPull(drag.feature, drag.face.faceId, delta);
        if (patch) {
          onFacePushPullRef.current(drag.feature.id, patch);
          setLiveFaceDelta({ label: drag.face.label, delta });
        }
        return;
      }

      if (isGizmoDraggingRef.current || renderModeRef.current) {
        setHoveredMesh(null);
        hoverFaceOverlay.visible = false;
        renderer.domElement.style.cursor = isGizmoDraggingRef.current ? "grabbing" : "grab";
        return;
      }

      if (gizmoModeRef.current === "face") {
        if (isHittingPushPullHandle(e.clientX, e.clientY)) {
          renderer.domElement.style.cursor = "ns-resize";
          hoverFaceOverlay.visible = false;
          return;
        }
        updateHoverFaceOverlay(e.clientX, e.clientY);
        const hit = getHitResult(e.clientX, e.clientY);
        renderer.domElement.style.cursor = hit ? "pointer" : "grab";
        return;
      }

      hoverFaceOverlay.visible = false;
      const hit = getHitResult(e.clientX, e.clientY);
      const hitId = hit && typeof hit.object.userData.featureId === "number" ? hit.object.userData.featureId : null;
      setHoveredMesh(hitId);
      renderer.domElement.style.cursor = hitId !== null ? "pointer" : "grab";
    };

    const onDoubleClick = (e: MouseEvent) => {
      if (renderModeRef.current) return;
      const hit = getHitResult(e.clientX, e.clientY);
      const resolved = hit ? resolveFaceFromHit(hit) : null;
      if (resolved) {
        onSelectRef.current(resolved.feature.id);
        onSelectFaceRef.current(resolved.face);
        onRequestFaceModeRef.current();
      }
    };

    const onPointerLeave = () => {
      setHoveredMesh(null);
      hoverFaceOverlay.visible = false;
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointermove", onPointerMove);
    renderer.domElement.addEventListener("dblclick", onDoubleClick);
    renderer.domElement.addEventListener("pointerleave", onPointerLeave);

    onCaptureReady((options?: RenderCaptureOptions) => {
      const scale = options?.scale ?? 1;
      const transparentBg = options?.transparentBg ?? false;
      const prevSize = new THREE.Vector2();
      renderer.getSize(prevSize);
      const prevPixelRatio = renderer.getPixelRatio();
      const prevAspect = camera.aspect;
      const prevBg = scene.background;
      const prevGizmoVis = gizmoHelper.visible;
      const prevSelFaceVis = selectedFaceOverlay.visible;
      const prevHoverVis = hoverFaceOverlay.visible;
      const prevHandleVis = pushPullHandle.visible;
      const prevSectionHelperVis = sectionHelperGroup.visible;
      const prevStudioFloorVis = studioFloor.visible;

      try {
        const targetW = Math.min(Math.max(Math.round(prevSize.x * scale), 1), 3840);
        const targetH = Math.min(Math.max(Math.round(prevSize.y * scale), 1), 2160);

        gizmoHelper.visible = false;
        selectedFaceOverlay.visible = false;
        hoverFaceOverlay.visible = false;
        pushPullHandle.visible = false;
        sectionHelperGroup.visible = false;
        if (transparentBg) {
          scene.background = null;
          studioFloor.visible = false;
        }

        renderer.setPixelRatio(1);
        renderer.setSize(targetW, targetH, false);
        camera.aspect = targetW / targetH;
        camera.updateProjectionMatrix();

        renderer.render(scene, camera);
        return renderer.domElement.toDataURL("image/png");
      } catch (err) {
        console.error("[CADify Viewport] Failed to capture render:", err);
        return "";
      } finally {
        renderer.setPixelRatio(prevPixelRatio);
        renderer.setSize(prevSize.x, prevSize.y, false);
        camera.aspect = prevAspect;
        camera.updateProjectionMatrix();
        scene.background = prevBg;
        gizmoHelper.visible = prevGizmoVis;
        selectedFaceOverlay.visible = prevSelFaceVis;
        hoverFaceOverlay.visible = prevHoverVis;
        pushPullHandle.visible = prevHandleVis;
        sectionHelperGroup.visible = prevSectionHelperVis;
        studioFloor.visible = prevStudioFloorVis;
        try {
          renderer.render(scene, camera);
        } catch {
          // Ignore restore render errors if context was lost
        }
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

    let lastFrameTime = performance.now();
    const animate = () => {
      if (isContextLost) return;
      raf = requestAnimationFrame(animate);
      try {
        const now = performance.now();
        const dt = Math.min((now - lastFrameTime) / 1000, 0.1);
        lastFrameTime = now;

        const turntableSpeed = renderSettingsRef.current.turntableSpeed ?? 0;
        if (renderModeRef.current && turntableSpeed > 0) {
          bodiesGroup.rotation.y += turntableSpeed * dt;
        } else if (bodiesGroup.rotation.y !== 0) {
          bodiesGroup.rotation.y = 0;
        }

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
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointermove", onPointerMove);
      renderer.domElement.removeEventListener("dblclick", onDoubleClick);
      renderer.domElement.removeEventListener("pointerleave", onPointerLeave);
      hoverFaceOverlay.geometry.dispose();
      hoverFaceMat.dispose();
      selectedFaceOverlay.geometry.dispose();
      selectedFaceMat.dispose();
      handleMat.dispose();
      groundGeo.dispose();
      groundShadowMat.dispose();
      studioFloorGeo.dispose();
      studioFloorMat.dispose();
      floorAlphaMap.dispose();
      sectionPlaneGeo.dispose();
      sectionPlaneMat.dispose();
      sectionBorderGeo.dispose();
      sectionBorderMat.dispose();
      hoverFaceOverlayRef.current = null;
      selectedFaceOverlayRef.current = null;
      pushPullHandleRef.current = null;
      groundShadowMatRef.current = null;
      studioFloorRef.current = null;
      studioFloorMatRef.current = null;
      sectionHelperRef.current = null;
      renderer.domElement.removeEventListener("webglcontextlost", handleContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", handleContextRestored);
      transformControls.removeEventListener("dragging-changed", onDraggingChanged);
      transformControls.removeEventListener("objectChange", onObjectChange);
      transformControls.detach();
      scene.remove(gizmoHelper);
      transformControls.dispose();
      controls.dispose();
      if (studioEnvRef.current) {
        studioEnvRef.current.envRT.dispose();
        studioEnvRef.current.pmrem.dispose();
        studioEnvRef.current = null;
      }
      envTex?.dispose();
      pmrem?.dispose();
      roomEnvTexRef.current = null;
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

  // Sync exposure, tone mapping & Design Mode grid/axes visibility
  useEffect(() => {
    if (rendererRef.current) {
      rendererRef.current.toneMapping = renderMode
        ? THREE.AgXToneMapping
        : THREE.ACESFilmicToneMapping;
      rendererRef.current.toneMappingExposure = exposure;
    }
    if (gridRef.current) gridRef.current.visible = !renderMode;
    if (axesRef.current) axesRef.current.visible = !renderMode;
  }, [renderMode, exposure, retryCount]);

  // Sync Photorealistic Render Studio PMREM environment & backdrop
  useEffect(() => {
    const scene = sceneRef.current;
    const renderer = rendererRef.current;
    if (!scene || !renderer) return;

    if (renderMode) {
      const presetId: StudioPresetId = renderSettings.studioPreset ?? "dark-showroom";
      const presetMeta = STUDIO_PRESETS.find((p) => p.id === presetId) ?? STUDIO_PRESETS[0];

      if (studioEnvRef.current) {
        studioEnvRef.current.envRT.dispose();
        studioEnvRef.current.pmrem.dispose();
        studioEnvRef.current = null;
      }

      try {
        const studioEnv = buildStudioEnvironment(renderer, presetId);
        studioEnvRef.current = studioEnv;
        scene.environment = studioEnv.envRT.texture;
      } catch (err) {
        console.warn("[CADify Viewport] Failed to build studio PMREM environment:", err);
        scene.environment = roomEnvTexRef.current;
      }

      scene.environmentIntensity = renderSettings.envIntensity ?? 1.15;
      scene.environmentRotation.y = THREE.MathUtils.degToRad(renderSettings.envRotation ?? 0);
      scene.background = new THREE.Color(presetMeta.backgroundHex);
    } else {
      if (studioEnvRef.current) {
        studioEnvRef.current.envRT.dispose();
        studioEnvRef.current.pmrem.dispose();
        studioEnvRef.current = null;
      }
      scene.environment = roomEnvTexRef.current;
      scene.environmentIntensity = 1;
      scene.environmentRotation.y = 0;
      scene.background = null;
    }
  }, [renderMode, renderSettings.studioPreset, retryCount]);

  // Sync Studio Environment intensity & rotation without rebuilding PMREM
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    if (renderMode) {
      scene.environmentIntensity = renderSettings.envIntensity ?? 1.15;
      scene.environmentRotation.y = THREE.MathUtils.degToRad(renderSettings.envRotation ?? 0);
    } else {
      scene.environmentIntensity = 1;
      scene.environmentRotation.y = 0;
    }
  }, [renderMode, renderSettings.envIntensity, renderSettings.envRotation, retryCount]);

  // Sync Reflective Studio Floor Disc & Shadow Catcher opacity
  useEffect(() => {
    const shadowMat = groundShadowMatRef.current;
    if (shadowMat) {
      shadowMat.opacity = renderMode ? (renderSettings.shadowOpacity ?? 0.35) : 0.25;
      shadowMat.needsUpdate = true;
    }

    const studioFloor = studioFloorRef.current;
    const floorMat = studioFloorMatRef.current;
    if (!studioFloor || !floorMat) return;

    const floorStyle = renderSettings.floorStyle ?? "satin";
    studioFloor.visible = renderMode && floorStyle !== "off";

    const presetId: StudioPresetId = renderSettings.studioPreset ?? "dark-showroom";
    const presetMeta = STUDIO_PRESETS.find((p) => p.id === presetId) ?? STUDIO_PRESETS[0];
    floorMat.color.set(presetMeta.floorColor);

    if (floorStyle === "glossy") {
      floorMat.roughness = 0.08;
      floorMat.metalness = Math.max(presetMeta.floorMetalness, 0.25);
      floorMat.clearcoat = 1.0;
      floorMat.clearcoatRoughness = 0.06;
    } else if (floorStyle === "matte") {
      floorMat.roughness = 0.88;
      floorMat.metalness = 0.02;
      floorMat.clearcoat = 0;
      floorMat.clearcoatRoughness = 0.5;
    } else {
      // "satin" (default)
      floorMat.roughness = presetMeta.floorRoughness;
      floorMat.metalness = presetMeta.floorMetalness;
      floorMat.clearcoat = 0.35;
      floorMat.clearcoatRoughness = 0.22;
    }
    floorMat.needsUpdate = true;
  }, [
    renderMode,
    renderSettings.studioPreset,
    renderSettings.floorStyle,
    renderSettings.shadowOpacity,
    retryCount,
  ]);

  // Sync Camera Focal Length with proportional dolly distance adjustment
  useEffect(() => {
    const camera = cameraRef.current;
    const controls = orbitRef.current;
    if (!camera || !controls) return;

    const targetFocal = renderSettings.focalLength ?? 50;
    const prevFocal = lastFocalLengthRef.current;

    if (prevFocal !== null && prevFocal !== targetFocal) {
      const offset = camera.position.clone().sub(controls.target);
      const ratio = targetFocal / prevFocal;
      offset.multiplyScalar(ratio);
      camera.position.copy(controls.target).add(offset);
    }

    camera.setFocalLength(targetFocal);
    camera.updateProjectionMatrix();
    controls.update();
    lastFocalLengthRef.current = targetFocal;
  }, [renderSettings.focalLength, retryCount]);

  // Reset turntable rotation immediately when leaving Render Mode or stopping spin
  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    if (!renderMode || (renderSettings.turntableSpeed ?? 0) === 0) {
      group.rotation.y = 0;
    }
  }, [renderMode, renderSettings.turntableSpeed]);

  // Sync SolidWorks Section View clipping plane & cyan section plane helper
  useEffect(() => {
    const clipPlane = clipPlaneRef.current;
    const sign = sectionView.flipped ? 1 : -1;
    const normal = new THREE.Vector3(
      sectionView.axis === "X" ? sign : 0,
      sectionView.axis === "Y" ? sign : 0,
      sectionView.axis === "Z" ? sign : 0
    );
    const coplanar = new THREE.Vector3(
      sectionView.axis === "X" ? sectionView.offset : 0,
      sectionView.axis === "Y" ? sectionView.offset : 0,
      sectionView.axis === "Z" ? sectionView.offset : 0
    );
    clipPlane.setFromNormalAndCoplanarPoint(normal, coplanar);

    const active = sectionView.enabled && !renderMode;
    const helper = sectionHelperRef.current;
    if (helper) {
      helper.visible = active;
      if (sectionView.axis === "X") {
        helper.position.set(sectionView.offset, 0, 0);
        helper.rotation.set(0, Math.PI / 2, 0);
      } else if (sectionView.axis === "Y") {
        helper.position.set(0, sectionView.offset, 0);
        helper.rotation.set(-Math.PI / 2, 0, 0);
      } else {
        helper.position.set(0, 0, sectionView.offset);
        helper.rotation.set(0, 0, 0);
      }
    }

    const activePlanes = active ? [clipPlane] : [];
    for (const mesh of meshMapRef.current.values()) {
      if (mesh.material instanceof THREE.MeshPhysicalMaterial) {
        mesh.material.clippingPlanes = activePlanes;
        mesh.material.side = active || mesh.material.opacity < 1 ? THREE.DoubleSide : THREE.FrontSide;
        mesh.material.needsUpdate = true;
      }
      for (const child of mesh.children) {
        if (child instanceof THREE.LineSegments && child.material instanceof THREE.LineBasicMaterial) {
          child.material.clippingPlanes = activePlanes;
        }
      }
    }
  }, [sectionView, renderMode, bodies, showEdges, retryCount]);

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
        applyBoxProjectionUVs(geom, 45);

        const clippingActive = sectionViewRef.current.enabled && !renderMode;
        const mat = new THREE.MeshPhysicalMaterial({
          color: new THREE.Color("#c8d0da"),
          metalness: 0.7,
          roughness: 0.3,
          clippingPlanes: clippingActive ? [clipPlaneRef.current] : [],
          side: clippingActive ? THREE.DoubleSide : THREE.FrontSide,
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
            new THREE.LineBasicMaterial({
              color: 0x0f172a,
              opacity: 0.65,
              transparent: true,
              clippingPlanes: clippingActive ? [clipPlaneRef.current] : [],
            })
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
      const clippingActive = sectionView.enabled && !renderMode;
      const activePlanes = clippingActive ? [clipPlaneRef.current] : [];

      if (mesh.material instanceof THREE.MeshPhysicalMaterial) {
        mesh.material.color.set(matDef?.baseColor ?? "#c8d0da");
        mesh.material.metalness = matDef?.metallic ?? 0.7;
        mesh.material.roughness = matDef?.roughness ?? 0.3;
        mesh.material.clearcoat = matDef?.clearcoat ?? 0;
        mesh.material.clearcoatRoughness = matDef?.clearcoatRoughness ?? 0.2;
        mesh.material.opacity = opacity;
        mesh.material.transparent = opacity < 1;
        mesh.material.depthWrite = opacity >= 1;
        mesh.material.clippingPlanes = activePlanes;
        mesh.material.side = clippingActive || opacity < 1 ? THREE.DoubleSide : THREE.FrontSide;

        if (isValidPbrTextureId(matDef?.textureId)) {
          const maxAniso = rendererRef.current?.capabilities.getMaxAnisotropy() ?? 8;
          const tex = getPbrTextureSet(matDef.textureId, maxAniso);
          mesh.material.map = tex.map;
          mesh.material.normalMap = tex.normalMap;
          mesh.material.normalScale.set(tex.normalScale, tex.normalScale);
          mesh.material.roughnessMap = tex.roughnessMap;
        } else {
          mesh.material.map = null;
          mesh.material.normalMap = null;
          mesh.material.roughnessMap = null;
        }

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
          child.material.clippingPlanes = activePlanes;
        }
      }
    }
  }, [features, materials, selectedFeatureId, renderMode, sectionView.enabled, bodies, showEdges, retryCount]);

  // Attach/detach TransformControls & sync gizmo mode / snapping
  useEffect(() => {
    const tc = transformRef.current;
    const helper = gizmoHelperRef.current;
    if (!tc || !helper) return;

    tc.setTranslationSnap(snapEnabled ? 5 : null);
    tc.setRotationSnap(snapEnabled ? THREE.MathUtils.degToRad(15) : null);
    tc.setScaleSnap(snapEnabled ? 0.1 : null);

    if (renderMode || gizmoMode === "select" || gizmoMode === "face" || selectedFeatureId === null) {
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

  // Sync Selected Face overlay & 3D Push/Pull arrow handle
  useEffect(() => {
    const selOverlay = selectedFaceOverlayRef.current;
    const handle = pushPullHandleRef.current;
    const hoverOverlay = hoverFaceOverlayRef.current;
    if (!selOverlay || !handle) return;

    if (renderMode || gizmoMode !== "face" || !selectedFace) {
      selOverlay.visible = false;
      handle.visible = false;
      if (hoverOverlay) hoverOverlay.visible = false;
      return;
    }

    const feat = features.find((f) => f.id === selectedFace.featureId);
    const mesh = meshMapRef.current.get(selectedFace.featureId);
    if (!feat || !mesh) {
      selOverlay.visible = false;
      handle.visible = false;
      return;
    }

    const prefN = new THREE.Vector3(...selectedFace.localNormal);
    const overlay = buildFaceOverlayGeometry(mesh.geometry, feat, selectedFace.faceId, prefN);
    if (!overlay) {
      selOverlay.visible = false;
      handle.visible = false;
      return;
    }

    mesh.updateMatrixWorld(true);
    selOverlay.geometry.dispose();
    selOverlay.geometry = overlay.geometry;
    selOverlay.matrixAutoUpdate = false;
    selOverlay.matrix.copy(mesh.matrixWorld);
    selOverlay.matrixWorldNeedsUpdate = true;
    selOverlay.visible = true;

    const worldCentroid = overlay.centroid.clone().applyMatrix4(mesh.matrixWorld);
    const worldQuat = new THREE.Quaternion();
    mesh.getWorldQuaternion(worldQuat);
    const worldNormal = overlay.normal.clone().applyQuaternion(worldQuat).normalize();

    handle.position.copy(worldCentroid);
    handle.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), worldNormal);
    handle.visible = true;
  }, [selectedFace, features, bodies, gizmoMode, renderMode, retryCount]);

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

      {liveFaceDelta && (
        <div className="face-delta-pill">
          {liveFaceDelta.label}:{" "}
          <strong>
            {liveFaceDelta.delta >= 0 ? "+" : ""}
            {liveFaceDelta.delta.toFixed(1)} mm
          </strong>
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
            : gizmoMode === "face"
              ? "Face Push/Pull Mode • Click & drag any face (or arrow) to grow/shrink • W/E/S: Move/Rotate/Scale"
              : `Design Mode (${gizmoMode.toUpperCase()}${snapEnabled ? " • SNAP" : ""}) • Double-click any face to Push/Pull • P: Face • W/E/S: Tools`}
        </div>
      )}
    </div>
  );
}
