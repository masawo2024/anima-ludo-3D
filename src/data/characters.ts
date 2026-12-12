export type CharacterId =
  | 'dog'
  | 'cat'
  | 'rabbit'
  | 'frog'
  | 'ghost'
  | 'bear'
  | 'chick'
  | 'panda';

export type VoiceScene = 'roll' | 'deploy' | 'extra' | 'capture' | 'captured' | 'goal';

export interface CharacterDef {
  id: CharacterId;
  name: string;
  species: string;
  emoji: string;
  modelUrl: string;
  accentHex: string;
  softHex: string;
  lines: Record<VoiceScene, string>;
}

export interface TeamColorDef {
  id: number;
  name: string;
  hex: string;
  softHex: string;
  woodStainHex: string;
  deepHex: string;
}

export const TEAM_COLORS: TeamColorDef[] = [
  { id: 0, name: 'みどり', hex: '#2B9A48', softHex: '#DFF5E5', woodStainHex: '#2B9A48', deepHex: '#18662D' },
  { id: 1, name: 'あか', hex: '#C8372D', softHex: '#FCE3E1', woodStainHex: '#C8372D', deepHex: '#8E1F18' },
  { id: 2, name: 'あお', hex: '#3E7FD6', softHex: '#E1EEFC', woodStainHex: '#3E7FD6', deepHex: '#1F5199' },
  { id: 3, name: 'きいろ', hex: '#F0A422', softHex: '#FEF3D6', woodStainHex: '#F0A422', deepHex: '#A66909' },
];

export const CHARACTERS: CharacterDef[] = [
  {
    id: 'dog',
    name: 'ぽち',
    species: 'しば犬',
    emoji: '🐶',
    modelUrl: './models/dog.glb',
    accentHex: '#E89F55',
    softHex: '#FFF0DF',
    lines: {
      roll: 'わんっ！いっくよー！',
      deploy: 'わふわふ！しゅつげきだわん！',
      extra: 'わんわんっ！６だ！もういっかい！',
      capture: 'えいっ！ぽいっだわん♪',
      captured: 'きゅーん…おうちにもどされたぁ',
      goal: 'わーい！ゴールだわんっ！！',
    },
  },
  {
    id: 'cat',
    name: 'またろう',
    species: 'スコティッシュフォールド',
    emoji: '🐱',
    modelUrl: './models/cat.glb',
    accentHex: '#C9A482',
    softHex: '#F7EFE5',
    lines: {
      roll: 'にゃんっ、ころころ〜♪',
      deploy: 'にゃ〜ん♪ またろうしゅつげきにゃ！',
      extra: 'にゃにゃっ！６が出たにゃ、もういっかい♪',
      capture: 'ていっ！どいてほしいにゃん♪',
      captured: 'みゃぁ〜…はじかれちゃったにゃぁ',
      goal: 'やったにゃ〜ん！ゴールだにゃ♪',
    },
  },
  {
    id: 'rabbit',
    name: 'もち',
    species: 'うさぎ',
    emoji: '🐰',
    modelUrl: './models/rabbit.glb',
    accentHex: '#FF99B8',
    softHex: '#FFEBF2',
    lines: {
      roll: 'ぴょんっ！でるかな〜？',
      deploy: 'きゅぴっ♪ とびだすよ〜！',
      extra: 'ぴょんぴょん！６だ、もういっかい！',
      capture: 'ぽよんっ！ばいばーい♪',
      captured: 'きゅぅ…とばされちゃったぁ',
      goal: 'ぴょーい！ごーるしたよ〜♪',
    },
  },
  {
    id: 'frog',
    name: 'けろ',
    species: 'カエル',
    emoji: '🐸',
    modelUrl: './models/frog.glb',
    accentHex: '#64C98B',
    softHex: '#E2F7EA',
    lines: {
      roll: 'けろっ、ふるけろ〜♪',
      deploy: 'けろけろっ！とびだすけろ！',
      extra: 'げこっ！６だ！おかわりけろ〜♪',
      capture: 'ぽちゃんっ！おさきにけろ♪',
      captured: 'げろろ〜…おうちにかえるけろ',
      goal: 'けろーり！あがりだっけろ〜！！',
    },
  },
  {
    id: 'ghost',
    name: 'ふわり',
    species: 'ユーレイ',
    emoji: '👻',
    modelUrl: './models/ghost.glb',
    accentHex: '#A78BFA',
    softHex: '#F0EBFF',
    lines: {
      roll: 'ふぅわ〜ん…でるかな〜？',
      deploy: 'ばぁっ！とうじょうだよ〜♪',
      extra: 'うふふ〜♪ ６だ、もういっかい〜！',
      capture: 'うらめし〜♪ ぽいっ！',
      captured: 'ひゅ〜どろろ…もどっちゃうぅ',
      goal: 'ふわり〜ん♪ ごーるだぞぉ〜！',
    },
  },
  {
    id: 'bear',
    name: 'くまお',
    species: 'くま',
    emoji: '🐻',
    modelUrl: './models/bear.glb',
    accentHex: '#C98C56',
    softHex: '#F8EBE0',
    lines: {
      roll: 'くまっ、ころころ〜',
      deploy: 'よっこいしょ、でるくま〜！',
      extra: 'おおっ！６だ！もういっかいだくま♪',
      capture: 'どすんっ！ごめんくま〜',
      captured: 'くぅ〜ん…おうちかえるくま',
      goal: 'やったくまー！ゴールだくま！',
    },
  },
  {
    id: 'chick',
    name: 'ぴよ',
    species: 'ひよこ',
    emoji: '🐥',
    modelUrl: './models/chick.glb',
    accentHex: '#F5C43D',
    softHex: '#FFF6D6',
    lines: {
      roll: 'ぴよっ！いくぴよ！',
      deploy: 'ぴよぴよー！しゅっぱつだぴよ！',
      extra: 'ぴぴぴっ！６でたーもういっかい！',
      capture: 'つんっ！あっちいくぴよ♪',
      captured: 'ぴぃぃ…たまごにもどるぴよ',
      goal: 'ぴよよーん！やったーごーるぴよ！',
    },
  },
  {
    id: 'panda',
    name: 'ぱんだ',
    species: 'パンダ',
    emoji: '🐼',
    modelUrl: './models/panda.glb',
    accentHex: '#5A5350',
    softHex: '#EFECE9',
    lines: {
      roll: 'ぱふっ、ころがすよ〜',
      deploy: 'てくてく、しゅつげきぱん！',
      extra: 'わぁ、６だぁ！もういっかい〜♪',
      capture: 'ころりんっ！どいてぱん♪',
      captured: 'あわわ〜…おひるねにもどる〜',
      goal: 'ばんざーい！ごーるしたぱん♪',
    },
  },
];

export function getCharacter(id: CharacterId): CharacterDef {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}
