export const GRID_COLS = 10;
export const GRID_ROWS = 8;

export const TERRAIN = {
  plain: {
    id: 'plain',
    name: 'Stone Floor',
    moveCost: 1,
    elevation: 0,
    coverBonus: 0,
    hazardDmg: 0,
    passable: true,
    desc: 'Clear footing (Move 1)',
  },
  high: {
    id: 'high',
    name: 'High Ground',
    moveCost: 1,
    elevation: 1,
    coverBonus: 0,
    hazardDmg: 0,
    passable: true,
    desc: '+15% Hit & +2 DMG vs lower ground',
  },
  cover: {
    id: 'cover',
    name: 'Barricade',
    moveCost: 1,
    elevation: 0,
    coverBonus: 25,
    hazardDmg: 0,
    passable: true,
    desc: 'Grants Cover (-25% enemy Hit)',
  },
  rough: {
    id: 'rough',
    name: 'Shattered Mire',
    moveCost: 2,
    elevation: 0,
    coverBonus: 0,
    hazardDmg: 0,
    passable: true,
    desc: 'Difficult terrain (Move 2)',
  },
  hazard: {
    id: 'hazard',
    name: 'Ember Pit',
    moveCost: 1,
    elevation: 0,
    coverBonus: 0,
    hazardDmg: 4,
    passable: true,
    desc: 'Deals 4 Fire DMG on entry/knockback',
  },
  wall: {
    id: 'wall',
    name: 'Obsidian Pillar',
    moveCost: 99,
    elevation: 2,
    coverBonus: 25,
    hazardDmg: 0,
    passable: false,
    desc: 'Impassable pillar; shields adjacent',
  },
};

export const COMBAT = {
  baseHit: 85,
  minHit: 15,
  maxHit: 100,
  highGroundHitBonus: 15,
  highGroundDmgBonus: 2,
  lowGroundHitPenalty: 10,
  coverHitPenalty: 25,
  markedHitBonus: 25,
  markedDmgBonus: 3,
  counterHitPenalty: 10,
  burnDmg: 3,
  regenHeal: 3,
  knockbackWallDmg: 3,
  knockbackHazardBonus: 5,
  specialCooldown: 2,
};

export const PALETTE = {
  bg: '#0d1219',
  panel: '#151d28',
  panelAlt: '#1b2636',
  border: '#2c3d55',
  text: '#edf2f7',
  muted: '#94a3b8',
  player: '#38bdf8',
  playerTrim: '#fde047',
  playerDark: '#0c4a6e',
  enemy: '#f43f5e',
  enemyTrim: '#fb923c',
  enemyDark: '#6b1226',
  heal: '#34d399',
  warn: '#f59e0b',
  danger: '#ef4444',
  moveFill: 'rgba(56, 189, 248, 0.22)',
  moveStroke: '#38bdf8',
  rangeStroke: 'rgba(251, 146, 60, 0.72)',
  targetFill: 'rgba(244, 63, 94, 0.28)',
  targetStroke: '#fb7185',
  healFill: 'rgba(52, 211, 153, 0.26)',
  healStroke: '#34d399',
};

export function createRng(seed) {
  let a = (Number(seed) >>> 0) || 42;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
