export type CharacterId =
  | 'dog'
  | 'cat'
  | 'rabbit'
  | 'frog'
  | 'ghost'
  | 'bear'
  | 'shimaenaga'
  | 'panda'
  | 'sheep'
  | 'monkey'
  | 'mouse'
  | 'eel'
  | 'squid'
  | 'calico'
  | 'chihuahua'
  | 'seal';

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
  // Row 1 (0..3): 左上端=またろう, 右上端=ケロりん
  {
    id: 'cat',
    name: 'またろう',
    species: 'スコティッシュフォールド',
    emoji: '🐱',
    modelUrl: './models/cat.glb?v=7',
    accentHex: '#7A6A58',
    softHex: '#F5EFE6',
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
    id: 'ghost',
    name: 'ゆうくん',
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
    name: 'くまぁー',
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
    id: 'frog',
    name: 'ケロりん',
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
  // Row 2 (4..7)
  {
    id: 'shimaenaga',
    name: 'しまえ',
    species: 'しまえなが',
    emoji: '🐦',
    modelUrl: './models/shimaenaga.glb',
    accentHex: '#6EA8D6',
    softHex: '#EEF6FC',
    lines: {
      roll: 'ちゅぴっ♪ いくよ〜！',
      deploy: 'ふわっ♪ しまえしゅつげきっ！',
      extra: 'ちゅぴぴっ！もういっかい♪',
      capture: 'えいっ！ひらりっととぶよ〜♪',
      captured: 'ちゅぴぃ…おうちにもどるよぉ',
      goal: 'やったぁ♪ しまえごーるっ！！',
    },
  },
  {
    id: 'panda',
    name: 'ぱんにゃ',
    species: 'パンダ',
    emoji: '🐼',
    modelUrl: './models/panda.glb?v=4',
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
  {
    id: 'sheep',
    name: 'メエてる',
    species: 'ひつじ',
    emoji: '🐑',
    modelUrl: './models/sheep.glb?v=3',
    accentHex: '#6BB8F2',
    softHex: '#EDF8FD',
    lines: {
      roll: 'めぇ〜♪ ふわふわふるよ〜',
      deploy: 'もこもこっ♪ しゅつげきめぇ〜！',
      extra: 'めぇめぇっ！６だ！もういっかい♪',
      capture: 'もふっ！おじゃましますめぇ〜',
      captured: 'めぇぇ…ふわふわとばされたぁ',
      goal: 'わぁ〜い！ゴールしためぇ〜♪',
    },
  },
  {
    id: 'monkey',
    name: 'うっきー',
    species: 'さる',
    emoji: '🐵',
    modelUrl: './models/monkey.glb',
    accentHex: '#B86E3E',
    softHex: '#FDF0E4',
    lines: {
      roll: 'うきっ！いくっきー！',
      deploy: 'うきうきっ！とびだすっきー！',
      extra: 'うきーっ！６だ！もういっかい！',
      capture: 'きーっ！ぽいっとするっきー♪',
      captured: 'うきゅぅ…木にもどるっきー',
      goal: 'やったっきー！ゴールだうきっ！！',
    },
  },
  // Row 3 (8..11)
  {
    id: 'mouse',
    name: 'ちゅうた',
    species: 'ネズミ',
    emoji: '🐭',
    modelUrl: './models/mouse.glb',
    accentHex: '#9C94A6',
    softHex: '#F4F1F7',
    lines: {
      roll: 'ちゅっ！ころころちゅう〜♪',
      deploy: 'ちゅちゅっ！しゅっぱつだっちゅう！',
      extra: 'ちゅーっ！６だ！もういっかい♪',
      capture: 'ちょこっ！おさきにちゅう♪',
      captured: 'ちゅぅぅ…おうちにもどるちゅう',
      goal: 'やったちゅう〜！ゴールだっちゅう！',
    },
  },
  {
    id: 'eel',
    name: 'にょろ',
    species: 'ちんあなご',
    emoji: '🪸',
    modelUrl: './models/eel.glb',
    accentHex: '#4E6775',
    softHex: '#EEF5F7',
    lines: {
      roll: 'にょろっ、ひょっこり〜♪',
      deploy: 'にょろろっ！砂からとうじょう〜！',
      extra: 'にょろにょろ！６だ！もういっかい♪',
      capture: 'すぽっ！しつれいするにょろ〜',
      captured: 'ひゅるる…砂にもぐるにょろ〜',
      goal: 'にょろーん！ごーるしたにょろ〜♪',
    },
  },
  {
    id: 'squid',
    name: 'げそさん',
    species: 'いか',
    emoji: '🦑',
    modelUrl: './models/squid.glb',
    accentHex: '#F28B82',
    softHex: '#FFF0EE',
    lines: {
      roll: 'すい〜っ！いくでゲソ〜♪',
      deploy: 'くぽっ！およぎだすよ〜！',
      extra: 'すいすいっ！６だ！もういっかい♪',
      capture: 'ぷしゅっ！スミかけちゃうよ〜',
      captured: 'くぽぽ…うみにもどされちゃった',
      goal: 'やったー！ごーるしたよ〜♪',
    },
  },
  {
    id: 'calico',
    name: 'みけ',
    species: 'みけねこ',
    emoji: '🐈',
    modelUrl: './models/calico.glb',
    accentHex: '#E08236',
    softHex: '#FFF3E5',
    lines: {
      roll: 'みゃおっ、ころころ〜♪',
      deploy: 'みゃお〜ん♪ おでかけするにゃ！',
      extra: 'みゃっ！６だにゃ！もういっかい♪',
      capture: 'ねこぱんちっ！おさきににゃ〜',
      captured: 'みゃぁ…おうちに帰るにゃぁ',
      goal: 'みゃおーい！ごーるしたにゃん♪',
    },
  },
  // Row 4 (12..15): 左下端=ハッピー, 右下端=うさみ
  {
    id: 'chihuahua',
    name: 'ハッピー',
    species: 'ちわわ',
    emoji: '🐶',
    modelUrl: './models/chihuahua.glb',
    accentHex: '#E86A82',
    softHex: '#FFF0F3',
    lines: {
      roll: 'きゃんっ♪ ハッピーいくよ〜！',
      deploy: 'わくわくっ！ハッピーしゅつげき♪',
      extra: 'きゃんきゃんっ！もういっかい！',
      capture: 'えいっ♪ ハッピーのおとおりだわん！',
      captured: 'くぅーん…ハッピーもどっちゃったぁ',
      goal: 'やったー♪ ハッピーごーるだわん！！',
    },
  },
  {
    id: 'dog',
    name: 'しばくん',
    species: 'しば犬',
    emoji: '🐶',
    modelUrl: './models/dog.glb',
    accentHex: '#E89F55',
    softHex: '#FFF0DF',
    lines: {
      roll: 'わんっ！いっくよー！',
      deploy: 'わふわふ！しゅつげきだわん！',
      extra: 'わんわんっ！もういっかい！',
      capture: 'えいっ！ぽいっだわん♪',
      captured: 'きゅーん…おうちにもどされたぁ',
      goal: 'わーい！ゴールだわんっ！！',
    },
  },
  {
    id: 'seal',
    name: 'ごまたん',
    species: 'ごまあざらし',
    emoji: '🦭',
    modelUrl: './models/seal.glb',
    accentHex: '#5A8CA8',
    softHex: '#EAF5FA',
    lines: {
      roll: 'きゅ〜っ♪ ころころ〜！',
      deploy: 'ぷかぷかっ♪ ごまたんしゅつげき！',
      extra: 'きゅきゅっ！６だ！もういっかい♪',
      capture: 'ぽふっ！おじゃましますきゅ〜♪',
      captured: 'きゅぅぅ…海にもどされちゃったぁ',
      goal: 'わぁい♪ ごまたんごーるだきゅ〜！！',
    },
  },
  {
    id: 'rabbit',
    name: 'うさみ',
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
];

export function getCharacter(id: CharacterId): CharacterDef {
  return CHARACTERS.find((c) => c.id === id) ?? CHARACTERS[0];
}
