import React, { useEffect, useState } from 'react';
import { BookOpen, ChevronLeft, ChevronRight, Play, RotateCcw, X } from 'lucide-react';
import { CharacterId } from '../data/characters';
import { voiceEngine } from '../audio/voiceEngine';

interface TutorialModalProps {
  portraits: Partial<Record<CharacterId, string>>;
  onClose: () => void;
}

interface SlideMeta {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  points: { icon: string; label?: string; text: string; tone?: 'normal' | 'merit' | 'demerit' }[];
}

const SLIDES: SlideMeta[] = [
  {
    id: 'goal',
    badge: '1 / 6・もくひょう',
    title: '👑 4コマぜんぶゴールで上がり！',
    subtitle: '自分のコマ4つを1周させて、ゴールゾーンの奥から詰めよう',
    points: [
      {
        icon: '🎯',
        text: '自分のコマ4つすべてを盤面1周させて、自分の色のゴールゾーン（4マス）に奥から順番に入れると上がり！',
      },
      {
        icon: '🚧',
        text: 'ゴールゾーンに未ゴールのコマを残すと、後続のコマは追い越せず1つ手前で止まるペナルティがあるよ！',
      },
    ],
  },
  {
    id: 'deploy',
    badge: '2 / 6・しゅつげき',
    title: '🚀 5か6が出ると待機エリアから出撃！',
    subtitle: 'まずは待機エリアから Start マスへ飛び出そう',
    points: [
      {
        icon: '🎲',
        text: 'サイコロで「5」または「6」が出ると、待機エリアのコマを Start マスに出撃できるよ！',
      },
      {
        icon: '✨',
        text: 'サイコロを複数個振るときは、どれか1個でも「5」か「6」が出れば出撃できるよ！',
      },
    ],
  },
  {
    id: 'extra',
    badge: '3 / 6・おかわり',
    title: '🔥 6やゾロ目でもう1回ふれる！',
    subtitle: '連続でおかわりして一気にリードを広げよう',
    points: [
      {
        icon: '⚅',
        text: 'サイコロが1個のときは「6」が出るともう1回振れるよ（連続回数に上限なし！）。',
      },
      {
        icon: '🎯',
        text: 'グループなどで2〜4個同時に振るときは、すべて同じ数字（ゾロ目）が出るとおかわりになるよ！',
      },
    ],
  },
  {
    id: 'capture',
    badge: '4 / 6・はじきとばし',
    title: '💥 相手のコマと同じマスで弾き飛ばす！',
    subtitle: 'ライバルのコマを待機エリアへ追い返そう',
    points: [
      {
        icon: '⚡',
        text: '相手のコマが止まっているマスにピッタリ止まると、相手のコマを待機エリアへ弾き飛ばせるよ！',
      },
      {
        icon: '🛡️',
        text: '自分の色のゴールゾーン内に入れば、相手からはもう狙われない安全地帯だよ！',
      },
    ],
  },
  {
    id: 'group',
    badge: '5 / 6・グループ移動',
    title: '🚃 グループの条件とメリット・デメリット',
    subtitle: 'デフォルトON！仲間を集めて一列で大進撃（ハイリスク・ハイリターン）',
    points: [
      {
        icon: '🔔',
        label: '条件',
        text: '同じマスに自分のコマが2〜4個重なるとグループ化！先頭の後ろに他のコマが1列でついて動くよ。',
      },
      {
        icon: '✨',
        label: 'メリット',
        tone: 'merit',
        text: 'グループのコマ数分（最大4個）のサイコロを同時に振れる！グループの誰かが敵に当たれば相手を弾ける！',
      },
      {
        icon: '⚠️',
        label: 'デメリット',
        tone: 'demerit',
        text: 'グループのどれか1コマでも相手に当てられると、グループ全員がまとめて待機エリアへ戻されるよ！',
      },
    ],
  },
  {
    id: 'score',
    badge: '6 / 6・スコアと操作',
    title: '🏆 順位ごとの★スコアで総合優勝！',
    subtitle: 'デフォルト5回戦の累計★がいちばん多いキャラの勝ち',
    points: [
      {
        icon: '⭐',
        text: '1回戦ごとに 1位＝★3個・2位＝★2個・3位＝★1個 を獲得！★5個分は大きな★で表示されるよ。',
      },
      {
        icon: '👆',
        text: '自分の番は盤面のサイコロを長押し→スワイプで勢いよく転がせるよ（盤面の縁タップで振動あそびも！）。',
      },
    ],
  },
];

const DIE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

function MiniToken({
  portrait,
  emoji,
  color,
  size = 42,
  grouped = false,
  flagRank,
  className = '',
  style,
}: {
  portrait?: string;
  emoji: string;
  color: string;
  size?: number;
  grouped?: boolean;
  flagRank?: number;
  className?: string;
  style?: React.CSSProperties;
}) {
  return (
    <div
      className={`tut-token ${grouped ? 'is-grouped' : ''} ${className}`}
      style={{
        width: size,
        height: size,
        ['--tok-color' as string]: color,
        ...style,
      }}
    >
      {flagRank !== undefined && (
        <div className="tut-mini-flag" aria-label={`${flagRank}位`}>
          <span>{flagRank}</span>
        </div>
      )}
      {portrait ? (
        <img src={portrait} alt="" style={{ width: '92%', height: '92%', objectFit: 'contain' }} />
      ) : (
        <span style={{ fontSize: Math.round(size * 0.56) }}>{emoji}</span>
      )}
    </div>
  );
}

export const TutorialModal: React.FC<TutorialModalProps> = ({ portraits, onClose }) => {
  const [step, setStep] = useState(0);
  const [beat, setBeat] = useState(0);
  const [groupSubMode, setGroupSubMode] = useState<'form' | 'merit' | 'demerit'>('form');

  // Auto-advance rhythmic demo beats so each rule plays out visually like a live mini-board!
  useEffect(() => {
    setBeat(0);
    const id = setInterval(() => {
      setBeat((b) => (b + 1) % 4);
    }, 1150);
    return () => clearInterval(id);
  }, [step, groupSubMode]);

  // Auto-cycle group sub-modes when user stays on Slide 5
  useEffect(() => {
    if (step !== 4) {
      setGroupSubMode('form');
      return;
    }
    const order: ('form' | 'merit' | 'demerit')[] = ['form', 'merit', 'demerit'];
    const id = setInterval(() => {
      setGroupSubMode((prev) => order[(order.indexOf(prev) + 1) % order.length]);
    }, 4600);
    return () => clearInterval(id);
  }, [step]);

  // Close cleanly on Escape key
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') setStep((s) => Math.min(SLIDES.length - 1, s + 1));
      else if (e.key === 'ArrowLeft') setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const goStep = (next: number) => {
    const clamped = Math.max(0, Math.min(SLIDES.length - 1, next));
    setStep(clamped);
    setBeat(0);
    voiceEngine.unlock();
    voiceEngine.playWoodTap(0, 0.45, 1.3);
  };

  const replayDemo = () => {
    setBeat(0);
    voiceEngine.unlock();
    voiceEngine.playWoodTap(0, 0.4, 1.4);
  };

  const meta = SLIDES[step];
  const catImg = portraits.cat;
  const frogImg = portraits.frog;
  const chiImg = portraits.chihuahua;
  const rabImg = portraits.rabbit;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tutorial-modal-title"
      onClick={onClose}
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(46, 30, 16, 0.58)',
        backdropFilter: 'blur(3px)',
        padding: 12,
        zIndex: 58,
      }}
    >
      <div
        className="wood-panel tut-modal-card animate-pop-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div className="tut-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
            <span className="tut-step-pill">
              <BookOpen size={13} />
              {meta.badge}
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              onClick={replayDemo}
              className="pill-btn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                padding: '4px 9px',
                borderRadius: 10,
                fontSize: 11,
                fontWeight: 800,
              }}
              title="このデモを最初から再生"
            >
              <RotateCcw size={12} />
              もう1回
            </button>
            <button
              onClick={onClose}
              className="pill-btn"
              aria-label="チュートリアルを閉じる"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                width: 30,
                height: 30,
                borderRadius: 10,
                padding: 0,
              }}
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Title */}
        <h2 id="tutorial-modal-title" className="tut-title">
          {meta.title}
        </h2>
        <div className="tut-subtitle">{meta.subtitle}</div>

        {/* ============================================================ */}
        {/* ANIMATED MINI-BOARD VISUAL DEMO STAGE                        */}
        {/* ============================================================ */}
        <div className="tut-stage">
          {/* SLIDE 1: 4 PINS GOAL -> WIN */}
          {step === 0 && (
            <div className="tut-scene-goal">
              <div className="tut-track-row">
                {/* Outer entry cell */}
                <div className="tut-cell">
                  <span className="tut-cell-caption">外周</span>
                </div>
                <span className="tut-arrow-sep">→</span>
                {/* 4 colored goal slots (slot 1 front -> slot 4 deepest) */}
                {[1, 2, 3, 4].map((slot) => (
                  <div
                    key={slot}
                    className={`tut-cell is-goal ${slot === 4 ? 'is-deepest' : ''}`}
                    style={{ ['--cell-accent' as string]: '#D62828' }}
                  >
                    <span className="tut-cell-caption">{slot === 4 ? '奥①' : slot === 3 ? '②' : slot === 2 ? '③' : '④'}</span>
                  </div>
                ))}
              </div>

              {/* 3 already-finished tokens in slots 4, 3, 2 */}
              <div className="tut-goal-tokens-layer">
                <MiniToken portrait={catImg} emoji="🐱" color="#D62828" size={40} flagRank={beat >= 2 ? 1 : undefined} style={{ left: '84%', top: '42%' }} />
                <MiniToken portrait={catImg} emoji="🐱" color="#D62828" size={40} style={{ left: '67%', top: '42%' }} />
                <MiniToken portrait={catImg} emoji="🐱" color="#D62828" size={40} style={{ left: '50%', top: '42%' }} />
                {/* 4th token hops from outer cell -> final 4th goal slot! */}
                <MiniToken
                  portrait={catImg}
                  emoji="🐱"
                  color="#D62828"
                  size={42}
                  className={beat === 1 ? 'tut-hop-arc' : ''}
                  style={{
                    left: beat === 0 ? '11%' : '33%',
                    top: beat === 1 ? '26%' : '42%',
                    transition: 'left 0.45s cubic-bezier(0.22, 1, 0.36, 1), top 0.35s ease',
                  }}
                />
              </div>

              <div className={`tut-stage-banner ${beat >= 2 ? 'is-celebrate' : ''}`}>
                {beat === 0 && 'あと1コマで全員ゴール…！'}
                {beat === 1 && '🐾 4コマ目がゴールゾーンへ！'}
                {beat >= 2 && '🎊 4コマゴールで上がり！👑 1位の旗ゲット！'}
              </div>
            </div>
          )}

          {/* SLIDE 2: DEPLOY ON 5 OR 6 */}
          {step === 1 && (
            <div className="tut-scene-deploy">
              <div className="tut-deploy-layout">
                {/* Waiting yard */}
                <div className="tut-yard-box" style={{ borderColor: '#D62828', background: 'rgba(214, 40, 40, 0.14)' }}>
                  <div className="tut-yard-label">待機エリア</div>
                  <div style={{ display: 'flex', gap: 6, justifyContent: 'center', marginTop: 4 }}>
                    <MiniToken portrait={catImg} emoji="🐱" color="#D62828" size={34} />
                    <MiniToken
                      portrait={catImg}
                      emoji="🐱"
                      color="#D62828"
                      size={36}
                      style={{
                        opacity: beat >= 2 ? 0.18 : 1,
                        transform: beat === 1 ? 'scale(1.12)' : 'scale(1)',
                        transition: 'all 0.3s ease',
                      }}
                    />
                  </div>
                </div>

                {/* Animated wooden die */}
                <div className="tut-die-column">
                  <div className={`tut-die-cube ${beat === 0 ? 'is-fail' : 'is-success'}`}>
                    {beat === 0 ? DIE_FACES[2] : beat === 1 ? DIE_FACES[4] : DIE_FACES[5]}
                  </div>
                  <span
                    className="tut-die-tag"
                    style={{
                      background: beat === 0 ? '#8E7358' : '#D96B16',
                    }}
                  >
                    {beat === 0 ? '3 → 待機中' : beat === 1 ? '5 → 出撃OK!' : '6 → 出撃OK!'}
                  </span>
                </div>

                {/* Start circle on track */}
                <div className="tut-start-zone">
                  <div className={`tut-cell is-start ${beat >= 2 ? 'is-lit' : ''}`}>
                    <span className="tut-start-text">Start →</span>
                    {beat >= 2 && (
                      <MiniToken
                        portrait={catImg}
                        emoji="🐱"
                        color="#D62828"
                        size={42}
                        className="animate-pop-in"
                        style={{ position: 'absolute', left: '50%', top: '44%' }}
                      />
                    )}
                  </div>
                </div>
              </div>

              <div className={`tut-stage-banner ${beat >= 2 ? 'is-celebrate' : ''}`}>
                {beat === 0 && '「3」ではまだ待機エリアから出られないよ'}
                {beat === 1 && '✨ 「5」や「6」が出たら出撃チャンス！'}
                {beat >= 2 && '🚀 Start マスへ元気に出撃！！'}
              </div>
            </div>
          )}

          {/* SLIDE 3: EXTRA ROLL ON 6 OR DOUBLES */}
          {step === 2 && (
            <div className="tut-scene-extra">
              <div className="tut-extra-grid">
                {/* 1-die rule */}
                <div className={`tut-extra-box ${beat % 2 === 0 ? 'is-active' : ''}`}>
                  <div className="tut-extra-head">サイコロ 1個</div>
                  <div className="tut-dice-row">
                    <span className="tut-die-cube is-success">{DIE_FACES[5]}</span>
                  </div>
                  <div className="tut-extra-res is-ok">🔥 6でおかわり！</div>
                </div>

                {/* Multi-dice rule */}
                <div className={`tut-extra-box ${beat % 2 === 1 ? 'is-active' : ''}`}>
                  <div className="tut-extra-head">サイコロ 複数（グループ時）</div>
                  <div className="tut-dice-row">
                    <span className={`tut-die-cube ${beat >= 2 ? 'is-success' : 'is-fail'}`}>
                      {beat >= 2 ? DIE_FACES[2] : DIE_FACES[3]}
                    </span>
                    <span className={`tut-die-cube ${beat >= 2 ? 'is-success' : 'is-fail'}`}>
                      {beat >= 2 ? DIE_FACES[2] : DIE_FACES[5]}
                    </span>
                  </div>
                  <div className={`tut-extra-res ${beat >= 2 ? 'is-ok' : 'is-ng'}`}>
                    {beat >= 2 ? '🔥 ゾロ目でおかわり！' : '4と6 → 交代'}
                  </div>
                </div>
              </div>

              <div className="tut-stage-banner is-celebrate">
                {beat < 2
                  ? '1個なら「6」、複数なら「全部おなじ数字（ゾロ目）」！'
                  : '🔥 もう1回サイコロを振れるよ（連続上限なし）！'}
              </div>
            </div>
          )}

          {/* SLIDE 4: CAPTURE OPPONENT */}
          {step === 3 && (
            <div className="tut-scene-capture">
              <div className="tut-track-row" style={{ marginTop: 18 }}>
                {[1, 2, 3, 4].map((c) => (
                  <div key={c} className={`tut-cell ${c === 3 && beat === 2 ? 'is-impact' : ''}`} />
                ))}
              </div>

              {/* Attacker (Matarou) hops 1 -> 2 -> 3 */}
              <MiniToken
                portrait={catImg}
                emoji="🐱"
                color="#D62828"
                size={42}
                style={{
                  position: 'absolute',
                  left: beat === 0 ? '21%' : beat === 1 ? '41%' : '60%',
                  top: beat === 1 ? '32%' : '45%',
                  transition: 'left 0.42s cubic-bezier(0.22, 1, 0.36, 1), top 0.25s ease',
                  zIndex: 3,
                }}
              />

              {/* Victim (Kerorin) sits at cell 3, then flies back to waiting yard! */}
              <MiniToken
                portrait={frogImg}
                emoji="🐸"
                color="#E5A808"
                size={40}
                style={{
                  position: 'absolute',
                  left: beat <= 1 ? '60%' : beat === 2 ? '78%' : '88%',
                  top: beat <= 1 ? '45%' : beat === 2 ? '16%' : '42%',
                  transform:
                    beat === 2
                      ? 'translate(-50%, -50%) rotate(220deg) scale(0.92)'
                      : beat === 3
                      ? 'translate(-50%, -50%) scale(0.82)'
                      : 'translate(-50%, -50%)',
                  transition: 'all 0.48s cubic-bezier(0.22, 1, 0.36, 1)',
                  zIndex: 2,
                }}
              />

              {beat === 2 && <div className="tut-impact-burst">💥 ヒャッハー！！</div>}
              <div className="tut-mini-home-tag">🏠 待機へ</div>

              <div className={`tut-stage-banner ${beat >= 2 ? 'is-celebrate' : ''}`}>
                {beat === 0 && 'ケロりんが2マス先にいるよ…'}
                {beat === 1 && '🐾 同じマスめがけてジャンプ！'}
                {beat === 2 && '💥 衝突！ケロりんを弾き飛ばしたっ！'}
                {beat === 3 && '🐸 弾かれたコマは待機エリアからやり直し！'}
              </div>
            </div>
          )}

          {/* SLIDE 5: GROUP MODE (CONDITION + MERIT + DEMERIT) */}
          {step === 4 && (
            <div className="tut-scene-group">
              {/* Sub-mode switcher pills */}
              <div className="tut-subtabs">
                <button
                  onClick={() => {
                    setGroupSubMode('form');
                    setBeat(0);
                  }}
                  className={`pill-btn ${groupSubMode === 'form' ? 'active' : ''}`}
                  style={{ padding: '3px 9px', borderRadius: 999, fontSize: 10.5, fontWeight: 900 }}
                >
                  ① 結成・移動
                </button>
                <button
                  onClick={() => {
                    setGroupSubMode('merit');
                    setBeat(0);
                  }}
                  className={`pill-btn ${groupSubMode === 'merit' ? 'active' : ''}`}
                  style={{ padding: '3px 9px', borderRadius: 999, fontSize: 10.5, fontWeight: 900 }}
                >
                  ② ✨ メリット
                </button>
                <button
                  onClick={() => {
                    setGroupSubMode('demerit');
                    setBeat(0);
                  }}
                  className={`pill-btn ${groupSubMode === 'demerit' ? 'active' : ''}`}
                  style={{ padding: '3px 9px', borderRadius: 999, fontSize: 10.5, fontWeight: 900 }}
                >
                  ③ ⚠️ デメリット
                </button>
              </div>

              {groupSubMode === 'form' && (
                <div className="tut-group-demo-body">
                  <div className="tut-track-row" style={{ marginTop: 6 }}>
                    {[1, 2, 3, 4].map((c) => (
                      <div key={c} className="tut-cell" />
                    ))}
                  </div>
                  {/* Connecting glowing link bar once grouped */}
                  {beat >= 1 && (
                    <div
                      className="tut-group-bar"
                      style={{
                        left: beat === 1 ? '39%' : '59%',
                        width: beat === 1 ? '6%' : '20%',
                      }}
                    />
                  )}
                  <MiniToken
                    portrait={catImg}
                    emoji="🐱"
                    color="#D62828"
                    size={38}
                    grouped={beat >= 1}
                    style={{
                      position: 'absolute',
                      left: beat === 0 ? '21%' : beat === 1 ? '41%' : '79%',
                      top: '50%',
                      transition: 'left 0.45s cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                  />
                  <MiniToken
                    portrait={catImg}
                    emoji="🐱"
                    color="#D62828"
                    size={38}
                    grouped={beat >= 1}
                    style={{
                      position: 'absolute',
                      left: beat <= 1 ? '41%' : '59%',
                      top: beat === 1 ? '56%' : '50%',
                      transition: 'left 0.45s cubic-bezier(0.22, 1, 0.36, 1), top 0.3s ease',
                    }}
                  />
                  <div className={`tut-stage-banner ${beat >= 1 ? 'is-celebrate' : ''}`}>
                    {beat === 0 && '同じマスに自分のコマが重なると…'}
                    {beat === 1 && '🔔 グループ結成！太いリングと線で連結！'}
                    {beat >= 2 && '🚃 先頭に続いて1列になって一緒に進むよ！'}
                  </div>
                </div>
              )}

              {groupSubMode === 'merit' && (
                <div className="tut-group-demo-body">
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 14, marginTop: 8 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 4, position: 'relative' }}>
                      <div
                        style={{
                          position: 'absolute',
                          left: 16,
                          right: 16,
                          top: '50%',
                          height: 6,
                          borderRadius: 99,
                          background: '#D62828',
                          transform: 'translateY(-50%)',
                          opacity: 0.85,
                        }}
                      />
                      <MiniToken portrait={catImg} emoji="🐱" color="#D62828" size={34} grouped style={{ position: 'relative', transform: 'none' }} />
                      <MiniToken portrait={catImg} emoji="🐱" color="#D62828" size={34} grouped style={{ position: 'relative', transform: 'none' }} />
                      <MiniToken portrait={catImg} emoji="🐱" color="#D62828" size={34} grouped style={{ position: 'relative', transform: 'none' }} />
                    </div>
                    <span style={{ fontSize: 18, fontWeight: 900, color: '#B96114' }}>⇒</span>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <span className="tut-die-cube is-success" style={{ width: 34, height: 34, fontSize: 22 }}>{DIE_FACES[(beat + 2) % 6]}</span>
                      <span className="tut-die-cube is-success" style={{ width: 34, height: 34, fontSize: 22 }}>{DIE_FACES[(beat + 4) % 6]}</span>
                      <span className="tut-die-cube is-success" style={{ width: 34, height: 34, fontSize: 22 }}>{DIE_FACES[(beat + 5) % 6]}</span>
                    </div>
                  </div>
                  <div className="tut-stage-banner is-celebrate">
                    ✨ 3人グループならサイコロ3個同時振り！一気に大進撃！
                  </div>
                </div>
              )}

              {groupSubMode === 'demerit' && (
                <div className="tut-group-demo-body">
                  <div className="tut-track-row" style={{ marginTop: 6 }}>
                    {[1, 2, 3, 4].map((c) => (
                      <div key={c} className={`tut-cell ${c === 2 && beat >= 2 ? 'is-impact' : ''}`} />
                    ))}
                  </div>
                  {/* Opponent Kerorin hits 1 member of the 3-pin group! */}
                  <MiniToken
                    portrait={frogImg}
                    emoji="🐸"
                    color="#E5A808"
                    size={38}
                    style={{
                      position: 'absolute',
                      left: beat === 0 ? '18%' : '41%',
                      top: '50%',
                      transition: 'left 0.38s ease',
                      zIndex: 4,
                    }}
                  />
                  {/* All 3 Matarou group pins get wiped together! */}
                  {[0, 1, 2].map((gi) => (
                    <MiniToken
                      key={gi}
                      portrait={catImg}
                      emoji="🐱"
                      color="#D62828"
                      size={34}
                      grouped={beat < 2}
                      style={{
                        position: 'absolute',
                        left: beat < 2 ? `${41 + gi * 18}%` : `${74 + gi * 8}%`,
                        top: beat < 2 ? '50%' : beat === 2 ? '18%' : '36%',
                        transform:
                          beat >= 2
                            ? `translate(-50%, -50%) rotate(${180 + gi * 40}deg) scale(0.8)`
                            : 'translate(-50%, -50%)',
                        transition: 'all 0.45s cubic-bezier(0.22, 1, 0.36, 1)',
                        zIndex: 2,
                      }}
                    />
                  ))}
                  {beat >= 2 && <div className="tut-impact-burst">💥 全員まとめて待機へ！</div>}
                  <div className="tut-stage-banner" style={{ background: '#FDE8E8', borderColor: '#E03131', color: '#8A1C1C' }}>
                    {beat < 2
                      ? '⚠️ 敵がグループの1コマに当たると…'
                      : '😱 グループ全員まとめて待機エリアへ弾き飛ばされる！'}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SLIDE 6: SCORE & STARS */}
          {step === 5 && (
            <div className="tut-scene-score">
              <div className="tut-podium-row">
                {[
                  { rank: '1位', medal: '🥇', img: catImg, emoji: '🐱', color: '#D62828', stars: '★★★', pts: '+3★', active: beat >= 0 },
                  { rank: '2位', medal: '🥈', img: frogImg, emoji: '🐸', color: '#E5A808', stars: '★★', pts: '+2★', active: beat >= 1 },
                  { rank: '3位', medal: '🥉', img: chiImg, emoji: '🐶', color: '#2B7A3B', stars: '★', pts: '+1★', active: beat >= 2 },
                  { rank: '4位', medal: '4', img: rabImg, emoji: '🐰', color: '#5D9CEC', stars: '☆0', pts: '0★', active: beat >= 3 },
                ].map((row) => (
                  <div
                    key={row.rank}
                    className={`tut-podium-card ${row.active ? 'is-shown' : ''}`}
                    style={{ borderColor: row.color }}
                  >
                    <div style={{ fontSize: 13, fontWeight: 900 }}>{row.medal} {row.rank}</div>
                    <MiniToken
                      portrait={row.img}
                      emoji={row.emoji}
                      color={row.color}
                      size={36}
                      style={{ position: 'relative', transform: 'none', margin: '3px auto' }}
                    />
                    <div style={{ fontSize: 12.5, fontWeight: 900, color: row.pts === '0★' ? '#9E8568' : '#E09200' }}>
                      {row.stars}
                    </div>
                    <div style={{ fontSize: 10, fontWeight: 800, color: '#6E5035' }}>{row.pts}</div>
                  </div>
                ))}
              </div>
              <div className="tut-stage-banner is-celebrate">
                ★★★★★（5個）＝ <span className="win-star-big" style={{ fontSize: 18 }}>★</span> 大きな★で表示！5回戦で総合優勝をきめよう！
              </div>
            </div>
          )}
        </div>

        {/* Rule Bullet Points */}
        <div className="tut-points-list">
          {meta.points.map((pt, idx) => (
            <div
              key={idx}
              className={`tut-point-item ${
                pt.tone === 'merit' ? 'is-merit' : pt.tone === 'demerit' ? 'is-demerit' : ''
              }`}
            >
              <span className="tut-point-icon">{pt.icon}</span>
              <div style={{ flex: 1, lineHeight: 1.45 }}>
                {pt.label && <strong style={{ marginRight: 5 }}>【{pt.label}】</strong>}
                <span>{pt.text}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Step Indicator Dots */}
        <div className="tut-dots">
          {SLIDES.map((s, idx) => (
            <button
              key={s.id}
              onClick={() => goStep(idx)}
              className={`tut-dot ${idx === step ? 'active' : ''}`}
              aria-label={`ステップ ${idx + 1}: ${s.title}`}
            />
          ))}
        </div>

        {/* Navigation Footer */}
        <div className="tut-footer">
          <button
            onClick={() => goStep(step - 1)}
            disabled={step === 0}
            className="pill-btn"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: '9px 14px',
              borderRadius: 13,
              fontSize: 12.5,
              fontWeight: 800,
              opacity: step === 0 ? 0.45 : 1,
            }}
          >
            <ChevronLeft size={15} />
            まえへ
          </button>

          {step < SLIDES.length - 1 ? (
            <button
              onClick={() => goStep(step + 1)}
              className="wood-btn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                padding: '10px 22px',
                borderRadius: 14,
                fontSize: 13.5,
                fontWeight: 900,
              }}
            >
              つぎへ
              <ChevronRight size={16} />
            </button>
          ) : (
            <button
              onClick={onClose}
              className="wood-btn"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '10px 22px',
                borderRadius: 14,
                fontSize: 13.5,
                fontWeight: 900,
              }}
            >
              <Play size={15} />
              わかった！あそぶ
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
