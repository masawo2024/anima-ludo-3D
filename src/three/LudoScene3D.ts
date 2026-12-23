import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { CHARACTERS, CharacterId } from '../data/characters';
import {
  BoardType,
  GroupMemberMove,
  PlayerConfig,
  SeatOrientation,
  TokenState,
  getBoardSpec,
  getBoardTeamColors,
  getTokenBoardRC,
  toGlobalTrackIndex,
} from '../game/ludoRules';
import {
  CLASSIC_BOARD_INNER_SIZE,
  OCTAGON_BOARD_SIZE,
  ROUND_WOOD_BOARD_SIZE,
  createArrowWoodTexture,
  createClassicLudoBoardTexture,
  createOctagonLudoBoardTexture,
  createRecessedOctagonFloorTexture,
  createRoundWoodBoardTexture,
  createWoodTexture,
} from './woodTextures';

const BOARD_TOP_Y = 0.30;
const PIN_SCALE = 0.72;
const MAX_DICE = 6;
// Accurate physical radii so dice and 3D pins NEVER clip into each other
const DIE_PIN_MIN_DIST = 1.05;
const DIE_DIE_MIN_DIST = 1.18;
const PIN_COLLIDE_TOP_Y = BOARD_TOP_Y + 1.82;
const BOARD_DIE_BOUND = 4.65;

function getDieScaleForCount(count: number): number {
  if (count <= 1) return 1.08;
  if (count === 2) return 0.96;
  if (count === 3) return 0.88;
  if (count === 4) return 0.82;
  return 0.76;
}

function getDiceClusterOffsets(count: number, spacing = 0.72): [number, number][] {
  if (count <= 1) return [[0, 0]];
  if (count === 2) return [[-spacing, 0], [spacing, 0]];
  if (count === 3) {
    return [
      [-spacing * 0.95, spacing * 0.58],
      [spacing * 0.95, spacing * 0.58],
      [0, -spacing * 0.82],
    ];
  }
  if (count === 4) {
    return [
      [-spacing * 0.84, -spacing * 0.84],
      [spacing * 0.84, -spacing * 0.84],
      [-spacing * 0.84, spacing * 0.84],
      [spacing * 0.84, spacing * 0.84],
    ];
  }
  if (count === 5) {
    return [
      [-spacing * 1.12, -spacing * 0.76],
      [0, -spacing * 0.98],
      [spacing * 1.12, -spacing * 0.76],
      [-spacing * 0.78, spacing * 0.84],
      [spacing * 0.78, spacing * 0.84],
    ];
  }
  return [
    [-spacing * 1.16, -spacing * 0.78],
    [0, -spacing * 0.78],
    [spacing * 1.16, -spacing * 0.78],
    [-spacing * 1.16, spacing * 0.78],
    [0, spacing * 0.78],
    [spacing * 1.16, spacing * 0.78],
  ];
}

export interface DiceSwipeThrowInput {
  /** Normalized horizontal throw direction on the board XZ plane */
  dirX: number;
  dirZ: number;
  /** Swipe speed normalized to 0.16..1.0 (gentle drop -> fast energetic fling) */
  power: number;
  /** Raw world-space velocity magnitude (units/sec) at release */
  worldSpeed: number;
}

/** Reflect a 1D coordinate back inside [-bound, +bound] like a wooden rim bank shot! */
function foldIntoBound(val: number, bound: number): { pos: number; bounced: boolean } {
  if (Math.abs(val) <= bound) return { pos: val, bounced: false };
  let p = val;
  let b = false;
  let guard = 0;
  while (Math.abs(p) > bound && guard < 4) {
    p = p > bound ? 2 * bound - p : -2 * bound - p;
    b = true;
    guard++;
  }
  return { pos: THREE.MathUtils.clamp(p, -bound, bound), bounced: b };
}

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  life: number;
  maxLife: number;
}

interface ActiveAnim {
  update: (dt: number) => boolean; // returns true when finished
  cleanup?: () => void; // invoked if the animation is cancelled early (e.g. round reset / settings)
}

interface TokenVisual {
  tokenId: string;
  seatIndex: number;
  tokenIndex: number;
  characterId: CharacterId;
  root: THREE.Group;
  model: THREE.Object3D;
  ringMesh: THREE.Mesh;
  teamRingMesh: THREE.Mesh;
  shadowMesh: THREE.Mesh;
  basePos: THREE.Vector3;
  seatFacingDeg: SeatOrientation;
  facingYaw: number;
  targetScale: number;
  isSelectable: boolean;
  isInBase: boolean;
  isAnimating: boolean;
  isThrowingPose: boolean;
  // Reactive dice-dodge & dice-deflect animation state
  dodgeTarget: THREE.Vector3;
  dodgeCurr: THREE.Vector3;
  dodgeJumpVel: number;
  dodgeJumpY: number;
  hitWobble: number;
  hitDirX: number;
  hitDirZ: number;
  reactCooldown: number;
  rankFlagGroup?: THREE.Group;
  rankFlagPivot?: THREE.Group;
  rankFlagRank?: number;
}

/** Soft radial gradient drop-shadow texture so 16 pins cast crisp shadows at 1/35th the GPU cost */
function createSoftShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(42, 24, 10, 0.44)');
  grad.addColorStop(0.55, 'rgba(42, 24, 10, 0.20)');
  grad.addColorStop(1, 'rgba(42, 24, 10, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

/** Helper: build a clean octagon THREE.Shape centered at (0,0) with half-extent `h` and corner chamfer `cut` */
function createOctagonShape(h: number, cut: number): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(-h + cut, h);
  s.lineTo(h - cut, h);
  s.lineTo(h, h - cut);
  s.lineTo(h, -h + cut);
  s.lineTo(h - cut, -h);
  s.lineTo(-h + cut, -h);
  s.lineTo(-h, -h + cut);
  s.lineTo(-h, h - cut);
  s.closePath();
  return s;
}

/** Helper: build a silky-smooth counter-clockwise circle THREE.Shape centered at (0,0) */
function createCircleShape(radius: number): THREE.Shape {
  const s = new THREE.Shape();
  s.absarc(0, 0, radius, 0, Math.PI * 2, false);
  return s;
}

/** Helper: build a silky-smooth clockwise circular THREE.Path hole centered at (cx, cy) */
function createCircleHolePath(cx: number, cy: number, radius: number): THREE.Path {
  const p = new THREE.Path();
  p.absarc(cx, cy, radius, 0, Math.PI * 2, true);
  return p;
}

/** Exact Euler rotation so die.glb shows `value` (1..6) on its +Y top face */
function getDieTargetQuaternion(value: number): THREE.Quaternion {
  const e = new THREE.Euler(0, 0, 0, 'XYZ');
  switch (value) {
    case 1:
      e.set(0, 0, 0);
      break;
    case 6:
      e.set(Math.PI, 0, 0);
      break;
    case 2:
      e.set(-Math.PI / 2, 0, 0);
      break;
    case 5:
      e.set(Math.PI / 2, 0, 0);
      break;
    case 3:
      e.set(0, 0, Math.PI / 2);
      break;
    case 4:
      e.set(0, 0, -Math.PI / 2);
      break;
  }
  const faceQ = new THREE.Quaternion().setFromEuler(e);
  // Subtle natural Y-axis yaw so die looks hand-rolled
  const yawQ = new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 1, 0),
    (Math.random() - 0.5) * 0.45
  );
  return yawQ.multiply(faceQ);
}

export class LudoScene3D {
  private container: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private loader = new GLTFLoader();

  private modelTemplates = new Map<string, THREE.Group>();
  private portraitUrls: {
    left: Partial<Record<CharacterId, string>>;
    right: Partial<Record<CharacterId, string>>;
  } = { left: {}, right: {} };
  private boardThumbnails: Partial<Record<BoardType, string>> = {};
  private colorShift = 0;
  private onRollingDiceRimShake: ((tapX: number, tapZ: number) => void) | null = null;
  private tokenVisuals = new Map<string, TokenVisual>();
  private dieObjs: THREE.Object3D[] = [];
  private dieShadowMeshes: THREE.Mesh[] = [];
  private dieTrailGroups: THREE.Object3D[][] = [];
  private dieKickAnimating: boolean[] = Array.from({ length: MAX_DICE }, () => false);
  private particles: Particle[] = [];
  private anims: ActiveAnim[] = [];
  private boardType: BoardType = 'octagon';
  private boardGroup: THREE.Group | null = null;
  private seatHighlightMesh: THREE.Mesh | null = null;
  private groupLinksGroup = new THREE.Group();
  private liveGroupVisuals: {
    tokenIds: string[];
    memberRings: { tokenId: string; halo: THREE.Mesh; torus: THREE.Mesh }[];
    links: {
      fromId: string;
      toId: string;
      backRibbon: THREE.Mesh;
      rod: THREE.Mesh;
      beads: THREE.Mesh[];
    }[];
  }[] = [];
  private knockedBackTokenIds = new Set<string>();
  private groupedTokenIds = new Set<string>();

  // Pre-cached shared geometries/materials so burst, shockwave, and pin effects cause 0ms GC/shader stutter
  private softShadowMat: THREE.MeshBasicMaterial;
  private dieShadowGeo = new THREE.PlaneGeometry(1.38, 1.38);
  private shockwaveGeo = new THREE.RingGeometry(0.18, 0.34, 24);
  private dieGhostGeo = new THREE.BoxGeometry(0.96, 0.96, 0.96);
  private dieGhostMats: THREE.MeshBasicMaterial[] = [
    new THREE.MeshBasicMaterial({ color: '#FFF3D6', transparent: true, opacity: 0.16, depthWrite: false }),
    new THREE.MeshBasicMaterial({ color: '#FFF3D6', transparent: true, opacity: 0.08, depthWrite: false }),
  ];
  private sharedTokenRingGeo = new THREE.RingGeometry(0.36, 0.5, 24);
  private sharedTokenTeamRingGeo = new THREE.TorusGeometry(0.41, 0.024, 6, 24);
  private sharedTokenShadowGeo = new THREE.PlaneGeometry(0.95, 0.95);
  private sharedTokenHitCylGeo = new THREE.CylinderGeometry(0.45, 0.45, 1.35, 10);
  private sharedTokenHitCylMat = new THREE.MeshBasicMaterial({ visible: false });
  private burstGeoOct = new THREE.OctahedronGeometry(0.11, 0);
  private burstGeoSph = new THREE.SphereGeometry(0.085, 8, 8);
  private burstMats: THREE.MeshBasicMaterial[] = [];
  private lambertCache = new WeakMap<THREE.Material, THREE.MeshLambertMaterial>();
  private activeShockwaveCount = 0;

  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private rayPlaneHit = new THREE.Vector3();
  private hoveredTokenId: string | null = null;
  private onTokenClick: ((tokenId: string) => void) | null = null;
  private onDiceClick: ((swipe?: DiceSwipeThrowInput) => void) | null = null;
  private onDieGrab: (() => void) | null = null;
  private onRimTap: ((strength: number) => void) | null = null;
  private onRimDieClack: ((strength: number) => void) | null = null;
  private onRimPinLand: ((impactSpeed: number) => void) | null = null;
  private onBoardEdgeOrOutsideTap: (() => void) | null = null;
  private lastRimPinClackMs = 0;
  private onBoardRotateChange: ((deg: number) => void) | null = null;
  private onCameraTiltChange: ((deg: number, active: boolean, side: 'left' | 'right' | null) => void) | null = null;
  private onBoardPanModeChange: ((active: boolean, edge: 'top' | 'bottom' | null) => void) | null = null;
  private diceClickable = false;
  private isDiceAnimating = false;

  // Playful board-rim tap vibration state (shudders board, ripples pins & hops resting dice without changing face!)
  private pointerDownTimeMs = 0;
  private boardShakeTime = 0;
  private boardShakeDur = 0.30;
  private boardShakeDirX = 0;
  private boardShakeDirZ = 0;
  private pendingRimPinImpulses: {
    tv: TokenVisual;
    delay: number;
    jumpVel: number;
    wobble: number;
    dirX: number;
    dirZ: number;
    jiggleX: number;
    jiggleZ: number;
  }[] = [];
  private dieRimHops: {
    active: boolean;
    delay: number;
    launched: boolean;
    launchVelY: number;
    yOffset: number;
    velY: number;
    posX: number;
    posZ: number;
    endX: number;
    endZ: number;
    velX: number;
    velZ: number;
    baseY: number;
    baseQuat: THREE.Quaternion;
    tiltAxis: THREE.Vector3;
    tiltAngle: number;
    tiltVel: number;
    strength: number;
  }[] = Array.from({ length: MAX_DICE }, () => ({
    active: false,
    delay: 0,
    launched: false,
    launchVelY: 0,
    yOffset: 0,
    velY: 0,
    posX: 0,
    posZ: 0,
    endX: 0,
    endZ: 0,
    velX: 0,
    velZ: 0,
    baseY: BOARD_TOP_Y + 0.58,
    baseQuat: new THREE.Quaternion(),
    tiltAxis: new THREE.Vector3(1, 0, 0),
    tiltAngle: 0,
    tiltVel: 0,
    strength: 0.7,
  }));

  // Tactile human die grab & swipe-velocity throw state
  private isHoldingDie = false;
  private dieDragPointerId: number | null = null;
  private dieDragStartX = 0;
  private dieDragStartY = 0;
  private dieHoldTargetX = 0;
  private dieHoldTargetZ = 0;
  private dieHoldPrevTargetX = 0;
  private dieHoldPrevTargetZ = 0;
  private dieMagnetNeedsSpark: boolean[] = Array.from({ length: MAX_DICE }, () => false);
  private dieDragSamples: { x: number; y: number; wx: number; wz: number; t: number }[] = [];
  private dieReadyRingMeshes: THREE.Group[] = [];
  private dieReadyRingMat: THREE.MeshBasicMaterial;
  private dieReadyWhiteMat: THREE.MeshBasicMaterial;
  private dieReadyColorHex = '#D62828';
  private dieSwipeGuideGroup: THREE.Group;
  private dieSwipeArrowShaft: THREE.Mesh;
  private dieSwipeArrowHead: THREE.Mesh;
  private dieSwipeGuideMat: THREE.MeshBasicMaterial;

  private lastFrameMs = 0;
  private rafId = 0;
  private elapsed = 0;
  private lobbyOrbit = true;
  private disposed = false;
  private contextLost = false;
  private lastThrowStyle = '';
  private powerSaveMode = true;
  private liteMode = false;
  private faceToFaceMode = false;
  private activeMotionUntilMs = 0;
  private shadowDirty = true;
  // Reusable scratch vectors for computeTargetCameraPose (zero per-frame allocations!)
  private _camUp = new THREE.Vector3();
  private _camRight = new THREE.Vector3();
  private _camPos = new THREE.Vector3();

  // Fixed-board tabletop perspective-lean camera state:
  // `boardAzRad` ONLY changes when the user explicitly rotates the board (buttons or turntable drag).
  // `viewLeanFacingDeg` shifts the overhead perspective tilt toward the active player's edge WITHOUT rotating the board!
  private boardAzRad = 0;
  private targetBoardAzRad = 0;
  private viewLeanFacingDeg: SeatOrientation = 0;
  private cameraTiltDeg = 34; // User-adjustable 0° (flat top-down) .. 55° (steep angled)
  private userZoomScale = 1.0;
  private userPanUp = 0; // Manual vertical pan offset (+ = board moves down, - = board moves up)
  private userPanRight = 0; // Manual horizontal pan offset (- = board moves right, + = board moves left)
  private camPosCurr = new THREE.Vector3(0, 15.1, 11.4);
  private camLookTarget = new THREE.Vector3(0, 0.2, 0);
  private camLookCurr = new THREE.Vector3(0, 0.2, 0);

  // Touch & pointer gesture state (Mobile/Tablet: 1-finger = pan board, 2-finger = rotate & pinch zoom)
  private activePointers = new Map<number, { x: number; y: number }>();
  private dragStartX = 0;
  private dragStartY = 0;
  private isDraggingBoard = false;
  private panHoldEdgeCandidate: 'top' | 'bottom' | null = null;
  private panHoldPointerId: number | null = null;
  private panHoldReady = false;
  private panHoldTimer: number | null = null;
  private sideEdgeTiltCandidate: 'left' | 'right' | null = null;
  private isAdjustingTilt = false;
  private tiltDragStartDeg = 34;
  private suppressDragUntilRelease = false;
  private lastPinchDist = 0;
  private lastPinchAngle = 0;
  private lastPinchCenterX = 0;

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#EFE3D0');
    this.scene.fog = new THREE.Fog('#EFE3D0', 34, 64);

    this.softShadowMat = new THREE.MeshBasicMaterial({
      map: createSoftShadowTexture(),
      transparent: true,
      depthWrite: false,
    });
    this.burstMats = ['#FFE066', '#FFFFFF', '#FFA8B8', '#F2C97D', '#64C98B', '#74C0FC'].map(
      (col) => new THREE.MeshBasicMaterial({ color: col })
    );

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    // near = 1.5 (instead of 0.1) boosts depth-buffer precision 15x to eliminate z-fighting flicker on Android mobile GPUs!
    this.camera = new THREE.PerspectiveCamera(44, w / h, 1.5, 95);
    this.camera.position.set(0, 13.4, 12.4);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
    this.renderer.setSize(w, h);
    // Always-ON Power Save Mode DPR cap for cool, battery-friendly smooth 3D playback
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.15));
    // Real-time PCFShadowMap is disabled in favor of ultra-light dynamic contact drop-shadows under pins, dice & board
    // -> eliminates the entire shadow depth pass & PCF shader lookups for silky-smooth FPS even on low-spec GPUs!
    this.renderer.shadowMap.enabled = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    // Start hidden behind the clean wooden lobby menu; becomes visible when entering gameplay!
    this.renderer.domElement.style.visibility = 'hidden';
    container.appendChild(this.renderer.domElement);

    this.setupLights();
    this.buildTabletop();
    this.scene.add(this.groupLinksGroup);

    // Inviting team-colored pulsing ring (with crisp white contrast inner rim) shown directly under EACH visible waiting die
    const dieReadyRingGeo = new THREE.RingGeometry(0.68, 0.98, 36);
    const dieReadyWhiteGeo = new THREE.RingGeometry(0.62, 0.69, 36);
    this.dieReadyRingMat = new THREE.MeshBasicMaterial({
      color: this.dieReadyColorHex,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    this.dieReadyWhiteMat = new THREE.MeshBasicMaterial({
      color: '#FFFDF8',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    for (let i = 0; i < MAX_DICE; i++) {
      const grp = new THREE.Group();
      const outerRing = new THREE.Mesh(dieReadyRingGeo, this.dieReadyRingMat);
      outerRing.rotation.x = -Math.PI / 2;
      outerRing.renderOrder = 4;
      const innerRim = new THREE.Mesh(dieReadyWhiteGeo, this.dieReadyWhiteMat);
      innerRim.rotation.x = -Math.PI / 2;
      innerRim.position.y = 0.002;
      innerRim.renderOrder = 4;
      grp.add(outerRing, innerRim);
      grp.position.set(0, BOARD_TOP_Y + 0.052, 0);
      grp.visible = false;
      this.scene.add(grp);
      this.dieReadyRingMeshes.push(grp);
    }

    // Live 3D swipe-direction & speed indicator shown while the player holds & drags the die
    this.dieSwipeGuideGroup = new THREE.Group();
    this.dieSwipeGuideMat = new THREE.MeshBasicMaterial({
      color: this.dieReadyColorHex,
      transparent: true,
      opacity: 0.88,
      side: THREE.DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
      polygonOffsetUnits: -5,
    });
    const holdRing = new THREE.Mesh(new THREE.RingGeometry(0.68, 0.94, 32), this.dieSwipeGuideMat);
    holdRing.rotation.x = -Math.PI / 2;
    this.dieSwipeGuideGroup.add(holdRing);

    const shaftGeo = new THREE.PlaneGeometry(0.28, 1.0);
    shaftGeo.rotateX(-Math.PI / 2);
    shaftGeo.translate(0, 0, 0.5);
    this.dieSwipeArrowShaft = new THREE.Mesh(shaftGeo, this.dieSwipeGuideMat);
    this.dieSwipeArrowShaft.position.set(0, 0.01, 0.85);
    this.dieSwipeArrowShaft.visible = false;
    this.dieSwipeGuideGroup.add(this.dieSwipeArrowShaft);

    const headShape = new THREE.Shape();
    headShape.moveTo(0, 0.48);
    headShape.lineTo(-0.34, 0);
    headShape.lineTo(0.34, 0);
    headShape.closePath();
    const headGeo = new THREE.ShapeGeometry(headShape);
    headGeo.rotateX(Math.PI / 2);
    this.dieSwipeArrowHead = new THREE.Mesh(headGeo, this.dieSwipeGuideMat);
    this.dieSwipeArrowHead.position.set(0, 0.01, 1.85);
    this.dieSwipeArrowHead.visible = false;
    this.dieSwipeGuideGroup.add(this.dieSwipeArrowHead);

    this.dieSwipeGuideGroup.position.set(0, BOARD_TOP_Y + 0.05, 0);
    this.dieSwipeGuideGroup.visible = false;
    this.scene.add(this.dieSwipeGuideGroup);

    this.rebuildBoard(this.boardType);
    this.bindEvents();
    this.animate();
  }

  private getTeamColors(type: BoardType = this.boardType) {
    return getBoardTeamColors(type, this.colorShift);
  }

  private rcToXZ(r: number, c: number, type: BoardType = this.boardType): [number, number] {
    const spec = getBoardSpec(type);
    return [(c - spec.gridCenter) * spec.cellSize, (r - spec.gridCenter) * spec.cellSize];
  }

  public setBoardType(nextType: BoardType) {
    if (this.boardType === nextType && this.boardGroup) return;
    this.boardType = nextType;
    this.rebuildBoard(nextType);
  }

  public setColorShift(nextShift: number) {
    const norm = ((Math.floor(nextShift) % 4) + 4) % 4;
    if (this.colorShift === norm && this.boardGroup) return;
    this.colorShift = norm;
    this.rebuildBoard(this.boardType);
    // Immediately re-tint every existing 3D pin's PlayerColorRing to match the looped team color!
    const colors = this.getTeamColors();
    for (const tv of this.tokenVisuals.values()) {
      const teamColor = new THREE.Color(colors[tv.seatIndex].hex);
      (tv.teamRingMesh.material as THREE.MeshBasicMaterial).color.copy(teamColor);
      tv.model.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const mesh = obj as THREE.Mesh;
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((mat) => {
              if (mat.name.includes('PlayerColorRing')) {
                (mat as THREE.MeshStandardMaterial).color.copy(teamColor);
              }
            });
          } else if (mesh.material && mesh.material.name.includes('PlayerColorRing')) {
            (mesh.material as THREE.MeshStandardMaterial).color.copy(teamColor);
          }
        }
      });
    }
    this.shadowDirty = true;
    this.markActiveMotion(500);
  }

  public setOnTokenClick(cb: (tokenId: string) => void) {
    this.onTokenClick = cb;
  }

  public setOnDiceClick(cb: (swipe?: DiceSwipeThrowInput) => void) {
    this.onDiceClick = cb;
  }

  public setOnDieGrab(cb: () => void) {
    this.onDieGrab = cb;
  }

  public setOnRimTap(
    cb: (strength: number) => void,
    onDieClack?: (strength: number) => void,
    onPinLand?: (impactSpeed: number) => void
  ) {
    this.onRimTap = cb;
    this.onRimDieClack = onDieClack ?? null;
    this.onRimPinLand = onPinLand ?? null;
  }

  public setOnBoardEdgeOrOutsideTap(cb: () => void) {
    this.onBoardEdgeOrOutsideTap = cb;
  }

  public setOnBoardRotateChange(cb: (deg: number) => void) {
    this.onBoardRotateChange = cb;
  }

  public setOnCameraTiltChange(cb: (deg: number, active: boolean, side: 'left' | 'right' | null) => void) {
    this.onCameraTiltChange = cb;
  }

  public setOnBoardPanModeChange(cb: (active: boolean, edge: 'top' | 'bottom' | null) => void) {
    this.onBoardPanModeChange = cb;
  }

  private clearPanHoldState(notifyEnd = false) {
    if (this.panHoldTimer !== null) {
      window.clearTimeout(this.panHoldTimer);
      this.panHoldTimer = null;
    }
    const wasReady = this.panHoldReady;
    this.panHoldReady = false;
    this.panHoldEdgeCandidate = null;
    this.panHoldPointerId = null;
    if (notifyEnd && wasReady) {
      this.onBoardPanModeChange?.(false, null);
    }
  }

  private hideAllDieReadyRings() {
    for (const ring of this.dieReadyRingMeshes) {
      ring.visible = false;
    }
  }

  private syncDieReadyRingsNow(pulse = 1) {
    const show = !this.lobbyOrbit && this.diceClickable && !this.isHoldingDie && !this.isDiceAnimating;
    if (!show) {
      this.hideAllDieReadyRings();
      return;
    }
    const ringY = this.boardType === 'square_classic' ? BOARD_TOP_Y + 0.072 : BOARD_TOP_Y + 0.052;
    for (let i = 0; i < this.dieReadyRingMeshes.length; i++) {
      const ring = this.dieReadyRingMeshes[i];
      const die = this.dieObjs[i];
      if (die && die.visible) {
        const scaleRatio = Math.max(0.72, die.scale.x / 1.08);
        ring.visible = true;
        ring.position.set(die.position.x, ringY, die.position.z);
        ring.scale.setScalar(scaleRatio * 1.04 * pulse);
      } else {
        ring.visible = false;
      }
    }
  }

  public setDiceClickable(clickable: boolean, teamHex?: string) {
    this.diceClickable = clickable;
    if (teamHex) {
      this.dieReadyColorHex = teamHex;
      this.dieReadyRingMat.color.set(teamHex);
      if (!this.isHoldingDie) {
        this.dieSwipeGuideMat.color.set(teamHex);
      }
    }
    if (!clickable) {
      this.isHoldingDie = false;
      this.dieDragPointerId = null;
      this.dieDragSamples = [];
      this.hideAllDieReadyRings();
      this.dieSwipeGuideGroup.visible = false;
    } else {
      this.markActiveMotion(650);
      this.syncDieReadyRingsNow(1);
    }
  }

  public setPowerSaveMode(enabled: boolean) {
    this.powerSaveMode = enabled;
    const maxDpr = this.liteMode ? 0.85 : enabled ? 1.15 : 1.5;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    this.shadowDirty = true;
    this.markActiveMotion(350);
  }

  /**
   * Low-spec device Lightweight Mode:
   * - Lowers render pixel ratio (DPR <= 0.85) for ~45% lower fillrate cost
   * - Switches 2048px board textures -> crisp 1024px (4x less VRAM/bandwidth)
   * - Uses fast vertex-lit MeshLambertMaterial instead of heavy PBR MeshStandardMaterial
   * - Disables dice ghost trails & trims burst particles for locked smooth motion on entry-level GPUs
   */
  public setLiteMode(enabled: boolean) {
    const changed = this.liteMode !== enabled;
    this.liteMode = enabled;
    const maxDpr = enabled ? 0.85 : this.powerSaveMode ? 1.15 : 1.5;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    if (enabled) {
      for (const trails of this.dieTrailGroups) {
        for (const g of trails) g.visible = false;
      }
    }
    if (changed && this.boardGroup) {
      this.rebuildBoard(this.boardType);
      this.applyLiteShaderToDice();
    }
    this.markActiveMotion(400);
  }

  /** Convert a MeshStandardMaterial to a cached fast MeshLambertMaterial for Lite Mode (preserves exact colors & maps) */
  private getLiteMaterial(mat: THREE.Material): THREE.Material {
    if (!this.liteMode) return mat;
    if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) return mat;
    const cached = this.lambertCache.get(mat);
    if (cached) return cached;
    const std = mat as THREE.MeshStandardMaterial;
    const lamb = new THREE.MeshLambertMaterial({
      name: std.name,
      color: std.color.clone(),
      map: std.map ?? null,
      emissive: std.emissive ? std.emissive.clone() : new THREE.Color(0x000000),
      emissiveIntensity: std.emissiveIntensity ?? 1,
      transparent: std.transparent,
      opacity: std.opacity,
      side: std.side,
      depthWrite: std.depthWrite,
      polygonOffset: std.polygonOffset,
      polygonOffsetFactor: std.polygonOffsetFactor,
      polygonOffsetUnits: std.polygonOffsetUnits,
      vertexColors: std.vertexColors,
    });
    this.lambertCache.set(mat, lamb);
    return lamb;
  }

  private applyLiteShaderToObject(root: THREE.Object3D) {
    if (!this.liteMode) return;
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        if (Array.isArray(m.material)) {
          m.material = m.material.map((mat) => this.getLiteMaterial(mat));
        } else if (m.material) {
          m.material = this.getLiteMaterial(m.material);
        }
      }
    });
  }

  private applyLiteShaderToDice() {
    const dieTemplate = this.modelTemplates.get('die');
    if (!dieTemplate) return;
    // Restore original standard materials from template when exiting liteMode, or swap to cached Lambert in liteMode
    const tmplMats: (THREE.Material | THREE.Material[])[] = [];
    dieTemplate.traverse((c) => {
      if ((c as THREE.Mesh).isMesh) tmplMats.push((c as THREE.Mesh).material);
    });
    for (const die of this.dieObjs) {
      let idx = 0;
      die.traverse((c) => {
        if ((c as THREE.Mesh).isMesh) {
          const orig = tmplMats[idx++];
          if (!orig) return;
          if (Array.isArray(orig)) {
            (c as THREE.Mesh).material = this.liteMode ? orig.map((m) => this.getLiteMaterial(m)) : orig;
          } else {
            (c as THREE.Mesh).material = this.liteMode ? this.getLiteMaterial(orig) : orig;
          }
        }
      });
    }
  }

  private markActiveMotion(durationMs = 700) {
    const until = performance.now() + durationMs;
    if (until > this.activeMotionUntilMs) {
      this.activeMotionUntilMs = until;
    }
  }

  public setDiceCount(rawCount: number, resetPositions = false) {
    if (this.dieObjs.length === 0) return;
    this.shadowDirty = true;
    this.markActiveMotion(500);
    const count = Math.max(1, Math.min(this.dieObjs.length, Math.floor(rawCount)));
    const scale = getDieScaleForCount(count);
    const offsets = getDiceClusterOffsets(count, 0.84);
    const restY = BOARD_TOP_Y + 0.58;

    const reserved: { x: number; z: number; minDist: number }[] = [];
    for (let i = 0; i < this.dieObjs.length; i++) {
      const die = this.dieObjs[i];
      const wasVisible = die.visible;
      const shouldShow = i < count;
      die.visible = shouldShow;
      if (!shouldShow) {
        this.dieTrailGroups[i]?.forEach((g) => (g.visible = false));
        this.dieRimHops[i].active = false;
        continue;
      }
      die.scale.setScalar(scale);
      if (resetPositions || !wasVisible) {
        const [ox, oz] = offsets[i] ?? [0, 0];
        const spot = this.isDieSpotClear(ox, oz, i, reserved)
          ? { x: ox, z: oz }
          : this.findGuaranteedClearSpot(ox, oz, i, reserved);
        die.position.set(spot.x, restY, spot.z);
        reserved.push({ x: spot.x, z: spot.z, minDist: DIE_DIE_MIN_DIST + 0.04 });
      } else {
        reserved.push({ x: die.position.x, z: die.position.z, minDist: DIE_DIE_MIN_DIST + 0.04 });
      }
    }
    this.syncDieReadyRingsNow(1);
  }

  /** Camera distance multiplier so the 3D board fills portrait smartphones & tablets as large as possible without clipping edges! */
  private getAspectDistScale(): number {
    const aspect = this.camera.aspect || 1;
    if (aspect < 1.02) {
      // Exact projective fit (~94% of viewport width) so all 4 outer board edges stay 100% visible
      // while remaining centered cleanly between the top/bottom spotlight cards!
      return Math.min(2.35, Math.max(1.06, 1.03 / Math.max(0.42, aspect)));
    }
    return 0.96;
  }

  /**
   * Compute target camera position & fixed board-aligned `up` vector.
   * Because `up` stays strictly aligned with the manual board rotation `boardAz`,
   * shifting `leanFacingDeg` (0=Bottom, 90=Left, 180=Top, 270=Right) tilts the 3D overhead
   * perspective by `tiltDeg` (0°..55°) toward the active player's physical seat WITHOUT rotating the board!
   */
  private computeTargetCameraPose(
    tiltDeg: number,
    boardAz: number,
    leanFacingDeg: SeatOrientation
  ): { pos: THREE.Vector3; up: THREE.Vector3 } {
    const clampedTilt = THREE.MathUtils.clamp(tiltDeg, 0, 55);
    const tiltRad = THREE.MathUtils.degToRad(clampedTilt);
    const sinT = Math.sin(tiltRad);
    const cosT = Math.cos(tiltRad);

    const isCompact32 = this.boardType === 'octagon' || this.boardType === 'round_wood';
    const boardScale = isCompact32 ? 1 / 1.2 : 1.0;
    const aspectScale = this.getAspectDistScale();
    const isSideSeat = leanFacingDeg === 90 || leanFacingDeg === 270;
    // Smooth breathing scale on left/right seats proportional to tilt so near corners stay unclipped
    const sideBoost = isSideSeat ? 1.0 + 0.14 * sinT : 1.0;
    const s = boardScale * aspectScale * this.userZoomScale * sideBoost;

    this._camUp.set(-Math.sin(boardAz), 0, -Math.cos(boardAz)).normalize();
    this._camRight.set(Math.cos(boardAz), 0, -Math.sin(boardAz)).normalize();
    const up = this._camUp;
    const right = this._camRight;

    const radius = 21.0 * s;
    const leanHoriz = Math.max(0.001, radius * sinT);
    const heightY = radius * cosT;

    const theta = THREE.MathUtils.degToRad(leanFacingDeg);
    const dirAngle = boardAz - theta;
    const dirX = Math.sin(dirAngle);
    const dirZ = Math.cos(dirAngle);
    // Exact geometric perspective-centering shift so near & far board edges stay identically centered
    // at EVERY aspect ratio (desktop, tablet, portrait phone) and 0° vs 180° face-to-face views match 1:1!
    const boardHalfSpan = isCompact32 ? 5.8 : 6.0;
    const centerShift =
      sinT > 0.001
        ? (-radius + Math.sqrt(radius * radius + 4 * boardHalfSpan * boardHalfSpan * sinT * sinT)) / (2 * sinT)
        : 0;

    // Keep the 3D board stably centered on screen (never shift automatically on turn switches or expanded rolling character);
    // only apply explicit manual pan offsets from the user's 1-finger swipe!
    const totalUp = THREE.MathUtils.clamp(this.userPanUp, -6.8, 6.8);
    const totalRight = THREE.MathUtils.clamp(this.userPanRight, -5.2, 5.2);
    this.camLookTarget.set(
      dirX * centerShift + up.x * totalUp + right.x * totalRight,
      BOARD_TOP_Y,
      dirZ * centerShift + up.z * totalUp + right.z * totalRight
    );
    this._camPos.set(
      this.camLookTarget.x + dirX * leanHoriz,
      this.camLookTarget.y + heightY,
      this.camLookTarget.z + dirZ * leanHoriz
    );
    return { pos: this._camPos, up };
  }

  /** Kept for API compatibility; board stays stably centered instead of auto-shifting away from spotlight cards */
  public setSpotlightAvoidance(_visualSeatSlot: number | null, _isRolling = false) {
    // Intentionally a no-op so the 3D board never shifts away from center when spotlight cards appear or expand
  }

  public setLobbyMode(enabled: boolean) {
    const wasLobby = this.lobbyOrbit;
    const wasHidden = this.renderer.domElement.style.visibility !== 'visible';
    this.lobbyOrbit = enabled;
    // Hide the main background 3D board during Lobby (selected board spins inside its own mini 3D preview card!)
    this.renderer.domElement.style.visibility = enabled ? 'hidden' : 'visible';
    if (!enabled && !wasLobby && !wasHidden && this.rafId !== 0) {
      return;
    }
    this.shadowDirty = true;
    this.markActiveMotion(900);
    if (!enabled) {
      // Clear any stale interactive/animation flags left behind if Settings was opened mid-turn
      this.isHoldingDie = false;
      this.dieDragPointerId = null;
      this.dieDragSamples = [];
      this.dieSwipeGuideGroup.visible = false;
      this.isAdjustingTilt = false;
      this.sideEdgeTiltCandidate = null;
      this.clearPanHoldState(true);
      this.isDiceAnimating = false;
      this.dieKickAnimating.fill(false);
      this.boardShakeTime = 0;
      this.pendingRimPinImpulses = [];
      if (this.boardGroup) {
        this.boardGroup.position.set(0, 0, 0);
        this.boardGroup.rotation.set(0, 0, 0);
      }

      if (wasLobby) {
        // Start cleanly from directly above the board with board-locked `up`, then glide smoothly into active player's perspective!
        const { pos, up } = this.computeTargetCameraPose(
          this.cameraTiltDeg,
          this.boardAzRad,
          this.viewLeanFacingDeg
        );
        this.camLookCurr.copy(this.camLookTarget);
        this.camPosCurr.set(this.camLookTarget.x, pos.y + 1.8, this.camLookTarget.z);
        this.camera.up.copy(up);
        this.camera.position.copy(this.camPosCurr);
        this.camera.lookAt(this.camLookCurr);
      }

      if (!this.disposed && !this.contextLost) {
        this.handleResize();
        this.renderer.shadowMap.needsUpdate = true;
        this.shadowDirty = false;
        this.renderer.render(this.scene, this.camera);
        if (!document.hidden && this.rafId === 0) {
          this.lastFrameMs = 0;
          this.rafId = requestAnimationFrame(this.animate);
        }
      }
    }
  }

  /** Build a standalone 3D board Group for live rotating miniature board previews in the Lobby menu */
  public createBoardPreviewGroup(type: BoardType, colorShift = this.colorShift): THREE.Group {
    const prevShift = this.colorShift;
    this.colorShift = ((colorShift % 4) + 4) % 4;
    let grp: THREE.Group;
    try {
      if (type === 'octagon') grp = this.buildOctagonBoard(true);
      else if (type === 'round_wood') grp = this.buildRoundWoodBoard(true);
      else if (type === 'classic_box') grp = this.buildClassicBoxBoard(true);
      else grp = this.buildSquareClassicBoard(true);
    } finally {
      this.colorShift = prevShift;
    }
    return grp;
  }

  /** Clone a preloaded 3D character GLB model (optionally tinted to a team color) for live 3D previews & podium! */
  public cloneCharacterModel(charId: CharacterId, teamHex?: string): THREE.Object3D | null {
    const tmpl = this.modelTemplates.get(charId);
    if (!tmpl) return null;
    const clone = tmpl.clone(true);
    if (teamHex) {
      const teamColor = new THREE.Color(teamHex);
      clone.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map((mat) => {
              if (mat.name.includes('PlayerColorRing')) {
                const c = mat.clone() as THREE.MeshStandardMaterial;
                c.color.copy(teamColor);
                return c;
              }
              return mat;
            });
          } else if (mesh.material && mesh.material.name.includes('PlayerColorRing')) {
            const c = mesh.material.clone() as THREE.MeshStandardMaterial;
            c.color.copy(teamColor);
            mesh.material = c;
          }
        }
      });
    }
    return clone;
  }

  public setFaceToFaceMode(enabled: boolean) {
    if (this.faceToFaceMode === enabled) return;
    this.faceToFaceMode = enabled;
    this.markActiveMotion(700);
  }

  /**
   * Compute a seat's effective facing orientation.
   * When `faceToFaceMode` (対面上下) is active, whichever players are currently in the UPPER half
   * of the screen (after manual/pinch board rotation) always face 180° (upside-down), while players
   * in the LOWER half always face 0° (right-side-up).
   */
  private getEffectiveSeatFacingDeg(
    seatIndex: number,
    fallbackDeg: SeatOrientation,
    azRad = this.boardAzRad
  ): SeatOrientation {
    if (!this.faceToFaceMode) return fallbackDeg;
    const localDirs: readonly [number, number][] = [
      [-1, -1], // seat 0: top-left at 0°
      [1, -1],  // seat 1: top-right at 0°
      [1, 1],   // seat 2: bottom-right at 0°
      [-1, 1],  // seat 3: bottom-left at 0°
    ];
    const [lx, lz] = localDirs[seatIndex] ?? [0, 1];
    const dotUp = lx * -Math.sin(azRad) + lz * -Math.cos(azRad);
    return dotUp > 0.001 ? 180 : 0;
  }

  /** Manually rotate the wooden board by `deltaDeg` (e.g. +90 or -90 degrees) */
  public rotateBoardBy(deltaDeg: number) {
    this.targetBoardAzRad += THREE.MathUtils.degToRad(deltaDeg);
    if (this.onBoardRotateChange) {
      const deg = ((Math.round(THREE.MathUtils.radToDeg(this.targetBoardAzRad)) % 360) + 360) % 360;
      this.onBoardRotateChange(deg);
    }
    this.markActiveMotion(900);
  }

  /**
   * Update continuous overhead tilt angle (0°=flat top-down .. 55°=steep angled)
   * and which side (`leanFacingDeg`) to view from — WITHOUT rotating the board itself!
   */
  public setCameraTilt(tiltDeg: number, leanFacingDeg?: SeatOrientation) {
    this.cameraTiltDeg = THREE.MathUtils.clamp(tiltDeg, 0, 55);
    if (leanFacingDeg !== undefined) {
      this.viewLeanFacingDeg = leanFacingDeg;
    }
    this.markActiveMotion(1200);
  }

  public resetCamera(tiltDeg = 34) {
    this.userZoomScale = 1.0;
    this.userPanUp = 0;
    this.userPanRight = 0;
    this.setCameraTilt(tiltDeg);
  }

  /** Reset manual pan & pinch zoom back to automatic framing */
  public resetBoardPosition() {
    this.userZoomScale = 1.0;
    this.userPanUp = 0;
    this.userPanRight = 0;
    this.markActiveMotion(750);
  }

  private setupLights() {
    const hemi = new THREE.HemisphereLight('#FFF8EC', '#C8A882', 0.95);
    this.scene.add(hemi);

    // Symmetrical North/South lighting (centered on Z≈0) so Top (180°) and Bottom (0°) face-to-face views
    // have identical bevel shading, shadow cues, and perceived tilt angle!
    const sun = new THREE.DirectionalLight('#FFF5E0', 1.18);
    sun.position.set(11, 26, 1.5);
    sun.castShadow = false;
    this.scene.add(sun);

    const fill = new THREE.DirectionalLight('#FFF3E0', 0.82);
    fill.position.set(-11, 24, -1.5);
    this.scene.add(fill);
  }

  private buildTabletop() {
    const tableTex = createWoodTexture('#DFC5A2', '#C5A276', { repeatX: 5, repeatY: 5, stainStrength: 0.18 });
    const tableMat = new THREE.MeshLambertMaterial({
      map: tableTex,
    });
    const table = new THREE.Mesh(new THREE.CylinderGeometry(28, 28, 0.6, 48), tableMat);
    table.position.y = -0.62;
    this.scene.add(table);

    // Subtle soft ambient drop-shadow grounding the wooden board on the tabletop (zero shadow-map cost!)
    const boardShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(16.8, 16.8),
      new THREE.MeshBasicMaterial({
        map: this.softShadowMat.map,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      })
    );
    boardShadow.rotation.x = -Math.PI / 2;
    boardShadow.position.set(0.35, -0.305, -0.1);
    this.scene.add(boardShadow);
  }

  private rebuildBoard(type: BoardType) {
    this.shadowDirty = true;
    this.markActiveMotion(500);
    if (this.boardGroup) {
      this.scene.remove(this.boardGroup);
      this.boardGroup.traverse((obj) => {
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
      this.boardGroup = null;
      this.seatHighlightMesh = null;
    }

    if (type === 'octagon') {
      this.boardGroup = this.buildOctagonBoard();
    } else if (type === 'round_wood') {
      this.boardGroup = this.buildRoundWoodBoard();
    } else if (type === 'classic_box') {
      this.boardGroup = this.buildClassicBoxBoard();
    } else {
      this.boardGroup = this.buildSquareClassicBoard();
    }
    this.applyLiteShaderToObject(this.boardGroup);
    this.scene.add(this.boardGroup);
  }

  /** 1. DEFAULT BOARD: Octagonal Natural Rubberwood Ludo Board (32 outer cells, center-shifted colored goal dots, 4 slim-rim triangular trays!) */
  private buildOctagonBoard(isThumbnail = false): THREE.Group {
    const spec = getBoardSpec('octagon');
    const colors = this.getTeamColors('octagon');
    const boardGroup = new THREE.Group();
    const h = OCTAGON_BOARD_SIZE / 2; // 6.45 (tight photo-exact outer rim around the 0.50..9.50 tip cells!)
    const cut = 3.74;

    // Beveled natural blonde wooden octagon slab
    const octShape = createOctagonShape(h - 0.08, cut);
    const slabGeo = new THREE.ExtrudeGeometry(octShape, {
      depth: 0.50,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.08,
      bevelSegments: 3,
    });
    const sideWoodTex = createWoodTexture('#DFC197', '#BE9764', { repeatX: 2, repeatY: 2, stainStrength: 0.20 });
    const sideWoodMat = new THREE.MeshStandardMaterial({
      map: sideWoodTex,
      roughness: 0.48,
      metalness: 0.02,
    });
    const slab = new THREE.Mesh(slabGeo, sideWoodMat);
    slab.rotation.x = Math.PI / 2;
    // Drop slab slightly below topMesh and disable slab shadow-receive so Android GPUs have zero z-fighting flicker!
    slab.position.y = BOARD_TOP_Y - 0.10;
    slab.castShadow = true;
    slab.receiveShadow = false;
    boardGroup.add(slab);

    // Top printed natural wood octagon face with exact normalized UV mapping [0..1]
    const topShape = createOctagonShape(h - 0.04, cut);
    const topGeo = new THREE.ShapeGeometry(topShape);
    const pos = topGeo.attributes.position;
    const uv = topGeo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      uv.setXY(i, x / OCTAGON_BOARD_SIZE + 0.5, y / OCTAGON_BOARD_SIZE + 0.5);
    }
    uv.needsUpdate = true;

    const topTex = createOctagonLudoBoardTexture(colors, isThumbnail || this.liteMode);
    const topMat = new THREE.MeshStandardMaterial({
      map: topTex,
      roughness: 0.46,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.rotation.x = -Math.PI / 2;
    topMesh.position.y = BOARD_TOP_Y + 0.008;
    topMesh.receiveShadow = true;
    boardGroup.add(topMesh);

    if (!isThumbnail) {
      // Active turn glow ring around the active player's triangular corner pocket!
      const seatRingGeo = new THREE.RingGeometry(1.55, 1.75, 36);
      const seatRingMat = new THREE.MeshBasicMaterial({
        color: '#FFF4B8',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      this.seatHighlightMesh = new THREE.Mesh(seatRingGeo, seatRingMat);
      this.seatHighlightMesh.rotation.x = -Math.PI / 2;
      const [initHx, initHz] = this.rcToXZ(spec.homeFocusRC[0][0], spec.homeFocusRC[0][1], 'octagon');
      this.seatHighlightMesh.position.set(initHx, BOARD_TOP_Y + 0.028, initHz);
      this.seatHighlightMesh.visible = false;
      boardGroup.add(this.seatHighlightMesh);
    }

    return boardGroup;
  }

  /**
   * 1B. ROUND WARM-OAK WOOD BOARD: Octagon-based 32-cell Ludo board with:
   * - True smooth circular beveled outer wood perimeter
   * - Slightly darker warm honey-oak wood grain than the original octagon board
   * - 4 genuinely carved 3D recessed circular waiting areas!
   */
  private buildRoundWoodBoard(isThumbnail = false): THREE.Group {
    const spec = getBoardSpec('round_wood');
    const colors = this.getTeamColors('round_wood');
    const boardGroup = new THREE.Group();
    const outerR = 6.66;
    const pocketR = 1.44;
    const recessDepth = 0.145;

    // 1. Lower solid warm-oak wood base supporting the recessed circular pocket floors
    const lowerShape = createCircleShape(outerR - 0.08);
    const lowerGeo = new THREE.ExtrudeGeometry(lowerShape, {
      depth: 0.42,
      curveSegments: 96,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.08,
      bevelSegments: 4,
    });
    const sideWoodTex = createWoodTexture('#B98B59', '#8E6234', { repeatX: 2, repeatY: 2, stainStrength: 0.24 });
    const sideWoodMat = new THREE.MeshStandardMaterial({
      map: sideWoodTex,
      roughness: 0.48,
      metalness: 0.02,
    });
    const lowerSlab = new THREE.Mesh(lowerGeo, sideWoodMat);
    lowerSlab.rotation.x = -Math.PI / 2;
    lowerSlab.position.y = BOARD_TOP_Y - recessDepth - 0.42 - 0.08;
    lowerSlab.castShadow = true;
    lowerSlab.receiveShadow = false;
    boardGroup.add(lowerSlab);

    // 2. Upper carved warm-oak deck with 4 circular holes punched through to form genuine 3D recessed walls!
    const upperShape = createCircleShape(outerR - 0.05);
    const pocketCentersXZ: [number, number][] = spec.homeFocusRC.map(([r, c]) =>
      this.rcToXZ(r, c, 'round_wood')
    );
    for (const [wx, wz] of pocketCentersXZ) {
      // ShapeGeometry/ExtrudeGeometry with rotation.x = -PI/2 maps (sx, sy) -> (wx, -wz)
      upperShape.holes.push(createCircleHolePath(wx, -wz, pocketR));
    }
    const upperGeo = new THREE.ExtrudeGeometry(upperShape, {
      depth: recessDepth,
      curveSegments: 64,
      bevelEnabled: true,
      bevelThickness: 0.016,
      bevelSize: 0.020,
      bevelSegments: 2,
    });
    const carvedWallTex = createWoodTexture('#9C6E3F', '#754D26', { repeatX: 2, repeatY: 2, stainStrength: 0.26 });
    const carvedWallMat = new THREE.MeshStandardMaterial({
      map: carvedWallTex,
      roughness: 0.52,
      metalness: 0.02,
    });
    const upperDeck = new THREE.Mesh(upperGeo, carvedWallMat);
    upperDeck.rotation.x = -Math.PI / 2;
    upperDeck.position.y = BOARD_TOP_Y - recessDepth - 0.016;
    upperDeck.castShadow = true;
    upperDeck.receiveShadow = false;
    boardGroup.add(upperDeck);

    // 3. Printed slightly-darker honey-oak top wood face (with matching 4 circular cut-outs!)
    const topShape = createCircleShape(outerR - 0.03);
    for (const [wx, wz] of pocketCentersXZ) {
      topShape.holes.push(createCircleHolePath(wx, -wz, pocketR));
    }
    const topGeo = new THREE.ShapeGeometry(topShape, 64);
    const pos = topGeo.attributes.position;
    const uv = topGeo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      uv.setXY(i, x / ROUND_WOOD_BOARD_SIZE + 0.5, y / ROUND_WOOD_BOARD_SIZE + 0.5);
    }
    uv.needsUpdate = true;

    const topTex = createRoundWoodBoardTexture(colors, isThumbnail || this.liteMode);
    const topMat = new THREE.MeshStandardMaterial({
      map: topTex,
      roughness: 0.46,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.rotation.x = -Math.PI / 2;
    topMesh.position.y = BOARD_TOP_Y + 0.008;
    topMesh.receiveShadow = true;
    boardGroup.add(topMesh);

    // 4. 4 Recessed Painted Circular Pocket Floors nestled down at y = BOARD_TOP_Y - recessDepth + 0.014!
    pocketCentersXZ.forEach(([wx, wz], seat) => {
      const fGeo = new THREE.CircleGeometry(pocketR + 0.04, 64);
      const floorMat = new THREE.MeshStandardMaterial({
        map: createRecessedOctagonFloorTexture(colors[seat]),
        roughness: 0.52,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
      const floorMesh = new THREE.Mesh(fGeo, floorMat);
      floorMesh.rotation.x = -Math.PI / 2;
      floorMesh.position.set(wx, BOARD_TOP_Y - recessDepth + 0.014, wz);
      floorMesh.receiveShadow = true;
      boardGroup.add(floorMesh);
    });

    if (!isThumbnail) {
      // Active turn smooth circular glow ring hugging the carved circular waiting pocket!
      const seatRingGeo = new THREE.RingGeometry(pocketR + 0.02, pocketR + 0.21, 64);
      const seatRingMat = new THREE.MeshBasicMaterial({
        color: '#FFF4B8',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      this.seatHighlightMesh = new THREE.Mesh(seatRingGeo, seatRingMat);
      this.seatHighlightMesh.rotation.x = -Math.PI / 2;
      const [initHx, initHz] = pocketCentersXZ[0];
      this.seatHighlightMesh.position.set(initHx, BOARD_TOP_Y + 0.028, initHz);
      this.seatHighlightMesh.visible = false;
      boardGroup.add(this.seatHighlightMesh);
    }

    return boardGroup;
  }

  /** 2. CLASSIC WOODEN BOX BOARD: 11x11 cross (40 outer holes + 16 goal holes + 4 circular corner homes) */
  private buildClassicBoxBoard(isThumbnail = false): THREE.Group {
    const spec = getBoardSpec('classic_box');
    const colors = this.getTeamColors('classic_box');
    const frameTex = createWoodTexture('#8E5B32', '#643C1D', { repeatX: 2, repeatY: 2, stainStrength: 0.26 });
    const frameMat = new THREE.MeshStandardMaterial({
      map: frameTex,
      roughness: 0.50,
      metalness: 0.04,
    });

    const boardGroup = new THREE.Group();
    const innerSize = CLASSIC_BOARD_INNER_SIZE;
    const wallT = 0.52;
    const outerSize = innerSize + wallT * 2;

    const boxBase = new THREE.Mesh(new THREE.BoxGeometry(outerSize, 0.62, outerSize), frameMat);
    boxBase.position.y = -0.04;
    boxBase.castShadow = false;
    boxBase.receiveShadow = false;
    boardGroup.add(boxBase);

    const railH = 0.44;
    const railY = 0.42;
    const halfSpan = innerSize / 2 + wallT / 2;
    for (const rz of [-halfSpan, halfSpan]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(outerSize, railH, wallT), frameMat);
      rail.position.set(0, railY, rz);
      rail.castShadow = true;
      rail.receiveShadow = true;
      boardGroup.add(rail);
    }

    const segLen = 5.05;
    const notchLen = innerSize - segLen * 2;
    for (const rx of [-halfSpan, halfSpan]) {
      for (const sgn of [-1, 1]) {
        const seg = new THREE.Mesh(new THREE.BoxGeometry(wallT, railH, segLen), frameMat);
        seg.position.set(rx, railY, sgn * (innerSize / 2 - segLen / 2));
        seg.castShadow = true;
        seg.receiveShadow = true;
        boardGroup.add(seg);
      }
      const notchLip = new THREE.Mesh(new THREE.BoxGeometry(wallT, railH * 0.46, notchLen), frameMat);
      notchLip.position.set(rx, railY - railH * 0.27, 0);
      notchLip.castShadow = true;
      notchLip.receiveShadow = true;
      boardGroup.add(notchLip);
    }

    const boardTopTex = createClassicLudoBoardTexture(colors, isThumbnail || this.liteMode);
    const boardTopMat = new THREE.MeshStandardMaterial({
      map: boardTopTex,
      roughness: 0.54,
      metalness: 0.02,
    });
    const slabMats = [frameMat, frameMat, boardTopMat, frameMat, frameMat, frameMat];
    const playSlab = new THREE.Mesh(new THREE.BoxGeometry(innerSize, 0.14, innerSize), slabMats);
    playSlab.position.y = BOARD_TOP_Y - 0.07;
    playSlab.receiveShadow = true;
    boardGroup.add(playSlab);

    const holeFloorMat = new THREE.MeshStandardMaterial({ color: '#462611', roughness: 0.88 });
    const holeWallMat = new THREE.MeshStandardMaterial({ color: '#633819', roughness: 0.78 });
    const goldRimMat = new THREE.MeshStandardMaterial({ color: '#E2BA64', roughness: 0.35, metalness: 0.55 });
    const holeDiscGeo = new THREE.CylinderGeometry(0.39, 0.37, 0.012, 24);
    const holeRimGeo = new THREE.TorusGeometry(0.395, 0.032, 8, 24);

    const addRecessedHole = (r: number, c: number, isGoalDeepest = false) => {
      const [x, z] = this.rcToXZ(r, c, 'classic_box');
      const disc = new THREE.Mesh(holeDiscGeo, holeFloorMat);
      disc.position.set(x, BOARD_TOP_Y + 0.005, z);
      disc.receiveShadow = true;
      boardGroup.add(disc);

      const rim = new THREE.Mesh(holeRimGeo, isGoalDeepest ? goldRimMat : holeWallMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(x, BOARD_TOP_Y + 0.01, z);
      boardGroup.add(rim);
    };

    for (const [r, c] of spec.outerTrackRC) addRecessedHole(r, c);
    for (let seat = 0; seat < 4; seat++) {
      spec.homeStretchRC[seat].forEach(([r, c], idx) => addRecessedHole(r, c, idx === 3));
      for (const [r, c] of spec.homeBaseSpotsRC[seat]) addRecessedHole(r, c);
    }

    if (!isThumbnail) {
      const seatRingGeo = new THREE.RingGeometry(1.39, 1.57, 48);
      const seatRingMat = new THREE.MeshBasicMaterial({
        color: '#FFF4B8',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.88,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      this.seatHighlightMesh = new THREE.Mesh(seatRingGeo, seatRingMat);
      this.seatHighlightMesh.rotation.x = -Math.PI / 2;
      const [initHx, initHz] = this.rcToXZ(spec.homeFocusRC[0][0], spec.homeFocusRC[0][1], 'classic_box');
      this.seatHighlightMesh.position.set(initHx, BOARD_TOP_Y + 0.025, initHz);
      this.seatHighlightMesh.visible = false;
      boardGroup.add(this.seatHighlightMesh);
    }

    return boardGroup;
  }

  /** 3. STANDARD 15x15 SQUARE WOODEN BOARD: The original walnut-framed 52-cell board we built first! */
  private buildSquareClassicBoard(isThumbnail = false): THREE.Group {
    const spec = getBoardSpec('square_classic');
    const colors = this.getTeamColors('square_classic');
    const walnutTex = createWoodTexture('#7A4F2B', '#543218', { repeatX: 2, repeatY: 2, stainStrength: 0.28 });
    const walnutMat = new THREE.MeshStandardMaterial({ map: walnutTex, roughness: 0.48, metalness: 0.05 });

    const boardGroup = new THREE.Group();
    // Drop frameBase well below innerSlab & disable shadow casting/receiving so Android 16-bit depth/shadow buffers NEVER flicker!
    const frameBase = new THREE.Mesh(new THREE.BoxGeometry(16.5, 0.50, 16.5), walnutMat);
    frameBase.position.y = -0.06;
    frameBase.castShadow = false;
    frameBase.receiveShadow = false;
    boardGroup.add(frameBase);

    const railH = 0.24;
    const railThick = 0.62;
    const railPositions: [number, number, number, number][] = [
      [0, -7.94, 16.5, railThick],
      [0, 7.94, 16.5, railThick],
      [-7.94, 0, railThick, 15.26],
      [7.94, 0, railThick, 15.26],
    ];
    for (const [rx, rz, rw, rd] of railPositions) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(rw, railH, rd), walnutMat);
      rail.position.set(rx, 0.30, rz);
      rail.castShadow = false;
      rail.receiveShadow = false;
      boardGroup.add(rail);
    }

    const brassMat = new THREE.MeshStandardMaterial({ color: '#E2BA64', roughness: 0.28, metalness: 0.78 });
    for (const sx of [-7.94, 7.94]) {
      for (const sz of [-7.94, 7.94]) {
        const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.21, 0.08, 20), brassMat);
        stud.position.set(sx, 0.43, sz);
        boardGroup.add(stud);
      }
    }

    const mapleTex = createWoodTexture('#F0DBB8', '#D8BC8F', { repeatX: 2, repeatY: 2, stainStrength: 0.18 });
    const mapleMat = new THREE.MeshStandardMaterial({
      map: mapleTex,
      roughness: 0.52,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    });
    const innerSlab = new THREE.Mesh(new THREE.BoxGeometry(15.24, 0.08, 15.24), mapleMat);
    innerSlab.position.y = 0.21;
    innerSlab.castShadow = false;
    innerSlab.receiveShadow = false;
    boardGroup.add(innerSlab);

    const teamWoodMats = colors.map((tc) => {
      const tex = createWoodTexture(tc.woodStainHex, tc.deepHex, { stainStrength: 0.22 });
      return new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.42,
        metalness: 0.03,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      });
    });
    const teamSoftWoodMats = colors.map((tc) => {
      const tex = createWoodTexture(tc.softHex, tc.woodStainHex, { stainStrength: 0.16 });
      return new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.46,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
    });

    const tileLightMat = new THREE.MeshStandardMaterial({
      map: createWoodTexture('#FAF0DC', '#DFC7A0', { stainStrength: 0.14 }),
      roughness: 0.48,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const tileAltMat = new THREE.MeshStandardMaterial({
      map: createWoodTexture('#F3E3C4', '#D7BA8F', { stainStrength: 0.16 }),
      roughness: 0.48,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const startArrows: Record<number, number> = { 0: 0, 13: Math.PI / 2, 26: Math.PI, 39: -Math.PI / 2 };

    const tileGeo = new THREE.BoxGeometry(0.92, 0.05, 0.92);
    spec.outerTrackRC.forEach(([r, c], idx) => {
      const [x, z] = this.rcToXZ(r, c, 'square_classic');
      let mat: THREE.Material = idx % 2 === 0 ? tileLightMat : tileAltMat;
      if (idx in startArrows) {
        const seat = spec.seatStartOffset.indexOf(idx as 0 | 13 | 26 | 39);
        mat = new THREE.MeshStandardMaterial({
          map: createArrowWoodTexture(colors[seat].woodStainHex, startArrows[idx]),
          roughness: 0.42,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        });
      }
      const tile = new THREE.Mesh(tileGeo, mat);
      tile.position.set(x, BOARD_TOP_Y - 0.015, z);
      tile.castShadow = false;
      tile.receiveShadow = true;
      boardGroup.add(tile);
    });

    const goalRingGeo = new THREE.TorusGeometry(0.36, 0.036, 10, 28);
    const goalWellGeo = new THREE.CylinderGeometry(0.35, 0.37, 0.02, 24);
    for (let seat = 0; seat < 4; seat++) {
      spec.homeStretchRC[seat].forEach(([r, c], idx) => {
        const [x, z] = this.rcToXZ(r, c, 'square_classic');
        const tile = new THREE.Mesh(tileGeo, teamWoodMats[seat]);
        tile.position.set(x, BOARD_TOP_Y - 0.015, z);
        tile.castShadow = false;
        tile.receiveShadow = true;
        boardGroup.add(tile);
        if (idx >= 1) {
          const well = new THREE.Mesh(goalWellGeo, teamSoftWoodMats[seat]);
          well.position.set(x, BOARD_TOP_Y + 0.026, z);
          boardGroup.add(well);
          const rim = new THREE.Mesh(goalRingGeo, idx === 4 ? brassMat : teamSoftWoodMats[seat]);
          rim.rotation.x = Math.PI / 2;
          rim.position.set(x, BOARD_TOP_Y + 0.036, z);
          boardGroup.add(rim);
        }
      });
    }

    const creamWoodMat = new THREE.MeshStandardMaterial({
      map: createWoodTexture('#FDF6E7', '#E6D4B5', { stainStrength: 0.14 }),
      roughness: 0.48,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    spec.homeFocusRC.forEach(([hr, hc], seat) => {
      const [hx, hz] = this.rcToXZ(hr, hc, 'square_classic');
      // Generous 0.040 vertical separation between colored outer plate (top 0.295) and white innerYard (top 0.335)!
      const basePlate = new THREE.Mesh(new THREE.BoxGeometry(5.84, 0.04, 5.84), teamWoodMats[seat]);
      basePlate.position.set(hx, BOARD_TOP_Y - 0.025, hz);
      basePlate.castShadow = false;
      basePlate.receiveShadow = false;
      boardGroup.add(basePlate);

      const innerYard = new THREE.Mesh(new THREE.BoxGeometry(4.3, 0.06, 4.3), creamWoodMat);
      innerYard.position.set(hx, BOARD_TOP_Y + 0.005, hz);
      innerYard.castShadow = false;
      innerYard.receiveShadow = true;
      boardGroup.add(innerYard);

      for (const [sr, sc] of spec.homeBaseSpotsRC[seat]) {
        const [sx, sz] = this.rcToXZ(sr, sc, 'square_classic');
        const well = new THREE.Mesh(new THREE.CylinderGeometry(0.54, 0.56, 0.03, 28), teamSoftWoodMats[seat]);
        well.position.set(sx, BOARD_TOP_Y + 0.048, sz);
        boardGroup.add(well);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.54, 0.045, 10, 28), teamWoodMats[seat]);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(sx, BOARD_TOP_Y + 0.058, sz);
        boardGroup.add(rim);
      }
    });

    if (!isThumbnail) {
      const seatRingGeo = new THREE.RingGeometry(2.92, 3.12, 4);
      const seatRingMat = new THREE.MeshBasicMaterial({
        color: '#FFF4B8',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      this.seatHighlightMesh = new THREE.Mesh(seatRingGeo, seatRingMat);
      this.seatHighlightMesh.rotation.x = -Math.PI / 2;
      this.seatHighlightMesh.rotation.z = Math.PI / 4;
      const [initHx, initHz] = this.rcToXZ(spec.homeFocusRC[0][0], spec.homeFocusRC[0][1], 'square_classic');
      this.seatHighlightMesh.position.set(initHx, BOARD_TOP_Y + 0.055, initHz);
      this.seatHighlightMesh.visible = false;
      boardGroup.add(this.seatHighlightMesh);
    }

    const triCoords: [number, [number, number], [number, number]][] = [
      [0, [-1.46, -1.46], [-1.46, 1.46]],
      [1, [-1.46, -1.46], [1.46, -1.46]],
      [2, [1.46, -1.46], [1.46, 1.46]],
      [3, [-1.46, 1.46], [1.46, 1.46]],
    ];
    for (const [seat, p1, p2] of triCoords) {
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.lineTo(p1[0], -p1[1]);
      shape.lineTo(p2[0], -p2[1]);
      shape.closePath();
      const triMesh = new THREE.Mesh(
        new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: false }),
        teamWoodMats[seat]
      );
      triMesh.rotation.x = -Math.PI / 2;
      triMesh.position.y = BOARD_TOP_Y - 0.02;
      triMesh.receiveShadow = true;
      boardGroup.add(triMesh);
    }

    const emblem = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.52, 0.08, 32), brassMat);
    emblem.position.set(0, BOARD_TOP_Y + 0.04, 0);
    boardGroup.add(emblem);
    const starPlate = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.06, 6),
      new THREE.MeshStandardMaterial({
        color: '#FFF7D6',
        roughness: 0.32,
        metalness: 0.25,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      })
    );
    starPlate.position.set(0, BOARD_TOP_Y + 0.062, 0);
    boardGroup.add(starPlate);

    return boardGroup;
  }

  public async preloadAssets(): Promise<void> {
    const urls: [string, string][] = [
      ...CHARACTERS.map((c) => [c.id, c.modelUrl] as [string, string]),
      ['die', './models/die.glb'],
    ];

    await Promise.all(
      urls.map(
        ([key, url]) =>
          new Promise<void>((resolve, reject) => {
            this.loader.load(
              url,
              (gltf) => {
                gltf.scene.traverse((child) => {
                  if ((child as THREE.Mesh).isMesh) {
                    const m = child as THREE.Mesh;
                    m.castShadow = false;
                    m.receiveShadow = false;
                  }
                });
                this.modelTemplates.set(key, gltf.scene);
                resolve();
              },
              undefined,
              (err) => reject(err)
            );
          })
      )
    );

    // Add up to MAX_DICE 3D wooden dice + ultra-light dynamic contact shadows + 12-tri motion-blur ghost trails!
    const dieTemplate = this.modelTemplates.get('die');
    if (dieTemplate) {
      this.dieObjs = [];
      this.dieShadowMeshes = [];
      this.dieTrailGroups = [];
      const initOffsets = getDiceClusterOffsets(MAX_DICE, 0.78);

      for (let dIdx = 0; dIdx < MAX_DICE; dIdx++) {
        const die = dieTemplate.clone(true);
        die.scale.setScalar(1.08);
        const [ox, oz] = dIdx === 0 ? [0, 0] : initOffsets[dIdx];
        die.position.set(ox, BOARD_TOP_Y + 0.58, oz);
        die.quaternion.copy(getDieTargetQuaternion(6));
        die.visible = dIdx === 0;
        die.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            child.userData.isDie = true;
          }
        });
        this.scene.add(die);
        this.dieObjs.push(die);

        // Ultra-light dynamic contact drop-shadow under each die (replaces heavy real-time PCFShadowMap pass!)
        const dieShadowMat = new THREE.MeshBasicMaterial({
          map: this.softShadowMat.map,
          transparent: true,
          opacity: 0.62,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
        });
        const dieShadow = new THREE.Mesh(this.dieShadowGeo, dieShadowMat);
        dieShadow.rotation.x = -Math.PI / 2;
        dieShadow.position.set(ox, BOARD_TOP_Y + 0.032, oz);
        dieShadow.visible = dIdx === 0;
        dieShadow.renderOrder = 1;
        this.scene.add(dieShadow);
        this.dieShadowMeshes.push(dieShadow);

        // 12-triangle shared-geometry cube ghost trails (530x fewer triangles than cloning die.glb!)
        const trails = this.dieGhostMats.map((gMat) => {
          const ghost = new THREE.Mesh(this.dieGhostGeo, gMat);
          ghost.scale.setScalar(1.04);
          ghost.visible = false;
          this.scene.add(ghost);
          return ghost;
        });
        this.dieTrailGroups.push(trails);
      }
      if (this.liteMode) {
        this.applyLiteShaderToDice();
      }
    }

    // Render crisp 3D close-up portraits of all 16 Blender character pins + 3 miniature 3D board thumbnails!
    this.renderCharacterPortraits();
    this.renderBoardThumbnails();
  }

  public getPortraitUrls(): {
    left: Partial<Record<CharacterId, string>>;
    right: Partial<Record<CharacterId, string>>;
  } {
    return {
      left: { ...this.portraitUrls.left },
      right: { ...this.portraitUrls.right },
    };
  }

  public getBoardThumbnails(): Partial<Record<BoardType, string>> {
    return { ...this.boardThumbnails };
  }

  /** Renders crisp 240x240 top-down miniature snapshots of all 3 actual 3D wooden boards for the Lobby menu! */
  private renderBoardThumbnails() {
    const size = 240;
    const prevSize = new THREE.Vector2();
    this.renderer.getSize(prevSize);
    const prevPixelRatio = this.renderer.getPixelRatio();
    const prevClearAlpha = this.renderer.getClearAlpha();
    const prevClearColor = new THREE.Color();
    this.renderer.getClearColor(prevClearColor);

    const bScene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight('#FFF9EE', '#C8A882', 1.15);
    const key = new THREE.DirectionalLight('#FFF6E5', 1.25);
    key.position.set(8, 26, 6);
    const fill = new THREE.DirectionalLight('#FFF2DC', 0.65);
    fill.position.set(-8, 22, -6);
    bScene.add(hemi, key, fill);

    const bCam = new THREE.PerspectiveCamera(36, 1, 1, 80);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(size, size, false);
    this.renderer.setClearColor('#000000', 0);

    const types: { id: BoardType; dist: number; build: () => THREE.Group }[] = [
      { id: 'octagon', dist: 21.5, build: () => this.buildOctagonBoard(true) },
      { id: 'round_wood', dist: 22.0, build: () => this.buildRoundWoodBoard(true) },
      { id: 'classic_box', dist: 25.8, build: () => this.buildClassicBoxBoard(true) },
      { id: 'square_classic', dist: 27.6, build: () => this.buildSquareClassicBoard(true) },
    ];

    for (const item of types) {
      const grp = item.build();
      bScene.add(grp);
      bCam.up.set(0, 0, -1);
      bCam.position.set(0, item.dist, item.dist * 0.22);
      bCam.lookAt(0, 0.2, 0.25);
      this.renderer.clear();
      this.renderer.render(bScene, bCam);
      this.boardThumbnails[item.id] = this.renderer.domElement.toDataURL('image/png');
      bScene.remove(grp);
      grp.traverse((obj) => {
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

    this.renderer.setClearColor(prevClearColor, prevClearAlpha);
    this.renderer.setPixelRatio(prevPixelRatio);
    this.renderer.setSize(prevSize.x, prevSize.y, false);
  }

  /**
   * Renders crisp 320x320 close-up portraits of each Blender 3D character pin
   * facing BOTH left (for right-side seats looking toward board center)
   * and right (for left-side seats looking toward board center)!
   */
  private renderCharacterPortraits() {
    const size = 320;
    const prevSize = new THREE.Vector2();
    this.renderer.getSize(prevSize);
    const prevPixelRatio = this.renderer.getPixelRatio();
    const prevClearAlpha = this.renderer.getClearAlpha();
    const prevClearColor = new THREE.Color();
    this.renderer.getClearColor(prevClearColor);

    const pScene = new THREE.Scene();
    const hemi = new THREE.HemisphereLight('#FFFBF2', '#D4B692', 1.25);
    const key = new THREE.DirectionalLight('#FFF7E6', 1.45);
    key.position.set(0.8, 3.4, 3.8);
    const rim = new THREE.DirectionalLight('#E3F0FF', 0.65);
    rim.position.set(-1.5, 2.2, -2.0);
    pScene.add(hemi, key, rim);

    const pCam = new THREE.PerspectiveCamera(30, 1, 0.1, 20);

    this.renderer.setPixelRatio(1);
    this.renderer.setSize(size, size, false);
    this.renderer.setClearColor('#000000', 0);

    for (const ch of CHARACTERS) {
      const tmpl = this.modelTemplates.get(ch.id);
      if (!tmpl) continue;

      const isTall =
        ch.id === 'rabbit' ||
        ch.id === 'mouse' ||
        ch.id === 'squid' ||
        ch.id === 'chihuahua';
      const isEel = ch.id === 'eel';
      const camY = isEel ? 1.42 : isTall ? 1.32 : 1.20;
      const camZ = isEel ? 2.18 : isTall ? 2.52 : 2.12;
      const lookY = isEel ? 1.24 : isTall ? 1.12 : 1.00;

      // 1. Facing LEFT (for right-side seats P2 & P3 looking inward toward center)
      const cloneL = tmpl.clone(true);
      cloneL.rotation.y = -0.32;
      pCam.position.set(0.36, camY, camZ);
      pCam.lookAt(0, lookY, 0);
      pScene.add(cloneL);
      this.renderer.clear();
      this.renderer.render(pScene, pCam);
      this.portraitUrls.left[ch.id] = this.renderer.domElement.toDataURL('image/png');
      pScene.remove(cloneL);

      // 2. Facing RIGHT (for left-side seats P1 & P4 looking inward toward center)
      const cloneR = tmpl.clone(true);
      cloneR.rotation.y = 0.32;
      pCam.position.set(-0.36, camY, camZ);
      pCam.lookAt(0, lookY, 0);
      pScene.add(cloneR);
      this.renderer.clear();
      this.renderer.render(pScene, pCam);
      this.portraitUrls.right[ch.id] = this.renderer.domElement.toDataURL('image/png');
      pScene.remove(cloneR);
    }

    // Restore main viewport renderer state
    this.renderer.setClearColor(prevClearColor, prevClearAlpha);
    this.renderer.setPixelRatio(prevPixelRatio);
    this.renderer.setSize(prevSize.x, prevSize.y, false);
  }

  public setActiveSeatHighlight(seatIndex: number | null) {
    if (!this.seatHighlightMesh) return;
    if (seatIndex === null) {
      this.seatHighlightMesh.visible = false;
      return;
    }
    const spec = getBoardSpec(this.boardType);
    const [hr, hc] = spec.homeFocusRC[seatIndex];
    const [hx, hz] = this.rcToXZ(hr, hc);
    const ringY = this.boardType === 'square_classic' ? BOARD_TOP_Y + 0.055 : BOARD_TOP_Y + 0.03;
    this.seatHighlightMesh.position.set(hx, ringY, hz);
    (this.seatHighlightMesh.material as THREE.MeshBasicMaterial).color.set(this.getTeamColors()[seatIndex].softHex);
    this.seatHighlightMesh.visible = true;
  }

  /** Cancel all active animations while running each entry's cleanup (e.g. removing temporary shockwave rings) */
  private clearActiveAnims() {
    for (const anim of this.anims) {
      anim.cleanup?.();
    }
    this.anims = [];
  }

  /** Rebuild 3D character pins for the current player configuration and token states */
  public syncTokens(players: PlayerConfig[], tokens: TokenState[]) {
    // Clear any stale animations / shockwave rings / burst particles left over from a previous round or interrupted turn
    this.clearActiveAnims();
    for (const p of this.particles) {
      this.scene.remove(p.mesh);
    }
    this.particles = [];

    // Remove & properly dispose old per-token materials/flags (shared ring/shadow/hitCyl geometries & GLB templates stay alive!)
    for (const tv of this.tokenVisuals.values()) {
      if (tv.rankFlagGroup) {
        this.disposeFlagGroup(tv.rankFlagGroup);
        tv.rankFlagGroup = undefined;
      }
      (tv.ringMesh.material as THREE.Material | undefined)?.dispose();
      (tv.teamRingMesh.material as THREE.Material | undefined)?.dispose();
      // Dispose ONLY the per-token cloned PlayerColorRing material (never shared GLB geometries/materials!)
      tv.model.traverse((obj) => {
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
      this.scene.remove(tv.root);
    }
    this.tokenVisuals.clear();

    const spec = getBoardSpec(this.boardType);
    const playerMap = new Map<number, PlayerConfig>();
    players.forEach((p) => playerMap.set(p.seatIndex, p));

    for (const tok of tokens) {
      const pCfg = playerMap.get(tok.seatIndex);
      if (!pCfg || pCfg.type === 'none') continue;
      const tmpl = this.modelTemplates.get(pCfg.characterId);
      if (!tmpl) continue;

      const root = new THREE.Group();
      const model = tmpl.clone(true);
      model.scale.setScalar(PIN_SCALE);
      // Use 'YXZ' so local forward hop pitch (rotation.x) always leans straight along heading (rotation.y)!
      model.rotation.order = 'YXZ';

      // Tint the Blender 'PlayerColorRing' material to match this board's team color for this seat!
      const teamColor = new THREE.Color(this.getTeamColors()[tok.seatIndex].hex);
      model.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          const mesh = child as THREE.Mesh;
          mesh.userData.tokenId = tok.id;
          if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map((mat) => {
              if (mat.name.includes('PlayerColorRing')) {
                const baseMat = this.liteMode ? this.getLiteMaterial(mat) : mat;
                const cloned = baseMat.clone() as THREE.MeshStandardMaterial;
                cloned.color.copy(teamColor);
                return cloned;
              }
              return this.liteMode ? this.getLiteMaterial(mat) : mat;
            });
          } else if (mesh.material) {
            if (mesh.material.name.includes('PlayerColorRing')) {
              const baseMat = this.liteMode ? this.getLiteMaterial(mesh.material) : mesh.material;
              const cloned = baseMat.clone() as THREE.MeshStandardMaterial;
              cloned.color.copy(teamColor);
              mesh.material = cloned;
            } else if (this.liteMode) {
              mesh.material = this.getLiteMaterial(mesh.material);
            }
          }
        }
      });

      // Clickable highlight pulse ring beneath selectable pins (reuses shared geometry!)
      const ringMat = new THREE.MeshBasicMaterial({
        color: '#FFE066',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      });
      const ringMesh = new THREE.Mesh(this.sharedTokenRingGeo, ringMat);
      ringMesh.rotation.x = -Math.PI / 2;
      ringMesh.position.y = 0.04;
      ringMesh.visible = false;

      // Slim, crisp team-color circle rim around every non-grouped pin base so team ownership is immediately clear
      const teamRingMat = new THREE.MeshBasicMaterial({
        color: teamColor,
        transparent: true,
        opacity: 0.92,
        polygonOffset: true,
        polygonOffsetFactor: -3,
        polygonOffsetUnits: -3,
      });
      const teamRingMesh = new THREE.Mesh(this.sharedTokenTeamRingGeo, teamRingMat);
      teamRingMesh.rotation.x = Math.PI / 2;
      teamRingMesh.position.y = 0.042;
      teamRingMesh.renderOrder = 2;
      teamRingMesh.visible = tok.progress !== -1;

      // Soft contact drop-shadow staying cleanly grounded on the wooden board (shared geometry + material!)
      const shadowMesh = new THREE.Mesh(this.sharedTokenShadowGeo, this.softShadowMat);
      shadowMesh.rotation.x = -Math.PI / 2;
      shadowMesh.position.y = 0.015;

      // Invisible generous hit-cylinder so clicking pins feels effortless (shared geometry + material!)
      const hitCyl = new THREE.Mesh(this.sharedTokenHitCylGeo, this.sharedTokenHitCylMat);
      hitCyl.position.y = 0.65;
      hitCyl.userData.tokenId = tok.id;

      root.add(model);
      root.add(ringMesh);
      root.add(teamRingMesh);
      root.add(shadowMesh);
      root.add(hitCyl);
      this.scene.add(root);

      const seatFacingDeg: SeatOrientation = pCfg.facingDeg ?? 0;
      const effFacingDeg = this.getEffectiveSeatFacingDeg(tok.seatIndex, seatFacingDeg, this.targetBoardAzRad);
      const facingYaw = this.boardAzRad - THREE.MathUtils.degToRad(effFacingDeg);
      const tv: TokenVisual = {
        tokenId: tok.id,
        seatIndex: tok.seatIndex,
        tokenIndex: tok.tokenIndex,
        characterId: pCfg.characterId,
        root,
        model,
        ringMesh,
        teamRingMesh,
        shadowMesh,
        basePos: new THREE.Vector3(),
        seatFacingDeg,
        facingYaw,
        targetScale: 1,
        isSelectable: false,
        isInBase: tok.progress === -1,
        isAnimating: false,
        isThrowingPose: false,
        dodgeTarget: new THREE.Vector3(),
        dodgeCurr: new THREE.Vector3(),
        dodgeJumpVel: 0,
        dodgeJumpY: 0,
        hitWobble: 0,
        hitDirX: 0,
        hitDirZ: 0,
        reactCooldown: 0,
      };
      this.tokenVisuals.set(tok.id, tv);
    }

    this.layoutTokens(tokens, true);
  }

  /** Position all non-animating tokens cleanly, clustering stacked same-cell pins neatly */
  public layoutTokens(tokens: TokenState[], instant = false) {
    // Group active tokens by cell key so stacked teammates sit side-by-side nicely
    const groups = new Map<string, TokenState[]>();
    for (const tok of tokens) {
      let key: string;
      if (tok.progress === -1) {
        key = `base-${tok.seatIndex}-${tok.tokenIndex}`;
      } else if (tok.finished) {
        key = `goal-${tok.seatIndex}-${tok.progress}`;
      } else {
        const g = toGlobalTrackIndex(this.boardType, tok.seatIndex, tok.progress);
        key = g !== null ? `track-${g}` : `home-${tok.seatIndex}-${tok.progress}`;
      }
      const arr = groups.get(key) ?? [];
      arr.push(tok);
      groups.set(key, arr);
    }

    const clusterOffsets: Record<number, [number, number][]> = {
      1: [[0, 0]],
      2: [[-0.22, -0.14], [0.22, 0.14]],
      3: [[0, -0.23], [-0.22, 0.18], [0.22, 0.18]],
      4: [[-0.21, -0.21], [0.21, -0.21], [-0.21, 0.21], [0.21, 0.21]],
    };

    for (const list of groups.values()) {
      const n = Math.min(list.length, 4);
      const offsets = clusterOffsets[n];
      const sc = list.length > 1 ? 0.78 : 1.0;

      list.forEach((tok, i) => {
        const tv = this.tokenVisuals.get(tok.id);
        if (!tv || tv.isAnimating) return;

        tv.isInBase = tok.progress === -1;

        const [r, c] = getTokenBoardRC(this.boardType, tok.seatIndex, tok.tokenIndex, tok.progress);
        const [bx, bz] = this.rcToXZ(r, c);
        const [ox, oz] = offsets[i % offsets.length];
        const baseY =
          this.boardType === 'round_wood'
            ? BOARD_TOP_Y - 0.125
            : this.boardType === 'square_classic'
            ? BOARD_TOP_Y + 0.062
            : BOARD_TOP_Y + 0.045;
        const yOff = tok.progress === -1 ? baseY : BOARD_TOP_Y + 0.025;
        const finalScale = tok.finished ? 0.94 : sc;

        const prevPos = tv.root.position.clone();
        tv.basePos.set(bx + ox, yOff, bz + oz);
        tv.targetScale = finalScale;

        // Stationary pins always face toward their own player's seated edge (`tv.facingYaw`)!
        const faceAngle = tv.facingYaw;
        if (instant) {
          tv.dodgeTarget.set(0, 0, 0);
          tv.dodgeCurr.set(0, 0, 0);
          tv.root.position.copy(tv.basePos);
          tv.model.scale.setScalar(PIN_SCALE * finalScale);
          tv.model.rotation.set(0, faceAngle, 0);
        } else {
          // Smoothly slide from current visual position into new clustered basePos via dodgeCurr (zero conflict with animate()!)
          tv.dodgeCurr.set(prevPos.x - tv.basePos.x, 0, prevPos.z - tv.basePos.z);
          tv.dodgeTarget.set(0, 0, 0);
          const fromScale = tv.model.scale.x;
          const toScale = PIN_SCALE * finalScale;
          let t = 0;
          this.anims.push({
            update: (dt) => {
              if (tv.isAnimating) return true;
              t = Math.min(1, t + dt / 0.18);
              const k = 1 - Math.pow(1 - t, 3);
              tv.model.scale.setScalar(THREE.MathUtils.lerp(fromScale, toScale, k));
              if (tok.finished && t >= 1) {
                tv.model.rotation.y = tv.facingYaw;
              }
              return t >= 1;
            },
          });
        }
      });
    }

    // Render glowing team-colored group rings & train connectors for alive groups in Group Move Mode!
    this.rebuildGroupLinks(tokens);

    // Safety check: if clustering/repositioning pins caused a stationary die to touch a pin, lift it cleanly out!
    if (!instant) {
      const reserved: { x: number; z: number; minDist: number }[] = [];
      for (let dIdx = 0; dIdx < this.dieObjs.length; dIdx++) {
        const die = this.dieObjs[dIdx];
        if (!die || !die.visible || this.dieKickAnimating[dIdx]) continue;
        if (!this.isDieSpotClear(die.position.x, die.position.z, dIdx, reserved)) {
          const carrier = this.findNearestPinTo(die.position.x, die.position.z);
          const clearSpot = this.findGuaranteedClearSpot(die.position.x, die.position.z, dIdx, reserved);
          reserved.push({ x: clearSpot.x, z: clearSpot.z, minDist: DIE_DIE_MIN_DIST + 0.08 });
          if (carrier) {
            void this.liftAndPlaceDie(dIdx, carrier, clearSpot, 1.15);
          } else {
            die.position.x = clearSpot.x;
            die.position.z = clearSpot.z;
          }
        }
      }
    }
  }

  /** Rebuild bold 3D group-link rings & live-tracking connectors that follow pins smoothly during moves! */
  private rebuildGroupLinks(tokens: TokenState[]) {
    while (this.groupLinksGroup.children.length > 0) {
      const child = this.groupLinksGroup.children[0] as THREE.Mesh;
      this.groupLinksGroup.remove(child);
      child.geometry?.dispose?.();
      if (Array.isArray(child.material)) {
        child.material.forEach((m) => m.dispose());
      } else {
        (child.material as THREE.Material | undefined)?.dispose?.();
      }
    }
    this.liveGroupVisuals = [];
    this.groupedTokenIds.clear();

    const byGroup = new Map<string, TokenState[]>();
    for (const tok of tokens) {
      if (tok.finished || tok.progress < 0 || !tok.groupId) continue;
      const arr = byGroup.get(tok.groupId) ?? [];
      arr.push(tok);
      byGroup.set(tok.groupId, arr);
    }

    const haloY = BOARD_TOP_Y + 0.058;
    const tubeY = BOARD_TOP_Y + 0.095;

    for (const members of byGroup.values()) {
      if (members.length < 2) continue;
      members.sort((a, b) => (b.progress !== a.progress ? b.progress - a.progress : a.tokenIndex - b.tokenIndex));
      const seatHex = this.getTeamColors()[members[0].seatIndex]?.hex ?? '#F59E0B';

      const haloGeo = new THREE.RingGeometry(0.36, 0.60, 28);
      const haloMat = new THREE.MeshBasicMaterial({
        color: '#FFFDF5',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.90,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      });
      const torusGeo = new THREE.TorusGeometry(0.48, 0.068, 10, 28);
      const torusMat = new THREE.MeshBasicMaterial({
        color: seatHex,
        polygonOffset: true,
        polygonOffsetFactor: -5,
        polygonOffsetUnits: -5,
      });

      const tokenIds: string[] = [];
      const memberRings: { tokenId: string; halo: THREE.Mesh; torus: THREE.Mesh }[] = [];

      for (const m of members) {
        const tv = this.tokenVisuals.get(m.id);
        if (!tv) continue;
        tokenIds.push(m.id);

        const hMesh = new THREE.Mesh(haloGeo.clone(), haloMat.clone());
        hMesh.rotation.x = -Math.PI / 2;
        hMesh.position.set(tv.root.position.x, haloY, tv.root.position.z);
        hMesh.renderOrder = 4;
        this.groupLinksGroup.add(hMesh);

        const tMesh = new THREE.Mesh(torusGeo.clone(), torusMat.clone());
        tMesh.rotation.x = Math.PI / 2;
        tMesh.position.set(tv.root.position.x, tubeY, tv.root.position.z);
        tMesh.renderOrder = 5;
        this.groupLinksGroup.add(tMesh);

        memberRings.push({ tokenId: m.id, halo: hMesh, torus: tMesh });
      }
      haloGeo.dispose();
      haloMat.dispose();
      torusGeo.dispose();
      torusMat.dispose();

      // Unit-length dynamic connectors between consecutive group members (updated every frame from live pin positions!)
      const links: {
        fromId: string;
        toId: string;
        backRibbon: THREE.Mesh;
        rod: THREE.Mesh;
        beads: THREE.Mesh[];
      }[] = [];

      for (let i = 0; i < tokenIds.length - 1; i++) {
        const backGeo = new THREE.PlaneGeometry(0.26, 1.0);
        const backMat = new THREE.MeshBasicMaterial({
          color: '#FFFDF5',
          side: THREE.DoubleSide,
          transparent: true,
          opacity: 0.90,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
        });
        const backRibbon = new THREE.Mesh(backGeo, backMat);
        backRibbon.rotation.order = 'YXZ';
        backRibbon.rotation.x = -Math.PI / 2;
        backRibbon.renderOrder = 4;
        backRibbon.visible = false;
        this.groupLinksGroup.add(backRibbon);

        const rodGeo = new THREE.CylinderGeometry(0.068, 0.068, 1.0, 10);
        const rodMat = new THREE.MeshBasicMaterial({
          color: seatHex,
          polygonOffset: true,
          polygonOffsetFactor: -5,
          polygonOffsetUnits: -5,
        });
        const rod = new THREE.Mesh(rodGeo, rodMat);
        rod.rotation.order = 'YXZ';
        rod.rotation.x = Math.PI / 2;
        rod.renderOrder = 5;
        rod.visible = false;
        this.groupLinksGroup.add(rod);

        const beads: THREE.Mesh[] = [];
        for (let bi = 0; bi < 3; bi++) {
          const beadGeo = new THREE.SphereGeometry(0.088, 10, 8);
          const beadMat = new THREE.MeshBasicMaterial({ color: '#FFFDF5' });
          const bead = new THREE.Mesh(beadGeo, beadMat);
          bead.renderOrder = 6;
          bead.visible = false;
          this.groupLinksGroup.add(bead);
          beads.push(bead);
        }

        links.push({ fromId: tokenIds[i], toId: tokenIds[i + 1], backRibbon, rod, beads });
      }

      if (memberRings.length >= 2) {
        this.liveGroupVisuals.push({ tokenIds, memberRings, links });
        for (const id of tokenIds) this.groupedTokenIds.add(id);
      }
    }
    this.groupLinksGroup.visible = true;
    this.updateLiveGroupLinks();
  }

  /** Keep every living group's rings & connectors locked to each pin's live 3D position (even mid-hop!) */
  private updateLiveGroupLinks() {
    if (this.liveGroupVisuals.length === 0) return;
    const haloY = BOARD_TOP_Y + 0.058;
    const tubeY = BOARD_TOP_Y + 0.095;

    for (const grp of this.liveGroupVisuals) {
      // If any member of this specific group is being blasted back to home, detach ONLY this group's links
      const isGroupWiped = grp.tokenIds.some((id) => this.knockedBackTokenIds.has(id));

      for (const mr of grp.memberRings) {
        const tv = this.tokenVisuals.get(mr.tokenId);
        if (!tv || isGroupWiped) {
          mr.halo.visible = false;
          mr.torus.visible = false;
          continue;
        }
        const px = tv.root.position.x;
        const pz = tv.root.position.z;
        mr.halo.position.set(px, haloY, pz);
        mr.torus.position.set(px, tubeY, pz);
        mr.halo.visible = true;
        mr.torus.visible = true;
      }

      for (const lk of grp.links) {
        const tvA = this.tokenVisuals.get(lk.fromId);
        const tvB = this.tokenVisuals.get(lk.toId);
        if (!tvA || !tvB || isGroupWiped) {
          lk.backRibbon.visible = false;
          lk.rod.visible = false;
          for (const b of lk.beads) b.visible = false;
          continue;
        }
        const ax = tvA.root.position.x;
        const az = tvA.root.position.z;
        const bx = tvB.root.position.x;
        const bz = tvB.root.position.z;
        const dx = bx - ax;
        const dz = bz - az;
        const dist = Math.hypot(dx, dz);

        if (dist < 0.24) {
          lk.backRibbon.visible = false;
          lk.rod.visible = false;
          for (const b of lk.beads) b.visible = false;
          continue;
        }

        const mx = (ax + bx) * 0.5;
        const mz = (az + bz) * 0.5;
        const yaw = Math.atan2(dx, dz);

        lk.backRibbon.position.set(mx, haloY + 0.004, mz);
        lk.backRibbon.rotation.y = yaw;
        lk.backRibbon.scale.set(1, dist, 1);
        lk.backRibbon.visible = true;

        lk.rod.position.set(mx, tubeY, mz);
        lk.rod.rotation.y = yaw;
        lk.rod.scale.set(1, dist, 1);
        lk.rod.visible = true;

        const activeBeads = dist >= 1.55 ? 3 : dist >= 0.85 ? 2 : 1;
        for (let bi = 0; bi < lk.beads.length; bi++) {
          const bead = lk.beads[bi];
          if (bi < activeBeads) {
            const f = (bi + 1) / (activeBeads + 1);
            bead.position.set(THREE.MathUtils.lerp(ax, bx, f), tubeY + 0.02, THREE.MathUtils.lerp(az, bz, f));
            bead.visible = true;
          } else {
            bead.visible = false;
          }
        }
      }
    }
  }

  /**
   * Attach a waving 3D Rank Number Flag (1, 2, 3, 4) to the lead finished pin (deepest goal slot)
   * of every team whose 4 pins have all reached Goal!
   */
  public syncRankFlags(tokens: TokenState[], rankings: number[]) {
    const spec = getBoardSpec(this.boardType);

    // Determine which lead tokenId should hold which rank flag (1-based)
    const desiredFlags = new Map<string, { rank: number; teamHex: string }>();
    rankings.forEach((seatIdx, rIdx) => {
      const seatAll = tokens.filter((t) => t.seatIndex === seatIdx);
      const seatFinished = seatAll.filter((t) => t.finished);
      if (seatAll.length === 0 || seatFinished.length < seatAll.length) return;
      // Lead finished pin = deepest goal slot (highest progress, i.e., goalZoneMax)
      seatFinished.sort((a, b) => (b.progress !== a.progress ? b.progress - a.progress : a.tokenIndex - b.tokenIndex));
      const lead = seatFinished[0];
      if (lead) {
        desiredFlags.set(lead.id, {
          rank: rIdx + 1,
          teamHex: this.getTeamColors()[seatIdx]?.hex ?? '#E85555',
        });
      }
    });

    for (const tv of this.tokenVisuals.values()) {
      const want = desiredFlags.get(tv.tokenId);
      if (!want) {
        if (tv.rankFlagGroup) {
          tv.model.remove(tv.rankFlagGroup);
          this.disposeFlagGroup(tv.rankFlagGroup);
          tv.rankFlagGroup = undefined;
          tv.rankFlagPivot = undefined;
          tv.rankFlagRank = undefined;
        }
        continue;
      }

      if (tv.rankFlagGroup && tv.rankFlagRank === want.rank) {
        continue; // Already holding the exact right rank flag!
      }

      if (tv.rankFlagGroup) {
        tv.model.remove(tv.rankFlagGroup);
        this.disposeFlagGroup(tv.rankFlagGroup);
      }

      const { group, pivot } = this.createRankFlagVisual(want.rank, want.teamHex);
      tv.model.add(group);
      tv.rankFlagGroup = group;
      tv.rankFlagPivot = pivot;
      tv.rankFlagRank = want.rank;

      // Bouncy triumphant pop-in animation when the flag appears!
      group.scale.setScalar(0.05);
      let elapsed = 0;
      const popDur = 0.42;
      this.anims.push({
        update: (dt) => {
          if (tv.rankFlagGroup !== group) return true;
          elapsed += dt;
          const p = Math.min(1, elapsed / popDur);
          const overshoot = 1 + Math.sin(p * Math.PI) * 0.28 * (1 - p * 0.5);
          const sc = p < 1 ? THREE.MathUtils.lerp(0.05, 1.0, 1 - Math.pow(1 - p, 3)) * overshoot : 1.0;
          group.scale.setScalar(sc);
          return p >= 1;
        },
      });
    }
  }

  private disposeFlagGroup(group: THREE.Group) {
    group.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        const m = child as THREE.Mesh;
        m.geometry?.dispose?.();
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (!mat) continue;
          const std = mat as THREE.MeshStandardMaterial;
          std.map?.dispose?.();
          mat.dispose();
        }
      }
    });
  }

  private drawTriangularPennantCanvas(
    rank: number,
    teamHex: string,
    pointRight: boolean
  ): THREE.CanvasTexture {
    const cw = 320;
    const ch = 224;
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, cw, ch);

    const themes: Record<number, { bgTop: string; bgBot: string; border: string; text: string; badge?: string }> = {
      1: { bgTop: '#FFFDF0', bgBot: '#FFE066', border: '#D97706', text: '#4A1F00', badge: '👑' },
      2: { bgTop: '#FFFFFF', bgBot: '#E6F0FA', border: '#475569', text: '#0F172A' },
      3: { bgTop: '#FFF8EC', bgBot: '#FFD29E', border: '#C25E1A', text: '#4A1D06' },
      4: { bgTop: '#FFFFFF', bgBot: '#FFF5E4', border: teamHex, text: '#2E1A0D' },
    };
    const th = themes[rank] ?? themes[4];

    // Define crisp triangular pennant path (pole edge on left when pointRight=true, on right when pointRight=false)
    const pad = 10;
    const poleX = pointRight ? pad : cw - pad;
    const tipX = pointRight ? cw - pad : pad;
    const traceTriangle = () => {
      ctx.beginPath();
      ctx.moveTo(poleX, pad);
      ctx.lineTo(tipX, ch * 0.5);
      ctx.lineTo(poleX, ch - pad);
      ctx.closePath();
    };

    // Clip to triangle and fill rich vertical gradient + team-color stripe along the pole edge
    ctx.save();
    traceTriangle();
    ctx.clip();

    const grad = ctx.createLinearGradient(0, 0, 0, ch);
    grad.addColorStop(0, th.bgTop);
    grad.addColorStop(1, th.bgBot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);

    ctx.fillStyle = teamHex;
    if (pointRight) {
      ctx.fillRect(pad, 0, 26, ch);
    } else {
      ctx.fillRect(cw - pad - 26, 0, 26, ch);
    }
    ctx.restore();

    // Crisp outer border tracing all 3 edges of the triangular pennant!
    traceTriangle();
    ctx.strokeStyle = th.border;
    ctx.lineWidth = 14;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // Center the rank digit nicely inside the wide part of the triangle (always reads left-to-right!)
    const textCenterX = pointRight ? cw * 0.38 : cw * 0.62;
    if (th.badge) {
      ctx.font = 'bold 40px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(th.badge, textCenterX, ch * 0.30);
    }

    ctx.font = "900 112px 'M PLUS Rounded 1c', 'Hiragino Maru Gothic ProN', sans-serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 14;
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineJoin = 'round';
    const numY = th.badge ? ch * 0.65 : ch * 0.53;
    ctx.strokeText(String(rank), textCenterX, numY);
    ctx.fillStyle = th.text;
    ctx.fillText(String(rank), textCenterX, numY);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  }

  private createRankFlagVisual(
    rank: number,
    teamHex: string
  ): { group: THREE.Group; pivot: THREE.Group } {
    const group = new THREE.Group();
    // Position pole cleanly in the character's right hand/side, rising heroically above the head
    group.position.set(0.36, 0.34, 0.08);
    group.rotation.z = -0.10;

    // Warm maple wooden flagpole
    const poleGeo = new THREE.CylinderGeometry(0.036, 0.042, 1.98, 12);
    const poleMat = new THREE.MeshStandardMaterial({ color: '#C89252', roughness: 0.44, metalness: 0.08 });
    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.y = 0.99;
    group.add(pole);

    // Gleaming golden finial ball on top of the pole
    const finialGeo = new THREE.SphereGeometry(0.072, 14, 10);
    const finialMat = new THREE.MeshStandardMaterial({ color: '#FFD43B', roughness: 0.24, metalness: 0.65 });
    const finial = new THREE.Mesh(finialGeo, finialMat);
    finial.position.y = 2.02;
    group.add(finial);

    const pivot = new THREE.Group();
    pivot.position.set(0.02, 1.62, 0);

    // Crisp double-sided TRIANGULAR pennant (front points +X, back points +X when rotated PI, digit reads L->R both sides!)
    const flagW = 1.18;
    const flagH = 0.82;
    const frontTex = this.drawTriangularPennantCanvas(rank, teamHex, true);
    const backTex = this.drawTriangularPennantCanvas(rank, teamHex, false);

    // Use bright unlit MeshBasicMaterial so vertical flags stay vivid & crisp from every tilt/lighting angle!
    const frontMat = new THREE.MeshBasicMaterial({
      map: frontTex,
      transparent: true,
      alphaTest: 0.15,
    });
    const frontMesh = new THREE.Mesh(new THREE.PlaneGeometry(flagW, flagH), frontMat);
    frontMesh.position.set(flagW * 0.5, 0, 0.012);
    pivot.add(frontMesh);

    const backMat = new THREE.MeshBasicMaterial({
      map: backTex,
      transparent: true,
      alphaTest: 0.15,
    });
    const backMesh = new THREE.Mesh(new THREE.PlaneGeometry(flagW, flagH), backMat);
    backMesh.rotation.y = Math.PI;
    backMesh.position.set(flagW * 0.5, 0, -0.012);
    pivot.add(backMesh);

    group.add(pivot);
    return { group, pivot };
  }

  public setSelectableTokens(tokenIds: string[]) {
    const set = new Set(tokenIds);
    for (const tv of this.tokenVisuals.values()) {
      tv.isSelectable = set.has(tv.tokenId);
      tv.ringMesh.visible = tv.isSelectable;
      if (!tv.isSelectable && !tv.isAnimating) {
        tv.root.position.y = tv.basePos.y;
      }
    }
  }

  /**
   * Cute 3D character dice-throwing animation!
   * The active player's waiting pins (or active pins if all deployed) shake briskly side-to-side
   * like rattling dice in hand, lean back, then hop & pitch forward toward board center to toss!
   */
  public animateCharacterThrowPose(seatIndex: number, speedMult = 1): void {
    const myPins = Array.from(this.tokenVisuals.values()).filter(
      (tv) => tv.seatIndex === seatIndex && !tv.isAnimating
    );
    if (myPins.length === 0) return;

    // Prefer pins sitting in the corner waiting base; if none left there, animate the first active pin
    const spec = getBoardSpec(this.boardType);
    const [cr, cc] = spec.homeFocusRC[seatIndex];
    const [cx, cz] = this.rcToXZ(cr, cc);
    const homePins = myPins.filter((tv) => Math.hypot(tv.basePos.x - cx, tv.basePos.z - cz) < 2.2);
    const targets = homePins.length > 0 ? homePins : [myPins[0]];

    const spd = Math.max(0.85, Math.min(1.35, speedMult));
    const shakeDur = 0.25 / spd;
    const throwDur = 0.30 / spd;
    const totalDur = shakeDur + throwDur;

    for (const tv of targets) {
      const origYaw = tv.model.rotation.y;
      const toCenterYaw = Math.atan2(-tv.basePos.x, -tv.basePos.z);
      let elapsed = 0;
      tv.isThrowingPose = true;

      this.anims.push({
        update: (dt) => {
          if (tv.isAnimating) {
            tv.isThrowingPose = false;
            tv.model.rotation.x = 0;
            tv.model.rotation.z = 0;
            return true;
          }
          elapsed += dt;
          if (elapsed < shakeDur) {
            // Energetic shake-shake rattle!
            const p = elapsed / shakeDur;
            const wiggle = Math.sin(p * Math.PI * 5);
            tv.model.rotation.y = THREE.MathUtils.lerp(origYaw, toCenterYaw, Math.min(1, p * 2.2));
            tv.model.rotation.z = wiggle * 0.24;
            tv.model.rotation.x = -0.14 * Math.sin(p * Math.PI); // slight wind-up lean back
            tv.root.position.y = tv.basePos.y + Math.abs(wiggle) * 0.14;
          } else {
            // "Ei!!" — hop & pitch forward toward board center to toss the die!
            const p = Math.min(1, (elapsed - shakeDur) / throwDur);
            const hop = 4 * p * (1 - p);
            tv.model.rotation.z = 0;
            // Pitch forward briskly on throw release then settle back upright
            tv.model.rotation.x = Math.sin(p * Math.PI) * 0.44;
            tv.root.position.y = tv.basePos.y + hop * 0.62;
            const sy = 1 + hop * 0.14;
            const sxz = 1 / Math.sqrt(sy);
            tv.model.scale.set(
              PIN_SCALE * tv.targetScale * sxz,
              PIN_SCALE * tv.targetScale * sy,
              PIN_SCALE * tv.targetScale * sxz
            );
          }

          if (elapsed >= totalDur) {
            tv.isThrowingPose = false;
            tv.root.position.y = tv.basePos.y;
            tv.model.rotation.set(0, origYaw, 0);
            tv.model.scale.setScalar(PIN_SCALE * tv.targetScale);
            return true;
          }
          return false;
        },
      });
    }
  }

  /**
   * Flies the resting 3D wooden die(s) from wherever they currently sit on the board
   * directly into the active roller's hands/corner, then rattles them briefly in sync with the windup!
   */
  public animateDiceRecallToSeat(
    seatIndex: number,
    diceCount: number,
    speedMult = 1
  ): Promise<void> {
    if (this.dieObjs.length === 0) return Promise.resolve();
    const count = Math.max(1, Math.min(this.dieObjs.length, Math.floor(diceCount)));
    const baseScale = getDieScaleForCount(count);
    const handOffsets = getDiceClusterOffsets(count, 0.48);

    // Aim right toward the active character's spotlight corner edge so the 3D dice visibly fly to the character & are thrown back!
    const spec = getBoardSpec(this.boardType);
    const [hr, hc] = spec.homeFocusRC[seatIndex] ?? [1.5, 1.5];
    const [cx, cz] = this.rcToXZ(hr, hc);
    const targetBaseX = THREE.MathUtils.clamp(cx * 1.48, -5.1, 5.1);
    const targetBaseZ = THREE.MathUtils.clamp(cz * 1.18, -4.3, 4.3);

    const handY = BOARD_TOP_Y + 2.05;
    const spd = Math.max(0.85, Math.min(1.4, speedMult));
    const flyDur = 0.30 / spd;
    const rattleDur = 0.22 / spd;
    const totalDur = flyDur + rattleDur;

    const recallStates = Array.from({ length: count }, (_, dIdx) => {
      const die = this.dieObjs[dIdx];
      die.visible = true;
      this.dieKickAnimating[dIdx] = false;
      const startPos = die.position.clone();
      const startQ = die.quaternion.clone();
      const startScale = die.scale.x;
      const [offsetX, offsetZ] = handOffsets[dIdx] ?? [0, 0];
      const handPos = new THREE.Vector3(targetBaseX + offsetX, handY, targetBaseZ + offsetZ);
      const dist = Math.hypot(handPos.x - startPos.x, handPos.z - startPos.z);
      const arcPeak = Math.max(2.6, Math.min(4.2, 2.2 + dist * 0.22));
      const spinAxis = new THREE.Vector3(
        (dIdx % 2 === 0 ? 1 : -1) * 0.7,
        0.55,
        (dIdx < 2 ? -1 : 1) * 0.6
      ).normalize();
      return {
        die,
        trails: this.dieTrailGroups[dIdx] ?? [],
        startPos,
        startQ,
        startScale,
        handPos,
        arcPeak,
        spinAxis,
        trailHistory: [] as { pos: THREE.Vector3; quat: THREE.Quaternion }[],
      };
    });

    for (let i = count; i < this.dieObjs.length; i++) {
      this.dieObjs[i].visible = false;
      this.dieTrailGroups[i]?.forEach((g) => (g.visible = false));
    }

    const qSpin = new THREE.Quaternion();
    let elapsed = 0;
    this.isDiceAnimating = true;
    for (const h of this.dieRimHops) h.active = false;

    return new Promise<void>((resolve) => {
      this.anims.push({
        update: (dt) => {
          elapsed += dt;
          if (elapsed < flyDur) {
            const p = Math.min(1, elapsed / flyDur);
            // Snappy ease-out flight right into the character's hands
            const hEase = 1 - Math.pow(1 - p, 2.6);
            for (const st of recallStates) {
              st.die.position.x = THREE.MathUtils.lerp(st.startPos.x, st.handPos.x, hEase);
              st.die.position.z = THREE.MathUtils.lerp(st.startPos.z, st.handPos.z, hEase);
              st.die.position.y =
                THREE.MathUtils.lerp(st.startPos.y, st.handPos.y, hEase) +
                4 * p * (1 - p) * (st.arcPeak - Math.max(st.startPos.y, st.handPos.y) * 0.45);
              st.die.scale.setScalar(THREE.MathUtils.lerp(st.startScale, baseScale, hEase));
              qSpin.setFromAxisAngle(st.spinAxis, p * Math.PI * 2.4);
              st.die.quaternion.copy(st.startQ).premultiply(qSpin);

              st.trailHistory.unshift({ pos: st.die.position.clone(), quat: st.die.quaternion.clone() });
              if (st.trailHistory.length > 4) st.trailHistory.pop();
              st.trails.forEach((ghost, idx) => {
                const snap = st.trailHistory[idx + 1];
                if (snap && p > 0.08 && p < 0.92) {
                  ghost.visible = true;
                  ghost.scale.setScalar(baseScale * 0.92);
                  ghost.position.copy(snap.pos);
                  ghost.quaternion.copy(snap.quat);
                } else {
                  ghost.visible = false;
                }
              });
            }
          } else {
            // Brief energetic rattle right in front of the throwing character before release!
            const rp = Math.min(1, (elapsed - flyDur) / Math.max(0.001, rattleDur));
            const shake = Math.sin(rp * Math.PI * 5);
            for (const st of recallStates) {
              st.trails.forEach((g) => (g.visible = false));
              st.die.position.set(
                st.handPos.x + shake * 0.22,
                st.handPos.y + Math.abs(shake) * 0.18 + rp * 0.35,
                st.handPos.z - shake * 0.16
              );
              qSpin.setFromAxisAngle(st.spinAxis, Math.PI * 2.4 + rp * Math.PI * 2.0);
              st.die.quaternion.copy(st.startQ).premultiply(qSpin);
              st.die.scale.setScalar(baseScale);
            }
          }

          if (elapsed >= totalDur) {
            for (const st of recallStates) {
              st.trails.forEach((g) => (g.visible = false));
              st.die.position.set(st.handPos.x, st.handPos.y + 0.35, st.handPos.z);
              st.die.scale.setScalar(baseScale);
            }
            this.isDiceAnimating = false;
            resolve();
            return true;
          }
          return false;
        },
      });
    });
  }

  /**
   * Ultra-smooth physics-inspired 3D wooden dice throw (supports 1 die or 2 simultaneous dice!).
   * Uses real gravity + restitution pre-simulated bounce segments so bounce count varies naturally
   * (1–2 bounces on soft drops, 3–4 on normal tosses, 5–6 on high strong lobs!) with every throw.
   */
  public animateDiceRoll(
    values: number[],
    fromSeatIndex: number,
    speedMult = 1,
    callbacks?: {
      onBounce?: (bounceIdx: number, intensity?: number) => void;
      onPinDeflect?: (charId: CharacterId) => void;
      onPinDodge?: () => void;
      onDiceCollide?: (strength: number) => void;
      onDieLift?: (charId: CharacterId, setDownDelay: number) => void;
    },
    swipeThrow?: DiceSwipeThrowInput
  ): Promise<number[]> {
    if (this.dieObjs.length === 0 || values.length === 0) return Promise.resolve([...values]);

    this.isDiceAnimating = true;
    this.hideAllDieReadyRings();
    this.dieSwipeGuideGroup.visible = false;
    for (const h of this.dieRimHops) h.active = false;

    const count = Math.max(1, Math.min(this.dieObjs.length, values.length));
    const isMulti = count >= 2;
    for (let i = 0; i < this.dieObjs.length; i++) {
      this.dieObjs[i].visible = i < count;
      if (i >= count) {
        this.dieTrailGroups[i]?.forEach((g) => (g.visible = false));
      }
    }

    const restY = BOARD_TOP_Y + 0.58;
    const baseScale = getDieScaleForCount(count);
    const dieMinDist = baseScale * 1.18; // Accurate 3D rigid collision diameter

    // Choose one of 6 distinct throw styles for CPU throws (never repeating the exact same style twice in a row!)
    const ALL_STYLES = ['sky_high', 'pop_drop', 'low_skim', 'curve_hook', 'gentle_plop', 'power_bank'] as const;
    type ThrowStyle = (typeof ALL_STYLES)[number];
    const pickStyle = (avoid?: string): ThrowStyle => {
      const pool = avoid ? ALL_STYLES.filter((s) => s !== avoid) : ALL_STYLES;
      return pool[Math.floor(Math.random() * pool.length)];
    };
    const primaryStyle = pickStyle(this.lastThrowStyle);
    this.lastThrowStyle = primaryStyle;
    const baseFanOffset = (Math.random() - 0.5) * 1.24; // ±35° random throw angle spread!

    let deflectSoundCount = 0;
    let dieCollideCooldown = 0;

    const speedClamp = Math.max(0.85, Math.min(1.25, speedMult));
    const gravity = 29.0;

    const states = Array.from({ length: count }, (_, dIdx) => {
      const die = this.dieObjs[dIdx];
      const trails = this.dieTrailGroups[dIdx] ?? [];

      // In multi-dice mode, ~35% of the time extra dice get their own contrasting style (e.g. sky_high + low_skim!)
      const style: ThrowStyle =
        dIdx > 0 && Math.random() < 0.35 ? pickStyle(primaryStyle) : primaryStyle;

      // Launch directly from the die's exact current hand/held position (zero teleport!)
      const startX = die.position.x;
      const startY = swipeThrow
        ? Math.max(restY + 0.48, die.position.y)
        : Math.max(restY + 1.25, die.position.y);
      const startZ = die.position.z;

      const toCenterAng = Math.atan2(-startZ, -startX);
      const distToCenter = Math.max(2.2, Math.hypot(startX, startZ));

      // Configure expressive physical parameters (either from human swipe velocity or CPU throw style!)
      let power = 0.9;
      let vy0 = 7.0;
      let restitution = 0.48;
      let curveAmt = (Math.random() - 0.5) * 0.9;
      let rollTail = 0.22;
      let spinMult = 1.0;
      let endX = 0;
      let endZ = 0;
      let useRimRicochet = false;
      let swipeForwardAxis: THREE.Vector3 | null = null;
      const fanFrac = count > 1 ? dIdx / (count - 1) - 0.5 : 0; // -0.5 .. +0.5 spread across 2..4 dice

      if (swipeThrow) {
        const p = THREE.MathUtils.clamp(swipeThrow.power, 0.16, 1.0);
        const jitterAng = isMulti ? fanFrac * 0.36 + (Math.random() - 0.5) * 0.09 : (Math.random() - 0.5) * 0.06;
        const baseAng = Math.atan2(swipeThrow.dirZ, swipeThrow.dirX) + jitterAng;
        const dxDir = Math.cos(baseAng);
        const dzDir = Math.sin(baseAng);

        // Randomize upward launch elevation angle (30°..68°) so every swipe tosses the dice UP into the air too!
        const loftDeg = 30 + Math.random() * 38 + (isMulti ? fanFrac * 10 : 0);
        const loftRad = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(loftDeg, 26, 72));
        const totalEnergy = 11.8 + p * 14.4;

        power = 0.34 + p * 1.25;
        // Swipe speed + randomized upward pitch govern launch height (1.3..8.8 units!), bounces (1..6), travel & spin!
        vy0 = totalEnergy * Math.sin(loftRad) + dIdx * 0.32;
        restitution = 0.36 + p * 0.25;
        curveAmt = (Math.random() - 0.5) * (0.32 + p * 0.52);
        rollTail = 0.14 + p * 0.26;
        spinMult = 0.68 + p * 1.38;

        // Horizontal distance naturally trades off with upward loft angle; fast throws bank off wooden board edges!
        const travelDist = (1.65 + p * 8.2) * (0.62 + 0.58 * Math.cos(loftRad)) * (0.94 + Math.random() * 0.12);
        endX = startX + dxDir * travelDist;
        endZ = startZ + dzDir * travelDist;
        useRimRicochet = true;

        // True physical forward-rolling axis perpendicular to swipe direction: up × dir = (dz, 0, -dx)
        swipeForwardAxis = new THREE.Vector3(dzDir, 0.16 * (Math.random() > 0.5 ? 1 : -1), -dxDir).normalize();
      } else {
        if (style === 'sky_high') {
          // Dramatic sky-high lob soaring 7.5..9.6 units above the wooden board!
          power = 0.78 + Math.random() * 0.44;
          vy0 = 16.5 + Math.random() * 4.0 + dIdx * 0.7;
          restitution = 0.56 + Math.random() * 0.08;
          curveAmt = (Math.random() - 0.5) * 1.1;
          rollTail = 0.18 + Math.random() * 0.14;
          spinMult = 1.35;
        } else if (style === 'pop_drop') {
          // High near-vertical pop-up that spins briskly at apex and cascades down near the thrower
          power = 0.42 + Math.random() * 0.34;
          vy0 = 14.0 + Math.random() * 3.5 + dIdx * 0.6;
          restitution = 0.50 + Math.random() * 0.10;
          curveAmt = (Math.random() - 0.5) * 0.8;
          rollTail = 0.14 + Math.random() * 0.12;
          spinMult = 1.45;
        } else if (style === 'low_skim') {
          // Low, fast skimming liner with crisp quick hops and a long brisk slide across the wood!
          power = 1.05 + Math.random() * 0.45;
          vy0 = 0.2 + Math.random() * 2.0;
          restitution = 0.36 + Math.random() * 0.10;
          curveAmt = (Math.random() - 0.5) * 0.85;
          rollTail = 0.34 + Math.random() * 0.18;
          spinMult = 0.95;
        } else if (style === 'curve_hook') {
          // Sweeping banana-curve wrist flick across the board!
          power = 0.85 + Math.random() * 0.42;
          vy0 = 7.5 + Math.random() * 4.2;
          restitution = 0.45 + Math.random() * 0.10;
          const side = (Math.random() > 0.5 ? 1 : -1) * (dIdx === 1 ? -1 : 1);
          curveAmt = side * (1.85 + Math.random() * 1.05);
          rollTail = 0.22 + Math.random() * 0.14;
          spinMult = 1.25;
        } else if (style === 'gentle_plop') {
          // Soft, short gentle drop with just 1–2 cute wooden plops!
          power = 0.38 + Math.random() * 0.30;
          vy0 = 2.4 + Math.random() * 2.8;
          restitution = 0.33 + Math.random() * 0.09;
          curveAmt = (Math.random() - 0.5) * 0.55;
          rollTail = 0.14 + Math.random() * 0.10;
          spinMult = 0.72;
        } else {
          // 'power_bank': Strong long energetic throw flying deep across the board with lively bounces!
          power = 1.28 + Math.random() * 0.38;
          vy0 = 9.5 + Math.random() * 4.0;
          restitution = 0.54 + Math.random() * 0.10;
          curveAmt = (Math.random() - 0.5) * 1.4;
          rollTail = 0.26 + Math.random() * 0.18;
          spinMult = 1.30;
        }

        const spread = isMulti ? fanFrac * 0.46 + (Math.random() - 0.5) * 0.18 : 0;
        const throwAng = toCenterAng + baseFanOffset + spread;
        const travelDist = distToCenter * (0.48 + power * 0.72);

        // Allow strong bank throws to aim slightly past center/rim so the board edge deflects them naturally
        const rawEndX = startX + Math.cos(throwAng) * travelDist;
        const rawEndZ = startZ + Math.sin(throwAng) * travelDist;
        endX = THREE.MathUtils.clamp(rawEndX, -4.15, 4.15);
        endZ = THREE.MathUtils.clamp(rawEndZ, -4.15, 4.15);
      }

      const dxBase = endX - startX;
      const dzBase = endZ - startZ;
      const dLen = Math.max(0.1, Math.hypot(dxBase, dzBase));
      const perpX = -dzBase / dLen;
      const perpZ = dxBase / dLen;

      // Pre-simulate true gravity + restitution vertical bounces (naturally produces 1 to 6 bounces!)
      const bounceSegs: { tStart: number; tEnd: number; yStart: number; vyStart: number }[] = [];
      const bounceEvents: { tImpact: number; intensity: number; fired: boolean }[] = [];

      const dt0 = (vy0 + Math.sqrt(Math.max(0.01, vy0 * vy0 + 2 * gravity * Math.max(0.05, startY - restY)))) / gravity;
      bounceSegs.push({ tStart: 0, tEnd: dt0, yStart: startY, vyStart: vy0 });
      let curT = dt0;
      let vImpact = gravity * dt0 - vy0;

      // First tabletop impact always happens at curT
      bounceEvents.push({
        tImpact: curT,
        intensity: THREE.MathUtils.clamp(vImpact / 11.5, 0.28, 1.45),
        fired: false,
      });

      // Subsequent physical bounces continue until rebound velocity drops below wooden settle threshold!
      const minReboundVy = 1.45;
      while (bounceSegs.length < 7) {
        const vyNext = vImpact * restitution * (0.91 + Math.random() * 0.16);
        if (vyNext < minReboundVy) break;
        const dtB = (2 * vyNext) / gravity;
        bounceSegs.push({ tStart: curT, tEnd: curT + dtB, yStart: restY, vyStart: vyNext });
        curT += dtB;
        vImpact = vyNext;
        bounceEvents.push({
          tImpact: curT,
          intensity: THREE.MathUtils.clamp(vImpact / 11.5, 0.20, 1.25),
          fired: false,
        });
      }

      const rawTotalT = curT + rollTail;
      // Normalize bounce times into [0..1] and compute silky playback duration
      for (const seg of bounceSegs) {
        seg.tStart /= rawTotalT;
        seg.tEnd /= rawTotalT;
      }
      for (const ev of bounceEvents) {
        ev.tImpact /= rawTotalT;
      }
      const dur = swipeThrow
        ? THREE.MathUtils.clamp(rawTotalT * 0.96, 1.04, 2.48) / speedClamp
        : THREE.MathUtils.clamp(rawTotalT * 1.04, 1.32, 2.68) / speedClamp;
      const startDelay = swipeThrow ? dIdx * 0.025 : dIdx * (0.04 + Math.random() * 0.055);

      const targetQ = getDieTargetQuaternion(values[dIdx]);
      const axisA =
        swipeForwardAxis ??
        new THREE.Vector3(
          (Math.random() > 0.5 ? 1 : -1) * (0.85 + Math.random() * 0.35),
          0.25 + Math.random() * 0.32,
          (Math.random() > 0.5 ? 1 : -1) * (0.80 + Math.random() * 0.35)
        ).normalize();
      const axisB = new THREE.Vector3(-axisA.z, 0.28, axisA.x).normalize();

      die.scale.setScalar(baseScale);

      return {
        dIdx,
        die,
        trails,
        startX,
        startY,
        startZ,
        endX,
        endZ,
        perpX,
        perpZ,
        curveAmt,
        useRimRicochet,
        rimSparkFired: false,
        bounceSegs,
        bounceEvents,
        rawTotalT,
        dur,
        hPow: swipeThrow ? 2.15 : style === 'low_skim' ? 2.4 : 1.65 + power * 0.45,
        faceValue: values[dIdx],
        targetQ,
        axisA,
        axisB,
        totalAngleA: Math.PI * 2 * Math.max(1, Math.round((swipeThrow ? 1.8 + swipeThrow.power * 3.8 : 3 + power * 2.2) * spinMult)),
        totalAngleB: Math.PI * 2 * Math.max(1, Math.round((swipeThrow ? 0.6 + swipeThrow.power * 1.8 : 1 + Math.random() * 2.2) * spinMult)),
        totalAngleY: (Math.random() > 0.5 ? 1 : -1) * Math.PI * 2 * (swipeThrow ? 0.4 + swipeThrow.power * 1.4 : 1.0 + Math.random() * 1.6) * spinMult,
        elapsed: -startDelay,
        t: 0,
        done: false,
        midSparkFired: false,
        trailHistory: [] as { pos: THREE.Vector3; quat: THREE.Quaternion }[],
        deflectOffset: new THREE.Vector3(),
        deflectVel: new THREE.Vector3(),
        deflectSpinAxis: new THREE.Vector3(0, 1, 0),
        deflectSpinTotal: 0,
        prevPos: new THREE.Vector3(startX, startY, startZ),
        currPos: new THREE.Vector3(startX, startY, startZ),
        realVel: new THREE.Vector3(),
      };
    });

    const axisY = new THREE.Vector3(0, 1, 0);
    const qA = new THREE.Quaternion();
    const qB = new THREE.Quaternion();
    const qY = new THREE.Quaternion();
    const qDeflect = new THREE.Quaternion();

    // Allow board rim-tap vibrations mid-roll to physically jolt, spin, and alter rolling dice
    // ONLY for dice currently in contact with (near) the vibrating board surface — never boosting airborne dice!
    let rimShakeCount = 0;
    this.onRollingDiceRimShake = (tapX: number, tapZ: number) => {
      if (rimShakeCount >= 5) return;
      const DIE_BOARD_CONTACT_Y = BOARD_TOP_Y + 0.58 + 0.28;
      let hitAny = false;
      for (const st of states) {
        if (st.elapsed < -0.15) continue;
        // Real Newtonian contact rule: a table knock cannot accelerate a die that is currently flying in mid-air!
        if (st.currPos.y > DIE_BOARD_CONTACT_Y || st.deflectVel.y > 0.8) continue;
        hitAny = true;
        const dx = st.currPos.x - tapX;
        const dz = st.currPos.z - tapZ;
        const dist = Math.hypot(dx, dz);
        const prox = THREE.MathUtils.clamp(1.22 - dist / 14.0, 0.35, 1.0);
        const inv = dist > 0.05 ? 1 / dist : 1;
        const nx = dist > 0.05 ? dx * inv : Math.cos(st.dIdx * 1.9 + rimShakeCount);
        const nz = dist > 0.05 ? dz * inv : Math.sin(st.dIdx * 1.9 + rimShakeCount);

        // Real physical bounce + sideways knock + extra spin from the table vibration!
        st.deflectVel.y = 4.0 + prox * 3.4 + Math.random() * 0.9;
        st.deflectVel.x += nx * (2.2 + prox * 2.5) + (Math.random() - 0.5) * 1.1;
        st.deflectVel.z += nz * (2.2 + prox * 2.5) + (Math.random() - 0.5) * 1.1;
        st.deflectSpinAxis.set(-nz + (Math.random() - 0.5) * 0.4, 0.45, nx + (Math.random() - 0.5) * 0.4).normalize();
        st.deflectSpinTotal += Math.PI * 2 * (1.1 + prox * 1.15);

        // Vibration genuinely perturbs the die's landed face (biasing toward a flipped face so shaking feels impactful!)
        let nextFace = Math.floor(Math.random() * 6) + 1;
        if (nextFace === st.faceValue && Math.random() < 0.8) {
          nextFace = ((st.faceValue + Math.floor(Math.random() * 5)) % 6) + 1;
        }
        st.faceValue = nextFace;
        st.targetQ = getDieTargetQuaternion(nextFace);

        // If the die was nearly settled, extend roll slightly so the player sees it bounce, flip & land on the new face!
        if (st.t > 0.56 || st.done) {
          st.done = false;
          st.dur = Math.max(st.dur, st.elapsed + 0.56);
        }

        this.spawnShockwave(new THREE.Vector3(st.currPos.x, BOARD_TOP_Y + 0.07, st.currPos.z), '#FFE066');
        this.spawnBurst(new THREE.Vector3(st.currPos.x, st.currPos.y + 0.2, st.currPos.z), '#FFF2B2', 6);
        callbacks?.onBounce?.(0, 0.85 * prox);
      }
      if (hitAny) rimShakeCount += 1;
    };

    return new Promise<number[]>((resolve) => {
      this.anims.push({
        update: (dt) => {
          const safeDt = Math.max(dt, 0.001);
          if (dieCollideCooldown > 0) dieCollideCooldown = Math.max(0, dieCollideCooldown - dt);

          // Step A: Advance each die's variable-bounce gravity trajectory + deflection physics
          for (const st of states) {
            if (st.done) continue;
            st.elapsed += dt;
            if (st.elapsed < 0) continue;

            st.prevPos.copy(st.currPos);
            st.t = Math.min(1, st.elapsed / st.dur);
            const t = st.t;

            const hEase = 1 - Math.pow(1 - t, st.hPow);
            const curveArc = Math.sin(hEase * Math.PI) * st.curveAmt;
            let baseX = THREE.MathUtils.lerp(st.startX, st.endX, hEase) + st.perpX * curveArc;
            let baseZ = THREE.MathUtils.lerp(st.startZ, st.endZ, hEase) + st.perpZ * curveArc;

            // Natural wooden rim bank-shot reflection for fast human swipes!
            if (st.useRimRicochet) {
              const fx = foldIntoBound(baseX, 4.28);
              const fz = foldIntoBound(baseZ, 4.28);
              baseX = fx.pos;
              baseZ = fz.pos;
              if ((fx.bounced || fz.bounced) && !st.rimSparkFired) {
                st.rimSparkFired = true;
                callbacks?.onBounce?.(0, 0.85);
                this.spawnBurst(new THREE.Vector3(baseX, BOARD_TOP_Y + 0.35, baseZ), '#FFE066', 5);
              }
            }

            // Evaluate exact gravity parabola for whichever bounce segment we're currently in
            let baseY = restY;
            for (let sIdx = 0; sIdx < st.bounceSegs.length; sIdx++) {
              const seg = st.bounceSegs[sIdx];
              if (t >= seg.tStart && t <= seg.tEnd) {
                const uReal = (t - seg.tStart) * st.rawTotalT;
                baseY = Math.max(restY, seg.yStart + seg.vyStart * uReal - 0.5 * gravity * uReal * uReal);
                if (sIdx === 0 && !st.midSparkFired && t > seg.tEnd * 0.45) {
                  st.midSparkFired = true;
                  this.spawnBurst(st.die.position.clone(), '#FFF4C2', 3);
                }
                break;
              }
            }

            // Fire dynamic bounce clacks & sparks at each exact wood contact!
            for (let bIdx = 0; bIdx < st.bounceEvents.length; bIdx++) {
              const ev = st.bounceEvents[bIdx];
              if (!ev.fired && t >= ev.tImpact) {
                ev.fired = true;
                callbacks?.onBounce?.(bIdx, ev.intensity);
                if (ev.intensity >= 0.48) {
                  this.spawnShockwave(new THREE.Vector3(st.currPos.x, BOARD_TOP_Y + 0.08, st.currPos.z), '#F2C97D');
                }
                if (bIdx === 0 && ev.intensity >= 0.65) {
                  this.spawnBurst(new THREE.Vector3(st.currPos.x, BOARD_TOP_Y + 0.25, st.currPos.z), '#FFE066', 7);
                }
              }
            }

            // Integrate deflection velocity with friction & gravity
            const friction = Math.exp(-3.4 * dt);
            st.deflectVel.x *= friction;
            st.deflectVel.z *= friction;
            st.deflectOffset.x += st.deflectVel.x * dt;
            st.deflectOffset.z += st.deflectVel.z * dt;

            if (st.deflectOffset.y > 0 || st.deflectVel.y > 0) {
              st.deflectVel.y -= 18.0 * dt;
              st.deflectOffset.y += st.deflectVel.y * dt;
              if (st.deflectOffset.y < 0) {
                st.deflectOffset.y = 0;
                st.deflectVel.y = Math.abs(st.deflectVel.y) > 1.2 ? -st.deflectVel.y * 0.42 : 0;
              }
            }

            let curX = baseX + st.deflectOffset.x;
            let curZ = baseZ + st.deflectOffset.z;
            const bound = 4.35;
            if (Math.abs(curX) > bound) {
              const clamped = Math.sign(curX) * bound;
              st.deflectOffset.x += clamped - curX;
              st.deflectVel.x *= -0.55;
              curX = clamped;
            }
            if (Math.abs(curZ) > bound) {
              const clamped = Math.sign(curZ) * bound;
              st.deflectOffset.z += clamped - curZ;
              st.deflectVel.z *= -0.55;
              curZ = clamped;
            }

            const yFade = t > 0.88 ? Math.max(0, (1 - t) / 0.12) : 1;
            const curY = baseY + st.deflectOffset.y * yFade;

            st.currPos.set(curX, curY, curZ);
            st.realVel.copy(st.currPos).sub(st.prevPos).divideScalar(safeDt);
          }

          // Step B: True 3D Elastic Die-to-Die Collision Physics across ALL pairs (supports 2..4 dice!)
          if (states.length >= 2) {
            for (let i = 0; i < states.length; i++) {
              for (let jIdx = i + 1; jIdx < states.length; jIdx++) {
                const a = states[i];
                const b = states[jIdx];
                if (a.elapsed < 0 || b.elapsed < 0) continue;
                const dx = b.currPos.x - a.currPos.x;
                const dy = b.currPos.y - a.currPos.y;
                const dz = b.currPos.z - a.currPos.z;
                const dist3D = Math.hypot(dx, dy, dz);

                if (dist3D < dieMinDist) {
                  const inv = dist3D > 0.001 ? 1 / dist3D : 1;
                  const nx = dist3D > 0.001 ? dx * inv : Math.cos((i + jIdx) * 1.3);
                  const ny = dist3D > 0.001 ? dy * inv : 0;
                  const nz = dist3D > 0.001 ? dz * inv : Math.sin((i + jIdx) * 1.3);

                  // 1. Symmetric rigid penetration separation so dice NEVER clip into each other!
                  const pen = (dieMinDist - dist3D) * 0.52;
                  a.deflectOffset.x -= nx * pen;
                  a.deflectOffset.z -= nz * pen;
                  b.deflectOffset.x += nx * pen;
                  b.deflectOffset.z += nz * pen;
                  if (ny > 0) {
                    b.deflectOffset.y += ny * pen;
                  } else {
                    a.deflectOffset.y += -ny * pen;
                  }
                  a.currPos.x -= nx * pen;
                  a.currPos.z -= nz * pen;
                  b.currPos.x += nx * pen;
                  b.currPos.z += nz * pen;

                  // 2. Elastic collision momentum exchange (equal masses, restitution e = 0.78)
                  const rvx = b.realVel.x - a.realVel.x;
                  const rvy = b.realVel.y - a.realVel.y;
                  const rvz = b.realVel.z - a.realVel.z;
                  const velAlongNormal = rvx * nx + rvy * ny + rvz * nz;

                  if (velAlongNormal < 0.8 && (a.t < 0.94 || b.t < 0.94)) {
                    const restitution = 0.78;
                    const impulseMag = Math.max(2.6, (-(1 + restitution) * Math.min(velAlongNormal, -1.2)) * 0.5);
                    const tScale = Math.max(0.35, 1 - Math.min(a.t, b.t) * 0.65);
                    const j = impulseMag * tScale;

                    a.deflectVel.x -= nx * j;
                    a.deflectVel.z -= nz * j;
                    b.deflectVel.x += nx * j;
                    b.deflectVel.z += nz * j;

                    // Upward pop component from oblique wooden corner impact!
                    const popY = Math.min(3.8, Math.abs(j) * 0.55 + 1.2);
                    a.deflectVel.y = Math.max(a.deflectVel.y, popY * (ny < 0 ? 1.15 : 0.75));
                    b.deflectVel.y = Math.max(b.deflectVel.y, popY * (ny > 0 ? 1.15 : 0.75));

                    // Opposite angular spin kick on both dice (converges smoothly to exact rolled face at t=1!)
                    const spinDir = new THREE.Vector3(-nz, 0.45, nx).normalize();
                    a.deflectSpinAxis.copy(spinDir);
                    b.deflectSpinAxis.copy(spinDir).negate();
                    a.deflectSpinTotal += Math.PI * 2 * 1.2;
                    b.deflectSpinTotal += Math.PI * 2 * 1.2;

                    if (dieCollideCooldown <= 0) {
                      dieCollideCooldown = 0.18;
                      const mid = new THREE.Vector3(
                        (a.currPos.x + b.currPos.x) * 0.5,
                        (a.currPos.y + b.currPos.y) * 0.5,
                        (a.currPos.z + b.currPos.z) * 0.5
                      );
                      this.spawnBurst(mid, '#FFFFFF', 7);
                      this.spawnShockwave(new THREE.Vector3(mid.x, BOARD_TOP_Y + 0.07, mid.z), '#FFF2C6');
                      callbacks?.onDiceCollide?.(Math.min(1.4, impulseMag / 4.2));
                    }
                  }
                }
              }
            }
          }

          // Step C: Accurate Rigid Die-Pin Collision (Pins ALWAYS stay on their own squares; Die gets pushed out!)
          let allDone = true;
          for (const st of states) {
            if (st.done) continue;
            if (st.elapsed < 0) {
              allDone = false;
              continue;
            }
            const t = st.t;

            // Iterative rigid penetration separation so the rolling die NEVER clips through any stationary pin!
            if (t > 0.06) {
              for (let iter = 0; iter < 3; iter++) {
                for (const tv of this.tokenVisuals.values()) {
                  if (tv.isAnimating) continue;
                  const px = tv.basePos.x;
                  const pz = tv.basePos.z;
                  const dx = st.currPos.x - px;
                  const dz = st.currPos.z - pz;
                  const distXZ = Math.hypot(dx, dz);

                  if (distXZ < DIE_PIN_MIN_DIST && st.currPos.y < PIN_COLLIDE_TOP_Y) {
                    const inv = distXZ > 0.001 ? 1 / distXZ : 1;
                    const nx = distXZ > 0.001 ? dx * inv : Math.cos(tv.tokenIndex * 1.7 + st.dIdx);
                    const nz = distXZ > 0.001 ? dz * inv : Math.sin(tv.tokenIndex * 1.7 + st.dIdx);
                    const pen = DIE_PIN_MIN_DIST - distXZ + 0.015;

                    // Push ONLY the die out of the pin's footprint (pin stays firmly on its square!)
                    st.deflectOffset.x += nx * pen;
                    st.deflectOffset.z += nz * pen;
                    st.currPos.x += nx * pen;
                    st.currPos.z += nz * pen;

                    // Elastic bounce of the die off the stationary pin
                    if (iter === 0 && t < 0.96) {
                      const vn = st.realVel.x * nx + st.realVel.z * nz;
                      const bounceSpd = Math.max(2.4, Math.min(6.0, -vn * 0.78 + 1.8)) * Math.max(0.32, 1 - t * 0.65);
                      if (vn < 0.8) {
                        st.deflectVel.x += nx * bounceSpd;
                        st.deflectVel.z += nz * bounceSpd;
                        // If falling onto top of a pin, bounce upward off its head while sliding off
                        if (distXZ < 0.52 && st.currPos.y > BOARD_TOP_Y + 1.0) {
                          st.deflectVel.y = Math.max(st.deflectVel.y, 3.2 * Math.max(0.35, 1 - t * 0.6));
                        }
                      }

                      if (tv.reactCooldown <= 0) {
                        // Gentle in-place recoil wobble on the pin (zero displacement off its square!)
                        tv.hitWobble = 0.52;
                        tv.hitDirX = -nx;
                        tv.hitDirZ = -nz;
                        tv.reactCooldown = 0.45;
                        st.deflectSpinAxis.set(-nz, 0.35, nx).normalize();
                        st.deflectSpinTotal += Math.PI * 2 * 0.9;

                        this.spawnShockwave(new THREE.Vector3(px, BOARD_TOP_Y + 0.08, pz), '#FFE066');
                        this.spawnBurst(
                          new THREE.Vector3((px + st.currPos.x) * 0.5, BOARD_TOP_Y + 0.75, (pz + st.currPos.z) * 0.5),
                          '#FFE066',
                          6
                        );
                        if (deflectSoundCount < 2) {
                          deflectSoundCount += 1;
                          callbacks?.onPinDeflect?.(tv.characterId);
                        }
                      }
                    }
                  }
                }
              }
            }

            const curX = st.currPos.x;
            const curY = st.currPos.y;
            const curZ = st.currPos.z;
            st.die.position.set(curX, curY, curZ);

            // Smooth decelerating quaternion convergence into exact targetQ
            const rotRemainA = Math.pow(1 - t, 1.75);
            const rotRemainB = Math.pow(1 - t, 2.05);
            const rotRemainY = Math.pow(1 - t, 1.9);
            const rotRemainDef = Math.pow(1 - t, 1.6);
            qA.setFromAxisAngle(st.axisA, st.totalAngleA * rotRemainA);
            qB.setFromAxisAngle(st.axisB, st.totalAngleB * rotRemainB);
            qY.setFromAxisAngle(axisY, st.totalAngleY * rotRemainY);
            st.die.quaternion.copy(st.targetQ).premultiply(qY).premultiply(qB).premultiply(qA);
            if (st.deflectSpinTotal > 0.01) {
              qDeflect.setFromAxisAngle(st.deflectSpinAxis, st.deflectSpinTotal * rotRemainDef);
              st.die.quaternion.premultiply(qDeflect);
            }

            // Motion-blur ghost trails (skipped in Lite Mode for max low-spec FPS)
            const showTrail = !this.liteMode && t < 0.74;
            if (showTrail) {
              st.trailHistory.unshift({ pos: st.die.position.clone(), quat: st.die.quaternion.clone() });
              if (st.trailHistory.length > 4) st.trailHistory.pop();
            }
            st.trails.forEach((ghost, idx) => {
              const snap = showTrail ? st.trailHistory[idx + 1] : undefined;
              if (showTrail && snap) {
                ghost.visible = true;
                ghost.scale.setScalar(baseScale * 0.98);
                ghost.position.copy(snap.pos);
                ghost.quaternion.copy(snap.quat);
              } else {
                ghost.visible = false;
              }
            });

            let bDist = 1;
            for (const ev of st.bounceEvents) {
              const d = Math.abs(t - ev.tImpact) / Math.max(0.35, ev.intensity);
              if (d < bDist) bDist = d;
            }
            const impact = Math.max(0, 1 - bDist / 0.035);
            const sq = 1 - impact * 0.08;
            st.die.scale.set(baseScale / Math.sqrt(sq), baseScale * sq, baseScale / Math.sqrt(sq));

            if (t >= 1) {
              st.done = true;
              // Check if the die has clean room to settle right here, or if it's trapped against a pin!
              if (this.isDieSpotClear(curX, curZ, st.dIdx)) {
                st.currPos.set(curX, restY, curZ);
                st.die.position.set(curX, restY, curZ);
              } else {
                const localResolved = this.resolveDieOverlaps(curX, curZ, st.dIdx);
                const localDist = Math.hypot(localResolved.x - curX, localResolved.z - curZ);
                if (localDist < 0.45 && this.isDieSpotClear(localResolved.x, localResolved.z, st.dIdx)) {
                  // Tiny sub-cell nudge clears cleanly
                  st.currPos.set(localResolved.x, restY, localResolved.z);
                  st.die.position.set(localResolved.x, restY, localResolved.z);
                } else {
                  // Trapped overlapping pin(s) -> leave at current spot for the cute lift-and-place animation!
                  st.currPos.set(curX, restY, curZ);
                  st.die.position.set(curX, restY, curZ);
                }
              }
              st.die.quaternion.copy(st.targetQ);
              st.die.scale.setScalar(baseScale);
              st.trails.forEach((g) => (g.visible = false));
            } else {
              allDone = false;
            }
          }

          if (allDone) {
            // If any die ended up trapped overlapping a pin (no space to slide), have that character lift & move it!
            const liftJobs: Promise<void>[] = [];
            const reserved: { x: number; z: number; minDist: number }[] = [];
            for (const st of states) {
              const px = st.die.position.x;
              const pz = st.die.position.z;
              if (!this.isDieSpotClear(px, pz, st.dIdx, reserved)) {
                const carrier = this.findNearestPinTo(px, pz);
                const clearSpot = this.findGuaranteedClearSpot(px, pz, st.dIdx, reserved);
                reserved.push({ x: clearSpot.x, z: clearSpot.z, minDist: DIE_DIE_MIN_DIST + 0.08 });
                if (carrier) {
                  liftJobs.push(
                    this.liftAndPlaceDie(st.dIdx, carrier, clearSpot, speedMult, callbacks?.onDieLift)
                  );
                } else {
                  st.die.position.set(clearSpot.x, restY, clearSpot.z);
                }
              }
            }
            const finalValues = states.map((s) => s.faceValue);
            this.onRollingDiceRimShake = null;
            if (liftJobs.length > 0) {
              Promise.all(liftJobs).then(() => {
                this.isDiceAnimating = false;
                resolve(finalValues);
              });
            } else {
              this.isDiceAnimating = false;
              resolve(finalValues);
            }
            return true;
          }
          return false;
        },
      });
    });
  }

  /** Returns true iff (x, z) is 100% clear of all stationary pins, extraObstacles, and the other visible die */
  private isDieSpotClear(
    x: number,
    z: number,
    selfDieIdx: number,
    extraObstacles: { x: number; z: number; minDist: number }[] = []
  ): boolean {
    for (const tv of this.tokenVisuals.values()) {
      if (tv.isAnimating) continue;
      if (Math.hypot(x - tv.basePos.x, z - tv.basePos.z) < DIE_PIN_MIN_DIST - 0.02) {
        return false;
      }
    }
    for (const ob of extraObstacles) {
      if (Math.hypot(x - ob.x, z - ob.z) < ob.minDist - 0.02) {
        return false;
      }
    }
    for (let oIdx = 0; oIdx < this.dieObjs.length; oIdx++) {
      if (oIdx === selfDieIdx) continue;
      const other = this.dieObjs[oIdx];
      if (other && other.visible) {
        if (Math.hypot(x - other.position.x, z - other.position.z) < DIE_DIE_MIN_DIST - 0.02) {
          return false;
        }
      }
    }
    return true;
  }

  /** Check whether a straight horizontal slide from (x0,z0) to (x1,z1) avoids passing through any stationary pin */
  private isSlidePathClear(x0: number, z0: number, x1: number, z1: number): boolean {
    const steps = 4;
    for (let i = 1; i <= steps; i++) {
      const f = i / steps;
      const sx = x0 + (x1 - x0) * f;
      const sz = z0 + (z1 - z0) * f;
      for (const tv of this.tokenVisuals.values()) {
        if (tv.isAnimating) continue;
        // Ignore pins that were already right next to the start point; block colliding into OTHER pins along the path
        const startDist = Math.hypot(x0 - tv.basePos.x, z0 - tv.basePos.z);
        if (startDist < DIE_PIN_MIN_DIST) continue;
        if (Math.hypot(sx - tv.basePos.x, sz - tv.basePos.z) < DIE_PIN_MIN_DIST - 0.06) {
          return false;
        }
      }
    }
    return true;
  }

  private findNearestPinTo(x: number, z: number): TokenVisual | null {
    let best: TokenVisual | null = null;
    let bestD = Infinity;
    for (const tv of this.tokenVisuals.values()) {
      const px = tv.isAnimating ? tv.root.position.x : tv.basePos.x;
      const pz = tv.isAnimating ? tv.root.position.z : tv.basePos.z;
      const d = Math.hypot(x - px, z - pz);
      if (d < bestD) {
        bestD = d;
        best = tv;
      }
    }
    return best;
  }

  /**
   * Global concentric-ring + tabletop open-space finder that GUARANTEES a 100% collision-free spot
   * even when the center of the board is densely packed with pins and two dice!
   */
  private findGuaranteedClearSpot(
    fromX: number,
    fromZ: number,
    selfDieIdx: number,
    extraObstacles: { x: number; z: number; minDist: number }[] = []
  ): { x: number; z: number } {
    const paddedExtra = extraObstacles.map((ob) => ({ ...ob, minDist: ob.minDist + 0.06 }));
    let bestSpot: { x: number; z: number } | null = null;
    let bestScore = Infinity;

    // 1. Concentric rings expanding outward from the die's current position
    const radii = [1.25, 1.8, 2.4, 3.1, 3.9, 4.8, 5.8];
    const angleSteps = 16;
    for (const r of radii) {
      for (let i = 0; i < angleSteps; i++) {
        const ang = (i / angleSteps) * Math.PI * 2 + 0.19;
        const cx = THREE.MathUtils.clamp(fromX + Math.cos(ang) * r, -5.8, 5.8);
        const cz = THREE.MathUtils.clamp(fromZ + Math.sin(ang) * r, -5.8, 5.8);
        if (this.isDieSpotClear(cx, cz, selfDieIdx, paddedExtra)) {
          const distFromOrigin = Math.hypot(cx - fromX, cz - fromZ);
          const edgePenalty = Math.max(0, Math.max(Math.abs(cx), Math.abs(cz)) - BOARD_DIE_BOUND) * 3.5;
          const centerBias = Math.hypot(cx, cz) * 0.18;
          const score = distFromOrigin + edgePenalty + centerBias;
          if (score < bestScore) {
            bestScore = score;
            bestSpot = { x: cx, z: cz };
          }
        }
      }
      if (bestSpot) return bestSpot;
    }

    // 2. Fallback coarse grid scan across the entire board & table margin
    for (let gx = -5.6; gx <= 5.6; gx += 0.8) {
      for (let gz = -5.6; gz <= 5.6; gz += 0.8) {
        if (this.isDieSpotClear(gx, gz, selfDieIdx, paddedExtra)) {
          const score = Math.hypot(gx - fromX, gz - fromZ) + Math.hypot(gx, gz) * 0.15;
          if (score < bestScore) {
            bestScore = score;
            bestSpot = { x: gx, z: gz };
          }
        }
      }
    }
    if (bestSpot) return bestSpot;

    // Ultimate safe fallback at open outer corner margins (distinct per die 0..3)
    const fallbacks = [
      { x: -5.8, z: 0 },
      { x: 5.8, z: 0 },
      { x: 0, z: -5.8 },
      { x: 0, z: 5.8 },
    ];
    return fallbacks[selfDieIdx % fallbacks.length];
  }

  /**
   * Cute animation where a character pin lifts a trapped/blocking wooden die straight overhead
   * and sets it cleanly into an open space — WITHOUT rotating the die so the rolled pips stay upright!
   */
  private liftAndPlaceDie(
    dIdx: number,
    carrier: TokenVisual,
    target: { x: number; z: number },
    speedMult: number,
    onLift?: (charId: CharacterId, setDownDelay: number) => void
  ): Promise<void> {
    const die = this.dieObjs[dIdx];
    if (!die || !die.visible) return Promise.resolve();
    if (this.dieKickAnimating[dIdx]) return Promise.resolve();
    this.dieKickAnimating[dIdx] = true;

    const startPos = die.position.clone();
    const restY = BOARD_TOP_Y + 0.58;
    const baseScale = die.scale.x;
    // Lock die quaternion strictly so the rolled top face NEVER rotates!
    const lockedQ = die.quaternion.clone();

    const spd = Math.max(0.85, Math.min(1.4, speedMult));
    const dur = 0.56 / spd;
    onLift?.(carrier.characterId, dur * 0.86);

    const pinX = carrier.isAnimating ? carrier.root.position.x : carrier.basePos.x;
    const pinZ = carrier.isAnimating ? carrier.root.position.z : carrier.basePos.z;
    const liftHeadX = THREE.MathUtils.lerp(startPos.x, pinX, 0.35);
    const liftHeadZ = THREE.MathUtils.lerp(startPos.z, pinZ, 0.35);
    const liftTopY = BOARD_TOP_Y + 2.15;
    const peakArcY = BOARD_TOP_Y + 2.48;

    const canAnimatePin = !carrier.isAnimating && !carrier.isThrowingPose;
    const origYaw = carrier.model.rotation.y;
    const toTargetYaw = Math.atan2(target.x - pinX, target.z - pinZ);
    if (canAnimatePin) carrier.isThrowingPose = true;

    let t = 0;
    return new Promise<void>((resolve) => {
      this.anims.push({
        update: (dt) => {
          t = Math.min(1, t + dt / dur);
          die.quaternion.copy(lockedQ);

          if (t < 0.28) {
            // Phase 1: Character squats & hoists the die overhead ("yoisho!")
            const p = t / 0.28;
            const ease = 1 - Math.pow(1 - p, 2.4);
            die.position.x = THREE.MathUtils.lerp(startPos.x, liftHeadX, ease);
            die.position.z = THREE.MathUtils.lerp(startPos.z, liftHeadZ, ease);
            die.position.y = THREE.MathUtils.lerp(startPos.y, liftTopY, ease);

            if (canAnimatePin && !carrier.isAnimating) {
              const squatThenStretch = p < 0.35 ? 1 - 0.14 * Math.sin((p / 0.35) * Math.PI) : 1 + 0.15 * Math.sin(((p - 0.35) / 0.65) * Math.PI);
              const sxz = 1 / Math.sqrt(squatThenStretch);
              carrier.model.scale.set(
                PIN_SCALE * carrier.targetScale * sxz,
                PIN_SCALE * carrier.targetScale * squatThenStretch,
                PIN_SCALE * carrier.targetScale * sxz
              );
              carrier.root.position.y = carrier.basePos.y + Math.max(0, (p - 0.35) / 0.65) * 0.24;
              carrier.model.rotation.y = THREE.MathUtils.lerp(origYaw, toTargetYaw, ease * 0.5);
            }
          } else if (t < 0.74) {
            // Phase 2: Carry/arc overhead across any surrounding pins straight above the open spot!
            const p = (t - 0.28) / 0.46;
            const hEase = p * p * (3 - 2 * p);
            die.position.x = THREE.MathUtils.lerp(liftHeadX, target.x, hEase);
            die.position.z = THREE.MathUtils.lerp(liftHeadZ, target.z, hEase);
            die.position.y = liftTopY + 4 * p * (1 - p) * (peakArcY - liftTopY);

            if (canAnimatePin && !carrier.isAnimating) {
              carrier.model.rotation.y = THREE.MathUtils.lerp(origYaw, toTargetYaw, 0.5 + hEase * 0.5);
              carrier.model.rotation.x = Math.sin(p * Math.PI) * 0.24;
              carrier.root.position.y = carrier.basePos.y + (1 - p) * 0.24;
            }
          } else {
            // Phase 3: Lower gently onto the open board space!
            const p = (t - 0.74) / 0.26;
            const dropEase = p * p;
            die.position.x = target.x;
            die.position.z = target.z;
            die.position.y = THREE.MathUtils.lerp(liftTopY, restY, dropEase);

            if (canAnimatePin && !carrier.isAnimating) {
              carrier.model.rotation.x = 0;
              carrier.model.rotation.y = THREE.MathUtils.lerp(toTargetYaw, carrier.facingYaw, p);
              carrier.root.position.y = carrier.basePos.y;
              carrier.model.scale.setScalar(PIN_SCALE * carrier.targetScale);
            }
          }

          if (t >= 1) {
            die.position.set(target.x, restY, target.z);
            die.quaternion.copy(lockedQ);
            die.scale.setScalar(baseScale);
            this.dieKickAnimating[dIdx] = false;
            this.spawnShockwave(new THREE.Vector3(target.x, BOARD_TOP_Y + 0.06, target.z), '#F2C97D');
            if (canAnimatePin) {
              carrier.isThrowingPose = false;
              if (!carrier.isAnimating) {
                carrier.root.position.y = carrier.basePos.y;
                carrier.model.rotation.set(0, carrier.facingYaw, 0);
                carrier.model.scale.setScalar(PIN_SCALE * carrier.targetScale);
              }
            }
            resolve();
            return true;
          }
          return false;
        },
      });
    });
  }

  /**
   * Multi-pass rigid separation solver ensuring a die's (x, z) NEVER overlaps any stationary pin,
   * any extra forbidden points (e.g., moving pin path cells), or the other visible die!
   */
  private resolveDieOverlaps(
    initX: number,
    initZ: number,
    selfDieIdx: number,
    extraObstacles: { x: number; z: number; minDist: number }[] = []
  ): { x: number; z: number } {
    let x = THREE.MathUtils.clamp(initX, -BOARD_DIE_BOUND, BOARD_DIE_BOUND);
    let z = THREE.MathUtils.clamp(initZ, -BOARD_DIE_BOUND, BOARD_DIE_BOUND);

    for (let iter = 0; iter < 12; iter++) {
      let moved = false;

      for (const tv of this.tokenVisuals.values()) {
        if (tv.isAnimating) continue;
        const dx = x - tv.basePos.x;
        const dz = z - tv.basePos.z;
        const d = Math.hypot(dx, dz);
        if (d < DIE_PIN_MIN_DIST) {
          const push = DIE_PIN_MIN_DIST - d + 0.02;
          const ang = d > 0.001 ? Math.atan2(dz, dx) : tv.tokenIndex * 1.5 + selfDieIdx;
          x += Math.cos(ang) * push;
          z += Math.sin(ang) * push;
          moved = true;
        }
      }

      for (const ob of extraObstacles) {
        const dx = x - ob.x;
        const dz = z - ob.z;
        const d = Math.hypot(dx, dz);
        if (d < ob.minDist) {
          const push = ob.minDist - d + 0.02;
          const ang = d > 0.001 ? Math.atan2(dz, dx) : 0.9;
          x += Math.cos(ang) * push;
          z += Math.sin(ang) * push;
          moved = true;
        }
      }

      for (let oIdx = 0; oIdx < this.dieObjs.length; oIdx++) {
        if (oIdx === selfDieIdx) continue;
        const other = this.dieObjs[oIdx];
        if (other && other.visible) {
          const dx = x - other.position.x;
          const dz = z - other.position.z;
          const d = Math.hypot(dx, dz);
          if (d < DIE_DIE_MIN_DIST) {
            const push = DIE_DIE_MIN_DIST - d + 0.02;
            const ang = d > 0.001 ? Math.atan2(dz, dx) : 0.7 + oIdx * 1.1;
            x += Math.cos(ang) * push;
            z += Math.sin(ang) * push;
            moved = true;
          }
        }
      }

      const cx = THREE.MathUtils.clamp(x, -BOARD_DIE_BOUND, BOARD_DIE_BOUND);
      const cz = THREE.MathUtils.clamp(z, -BOARD_DIE_BOUND, BOARD_DIE_BOUND);
      if (cx !== x || cz !== z) {
        x = cx;
        z = cz;
        moved = true;
      }
      if (!moved) break;
    }

    return { x, z };
  }

  /**
   * Smoothly slides a blocking wooden die aside along the board surface WITHOUT rotating or flipping it!
   * If no clear horizontal slide space exists (surrounded by pins/dice), the character lifts the die overhead
   * and places it gently into a guaranteed open space — still without rotating the die!
   */
  private nudgeDieOutOfWay(
    dIdx: number,
    fromPinPos: THREE.Vector3,
    moveDirX: number,
    moveDirZ: number,
    speedMult: number,
    avoidCells: THREE.Vector3[] = [],
    onNudge?: () => void,
    carrierPin?: TokenVisual,
    onLift?: (charId: CharacterId, setDownDelay: number) => void
  ) {
    const die = this.dieObjs[dIdx];
    if (!die || !die.visible || this.dieKickAnimating[dIdx]) return;

    const startPos = die.position.clone();
    const restY = BOARD_TOP_Y + 0.58;
    const baseScale = die.scale.x;
    // Lock quaternion strictly: NEVER rotate or tumble the die when pushed aside!
    const lockedQ = die.quaternion.clone();

    const len = Math.hypot(moveDirX, moveDirZ);
    const baseAngle = len > 0.01 ? Math.atan2(moveDirZ, moveDirX) : Math.atan2(startPos.z - fromPinPos.z, startPos.x - fromPinPos.x);

    const extraObstacles = [
      { x: fromPinPos.x, z: fromPinPos.z, minDist: DIE_PIN_MIN_DIST + 0.05 },
      ...avoidCells.map((p) => ({ x: p.x, z: p.z, minDist: DIE_PIN_MIN_DIST + 0.06 })),
    ];

    // Evaluate nearby sideways/outward slide spots that are BOTH collision-free AND have a clear slide path!
    const candAngles = [
      baseAngle + Math.PI * 0.5,
      baseAngle - Math.PI * 0.5,
      baseAngle + Math.PI * 0.35,
      baseAngle - Math.PI * 0.35,
      baseAngle + Math.PI * 0.72,
      baseAngle - Math.PI * 0.72,
      baseAngle,
      baseAngle + Math.PI,
    ];
    let bestTarget: THREE.Vector3 | null = null;
    let bestScore = Infinity;

    for (const dist of [1.28, 1.65, 2.05]) {
      for (const ang of candAngles) {
        const rawX = THREE.MathUtils.clamp(startPos.x + Math.cos(ang) * dist, -BOARD_DIE_BOUND, BOARD_DIE_BOUND);
        const rawZ = THREE.MathUtils.clamp(startPos.z + Math.sin(ang) * dist, -BOARD_DIE_BOUND, BOARD_DIE_BOUND);
        const resolved = this.resolveDieOverlaps(rawX, rawZ, dIdx, extraObstacles);

        if (!this.isDieSpotClear(resolved.x, resolved.z, dIdx, extraObstacles)) continue;
        if (!this.isSlidePathClear(startPos.x, startPos.z, resolved.x, resolved.z)) continue;

        const score =
          Math.hypot(resolved.x - startPos.x, resolved.z - startPos.z) * 0.65 +
          Math.hypot(resolved.x, resolved.z) * 0.22;
        if (score < bestScore) {
          bestScore = score;
          bestTarget = new THREE.Vector3(resolved.x, restY, resolved.z);
        }
      }
    }

    // No clear horizontal slide space -> Character lifts the die up & sets it in a guaranteed open spot!
    if (!bestTarget) {
      const clearSpot = this.findGuaranteedClearSpot(startPos.x, startPos.z, dIdx, extraObstacles);
      const lifter = carrierPin ?? this.findNearestPinTo(startPos.x, startPos.z);
      if (lifter) {
        void this.liftAndPlaceDie(dIdx, lifter, clearSpot, speedMult, onLift);
      } else {
        die.position.set(clearSpot.x, restY, clearSpot.z);
        die.quaternion.copy(lockedQ);
      }
      return;
    }

    this.dieKickAnimating[dIdx] = true;
    onNudge?.();

    const slideTarget = bestTarget;
    const dur = 0.24 / Math.max(0.85, Math.min(1.45, speedMult));
    let t = 0;

    this.anims.push({
      update: (dt) => {
        t = Math.min(1, t + dt / dur);
        const hEase = 1 - Math.pow(1 - t, 2.6);
        die.position.x = THREE.MathUtils.lerp(startPos.x, slideTarget.x, hEase);
        die.position.z = THREE.MathUtils.lerp(startPos.z, slideTarget.z, hEase);
        // Stay smoothly grounded on the wooden surface (no flying arc, no rotation!)
        die.position.y = restY;
        die.quaternion.copy(lockedQ);

        // Smooth chain-nudge (also without rotation!) if this sliding die touches any other visible die
        for (let otherIdx = 0; otherIdx < this.dieObjs.length; otherIdx++) {
          if (otherIdx === dIdx) continue;
          const other = this.dieObjs[otherIdx];
          if (other && other.visible && !this.dieKickAnimating[otherIdx] && t > 0.1) {
            const dist = Math.hypot(die.position.x - other.position.x, die.position.z - other.position.z);
            if (dist < DIE_DIE_MIN_DIST) {
              this.nudgeDieOutOfWay(
                otherIdx,
                die.position,
                other.position.x - die.position.x,
                other.position.z - die.position.z,
                speedMult,
                avoidCells,
                onNudge,
                carrierPin,
                onLift
              );
            }
          }
        }

        if (t >= 1) {
          die.position.set(slideTarget.x, restY, slideTarget.z);
          die.quaternion.copy(lockedQ);
          die.scale.setScalar(baseScale);
          this.dieKickAnimating[dIdx] = false;
          return true;
        }
        return false;
      },
    });
  }

  /** Cute elastic head-squish bounce when another passing pin steps on this pin's head! */
  private animateHeadStompSquish(victim: TokenVisual, speedMult: number) {
    if (victim.isAnimating) return;
    const dur = 0.36 / Math.max(0.85, Math.min(1.4, speedMult));
    let elapsed = 0;
    this.spawnBurst(
      new THREE.Vector3(victim.basePos.x, BOARD_TOP_Y + 1.02, victim.basePos.z),
      '#FFE066',
      7
    );
    this.anims.push({
      update: (dt) => {
        if (victim.isAnimating) return true;
        elapsed += dt;
        const p = Math.min(1, elapsed / dur);
        // Immediate flat squish -> elastic springy rebound back to 1.0!
        const sy =
          p < 0.25
            ? THREE.MathUtils.lerp(1.0, 0.54, p / 0.25)
            : 1.0 - Math.exp(-(p - 0.25) * 6.0) * 0.46 * Math.cos(((p - 0.25) / 0.75) * Math.PI * 2.2);
        const safeSy = Math.max(0.5, sy);
        const sxz = 1 / Math.sqrt(safeSy);
        const sc = PIN_SCALE * victim.targetScale;
        victim.model.scale.set(sc * sxz, sc * safeSy, sc * sxz);
        if (p >= 1) {
          victim.model.scale.setScalar(sc);
          return true;
        }
        return false;
      },
    });
  }

  /**
   * Single continuous frame-accurate step-by-step hop animation:
   * - Stepping over an occupied intermediate cell hops onto & squishes that pin's head!
   * - Final-step capture triggers physical body-contact knockback BEFORE the two pins ever overlap!
   * - Gently slides (or lifts) blocking dice without rotating them!
   */
  public async animateTokenMove(
    tokenId: string,
    seatIndex: number,
    tokenIndex: number,
    pathProgresses: number[],
    isDeploy: boolean,
    speedMult: number,
    callbacks: {
      onCountCue?: (stepIdx: number) => void;
      onLand?: (stepIdx: number) => void;
      onDieKick?: () => void;
      onDieLift?: (charId: CharacterId, setDownDelay: number) => void;
      onHeadStomp?: (charId: CharacterId) => void;
      onCaptureImpact?: (impactDirX: number, impactDirZ: number) => void;
    },
    captureTargetIds: string[] = [],
    ignoreStompTokenIds: string[] = []
  ): Promise<void> {
    const tv = this.tokenVisuals.get(tokenId);
    if (!tv || pathProgresses.length === 0) return;
    tv.isAnimating = true;
    tv.isInBase = false;
    tv.ringMesh.visible = false;

    const captureSet = new Set(captureTargetIds);
    const ignoreStompSet = new Set(ignoreStompTokenIds);

    // Precompute world waypoints AND detect intermediate occupied cells for cute head-stomp leaps!
    const waypoints: THREE.Vector3[] = [tv.root.position.clone()];
    const stompedPinsPerStep: TokenVisual[][] = [];
    for (let i = 0; i < pathProgresses.length; i++) {
      const nextP = pathProgresses[i];
      const [nr, nc] = getTokenBoardRC(this.boardType, seatIndex, tokenIndex, nextP);
      const [nx, nz] = this.rcToXZ(nr, nc);
      const isIntermediate = i < pathProgresses.length - 1;

      const occupying: TokenVisual[] = [];
      if (isIntermediate) {
        for (const other of this.tokenVisuals.values()) {
          if (
            other.tokenId === tokenId ||
            other.isAnimating ||
            captureSet.has(other.tokenId) ||
            ignoreStompSet.has(other.tokenId)
          ) {
            continue;
          }
          if (Math.hypot(other.basePos.x - nx, other.basePos.z - nz) < 0.62) {
            occupying.push(other);
          }
        }
      }
      stompedPinsPerStep.push(occupying);
      // Land squarely on top of the occupying pin's head when jumping over it!
      const wpY = occupying.length > 0 ? BOARD_TOP_Y + 1.06 : BOARD_TOP_Y + 0.025;
      waypoints.push(new THREE.Vector3(nx, wpY, nz));
    }

    const longPaceBoost = pathProgresses.length >= 7 ? 0.82 : 1.0;
    const spd = Math.max(0.85, Math.min(1.6, speedMult));
    const hopDur = ((isDeploy ? 0.34 : 0.22) * longPaceBoost) / spd;
    const pauseDur = ((isDeploy ? 0.05 : 0.11) * longPaceBoost) / spd;
    const stepTotal = hopDur + pauseDur;
    const baseArcH = isDeploy ? 2.15 : 0.82;

    await new Promise<void>((resolve) => {
      let stepIdx = 0;
      let stepElapsed = 0;
      let landFired = false;
      let captureImpactFired = false;
      let hitStopRemain = 0;
      let lastMoveYaw = tv.model.rotation.y;

      // Immediately face the first destination waypoint before taking off!
      if (waypoints.length >= 2) {
        const initDx = waypoints[1].x - waypoints[0].x;
        const initDz = waypoints[1].z - waypoints[0].z;
        if (Math.hypot(initDx, initDz) > 0.04) {
          lastMoveYaw = Math.atan2(initDx, initDz);
          tv.model.rotation.y = lastMoveYaw;
        }
      }

      this.anims.push({
        update: (dt) => {
          // Crisp physical hit-stop pause on shoulder-tackle impact!
          if (hitStopRemain > 0) {
            hitStopRemain -= dt;
            return false;
          }

          stepElapsed += dt;

          const fromPos = waypoints[stepIdx];
          const toPos = waypoints[stepIdx + 1];
          const dx = toPos.x - fromPos.x;
          const dz = toPos.z - fromPos.z;
          const stepDist = Math.hypot(dx, dz);
          if (stepDist > 0.04) {
            const desiredYaw = Math.atan2(dx, dz);
            lastMoveYaw = desiredYaw;
            let diff = desiredYaw - tv.model.rotation.y;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            tv.model.rotation.y += diff * Math.min(1, dt * 26);
          }

          const isFinalCaptureStep = stepIdx === pathProgresses.length - 1 && captureTargetIds.length > 0;
          const stompTargets = stompedPinsPerStep[stepIdx] ?? [];
          const stepArcH = stompTargets.length > 0 ? Math.max(baseArcH, 1.15) : baseArcH;

          if (stepElapsed < hopDur) {
            const p = stepElapsed / hopDur;
            tv.root.position.x = THREE.MathUtils.lerp(fromPos.x, toPos.x, p);
            tv.root.position.z = THREE.MathUtils.lerp(fromPos.z, toPos.z, p);
            tv.root.position.y = THREE.MathUtils.lerp(fromPos.y, toPos.y, p) + 4 * p * (1 - p) * stepArcH;

            // Physical body-to-body collision capture: blast the opponent BEFORE overlapping!
            if (isFinalCaptureStep && !captureImpactFired) {
              const pContact = THREE.MathUtils.clamp(1 - 0.78 / Math.max(0.85, stepDist), 0.28, 0.68);
              // Lean eagerly forward like a playful body-check as we close in
              tv.model.rotation.x = 0.28 * Math.min(1, p / Math.max(0.05, pContact));

              if (p >= pContact) {
                captureImpactFired = true;
                const inv = stepDist > 0.01 ? 1 / stepDist : 1;
                const dirX = stepDist > 0.01 ? dx * inv : 1;
                const dirZ = stepDist > 0.01 ? dz * inv : 0;
                // Spawn collision impact burst right at the physical boundary between the two pins!
                const hitPoint = new THREE.Vector3(
                  (tv.root.position.x + toPos.x) * 0.5,
                  BOARD_TOP_Y + 0.55,
                  (tv.root.position.z + toPos.z) * 0.5
                );
                this.spawnShockwave(new THREE.Vector3(hitPoint.x, BOARD_TOP_Y + 0.09, hitPoint.z), '#FF922B');
                this.spawnBurst(hitPoint, '#FFE066', 14);
                callbacks.onCaptureImpact?.(dirX, dirZ);
                // Tiny 55ms physical impact hit-stop recoil on attacker!
                hitStopRemain = 0.055;
                tv.model.scale.set(PIN_SCALE * 1.14, PIN_SCALE * 0.84, PIN_SCALE * 1.14);
                tv.model.rotation.x = -0.18;
                return false;
              }
            } else {
              // Subtle joyful forward lean into the direction of travel during each hop!
              tv.model.rotation.x = Math.sin(p * Math.PI) * 0.16;
            }

            // Check if any wooden die is blocking this step's path or landing cell -> gently slide aside (or lift if boxed in!)
            for (let dIdx = 0; dIdx < this.dieObjs.length; dIdx++) {
              const die = this.dieObjs[dIdx];
              if (!die || !die.visible || this.dieKickAnimating[dIdx]) continue;
              const distToDest = Math.hypot(die.position.x - toPos.x, die.position.z - toPos.z);
              const distToCur = Math.hypot(die.position.x - tv.root.position.x, die.position.z - tv.root.position.z);
              if ((p >= 0.32 && distToDest < DIE_PIN_MIN_DIST + 0.12) || distToCur < DIE_PIN_MIN_DIST + 0.08) {
                const remainingPath = waypoints.slice(stepIdx + 1);
                this.nudgeDieOutOfWay(
                  dIdx,
                  tv.root.position,
                  dx,
                  dz,
                  speedMult,
                  remainingPath,
                  callbacks.onDieKick,
                  tv,
                  callbacks.onDieLift
                );
              }
            }

            const stretch = 4 * p * (1 - p);
            const sy = 1 + stretch * 0.14;
            const sxz = 1 / Math.sqrt(sy);
            tv.model.scale.set(PIN_SCALE * sxz, PIN_SCALE * sy, PIN_SCALE * sxz);
          } else {
            if (!landFired) {
              landFired = true;
              tv.root.position.copy(toPos);
              tv.model.rotation.x = 0;

              // Safety fallback if capture didn't fire mid-hop (e.g. very short distance)
              if (isFinalCaptureStep && !captureImpactFired) {
                captureImpactFired = true;
                const inv = stepDist > 0.01 ? 1 / stepDist : 1;
                callbacks.onCaptureImpact?.(stepDist > 0.01 ? dx * inv : 1, stepDist > 0.01 ? dz * inv : 0);
              }

              // Head-stomp feedback when landing on top of another pin's head!
              if (stompTargets.length > 0) {
                stompTargets.forEach((stomped) => this.animateHeadStompSquish(stomped, speedMult));
                callbacks.onHeadStomp?.(stompTargets[0].characterId);
              } else {
                callbacks.onLand?.(stepIdx);
              }

              // Safety check: if a die is still overlapping this landed cell, slide or lift it cleanly out without rotating!
              for (let dIdx = 0; dIdx < this.dieObjs.length; dIdx++) {
                const die = this.dieObjs[dIdx];
                if (!die || !die.visible || this.dieKickAnimating[dIdx]) continue;
                if (Math.hypot(die.position.x - toPos.x, die.position.z - toPos.z) < DIE_PIN_MIN_DIST + 0.05) {
                  const remainingPath = waypoints.slice(stepIdx + 1);
                  this.nudgeDieOutOfWay(
                    dIdx,
                    toPos,
                    dx,
                    dz,
                    speedMult,
                    remainingPath,
                    callbacks.onDieKick,
                    tv,
                    callbacks.onDieLift
                  );
                }
              }
              // Fire voice count locked to exact landing contact!
              callbacks.onCountCue?.(stepIdx);
            }
            // Brief crisp landing squash & recovery before next hop
            const settleP = Math.min(1, (stepElapsed - hopDur) / Math.max(0.001, pauseDur));
            const squish = Math.sin(settleP * Math.PI) * 0.14;
            const sy = 1 - squish;
            const sxz = 1 / Math.sqrt(Math.max(0.8, sy));
            tv.model.scale.set(PIN_SCALE * sxz, PIN_SCALE * sy, PIN_SCALE * sxz);
          }

          // Advance seamlessly to next step carrying over any sub-frame remainder!
          if (stepElapsed >= stepTotal) {
            stepElapsed -= stepTotal;
            stepIdx += 1;
            landFired = false;
            if (stepIdx >= pathProgresses.length) {
              const dest = waypoints[waypoints.length - 1];
              tv.basePos.copy(dest);
              tv.dodgeTarget.set(0, 0, 0);
              tv.dodgeCurr.set(0, 0, 0);
              tv.dodgeJumpY = 0;
              tv.dodgeJumpVel = 0;
              tv.root.position.copy(dest);
              // Keep facing the travel heading on landing (animate() smoothly turns back to seat facing once settled!)
              tv.model.rotation.set(0, lastMoveYaw, 0);
              tv.model.scale.setScalar(PIN_SCALE);
              resolve();
              return true;
            }
          }
          return false;
        },
      });
    });

    tv.isAnimating = false;
  }

  /**
   * Conga-line staggered parade animation for Group Move Mode!
   * Lead pin hops forward with step counts while followers trail right behind one beat apart.
   */
  public async animateGroupMove(
    memberMoves: GroupMemberMove[],
    speedMult: number,
    callbacks: {
      onCountCue?: (stepIdx: number) => void;
      onLand?: (stepIdx: number) => void;
      onDieKick?: () => void;
      onDieLift?: (charId: CharacterId, setDownDelay: number) => void;
      onHeadStomp?: (charId: CharacterId) => void;
      onCaptureImpact?: (impactDirX: number, impactDirZ: number, capturedIds: string[]) => void;
    }
  ): Promise<void> {
    const moving = memberMoves.filter((m) => m.pathProgresses.length > 0);
    if (moving.length === 0) return;

    // Group rings & connectors stay live and track every pin smoothly throughout the conga-line move!
    const allGroupIds = memberMoves.map((m) => m.tokenId);
    const spd = Math.max(0.85, Math.min(1.6, speedMult));
    const staggerMs = Math.round(165 / spd);

    const jobs = moving.map((mm, idx) => {
      const delayMs = idx * staggerMs;
      return new Promise<void>((resolve) => {
        const start = () => {
          this.animateTokenMove(
            mm.tokenId,
            mm.seatIndex,
            mm.tokenIndex,
            mm.pathProgresses,
            false,
            speedMult,
            {
              onCountCue: idx === 0 ? callbacks.onCountCue : undefined,
              onLand: (sIdx) => callbacks.onLand?.(sIdx),
              onDieKick: callbacks.onDieKick,
              onDieLift: callbacks.onDieLift,
              onHeadStomp: callbacks.onHeadStomp,
              onCaptureImpact: (dx, dz) => {
                if (mm.capturedTokenIds.length > 0) {
                  callbacks.onCaptureImpact?.(dx, dz, mm.capturedTokenIds);
                }
              },
            },
            mm.capturedTokenIds,
            allGroupIds
          ).then(resolve);
        };
        if (delayMs === 0) {
          start();
        } else {
          setTimeout(start, delayMs);
        }
      });
    });

    await Promise.all(jobs);
  }

  /**
   * Dramatic physical collision knockback animation!
   * Blasts the knocked pin immediately outward along `impactDir` (away from the colliding attacker)
   * while tumbling through the air in a high arc back into its corner waiting base!
   */
  public animateKnockbackToHome(
    tokenIds: string[],
    speedMult: number,
    onLand?: () => void,
    impactDir?: { x: number; z: number }
  ): Promise<void> {
    if (tokenIds.length === 0) return Promise.resolve();

    const impX = impactDir?.x ?? 0;
    const impZ = impactDir?.z ?? 0;

    return Promise.all(
      tokenIds.map((tid) => {
        const tv = this.tokenVisuals.get(tid);
        if (!tv) return Promise.resolve();
        tv.isAnimating = true;
        tv.isInBase = true;
        this.knockedBackTokenIds.add(tid);

        const spec = getBoardSpec(this.boardType);
        const startPos = tv.root.position.clone();
        const [hr, hc] = spec.homeBaseSpotsRC[tv.seatIndex][tv.tokenIndex];
        const [hx, hz] = this.rcToXZ(hr, hc);
        const homeY =
          this.boardType === 'round_wood'
            ? BOARD_TOP_Y - 0.125
            : this.boardType === 'square_classic'
            ? BOARD_TOP_Y + 0.062
            : BOARD_TOP_Y + 0.045;
        const homePos = new THREE.Vector3(hx, homeY, hz);

        // Spawn impact shockwave & colorful sparkles at collision point!
        this.spawnBurst(startPos.clone().add(new THREE.Vector3(0, 0.5, 0)), this.getTeamColors()[tv.seatIndex].hex, 18);
        this.spawnShockwave(startPos.clone().add(new THREE.Vector3(0, 0.08, 0)), this.getTeamColors()[tv.seatIndex].hex);

        return new Promise<void>((resolve) => {
          const flyDur = 0.72 / speedMult;
          const bounceDur = 0.24 / speedMult;
          const totalDur = flyDur + bounceDur;
          let t = 0;
          let landed = false;

          this.anims.push({
            update: (dt) => {
              t += dt;
              if (t < flyDur) {
                const p = t / flyDur;
                // Initial physical collision impulse shoots the victim outward along impactDir before curving home!
                const punch = Math.sin(p * Math.PI) * (1 - p) * 2.8;
                tv.root.position.x = THREE.MathUtils.lerp(startPos.x, homePos.x, p) + impX * punch;
                tv.root.position.z = THREE.MathUtils.lerp(startPos.z, homePos.z, p) + impZ * punch;
                tv.root.position.y =
                  THREE.MathUtils.lerp(startPos.y, homePos.y, p) + Math.sin(p * Math.PI) * 4.5;

                // Hilarious cartoon pin tumbling spin driven by collision impact!
                tv.model.rotation.x = p * Math.PI * 4.5;
                tv.model.rotation.z = p * Math.PI * 2.5;
                tv.model.rotation.y = p * Math.PI * 3;
              } else {
                if (!landed) {
                  landed = true;
                  onLand?.();
                  this.spawnBurst(homePos.clone().add(new THREE.Vector3(0, 0.25, 0)), '#FFF4C2', 8);
                }
                const p = Math.min(1, (t - flyDur) / bounceDur);
                tv.root.position.copy(homePos);
                tv.root.position.y = homePos.y + Math.sin(p * Math.PI) * 0.45;
                tv.model.rotation.set(0, tv.facingYaw, 0);
                // Squishy landing settle
                const sq = 1 - Math.sin(p * Math.PI) * 0.18;
                tv.model.scale.set(PIN_SCALE / Math.sqrt(sq), PIN_SCALE * sq, PIN_SCALE / Math.sqrt(sq));
              }

              if (t >= totalDur) {
                tv.root.position.copy(homePos);
                tv.basePos.copy(homePos);
                tv.model.rotation.set(0, tv.facingYaw, 0);
                tv.model.scale.setScalar(PIN_SCALE);
                tv.isAnimating = false;
                this.knockedBackTokenIds.delete(tid);
                resolve();
                return true;
              }
              return false;
            },
          });
        });
      })
    ).then(() => {});
  }

  public celebrateGoal(seatIndex: number, goalProgress?: number) {
    const spec = getBoardSpec(this.boardType);
    const p = goalProgress ?? spec.goalZoneMax;
    const [r, c] = getTokenBoardRC(this.boardType, seatIndex, 0, p);
    const [gx, gz] = this.rcToXZ(r, c);
    this.spawnShockwave(new THREE.Vector3(gx, BOARD_TOP_Y + 0.08, gz), '#FFD84D');
    this.spawnBurst(new THREE.Vector3(gx, BOARD_TOP_Y + 0.85, gz), this.getTeamColors()[seatIndex].hex, 28);
    this.spawnBurst(new THREE.Vector3(gx, BOARD_TOP_Y + 1.05, gz), '#FFD84D', 18);
  }

  /** Grand 3D confetti & shockwave celebration when a player gets ALL 4 pins into Goal! */
  public celebrateGrandVictory(seatIndex: number) {
    const teamHex = this.getTeamColors()[seatIndex].hex;
    const palette = [teamHex, '#FFD84D', '#FF7AA2', '#64C98B', '#74C0FC', '#FFA94D', '#FFFFFF'];

    // Expanding concentric golden & team-colored shockwaves across the wooden board
    this.spawnShockwave(new THREE.Vector3(0, BOARD_TOP_Y + 0.09, 0), '#FFD84D');
    this.spawnShockwave(new THREE.Vector3(0, BOARD_TOP_Y + 0.10, 0), teamHex);

    // Multi-wave high-altitude 3D confetti bursts raining down onto the board!
    const origins = [
      new THREE.Vector3(0, BOARD_TOP_Y + 3.2, 0),
      new THREE.Vector3(-2.1, BOARD_TOP_Y + 2.6, -1.6),
      new THREE.Vector3(2.1, BOARD_TOP_Y + 2.6, 1.6),
      new THREE.Vector3(-1.8, BOARD_TOP_Y + 2.8, 1.8),
      new THREE.Vector3(1.8, BOARD_TOP_Y + 2.8, -1.8),
    ];
    origins.forEach((orig, idx) => {
      this.spawnBurst(orig, palette[idx % palette.length], 16);
      this.spawnBurst(orig.clone().add(new THREE.Vector3(0, 0.45, 0)), '#FFD84D', 10);
    });
  }

  private spawnShockwave(pos: THREE.Vector3, hex: string) {
    if (this.liteMode && this.activeShockwaveCount >= 3) return;
    const mat = new THREE.MeshBasicMaterial({
      color: hex,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(this.shockwaveGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.copy(pos);
    mesh.renderOrder = 3;
    this.scene.add(mesh);
    this.activeShockwaveCount += 1;

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      this.activeShockwaveCount = Math.max(0, this.activeShockwaveCount - 1);
      this.scene.remove(mesh);
      mat.dispose();
    };

    let t = 0;
    this.anims.push({
      update: (dt) => {
        t += dt / 0.38;
        const s = 1 + t * 3.4;
        mesh.scale.setScalar(s);
        mat.opacity = Math.max(0, 0.9 * (1 - t));
        if (t >= 1) {
          cleanup();
          return true;
        }
        return false;
      },
      cleanup,
    });
  }

  private spawnBurst(origin: THREE.Vector3, _hex: string, count: number) {
    // Reuse pre-allocated geometries & materials for zero frame-time stutter (trimmed in Lite Mode)
    const actualCount = this.liteMode ? Math.max(2, Math.round(count * 0.45)) : count;
    for (let i = 0; i < actualCount; i++) {
      const geo = i % 2 === 0 ? this.burstGeoOct : this.burstGeoSph;
      const mat = this.burstMats[i % this.burstMats.length];
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(origin);
      this.scene.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * 3.8;
      this.particles.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(angle) * spd, 3.2 + Math.random() * 3.8, Math.sin(angle) * spd),
        rotVel: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
        life: 0,
        maxLife: 0.55 + Math.random() * 0.25,
      });
    }
  }

  private bindEvents() {
    window.addEventListener('resize', this.handleResize);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    const el = this.renderer.domElement;
    el.addEventListener('pointermove', this.handlePointerMove);
    el.addEventListener('pointerdown', this.handlePointerDown);
    el.addEventListener('pointerup', this.handlePointerUp);
    el.addEventListener('pointercancel', this.handlePointerUp);
    el.addEventListener('wheel', this.handleWheel, { passive: false });
    el.addEventListener('webglcontextlost', this.handleContextLost, false);
    el.addEventListener('webglcontextrestored', this.handleContextRestored, false);
  }

  private handleContextLost = (ev: Event) => {
    ev.preventDefault();
    this.contextLost = true;
    cancelAnimationFrame(this.rafId);
    this.rafId = 0;
    this.lastFrameMs = 0;
  };

  private handleContextRestored = () => {
    if (this.disposed) return;
    this.contextLost = false;
    this.shadowDirty = true;
    this.markActiveMotion(1000);
    // Flag every live texture & material for clean re-upload to the restored WebGL context
    this.scene.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        for (const mat of mats) {
          if (!mat) continue;
          mat.needsUpdate = true;
          const std = mat as THREE.MeshStandardMaterial;
          if (std.map) std.map.needsUpdate = true;
        }
      }
    });
    this.handleResize();
    if (!document.hidden && this.rafId === 0) {
      this.lastFrameMs = 0;
      this.rafId = requestAnimationFrame(this.animate);
    }
  };

  private handleVisibilityChange = () => {
    if (this.disposed || this.contextLost) return;
    if (document.hidden) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
      this.lastFrameMs = 0;
    } else if (this.rafId === 0) {
      this.lastFrameMs = 0;
      this.shadowDirty = true;
      this.markActiveMotion(500);
      this.rafId = requestAnimationFrame(this.animate);
    }
  };

  private handleResize = () => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  /** Project pointer coordinates onto a horizontal plane at y = planeY */
  private raycastBoardPlane(ev: PointerEvent, planeY = BOARD_TOP_Y + 0.58): { x: number; z: number } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY);
    if (!this.raycaster.ray.intersectPlane(plane, this.rayPlaneHit)) return null;
    return { x: this.rayPlaneHit.x, z: this.rayPlaneHit.z };
  }

  private pickToken(ev: PointerEvent): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;

    this.raycaster.setFromCamera(this.pointer, this.camera);
    const selectableRoots: THREE.Object3D[] = [];
    for (const tv of this.tokenVisuals.values()) {
      if (tv.isSelectable) selectableRoots.push(tv.root);
    }
    if (selectableRoots.length === 0) return null;

    const hits = this.raycaster.intersectObjects(selectableRoots, true);
    for (const h of hits) {
      const tid = h.object.userData.tokenId as string | undefined;
      if (tid) return tid;
    }

    // Touch-friendly proximity fallback on board plane so tapping glowing pins on small phones never misses!
    const pt = this.raycastBoardPlane(ev, BOARD_TOP_Y + 0.55);
    if (pt) {
      let bestId: string | null = null;
      let bestDist = 1.28;
      for (const tv of this.tokenVisuals.values()) {
        if (!tv.isSelectable) continue;
        const d = Math.hypot(tv.root.position.x - pt.x, tv.root.position.z - pt.z);
        if (d < bestDist) {
          bestDist = d;
          bestId = tv.tokenId;
        }
      }
      if (bestId) return bestId;
    }
    return null;
  }

  private pickDie(ev: PointerEvent): boolean {
    if (!this.diceClickable) return false;
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const visibleDice = this.dieObjs.filter((d) => d.visible);
    if (visibleDice.length === 0) return false;
    if (this.raycaster.intersectObjects(visibleDice, true).length > 0) return true;

    // Touch-friendly grab halo around visible die(s) so fingertips easily catch the wooden die on phones!
    const pt = this.raycastBoardPlane(ev, BOARD_TOP_Y + 0.58);
    if (pt) {
      for (const d of visibleDice) {
        if (Math.hypot(d.position.x - pt.x, d.position.z - pt.z) <= 1.75) {
          return true;
        }
      }
    }
    return false;
  }

  /** Clamp held-die fingertip coordinates cleanly inside the active wooden board surface */
  private clampDieHoldPoint(x: number, z: number): { wx: number; wz: number } {
    if (this.boardType === 'octagon' || this.boardType === 'round_wood') {
      const maxR = this.boardType === 'round_wood' ? 5.55 : 5.35;
      const r = Math.hypot(x, z);
      return r > maxR ? { wx: (x / r) * maxR, wz: (z / r) * maxR } : { wx: x, wz: z };
    }
    const lim = this.boardType === 'square_classic' ? 5.95 : 5.65;
    return {
      wx: THREE.MathUtils.clamp(x, -lim, lim),
      wz: THREE.MathUtils.clamp(z, -lim, lim),
    };
  }

  private handlePointerMove = (ev: PointerEvent) => {
    // 1. Holding & swiping the 3D wooden die directly with fingertip/mouse!
    if (this.isHoldingDie && ev.pointerId === this.dieDragPointerId) {
      const now = performance.now();
      const pt = this.raycastBoardPlane(ev, BOARD_TOP_Y + 1.05);
      if (pt) {
        // Clamp held die cleanly inside the wooden board surface
        const { wx, wz } = this.clampDieHoldPoint(pt.x, pt.z);

        this.dieDragSamples.push({ x: ev.clientX, y: ev.clientY, wx, wz, t: now });
        while (this.dieDragSamples.length > 2 && now - this.dieDragSamples[0].t > 120) {
          this.dieDragSamples.shift();
        }

        // Update magnetic fingertip target (animate() smoothly pulls & arcs every visible die into the fingertips!)
        this.dieHoldTargetX = wx;
        this.dieHoldTargetZ = wz;

        // Update live 3D swipe-direction & speed arrow guide under the fingertip target
        const ref = this.dieDragSamples[0];
        const dtSec = Math.max(0.016, (now - ref.t) / 1000);
        const vwx = (wx - ref.wx) / dtSec;
        const vwz = (wz - ref.wz) / dtSec;
        const worldSpd = Math.hypot(vwx, vwz);
        const pxSpd = Math.hypot(ev.clientX - ref.x, ev.clientY - ref.y) / dtSec;
        const livePower = THREE.MathUtils.clamp(Math.max(pxSpd / 1650, worldSpd / 24), 0, 1);

        this.dieSwipeGuideGroup.visible = true;
        this.dieSwipeGuideGroup.position.set(wx, BOARD_TOP_Y + 0.06, wz);
        if (worldSpd > 0.8) {
          this.dieSwipeGuideGroup.rotation.y = Math.atan2(vwx, vwz);
          const arrowLen = 0.55 + livePower * 2.15;
          this.dieSwipeArrowShaft.visible = true;
          this.dieSwipeArrowHead.visible = true;
          this.dieSwipeArrowShaft.scale.set(1 + livePower * 0.4, 1, arrowLen);
          this.dieSwipeArrowHead.position.set(0, 0.01, 0.85 + arrowLen);
          this.dieSwipeArrowHead.scale.setScalar(0.95 + livePower * 0.45);
          // Shift color from warm golden yellow (gentle) -> vibrant orange-red (fast power fling!)
          this.dieSwipeGuideMat.color.setHSL(0.11 - livePower * 0.085, 0.96, 0.54);
        } else {
          this.dieSwipeArrowShaft.visible = false;
          this.dieSwipeArrowHead.visible = false;
          this.dieSwipeGuideMat.color.set(this.dieReadyColorHex);
        }
      }
      this.renderer.domElement.style.cursor = 'grabbing';
      return;
    }

    const prev = this.activePointers.get(ev.pointerId);
    if (prev) {
      const nextPos = { x: ev.clientX, y: ev.clientY };
      if (!this.lobbyOrbit) {
        if (
          this.activePointers.size === 1 &&
          !this.suppressDragUntilRelease &&
          (ev.pointerType !== 'mouse' || (ev.buttons & 1) !== 0)
        ) {
          const totalDx = ev.clientX - this.dragStartX;
          const totalDy = ev.clientY - this.dragStartY;
          const moved = Math.hypot(totalDx, totalDy);

          // If the user moves before the top/bottom long-press hold completes, cancel the hold timer
          // so accidental quick swipes NEVER move the board!
          if (this.panHoldTimer !== null && !this.panHoldReady && moved > 14) {
            this.clearPanHoldState(false);
          }

          // Once top/bottom edge long-press has unlocked pan mode, swipe moves the board 1:1!
          if (this.panHoldReady && ev.pointerId === this.panHoldPointerId) {
            this.isDraggingBoard = true;
            const rect = this.renderer.domElement.getBoundingClientRect();
            const dxPx = nextPos.x - prev.x;
            const dyPx = nextPos.y - prev.y;
            const boardScale =
              this.boardType === 'octagon' || this.boardType === 'round_wood' ? 1 / 1.2 : 1.0;
            const s = boardScale * this.getAspectDistScale() * this.userZoomScale;
            const worldPerPx = (17.0 * s) / Math.max(300, rect.height);
            this.userPanUp = THREE.MathUtils.clamp(this.userPanUp + dyPx * worldPerPx, -5.8, 5.8);
            this.userPanRight = THREE.MathUtils.clamp(this.userPanRight - dxPx * worldPerPx, -4.5, 4.5);
            this.markActiveMotion(500);
            this.activePointers.set(ev.pointerId, nextPos);
            this.renderer.domElement.style.cursor = 'grabbing';
            return;
          }

          // Vertical swipe along LEFT or RIGHT edge of the board fine-tunes overhead camera tilt (0°..55°)!
          if (!this.isAdjustingTilt && moved > 8) {
            if (this.sideEdgeTiltCandidate !== null && Math.abs(totalDy) >= Math.abs(totalDx) * 1.1) {
              this.clearPanHoldState(false);
              this.isAdjustingTilt = true;
              this.tiltDragStartDeg = this.cameraTiltDeg;
              try {
                this.renderer.domElement.setPointerCapture(ev.pointerId);
              } catch {
                // ignore
              }
            }
          }

          if (this.isAdjustingTilt) {
            const rect = this.renderer.domElement.getBoundingClientRect();
            // Smooth fine-grained vertical drag: swipe UP -> steeper angle (toward 55°), swipe DOWN -> flatter top-down (toward 0°)
            const degPerPx = 55 / Math.max(220, Math.min(340, rect.height * 0.42));
            const nextDeg = THREE.MathUtils.clamp(this.tiltDragStartDeg - totalDy * degPerPx, 0, 55);
            this.cameraTiltDeg = nextDeg;
            this.markActiveMotion(600);
            this.onCameraTiltChange?.(Math.round(nextDeg), true, this.sideEdgeTiltCandidate);
            this.activePointers.set(ev.pointerId, nextPos);
            this.renderer.domElement.style.cursor = 'ns-resize';
            return;
          }
        } else if (this.activePointers.size === 2) {
          this.activePointers.set(ev.pointerId, nextPos);
          const pts = Array.from(this.activePointers.values());
          const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          const currAngle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
          const midX = (pts[0].x + pts[1].x) * 0.5;

          // 1. 2-finger pinch zoom
          if (this.lastPinchDist > 10 && dist > 10) {
            this.userZoomScale = THREE.MathUtils.clamp(
              this.userZoomScale * (this.lastPinchDist / dist),
              0.65,
              1.55
            );
          }

          // 2. 2-finger swipe / twist ROTATES the board smoothly!
          let rotDelta = 0;
          if (this.lastPinchDist > 10) {
            let twist = currAngle - this.lastPinchAngle;
            while (twist > Math.PI) twist -= Math.PI * 2;
            while (twist < -Math.PI) twist += Math.PI * 2;
            const swipeDx = midX - this.lastPinchCenterX;
            // Combine natural 2-finger twist with parallel 2-finger horizontal swipe
            rotDelta = twist + (Math.abs(twist) < 0.02 ? swipeDx * 0.0075 : 0);
            if (Math.abs(rotDelta) > 0.0005) {
              this.targetBoardAzRad += rotDelta;
              if (this.onBoardRotateChange) {
                const deg = ((Math.round(THREE.MathUtils.radToDeg(this.targetBoardAzRad)) % 360) + 360) % 360;
                this.onBoardRotateChange(deg);
              }
            }
          }

          this.lastPinchDist = dist;
          this.lastPinchAngle = currAngle;
          this.lastPinchCenterX = midX;
          return;
        }
      }
      this.activePointers.set(ev.pointerId, nextPos);
      if (this.isDraggingBoard) {
        this.renderer.domElement.style.cursor = 'grabbing';
        return;
      }
    }

    const tid = this.pickToken(ev);
    this.hoveredTokenId = tid;
    const overDie = !tid && this.pickDie(ev);
    let overRollBoard = false;
    if (!tid && !overDie && !this.lobbyOrbit && this.diceClickable && !this.isDiceAnimating) {
      const bpt = this.raycastBoardPlane(ev, BOARD_TOP_Y + 0.12);
      overRollBoard = Boolean(bpt && !this.isPointOutsideBoard(bpt.x, bpt.z));
    }
    this.renderer.domElement.style.cursor = tid || overDie || overRollBoard ? 'pointer' : 'grab';
  };

  private handlePointerDown = (ev: PointerEvent) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;

    // If a 2nd finger touches down while holding the die, cleanly cancel die hold and switch to 2-finger zoom/rotate!
    if (this.isHoldingDie && this.dieDragPointerId !== null && ev.pointerId !== this.dieDragPointerId) {
      const prevId = this.dieDragPointerId;
      const lastSample = this.dieDragSamples[this.dieDragSamples.length - 1];
      try {
        if (this.renderer.domElement.hasPointerCapture(prevId)) {
          this.renderer.domElement.releasePointerCapture(prevId);
        }
      } catch {
        // ignore
      }
      this.isHoldingDie = false;
      this.dieDragPointerId = null;
      this.dieDragSamples = [];
      this.dieSwipeGuideGroup.visible = false;
      for (const d of this.dieObjs) {
        if (d.visible) d.position.y = BOARD_TOP_Y + 0.58;
      }
      this.activePointers.set(prevId, {
        x: lastSample?.x ?? this.dieDragStartX,
        y: lastSample?.y ?? this.dieDragStartY,
      });
    }

    const tid = this.pickToken(ev);
    if (tid && this.onTokenClick) {
      this.onTokenClick(tid);
      return;
    }

    // Whenever dice are swipe-rollable, touching the wooden board surface grabs & magnetically pulls the dice
    // right to the touched board coordinates (leaving the outermost top/bottom edge rim free for long-press board pan!).
    const canGrabDice = !this.lobbyOrbit && !this.isHoldingDie && this.diceClickable && !this.isDiceAnimating && Boolean(this.onDiceClick);
    const hitDie = canGrabDice ? this.pickDie(ev) : false;
    const boardTouchPt = canGrabDice && !hitDie ? this.raycastBoardPlane(ev, BOARD_TOP_Y + 0.12) : null;
    const topBottomEdge = !this.lobbyOrbit ? this.detectBoardTopBottomEdge(ev) : null;
    const isOuterTopBottomRim =
      topBottomEdge !== null &&
      (!boardTouchPt ||
        this.isPointOutsideBoard(boardTouchPt.x, boardTouchPt.z) ||
        this.isPointNearOuterBoardBorder(boardTouchPt.x, boardTouchPt.z));
    const hitBoardForDice = Boolean(
      boardTouchPt && !this.isPointOutsideBoard(boardTouchPt.x, boardTouchPt.z) && !isOuterTopBottomRim
    );

    if (canGrabDice && (hitDie || hitBoardForDice)) {
      // Grab the 3D wooden die(s) and smoothly magnet-pull them to the touched board coordinates!
      this.isHoldingDie = true;
      this.dieDragPointerId = ev.pointerId;
      this.dieDragStartX = ev.clientX;
      this.dieDragStartY = ev.clientY;
      this.isDraggingBoard = false;
      this.isAdjustingTilt = false;
      this.sideEdgeTiltCandidate = null;
      this.suppressDragUntilRelease = true;
      try {
        this.renderer.domElement.setPointerCapture(ev.pointerId);
      } catch {
        // Ignore capture errors on synthetic events
      }

      const visibleDice = this.dieObjs.filter((d) => d.visible);
      const pt = this.raycastBoardPlane(ev, BOARD_TOP_Y + 0.95) ?? boardTouchPt;
      const rawX = pt ? pt.x : visibleDice[0]?.position.x ?? 0;
      const rawZ = pt ? pt.z : visibleDice[0]?.position.z ?? 0;
      const { wx, wz } = this.clampDieHoldPoint(rawX, rawZ);
      this.dieDragSamples = [{ x: ev.clientX, y: ev.clientY, wx, wz, t: performance.now() }];

      // Set magnetic pull target without teleporting any die; animate() smoothly glides & arcs all dice into fingertips!
      this.dieHoldTargetX = wx;
      this.dieHoldTargetZ = wz;
      this.dieHoldPrevTargetX = wx;
      this.dieHoldPrevTargetZ = wz;
      const holdOffsets = getDiceClusterOffsets(visibleDice.length, 0.66);
      this.dieMagnetNeedsSpark = visibleDice.map((die, idx) => {
        const [ox, oz] = holdOffsets[idx] ?? [0, 0];
        const clamped = this.clampDieHoldPoint(wx + ox, wz + oz);
        return Math.hypot(clamped.wx - die.position.x, clamped.wz - die.position.z) > 0.85;
      });

      this.hideAllDieReadyRings();
      for (const h of this.dieRimHops) h.active = false;
      this.dieSwipeGuideGroup.visible = true;
      this.dieSwipeGuideGroup.position.set(wx, BOARD_TOP_Y + 0.06, wz);
      this.dieSwipeArrowShaft.visible = false;
      this.dieSwipeArrowHead.visible = false;
      this.dieSwipeGuideMat.color.set(this.dieReadyColorHex);
      this.renderer.domElement.style.cursor = 'grabbing';
      this.onDieGrab?.();
      return;
    }
    this.activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
    if (this.activePointers.size === 1) {
      this.dragStartX = ev.clientX;
      this.dragStartY = ev.clientY;
      this.pointerDownTimeMs = performance.now();
      this.isDraggingBoard = false;
      this.isAdjustingTilt = false;
      this.tiltDragStartDeg = this.cameraTiltDeg;
      this.clearPanHoldState(false);
      this.sideEdgeTiltCandidate = !this.lobbyOrbit ? this.detectBoardSideEdge(ev) : null;
      this.suppressDragUntilRelease = false;

      // Board panning requires a deliberate LONG-PRESS (~320ms) on the TOP or BOTTOM edge of the board, then swipe!
      if (!this.lobbyOrbit && topBottomEdge !== null) {
        this.panHoldEdgeCandidate = topBottomEdge;
        this.panHoldPointerId = ev.pointerId;
        const holdPtrId = ev.pointerId;
        const holdEdge = topBottomEdge;
        this.panHoldTimer = window.setTimeout(() => {
          this.panHoldTimer = null;
          if (
            this.disposed ||
            this.lobbyOrbit ||
            this.activePointers.size !== 1 ||
            this.panHoldPointerId !== holdPtrId ||
            this.isAdjustingTilt ||
            this.isHoldingDie
          ) {
            return;
          }
          this.panHoldReady = true;
          this.sideEdgeTiltCandidate = null;
          this.renderer.domElement.style.cursor = 'grabbing';
          try {
            this.renderer.domElement.setPointerCapture(holdPtrId);
          } catch {
            // ignore
          }
          try {
            navigator.vibrate?.(18);
          } catch {
            // ignore
          }
          this.onBoardPanModeChange?.(true, holdEdge);
        }, 320);
      }
    } else if (this.activePointers.size === 2) {
      if (this.isAdjustingTilt) {
        this.onCameraTiltChange?.(Math.round(this.cameraTiltDeg), false, this.sideEdgeTiltCandidate);
      }
      this.clearPanHoldState(true);
      this.isDraggingBoard = false;
      this.isAdjustingTilt = false;
      this.sideEdgeTiltCandidate = null;
      this.suppressDragUntilRelease = true;
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      this.lastPinchAngle = Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x);
      this.lastPinchCenterX = (pts[0].x + pts[1].x) * 0.5;
    }
  };

  private handlePointerUp = (ev: PointerEvent) => {
    // Release the held 3D wooden die -> fling with measured swipe direction & speed!
    if (this.isHoldingDie && ev.pointerId === this.dieDragPointerId) {
      this.isHoldingDie = false;
      this.dieDragPointerId = null;
      this.suppressDragUntilRelease = false;
      this.dieSwipeGuideGroup.visible = false;
      this.renderer.domElement.style.cursor = 'grab';
      try {
        if (this.renderer.domElement.hasPointerCapture(ev.pointerId)) {
          this.renderer.domElement.releasePointerCapture(ev.pointerId);
        }
      } catch {
        // Ignore capture release errors
      }

      const now = performance.now();
      const pt = this.raycastBoardPlane(ev, BOARD_TOP_Y + 1.05);
      const lastPrev = this.dieDragSamples[this.dieDragSamples.length - 1];
      const clampedFinal = pt
        ? this.clampDieHoldPoint(pt.x, pt.z)
        : { wx: lastPrev?.wx ?? 0, wz: lastPrev?.wz ?? 0 };
      const finalWx = clampedFinal.wx;
      const finalWz = clampedFinal.wz;

      // Pick reference sample from ~85ms ago for crisp release velocity (handles quick flicks accurately!)
      let ref = this.dieDragSamples[0] ?? {
        x: this.dieDragStartX,
        y: this.dieDragStartY,
        wx: finalWx,
        wz: finalWz,
        t: now - 32,
      };
      for (let i = this.dieDragSamples.length - 1; i >= 0; i--) {
        ref = this.dieDragSamples[i];
        if (now - ref.t >= 45) break;
      }

      const dtSec = Math.max(0.016, (now - ref.t) / 1000);
      const totalDragPx = Math.hypot(ev.clientX - this.dieDragStartX, ev.clientY - this.dieDragStartY);
      const pxSpeed = Math.hypot(ev.clientX - ref.x, ev.clientY - ref.y) / dtSec;
      const vwx = (finalWx - ref.wx) / dtSec;
      const vwz = (finalWz - ref.wz) / dtSec;
      const worldSpeed = Math.hypot(vwx, vwz);

      let power: number;
      if (pxSpeed < 130 && totalDragPx < 14) {
        // Gentle tap / soft release -> short gentle tumble!
        power = 0.18;
      } else {
        // Responsive continuous speed mapping: slow swipe (~0.25) -> medium (~0.55) -> fast flick (1.0)!
        power = THREE.MathUtils.clamp(Math.max(pxSpeed / 1600, worldSpeed / 23), 0.20, 1.0);
      }

      let dirX = 0;
      let dirZ = 0;
      if (worldSpeed > 1.0) {
        dirX = vwx / worldSpeed;
        dirZ = vwz / worldSpeed;
      } else if (totalDragPx >= 12 && this.dieDragSamples.length > 0) {
        const d0 = this.dieDragSamples[0];
        const ddx = finalWx - d0.wx;
        const ddz = finalWz - d0.wz;
        const dlen = Math.hypot(ddx, ddz);
        if (dlen > 0.08) {
          dirX = ddx / dlen;
          dirZ = ddz / dlen;
        }
      }
      if (Math.hypot(dirX, dirZ) < 0.5) {
        // Near-stationary drop: gently roll toward center of the wooden board with natural angle
        const toCenter = Math.atan2(-finalWz, -finalWx) + (Math.random() - 0.5) * 1.4;
        dirX = Math.cos(toCenter);
        dirZ = Math.sin(toCenter);
      }

      this.dieDragSamples = [];
      if (this.diceClickable && this.onDiceClick) {
        this.onDiceClick({ dirX, dirZ, power, worldSpeed });
      }
      return;
    }

    const wasAdjustingTilt = this.isAdjustingTilt;
    const tiltSide = this.sideEdgeTiltCandidate;
    const wasPanHoldReady = this.panHoldReady;

    const wasCleanTap =
      ev.type === 'pointerup' &&
      !this.lobbyOrbit &&
      !this.isDraggingBoard &&
      !wasPanHoldReady &&
      !this.isAdjustingTilt &&
      !this.suppressDragUntilRelease &&
      this.activePointers.size === 1 &&
      Math.hypot(ev.clientX - this.dragStartX, ev.clientY - this.dragStartY) < 12 &&
      performance.now() - this.pointerDownTimeMs < 380;

    this.activePointers.delete(ev.pointerId);
    if (this.panHoldPointerId === ev.pointerId || this.activePointers.size === 0) {
      if (wasPanHoldReady) {
        try {
          if (this.renderer.domElement.hasPointerCapture(ev.pointerId)) {
            this.renderer.domElement.releasePointerCapture(ev.pointerId);
          }
        } catch {
          // ignore
        }
      }
      this.clearPanHoldState(true);
    }
    if (wasAdjustingTilt) {
      try {
        if (this.renderer.domElement.hasPointerCapture(ev.pointerId)) {
          this.renderer.domElement.releasePointerCapture(ev.pointerId);
        }
      } catch {
        // ignore
      }
      this.isAdjustingTilt = false;
      this.sideEdgeTiltCandidate = null;
      this.onCameraTiltChange?.(Math.round(this.cameraTiltDeg), false, tiltSide);
    }
    if (this.activePointers.size < 2) {
      this.lastPinchDist = 0;
      this.lastPinchAngle = 0;
      this.lastPinchCenterX = 0;
    }
    if (this.activePointers.size === 0) {
      this.isDraggingBoard = false;
      this.clearPanHoldState(true);
      this.isAdjustingTilt = false;
      this.sideEdgeTiltCandidate = null;
      this.suppressDragUntilRelease = false;
      this.renderer.domElement.style.cursor = 'grab';
    }

    if (wasCleanTap) {
      const pt = this.raycastBoardPlane(ev, BOARD_TOP_Y + 0.12);
      const onRim = pt ? this.isPointOnBoardRim(pt.x, pt.z) : false;
      const outside = !pt || this.isPointOutsideBoard(pt.x, pt.z);
      if (onRim && pt) {
        // Board rim tap ONLY vibrates the board/pins/dice (never toggles the HUD menu!)
        this.triggerRimTapVibration(pt.x, pt.z);
      } else if (outside) {
        // Tapping outside the board toggles the HUD menu cleanly!
        this.onBoardEdgeOrOutsideTap?.();
      }
    }
  };

  /** Project the active 3D wooden board's perimeter into screen-space pixel bounds */
  private getBoardScreenBounds(): {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    rect: DOMRect;
  } | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return null;

    const r =
      this.boardType === 'octagon'
        ? 6.45
        : this.boardType === 'round_wood'
        ? 6.72
        : this.boardType === 'classic_box'
        ? 7.2
        : 7.62;
    const d = r * 0.72;
    const samples: [number, number][] = [
      [-r, 0],
      [r, 0],
      [0, -r],
      [0, r],
      [-d, -d],
      [d, -d],
      [-d, d],
      [d, d],
    ];

    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const tmp = new THREE.Vector3();
    for (const [wx, wz] of samples) {
      tmp.set(wx, BOARD_TOP_Y, wz).project(this.camera);
      const sx = rect.left + (tmp.x * 0.5 + 0.5) * rect.width;
      const sy = rect.top + (-tmp.y * 0.5 + 0.5) * rect.height;
      if (sx < minX) minX = sx;
      if (sx > maxX) maxX = sx;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    }
    return { minX, maxX, minY, maxY, rect };
  }

  /**
   * Detect whether a pointer-down starts along the TOP or BOTTOM edge of the 3D wooden board
   * so long-pressing (~320ms) and swiping there smoothly pans/moves the board!
   */
  private detectBoardTopBottomEdge(ev: PointerEvent): 'top' | 'bottom' | null {
    const b = this.getBoardScreenBounds();
    if (!b) return null;
    const { minX, maxX, minY, maxY, rect } = b;

    const horizMargin = Math.max(36, rect.width * 0.06);
    if (ev.clientX < minX - horizMargin || ev.clientX > maxX + horizMargin) {
      return null;
    }

    const boardPxH = Math.max(160, maxY - minY);
    const innerBand = Math.max(38, Math.min(72, boardPxH * 0.14));
    const outerBand = Math.max(54, Math.min(92, rect.height * 0.11));

    if (ev.clientY >= minY - outerBand && ev.clientY <= minY + innerBand) {
      return 'top';
    }
    if (ev.clientY >= maxY - innerBand && ev.clientY <= maxY + outerBand) {
      return 'bottom';
    }
    return null;
  }

  /** Check whether a board-plane point lies on the outermost wooden border lip (outside inner track cells) */
  private isPointNearOuterBoardBorder(x: number, z: number): boolean {
    const ax = Math.abs(x);
    const az = Math.abs(z);
    const cheb = Math.max(ax, az);
    if (this.boardType === 'octagon') {
      const octNorm = Math.max(cheb / 6.45, (ax + az) / 9.16);
      return octNorm >= 0.86;
    }
    if (this.boardType === 'round_wood') {
      return Math.hypot(x, z) >= 5.75;
    }
    if (this.boardType === 'classic_box') {
      return cheb >= 6.45;
    }
    return cheb >= 7.05;
  }

  /**
   * Detect whether a pointer-down starts along the LEFT or RIGHT edge of the 3D wooden board
   * so vertical swiping there smoothly fine-tunes the overhead camera tilt angle (0°..55°).
   */
  private detectBoardSideEdge(ev: PointerEvent): 'left' | 'right' | null {
    const b = this.getBoardScreenBounds();
    if (!b) return null;
    const { minX, maxX, minY, maxY, rect } = b;

    const vertMargin = Math.max(44, rect.height * 0.08);
    if (ev.clientY < minY - vertMargin || ev.clientY > maxY + vertMargin) {
      return null;
    }

    const boardPxW = Math.max(160, maxX - minX);
    const innerBand = Math.max(42, Math.min(84, boardPxW * 0.16));
    const outerBand = Math.max(54, Math.min(96, rect.width * 0.12));

    const leftMin = minX <= rect.left + outerBand ? rect.left : minX - outerBand;
    const leftMax = Math.max(rect.left + Math.min(54, rect.width * 0.11), minX + innerBand);
    if (ev.clientX >= leftMin && ev.clientX <= leftMax) {
      return 'left';
    }

    const rightMin = Math.min(rect.right - Math.min(54, rect.width * 0.11), maxX - innerBand);
    const rightMax = maxX >= rect.right - outerBand ? rect.right : maxX + outerBand;
    if (ev.clientX >= rightMin && ev.clientX <= rightMax) {
      return 'right';
    }

    return null;
  }

  /** Check whether a tapped point on the board plane lies outside the wooden playing area */
  private isPointOutsideBoard(x: number, z: number): boolean {
    const ax = Math.abs(x);
    const az = Math.abs(z);
    const cheb = Math.max(ax, az);
    if (this.boardType === 'octagon') {
      const octNorm = Math.max(cheb / 6.45, (ax + az) / 9.16);
      return octNorm > 1.01;
    }
    if (this.boardType === 'round_wood') {
      return Math.hypot(x, z) > 6.72;
    }
    if (this.boardType === 'classic_box') {
      return cheb > 7.20;
    }
    return cheb > 7.62;
  }

  /** Check whether a tapped point on the board plane lies along the wooden rim/edge of the active board */
  private isPointOnBoardRim(x: number, z: number): boolean {
    const ax = Math.abs(x);
    const az = Math.abs(z);
    const cheb = Math.max(ax, az);
    if (this.boardType === 'octagon') {
      const octNorm = Math.max(cheb / 6.45, (ax + az) / 9.16);
      return octNorm >= 0.72 && octNorm <= 1.24;
    }
    if (this.boardType === 'round_wood') {
      const r = Math.hypot(x, z);
      return r >= 5.15 && r <= 7.85;
    }
    if (this.boardType === 'classic_box') {
      return cheb >= 6.45 && cheb <= 8.45;
    }
    // square_classic (15x15 walnut frame)
    return cheb >= 7.05 && cheb <= 8.95;
  }

  /**
   * Playful Easter egg: tapping the wooden board rim sends a real physical vibration ripple
   * across the board, hopping & wobbling nearby pins and rattling resting dice (preserving die faces!).
   */
  public triggerRimTapVibration(tapX: number, tapZ: number) {
    // 1. Tactile wood knock sound + warm ripple ring right where the user tapped the rim!
    this.onRimTap?.(0.95 + Math.random() * 0.18);
    this.spawnShockwave(new THREE.Vector3(tapX, BOARD_TOP_Y + 0.08, tapZ), '#F7D08A');
    this.spawnBurst(new THREE.Vector3(tapX, BOARD_TOP_Y + 0.22, tapZ), '#FFE8A3', 4);

    // 2. Crisp visible physical vibration & rocking recoil on the wooden board itself!
    const tapLen = Math.max(0.1, Math.hypot(tapX, tapZ));
    this.boardShakeDirX = tapX / tapLen;
    this.boardShakeDirZ = tapZ / tapLen;
    this.boardShakeDur = 0.44;
    this.boardShakeTime = this.boardShakeDur;

    // 3. Wave-propagated rattle-hop & cute wobble across grounded stationary 3D pins!
    //    Replace any un-fired stale impulse for the same pin so rapid taps never stack impulses,
    //    and enforce true board-contact gating on delivery (airborne pins NEVER double-jump in mid-air!).
    for (const tv of this.tokenVisuals.values()) {
      if (tv.isAnimating || tv.isThrowingPose) continue;
      // Remove any queued un-fired impulse for this pin before scheduling the fresh wave
      for (let pi = this.pendingRimPinImpulses.length - 1; pi >= 0; pi--) {
        if (this.pendingRimPinImpulses[pi].tv === tv) {
          this.pendingRimPinImpulses.splice(pi, 1);
        }
      }
      const dx = tv.basePos.x - tapX;
      const dz = tv.basePos.z - tapZ;
      const dist = Math.hypot(dx, dz);
      const prox = THREE.MathUtils.clamp(1.16 - dist / 14.5, 0.24, 1.0);
      const inv = dist > 0.05 ? 1 / dist : 1;
      const nx = dist > 0.05 ? dx * inv : Math.cos(tv.tokenIndex * 1.6);
      const nz = dist > 0.05 ? dz * inv : Math.sin(tv.tokenIndex * 1.6);
      const jitterAng = (Math.random() - 0.5) * 0.65;
      const cA = Math.cos(jitterAng);
      const sA = Math.sin(jitterAng);
      const jx = nx * cA - nz * sA;
      const jz = nx * sA + nz * cA;

      this.pendingRimPinImpulses.push({
        tv,
        delay: dist * 0.019 + Math.random() * 0.018,
        // Calibrated for crisp tabletop gravity g=36.0 -> peak height ~0.35..1.12 units with fast natural acceleration!
        jumpVel: 4.6 + prox * 4.2 + Math.random() * 1.1,
        wobble: 0.34 + prox * 0.44,
        dirX: jx,
        dirZ: jz,
        jiggleX: jx * (0.06 + prox * 0.12),
        jiggleZ: jz * (0.06 + prox * 0.12),
      });
    }

    // 4. Vibrate dice: if dice are currently rolling, the table shake physically jolts grounded dice & alters their outcome!
    if (this.isDiceAnimating && this.onRollingDiceRimShake) {
      this.onRollingDiceRimShake(tapX, tapZ);
    } else if (!this.isHoldingDie && !this.isDiceAnimating) {
      const DIE_CONTACT_EPS = 0.045;
      this.dieObjs.forEach((die, idx) => {
        if (!die.visible || this.dieKickAnimating[idx]) return;
        const hop = this.dieRimHops[idx];
        // Real tabletop physics: a die currently flying in mid-air is NOT touching the board,
        // so tapping the rim again MUST NOT re-launch or levitate it! Let gravity bring it back down first.
        if (hop.active && (hop.yOffset > DIE_CONTACT_EPS || hop.velY > 0.6)) {
          return;
        }
        if (hop.active) {
          die.quaternion.copy(hop.baseQuat);
        }

        const dx = die.position.x - tapX;
        const dz = die.position.z - tapZ;
        const dist = Math.hypot(dx, dz);
        const prox = THREE.MathUtils.clamp(1.20 - dist / 14.0, 0.34, 1.0);
        const inv = dist > 0.05 ? 1 / dist : 1;
        const nx = dist > 0.05 ? dx * inv : 0;
        const nz = dist > 0.05 ? dz * inv : 1;

        const scootDist = 0.14 + prox * 0.30;
        let endX = THREE.MathUtils.clamp(die.position.x + nx * scootDist + (Math.random() - 0.5) * 0.10, -4.35, 4.35);
        let endZ = THREE.MathUtils.clamp(die.position.z + nz * scootDist + (Math.random() - 0.5) * 0.10, -4.35, 4.35);

        // Keep resting die safely clear of stationary pins and sibling dice
        for (const tv of this.tokenVisuals.values()) {
          const pdx = endX - tv.basePos.x;
          const pdz = endZ - tv.basePos.z;
          const pd = Math.hypot(pdx, pdz);
          if (pd < DIE_PIN_MIN_DIST) {
            const pInv = pd > 0.01 ? 1 / pd : 1;
            endX = tv.basePos.x + (pd > 0.01 ? pdx * pInv : nx) * (DIE_PIN_MIN_DIST + 0.04);
            endZ = tv.basePos.z + (pd > 0.01 ? pdz * pInv : nz) * (DIE_PIN_MIN_DIST + 0.04);
          }
        }
        for (let otherIdx = 0; otherIdx < this.dieObjs.length; otherIdx++) {
          if (otherIdx === idx) continue;
          const oDie = this.dieObjs[otherIdx];
          if (oDie?.visible) {
            const odx = endX - oDie.position.x;
            const odz = endZ - oDie.position.z;
            const od = Math.hypot(odx, odz);
            if (od < DIE_DIE_MIN_DIST) {
              const oInv = od > 0.01 ? 1 / od : 1;
              endX = oDie.position.x + (od > 0.01 ? odx * oInv : Math.cos(idx * 1.4)) * (DIE_DIE_MIN_DIST + 0.05);
              endZ = oDie.position.z + (od > 0.01 ? odz * oInv : Math.sin(idx * 1.4)) * (DIE_DIE_MIN_DIST + 0.05);
            }
          }
        }
        endX = THREE.MathUtils.clamp(endX, -4.35, 4.35);
        endZ = THREE.MathUtils.clamp(endZ, -4.35, 4.35);

        const yawJitter = (Math.random() - 0.5) * 0.42 * prox;
        const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawJitter);
        hop.baseQuat.copy(yawQ.multiply(die.quaternion.clone()));
        hop.tiltAxis.set(-nz + (Math.random() - 0.5) * 0.4, 0, nx + (Math.random() - 0.5) * 0.4).normalize();
        hop.posX = die.position.x;
        hop.posZ = die.position.z;
        hop.endX = endX;
        hop.endZ = endZ;
        hop.baseY = BOARD_TOP_Y + 0.58;
        // Calibrated for Newtonian gravity g=38.0 -> peak height ~0.35..1.05 units with natural acceleration!
        const launchVelY = 4.9 + prox * 3.8 + Math.random() * 0.8;
        const flightTime = (2 * launchVelY) / 38.0;
        hop.launchVelY = launchVelY;
        hop.velX = (endX - hop.posX) / Math.max(0.18, flightTime);
        hop.velZ = (endZ - hop.posZ) / Math.max(0.18, flightTime);
        hop.yOffset = 0;
        hop.velY = 0;
        hop.tiltAngle = 0;
        hop.tiltVel = (4.8 + prox * 3.6) * (Math.random() > 0.5 ? 1 : -1);
        hop.delay = dist * 0.015;
        hop.launched = false;
        hop.strength = prox;
        hop.active = true;
      });
    }
  }

  private handleWheel = (ev: WheelEvent) => {
    if (this.lobbyOrbit) return;
    ev.preventDefault();
    this.userZoomScale = THREE.MathUtils.clamp(
      this.userZoomScale * (1 + ev.deltaY * 0.0008),
      0.65,
      1.55
    );
    this.markActiveMotion(500);
  };

  private animate = (nowMs = performance.now()) => {
    if (this.disposed || this.contextLost) {
      this.rafId = 0;
      return;
    }
    if (document.hidden) {
      this.rafId = 0;
      return;
    }
    this.rafId = requestAnimationFrame(this.animate);

    const diceMoving =
      this.isDiceAnimating ||
      this.isHoldingDie ||
      this.dieRimHops.some((h) => h.active) ||
      this.dieKickAnimating.some(Boolean);
    let anyPinMoving = false;
    for (const tv of this.tokenVisuals.values()) {
      if (tv.isAnimating || tv.dodgeJumpY > 0.002 || Math.abs(tv.dodgeJumpVel) > 0.01 || tv.hitWobble > 0.01) {
        anyPinMoving = true;
        break;
      }
    }
    const isHighActivity =
      diceMoving ||
      anyPinMoving ||
      this.anims.length > 0 ||
      this.particles.length > 0 ||
      this.isDraggingBoard ||
      this.isAdjustingTilt ||
      this.activePointers.size > 0 ||
      this.boardShakeTime > 0 ||
      this.pendingRimPinImpulses.length > 0 ||
      nowMs < this.activeMotionUntilMs;

    // Adaptive FPS throttling:
    // - Use 12ms threshold during active animations so 60Hz frames (14.5..16.7ms) NEVER drop a frame to 30fps,
    //   while 120Hz displays still cap smoothly around ~60fps!
    // - In Power Save Mode: drops smoothly to ~15fps while idle/waiting & ~12fps in lobby!
    const minFrameMs = this.powerSaveMode
      ? this.lobbyOrbit
        ? 80
        : isHighActivity
        ? 12
        : 64
      : 12;
    if (this.lastFrameMs && nowMs - this.lastFrameMs < minFrameMs) {
      return;
    }

    const dt = this.lastFrameMs ? Math.min((nowMs - this.lastFrameMs) / 1000, 0.05) : 0.016;
    this.lastFrameMs = nowMs;
    this.elapsed += dt;

    if (this.lobbyOrbit) {
      // Main background board is hidden in Lobby (selected miniature board spins inside the menu card instead!)
      return;
    } else {
      // Smoothly damp manual board rotation ONLY (never changed automatically on turn switch!)
      const azAlpha = 1 - Math.exp(-dt * 9.0);
      this.boardAzRad += (this.targetBoardAzRad - this.boardAzRad) * azAlpha;

      const { pos: targetPos, up: targetUp } = this.computeTargetCameraPose(
        this.cameraTiltDeg,
        this.boardAzRad,
        this.viewLeanFacingDeg
      );

      // Smooth overhead glide when perspective lean or spotlight-avoidance shifts
      const posAlpha = 1 - Math.exp(-dt * 6.5);
      this.camLookCurr.lerp(this.camLookTarget, posAlpha);
      this.camPosCurr.lerp(targetPos, posAlpha);
      const horizGap = Math.hypot(targetPos.x - this.camPosCurr.x, targetPos.z - this.camPosCurr.z);
      const arcLift = Math.min(2.2, horizGap * 0.14);

      this.camera.up.copy(targetUp);
      this.camera.position.set(this.camPosCurr.x, this.camPosCurr.y + arcLift, this.camPosCurr.z);
      this.camera.lookAt(this.camLookCurr);
    }

    // Board rim-tap tactile physical vibration (visible tilt, vertical bounce & tabletop rattle from any angle!)
    if (this.boardGroup && this.boardShakeTime > 0) {
      this.boardShakeTime = Math.max(0, this.boardShakeTime - dt);
      const u = 1 - this.boardShakeTime / this.boardShakeDur;
      const damp = Math.exp(-u * 4.6);
      const tiltWave = Math.sin(u * Math.PI * 4.5) * damp;
      const rattleWave = Math.sin(u * Math.PI * 8.5) * damp;
      const crossWave = Math.cos(u * Math.PI * 7.0) * damp;

      // Vertical dip & elastic wooden rebound
      this.boardGroup.position.y = -Math.sin(u * Math.PI * 3.5) * 0.14 * damp;
      // Crisp horizontal tabletop tremor (clearly visible even at 0° top-down view!)
      this.boardGroup.position.x =
        (-this.boardShakeDirX * rattleWave * 0.16) + (-this.boardShakeDirZ * crossWave * 0.065);
      this.boardGroup.position.z =
        (-this.boardShakeDirZ * rattleWave * 0.16) + (this.boardShakeDirX * crossWave * 0.065);
      // Seesaw dip toward the tapped rim & lively torsional buzz!
      this.boardGroup.rotation.x = this.boardShakeDirZ * tiltWave * 0.055;
      this.boardGroup.rotation.z = -this.boardShakeDirX * tiltWave * 0.055;
      this.boardGroup.rotation.y = rattleWave * 0.015;

      if (this.boardShakeTime === 0) {
        this.boardGroup.position.set(0, 0, 0);
        this.boardGroup.rotation.set(0, 0, 0);
      }
    }

    const PIN_CONTACT_EPS = 0.045;
    for (let i = this.pendingRimPinImpulses.length - 1; i >= 0; i--) {
      const imp = this.pendingRimPinImpulses[i];
      imp.delay -= dt;
      if (imp.delay <= 0) {
        this.pendingRimPinImpulses.splice(i, 1);
        // Real tabletop contact rule: ONLY pins physically resting on the wooden board receive the impulse!
        // Pins already flying in mid-air NEVER double-jump or rise higher on rapid taps.
        if (
          !imp.tv.isAnimating &&
          !imp.tv.isThrowingPose &&
          imp.tv.dodgeJumpY <= PIN_CONTACT_EPS &&
          imp.tv.dodgeJumpVel <= 0.6
        ) {
          imp.tv.dodgeJumpY = 0;
          imp.tv.dodgeJumpVel = imp.jumpVel;
          imp.tv.hitWobble = Math.max(imp.tv.hitWobble, imp.wobble);
          imp.tv.hitDirX = imp.dirX;
          imp.tv.hitDirZ = imp.dirZ;
          imp.tv.dodgeCurr.x += imp.jiggleX;
          imp.tv.dodgeCurr.z += imp.jiggleZ;
        }
      }
    }

    const DIE_GRAVITY = 38.0;
    for (let idx = 0; idx < this.dieRimHops.length; idx++) {
      const hop = this.dieRimHops[idx];
      if (!hop.active) continue;
      const die = this.dieObjs[idx];
      if (!die || !die.visible || this.isHoldingDie || this.isDiceAnimating || this.dieKickAnimating[idx]) {
        hop.active = false;
        hop.yOffset = 0;
        hop.velY = 0;
        continue;
      }
      if (!hop.launched) {
        hop.delay -= dt;
        if (hop.delay > 0) continue;
        hop.launched = true;
        hop.yOffset = 0;
        hop.velY = hop.launchVelY;
      }

      // True Newtonian gravity & horizontal motion while airborne!
      hop.yOffset += hop.velY * dt - 0.5 * DIE_GRAVITY * dt * dt;
      hop.velY -= DIE_GRAVITY * dt;
      hop.posX = THREE.MathUtils.clamp(hop.posX + hop.velX * dt, -4.35, 4.35);
      hop.posZ = THREE.MathUtils.clamp(hop.posZ + hop.velZ * dt, -4.35, 4.35);

      // Gentle damped angular wobble around tiltAxis while airborne (bounded so face stays unmistakable!)
      hop.tiltAngle += hop.tiltVel * dt;
      const maxTiltRad = 0.56;
      if (Math.abs(hop.tiltAngle) > maxTiltRad) {
        hop.tiltAngle = Math.sign(hop.tiltAngle) * maxTiltRad;
        hop.tiltVel *= -0.55;
      }
      hop.tiltVel -= hop.tiltAngle * 14.0 * dt;

      if (hop.yOffset <= 0) {
        const impactSpeed = Math.abs(hop.velY);
        hop.yOffset = 0;

        if (impactSpeed > 1.35) {
          this.onRimDieClack?.(THREE.MathUtils.clamp(impactSpeed / 9.5, 0.25, 1.0));
        }

        // Wood-on-wood restitution rebound (0.28) + tabletop friction damping horizontal drift
        const reboundVel = impactSpeed * 0.28;
        hop.velX *= 0.32;
        hop.velZ *= 0.32;
        hop.tiltAngle *= 0.35;
        hop.tiltVel *= -0.35;

        if (reboundVel > 1.45) {
          hop.velY = reboundVel;
        } else {
          // Fully settled back onto the wooden board surface!
          hop.velY = 0;
          hop.velX = 0;
          hop.velZ = 0;
          hop.tiltAngle = 0;
          hop.tiltVel = 0;
          hop.active = false;
          die.position.set(hop.posX, hop.baseY, hop.posZ);
          die.quaternion.copy(hop.baseQuat);
          continue;
        }
      }

      die.position.set(hop.posX, hop.baseY + hop.yOffset, hop.posZ);
      const qTilt = new THREE.Quaternion().setFromAxisAngle(hop.tiltAxis, hop.tiltAngle);
      die.quaternion.copy(qTilt.multiply(hop.baseQuat.clone()));
    }

    // Update active tween animations
    for (let i = this.anims.length - 1; i >= 0; i--) {
      if (this.anims[i].update(dt)) {
        this.anims.splice(i, 1);
      }
    }

    // Idle bounce, reactive dice dodge/deflect wobble, and height-linked contact shadows for all pins!
    for (const tv of this.tokenVisuals.values()) {
      if (tv.reactCooldown > 0) tv.reactCooldown = Math.max(0, tv.reactCooldown - dt);

      if (!tv.isAnimating && !tv.isThrowingPose) {
        // Smoothly glide toward dodge sidestep (or back to exact base spot once die passes!)
        const lerpRate = tv.dodgeTarget.lengthSq() > 0.001 ? 14 : 6.5;
        tv.dodgeCurr.lerp(tv.dodgeTarget, Math.min(1, dt * lerpRate));

        // Integrate pin vertical hop with exact constant gravitational acceleration (g = 36.0) + wood bounce & landing sound!
        if (tv.dodgeJumpY > 0 || tv.dodgeJumpVel > 0) {
          const PIN_GRAVITY = 36.0;
          tv.dodgeJumpY += tv.dodgeJumpVel * dt - 0.5 * PIN_GRAVITY * dt * dt;
          tv.dodgeJumpVel -= PIN_GRAVITY * dt;
          if (tv.dodgeJumpY <= 0) {
            const impactSpeed = Math.abs(tv.dodgeJumpVel);
            tv.dodgeJumpY = 0;

            // Play crisp wooden pin landing clack synced to actual board contact (throttled lightly so 16-pin cascades stay crisp!)
            if (impactSpeed > 1.35 && this.onRimPinLand) {
              const nowMs = performance.now();
              if (nowMs - this.lastRimPinClackMs >= 16) {
                this.lastRimPinClackMs = nowMs;
                this.onRimPinLand(impactSpeed);
              }
            }

            // Realistic small wooden rebound on firm landings (restitution ~0.26), then settle cleanly!
            const reboundVel = impactSpeed * (0.24 + Math.random() * 0.07);
            tv.dodgeJumpVel = reboundVel > 1.55 ? reboundVel : 0;
          }
        }

        // Apply base position + dodge offset + selectable idle bob + dodge hop
        let extraBob = 0;
        if (tv.isSelectable) {
          const isHov = this.hoveredTokenId === tv.tokenId;
          const speed = isHov ? 11 : 6.5;
          extraBob = Math.abs(Math.sin(this.elapsed * speed + tv.tokenIndex)) * (isHov ? 0.42 : 0.24);
          const ringPulse = 1 + Math.sin(this.elapsed * 7) * 0.14;
          tv.ringMesh.scale.setScalar(isHov ? ringPulse * 1.2 : ringPulse);
        }

        tv.root.position.x = tv.basePos.x + tv.dodgeCurr.x;
        tv.root.position.z = tv.basePos.z + tv.dodgeCurr.z;
        tv.root.position.y = tv.basePos.y + extraBob + tv.dodgeJumpY;

        // Keep stationary pins facing their own player's physical seat edge even when the board is manually rotated!
        const effFacingDeg = this.getEffectiveSeatFacingDeg(tv.seatIndex, tv.seatFacingDeg);
        tv.facingYaw = this.boardAzRad - THREE.MathUtils.degToRad(effFacingDeg);
        let yawDiff = tv.facingYaw - tv.model.rotation.y;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        tv.model.rotation.y += yawDiff * Math.min(1, dt * 5.2);

        // Cute damped recoil wobble when a pin deflects a die (or subtle dodge lean!)
        if (tv.hitWobble > 0) {
          tv.hitWobble = Math.max(0, tv.hitWobble - dt);
          const osc = Math.sin(tv.hitWobble * 28) * tv.hitWobble * 0.72;
          tv.model.rotation.x = tv.hitDirZ * osc;
          tv.model.rotation.z = -tv.hitDirX * osc;
          if (tv.hitWobble === 0) {
            tv.model.rotation.x = 0;
            tv.model.rotation.z = 0;
          }
        } else if (tv.dodgeCurr.lengthSq() > 0.002) {
          // Subtle cute lean away while sidestepping an approaching die
          tv.model.rotation.z = -tv.dodgeCurr.x * 0.48;
          tv.model.rotation.x = tv.dodgeCurr.z * 0.48;
        } else {
          tv.model.rotation.x *= Math.max(0, 1 - dt * 10);
          tv.model.rotation.z *= Math.max(0, 1 - dt * 10);
        }
      }

      // Keep drop-shadow & slim team-color base marker pinned cleanly on the board (or recessed pocket) surface beneath pins
      const surfaceY = tv.isInBase ? tv.basePos.y : BOARD_TOP_Y;
      const heightAboveBoard = Math.max(0, tv.root.position.y - surfaceY);
      tv.shadowMesh.position.y = -heightAboveBoard + 0.02;
      const shScale = Math.max(0.45, 1.0 - heightAboveBoard * 0.12) * tv.targetScale;
      tv.shadowMesh.scale.setScalar(shScale);

      const showSoloTeamRing =
        !tv.isInBase &&
        !this.groupedTokenIds.has(tv.tokenId) &&
        !this.knockedBackTokenIds.has(tv.tokenId);
      tv.teamRingMesh.visible = showSoloTeamRing;
      if (showSoloTeamRing) {
        tv.teamRingMesh.position.y = -heightAboveBoard + 0.042;
        tv.teamRingMesh.scale.setScalar(tv.targetScale);
      }

      // Gentle joyful flutter on rank flags held by finished team lead pins!
      if (tv.rankFlagPivot) {
        tv.rankFlagPivot.rotation.y = Math.sin(this.elapsed * 5.2 + tv.seatIndex * 1.4) * 0.22;
      }
    }

    // Smoothly magnet-pull held 3D dice (1..4) into the player's fingertips (curved arc flight when dice are far away!)
    if (!this.lobbyOrbit && this.isHoldingDie) {
      const visibleDice = this.dieObjs.filter((d) => d.visible);
      const holdOffsets = getDiceClusterOffsets(visibleDice.length, 0.66);
      const dragDx = this.dieHoldTargetX - this.dieHoldPrevTargetX;
      const dragDz = this.dieHoldTargetZ - this.dieHoldPrevTargetZ;
      this.dieHoldPrevTargetX = this.dieHoldTargetX;
      this.dieHoldPrevTargetZ = this.dieHoldTargetZ;

      const baseHoldY = BOARD_TOP_Y + 1.18;
      visibleDice.forEach((die, idx) => {
        const [ox, oz] = holdOffsets[idx] ?? [0, 0];
        const { wx: tx, wz: tz } = this.clampDieHoldPoint(this.dieHoldTargetX + ox, this.dieHoldTargetZ + oz);
        const dx = tx - die.position.x;
        const dz = tz - die.position.z;
        const distXZ = Math.hypot(dx, dz);

        if (distXZ > 0.35) {
          // Far die smoothly arcs through the air right into the fingertips while gently spinning!
          const pullAlpha = 1 - Math.exp(-dt * 12.5);
          die.position.x += dx * pullAlpha;
          die.position.z += dz * pullAlpha;
          const arcTargetY = baseHoldY + Math.min(1.85, distXZ * 0.34);
          die.position.y += (arcTargetY - die.position.y) * (1 - Math.exp(-dt * 14.0));
          die.rotation.z -= dx * dt * 4.8;
          die.rotation.x += dz * dt * 4.8;
        } else {
          // Snapped into fingertip grip: ultra-responsive 1:1 follow + tactile hand-roll tilt!
          const snapAlpha = 1 - Math.exp(-dt * 28.0);
          die.position.x += dx * snapAlpha;
          die.position.z += dz * snapAlpha;
          die.position.y += (baseHoldY - die.position.y) * (1 - Math.exp(-dt * 18.0));
          die.rotation.z -= dragDx * 1.15;
          die.rotation.x += dragDz * 1.15;
          if (this.dieMagnetNeedsSpark[idx]) {
            this.dieMagnetNeedsSpark[idx] = false;
            this.spawnBurst(die.position.clone(), '#FFE066', 4);
          }
        }
      });
    }

    // Inviting team-colored pulsing halo directly under EACH visible waiting die!
    if (!this.lobbyOrbit && this.diceClickable && !this.isHoldingDie && !this.isDiceAnimating) {
      const pulse = 1 + Math.sin(this.elapsed * 5.2) * 0.10;
      const wave = 0.58 + Math.sin(this.elapsed * 5.2) * 0.24;
      this.dieReadyRingMat.opacity = wave;
      this.dieReadyWhiteMat.opacity = Math.min(0.95, wave + 0.14);
      this.syncDieReadyRingsNow(pulse);
    } else {
      this.hideAllDieReadyRings();
    }

    // Update burst particles (shared geo/mat -> never dispose per-particle!)
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      p.vel.y -= 12.5 * dt;
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      const remain = 1 - p.life / p.maxLife;
      p.mesh.scale.setScalar(Math.max(0.01, remain));
      if (p.life >= p.maxLife) {
        this.scene.remove(p.mesh);
        this.particles.splice(i, 1);
      }
    }

    // Sync ultra-light height-aware directional contact shadows directly beneath every visible die!
    const dieShadowY = this.boardType === 'square_classic' ? BOARD_TOP_Y + 0.068 : BOARD_TOP_Y + 0.034;
    for (let i = 0; i < this.dieShadowMeshes.length; i++) {
      const sh = this.dieShadowMeshes[i];
      const die = this.dieObjs[i];
      if (!die || !die.visible) {
        sh.visible = false;
        continue;
      }
      sh.visible = true;
      const hAbove = Math.max(0, die.position.y - (BOARD_TOP_Y + 0.58));
      sh.position.set(die.position.x - hAbove * 0.16, dieShadowY, die.position.z - hAbove * 0.05);
      const shScale = Math.max(0.65, die.scale.x * (1.0 + hAbove * 0.14));
      sh.scale.setScalar(shScale);
      (sh.material as THREE.MeshBasicMaterial).opacity = Math.max(0.14, 0.62 - hAbove * 0.09);
    }

    // Keep every living group's rings & train connectors smoothly tracking live pin positions!
    this.updateLiveGroupLinks();

    this.shadowDirty = false;
    this.renderer.render(this.scene, this.camera);
  };

  public dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.clearPanHoldState(false);
    this.clearActiveAnims();
    window.removeEventListener('resize', this.handleResize);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    const el = this.renderer.domElement;
    el.removeEventListener('pointermove', this.handlePointerMove);
    el.removeEventListener('pointerdown', this.handlePointerDown);
    el.removeEventListener('pointerup', this.handlePointerUp);
    el.removeEventListener('pointercancel', this.handlePointerUp);
    el.removeEventListener('wheel', this.handleWheel);
    el.removeEventListener('webglcontextlost', this.handleContextLost, false);
    el.removeEventListener('webglcontextrestored', this.handleContextRestored, false);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    if (el.parentElement === this.container) {
      this.container.removeChild(el);
    }
  }
}
