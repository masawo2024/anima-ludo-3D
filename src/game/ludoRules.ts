import type { CharacterId, TeamColorDef } from '../data/characters';

export type BoardType = 'octagon' | 'classic_box' | 'square_classic';
export type PlayerType = 'human' | 'cpu' | 'none';
/** Which edge of the screen/tablet the player is sitting at: 0=Bottom, 90=Left, 180=Top, 270=Right */
export type SeatOrientation = 0 | 90 | 180 | 270;

export interface PlayerConfig {
  seatIndex: number; // 0: Top-Left, 1: Top-Right, 2: Bottom-Right, 3: Bottom-Left
  type: PlayerType;
  characterId: CharacterId;
  name: string;
  facingDeg: SeatOrientation;
}

export interface TokenState {
  id: string; // e.g. "p0-t2"
  seatIndex: number;
  tokenIndex: number; // 0..3
  /**
   * -1 = waiting in home base
   * 0 .. lastTrackProgress = outer track
   * goalZoneMin .. goalZoneMax = 4 sequential goal slots packed deepest -> frontmost
   */
  progress: number;
  finished: boolean;
  /** Alive group ID when Group Move Mode is active (shared by >=2 unfinished pins) */
  groupId?: string;
}

export interface OptionalRules {
  /** Disallow landing/deploying onto a square already occupied by one of your own pins */
  noStackOwnPins: boolean;
  /** Entering the colored goal zone immediately counts as reaching Goal */
  instantGoalOnEntry: boolean;
  /** Roll as many dice simultaneously as your largest stack of pins on a single square (up to 4) */
  stackCountDice: boolean;
  /** Group Move Mode: stacked pins form a conga-line group, roll groupSize dice, capture with any member & wipe all if hit */
  groupMoveMode: boolean;
}

export const DEFAULT_OPTIONAL_RULES: OptionalRules = {
  noStackOwnPins: false,
  instantGoalOnEntry: false,
  stackCountDice: false,
  groupMoveMode: true,
};

export interface GroupMemberMove {
  tokenId: string;
  seatIndex: number;
  tokenIndex: number;
  fromProgress: number;
  toProgress: number;
  pathProgresses: number[];
  isGoal: boolean;
  capturedTokenIds: string[];
}

export interface MoveOption {
  tokenId: string;
  seatIndex: number;
  tokenIndex: number;
  fromProgress: number;
  toProgress: number;
  pathProgresses: number[];
  isDeploy: boolean;
  isGoal: boolean;
  capturedTokenIds: string[];
  /** Present when moving a living 2..4 pin group in Group Move Mode (ordered front-to-back) */
  groupMemberMoves?: GroupMemberMove[];
  /** All token IDs belonging to this group so clicking any member triggers the group move */
  groupTokenIds?: string[];
}

export interface BoardSpec {
  id: BoardType;
  label: string;
  shortDesc: string;
  gridCenter: number;
  cellSize: number;
  mainTrackLen: number;
  lastTrackProgress: number;
  homeStretchFirst: number;
  goalZoneMin: number;
  goalZoneMax: number;
  seatStartOffset: readonly [number, number, number, number];
  outerTrackRC: [number, number][];
  homeStretchRC: Record<number, [number, number][]>;
  homeBaseSpotsRC: Record<number, [number, number][]>;
  homeFocusRC: [number, number][];
  teamColors: TeamColorDef[];
}

export const BOARD_SPECS: Record<BoardType, BoardSpec> = {
  // 1. DEFAULT: Octagonal natural wood Ludo board (32-cell outer loop + 4 center-shifted colored goal dots + 4 triangular corner trays!)
  octagon: {
    id: 'octagon',
    label: '八角形ウッド',
    shortDesc: '32マス・テンポ抜群（おすすめ）',
    gridCenter: 5,
    cellSize: 1.24,
    mainTrackLen: 32,
    lastTrackProgress: 31,
    homeStretchFirst: 32,
    goalZoneMin: 32,
    goalZoneMax: 35,
    seatStartOffset: [0, 8, 16, 24],
    outerTrackRC: [
      // 0..7 (Red START -> up to Yellow goal entry shifted 0.5 cells inward at [0.50, 5]!)
      [4, 1], [4, 2], [4, 3], [4, 4],
      [3, 4], [2, 4], [1, 4], [0.50, 5],
      // 8..15 (Yellow START -> right to Green goal entry at [5, 9.50]!)
      [1, 6], [2, 6], [3, 6], [4, 6],
      [4, 7], [4, 8], [4, 9], [5, 9.50],
      // 16..23 (Green START -> down to Blue goal entry at [9.50, 5]!)
      [6, 9], [6, 8], [6, 7], [6, 6],
      [7, 6], [8, 6], [9, 6], [9.50, 5],
      // 24..31 (Blue START -> left to Red goal entry at [5, 0.50]!)
      [9, 4], [8, 4], [7, 4], [6, 4],
      [6, 3], [6, 2], [6, 1], [5, 0.50],
    ],
    // 4 colored goal circles evenly spaced right beside the 5th outer tip hole (0.50 -> 1.45 -> 2.40 -> 3.35 -> 4.30!)
    homeStretchRC: {
      0: [[5, 1.45], [5, 2.40], [5, 3.35], [5, 4.30]], // Red (Left -> center)
      1: [[1.45, 5], [2.40, 5], [3.35, 5], [4.30, 5]], // Yellow (Top -> center)
      2: [[5, 8.55], [5, 7.60], [5, 6.65], [5, 5.70]], // Green (Right -> center)
      3: [[8.55, 5], [7.60, 5], [6.65, 5], [5.70, 5]], // Blue (Bottom -> center)
    },
    // 4 pins nestled neatly inside each corner's rounded triangular recessed pocket!
    homeBaseSpotsRC: {
      0: [[2.64, 1.38], [1.96, 2.04], [1.28, 2.68], [2.66, 2.62]], // Red (TL triangle)
      1: [[1.28, 7.32], [1.96, 7.96], [2.64, 8.62], [2.66, 7.38]], // Yellow (TR triangle)
      2: [[7.34, 7.38], [7.36, 8.62], [8.04, 7.96], [8.72, 7.32]], // Green (BR triangle)
      3: [[7.34, 2.62], [7.36, 1.38], [8.04, 2.04], [8.72, 2.68]], // Blue (BL triangle)
    },
    homeFocusRC: [
      [2.16, 2.16],
      [2.16, 7.84],
      [7.84, 7.84],
      [7.84, 2.16],
    ],
    teamColors: [
      { id: 0, name: 'あか', hex: '#D62828', softHex: '#FDE4E4', woodStainHex: '#C92424', deepHex: '#941616' },
      { id: 1, name: 'きいろ', hex: '#F2B705', softHex: '#FEF5D4', woodStainHex: '#E5A808', deepHex: '#A67500' },
      { id: 2, name: 'みどり', hex: '#2B7A3B', softHex: '#DFF3E3', woodStainHex: '#256E34', deepHex: '#184F23' },
      { id: 3, name: 'あお', hex: '#5D9CEC', softHex: '#E4F0FD', woodStainHex: '#639CE3', deepHex: '#2E62A8' },
    ],
  },

  // 2. Classic Wooden Box Ludo (11x11 cross, 40-cell outer loop + 4 recessed goal holes + 4 circular corner homes)
  classic_box: {
    id: 'classic_box',
    label: '木箱クラシック',
    shortDesc: '40マス・丸穴ペグ木箱',
    gridCenter: 5,
    cellSize: 1.18,
    mainTrackLen: 40,
    lastTrackProgress: 39,
    homeStretchFirst: 40,
    goalZoneMin: 40,
    goalZoneMax: 43,
    seatStartOffset: [0, 10, 20, 30],
    outerTrackRC: [
      [4, 0], [4, 1], [4, 2], [4, 3], [4, 4],
      [3, 4], [2, 4], [1, 4], [0, 4], [0, 5],
      [0, 6], [1, 6], [2, 6], [3, 6], [4, 6],
      [4, 7], [4, 8], [4, 9], [4, 10], [5, 10],
      [6, 10], [6, 9], [6, 8], [6, 7], [6, 6],
      [7, 6], [8, 6], [9, 6], [10, 6], [10, 5],
      [10, 4], [9, 4], [8, 4], [7, 4], [6, 4],
      [6, 3], [6, 2], [6, 1], [6, 0], [5, 0],
    ],
    homeStretchRC: {
      0: [[5, 1], [5, 2], [5, 3], [5, 4]],
      1: [[1, 5], [2, 5], [3, 5], [4, 5]],
      2: [[5, 9], [5, 8], [5, 7], [5, 6]],
      3: [[9, 5], [8, 5], [7, 5], [6, 5]],
    },
    // 100% 4-way symmetric around gridCenter=5, flush with outer cross hole rims (matching the original wooden box!)
    homeBaseSpotsRC: {
      0: [[0.33, 0.33], [0.33, 1.17], [1.17, 0.33], [1.17, 1.17]],
      1: [[0.33, 8.83], [0.33, 9.67], [1.17, 8.83], [1.17, 9.67]],
      2: [[8.83, 8.83], [8.83, 9.67], [9.67, 8.83], [9.67, 9.67]],
      3: [[8.83, 0.33], [8.83, 1.17], [9.67, 0.33], [9.67, 1.17]],
    },
    homeFocusRC: [
      [0.75, 0.75],
      [0.75, 9.25],
      [9.25, 9.25],
      [9.25, 0.75],
    ],
    teamColors: [
      { id: 0, name: 'みどり', hex: '#2B9A48', softHex: '#DFF5E5', woodStainHex: '#2B9A48', deepHex: '#18662D' },
      { id: 1, name: 'あか', hex: '#C8372D', softHex: '#FCE3E1', woodStainHex: '#C8372D', deepHex: '#8E1F18' },
      { id: 2, name: 'あお', hex: '#3E7FD6', softHex: '#E1EEFC', woodStainHex: '#3E7FD6', deepHex: '#1F5199' },
      { id: 3, name: 'きいろ', hex: '#F0A422', softHex: '#FEF3D6', woodStainHex: '#F0A422', deepHex: '#A66909' },
    ],
  },

  // 3. Standard 15x15 Square Wooden Ludo (the original board we built first!)
  square_classic: {
    id: 'square_classic',
    label: 'スタンダード15×15',
    shortDesc: '52マス・じっくり木製盤',
    gridCenter: 7,
    cellSize: 1.0,
    mainTrackLen: 52,
    lastTrackProgress: 50,
    homeStretchFirst: 51,
    goalZoneMin: 52,
    goalZoneMax: 55,
    seatStartOffset: [0, 13, 26, 39],
    outerTrackRC: [
      [6, 1], [6, 2], [6, 3], [6, 4], [6, 5],
      [5, 6], [4, 6], [3, 6], [2, 6], [1, 6], [0, 6],
      [0, 7], [0, 8],
      [1, 8], [2, 8], [3, 8], [4, 8], [5, 8],
      [6, 9], [6, 10], [6, 11], [6, 12], [6, 13], [6, 14],
      [7, 14], [8, 14],
      [8, 13], [8, 12], [8, 11], [8, 10], [8, 9],
      [9, 8], [10, 8], [11, 8], [12, 8], [13, 8], [14, 8],
      [14, 7], [14, 6],
      [13, 6], [12, 6], [11, 6], [10, 6], [9, 6],
      [8, 5], [8, 4], [8, 3], [8, 2], [8, 1], [8, 0],
      [7, 0], [6, 0],
    ],
    homeStretchRC: {
      0: [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
      1: [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
      2: [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
      3: [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
    },
    homeBaseSpotsRC: {
      0: [[1.65, 1.65], [1.65, 3.35], [3.35, 1.65], [3.35, 3.35]],
      1: [[1.65, 10.65], [1.65, 12.35], [3.35, 10.65], [3.35, 12.35]],
      2: [[10.65, 10.65], [10.65, 12.35], [12.35, 10.65], [12.35, 12.35]],
      3: [[10.65, 1.65], [10.65, 3.35], [12.35, 1.65], [12.35, 3.35]],
    },
    homeFocusRC: [
      [2.5, 2.5],
      [2.5, 11.5],
      [11.5, 11.5],
      [11.5, 2.5],
    ],
    teamColors: [
      { id: 0, name: 'あか', hex: '#D9534F', softHex: '#FBE4E3', woodStainHex: '#C9544D', deepHex: '#9E2E2B' },
      { id: 1, name: 'みどり', hex: '#46A368', softHex: '#E1F5E8', woodStainHex: '#4C9A69', deepHex: '#2A6E43' },
      { id: 2, name: 'きいろ', hex: '#E6AE2E', softHex: '#FDF3D7', woodStainHex: '#DFAC38', deepHex: '#A67812' },
      { id: 3, name: 'あお', hex: '#4589C8', softHex: '#E2EFFA', woodStainHex: '#4982B8', deepHex: '#255A8E' },
    ],
  },
};

export const BOARD_LIST: BoardSpec[] = [
  BOARD_SPECS.octagon,
  BOARD_SPECS.classic_box,
  BOARD_SPECS.square_classic,
];

export function getBoardSpec(boardType: BoardType): BoardSpec {
  return BOARD_SPECS[boardType];
}

export function getBoardTeamColors(boardType: BoardType, colorShift = 0): TeamColorDef[] {
  const base = BOARD_SPECS[boardType].teamColors;
  const shift = ((colorShift % 4) + 4) % 4;
  if (shift === 0) return base;
  return [0, 1, 2, 3].map((i) => ({ ...base[(i + shift) % 4], id: i }));
}

export function toGlobalTrackIndex(
  boardType: BoardType,
  seatIndex: number,
  progress: number
): number | null {
  const spec = BOARD_SPECS[boardType];
  if (progress < 0 || progress > spec.lastTrackProgress) return null;
  return (spec.seatStartOffset[seatIndex] + progress) % spec.mainTrackLen;
}

export function getTokenBoardRC(
  boardType: BoardType,
  seatIndex: number,
  tokenIndex: number,
  progress: number
): [number, number] {
  const spec = BOARD_SPECS[boardType];
  if (progress === -1) {
    return spec.homeBaseSpotsRC[seatIndex][tokenIndex];
  }
  if (progress <= spec.lastTrackProgress) {
    const gIdx = (spec.seatStartOffset[seatIndex] + progress) % spec.mainTrackLen;
    return spec.outerTrackRC[gIdx];
  }
  const stretch = spec.homeStretchRC[seatIndex];
  const idx = Math.max(0, Math.min(stretch.length - 1, progress - spec.homeStretchFirst));
  return stretch[idx];
}

export function getNextGoalSlot(
  boardType: BoardType,
  tokens: TokenState[],
  seatIndex: number
): number {
  const spec = BOARD_SPECS[boardType];
  const finishedCount = tokens.filter((t) => t.seatIndex === seatIndex && t.finished).length;
  return spec.goalZoneMax - finishedCount;
}

export function promoteContiguousGoalTokens(
  boardType: BoardType,
  tokens: TokenState[],
  seatIndex: number
): { tokens: TokenState[]; promotedCount: number } {
  const spec = BOARD_SPECS[boardType];
  const updated = tokens.map((t) => ({ ...t }));
  let promotedCount = 0;

  while (true) {
    const nextSlot = getNextGoalSlot(boardType, updated, seatIndex);
    if (nextSlot < spec.goalZoneMin) break;
    const standing = updated.find(
      (t) => t.seatIndex === seatIndex && !t.finished && t.progress === nextSlot
    );
    if (!standing) break;
    standing.finished = true;
    promotedCount += 1;
  }

  return { tokens: updated, promotedCount };
}

export function isExtraRoll(diceValues: number[]): boolean {
  if (diceValues.length === 0) return false;
  if (diceValues.length === 1) return diceValues[0] === 6;
  // Multi-dice: ALL dice showing the same number (doubles / triples / quads) grants an extra roll!
  return diceValues.every((v) => v === diceValues[0]);
}

/**
 * Reconcile living groups for Group Move Mode:
 * - Waiting (-1) or finished pins leave their group.
 * - Any 2+ unfinished pins of the same seat sharing a track square merge into one group.
 * - Any group with fewer than 2 unfinished pins on the board dissolves.
 */
export function reconcileGroups(
  boardType: BoardType,
  tokens: TokenState[],
  enabled: boolean
): TokenState[] {
  if (!enabled) {
    return tokens.map((t) => (t.groupId ? { ...t, groupId: undefined } : { ...t }));
  }

  const spec = BOARD_SPECS[boardType];
  const updated = tokens.map((t) => {
    if (t.finished || t.progress < 0) {
      return { ...t, groupId: undefined };
    }
    return { ...t };
  });

  // For each seat, merge any tokens sharing the same track square into a single groupId
  for (let seat = 0; seat < 4; seat++) {
    const active = updated.filter((t) => t.seatIndex === seat && !t.finished && t.progress >= 0);
    if (active.length < 2) {
      for (const t of active) t.groupId = undefined;
      continue;
    }

    // Union-Find over active indices: tokens with same existing groupId OR same track square are connected!
    const parent = active.map((_, i) => i);
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    const unite = (a: number, b: number) => {
      const ra = find(a);
      const rb = find(b);
      if (ra !== rb) parent[rb] = ra;
    };

    for (let i = 0; i < active.length; i++) {
      for (let j = i + 1; j < active.length; j++) {
        const ti = active[i];
        const tj = active[j];
        const sameGroup = Boolean(ti.groupId && ti.groupId === tj.groupId);
        const sameTrackSquare =
          ti.progress <= spec.lastTrackProgress &&
          tj.progress <= spec.lastTrackProgress &&
          ti.progress === tj.progress;
        if (sameGroup || sameTrackSquare) {
          unite(i, j);
        }
      }
    }

    const clusters = new Map<number, TokenState[]>();
    for (let i = 0; i < active.length; i++) {
      const r = find(i);
      const list = clusters.get(r) ?? [];
      list.push(active[i]);
      clusters.set(r, list);
    }

    for (const members of clusters.values()) {
      if (members.length >= 2) {
        const minTok = Math.min(...members.map((m) => m.tokenIndex));
        const gid = `g-${seat}-${minTok}`;
        for (const m of members) m.groupId = gid;
      } else {
        members[0].groupId = undefined;
      }
    }
  }

  return updated;
}

/** Returns the largest living group size (0, or 2..4) for a seat in Group Move Mode */
export function getMaxAliveGroupSize(
  boardType: BoardType,
  tokens: TokenState[],
  seatIndex: number
): number {
  const normalized = reconcileGroups(boardType, tokens, true);
  const counts = new Map<string, number>();
  let maxSize = 0;
  for (const tok of normalized) {
    if (tok.seatIndex !== seatIndex || tok.finished || !tok.groupId) continue;
    const next = (counts.get(tok.groupId) ?? 0) + 1;
    counts.set(tok.groupId, next);
    if (next > maxSize) maxSize = next;
  }
  return maxSize >= 2 ? maxSize : 0;
}

/** Expand directly captured enemy tokens so hitting ANY member of an enemy group knocks back the ENTIRE group! */
export function expandCapturedGroupTokens(
  tokens: TokenState[],
  directCapturedIds: string[],
  groupMoveMode: boolean
): string[] {
  if (!groupMoveMode || directCapturedIds.length === 0) return directCapturedIds;
  const result = new Set<string>(directCapturedIds);
  const hitGroupIds = new Set<string>();
  for (const tid of directCapturedIds) {
    const tok = tokens.find((t) => t.id === tid);
    if (tok?.groupId) hitGroupIds.add(tok.groupId);
  }
  if (hitGroupIds.size > 0) {
    for (const tok of tokens) {
      if (!tok.finished && tok.progress >= 0 && tok.groupId && hitGroupIds.has(tok.groupId)) {
        result.add(tok.id);
      }
    }
  }
  return Array.from(result);
}

/** Returns the largest number of a player's active pins currently stacked on any single board square (0..4) */
export function getMaxOwnStackOnTrack(
  boardType: BoardType,
  tokens: TokenState[],
  seatIndex: number
): number {
  const counts = new Map<number, number>();
  let maxStack = 0;
  for (const tok of tokens) {
    if (tok.seatIndex !== seatIndex || tok.finished) continue;
    const gIdx = toGlobalTrackIndex(boardType, seatIndex, tok.progress);
    if (gIdx === null) continue;
    const next = (counts.get(gIdx) ?? 0) + 1;
    counts.set(gIdx, next);
    if (next > maxStack) maxStack = next;
  }
  return maxStack;
}

/** Compute how many dice (1..4) the active player rolls on this turn */
export function computeTurnDiceCount(params: {
  baseDiceCount: number;
  turnCount: number;
  accelTurnThreshold: number;
  optionalRules: OptionalRules;
  boardType: BoardType;
  tokens: TokenState[];
  seatIndex: number;
}): {
  count: number;
  stackBonusActive: boolean;
  groupBonusActive: boolean;
  aliveGroupSize: number;
  maxStack: number;
  accelActive: boolean;
} {
  const base = Math.max(1, Math.min(4, Math.floor(params.baseDiceCount)));
  const accelActive =
    params.accelTurnThreshold > 0 && params.turnCount >= params.accelTurnThreshold && base < 4;
  let count = accelActive ? Math.min(4, base + 1) : base;

  const aliveGroupSize = params.optionalRules.groupMoveMode
    ? getMaxAliveGroupSize(params.boardType, params.tokens, params.seatIndex)
    : 0;
  const groupBonusActive = params.optionalRules.groupMoveMode && aliveGroupSize > count;
  if (groupBonusActive) {
    count = Math.min(4, aliveGroupSize);
  }

  const maxStack = params.optionalRules.stackCountDice
    ? getMaxOwnStackOnTrack(params.boardType, params.tokens, params.seatIndex)
    : 0;
  const stackBonusActive = params.optionalRules.stackCountDice && maxStack > count;
  if (stackBonusActive) {
    count = Math.min(4, maxStack);
  }

  return { count, stackBonusActive, groupBonusActive, aliveGroupSize, maxStack, accelActive };
}

export function getLegalMoves(
  boardType: BoardType,
  rawTokens: TokenState[],
  seatIndex: number,
  diceValues: number[],
  rules: OptionalRules = DEFAULT_OPTIONAL_RULES
): MoveOption[] {
  const spec = BOARD_SPECS[boardType];
  const tokens = rules.groupMoveMode
    ? reconcileGroups(boardType, rawTokens, true)
    : rawTokens;
  const myTokens = tokens.filter((t) => t.seatIndex === seatIndex);
  const nextGoalSlot = getNextGoalSlot(boardType, tokens, seatIndex);
  if (nextGoalSlot < spec.goalZoneMin) return [];

  const totalSteps = diceValues.reduce((acc, v) => acc + v, 0);
  const canDeploy = diceValues.some((v) => v === 5 || v === 6);
  const moves: MoveOption[] = [];
  const handledGroupIds = new Set<string>();

  for (const tok of myTokens) {
    if (tok.finished) continue;

    if (tok.progress === -1) {
      if (canDeploy) {
        const destGlobal = toGlobalTrackIndex(boardType, seatIndex, 0)!;
        // Optional rule: prevent deploying onto Start if another of your own pins already occupies it
        if (rules.noStackOwnPins) {
          const ownOnStart = myTokens.some(
            (other) => other.id !== tok.id && !other.finished && other.progress === 0
          );
          if (ownOnStart) continue;
        }
        const directCaptured = tokens
          .filter(
            (other) =>
              other.seatIndex !== seatIndex &&
              !other.finished &&
              toGlobalTrackIndex(boardType, other.seatIndex, other.progress) === destGlobal
          )
          .map((o) => o.id);
        const captured = expandCapturedGroupTokens(tokens, directCaptured, rules.groupMoveMode);

        moves.push({
          tokenId: tok.id,
          seatIndex,
          tokenIndex: tok.tokenIndex,
          fromProgress: -1,
          toProgress: 0,
          pathProgresses: [0],
          isDeploy: true,
          isGoal: false,
          capturedTokenIds: captured,
        });
      }
      continue;
    }

    // Group Move Mode: move the entire living group together as a conga-line train!
    if (rules.groupMoveMode && tok.groupId) {
      if (handledGroupIds.has(tok.groupId)) continue;
      handledGroupIds.add(tok.groupId);

      // Order group members front-to-back (highest progress first; tie-break lowest tokenIndex)
      const members = myTokens
        .filter((m) => !m.finished && m.groupId === tok.groupId)
        .sort((a, b) => (b.progress !== a.progress ? b.progress - a.progress : a.tokenIndex - b.tokenIndex));

      if (members.length >= 2) {
        const lead = members[0];
        const leadRawTarget = lead.progress + totalSteps;
        const simTokens = tokens.map((t) => ({ ...t }));
        const memberMoves: GroupMemberMove[] = [];
        const allCaptured = new Set<string>();

        for (let idx = 0; idx < members.length; idx++) {
          const m = members[idx];
          const desiredRaw = idx === 0 ? leadRawTarget : Math.max(m.progress, leadRawTarget - idx);

          if (desiredRaw <= m.progress) {
            memberMoves.push({
              tokenId: m.id,
              seatIndex,
              tokenIndex: m.tokenIndex,
              fromProgress: m.progress,
              toProgress: m.progress,
              pathProgresses: [],
              isGoal: false,
              capturedTokenIds: [],
            });
            continue;
          }

          const slot = getNextGoalSlot(boardType, simTokens, seatIndex);
          const canEnterGoal = slot >= spec.goalZoneMin;
          const isGoal =
            canEnterGoal &&
            (rules.instantGoalOnEntry ? desiredRaw >= spec.homeStretchFirst : desiredRaw >= slot);
          let targetProgress = isGoal ? slot : desiredRaw;

          // Prevent overlapping in the goal stretch when multiple followers approach together
          if (!isGoal && targetProgress >= spec.homeStretchFirst) {
            while (
              targetProgress >= spec.homeStretchFirst &&
              simTokens.some(
                (other) =>
                  other.seatIndex === seatIndex &&
                  other.id !== m.id &&
                  other.progress === targetProgress
              )
            ) {
              targetProgress -= 1;
            }
            if (targetProgress <= m.progress) {
              targetProgress = m.progress;
            }
          }

          const pathProgresses: number[] = [];
          for (let p = m.progress + 1; p <= targetProgress; p++) {
            pathProgresses.push(p);
          }

          const destGlobal =
            pathProgresses.length > 0 ? toGlobalTrackIndex(boardType, seatIndex, targetProgress) : null;
          let memCaptured: string[] = [];
          if (destGlobal !== null) {
            const direct = tokens
              .filter(
                (other) =>
                  other.seatIndex !== seatIndex &&
                  !other.finished &&
                  toGlobalTrackIndex(boardType, other.seatIndex, other.progress) === destGlobal
              )
              .map((o) => o.id);
            memCaptured = expandCapturedGroupTokens(tokens, direct, true);
            for (const cid of memCaptured) allCaptured.add(cid);
          }

          // Update simulated token state for subsequent followers' goal slots
          const simSelf = simTokens.find((t) => t.id === m.id);
          if (simSelf) {
            simSelf.progress = targetProgress;
            simSelf.finished = isGoal;
          }

          memberMoves.push({
            tokenId: m.id,
            seatIndex,
            tokenIndex: m.tokenIndex,
            fromProgress: m.progress,
            toProgress: targetProgress,
            pathProgresses,
            isGoal,
            capturedTokenIds: memCaptured,
          });
        }

        const leadMove = memberMoves[0];
        if (leadMove && leadMove.pathProgresses.length > 0) {
          moves.push({
            tokenId: lead.id,
            seatIndex,
            tokenIndex: lead.tokenIndex,
            fromProgress: leadMove.fromProgress,
            toProgress: leadMove.toProgress,
            pathProgresses: leadMove.pathProgresses,
            isDeploy: false,
            isGoal: memberMoves.some((mm) => mm.isGoal),
            capturedTokenIds: Array.from(allCaptured),
            groupMemberMoves: memberMoves,
            groupTokenIds: members.map((m) => m.id),
          });
        }
        continue;
      }
    }

    const rawTarget = tok.progress + totalSteps;
    // Optional rule: entering the colored goal zone immediately finishes the pin in the deepest open goal slot!
    const isGoal = rules.instantGoalOnEntry
      ? rawTarget >= spec.homeStretchFirst
      : rawTarget >= nextGoalSlot;
    const targetProgress = isGoal ? nextGoalSlot : rawTarget;

    if (targetProgress >= spec.homeStretchFirst && !isGoal) {
      const occupiedInGoalZone = myTokens.some(
        (other) => other.id !== tok.id && other.progress === targetProgress
      );
      if (occupiedInGoalZone) continue;
    }

    // Optional rule: prevent landing on an outer-track square already occupied by one of your own pins
    const destGlobal = toGlobalTrackIndex(boardType, seatIndex, targetProgress);
    if (rules.noStackOwnPins && destGlobal !== null) {
      const ownOnDest = myTokens.some(
        (other) =>
          other.id !== tok.id &&
          !other.finished &&
          toGlobalTrackIndex(boardType, other.seatIndex, other.progress) === destGlobal
      );
      if (ownOnDest) continue;
    }

    const pathProgresses: number[] = [];
    for (let p = tok.progress + 1; p <= targetProgress; p++) {
      pathProgresses.push(p);
    }
    if (pathProgresses.length === 0) continue;

    let captured: string[] = [];
    if (destGlobal !== null) {
      const direct = tokens
        .filter(
          (other) =>
            other.seatIndex !== seatIndex &&
            !other.finished &&
            toGlobalTrackIndex(boardType, other.seatIndex, other.progress) === destGlobal
        )
        .map((o) => o.id);
      captured = expandCapturedGroupTokens(tokens, direct, rules.groupMoveMode);
    }

    moves.push({
      tokenId: tok.id,
      seatIndex,
      tokenIndex: tok.tokenIndex,
      fromProgress: tok.progress,
      toProgress: targetProgress,
      pathProgresses,
      isDeploy: false,
      isGoal,
      capturedTokenIds: captured,
    });
  }

  return moves;
}

export function chooseCpuMove(
  boardType: BoardType,
  tokens: TokenState[],
  moves: MoveOption[],
  rules: OptionalRules = DEFAULT_OPTIONAL_RULES
): MoveOption {
  if (moves.length === 1) return moves[0];
  const spec = BOARD_SPECS[boardType];

  let best = moves[0];
  let bestScore = -Infinity;

  for (const m of moves) {
    let score = 0;

    if (m.capturedTokenIds.length > 0) {
      score += 120 * m.capturedTokenIds.length;
    }
    if (m.isGoal) {
      score += 110;
    }
    if (m.isDeploy) {
      score += 75;
    }
    if (m.fromProgress <= spec.lastTrackProgress && m.toProgress > spec.lastTrackProgress) {
      score += 65;
    }
    score += (m.toProgress / spec.goalZoneMax) * 50;

    const curGlobal = toGlobalTrackIndex(boardType, m.seatIndex, m.fromProgress);
    const destGlobal = toGlobalTrackIndex(boardType, m.seatIndex, m.toProgress);

    // When stackCountDice or groupMoveMode is enabled, reward stacking onto your own pin to form/grow a group!
    if ((rules.stackCountDice || rules.groupMoveMode) && destGlobal !== null && !m.groupMemberMoves) {
      const ownAtDest = tokens.filter(
        (t) =>
          t.seatIndex === m.seatIndex &&
          t.id !== m.tokenId &&
          !t.finished &&
          toGlobalTrackIndex(boardType, t.seatIndex, t.progress) === destGlobal
      ).length;
      if (ownAtDest > 0) {
        score += (rules.groupMoveMode ? 48 : 34) * ownAtDest;
      }
    }
    // Reward advancing a living group toward goal!
    if (m.groupMemberMoves && m.groupMemberMoves.length >= 2) {
      score += 22 * m.groupMemberMoves.length;
    }

    for (const other of tokens) {
      if (other.seatIndex === m.seatIndex || other.finished) continue;
      const og = toGlobalTrackIndex(boardType, other.seatIndex, other.progress);
      if (og === null) continue;
      if (curGlobal !== null) {
        const distNow = (curGlobal - og + spec.mainTrackLen) % spec.mainTrackLen;
        if (distNow >= 1 && distNow <= 6) score += 28;
      }
      if (destGlobal !== null) {
        const distAfter = (destGlobal - og + spec.mainTrackLen) % spec.mainTrackLen;
        if (distAfter >= 1 && distAfter <= 6) score -= 22;
      }
    }

    score += Math.random() * 6;

    if (score > bestScore) {
      bestScore = score;
      best = m;
    }
  }

  return best;
}

export function createInitialTokens(players: PlayerConfig[]): TokenState[] {
  const tokens: TokenState[] = [];
  for (const p of players) {
    if (p.type === 'none') continue;
    for (let t = 0; t < 4; t++) {
      tokens.push({
        id: `p${p.seatIndex}-t${t}`,
        seatIndex: p.seatIndex,
        tokenIndex: t,
        progress: -1,
        finished: false,
      });
    }
  }
  return tokens;
}
