import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { CharacterId } from '../data/characters';
import { BoardType } from '../game/ludoRules';
import { LudoScene3D } from '../three/LudoScene3D';

function disposeObjectTree(root: THREE.Object3D) {
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        if (!mat) continue;
        const std = mat as THREE.MeshStandardMaterial;
        std.map?.dispose();
        mat.dispose();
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

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
    renderer.setSize(w, h);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setClearColor(0x000000, 0);
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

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
      if (lastMs && now - lastMs < 30) return; // Smooth ~30fps for low battery cost!
      const dt = lastMs ? Math.min((now - lastMs) / 1000, 0.08) : 0.032;
      lastMs = now;
      boardGroup.rotation.y += dt * 0.72;
      renderer.render(scene, cam);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      disposeObjectTree(boardGroup);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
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

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(w, h);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setClearColor(0x000000, 0);
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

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
      if (lastMs && now - lastMs < 24) return; // Smooth ~40fps
      const dt = lastMs ? Math.min((now - lastMs) / 1000, 0.08) : 0.025;
      lastMs = now;
      elapsed += dt;
      pivot.rotation.y += dt * 1.15;
      pivot.position.y = Math.sin(elapsed * 3.2) * 0.04;
      renderer.render(scene, cam);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      disposeObjectTree(pivot);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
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
 * - 1st, 2nd, 3rd place characters stand celebrating on a handcrafted wooden 3-tier podium (お立ち台)
 *   with a spinning golden crown above 1st place & dancing confetti sparkles!
 * - 4th place character stands beside the podium visibly CRYING with drooped head, trembling shoulders,
 *   and animated 3D cyan teardrop droplets splashing out from both eyes!
 */
export const VictoryPodium3D: React.FC<{
  sceneRef: React.RefObject<LudoScene3D | null>;
  entries: PodiumEntry[];
}> = ({ sceneRef, entries }) => {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    const mainScene = sceneRef.current;
    if (!host || !mainScene || entries.length === 0) return;

    const w = Math.max(260, host.clientWidth || 400);
    const h = Math.max(190, host.clientHeight || 215);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
    renderer.setSize(w, h);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    host.innerHTML = '';
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#F8E9CF');

    // Warm festive stage lighting
    const hemi = new THREE.HemisphereLight('#FFFDF5', '#CFA878', 1.25);
    const key = new THREE.DirectionalLight('#FFF6E0', 1.35);
    key.position.set(5, 11, 8);
    const rim = new THREE.DirectionalLight('#FFE4B5', 0.72);
    rim.position.set(-6, 7, -4);
    scene.add(hemi, key, rim);

    const disposableRoot = new THREE.Group();
    scene.add(disposableRoot);

    // Group entries by competition rank (supports tied 1st, 2nd, 3rd sharing the same podium block!)
    const byRank: Record<number, PodiumEntry[]> = { 1: [], 2: [], 3: [], 4: [] };
    entries.slice(0, 4).forEach((ent, idx) => {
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
    disposableRoot.add(floor);

    const carpetMat = new THREE.MeshStandardMaterial({ color: '#C93A3A', roughness: 0.72 });
    const carpet = new THREE.Mesh(new THREE.BoxGeometry(Math.max(5.2, totalSpan + 0.9), 0.04, 2.5), carpetMat);
    carpet.position.set(0, 0.02, 0.2);
    disposableRoot.add(carpet);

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
      disposableRoot.add(block);

      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(blk.w + 0.08, 0.11, 1.38),
        new THREE.MeshStandardMaterial({ color: meta.topColor, roughness: 0.28, metalness: 0.38 })
      );
      trim.position.set(cx, blk.h - 0.03, 0);
      disposableRoot.add(trim);

      const plaqueTex = createPlaqueTexture(blk.rank, meta.plaqueBg, meta.plaqueBorder, meta.plaqueTxt);
      const plaque = new THREE.Mesh(
        new THREE.PlaneGeometry(0.56, 0.56),
        new THREE.MeshBasicMaterial({ map: plaqueTex })
      );
      plaque.position.set(cx, blk.h * 0.5, 0.67);
      disposableRoot.add(plaque);

      // Place all characters sharing this rank side-by-side on the block
      const members = byRank[blk.rank];
      const count = members.length;
      const charScale = count >= 4 ? 0.72 : count === 3 ? 0.78 : count === 2 ? 0.84 : 0.88;
      const spacing = count >= 4 ? 0.82 : count === 3 ? 0.86 : 0.96;

      members.forEach((ent, mi) => {
        const model = mainScene.cloneCharacterModel(ent.characterId, ent.teamHex);
        if (!model) return;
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
        disposableRoot.add(grp);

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
          disposableRoot.add(crown);
          crownGroups.push({ grp: crown, baseY: crownY, phase });
        }
      });
    }

    // 4th place character(s) standing beside the podium visibly crying!
    cryingList.forEach((ent, ci) => {
      const model = mainScene.cloneCharacterModel(ent.characterId, ent.teamHex);
      if (!model) return;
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
      disposableRoot.add(grp);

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
      disposableRoot.add(puddle);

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
      disposableRoot.add(cloudGrp);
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
          disposableRoot.add(mesh);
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
      disposableRoot.add(m);
      confettiPieces.push({
        mesh: m,
        baseX: bx,
        speedY: 0.55 + (i % 5) * 0.14,
        phase: i * 0.7,
        z: bz,
      });
    }

    const fovDeg = 34;
    const cam = new THREE.PerspectiveCamera(fovDeg, w / h, 0.2, 40);
    const syncCameraFraming = (cw: number, ch: number) => {
      const aspect = Math.max(0.8, cw / Math.max(1, ch));
      cam.aspect = aspect;
      const halfHFovTan = Math.tan(THREE.MathUtils.degToRad(fovDeg) * 0.5) * aspect;
      const camZ = Math.max(6.2, (totalSpan * 0.63) / halfHFovTan + 0.55);
      cam.position.set(0, 2.55, camZ);
      cam.lookAt(0, 1.38, 0);
      cam.updateProjectionMatrix();
    };
    syncCameraFraming(w, h);

    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            const nw = Math.max(240, host.clientWidth || w);
            const nh = Math.max(180, host.clientHeight || h);
            renderer.setSize(nw, nh, false);
            syncCameraFraming(nw, nh);
          })
        : null;
    resizeObserver?.observe(host);

    let rafId = 0;
    let lastMs = 0;
    let elapsed = 0;
    const loop = (now: number) => {
      rafId = requestAnimationFrame(loop);
      if (document.hidden) return;
      if (lastMs && now - lastMs < 24) return;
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

      renderer.render(scene, cam);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      disposeObjectTree(disposableRoot);
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [sceneRef, entries]);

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
