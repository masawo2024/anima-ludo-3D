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

    // Warm polished wooden stage floor + back gold arch halo
    const floorMat = new THREE.MeshStandardMaterial({ color: '#DFC092', roughness: 0.56, metalness: 0.04 });
    const floor = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.0, 0.35, 48), floorMat);
    floor.position.y = -0.175;
    disposableRoot.add(floor);

    const carpetMat = new THREE.MeshStandardMaterial({ color: '#C93A3A', roughness: 0.72 });
    const carpet = new THREE.Mesh(new THREE.BoxGeometry(6.8, 0.04, 2.5), carpetMat);
    carpet.position.set(0.35, 0.02, 0.2);
    disposableRoot.add(carpet);

    // Handcrafted 3-tier Wooden Podium (Center=1st, Left=2nd, Right=3rd)
    const podiumWoodMat = new THREE.MeshStandardMaterial({ color: '#B87E43', roughness: 0.45, metalness: 0.05 });
    const podiumConfigs = [
      { rank: 1, x: -0.45, h: 1.48, w: 1.42, topColor: '#FFD43B', plaqueBg: '#FFF8D6', plaqueBorder: '#D97706', plaqueTxt: '#6B3400' },
      { rank: 2, x: -1.92, h: 1.04, w: 1.36, topColor: '#DCE5F0', plaqueBg: '#FFFFFF', plaqueBorder: '#64748B', plaqueTxt: '#1E293B' },
      { rank: 3, x: 1.02, h: 0.74, w: 1.36, topColor: '#F2A96B', plaqueBg: '#FFF3E4', plaqueBorder: '#B45309', plaqueTxt: '#5C2606' },
    ];

    for (const pc of podiumConfigs) {
      if (entries.length < pc.rank) continue;
      const block = new THREE.Mesh(new THREE.BoxGeometry(pc.w, pc.h, 1.32), podiumWoodMat);
      block.position.set(pc.x, pc.h * 0.5, 0);
      disposableRoot.add(block);

      const trim = new THREE.Mesh(
        new THREE.BoxGeometry(pc.w + 0.08, 0.11, 1.38),
        new THREE.MeshStandardMaterial({ color: pc.topColor, roughness: 0.28, metalness: 0.38 })
      );
      trim.position.set(pc.x, pc.h - 0.03, 0);
      disposableRoot.add(trim);

      const plaqueTex = createPlaqueTexture(pc.rank, pc.plaqueBg, pc.plaqueBorder, pc.plaqueTxt);
      const plaque = new THREE.Mesh(
        new THREE.PlaneGeometry(0.56, 0.56),
        new THREE.MeshBasicMaterial({ map: plaqueTex })
      );
      plaque.position.set(pc.x, pc.h * 0.5, 0.67);
      disposableRoot.add(plaque);
    }

    // Place 1st, 2nd, 3rd on their podium steps and 4th crying beside the podium!
    const celebratingChars: { grp: THREE.Group; baseY: number; phase: number; amp: number }[] = [];
    let crownGroup: THREE.Group | null = null;
    let cryingGroup: THREE.Group | null = null;
    let cryingHeadAnchor = new THREE.Vector3(2.65, 1.05, 0.38);

    const charScale = 0.88;
    const rankSlots: { x: number; y: number; z: number }[] = [
      { x: -0.45, y: 1.50, z: 0 },     // 1st (tallest center)
      { x: -1.92, y: 1.06, z: 0 },     // 2nd (left)
      { x: 1.02, y: 0.76, z: 0 },      // 3rd (right)
      { x: 2.68, y: 0.04, z: 0.36 },   // 4th (standing on the floor crying!)
    ];

    entries.slice(0, 4).forEach((ent, idx) => {
      const model = mainScene.cloneCharacterModel(ent.characterId, ent.teamHex);
      if (!model) return;
      model.scale.setScalar(charScale);
      const box = new THREE.Box3().setFromObject(model);
      const center = new THREE.Vector3();
      box.getCenter(center);
      model.position.set(-center.x, -box.min.y, -center.z);

      const grp = new THREE.Group();
      grp.add(model);
      const slot = rankSlots[idx];
      grp.position.set(slot.x, slot.y, slot.z);
      disposableRoot.add(grp);

      if (idx < 3) {
        celebratingChars.push({
          grp,
          baseY: slot.y,
          phase: idx * 1.4,
          amp: idx === 0 ? 0.24 : 0.14,
        });

        // Floating golden crown above 1st place!
        if (idx === 0) {
          const crown = new THREE.Group();
          const goldMat = new THREE.MeshStandardMaterial({
            color: '#FFD43B',
            roughness: 0.22,
            metalness: 0.72,
            emissive: '#B87200',
            emissiveIntensity: 0.18,
          });
          const band = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.23, 0.16, 16), goldMat);
          crown.add(band);
          for (let k = 0; k < 5; k++) {
            const a = (k / 5) * Math.PI * 2;
            const spike = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.22, 8), goldMat);
            spike.position.set(Math.cos(a) * 0.22, 0.17, Math.sin(a) * 0.22);
            crown.add(spike);
          }
          const topH = Math.max(1.2, box.max.y - box.min.y);
          crown.position.set(slot.x, slot.y + topH + 0.34, slot.z);
          disposableRoot.add(crown);
          crownGroup = crown;
        }
      } else {
        // 4th place: sad crying pose! Slight angle inward + drooped forward + blue tear puddle at feet!
        grp.rotation.y = -0.32;
        cryingGroup = grp;
        const charH = Math.max(1.1, box.max.y - box.min.y);
        cryingHeadAnchor = new THREE.Vector3(slot.x - 0.05, slot.y + charH * 0.62, slot.z + 0.32);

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
        puddle.position.set(slot.x, 0.048, slot.z + 0.14);
        disposableRoot.add(puddle);

        // Cute gloomy mini raincloud hovering over 4th place's head
        const cloudGrp = new THREE.Group();
        const cloudMat = new THREE.MeshStandardMaterial({ color: '#7D95B0', roughness: 0.72 });
        const puffCoords: [number, number, number, number][] = [
          [0, 0, 0, 0.24],
          [-0.20, -0.04, 0.04, 0.18],
          [0.21, -0.03, 0.02, 0.19],
          [0.06, 0.10, -0.04, 0.17],
        ];
        for (const [cx, cy, cz, cr] of puffCoords) {
          const puff = new THREE.Mesh(new THREE.SphereGeometry(cr, 12, 10), cloudMat);
          puff.position.set(cx, cy, cz);
          cloudGrp.add(puff);
        }
        cloudGrp.position.set(slot.x, slot.y + charH + 0.44, slot.z);
        disposableRoot.add(cloudGrp);
      }
    });

    // Animated 3D cyan teardrop droplets arcing & splashing from BOTH eyes of the 4th-place character!
    const teardrops: { mesh: THREE.Mesh; side: number; phase: number; speed: number }[] = [];
    if (cryingGroup) {
      const tearGeo = new THREE.SphereGeometry(0.068, 10, 8);
      tearGeo.scale(0.85, 1.35, 0.85);
      const tearMat = new THREE.MeshBasicMaterial({
        color: '#4DABF7',
        transparent: true,
        opacity: 0.92,
      });
      for (let i = 0; i < 10; i++) {
        const mesh = new THREE.Mesh(tearGeo, tearMat);
        disposableRoot.add(mesh);
        teardrops.push({
          mesh,
          side: i % 2 === 0 ? -1 : 1,
          phase: (i / 10),
          speed: 1.25 + (i % 3) * 0.16,
        });
      }
    }

    // Celebratory floating 3D confetti sparkles around the winners!
    const confettiColors = ['#FFD43B', '#FF6B6B', '#51CF66', '#4DABF7', '#FF85C0', '#FFA94D'];
    const confGeo = new THREE.PlaneGeometry(0.14, 0.14);
    const confettiPieces: { mesh: THREE.Mesh; baseX: number; speedY: number; phase: number; z: number }[] = [];
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: confettiColors[i % confettiColors.length],
        side: THREE.DoubleSide,
      });
      const m = new THREE.Mesh(confGeo, mat);
      const bx = -2.8 + (i / 27) * 5.0;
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

    const cam = new THREE.PerspectiveCamera(34, w / h, 0.2, 40);
    const hasFourth = entries.length >= 4;
    cam.position.set(hasFourth ? 0.32 : -0.45, 2.55, hasFourth ? 7.35 : 6.45);
    cam.lookAt(hasFourth ? 0.28 : -0.45, 1.38, 0);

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

      if (crownGroup) {
        crownGroup.rotation.y += dt * 2.1;
        crownGroup.position.y += Math.sin(elapsed * 4.4) * 0.004;
      }

      // Sad sobbing tremble & head droop for 4th place + streaming cyan teardrops!
      if (cryingGroup) {
        cryingGroup.rotation.x = 0.28 + Math.sin(elapsed * 8.5) * 0.07;
        cryingGroup.rotation.z = Math.sin(elapsed * 14.0) * 0.055;
        cryingGroup.scale.set(
          1 + Math.sin(elapsed * 8.5) * 0.02,
          1 - Math.sin(elapsed * 8.5) * 0.025,
          1 + Math.sin(elapsed * 8.5) * 0.02
        );
      }
      for (const td of teardrops) {
        const u = (elapsed * td.speed + td.phase) % 1;
        const vx = td.side * (0.28 + u * 0.42);
        const arcY = u * 0.24 - u * u * 1.15;
        td.mesh.position.set(
          cryingHeadAnchor.x + td.side * 0.14 + vx * u,
          Math.max(0.06, cryingHeadAnchor.y + arcY),
          cryingHeadAnchor.z + u * 0.22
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
