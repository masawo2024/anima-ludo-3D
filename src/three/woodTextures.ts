import * as THREE from 'three';
import { TeamColorDef } from '../data/characters';
import { BOARD_SPECS } from '../game/ludoRules';

export const OCTAGON_BOARD_SIZE = 12.90;
export const ROUND_WOOD_BOARD_SIZE = 13.40;
export const CLASSIC_BOARD_INNER_SIZE = 14.4;

/**
 * Generates crisp procedural wood-grain CanvasTextures so the Ludo boards
 * look and feel like handcrafted heirloom wooden board games without external images.
 */
export function createWoodTexture(
  baseHex: string,
  grainHex: string,
  options: { repeatX?: number; repeatY?: number; grainScale?: number; stainStrength?: number } = {}
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  const grainScale = options.grainScale ?? 1.0;
  const stainStrength = options.stainStrength ?? 0.22;

  for (let i = 0; i < 42; i++) {
    const y = (i / 42) * size;
    const h = 4 + Math.random() * 14;
    ctx.fillStyle = i % 2 === 0 ? grainHex : baseHex;
    ctx.globalAlpha = stainStrength * (0.35 + Math.random() * 0.55);
    ctx.fillRect(0, y, size, h);
  }

  ctx.strokeStyle = grainHex;
  for (let i = 0; i < 120; i++) {
    const yBase = Math.random() * size;
    const amp = (2 + Math.random() * 6) * grainScale;
    const freq = (0.008 + Math.random() * 0.015) * grainScale;
    const phase = Math.random() * Math.PI * 2;
    ctx.globalAlpha = stainStrength * (0.25 + Math.random() * 0.65);
    ctx.lineWidth = 0.8 + Math.random() * 1.8;
    ctx.beginPath();
    for (let x = 0; x <= size; x += 16) {
      const y = yBase + Math.sin(x * freq + phase) * amp;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  ctx.globalAlpha = 0.06;
  ctx.fillStyle = '#2B180B';
  for (let i = 0; i < 320; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    ctx.fillRect(x, y, 6 + Math.random() * 16, 1.2);
  }

  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(options.repeatX ?? 1, options.repeatY ?? 1);
  tex.anisotropy = 4;
  return tex;
}

/**
 * Helper to draw a smooth rounded polygon (used for the 4 triangular corner trays on the octagon board).
 */
function traceRoundedPoly(ctx: CanvasRenderingContext2D, pts: [number, number][], radius: number) {
  const n = pts.length;
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];

    const v1x = p0[0] - p1[0];
    const v1y = p0[1] - p1[1];
    const d1 = Math.hypot(v1x, v1y);
    const v2x = p2[0] - p1[0];
    const v2y = p2[1] - p1[1];
    const d2 = Math.hypot(v2x, v2y);

    const r = Math.min(radius, d1 * 0.35, d2 * 0.35);
    const s1x = p1[0] + (v1x / d1) * r;
    const s1y = p1[1] + (v1y / d1) * r;
    const s2x = p1[0] + (v2x / d2) * r;
    const s2y = p1[1] + (v2y / d2) * r;

    if (i === 0) ctx.moveTo(s1x, s1y);
    else ctx.lineTo(s1x, s1y);
    ctx.quadraticCurveTo(p1[0], p1[1], s2x, s2y);
  }
  ctx.closePath();
}

/**
 * 1. DEFAULT BOARD: Octagonal Natural Rubberwood / Maple Ludo Board (2048x2048)
 * Matching the uploaded octagonal board photo:
 * - Light natural diagonal wood grain
 * - 32 crisp circular track outlines with "Start" + arrow inside the 4 start circles
 * - 16 vivid solid colored goal circles (Red left, Yellow top, Green right, Light-Blue bottom)
 * - 4 recessed rounded-triangular corner storage pockets painted in team colors
 */
export function createOctagonLudoBoardTexture(teamColors?: TeamColorDef[]): THREE.CanvasTexture {
  const S = 2048;
  const spec = BOARD_SPECS.octagon;
  const colors = teamColors ?? spec.teamColors;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;

  const rcToPx = (r: number, c: number): [number, number] => {
    const wx = (c - spec.gridCenter) * spec.cellSize;
    const wz = (r - spec.gridCenter) * spec.cellSize;
    return [
      ((wx / OCTAGON_BOARD_SIZE) + 0.5) * S,
      ((wz / OCTAGON_BOARD_SIZE) + 0.5) * S,
    ];
  };
  const unitToPx = (u: number) => (u / OCTAGON_BOARD_SIZE) * S;

  // 1. Bright natural blonde rubberwood/maple grain running softly at a diagonal (like the photo!)
  ctx.fillStyle = '#E8CEA8';
  ctx.fillRect(0, 0, S, S);

  ctx.save();
  ctx.translate(S / 2, S / 2);
  ctx.rotate(Math.PI * 0.22);
  ctx.translate(-S, -S);
  const span = S * 2;
  for (let i = 0; i < 85; i++) {
    const y = (i / 85) * span;
    const h = 16 + Math.random() * 44;
    ctx.fillStyle = i % 3 === 0 ? '#DEC094' : i % 3 === 1 ? '#F0DBB9' : '#D5B384';
    ctx.globalAlpha = 0.28 + Math.random() * 0.22;
    ctx.fillRect(0, y, span, h);
  }
  for (let i = 0; i < 380; i++) {
    const yBase = Math.random() * span;
    const amp = 4 + Math.random() * 12;
    const freq = 0.0018 + Math.random() * 0.004;
    const phase = Math.random() * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? '#B58955' : '#F7E7CA';
    ctx.globalAlpha = 0.14 + Math.random() * 0.18;
    ctx.lineWidth = 1.5 + Math.random() * 3.2;
    ctx.beginPath();
    for (let x = 0; x <= span; x += 48) {
      const y = yBase + Math.sin(x * freq + phase) * amp;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1;

  // 2. 4 Recessed Rounded-Triangular Corner Pockets hugging the ultra-slim octagonal bevel edges!
  const pocketPolysRC: [number, number][][] = [
    // Seat 0: Red (Top-Left triangle)
    [[3.22, 0.48], [0.48, 3.22], [3.22, 3.22]],
    // Seat 1: Yellow (Top-Right triangle)
    [[0.48, 6.78], [3.22, 9.52], [3.22, 6.78]],
    // Seat 2: Green (Bottom-Right triangle)
    [[6.78, 9.52], [9.52, 6.78], [6.78, 6.78]],
    // Seat 3: Light-Blue (Bottom-Left triangle)
    [[6.78, 0.48], [9.52, 3.22], [6.78, 3.22]],
  ];

  pocketPolysRC.forEach((polyRC, seat) => {
    const pts = polyRC.map(([r, c]) => rcToPx(r, c));
    const tc = colors[seat];
    ctx.save();
    traceRoundedPoly(ctx, pts, unitToPx(0.45));
    // Recessed pocket fill with rich depth gradient
    const cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3;
    const cy = (pts[0][1] + pts[1][1] + pts[2][1]) / 3;
    const grad = ctx.createRadialGradient(cx, cy, unitToPx(0.25), cx, cy, unitToPx(2.3));
    grad.addColorStop(0, tc.hex);
    grad.addColorStop(1, tc.deepHex);
    ctx.fillStyle = grad;
    ctx.fill();

    // Inner recessed wood bevel rim
    ctx.lineWidth = 14;
    ctx.strokeStyle = 'rgba(72, 42, 16, 0.35)';
    ctx.stroke();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255, 240, 210, 0.45)';
    ctx.stroke();
    ctx.restore();
  });

  // 3. 32 Crisp Circular Track Outlines (tight, photo-faithful proportions!)
  const circleR = unitToPx(0.505);
  const startDirs: Record<number, { arrowRot: number; textRot: number; textOff: [number, number]; arrowOff: [number, number] }> = {
    0: { arrowRot: 0, textRot: Math.PI / 2, textOff: [-14, 0], arrowOff: [26, 0] },           // Red Start ->
    8: { arrowRot: Math.PI / 2, textRot: Math.PI, textOff: [0, -14], arrowOff: [0, 26] },     // Yellow Start ↓
    16: { arrowRot: Math.PI, textRot: -Math.PI / 2, textOff: [14, 0], arrowOff: [-26, 0] },   // Green Start ←
    24: { arrowRot: -Math.PI / 2, textRot: 0, textOff: [0, 14], arrowOff: [0, -26] },         // Blue Start ↑
  };

  spec.outerTrackRC.forEach(([r, c], idx) => {
    const [px, py] = rcToPx(r, c);
    ctx.save();
    // Very faint lightened interior so circles pop cleanly on wood
    ctx.fillStyle = 'rgba(255, 249, 236, 0.20)';
    ctx.beginPath();
    ctx.arc(px, py, circleR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#332418';
    ctx.lineWidth = 5.5;
    ctx.stroke();

    // Draw "Start" + directional arrow inside the 4 start circles!
    if (idx in startDirs) {
      const cfg = startDirs[idx];
      ctx.fillStyle = '#2B1D12';
      ctx.save();
      ctx.translate(px + cfg.textOff[0], py + cfg.textOff[1]);
      ctx.rotate(cfg.textRot);
      ctx.font = '800 32px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Start', 0, 0);
      ctx.restore();

      ctx.save();
      ctx.translate(px + cfg.arrowOff[0], py + cfg.arrowOff[1]);
      ctx.rotate(cfg.arrowRot);
      ctx.strokeStyle = '#2B1D12';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(10, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(2, -10);
      ctx.lineTo(2, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  });

  // 4. 16 Vivid Solid Colored Goal Circles (4 per seat, shifted ~0.5 cells toward center!)
  for (let seat = 0; seat < 4; seat++) {
    const tc = colors[seat];
    spec.homeStretchRC[seat].forEach(([r, c], idx) => {
      const [px, py] = rcToPx(r, c);
      ctx.save();
      ctx.fillStyle = tc.hex;
      ctx.globalAlpha = 0.92;
      ctx.beginPath();
      ctx.arc(px, py, circleR * 0.93, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = idx === 3 ? '#FFF3BF' : 'rgba(50, 28, 12, 0.35)';
      ctx.lineWidth = idx === 3 ? 6 : 4;
      ctx.stroke();
      ctx.restore();
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * 1B. ROUND WARM-OAK WOOD BOARD: Near-circular wooden Ludo board (2048x2048)
 * - Slightly darker warm honey-oak grain than the blonde octagon board
 * - Same 32 crisp circular track rings + Start arrows & 16 vivid goal circles
 * - 4 corner waiting areas are physically carved 3D recessed octagons (punched through the top deck!)
 */
export function createRoundWoodBoardTexture(teamColors?: TeamColorDef[]): THREE.CanvasTexture {
  const S = 2048;
  const spec = BOARD_SPECS.round_wood;
  const colors = teamColors ?? spec.teamColors;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;

  const rcToPx = (r: number, c: number): [number, number] => {
    const wx = (c - spec.gridCenter) * spec.cellSize;
    const wz = (r - spec.gridCenter) * spec.cellSize;
    return [
      ((wx / ROUND_WOOD_BOARD_SIZE) + 0.5) * S,
      ((wz / ROUND_WOOD_BOARD_SIZE) + 0.5) * S,
    ];
  };
  const unitToPx = (u: number) => (u / ROUND_WOOD_BOARD_SIZE) * S;

  // 1. Slightly darker warm honey-oak wood grain running softly at a diagonal
  ctx.fillStyle = '#CCA272';
  ctx.fillRect(0, 0, S, S);

  ctx.save();
  ctx.translate(S / 2, S / 2);
  ctx.rotate(Math.PI * 0.22);
  ctx.translate(-S, -S);
  const span = S * 2;
  for (let i = 0; i < 90; i++) {
    const y = (i / 90) * span;
    const h = 16 + Math.random() * 44;
    ctx.fillStyle = i % 3 === 0 ? '#BF925F' : i % 3 === 1 ? '#D6B083' : '#B58552';
    ctx.globalAlpha = 0.28 + Math.random() * 0.22;
    ctx.fillRect(0, y, span, h);
  }
  for (let i = 0; i < 400; i++) {
    const yBase = Math.random() * span;
    const amp = 4 + Math.random() * 12;
    const freq = 0.0018 + Math.random() * 0.004;
    const phase = Math.random() * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? '#916334' : '#E2C298';
    ctx.globalAlpha = 0.15 + Math.random() * 0.19;
    ctx.lineWidth = 1.5 + Math.random() * 3.0;
    ctx.beginPath();
    for (let x = 0; x <= span; x += 48) {
      const y = yBase + Math.sin(x * freq + phase) * amp;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1;

  // Subtle decorative burnt-wood rim highlight around each carved octagonal waiting pocket opening
  spec.homeFocusRC.forEach(([r, c]) => {
    const [cx, cy] = rcToPx(r, c);
    const octR = unitToPx(1.46);
    ctx.save();
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = Math.PI / 8 + (k * Math.PI) / 4;
      const px = cx + octR * Math.cos(a);
      const py = cy + octR * Math.sin(a);
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(72, 42, 16, 0.34)';
    ctx.stroke();
    ctx.restore();
  });

  // 2. 32 Crisp Circular Track Outlines with "Start" + directional arrows
  const circleR = unitToPx(0.505);
  const startDirs: Record<number, { arrowRot: number; textRot: number; textOff: [number, number]; arrowOff: [number, number] }> = {
    0: { arrowRot: 0, textRot: Math.PI / 2, textOff: [-14, 0], arrowOff: [26, 0] },
    8: { arrowRot: Math.PI / 2, textRot: Math.PI, textOff: [0, -14], arrowOff: [0, 26] },
    16: { arrowRot: Math.PI, textRot: -Math.PI / 2, textOff: [14, 0], arrowOff: [-26, 0] },
    24: { arrowRot: -Math.PI / 2, textRot: 0, textOff: [0, 14], arrowOff: [0, -26] },
  };

  spec.outerTrackRC.forEach(([r, c], idx) => {
    const [px, py] = rcToPx(r, c);
    ctx.save();
    ctx.fillStyle = 'rgba(255, 246, 228, 0.16)';
    ctx.beginPath();
    ctx.arc(px, py, circleR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#2B1B0F';
    ctx.lineWidth = 5.5;
    ctx.stroke();

    if (idx in startDirs) {
      const cfg = startDirs[idx];
      ctx.fillStyle = '#24160B';
      ctx.save();
      ctx.translate(px + cfg.textOff[0], py + cfg.textOff[1]);
      ctx.rotate(cfg.textRot);
      ctx.font = '800 32px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Start', 0, 0);
      ctx.restore();

      ctx.save();
      ctx.translate(px + cfg.arrowOff[0], py + cfg.arrowOff[1]);
      ctx.rotate(cfg.arrowRot);
      ctx.strokeStyle = '#24160B';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(10, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(2, -10);
      ctx.lineTo(2, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  });

  // 3. 16 Vivid Solid Colored Goal Circles (4 per seat)
  for (let seat = 0; seat < 4; seat++) {
    const tc = colors[seat];
    spec.homeStretchRC[seat].forEach(([r, c], idx) => {
      const [px, py] = rcToPx(r, c);
      ctx.save();
      ctx.fillStyle = tc.hex;
      ctx.globalAlpha = 0.94;
      ctx.beginPath();
      ctx.arc(px, py, circleR * 0.93, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = idx === 3 ? '#FFF3BF' : 'rgba(42, 22, 8, 0.42)';
      ctx.lineWidth = idx === 3 ? 6 : 4.2;
      ctx.stroke();
      ctx.restore();
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Stained recessed wood-floor texture for each carved octagonal waiting pocket on the Round Wood board */
export function createRecessedOctagonFloorTexture(tc: TeamColorDef): THREE.CanvasTexture {
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(S * 0.48, S * 0.48, S * 0.08, S * 0.5, S * 0.5, S * 0.54);
  grad.addColorStop(0, tc.hex);
  grad.addColorStop(0.75, tc.woodStainHex);
  grad.addColorStop(1, tc.deepHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);

  // Subtle stained wood-grain lines visible through the team paint
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.strokeStyle = '#2B1608';
  for (let i = 0; i < 28; i++) {
    const y = (i / 28) * S;
    ctx.lineWidth = 1 + Math.random() * 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(S * 0.35, y + (Math.random() - 0.5) * 6, S * 0.65, y + (Math.random() - 0.5) * 6, S, y);
    ctx.stroke();
  }
  ctx.restore();

  // Inner ambient-occlusion edge shadow so the carved recess feels genuinely sunken!
  const ao = ctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.32, S * 0.5, S * 0.5, S * 0.52);
  ao.addColorStop(0, 'rgba(0,0,0,0)');
  ao.addColorStop(1, 'rgba(32,16,6,0.38)');
  ctx.fillStyle = ao;
  ctx.fillRect(0, 0, S, S);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 2. CLASSIC BOX BOARD: 11x11 Teak Wood Box Ludo Texture (2048x2048)
 */
export function createClassicLudoBoardTexture(teamColors?: TeamColorDef[]): THREE.CanvasTexture {
  const S = 2048;
  const spec = BOARD_SPECS.classic_box;
  const colors = teamColors ?? spec.teamColors;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;

  const rcToPx = (r: number, c: number): [number, number] => {
    const wx = (c - spec.gridCenter) * spec.cellSize;
    const wz = (r - spec.gridCenter) * spec.cellSize;
    return [
      ((wx / CLASSIC_BOARD_INNER_SIZE) + 0.5) * S,
      ((wz / CLASSIC_BOARD_INNER_SIZE) + 0.5) * S,
    ];
  };
  const unitToPx = (u: number) => (u / CLASSIC_BOARD_INNER_SIZE) * S;

  ctx.fillStyle = '#B88352';
  ctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 70; i++) {
    const y = (i / 70) * S;
    const h = 12 + Math.random() * 34;
    ctx.fillStyle = i % 3 === 0 ? '#9C683B' : i % 3 === 1 ? '#C89460' : '#AA7545';
    ctx.globalAlpha = 0.24 + Math.random() * 0.20;
    ctx.fillRect(0, y, S, h);
  }

  for (let i = 0; i < 360; i++) {
    const yBase = Math.random() * S;
    const amp = 3 + Math.random() * 10;
    const freq = 0.002 + Math.random() * 0.005;
    const phase = Math.random() * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? '#6E4220' : '#D9AA76';
    ctx.globalAlpha = 0.14 + Math.random() * 0.18;
    ctx.lineWidth = 1.5 + Math.random() * 3.5;
    ctx.beginPath();
    for (let x = 0; x <= S; x += 32) {
      const y = yBase + Math.sin(x * freq + phase) * amp;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  ctx.globalAlpha = 0.12;
  ctx.fillStyle = '#3B1F0B';
  for (let i = 0; i < 1600; i++) {
    const x = Math.random() * S;
    const y = Math.random() * S;
    ctx.fillRect(x, y, 14 + Math.random() * 44, 2.2);
  }

  ctx.globalAlpha = 1;
  const vig = ctx.createRadialGradient(S / 2, S / 2, S * 0.34, S / 2, S / 2, S * 0.72);
  vig.addColorStop(0, 'rgba(255, 232, 195, 0.08)');
  vig.addColorStop(1, 'rgba(54, 26, 8, 0.22)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, S, S);

  // 4 corner painted circular home zones (compact photo-faithful radius aligned with outer cross holes!)
  const homeRadiusPx = unitToPx(1.36);
  spec.homeFocusRC.forEach(([hr, hc], seat) => {
    const [cx, cy] = rcToPx(hr, hc);
    ctx.save();
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = colors[seat].hex;
    ctx.beginPath();
    ctx.arc(cx, cy, homeRadiusPx, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(40, 20, 8, 0.22)';
    ctx.lineWidth = 6;
    ctx.stroke();
    ctx.restore();
  });

  // Painted goal bands + START rings
  const bandWidthPx = unitToPx(1.06);
  const startRingR = unitToPx(0.53);
  for (let seat = 0; seat < 4; seat++) {
    const col = colors[seat].hex;
    const entryGlobalIdx = (spec.seatStartOffset[seat] + 39) % 40;
    const [er, ec] = spec.outerTrackRC[entryGlobalIdx];
    const [dr, dc] = spec.homeStretchRC[seat][3];
    const [sr, sc] = spec.outerTrackRC[spec.seatStartOffset[seat]];
    const [ex, ey] = rcToPx(er, ec);
    const [dx, dy] = rcToPx(dr, dc);
    const [sx, sy] = rcToPx(sr, sc);

    ctx.save();
    ctx.globalAlpha = 0.92;
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = bandWidthPx;
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(dx, dy);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(sx, sy, startRingR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const drawStartLabel = (
    r: number,
    c: number,
    color: string,
    arrowAngleRad: number,
    textOffsetRC: [number, number],
    textRotRad: number
  ) => {
    const [ax, ay] = rcToPx(r, c);
    const [tx, ty] = rcToPx(r + textOffsetRC[0], c + textOffsetRC[1]);

    ctx.save();
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = color;
    ctx.strokeStyle = color;

    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(arrowAngleRad);
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-42, 0);
    ctx.lineTo(26, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(46, 0);
    ctx.lineTo(10, -24);
    ctx.lineTo(10, 24);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(tx, ty);
    ctx.rotate(textRotRad);
    ctx.font = '900 44px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('START', 0, 0);
    ctx.restore();
    ctx.restore();
  };

  drawStartLabel(3.05, 0.95, colors[0].hex, 0, [0, -0.82], Math.PI / 2);
  drawStartLabel(0.95, 6.95, colors[1].hex, Math.PI / 2, [-0.80, 0], Math.PI);
  drawStartLabel(6.95, 9.05, colors[2].hex, Math.PI, [0, 0.85], -Math.PI / 2);
  drawStartLabel(9.05, 3.05, colors[3].hex, -Math.PI / 2, [0.80, 0], 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * 1B. ROUND WARM-OAK WOOD BOARD: Near-circular wooden Ludo board (2048x2048)
 * - Slightly darker warm honey-oak grain than the blonde octagon board
 * - Same 32 crisp circular track rings + Start arrows & 16 vivid goal circles
 * - 4 corner waiting areas are physically carved 3D recessed octagons (punched through the top deck!)
 */
export function createRoundWoodBoardTexture(teamColors?: TeamColorDef[]): THREE.CanvasTexture {
  const S = 2048;
  const spec = BOARD_SPECS.round_wood;
  const colors = teamColors ?? spec.teamColors;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;

  const rcToPx = (r: number, c: number): [number, number] => {
    const wx = (c - spec.gridCenter) * spec.cellSize;
    const wz = (r - spec.gridCenter) * spec.cellSize;
    return [
      ((wx / ROUND_WOOD_BOARD_SIZE) + 0.5) * S,
      ((wz / ROUND_WOOD_BOARD_SIZE) + 0.5) * S,
    ];
  };
  const unitToPx = (u: number) => (u / ROUND_WOOD_BOARD_SIZE) * S;

  // 1. Slightly darker warm honey-oak wood grain running softly at a diagonal
  ctx.fillStyle = '#CCA272';
  ctx.fillRect(0, 0, S, S);

  ctx.save();
  ctx.translate(S / 2, S / 2);
  ctx.rotate(Math.PI * 0.22);
  ctx.translate(-S, -S);
  const span = S * 2;
  for (let i = 0; i < 90; i++) {
    const y = (i / 90) * span;
    const h = 16 + Math.random() * 44;
    ctx.fillStyle = i % 3 === 0 ? '#BF925F' : i % 3 === 1 ? '#D6B083' : '#B58552';
    ctx.globalAlpha = 0.28 + Math.random() * 0.22;
    ctx.fillRect(0, y, span, h);
  }
  for (let i = 0; i < 400; i++) {
    const yBase = Math.random() * span;
    const amp = 4 + Math.random() * 12;
    const freq = 0.0018 + Math.random() * 0.004;
    const phase = Math.random() * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? '#916334' : '#E2C298';
    ctx.globalAlpha = 0.15 + Math.random() * 0.19;
    ctx.lineWidth = 1.5 + Math.random() * 3.0;
    ctx.beginPath();
    for (let x = 0; x <= span; x += 48) {
      const y = yBase + Math.sin(x * freq + phase) * amp;
      if (x === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1;

  // Subtle decorative burnt-wood rim highlight around each carved octagonal waiting pocket opening
  spec.homeFocusRC.forEach(([r, c]) => {
    const [cx, cy] = rcToPx(r, c);
    const octR = unitToPx(1.46);
    ctx.save();
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = Math.PI / 8 + (k * Math.PI) / 4;
      const px = cx + octR * Math.cos(a);
      const py = cy + octR * Math.sin(a);
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.lineWidth = 10;
    ctx.strokeStyle = 'rgba(72, 42, 16, 0.34)';
    ctx.stroke();
    ctx.restore();
  });

  // 2. 32 Crisp Circular Track Outlines with "Start" + directional arrows
  const circleR = unitToPx(0.505);
  const startDirs: Record<number, { arrowRot: number; textRot: number; textOff: [number, number]; arrowOff: [number, number] }> = {
    0: { arrowRot: 0, textRot: Math.PI / 2, textOff: [-14, 0], arrowOff: [26, 0] },
    8: { arrowRot: Math.PI / 2, textRot: Math.PI, textOff: [0, -14], arrowOff: [0, 26] },
    16: { arrowRot: Math.PI, textRot: -Math.PI / 2, textOff: [14, 0], arrowOff: [-26, 0] },
    24: { arrowRot: -Math.PI / 2, textRot: 0, textOff: [0, 14], arrowOff: [0, -26] },
  };

  spec.outerTrackRC.forEach(([r, c], idx) => {
    const [px, py] = rcToPx(r, c);
    ctx.save();
    ctx.fillStyle = 'rgba(255, 246, 228, 0.16)';
    ctx.beginPath();
    ctx.arc(px, py, circleR, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#2B1B0F';
    ctx.lineWidth = 5.5;
    ctx.stroke();

    if (idx in startDirs) {
      const cfg = startDirs[idx];
      ctx.fillStyle = '#24160B';
      ctx.save();
      ctx.translate(px + cfg.textOff[0], py + cfg.textOff[1]);
      ctx.rotate(cfg.textRot);
      ctx.font = '800 32px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('Start', 0, 0);
      ctx.restore();

      ctx.save();
      ctx.translate(px + cfg.arrowOff[0], py + cfg.arrowOff[1]);
      ctx.rotate(cfg.arrowRot);
      ctx.strokeStyle = '#24160B';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-14, 0);
      ctx.lineTo(10, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(2, -10);
      ctx.lineTo(2, 10);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  });

  // 3. 16 Vivid Solid Colored Goal Circles (4 per seat)
  for (let seat = 0; seat < 4; seat++) {
    const tc = colors[seat];
    spec.homeStretchRC[seat].forEach(([r, c], idx) => {
      const [px, py] = rcToPx(r, c);
      ctx.save();
      ctx.fillStyle = tc.hex;
      ctx.globalAlpha = 0.94;
      ctx.beginPath();
      ctx.arc(px, py, circleR * 0.93, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = idx === 3 ? '#FFF3BF' : 'rgba(42, 22, 8, 0.42)';
      ctx.lineWidth = idx === 3 ? 6 : 4.2;
      ctx.stroke();
      ctx.restore();
    });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Stained recessed wood-floor texture for each carved octagonal waiting pocket on the Round Wood board */
export function createRecessedOctagonFloorTexture(tc: TeamColorDef): THREE.CanvasTexture {
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(S * 0.48, S * 0.48, S * 0.08, S * 0.5, S * 0.5, S * 0.54);
  grad.addColorStop(0, tc.hex);
  grad.addColorStop(0.75, tc.woodStainHex);
  grad.addColorStop(1, tc.deepHex);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);

  // Subtle stained wood-grain lines visible through the team paint
  ctx.save();
  ctx.globalAlpha = 0.14;
  ctx.strokeStyle = '#2B1608';
  for (let i = 0; i < 28; i++) {
    const y = (i / 28) * S;
    ctx.lineWidth = 1 + Math.random() * 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(S * 0.35, y + (Math.random() - 0.5) * 6, S * 0.65, y + (Math.random() - 0.5) * 6, S, y);
    ctx.stroke();
  }
  ctx.restore();

  // Inner ambient-occlusion edge shadow so the carved recess feels genuinely sunken!
  const ao = ctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.32, S * 0.5, S * 0.5, S * 0.52);
  ao.addColorStop(0, 'rgba(0,0,0,0)');
  ao.addColorStop(1, 'rgba(32,16,6,0.38)');
  ctx.fillStyle = ao;
  ctx.fillRect(0, 0, S, S);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * 3. SQUARE CLASSIC BOARD: Start tile arrow inlay texture for the 15x15 board
 */
export function createArrowWoodTexture(stainHex: string, rotationRad: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = stainHex;
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(40, 20, 8, 0.14)';
  for (let i = 0; i < 30; i++) {
    const y = (i / 30) * size;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(size * 0.33, y + 4, size * 0.66, y - 4, size, y);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(255, 248, 232, 0.45)';
  ctx.lineWidth = 8;
  ctx.strokeRect(14, 14, size - 28, size - 28);

  ctx.save();
  ctx.translate(size / 2, size / 2);
  ctx.rotate(rotationRad);
  ctx.fillStyle = '#FFF9EC';
  ctx.shadowColor = 'rgba(60, 30, 10, 0.25)';
  ctx.shadowBlur = 6;
  ctx.beginPath();
  ctx.moveTo(-54, -22);
  ctx.lineTo(6, -22);
  ctx.lineTo(6, -50);
  ctx.lineTo(64, 0);
  ctx.lineTo(6, 50);
  ctx.lineTo(6, 22);
  ctx.lineTo(-54, 22);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
