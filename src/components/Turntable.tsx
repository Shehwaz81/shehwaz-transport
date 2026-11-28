"use client";

import { useEffect, useRef, useState } from "react";
import { Rotate3d } from "lucide-react";

/*
 * Unit 878's tractor as a model the visitor can turn by hand. It tracks the pointer one to one
 * while held and coasts on release, like a wheel given a push. The model (public/unit-878.glb)
 * was generated from the fleet photographs, and loads only once the section is near the screen.
 */

const POSE = 2.5; // the front three-quarter view it comes to rest in
const FRICTION = 2.2; // how quickly a spin dies away, per second

export function Turntable() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<"waiting" | "ready" | "failed">("waiting");
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    const wrap = wrapRef.current!;
    const canvas = canvasRef.current!;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let dead = false;
    let cleanup = () => {};

    const start = async () => {
      try {
        const [THREE, { GLTFLoader }, { MeshoptDecoder }, { RoomEnvironment }] = await Promise.all([
          import("three"),
          import("three/examples/jsm/loaders/GLTFLoader.js"),
          import("three/examples/jsm/libs/meshopt_decoder.module.js"),
          import("three/examples/jsm/environments/RoomEnvironment.js"),
        ]);
        const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync("/unit-878.glb");
        if (dead) return;

        const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
        renderer.toneMapping = THREE.NeutralToneMapping;
        const scene = new THREE.Scene();
        const pmrem = new THREE.PMREMGenerator(renderer);
        const env = pmrem.fromScene(new RoomEnvironment(), 0.03);
        pmrem.dispose();
        scene.environment = env.texture;
        scene.environmentIntensity = 1;

        const model = gltf.scene;
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        const centre = box.getCenter(new THREE.Vector3());
        model.position.set(-centre.x, -box.min.y, -centre.z);
        const turn = new THREE.Group();
        turn.add(model);
        scene.add(turn);

        // contact shadow: a soft ellipse the size of the truck's footprint, turning with it
        const shade = document.createElement("canvas");
        shade.width = shade.height = 128;
        const ctx = shade.getContext("2d")!;
        const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 64);
        g.addColorStop(0, "rgba(2,6,18,0.75)");
        g.addColorStop(1, "rgba(2,6,18,0)");
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);
        const shadeTex = new THREE.CanvasTexture(shade);
        const shadeGeo = new THREE.PlaneGeometry(size.x * 1.35, size.z * 2.1);
        const shadeMat = new THREE.MeshBasicMaterial({ map: shadeTex, transparent: true, depthWrite: false, toneMapped: false });
        const shadow = new THREE.Mesh(shadeGeo, shadeMat);
        shadow.rotation.x = -Math.PI / 2;
        shadow.position.y = 0.002;
        turn.add(shadow);

        const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 50);
        const radius = Math.hypot(size.x, size.z) / 2;
        const mid = size.y * 0.46;

        let angle = POSE;
        let velocity = 0; // radians a second
        let raf = 0;
        let last = 0;
        let dragging = false;
        let lastX = 0;
        let lastT = 0;
        let w = 0;

        const draw = () => {
          turn.rotation.y = angle;
          renderer.render(scene, camera);
        };
        const frame = (now: number) => {
          raf = 0;
          const dt = Math.min(0.05, (now - last) / 1000);
          last = now;
          if (!dragging) {
            angle += velocity * dt;
            velocity *= Math.exp(-FRICTION * dt);
            if (Math.abs(velocity) < 0.015) velocity = 0;
          }
          draw();
          if (dragging || velocity) raf = requestAnimationFrame(frame);
        };
        const wake = () => {
          if (raf) return;
          last = performance.now();
          raf = requestAnimationFrame(frame);
        };

        const resize = () => {
          w = wrap.clientWidth;
          const h = wrap.clientHeight;
          if (!w || !h) return;
          renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
          renderer.setSize(w, h, false);
          camera.aspect = w / h;
          const half = (camera.fov * Math.PI) / 360;
          // far enough back that the truck fits whichever way it is turned, in a wide frame or a tall one
          const dist = Math.max(radius / Math.sin(Math.atan(Math.tan(half) * camera.aspect)), (size.y * 0.62) / Math.tan(half)) * 0.97;
          camera.position.set(0, mid + dist * 0.11, dist);
          camera.lookAt(0, mid, 0);
          camera.updateProjectionMatrix();
          draw();
        };
        const ro = new ResizeObserver(resize);
        ro.observe(wrap);
        resize();

        const down = (e: PointerEvent) => {
          wrap.setPointerCapture(e.pointerId);
          dragging = true;
          velocity = 0;
          lastX = e.clientX;
          lastT = e.timeStamp;
          wrap.dataset.held = "true";
          setTouched(true);
          wake();
        };
        const move = (e: PointerEvent) => {
          if (!dragging) return;
          const d = ((e.clientX - lastX) / w) * Math.PI * 1.5;
          const dt = Math.max(1, e.timeStamp - lastT) / 1000;
          angle += d;
          // a short memory of the hand's speed, for the hand-over when it lets go
          velocity = velocity * 0.4 + (d / dt) * 0.6;
          lastX = e.clientX;
          lastT = e.timeStamp;
        };
        const up = (e: PointerEvent) => {
          if (!dragging) return;
          dragging = false;
          delete wrap.dataset.held;
          // a hand that stopped before letting go leaves the truck where it is
          if (still || e.timeStamp - lastT > 90) velocity = 0;
          velocity = Math.max(-9, Math.min(9, velocity));
          wake();
        };
        const key = (e: KeyboardEvent) => {
          const dir = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
          if (!dir) return;
          e.preventDefault();
          setTouched(true);
          if (still) angle += dir * 0.4;
          else velocity = dir * 1.6;
          wake();
        };
        wrap.addEventListener("pointerdown", down);
        wrap.addEventListener("pointermove", move);
        wrap.addEventListener("pointerup", up);
        wrap.addEventListener("pointercancel", up);
        wrap.addEventListener("keydown", key);

        // It arrives turning and coasts to rest in its pose, which shows that it turns at all.
        if (!still) {
          velocity = -2.6;
          angle = POSE + 2.6 / FRICTION;
        }
        setState("ready");
        wake();

        cleanup = () => {
          cancelAnimationFrame(raf);
          ro.disconnect();
          wrap.removeEventListener("pointerdown", down);
          wrap.removeEventListener("pointermove", move);
          wrap.removeEventListener("pointerup", up);
          wrap.removeEventListener("pointercancel", up);
          wrap.removeEventListener("keydown", key);
          model.traverse((o) => {
            const m = o as import("three").Mesh;
            if (!m.isMesh) return;
            m.geometry.dispose();
            const mat = m.material as import("three").MeshStandardMaterial;
            for (const t of [mat.map, mat.normalMap, mat.metalnessMap, mat.roughnessMap]) t?.dispose();
            mat.dispose();
          });
          shadeTex.dispose();
          shadeGeo.dispose();
          shadeMat.dispose();
          env.dispose();
          renderer.dispose();
        };
        if (dead) cleanup();
      } catch {
        // No WebGL, or the model did not arrive: the photographs below carry the section.
        if (!dead) setState("failed");
      }
    };

    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        io.disconnect();
        start();
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(wrap);

    return () => {
      dead = true;
      io.disconnect();
      cleanup();
    };
  }, []);

  if (state === "failed") return null;

  return (
    <div
      ref={wrapRef}
      tabIndex={0}
      role="img"
      aria-label="A 3D model of unit 878's tractor. Drag it, or use the left and right arrow keys, to turn it round."
      className="turntable on-navy relative aspect-[4/3] w-full touch-pan-y overflow-hidden rounded-plate select-none sm:aspect-[16/10]"
    >
      <canvas ref={canvasRef} aria-hidden className={`absolute inset-0 size-full transition-opacity duration-500 ${state === "ready" ? "opacity-100" : "opacity-0"}`} />
      <p
        aria-hidden
        className={`pointer-events-none absolute inset-x-0 bottom-4 flex items-center justify-center gap-2 text-sm font-medium text-mist transition-opacity duration-300 ${state === "ready" && !touched ? "opacity-100" : "opacity-0"}`}
      >
        <Rotate3d className="size-4" />
        Drag to turn it round
      </p>
    </div>
  );
}
