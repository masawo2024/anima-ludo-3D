import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BookOpen,
  Bot,
  Brain,
  Camera,
  Compass,
  Crown,
  Dices,
  Download,
  FastForward,
  Flame,
  Home,
  Maximize2,
  Minimize2,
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
  chooseSmartCpuMove,
  computeTurnDiceCount,
  createInitialTokens,
  getBoardSpec,
  getBoardTeamColors,
  getLegalMoves,
  getNextGoalSlot,
  isExtraRoll,
  promoteContiguousGoalTokens,
  reconcileGroups,
} from './game/ludoRules';
import { DiceSwipeThrowInput, LudoScene3D } from './three/LudoScene3D';
import { TutorialModal } from './components/TutorialModal';
import { MiniBoardSpin3D, MiniCharSpin3D, PodiumEntry, VictoryPodium3D } from './components/Mini3DWidgets';
import { StartupSplash } from './components/StartupSplash';

type ScreenMode = 'lobby' | 'playing' | 'finished';
type TurnPhase = 'waiting_roll' | 'rolling' | 'choosing_move' | 'animating';
type SpeedMode = 'normal' | 'fast' | 'turbo';

function getFaceToFaceFacingDeg(seatIndex: number, boardDeg: number): SeatOrientation {
  const localDirs: readonly [number, number][] = [
    [-1, -1], // seat 0: top-left at 0°
    [1, -1],  // seat 1: top-right at 0°
    [1, 1],   // seat 2: bottom-right at 0°
    [-1, 1],  // seat 3: bottom-left at 0°
  ];
  const [lx, lz] = localDirs[seatIndex] ?? [0, 1];
  const azRad = (boardDeg * Math.PI) / 180;
  const dotUp = lx * -Math.sin(azRad) + lz * -Math.cos(azRad);
  return dotUp > 0.001 ? 180 : 0;
}

const TILT_STORAGE_KEY = 'animaludo_tilt_deg';
const LITE_MODE_STORAGE_KEY = 'animaludo_lite_mode';
const RANK_STAR_REWARDS = [3, 2, 1, 0] as const;
const ROUND_PRESETS = [1, 3, 5, 7, 10] as const;
const DICE_COUNT_OPTIONS = [1, 2, 3, 4] as const;
const TOKEN_COUNT_OPTIONS = [1, 2, 3, 4] as const;
const ACCEL_TURN_PRESETS = [0, 10, 20, 50, 100] as const;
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

function loadSavedLiteMode(): boolean {
  try {
    const raw = window.localStorage.getItem(LITE_MODE_STORAGE_KEY);
    if (raw === '1' || raw === 'true') return true;
    if (raw === '0' || raw === 'false') return false;
    const nav = window.navigator as Navigator & { deviceMemory?: number };
    const isTouch = 'ontouchstart' in window || (nav.maxTouchPoints ?? 0) > 0;
    const lowCores = typeof nav.hardwareConcurrency === 'number' && nav.hardwareConcurrency <= 4;
    const lowMem = typeof nav.deviceMemory === 'number' && nav.deviceMemory <= 3;
    return isTouch && (lowCores || lowMem);
  } catch {
    return false;
  }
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
  'じゅうさん！',
  'じゅうし！',
  'じゅうご！',
  'じゅうろく！',
  'じゅうなな！',
  'じゅうはち！',
  'じゅうきゅう！',
  'にじゅう！',
  'にじゅういち！',
  'にじゅうに！',
  'にじゅうさん！',
  'にじゅうよん！',
  'にじゅうご！',
  'にじゅうろく！',
  'にじゅうなな！',
  'にじゅうはち！',
  'にじゅうきゅう！',
  'さんじゅう！',
  'さんじゅういち！',
  'さんじゅうに！',
  'さんじゅうさん！',
  'さんじゅうし！',
  'さんじゅうご！',
  'さんじゅうろく！',
];

const DEFAULT_PLAYERS: PlayerConfig[] = [
  { seatIndex: 0, type: 'human', characterId: 'cat', name: 'またろう', facingDeg: 0 },
  { seatIndex: 1, type: 'cpu', characterId: 'frog', name: 'ケロりん', facingDeg: 0 },
  { seatIndex: 2, type: 'cpu', characterId: 'chihuahua', name: 'ハッピー', facingDeg: 0 },
  { seatIndex: 3, type: 'cpu', characterId: 'rabbit', name: 'うさみ', facingDeg: 0 },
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
  const [boardThumbnails, setBoardThumbnails] = useState<Partial<Record<BoardType, string>>>({});
  const [colorShift, setColorShift] = useState<number>(0);

  const [screen, setScreen] = useState<ScreenMode>('lobby');
  const [boardType, setBoardType] = useState<BoardType>('octagon');
  const [activeGameBoardType, setActiveGameBoardType] = useState<BoardType | null>(null);
  const [tokensPerPlayer, setTokensPerPlayer] = useState<number>(4); // 1..4 configurable (default 4!)
  const [activeGameTokensPerPlayer, setActiveGameTokensPerPlayer] = useState<number | null>(null);
  const [hasActiveGame, setHasActiveGame] = useState(false);
  const [pausedFromFinished, setPausedFromFinished] = useState(false);
  const [charPreview, setCharPreview] = useState<{
    seatIndex: number;
    charId: CharacterId;
    draftName: string;
  } | null>(null);
  const [players, setPlayers] = useState<PlayerConfig[]>(DEFAULT_PLAYERS);
  const [tokens, setTokens] = useState<TokenState[]>(() => createInitialTokens(DEFAULT_PLAYERS));

  const [currentSeat, setCurrentSeat] = useState<number>(0);
  const [phase, setPhase] = useState<TurnPhase>('waiting_roll');
  const [diceValues, setDiceValues] = useState<number[]>([]);
  const [sixStreak, setSixStreak] = useState<number>(0);
  const [turnCount, setTurnCount] = useState<number>(0);
  const [baseDiceCount, setBaseDiceCount] = useState<number>(1); // 1..4 configurable!
  const [accelTurnThreshold, setAccelTurnThreshold] = useState<number>(100); // Default 100T!
  const [optionalRules, setOptionalRules] = useState<OptionalRules>(DEFAULT_OPTIONAL_RULES);
  const [totalRounds, setTotalRounds] = useState<number>(1); // Default 1 round!
  const [currentRound, setCurrentRound] = useState<number>(1);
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

  const [autoMoveSingle, setAutoMoveSingle] = useState(false);
  const [liteMode, setLiteMode] = useState<boolean>(() => loadSavedLiteMode());
  const [speedMode, setSpeedMode] = useState<SpeedMode>('fast');
  const [muted, setMuted] = useState(false);
  const fullscreenSupported = useMemo(() => {
    if (typeof document === 'undefined') return false;
    const doc = document as Document & { webkitFullscreenEnabled?: boolean };
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
    return Boolean(
      (doc.fullscreenEnabled || doc.webkitFullscreenEnabled) &&
        (el.requestFullscreen || el.webkitRequestFullscreen)
    );
  }, []);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [cameraTiltDeg, setCameraTiltDeg] = useState<number>(() => loadSavedTiltDeg());
  const [edgeTiltHud, setEdgeTiltHud] = useState<{ deg: number; side: 'left' | 'right'; active: boolean } | null>(null);
  const [boardPanHud, setBoardPanHud] = useState<'top' | 'bottom' | null>(null);
  const edgeTiltHideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [splashMinDone, setSplashMinDone] = useState(false);
  const [splashFading, setSplashFading] = useState(false);
  const [splashDismissed, setSplashDismissed] = useState(false);
  const [showAnglePopover, setShowAnglePopover] = useState(false);
  const [showHudMenu, setShowHudMenu] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth > 1020 : true
  );
  // Cumulative ★ stars earned across the multi-round series (1st: +3★, 2nd: +2★, 3rd: +1★)
  const [seatStars, setSeatStars] = useState<Record<number, number>>({ 0: 0, 1: 0, 2: 0, 3: 0 });
  const [kusudamaEvent, setKusudamaEvent] = useState<{
    id: number;
    winnerName: string;
    rank: number;
    earnedStars: number;
    teamHex: string;
    charId: CharacterId;
    bannerTitle?: string;
  } | null>(null);
  const [followPlayerView, setFollowPlayerView] = useState(true);
  const [tabletopPreset, setTabletopPreset] = useState<'same' | 'face_to_face' | 'custom'>('same');
  const [boardRotationDeg, setBoardRotationDeg] = useState(0);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [exitFallbackHint, setExitFallbackHint] = useState(false);
  const [showTutorial, setShowTutorial] = useState(false);
  const [starterPicker, setStarterPicker] = useState<{
    roundNum: number;
    resetSeriesStars: boolean;
    mode: 'choose' | 'spinning' | 'decided';
    wheelDeg: number;
    pointerIdx: number;
    winnerSeat: number | null;
    tickSeq: number;
  } | null>(null);
  const [installPromptEvent, setInstallPromptEvent] = useState<{
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
  } | null>(null);

  // Refs to avoid stale closures inside async turn animations
  const sessionIdRef = useRef(0);
  const exitGuardPushedRef = useRef(false);
  const allowRealExitRef = useRef(false);
  const showExitConfirmRef = useRef(showExitConfirm);
  showExitConfirmRef.current = showExitConfirm;
  const hasActiveGameRef = useRef(hasActiveGame);
  hasActiveGameRef.current = hasActiveGame;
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
  const baseDiceCountRef = useRef(baseDiceCount);
  baseDiceCountRef.current = baseDiceCount;
  const accelThresholdRef = useRef(accelTurnThreshold);
  accelThresholdRef.current = accelTurnThreshold;
  const optionalRulesRef = useRef(optionalRules);
  optionalRulesRef.current = optionalRules;
  const boardTypeRef = useRef(boardType);
  boardTypeRef.current = boardType;
  const tokensPerPlayerRef = useRef(tokensPerPlayer);
  tokensPerPlayerRef.current = tokensPerPlayer;
  const colorShiftRef = useRef(colorShift);
  colorShiftRef.current = colorShift;
  const totalRoundsRef = useRef(totalRounds);
  totalRoundsRef.current = totalRounds;
  const currentRoundRef = useRef(currentRound);
  currentRoundRef.current = currentRound;
  const seatStarsRef = useRef(seatStars);
  seatStarsRef.current = seatStars;
  const roundStarsAwardedRef = useRef<Set<number>>(new Set());
  const seriesFirstSeatRef = useRef<number>(0);
  const starterRafRef = useRef<number | null>(null);
  const starterTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearStarterRouletteTimers = useCallback(() => {
    if (starterRafRef.current !== null) {
      cancelAnimationFrame(starterRafRef.current);
      starterRafRef.current = null;
    }
    if (starterTimeoutRef.current !== null) {
      clearTimeout(starterTimeoutRef.current);
      starterTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => clearStarterRouletteTimers();
  }, [clearStarterRouletteTimers]);

  const teamColors = useMemo(() => getBoardTeamColors(boardType, colorShift), [boardType, colorShift]);
  const canResume =
    hasActiveGame &&
    activeGameBoardType === boardType &&
    (activeGameTokensPerPlayer === null || activeGameTokensPerPlayer === tokensPerPlayer);

  const activePlayers = useMemo(() => players.filter((p) => p.type !== 'none'), [players]);

  const currentPlayer = useMemo(
    () => players.find((p) => p.seatIndex === currentSeat) ?? players[0],
    [players, currentSeat]
  );

  const turnDiceInfo = useMemo(
    () =>
      computeTurnDiceCount({
        baseDiceCount,
        turnCount,
        accelTurnThreshold,
        optionalRules,
        boardType,
        tokens,
        seatIndex: currentSeat,
      }),
    [baseDiceCount, turnCount, accelTurnThreshold, optionalRules, boardType, tokens, currentSeat]
  );
  const isAccelDiceActive = turnDiceInfo.accelActive;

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

  // Preload & unlock Web Audio on first user gesture + suspend cleanly in background!
  useEffect(() => {
    voiceEngine.preloadCountVoices();
    const unlock = () => voiceEngine.unlock();
    const onVis = () => {
      if (document.hidden) voiceEngine.suspendNow();
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Power Save Mode is always enabled across Three.js renderer and Web Audio engine
  useEffect(() => {
    sceneRef.current?.setPowerSaveMode(true);
    voiceEngine.setPowerSaveMode(true);
  }, []);

  // Mobile/Tablet Back-Button & Browser Back Guard ("ほんとうにおわっていい？")
  useEffect(() => {
    try {
      const currState = window.history.state as Record<string, unknown> | null;
      if (currState?.animaludoExitGuard) {
        exitGuardPushedRef.current = true;
      } else {
        window.history.replaceState(
          { ...(currState ?? {}), animaludoBase: true },
          '',
          window.location.href
        );
      }
    } catch {
      // Ignore history API restrictions
    }

    // Arm the history guard on genuine user gesture (required by Chrome/Android Back-Button Intervention!)
    const armExitGuard = () => {
      if (exitGuardPushedRef.current || showExitConfirmRef.current || allowRealExitRef.current) return;
      try {
        window.history.pushState({ animaludoExitGuard: true }, '', window.location.href);
        exitGuardPushedRef.current = true;
      } catch {
        // Ignore history API restrictions
      }
    };

    const onPopState = (e: PopStateEvent) => {
      if (allowRealExitRef.current) return;
      const st = e.state as Record<string, unknown> | null;
      if (st?.animaludoExitGuard) {
        // Still on an older stacked guard entry -> keep stepping back cleanly
        window.history.back();
        return;
      }
      if (exitGuardPushedRef.current) {
        exitGuardPushedRef.current = false;
        showExitConfirmRef.current = true;
        setExitFallbackHint(false);
        setShowExitConfirm(true);
        voiceEngine.playStepHop(2);
      }
    };

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!allowRealExitRef.current && hasActiveGameRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };

    window.addEventListener('pointerdown', armExitGuard, { passive: true });
    window.addEventListener('keydown', armExitGuard, { passive: true });
    window.addEventListener('popstate', onPopState);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('pointerdown', armExitGuard);
      window.removeEventListener('keydown', armExitGuard);
      window.removeEventListener('popstate', onPopState);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, []);

  const handleCancelExit = () => {
    allowRealExitRef.current = false;
    setExitFallbackHint(false);
    setShowExitConfirm(false);
    // Re-arm inside this click gesture so the next back press is caught again!
    if (!exitGuardPushedRef.current) {
      try {
        window.history.pushState({ animaludoExitGuard: true }, '', window.location.href);
        exitGuardPushedRef.current = true;
      } catch {
        // Ignore
      }
    }
  };

  const handleConfirmExit = () => {
    // Disarm all guards BEFORE navigating so beforeunload / popstate never intercept exit
    allowRealExitRef.current = true;
    exitGuardPushedRef.current = false;
    showExitConfirmRef.current = false;
    setShowExitConfirm(false);

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as Navigator & { standalone?: boolean }).standalone === true;

    const st = window.history.state as Record<string, unknown> | null;
    const stepsBack = st?.animaludoExitGuard ? -2 : -1;

    if (isStandalone) {
      // Installed PWA: try synchronous window.close() inside the user click gesture first!
      try {
        window.close();
      } catch {
        // Ignore if browser disallows window.close()
      }
      window.history.go(stepsBack);
    } else {
      // Regular browser tab: navigate straight back to the previous page in 1 tap!
      window.history.go(stepsBack);
    }

    // Fallback if opened directly in a fresh browser tab with zero prior history (browser forbids JS tab-close)
    setTimeout(() => {
      if (document.visibilityState === 'visible') {
        try {
          window.close();
        } catch {
          // ignore
        }
        setExitFallbackHint(true);
      }
    }, 320);
  };

  // Initialize Three.js 3D scene and load Blender GLB models
  useEffect(() => {
    if (!mountRef.current) return;
    const sc = new LudoScene3D(mountRef.current);
    sceneRef.current = sc;
    sc.setPowerSaveMode(true);
    sc.setLiteMode(liteMode);
    sc.setOnBoardRotateChange((deg) => setBoardRotationDeg(deg));
    sc.setOnCameraTiltChange((deg, active, side) => {
      setCameraTiltDeg(deg);
      if (edgeTiltHideTimerRef.current) {
        clearTimeout(edgeTiltHideTimerRef.current);
        edgeTiltHideTimerRef.current = null;
      }
      setEdgeTiltHud({ deg, side: side ?? 'right', active });
      if (!active) {
        edgeTiltHideTimerRef.current = setTimeout(() => {
          edgeTiltHideTimerRef.current = null;
          setEdgeTiltHud(null);
        }, 750);
      }
    });
    sc.setOnBoardPanModeChange((active, edge) => {
      if (active) {
        voiceEngine.playStepHop(1);
        setBoardPanHud(edge ?? 'bottom');
      } else {
        setBoardPanHud(null);
      }
    });

    sc.preloadAssets()
      .then(() => {
        setPortraits(sc.getPortraitUrls());
        setBoardThumbnails(sc.getBoardThumbnails());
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
      if (edgeTiltHideTimerRef.current) {
        clearTimeout(edgeTiltHideTimerRef.current);
        edgeTiltHideTimerRef.current = null;
      }
      sc.dispose();
      sceneRef.current = null;
    };
  }, []);

  // Show the colorful splash + 4 random frolicking characters briefly even when assets are cached (tap to skip once loaded!)
  useEffect(() => {
    const t = setTimeout(() => setSplashMinDone(true), 2100);
    return () => clearTimeout(t);
  }, []);

  useEffect(() => {
    if (!assetsLoaded || !splashMinDone || splashDismissed || loadError) return;
    setSplashFading(true);
    const t = setTimeout(() => setSplashDismissed(true), 320);
    return () => clearTimeout(t);
  }, [assetsLoaded, splashMinDone, splashDismissed, loadError]);

  const handleSkipSplash = useCallback(() => {
    if (!assetsLoaded || loadError || splashDismissed) return;
    setSplashFading(true);
    setTimeout(() => setSplashDismissed(true), 180);
  }, [assetsLoaded, loadError, splashDismissed]);

  // Sync Low-Spec Lightweight Mode to 3D scene & persist user preference
  useEffect(() => {
    try {
      window.localStorage.setItem(LITE_MODE_STORAGE_KEY, liteMode ? '1' : '0');
    } catch {
      // ignore storage errors
    }
    sceneRef.current?.setLiteMode(liteMode);
  }, [liteMode]);

  // Update 3D board & preview whenever boardType, colorShift, liteMode, or player setup changes in lobby!
  useEffect(() => {
    if (!assetsLoaded || screen !== 'lobby') return;
    const sc = sceneRef.current;
    if (!sc) return;
    sc.setBoardType(boardType);
    sc.setColorShift(colorShift);
    if (!hasActiveGame || activeGameBoardType !== boardType) {
      const previewTokens = createInitialTokens(players, tokensPerPlayer);
      sc.syncTokens(players, previewTokens);
    } else {
      // Keep paused board positions while live-updating character models, shaders & team colors!
      sc.syncTokens(players, tokensRef.current);
    }
  }, [players, boardType, colorShift, tokensPerPlayer, liteMode, assetsLoaded, screen, hasActiveGame, activeGameBoardType]);

  // Defensive guard: whenever we are not in the lobby menu, ensure the main 3D canvas is visible and rendering
  useEffect(() => {
    if (!assetsLoaded || screen === 'lobby') return;
    sceneRef.current?.setLobbyMode(false);
  }, [assetsLoaded, screen]);

  // Keep 3D dice clickability & player team-colored ready markers synced with human waiting_roll state
  useEffect(() => {
    const canClickDie =
      screen === 'playing' && phase === 'waiting_roll' && currentPlayer?.type === 'human';
    const activeTeamHex = currentPlayer ? teamColors[currentPlayer.seatIndex]?.hex : undefined;
    sceneRef.current?.setDiceClickable(canClickDie, activeTeamHex);
  }, [screen, phase, currentPlayer, teamColors]);

  // Keep visible 3D dice count (1..4) synced before each roll (supports base dice, acceleration & stack-count bonus!)
  useEffect(() => {
    if (!assetsLoaded || screen !== 'playing' || phase !== 'waiting_roll') return;
    sceneRef.current?.setDiceCount(turnDiceInfo.count, false);
  }, [assetsLoaded, screen, phase, turnDiceInfo.count]);

  // Play looping Victory Ceremony BGM during the Grand Series Finale podium ceremony!
  useEffect(() => {
    const isGrandFinale = screen === 'finished' && currentRound >= totalRounds;
    if (isGrandFinale && !muted) {
      voiceEngine.startVictoryBgm(1550);
    } else {
      voiceEngine.stopVictoryBgm();
    }
    return () => {
      voiceEngine.stopVictoryBgm();
    };
  }, [screen, currentRound, totalRounds, muted]);

  // Keep 3D waving rank flags synced on the lead finished pin of any completed team!
  useEffect(() => {
    if (!assetsLoaded) return;
    sceneRef.current?.syncRankFlags(tokens, rankings);
  }, [assetsLoaded, tokens, rankings, screen]);

  // Persist user's preferred overhead tilt angle
  useEffect(() => {
    try {
      window.localStorage.setItem(TILT_STORAGE_KEY, String(cameraTiltDeg));
    } catch {
      // ignore storage errors
    }
  }, [cameraTiltDeg]);

  // Track browser / Android Immersive Fullscreen state (hides OS navigation bar; swipe up from bottom to reveal!)
  useEffect(() => {
    const syncFs = () => {
      const doc = document as Document & { webkitFullscreenElement?: Element | null };
      setIsFullscreen(Boolean(document.fullscreenElement || doc.webkitFullscreenElement));
    };
    document.addEventListener('fullscreenchange', syncFs);
    document.addEventListener('webkitfullscreenchange', syncFs);
    syncFs();
    return () => {
      document.removeEventListener('fullscreenchange', syncFs);
      document.removeEventListener('webkitfullscreenchange', syncFs);
    };
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const doc = document as Document & {
      webkitFullscreenElement?: Element | null;
      webkitExitFullscreen?: () => Promise<void> | void;
    };
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    try {
      if (document.fullscreenElement || doc.webkitFullscreenElement) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      } else if (el.requestFullscreen) {
        try {
          await el.requestFullscreen({ navigationUI: 'hide' });
        } catch {
          await el.requestFullscreen();
        }
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    } catch {
      // Ignore browser/OS rejection
    }
  }, []);

  // Sync Face-to-Face (対面上下) dynamic orientation mode to 3D scene
  useEffect(() => {
    sceneRef.current?.setFaceToFaceMode(tabletopPreset === 'face_to_face');
  }, [tabletopPreset]);

  // Shift the 3D overhead perspective lean toward the active player's side AND glide board away from spotlight card!
  useEffect(() => {
    if (!assetsLoaded || screen !== 'playing') {
      sceneRef.current?.setSpotlightAvoidance(null, false);
      return;
    }
    const effFacing =
      currentPlayer && tabletopPreset === 'face_to_face'
        ? getFaceToFaceFacingDeg(currentPlayer.seatIndex, boardRotationDeg)
        : currentPlayer?.facingDeg ?? 0;
    const leanDeg: SeatOrientation = followPlayerView && currentPlayer ? effFacing : 0;
    sceneRef.current?.setCameraTilt(cameraTiltDeg, leanDeg);
    const rotSteps = Math.round(((boardRotationDeg % 360) + 360) % 360 / 90) % 4;
    const visualSeatSlot = (currentSeat + rotSteps) % 4;
    sceneRef.current?.setSpotlightAvoidance(visualSeatSlot, phase === 'rolling');
  }, [assetsLoaded, screen, currentSeat, currentPlayer, cameraTiltDeg, followPlayerView, tabletopPreset, boardRotationDeg, phase]);

  const sayLine = useCallback((seatIndex: number, text: string) => {
    const p = playersRef.current.find((pl) => pl.seatIndex === seatIndex);
    if (!p) return;
    const ch = getCharacter(p.characterId);
    const tc = getBoardTeamColors(boardTypeRef.current, colorShiftRef.current)[seatIndex];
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

  /** Award round placement stars once per seat (1st: +3★, 2nd: +2★, 3rd: +1★, 4th: 0★) */
  const awardRankStars = useCallback((seatIndex: number, rankIdx: number): number => {
    if (roundStarsAwardedRef.current.has(seatIndex)) return 0;
    roundStarsAwardedRef.current.add(seatIndex);
    const reward = RANK_STAR_REWARDS[rankIdx] ?? 0;
    if (reward > 0) {
      const next = {
        ...seatStarsRef.current,
        [seatIndex]: (seatStarsRef.current[seatIndex] ?? 0) + reward,
      };
      seatStarsRef.current = next;
      setSeatStars(next);
    }
    return reward;
  }, []);

  const advanceTurn = useCallback(
    (grantExtra: boolean, updatedRankings?: number[]) => {
      const rks = updatedRankings ?? rankingsRef.current;
      const activeTotal = playersRef.current.filter((p) => p.type !== 'none').length;
      const remaining = playersRef.current.filter(
        (p) => p.type !== 'none' && !rks.includes(p.seatIndex)
      );

      // End round when only 1 player (or 0) remains unfinished
      if (remaining.length <= 1 && activeTotal >= 2) {
        const finalRankings = [...rks, ...remaining.map((r) => r.seatIndex)];
        // Award any remaining placement stars (e.g. 2nd in 2P -> +2★, 3rd in 3P -> +1★)
        finalRankings.forEach((seatIdx, idx) => {
          awardRankStars(seatIdx, idx);
        });
        setRankings(finalRankings);
        rankingsRef.current = finalRankings;
        setScreen('finished');
        setHasActiveGame(false);
        setPhase('waiting_roll');
        sceneRef.current?.setSelectableTokens([]);
        sceneRef.current?.setActiveSeatHighlight(null);

        if (currentRoundRef.current >= totalRoundsRef.current) {
          // Final round of the series -> grand finale celebration for overall ★ champion!
          const activeList = playersRef.current.filter((p) => p.type !== 'none');
          const sortedSeries = [...activeList].sort((a, b) => {
            const diff = (seatStarsRef.current[b.seatIndex] ?? 0) - (seatStarsRef.current[a.seatIndex] ?? 0);
            if (diff !== 0) return diff;
            return finalRankings.indexOf(a.seatIndex) - finalRankings.indexOf(b.seatIndex);
          });
          const champ = sortedSeries[0];
          voiceEngine.playGrandWinFanfare();
          if (champ) {
            sceneRef.current?.celebrateGrandVictory(champ.seatIndex);
          }
        } else {
          voiceEngine.playWinFanfare();
        }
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
    [awardRankStars, getNextActiveSeat]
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

      // 1. Animate step-by-step hopping (solo OR conga-line staggered Group Move!):
      //    - Steps onto & squishes any pin jumped over on intermediate cells!
      //    - Fires physical body-contact knockback on the final hop BEFORE the two pins ever overlap!
      const isGroupMove = Boolean(move.groupMemberMoves && move.groupMemberMoves.length >= 2);
      const knockbackPromises: Promise<void>[] = [];
      const launchedCaptureIds = new Set<string>();
      let captureVoiceFired = false;

      const triggerCaptureKnockback = (impactDirX: number, impactDirZ: number, targetIds: string[]) => {
        const freshTargets = targetIds.filter((id) => !launchedCaptureIds.has(id));
        if (freshTargets.length === 0) return;
        for (const id of freshTargets) launchedCaptureIds.add(id);

        voiceEngine.playKnockBounce();
        if (!captureVoiceFired) {
          captureVoiceFired = true;
          voiceEngine.playVoice(mover.characterId, 'capture');
          sayLine(
            mover.seatIndex,
            freshTargets.length >= 2
              ? `💥 ヒャッハー！！ グループぜんいん弾き飛ばしたっ！`
              : `💥 ヒャッハー！！`
          );

          const firstVictimTok = tokensRef.current.find((t) => t.id === freshTargets[0]);
          if (firstVictimTok) {
            const victimPlayer = playersRef.current.find((p) => p.seatIndex === firstVictimTok.seatIndex);
            if (victimPlayer) {
              setTimeout(() => {
                if (sid === sessionIdRef.current) {
                  voiceEngine.playVoice(victimPlayer.characterId, 'captured');
                }
              }, Math.round(460 / mult));
            }
          }
        }

        knockbackPromises.push(
          sc.animateKnockbackToHome(
            freshTargets,
            mult,
            () => voiceEngine.playHomeLand(),
            { x: impactDirX, z: impactDirZ }
          )
        );
      };

      const sharedMoveCallbacks = {
        onLand: (stepIdx: number) => {
          voiceEngine.playPinLand(stepIdx);
        },
        onHeadStomp: (stompedCharId: CharacterId) => {
          voiceEngine.playHeadStomp(stompedCharId);
        },
        onCountCue: (stepIdx: number) => {
          if (!move.isDeploy) {
            const cnt = stepIdx + 1;
            setStepCount(cnt);
            voiceEngine.speakStepCount(mover.characterId, cnt, mult, 0.018);
            if (!captureVoiceFired) {
              sayLine(mover.seatIndex, `${COUNT_WORDS[(cnt - 1) % COUNT_WORDS.length]}`);
            }
          }
        },
        onDieKick: () => {
          voiceEngine.playDieKick();
        },
        onDieLift: (liftCharId: CharacterId, setDownDelay: number) => {
          voiceEngine.playDieLift(liftCharId, setDownDelay);
        },
      };

      if (isGroupMove && move.groupMemberMoves) {
        await sc.animateGroupMove(move.groupMemberMoves, mult, {
          ...sharedMoveCallbacks,
          onCaptureImpact: (impactDirX, impactDirZ, capturedIds) => {
            triggerCaptureKnockback(impactDirX, impactDirZ, capturedIds);
          },
        });
      } else {
        await sc.animateTokenMove(
          move.tokenId,
          move.seatIndex,
          move.tokenIndex,
          move.pathProgresses,
          move.isDeploy,
          mult,
          {
            ...sharedMoveCallbacks,
            onCaptureImpact: (impactDirX, impactDirZ) => {
              triggerCaptureKnockback(impactDirX, impactDirZ, move.capturedTokenIds);
            },
          },
          move.capturedTokenIds
        );
      }
      if (sid !== sessionIdRef.current) return;

      // Hold the final counted number or reaction briefly so players can read it comfortably!
      if (!move.isDeploy && move.capturedTokenIds.length === 0) {
        await sleep(Math.round(520 / Math.max(0.9, Math.min(1.25, mult))));
        if (sid !== sessionIdRef.current) return;
      } else if (move.isDeploy) {
        await sleep(Math.round(520 / Math.max(0.95, Math.min(1.25, mult))));
        if (sid !== sessionIdRef.current) return;
      }
      setStepCount(null);

      // 2. Apply state update (handle both solo & group member moves; pack goal slots; reset captured pins to -1)
      const prevTokens = tokensRef.current;
      const memberMoveMap = new Map(
        (move.groupMemberMoves ?? []).map((mm) => [mm.tokenId, mm])
      );
      let nextTokens = prevTokens.map((t) => {
        const gmm = memberMoveMap.get(t.id);
        if (gmm) {
          return {
            ...t,
            progress: gmm.toProgress,
            finished: gmm.isGoal ? true : t.finished,
            groupId: gmm.isGoal ? undefined : t.groupId,
          };
        }
        if (!isGroupMove && t.id === move.tokenId) {
          return {
            ...t,
            progress: move.toProgress,
            finished: move.isGoal ? true : t.finished,
            groupId: move.isGoal ? undefined : t.groupId,
          };
        }
        if (move.capturedTokenIds.includes(t.id)) {
          return { ...t, progress: -1, finished: false, groupId: undefined };
        }
        return t;
      });
      nextTokens = promoteContiguousGoalTokens(boardTypeRef.current, nextTokens, move.seatIndex).tokens;
      // Reconcile living groups (merges newly stacked pins, dissolves 1-pin remnants)
      nextTokens = reconcileGroups(
        boardTypeRef.current,
        nextTokens,
        optionalRulesRef.current.groupMoveMode
      );
      setTokens(nextTokens);
      tokensRef.current = nextTokens;

      // Detect newly formed or grown group in Group Move Mode -> ring bell N times (N = group member count)!
      if (optionalRulesRef.current.groupMoveMode) {
        const prevGroupSizes = new Map<string, number>();
        for (const pt of prevTokens) {
          if (pt.seatIndex === move.seatIndex && !pt.finished && pt.groupId) {
            prevGroupSizes.set(pt.groupId, (prevGroupSizes.get(pt.groupId) ?? 0) + 1);
          }
        }
        const nextByGroup = new Map<string, TokenState[]>();
        for (const nt of nextTokens) {
          if (nt.seatIndex === move.seatIndex && !nt.finished && nt.groupId) {
            const arr = nextByGroup.get(nt.groupId) ?? [];
            arr.push(nt);
            nextByGroup.set(nt.groupId, arr);
          }
        }
        let formedGroupSize = 0;
        for (const members of nextByGroup.values()) {
          if (members.length < 2) continue;
          let maxPrevSizeForMembers = 0;
          for (const m of members) {
            const prevTok = prevTokens.find((pt) => pt.id === m.id);
            const prevSz = prevTok?.groupId ? (prevGroupSizes.get(prevTok.groupId) ?? 0) : 0;
            if (prevSz > maxPrevSizeForMembers) maxPrevSizeForMembers = prevSz;
          }
          if (members.length > maxPrevSizeForMembers && members.length > formedGroupSize) {
            formedGroupSize = members.length;
          }
        }
        if (formedGroupSize >= 2) {
          voiceEngine.playGroupBell(formedGroupSize);
          if (!move.isGoal && move.capturedTokenIds.length === 0) {
            sayLine(mover.seatIndex, `🔔 ${formedGroupSize}人グループけっせい！`);
          }
        }
      }

      // 3. Wait for all launched physical collision knockback flights (plus any unlaunched fallback) to finish landing at home!
      if (move.capturedTokenIds.length > 0) {
        const remainingCaps = move.capturedTokenIds.filter((id) => !launchedCaptureIds.has(id));
        if (remainingCaps.length > 0) {
          if (!captureVoiceFired) {
            captureVoiceFired = true;
            voiceEngine.playKnockBounce();
            voiceEngine.playVoice(mover.characterId, 'capture');
            sayLine(
              mover.seatIndex,
              remainingCaps.length >= 2
                ? `💥 ヒャッハー！！ グループぜんいん弾き飛ばしたっ！`
                : `💥 ヒャッハー！！`
            );
          }
          knockbackPromises.push(
            sc.animateKnockbackToHome(remainingCaps, mult, () => {
              voiceEngine.playHomeLand();
            })
          );
        }
        await Promise.all(knockbackPromises);
        if (sid !== sessionIdRef.current) return;
      }

      sc.layoutTokens(nextTokens, false);

      // 4. Goal celebration & finish check
      let updatedRankings = rankingsRef.current;
      if (move.isGoal) {
        if (isGroupMove && move.groupMemberMoves) {
          for (const mm of move.groupMemberMoves) {
            if (mm.isGoal) sc.celebrateGoal(move.seatIndex, mm.toProgress);
          }
        } else {
          sc.celebrateGoal(move.seatIndex, move.toProgress);
        }
        sayLine(mover.seatIndex, `👑 ${moverChar.lines.goal}`);

        const totalForSeat = nextTokens.filter((t) => t.seatIndex === move.seatIndex).length;
        const finishedCount = nextTokens.filter(
          (t) => t.seatIndex === move.seatIndex && t.finished
        ).length;

        if (totalForSeat > 0 && finishedCount === totalForSeat && !updatedRankings.includes(move.seatIndex)) {
          const rankIdx = updatedRankings.length;
          updatedRankings = [...updatedRankings, move.seatIndex];
          setRankings(updatedRankings);
          rankingsRef.current = updatedRankings;

          // Award placement ★ stars immediately (1st: +3★, 2nd: +2★, 3rd: +1★)!
          const earnedStars = awardRankStars(move.seatIndex, rankIdx);

          // Immediately pop a waving 3D rank flag onto the lead finished pin of this 4-pin team!
          sc.syncRankFlags(nextTokens, updatedRankings);

          // Grand 4-pin victory fanfare + 3D confetti fountain + breaking Kusudama & fluttering confetti!
          voiceEngine.playGrandWinFanfare();
          setTimeout(() => {
            if (sid === sessionIdRef.current) {
              voiceEngine.playVoice(mover.characterId, 'goal');
            }
          }, 260);
          sc.celebrateGrandVictory(move.seatIndex);
          const teamHex = getBoardTeamColors(boardTypeRef.current, colorShiftRef.current)[move.seatIndex].hex;
          const kId = Date.now();
          setKusudamaEvent({
            id: kId,
            winnerName: mover.name,
            rank: updatedRankings.length,
            earnedStars,
            teamHex,
            charId: mover.characterId,
          });
          setTimeout(() => {
            setKusudamaEvent((curr) => (curr && curr.id === kId ? null : curr));
          }, 3900);

          sayLine(
            move.seatIndex,
            `🎉 ${updatedRankings.length}位あがり${earnedStars > 0 ? `（★+${earnedStars}）` : ''}！${moverChar.lines.goal}`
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

      // 5. Extra roll check: 6 on 1 die, OR ALL SAME NUMBER on multi-dice! (unlimited streak)
      const grantExtra = isExtraRoll(diceRef.current) && !updatedRankings.includes(move.seatIndex);
      if (grantExtra) {
        const nextStreak = sixStreakRef.current + 1;
        setSixStreak(nextStreak);
        voiceEngine.playVoice(mover.characterId, 'extra');
        const face = diceRef.current[0];
        const prefix =
          diceRef.current.length >= 3
            ? `🔥 オール${face}(${diceRef.current.length}個)！`
            : diceRef.current.length === 2
            ? `🔥 ゾロ目(${face}・${face})！`
            : '🌟 ６だ！';
        sayLine(
          move.seatIndex,
          nextStreak >= 2 ? `🔥 ${nextStreak}れんぞく！もういっかい！` : `${prefix}もういっかい！`
        );
        await sleep(Math.round(920 / Math.max(0.95, Math.min(1.25, mult))));
        if (sid !== sessionIdRef.current) return;
      } else {
        await sleep(Math.round(240 / Math.max(0.95, Math.min(1.3, mult))));
        if (sid !== sessionIdRef.current) return;
      }

      advanceTurn(grantExtra, updatedRankings);
    },
    [advanceTurn, awardRankStars, sayLine]
  );

  // Wire up 3D pin click selection
  useEffect(() => {
    const sc = sceneRef.current;
    if (!sc) return;
    sc.setOnTokenClick((tokenId) => {
      if (phaseRef.current !== 'choosing_move') return;
      const p = playersRef.current.find((pl) => pl.seatIndex === currentSeatRef.current);
      if (!p || p.type !== 'human') return;
      const chosen = legalMovesRef.current.find(
        (m) => m.tokenId === tokenId || m.groupTokenIds?.includes(tokenId)
      );
      if (chosen) {
        executeMove(chosen);
      }
    });
  }, [executeMove]);

  // Roll 1..4 dice (base dice count + turn acceleration + optional stack-count multi-dice!)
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

    // Increment turn counter & compute active dice count (1..4)
    const nextTurn = turnCountRef.current + 1;
    setTurnCount(nextTurn);
    turnCountRef.current = nextTurn;
    const thresh = accelThresholdRef.current;
    const rollDiceInfo = computeTurnDiceCount({
      baseDiceCount: baseDiceCountRef.current,
      turnCount: nextTurn,
      accelTurnThreshold: thresh,
      optionalRules: optionalRulesRef.current,
      boardType: boardTypeRef.current,
      tokens: tokensRef.current,
      seatIndex: seat,
    });

    if (thresh > 0 && nextTurn === thresh) {
      voiceEngine.playAccelFanfare();
      sc.setDiceCount(rollDiceInfo.count, false);
      setAccelNotice(true);
      setTimeout(() => setAccelNotice(false), 2600);
    }

    const rolledValues = Array.from(
      { length: rollDiceInfo.count },
      () => Math.floor(Math.random() * 6) + 1
    );

    setStepCount(null);
    setIsThrowingPose(false);
    sayLine(seat, ch.lines.roll);

    if (swipeThrow) {
      // Human swiped the 3D dice directly on the board: launch IMMEDIATELY from fingertip with exact swipe momentum!
      setIsThrowingPose(true);
      setRollAnimSeq((n) => n + 1);
      voiceEngine.playDiceRattle();
      sc.animateCharacterThrowPose(seat, mult);
      voiceEngine.playVoice(p.characterId, 'roll');
    } else {
      // CPU (or Spacebar): recall resting 3D dice from the board into the active character's corner, then throw!
      voiceEngine.playDiceRecall();
      const recallPromise = sc.animateDiceRecallToSeat(seat, rollDiceInfo.count, mult);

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

    const finalValues = await sc.animateDiceRoll(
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

    setDiceValues(finalValues);
    diceRef.current = finalValues;

    const moves = getLegalMoves(
      boardTypeRef.current,
      tokensRef.current,
      seat,
      finalValues,
      optionalRulesRef.current
    );

    const sum = finalValues.reduce((a, b) => a + b, 0);
    // Keep post-roll speech bubbles comfortably readable across Normal/Fast/Turbo speeds!
    const readScale = Math.max(1.0, Math.min(1.25, mult));

    if (moves.length === 0) {
      voiceEngine.playNoMoveSad(p.characterId);
      sayLine(seat, `${sum}が出たけど、動かせるコマがないよ〜`);
      await sleep(Math.round(1450 / readScale));
      if (sid !== sessionIdRef.current) return;
      advanceTurn(false);
      return;
    }

    // CPU or Smart CPU chooses after a clear readable beat showing the settled dice & reaction line!
    if (p.type === 'cpu' || p.type === 'smart_cpu') {
      setLegalMoves(moves);
      sc.setSelectableTokens(moves.flatMap((m) => m.groupTokenIds ?? [m.tokenId]));
      sayLine(
        seat,
        p.type === 'smart_cpu' ? `🧠 ${sum}だね！よし、ここだ！` : `🎲 ${sum}が出たよ！いくよ〜！`
      );
      await sleep(Math.round(980 / readScale));
      if (sid !== sessionIdRef.current) return;
      const cpuChoice =
        p.type === 'smart_cpu'
          ? chooseSmartCpuMove(
              boardTypeRef.current,
              tokensRef.current,
              moves,
              optionalRulesRef.current,
              {
                baseDiceCount: baseDiceCountRef.current,
                turnCount: turnCountRef.current,
                accelTurnThreshold: accelThresholdRef.current,
                hasExtraRoll: isExtraRoll(finalValues),
              }
            )
          : chooseCpuMove(
              boardTypeRef.current,
              tokensRef.current,
              moves,
              optionalRulesRef.current
            );
      executeMove(cpuChoice);
      return;
    }

    // Human player: auto-move if only 1 distinct choice & autoMoveSingle is ON (after readable reaction!)
    const allWaitingDeploy = moves.every((m) => m.isDeploy);
    if (autoMoveRef.current && (moves.length === 1 || allWaitingDeploy)) {
      sayLine(seat, moves[0].isDeploy ? '🚀 しゅつげきするよっ！' : `🎲 ${sum}マスすすむよ！`);
      await sleep(Math.round(900 / readScale));
      if (sid !== sessionIdRef.current) return;
      executeMove(moves[0]);
      return;
    }

    // Let human choose which glowing 3D pin (or group!) to move!
    setLegalMoves(moves);
    setPhase('choosing_move');
    sc.setSelectableTokens(moves.flatMap((m) => m.groupTokenIds ?? [m.tokenId]));
    sayLine(seat, '✨ 光るコマをタッチ！');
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

  // Automatic CPU / Smart CPU turn driver
  useEffect(() => {
    if (screen !== 'playing' || phase !== 'waiting_roll') return;
    const p = players.find((pl) => pl.seatIndex === currentSeat);
    if (!p || (p.type !== 'cpu' && p.type !== 'smart_cpu')) return;
    const mult = SPEED_MULT[speedMode];
    const timer = setTimeout(() => {
      handleRollDice();
    }, Math.round(420 / Math.max(1.0, Math.min(1.4, mult))));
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

  /** Internal helper to launch a specific round (1..totalRounds), resetting board & optionally resetting series ★ */
  const launchRound = (roundNum: number, resetSeriesStars: boolean, explicitFirstSeat?: number) => {
    if (activePlayers.length < 2) return;
    clearStarterRouletteTimers();
    setStarterPicker(null);
    sessionIdRef.current += 1;
    const freshTokens = createInitialTokens(players, tokensPerPlayerRef.current);

    // Pick starting seat: explicit starter on Round 1 (chosen directly or by roulette),
    // and rotate clockwise fairly from Round 1's starter on subsequent rounds!
    let starter = activePlayers[0];
    if (explicitFirstSeat !== undefined) {
      const found = activePlayers.find((p) => p.seatIndex === explicitFirstSeat);
      if (found) starter = found;
      if (resetSeriesStars) {
        seriesFirstSeatRef.current = starter.seatIndex;
      }
    } else {
      const baseIdx = Math.max(
        0,
        activePlayers.findIndex((p) => p.seatIndex === seriesFirstSeatRef.current)
      );
      starter = activePlayers[(baseIdx + (roundNum - 1)) % activePlayers.length];
    }
    const firstSeat = starter.seatIndex;

    if (resetSeriesStars) {
      const zeroStars: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
      setSeatStars(zeroStars);
      seatStarsRef.current = zeroStars;
    }
    roundStarsAwardedRef.current = new Set();
    setCurrentRound(roundNum);
    currentRoundRef.current = roundNum;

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
    setPausedFromFinished(false);
    setCharPreview(null);
    setActiveGameBoardType(boardType);
    setActiveGameTokensPerPlayer(tokensPerPlayerRef.current);
    setKusudamaEvent(null);
    setShowAnglePopover(false);
    setShowHudMenu(window.innerWidth > 1020);
    setScreen('playing');

    const initDice = computeTurnDiceCount({
      baseDiceCount: baseDiceCountRef.current,
      turnCount: 0,
      accelTurnThreshold: accelThresholdRef.current,
      optionalRules: optionalRulesRef.current,
      boardType,
      tokens: freshTokens,
      seatIndex: firstSeat,
    }).count;

    const starterEffFacing =
      tabletopPreset === 'face_to_face'
        ? getFaceToFaceFacingDeg(starter.seatIndex, boardRotationDeg)
        : starter.facingDeg;
    sceneRef.current?.setBoardType(boardType);
    sceneRef.current?.setCameraTilt(cameraTiltDeg, followPlayerView ? starterEffFacing : 0);
    sceneRef.current?.setLobbyMode(false);
    sceneRef.current?.setDiceCount(initDice, true);
    sceneRef.current?.syncTokens(players, freshTokens);
    sceneRef.current?.setActiveSeatHighlight(firstSeat);
    sceneRef.current?.setSelectableTokens([]);

    voiceEngine.playVoice(starter.characterId, 'deploy');
    sayLine(firstSeat, `${getCharacter(starter.characterId).lines.deploy}`);
  };

  /** Open first-player selection modal (direct pick or "おまかせ" roulette) for any round */
  const openStarterPicker = (roundNum: number, resetSeriesStars: boolean) => {
    if (activePlayers.length < 2) return;
    clearStarterRouletteTimers();
    setCharPreview(null);
    setStarterPicker({
      roundNum,
      resetSeriesStars,
      mode: 'choose',
      wheelDeg: 0,
      pointerIdx: 0,
      winnerSeat: null,
      tickSeq: 0,
    });
  };

  /** Start a brand new multi-round series from Round 1 (opens first-player picker / roulette) */
  const startNewGame = () => {
    openStarterPicker(1, true);
  };

  /** Cancel first-player selection modal (only allowed before roulette starts spinning) */
  const cancelStarterPicker = () => {
    if (starterPicker?.mode === 'spinning') return;
    clearStarterRouletteTimers();
    setStarterPicker(null);
  };

  /** Immediately begin the target round with the specifically chosen player going first */
  const handleChooseStarterSeat = (seatIndex: number) => {
    const roundNum = starterPicker?.roundNum ?? 1;
    const resetSeriesStars = starterPicker?.resetSeriesStars ?? true;
    clearStarterRouletteTimers();
    launchRound(roundNum, resetSeriesStars, seatIndex);
  };

  /** Spin the wooden roulette wheel to fairly auto-pick the starting player ("おまかせ") */
  const handleStartRoulette = () => {
    if (!starterPicker || starterPicker.mode !== 'choose' || activePlayers.length < 2) return;
    const targetRoundNum = starterPicker.roundNum;
    const targetResetStars = starterPicker.resetSeriesStars;
    voiceEngine.unlock();
    clearStarterRouletteTimers();

    const candidates = [...activePlayers];
    const n = candidates.length;
    const sliceDeg = 360 / n;
    const winIdx = Math.floor(Math.random() * n);
    const winner = candidates[winIdx];

    // Wedge `i` covers [i * sliceDeg, (i + 1) * sliceDeg] clockwise from 12 o'clock.
    // Rotating the wheel clockwise by `wheelDeg` places `((-wheelDeg % 360) + 360) % 360` at 12 o'clock.
    const localTarget = (winIdx + 0.18 + Math.random() * 0.64) * sliceDeg;
    const fullSpins = 5 + Math.floor(Math.random() * 3);
    const targetDeg = fullSpins * 360 + (360 - localTarget);

    const durationMs = 3100;
    const startTime = performance.now();
    let prevIdx = 0;
    let tickSeq = 0;

    setStarterPicker({
      roundNum: targetRoundNum,
      resetSeriesStars: targetResetStars,
      mode: 'spinning',
      wheelDeg: 0,
      pointerIdx: 0,
      winnerSeat: null,
      tickSeq: 0,
    });
    voiceEngine.playRouletteTick(0);

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / durationMs);
      // Satisfying quartic ease-out deceleration like a real weighted wooden wheel
      const eased = 1 - Math.pow(1 - t, 4);
      const currDeg = targetDeg * eased;
      const localAtTop = (((-currDeg) % 360) + 360) % 360;
      const currIdx = Math.floor(localAtTop / sliceDeg) % n;

      if (currIdx !== prevIdx) {
        prevIdx = currIdx;
        tickSeq += 1;
        voiceEngine.playRouletteTick(t);
      }

      if (t < 1) {
        setStarterPicker({
          roundNum: targetRoundNum,
          resetSeriesStars: targetResetStars,
          mode: 'spinning',
          wheelDeg: currDeg,
          pointerIdx: currIdx,
          winnerSeat: null,
          tickSeq,
        });
        starterRafRef.current = requestAnimationFrame(step);
      } else {
        starterRafRef.current = null;
        voiceEngine.playRouletteWin();
        voiceEngine.playVoice(winner.characterId, 'deploy');
        setStarterPicker({
          roundNum: targetRoundNum,
          resetSeriesStars: targetResetStars,
          mode: 'decided',
          wheelDeg: targetDeg,
          pointerIdx: winIdx,
          winnerSeat: winner.seatIndex,
          tickSeq,
        });
        starterTimeoutRef.current = setTimeout(() => {
          starterTimeoutRef.current = null;
          launchRound(targetRoundNum, targetResetStars, winner.seatIndex);
        }, 1250);
      }
    };

    starterRafRef.current = requestAnimationFrame(step);
  };

  /** Advance to the next round in the active multi-round series (opens first-player picker / roulette) */
  const startNextRound = () => {
    openStarterPicker(currentRoundRef.current + 1, false);
  };

  /** Resume an interrupted game from settings, smoothly applying any edited player/character/type settings! */
  const resumeGame = () => {
    if (!hasActiveGame || activePlayers.length < 2) return;
    sessionIdRef.current += 1;

    // Reconcile tokens if a seat was turned on/off while in settings
    const activeSeatSet = new Set(activePlayers.map((p) => p.seatIndex));
    const reconciled: TokenState[] = tokensRef.current.filter((t) => activeSeatSet.has(t.seatIndex));
    const seatTokenTarget = activeGameTokensPerPlayer ?? tokensPerPlayerRef.current;
    for (const p of activePlayers) {
      if (!reconciled.some((t) => t.seatIndex === p.seatIndex)) {
        for (let t = 0; t < seatTokenTarget; t++) {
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

    const finalReconciled = reconcileGroups(
      boardTypeRef.current,
      reconciled,
      optionalRulesRef.current.groupMoveMode
    );
    setTokens(finalReconciled);
    tokensRef.current = finalReconciled;
    setRankings(filteredRankings);
    rankingsRef.current = filteredRankings;
    setCurrentSeat(resumeSeat);
    setDiceValues([]);
    diceRef.current = [];
    setLegalMoves([]);
    setStepCount(null);
    setPhase('waiting_roll');
    setPausedFromFinished(false);
    setCharPreview(null);
    setShowAnglePopover(false);
    setShowHudMenu(window.innerWidth > 1020);
    setScreen('playing');

    const resumeDice = computeTurnDiceCount({
      baseDiceCount: baseDiceCountRef.current,
      turnCount: turnCountRef.current,
      accelTurnThreshold: accelThresholdRef.current,
      optionalRules: optionalRulesRef.current,
      boardType: boardTypeRef.current,
      tokens: finalReconciled,
      seatIndex: resumeSeat,
    }).count;
    const resumeP = players.find((p) => p.seatIndex === resumeSeat);
    if (resumeP) {
      const resumeLine =
        resumeP.type === 'human'
          ? '🎲 サイコロをスワイプ！'
          : getCharacter(resumeP.characterId).lines.roll;
      setSeatSpeeches((prev) => ({ ...prev, [resumeSeat]: resumeLine }));
    }
    const resumeEffFacing = resumeP
      ? tabletopPreset === 'face_to_face'
        ? getFaceToFaceFacingDeg(resumeP.seatIndex, boardRotationDeg)
        : resumeP.facingDeg
      : 0;
    sceneRef.current?.setBoardType(boardType);
    sceneRef.current?.setCameraTilt(cameraTiltDeg, followPlayerView && resumeP ? resumeEffFacing : 0);
    sceneRef.current?.setLobbyMode(false);
    sceneRef.current?.setDiceCount(resumeDice, false);
    sceneRef.current?.syncTokens(players, finalReconciled);
    sceneRef.current?.setActiveSeatHighlight(resumeSeat);
    sceneRef.current?.setSelectableTokens([]);
  };

  /** Return directly to the finished round/series standings screen after tweaking settings! */
  const resumeToFinished = () => {
    if (!pausedFromFinished) return;
    setPausedFromFinished(false);
    setCharPreview(null);
    setShowAnglePopover(false);
    setScreen('finished');
    sceneRef.current?.setBoardType(boardType);
    sceneRef.current?.setLobbyMode(false);
    sceneRef.current?.syncTokens(players, tokensRef.current);
  };

  /** Pause current game (or standings screen) and open settings overlay without discarding progress! */
  const openSettings = () => {
    sessionIdRef.current += 1;
    setPausedFromFinished(screen === 'finished');
    setCharPreview(null);
    setShowAnglePopover(false);
    setPhase('waiting_roll');
    setLegalMoves([]);
    setStepCount(null);
    setScreen('lobby');
    sceneRef.current?.setSelectableTokens([]);
    sceneRef.current?.setActiveSeatHighlight(null);
    sceneRef.current?.setLobbyMode(true);
  };

  /** 2-tap character selection: 1st tap enlarges the 3D character + enables renaming + plays voice; 2nd tap confirms! */
  const handleCharacterTap = (seatIndex: number, charId: CharacterId) => {
    const ch = getCharacter(charId);
    if (charPreview && charPreview.seatIndex === seatIndex && charPreview.charId === charId) {
      const nextName = charPreview.draftName.trim() || ch.name;
      updatePlayer(seatIndex, { characterId: charId, name: nextName });
      setCharPreview(null);
      return;
    }
    const currP = playersRef.current.find((pl) => pl.seatIndex === seatIndex);
    const initialDraft = currP && currP.characterId === charId ? currP.name : ch.name;
    setCharPreview({ seatIndex, charId, draftName: initialDraft });
    voiceEngine.playVoice(charId, 'roll');
    setSpeech({
      charId: ch.id,
      emoji: ch.emoji,
      name: initialDraft,
      text: `${ch.lines.roll}（${ch.species}）`,
      accent: getBoardTeamColors(boardTypeRef.current, colorShiftRef.current)[seatIndex].hex,
    });
  };

  const updatePlayer = (seatIndex: number, patch: Partial<PlayerConfig>, silent = false) => {
    const prevPlayer = playersRef.current.find((pl) => pl.seatIndex === seatIndex);
    setPlayers((prev) =>
      prev.map((p) => {
        if (p.seatIndex !== seatIndex) return p;
        const next = { ...p, ...patch };
        if (patch.characterId && patch.name === undefined && p.name === getCharacter(p.characterId).name) {
          next.name = getCharacter(patch.characterId).name;
        }
        return next;
      })
    );
    if (!silent && patch.characterId && prevPlayer?.characterId !== patch.characterId) {
      const ch = getCharacter(patch.characterId);
      voiceEngine.playVoice(patch.characterId, 'roll');
      setSpeech({
        charId: ch.id,
        emoji: ch.emoji,
        name: patch.name?.trim() || ch.name,
        text: `${ch.lines.roll}（${ch.species}）`,
        accent: getBoardTeamColors(boardTypeRef.current, colorShiftRef.current)[seatIndex].hex,
      });
    }
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    voiceEngine.muted = next;
    if (next) {
      voiceEngine.suspendNow();
    } else {
      voiceEngine.unlock();
      voiceEngine.playStepHop(4);
    }
  };

  const updateCameraTilt = (nextDeg: number) => {
    const clamped = Math.max(0, Math.min(55, Math.round(nextDeg)));
    setCameraTiltDeg(clamped);
    const effFacing = currentPlayer
      ? tabletopPreset === 'face_to_face'
        ? getFaceToFaceFacingDeg(currentPlayer.seatIndex, boardRotationDeg)
        : currentPlayer.facingDeg
      : 0;
    const leanDeg: SeatOrientation = followPlayerView && currentPlayer ? effFacing : 0;
    sceneRef.current?.setCameraTilt(clamped, leanDeg);
  };

  const rotateBoard = (deltaDeg: number) => {
    sceneRef.current?.rotateBoardBy(deltaDeg);
    setBoardRotationDeg((prev) => (prev + deltaDeg + 360) % 360);
  };

  const applyTabletopPreset = (preset: 'same' | 'face_to_face') => {
    setTabletopPreset(preset);
    if (preset === 'same') {
      setPlayers((prev) => prev.map((p) => ({ ...p, facingDeg: 0 })));
      setFollowPlayerView(true);
    } else {
      // Dynamic face-to-face mode: whichever seats sit in the TOP half of screen face 180° (upside-down),
      // and whichever seats sit in the BOTTOM half face 0° (right-side-up) — even when the board is rotated!
      setPlayers((prev) =>
        prev.map((p) => ({
          ...p,
          facingDeg: getFaceToFaceFacingDeg(p.seatIndex, boardRotationDeg),
        }))
      );
      setFollowPlayerView(true);
    }
  };

  const resetSeatStars = () => {
    const cleared: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
    setSeatStars(cleared);
    seatStarsRef.current = cleared;
  };

  const cycleSpeed = () => {
    const order: SpeedMode[] = ['normal', 'fast', 'turbo'];
    const next = order[(order.indexOf(speedMode) + 1) % order.length];
    setSpeedMode(next);
  };

  const formatDiceDisplay = (vals: number[]) => {
    if (vals.length === 0) return '';
    if (vals.length === 1) return `${DICE_ICONS[vals[0] - 1]} ${vals[0]}`;
    const sum = vals.reduce((a, b) => a + b, 0);
    return `${vals.map((v) => DICE_ICONS[v - 1]).join('+')} = ${sum}`;
  };

  return (
    <div className="app-viewport power-save-mode">
      {/* Fullscreen 3D Wooden Ludo Canvas (touchAction: none for crisp 1-finger orbit & 2-finger pinch zoom) */}
      <div ref={mountRef} style={{ width: '100%', height: '100%', touchAction: 'none' }} />

      {/* Big Colorful Startup Splash + 4 Random Frolicking Animaludo Characters */}
      {!splashDismissed && (
        <StartupSplash
          loadError={loadError}
          readyToDismiss={assetsLoaded && !loadError}
          fadingOut={splashFading}
          onSkip={handleSkipSplash}
        />
      )}

      {/* ================================================================= */}
      {/* LOBBY / SETTINGS OVERLAY (Supports both Resume & New Game!)       */}
      {/* ================================================================= */}
      {assetsLoaded && splashDismissed && screen === 'lobby' && (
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
                  {(hasActiveGame || pausedFromFinished) && (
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
                      {pausedFromFinished
                        ? `第${currentRound}/${totalRounds}回戦 しゅうりょう（設定変更中）`
                        : `一時停止中 (第${currentRound}/${totalRounds}回戦・T${turnCount})`}
                    </span>
                  )}
                </div>
                {(hasActiveGame || pausedFromFinished) && (
                  <p style={{ margin: '4px 0 0', fontSize: 12, color: '#735840' }}>
                    {pausedFromFinished
                      ? 'キャラやルールを変更して、このまま次の回戦や順位画面へ戻れます！'
                      : 'キャラやルールを変更して、そのまま「つづきから再開」できます！'}
                  </p>
                )}
              </div>

              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <button
                  onClick={() => {
                    voiceEngine.unlock();
                    voiceEngine.playWoodTap(0, 0.45, 1.32);
                    setShowTutorial(true);
                  }}
                  className="wood-btn"
                  style={{ display: 'flex', alignItems: 'center', gap: 5, padding: '7px 12px', borderRadius: 12, fontSize: 12, fontWeight: 900 }}
                  title="デフォルト設定でのルールをアニメーション付きでわかりやすくデモします"
                >
                  <BookOpen size={15} />
                  チュートリアル
                </button>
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

            {/* 1段目: Board Type Selector with Live 3D Spinning Preview for Selected Board! */}
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: 11, fontWeight: 800, color: '#63462C', marginBottom: 6 }}>
                🪵 盤面デザインをえらぶ（選択中の盤面が3Dで回転します）
              </div>
              <div className="board-selector-grid">
                {BOARD_LIST.map((b) => {
                  const selected = boardType === b.id;
                  const bColors = getBoardTeamColors(b.id, colorShift);
                  const thumbUrl = boardThumbnails[b.id];
                  return (
                    <button
                      key={b.id}
                      onClick={() => setBoardType(b.id)}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'stretch',
                        textAlign: 'left',
                        padding: '8px 9px',
                        borderRadius: 14,
                        border: selected ? '2.5px solid #B96114' : '1.5px solid #DFC9A8',
                        background: selected ? '#FFF4DE' : '#FFFDF8',
                        boxShadow: selected ? '0 3px 0 #CE8B3E' : '0 2px 0 #DFC9A8',
                        cursor: 'pointer',
                        transition: 'all 0.12s ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                        <span style={{ fontSize: 11.5, fontWeight: 900, color: '#3E2A1B', lineHeight: 1.2 }}>{b.label}</span>
                        <div style={{ display: 'flex', gap: 2, flexShrink: 0 }}>
                          {bColors.map((tc) => (
                            <span
                              key={tc.id}
                              style={{ width: 7, height: 7, borderRadius: 999, background: tc.hex }}
                            />
                          ))}
                        </div>
                      </div>
                      <div style={{ fontSize: 9.5, fontWeight: 700, color: '#7D6046', marginTop: 2 }}>
                        {b.shortDesc}
                      </div>
                      {(thumbUrl || selected) && (
                        <div
                          style={{
                            marginTop: 6,
                            width: '100%',
                            height: 82,
                            borderRadius: 10,
                            background: selected ? 'rgba(255, 252, 245, 0.92)' : 'rgba(244, 232, 212, 0.55)',
                            border: `1px solid ${selected ? '#E4B368' : '#E8D8BC'}`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            overflow: 'hidden',
                            padding: selected ? 0 : 3,
                          }}
                        >
                          {selected && assetsLoaded ? (
                            <MiniBoardSpin3D
                              sceneRef={sceneRef}
                              boardType={b.id}
                              colorShift={colorShift}
                            />
                          ) : thumbUrl ? (
                            <img
                              src={thumbUrl}
                              alt={b.label}
                              style={{
                                width: '100%',
                                height: '100%',
                                objectFit: 'contain',
                                filter: 'drop-shadow(0 3px 5px rgba(70, 42, 16, 0.22))',
                              }}
                            />
                          ) : null}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2段目: Character & Player Selection + 4-Color Loop Button! */}
            <div style={{ marginBottom: 14 }}>
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  marginBottom: 8,
                }}
              >
                <div style={{ fontSize: 11.5, fontWeight: 900, color: '#63462C' }}>
                  🐾 キャラ＆プレイヤー設定（1タップで拡大・2タップで決定）
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setColorShift((c) => (c + 1) % 4);
                    voiceEngine.playStepHop(3);
                  }}
                  className="pill-btn"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '5px 11px',
                    borderRadius: 10,
                    fontSize: 11.5,
                    fontWeight: 900,
                    background: '#FFF7E4',
                    border: '1.5px solid #D9A45B',
                    color: '#5A3818',
                  }}
                  title="押すたびに4人のキャラに割り当てたチームカラーがループします"
                >
                  <span>🎨 色チェンジ</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                    {teamColors.map((tc) => (
                      <span
                        key={tc.id}
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 999,
                          background: tc.hex,
                          border: '1px solid rgba(60, 35, 10, 0.25)',
                        }}
                      />
                    ))}
                  </span>
                </button>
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
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
                        <div
                          onClick={() => !disabled && handleCharacterTap(p.seatIndex, p.characterId)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 7,
                            minWidth: 0,
                            flex: 1,
                            cursor: disabled ? 'default' : 'pointer',
                          }}
                          title={disabled ? undefined : 'タップしてキャラ拡大＆名前変更'}
                        >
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
                          <span
                            style={{
                              fontSize: 13.5,
                              fontWeight: 900,
                              color: '#3E2A1B',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {p.name}
                          </span>
                          <span style={{ fontSize: 10, color: '#7D6046', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {ch.species}
                          </span>
                        </div>

                        <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                          {(['human', 'cpu', 'smart_cpu', 'none'] as PlayerType[]).map((t) => {
                            const on = p.type === t;
                            const lbl =
                              t === 'human'
                                ? '人間'
                                : t === 'cpu'
                                ? 'CPU'
                                : t === 'smart_cpu'
                                ? 'かしこいCPU'
                                : 'なし';
                            return (
                              <button
                                key={t}
                                onClick={() => updatePlayer(p.seatIndex, { type: t })}
                                className={`pill-btn ${on ? 'active' : ''}`}
                                style={{ padding: '4px 6.5px', borderRadius: 8, fontSize: 10.5, fontWeight: 800, whiteSpace: 'nowrap' }}
                                title={
                                  t === 'smart_cpu'
                                    ? '盤面のコマ配置・危険確率・グループ戦術を分析して最短ゴールを狙う頭脳派CPU'
                                    : undefined
                                }
                              >
                                {lbl}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {!disabled && (
                        <>
                          {/* 1st-Tap Enlarged 3D Character Preview Card (includes name editor! 2nd tap confirms selection!) */}
                          {charPreview && charPreview.seatIndex === p.seatIndex && (() => {
                            const prevCh = getCharacter(charPreview.charId);
                            const prevImg = portraits.right[charPreview.charId];
                            const isAlreadyCurrent = p.characterId === charPreview.charId;
                            return (
                              <div
                                onClick={() => handleCharacterTap(p.seatIndex, charPreview.charId)}
                                className="animate-pop-in"
                                style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: 12,
                                  padding: '10px 12px',
                                  marginBottom: 8,
                                  borderRadius: 16,
                                  background: `linear-gradient(135deg, #FFFDF8 0%, ${tc.softHex} 100%)`,
                                  border: `2.5px solid ${tc.hex}`,
                                  boxShadow: '0 6px 16px rgba(90, 55, 20, 0.14)',
                                  cursor: 'pointer',
                                  position: 'relative',
                                }}
                                title="もう1回タップしてこのキャラに決定！"
                              >
                                <div
                                  style={{
                                    width: 112,
                                    height: 112,
                                    borderRadius: 18,
                                    background: 'radial-gradient(circle at 50% 42%, #FFFFFF 0%, rgba(255, 248, 232, 0.72) 100%)',
                                    border: `2px solid ${tc.hex}88`,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    flexShrink: 0,
                                    overflow: 'hidden',
                                  }}
                                >
                                  {assetsLoaded ? (
                                    <MiniCharSpin3D
                                      sceneRef={sceneRef}
                                      charId={charPreview.charId}
                                      teamHex={tc.hex}
                                    />
                                  ) : prevImg ? (
                                    <img
                                      src={prevImg}
                                      alt={prevCh.name}
                                      style={{
                                        width: '108%',
                                        height: '108%',
                                        objectFit: 'contain',
                                        filter: 'drop-shadow(0 5px 8px rgba(60, 35, 10, 0.22))',
                                      }}
                                    />
                                  ) : (
                                    <span style={{ fontSize: 54 }}>{prevCh.emoji}</span>
                                  )}
                                </div>
                                <div style={{ flex: 1, minWidth: 0, textAlign: 'left' }}>
                                  <div
                                    style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <input
                                      value={charPreview.draftName}
                                      maxLength={10}
                                      placeholder={prevCh.name}
                                      aria-label="キャラ名を変更"
                                      onChange={(e) => {
                                        const val = e.target.value;
                                        setCharPreview((curr) => (curr ? { ...curr, draftName: val } : null));
                                        // Live-sync the player's top-card name right away as the user types!
                                        updatePlayer(
                                          p.seatIndex,
                                          isAlreadyCurrent
                                            ? { name: val }
                                            : { characterId: charPreview.charId, name: val },
                                          true
                                        );
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          handleCharacterTap(p.seatIndex, charPreview.charId);
                                        }
                                      }}
                                      style={{
                                        width: '100%',
                                        maxWidth: 122,
                                        border: `1.5px solid ${tc.hex}88`,
                                        borderRadius: 9,
                                        padding: '4px 8px',
                                        fontSize: 14,
                                        fontWeight: 900,
                                        background: '#FFFFFF',
                                        color: '#3E2A1B',
                                      }}
                                    />
                                    <span
                                      style={{
                                        fontSize: 10.5,
                                        fontWeight: 800,
                                        padding: '2px 7px',
                                        borderRadius: 999,
                                        background: '#FFFDF8',
                                        border: '1px solid #E2CCA8',
                                        color: '#7A5634',
                                      }}
                                    >
                                      {prevCh.species}
                                    </span>
                                  </div>
                                  <div
                                    style={{
                                      fontSize: 11.5,
                                      fontWeight: 700,
                                      color: '#63462C',
                                      marginTop: 4,
                                      lineHeight: 1.35,
                                    }}
                                  >
                                    「{prevCh.lines.roll}」
                                  </div>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 7 }}>
                                    <span
                                      className="wood-btn"
                                      style={{
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        padding: '5px 11px',
                                        borderRadius: 10,
                                        fontSize: 11.5,
                                        fontWeight: 900,
                                      }}
                                    >
                                      {isAlreadyCurrent ? '✨ もう1回タップで決定！' : '👆 もう1回タップで選択！'}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        if (isAlreadyCurrent && !charPreview.draftName.trim()) {
                                          updatePlayer(p.seatIndex, { name: prevCh.name });
                                        }
                                        setCharPreview(null);
                                      }}
                                      className="pill-btn"
                                      style={{ padding: '4px 8px', borderRadius: 8, fontSize: 10.5, fontWeight: 800 }}
                                    >
                                      とじる
                                    </button>
                                  </div>
                                </div>
                              </div>
                            );
                          })()}

                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 5 }}>
                            {CHARACTERS.map((cand) => {
                              const selected = p.characterId === cand.id;
                              const isPreviewing =
                                charPreview?.seatIndex === p.seatIndex && charPreview?.charId === cand.id;
                              const thumb = portraits.right[cand.id];
                              return (
                                <button
                                  key={cand.id}
                                  onClick={() => handleCharacterTap(p.seatIndex, cand.id as CharacterId)}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'flex-start',
                                    gap: 4,
                                    padding: '4px 5px',
                                    borderRadius: 10,
                                    border: isPreviewing
                                      ? '2.5px solid #DF7E22'
                                      : selected
                                      ? `2px solid ${tc.hex}`
                                      : '1.5px solid #E7D9C4',
                                    background: isPreviewing
                                      ? '#FFF3D1'
                                      : selected
                                      ? tc.softHex
                                      : '#FFF',
                                    boxShadow: isPreviewing ? '0 0 0 2px rgba(223, 126, 34, 0.28)' : 'none',
                                    fontSize: 10.5,
                                    fontWeight: selected || isPreviewing ? 800 : 600,
                                    color: '#3E2A1B',
                                    cursor: 'pointer',
                                    minWidth: 0,
                                  }}
                                  title={isPreviewing ? 'もう1回タップで決定！' : '1タップで拡大・2タップ目で選択'}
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
                                const effFacing =
                                  tabletopPreset === 'face_to_face'
                                    ? getFaceToFaceFacingDeg(p.seatIndex, boardRotationDeg)
                                    : p.facingDeg;
                                const on = effFacing === opt.deg;
                                return (
                                  <button
                                    key={opt.deg}
                                    onClick={() => {
                                      setTabletopPreset('custom');
                                      updatePlayer(p.seatIndex, { facingDeg: opt.deg });
                                    }}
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

            {/* 3段目以降: Tabletop / Smartphone Seating Presets & Customizable Overhead Tilt Angle */}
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
                    className={`pill-btn ${tabletopPreset === 'same' ? 'active' : ''}`}
                    style={{ padding: '4px 9px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                  >
                    📱 みんな同じ向き
                  </button>
                  <button
                    onClick={() => applyTabletopPreset('face_to_face')}
                    className={`pill-btn ${tabletopPreset === 'face_to_face' ? 'active' : ''}`}
                    style={{ padding: '4px 9px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                  >
                    👥 対面 (上下)
                  </button>
                  {Object.values(seatStars).some((w) => w > 0) && (
                    <button
                      onClick={resetSeatStars}
                      className="pill-btn"
                      style={{ padding: '4px 9px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                      title="獲得した★をリセット"
                    >
                      ★リセット
                    </button>
                  )}
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 800, color: '#5A3E24' }}>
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
                    title="動かせるコマが1つだけのときに自動で移動します"
                  >
                    1択自動: {autoMoveSingle ? 'ON' : 'OFF'}
                  </button>
                  <button
                    onClick={() => setLiteMode((v) => !v)}
                    className={`pill-btn ${liteMode ? 'active' : ''}`}
                    style={{ padding: '4px 9px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                    title="低スペック機向けに描画解像度・シェーダ・演出を軽くして滑らかに動かします"
                  >
                    🪶 軽量モード: {liteMode ? 'ON' : 'OFF'}
                  </button>
                  {fullscreenSupported && (
                    <button
                      onClick={toggleFullscreen}
                      className={`pill-btn ${isFullscreen ? 'active' : ''}`}
                      style={{ padding: '4px 9px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                      title="OSのナビゲーションバーやアドレスバーを隠して全画面表示にします（下からスワイプで一時表示）"
                    >
                      {isFullscreen ? '✕ 全画面解除' : '⛶ 全画面'}
                    </button>
                  )}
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
                    ※プレイ中は盤面の外側タップでメニュー表示切替
                  </span>
                </div>
              </div>
            </div>

            {/* Rules + Rounds + Dice Count (1..4) + Turn Acceleration + Optional Rules Strip */}
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                marginBottom: 4,
              }}
            >
              {/* Match Rounds (Default 5) & Base Dice Count (1..4) */}
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: '8px 11px',
                  borderRadius: 12,
                  background: '#FAF1E2',
                  border: '1.5px solid #E3CDA9',
                  fontSize: 11,
                  fontWeight: 800,
                  color: '#5C3F24',
                }}
              >
                {/* Number of Rounds Selector (default 5) */}
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
                  <span>🏆 対戦回数:</span>
                  {ROUND_PRESETS.map((r) => (
                    <button
                      key={r}
                      onClick={() => setTotalRounds(r)}
                      className={`pill-btn ${totalRounds === r ? 'active' : ''}`}
                      style={{ padding: '3px 8px', borderRadius: 8, fontSize: 11, fontWeight: 800 }}
                    >
                      {r}回戦
                    </button>
                  ))}
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 2 }}>
                    <button
                      onClick={() => setTotalRounds((v) => Math.max(1, v - 1))}
                      className="pill-btn"
                      style={{ padding: '2px 7px', borderRadius: 7, fontSize: 12, fontWeight: 900 }}
                      aria-label="対戦回数を減らす"
                    >
                      −
                    </button>
                    <span style={{ minWidth: 36, textAlign: 'center', color: '#B96114', fontWeight: 900 }}>
                      {totalRounds}回
                    </span>
                    <button
                      onClick={() => setTotalRounds((v) => Math.min(20, v + 1))}
                      className="pill-btn"
                      style={{ padding: '2px 7px', borderRadius: 7, fontSize: 12, fontWeight: 900 }}
                      aria-label="対戦回数を増やす"
                    >
                      ＋
                    </button>
                  </div>
                </div>

                {/* Tokens Per Player Selector (1..4, default 4!) */}
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
                  <span>🐾 コマ数:</span>
                  {TOKEN_COUNT_OPTIONS.map((cnt) => (
                    <button
                      key={cnt}
                      onClick={() => setTokensPerPlayer(cnt)}
                      className={`pill-btn ${tokensPerPlayer === cnt ? 'active' : ''}`}
                      style={{ padding: '3px 9px', borderRadius: 8, fontSize: 11, fontWeight: 800 }}
                    >
                      {cnt}個
                    </button>
                  ))}
                </div>

                {/* Base Dice Count Selector (1..4 max!) */}
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
                  <Dices size={14} color="#B96114" />
                  <span>サイコロ数:</span>
                  {DICE_COUNT_OPTIONS.map((cnt) => (
                    <button
                      key={cnt}
                      onClick={() => setBaseDiceCount(cnt)}
                      className={`pill-btn ${baseDiceCount === cnt ? 'active' : ''}`}
                      style={{ padding: '3px 9px', borderRadius: 8, fontSize: 11, fontWeight: 800 }}
                    >
                      {cnt}個
                    </button>
                  ))}
                </div>
              </div>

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
                    '★ 1位+3 / 2位+2 / 3位+1',
                    optionalRules.deployOnSixOnly
                      ? '🚀 6のみで出撃（複数時は1個でもOK）'
                      : '🚀 5か6で出撃（複数時は1個でもOK）',
                    '🔥 6でおかわり（複数時は全部同じ数字）',
                    optionalRules.instantGoalOnEntry
                      ? '⚡ ゴールゾーン進入で即ゴール'
                      : '👑 ゴール奥から詰め（未ゴール追越不可）',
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

                {/* Turn acceleration selector (10-turn arbitrary increments, +1 die on 1..4 dice!) */}
                <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 5, fontSize: 11, fontWeight: 800, color: '#63462C' }}>
                  <Flame size={14} color="#D96B16" />
                  <span>サイコロ加速(+1個):</span>
                  {ACCEL_TURN_PRESETS.map((th) => (
                    <button
                      key={th}
                      onClick={() => setAccelTurnThreshold(th)}
                      className={`pill-btn ${accelTurnThreshold === th ? 'active' : ''}`}
                      style={{ padding: '3px 8px', borderRadius: 8, fontSize: 11, fontWeight: 800 }}
                    >
                      {th === 0 ? 'なし' : `${th}T〜`}
                    </button>
                  ))}
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 2 }}>
                    <button
                      onClick={() => setAccelTurnThreshold((v) => Math.max(0, Math.floor((v - 10) / 10) * 10))}
                      className="pill-btn"
                      style={{ padding: '2px 7px', borderRadius: 7, fontSize: 11, fontWeight: 900 }}
                      aria-label="加速ターンを10減らす"
                    >
                      −10
                    </button>
                    <span style={{ minWidth: 44, textAlign: 'center', color: '#B96114', fontWeight: 900 }}>
                      {accelTurnThreshold === 0 ? 'なし' : `${accelTurnThreshold}T〜`}
                    </span>
                    <button
                      onClick={() => setAccelTurnThreshold((v) => Math.min(200, Math.floor(v / 10) * 10 + 10))}
                      className="pill-btn"
                      style={{ padding: '2px 7px', borderRadius: 7, fontSize: 11, fontWeight: 900 }}
                      aria-label="加速ターンを10増やす"
                    >
                      ＋10
                    </button>
                  </div>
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
                    setOptionalRules((prev) => ({
                      ...prev,
                      deployOnSixOnly: !prev.deployOnSixOnly,
                    }))
                  }
                  className={`pill-btn ${optionalRules.deployOnSixOnly ? 'active' : ''}`}
                  style={{ padding: '4px 10px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                  title="ONにすると6が出たときのみ待機エリアから出撃できます（OFFは5か6）"
                >
                  🎯 出撃は6のみ: {optionalRules.deployOnSixOnly ? 'ON' : 'OFF'}
                </button>
                <button
                  onClick={() =>
                    setOptionalRules((prev) => ({
                      ...prev,
                      noStackOwnPins: !prev.noStackOwnPins,
                      stackCountDice: !prev.noStackOwnPins ? false : prev.stackCountDice,
                      groupMoveMode: !prev.noStackOwnPins ? false : prev.groupMoveMode,
                    }))
                  }
                  className={`pill-btn ${optionalRules.noStackOwnPins ? 'active' : ''}`}
                  style={{ padding: '4px 10px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                  title="自分のコマ同士が同じマスに重なる移動・出撃を禁止します"
                >
                  🚫 1マスに複数コマ不可: {optionalRules.noStackOwnPins ? 'ON' : 'OFF'}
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
                <button
                  onClick={() =>
                    setOptionalRules((prev) => ({
                      ...prev,
                      stackCountDice: !prev.stackCountDice,
                      noStackOwnPins: !prev.stackCountDice ? false : prev.noStackOwnPins,
                    }))
                  }
                  className={`pill-btn ${optionalRules.stackCountDice ? 'active' : ''}`}
                  style={{ padding: '4px 10px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                  title="同じマスに重なっている自分のコマの数（最大4個）だけサイコロを同時に振れます"
                >
                  🎲 1マスのコマ数だけサイコロ同時振り: {optionalRules.stackCountDice ? 'ON' : 'OFF'}
                </button>
                <button
                  onClick={() =>
                    setOptionalRules((prev) => ({
                      ...prev,
                      groupMoveMode: !prev.groupMoveMode,
                      noStackOwnPins: !prev.groupMoveMode ? false : prev.noStackOwnPins,
                    }))
                  }
                  className={`pill-btn ${optionalRules.groupMoveMode ? 'active' : ''}`}
                  style={{ padding: '4px 10px', borderRadius: 9, fontSize: 11, fontWeight: 800 }}
                  title="同じマスの複数コマが先頭に続いて一列移動！グループのコマ数分サイコロ同時振り＆敵に当たると全員待機へ！"
                >
                  🚃 グループ移動モード: {optionalRules.groupMoveMode ? 'ON' : 'OFF'}
                </button>
              </div>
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
                {pausedFromFinished ? (
                  <>
                    {currentRound < totalRounds && (
                      <button
                        onClick={startNextRound}
                        disabled={activePlayers.length < 2}
                        className="wood-btn"
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 7,
                          padding: '12px 20px',
                          borderRadius: 16,
                          fontSize: 14.5,
                          fontWeight: 900,
                        }}
                      >
                        <Play size={17} />
                        第{currentRound + 1}回戦へすすむ
                      </button>
                    )}
                    <button
                      onClick={resumeToFinished}
                      className={currentRound >= totalRounds ? 'wood-btn' : 'pill-btn'}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '12px 16px',
                        borderRadius: 16,
                        fontSize: 13.5,
                        fontWeight: 900,
                      }}
                    >
                      <Crown size={15} />
                      順位画面へもどる
                    </button>
                    <button
                      onClick={startNewGame}
                      disabled={activePlayers.length < 2}
                      className="pill-btn"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                        padding: '12px 14px',
                        borderRadius: 16,
                        fontSize: 12.5,
                        fontWeight: 800,
                      }}
                    >
                      <RotateCcw size={14} />
                      はじめから
                    </button>
                  </>
                ) : canResume ? (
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
          {/* Top-Left: Compact Player Status Strip (flips upside-down per player's facing + displays earned ★ stars!) */}
          <div className="top-player-strip">
            {activePlayers.map((p) => {
              const tc = teamColors[p.seatIndex];
              const ch = getCharacter(p.characterId);
              const isTurn = screen === 'playing' && currentSeat === p.seatIndex;
              const stars = seatStars[p.seatIndex] ?? 0;
              const bigStars = Math.floor(stars / 5);
              const smallStars = stars % 5;
              const effFacing =
                tabletopPreset === 'face_to_face'
                  ? getFaceToFaceFacingDeg(p.seatIndex, boardRotationDeg)
                  : p.facingDeg;
              const isFlipped = effFacing === 180;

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
                  <div
                    className="wood-panel player-hud-card"
                    style={{
                      borderColor: isTurn ? tc.hex : '#DEC8A6',
                      borderWidth: isTurn ? 3 : 2,
                      background: isTurn ? '#FFFDF8' : 'rgba(255, 250, 240, 0.86)',
                    }}
                  >
                    <div
                      className="player-hud-avatar"
                      style={{
                        background: tc.softHex,
                        border: `2px solid ${tc.hex}`,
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
                    <div style={{ minWidth: 0 }}>
                      <div className="player-hud-name-row">
                        <span className="player-hud-name-text">{p.name}</span>
                        <span style={{ color: '#8A6F56', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }}>
                          {p.type === 'human' ? (
                            <User size={11} />
                          ) : p.type === 'smart_cpu' ? (
                            <Brain size={11} />
                          ) : (
                            <Bot size={11} />
                          )}
                        </span>
                      </div>
                      {/* Earned ★ Stars (replaces goal-pin count! 5★ = 1 big gleaming ★) */}
                      <div
                        className="player-stars-row"
                        aria-label={`${p.name} ★${stars}`}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 1.5,
                          marginTop: 2,
                          minHeight: 16,
                          lineHeight: 1,
                        }}
                      >
                        {stars === 0 ? (
                          <span style={{ fontSize: 11, color: '#B49B7A', fontWeight: 800 }}>☆ 0</span>
                        ) : (
                          <>
                            {Array.from({ length: bigStars }, (_, bi) => (
                              <span key={`b-${bi}`} className="win-star-big" title="★5個分">
                                ★
                              </span>
                            ))}
                            {Array.from({ length: smallStars }, (_, si) => (
                              <span key={`s-${si}`} className="win-star-small" title="★1個">
                                ★
                              </span>
                            ))}
                            <span style={{ fontSize: 10, color: '#9C6300', fontWeight: 900, marginLeft: 3 }}>
                              {stars}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            {/* Compact Series Round & Turn Pill (with Acceleration icon when active!) */}
            <div
              className="wood-panel round-badge-pill"
              style={{
                pointerEvents: 'none',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 2,
                padding: '5px 10px',
                borderRadius: 16,
                fontSize: 11,
                fontWeight: 900,
                color: '#6B421B',
                background: isAccelDiceActive
                  ? 'linear-gradient(180deg, rgba(255, 246, 224, 0.96) 0%, rgba(255, 232, 198, 0.96) 100%)'
                  : 'rgba(255, 250, 238, 0.90)',
                borderColor: isAccelDiceActive ? '#E87A1E' : undefined,
                whiteSpace: 'nowrap',
                lineHeight: 1.15,
              }}
            >
              <div>🏆 {currentRound}/{totalRounds}回戦</div>
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 3,
                  fontSize: 10.5,
                  fontWeight: 900,
                  color: isAccelDiceActive ? '#FFFDF8' : '#855A30',
                  background: isAccelDiceActive
                    ? 'linear-gradient(180deg, #FF922B 0%, #E8590C 100%)'
                    : 'transparent',
                  borderRadius: 999,
                  padding: isAccelDiceActive ? '1px 6px' : '0',
                  lineHeight: 1.25,
                }}
              >
                <span>{turnCount}ターン</span>
                {isAccelDiceActive && <Flame size={11} color="#FFF4B8" fill="#FFE066" aria-label="サイコロ加速中" />}
              </div>
            </div>
          </div>

          {/* Top-Right (Desktop) / Minimal 3-Button Bottom Dock on Mobile & Tablet (toggled by tapping rim or outside board!) */}
          <div className={`top-toolbar ${showHudMenu ? '' : 'hud-menu-hidden'}`}>
            {/* Turn & Dice Count / Acceleration Indicator (Desktop only) */}
            <div
              className="touch-pill desktop-only-tool"
              style={{
                background: isAccelDiceActive ? 'linear-gradient(180deg, #FF922B, #E8590C)' : 'rgba(255, 250, 240, 0.92)',
                color: isAccelDiceActive ? '#FFFDF8' : '#63462C',
                border: `1.5px solid ${isAccelDiceActive ? '#C2410C' : '#D9C3A2'}`,
                boxShadow: '0 2px 0 rgba(80, 45, 10, 0.16)',
              }}
            >
              <Flame size={13} />
              {isAccelDiceActive
                ? `🎲×${turnDiceInfo.count}加速! T${turnCount}`
                : accelTurnThreshold > 0
                ? `🎲×${turnDiceInfo.count} T${turnCount}/${accelTurnThreshold}`
                : `🎲×${turnDiceInfo.count} T${turnCount}`}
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
            {fullscreenSupported && (
              <button
                onClick={toggleFullscreen}
                className={`pill-btn touch-pill ${isFullscreen ? 'active' : ''}`}
                title="OSのナビゲーションバーを隠して全画面表示（下からスワイプで一時表示）"
                aria-label="全画面切替"
              >
                {isFullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
                <span>{isFullscreen ? '解除' : '全画面'}</span>
              </button>
            )}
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
                💡 盤面の上端・下端を長押しスワイプで移動 / 左右辺スワイプで角度調整 / 2本指で回転＆ズーム
              </div>
            </div>
          )}

          {/* Live Floating Feedback Pill when Top/Bottom Edge Long-Press Unlocks Board Panning */}
          {boardPanHud && (
            <div
              style={{
                position: 'absolute',
                left: '50%',
                ...(boardPanHud === 'top' ? { top: 76 } : { bottom: 26 }),
                transform: 'translateX(-50%)',
                zIndex: 28,
                pointerEvents: 'none',
              }}
            >
              <div
                className="wood-panel animate-pop-in"
                style={{
                  padding: '7px 16px',
                  borderRadius: 999,
                  fontSize: 12.5,
                  fontWeight: 900,
                  color: '#7A4310',
                  background: 'rgba(255, 248, 232, 0.96)',
                  border: '2px solid #DF7E22',
                  boxShadow: '0 8px 20px rgba(72, 42, 12, 0.24)',
                  whiteSpace: 'nowrap',
                }}
              >
                ✋ 盤面移動モード（そのままスワイプ）
              </div>
            </div>
          )}

          {/* Live Floating Overhead-Tilt Feedback Pill while Swiping Left/Right Board Edge */}
          {edgeTiltHud && (
            <div
              style={{
                position: 'absolute',
                top: '50%',
                ...(edgeTiltHud.side === 'left' ? { left: 14 } : { right: 14 }),
                transform: 'translateY(-50%)',
                zIndex: 28,
                pointerEvents: 'none',
                opacity: edgeTiltHud.active ? 1 : 0.72,
                transition: 'opacity 220ms ease-out',
              }}
            >
              <div
                className="wood-panel"
                style={{
                  padding: '10px 9px',
                  borderRadius: 18,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 5,
                  minWidth: 52,
                  boxShadow: '0 8px 22px rgba(72, 42, 12, 0.24)',
                }}
              >
                <span style={{ fontSize: 9.5, fontWeight: 900, color: '#8A5A2B' }}>ななめ</span>
                <div
                  style={{
                    position: 'relative',
                    width: 8,
                    height: 86,
                    borderRadius: 999,
                    background: '#E8D8BE',
                    overflow: 'hidden',
                    border: '1px solid #CFAF82',
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: 0,
                      height: `${Math.round((edgeTiltHud.deg / 55) * 100)}%`,
                      background: 'linear-gradient(180deg, #F08A24 0%, #D96B14 100%)',
                      borderRadius: 999,
                    }}
                  />
                </div>
                <span style={{ fontSize: 9.5, fontWeight: 900, color: '#8A5A2B' }}>真上</span>
                <div
                  style={{
                    fontSize: 12.5,
                    fontWeight: 900,
                    color: '#B96114',
                    background: '#FFF4DC',
                    border: '1.5px solid #E3BA78',
                    borderRadius: 999,
                    padding: '2px 7px',
                    lineHeight: 1.2,
                  }}
                >
                  {edgeTiltHud.deg}°
                </div>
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
                🔥 {accelTurnThreshold}ターン到達！サイコロ＋1個に加速！！{'🎲'.repeat(Math.min(6, baseDiceCount + 1))}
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
            // In face-to-face mode (対面上下), upper-half players always face 180° (upside-down) & lower-half players always face 0°!
            const cardRotateDeg =
              tabletopPreset === 'face_to_face'
                ? getFaceToFaceFacingDeg(currentPlayer.seatIndex, boardRotationDeg)
                : currentPlayer.facingDeg;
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
                        P{currentSeat + 1}・
                        {isHumanTurn ? '人間' : currentPlayer.type === 'smart_cpu' ? '🧠かしこいCPU' : 'CPU'}
                      </span>
                      {optionalRules.groupMoveMode && turnDiceInfo.aliveGroupSize >= 2 ? (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 900,
                            padding: '2px 6px',
                            borderRadius: 999,
                            background: '#D3F9D8',
                            color: '#1B6B2E',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          🚃 {turnDiceInfo.aliveGroupSize}人グループ! 🎲×{turnDiceInfo.count}
                        </span>
                      ) : turnDiceInfo.stackBonusActive ? (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 900,
                            padding: '2px 6px',
                            borderRadius: 999,
                            background: '#FFF3BF',
                            color: '#9C6300',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          🎲×{turnDiceInfo.count} 重なり!
                        </span>
                      ) : null}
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
                          ) : isRolling && diceValues.length === 0 ? (
                            `${'🎲'.repeat(turnDiceInfo.count)} えいっ！！`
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
              <div className="kusudama-banner-top">🎊 祝・全コマゴール！ 🎊</div>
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
                  {kusudamaEvent.earnedStars > 0 ? ` ★+${kusudamaEvent.earnedStars}` : ''}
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
      {/* RESULTS / PODIUM MODAL (Per-Round & Final Multi-Round Series!)    */}
      {/* ================================================================= */}
      {screen === 'finished' && (() => {
        const isSeriesOver = currentRound >= totalRounds;
        const seriesSorted = [...activePlayers].sort((a, b) => {
          const diff = (seatStars[b.seatIndex] ?? 0) - (seatStars[a.seatIndex] ?? 0);
          if (diff !== 0) return diff;
          return rankings.indexOf(a.seatIndex) - rankings.indexOf(b.seatIndex);
        });
        // Competition ranking (同率順位): tied star totals share the exact same rank (e.g. 1,1,3,4 / 1,2,2,4 / 1,2,3,3)
        const seriesRanks: number[] = [];
        seriesSorted.forEach((p, idx) => {
          if (idx === 0) {
            seriesRanks.push(1);
          } else {
            const s = seatStars[p.seatIndex] ?? 0;
            const prevS = seatStars[seriesSorted[idx - 1].seatIndex] ?? 0;
            seriesRanks.push(s === prevS ? seriesRanks[idx - 1] : idx + 1);
          }
        });

        return (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(46, 30, 16, 0.44)',
              padding: 16,
              zIndex: 30,
              overflowY: 'auto',
            }}
          >
            <div
              className="wood-panel animate-pop-in"
              style={{ width: '100%', maxWidth: 460, borderRadius: 28, padding: 24, textAlign: 'center', maxHeight: '92dvh', overflowY: 'auto' }}
            >
              <div style={{ display: 'inline-flex', padding: 11, borderRadius: 999, background: '#FFF2B8', marginBottom: 6 }}>
                <Crown size={32} color="#D48806" />
              </div>
              <div style={{ fontSize: 12, fontWeight: 900, color: '#B96114', marginBottom: 2 }}>
                🏆 {isSeriesOver ? `全${totalRounds}回戦 かんりょう！` : `第 ${currentRound} / ${totalRounds} 回戦`}
              </div>
              <h2 style={{ margin: '0 0 4px', fontSize: 22, fontWeight: 900 }}>
                {isSeriesOver ? '総合結果発表！！' : `第${currentRound}回戦 しゅうりょう！`}
              </h2>
              <p style={{ margin: '0 0 14px', fontSize: 12, color: '#735840' }}>
                {isSeriesOver
                  ? 'いちばん多く★を集めたチャンピオンの誕生だよ♪'
                  : '1位 ★+3・2位 ★+2・3位 ★+1 ゲット！'}
              </p>

              {/* Grand Series Finale 3D Award Ceremony Podium (1st-3rd on podium + 4th crying!) */}
              {isSeriesOver && assetsLoaded && (() => {
                const podiumSource =
                  totalRounds > 1
                    ? seriesSorted
                    : rankings
                        .map((sIdx) => players.find((pl) => pl.seatIndex === sIdx))
                        .filter((p): p is PlayerConfig => Boolean(p));
                const podiumEntries: PodiumEntry[] = podiumSource.map((p, idx) => ({
                  seatIndex: p.seatIndex,
                  characterId: p.characterId,
                  name: p.name,
                  teamHex: teamColors[p.seatIndex]?.hex ?? '#D62828',
                  rank: totalRounds > 1 ? (seriesRanks[idx] ?? idx + 1) : idx + 1,
                }));
                return <VictoryPodium3D sceneRef={sceneRef} entries={podiumEntries} />;
              })()}

              {/* When the final specified round finishes: show GRAND OVERALL STANDINGS BIG & ON TOP, with final round below! */}
              {isSeriesOver && totalRounds > 1 ? (
                <>
                  <div style={{ textAlign: 'left', fontSize: 12.5, fontWeight: 900, color: '#9C5A0B', marginBottom: 7 }}>
                    👑 総合順位（全{totalRounds}回戦 最終★ランキング）
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
                    {seriesSorted.map((p, idx) => {
                      const s = seatStars[p.seatIndex] ?? 0;
                      const rank = seriesRanks[idx] ?? idx + 1;
                      const bigS = Math.floor(s / 5);
                      const smallS = s % 5;
                      const isChamp = rank === 1;
                      const stc = teamColors[p.seatIndex];
                      const sch = getCharacter(p.characterId);
                      const medal = rank === 1 ? '👑' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : '😢';
                      return (
                        <div
                          key={p.seatIndex}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: isChamp ? '12px 14px' : '10px 13px',
                            borderRadius: 16,
                            background: isChamp
                              ? 'linear-gradient(135deg, #FFF3B0 0%, #FFFCE8 100%)'
                              : rank === 2
                              ? '#FAF7F0'
                              : '#FFFDF8',
                            border: `${isChamp ? 3 : 2}px solid ${isChamp ? '#E6A817' : rank === 2 ? '#C7B89E' : '#E5D6BE'}`,
                            boxShadow: isChamp ? '0 5px 14px rgba(212, 136, 6, 0.24)' : 'none',
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <span style={{ fontSize: isChamp ? 26 : 22, minWidth: 28, textAlign: 'center' }}>
                              {medal}
                            </span>
                            <div
                              style={{
                                width: isChamp ? 52 : 44,
                                height: isChamp ? 52 : 44,
                                borderRadius: 999,
                                background: stc.softHex,
                                border: `${isChamp ? 3 : 2}px solid ${stc.hex}`,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                overflow: 'hidden',
                                flexShrink: 0,
                              }}
                            >
                              {portraits.right[p.characterId] ? (
                                <img
                                  src={portraits.right[p.characterId]}
                                  alt={p.name}
                                  style={{ width: '112%', height: '112%', objectFit: 'contain' }}
                                />
                              ) : (
                                <span style={{ fontSize: 22 }}>{sch.emoji}</span>
                              )}
                            </div>
                            <div style={{ textAlign: 'left' }}>
                              <div style={{ fontWeight: 900, fontSize: isChamp ? 17 : 15, color: '#3E2A1B' }}>
                                {p.name}
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 2, marginTop: 2 }}>
                                {s === 0 ? (
                                  <span style={{ fontSize: 11, color: '#9E8568', fontWeight: 800 }}>☆ 0</span>
                                ) : (
                                  <>
                                    {Array.from({ length: bigS }, (_, bi) => (
                                      <span key={`sb-${bi}`} className="win-star-big">★</span>
                                    ))}
                                    {Array.from({ length: smallS }, (_, si) => (
                                      <span key={`ss-${si}`} className="win-star-small">★</span>
                                    ))}
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <span
                              style={{
                                fontSize: isChamp ? 15 : 13,
                                fontWeight: 900,
                                padding: isChamp ? '4px 11px' : '3px 9px',
                                borderRadius: 999,
                                background: isChamp ? '#FFE680' : '#FFF4CC',
                                color: '#8F5000',
                                border: `1.5px solid ${isChamp ? '#E09F18' : '#E8C563'}`,
                              }}
                            >
                              ★ {s}
                            </span>
                            <span
                              style={{
                                fontSize: 12,
                                fontWeight: 900,
                                padding: '3px 9px',
                                borderRadius: 999,
                                background: stc.softHex,
                                color: stc.deepHex,
                              }}
                            >
                              {rank}位
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Compact Final Round Breakdown below */}
                  <div style={{ textAlign: 'left', fontSize: 10.5, fontWeight: 800, color: '#8A6B4C', marginBottom: 4 }}>
                    第{currentRound}回戦（最終戦）の結果
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginBottom: 16 }}>
                    {rankings.map((seatIdx, i) => {
                      const p = players.find((pl) => pl.seatIndex === seatIdx);
                      if (!p) return null;
                      const ch = getCharacter(p.characterId);
                      const tc = teamColors[seatIdx];
                      const gained = RANK_STAR_REWARDS[i] ?? 0;
                      return (
                        <div
                          key={seatIdx}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '5px 10px',
                            borderRadius: 10,
                            background: '#FAF4EA',
                            border: '1px solid #E5D6BE',
                            fontSize: 12,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 800 }}>
                            <span style={{ minWidth: 26, whiteSpace: 'nowrap', textAlign: 'center', color: '#7A5634' }}>{i + 1}位</span>
                            <div
                              style={{
                                width: 26,
                                height: 26,
                                borderRadius: 999,
                                background: tc.softHex,
                                border: `1.5px solid ${tc.hex}`,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                overflow: 'hidden',
                                flexShrink: 0,
                              }}
                            >
                              {portraits.right[p.characterId] ? (
                                <img
                                  src={portraits.right[p.characterId]}
                                  alt={p.name}
                                  style={{ width: '112%', height: '112%', objectFit: 'contain' }}
                                />
                              ) : (
                                <span style={{ fontSize: 13 }}>{ch.emoji}</span>
                              )}
                            </div>
                            <span>{p.name}</span>
                          </div>
                          {gained > 0 ? (
                            <span style={{ fontSize: 11, fontWeight: 900, color: '#A16207' }}>+{gained}★</span>
                          ) : (
                            <span style={{ fontSize: 10.5, fontWeight: 700, color: '#9E8568' }}>—</span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <>
                  {/* This Round Placement + Earned Stars */}
                  <div style={{ textAlign: 'left', fontSize: 11, fontWeight: 900, color: '#7A5634', marginBottom: 5 }}>
                    今回の順位（獲得★）
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
                    {rankings.map((seatIdx, i) => {
                      const p = players.find((pl) => pl.seatIndex === seatIdx);
                      if (!p) return null;
                      const ch = getCharacter(p.characterId);
                      const tc = teamColors[seatIdx];
                      const medal = i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '😢';
                      const gained = RANK_STAR_REWARDS[i] ?? 0;
                      const totalS = seatStars[seatIdx] ?? 0;
                      return (
                        <div
                          key={seatIdx}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            padding: '8px 12px',
                            borderRadius: 13,
                            background: i === 0 ? '#FFF7D6' : '#FFFDF8',
                            border: `2px solid ${i === 0 ? '#E6AE2E' : '#E5D6BE'}`,
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                            <span style={{ fontSize: 20 }}>{medal}</span>
                            <div
                              style={{
                                width: 40,
                                height: 40,
                                borderRadius: 999,
                                background: tc.softHex,
                                border: `2px solid ${tc.hex}`,
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                overflow: 'hidden',
                                flexShrink: 0,
                              }}
                            >
                              {portraits.right[p.characterId] ? (
                                <img
                                  src={portraits.right[p.characterId]}
                                  alt={p.name}
                                  style={{ width: '112%', height: '112%', objectFit: 'contain' }}
                                />
                              ) : (
                                <span style={{ fontSize: 18 }}>{ch.emoji}</span>
                              )}
                            </div>
                            <div style={{ textAlign: 'left' }}>
                              <div style={{ fontWeight: 900, fontSize: 14 }}>{p.name}</div>
                              <div style={{ fontSize: 10.5, color: '#7A5F47' }}>
                                合計 ★{totalS}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            {gained > 0 && (
                              <span
                                style={{
                                  fontSize: 12,
                                  fontWeight: 900,
                                  padding: '2px 8px',
                                  borderRadius: 999,
                                  background: '#FFF1B8',
                                  color: '#A16207',
                                  border: '1px solid #F0C441',
                                }}
                              >
                                +{gained}★
                              </span>
                            )}
                            <span
                              style={{
                                fontSize: 11.5,
                                fontWeight: 900,
                                padding: '2px 9px',
                                borderRadius: 999,
                                background: tc.softHex,
                                color: tc.deepHex,
                              }}
                            >
                              {i + 1}位
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Overall Series ★ Standings (mid-series summary when totalRounds > 1) */}
                  {totalRounds > 1 && (
                    <>
                      <div style={{ textAlign: 'left', fontSize: 11, fontWeight: 900, color: '#7A5634', marginBottom: 5 }}>
                        ⭐ ここまでの★合計（{currentRound}/{totalRounds}回戦）
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 18 }}>
                        {seriesSorted.map((p, idx) => {
                          const s = seatStars[p.seatIndex] ?? 0;
                          const rank = seriesRanks[idx] ?? idx + 1;
                          const bigS = Math.floor(s / 5);
                          const smallS = s % 5;
                          const stc = teamColors[p.seatIndex];
                          const sch = getCharacter(p.characterId);
                          return (
                            <div
                              key={p.seatIndex}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                padding: '6px 12px',
                                borderRadius: 12,
                                background: '#FAF4EA',
                                border: '1.5px solid #E3D2B8',
                              }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 900 }}>
                                <span style={{ minWidth: 26, textAlign: 'center', color: '#7A5634' }}>{rank}位</span>
                                <div
                                  style={{
                                    width: 32,
                                    height: 32,
                                    borderRadius: 999,
                                    background: stc.softHex,
                                    border: `1.5px solid ${stc.hex}`,
                                    display: 'flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    overflow: 'hidden',
                                    flexShrink: 0,
                                  }}
                                >
                                  {portraits.right[p.characterId] ? (
                                    <img
                                      src={portraits.right[p.characterId]}
                                      alt={p.name}
                                      style={{ width: '112%', height: '112%', objectFit: 'contain' }}
                                    />
                                  ) : (
                                    <span style={{ fontSize: 15 }}>{sch.emoji}</span>
                                  )}
                                </div>
                                <span>{p.name}</span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                                {s === 0 ? (
                                  <span style={{ fontSize: 11, color: '#9E8568', fontWeight: 800 }}>☆ 0</span>
                                ) : (
                                  <>
                                    {Array.from({ length: bigS }, (_, bi) => (
                                      <span key={`sb-${bi}`} className="win-star-big">★</span>
                                    ))}
                                    {Array.from({ length: smallS }, (_, si) => (
                                      <span key={`ss-${si}`} className="win-star-small">★</span>
                                    ))}
                                    <span style={{ fontSize: 12, fontWeight: 900, color: '#9C6300', marginLeft: 4 }}>
                                      ({s}★)
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  )}
                </>
              )}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
                {!isSeriesOver ? (
                  <button
                    onClick={startNextRound}
                    className="wood-btn"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '12px 22px',
                      borderRadius: 14,
                      fontSize: 14.5,
                      fontWeight: 900,
                    }}
                  >
                    <Play size={16} />
                    第{currentRound + 1}回戦へすすむ！
                  </button>
                ) : (
                  <button
                    onClick={startNewGame}
                    className="wood-btn"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '12px 22px',
                      borderRadius: 14,
                      fontSize: 14.5,
                      fontWeight: 900,
                    }}
                  >
                    <RotateCcw size={16} />
                    もういちど{totalRounds}回戦あそぶ
                  </button>
                )}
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
                  設定・キャラ変更
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ================================================================= */}
      {/* INTERACTIVE ANIMATED TUTORIAL DEMO MODAL                          */}
      {/* ================================================================= */}
      {showTutorial && (
        <TutorialModal
          portraits={portraits.right}
          onClose={() => setShowTutorial(false)}
        />
      )}

      {/* ================================================================= */}
      {/* FIRST-PLAYER PICKER & WOODEN ROULETTE MODAL                       */}
      {/* ================================================================= */}
      {starterPicker && (() => {
        const candidates = activePlayers;
        const n = candidates.length;
        const sliceDeg = 360 / Math.max(1, n);
        const cx = 130;
        const cy = 130;
        const wheelR = 110;
        const pointedPlayer = candidates[starterPicker.pointerIdx % Math.max(1, n)] ?? candidates[0];
        const winnerPlayer =
          starterPicker.winnerSeat !== null
            ? candidates.find((p) => p.seatIndex === starterPicker.winnerSeat) ?? pointedPlayer
            : null;
        const seatBadges = ['①', '②', '③', '④'];

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="starter-picker-title"
            onClick={starterPicker.mode === 'choose' ? cancelStarterPicker : undefined}
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(46, 30, 16, 0.56)',
              backdropFilter: 'blur(3px)',
              padding: 14,
              zIndex: 55,
            }}
          >
            <div
              className="wood-panel starter-modal-card animate-pop-in"
              onClick={(e) => e.stopPropagation()}
            >
              {starterPicker.mode === 'choose' ? (
                <>
                  <div
                    id="starter-picker-title"
                    style={{
                      fontSize: 18,
                      fontWeight: 900,
                      color: '#3E2712',
                      marginBottom: 4,
                    }}
                  >
                    {totalRounds > 1
                      ? `🎯 第${starterPicker.roundNum}回戦 いちばんに はじめる プレイヤー`
                      : '🎯 いちばんに はじめる プレイヤー'}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      color: '#7A5B3E',
                    }}
                  >
                    さきにサイコロをふるキャラをえらぶか、「おまかせ」でルーレット！
                  </div>

                  {/* Direct Player Picker Grid */}
                  <div className="starter-player-grid">
                    {candidates.map((p) => {
                      const tc = teamColors[p.seatIndex];
                      const charDef = getCharacter(p.characterId);
                      const imgSrc = portraits.right[p.characterId];
                      const typeLabel =
                        p.type === 'human'
                          ? '人間'
                          : p.type === 'smart_cpu'
                          ? 'かしこいCPU'
                          : 'CPU';
                      return (
                        <button
                          key={p.seatIndex}
                          onClick={() => handleChooseStarterSeat(p.seatIndex)}
                          className="starter-player-btn"
                          style={{ ['--team-color' as string]: tc.hex }}
                        >
                          <div
                            style={{
                              width: 48,
                              height: 48,
                              borderRadius: 13,
                              background: `${tc.hex}18`,
                              border: `2px solid ${tc.hex}66`,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                              overflow: 'hidden',
                            }}
                          >
                            {imgSrc ? (
                              <img
                                src={imgSrc}
                                alt={p.name}
                                style={{ width: '94%', height: '94%', objectFit: 'contain' }}
                              />
                            ) : (
                              <span style={{ fontSize: 24 }}>{charDef.emoji}</span>
                            )}
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 4,
                                marginBottom: 2,
                              }}
                            >
                              <span
                                style={{
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  padding: '1px 6px',
                                  borderRadius: 999,
                                  fontSize: 10,
                                  fontWeight: 900,
                                  color: '#FFF',
                                  background: tc.hex,
                                }}
                              >
                                {seatBadges[p.seatIndex]}
                              </span>
                              <span
                                style={{
                                  fontSize: 10,
                                  fontWeight: 800,
                                  color: '#7E5E40',
                                }}
                              >
                                {typeLabel}
                              </span>
                            </div>
                            <div
                              style={{
                                fontSize: 14,
                                fontWeight: 900,
                                color: '#3E2712',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {p.name}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Primary "おまかせ" Roulette Button + Cancel */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <button
                      onClick={handleStartRoulette}
                      className="wood-btn"
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                        padding: '13px 18px',
                        borderRadius: 16,
                        fontSize: 15.5,
                        fontWeight: 900,
                      }}
                    >
                      <span style={{ fontSize: 18 }}>🎰</span>
                      おまかせ（ルーレットできめる！）
                    </button>
                    <button
                      onClick={cancelStarterPicker}
                      className="pill-btn"
                      style={{
                        alignSelf: 'center',
                        padding: '7px 18px',
                        borderRadius: 12,
                        fontSize: 12,
                        fontWeight: 800,
                      }}
                    >
                      もどる
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <div
                    id="starter-picker-title"
                    style={{
                      fontSize: 18,
                      fontWeight: 900,
                      color: starterPicker.mode === 'decided' ? '#B96114' : '#3E2712',
                      marginBottom: 2,
                    }}
                  >
                    {starterPicker.mode === 'decided'
                      ? '🎉 いちばんの プレイヤー けってい！'
                      : '🎰 おまかせルーレット！'}
                  </div>
                  <div style={{ fontSize: 12, fontWeight: 700, color: '#7A5B3E' }}>
                    {starterPicker.mode === 'decided'
                      ? 'まもなくゲームがはじまるよ♪'
                      : 'だれが いちばんになるかな…？'}
                  </div>

                  {/* Spinning Wooden Roulette Wheel */}
                  <div className="roulette-stage">
                    {/* Top wooden-red pointer arrow that physically kicks on each peg */}
                    <svg
                      width="34"
                      height="38"
                      viewBox="0 0 34 38"
                      className={`roulette-pointer ${
                        starterPicker.tickSeq > 0
                          ? starterPicker.tickSeq % 2 === 0
                            ? 'tick-a'
                            : 'tick-b'
                          : ''
                      }`}
                    >
                      <path
                        d="M17 36 L4 11 C2 6 6 2 11 2 L23 2 C28 2 32 6 30 11 Z"
                        fill="#D93829"
                        stroke="#FFF8EA"
                        strokeWidth="3"
                        strokeLinejoin="round"
                      />
                      <circle cx="17" cy="11" r="4" fill="#FFD966" />
                    </svg>

                    <svg
                      viewBox="0 0 260 260"
                      style={{
                        width: '100%',
                        height: '100%',
                        filter: 'drop-shadow(0 8px 16px rgba(58, 34, 14, 0.28))',
                      }}
                    >
                      <defs>
                        <radialGradient id="rouletteWoodRim" cx="38%" cy="32%" r="72%">
                          <stop offset="0%" stopColor="#D7A76E" />
                          <stop offset="65%" stopColor="#9E6A36" />
                          <stop offset="100%" stopColor="#6D431D" />
                        </radialGradient>
                        {candidates.map((p, idx) => (
                          <clipPath key={`clip-${p.seatIndex}`} id={`roulette-avatar-clip-${idx}`}>
                            <circle cx="0" cy="0" r="23" />
                          </clipPath>
                        ))}
                      </defs>

                      {/* Outer wooden frame */}
                      <circle
                        cx={cx}
                        cy={cy}
                        r={124}
                        fill="url(#rouletteWoodRim)"
                        stroke="#573415"
                        strokeWidth="3"
                      />
                      <circle
                        cx={cx}
                        cy={cy}
                        r={113}
                        fill="#FFF8EC"
                        stroke="#F4D7A6"
                        strokeWidth="2"
                      />

                      {/* Rotating Wheel Disc */}
                      <g transform={`rotate(${starterPicker.wheelDeg} ${cx} ${cy})`}>
                        {candidates.map((p, idx) => {
                          const tc = teamColors[p.seatIndex];
                          const startDeg = -90 + idx * sliceDeg;
                          const endDeg = startDeg + sliceDeg;
                          const midDeg = startDeg + sliceDeg / 2;
                          const rad0 = (startDeg * Math.PI) / 180;
                          const rad1 = (endDeg * Math.PI) / 180;
                          const midRad = (midDeg * Math.PI) / 180;

                          const x0 = cx + wheelR * Math.cos(rad0);
                          const y0 = cy + wheelR * Math.sin(rad0);
                          const x1 = cx + wheelR * Math.cos(rad1);
                          const y1 = cy + wheelR * Math.sin(rad1);

                          const pathD = `M ${cx} ${cy} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${wheelR} ${wheelR} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`;

                          const iconR = n === 2 ? 58 : 64;
                          const ix = cx + iconR * Math.cos(midRad);
                          const iy = cy + iconR * Math.sin(midRad);
                          const labelR = n === 2 ? 93 : 95;
                          const lx = cx + labelR * Math.cos(midRad);
                          const ly = cy + labelR * Math.sin(midRad);
                          const imgSrc = portraits.right[p.characterId];
                          const charDef = getCharacter(p.characterId);
                          const isWinnerSlice =
                            starterPicker.mode === 'decided' && winnerPlayer?.seatIndex === p.seatIndex;
                          const displayName = p.name.length > 5 ? `${p.name.slice(0, 5)}…` : p.name;

                          return (
                            <g key={p.seatIndex}>
                              <path
                                d={pathD}
                                fill={tc.hex}
                                fillOpacity={isWinnerSlice ? 1 : 0.88}
                                stroke="#FFFDF8"
                                strokeWidth={isWinnerSlice ? 4 : 3}
                              />
                              {/* Soft glossy highlight inside wedge */}
                              <g transform={`translate(${ix.toFixed(2)} ${iy.toFixed(2)}) rotate(${(midDeg + 90).toFixed(2)})`}>
                                <circle
                                  cx="0"
                                  cy="0"
                                  r="25"
                                  fill="#FFFDF8"
                                  stroke={isWinnerSlice ? '#FFD700' : 'rgba(255,255,255,0.9)'}
                                  strokeWidth={isWinnerSlice ? 3.5 : 2}
                                />
                                {imgSrc ? (
                                  <image
                                    href={imgSrc}
                                    x="-23"
                                    y="-23"
                                    width="46"
                                    height="46"
                                    preserveAspectRatio="xMidYMid meet"
                                    clipPath={`url(#roulette-avatar-clip-${idx})`}
                                  />
                                ) : (
                                  <text
                                    x="0"
                                    y="8"
                                    textAnchor="middle"
                                    fontSize="24"
                                  >
                                    {charDef.emoji}
                                  </text>
                                )}
                              </g>
                              <g transform={`translate(${lx.toFixed(2)} ${ly.toFixed(2)}) rotate(${(midDeg + 90).toFixed(2)})`}>
                                <text
                                  x="0"
                                  y="4"
                                  textAnchor="middle"
                                  fontSize="11.5"
                                  fontWeight="900"
                                  fill="#FFFFFF"
                                  stroke="rgba(54, 30, 10, 0.72)"
                                  strokeWidth="3"
                                  paintOrder="stroke"
                                >
                                  {displayName}
                                </text>
                              </g>
                            </g>
                          );
                        })}

                        {/* Golden brass pegs at every wedge divider */}
                        {candidates.map((p, idx) => {
                          const pegRad = ((-90 + idx * sliceDeg) * Math.PI) / 180;
                          const px = cx + 114 * Math.cos(pegRad);
                          const py = cy + 114 * Math.sin(pegRad);
                          return (
                            <circle
                              key={`peg-${p.seatIndex}`}
                              cx={px}
                              cy={py}
                              r="4.5"
                              fill="#FFE27A"
                              stroke="#7D4C15"
                              strokeWidth="1.6"
                            />
                          );
                        })}
                      </g>

                      {/* Center brass hub medallion */}
                      <circle
                        cx={cx}
                        cy={cy}
                        r="22"
                        fill="#FFF8EA"
                        stroke="#9E6A36"
                        strokeWidth="4"
                      />
                      <text x={cx} y={cy + 7} textAnchor="middle" fontSize="19">
                        🎲
                      </text>
                    </svg>
                  </div>

                  {/* Live pointed / winning player banner */}
                  {pointedPlayer && (() => {
                    const displayP = winnerPlayer ?? pointedPlayer;
                    const tc = teamColors[displayP.seatIndex];
                    const imgSrc = portraits.right[displayP.characterId];
                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
                        <div
                          className="roulette-winner-banner"
                          style={{
                            borderColor: tc.hex,
                            background:
                              starterPicker.mode === 'decided' ? '#FFF6DB' : '#FFFDF8',
                          }}
                        >
                          {imgSrc && (
                            <img
                              src={imgSrc}
                              alt={displayP.name}
                              style={{ width: 28, height: 28, objectFit: 'contain' }}
                            />
                          )}
                          <span
                            style={{
                              width: 10,
                              height: 10,
                              borderRadius: '50%',
                              background: tc.hex,
                              display: 'inline-block',
                            }}
                          />
                          <span>
                            {starterPicker.mode === 'decided'
                              ? `🎉 ${displayP.name} からスタート！`
                              : `${displayP.name}`}
                          </span>
                        </div>

                        {starterPicker.mode === 'decided' && winnerPlayer && (
                          <button
                            onClick={() => handleChooseStarterSeat(winnerPlayer.seatIndex)}
                            className="wood-btn"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              padding: '9px 20px',
                              borderRadius: 14,
                              fontSize: 13.5,
                              fontWeight: 900,
                            }}
                          >
                            <Play size={15} />
                            すぐスタート！
                          </button>
                        )}
                      </div>
                    );
                  })()}
                </>
              )}
            </div>
          </div>
        );
      })()}

      {/* ================================================================= */}
      {/* BACK-BUTTON EXIT CONFIRMATION MODAL ("ほんとうにおわっていい？")  */}
      {/* ================================================================= */}
      {showExitConfirm && (() => {
        const mascotId: CharacterId = currentPlayer?.characterId ?? 'cat';
        const mascotPortrait = portraits.right[mascotId];
        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="exit-confirm-title"
            onClick={handleCancelExit}
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              background: 'rgba(46, 30, 16, 0.56)',
              backdropFilter: 'blur(3px)',
              padding: 18,
              zIndex: 60,
            }}
          >
            <div
              className="wood-panel animate-pop-in"
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: 340,
                borderRadius: 26,
                padding: '22px 22px 20px',
                textAlign: 'center',
              }}
            >
              <div
                style={{
                  width: 78,
                  height: 78,
                  margin: '0 auto 10px',
                  borderRadius: 999,
                  background: '#FFF5E1',
                  border: '3px solid #E2BA7B',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                }}
              >
                {mascotPortrait ? (
                  <img
                    src={mascotPortrait}
                    alt="確認キャラクター"
                    style={{ width: '106%', height: '106%', objectFit: 'contain' }}
                  />
                ) : (
                  <span style={{ fontSize: 40 }}>{getCharacter(mascotId).emoji}</span>
                )}
              </div>
              <h2
                id="exit-confirm-title"
                style={{
                  margin: '0 0 6px',
                  fontSize: 20,
                  fontWeight: 900,
                  color: '#3E2A1B',
                }}
              >
                ほんとうにおわっていい？
              </h2>
              <p
                style={{
                  margin: '0 0 18px',
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: '#7A5E43',
                  lineHeight: 1.5,
                }}
              >
                {hasActiveGame
                  ? 'いま遊んでいるとちゅうのゲームはリセットされちゃうよ！'
                  : 'あにまるどうをしゅうりょうするよ。'}
              </p>
              <div style={{ display: 'flex', gap: 10, justifyContent: 'center' }}>
                <button
                  onClick={handleCancelExit}
                  className="wood-btn"
                  style={{
                    flex: 1,
                    padding: '12px 14px',
                    borderRadius: 15,
                    fontSize: 14.5,
                    fontWeight: 900,
                  }}
                >
                  つづける
                </button>
                <button
                  onClick={handleConfirmExit}
                  className="pill-btn"
                  style={{
                    flex: 1,
                    padding: '12px 14px',
                    borderRadius: 15,
                    fontSize: 14,
                    fontWeight: 900,
                    color: '#B42318',
                    borderColor: '#E8B4AE',
                    background: '#FFF5F4',
                  }}
                >
                  おわる
                </button>
              </div>
            </div>
          </div>
        );
      })()}
      {/* Fallback Toast if Browser Security Model Disallows Script Tab-Close on Fresh Tab */}
      {exitFallbackHint && (
        <div
          style={{
            position: 'absolute',
            bottom: 24,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 65,
            pointerEvents: 'auto',
          }}
        >
          <div
            className="wood-panel animate-pop-in"
            style={{
              padding: '10px 16px',
              borderRadius: 16,
              fontSize: 12,
              fontWeight: 800,
              color: '#4E3420',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              whiteSpace: 'nowrap',
            }}
          >
            <span>もう一度「戻る」またはタブを閉じて終了してね</span>
            <button
              onClick={handleCancelExit}
              className="pill-btn"
              style={{ padding: '4px 9px', borderRadius: 8, fontSize: 11, fontWeight: 800 }}
            >
              つづける
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
