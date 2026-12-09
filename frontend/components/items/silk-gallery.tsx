"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Box,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  User as UserIcon,
  X,
} from "lucide-react";
import * as THREE from "three";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { ApiError, apiFetch } from "@/lib/api";
import { BRAND } from "@/lib/constants";
import type { CampusNode, Item } from "@/lib/types";
import { buildItemAltText, formatDateTime, getCategoryLabel, optimizeCloudinaryUrl, timeAgo } from "@/lib/utils";
import { FilterBar, type FilterState } from "./filter-bar";
import { CategoryIcon } from "./category-icon";
import "./silk-gallery.css";

interface SilkGalleryProps {
  type: "lost" | "found";
  items: Item[];
  total: number;
  page: number;
  totalPages: number;
  filters: FilterState;
  nodes: CampusNode[];
  onFiltersChange: (next: FilterState) => void;
  onPageChange: (nextPage: number) => void;
}

const R = 18;
const RIN = 12.2;
const H = 6.2;
const PW = 1.36;
const PH = (1.36 * 763) / 567;
const PY = 1.95;
const OUTER_COUNT = 36;
const INNER_COUNT = 24;
const STEP = (Math.PI * 2) / OUTER_COUNT;

function isSmallQuery(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia(
    "(max-width: 819px), (orientation: portrait) and (max-width: 1100px), (orientation: landscape) and (max-height: 500px)"
  ).matches;
}

function makeVerticalGradientTexture(stops: Array<[number, string]>): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  for (const [pos, col] of stops) g.addColorStop(pos, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 4, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeFloorTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 1024;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(512, 512, (512 * RIN) / R, 512, 512, 512);
  g.addColorStop(0, "#D8C6A8");
  g.addColorStop(0.55, "#E3D4BA");
  g.addColorStop(1, "#DCCBAF");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 1024);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeRadialPlaneTexture(innerColor: string, innerStop: number): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(128, 128, 256 * innerStop * 0.5, 128, 128, 128);
  g.addColorStop(0, innerColor);
  g.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createItemCardTexture(
  item: Item,
  maxAnisotropy: number,
  isPrivacyHidden: boolean
): THREE.CanvasTexture {
  const W = 568;
  const Hpx = 764;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = Hpx;
  const ctx = c.getContext("2d")!;

  const drawFallbackArtwork = () => {
    ctx.fillStyle = "#FAF5EC";
    ctx.fillRect(0, 0, W, Hpx);
    ctx.fillStyle = "#EFE6D6";
    ctx.fillRect(36, 36, W - 72, Hpx - 72);

    ctx.strokeStyle = "rgba(30, 27, 26, 0.16)";
    ctx.lineWidth = 2;
    ctx.strokeRect(52, 52, W - 104, Hpx - 104);

    // Architectural centerpiece silhouette
    ctx.fillStyle = item.type === "found" ? "rgba(14, 124, 134, 0.14)" : "rgba(91, 59, 209, 0.12)";
    ctx.beginPath();
    ctx.arc(W / 2, Hpx / 2 - 40, 120, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#1E1B1A";
    ctx.font = '600 22px "DM Mono", monospace';
    ctx.textAlign = "center";
    ctx.fillText(item.type === "found" ? "FOUND ARCHIVE" : "LOST ARCHIVE", W / 2, 130);

    ctx.font = '500 36px "Newsreader", Georgia, serif';
    ctx.fillText(getCategoryLabel(item.category).slice(0, 22), W / 2, Hpx / 2 - 30);

    ctx.fillStyle = "rgba(30,27,26,0.65)";
    ctx.font = '400 24px "DM Mono", monospace';
    ctx.fillText(item.location_node, W / 2, Hpx / 2 + 18);

    if (isPrivacyHidden) {
      ctx.fillStyle = "#1E1B1A";
      ctx.font = '500 18px "DM Mono", monospace';
      ctx.fillText("PHOTO SHIELDED FOR PRIVACY", W / 2, Hpx - 110);
    }
  };

  drawFallbackArtwork();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;

  const photo = item.photos[0];
  if (photo && !isPrivacyHidden) {
    const img = new window.Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const pad = 34;
      const innerW = W - pad * 2;
      const innerH = Hpx - pad * 2;
      ctx.fillStyle = "#EFE6D6";
      ctx.fillRect(0, 0, W, Hpx);

      const scale = Math.max(innerW / img.width, innerH / img.height);
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = pad + (innerW - dw) / 2;
      const dy = pad + (innerH - dh) / 2;

      ctx.save();
      ctx.beginPath();
      ctx.rect(pad, pad, innerW, innerH);
      ctx.clip();
      ctx.drawImage(img, dx, dy, dw, dh);
      ctx.restore();

      tex.needsUpdate = true;
    };
    img.src = photo;
  }

  return tex;
}

function createLabelTexture(item: Item): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 640;
  c.height = 260;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 640, 260);
  ctx.fillStyle = "#1E1B1A";

  const draw = () => {
    ctx.clearRect(0, 0, 640, 260);
    ctx.fillStyle = "rgba(30, 27, 26, 1)";
    ctx.font = '500 54px "Newsreader", Georgia, serif';
    ctx.fillText(`${item.location_node} · ${getCategoryLabel(item.category)}`.slice(0, 26), 30, 82);

    ctx.font = 'italic 400 50px "Newsreader", Georgia, serif';
    ctx.fillText(item.title.slice(0, 26), 30, 150);

    ctx.fillStyle = "rgba(30, 27, 26, 0.7)";
    ctx.font = '400 30px "DM Mono", monospace';
    const refTime = item.type === "found" ? item.found_at || item.created_at : item.time_to || item.created_at;
    ctx.fillText(`${item.status.toUpperCase()} · ${timeAgo(refTime)}`.slice(0, 32), 30, 215);
  };

  draw();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (typeof document !== "undefined" && document.fonts) {
    void document.fonts.ready.then(() => {
      draw();
      tex.needsUpdate = true;
    });
  }
  return tex;
}

export function SilkGalleryCatalog({
  type,
  items,
  total,
  page,
  totalPages,
  filters,
  nodes,
  onFiltersChange,
  onPageChange,
}: SilkGalleryProps) {
  const router = useRouter();
  const { user } = useAuth();
  const isLost = type === "lost";

  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const headlineRef = useRef<HTMLHeadingElement>(null);
  const enterRef = useRef<HTMLButtonElement>(null);

  const [entered, setEntered] = useState(false);
  const [noWebglMode] = useState(() => {
    if (typeof window === "undefined") return false;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const navExtra = navigator as Navigator & { deviceMemory?: number };
    const lowPower =
      (navigator.hardwareConcurrency || 8) <= 2 || (navExtra.deviceMemory || 8) <= 2;
    let hasGl = true;
    try {
      const c = document.createElement("canvas");
      hasGl = Boolean(c.getContext("webgl2") || c.getContext("webgl"));
    } catch {
      hasGl = false;
    }
    return reduced || lowPower || !hasGl;
  });
  const [viewMode, setViewMode] = useState<"gallery" | "list">(() =>
    noWebglMode ? "list" : "gallery"
  );
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const [selectedItem, setSelectedItem] = useState<Item | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [savedItems, setSavedItems] = useState<Item[]>([]);
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [openAccordion, setOpenAccordion] = useState<string | null>("ai");
  const [pillState, setPillState] = useState<{ show: boolean; x: number; y: number }>({
    show: false,
    x: 0,
    y: 0,
  });
  const [dragging, setDragging] = useState(false);
  const [hoveringFrame, setHoveringFrame] = useState(false);

  const ctaPath = isLost ? "/lost/new" : "/found/new";
  const ctaHref = user ? ctaPath : `/login?returnTo=${encodeURIComponent(ctaPath)}`;

  // Guarantee non-empty gallery display even when filter matches 0 items
  const galleryItems = useMemo<Item[]>(() => {
    if (items.length > 0) return items;
    return [
      {
        id: "placeholder-1",
        type,
        is_owner: false,
        status: "open",
        title: isLost ? "No Lost Reports Match Filter" : "No Found Reports Match Filter",
        category: "other",
        color: "taupe",
        description: "Adjust filters or submit a new report so Reunite AI can match campus items.",
        location_node: "LIBRARY",
        value_tier: "medium",
        public_profile: {},
        photos: [],
        photo_public: true,
        sensitive_photo: false,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];
  }, [items, type, isLost]);

  // Camera + interactive controller refs
  const controlRef = useRef<{
    stepBy: (d: number) => void;
    stepBack: () => void;
    focusSlot: (idx: number) => void;
  } | null>(null);

  // Position "ENTER THE COLLECTION →" directly right of measured H1 edge
  useEffect(() => {
    const alignEnter = () => {
      const h = headlineRef.current;
      const link = enterRef.current;
      const root = rootRef.current;
      if (!h || !link || !root) return;
      if (isSmallQuery()) {
        link.style.left = "";
        return;
      }
      const rect = h.getBoundingClientRect();
      const parentRect = h.parentElement!.getBoundingClientRect();
      const u = Math.min(window.innerWidth / 1440, window.innerHeight / 900);
      link.style.left = `${rect.right - parentRect.left + 26 * u}px`;
    };
    alignEnter();
    window.addEventListener("resize", alignEnter);
    if (document.fonts) {
      void document.fonts.ready.then(alignEnter);
    }
    return () => window.removeEventListener("resize", alignEnter);
  }, [type, viewMode]);

  // Keyboard shortcut Cmd/Ctrl+K opens List + Filter
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSelectedItem(null);
        setViewMode((v) => (v === "list" ? "gallery" : "list"));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Build Three.js Curved Silk Room
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || noWebglMode) return;

    let disposed = false;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true });
    } catch {
      return;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setSize(window.innerWidth, window.innerHeight);
    stage.innerHTML = "";
    stage.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#F7F1E6");
    scene.fog = new THREE.Fog("#F7F1E6", 10, 46);

    const camera = new THREE.PerspectiveCamera(
      window.innerWidth >= window.innerHeight ? 56 : 70,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.05,
      100
    );

    const hemi = new THREE.HemisphereLight(0xfffdf6, 0xe9cfa6, 1.55);
    const amb = new THREE.AmbientLight(0xfff6e6, 0.55);
    scene.add(hemi, amb);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();

    // Outer & inner walls, floor, ceiling
    const outerTex = makeVerticalGradientTexture([
      [0, "#EFE6D4"],
      [0.2, "#F8F2E7"],
      [0.6, "#F8F2E7"],
      [0.86, "#F2EADB"],
      [1, "#E3D5BC"],
    ]);
    const outerWall = new THREE.Mesh(
      new THREE.CylinderGeometry(R, R, H, 160, 1, true),
      new THREE.MeshBasicMaterial({ map: outerTex, side: THREE.BackSide })
    );
    outerWall.position.y = 3.1;
    scene.add(outerWall);

    const innerTex = makeVerticalGradientTexture([
      [0, "#F1E8D8"],
      [0.3, "#FBF7EF"],
      [0.8, "#F7F1E6"],
      [1, "#E6D9C2"],
    ]);
    const innerPillar = new THREE.Mesh(
      new THREE.CylinderGeometry(RIN, RIN, H, 120, 1, true),
      new THREE.MeshBasicMaterial({ map: innerTex, side: THREE.FrontSide })
    );
    innerPillar.position.y = 3.1;
    scene.add(innerPillar);

    const floorTex = makeFloorTexture();
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(R, 160),
      new THREE.MeshBasicMaterial({ map: floorTex })
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const ceiling = new THREE.Mesh(
      new THREE.CircleGeometry(R, 160),
      new THREE.MeshBasicMaterial({ color: "#F5EEE2", side: THREE.BackSide })
    );
    ceiling.rotation.x = -Math.PI / 2;
    ceiling.position.y = H;
    scene.add(ceiling);

    const haloTex = makeRadialPlaneTexture("rgba(255,255,255,0.95)", 0.35);
    const shadowTex = makeRadialPlaneTexture("rgba(60,45,30,0.25)", 0.25);

    const haloMat = new THREE.MeshBasicMaterial({
      map: haloTex,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    });
    const frameMat = new THREE.MeshBasicMaterial({ color: "#1E1B1A" });

    const itemTexCache = new Map<string, THREE.CanvasTexture>();
    const labelTexCache = new Map<string, THREE.CanvasTexture>();
    const getTexForItem = (item: Item) => {
      if (!itemTexCache.has(item.id)) {
        const isPrivacyHidden =
          item.type === "found" &&
          (item.sensitive_photo || !item.photo_public || item.photos.length === 0);
        itemTexCache.set(item.id, createItemCardTexture(item, maxAniso, isPrivacyHidden));
      }
      return itemTexCache.get(item.id)!;
    };
    const getLabelForItem = (item: Item) => {
      if (!labelTexCache.has(item.id)) {
        labelTexCache.set(item.id, createLabelTexture(item));
      }
      return labelTexCache.get(item.id)!;
    };

    const printPlanes: THREE.Mesh[] = [];
    const slotMeta: Array<{
      slotIdx: number;
      angle: number;
      wall: "outer" | "inner";
      item: Item;
      plane: THREE.Mesh;
    }> = [];

    const addFramedSlot = (
      slotIdx: number,
      angle: number,
      wall: "outer" | "inner",
      item: Item
    ) => {
      const grp = new THREE.Group();
      const radius = wall === "outer" ? 17.98 : 12.22;
      const gx = radius * Math.cos(angle);
      const gz = radius * Math.sin(angle);
      grp.position.set(gx, 0, gz);
      if (wall === "outer") {
        grp.lookAt(0, 0, 0);
      } else {
        grp.lookAt(gx * 2, 0, gz * 2);
      }

      const halo = new THREE.Mesh(new THREE.PlaneGeometry(2.1 * PW, 1.75 * PH), haloMat);
      halo.position.set(0, PY + 0.05, 0.005);

      const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.25 * PW, 1.18 * PH), shadowMat);
      shadow.position.set(0.05, PY - 0.06, 0.01);

      const frame = new THREE.Mesh(new THREE.BoxGeometry(PW + 0.07, PH + 0.07, 0.06), frameMat);
      frame.position.set(0, PY, 0.045);

      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(PW, PH),
        new THREE.MeshBasicMaterial({ map: getTexForItem(item) })
      );
      plane.position.set(0, PY, 0.077);
      plane.userData = { slotIdx, item };
      printPlanes.push(plane);

      const labelW = 0.92;
      const labelH = (0.92 * 260) / 640;
      const label = new THREE.Mesh(
        new THREE.PlaneGeometry(labelW, labelH),
        new THREE.MeshBasicMaterial({ map: getLabelForItem(item), transparent: true })
      );
      label.position.set(-PW / 2 + 0.46, PY - PH / 2 - 0.42, 0.02);

      grp.add(halo, shadow, frame, plane, label);
      scene.add(grp);
      slotMeta.push({ slotIdx, angle, wall, item, plane });
    };

    for (let s = 0; s < OUTER_COUNT; s++) {
      const item = galleryItems[s % galleryItems.length];
      addFramedSlot(s, s * STEP, "outer", item);
    }
    for (let k = 0; k < INNER_COUNT; k++) {
      const item = galleryItems[(k + 4) % galleryItems.length];
      const ang = (k + 0.5) * ((Math.PI * 2) / INNER_COUNT);
      addFramedSlot(OUTER_COUNT + k, ang, "inner", item);
    }

    const getWalkOffset = () => {
      const portraitSmall = isSmallQuery() && window.innerHeight > window.innerWidth;
      return portraitSmall ? 0.14 + 0.9 * STEP : 0.14;
    };

    const getWalkPose = () => {
      const portraitSmall = isSmallQuery() && window.innerHeight > window.innerWidth;
      return portraitSmall
        ? { r: 15.4, yaw: -0.42, y: 1.9, pitch: -0.1 }
        : { r: 15.6, yaw: -0.3, y: 1.92, pitch: -0.12 };
    };

    const getFocusPose = (wall: "outer" | "inner") => {
      const portraitSmall = isSmallQuery() && window.innerHeight > window.innerWidth;
      if (portraitSmall) {
        return wall === "outer"
          ? { r: R - 5.2, yaw: Math.PI / 2, y: PY - 1.05, pitch: 0 }
          : { r: RIN + 5.2, yaw: -Math.PI / 2, y: PY - 1.05, pitch: 0 };
      }
      return wall === "outer"
        ? { r: R - 4.26, yaw: Math.PI / 2, y: PY - 0.52, pitch: 0 }
        : { r: RIN + 4.26, yaw: -Math.PI / 2, y: PY - 0.52, pitch: 0 };
    };

    const D0 = getWalkOffset();
    const walk0 = getWalkPose();
    let targetTh = D0;
    const pose = { th: D0 + 0.16, r: walk0.r - 0.35, yaw: walk0.yaw, y: walk0.y, pitch: walk0.pitch };
    let activeFocusIdx: number | null = null;

    type GlideState = {
      startTime: number;
      duration: number;
      from: typeof pose;
      to: typeof pose;
      isIntro?: boolean;
    };
    let glide: GlideState | null = {
      startTime: performance.now(),
      duration: 1400,
      from: { ...pose },
      to: { th: D0, ...walk0 },
      isIntro: true,
    };

    const startFocus = (slotIdx: number) => {
      const meta = slotMeta.find((s) => s.slotIdx === slotIdx);
      if (!meta) return;
      let bestAngle = meta.angle;
      while (bestAngle - pose.th > Math.PI) bestAngle -= Math.PI * 2;
      while (bestAngle - pose.th < -Math.PI) bestAngle += Math.PI * 2;

      const fp = getFocusPose(meta.wall);
      glide = {
        startTime: performance.now(),
        duration: 950,
        from: { ...pose },
        to: { th: bestAngle, ...fp },
      };
      activeFocusIdx = slotIdx;
      setFocusedIndex(slotIdx);
      if (isSmallQuery()) {
        setPillState({ show: true, x: window.innerWidth / 2, y: window.innerHeight * 0.55 });
      }
    };

    const stepBack = () => {
      if (activeFocusIdx === null) return;
      const dOff = getWalkOffset();
      const wp = getWalkPose();
      targetTh = pose.th + dOff;
      glide = {
        startTime: performance.now(),
        duration: 950,
        from: { ...pose },
        to: { th: targetTh, ...wp },
      };
      activeFocusIdx = null;
      setFocusedIndex(null);
      setPillState((p) => ({ ...p, show: false }));
    };

    const stepBy = (dir: number) => {
      if (activeFocusIdx !== null) stepBack();
      const dOff = getWalkOffset();
      targetTh = (Math.round((targetTh - dOff) / STEP) - dir) * STEP + dOff;
    };

    controlRef.current = { stepBy, stepBack, focusSlot: startFocus };

    // Raycaster & pointer interaction
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let ptrDown = false;
    let dragged = false;
    let downX = 0;
    let downY = 0;
    let downTh = 0;

    const hitTest = (clientX: number, clientY: number) => {
      ndc.x = (clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      ndc.y = -(clientY / Math.max(1, window.innerHeight)) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(printPlanes, false);
      return hits[0] || null;
    };

    const onWheel = (e: WheelEvent) => {
      if (selectedItem || viewMode === "list") return;
      e.preventDefault();
      if (activeFocusIdx !== null) stepBack();
      const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      targetTh += -dy * 0.0016;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (selectedItem || viewMode === "list") return;
      ptrDown = true;
      dragged = false;
      downX = e.clientX;
      downY = e.clientY;
      downTh = targetTh;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (selectedItem || viewMode === "list") return;
      if (ptrDown) {
        const dx = e.clientX - downX;
        const dy = e.clientY - downY;
        if (!dragged && Math.hypot(dx, dy) > 6) {
          dragged = true;
          setDragging(true);
          if (activeFocusIdx !== null) stepBack();
        }
        if (dragged) {
          const mult = isSmallQuery() ? 0.0042 : 0.0022;
          const primary = Math.abs(dx) > Math.abs(dy) ? dx : dy;
          targetTh = downTh + primary * mult;
          return;
        }
      }

      const hit = hitTest(e.clientX, e.clientY);
      const hitSlot = hit ? (hit.object.userData.slotIdx as number) : null;
      setHoveringFrame(hitSlot !== null);
      if (activeFocusIdx !== null && hitSlot === activeFocusIdx) {
        setPillState({ show: true, x: e.clientX, y: e.clientY });
      } else if (activeFocusIdx !== null && !isSmallQuery()) {
        setPillState((p) => ({ ...p, show: false }));
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!ptrDown) return;
      ptrDown = false;
      setDragging(false);
      if (dragged) return;

      const hit = hitTest(e.clientX, e.clientY);
      if (!hit) {
        if (activeFocusIdx !== null) stepBack();
        return;
      }
      const slotIdx = hit.object.userData.slotIdx as number;
      const item = hit.object.userData.item as Item;
      if (activeFocusIdx === slotIdx) {
        setSelectedItem(item);
      } else {
        startFocus(slotIdx);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (selectedItem || viewMode === "list") {
        if (e.key === "Escape") {
          setSelectedItem(null);
          setDrawerOpen(false);
        }
        return;
      }
      if (e.key === "ArrowRight" || e.key === "ArrowDown") stepBy(1);
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") stepBy(-1);
      else if (e.key === "Escape" && activeFocusIdx !== null) stepBack();
    };

    const onResize = () => {
      camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
      camera.fov = window.innerWidth >= window.innerHeight ? 56 : 70;
      camera.updateProjectionMatrix();
      renderer.setSize(window.innerWidth, window.innerHeight);
    };

    const domEl = renderer.domElement;
    domEl.addEventListener("wheel", onWheel, { passive: false });
    domEl.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", onResize);

    // Trigger entrance reveal
    const veilTimer = window.setTimeout(() => {
      if (!disposed) setEntered(true);
    }, 80);

    let lastNow = performance.now();
    let rafId = 0;

    const animate = () => {
      if (disposed) return;
      rafId = window.requestAnimationFrame(animate);
      const now = performance.now();
      const dt = Math.min((now - lastNow) / 1000, 0.05);
      lastNow = now;

      if (glide) {
        const elapsed = now - glide.startTime;
        const u = Math.min(1, elapsed / glide.duration);
        if (glide.isIntro) {
          const eExpo = u === 1 ? 1 : 1 - Math.pow(2, -10 * u);
          pose.th = glide.from.th + (glide.to.th - glide.from.th) * eExpo;
          pose.r = glide.from.r + (glide.to.r - glide.from.r) * eExpo;
          pose.yaw = glide.from.yaw + (glide.to.yaw - glide.from.yaw) * eExpo;
          pose.y = glide.from.y + (glide.to.y - glide.from.y) * eExpo;
          pose.pitch = glide.from.pitch + (glide.to.pitch - glide.from.pitch) * eExpo;
        } else {
          const eQuart = 1 - Math.pow(1 - u, 4);
          const eQuad = 1 - Math.pow(1 - u, 2);
          const eCubic = 1 - Math.pow(1 - u, 3);
          pose.th = glide.from.th + (glide.to.th - glide.from.th) * eQuart;
          pose.yaw = glide.from.yaw + (glide.to.yaw - glide.from.yaw) * eQuad;
          pose.r = glide.from.r + (glide.to.r - glide.from.r) * eCubic;
          pose.y = glide.from.y + (glide.to.y - glide.from.y) * eCubic;
          pose.pitch = glide.from.pitch + (glide.to.pitch - glide.from.pitch) * eCubic;
        }
        if (u >= 1) glide = null;
      } else if (activeFocusIdx === null) {
        const k = 1 - Math.exp(-dt / 0.36);
        pose.th += (targetTh - pose.th) * k;
        const wp = getWalkPose();
        pose.r += (wp.r - pose.r) * k;
        pose.yaw += (wp.yaw - pose.yaw) * k;
        pose.y += (wp.y - pose.y) * k;
        pose.pitch += (wp.pitch - pose.pitch) * k;
      }

      const cx = pose.r * Math.cos(pose.th);
      const cz = pose.r * Math.sin(pose.th);
      camera.position.set(cx, pose.y, cz);

      const tanX = Math.sin(pose.th);
      const tanZ = -Math.cos(pose.th);
      const normX = Math.cos(pose.th);
      const normZ = Math.sin(pose.th);
      const dirX = Math.cos(pose.yaw) * tanX + Math.sin(pose.yaw) * normX;
      const dirZ = Math.cos(pose.yaw) * tanZ + Math.sin(pose.yaw) * normZ;
      camera.lookAt(cx + dirX, pose.y + pose.pitch, cz + dirZ);

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      disposed = true;
      window.clearTimeout(veilTimer);
      window.cancelAnimationFrame(rafId);
      domEl.removeEventListener("wheel", onWheel);
      domEl.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", onResize);
      for (const tex of itemTexCache.values()) tex.dispose();
      for (const tex of labelTexCache.values()) tex.dispose();
      outerTex.dispose();
      innerTex.dispose();
      floorTex.dispose();
      haloTex.dispose();
      shadowTex.dispose();
      renderer.dispose();
    };
  }, [galleryItems, noWebglMode, selectedItem, viewMode]);

  const toggleSaveItem = useCallback((item: Item) => {
    setSavedItems((prev) => {
      const exists = prev.some((i) => i.id === item.id);
      if (exists) {
        toast.info("Removed from watchlist");
        return prev.filter((i) => i.id !== item.id);
      }
      toast.success("Added to your Watchlist drawer");
      return [...prev, item];
    });
    setDrawerOpen(true);
  }, []);

  const handleClaim = async (item: Item) => {
    if (!user) {
      router.push(`/login?returnTo=${encodeURIComponent(`/found/${item.id}`)}`);
      return;
    }
    setClaimingId(item.id);
    try {
      const res = await apiFetch<{ match_id: string }>(`/matches/${item.id}/claim`, {
        method: "POST",
      });
      toast.success("Claim opened! Starting ownership verification.");
      router.push(`/matches/${res.match_id}`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Could not initiate claim.");
    } finally {
      setClaimingId(null);
    }
  };

  const relatedItems = useMemo(() => {
    if (!selectedItem) return [];
    const others = galleryItems.filter((i) => i.id !== selectedItem.id);
    return [selectedItem, ...others.slice(0, 3)];
  }, [selectedItem, galleryItems]);

  const isOverlayOpen = Boolean(selectedItem) || viewMode === "list";

  return (
    <div ref={rootRef} className={`silk-room ${entered ? "entered" : ""}`}>
      {/* Fixed Silk Room Header */}
      <header className={`s-nav ${isOverlayOpen ? "solid" : ""}`}>
        <Link href="/" className="s-logo">
          {BRAND}
        </Link>
        <nav aria-label="Primary sections" className="s-nav-links">
          <Link href="/lost" className={isLost ? "active" : ""}>
            Lost Section
          </Link>
          <Link href="/found" className={!isLost ? "active" : ""}>
            Found Section
          </Link>
          <Link href={user ? "/lost/new" : "/login?returnTo=%2Flost%2Fnew"}>
            Add Lost
          </Link>
          <Link href={user ? "/found/new" : "/login?returnTo=%2Ffound%2Fnew"}>
            Report Found
          </Link>
          <button
            type="button"
            onClick={() => {
              setSelectedItem(null);
              setViewMode("list");
            }}
            className="cursor-pointer opacity-80 hover:opacity-100"
          >
            Index
          </button>
        </nav>

        <div className="s-nav-right">
          <button
            type="button"
            className="s-search-pill"
            onClick={() => {
              setSelectedItem(null);
              setViewMode("list");
            }}
          >
            <Search className="h-3 w-3" aria-hidden="true" />
            <span>Search…</span>
            <span className="sr-only"> item catalog</span>
            <kbd>⌘K</kbd>
          </button>

          <Link href={ctaHref} className="s-status-pill">
            {isLost ? "+ Lost" : "+ Found"}
          </Link>

          <Link
            href={user ? "/profile" : "/login"}
            className="s-icon-btn"
            aria-label={user ? "My Profile" : "Log in"}
          >
            <UserIcon className="h-4 w-4" strokeWidth={1.6} />
          </Link>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="s-icon-btn"
            aria-label="Open Watchlist Drawer"
          >
            <ShoppingBag className="h-4 w-4" strokeWidth={1.6} />
            {savedItems.length > 0 && (
              <span className="s-badge-cnt">{savedItems.length}</span>
            )}
          </button>
        </div>
      </header>

      {/* 3D Curved Passage Canvas */}
      <div
        id="gallery"
        ref={stageRef}
        className={`${dragging ? "dragging" : ""} ${hoveringFrame ? "pointer" : ""}`}
      />
      <div id="veil" aria-hidden="true" />

      {/* Gallery Overlay UI */}
      <div className={`gui ${isOverlayOpen ? "hidden" : ""}`}>
        <div className="s-arrows">
          <button
            type="button"
            className="s-arrow-btn"
            aria-label="Previous item"
            onClick={() => controlRef.current?.stepBy(-1)}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <button
            type="button"
            className="s-arrow-btn"
            aria-label="Next item"
            onClick={() => controlRef.current?.stepBy(1)}
          >
            <ArrowRight className="h-5 w-5" />
          </button>
        </div>

        <div className="s-hint">
          {focusedIndex !== null ? (
            <>
              <div>Click the frame to open item</div>
              <div>Esc or click away to step back</div>
            </>
          ) : (
            <>
              <div>Scroll or drag to walk round</div>
              <div>Click any frame to look closer</div>
            </>
          )}
        </div>

        <div className="s-toggle" role="group" aria-label="Catalog view mode">
          <button
            type="button"
            className={viewMode === "gallery" ? "active" : ""}
            onClick={() => {
              setSelectedItem(null);
              setViewMode("gallery");
            }}
          >
            GALLERY
          </button>
          <button
            type="button"
            className={viewMode === "list" ? "active" : ""}
            onClick={() => {
              setSelectedItem(null);
              setViewMode("list");
            }}
          >
            LIST
          </button>
        </div>

        <div className="s-caption">
          <p className="s-kicker">
            {isLost
              ? `YOU ARE WALKING PAST · ${total} LOST REPORTS`
              : `YOU ARE WALKING PAST · ${total} FOUND ITEMS`}
          </p>
          <div className="s-headline-wrap">
            <h1 ref={headlineRef} className="s-headline">
              {isLost ? "THE LOST ARCHIVE" : "THE FOUND ARCHIVE"}
            </h1>
            <button
              ref={enterRef}
              type="button"
              className="s-enter-link"
              onClick={() => setViewMode("list")}
            >
              ENTER THE COLLECTION →
            </button>
          </div>
        </div>
      </div>

      {/* Cursor Follow Pill */}
      <div
        className={`s-pill ${pillState.show && !isOverlayOpen ? "show" : ""}`}
        style={{ left: pillState.x, top: pillState.y }}
      >
        OPEN THE ITEM
      </div>

      {/* Focused Item Product Page Overlay (#page) */}
      <section id="page" className={selectedItem ? "open" : ""} aria-hidden={!selectedItem}>
        {selectedItem && (
          <div>
            <div className="s-page-grid">
              <div className="s-page-left">
                <div className="s-page-frame">
                  {selectedItem.photos[0] &&
                  !(
                    selectedItem.type === "found" &&
                    (selectedItem.sensitive_photo || !selectedItem.photo_public)
                  ) ? (
                    <Image
                      src={optimizeCloudinaryUrl(selectedItem.photos[0], 900)}
                      alt={buildItemAltText(selectedItem)}
                      width={520}
                      height={700}
                      unoptimized={selectedItem.photos[0].startsWith("data:")}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-3 p-6 text-center">
                      <CategoryIcon category={selectedItem.category} className="h-14 w-14 opacity-70" />
                      <span className="font-mono text-xs uppercase tracking-widest opacity-65">
                        {selectedItem.type === "found"
                          ? "Photo Shielded for Privacy"
                          : "No Photo Uploaded"}
                      </span>
                    </div>
                  )}
                </div>

                <div
                  className="mt-8 flex items-center justify-between text-xs uppercase tracking-widest"
                  style={{ width: "calc(360 * var(--w))", fontFamily: "var(--font-mono-silk)" }}
                >
                  <span>{selectedItem.status}</span>
                  <Link
                    href={`/${selectedItem.type}/${selectedItem.id}`}
                    className="inline-flex items-center gap-1.5 hover:underline"
                  >
                    <Box className="h-4 w-4" /> Full Page &amp; Campus Map
                  </Link>
                  <button
                    type="button"
                    onClick={() => toggleSaveItem(selectedItem)}
                    aria-label="Save item to watchlist"
                    className="cursor-pointer"
                  >
                    <Bookmark className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="s-page-right px-4 sm:px-0">
                <button
                  type="button"
                  onClick={() => setSelectedItem(null)}
                  className="mb-5 inline-flex items-center gap-2 text-xs uppercase tracking-widest opacity-70 hover:opacity-100 cursor-pointer"
                  style={{ fontFamily: "var(--font-mono-silk)" }}
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to 3D Gallery
                </button>

                <h2 className="s-page-title">{selectedItem.title}</h2>
                <p className="s-page-sub">
                  {selectedItem.location_node} ·{" "}
                  {formatDateTime(selectedItem.found_at || selectedItem.created_at)}
                </p>
                <p className="s-page-desc">{selectedItem.description}</p>

                <div className="mt-6 space-y-4">
                  <div>
                    <p
                      className="mb-2 text-[11px] uppercase tracking-widest opacity-60"
                      style={{ fontFamily: "var(--font-mono-silk)" }}
                    >
                      Classification &amp; Color
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <span className="s-chip on">{getCategoryLabel(selectedItem.category)}</span>
                      {selectedItem.color && <span className="s-chip">{selectedItem.color}</span>}
                      <span className="s-chip">{selectedItem.location_node}</span>
                      <span className="s-chip">{selectedItem.value_tier} value</span>
                    </div>
                  </div>
                </div>

                <div className="mt-8 flex flex-wrap gap-3">
                  {selectedItem.type === "found" && !selectedItem.is_owner ? (
                    <button
                      type="button"
                      disabled={claimingId === selectedItem.id}
                      onClick={() => void handleClaim(selectedItem)}
                      className="s-add-btn"
                    >
                      {claimingId === selectedItem.id
                        ? "STARTING VERIFICATION..."
                        : "THIS LOOKS LIKE MINE — VERIFY"}
                    </button>
                  ) : (
                    <Link href={`/${selectedItem.type}/${selectedItem.id}`} className="s-add-btn">
                      OPEN FULL REPORT &amp; MATCHES →
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => toggleSaveItem(selectedItem)}
                    className="s-chip px-5"
                    style={{ height: "50px" }}
                  >
                    SAVE TO WATCHLIST
                  </button>
                </div>

                {/* Accordions */}
                <div className="mt-9 border-t border-[var(--ink-35)]">
                  {[
                    {
                      id: "ai",
                      title: "AI Signals & Continuous Matching",
                      body: "Every report runs through Intake, Vision OCR, Campus Geo Dijkstra distance, and Temporal fusion. Found items match against active lost reports automatically.",
                    },
                    {
                      id: "privacy",
                      title: "Privacy & Hidden-Detail Verification",
                      body: "Marks, scratches, inner pocket items, and serial numbers stay server-encrypted and never appear publicly. Claimants must pass 3 hidden questions plus a decoy check.",
                    },
                    {
                      id: "handover",
                      title: "Security Desk QR & OTP Handover",
                      body: "Verified matches unlock pickup slots at the Aurora University Security Desk with a single-use QR code and 6-digit OTP confirmation.",
                    },
                  ].map((acc) => {
                    const isOpen = openAccordion === acc.id;
                    return (
                      <div key={acc.id} className="border-b border-[var(--ink-35)]">
                        <button
                          type="button"
                          onClick={() => setOpenAccordion(isOpen ? null : acc.id)}
                          className="flex w-full items-center justify-between py-3 text-left text-sm cursor-pointer"
                        >
                          <span>{acc.title}</span>
                          <Plus
                            className={`h-4 w-4 transition-transform duration-300 ${
                              isOpen ? "rotate-45" : ""
                            }`}
                          />
                        </button>
                        {isOpen && (
                          <p className="pb-4 text-xs leading-relaxed opacity-70">{acc.body}</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Related Collection Band */}
            <div className="s-band">
              <h3
                className="mb-6 text-2xl font-semibold uppercase tracking-wide"
                style={{ fontFamily: "var(--font-cond-silk)" }}
              >
                Explore Nearby Campus Items
              </h3>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-6">
                {relatedItems.map((rel) => {
                  const hide =
                    rel.type === "found" &&
                    (rel.sensitive_photo || !rel.photo_public || rel.photos.length === 0);
                  return (
                    <button
                      key={rel.id}
                      type="button"
                      onClick={() => setSelectedItem(rel)}
                      className="group text-left cursor-pointer"
                    >
                      <div
                        className="aspect-[3/4] w-full overflow-hidden bg-[var(--mat)] transition-transform duration-300 group-hover:-translate-y-1"
                        style={{ boxShadow: "0 0 0 6px var(--mat)" }}
                      >
                        {rel.photos[0] && !hide ? (
                          <Image
                            src={optimizeCloudinaryUrl(rel.photos[0], 600)}
                            alt={buildItemAltText(rel)}
                            width={300}
                            height={400}
                            unoptimized={rel.photos[0].startsWith("data:")}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <div className="flex h-full items-center justify-center">
                            <CategoryIcon category={rel.category} className="h-10 w-10 opacity-50" />
                          </div>
                        )}
                      </div>
                      <p className="mt-3 text-sm font-medium">{rel.title}</p>
                      <p className="text-xs italic opacity-70">{rel.location_node}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* List & Filter View (#list) */}
      <section id="list" className={viewMode === "list" && !selectedItem ? "open" : ""}>
        <div className="mx-auto max-w-7xl space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[var(--ink-15)] pb-5">
            <div>
              <p
                className="text-xs uppercase tracking-widest text-[var(--ink-60)]"
                style={{ fontFamily: "var(--font-mono-silk)" }}
              >
                {isLost ? "Lost Section · Public Catalog" : "Found Section · Redacted Public Profile"}
              </p>
              <h2
                className="mt-1 text-3xl sm:text-4xl font-semibold uppercase"
                style={{ fontFamily: "var(--font-cond-silk)" }}
              >
                {isLost ? "Lost Items on Campus" : "Found Items on Campus"} ({total})
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setViewMode("gallery")}
                className="s-chip"
              >
                ← RETURN TO 3D CORRIDOR
              </button>
              <Link href={ctaHref} className="s-chip on">
                {isLost ? "+ Add Your Lost Item" : "+ Report Found Item"}
              </Link>
            </div>
          </div>

          <FilterBar filters={filters} onChange={onFiltersChange} nodes={nodes} />

          <div className="grid gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {items.map((item) => {
              const hide =
                item.type === "found" &&
                (item.sensitive_photo || !item.photo_public || item.photos.length === 0);
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedItem(item);
                    }
                  }}
                  className="group flex flex-col cursor-pointer"
                  onClick={() => setSelectedItem(item)}
                >
                  <div
                    className="relative aspect-[3/4] w-full overflow-hidden bg-[var(--mat)] transition-transform duration-300 group-hover:-translate-y-1"
                    style={{ boxShadow: "0 0 0 6px var(--mat)" }}
                  >
                    {item.photos[0] && !hide ? (
                      <Image
                        src={optimizeCloudinaryUrl(item.photos[0], 720)}
                        alt={buildItemAltText(item)}
                        width={360}
                        height={480}
                        unoptimized={item.photos[0].startsWith("data:")}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
                        <CategoryIcon category={item.category} className="h-10 w-10 text-[var(--ink-60)]" />
                        <span className="text-[11px] uppercase tracking-wider text-[var(--ink-60)]">
                          {item.type === "found" ? "Photo hidden for privacy" : "No photo"}
                        </span>
                      </div>
                    )}
                    <span
                      className="absolute left-3 top-3 rounded-full bg-[var(--ink)] px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-white"
                      style={{ fontFamily: "var(--font-mono-silk)" }}
                    >
                      {item.status}
                    </span>
                  </div>
                  <p className="mt-3 text-base font-medium leading-tight">{item.title}</p>
                  <p className="mt-0.5 text-xs italic text-[var(--ink-60)]">
                    {item.location_node} · {getCategoryLabel(item.category)}
                  </p>
                  <p
                    className="mt-1 text-[11px] uppercase text-[var(--ink-60)]"
                    style={{ fontFamily: "var(--font-mono-silk)" }}
                  >
                    {timeAgo(item.found_at || item.created_at)}
                  </p>
                </div>
              );
            })}
          </div>

          {totalPages > 1 && (
            <div className="flex items-center justify-center gap-4 pt-6">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => onPageChange(Math.max(1, page - 1))}
                className="s-chip disabled:opacity-40"
              >
                ← PREV
              </button>
              <span
                className="text-xs uppercase"
                style={{ fontFamily: "var(--font-mono-silk)" }}
              >
                Page {page} of {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => onPageChange(Math.min(totalPages, page + 1))}
                className="s-chip disabled:opacity-40"
              >
                NEXT →
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Right Watchlist Drawer */}
      <aside className={`s-drawer ${drawerOpen ? "open" : ""}`} aria-hidden={!drawerOpen}>
        <div className="flex items-center justify-between border-b border-[var(--ink-15)] pb-4">
          <h3
            className="text-2xl font-semibold uppercase"
            style={{ fontFamily: "var(--font-cond-silk)" }}
          >
            Your Watchlist
          </h3>
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Close watchlist"
            className="p-1.5 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto py-4 space-y-4">
          {savedItems.length === 0 ? (
            <p
              className="mt-24 text-center text-xs uppercase tracking-widest opacity-60"
              style={{ fontFamily: "var(--font-mono-silk)" }}
            >
              YOUR WATCHLIST IS EMPTY
            </p>
          ) : (
            savedItems.map((it) => (
              <div key={it.id} className="flex gap-3 border-b border-[var(--ink-15)] pb-3">
                <div className="h-20 w-16 shrink-0 overflow-hidden bg-[var(--mat)]">
                  {it.photos[0] && !(it.type === "found" && (it.sensitive_photo || !it.photo_public)) ? (
                    <Image
                      src={optimizeCloudinaryUrl(it.photos[0], 160)}
                      alt={buildItemAltText(it)}
                      width={64}
                      height={80}
                      unoptimized={it.photos[0].startsWith("data:")}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full items-center justify-center">
                      <CategoryIcon category={it.category} className="h-6 w-6 opacity-50" />
                    </div>
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{it.title}</p>
                  <p className="text-xs italic opacity-70">{it.location_node}</p>
                  <Link
                    href={`/${it.type}/${it.id}`}
                    className="mt-1 inline-block text-[11px] uppercase underline"
                    style={{ fontFamily: "var(--font-mono-silk)" }}
                  >
                    Inspect →
                  </Link>
                </div>
                <button
                  type="button"
                  onClick={() => toggleSaveItem(it)}
                  aria-label="Remove item"
                  className="self-start p-1 opacity-60 hover:opacity-100 cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))
          )}
        </div>

        <div className="border-t border-[var(--ink-35)] pt-4 space-y-3">
          <div className="flex items-center justify-between text-xs uppercase tracking-wider">
            <span>Saved items</span>
            <span style={{ fontFamily: "var(--font-mono-silk)" }}>{savedItems.length}</span>
          </div>
          <Link href={ctaHref} className="s-add-btn w-full">
            {isLost ? "ADD YOUR LOST ITEM →" : "REPORT FOUND ITEM →"}
          </Link>
        </div>
      </aside>
    </div>
  );
}
