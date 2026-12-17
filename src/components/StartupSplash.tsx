import React, { useMemo } from 'react';
import { CHARACTERS, CharacterDef, CharacterId } from '../data/characters';

function pickRandomFour(list: CharacterDef[]): CharacterDef[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, 4);
}

/**
 * Handcrafted cute chibi SVG illustrations for all 16 Animaludo characters
 * so the Startup Splash renders immediately at frame 0 before 3D GLBs finish loading!
 */
const SplashAnimalSvg: React.FC<{ id: CharacterId; ringHex: string }> = ({ id, ringHex }) => {
  const outline = '#4A3423';
  return (
    <svg
      viewBox="0 0 100 108"
      style={{
        width: '100%',
        height: '100%',
        display: 'block',
        overflow: 'visible',
        filter: 'drop-shadow(0 4px 4px rgba(74, 52, 35, 0.18))',
      }}
    >
      {/* Cute wooden-toy pin pedestal base with team color ring */}
      <ellipse cx="50" cy="96" rx="22" ry="7.5" fill={ringHex} stroke={outline} strokeWidth="2.6" />
      <path
        d="M34 94 C35 76, 65 76, 66 94 Z"
        fill="#FFFBF3"
        stroke={outline}
        strokeWidth="2.6"
        strokeLinejoin="round"
      />
      <ellipse cx="50" cy="93.5" rx="17" ry="4.5" fill="none" stroke={ringHex} strokeWidth="3.2" />

      {id === 'cat' && (
        <g>
          {/* またろう: Scottish Fold with half-folded dark gray-black ears, cap, whiskers & red collar bell */}
          <path d="M22 44 C17 30, 26 24, 35 32 Z" fill="#464446" stroke={outline} strokeWidth="2.4" strokeLinejoin="round" />
          <path d="M78 44 C83 30, 74 24, 65 32 Z" fill="#464446" stroke={outline} strokeWidth="2.4" strokeLinejoin="round" />
          <ellipse cx="50" cy="54" rx="29" ry="26" fill="#FFFDF9" stroke={outline} strokeWidth="2.6" />
          {/* Dark gray-black hachiware forehead cap */}
          <path
            d="M22 47 C23 28, 77 28, 78 47 C71 42, 60 36, 50 41 C40 36, 29 42, 22 47 Z"
            fill="#464446"
          />
          {/* Big bright eyes */}
          <circle cx="38" cy="55" r="5.3" fill="#2A2018" />
          <circle cx="62" cy="55" r="5.3" fill="#2A2018" />
          <circle cx="36.2" cy="53.1" r="1.9" fill="#FFFFFF" />
          <circle cx="60.2" cy="53.1" r="1.9" fill="#FFFFFF" />
          {/* Rosy cheeks, pink nose & smile */}
          <ellipse cx="30" cy="62" rx="4.8" ry="3.1" fill="#FFA6B8" opacity="0.72" />
          <ellipse cx="70" cy="62" rx="4.8" ry="3.1" fill="#FFA6B8" opacity="0.72" />
          <polygon points="47,60 53,60 50,64" fill="#F28FA4" />
          <path d="M44 65 Q47 69 50 65 Q53 69 56 65" fill="none" stroke={outline} strokeWidth="2.2" strokeLinecap="round" />
          {/* Whiskers */}
          <g stroke={outline} strokeWidth="1.9" strokeLinecap="round">
            <line x1="16" y1="57" x2="26" y2="59" />
            <line x1="15" y1="63" x2="26" y2="63" />
            <line x1="84" y1="57" x2="74" y2="59" />
            <line x1="85" y1="63" x2="74" y2="63" />
          </g>
          {/* Red collar + gold bell */}
          <path d="M34 78 Q50 84 66 78" fill="none" stroke="#E04B4B" strokeWidth="4.2" strokeLinecap="round" />
          <circle cx="50" cy="83" r="4.6" fill="#F6C83A" stroke={outline} strokeWidth="1.8" />
        </g>
      )}

      {id === 'panda' && (
        <g>
          {/* ぱんにゃ: Cute round panda with tilted oval patches & pink cheeks */}
          <circle cx="27" cy="30" r="10.5" fill="#46423D" stroke={outline} strokeWidth="2.4" />
          <circle cx="73" cy="30" r="10.5" fill="#46423D" stroke={outline} strokeWidth="2.4" />
          <ellipse cx="50" cy="54" rx="29" ry="26" fill="#FFFDF6" stroke={outline} strokeWidth="2.6" />
          <ellipse cx="38" cy="54" rx="8.2" ry="6.2" transform="rotate(-18 38 54)" fill="#46423D" />
          <ellipse cx="62" cy="54" rx="8.2" ry="6.2" transform="rotate(18 62 54)" fill="#46423D" />
          <circle cx="38.5" cy="53.5" r="3.2" fill="#1D1916" />
          <circle cx="61.5" cy="53.5" r="3.2" fill="#1D1916" />
          <circle cx="37.4" cy="52" r="1.4" fill="#FFFFFF" />
          <circle cx="60.4" cy="52" r="1.4" fill="#FFFFFF" />
          <ellipse cx="29" cy="63" rx="5.2" ry="3.4" fill="#FFB3C1" opacity="0.8" />
          <ellipse cx="71" cy="63" rx="5.2" ry="3.4" fill="#FFB3C1" opacity="0.8" />
          <ellipse cx="50" cy="61" rx="4.2" ry="3" fill="#46423D" />
          <path d="M44 65.5 Q47 69.5 50 65.5 Q53 69.5 56 65.5" fill="none" stroke="#46423D" strokeWidth="2.3" strokeLinecap="round" />
        </g>
      )}

      {id === 'sheep' && (
        <g>
          {/* メエてる: Fluffy wool puff + side-curled golden horns + sweet cream face */}
          {/* Curled golden horns slightly above ears */}
          <path d="M24 38 C13 28, 17 16, 29 22 C33 24, 32 31, 27 31" fill="#F9C96E" stroke={outline} strokeWidth="2.4" strokeLinecap="round" />
          <path d="M76 38 C87 28, 83 16, 71 22 C67 24, 68 31, 73 31" fill="#F9C96E" stroke={outline} strokeWidth="2.4" strokeLinecap="round" />
          {/* Side ears */}
          <ellipse cx="18" cy="49" rx="9" ry="5" transform="rotate(-14 18 49)" fill="#FFFDF8" stroke={outline} strokeWidth="2.2" />
          <ellipse cx="82" cy="49" rx="9" ry="5" transform="rotate(14 82 49)" fill="#FFFDF8" stroke={outline} strokeWidth="2.2" />
          <ellipse cx="18" cy="49.5" rx="5.2" ry="2.4" transform="rotate(-14 18 49.5)" fill="#FFB3C6" />
          <ellipse cx="82" cy="49.5" rx="5.2" ry="2.4" transform="rotate(14 82 49.5)" fill="#FFB3C6" />
          {/* Fluffy cloud wool */}
          <g fill="#FFFDF8" stroke={outline} strokeWidth="2.4">
            <circle cx="50" cy="28" r="13" />
            <circle cx="34" cy="34" r="12" />
            <circle cx="66" cy="34" r="12" />
            <circle cx="27" cy="52" r="12" />
            <circle cx="73" cy="52" r="12" />
            <circle cx="34" cy="69" r="12" />
            <circle cx="66" cy="69" r="12" />
            <circle cx="50" cy="73" r="13" />
          </g>
          {/* Inner cream face */}
          <ellipse cx="50" cy="56" rx="21" ry="18" fill="#FFF4E0" stroke={outline} strokeWidth="2.2" />
          <circle cx="41" cy="55" r="3.8" fill="#3B2618" />
          <circle cx="59" cy="55" r="3.8" fill="#3B2618" />
          <circle cx="39.8" cy="53.6" r="1.4" fill="#FFFFFF" />
          <circle cx="57.8" cy="53.6" r="1.4" fill="#FFFFFF" />
          <ellipse cx="34.5" cy="61" rx="4.2" ry="2.8" fill="#FFA6B8" opacity="0.78" />
          <ellipse cx="65.5" cy="61" rx="4.2" ry="2.8" fill="#FFA6B8" opacity="0.78" />
          <path d="M45 62 Q47.5 65.5 50 62 Q52.5 65.5 55 62" fill="none" stroke="#3B2618" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )}

      {id === 'frog' && (
        <g>
          {/* ケロりん: Cheerful green frog with big perched eyes */}
          <circle cx="33" cy="32" r="12" fill="#6CD18D" stroke={outline} strokeWidth="2.5" />
          <circle cx="67" cy="32" r="12" fill="#6CD18D" stroke={outline} strokeWidth="2.5" />
          <ellipse cx="50" cy="57" rx="30" ry="24" fill="#6CD18D" stroke={outline} strokeWidth="2.6" />
          <ellipse cx="50" cy="67" rx="20" ry="11" fill="#DDF9DE" />
          <circle cx="33" cy="32" r="7.5" fill="#FFFFFF" stroke={outline} strokeWidth="2" />
          <circle cx="67" cy="32" r="7.5" fill="#FFFFFF" stroke={outline} strokeWidth="2" />
          <circle cx="33.5" cy="32" r="4.2" fill="#231D17" />
          <circle cx="66.5" cy="32" r="4.2" fill="#231D17" />
          <circle cx="32" cy="30.2" r="1.6" fill="#FFFFFF" />
          <circle cx="65" cy="30.2" r="1.6" fill="#FFFFFF" />
          <ellipse cx="29" cy="57" rx="5.2" ry="3.2" fill="#FF9EB5" opacity="0.78" />
          <ellipse cx="71" cy="57" rx="5.2" ry="3.2" fill="#FF9EB5" opacity="0.78" />
          <path d="M36 58 Q50 69 64 58" fill="none" stroke={outline} strokeWidth="2.6" strokeLinecap="round" />
        </g>
      )}

      {id === 'rabbit' && (
        <g>
          {/* うさみ: Soft pink-white bunny with tall pink-lined ears */}
          <ellipse cx="36" cy="22" rx="8.5" ry="20" transform="rotate(-10 36 22)" fill="#FFF9FB" stroke={outline} strokeWidth="2.5" />
          <ellipse cx="64" cy="22" rx="8.5" ry="20" transform="rotate(10 64 22)" fill="#FFF9FB" stroke={outline} strokeWidth="2.5" />
          <ellipse cx="36" cy="23" rx="4.4" ry="13.5" transform="rotate(-10 36 23)" fill="#FFB3CC" />
          <ellipse cx="64" cy="23" rx="4.4" ry="13.5" transform="rotate(10 64 23)" fill="#FFB3CC" />
          <ellipse cx="50" cy="57" rx="28" ry="24" fill="#FFF9FB" stroke={outline} strokeWidth="2.6" />
          <circle cx="39" cy="55" r="4.5" fill="#2E2018" />
          <circle cx="61" cy="55" r="4.5" fill="#2E2018" />
          <circle cx="37.6" cy="53.4" r="1.6" fill="#FFFFFF" />
          <circle cx="59.6" cy="53.4" r="1.6" fill="#FFFFFF" />
          <ellipse cx="30" cy="62" rx="5" ry="3.2" fill="#FFA6C1" opacity="0.82" />
          <ellipse cx="70" cy="62" rx="5" ry="3.2" fill="#FFA6C1" opacity="0.82" />
          <ellipse cx="50" cy="60.5" rx="3.2" ry="2.2" fill="#FF85A8" />
          <path d="M45 64 Q47.5 67.5 50 64 Q52.5 67.5 55 64" fill="none" stroke={outline} strokeWidth="2.1" strokeLinecap="round" />
        </g>
      )}

      {id === 'chihuahua' && (
        <g>
          {/* ハッピー: White Chihuahua with large perky pink-lined ears */}
          <path d="M29 44 L11 22 L38 32 Z" fill="#FFFFFF" stroke={outline} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M71 44 L89 22 L62 32 Z" fill="#FFFFFF" stroke={outline} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M28 41 L16 26 L35 34 Z" fill="#FFB3C4" />
          <path d="M72 41 L84 26 L65 34 Z" fill="#FFB3C4" />
          <ellipse cx="50" cy="56" rx="26" ry="23" fill="#FFFFFF" stroke={outline} strokeWidth="2.6" />
          <circle cx="39" cy="54" r="5" fill="#251C16" />
          <circle cx="61" cy="54" r="5" fill="#251C16" />
          <circle cx="37.4" cy="52.2" r="1.9" fill="#FFFFFF" />
          <circle cx="59.4" cy="52.2" r="1.9" fill="#FFFFFF" />
          <ellipse cx="30" cy="61" rx="4.5" ry="2.9" fill="#FFA8BA" opacity="0.75" />
          <ellipse cx="70" cy="61" rx="4.5" ry="2.9" fill="#FFA8BA" opacity="0.75" />
          <ellipse cx="50" cy="60" rx="3.5" ry="2.5" fill="#3B291E" />
          <path d="M45 64 Q47.5 68 50 64 Q52.5 68 55 64" fill="none" stroke={outline} strokeWidth="2.1" strokeLinecap="round" />
        </g>
      )}

      {id === 'dog' && (
        <g>
          {/* しばくん: Tan Shiba Inu with cream cheeks & cute tan eyebrows */}
          <path d="M26 42 L22 20 L40 31 Z" fill="#E39D52" stroke={outline} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M74 42 L78 20 L60 31 Z" fill="#E39D52" stroke={outline} strokeWidth="2.5" strokeLinejoin="round" />
          <ellipse cx="50" cy="55" rx="28" ry="25" fill="#E39D52" stroke={outline} strokeWidth="2.6" />
          <path d="M25 60 C27 48, 42 52, 50 56 C58 52, 73 48, 75 60 C74 74, 62 79, 50 79 C38 79, 26 74, 25 60 Z" fill="#FFF7E6" />
          <ellipse cx="38" cy="45" rx="3.6" ry="2.2" fill="#FFF7E6" />
          <ellipse cx="62" cy="45" rx="3.6" ry="2.2" fill="#FFF7E6" />
          <circle cx="38" cy="53" r="4.4" fill="#2A1D14" />
          <circle cx="62" cy="53" r="4.4" fill="#2A1D14" />
          <circle cx="36.7" cy="51.6" r="1.5" fill="#FFFFFF" />
          <circle cx="60.7" cy="51.6" r="1.5" fill="#FFFFFF" />
          <ellipse cx="50" cy="60" rx="4" ry="2.8" fill="#2A1D14" />
          <path d="M44 64.5 Q47 68.5 50 64.5 Q53 68.5 56 64.5" fill="none" stroke={outline} strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )}

      {id === 'ghost' && (
        <g>
          {/* ゆうくん: Friendly floating pastel ghost */}
          <path
            d="M23 54 C23 26, 77 26, 77 54 L77 80 Q68 72 60 80 Q50 72 40 80 Q32 72 23 80 Z"
            fill="#F6F2FF"
            stroke={outline}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <circle cx="39" cy="52" r="4.6" fill="#2E2542" />
          <circle cx="61" cy="52" r="4.6" fill="#2E2542" />
          <circle cx="37.6" cy="50.4" r="1.7" fill="#FFFFFF" />
          <circle cx="59.6" cy="50.4" r="1.7" fill="#FFFFFF" />
          <ellipse cx="31" cy="59" rx="4.5" ry="2.8" fill="#FFB3D6" opacity="0.78" />
          <ellipse cx="69" cy="59" rx="4.5" ry="2.8" fill="#FFB3D6" opacity="0.78" />
          <ellipse cx="50" cy="60" rx="4.5" ry="5.2" fill="#F08AA6" stroke={outline} strokeWidth="1.9" />
        </g>
      )}

      {id === 'bear' && (
        <g>
          {/* くまぁー: Warm honey-brown bear */}
          <circle cx="27" cy="32" r="10.5" fill="#BD8048" stroke={outline} strokeWidth="2.5" />
          <circle cx="73" cy="32" r="10.5" fill="#BD8048" stroke={outline} strokeWidth="2.5" />
          <circle cx="27" cy="32" r="5" fill="#F0CCA4" />
          <circle cx="73" cy="32" r="5" fill="#F0CCA4" />
          <ellipse cx="50" cy="55" rx="28" ry="25" fill="#BD8048" stroke={outline} strokeWidth="2.6" />
          <ellipse cx="50" cy="63" rx="13" ry="9.5" fill="#F5D9B5" />
          <circle cx="38" cy="52" r="4.2" fill="#2A1C12" />
          <circle cx="62" cy="52" r="4.2" fill="#2A1C12" />
          <circle cx="36.8" cy="50.6" r="1.5" fill="#FFFFFF" />
          <circle cx="60.8" cy="50.6" r="1.5" fill="#FFFFFF" />
          <ellipse cx="50" cy="60" rx="4.2" ry="3" fill="#3B2516" />
          <path d="M45 64.5 Q50 68.5 55 64.5" fill="none" stroke="#3B2516" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )}

      {id === 'shimaenaga' && (
        <g>
          {/* しまえ: Fluffy white snow fairy bird (Shimaenaga) */}
          <ellipse cx="22" cy="62" rx="7" ry="12" transform="rotate(18 22 62)" fill="#DDE7F0" stroke={outline} strokeWidth="2.2" />
          <ellipse cx="78" cy="62" rx="7" ry="12" transform="rotate(-18 78 62)" fill="#DDE7F0" stroke={outline} strokeWidth="2.2" />
          <circle cx="50" cy="54" r="28" fill="#FFFFFF" stroke={outline} strokeWidth="2.6" />
          <circle cx="38" cy="52" r="4.2" fill="#1F1B18" />
          <circle cx="62" cy="52" r="4.2" fill="#1F1B18" />
          <circle cx="36.8" cy="50.6" r="1.5" fill="#FFFFFF" />
          <circle cx="60.8" cy="50.6" r="1.5" fill="#FFFFFF" />
          <ellipse cx="30" cy="59" rx="4.6" ry="2.8" fill="#FFB0C2" opacity="0.72" />
          <ellipse cx="70" cy="59" rx="4.6" ry="2.8" fill="#FFB0C2" opacity="0.72" />
          <polygon points="46,56 54,56 50,62" fill="#322C29" stroke={outline} strokeWidth="1.2" strokeLinejoin="round" />
        </g>
      )}

      {id === 'monkey' && (
        <g>
          {/* うっきー: Cheeky little monkey */}
          <circle cx="20" cy="53" r="9.5" fill="#B56E3E" stroke={outline} strokeWidth="2.4" />
          <circle cx="80" cy="53" r="9.5" fill="#B56E3E" stroke={outline} strokeWidth="2.4" />
          <circle cx="20" cy="53" r="5" fill="#F8D9BA" />
          <circle cx="80" cy="53" r="5" fill="#F8D9BA" />
          <ellipse cx="50" cy="54" rx="27" ry="25" fill="#B56E3E" stroke={outline} strokeWidth="2.6" />
          <path d="M29 53 C29 40, 44 39, 50 47 C56 39, 71 40, 71 53 C72 68, 63 75, 50 75 C37 75, 28 68, 29 53 Z" fill="#F8D9BA" />
          <circle cx="40" cy="52" r="4.2" fill="#2A1B10" />
          <circle cx="60" cy="52" r="4.2" fill="#2A1B10" />
          <circle cx="38.8" cy="50.6" r="1.5" fill="#FFFFFF" />
          <circle cx="58.8" cy="50.6" r="1.5" fill="#FFFFFF" />
          <ellipse cx="32" cy="60" rx="4.2" ry="2.7" fill="#FF9AA8" opacity="0.75" />
          <ellipse cx="68" cy="60" rx="4.2" ry="2.7" fill="#FF9AA8" opacity="0.75" />
          <path d="M42 63 Q50 70 58 63" fill="none" stroke={outline} strokeWidth="2.4" strokeLinecap="round" />
        </g>
      )}

      {id === 'mouse' && (
        <g>
          {/* ちゅうた: Cute gray mouse with big round pink-lined ears */}
          <circle cx="26" cy="31" r="14" fill="#B0A8BA" stroke={outline} strokeWidth="2.5" />
          <circle cx="74" cy="31" r="14" fill="#B0A8BA" stroke={outline} strokeWidth="2.5" />
          <circle cx="26" cy="31" r="8.2" fill="#FFB8C9" />
          <circle cx="74" cy="31" r="8.2" fill="#FFB8C9" />
          <ellipse cx="50" cy="57" rx="27" ry="23" fill="#B0A8BA" stroke={outline} strokeWidth="2.6" />
          <ellipse cx="50" cy="64" rx="14" ry="10" fill="#ECE7F2" />
          <circle cx="39" cy="53" r="4.2" fill="#261E24" />
          <circle cx="61" cy="53" r="4.2" fill="#261E24" />
          <circle cx="37.8" cy="51.6" r="1.5" fill="#FFFFFF" />
          <circle cx="59.8" cy="51.6" r="1.5" fill="#FFFFFF" />
          <ellipse cx="50" cy="60" rx="3.4" ry="2.4" fill="#FF8FA8" />
          <g stroke={outline} strokeWidth="1.8" strokeLinecap="round">
            <line x1="18" y1="60" x2="29" y2="61" />
            <line x1="18" y1="66" x2="29" y2="65" />
            <line x1="82" y1="60" x2="71" y2="61" />
            <line x1="82" y1="66" x2="71" y2="65" />
          </g>
        </g>
      )}

      {id === 'eel' && (
        <g>
          {/* にょろ: Spotted garden eel peeking tall and wiggly! */}
          <path
            d="M36 86 C35 64, 34 38, 42 25 C49 16, 61 18, 63 30 C65 46, 63 68, 64 86 Z"
            fill="#F4F6F7"
            stroke={outline}
            strokeWidth="2.6"
            strokeLinejoin="round"
          />
          <circle cx="43" cy="54" r="2.8" fill="#4B5B66" />
          <circle cx="56" cy="62" r="3" fill="#4B5B66" />
          <circle cx="44" cy="72" r="2.6" fill="#4B5B66" />
          <circle cx="55" cy="77" r="2.4" fill="#4B5B66" />
          <circle cx="56" cy="45" r="2.2" fill="#4B5B66" />
          <circle cx="44" cy="34" r="4.4" fill="#1E252B" />
          <circle cx="57" cy="34" r="4.4" fill="#1E252B" />
          <circle cx="42.7" cy="32.6" r="1.6" fill="#FFFFFF" />
          <circle cx="55.7" cy="32.6" r="1.6" fill="#FFFFFF" />
          <path d="M46 42 Q50.5 46 55 42" fill="none" stroke={outline} strokeWidth="2.1" strokeLinecap="round" />
        </g>
      )}

      {id === 'squid' && (
        <g>
          {/* げそさん: Cute coral-pink squid with triangular fins & tentacles */}
          <path d="M50 12 L25 36 L75 36 Z" fill="#F8A39B" stroke={outline} strokeWidth="2.5" strokeLinejoin="round" />
          <path
            d="M30 34 L70 34 L67 74 C64 82, 58 82, 56 74 C53 82, 47 82, 44 74 C42 82, 36 82, 33 74 Z"
            fill="#FFBBB4"
            stroke={outline}
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <circle cx="40" cy="53" r="4.8" fill="#2A1D1B" />
          <circle cx="60" cy="53" r="4.8" fill="#2A1D1B" />
          <circle cx="38.5" cy="51.4" r="1.7" fill="#FFFFFF" />
          <circle cx="58.5" cy="51.4" r="1.7" fill="#FFFFFF" />
          <ellipse cx="33" cy="60" rx="4" ry="2.5" fill="#FF7C8B" opacity="0.65" />
          <ellipse cx="67" cy="60" rx="4" ry="2.5" fill="#FF7C8B" opacity="0.65" />
          <path d="M45 62 Q50 66 55 62" fill="none" stroke={outline} strokeWidth="2.2" strokeLinecap="round" />
        </g>
      )}

      {id === 'calico' && (
        <g>
          {/* みけ: Tri-color calico cat */}
          <path d="M25 43 L22 21 L41 32 Z" fill="#E88A38" stroke={outline} strokeWidth="2.5" strokeLinejoin="round" />
          <path d="M75 43 L78 21 L59 32 Z" fill="#463E3A" stroke={outline} strokeWidth="2.5" strokeLinejoin="round" />
          <ellipse cx="50" cy="55" rx="28" ry="25" fill="#FFFDF8" stroke={outline} strokeWidth="2.6" />
          <path d="M23 48 C25 32, 44 29, 48 40 C40 44, 31 47, 23 48 Z" fill="#E88A38" />
          <path d="M77 48 C75 32, 58 29, 55 41 C63 45, 70 47, 77 48 Z" fill="#463E3A" />
          <circle cx="38" cy="55" r="4.6" fill="#2A1F18" />
          <circle cx="62" cy="55" r="4.6" fill="#2A1F18" />
          <circle cx="36.6" cy="53.5" r="1.6" fill="#FFFFFF" />
          <circle cx="60.6" cy="53.5" r="1.6" fill="#FFFFFF" />
          <ellipse cx="30" cy="62" rx="4.5" ry="2.9" fill="#FFA6B8" opacity="0.76" />
          <ellipse cx="70" cy="62" rx="4.5" ry="2.9" fill="#FFA6B8" opacity="0.76" />
          <polygon points="47,60 53,60 50,63.5" fill="#F28FA4" />
          <path d="M44 65 Q47 68.5 50 65 Q53 68.5 56 65" fill="none" stroke={outline} strokeWidth="2.1" strokeLinecap="round" />
        </g>
      )}

      {id === 'seal' && (
        <g>
          {/* ごまたん: Round spotted white harbor seal */}
          <ellipse cx="20" cy="66" rx="9" ry="5" transform="rotate(-24 20 66)" fill="#E4ECF0" stroke={outline} strokeWidth="2.2" />
          <ellipse cx="80" cy="66" rx="9" ry="5" transform="rotate(24 80 66)" fill="#E4ECF0" stroke={outline} strokeWidth="2.2" />
          <ellipse cx="50" cy="56" rx="30" ry="25" fill="#F4F8FA" stroke={outline} strokeWidth="2.6" />
          {/* Cute sesame spots */}
          <circle cx="35" cy="38" r="2.6" fill="#7D8E99" />
          <circle cx="44" cy="35" r="2.1" fill="#7D8E99" />
          <circle cx="64" cy="39" r="2.7" fill="#7D8E99" />
          <circle cx="71" cy="48" r="2.1" fill="#7D8E99" />
          <circle cx="38" cy="54" r="4.6" fill="#1F2428" />
          <circle cx="62" cy="54" r="4.6" fill="#1F2428" />
          <circle cx="36.6" cy="52.4" r="1.6" fill="#FFFFFF" />
          <circle cx="60.6" cy="52.4" r="1.6" fill="#FFFFFF" />
          <ellipse cx="30" cy="61" rx="4.6" ry="2.8" fill="#FFA8BA" opacity="0.72" />
          <ellipse cx="70" cy="61" rx="4.6" ry="2.8" fill="#FFA8BA" opacity="0.72" />
          <ellipse cx="50" cy="60" rx="3.8" ry="2.6" fill="#2A3136" />
          <path d="M44 64.5 Q47 68 50 64.5 Q53 68 56 64.5" fill="none" stroke={outline} strokeWidth="2.1" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
};

const TITLE_LETTERS = [
  { ch: 'あ', x: 56, y: 50, rot: -8, fill: '#E85555', delay: '0s' },
  { ch: 'に', x: 108, y: 46, rot: 5, fill: '#F08A24', delay: '0.12s' },
  { ch: 'ま', x: 160, y: 50, rot: -5, fill: '#E4AE12', delay: '0.24s' },
  { ch: 'る', x: 212, y: 46, rot: 6, fill: '#3FB36A', delay: '0.36s' },
  { ch: 'ど', x: 264, y: 50, rot: -6, fill: '#4893E6', delay: '0.48s' },
  { ch: 'う', x: 316, y: 46, rot: 6, fill: '#E66BA6', delay: '0.60s' },
];

const RING_COLORS = ['#E04B4B', '#F0A422', '#2B9A48', '#3E7FD6'];

export const StartupSplash: React.FC<{
  loadError: string | null;
  readyToDismiss: boolean;
  fadingOut: boolean;
  onSkip: () => void;
}> = ({ loadError, readyToDismiss, fadingOut, onSkip }) => {
  // Pick 4 distinct random Animaludo characters on each app launch!
  const frolicTeam = useMemo(() => pickRandomFour(CHARACTERS), []);

  return (
    <div
      onClick={readyToDismiss ? onSkip : undefined}
      style={{
        position: 'absolute',
        inset: 0,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 18,
        padding: '24px 16px',
        background:
          'radial-gradient(circle at 50% 35%, #FFFBF0 0%, #F7EAD2 54%, #EBD4B0 100%)',
        zIndex: 50,
        opacity: fadingOut ? 0 : 1,
        transition: 'opacity 320ms ease-out',
        cursor: readyToDismiss ? 'pointer' : 'default',
        userSelect: 'none',
        overflow: 'hidden',
      }}
    >
      {/* Inline scoped CSS keyframes for joyful frolicking splash animations */}
      <style>{`
        @keyframes splashLetterBob {
          0%, 100% { transform: translateY(0px); }
          45% { transform: translateY(-6px); }
        }
        @keyframes splashStarTwinkle {
          0%, 100% { transform: scale(0.82) rotate(0deg); opacity: 0.72; }
          50% { transform: scale(1.22) rotate(18deg); opacity: 1; }
        }
        @keyframes splashFrolic0 {
          0%, 100% { transform: translate(0px, 0px) rotate(-4deg) scale(1, 1); }
          18% { transform: translate(12px, -22px) rotate(8deg) scale(0.96, 1.07); }
          34% { transform: translate(22px, 0px) rotate(10deg) scale(1.07, 0.92); }
          50% { transform: translate(15px, -16px) rotate(-6deg) scale(0.97, 1.06); }
          68% { transform: translate(3px, 0px) rotate(-8deg) scale(1.06, 0.94); }
          84% { transform: translate(-4px, -12px) rotate(3deg) scale(0.98, 1.04); }
        }
        @keyframes splashFrolic1 {
          0%, 100% { transform: translate(0px, 0px) rotate(5deg) scale(1, 1); }
          20% { transform: translate(-14px, -16px) rotate(-10deg) scale(0.97, 1.06); }
          36% { transform: translate(-18px, 0px) rotate(-8deg) scale(1.08, 0.91); }
          54% { transform: translate(10px, -24px) rotate(11deg) scale(0.95, 1.08); }
          72% { transform: translate(14px, 0px) rotate(6deg) scale(1.06, 0.94); }
          86% { transform: translate(4px, -10px) rotate(-4deg) scale(0.99, 1.03); }
        }
        @keyframes splashFrolic2 {
          0%, 100% { transform: translate(0px, 0px) rotate(-5deg) scale(1, 1); }
          22% { transform: translate(-11px, -23px) rotate(-12deg) scale(0.95, 1.08); }
          40% { transform: translate(-15px, 0px) rotate(-6deg) scale(1.07, 0.92); }
          58% { transform: translate(14px, -18px) rotate(9deg) scale(0.97, 1.06); }
          76% { transform: translate(16px, 0px) rotate(7deg) scale(1.06, 0.94); }
          90% { transform: translate(5px, -10px) rotate(-3deg) scale(0.99, 1.03); }
        }
        @keyframes splashFrolic3 {
          0%, 100% { transform: translate(0px, 0px) rotate(4deg) scale(1, 1); }
          16% { transform: translate(-10px, -14px) rotate(-7deg) scale(0.98, 1.05); }
          32% { transform: translate(-18px, 0px) rotate(-10deg) scale(1.07, 0.92); }
          52% { transform: translate(-8px, -26px) rotate(9deg) scale(0.94, 1.09); }
          70% { transform: translate(4px, 0px) rotate(8deg) scale(1.08, 0.91); }
          86% { transform: translate(2px, -12px) rotate(-5deg) scale(0.98, 1.04); }
        }
        @keyframes splashShadowPulse {
          0%, 100% { transform: scale(1); opacity: 0.28; }
          20%, 54% { transform: scale(0.68); opacity: 0.14; }
          36%, 72% { transform: scale(1.08); opacity: 0.32; }
        }
        @keyframes splashDieTumble {
          0%, 100% { transform: translateY(0px) rotate(0deg); }
          25% { transform: translateY(-20px) rotate(95deg); }
          50% { transform: translateY(0px) rotate(180deg); }
          75% { transform: translateY(-14px) rotate(275deg); }
        }
        @keyframes splashFloatHeart {
          0% { transform: translateY(8px) scale(0.5); opacity: 0; }
          35% { transform: translateY(-8px) scale(1.15); opacity: 1; }
          100% { transform: translateY(-26px) scale(0.8); opacity: 0; }
        }
        @keyframes splashDotJump {
          0%, 80%, 100% { transform: translateY(0); opacity: 0.55; }
          40% { transform: translateY(-5px); opacity: 1; }
        }
      `}</style>

      {/* Soft decorative background confetti dots */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          overflow: 'hidden',
        }}
      >
        {[
          { left: '10%', top: '14%', size: 16, color: '#FF9EB5', delay: '0s' },
          { left: '84%', top: '16%', size: 18, color: '#F5C43D', delay: '0.4s' },
          { left: '16%', top: '76%', size: 14, color: '#70D696', delay: '0.8s' },
          { left: '86%', top: '74%', size: 16, color: '#74C0FC', delay: '1.1s' },
          { left: '74%', top: '28%', size: 11, color: '#FFA94D', delay: '0.2s' },
          { left: '22%', top: '30%', size: 12, color: '#B197FC', delay: '0.6s' },
        ].map((dot, idx) => (
          <div
            key={idx}
            style={{
              position: 'absolute',
              left: dot.left,
              top: dot.top,
              width: dot.size,
              height: dot.size,
              borderRadius: 999,
              background: dot.color,
              opacity: 0.35,
              animation: `splashStarTwinkle 2.4s ease-in-out ${dot.delay} infinite`,
            }}
          />
        ))}
      </div>

      {/* 1. BIG COLORFUL GRAPHICAL 「あにまるどう」 TITLE SPLASH */}
      <div
        style={{
          position: 'relative',
          width: 'min(92vw, 520px)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          zIndex: 1,
        }}
      >
        <svg
          viewBox="0 0 384 96"
          aria-label="あにまるどう (Animaludo)"
          style={{
            width: '100%',
            height: 'auto',
            display: 'block',
            overflow: 'visible',
            filter: 'drop-shadow(0 6px 0 rgba(122, 74, 30, 0.22))',
          }}
        >
          {/* Decorative paw print on left */}
          <g transform="translate(20, 38) rotate(-16)">
            <ellipse cx="0" cy="5" rx="9" ry="7.2" fill="#FF9EB5" />
            <circle cx="-9" cy="-5.2" r="3.8" fill="#FF9EB5" />
            <circle cx="-2.6" cy="-9.2" r="4.0" fill="#FF9EB5" />
            <circle cx="4.3" cy="-8.6" r="3.8" fill="#FF9EB5" />
            <circle cx="9.6" cy="-4.0" r="3.5" fill="#FF9EB5" />
          </g>

          {/* Twinkling sparkles on right */}
          <g style={{ transformOrigin: '360px 24px', animation: 'splashStarTwinkle 1.9s ease-in-out infinite' }}>
            <path
              d="M360 11 L363.2 20 L372 23.2 L363.2 26.4 L360 35.4 L356.8 26.4 L348 23.2 L356.8 20 Z"
              fill="#F5C43D"
            />
          </g>
          <circle cx="348" cy="48" r="4.2" fill="#70D696" />
          <circle cx="369" cy="46" r="3.4" fill="#74C0FC" />
          <circle cx="24" cy="64" r="3.6" fill="#F5C43D" />

          {/* Big bouncy colorful pop-sticker letters for あにまるどう */}
          {TITLE_LETTERS.map((item) => (
            <g
              key={item.ch}
              style={{
                animation: `splashLetterBob 1.75s ease-in-out ${item.delay} infinite`,
              }}
            >
              <text
                x={item.x}
                y={item.y}
                textAnchor="middle"
                transform={`rotate(${item.rot} ${item.x} ${item.y})`}
                style={{
                  fontFamily: "'M PLUS Rounded 1c', 'Hiragino Maru Gothic ProN', 'Yu Gothic', sans-serif",
                  fontSize: 48,
                  fontWeight: 900,
                  fill: item.fill,
                  stroke: '#FFFDF8',
                  strokeWidth: 10.5,
                  strokeLinejoin: 'round',
                  paintOrder: 'stroke',
                }}
              >
                {item.ch}
              </text>
            </g>
          ))}

          {/* Wooden Animaludo ribbon badge underneath */}
          <rect x="122" y="64" width="140" height="22" rx="11" fill="#7A4F2B" />
          <rect x="125" y="66.5" width="134" height="17" rx="8.5" fill="none" stroke="#EBC486" strokeWidth="1.2" opacity="0.6" />
          <text
            x="192"
            y="79.5"
            textAnchor="middle"
            style={{
              fontFamily: "'M PLUS Rounded 1c', system-ui, sans-serif",
              fontSize: 12.5,
              fontWeight: 900,
              letterSpacing: '0.22em',
              fill: '#FFF8EC',
            }}
          >
            ANIMALUDO
          </text>
        </svg>
      </div>

      {/* 2. RANDOM 4 CHARACTERS FROLICKING PLAYGROUND (戯れるアニメーション!) */}
      <div
        className="wood-panel"
        style={{
          position: 'relative',
          width: 'min(92vw, 480px)',
          borderRadius: 28,
          padding: '18px 14px 16px',
          background:
            'linear-gradient(180deg, #FFFDF7 0%, #FFF5E2 62%, #EFE0BE 62%, #E3C997 100%)',
          border: '3px solid #D3A86E',
          boxShadow: '0 14px 32px rgba(84, 52, 20, 0.18), inset 0 2px 0 rgba(255,255,255,0.85)',
          zIndex: 1,
          overflow: 'hidden',
        }}
      >
        {/* Playful floating hearts, notes & sparkles reacting to the frolicking characters */}
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '26%',
            top: 22,
            fontSize: 18,
            color: '#F06595',
            animation: 'splashFloatHeart 1.8s ease-out 0.1s infinite',
            pointerEvents: 'none',
          }}
        >
          ♥
        </span>
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '48%',
            top: 14,
            fontSize: 17,
            color: '#F59F00',
            animation: 'splashFloatHeart 2.0s ease-out 0.7s infinite',
            pointerEvents: 'none',
          }}
        >
          ♪
        </span>
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: '72%',
            top: 20,
            fontSize: 18,
            color: '#37B24D',
            animation: 'splashFloatHeart 1.9s ease-out 0.45s infinite',
            pointerEvents: 'none',
          }}
        >
          ✨
        </span>

        {/* 4 Random Frolicking Characters + Center Bouncing Wooden Die */}
        <div
          style={{
            position: 'relative',
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-around',
            height: 122,
            paddingTop: 14,
          }}
        >
          {frolicTeam.map((ch, idx) => (
            <React.Fragment key={ch.id}>
              <div
                style={{
                  position: 'relative',
                  width: 'clamp(66px, 19vw, 88px)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                }}
              >
                {/* Frolicking animal body */}
                <div
                  style={{
                    width: 'clamp(62px, 18vw, 84px)',
                    height: 'clamp(66px, 19vw, 90px)',
                    animation: `splashFrolic${idx} ${1.75 + idx * 0.16}s ease-in-out ${idx * 0.14}s infinite`,
                    transformOrigin: '50% 92%',
                  }}
                >
                  <SplashAnimalSvg id={ch.id} ringHex={RING_COLORS[idx]} />
                </div>

                {/* Soft grounding floor shadow */}
                <div
                  style={{
                    width: 44,
                    height: 8,
                    marginTop: -4,
                    borderRadius: 999,
                    background: '#6B4823',
                    animation: `splashShadowPulse ${1.75 + idx * 0.16}s ease-in-out ${idx * 0.14}s infinite`,
                  }}
                />

                {/* Cute character name chip */}
                <span
                  style={{
                    marginTop: 5,
                    fontSize: 10.5,
                    fontWeight: 900,
                    color: '#5B3D22',
                    background: 'rgba(255, 253, 247, 0.92)',
                    border: `1.5px solid ${RING_COLORS[idx]}`,
                    borderRadius: 999,
                    padding: '1px 7px',
                    whiteSpace: 'nowrap',
                    lineHeight: 1.35,
                  }}
                >
                  {ch.name}
                </span>
              </div>

              {/* Tiny tumbling wooden die right in the middle between the two frolicking pairs! */}
              {idx === 1 && (
                <div
                  aria-hidden="true"
                  style={{
                    width: 28,
                    height: 28,
                    marginBottom: 24,
                    flexShrink: 0,
                    animation: 'splashDieTumble 1.9s ease-in-out infinite',
                  }}
                >
                  <svg viewBox="0 0 36 36" style={{ width: '100%', height: '100%', display: 'block' }}>
                    <rect x="2" y="2" width="32" height="32" rx="7" fill="#FFFDF5" stroke="#5A3D22" strokeWidth="2.8" />
                    <circle cx="11" cy="11" r="2.8" fill="#3B2616" />
                    <circle cx="25" cy="11" r="2.8" fill="#3B2616" />
                    <circle cx="18" cy="18" r="3.1" fill="#E04B4B" />
                    <circle cx="11" cy="25" r="2.8" fill="#3B2616" />
                    <circle cx="25" cy="25" r="2.8" fill="#3B2616" />
                  </svg>
                </div>
              )}
            </React.Fragment>
          ))}
        </div>
      </div>

      {/* 3. 「ちょっとまってね」 STATUS PILL */}
      <div
        className="wood-panel"
        style={{
          padding: '14px 32px',
          borderRadius: 999,
          textAlign: 'center',
          zIndex: 1,
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          boxShadow: '0 8px 20px rgba(84, 52, 20, 0.16)',
        }}
      >
        <span style={{ fontWeight: 900, fontSize: 18, color: '#4E3420', letterSpacing: '0.06em' }}>
          {loadError ?? 'ちょっとまってね'}
        </span>
        {!loadError && (
          <span aria-hidden="true" style={{ display: 'inline-flex', gap: 3, marginLeft: 2 }}>
            {[0, 1, 2].map((d) => (
              <span
                key={d}
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: 999,
                  background: ['#E85555', '#3FB36A', '#4893E6'][d],
                  display: 'inline-block',
                  animation: `splashDotJump 1.1s ease-in-out ${d * 0.18}s infinite`,
                }}
              />
            ))}
          </span>
        )}
      </div>
    </div>
  );
};
