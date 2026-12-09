"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { useAuth } from "@/hooks/use-auth";
import { apiFetch } from "@/lib/api";
import { BRAND } from "@/lib/constants";
import type { StatsData } from "@/lib/types";
import "./melli-home.css";

const COSMOS_URL =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261017_132919_c994332b-7f9d-43b5-933d-1e94faa91dd4.png";
const HANGING_COSMOS_URL =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261017_132924_764b726d-d37a-44cc-8eba-662d823d9a4c.png";
const IRIS_PETAL_URL =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261017_132926_a7892ae5-8052-4e4b-96a8-ccbdcaaaa5ad.png";
const PASSION_FLOWER_URL =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261017_132921_d71538ea-5066-4372-963a-2f2d6468374f.png";
const BEE_GLB_URL =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261017_132918_e8364d8f-7df2-4788-a725-dec28ec19af8.glb";
const WING_TEX_URL =
  "https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20261017_132814_3a56ac14-47d8-4e49-a163-94234dea5639.png";

const STAR_PATH =
  "M20 0c1.2 11.5 8.5 18.8 20 20-11.5 1.2-18.8 8.5-20 20-1.2-11.5-8.5-18.8-20-20C11.5 18.8 18.8 11.5 20 0z";

interface Keyframe {
  x: number;
  y: number;
  s: number;
  yaw: number;
  pitch: number;
  roll: number;
}

const DESKTOP_KEYS: Keyframe[] = [
  { x: -0.03, y: -0.12, s: 1.0, yaw: 150, pitch: 6, roll: -4 },
  { x: -0.3, y: -0.04, s: 1.0, yaw: 125, pitch: 10, roll: 6 },
  { x: 0.22, y: -0.3, s: 1.0, yaw: 40, pitch: -6, roll: -8 },
  { x: -0.22, y: 0.02, s: 0.96, yaw: 160, pitch: 8, roll: 4 },
  { x: 0.02, y: -0.08, s: 0.92, yaw: 105, pitch: 4, roll: 0 },
];

const MOBILE_KEYS: Keyframe[] = [
  { x: 0.05, y: -0.02, s: 0.75, yaw: 150, pitch: 6, roll: -4 },
  { x: 0.1, y: 0.12, s: 0.8, yaw: 125, pitch: 10, roll: 6 },
  { x: 0.15, y: -0.2, s: 0.75, yaw: 40, pitch: -6, roll: -8 },
  { x: 0.25, y: 0.2, s: 0.72, yaw: 160, pitch: 8, roll: 4 },
  { x: 0, y: 0.1, s: 0.7, yaw: 105, pitch: 4, roll: 0 },
];

function ease(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpAngle(a: number, b: number, t: number): number {
  const d = ((b - a + 540) % 360) - 180;
  return a + d * t;
}

export function BeeHome() {
  const { user } = useAuth();
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [loaderDone, setLoaderDone] = useState(false);
  const [canvasReady, setCanvasReady] = useState(false);

  const { data: stats } = useQuery<StatsData>({
    queryKey: ["stats"],
    queryFn: () => apiFetch<StatsData>("/stats"),
    staleTime: 30_000,
  });

  const lostHref = user ? "/lost/new" : "/login?returnTo=%2Flost%2Fnew";
  const foundHref = user ? "/found/new" : "/login?returnTo=%2Ffound%2Fnew";

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;

    let disposed = false;

    const finishLoading = () => {
      if (disposed) return;
      setLoaderDone(true);
      document.body.classList.add("loaded");
    };

    const loaderTimer = window.setTimeout(finishLoading, 2500);

    // 5a. IntersectionObserver for .reveal fade-ups
    const sections = Array.from(root.querySelectorAll<HTMLElement>("section"));
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("in");
          }
        }
      },
      { threshold: 0.3 }
    );
    sections.forEach((s) => io.observe(s));

    // Parallax + Nav dark theme
    const parallaxEls = Array.from(root.querySelectorAll<HTMLElement>("[data-speed]"));
    const updateDomScroll = () => {
      const vh = window.innerHeight || 1;
      for (const el of parallaxEls) {
        const sec = el.closest("section");
        if (!sec) continue;
        const p = -sec.getBoundingClientRect().top / vh;
        const speed = Number(el.dataset.speed || 0);
        const rot = Number(el.dataset.rot || 0);
        el.style.transform = `translate3d(0, ${p * speed * vh}px, 0) rotate(${p * rot}deg)`;
      }

      const probeY = vh * 0.06;
      const activeSec = sections.find((sec) => {
        const r = sec.getBoundingClientRect();
        return r.top <= probeY && r.bottom > probeY;
      });
      if (activeSec?.dataset.theme === "dark") {
        document.body.classList.add("on-dark");
      } else {
        document.body.classList.remove("on-dark");
      }
    };

    updateDomScroll();
    window.addEventListener("scroll", updateDomScroll, { passive: true });

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const navExtra = navigator as Navigator & { deviceMemory?: number };
    const lowPower =
      (navigator.hardwareConcurrency || 8) <= 2 || (navExtra.deviceMemory || 8) <= 2;

    if (reducedMotion || lowPower) {
      finishLoading();
      return () => {
        disposed = true;
        window.clearTimeout(loaderTimer);
        window.removeEventListener("scroll", updateDomScroll);
        io.disconnect();
        document.body.classList.remove("on-dark", "loaded");
      };
    }

    // 5c. Three.js scene setup
    let renderer: THREE.WebGLRenderer | null = null;
    let pmrem: THREE.PMREMGenerator | null = null;
    let envRT: THREE.WebGLRenderTarget | null = null;
    let wingTex: THREE.CanvasTexture | null = null;
    let rafId = 0;

    try {
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.15;
      renderer.setSize(window.innerWidth, window.innerHeight, false);

      const scene = new THREE.Scene();
      pmrem = new THREE.PMREMGenerator(renderer);
      envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envRT.texture;

      const camera = new THREE.PerspectiveCamera(
        30,
        window.innerWidth / Math.max(1, window.innerHeight),
        0.1,
        100
      );
      camera.position.set(0, 0, 10);

      const hemi = new THREE.HemisphereLight(0xf2eeff, 0x7a62c9, 1.3);
      const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.6);
      keyLight.position.set(3, 5, 6);
      const rimLight = new THREE.DirectionalLight(0xc8b8ff, 2.2);
      rimLight.position.set(-5, 2, -4);
      scene.add(hemi, keyLight, rimLight);

      const flight = new THREE.Group();
      const beeRoot = new THREE.Group();
      flight.add(beeRoot);
      scene.add(flight);

      const onResize = () => {
        if (!renderer) return;
        renderer.setSize(window.innerWidth, window.innerHeight, false);
        camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
        camera.updateProjectionMatrix();
      };
      window.addEventListener("resize", onResize);

      // Mouse tracking
      const mouse = { x: 0, y: 0, sx: 0, sy: 0 };
      const onPointerMove = (e: PointerEvent) => {
        mouse.x = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
        mouse.y = -(e.clientY / Math.max(1, window.innerHeight)) * 2 + 1;
      };
      window.addEventListener("pointermove", onPointerMove, { passive: true });

      // 5e. Procedural wings from black-keyed iridescent wing PNG
      const wingGroups: Array<{ group: THREE.Group; phase: number }> = [];
      let wingsBuiltAnchor: THREE.Vector3 | null = null;

      const buildWings = (anchor: THREE.Vector3, tex: THREE.CanvasTexture) => {
        const wingDefs = [
          { span: 0.72, sweep: -0.42, phase: 0, lift: 0.02 },
          { span: 0.52, sweep: -0.95, phase: -0.5, lift: -0.01 },
        ];
        const ghostOffsets: Array<[number, number]> = [
          [0, 0.95],
          [0.55, 0.28],
          [-0.55, 0.28],
        ];

        for (const sideMirror of [1, -1]) {
          const sideRoot = new THREE.Group();
          sideRoot.position.copy(anchor);
          sideRoot.scale.z = sideMirror;
          beeRoot.add(sideRoot);

          for (const w of wingDefs) {
            const sweepGroup = new THREE.Group();
            sweepGroup.rotation.y = w.sweep;
            sweepGroup.position.y = w.lift;
            sideRoot.add(sweepGroup);

            const geom = new THREE.PlaneGeometry(w.span, (w.span * 9) / 16);
            geom.translate(w.span / 2 - w.span * 0.03, 0, 0);
            geom.rotateX(-Math.PI / 2);
            geom.rotateY(-Math.PI / 2);

            for (const [offset, opacity] of ghostOffsets) {
              const flapGroup = new THREE.Group();
              const mat = new THREE.MeshBasicMaterial({
                map: tex,
                transparent: true,
                opacity,
                side: THREE.DoubleSide,
                depthWrite: false,
                color: 0xffffff,
                blending: THREE.NormalBlending,
              });
              const mesh = new THREE.Mesh(geom, mat);
              flapGroup.add(mesh);
              sweepGroup.add(flapGroup);
              wingGroups.push({ group: flapGroup, phase: w.phase + offset });
            }
          }
        }
      };

      const wingImg = new window.Image();
      wingImg.crossOrigin = "anonymous";
      wingImg.onload = () => {
        if (disposed) return;
        const off = document.createElement("canvas");
        off.width = 1024;
        off.height = 576;
        const ctx = off.getContext("2d");
        if (!ctx) return;
        ctx.drawImage(wingImg, 0, 0, 1024, 576);
        const imgData = ctx.getImageData(0, 0, 1024, 576);
        const d = imgData.data;
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i];
          const g = d[i + 1];
          const b = d[i + 2];
          const lum = (r * 0.3 + g * 0.59 + b * 0.11) / 255;
          const alpha = clamp((lum - 0.035) * 4.2, 0, 1) * 255;
          d[i + 3] = alpha;
          d[i] = Math.min(255, r * 1.5 + 30);
          d[i + 1] = Math.min(255, g * 1.5 + 30);
          d[i + 2] = Math.min(255, b * 1.5 + 40);
        }
        ctx.putImageData(imgData, 0, 0);
        wingTex = new THREE.CanvasTexture(off);
        wingTex.colorSpace = THREE.SRGBColorSpace;
        wingTex.needsUpdate = true;
        if (wingsBuiltAnchor && wingGroups.length === 0) {
          buildWings(wingsBuiltAnchor, wingTex);
        }
      };
      wingImg.src = WING_TEX_URL;

      // 5d. Load BEE_GLB & normalize
      let modelLoaded = false;
      const gltfLoader = new GLTFLoader();
      gltfLoader.load(
        BEE_GLB_URL,
        (gltf) => {
          if (disposed) return;
          const model = gltf.scene;
          model.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const mesh = obj as THREE.Mesh;
              mesh.frustumCulled = false;
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const m of mats) {
                if (m && "envMapIntensity" in m) {
                  (m as THREE.MeshStandardMaterial).envMapIntensity = 0.7;
                }
              }
            }
          });

          const holder = new THREE.Group();
          model.rotation.set(0, Math.PI / 2, 0);
          holder.add(model);

          const box1 = new THREE.Box3().setFromObject(holder);
          const size1 = new THREE.Vector3();
          box1.getSize(size1);
          const scaleFactor = 1 / Math.max(size1.x, size1.y, size1.z, 0.001);
          model.scale.multiplyScalar(scaleFactor);

          const box2 = new THREE.Box3().setFromObject(holder);
          const center = new THREE.Vector3();
          box2.getCenter(center);
          model.position.sub(center);

          const box3 = new THREE.Box3().setFromObject(holder);
          const anchor = new THREE.Vector3(
            box3.min.x + (box3.max.x - box3.min.x) * 0.66,
            box3.max.y * 0.86,
            (box3.max.z - box3.min.z) * 0.05
          );
          wingsBuiltAnchor = anchor;
          beeRoot.add(holder);

          if (wingTex && wingGroups.length === 0) {
            buildWings(anchor, wingTex);
          }

          modelLoaded = true;
          setCanvasReady(true);
          finishLoading();
        },
        undefined,
        () => {
          finishLoading();
        }
      );

      // 5f. Flight interpolation
      const targetAt = (rawP: number) => {
        const keys = window.innerWidth < 760 ? MOBILE_KEYS : DESKTOP_KEYS;
        const safeP = Number.isFinite(rawP) ? clamp(rawP, 0, keys.length - 1) : 0;
        const i = Math.min(keys.length - 2, Math.floor(safeP));
        const f = safeP - i;
        const t = ease(clamp((f - 0.12) / 0.76, 0, 1));
        const dive = Math.sin(t * Math.PI) * -0.22;
        const a = keys[i];
        const b = keys[i + 1];
        return {
          x: lerp(a.x, b.x, t),
          y: lerp(a.y, b.y, t) + dive,
          s: lerp(a.s, b.s, t) * (1 + Math.sin(t * Math.PI) * 0.12),
          yaw: lerpAngle(a.yaw, b.yaw, t),
          pitch: lerp(a.pitch, b.pitch, t),
          roll: lerp(a.roll, b.roll, t),
          moving: Math.sin(t * Math.PI),
        };
      };

      const cur = { ...DESKTOP_KEYS[0] };
      const clock = new THREE.Clock();

      // 5g. Animation loop
      const animate = () => {
        if (disposed) return;
        rafId = window.requestAnimationFrame(animate);
        const dt = Math.min(clock.getDelta(), 0.05);
        const elapsed = clock.getElapsedTime();

        const p = window.scrollY / Math.max(1, window.innerHeight);
        const tgt = targetAt(p);
        const k = 1 - Math.exp(-dt * 3.2);
        const kyaw = 1 - Math.exp(-dt * 2.6);

        const prevX = cur.x;
        const prevY = cur.y;
        cur.x = lerp(cur.x, tgt.x, k);
        cur.y = lerp(cur.y, tgt.y, k);
        cur.s = lerp(cur.s, tgt.s, k);
        cur.pitch = lerp(cur.pitch, tgt.pitch, k);
        cur.roll = lerp(cur.roll, tgt.roll, k);
        cur.yaw = lerpAngle(cur.yaw, tgt.yaw, kyaw);

        const vx = dt > 0 ? (cur.x - prevX) / dt : 0;
        const vy = dt > 0 ? (cur.y - prevY) / dt : 0;

        const km = 1 - Math.exp(-dt * 2);
        mouse.sx = lerp(mouse.sx, mouse.x, km);
        mouse.sy = lerp(mouse.sy, mouse.y, km);

        const halfH = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.position.z;
        const halfW = halfH * camera.aspect;
        const hover = Math.sin(elapsed * 2.1) * 0.045 + Math.sin(elapsed * 3.7) * 0.015;

        flight.position.set(
          cur.x * halfW + Math.sin(elapsed * 1.3) * 0.04 + mouse.sx * 0.12,
          cur.y * halfH + hover * halfH * 0.5 + mouse.sy * 0.08,
          Math.sin(elapsed * 0.9) * 0.15
        );
        const beeScale = halfH * 2 * 0.3 * cur.s;
        flight.scale.setScalar(beeScale);
        flight.rotation.set(0, THREE.MathUtils.degToRad(-(cur.yaw + mouse.sx * 12)), 0);

        const pitchDeg =
          cur.pitch - clamp(vy * 22, -28, 28) + Math.sin(elapsed * 2.1 + 1) * 3 + mouse.sy * 6;
        const rollDeg = cur.roll + clamp(vx * 18, -30, 30) + Math.sin(elapsed * 1.7) * 4;
        beeRoot.rotation.set(
          THREE.MathUtils.degToRad(rollDeg),
          0,
          THREE.MathUtils.degToRad(pitchDeg),
          "YZX"
        );

        const freq = 2 * Math.PI * (17 + tgt.moving * 5);
        for (const wg of wingGroups) {
          const a = Math.sin(elapsed * freq + wg.phase);
          wg.group.rotation.x = -0.25 + a * 0.95;
          wg.group.rotation.y = a * 0.18;
        }

        if (modelLoaded && renderer) {
          renderer.render(scene, camera);
        }
      };

      animate();

      return () => {
        disposed = true;
        window.clearTimeout(loaderTimer);
        window.cancelAnimationFrame(rafId);
        window.removeEventListener("scroll", updateDomScroll);
        window.removeEventListener("resize", onResize);
        window.removeEventListener("pointermove", onPointerMove);
        io.disconnect();
        document.body.classList.remove("on-dark", "loaded");
        wingTex?.dispose();
        envRT?.dispose();
        pmrem?.dispose();
        renderer?.dispose();
      };
    } catch {
      finishLoading();
      return () => {
        disposed = true;
        window.clearTimeout(loaderTimer);
        window.removeEventListener("scroll", updateDomScroll);
        io.disconnect();
        document.body.classList.remove("on-dark", "loaded");
      };
    }
  }, []);

  return (
    <div ref={rootRef} className="melli-home">
      {/* 4-point star loader */}
      <div className={`loader ${loaderDone ? "done" : ""}`} id="loader" aria-hidden={loaderDone}>
        <svg viewBox="0 0 40 40" aria-label="Loading Reunite AI">
          <path d={STAR_PATH} fill="#0d0b1a" />
        </svg>
      </div>

      {/* Fixed Navigation */}
      <nav className="nav" aria-label="Primary navigation">
        <a className="logo" href="#top" aria-label="Home">
          <svg viewBox="0 0 40 40" aria-hidden="true">
            <path d={STAR_PATH} fill="currentColor" />
          </svg>
        </a>
        <div className="nav__links">
          <Link href="/lost">Lost Section</Link>
          <Link href="/found">Found Section</Link>
          <Link href={lostHref}>Add Your Lost Item</Link>
          <Link href={foundHref}>Report Found Item</Link>
        </div>
        <Link className="nav__cta" href={user ? "/profile" : "/login"}>
          {user ? "My Profile" : "Buzz in!"}
        </Link>
      </nav>

      {/* Fixed WebGL 3D Bumblebee Canvas */}
      <canvas id="bee" ref={canvasRef} className={canvasReady ? "ready" : ""} aria-hidden="true" />

      <main id="main-content" tabIndex={-1} className="outline-none">
        {/* HERO */}
        <section className="hero" id="top" data-theme="light">
          <h1 data-speed="0.55">
            <span className="line">
              <span>Lost it. Found it.</span>
            </span>
            <span className="line">
              <span>Reunited by AI</span>
            </span>
          </h1>
          <Image
            className="flower flower--cosmos"
            data-speed="-0.25"
            data-rot="8"
            src={COSMOS_URL}
            alt=""
            width={1100}
            height={1100}
            unoptimized
            priority
          />
          <div className="hero__side">
            <p>
              Six AI agents compare photos, descriptions, campus locations and timing in seconds
            </p>
            <Link className="join" href={lostHref}>
              <i>
                <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M3 1l4 4-4 4" />
                </svg>
              </i>
              Buzz in!
            </Link>
          </div>
        </section>

        {/* SECTION 01 */}
        <section className="s1" id="about" data-theme="light">
          <Image
            className="flower flower--hang"
            data-speed="0.35"
            data-rot="-6"
            src={HANGING_COSMOS_URL}
            alt=""
            width={820}
            height={820}
            unoptimized
          />
          <div className="num reveal">01</div>
          <div className="text">
            <h2 className="title reveal d1">
              Explore this
              <br />
              Universe of
              <br />
              8-Signal AI
            </h2>
            <p className="copy reveal d2">
              {BRAND} pairs Gemini Vision &amp; OCR with a deterministic 8-signal engine — campus
              Dijkstra walking distances, temporal windows, text embeddings, and historical priors
              —{" "}
              {stats
                ? `currently tracking ${stats.reported} report(s), ${stats.matched} active match(es), ${stats.recovered} recovery case(s) (~${stats.avg_minutes_to_match} min avg match time).`
                : "actively correlating campus lost and found reports in real time."}
            </p>
            {process.env.NEXT_PUBLIC_APP_URL && (
              <p className="mt-4 text-xs opacity-80">
                <a
                  href={`${process.env.NEXT_PUBLIC_APP_URL.replace(/\/$/, "")}/#about`}
                  className="underline underline-offset-4 hover:opacity-100"
                >
                  Live Deployment: {process.env.NEXT_PUBLIC_APP_URL}
                </a>
              </p>
            )}
          </div>
        </section>

        {/* SECTION 02 (DARK) */}
        <section className="s2" id="access" data-theme="dark">
          <div className="text">
            <div className="num reveal">02</div>
            <h2 className="title reveal d1">
              Verify &amp;
              <br />
              Reunite Safely
            </h2>
            <p className="copy reveal d2">
              Hidden details stay encrypted off public listings. Claimants answer 3 adaptive
              hidden-profile questions plus a decoy trap before a QR code &amp; 6-digit OTP
              Security Desk handover unlocks.
            </p>
            <Link className="join reveal d3" href={foundHref}>
              <i>
                <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M3 1l4 4-4 4" />
                </svg>
              </i>
              Report Found
            </Link>
          </div>
          <Image
            className="flower flower--iris"
            data-speed="-0.3"
            data-rot="10"
            src={IRIS_PETAL_URL}
            alt=""
            width={820}
            height={820}
            unoptimized
          />
        </section>

        {/* SECTION 03 */}
        <section className="s3" data-theme="light">
          <Image
            className="flower flower--passion"
            data-speed="-0.2"
            data-rot="-10"
            src={PASSION_FLOWER_URL}
            alt=""
            width={760}
            height={760}
            unoptimized
          />
          <div className="text">
            <div className="num reveal">03</div>
            <h2 className="title reveal d1">
              Watch Agents
              <br />
              Match Live!
            </h2>
            <p className="copy reveal d2">
              Follow Intake, Vision, Entity Resolution, Retrieval, Fusion, Matcher, Decision, and
              Coordinator agents streaming live over SSE as lost campus items return to their owners.
            </p>
          </div>
        </section>

        {/* FOOTER */}
        <section className="foot" id="contact" data-theme="light">
          <div className="cta">
            <h2 className="title reveal">Prepared to reunite?</h2>
            <Link className="join reveal d1" href={lostHref}>
              <i>
                <svg viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
                  <path d="M3 1l4 4-4 4" />
                </svg>
              </i>
              Buzz in!
            </Link>
          </div>
          <div className="brand reveal">
            <strong>{BRAND}</strong>
            <span>Multi-agent campus Lost &amp; Found</span>
          </div>
          <div className="cols reveal d1">
            <div>
              <Link href="/lost">Lost Section</Link>
              <Link href="/found">Found Section</Link>
              <Link href={lostHref}>Add Lost Item</Link>
            </div>
            <div>
              <Link href={foundHref}>Report Found</Link>
              <Link href="/profile">My Profile</Link>
              <Link href="/admin">Security Desk</Link>
            </div>
          </div>
        </section>
      </main>

      {/* Fixed Bottom-Right Badge */}
      <div className="badge">
        <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <circle cx="6" cy="6" r="4.2" />
          <circle cx="14" cy="6" r="4.2" opacity=".75" />
          <circle cx="6" cy="14" r="4.2" opacity=".75" />
          <circle cx="14" cy="14" r="4.2" />
        </svg>
        Made by <b>{BRAND}</b>
      </div>
    </div>
  );
}
