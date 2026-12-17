import { CharacterId, VoiceScene } from '../data/characters';

type Vowel = 'a' | 'i' | 'u' | 'e' | 'o';

const VOWELS: Record<Vowel, [number, number]> = {
  a: [1080, 1920],
  i: [490, 3100],
  u: [520, 1250],
  e: [740, 2650],
  o: [690, 1380],
};

interface FormantCfg {
  delay?: number;
  dur?: number;
  wave?: OscillatorType;
  fStart: number;
  fMid?: number;
  fEnd: number;
  vStart?: Vowel;
  vEnd?: Vowel;
  formantShift?: number;
  vibRate?: number;
  vibDepth?: number;
  echo?: boolean;
  vol?: number;
}

class CuteVoiceEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private idleSuspendTimer: number | null = null;
  private victoryBgmTimer: number | null = null;
  private victoryBgmDelayTimer: number | null = null;
  private victoryBgmStep = 0;
  private powerSaveMode = true;
  public muted = false;
  public volume = 1.0;

  public setPowerSaveMode(enabled: boolean) {
    this.powerSaveMode = enabled;
    if (enabled) this.scheduleIdleSuspend();
  }

  /** Suspend Web Audio immediately when app goes to background or is muted to save battery */
  public suspendNow() {
    this.stopVictoryBgm();
    if (this.idleSuspendTimer !== null) {
      window.clearTimeout(this.idleSuspendTimer);
      this.idleSuspendTimer = null;
    }
    if (this.ctx && this.ctx.state === 'running') {
      this.ctx.suspend().catch(() => {});
    }
  }

  private scheduleIdleSuspend() {
    if (this.idleSuspendTimer !== null) {
      window.clearTimeout(this.idleSuspendTimer);
    }
    const delayMs = this.powerSaveMode ? 4000 : 8000;
    this.idleSuspendTimer = window.setTimeout(() => {
      this.idleSuspendTimer = null;
      if (this.ctx && this.ctx.state === 'running') {
        this.ctx.suspend().catch(() => {});
      }
    }, delayMs);
  }

  /** Kept for compatibility (formant character voices are 100% real-time, zero network delay!) */
  public preloadCountVoices() {
    // No external audio files needed: every character speaks in their own unique synth voice!
  }

  private ensureContext(): { ctx: AudioContext; out: AudioNode } | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
      const comp = this.ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 18;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.12;

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 1.2;
      this.masterGain.connect(comp);
      comp.connect(this.ctx.destination);

      // Ultra-crisp short noise transient for hard wooden piece clacks & tiny consonant breaths
      const len = Math.floor(this.ctx.sampleRate * 0.06);
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) {
        data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
      }
    }
    return { ctx: this.ctx, out: this.masterGain! };
  }

  private playConsonantPuff(delay: number, freq: number, dur = 0.025, vol = 0.18) {
    this.withReadyAudio((ctx, out) => {
      if (!this.noiseBuf) return;
      const t0 = ctx.currentTime + delay;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(freq, t0);
      bp.Q.value = 3.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(vol * this.volume, t0 + 0.004);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      src.connect(bp);
      bp.connect(g);
      g.connect(out);
      src.start(t0);
      src.stop(t0 + dur + 0.01);
    });
  }

  /** Call on any user gesture (pointerdown / keydown) to unlock browser audio */
  public unlock() {
    const pair = this.ensureContext();
    if (!pair) return;
    if (pair.ctx.state === 'suspended') {
      pair.ctx.resume().catch(() => {});
    }
  }

  private withReadyAudio(fn: (ctx: AudioContext, out: AudioNode) => void) {
    const pair = this.ensureContext();
    if (!pair) return;
    const { ctx, out } = pair;
    this.scheduleIdleSuspend();
    if (ctx.state === 'suspended') {
      ctx
        .resume()
        .then(() => {
          if (!this.muted) fn(ctx, out);
        })
        .catch(() => {});
    } else {
      fn(ctx, out);
    }
  }

  private playFormant(cfg: FormantCfg) {
    this.withReadyAudio((ctx, out) => {
      const t0 = ctx.currentTime + (cfg.delay ?? 0);
      const dur = cfg.dur ?? 0.14;

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      osc1.type = cfg.wave ?? 'sawtooth';
      osc2.type = 'triangle';

      osc1.frequency.setValueAtTime(cfg.fStart, t0);
      osc2.frequency.setValueAtTime(cfg.fStart * 1.005, t0);

      if (cfg.fMid) {
        osc1.frequency.exponentialRampToValueAtTime(cfg.fMid, t0 + dur * 0.45);
        osc1.frequency.exponentialRampToValueAtTime(cfg.fEnd, t0 + dur);
        osc2.frequency.exponentialRampToValueAtTime(cfg.fMid, t0 + dur * 0.45);
        osc2.frequency.exponentialRampToValueAtTime(cfg.fEnd, t0 + dur);
      } else {
        osc1.frequency.exponentialRampToValueAtTime(cfg.fEnd, t0 + dur);
        osc2.frequency.exponentialRampToValueAtTime(cfg.fEnd, t0 + dur);
      }

      if (cfg.vibRate && cfg.vibDepth) {
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.setValueAtTime(cfg.vibRate, t0);
        lfoGain.gain.setValueAtTime(cfg.vibDepth, t0);
        lfo.connect(lfoGain);
        lfoGain.connect(osc1.frequency);
        lfoGain.connect(osc2.frequency);
        lfo.start(t0);
        lfo.stop(t0 + dur + 0.05);
      }

      const mix = ctx.createGain();
      mix.gain.value = 0.65;
      osc1.connect(mix);
      osc2.connect(mix);

      const [f1s, f2s] = VOWELS[cfg.vStart ?? 'a'];
      const [f1e, f2e] = VOWELS[cfg.vEnd ?? cfg.vStart ?? 'a'];
      const shift = cfg.formantShift ?? 1.15;

      const bp1 = ctx.createBiquadFilter();
      bp1.type = 'bandpass';
      bp1.Q.value = 3.8;
      bp1.frequency.setValueAtTime(f1s * shift, t0);
      bp1.frequency.exponentialRampToValueAtTime(f1e * shift, t0 + dur);

      const bp2 = ctx.createBiquadFilter();
      bp2.type = 'bandpass';
      bp2.Q.value = 4.6;
      bp2.frequency.setValueAtTime(f2s * shift, t0);
      bp2.frequency.exponentialRampToValueAtTime(f2e * shift, t0 + dur);

      const env = ctx.createGain();
      const peak = (cfg.vol ?? 0.62) * this.volume;
      env.gain.setValueAtTime(0.001, t0);
      env.gain.linearRampToValueAtTime(peak, t0 + Math.min(0.025, dur * 0.2));
      env.gain.exponentialRampToValueAtTime(peak * 0.72, t0 + dur * 0.65);
      env.gain.exponentialRampToValueAtTime(0.001, t0 + dur + 0.03);

      mix.connect(bp1);
      mix.connect(bp2);
      bp1.connect(env);
      bp2.connect(env);
      env.connect(out);

      if (cfg.echo) {
        const delay = ctx.createDelay();
        delay.delayTime.value = 0.13;
        const fb = ctx.createGain();
        fb.gain.value = 0.34;
        env.connect(delay);
        delay.connect(fb);
        fb.connect(out);
      }

      osc1.start(t0);
      osc2.start(t0);
      osc1.stop(t0 + dur + 0.05);
      osc2.stop(t0 + dur + 0.05);
    });
  }

  public playTone(
    freq: number,
    delay: number,
    dur: number,
    type: OscillatorType = 'triangle',
    vol = 0.22,
    freqEnd?: number
  ) {
    this.withReadyAudio((ctx, out) => {
      const t0 = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      if (freqEnd) osc.frequency.exponentialRampToValueAtTime(freqEnd, t0 + dur);
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(vol * this.volume, t0 + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      osc.connect(g);
      g.connect(out);
      osc.start(t0);
      osc.stop(t0 + dur + 0.02);
    });
  }

  public playVoice(charId: CharacterId, scene: VoiceScene) {
    const profiles: Record<
      CharacterId,
      { base: number; shift: number; wave: OscillatorType; vibRate?: number; vibDepth?: number; echo?: boolean }
    > = {
      dog: { base: 520, shift: 1.15, wave: 'sawtooth' },
      cat: { base: 680, shift: 1.3, wave: 'sawtooth', vibRate: 6.5, vibDepth: 12 },
      rabbit: { base: 860, shift: 1.45, wave: 'triangle' },
      frog: { base: 430, shift: 1.05, wave: 'sawtooth', vibRate: 28, vibDepth: 34 },
      ghost: { base: 640, shift: 1.22, wave: 'sine', vibRate: 7.5, vibDepth: 28, echo: true },
      bear: { base: 340, shift: 0.92, wave: 'triangle' },
      shimaenaga: { base: 1020, shift: 1.54, wave: 'sine', vibRate: 9, vibDepth: 12, echo: true },
      panda: { base: 480, shift: 1.08, wave: 'triangle', vibRate: 5, vibDepth: 8 },
      sheep: { base: 610, shift: 1.24, wave: 'sawtooth', vibRate: 13.5, vibDepth: 22 },
      monkey: { base: 760, shift: 1.38, wave: 'sawtooth', vibRate: 9, vibDepth: 16 },
      mouse: { base: 1040, shift: 1.56, wave: 'triangle', vibRate: 8, vibDepth: 12 },
      eel: { base: 540, shift: 1.18, wave: 'sine', vibRate: 6.5, vibDepth: 20, echo: true },
      squid: { base: 620, shift: 1.25, wave: 'sine', vibRate: 10, vibDepth: 24, echo: true },
      calico: { base: 730, shift: 1.34, wave: 'sawtooth', vibRate: 7, vibDepth: 14 },
      chihuahua: { base: 940, shift: 1.50, wave: 'triangle', vibRate: 6, vibDepth: 10 },
      seal: { base: 780, shift: 1.38, wave: 'sine', vibRate: 8, vibDepth: 16, echo: true },
    };

    const P = profiles[charId];
    const b = P.base;
    const common = {
      formantShift: P.shift,
      wave: P.wave,
      vibRate: P.vibRate,
      vibDepth: P.vibDepth,
      echo: P.echo,
    };

    if (scene === 'roll') {
      if (charId === 'cat') {
        this.playFormant({ ...common, fStart: b * 0.92, fMid: b * 1.28, fEnd: b * 1.05, dur: 0.24, vStart: 'i', vEnd: 'a' });
      } else if (charId === 'ghost') {
        this.playFormant({ ...common, fStart: b * 0.85, fMid: b * 1.15, fEnd: b * 0.95, dur: 0.34, vStart: 'u', vEnd: 'a' });
      } else if (charId === 'frog') {
        this.playFormant({ ...common, fStart: b * 0.95, fEnd: b * 1.25, dur: 0.13, vStart: 'e', vEnd: 'o' });
        this.playFormant({ ...common, delay: 0.14, fStart: b * 1.1, fEnd: b * 1.35, dur: 0.13, vStart: 'o', vEnd: 'o' });
      } else if (charId === 'shimaenaga') {
        // Airy snowy "chupi-pi!" Hokkaido Shima-enaga bird chirp
        this.playFormant({ ...common, fStart: b * 0.96, fMid: b * 1.38, fEnd: b * 1.12, dur: 0.10, vStart: 'i', vEnd: 'u' });
        this.playFormant({ ...common, delay: 0.115, fStart: b * 1.08, fMid: b * 1.46, fEnd: b * 1.24, dur: 0.12, vStart: 'i', vEnd: 'i' });
      } else if (charId === 'sheep') {
        this.playFormant({ ...common, fStart: b * 0.96, fMid: b * 1.12, fEnd: b * 0.98, dur: 0.28, vStart: 'e', vEnd: 'e' });
      } else if (charId === 'monkey') {
        this.playFormant({ ...common, fStart: b * 0.92, fEnd: b * 1.38, dur: 0.10, vStart: 'u', vEnd: 'i' });
        this.playFormant({ ...common, delay: 0.11, fStart: b * 1.08, fEnd: b * 1.48, dur: 0.11, vStart: 'i', vEnd: 'i' });
      } else if (charId === 'mouse') {
        this.playFormant({ ...common, fStart: b * 1.05, fMid: b * 1.32, fEnd: b * 1.15, dur: 0.09, vStart: 'i', vEnd: 'u' });
        this.playFormant({ ...common, delay: 0.10, fStart: b * 1.12, fMid: b * 1.38, fEnd: b * 1.22, dur: 0.10, vStart: 'i', vEnd: 'u' });
      } else if (charId === 'eel') {
        this.playFormant({ ...common, fStart: b * 0.88, fMid: b * 1.24, fEnd: b * 1.06, dur: 0.25, vStart: 'o', vEnd: 'o' });
      } else if (charId === 'squid') {
        this.playFormant({ ...common, fStart: b * 0.90, fMid: b * 1.32, fEnd: b * 1.02, dur: 0.20, vStart: 'u', vEnd: 'o' });
      } else if (charId === 'calico') {
        this.playFormant({ ...common, fStart: b * 0.95, fMid: b * 1.30, fEnd: b * 1.08, dur: 0.23, vStart: 'i', vEnd: 'a' });
      } else if (charId === 'chihuahua') {
        this.playFormant({ ...common, fStart: b * 1.02, fMid: b * 1.38, fEnd: b * 1.12, dur: 0.11, vStart: 'a', vEnd: 'i' });
        this.playFormant({ ...common, delay: 0.12, fStart: b * 1.08, fMid: b * 1.44, fEnd: b * 1.18, dur: 0.11, vStart: 'a', vEnd: 'i' });
      } else if (charId === 'seal') {
        this.playFormant({ ...common, fStart: b * 0.94, fMid: b * 1.36, fEnd: b * 1.12, dur: 0.24, vStart: 'i', vEnd: 'u' });
      } else {
        this.playFormant({ ...common, fStart: b * 0.92, fMid: b * 1.28, fEnd: b * 1.05, dur: 0.15, vStart: 'u', vEnd: 'a' });
      }
    } else if (scene === 'deploy') {
      this.playTone(523.25, 0.0, 0.12, 'triangle', 0.13);
      this.playTone(659.25, 0.08, 0.12, 'triangle', 0.13);
      this.playTone(783.99, 0.16, 0.18, 'triangle', 0.15);
      this.playFormant({ ...common, delay: 0.04, fStart: b, fEnd: b * 1.28, dur: 0.12, vStart: charId === 'cat' ? 'i' : 'a', vEnd: 'a' });
      this.playFormant({ ...common, delay: 0.18, fStart: b * 1.18, fMid: b * 1.48, fEnd: b * 1.35, dur: 0.22, vStart: 'a', vEnd: 'i' });
    } else if (scene === 'extra') {
      this.playTone(880, 0.0, 0.09, 'sine', 0.13);
      this.playTone(1174.6, 0.09, 0.14, 'sine', 0.14);
      this.playFormant({ ...common, delay: 0.02, fStart: b * 1.05, fEnd: b * 1.35, dur: 0.11, vStart: 'i', vEnd: 'a' });
      this.playFormant({ ...common, delay: 0.15, fStart: b * 1.2, fMid: b * 1.58, fEnd: b * 1.42, dur: 0.24, vStart: 'a', vEnd: 'e' });
    } else if (scene === 'capture') {
      // Energetic wild "ヒャッハー！" ("hya - [staccato ッ] - HAAA!!") shout in each character's own voice!
      this.playTone(300, 0.0, 0.14, 'sine', 0.14, 780);
      // 1. "ヒャ" (hy-a): bright palatal fricative breath + snappy 'i' -> 'a' upward flick
      this.playConsonantPuff(0.014, 3600, 0.036, 0.28);
      this.playConsonantPuff(0.020, 2300, 0.030, 0.18);
      this.playFormant({
        ...common,
        delay: 0.026,
        dur: 0.095,
        fStart: b * 1.12,
        fMid: b * 1.34,
        fEnd: b * 1.24,
        vStart: 'i',
        vEnd: 'a',
        vol: 0.82,
      });
      // 2. "ッ" (~70ms punchy staccato glottal stop!) -> "ハー！" (HAAA!!): strong aspirated h- + soaring wild vibrato 'a'
      this.playConsonantPuff(0.185, 1850, 0.048, 0.34);
      this.playConsonantPuff(0.192, 3100, 0.034, 0.20);
      this.playFormant({
        ...common,
        delay: 0.205,
        dur: 0.36,
        fStart: b * 1.26,
        fMid: b * 1.72,
        fEnd: b * 1.48,
        vStart: 'a',
        vEnd: 'a',
        vibRate: Math.max(P.vibRate ?? 0, 12.5),
        vibDepth: Math.max(P.vibDepth ?? 0, b * 0.038),
        vol: 0.92,
      });
      // Bright ecstatic upper-formant shout layer for extra punch!
      this.playFormant({
        ...common,
        delay: 0.22,
        dur: 0.26,
        fStart: b * 1.42,
        fMid: b * 1.78,
        fEnd: b * 1.54,
        vStart: 'a',
        vEnd: 'a',
        formantShift: P.shift * 1.14,
        vibRate: Math.max(P.vibRate ?? 0, 12.5),
        vibDepth: Math.max(P.vibDepth ?? 0, b * 0.032),
        vol: 0.34,
      });
    } else if (scene === 'captured') {
      this.playFormant({ ...common, fStart: b * 1.12, fMid: b * 0.92, fEnd: b * 0.62, dur: 0.34, vStart: 'i', vEnd: 'u' });
      this.playTone(540, 0.02, 0.36, 'sine', 0.12, 180);
    } else if (scene === 'goal') {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((n, i) => this.playTone(n, i * 0.09, i === 3 ? 0.35 : 0.12, 'triangle', 0.15));
      this.playFormant({ ...common, delay: 0.05, fStart: b * 1.0, fEnd: b * 1.25, dur: 0.11, vStart: 'a', vEnd: 'i' });
      this.playFormant({ ...common, delay: 0.18, fStart: b * 1.15, fEnd: b * 1.42, dur: 0.12, vStart: 'a', vEnd: 'i' });
      this.playFormant({ ...common, delay: 0.32, fStart: b * 1.25, fMid: b * 1.62, fEnd: b * 1.48, dur: 0.28, vStart: 'i', vEnd: 'a' });
    }
  }

  public playDiceRattle() {
    // Initial wooden shake in hand before toss
    this.playWoodTap(0.0, 0.72, 1.15);
    this.playWoodTap(0.065, 0.85, 1.32);
  }

  /**
   * Bright, crisp, high-pitched hard wood-on-wood clack ("ka!" / "kotsu!")
   * like a small polished maple/boxwood Ludo pin tapping a hardwood board.
   */
  public playWoodTap(delay = 0, intensity = 1.0, pitchMult = 1.0) {
    this.withReadyAudio((ctx, out) => {
      const t0 = ctx.currentTime + delay;
      const vol = Math.min(1.4, intensity) * this.volume;

      // 1. Sharp high-frequency hard-wood impact click (4.2kHz bandpass transient)
      if (this.noiseBuf) {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuf;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(4200 * pitchMult, t0);
        bp.Q.value = 2.8;
        const ng = ctx.createGain();
        ng.gain.setValueAtTime(0.75 * vol, t0);
        ng.gain.exponentialRampToValueAtTime(0.001, t0 + 0.016);
        src.connect(bp);
        bp.connect(ng);
        ng.connect(out);
        src.start(t0);
        src.stop(t0 + 0.022);
      }

      // 2. Crisp high hardwood primary knock resonance ("kotsu!")
      const osc1 = ctx.createOscillator();
      const g1 = ctx.createGain();
      osc1.type = 'triangle';
      osc1.frequency.setValueAtTime(1320 * pitchMult, t0);
      osc1.frequency.exponentialRampToValueAtTime(920 * pitchMult, t0 + 0.028);
      g1.gain.setValueAtTime(0.42 * vol, t0);
      g1.gain.exponentialRampToValueAtTime(0.001, t0 + 0.036);
      osc1.connect(g1);
      g1.connect(out);
      osc1.start(t0);
      osc1.stop(t0 + 0.042);

      // 3. Sparkling high wooden overtone ("ka!" / boxwood snap)
      const osc2 = ctx.createOscillator();
      const g2 = ctx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(2850 * pitchMult, t0);
      osc2.frequency.exponentialRampToValueAtTime(2200 * pitchMult, t0 + 0.018);
      g2.gain.setValueAtTime(0.32 * vol, t0);
      g2.gain.exponentialRampToValueAtTime(0.001, t0 + 0.024);
      osc2.connect(g2);
      g2.connect(out);
      osc2.start(t0);
      osc2.stop(t0 + 0.03);
    });
  }

  /**
   * Warm, resonant hollow wooden board knock ("kon!") combining carved wood body resonance
   * with a crisp hardwood-on-hardwood attack — unified across rim taps, dice bounces, and pin landings!
   */
  public playWoodBoardKnock(delay = 0, strength = 1.0, pitchMult = 1.0) {
    const s = Math.max(0.22, Math.min(1.3, strength));
    const p = Math.max(0.75, Math.min(1.45, pitchMult));
    // Resonant hollow wooden board body thump
    this.playTone(235 * p, delay, 0.085, 'triangle', 0.28 * s, 132 * p);
    this.playTone(510 * p, delay, 0.048, 'sine', 0.16 * s, 310 * p);
    // Crisp wood-on-wood attack
    this.playWoodTap(delay, 0.82 * s, 0.96 * p);
  }

  /** Pin lands on a board tile while moving: bright high-pitched wooden clack rising subtly with each step */
  public playPinLand(stepIdx: number) {
    const pitchBoost = 1.04 + Math.min(stepIdx, 6) * 0.045;
    this.playWoodTap(0, 1.1, pitchBoost);
  }

  /**
   * Speaks "いち, に, さん, ..., にじゅうよん" (1..24) in each character's own adorable Animal-Crossing-style
   * formant voice! Supports up to 24 steps for up to 4 simultaneous dice.
   */
  public speakStepCount(charId: CharacterId, count: number, _speedMult = 1.0, delaySec = 0) {
    if (this.muted) return;
    const clamped = Math.max(1, Math.min(24, count));
    // Map 13..24 smoothly onto cheerful pitched syllables (1..12 with brighter octave lift)
    const idx = clamped <= 12 ? clamped : ((clamped - 1) % 10) + 1;
    const upperLift = clamped >= 20 ? 1.16 : clamped >= 13 ? 1.08 : 1.0;

    const profiles: Record<
      CharacterId,
      { base: number; shift: number; wave: OscillatorType; vibRate?: number; vibDepth?: number; echo?: boolean }
    > = {
      dog: { base: 540, shift: 1.18, wave: 'sawtooth' },
      cat: { base: 700, shift: 1.34, wave: 'sawtooth', vibRate: 6.5, vibDepth: 14 },
      rabbit: { base: 880, shift: 1.48, wave: 'triangle' },
      frog: { base: 440, shift: 1.06, wave: 'sawtooth', vibRate: 28, vibDepth: 34 },
      ghost: { base: 650, shift: 1.24, wave: 'sine', vibRate: 7.5, vibDepth: 26, echo: true },
      bear: { base: 360, shift: 0.94, wave: 'triangle' },
      shimaenaga: { base: 1020, shift: 1.55, wave: 'sine', vibRate: 8, vibDepth: 10, echo: true },
      panda: { base: 500, shift: 1.10, wave: 'triangle', vibRate: 5, vibDepth: 8 },
      sheep: { base: 620, shift: 1.26, wave: 'sawtooth', vibRate: 13, vibDepth: 20 },
      monkey: { base: 770, shift: 1.40, wave: 'sawtooth', vibRate: 9, vibDepth: 15 },
      mouse: { base: 1050, shift: 1.58, wave: 'triangle', vibRate: 8, vibDepth: 10 },
      eel: { base: 550, shift: 1.20, wave: 'sine', vibRate: 6.5, vibDepth: 18, echo: true },
      squid: { base: 630, shift: 1.26, wave: 'sine', vibRate: 10, vibDepth: 20, echo: true },
      calico: { base: 740, shift: 1.36, wave: 'sawtooth', vibRate: 7, vibDepth: 12 },
      chihuahua: { base: 950, shift: 1.52, wave: 'triangle', vibRate: 6, vibDepth: 9 },
      seal: { base: 800, shift: 1.40, wave: 'sine', vibRate: 7.5, vibDepth: 14, echo: true },
    };

    const P = profiles[charId];
    // Cheerful gentle scale up across 1..12 (wraps gracefully on upper octave)
    const stepRatios = [1.0, 1.05, 1.10, 1.16, 1.22, 1.28, 1.04, 1.10, 1.16, 1.22, 1.29, 1.36];
    const b = P.base * stepRatios[idx - 1] * upperLift;
    const common = {
      formantShift: P.shift,
      wave: P.wave,
      vibRate: P.vibRate,
      vibDepth: P.vibDepth,
      echo: P.echo,
      vol: 0.68,
    };

    const d = delaySec;
    if (idx === 1) {
      // "い・ち"
      this.playFormant({ ...common, delay: d, dur: 0.068, fStart: b * 0.96, fEnd: b * 1.06, vStart: 'i', vEnd: 'i' });
      this.playConsonantPuff(d + 0.064, 4600, 0.022, 0.22);
      this.playFormant({ ...common, delay: d + 0.076, dur: 0.078, fStart: b * 1.08, fMid: b * 1.22, fEnd: b * 1.12, vStart: 'i', vEnd: 'i' });
    } else if (idx === 2) {
      // "にぃ"
      this.playTone(b * 0.88, d, 0.036, 'sine', 0.22, b * 0.96);
      this.playFormant({ ...common, delay: d, dur: 0.034, fStart: b * 0.90, fEnd: b * 1.0, vStart: 'i', vEnd: 'i', formantShift: P.shift * 0.72, vol: 0.34 });
      this.playFormant({ ...common, delay: d + 0.028, dur: 0.115, fStart: b * 1.02, fMid: b * 1.20, fEnd: b * 1.12, vStart: 'i', vEnd: 'i', formantShift: P.shift * 1.08, vol: 0.74 });
    } else if (idx === 3) {
      // "さ・ん"
      this.playConsonantPuff(d, 5800, 0.032, 0.24);
      this.playFormant({ ...common, delay: d + 0.022, dur: 0.082, fStart: b * 1.0, fMid: b * 1.16, fEnd: b * 1.08, vStart: 'a', vEnd: 'a' });
      this.playFormant({ ...common, delay: d + 0.095, dur: 0.065, fStart: b * 1.06, fEnd: b * 0.96, vStart: 'o', vEnd: 'u', vol: 0.52 });
    } else if (idx === 4) {
      // "しぃ"
      this.playConsonantPuff(d, 4200, 0.034, 0.24);
      this.playFormant({ ...common, delay: d + 0.024, dur: 0.125, fStart: b * 0.98, fMid: b * 1.20, fEnd: b * 1.10, vStart: 'i', vEnd: 'i' });
    } else if (idx === 5) {
      // "ごぉ"
      this.playFormant({ ...common, delay: d, dur: 0.135, fStart: b * 0.90, fMid: b * 1.16, fEnd: b * 1.05, vStart: 'o', vEnd: 'o' });
    } else if (idx === 6) {
      // "ろ・く"
      this.playFormant({ ...common, delay: d, dur: 0.072, fStart: b * 0.95, fEnd: b * 1.06, vStart: 'o', vEnd: 'o' });
      this.playConsonantPuff(d + 0.068, 3200, 0.018, 0.2);
      this.playFormant({ ...common, delay: d + 0.080, dur: 0.085, fStart: b * 1.08, fMid: b * 1.26, fEnd: b * 1.14, vStart: 'u', vEnd: 'u' });
    } else if (idx === 7) {
      // "な・な"
      this.playFormant({ ...common, delay: d, dur: 0.068, fStart: b * 0.96, fEnd: b * 1.08, vStart: 'a', vEnd: 'a' });
      this.playFormant({ ...common, delay: d + 0.074, dur: 0.078, fStart: b * 1.06, fMid: b * 1.20, fEnd: b * 1.10, vStart: 'a', vEnd: 'a' });
    } else if (idx === 8) {
      // "は・ち"
      this.playConsonantPuff(d, 2800, 0.024, 0.2);
      this.playFormant({ ...common, delay: d + 0.014, dur: 0.064, fStart: b * 0.98, fEnd: b * 1.08, vStart: 'a', vEnd: 'a' });
      this.playConsonantPuff(d + 0.074, 4600, 0.022, 0.22);
      this.playFormant({ ...common, delay: d + 0.086, dur: 0.072, fStart: b * 1.10, fMid: b * 1.24, fEnd: b * 1.12, vStart: 'i', vEnd: 'i' });
    } else if (idx === 9) {
      // "きゅぅ"
      this.playConsonantPuff(d, 3600, 0.02, 0.18);
      this.playFormant({ ...common, delay: d + 0.012, dur: 0.135, fStart: b * 1.12, fMid: b * 1.24, fEnd: b * 1.04, vStart: 'i', vEnd: 'u' });
    } else if (idx === 10) {
      // "じゅぅ"
      this.playConsonantPuff(d, 4000, 0.026, 0.2);
      this.playFormant({ ...common, delay: d + 0.018, dur: 0.135, fStart: b * 0.98, fMid: b * 1.18, fEnd: b * 1.06, vStart: 'i', vEnd: 'u' });
    } else if (idx === 11) {
      // "じゅ・いち" (snappy!)
      this.playFormant({ ...common, delay: d, dur: 0.06, fStart: b * 0.96, fEnd: b * 1.06, vStart: 'u', vEnd: 'i' });
      this.playConsonantPuff(d + 0.062, 4600, 0.02, 0.22);
      this.playFormant({ ...common, delay: d + 0.072, dur: 0.078, fStart: b * 1.10, fMid: b * 1.26, fEnd: b * 1.14, vStart: 'i', vEnd: 'i' });
    } else {
      // "じゅ・にぃ"
      this.playFormant({ ...common, delay: d, dur: 0.06, fStart: b * 0.98, fEnd: b * 1.08, vStart: 'u', vEnd: 'i' });
      this.playFormant({ ...common, delay: d + 0.068, dur: 0.09, fStart: b * 1.08, fMid: b * 1.30, fEnd: b * 1.18, vStart: 'i', vEnd: 'i' });
    }
  }

  public playAccelFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => this.playTone(f, i * 0.065, i === 4 ? 0.32 : 0.11, 'triangle', 0.19));
  }

  public playStepHop(stepIdx: number) {
    const scale = [523.25, 587.33, 659.25, 698.46, 783.99, 880.0, 987.77];
    const f = scale[stepIdx % scale.length];
    this.playTone(f, 0, 0.09, 'sine', 0.17, f * 1.12);
  }

  public playKnockBounce() {
    // Hard wooden clack + cartoonish boing!
    this.playWoodTap(0, 1.3, 0.9);
    this.playTone(240, 0.02, 0.14, 'sine', 0.24, 680);
    this.playTone(720, 0.15, 0.26, 'triangle', 0.15, 290);
  }

  public playHomeLand() {
    this.playWoodTap(0, 0.95, 1.05);
    this.playTone(320, 0.02, 0.09, 'sine', 0.14, 420);
  }

  /** Crisp wood-on-wood bounce + tiny playful boing when a pin deflects a rolling die! */
  public playPinDeflect(charId?: CharacterId) {
    this.playWoodTap(0, 1.25, 1.22);
    this.playTone(460, 0.01, 0.11, 'sine', 0.16, 780);
    if (charId) {
      // Short surprised cute squeak from the pin that bounced the die!
      const baseMap: Record<CharacterId, number> = {
        dog: 560, cat: 720, rabbit: 900, frog: 460,
        ghost: 660, bear: 380, shimaenaga: 1020, panda: 520,
        sheep: 630, monkey: 780, mouse: 1050, eel: 560,
        squid: 640, calico: 750, chihuahua: 960, seal: 810,
      };
      const b = baseMap[charId];
      this.playFormant({
        delay: 0.015,
        dur: 0.095,
        fStart: b * 1.05,
        fMid: b * 1.38,
        fEnd: b * 1.15,
        vStart: 'a',
        vEnd: 'i',
        vol: 0.45,
      });
    }
  }

  /** Subtle nimble hop sound when a pin quickly sidesteps an incoming die */
  public playPinDodge() {
    this.playTone(620, 0, 0.065, 'sine', 0.09, 920);
  }

  /** Cute squishy "poyon!" sound + tiny squeak when a passing pin steps on another pin's head! */
  public playHeadStomp(charId?: CharacterId) {
    this.playTone(540, 0, 0.085, 'sine', 0.18, 240);
    this.playTone(250, 0.075, 0.11, 'sine', 0.15, 660);
    if (charId) {
      const baseMap: Record<CharacterId, number> = {
        dog: 560, cat: 720, rabbit: 900, frog: 460,
        ghost: 660, bear: 380, shimaenaga: 1020, panda: 520,
        sheep: 630, monkey: 780, mouse: 1050, eel: 560,
        squid: 640, calico: 750, chihuahua: 960, seal: 810,
      };
      const b = baseMap[charId];
      this.playFormant({
        delay: 0.015,
        dur: 0.10,
        fStart: b * 1.18,
        fMid: b * 0.85,
        fEnd: b * 1.28,
        vStart: 'u',
        vEnd: 'e',
        vol: 0.42,
      });
    }
  }

  /** Crisp playful zip/whoosh as resting dice fly from the board into the active roller's hands */
  public playDiceRecall() {
    this.playTone(320, 0, 0.16, 'sine', 0.11, 780);
    this.playConsonantPuff(0.02, 1650, 0.08, 0.10);
  }

  /** Gentle wooden nudge/slide sound when a moving pin slides a blocking die aside without flipping it */
  public playDieKick() {
    this.playWoodTap(0, 0.72, 1.06);
    this.playConsonantPuff(0.015, 1150, 0.085, 0.14);
  }

  /** Cute "yoisho!" lift & gentle wooden set-down sound when a pin lifts a trapped die to an open spot */
  public playDieLift(charId?: CharacterId, setDownDelay = 0.34) {
    this.playWoodTap(0, 0.65, 1.15);
    this.playTone(390, 0.01, 0.14, 'sine', 0.14, 720);
    if (charId) {
      const baseMap: Record<CharacterId, number> = {
        dog: 550, cat: 700, rabbit: 880, frog: 450,
        ghost: 650, bear: 370, shimaenaga: 990, panda: 500,
        sheep: 620, monkey: 760, mouse: 1020, eel: 550,
        squid: 630, calico: 730, chihuahua: 940, seal: 790,
      };
      const b = baseMap[charId];
      this.playFormant({
        delay: 0.02,
        dur: 0.13,
        fStart: b * 0.96,
        fMid: b * 1.24,
        fEnd: b * 1.38,
        vStart: 'o',
        vEnd: 'i',
        vol: 0.42,
      });
    }
    // Gentle wooden set-down tap as the die lands cleanly on the open space
    this.playWoodTap(setDownDelay, 0.78, 1.05);
  }

  /** Crisp high-pitched hardwood-on-hardwood clack ("kachi!") when two wooden dice collide mid-roll! */
  public playDiceCollide(strength = 1.0) {
    const s = Math.max(0.5, Math.min(1.4, strength));
    this.playWoodTap(0, 1.3 * s, 1.48);
    this.playTone(2350, 0, 0.028, 'triangle', 0.24 * s, 1820);
    this.playTone(3950, 0.004, 0.018, 'sine', 0.16 * s, 3200);
  }

  /** Warm resonant hollow wooden board rim knock ("kon!") when tapping the board edge */
  public playBoardRimKnock(strength = 1.0) {
    const jitter = 0.92 + Math.random() * 0.16;
    this.playWoodBoardKnock(0, strength, jitter);
  }

  /** Warm resonant wood knock synced to each rim-hopped pin landing back on the wooden board */
  public playRimPinLand(impactSpeed = 5.0) {
    const norm = Math.max(0.24, Math.min(1.0, (impactSpeed - 1.2) / 7.2));
    const pitch = 0.96 + Math.random() * 0.18;
    const strength = 0.36 + norm * 0.62;
    this.playWoodBoardKnock(0, strength, pitch);
  }

  /** Cute disappointed descending "wah-wah-waaah" ("てれれ〜ん…") when a player rolls but has no legal moves! */
  public playNoMoveSad(charId?: CharacterId) {
    // Classic playful cartoon descending chromatic sigh (E5 -> Eb5 -> D5 -> drooping C5)
    this.playTone(587.33, 0.00, 0.14, 'triangle', 0.17, 570);
    this.playTone(554.37, 0.15, 0.14, 'triangle', 0.17, 538);
    this.playTone(523.25, 0.30, 0.15, 'triangle', 0.18, 505);
    this.playTone(466.16, 0.46, 0.42, 'triangle', 0.19, 392);
    // Warm soft sub-harmonic cushion
    this.playTone(233.08, 0.46, 0.40, 'sine', 0.10, 196);
    if (charId) {
      const baseMap: Record<CharacterId, number> = {
        dog: 500, cat: 640, rabbit: 820, frog: 420,
        ghost: 600, bear: 340, shimaenaga: 930, panda: 470,
        sheep: 580, monkey: 710, mouse: 960, eel: 510,
        squid: 590, calico: 680, chihuahua: 880, seal: 740,
      };
      const b = baseMap[charId];
      this.playFormant({
        delay: 0.14,
        dur: 0.30,
        fStart: b * 0.98,
        fMid: b * 0.86,
        fEnd: b * 0.72,
        vStart: 'o',
        vEnd: 'u',
        vol: 0.38,
      });
    }
  }

  /** Bright, crisp metallic hand-bell ("chin! chin! chin!") rung `count` times (2..4) when a group forms/grows! */
  public playGroupBell(count: number) {
    const rings = Math.max(1, Math.min(4, Math.floor(count)));
    const spacing = 0.175;
    for (let i = 0; i < rings; i++) {
      const t = i * spacing;
      // Gently lift pitch slightly on the final ring for extra cute musical polish!
      const isLast = i === rings - 1;
      const baseFreq = isLast ? 1318.51 : 1174.66; // E6 finale, D6 leading chimes
      const ringDur = isLast ? 0.52 : 0.28;

      // Crisp metallic striker clink
      this.playConsonantPuff(t, 5200, 0.014, 0.24);
      // Fundamental bright bell tone
      this.playTone(baseFreq, t, ringDur, 'sine', 0.25);
      // Rich metallic bell partials (octave + classic 2.756x bell overtone + sparkle shimmer)
      this.playTone(baseFreq * 2.0, t, ringDur * 0.68, 'sine', 0.13);
      this.playTone(baseFreq * 2.756, t, ringDur * 0.42, 'sine', 0.085);
      this.playTone(baseFreq * 4.07, t, ringDur * 0.24, 'triangle', 0.045);
    }
  }

  /** Bright, snappy short fanfare when a single pin reaches the goal! */
  public playPinGoalFanfare() {
    // Cheerful ascending C-major triad fanfare + sparkling finish bell
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const times = [0.0, 0.085, 0.17, 0.27];
    const durs = [0.11, 0.11, 0.13, 0.42];
    notes.forEach((f, i) => {
      this.playTone(f, times[i], durs[i], 'triangle', i === 3 ? 0.24 : 0.18);
      this.playTone(f * 2, times[i] + 0.005, durs[i] * 0.72, 'sine', i === 3 ? 0.11 : 0.07);
    });
    // Warm supporting harmony chord on the final note
    this.playTone(659.25, 0.27, 0.38, 'sine', 0.12);
    this.playTone(783.99, 0.27, 0.38, 'sine', 0.12);
  }

  /** Grand festive fanfare + kusudama crack-pop ("pan!") + glittering chimes when all 4 pins reach Goal! */
  public playGrandWinFanfare() {
    // 1. Crisp festive kusudama / party-popper crack ("pan!")
    this.playWoodBoardKnock(0.06, 1.15, 0.92);
    this.playConsonantPuff(0.065, 2200, 0.12, 0.42);
    this.playConsonantPuff(0.085, 4200, 0.16, 0.32);

    // 2. Heroic brassy triumph fanfare melody (ta-ta-ta-TAAA, ta-ta-TAAAAAA!)
    const melody = [
      { f: 523.25, t: 0.00, d: 0.11, v: 0.20 }, // C5
      { f: 523.25, t: 0.12, d: 0.11, v: 0.20 }, // C5
      { f: 523.25, t: 0.24, d: 0.11, v: 0.22 }, // C5
      { f: 783.99, t: 0.36, d: 0.26, v: 0.26 }, // G5
      { f: 659.25, t: 0.64, d: 0.12, v: 0.22 }, // E5
      { f: 783.99, t: 0.78, d: 0.14, v: 0.24 }, // G5
      { f: 880.00, t: 0.94, d: 0.14, v: 0.24 }, // A5
      { f: 1046.5, t: 1.12, d: 0.82, v: 0.28 }, // C6!!
    ];
    melody.forEach((n) => {
      this.playTone(n.f, n.t, n.d, 'triangle', n.v);
      this.playTone(n.f * 0.5, n.t, n.d * 0.9, 'sawtooth', n.v * 0.28);
      this.playTone(n.f * 2.0, n.t + 0.006, n.d * 0.65, 'sine', n.v * 0.30);
    });

    // 3. Lush festive major chord & sparkling glockenspiel confetti chimes!
    this.playTone(523.25, 1.12, 0.78, 'triangle', 0.16);
    this.playTone(659.25, 1.12, 0.78, 'triangle', 0.16);
    this.playTone(783.99, 1.12, 0.78, 'triangle', 0.16);

    const chimes = [1318.5, 1567.98, 1760.0, 2093.0, 2637.0];
    chimes.forEach((f, idx) => {
      this.playTone(f, 1.16 + idx * 0.065, 0.26, 'sine', 0.11);
    });
  }

  public playWinFanfare() {
    this.playGrandWinFanfare();
  }

  /** Crisp wooden peg click ("カチッ") as the first-player roulette wheel passes a divider */
  public playRouletteTick(progress = 0) {
    const p = Math.max(0, Math.min(1, progress));
    const pitch = 1.48 - p * 0.24;
    const intensity = 0.62 + p * 0.24;
    this.playWoodTap(0, intensity, pitch);
    this.playTone(980 - p * 180, 0, 0.032, 'triangle', 0.11, 640);
  }

  /** Bright cheerful ascending chime ("ピンポーン♪") when the roulette lands on the first player! */
  public playRouletteWin() {
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C5 - E5 - G5 - C6
    notes.forEach((f, idx) => {
      const t = idx * 0.068;
      const dur = idx === notes.length - 1 ? 0.36 : 0.11;
      this.playTone(f, t, dur, 'triangle', idx === notes.length - 1 ? 0.22 : 0.17);
      this.playTone(f * 2, t + 0.004, dur * 0.68, 'sine', idx === notes.length - 1 ? 0.10 : 0.06);
    });
  }

  /**
   * Joyful royal wooden-toy Victory Ceremony BGM looped during the Grand Series Finale 3D podium!
   * Pure Web Audio synthesis (zero external audio files, works 100% offline in PWA).
   */
  public startVictoryBgm(initialDelayMs = 1550) {
    this.stopVictoryBgm();
    this.victoryBgmStep = 0;

    // 32-step upbeat celebratory C-major victory march (step = 215ms -> ~6.9s seamless loop)
    const melody = [
      523.25, 659.25, 783.99, 1046.5, 0, 987.77, 880.0, 783.99,
      659.25, 783.99, 880.0, 1046.5, 880.0, 0, 783.99, 0,
      698.46, 880.0, 1046.5, 1174.66, 1318.51, 1174.66, 1046.5, 880.0,
      783.99, 880.0, 987.77, 1174.66, 1046.5, 0, 1046.5, 0,
    ];
    const harmony = [
      329.63, 0, 392.0, 0, 523.25, 0, 440.0, 0,
      329.63, 0, 440.0, 0, 440.0, 0, 392.0, 0,
      349.23, 0, 523.25, 0, 659.25, 0, 523.25, 0,
      392.0, 0, 493.88, 0, 523.25, 0, 659.25, 0,
    ];
    const bass = [
      130.81, 0, 196.0, 0, 130.81, 0, 196.0, 0,
      110.0, 0, 164.81, 0, 110.0, 0, 196.0, 0,
      174.61, 0, 261.63, 0, 130.81, 0, 196.0, 0,
      196.0, 0, 246.94, 0, 130.81, 0, 196.0, 0,
    ];

    const playStep = () => {
      if (this.muted || (typeof document !== 'undefined' && document.hidden)) return;
      const i = this.victoryBgmStep % melody.length;
      this.victoryBgmStep += 1;

      const m = melody[i];
      if (m > 0) {
        const isHeld = melody[(i + 1) % melody.length] === 0;
        const dur = isHeld ? 0.34 : 0.18;
        this.playTone(m, 0, dur, 'triangle', 0.115);
        this.playTone(m * 2, 0.005, dur * 0.55, 'sine', 0.032);
      }
      const h = harmony[i];
      if (h > 0) {
        this.playTone(h, 0, 0.19, 'sine', 0.055);
      }
      const b = bass[i];
      if (b > 0) {
        this.playTone(b, 0, 0.20, 'triangle', 0.075);
      }
      if (i % 8 === 0) {
        this.playWoodTap(0, 0.24, 1.55);
      } else if (i % 4 === 2) {
        this.playWoodTap(0, 0.15, 1.85);
      }
    };

    const begin = () => {
      this.victoryBgmDelayTimer = null;
      playStep();
      this.victoryBgmTimer = window.setInterval(playStep, 215);
    };

    if (initialDelayMs > 0) {
      this.victoryBgmDelayTimer = window.setTimeout(begin, initialDelayMs);
    } else {
      begin();
    }
  }

  public stopVictoryBgm() {
    if (this.victoryBgmDelayTimer !== null) {
      window.clearTimeout(this.victoryBgmDelayTimer);
      this.victoryBgmDelayTimer = null;
    }
    if (this.victoryBgmTimer !== null) {
      window.clearInterval(this.victoryBgmTimer);
      this.victoryBgmTimer = null;
    }
  }
}

export const voiceEngine = new CuteVoiceEngine();
