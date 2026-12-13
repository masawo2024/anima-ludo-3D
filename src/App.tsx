import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Camera,
  Compass,
  Crown,
  Dices,
  Download,
  FastForward,
  Flame,
  Home,
  Play,
  RotateCcw,
  RotateCw,
  Settings,
  User,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { voiceEngine } from './audio/voiceEngine';
import { CHARACTERS, CharacterId, getCharacter } from './data/characters';
import {
  BOARD_LIST,
  BoardType,
  DEFAULT_OPTIONAL_RULES,
  MoveOption,
  OptionalRules,
  PlayerConfig,
  PlayerType,
  SeatOrientation,
  TokenState,
  chooseCpuMove,
  createInitialTokens,
  getBoardSpec,
  getBoardTeamColors,
  getLegalMoves,
  getNextGoalSlot,
  isExtraRoll,
  promoteContiguousGoalTokens,
} from './game/ludoRules';
import { DiceSwipeThrowInput, LudoScene3D } from './three/LudoScene3D';

type ScreenMode = 'lobby' | 'playing' | 'finished';
type TurnPhase = 'waiting_roll' | 'rolling' | 'choosing_move' | 'animating';
type SpeedMode = 'normal' | 'fast' | 'turbo';

const TILT_STORAGE_KEY = 'animaludo_tilt_deg';
const WINS_STORAGE_KEY = 'animaludo_seat_wins_v1';
const TILT_PRESETS: { deg: number; label: string }[] = [
  { deg: 0, label: '真上 0°' },
  { deg: 18, label: 'ゆるめ 18°' },
  { deg: 34, label: '標準 34°' },
  { deg: 48, label: 'しっかり 48°' },
];

function loadSavedTiltDeg(): number {
  try {
    const raw = window.localStorage.getItem(TILT_STORAGE_KEY);
    if (raw !== null) {
      const n = Number(raw);
      if (Number.isFinite(n) && n >= 0 && n <= 55) return Math.round(n);
    }
  } catch {
    // ignore storage errors
  }
  return 34;
}

function loadSavedWins(): Record<number, number> {
  try {
    const raw = window.localStorage.getItem(WINS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const out: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
      for (const k of [0, 1, 2, 3]) {
        const v = Number(parsed[String(k)]);
        if (Number.isFinite(v) && v >= 0) out[k] = Math.floor(v);
      }
      return out;
    }
  } catch {
    // ignore storage errors
  }
  return { 0: 0, 1: 0, 2: 0, 3: 0 };
}

const ORIENTATION_OPTIONS: { deg: SeatOrientation; label: string; short: string }[] = [
  { deg: 0, label: '👇 下向き', short: '👇下' },
  { deg: 180, label: '👆 上向き', short: '👆上' },
];

// Deterministic colorful confetti particles exploding out of the breaking Kusudama!
const CONFETTI_PIECES = Array.from({ length: 56 }, (_, i) => {
  const colors = ['#FF595E', '#FFCA3A', '#8AC926', '#1982C4', '#FF7AA2', '#FF924C', '#9B5DE5', '#FFD700'];
  const angle = -Math.PI + ((i + 0.5) / 56) * Math.PI * 2;
  const distX = Math.cos(angle) * (120 + ((i * 37) % 240));
  const distY = 240 + ((i * 53) % 440);
  const delay = ((i * 19) % 28) * 0.012;
  const dur = 2.1 + ((i * 23) % 14) * 0.09;
  const spin = (i % 2 === 0 ? 1 : -1) * (360 + ((i * 71) % 540));
  const isRibbon = i % 4 === 0;
  const isStar = i % 7 === 0;
  return {
    id: i,
    color: colors[i % colors.length],
    dx: Math.round(distX),
    dy: Math.round(distY),
    delay,
    dur,
    spin,
    w: isRibbon ? 6 : isStar ? 14 : 9 + (i % 4) * 2,
    h: isRibbon ? 22 : isStar ? 14 : 7 + (i % 3) * 2,
    isStar,
  };
});

const SPEED_MULT: Record<SpeedMode, number> = {
  normal: 1.0,
  fast: 1.5,
  turbo: 2.5,
};

const SPEED_LABEL: Record<SpeedMode, string> = {
  normal: '1倍速',
  fast: '1.5倍速',
  turbo: '2.5倍速',
};

const DICE_ICONS = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const COUNT_WORDS = [
  'いち！',
  'に！',
  'さん！',
  'し！',
  'ご！',
  'ろく！',
  'なな！',
  'はち！',
  'きゅう！',
  'じゅう！',
  'じゅういち！',
  'じゅうに！',
];

const DEFAULT_PLAYERS: PlayerConfig[] = [
  { seatIndex: 0, type: 'human', characterId: 'cat', name: 'またろう', facingDeg: 0 },
  { seatIndex: 1, type: 'cpu', characterId: 'dog', name: 'ぽち', facingDeg: 0 },
  { seatIndex: 2, type: 'cpu', characterId: 'frog', name: 'けろ', facingDeg: 0 },
  { seatIndex: 3, type: 'cpu', characterId: 'ghost', name: 'ふわり', facingDeg: 0 },
];

const sleep = (ms: number) => new Promise((res) => setTimeout(res, ms));

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<LudoScene3D | null>(null);

  const [assetsLoaded, setAssetsLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [portraits, setPortraits] = useState<{
    left: Partial<Record<CharacterId, string>>;
    right: Partial<Record<CharacterId, string>>;
  }>({ left: {}, right: {} });

  const [screen, setScreen] = useState<ScreenMode>('lobby');
  const [boardType, setBoardType] = useState<BoardType>('octagon');
  const [activeGameBoardType, setActiveGameBoardType] = useState<BoardType | null>(null);
  const [hasActiveGame, setHasActiveGame] = useState(false);
  const [players, setPlayers] = useState<PlayerConfig[]>(DEFAULT_PLAYERS);
  const [tokens, setTokens] = useState<TokenState[]>(() => createInitialTokens(DEFAULT_PLAYERS));

  const [currentSeat, setCurrentSeat] = useState<number>(0);
  const [phase, setPhase] = useState<TurnPhase>('waiting_roll');
  const [diceValues, setDiceValues] = useState<number[]>([]);
  const [sixStreak, setSixStreak] = useState<number>(0);
  const [turnCount, setTurnCount] = useState<number>(0);
  const [accelTurnThreshold, setAccelTurnThreshold] = useState<number>(20); // 0 = OFF
  const [optionalRules, setOptionalRules] = useState<OptionalRules>(DEFAULT_OPTIONAL_RULES);
  const [accelNotice, setAccelNotice] = useState<boolean>(false);
  const [legalMoves, setLegalMoves] = useState<MoveOption[]>([]);
  const [rankings, setRankings] = useState<number[]>([]);
  const [stepCount, setStepCount] = useState<number | null>(null);
  const [rollAnimSeq, setRollAnimSeq] = useState<number>(0);
  const [isThrowingPose, setIsThrowingPose] = useState<boolean>(false);

  const [speech, setSpeech] = useState<{ charId: CharacterId; emoji: string; name: string; text: string; accent: string }>({
    charId: 'cat',
    emoji: '🐱',
    name: 'またろう',
    text: 'キャラと人数をえらんで、みんなでルドーであそぼうにゃ♪',
    accent: '#5A5C60',
  });
  // Per-seat in-game speech bubbles so one character can NEVER display another character's line!
  const [seatSpeeches, setSeatSpeeches] = useState<Record<number, string>>({});

  const [autoMoveSingle, setAutoMoveSingle] = useState(true);
  const [speedMode, setSpeedMode] = useState<SpeedMode>('fast');
  const [muted, setMuted] = useState(false);
  const [cameraTiltDeg, setCameraTiltDeg] = useState<number>(() => loadSavedTiltDeg());
  const [showAnglePopover, setShowAnglePopover] = useState(false);
  const [showHudMenu, setShowHudMenu] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth > 1020 : true
  );
  const [seatWins, setSeatWins] = useState<Record<number, number>>(() => loadSavedWins());
  const [kusudamaEvent, setKusudamaEvent] = useState<{
    id: number;
    winnerName: string;
    rank: number;
    teamHex: string;
    charId: CharacterId;
  } | null>(null);
  const [followPlayerView, setFollowPlayerView] = useState(true);
  const [boardRotationDeg, setBoardRotationDeg] = useState(0);
  const [installPromptEvent, setInstallPromptEvent] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
  } | null>(null);

  // Refs to avoid stale closures inside async turn animations
  const sessionIdRef = useRef(0);
  const tokensRef = useRef(tokens);
  tokensRef.current = tokens;
  const playersRef = useRef(players);
  playersRef.current = players;
  const rankingsRef = useRef(rankings);
  rankingsRef.current = rankings;
  const speedRef = useRef(speedMode);
  speedRef.current = speedMode;
  const autoMoveRef = useRef(autoMoveSingle);
  autoMoveRef.current = autoMoveSingle;
  const legalMovesRef = useRef(legalMoves);
  legalMovesRef.current = legalMoves;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const currentSeatRef = useRef(currentSeat);
  currentSeatRef.current = currentSeat;
  const diceRef = useRef(diceValues);
  diceRef.current = diceValues;
  const sixStreakRef = useRef(sixStreak);
  sixStreakRef.current = sixStreak;
  const turnCountRef = useRef(turnCount);
  turnCountRef.current = turnCount;
  const accelThresholdRef = useRef(accelTurnThreshold);
  accelThresholdRef.current = accelTurnThreshold;
  const optionalRulesRef = useRef(optionalRules);
  optionalRulesRef.current = optionalRules;
  const boardTypeRef = useRef(boardType);
  boardTypeRef.current = boardType;

  const teamColors = useMemo(() => getBoardTeamColors(boardType), [boardType]);
  const canResume = hasActiveGame && activeGameBoardType === boardType;

  const activePlayers = useMemo(() => players.filter((p) => p.type !== 'none'), [players]);

  const currentPlayer = useMemo(
    () => players.find((p) => p.seatIndex === currentSeat) ?? players[0],
    [players, currentSeat]
  );

  const isTwoDiceActive = accelTurnThreshold > 0 && turnCount >= accelTurnThreshold;

  // Listen for PWA installability (Android Chrome / Desktop Chrome / Edge)
  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(
        e as unknown as {
          prompt: () => Promise<void>;
          userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
        }
      );
    };
    const onInstalled = () => setInstallPromptEvent(null);
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const handleInstallApp = async () => {
    if (!installPromptEvent) return;
    await installPromptEvent.prompt();
    const res = await installPromptEvent.userChoice;
    if (res.outcome === 'accepted') {
      setInstallPromptEvent(null);
    }
  };

  // Preload & unlock Web Audio on first user gesture
  useEffect(() => {
    voiceEngine.preloadCountVoices();
    const unlock = () => voiceEngine.unlock();
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  // Initialize Three.js 3D scene and load Blender GLB models
  useEffect(() => {
    if (!mountRef.current) return;
    const sc = new LudoScene3D(mountRef.current);
    sceneRef.current = sc;
    sc.setOnBoardRotateChange((deg) => setBoardRotationDeg(deg));

    sc.preloadAssets()
      .then(() => {
        setPortraits(sc.getPortraitUrls());
        setAssetsLoaded(true);
        const initTokens = createInitialTokens(playersRef.current);
        setTokens(initTokens);
        sc.syncTokens(playersRef.current, initTokens);
      })
      .catch((err) => {
        console.error('Failed to load 3D models:', err);
        setLoadError('3Dモデルの読み込みに失敗しました。ページを再読み込みしてください。');
      });

    return () => {
      sc.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Update 3D board & preview whenever boardType or player setup changes in lobby!
  useEffect(() => {
    if (!assetsLoaded || screen !== 'lobby') return;
    const sc = sceneRef.current;
    if (!sc) return;
    sc.setBoardType(boardType);
    if (!hasActiveGame || activeGameBoardType !== boardType) {
      const previewTokens = createInitialTokens(players);
      sc.syncTokens(players, previewTokens);
    } else {
      // Keep paused board positions while live-updating character models!
      sc.syncTokens(players, tokensRef.current);
    }
  }, [players, boardType, assetsLoaded, screen, hasActiveGame, activeGameBoardType]);

  // Keep 3D dice clickability synced with human waiting_roll state
  useEffect(() => {
    const canClickDie =
      screen === 'playing' && phase === 'waiting_roll' && currentPlayer?.type === 'human';
    sceneRef.current?.setDiceClickable(canClickDie);
  }, [screen, phase, currentPlayer]);

  // Persist user's preferred overhead tilt angle
  useEffect(() => {
    try {
      window.localStorage.setItem(TILT_STORAGE_KEY, String(cameraTiltDeg));
    } catch {
      // ignore storage errors
    }
  }, [cameraTiltDeg]);

  // Shift the 3D overhead perspective lean toward the active player's side AND glide board away from spotlight card!
  useEffect(() => {
    if (!assetsLoaded || screen !== 'playing') {
      sceneRef.current?.setSpotlightAvoidance(null, false);
      return;
    }
    const leanDeg: SeatOrientation = followPlayerView && currentPlayer ? currentPlayer.facingDeg : 0;
    sceneRef.current?.setCameraTilt(cameraTiltDeg, leanDeg);
    const rotSteps = Math.round(((boardRotationDeg % 360) + 360) % 360 / 90) % 4;
    const visualSeatSlot = (currentSeat + rotSteps) % 4;
    sceneRef.current?.setSpotlightAvoidance(visualSeatSlot, phase === 'rolling');
  }, [assetsLoaded, screen, currentSeat, currentPlayer, cameraTiltDeg, followPlayerView, boardRotationDeg, phase]);

  const sayLine = useCallback((seatIndex: number, text: string) => {
    const p = playersRef.current.find((pl) => pl.seatIndex === seatIndex);
    if (!p) return;
    const ch = getCharacter(p.characterId);
    const tc = getBoardTeamColors(boardTypeRef.current)[seatIndex];
    setSeatSpeeches((prev) => ({ ...prev, [seatIndex]: text }));
    setSpeech({ charId: ch.id, emoji: ch.emoji, name: p.name, text, accent: tc.hex });
  }, []);

  const getNextActiveSeat = useCallback((fromSeat: number, finishedSeats: number[]): number | null => {
    const finished = new Set(finishedSeats);
    const active = playersRef.current.filter((p) => p.type !== 'none' && !finished.has(p.seatIndex));
    if (active.length <= 1) return null;
    for (let step = 1; step <= 4; step++) {
      const cand = (fromSeat + step) % 4;
      const p = playersRef.current.find((pl) => pl.seatIndex === cand);
      if (p && p.type !== 'none' && !finished.has(cand)) {
        return cand;
      }
    }
    return null;
  }, []);

  const advanceTurn = useCallback(
    (grantExtra: boolean, updatedRankings?: number[]) => {
      const rks = updatedRankings ?? rankingsRef.current;
      const activeTotal = playersRef.current.filter((p) => p.type !== 'none').length;
      const remaining = playersRef.current.filter(
        (p) => p.type !== 'none' && !rks.includes(p.seatIndex)
      );

      // End game when only 1 player (or 0) remains unfinished
      if (remaining.length <= 1 && activeTotal >= 2) {
        const finalRankings = [...rks, ...remaining.map((r) => r.seatIndex)];
        setRankings(finalRankings);
        setScreen('finished');
        setHasActiveGame(false);
        setPhase('waiting_roll');
        sceneRef.current?.setSelectableTokens([]);
        sceneRef.current?.setActiveSeatHighlight(null);
        voiceEngine.playWinFanfare();
        return;
      }

      if (grantExtra && !rks.includes(currentSeatRef.current)) {
        setDiceValues([]);
        diceRef.current = [];
        setPhase('waiting_roll');
        setLegalMoves([]);
        sceneRef.current?.setSelectableTokens([]);
        return;
      }

      const nextSeat = getNextActiveSeat(currentSeatRef.current, rks);
      if (nextSeat === null) {
        setScreen('finished');
        setHasActiveGame(false);
        return;
      }
      const nextPlayer = playersRef.current.find((pl) => pl.seatIndex === nextSeat);
      const readyLine = nextPlayer
        ? nextPlayer.type === 'human'
          ? '🎲 サイコロをスワイプ！'
          : getCharacter(nextPlayer.characterId).lines.roll
        : '🎲 サイコロをスワイプ！';
      setSixStreak(0);
      setDiceValues([]);
      diceRef.current = [];
      setLegalMoves([]);
      setSeatSpeeches((prev) => ({ ...prev, [nextSeat]: readyLine }));
      setCurrentSeat(nextSeat);
      setPhase('waiting_roll');
      sceneRef.current?.setSelectableTokens([]);
      sceneRef.current?.setActiveSeatHighlight(nextSeat);
    },
    [getNextActiveSeat]
  );

  // Execute a chosen move with step-by-step hop + dramatic collision knockback!
  const executeMove = useCallback(
    async (move: MoveOption) => {
      const sid = sessionIdRef.current;
      const sc = sceneRef.current;
      if (!sc) return;

      setPhase('animating');
      setLegalMoves([]);
      sc.setSelectableTokens([]);

      const mover = playersRef.current.find((p) => p.seatIndex === move.seatIndex)!;
      const moverChar = getCharacter(mover.characterId);
      const mult = SPEED_MULT[speedRef.current];

      if (move.isDeploy) {
        voiceEngine.playVoice(mover.characterId, 'deploy');
        sayLine(mover.seatIndex, moverChar.lines.deploy);
      }

      // 1. Animate step-by-step hopping:
      //    - Steps onto & squishes any pin jumped over on intermediate cells!
      //    - Fires physical body-contact knockback on the final hop BEFORE the two pins ever overlap!
      let knockbackPromise: Promise<void> | null = null;
      await sc.animateTokenMove(
        move.tokenId,
        move.seatIndex,
        move.tokenIndex,
        move.pathProgresses,
        move.isDeploy,
        mult,
        {
          onLand: (stepIdx) => {
            voiceEngine.playPinLand(stepIdx);
          },
          onHeadStomp: (stompedCharId) => {
            voiceEngine.playHeadStomp(stompedCharId);
          },
          onCountCue: (stepIdx) => {
            if (!move.isDeploy) {
              const cnt = stepIdx + 1;
              setStepCount(cnt);
              voiceEngine.speakStepCount(mover.characterId, cnt, mult, 0.018);
              if (!knockbackPromise) {
                sayLine(mover.seatIndex, `${COUNT_WORDS[(cnt - 1) % COUNT_WORDS.length]}`);
              }
            }
          },
          onDieKick: () => {
            voiceEngine.playDieKick();
          },
          onDieLift: (liftCharId, setDownDelay) => {
            voiceEngine.playDieLift(liftCharId, setDownDelay);
          },
          onCaptureImpact: (impactDirX, impactDirZ) => {
            if (move.capturedTokenIds.length === 0 || knockbackPromise) return;
            voiceEngine.playKnockBounce();
            voiceEngine.playVoice(mover.characterId, 'capture');
            sayLine(mover.seatIndex, `💥 ${moverChar.lines.capture}`);

            const firstVictimTok = tokensRef.current.find((t) => t.id === move.capturedTokenIds[0]);
            if (firstVictimTok) {
              const victimPlayer = playersRef.current.find((p) => p.seatIndex === firstVictimTok.seatIndex);
              if (victimPlayer) {
                setTimeout(() => {
                  if (sid === sessionIdRef.current) {
                    // Play victim's surprised voice WITHOUT overwriting the active mover's speech bubble!
                    voiceEngine.playVoice(victimPlayer.characterId, 'captured');
                  }
                }, Math.round(220 / mult));
              }
            }

            knockbackPromise = sc.animateKnockbackToHome(
              move.capturedTokenIds,
              mult,
              () => voiceEngine.playHomeLand(),
              { x: impactDirX, z: impactDirZ }
            );
          },
        },
        move.capturedTokenIds
      );
      if (sid !== sessionIdRef.current) return;

      // Hold the final counted number briefly when no capture occurred (captures already hold during knockback flight!)
      if (!move.isDeploy && move.capturedTokenIds.length === 0) {
        await sleep(Math.round(520 / Math.max(0.9, Math.min(1.3, mult))));
        if (sid !== sessionIdRef.current) return;
      }
      setStepCount(null);

      // 2. Apply state update (pack sequentially into last 4 goal slots; reset captured pins to -1)
      let nextTokens = tokensRef.current.map((t) => {
        if (t.id === move.tokenId) {
          return { ...t, progress: move.toProgress, finished: move.isGoal ? true : t.finished };
        }
        if (move.capturedTokenIds.includes(t.id)) {
          return { ...t, progress: -1, finished: false };
        }
        return t;
      });
      if (move.isGoal) {
        nextTokens = promoteContiguousGoalTokens(boardTypeRef.current, nextTokens, move.seatIndex).tokens;
      }
      setTokens(nextTokens);
      tokensRef.current = nextTokens;

      // 3. Wait for the already-launched physical collision knockback flight to finish landing at home!
      if (move.capturedTokenIds.length > 0) {
        if (!knockbackPromise) {
          knockbackPromise = sc.animateKnockbackToHome(move.capturedTokenIds, mult, () => {
            voiceEngine.playHomeLand();
          });
        }
        await knockbackPromise;
        if (sid !== sessionIdRef.current) return;
      }

      sc.layoutTokens(nextTokens, false);

      // 4. Goal celebration & finish check
      let updatedRankings = rankingsRef.current;
      if (move.isGoal) {
        sc.celebrateGoal(move.seatIndex, move.toProgress);
        sayLine(mover.seatIndex, `👑 ${moverChar.lines.goal}`);

        const finishedCount = nextTokens.filter(
          (t) => t.seatIndex === move.seatIndex && t.finished
        ).length;

        if (finishedCount === 4 && !updatedRankings.includes(move.seatIndex)) {
          updatedRankings = [...updatedRankings, move.seatIndex];
          setRankings(updatedRankings);
          rankingsRef.current = updatedRankings;

          // Record 1st-place win star (persisted across games; 5 wins = 1 big star!)
          if (updatedRankings.length === 1) {
            setSeatWins((prev) => {
              const next = { ...prev, [move.seatIndex]: (prev[move.seatIndex] ?? 0) + 1 };
              try {
                window.localStorage.setItem(WINS_STORAGE_KEY, JSON.stringify(next));
              } catch {
                // ignore storage errors
              }
              return next;
            });
          }

          // Grand 4-pin victory fanfare + 3D confetti fountain + breaking Kusudama & fluttering confetti!
          voiceEngine.playGrandWinFanfare();
          setTimeout(() => {
            if (sid === sessionIdRef.current) {
              voiceEngine.playVoice(mover.characterId, 'goal');
            }
          }, 260);
          sc.celebrateGrandVictory(move.seatIndex);
          const teamHex = getBoardTeamColors(boardTypeRef.current)[move.seatIndex].hex;
          const kId = Date.now();
          setKusudamaEvent({
            id: kId,
            winnerName: mover.name,
            rank: updatedRankings.length,
            teamHex,
            charId: mover.characterId,
          });
          setTimeout(() => {
            setKusudamaEvent((curr) => (curr && curr.id === kId ? null : curr));
          }, 3900);

          sayLine(
            move.seatIndex,
            `🎉 ${updatedRankings.length}位であがりっ！${moverChar.lines.goal}`
          );
          await sleep(Math.round(2150 / Math.max(0.9, Math.min(1.35, mult))));
          if (sid !== sessionIdRef.current) return;
        } else {
          // Single-pin goal: cheerful short fanfare + happy character voice!
          voiceEngine.playPinGoalFanfare();
          setTimeout(() => {
            if (sid === sessionIdRef.current) {
              voiceEngine.playVoice(mover.characterId, 'goal');
            }
          }, 120);
          await sleep(Math.round(520 / Math.max(0.9, Math.min(1.35, mult))));
          if (sid !== sessionIdRef.current) return;
        }
      }

      // 5. Extra roll check: 6 on 1 die, OR BOTH 6s on 2 dice! (unlimited streak)
      const grantExtra = isExtraRoll(diceRef.current) && !updatedRankings.includes(move.seatIndex);
      if (grantExtra) {
        const nextStreak = sixStreakRef.current + 1;
        setSixStreak(nextStreak);
        voiceEngine.playVoice(mover.characterId, 'extra');
        const prefix = diceRef.current.length === 2 ? '🔥 ダブル６！' : '🌟 ';
        sayLine(
          move.seatIndex,
          nextStreak >= 2 ? `🔥 ${nextStreak}れんぞく！もういっかい！` : `${prefix}もういっかい！`
        );
        await sleep(Math.round(280 / mult));
        if (sid !== sessionIdRef.current) return;
      } else {
        await sleep(Math.round(180 / mult));
        if (sid !== sessionIdRef.current) return;
      }

      advanceTurn(grantExtra, updatedRankings);
    },
    [advanceTurn, sayLine]
  );

  // Wire up 3D pin click selection
  useEffect(() => {
    const sc = sceneRef.current;
    if (!sc) return;
    sc.setOnTokenClick((tokenId) => {
      if (phaseRef.current !== 'choosing_move') return;
      const p = playersRef.current.find((pl) => pl.seatIndex === currentSeatRef.current);
      if (!p || p.type !== 'human') return;
      const chosen = legalMovesRef.current.find((m) => m.tokenId === tokenId);
      if (chosen) {
        executeMove(chosen);
      }
    });
  }, [executeMove]);

  // Roll 1 die (normal) or 2 dice (accelerated mode once turnCount reaches threshold!)
  const handleRollDice = useCallback(async (swipeThrow?: DiceSwipeThrowInput) => {
    if (phaseRef.current !== 'waiting_roll' || screen !== 'playing') return;
    const sid = sessionIdRef.current;
    const sc = sceneRef.current;
    if (!sc) return;

    setPhase('rolling');
    const seat = currentSeatRef.current;
    const p = playersRef.current.find((pl) => pl.seatIndex === seat)!;
    const ch = getCharacter(p.characterId);
    const mult = SPEED_MULT[speedRef.current];

    // Increment turn counter & check if 2-dice acceleration triggers right now!
    const nextTurn = turnCountRef.current + 1;
    setTurnCount(nextTurn);
    turnCountRef.current = nextTurn;
    const thresh = accelThresholdRef.current;
    const useTwoDice = thresh > 0 && nextTurn >= thresh;

    if (thresh > 0 && nextTurn === thresh) {
      voiceEngine.playAccelFanfare();
      sc.setDiceCount(2);
      setAccelNotice(true);
      setTimeout(() => setAccelNotice(false), 2600);
    }

    const rolledValues = useTwoDice
      ? [Math.floor(Math.random() * 6) + 1, Math.floor(Math.random() * 6) + 1]
      : [Math.floor(Math.random() * 6) + 1];

    setStepCount(null);
    setIsThrowingPose(false);
    sayLine(seat, ch.lines.roll);

    if (swipeThrow) {
      // Human swiped the 3D die directly on the board: launch IMMEDIATELY from fingertip with exact swipe momentum!
      setIsThrowingPose(true);
      setRollAnimSeq((n) => n + 1);
      voiceEngine.playDiceRattle();
      sc.animateCharacterThrowPose(seat, mult);
      voiceEngine.playVoice(p.characterId, 'roll');
    } else {
      // CPU (or Spacebar): recall resting 3D die(s) from the board into the active character's corner, then throw!
      voiceEngine.playDiceRecall();
      const recallPromise = sc.animateDiceRecallToSeat(seat, useTwoDice ? 2 : 1, mult);

      const flyDelayMs = Math.round(285 / Math.max(0.85, Math.min(1.4, mult)));
      setTimeout(() => {
        if (sid === sessionIdRef.current) {
          setIsThrowingPose(true);
          setRollAnimSeq((n) => n + 1);
          voiceEngine.playDiceRattle();
          sc.animateCharacterThrowPose(seat, mult);
        }
      }, flyDelayMs);

      await recallPromise;
      if (sid !== sessionIdRef.current) return;
      voiceEngine.playVoice(p.characterId, 'roll');
    }

    await sc.animateDiceRoll(
      rolledValues,
      seat,
      mult,
      {
        onBounce: (bounceIdx, intensity) => {
          const vol = intensity ?? Math.max(0.3, 1.25 - bounceIdx * 0.22);
          const pitch = Math.min(1.42, 0.92 + bounceIdx * 0.11);
          voiceEngine.playWoodTap(0, vol, pitch);
        },
        onPinDeflect: (hitCharId) => {
          voiceEngine.playPinDeflect(hitCharId);
        },
        onPinDodge: () => {
          voiceEngine.playPinDodge();
        },
        onDiceCollide: (strength) => {
          voiceEngine.playDiceCollide(strength);
        },
        onDieLift: (liftCharId, setDownDelay) => {
          voiceEngine.playDieLift(liftCharId, setDownDelay);
        },
      },
      swipeThrow
    );
    setIsThrowingPose(false);
    if (sid !== sessionIdRef.current) return;

    setDiceValues(rolledValues);
    diceRef.current = rolledValues;

    const moves = getLegalMoves(
      boardTypeRef.current,
      tokensRef.current,
      seat,
      rolledValues,
      optionalRulesRef.current
    );

    if (moves.length === 0) {
      const sum = rolledValues.reduce((a, b) => a + b, 0);
      sayLine(seat, `${sum}が出たけど、動かせるピンがないよ〜`);
      await sleep(Math.round(580 / mult));
      if (sid !== sessionIdRef.current) return;
      advanceTurn(false);
      return;
    }

    // CPU chooses smartly after a brief rhythmic beat
    if (p.type === 'cpu') {
      setLegalMoves(moves);
      sc.setSelectableTokens(moves.map((m) => m.tokenId));
      await sleep(Math.round(300 / mult));
      if (sid !== sessionIdRef.current) return;
      const cpuChoice = chooseCpuMove(boardTypeRef.current, tokensRef.current, moves);
      executeMove(cpuChoice);
      return;
    }

    // Human player: auto-move if only 1 distinct choice & autoMoveSingle is ON
    const allWaitingDeploy = moves.every((m) => m.isDeploy);
    if (autoMoveRef.current && (moves.length === 1 || allWaitingDeploy)) {
      await sleep(Math.round(180 / mult));
      if (sid !== sessionIdRef.current) return;
      executeMove(moves[0]);
      return;
    }

    // Let human choose which glowing 3D pin to move!
    setLegalMoves(moves);
    setPhase('choosing_move');
    sc.setSelectableTokens(moves.map((m) => m.tokenId));
    sayLine(seat, '✨ 光るピンをタッチ！');
  }, [advanceTurn, executeMove, sayLine, screen]);

  // Wire up holding & swiping the 3D wooden dice directly on the board to roll!
  useEffect(() => {
    sceneRef.current?.setOnDiceClick((swipe) => {
      handleRollDice(swipe);
    });
    sceneRef.current?.setOnDieGrab(() => {
      voiceEngine.playWoodTap(0, 0.36, 1.38);
    });
    sceneRef.current?.setOnRimTap(
      (strength) => {
        voiceEngine.playBoardRimKnock(strength);
      },
      (dieStrength) => {
        voiceEngine.playWoodBoardKnock(0, 0.48 + dieStrength * 0.42, 0.96 + dieStrength * 0.14);
      },
      (pinImpactSpeed) => {
        voiceEngine.playRimPinLand(pinImpactSpeed);
      }
    );
    sceneRef.current?.setOnBoardEdgeOrOutsideTap(() => {
      setShowHudMenu((prev) => {
        if (prev) setShowAnglePopover(false);
        return !prev;
      });
    });
  }, [handleRollDice]);

  // Automatic CPU turn driver
  useEffect(() => {
    if (screen !== 'playing' || phase !== 'waiting_roll') return;
    const p = players.find((pl) => pl.seatIndex === currentSeat);
    if (!p || p.type !== 'cpu') return;
    const mult = SPEED_MULT[speedMode];
    const timer = setTimeout(() => {
      handleRollDice();
    }, Math.round(380 / mult));
    return () => clearTimeout(timer);
  }, [screen, phase, currentSeat, players, speedMode, handleRollDice]);

  // Space key shortcut to roll dice rhythmically!
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (screen !== 'playing') return;
      if (e.code === 'Space' && phaseRef.current === 'waiting_roll') {
        const p = playersRef.current.find((pl) => pl.seatIndex === currentSeatRef.current);
        if (p?.type === 'human') {
          e.preventDefault();
          handleRollDice();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screen, handleRollDice]);

  /** Start a brand new game from scratch */
  const startNewGame = () => {
    if (activePlayers.length < 2) return;
    sessionIdRef.current += 1;
    const freshTokens = createInitialTokens(players);
    const firstSeat = activePlayers[0].seatIndex;

    setTokens(freshTokens);
    tokensRef.current = freshTokens;
    setRankings([]);
    rankingsRef.current = [];
    setCurrentSeat(firstSeat);
    setDiceValues([]);
    diceRef.current = [];
    setSixStreak(0);
    setTurnCount(0);
    turnCountRef.current = 0;
    setAccelNotice(false);
    setStepCount(null);
    setLegalMoves([]);
    setPhase('waiting_roll');
    setHasActiveGame(true);
    setActiveGameBoardType(boardType);
    setKusudamaEvent(null);
    setShowAnglePopover(false);
    setShowHudMenu(window.innerWidth > 1020);
    setScreen('playing');

    const firstP = activePlayers[0];
    sceneRef.current?.setBoardType(boardType);
    sceneRef.current?.setCameraTilt(cameraTiltDeg, followPlayerView ? firstP.facingDeg : 0);
    sceneRef.current?.setLobbyMode(false);
    sceneRef.current?.setDiceCount(1);
    sceneRef.current?.syncTokens(players, freshTokens);
    sceneRef.current?.setActiveSeatHighlight(firstSeat);
    sceneRef.current?.setSelectableTokens([]);

    voiceEngine.playVoice(firstP.characterId, 'deploy');
    sayLine(firstSeat, `${getCharacter(firstP.characterId).lines.deploy}`);
  };

  /** Resume an interrupted game from settings, smoothly applying any edited player/character/type settings! */
  const resumeGame = () => {
    if (!hasActiveGame || activePlayers.length < 2) return;
    sessionIdRef.current += 1;

    // Reconcile tokens if a seat was turned on/off while in settings
    const activeSeatSet = new Set(activePlayers.map((p) => p.seatIndex));
    const reconciled: TokenState[] = tokensRef.current.filter((t) => activeSeatSet.has(t.seatIndex));
    for (const p of activePlayers) {
      if (!reconciled.some((t) => t.seatIndex === p.seatIndex)) {
        for (let t = 0; t < 4; t++) {
          reconciled.push({
            id: `p${p.seatIndex}-t${t}`,
            seatIndex: p.seatIndex,
            tokenIndex: t,
            progress: -1,
            finished: false,
          });
        }
      }
    }

    // If "instant goal on goal-zone entry" was toggled ON mid-game, immediately finish any pins already inside the goal zone!
    if (optionalRulesRef.current.instantGoalOnEntry) {
      const spec = getBoardSpec(boardTypeRef.current);
      for (const p of activePlayers) {
        const inZone = reconciled
          .filter((t) => t.seatIndex === p.seatIndex && !t.finished && t.progress >= spec.homeStretchFirst)
          .sort((a, b) => b.progress - a.progress);
        for (const tok of inZone) {
          const slot = getNextGoalSlot(boardTypeRef.current, reconciled, p.seatIndex);
          if (slot >= spec.goalZoneMin) {
            tok.progress = slot;
            tok.finished = true;
          }
        }
      }
    }

    const filteredRankings = rankingsRef.current.filter((s) => activeSeatSet.has(s));
    let resumeSeat = currentSeatRef.current;
    if (!activeSeatSet.has(resumeSeat) || filteredRankings.includes(resumeSeat)) {
      const nextValid = activePlayers.find((p) => !filteredRankings.includes(p.seatIndex));
      resumeSeat = nextValid ? nextValid.seatIndex : activePlayers[0].seatIndex;
    }

    setTokens(reconciled);
    tokensRef.current = reconciled;
    setRankings(filteredRankings);
    rankingsRef.current = filteredRankings;
    setCurrentSeat(resumeSeat);
    setDiceValues([]);
    diceRef.current = [];
    setLegalMoves([]);
    setStepCount(null);
    setPhase('waiting_roll');
    setShowAnglePopover(false);
    setShowHudMenu(window.innerWidth > 1020);
    setScreen('playing');

    const useTwo = accelTurnThreshold > 0 && turnCountRef.current >= accelTurnThreshold;
    const resumeP = players.find((p) => p.seatIndex === resumeSeat);
    if (resumeP) {
      const resumeLine =
        resumeP.type === 'human'
          ? '🎲 サイコロをスワイプ！'
          : getCharacter(resumeP.characterId).lines.roll;
      setSeatSpeeches((prev) => ({ ...prev, [resumeSeat]: resumeLine }));
    }
    sceneRef.current?.setCameraTilt(cameraTiltDeg, followPlayerView && resumeP ? resumeP.facingDeg : 0);
    sceneRef.current?.setLobbyMode(false);
    sceneRef.current?.setDiceCount(useTwo ? 2 : 1);
    sceneRef.current?.syncTokens(players, reconciled);
    sceneRef.current?.setActiveSeatHighlight(resumeSeat);
    sceneRef.current?.setSelectableTokens([]);
  };

  /** Pause current game and open settings overlay without discarding board progress! */
  const openSettings = () => {
    sessionIdRef.current += 1;
    setShowAnglePopover(false);
    setPhase('waiting_roll');
    setLegalMoves([]);
    setStepCount(null);
    setScreen('lobby');
    sceneRef.current?.setSelectableTokens([]);
    sceneRef.current?.setActiveSeatHighlight(null);
    sceneRef.current?.setLobbyMode(true);
  };

  const updatePlayer = (seatIndex: number, patch: Partial<PlayerConfig>) => {
    setPlayers((prev) =>
      prev.map((p) => {
        if (p.seatIndex !== seatIndex) return p;
        const next = { ...p, ...patch };
        if (patch.characterId && p.name === getCharacter(p.characterId).name) {
          next.name = getCharacter(patch.characterId).name;
        }
        return next;
      })
    );
    if (patch.characterId) {
      const ch = getCharacter(patch.characterId);
      voiceEngine.playVoice(patch.characterId, 'roll');
      setSpeech({
        charId: ch.id,
        emoji: ch.emoji,
        name: ch.name,
        text: `${ch.lines.roll}（${ch.species}）`,
        accent: getBoardTeamColors(boardTypeRef.current)[seatIndex].hex,
      });
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    voiceEngine.muted = next;
    if (!next) {
      voiceEngine.unlock();
      voiceEngine.playStepHop(4);
    }
  };

  const updateCameraTilt = (nextDeg: number) => {
    const clamped = Math.max(0, Math.min(55, Math.round(nextDeg)));
    setCameraTiltDeg(clamped);
    const leanDeg: SeatOrientation = followPlayerView && currentPlayer ? currentPlayer.facingDeg : 0;
    sceneRef.current?.setCameraTilt(clamped, leanDeg);
  };

  const rotateBoard = (deltaDeg: number) => {
    sceneRef.current?.rotateBoardBy(deltaDeg);
    setBoardRotationDeg((prev) => (prev + deltaDeg + 360) % 360);
  };

  const applyTabletopPreset = (preset: 'same' | 'face_to_face') => {
    if (preset === 'same') {
      setPlayers((prev) => prev.map((p) => ({ ...p, facingDeg: 0 })));
      setFollowPlayerView(true);
    } else {
      // Top two seats face Top (180°), bottom two seats face Bottom (0°); board never auto-rotates!
      const dirs: SeatOrientation[] = [180, 180, 0, 0];
      setPlayers((prev) => prev.map((p) => ({ ...p, facingDeg: dirs[p.seatIndex] })));
      setFollowPlayerView(true);
    }
  };

  const resetSeatWins = () => {
    const cleared: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
    setSeatWins(cleared);
    try {
      window.localStorage.setItem(WINS_STORAGE_KEY, JSON.stringify(cleared));
    } catch {
      // ignore storage errors
    }
  };

  const cycleSpeed = () => {
    const order: SpeedMode[] = ['normal', 'fast', 'turbo'];
    const next = order[(order.indexOf(speedMode) + 1) % order.length];
    setSpeedMode(next);
  };

  const formatDiceDisplay = (vals: number[]) => {
    if (vals.length === 0) return '';
    if (vals.length === 1) return `${DICE_ICONS[vals[0] - 1]} ${vals[0]}`;
    const sum = vals[0] + vals[1];
    return `${DICE_ICONS[vals[0] - 1]}+${DICE_ICONS[vals[1] - 1]} = ${sum}`;
  };

  return (
    <div className="app-viewport">
      {/* Fullscreen 3D Wooden Ludo Canvas (touchAction: none for crisp 1-finger orbit & 2-finger pinch zoom) */}
      <div ref={mountRef} style={{ width: '100%', height: '100%', touchAction: 'none' }} />

      {/* Minimal Startup Splash */}
      {!assetsLoaded && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(239, 227, 208, 0.94)',
            zIndex: 50,
          }}
        >
          <div className="wood-panel" style={{ padding: '20px 34px', borderRadius: 24, textAlign: 'center' }}>
            <div style={{ fontWeight: 900, fontSize: 19, color: '#4E3420', letterSpacing: '0.04em' }}>
              {loadError ?? 'ちょっとまってね'}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* LOBBY / SETTINGS OVERLAY (Supports both Resume & New Game!)       */}
      {/* ================================================================= */}
      {assetsLoaded && screen === 'lobby' && (
        <div className="lobby-backdrop">
          <div className="wood-panel lobby-modal animate-pop-in">
            <div className="lobby-scroll">
              {/* Header with Graphical Cute Title Logo */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <h1 style={{ margin: 0, lineHeight: 0 }} aria-label="あにまるどう (Animaludo)">
                    <svg
                      viewBox="0 0 332 66"
                      style={{
                        height: 52,
                        width: 'auto',
                        maxWidth: 'min(290px, 72vw)',
                        display: 'block',
                        overflow: 'visible',
                        filter: 'drop-shadow(0 3px 0 rgba(112, 68, 28, 0.22))',
                      }}
                    >
                      {/* Soft playful decorative paw & sparkles */}
                      <g transform="translate(18, 28) rotate(-14)">
                        <ellipse cx="0" cy="4" rx="7.5" ry="6" fill="#FF9EB5" />
                        <circle cx="-7.5" cy="-4.5" r="3.2" fill="#FF9EB5" />
                        <circle cx="-2.2" cy="-7.8" r="3.3" fill="#FF9EB5" />
                        <circle cx="3.6" cy="-7.4" r="3.2" fill="#FF9EB5" />
                        <circle cx="8.0" cy="-3.5" r="3.0" fill="#FF9EB5" />
                      </g>
                      <path d="M312 12 L314.5 18 L320.5 20.5 L314.5 23 L312 29 L309.5 23 L303.5 20.5 L309.5 18 Z" fill="#F5C43D" />
                      <circle cx="301" cy="37" r="3.2" fill="#70D696" />
                      <circle cx="321" cy="36" r="2.6" fill="#74C0FC" />

                      {/* Bouncy colorful pop-sticker letters for あにまるどう */}
                      {[
                        { ch: 'あ', x: 52, y: 39, rot: -7, fill: '#E85555' },
                        { ch: 'に', x: 96, y: 36, rot: 4, fill: '#F08A24' },
                        { ch: 'ま', x: 140, y: 39, rot: -4, fill: '#E4AE12' },
                        { ch: 'る', x: 184, y: 36, rot: 5, fill: '#3FB36A' },
                        { ch: 'ど', x: 228, y: 39, rot: -5, fill: '#4893E6' },
                        { ch: 'う', x: 272, y: 36, rot: 5, fill: '#E66BA6' },
                      ].map((item) => (
                        <text
                          key={item.ch}
                          x={item.x}
                          y={item.y}
                          textAnchor="middle"
                          transform={`rotate(${item.rot} ${item.x} ${item.y})`}
                          style={{
                            fontFamily: "'M PLUS Rounded 1c', 'Hiragino Maru Gothic ProN', 'Yu Gothic', sans-serif",
                            fontSize: 38,
                            fontWeight: 900,
                            fill: item.fill,
                            stroke: '#FFFDF8',
                            strokeWidth: 8,
                            strokeLinejoin: 'round',
                            paintOrder: 'stroke',
                          }}
                        >
                          {item.ch}
                        </text>
                      ))}

                      {/* Cute Animaludo ribbon tag underneath */}
                      <rect x="111" y="47" width="102" height="16" rx="8" fill="#7A4F2B" opacity="0.9" />
                      <text
                        x="162"
                        y="58.5"
                        textAnchor="middle"
                        style={{
                          fontFamily: "'M PLUS Rounded 1c', system-ui, sans-serif",
                          fontSize: 9.5,
                          fontWeight: 900,
                          letterSpacing: '0.18em',
                          fill: '#FFF8EC',
                        }}
                      >
                        ANIMALUDO
                      </text>
                    </svg>
                  </h1>
                  {hasActiveGame && (
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 800,
                        padding: '3px 9px',
                        borderRadius: 999,
                        background: '#DF7E22',
                        color: '#FFF8EC',
                      }}
                    >
                      一時停止中 (Turn {turnCount})
                    </span>
                  )}
                </div>
                {hasActiveGame && (
                  <p style={{ margin: '4px 0 0', fontSize: 12, color: '#735840' }}>
                    キャラやルールを変更して、そのまま「つづきから再開」できます！
                  </p>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                {installPromptEvent && (
                  <button
                    onClick={handleInstallApp}
                    className="wood-btn"
                    style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 12, fontSize: 12, fontWeight: 800 }}
                    title="ホーム画面にアプリとして追加（フルスクリーン・オフライン対応）"
                  >
                    <Download size={15} />
                    アプリを入れる
                  </button>
                )}
                <button
                  onClick={toggleMute}
                  className="pill-btn"
                  style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '7px 12px', borderRadius: 12, fontSize: 12, fontWeight: 700 }}
                >
                  {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
                  {muted ? '音声 OFF' : '音声 ON'}
                </button>
              </div>
            </div>

            {/* Board Type Selector (3 Wooden Boards — Octagon Default!) */}
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#63462C', marginBottom: 6 }}>
                🪵 盤面デザインをえらぶ（背景の3Dボードがすぐ切り替わります）
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                {BOARD_LIST.map((b) => {
                  const selected = boardType === b.id;
                  return (
                    <button
                      key={b.id}
                      onClick={() => setBoardType(b.id)}
                      style={{
                        textAlign: 'left',
                        padding: '8px 11px',
                        borderRadius: 14,
                        border: selected ? '2.5px solid #B96114' : '1.5px solid #DFC9A8',
                        background: selected ? '#FFF4DE' : '#FFFDF8',
                        boxShadow: selected ? '0 3px 0 #CE8B3E' : '0 2px 0 #DFC9A8',
                        cursor: 'pointer',
                        transition: 'all 0.12s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                        <span style={{ fontSize: 12, fontWeight: 900, color: '#3E2A1B' }}>{b.label}</span>
                        <div style={{ display: 'flex', gap: 2 }}>
                          {b.teamColors.map((tc) => (
                            <span
                              key={tc.id}
                              style={{ width: 8, height: 8, borderRadius: 999, background: tc.hex }}
                            />
                          ))}
                        </div>
                      </div>
                      <div style={{ fontSize: 10, fontWeight: 700, color: '#7D6046', marginTop: 2 }}>
                        {b.shortDesc}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tabletop / Smartphone Seating Presets & Customizable Overhead Tilt Angle */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                marginBottom: 12,
                padding: '9px 12px',
                borderRadius: 14,
                background: '#F7ECDA',
                border: '1.5px solid #E2CCA8',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6, fontSize: 11, fontWeight: 800, color: '#5A3E24' }}>
                  <Users size={14} />
                  <span>向きプリセット:</span>
                  <button
                    onClick={() => applyTabletopPreset('same')}
                    className="pill-btn"
                    style={{ padding: '4px 9px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                  >
                    📱 みんな同じ向き
                  </button>
                  <button
                    onClick={() => applyTabletopPreset('face_to_face')}
                    className="pill-btn"
                    style={{ padding: '4px 9px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                  >
                    👥 対面 (上下)
                  </button>
                  {Object.values(seatWins).some((w) => w > 0) && (
                    <button
                      onClick={resetSeatWins}
                      className="pill-btn"
                      style={{ padding: '4px 9px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                      title="勝利★カウントをリセット"
                    >
                      ★リセット
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 800, color: '#5A3E24' }}>
                  <Compass size={14} />
                  <button
                    onClick={() => setFollowPlayerView((v) => !v)}
                    className={`pill-btn ${followPlayerView ? 'active' : ''}`}
                    style={{ padding: '4px 9px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                    title="盤面は回転させず、手番プレイヤー側から見下ろす角度に自動で傾けます"
                  >
                    見下ろし視点連動: {followPlayerView ? 'ON' : 'OFF'}
                  </button>
                  <button
                    onClick={() => setAutoMoveSingle((v) => !v)}
                    className={`pill-btn ${autoMoveSingle ? 'active' : ''}`}
                    style={{ padding: '4px 9px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                    title="動かせるピンが1つだけのときに自動で移動します"
                  >
                    1択自動: {autoMoveSingle ? 'ON' : 'OFF'}
                  </button>
                  <button
                    onClick={() => sceneRef.current?.resetBoardPosition()}
                    className="pill-btn"
                    style={{ padding: '4px 9px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                    title="手動で動かした盤面位置とズームを元に戻します"
                  >
                    位置リセット
                  </button>
                </div>
              </div>

              {/* Overhead Tilt Angle Slider (0° = Flat Top-Down .. 55° = Steep Angled) */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 8,
                  paddingTop: 6,
                  borderTop: '1px dashed #DFC7A0',
                  fontSize: 11,
                  fontWeight: 800,
                  color: '#5A3E24',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, minWidth: 118 }}>
                  <Camera size={14} />
                  見下ろし角度:
                  <strong style={{ color: '#B96114', fontSize: 13 }}>{cameraTiltDeg}°</strong>
                </span>
                <input
                  type="range"
                  min={0}
                  max={55}
                  step={1}
                  value={cameraTiltDeg}
                  onChange={(e) => updateCameraTilt(Number(e.target.value))}
                  className="wood-slider"
                  style={{ flex: 1, minWidth: 130 }}
                  aria-label="見下ろし角度"
                />
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {TILT_PRESETS.map((pr) => (
                    <button
                      key={pr.deg}
                      onClick={() => updateCameraTilt(pr.deg)}
                      className={`pill-btn ${cameraTiltDeg === pr.deg ? 'active' : ''}`}
                      style={{ padding: '3px 7px', borderRadius: 8, fontSize: 10, fontWeight: 800 }}
                    >
                      {pr.label}
                    </button>
                  ))}
                  <span style={{ fontSize: 10.5, color: '#7D6046', marginLeft: 4 }}>
                    ※プレイ中は盤面の縁・外側タップでメニュー表示切替
                  </span>
                </div>
              </div>
            </div>

            {/* Rules + 2-Dice Acceleration + Optional Rules Strip */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                marginBottom: 14,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, fontSize: 11, fontWeight: 700, color: '#63462C' }}>
                  {[
                    '🚀 5か6で出撃（2ダイス時は片方でOK）',
                    '🔥 6でおかわり（2ダイス時は両方6）',
                    '💥 衝突で待機へ弾き飛ばし',
                    optionalRules.instantGoalOnEntry
                      ? '⚡ ゴールゾーンに入ったら即ゴール'
                      : '👑 ゴール最後4マスに奥から詰め',
                  ].map((tag) => (
                    <span
                      key={tag}
                      style={{
                        background: '#F5E7CF',
                        border: '1px solid #DFC6A1',
                        padding: '4px 9px',
                        borderRadius: 999,
                      }}
                    >
                      {tag}
                    </span>
                  ))}
                </div>

                {/* Acceleration threshold selector */}
                <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 800, color: '#63462C' }}>
                  <Flame size={14} color="#D96B16" />
                  <span>2ダイス加速:</span>
                  {[12, 20, 30, 0].map((th) => (
                    <button
                      key={th}
                      onClick={() => setAccelTurnThreshold(th)}
                      className={`pill-btn ${accelTurnThreshold === th ? 'active' : ''}`}
                      style={{ padding: '3px 8px', borderRadius: 8, fontSize: 11, fontWeight: 800 }}
                    >
                      {th === 0 ? 'なし' : `${th}T〜`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional Rules Toggles */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 6,
                  padding: '7px 10px',
                  borderRadius: 12,
                  background: '#FAF1E2',
                  border: '1.5px solid #E3CDA9',
                  fontSize: 11,
                  fontWeight: 800,
                  color: '#5C3F24',
                }}
              >
                <span>⚙️ オプションルール:</span>
                <button
                  onClick={() =>
                    setOptionalRules((prev) => ({ ...prev, noStackOwnPins: !prev.noStackOwnPins }))
                  }
                  className={`pill-btn ${optionalRules.noStackOwnPins ? 'active' : ''}`}
                  style={{ padding: '4px 10px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                  title="自分のピン同士が同じマスに重なる移動・出撃を禁止します"
                >
                  🚫 1マスに複数ピン不可: {optionalRules.noStackOwnPins ? 'ON' : 'OFF'}
                </button>
                <button
                  onClick={() =>
                    setOptionalRules((prev) => ({
                      ...prev,
                      instantGoalOnEntry: !prev.instantGoalOnEntry,
                    }))
                  }
                  className={`pill-btn ${optionalRules.instantGoalOnEntry ? 'active' : ''}`}
                  style={{ padding: '4px 10px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                  title="色付きのゴールゾーンに1マスでも入ったら即ゴールになります"
                >
                  ⚡ ゴールゾーン進入で即ゴール: {optionalRules.instantGoalOnEntry ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            {/* 4 Player Seat Cards */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 290px), 1fr))',
                gap: 10,
              }}
            >
              {players.map((p) => {
                const tc = teamColors[p.seatIndex];
                const ch = getCharacter(p.characterId);
                const disabled = p.type === 'none';

                return (
                  <div
                    key={p.seatIndex}
                    style={{
                      background: disabled ? 'rgba(240, 232, 220, 0.55)' : '#FFFDF8',
                      border: `2px solid ${disabled ? '#DDD0BE' : tc.hex}`,
                      borderRadius: 18,
                      padding: 12,
                      opacity: disabled ? 0.65 : 1,
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0, flex: 1 }}>
                        <span
                          style={{
                            width: 24,
                            height: 24,
                            borderRadius: 999,
                            background: tc.hex,
                            color: '#FFF',
                            fontSize: 12,
                            fontWeight: 900,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {p.seatIndex + 1}
                        </span>
                        <input
                          value={p.name}
                          disabled={disabled}
                          maxLength={10}
                          onChange={(e) => updatePlayer(p.seatIndex, { name: e.target.value })}
                          style={{
                            width: '100%',
                            maxWidth: 94,
                            border: '1px solid #E5D6BE',
                            borderRadius: 8,
                            padding: '3px 7px',
                            fontSize: 13,
                            fontWeight: 800,
                            background: '#FFF',
                            color: '#3E2A1B',
                          }}
                        />
                        <span style={{ fontSize: 10, color: '#7D6046', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {ch.species}
                        </span>
                      </div>

                      <div style={{ display: 'flex', gap: 3 }}>
                        {(['human', 'cpu', 'none'] as PlayerType[]).map((t) => {
                          const on = p.type === t;
                          const lbl = t === 'human' ? '人間' : t === 'cpu' ? 'CPU' : 'なし';
                          return (
                            <button
                              key={t}
                              onClick={() => updatePlayer(p.seatIndex, { type: t })}
                              className={`pill-btn ${on ? 'active' : ''}`}
                              style={{ padding: '4px 8px', borderRadius: 8, fontSize: 11, fontWeight: 700 }}
                            >
                              {lbl}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {!disabled && (
                      <>
                        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 5 }}>
                          {CHARACTERS.map((cand) => {
                            const selected = p.characterId === cand.id;
                            const thumb = portraits.right[cand.id];
                            return (
                              <button
                                key={cand.id}
                                onClick={() => updatePlayer(p.seatIndex, { characterId: cand.id as CharacterId })}
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'flex-start',
                                  gap: 4,
                                  padding: '4px 5px',
                                  borderRadius: 10,
                                  border: selected ? `2px solid ${tc.hex}` : '1.5px solid #E7D9C4',
                                  background: selected ? tc.softHex : '#FFF',
                                  fontSize: 10.5,
                                  fontWeight: selected ? 800 : 600,
                                  color: '#3E2A1B',
                                  cursor: 'pointer',
                                  minWidth: 0,
                                }}
                              >
                                {thumb ? (
                                  <img
                                    src={thumb}
                                    alt={cand.name}
                                    style={{ width: 22, height: 22, objectFit: 'contain', flexShrink: 0 }}
                                  />
                                ) : (
                                  <span style={{ fontSize: 14, flexShrink: 0 }}>{cand.emoji}</span>
                                )}
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {cand.name}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        {/* Per-player seated orientation selector (rotates 3D character facing, camera view & tabletop UI!) */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4, marginTop: 7 }}>
                          <span style={{ fontSize: 10, fontWeight: 800, color: '#7D6046' }}>座る向き:</span>
                          <div style={{ display: 'flex', gap: 3 }}>
                            {ORIENTATION_OPTIONS.map((opt) => {
                              const on = p.facingDeg === opt.deg;
                              return (
                                <button
                                  key={opt.deg}
                                  onClick={() => updatePlayer(p.seatIndex, { facingDeg: opt.deg })}
                                  className={`pill-btn ${on ? 'active' : ''}`}
                                  style={{ padding: '3px 7px', borderRadius: 8, fontSize: 10, fontWeight: 800 }}
                                >
                                  {opt.short}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>

            </div>

            {/* Always-visible Sticky Footer: Speech preview + Resume / Start Buttons */}
            <div className="lobby-footer">
              <div
                className="lobby-speech-preview"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  background: '#FFFDF8',
                  border: '1.5px solid #E2CFAF',
                  borderRadius: 14,
                  padding: '8px 13px',
                  fontSize: 13,
                  flex: 1,
                  minWidth: 200,
                }}
              >
                {portraits.right[speech.charId] ? (
                  <img
                    src={portraits.right[speech.charId]}
                    alt={speech.name}
                    style={{ width: 28, height: 28, objectFit: 'contain', flexShrink: 0 }}
                  />
                ) : (
                  <span style={{ fontSize: 20 }}>{speech.emoji}</span>
                )}
                <div>
                  <strong style={{ color: speech.accent }}>{speech.name}</strong>
                  <span style={{ marginLeft: 6 }}>「{speech.text}」</span>
                </div>
              </div>

              <div className="lobby-actions">
                {canResume ? (
                  <>
                    <button
                      onClick={resumeGame}
                      disabled={activePlayers.length < 2}
                      className="wood-btn"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 7,
                        padding: '12px 22px',
                        borderRadius: 16,
                        fontSize: 15,
                        fontWeight: 900,
                      }}
                    >
                      <Play size={18} />
                      つづきから再開
                    </button>
                    <button
                      onClick={startNewGame}
                      disabled={activePlayers.length < 2}
                      className="pill-btn"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '12px 16px',
                        borderRadius: 16,
                        fontSize: 13,
                        fontWeight: 800,
                      }}
                    >
                      <RotateCcw size={15} />
                      はじめから
                    </button>
                  </>
                ) : (
                  <button
                    onClick={startNewGame}
                    disabled={activePlayers.length < 2}
                    className="wood-btn"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '13px 28px',
                      borderRadius: 16,
                      fontSize: 16,
                      fontWeight: 900,
                    }}
                  >
                    <Dices size={20} />
                    {activePlayers.length < 2
                      ? '2人以上えらんでね'
                      : hasActiveGame
                      ? 'この盤面ではじめからスタート！'
                      : 'ゲームスタート！'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* PLAYING HUD (Bottom window removed! Board 100% unobstructed!)     */}
      {/* ================================================================= */}
      {assetsLoaded && (screen === 'playing' || screen === 'finished') && (
        <>
          {/* Top-Left: Compact Player Status Strip (flips upside-down per player's facing + displays win ★ stars above!) */}
          <div className="top-player-strip">
            {activePlayers.map((p) => {
              const tc = teamColors[p.seatIndex];
              const ch = getCharacter(p.characterId);
              const isTurn = screen === 'playing' && currentSeat === p.seatIndex;
              const goalCount = tokens.filter(
                (t) => t.seatIndex === p.seatIndex && t.finished
              ).length;
              const rankIdx = rankings.indexOf(p.seatIndex);
              const wins = seatWins[p.seatIndex] ?? 0;
              const bigStars = Math.floor(wins / 5);
              const smallStars = wins % 5;
              const isFlipped = p.facingDeg === 180;

              return (
                <div
                  key={p.seatIndex}
                  className={`player-hud-unit ${isFlipped ? 'is-flipped' : ''}`}
                  style={{
                    pointerEvents: 'auto',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    transform: `${isFlipped ? 'rotate(180deg) ' : ''}${isTurn ? 'scale(1.04)' : 'scale(1)'}`,
                    transition: 'transform 0.25s ease',
                  }}
                >
                  {/* Win ★ stars above player badge (5 wins = 1 big gleaming ★!) */}
                  <div
                    className="win-stars-bar"
                    aria-label={`${p.name} ${wins}勝`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 1,
                      minHeight: wins > 0 ? 17 : 0,
                      marginBottom: wins > 0 ? 2 : 0,
                      padding: wins > 0 ? '0 6px' : 0,
                      borderRadius: 999,
                      background: wins > 0 ? 'rgba(255, 250, 236, 0.90)' : 'transparent',
                      boxShadow: wins > 0 ? '0 1px 4px rgba(80, 48, 12, 0.16)' : 'none',
                      lineHeight: 1,
                    }}
                  >
                    {Array.from({ length: bigStars }, (_, bi) => (
                      <span key={`b-${bi}`} className="win-star-big" title="5勝★">
                        ★
                      </span>
                    ))}
                    {Array.from({ length: smallStars }, (_, si) => (
                      <span key={`s-${si}`} className="win-star-small" title="1勝★">
                        ★
                      </span>
                    ))}
                  </div>

                  <div
                    className="wood-panel"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      padding: '6px 10px',
                      borderRadius: 16,
                      borderColor: isTurn ? tc.hex : '#DEC8A6',
                      borderWidth: isTurn ? 3 : 2,
                      transition: 'border-color 0.2s ease, background 0.2s ease',
                      background: isTurn ? '#FFFDF8' : 'rgba(255, 250, 240, 0.86)',
                    }}
                  >
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 999,
                        background: tc.softHex,
                        border: `2px solid ${tc.hex}`,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        overflow: 'hidden',
                        fontSize: 16,
                      }}
                    >
                      {portraits.right[p.characterId] ? (
                        <img
                          src={portraits.right[p.characterId]}
                          alt={p.name}
                          style={{ width: '110%', height: '110%', objectFit: 'contain' }}
                        />
                      ) : (
                        ch.emoji
                      )}
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 800 }}>
                        <span>{p.name}</span>
                        <span style={{ color: '#8A6F56', display: 'inline-flex', alignItems: 'center' }}>
                          {p.type === 'human' ? <User size={11} /> : <Bot size={11} />}
                        </span>
                        {rankIdx >= 0 && (
                          <span
                            style={{
                              fontSize: 10,
                              padding: '1px 6px',
                              borderRadius: 999,
                              background: '#FFD84D',
                              color: '#5C3B00',
                              fontWeight: 900,
                            }}
                          >
                            {rankIdx + 1}位!
                          </span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 3, marginTop: 3 }}>
                        {[0, 1, 2, 3].map((i) => (
                          <span
                            key={i}
                            style={{
                              width: 9,
                              height: 9,
                              borderRadius: 999,
                              background: i < goalCount ? tc.hex : '#E6D8C3',
                              border: `1px solid ${i < goalCount ? tc.deepHex : '#CEBC9F'}`,
                            }}
                          />
                        ))}
                        <span style={{ fontSize: 10, color: '#7D6046', marginLeft: 3, fontWeight: 700 }}>
                          {goalCount}/4
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Top-Right (Desktop) / Minimal 3-Button Bottom Dock on Mobile & Tablet (toggled by tapping rim or outside board!) */}
          <div className={`top-toolbar ${showHudMenu ? '' : 'hud-menu-hidden'}`}>
            {/* Turn & 2-Dice Acceleration Indicator (Desktop only) */}
            <div
              className="touch-pill desktop-only-tool"
              style={{
                background: isTwoDiceActive ? 'linear-gradient(180deg, #FF922B, #E8590C)' : 'rgba(255, 250, 240, 0.92)',
                color: isTwoDiceActive ? '#FFFDF8' : '#63462C',
                border: `1.5px solid ${isTwoDiceActive ? '#C2410C' : '#D9C3A2'}`,
                boxShadow: '0 2px 0 rgba(80, 45, 10, 0.16)',
              }}
            >
              <Flame size={13} />
              {isTwoDiceActive
                ? `2個加速! T${turnCount}`
                : accelTurnThreshold > 0
                ? `T${turnCount}/${accelTurnThreshold}`
                : `T${turnCount}`}
            </div>

            {/* 90° Board Rotation Buttons (Desktop only; mobile/tablet uses 2-finger rotate!) */}
            <button
              onClick={() => rotateBoard(-90)}
              className="pill-btn touch-pill desktop-only-tool"
              title="盤面を左に90°回転"
            >
              <RotateCcw size={15} />
              <span className="hide-xs">左90°</span>
            </button>
            <button
              onClick={() => rotateBoard(90)}
              className="pill-btn touch-pill desktop-only-tool"
              title="盤面を右に90°回転"
            >
              <RotateCw size={15} />
              <span className="hide-xs">右90°</span>
            </button>

            <button
              onClick={() => setShowAnglePopover((v) => !v)}
              className={`pill-btn touch-pill desktop-only-tool ${showAnglePopover ? 'active' : ''}`}
              title="見下ろし角度をリアルタイム調整（0°真上〜55°ななめ）"
              aria-label="見下ろし角度調整"
            >
              <Camera size={14} />
              <span className="hide-xs">角度</span>
              <span>{cameraTiltDeg}°</span>
            </button>

            <button
              onClick={cycleSpeed}
              className="pill-btn touch-pill"
              title="テンポ切替（1倍速 / 1.5倍速 / 2.5倍速）"
              aria-label="速度切替"
            >
              <FastForward size={14} />
              <span>{SPEED_LABEL[speedMode]}</span>
            </button>
            <button
              onClick={() => setAutoMoveSingle((v) => !v)}
              className={`pill-btn touch-pill desktop-only-tool ${autoMoveSingle ? 'active' : ''}`}
              title="選べるコマが1つのとき自動で動かす"
              aria-label="1択自動"
            >
              <Zap size={13} />
              <span className="hide-xs">1択自動</span>
            </button>
            <button
              onClick={toggleMute}
              className="pill-btn touch-pill"
              title="音声ミュート切替"
              aria-label="音声ミュート切替"
            >
              {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
              <span>{muted ? '消音' : '音声'}</span>
            </button>
            <button
              onClick={openSettings}
              className="pill-btn touch-pill"
              title="設定を開く（つづきから再開可能）"
              aria-label="設定を開く"
            >
              <Settings size={14} />
              <span>設定</span>
            </button>
          </div>

          {/* Live In-Game Overhead Tilt Angle Adjustment Popover */}
          {showAnglePopover && (
            <div className="wood-panel angle-popover animate-pop-in">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 900, color: '#4A3321', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Camera size={14} />
                  見下ろし角度
                  <strong style={{ color: '#B96114', fontSize: 15 }}>{cameraTiltDeg}°</strong>
                </span>
                <button
                  onClick={() => setShowAnglePopover(false)}
                  className="pill-btn"
                  style={{ padding: '3px 9px', borderRadius: 8, fontSize: 11, fontWeight: 800 }}
                >
                  閉じる
                </button>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 10, fontWeight: 800, color: '#7D6046' }}>真上</span>
                <input
                  type="range"
                  min={0}
                  max={55}
                  step={1}
                  value={cameraTiltDeg}
                  onChange={(e) => updateCameraTilt(Number(e.target.value))}
                  className="wood-slider"
                  style={{ flex: 1 }}
                  aria-label="見下ろし角度スライダー"
                />
                <span style={{ fontSize: 10, fontWeight: 800, color: '#7D6046' }}>斜め</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 4, marginBottom: 8 }}>
                {TILT_PRESETS.map((pr) => (
                  <button
                    key={pr.deg}
                    onClick={() => updateCameraTilt(pr.deg)}
                    className={`pill-btn ${cameraTiltDeg === pr.deg ? 'active' : ''}`}
                    style={{ padding: '5px 4px', borderRadius: 9, fontSize: 10, fontWeight: 800 }}
                  >
                    {pr.label}
                  </button>
                ))}
              </div>

              <button
                onClick={() => setFollowPlayerView((v) => !v)}
                className={`pill-btn ${followPlayerView ? 'active' : ''}`}
                style={{
                  width: '100%',
                  padding: '6px 10px',
                  borderRadius: 10,
                  fontSize: 11,
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  marginBottom: 6,
                }}
              >
                <Compass size={13} />
                手番プレイヤー側へ視点連動: {followPlayerView ? 'ON' : 'OFF'}
              </button>

              <button
                onClick={() => sceneRef.current?.resetBoardPosition()}
                className="pill-btn"
                style={{
                  width: '100%',
                  padding: '5px 10px',
                  borderRadius: 10,
                  fontSize: 11,
                  fontWeight: 800,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                }}
                title="2本指スワイプで動かした上下位置やズームを初期位置へ戻します"
              >
                <RotateCcw size={12} />
                盤面の位置・ズームをリセット
              </button>
              <div style={{ fontSize: 10, color: '#7D6046', textAlign: 'center', marginTop: 5, fontWeight: 700 }}>
                💡 スマホ/タブレット: 1本指で盤面移動 / 2本指で回転＆ズーム
              </div>
            </div>
          )}

          {/* 2-Dice Acceleration Banner Toast */}
          {accelNotice && (
            <div
              style={{
                position: 'absolute',
                top: 72,
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: 28,
                pointerEvents: 'none',
              }}
            >
              <div
                className="animate-pop-in"
                style={{
                  background: 'linear-gradient(180deg, #FF922B 0%, #E8590C 100%)',
                  color: '#FFFDF8',
                  border: '3px solid #FFF4D6',
                  borderRadius: 999,
                  padding: '10px 24px',
                  fontSize: 16,
                  fontWeight: 900,
                  boxShadow: '0 12px 28px rgba(180, 60, 0, 0.35)',
                  whiteSpace: 'nowrap',
                }}
              >
                🔥 {accelTurnThreshold}ターン到達！サイコロ2個に加速！！🎲🎲
              </div>
            </div>
          )}

          {/* Active Roller Character Spotlight (ALWAYS rotates character, speech bubble & controls to match the player's chosen seat orientation!) */}
          {screen === 'playing' && (() => {
            // Adjust visual corner slot ONLY if the user manually rotated the board in 90° steps
            const rotSteps = Math.round(((boardRotationDeg % 360) + 360) % 360 / 90) % 4;
            const visualSeatSlot = (currentSeat + rotSteps) % 4;
            const isLeftSlot = visualSeatSlot === 0 || visualSeatSlot === 3;
            const isTopSlot = visualSeatSlot === 0 || visualSeatSlot === 1;
            const isRolling = phase === 'rolling';
            const isHumanTurn = currentPlayer.type === 'human';
            const seatTc = teamColors[currentSeat];
            // ALWAYS rotate character graphic & speech bubble to face the player's chosen edge!
            const cardRotateDeg = currentPlayer.facingDeg;
            // Keep character portrait on the RIGHT side for right-edge cards (seat-1 / seat-2) and LEFT for left-edge cards!
            const portraitOnRight =
              cardRotateDeg === 0 ? !isLeftSlot : cardRotateDeg === 180 ? isLeftSlot : false;

            // Choose local portrait & throw direction so the character ALWAYS faces and throws toward board center
            let faceLocalRight: boolean;
            if (cardRotateDeg === 0) {
              faceLocalRight = isLeftSlot;
            } else if (cardRotateDeg === 180) {
              faceLocalRight = !isLeftSlot;
            } else if (cardRotateDeg === 90) {
              faceLocalRight = isTopSlot;
            } else {
              faceLocalRight = !isTopSlot;
            }
            const throwClass = isThrowingPose
              ? faceLocalRight
                ? 'animate-throw-right'
                : 'animate-throw-left'
              : '';
            const portraitSrc = faceLocalRight
              ? portraits.right[currentPlayer.characterId]
              : portraits.left[currentPlayer.characterId];

            return (
              <div
                className={`roller-spotlight seat-${visualSeatSlot} orient-${cardRotateDeg} ${portraitOnRight ? 'portrait-right' : ''} ${isRolling ? 'is-rolling' : ''}`}
              >
                <div className="spotlight-orient-wrap">
                <div
                  key={`spot-${currentSeat}`}
                  className="wood-panel roller-spotlight-inner animate-pop-in"
                  style={{
                    borderWidth: isRolling ? 3 : 2.5,
                    borderColor: `${seatTc.hex}B8`,
                    background: 'rgba(255, 251, 243, 0.36)',
                    backdropFilter: 'blur(2.5px)',
                    boxShadow: isRolling
                      ? '0 14px 32px rgba(74, 46, 20, 0.16)'
                      : '0 8px 20px rgba(74, 46, 20, 0.12)',
                  }}
                >
                  {/* 3D Character Close-Up Frame (Backdrop translucent, character 100% crisp opaque!) */}
                  <div
                    className="roller-portrait-box"
                    style={{
                      background: 'radial-gradient(circle at 50% 40%, rgba(255,255,255,0.28) 0%, rgba(255,250,240,0.08) 100%)',
                      border: `2px solid ${seatTc.hex}88`,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'visible',
                      flexShrink: 0,
                    }}
                  >
                    <div
                      key={`char-throw-${rollAnimSeq}`}
                      className={throwClass}
                      style={{
                        width: '100%',
                        height: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {portraitSrc ? (
                        <img
                          src={portraitSrc}
                          alt={currentPlayer.name}
                          style={{
                            width: isRolling ? '114%' : '106%',
                            height: isRolling ? '114%' : '106%',
                            objectFit: 'contain',
                            transform: 'translateY(3px)',
                            filter: isRolling
                              ? 'drop-shadow(0 8px 12px rgba(60,35,10,0.26))'
                              : 'drop-shadow(0 4px 6px rgba(60,35,10,0.18))',
                          }}
                        />
                      ) : (
                        <span style={{ fontSize: isRolling ? 76 : 44 }}>
                          {getCharacter(currentPlayer.characterId).emoji}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Opaque Name & Speech/Count Bubble (board touch handles die swipe & pin selection!) */}
                  <div className="roller-spotlight-info">
                    <div className="roller-badge-row">
                      <span
                        className="roller-seat-badge"
                        style={{
                          fontSize: isRolling ? 11 : 10,
                          fontWeight: 900,
                          padding: '2px 7px',
                          borderRadius: 999,
                          background: seatTc.hex,
                          color: '#FFFDF8',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        P{currentSeat + 1}・{isHumanTurn ? '人間' : 'CPU'}
                      </span>
                      {sixStreak > 0 && (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 900,
                            padding: '2px 6px',
                            borderRadius: 999,
                            background: '#FFE8CC',
                            color: '#C25700',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          🔥×{sixStreak}
                        </span>
                      )}
                    </div>
                    <div className="roller-char-name">
                      {currentPlayer.name}
                    </div>

                    {/* Opaque Speech / Count / Dice Result Bubble (strictly scoped to currentSeat!) */}
                    {(() => {
                      const activeSpeechText = seatSpeeches[currentSeat] ?? '🎲 サイコロをスワイプ！';
                      return (
                        <div
                          className="roller-speech-bubble"
                          style={{
                            color: seatTc.deepHex,
                            borderColor: seatTc.hex,
                          }}
                        >
                          {stepCount !== null ? (
                            <span key={stepCount} className="animate-count-pop" style={{ display: 'inline-block', fontSize: 15 }}>
                              🐾 {COUNT_WORDS[(stepCount - 1) % COUNT_WORDS.length]}
                            </span>
                          ) : isRolling ? (
                            isTwoDiceActive ? '🎲🎲 えいっ！！' : '🎲 えいっ！！'
                          ) : diceValues.length > 0 ? (
                            <div>
                              <div style={{ fontSize: 14 }}>{formatDiceDisplay(diceValues)}</div>
                              <div style={{ fontSize: 10.5, color: '#5A402A', marginTop: 1 }}>{activeSpeechText}</div>
                            </div>
                          ) : (
                            activeSpeechText
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
                </div>
              </div>
            );
          })()}
        </>
      )}

      {/* ================================================================= */}
      {/* KUSUDAMA BREAKING OPEN & CONFETTI SHOWER (All 4 Pins Goal!)       */}
      {/* ================================================================= */}
      {kusudamaEvent && (
        <div key={kusudamaEvent.id} className="kusudama-stage" aria-live="polite">
          {/* Hanging cord + Golden Kusudama splitting into Left & Right Halves */}
          <div className="kusudama-hanger">
            <div className="kusudama-cord" />
            <div className="kusudama-shell-wrap">
              <div className="kusudama-half kusudama-half-left" />
              <div className="kusudama-half kusudama-half-right" />
              <div className="kusudama-burst-flash" />
            </div>

            {/* Unfurling vertical celebratory Japanese banner ribbon */}
            <div
              className="kusudama-banner"
              style={{ borderColor: kusudamaEvent.teamHex }}
            >
              <div className="kusudama-banner-top">🎊 祝・全ピンゴール！ 🎊</div>
              <div className="kusudama-banner-name" style={{ color: kusudamaEvent.teamHex }}>
                {portraits.right[kusudamaEvent.charId] && (
                  <img
                    src={portraits.right[kusudamaEvent.charId]}
                    alt={kusudamaEvent.winnerName}
                    style={{ width: 34, height: 34, objectFit: 'contain' }}
                  />
                )}
                <span>
                  {kusudamaEvent.winnerName} {kusudamaEvent.rank}位あがり！！
                </span>
              </div>
              <div className="kusudama-tassels">
                <span style={{ background: '#FF595E' }} />
                <span style={{ background: '#FFCA3A' }} />
                <span style={{ background: '#8AC926' }} />
                <span style={{ background: '#1982C4' }} />
                <span style={{ background: '#FF7AA2' }} />
              </div>
            </div>

            {/* 56 fluttering confetti pieces exploding out of the split Kusudama! */}
            <div className="kusudama-confetti-origin">
              {CONFETTI_PIECES.map((c) => (
                <span
                  key={c.id}
                  className={c.isStar ? 'confetti-piece confetti-star' : 'confetti-piece'}
                  style={
                    {
                      background: c.isStar ? 'transparent' : c.color,
                      color: c.color,
                      width: c.w,
                      height: c.h,
                      '--cx': `${c.dx}px`,
                      '--cy': `${c.dy}px`,
                      '--crot': `${c.spin}deg`,
                      animationDelay: `${0.38 + c.delay}s`,
                      animationDuration: `${c.dur}s`,
                    } as React.CSSProperties
                  }
                >
                  {c.isStar ? '★' : ''}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* RESULTS / PODIUM MODAL                                            */}
      {/* ================================================================= */}
      {screen === 'finished' && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'rgba(46, 30, 16, 0.42)',
            padding: 16,
            zIndex: 30,
          }}
        >
          <div
            className="wood-panel animate-pop-in"
            style={{ width: '100%', maxWidth: 440, borderRadius: 28, padding: 26, textAlign: 'center' }}
          >
            <div style={{ display: 'inline-flex', padding: 12, borderRadius: 999, background: '#FFF2B8', marginBottom: 8 }}>
              <Crown size={34} color="#D48806" />
            </div>
            <h2 style={{ margin: '0 0 6px', fontSize: 24, fontWeight: 900 }}>ゲームしゅうりょう！</h2>
            <p style={{ margin: '0 0 18px', fontSize: 13, color: '#735840' }}>
              みんなよくがんばったね♪ 結果発表！
            </p>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 20 }}>
              {rankings.map((seatIdx, i) => {
                const p = players.find((pl) => pl.seatIndex === seatIdx)!;
                const ch = getCharacter(p.characterId);
                const tc = teamColors[seatIdx];
                const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '🍀';
                return (
                  <div
                    key={seatIdx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 14px',
                      borderRadius: 14,
                      background: i === 0 ? '#FFF7D6' : '#FFFDF8',
                      border: `2px solid ${i === 0 ? '#E6AE2E' : '#E5D6BE'}`,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ fontSize: 22 }}>{medal}</span>
                      <span style={{ fontSize: 20 }}>{ch.emoji}</span>
                      <div style={{ textAlign: 'left' }}>
                        <div style={{ fontWeight: 900, fontSize: 14 }}>{p.name}</div>
                        <div style={{ fontSize: 11, color: '#7A5F47' }}>{ch.species}</div>
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 900,
                        padding: '3px 10px',
                        borderRadius: 999,
                        background: tc.softHex,
                        color: tc.deepHex,
                      }}
                    >
                      {i + 1}位
                    </span>
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
              <button
                onClick={startNewGame}
                className="wood-btn"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '11px 20px',
                  borderRadius: 14,
                  fontSize: 14,
                  fontWeight: 900,
                }}
              >
                <RotateCcw size={16} />
                もういちど遊ぶ
              </button>
              <button
                onClick={openSettings}
                className="pill-btn"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '11px 16px',
                  borderRadius: 14,
                  fontSize: 13,
                  fontWeight: 800,
                }}
              >
                <Home size={16} />
                キャラを選び直す
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
