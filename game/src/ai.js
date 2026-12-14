import {
  computeReachable,
  getValidTargetTiles,
  manhattan,
  tileAt,
} from './pathfinding.js';
import { computeForecast } from './rules.js';

/**
 * Evaluates all reachable positions and actions for an AI unit (enemy or autopilot ally)
 * and picks the highest-scoring move + attack/support target.
 */
export function chooseBestTurnPlan(state, unit) {
  const reachable = computeReachable(state, unit);
  const foes = state.units.filter((u) => u.hp > 0 && u.team !== unit.team);
  const allies = state.units.filter((u) => u.hp > 0 && u.team === unit.team);
  if (foes.length === 0) return { moveTo: { x: unit.x, y: unit.y }, action: null };

  const modes = unit.special && unit.specialCd === 0 ? ['special', 'basic'] : ['basic'];
  let bestPlan = null;
  let bestScore = -Infinity;

  for (const node of reachable.values()) {
    const tile = tileAt(state.grid, node.x, node.y);
    let posScore = 0;
    if (tile.elevation > 0) posScore += 14;
    if (tile.coverBonus > 0) posScore += 12;
    if (tile.hazardDmg > 0) posScore -= 60;

    // Distance score toward nearest foe (or stay at preferred range for ranged units)
    let minFoeDist = Infinity;
    for (const f of foes) {
      const d = manhattan(node.x, node.y, f.x, f.y);
      if (d < minFoeDist) minFoeDist = d;
    }
    if (unit.maxRange > 1) {
      posScore -= Math.abs(minFoeDist - unit.maxRange) * 3;
    } else {
      posScore -= minFoeDist * 4;
    }

    let foundAction = false;
    for (const mode of modes) {
      const targets = getValidTargetTiles(state, unit, mode, node.x, node.y);
      for (const t of targets) {
        const forecast = computeForecast(state, unit, t.x, t.y, mode, node.x, node.y);
        if (!forecast) continue;
        foundAction = true;

        let actionScore = 0;
        if (forecast.isHeal) {
          const hurt = forecast.targetUnit.maxHp - forecast.targetUnit.hp;
          if (hurt < 4) continue; // Don't waste heal on nearly full ally
          actionScore += hurt * 4 + (forecast.targetUnit.hp <= 8 ? 30 : 0);
        } else {
          const avgDmg = (forecast.dmgMin + forecast.dmgMax) * 0.5;
          const expectedDmg = avgDmg * (forecast.hitChance / 100);
          actionScore += expectedDmg * 5;
          if (forecast.hitTargets) actionScore += (forecast.hitTargets.length - 1) * 18;
          if (forecast.targetUnit.hp <= forecast.dmgMax) actionScore += 42; // Prioritize lethal
          actionScore += Math.max(0, 20 - forecast.targetUnit.hp) * 1.1; // Prefer weak target
          if (forecast.spec.isSpecial) actionScore += 8;
          if (forecast.counter && forecast.counter.canCounter) {
            actionScore -= ((forecast.counter.dmgMin + forecast.counter.dmgMax) * 0.5) * (forecast.counter.hitChance / 100) * 1.6;
          }
        }

        const total = posScore + actionScore;
        if (total > bestScore) {
          bestScore = total;
          bestPlan = {
            moveTo: { x: node.x, y: node.y },
            action: { mode, targetX: t.x, targetY: t.y, forecast },
          };
        }
      }
    }

    // Even if no target is in range, moving closer / taking cover / avoiding clustering is scored
    if (!foundAction) {
      // Slight bonus for advancing near allies
      const allyCount = allies.filter((a) => a.uid !== unit.uid && manhattan(node.x, node.y, a.x, a.y) <= 2).length;
      const moveOnlyScore = posScore + allyCount * 1.5;
      if (moveOnlyScore > bestScore) {
        bestScore = moveOnlyScore;
        bestPlan = {
          moveTo: { x: node.x, y: node.y },
          action: null,
        };
      }
    }
  }

  return bestPlan || { moveTo: { x: unit.x, y: unit.y }, action: null };
}
