import { useEffect, useRef } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { BodyMeshData, MaterialDef } from "../types/cad";

interface ViewportProps {
  bodies: BodyMeshData[];
  materials: MaterialDef[];
  selectedFeatureId: number | null;
  renderMode: boolean;
  showEdges: boolean;
  exposure: number;
  onCaptureReady: (captureFn: () => string) => void;
}

export function Viewport({
  bodies,
  materials,
  selectedFeatureId,
  renderMode,
  showEdges,
  exposure,
  onCaptureReady,
}: ViewportProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const groupRef = useRef<THREE.Group | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const axesRef = useRef<THREE.AxesHelper | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 2000);
    camera.position.set(85, 65, 95);

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = exposure;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 10, 0);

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

    const grid = new THREE.GridHelper(160, 16, 0x334155, 0x1e293b);
    gridRef.current = grid;
    scene.add(grid);

    const axes = new THREE.AxesHelper(24);
    axesRef.current = axes;
    scene.add(axes);

    const bodiesGroup = new THREE.Group();
    groupRef.current = bodiesGroup;
    scene.add(bodiesGroup);

    onCaptureReady(() => {
      renderer.render(scene, camera);
      return renderer.domElement.toDataURL("image/png");
    });

    const onResize = () => {
      if (!container) return;
      const w = Math.max(container.clientWidth, 1);
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);
    window.addEventListener("resize", onResize);

    let raf = 0;
    const animate = () => {
      raf = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      window.removeEventListener("resize", onResize);
      controls.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [onCaptureReady]);

  useEffect(() => {
    if (rendererRef.current) {
      rendererRef.current.toneMappingExposure = exposure;
    }
    if (gridRef.current) gridRef.current.visible = !renderMode;
    if (axesRef.current) axesRef.current.visible = !renderMode;
  }, [renderMode, exposure]);

  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;

    while (group.children.length > 0) {
      const child = group.children.pop()!;
      if (child instanceof THREE.Mesh) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
    }

    for (const body of bodies) {
      const geom = new THREE.BufferGeometry();
      geom.setAttribute("position", new THREE.Float32BufferAttribute(body.mesh.positions, 3));
      geom.setAttribute("normal", new THREE.Float32BufferAttribute(body.mesh.normals, 3));
      geom.setIndex(body.mesh.indices);

      const matDef = materials.find((m) => m.id === body.materialId) ?? materials[0];
      const isSelected = !renderMode && selectedFeatureId === body.featureId;

      const mat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(matDef?.baseColor ?? "#c8d0da"),
        metalness: matDef?.metallic ?? 0.7,
        roughness: matDef?.roughness ?? 0.3,
        emissive: isSelected ? new THREE.Color("#1d4ed8") : new THREE.Color("#000000"),
        emissiveIntensity: isSelected ? 0.2 : 0,
      });

      const mesh = new THREE.Mesh(geom, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;

      if (showEdges && !renderMode) {
        const edges = new THREE.EdgesGeometry(geom, 24);
        const line = new THREE.LineSegments(
          edges,
          new THREE.LineBasicMaterial({ color: isSelected ? 0x60a5fa : 0x0f172a, opacity: 0.65, transparent: true })
        );
        mesh.add(line);
      }

      group.add(mesh);
    }
  }, [bodies, materials, selectedFeatureId, renderMode, showEdges]);

  return (
    <div className="viewport" ref={containerRef}>
      <div className="viewport-hud">
        {renderMode
          ? "Render Studio • Drag to orbit • Scroll to zoom • Click Render PNG to export"
          : "Design Mode • Left-drag: Orbit • Right-drag: Pan • Scroll: Zoom"}
      </div>
    </div>
  );
}
