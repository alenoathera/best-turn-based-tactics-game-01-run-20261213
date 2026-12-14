import { GRID_COLS, GRID_ROWS } from './tuning.js';

export function keyOf(x, y) {
  return `${x},${y}`;
}

export function inBounds(x, y) {
  return x >= 0 && x < GRID_COLS && y >= 0 && y < GRID_ROWS;
}

export function manhattan(ax, ay, bx, by) {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

export function tileAt(grid, x, y) {
  if (!inBounds(x, y)) return null;
  return grid[y][x];
}

export function unitAt(units, x, y) {
  return units.find((u) => u.hp > 0 && u.x === x && u.y === y) || null;
}

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export function computeReachable(state, unit) {
  const startKey = keyOf(unit.x, unit.y);
  const bestCost = new Map([[startKey, 0]]);
  const nodes = new Map([[startKey, { x: unit.x, y: unit.y, cost: 0, prev: null }]]);
  const queue = [{ x: unit.x, y: unit.y, cost: 0 }];

  while (queue.length > 0) {
    queue.sort((a, b) => a.cost - b.cost);
    const cur = queue.shift();
    const curKey = keyOf(cur.x, cur.y);
    if (cur.cost > (bestCost.get(curKey) ?? Infinity)) continue;

    for (const [dx, dy] of DIRS) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!inBounds(nx, ny)) continue;
      const tile = tileAt(state.grid, nx, ny);
      if (!tile || !tile.passable) continue;
      const occ = unitAt(state.units, nx, ny);
      if (occ && occ.team !== unit.team) continue;

      const stepCost = tile.moveCost;
      const newCost = cur.cost + stepCost;
      if (newCost > unit.move) continue;

      const nKey = keyOf(nx, ny);
      if (newCost < (bestCost.get(nKey) ?? Infinity)) {
        bestCost.set(nKey, newCost);
        nodes.set(nKey, { x: nx, y: ny, cost: newCost, prev: curKey });
        queue.push({ x: nx, y: ny, cost: newCost });
      }
    }
  }

  // Cannot end movement on another living unit's square
  for (const [k, node] of nodes) {
    if (k === startKey) continue;
    if (unitAt(state.units, node.x, node.y)) {
      nodes.delete(k);
    }
  }
  return nodes;
}

export function reconstructPath(reachable, tx, ty) {
  const k = keyOf(tx, ty);
  if (!reachable.has(k)) return [];
  const path = [];
  let cur = reachable.get(k);
  while (cur) {
    path.push({ x: cur.x, y: cur.y });
    cur = cur.prev ? reachable.get(cur.prev) : null;
  }
  return path.reverse();
}

export function getAoeTiles(cx, cy, aoe) {
  const out = [];
  if (aoe === 'cross') {
    const offsets = [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dy] of offsets) {
      const tx = cx + dx;
      const ty = cy + dy;
      if (inBounds(tx, ty)) out.push({ x: tx, y: ty });
    }
  } else if (inBounds(cx, cy)) {
    out.push({ x: cx, y: cy });
  }
  return out;
}

export function getActionSpec(unit, actionMode) {
  if (actionMode === 'special' && unit.special) {
    return {
      isSpecial: true,
      name: unit.special.name,
      minRange: unit.special.minRange,
      maxRange: unit.special.maxRange,
      dmgMin: unit.special.dmgMin || 0,
      dmgMax: unit.special.dmgMax || 0,
      healAmount: unit.special.healAmount || 0,
      shieldAmount: unit.special.shieldAmount || 0,
      selfShield: unit.special.selfShield || 0,
      knockback: unit.special.knockback || 0,
      applyStatus: unit.special.applyStatus || null,
      ignoresCover: Boolean(unit.special.ignoresCover),
      targetTeam: unit.special.targetTeam || 'enemy',
      aoe: unit.special.aoe || 'single',
    };
  }
  return {
    isSpecial: false,
    name: unit.basicName,
    minRange: unit.minRange,
    maxRange: unit.maxRange,
    dmgMin: unit.dmgMin,
    dmgMax: unit.dmgMax,
    healAmount: 0,
    shieldAmount: 0,
    selfShield: 0,
    knockback: 0,
    applyStatus: unit.id === 'hexer' ? 'marked' : null,
    ignoresCover: false,
    targetTeam: 'enemy',
    aoe: 'single',
  };
}

export function getValidTargetTiles(state, unit, actionMode, fromX = unit.x, fromY = unit.y) {
  const spec = getActionSpec(unit, actionMode);
  if (spec.isSpecial && unit.specialCd > 0) return [];
  const targets = [];

  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < GRID_COLS; x++) {
      const dist = manhattan(fromX, fromY, x, y);
      if (dist < spec.minRange || dist > spec.maxRange) continue;

      if (spec.targetTeam === 'tile') {
        const tile = tileAt(state.grid, x, y);
        if (!tile || !tile.passable) continue;
        const hits = getAoeTiles(x, y, spec.aoe).some((pt) => {
          const u = unitAt(state.units, pt.x, pt.y);
          return u && u.team !== unit.team;
        });
        if (hits) targets.push({ x, y, unit: unitAt(state.units, x, y) });
      } else if (spec.targetTeam === 'ally') {
        const u = unitAt(state.units, x, y);
        if (u && u.team === unit.team) targets.push({ x, y, unit: u });
      } else {
        const u = unitAt(state.units, x, y);
        if (u && u.team !== unit.team) targets.push({ x, y, unit: u });
      }
    }
  }
  return targets;
}

export function getCoverInfo(grid, ax, ay, dx, dy) {
  const defTile = tileAt(grid, dx, dy);
  if (defTile && defTile.coverBonus > 0) {
    return { hasCover: true, bonus: defTile.coverBonus, reason: 'Barricade' };
  }
  // Directional cover from adjacent barricade or pillar between attacker and defender
  const vx = Math.sign(ax - dx);
  const vy = Math.sign(ay - dy);
  const checks = [];
  if (vx !== 0) checks.push([dx + vx, dy]);
  if (vy !== 0) checks.push([dx, dy + vy]);
  for (const [cx, cy] of checks) {
    const t = tileAt(grid, cx, cy);
    if (t && t.coverBonus > 0) {
      return { hasCover: true, bonus: t.coverBonus, reason: `${t.name} Cover` };
    }
  }
  return { hasCover: false, bonus: 0, reason: '' };
}
