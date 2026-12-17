import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CharacterId } from '../data/characters';
import { BoardType } from '../game/ludoRules';
import { LudoScene3D } from '../three/LudoScene3D';

/**
 * Single shared offscreen WebGLRenderer for ALL mini 3D previews (board card,
 * character preview, and 3D victory podium).
 *
 * Why this matters critically (especially on mobile/tablet browsers):
 * Browsers cap simultaneous WebGL contexts at ~8 (sometimes fewer on Android).
 * Creating a new WebGLRenderer per widget mount/re-render rapidly exhausts the
 * context pool and causes the browser to EVICT the oldest context — which is the
 * main 3D game board (`LudoScene3D`), turning the play screen permanently white!
 *
 * By rendering all mini 3D widgets through ONE lazily-created offscreen renderer
 * and blitting each frame onto a lightweight 2D <canvas>, the entire app uses
 * at most 2 WebGL contexts FOREVER, regardless of how many rounds or menu trips
 * the player makes.
 */
let sharedMiniRenderer: THREE.WebGLRenderer | null = null;
let sharedMiniContextLost = false;
let sharedMiniW = 0;
let sharedMiniH = 0;

function getSharedMiniRenderer(): THREE.WebGLRenderer | null {
  if (sharedMiniRenderer && !sharedMiniContextLost) {
    return sharedMiniRenderer;
  }
  if (sharedMiniRenderer) {
    try {
      sharedMiniRenderer.dispose();
    } catch {
      // ignore
    }
    sharedMiniRenderer = null;
  }
  try {
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'low-power',
      preserveDrawingBuffer: false,
    });
    renderer.setPixelRatio(1); // Backing resolution is explicitly controlled per-blit
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;

    const canvas = renderer.domElement;
    canvas.addEventListener(
      'webglcontextlost',
      (ev) => {
        ev.preventDefault();
        sharedMiniContextLost = true;
      },
      false
    );
    canvas.addEventListener(
      'webglcontextrestored',
      () => {
        sharedMiniContextLost = false;
      },
      false
    );

    sharedMiniRenderer = renderer;
    sharedMiniContextLost = false;
    sharedMiniW = 0;
    sharedMiniH = 0;
    return renderer;
  } catch (err) {
    console.warn('Failed to create shared mini 3D renderer:', err);
    return null;
  }
}

/**
 * Render `scene` with `camera` via the shared offscreen WebGLRenderer and blit
 * the resulting frame onto a target 2D `<canvas>`.
 */
function renderTo2DCanvas(
  targetCanvas: HTMLCanvasElement,
  ctx2d: CanvasRenderingContext2D,
  scene: THREE.Scene,
  camera: THREE.Camera,
  cssW: number,
  cssH: number,
  dprCap: number,
  clearHex: number | null,
  clearAlpha: number,
  exposure = 1.1
) {
  const renderer = getSharedMiniRenderer();
  if (!renderer || sharedMiniContextLost) return;

  const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
  const pxW = Math.max(1, Math.round(cssW * dpr));
  const pxH = Math.max(1, Math.round(cssH * dpr));

  if (targetCanvas.width !== pxW || targetCanvas.height !== pxH) {
    targetCanvas.width = pxW;
    targetCanvas.height = pxH;
  }
  if (sharedMiniW !== pxW || sharedMiniH !== pxH) {
    renderer.setSize(pxW, pxH, false);
    sharedMiniW = pxW;
    sharedMiniH = pxH;
  }

  renderer.toneMappingExposure = exposure;
  if (clearHex !== null) {
    renderer.setClearColor(clearHex, clearAlpha);
  } else {
    renderer.setClearColor(0x000000, 0);
  }

  renderer.clear();
  renderer.render(scene, camera);

  ctx2d.clearRect(0, 0, pxW, pxH);
  ctx2d.drawImage(renderer.domElement, 0, 0, pxW, pxH);
}

/**
 * Dispose ONLY geometries, materials, and textures freshly owned by a mini preview
 * (podium blocks, crowns, plaques, confetti, preview board meshes).
 * NEVER call this on cloned GLB character models from `LudoScene3D.cloneCharacterModel()`!
 */
function disposeOwnedObjectTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (!mat) continue;
        const std = mat as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.roughnessMap?.dispose();
        std.bumpMap?.dispose();
        std.normalMap?.dispose();
        mat.dispose();
      }
    }
  });
}

/**
 * Safely clean up a character model returned by `mainScene.cloneCharacterModel()`.
 * `Object3D.clone(true)` shares BufferGeometries and non-ring Materials/Textures
 * directly with `LudoScene3D.modelTemplates` — disposing them would corrupt the
 * main game board! Only dispose the cloned `PlayerColorRing` material.
 */
function disposeClonedCharacterModel(model: THREE.Object3D) {
  model.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (mat && mat.name.includes('PlayerColorRing')) {
          mat.dispose();
        }
      }
    }
  });
}

function createPlaqueTexture(rankNum: number, bgHex: string, borderHex: string, textHex: string): THREE.CanvasTexture {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = bgHex;
  ctx.fillRect(0, 0, s, s);
  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, s - 12, s - 12);
  ctx.fillStyle = textHex;
  ctx.font = "900 76px 'M PLUS Rounded 1c', sans-serif";
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(rankNum), s / 2, s / 2 + 4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 1. Live 3D spinning miniature board inside the selected board card in the Lobby menu!
 */
export const MiniBoardSpin3D: React.FC<{
  sceneRef: React.RefObject<LudoScene3D | null>;
  boardType: BoardType;
  colorShift: number;
}> = ({ sceneRef, boardType, colorShift }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    const mainScene = sceneRef.current;
    if (!host || !mainScene) return;

    const w = Math.max(120, host.clientWidth || 160);
    const h = Math.max(72, host.clientHeight || 82);

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    host.innerHTML = '';
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight('#FFF9EE', '#C8A882', 1.2);
    const key = new THREE.DirectionalLight('#FFF6E5', 1.25);
    key.position.set(10, 22, 10);
    const fill = new THREE.DirectionalLight('#FFF2DC', 0.68);
    fill.position.set(-10, 18, -8);
    scene.add(hemi, key, fill);

    const boardGroup = mainScene.createBoardPreviewGroup(boardType, colorShift);
    scene.add(boardGroup);

    const dist =
      boardType === 'octagon'
        ? 19.8
        : boardType === 'round_wood'
        ? 20.4
        : boardType === 'classic_box'
        ? 23.8
        : 25.4;
    const cam = new THREE.PerspectiveCamera(34, w / h, 1, 80);
    cam.position.set(0, dist * 0.68, dist * 0.72);
    cam.lookAt(0, 0.1, 0);

    let rafId = 0;
    let lastMs = 0;
    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      if (document.hidden) return;
      if (lastMs && now - lastMs < 33) return; // Smooth ~30fps for low battery cost
      const dt = lastMs ? Math.min((now - lastMs) / 1000, 0.08) : 0.032;
      lastMs = now;
      boardGroup.rotation.y += dt * 0.72;
      renderTo2DCanvas(canvas, ctx2d, scene, cam, w, h, 1.35, null, 0, 1.08);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      disposeOwnedObjectTree(boardGroup);
      if (canvas.parentNode === host) {
        host.removeChild(canvas);
      }
    };
  }, [sceneRef, boardType, colorShift]);

  return (
    <div
      ref={hostRef}
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    />
  );
};

/**
 * 2. Live 3D spinning character preview inside the enlarged character selection panel!
 */
export const MiniCharSpin3D: React.FC<{
  sceneRef: React.RefObject<LudoScene3D | null>;
  charId: CharacterId;
  teamHex: string;
}> = ({ sceneRef, charId, teamHex }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    const mainScene = sceneRef.current;
    if (!host || !mainScene) return;

    const model = mainScene.cloneCharacterModel(charId, teamHex);
    if (!model) return;

    const w = Math.max(88, host.clientWidth || 96);
    const h = Math.max(88, host.clientHeight || 96);

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) {
      disposeClonedCharacterModel(model);
      return;
    }

    host.innerHTML = '';
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight('#FFFBF2', '#D4B690', 1.25);
    const key = new THREE.DirectionalLight('#FFF8EA', 1.2);
    key.position.set(4, 7, 6);
    const rim = new THREE.DirectionalLight('#FFEED4', 0.7);
    rim.position.set(-5, 5, -4);
    scene.add(hemi, key, rim);

    // Center model vertically in a clean pivot so it spins right on its pedestal axis
    const pivot = new THREE.Group();
    model.scale.setScalar(1.0);
    const box = new THREE.Box3().setFromObject(model);
    const center = new THREE.Vector3();
    box.getCenter(center);
    model.position.set(-center.x, -box.min.y, -center.z);
    pivot.add(model);
    scene.add(pivot);

    const height = Math.max(1.2, box.max.y - box.min.y);
    const cam = new THREE.PerspectiveCamera(30, w / h, 0.1, 30);
    cam.position.set(0, height * 0.62, height * 2.18);
    cam.lookAt(0, height * 0.48, 0);

    let rafId = 0;
    let lastMs = 0;
    let elapsed = 0;
    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      if (document.hidden) return;
      if (lastMs && now - lastMs < 26) return; // Smooth ~38fps
      const dt = lastMs ? Math.min((now - lastMs) / 1000, 0.08) : 0.025;
      lastMs = now;
      elapsed += dt;
      pivot.rotation.y += dt * 1.15;
      pivot.position.y = Math.sin(elapsed * 3.2) * 0.04;
      renderTo2DCanvas(canvas, ctx2d, scene, cam, w, h, 1.4, null, 0, 1.12);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      // ONLY dispose the cloned PlayerColorRing material — NEVER shared GLB geometries/materials!
      disposeClonedCharacterModel(model);
      if (canvas.parentNode === host) {
        host.removeChild(canvas);
      }
    };
  }, [sceneRef, charId, teamHex]);

  return (
    <div
      ref={hostRef}
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    />
  );
};

export interface PodiumEntry {
  seatIndex: number;
  characterId: CharacterId;
  name: string;
  teamHex: string;
  rank: number; // 1-based (1, 2, 3, 4)
}

/**
 * 3. Grand Series Finale 3D Award Ceremony Stage!
 * - 1st, 2nd, 3rd place characters (including tied ranks!) stand celebrating on handcrafted
 *   wooden podium steps (お立ち台) with spinning golden crowns above all 1st-place winners
 *   and dancing confetti sparkles!
 * - 4th place character stands beside the podium visibly CRYING with drooped head, trembling
 *   shoulders, and animated 3D cyan teardrop droplets splashing out from both eyes!
 */
export const VictoryPodium3D: React.FC<{
  sceneRef: React.RefObject<LudoScene3D | null>;
  entries: PodiumEntry[];
}> = ({ sceneRef, entries }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const entriesRef = useRef<PodiumEntry[]>(entries);
  entriesRef.current = entries;

  // Stable primitive signature so unrelated parent re-renders NEVER tear down / rebuild the 3D podium!
  const entriesKey = entries
    .slice(0, 4)
    .map((e) => `${e.seatIndex}:${e.characterId}:${e.teamHex}:${e.rank}`)
    .join('|');

  useEffect(() => {
    const host = hostRef.current;
    const mainScene = sceneRef.current;
    const currentEntries = entriesRef.current;
    if (!host || !mainScene || currentEntries.length === 0) return;

    let cssW = Math.max(260, host.clientWidth || 400);
    let cssH = Math.max(190, host.clientHeight || 215);

    const canvas = document.createElement('canvas');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    host.innerHTML = '';
    host.appendChild(canvas);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F8E9CF');

    // Warm festive stage lighting
    const hemi = new THREE.HemisphereLight('#FFFDF5', '#CFA878', 1.25);
    const key = new THREE.DirectionalLight('#FFF6E0', 1.35);
    key.position.set(5, 11, 8);
    const rim = new THREE.DirectionalLight('#FFE4B5', 0.72);
    rim.position.set(-6, 7, -4);
    scene.add(hemi, key, rim);

    // Separate owned stage geometry/materials from cloned GLB character models so cleanup NEVER corrupts LudoScene3D!
    const ownedStageRoot = new THREE.Group();
    const charModelsRoot = new THREE.Group();
    const clonedCharModels: THREE.Object3D[] = [];
    scene.add(ownedStageRoot, charModelsRoot);

    // Group entries by competition rank (supports tied 1st, 2nd, 3rd sharing the same podium block!)
    const byRank: Record<number, PodiumEntry[]> = { 1: [], 2: [], 3: [], 4: [] };
    currentEntries.slice(0, 4).forEach((ent, idx) => {
      const r = Math.min(4, Math.max(1, ent.rank || idx + 1));
      byRank[r].push(ent);
    });

    const stepMeta: Record<
      1 | 2 | 3,
      { h: number; topColor: string; plaqueBg: string; plaqueBorder: string; plaqueTxt: string }
    > = {
      1: { h: 1.48, topColor: '#FFD43B', plaqueBg: '#FFF8D6', plaqueBorder: '#D97706', plaqueTxt: '#6B3400' },
      2: { h: 1.04, topColor: '#DCE5F0', plaqueBg: '#FFFFFF', plaqueBorder: '#64748B', plaqueTxt: '#1E293B' },
      3: { h: 0.74, topColor: '#F2A96B', plaqueBg: '#FFF3E4', plaqueBorder: '#B45309', plaqueTxt: '#5C2606' },
    };

    const blockWidthFor = (count: number) =>
      count >= 4 ? 3.68 : count === 3 ? 2.94 : count === 2 ? 2.16 : 1.38;

    // Place occupied podium steps left-to-right in classic [2nd, 1st, 3rd] layout
    const activeRanks = ([2, 1, 3] as const).filter((r) => byRank[r].length > 0);
    const blockGap = 0.1;
    let cursorX = 0;
    const rawBlocks: { rank: 1 | 2 | 3; x: number; w: number; h: number }[] = [];
    for (const r of activeRanks) {
      const bw = blockWidthFor(byRank[r].length);
      rawBlocks.push({ rank: r, x: cursorX + bw * 0.5, w: bw, h: stepMeta[r].h });
      cursorX += bw + blockGap;
    }
    const podiumSpanEnd = Math.max(0, cursorX - blockGap);

    const cryingList = byRank[4];
    const cryingXStart = podiumSpanEnd + 0.96;
    const totalMaxX =
      cryingList.length > 0 ? cryingXStart + (cryingList.length - 1) * 0.9 + 0.65 : podiumSpanEnd;
    const stageCenterX = totalMaxX * 0.5;
    const totalSpan = Math.max(3.2, totalMaxX);

    // Warm polished wooden stage floor + red carpet centered under the podium
    const floorMat = new THREE.MeshStandardMaterial({ color: '#DFC092', roughness: 0.56, metalness: 0.04 });
    const floor = new THREE.Mesh(
      new THREE.CylinderGeometry(Math.max(6.8, totalSpan * 1.15), Math.max(7.0, totalSpan * 1.18), 0.35, 48),
      floorMat
    );
    floor.position.y = -0.175;
    ownedStageRoot.add(floor);

    const carpetMat = new THREE.MeshStandardMaterial({ color: '#C93A3A', roughness: 0.72 });
    const carpet = new THREE.Mesh(new THREE.BoxGeometry(Math.max(5.2, totalSpan + 0.9), 0.04, 2.5), carpetMat);
    carpet.position.set(0, 0.02, 0.2);
    ownedStageRoot.add(carpet);

    // Handcrafted Wooden Podium blocks (dynamically sized for tied winners!)
    const podiumWoodMat = new THREE.MeshStandardMaterial({ color: '#B87E43', roughness: 0.45, metalness: 0.05 });
    const celebratingChars: { grp: THREE.Group; baseY: number; phase: number; amp: number }[] = [];
    const crownGroups: { grp: THREE.Group; baseY: number; phase: number }[] = [];
    const cryingItems: { grp: THREE.Group; headAnchor: THREE.Vector3; phase: number }[] = [];

    let charIdxCounter = 0;
    for (const blk of rawBlocks) {
      const cx = blk.x - stageCenterX;
      const meta = stepMeta[blk.rank];

      const block = new THREE.Mesh(new THREE.BoxGeometry(blk.w, blk.h, 1.32), podiumWoodMat);
      block.position.set(cx, blk.h * 0.5, 0);
      ownedStageRoot.add(block);

      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(blk.w + 0.08, 0.11, 1.38),
        new THREE.MeshStandardMaterial({ color: meta.topColor, roughness: 0.28, metalness: 0.38 })
      );
      trim.position.set(cx, blk.h - 0.03, 0);
      ownedStageRoot.add(trim);

      const plaqueTex = createPlaqueTexture(blk.rank, meta.plaqueBg, meta.plaqueBorder, meta.plaqueTxt);
      const plaque = new THREE.Mesh(
        new THREE.PlaneGeometry(0.56, 0.56),
        new THREE.MeshBasicMaterial({ map: plaqueTex })
      );
      plaque.position.set(cx, blk.h * 0.5, 0.67);
      ownedStageRoot.add(plaque);

      // Place all characters sharing this rank side-by-side on the block
      const members = byRank[blk.rank];
      const count = members.length;
      const charScale = count >= 4 ? 0.72 : count === 3 ? 0.78 : count === 2 ? 0.84 : 0.88;
      const spacing = count >= 4 ? 0.82 : count === 3 ? 0.86 : 0.96;

      members.forEach((ent, mi) => {
        const model = mainScene.cloneCharacterModel(ent.characterId, ent.teamHex);
        if (!model) return;
        clonedCharModels.push(model);

        model.scale.setScalar(charScale);
        const box = new THREE.Box3().setFromObject(model);
        const center = new THREE.Vector3();
        box.getCenter(center);
        model.position.set(-center.x, -box.min.y, -center.z);

        const offsetX = (mi - (count - 1) / 2) * spacing;
        const slotX = cx + offsetX;
        const slotY = blk.h + 0.02;

        const grp = new THREE.Group();
        grp.add(model);
        grp.position.set(slotX, slotY, 0);
        charModelsRoot.add(grp);

        const phase = charIdxCounter * 1.35;
        charIdxCounter++;
        celebratingChars.push({
          grp,
          baseY: slotY,
          phase,
          amp: blk.rank === 1 ? 0.24 : 0.14,
        });

        // Floating golden crown above EVERY 1st-place winner (supports co-champions!)
        if (blk.rank === 1) {
          const crown = new THREE.Group();
          const goldMat = new THREE.MeshStandardMaterial({
            color: '#FFD43B',
            roughness: 0.22,
            metalness: 0.72,
            emissive: '#B87200',
            emissiveIntensity: 0.18,
          });
          const crownScale = count >= 3 ? 0.86 : 1.0;
          const band = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.23, 0.16, 16), goldMat);
          crown.add(band);
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2;
            const spike = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.22, 8), goldMat);
            spike.position.set(Math.cos(a) * 0.22, 0.17, Math.sin(a) * 0.22);
            crown.add(spike);
          }
          crown.scale.setScalar(crownScale);
          const topH = Math.max(1.1, box.max.y - box.min.y);
          const crownY = slotY + topH + 0.34;
          crown.position.set(slotX, crownY, 0);
          ownedStageRoot.add(crown);
          crownGroups.push({ grp: crown, baseY: crownY, phase });
        }
      });
    }

    // 4th place character(s) standing beside the podium visibly crying!
    cryingList.forEach((ent, ci) => {
      const model = mainScene.cloneCharacterModel(ent.characterId, ent.teamHex);
      if (!model) return;
      clonedCharModels.push(model);

      model.scale.setScalar(0.88);
      const box = new THREE.Box3().setFromObject(model);
      const center = new THREE.Vector3();
      box.getCenter(center);
      model.position.set(-center.x, -box.min.y, -center.z);

      const slotX = cryingXStart + ci * 0.9 - stageCenterX;
      const slotY = 0.04;
      const slotZ = 0.36;

      const grp = new THREE.Group();
      grp.add(model);
      grp.position.set(slotX, slotY, slotZ);
      grp.rotation.y = -0.32;
      charModelsRoot.add(grp);

      const charH = Math.max(1.1, box.max.y - box.min.y);
      const headAnchor = new THREE.Vector3(slotX - 0.05, slotY + charH * 0.62, slotZ + 0.32);
      cryingItems.push({ grp, headAnchor, phase: ci * 1.1 });

      // Translucent cyan tear puddle around 4th place's feet!
      const puddle = new THREE.Mesh(
        new THREE.CircleGeometry(0.72, 28),
        new THREE.MeshBasicMaterial({
          color: '#74C0FC',
          transparent: true,
          opacity: 0.58,
          depthWrite: false,
        })
      );
      puddle.rotation.x = -Math.PI / 2;
      puddle.position.set(slotX, 0.048, slotZ + 0.14);
      ownedStageRoot.add(puddle);

      // Cute gloomy mini raincloud hovering over 4th place's head
      const cloudGrp = new THREE.Group();
      const cloudMat = new THREE.MeshStandardMaterial({ color: '#7D95B0', roughness: 0.72 });
      const puffCoords: [number, number, number, number][] = [
        [0, 0, 0, 0.24],
        [-0.2, -0.04, 0.04, 0.18],
        [0.21, -0.03, 0.02, 0.19],
        [0.06, 0.1, -0.04, 0.17],
      ];
      for (const [px, py, pz, cr] of puffCoords) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(cr, 12, 10), cloudMat);
        puff.position.set(px, py, pz);
        cloudGrp.add(puff);
      }
      cloudGrp.position.set(slotX, slotY + charH + 0.44, slotZ);
      ownedStageRoot.add(cloudGrp);
    });

    // Animated 3D cyan teardrop droplets arcing & splashing from BOTH eyes of each 4th-place character!
    const teardrops: { mesh: THREE.Mesh; anchor: THREE.Vector3; side: number; phase: number; speed: number }[] = [];
    if (cryingItems.length > 0) {
      const tearGeo = new THREE.SphereGeometry(0.068, 10, 8);
      tearGeo.scale(0.85, 1.35, 0.85);
      const tearMat = new THREE.MeshBasicMaterial({
        color: '#4DABF7',
        transparent: true,
        opacity: 0.92,
      });
      for (const item of cryingItems) {
        for (let i = 0; i < 10; i++) {
          const mesh = new THREE.Mesh(tearGeo, tearMat);
          ownedStageRoot.add(mesh);
          teardrops.push({
            mesh,
            anchor: item.headAnchor,
            side: i % 2 === 0 ? -1 : 1,
            phase: i / 10,
            speed: 1.25 + (i % 3) * 0.16,
          });
        }
      }
    }

    // Celebratory floating 3D confetti sparkles around the winners!
    const confettiColors = ['#FFD43B', '#FF6B6B', '#51CF66', '#4DABF7', '#FF85C0', '#FFA94D'];
    const confGeo = new THREE.PlaneGeometry(0.14, 0.14);
    const confettiPieces: { mesh: THREE.Mesh; baseX: number; speedY: number; phase: number; z: number }[] = [];
    const confSpan = Math.max(4.4, totalSpan);
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: confettiColors[i % confettiColors.length],
        side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(confGeo, mat);
      const bx = -confSpan * 0.5 + (i / 27) * confSpan;
      const bz = -0.6 + ((i * 37) % 10) * 0.15;
      m.position.set(bx, 0.4 + ((i * 23) % 34) * 0.1, bz);
      ownedStageRoot.add(m);
      confettiPieces.push({
        mesh: m,
        baseX: bx,
        speedY: 0.55 + (i % 5) * 0.14,
        phase: i * 0.7,
        z: bz,
      });
    }

    const fovDeg = 34;
    const cam = new THREE.PerspectiveCamera(fovDeg, cssW / cssH, 0.2, 40);
    const syncCameraFraming = (cw: number, ch: number) => {
      cssW = Math.max(240, cw);
      cssH = Math.max(180, ch);
      const aspect = Math.max(0.8, cssW / Math.max(1, cssH));
      cam.aspect = aspect;
      const halfHFovTan = Math.tan(THREE.MathUtils.degToRad(fovDeg) * 0.5) * aspect;
      const camZ = Math.max(6.4, (totalSpan * 0.63) / halfHFovTan + 0.55);
      cam.position.set(0, 2.58, camZ);
      cam.lookAt(0, 1.44, 0);
      cam.updateProjectionMatrix();
    };
    syncCameraFraming(cssW, cssH);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            syncCameraFraming(host.clientWidth || cssW, host.clientHeight || cssH);
          })
        : null;
    resizeObserver?.observe(host);

    let rafId = 0;
    let lastMs = 0;
    let elapsed = 0;
    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      if (document.hidden) return;
      if (lastMs && now - lastMs < 26) return;
      const dt = lastMs ? Math.min((now - lastMs) / 1000, 0.08) : 0.025;
      lastMs = now;
      elapsed += dt;

      // Joyful celebration hops for 1st, 2nd, 3rd place!
      for (const ch of celebratingChars) {
        const hop = Math.abs(Math.sin(elapsed * 4.4 + ch.phase));
        ch.grp.position.y = ch.baseY + hop * ch.amp;
        ch.grp.rotation.y = Math.sin(elapsed * 2.4 + ch.phase) * 0.28;
        ch.grp.rotation.z = Math.sin(elapsed * 4.4 + ch.phase) * 0.08;
      }

      for (const cg of crownGroups) {
        cg.grp.rotation.y += dt * 2.1;
        cg.grp.position.y = cg.baseY + Math.sin(elapsed * 4.4 + cg.phase) * 0.07;
      }

      // Sad sobbing tremble & head droop for 4th place + streaming cyan teardrops!
      for (const ci of cryingItems) {
        ci.grp.rotation.x = 0.28 + Math.sin(elapsed * 8.5 + ci.phase) * 0.07;
        ci.grp.rotation.z = Math.sin(elapsed * 14.0 + ci.phase) * 0.055;
        ci.grp.scale.set(
          1 + Math.sin(elapsed * 8.5 + ci.phase) * 0.02,
          1 - Math.sin(elapsed * 8.5 + ci.phase) * 0.025,
          1 + Math.sin(elapsed * 8.5 + ci.phase) * 0.02
        );
      }
      for (const td of teardrops) {
        const u = (elapsed * td.speed + td.phase) % 1;
        const vx = td.side * (0.28 + u * 0.42);
        const arcY = u * 0.24 - u * u * 1.15;
        td.mesh.position.set(
          td.anchor.x + td.side * 0.14 + vx * u,
          Math.max(0.06, td.anchor.y + arcY),
          td.anchor.z + u * 0.22
        );
        const s = u > 0.88 ? Math.max(0.15, (1 - u) / 0.12) : 0.85 + Math.sin(u * Math.PI) * 0.25;
        td.mesh.scale.setScalar(s);
      }

      // Gently falling celebratory confetti
      for (const cp of confettiPieces) {
        cp.mesh.position.y -= cp.speedY * dt;
        if (cp.mesh.position.y < 0.2) cp.mesh.position.y = 3.8;
        cp.mesh.position.x = cp.baseX + Math.sin(elapsed * 2.2 + cp.phase) * 0.18;
        cp.mesh.rotation.x += dt * 3.1;
        cp.mesh.rotation.y += dt * 2.4;
      }

      renderTo2DCanvas(canvas, ctx2d, scene, cam, cssW, cssH, 1.35, 0xf8e9cf, 1, 1.1);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      // Dispose ONLY owned podium/prop resources; NEVER dispose shared GLB character geometries/materials!
      disposeOwnedObjectTree(ownedStageRoot);
      for (const m of clonedCharModels) {
        disposeClonedCharacterModel(m);
      }
      if (canvas.parentNode === host) {
        host.removeChild(canvas);
      }
    };
  }, [sceneRef, entriesKey]);

  return (
    <div
      ref={hostRef}
      style={{
        width: '100%',
        height: 215,
        borderRadius: 18,
        overflow: 'hidden',
        border: '2.5px solid #D9B070',
        boxShadow: 'inset 0 2px 8px rgba(80, 48, 12, 0.16), 0 6px 16px rgba(68, 40, 12, 0.16)',
        marginBottom: 12,
        background: '#F8E9CF',
      }}
    />
  );
};
