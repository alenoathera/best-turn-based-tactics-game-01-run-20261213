import { chooseBestTurnPlan } from './ai.js';
import { computeReachable, getValidTargetTiles } from './pathfinding.js';
import {
  createCampaignState,
  endUnitTurn,
  executeAction,
  getActiveUnit,
  moveUnit,
} from './rules.js';

function stepOneUnit(state) {
  const unit = getActiveUnit(state);
  if (!unit || state.status !== 'playing') return [];
  const plan = chooseBestTurnPlan(state, unit);
  const events = [];
  if (plan.moveTo && (plan.moveTo.x !== unit.x || plan.moveTo.y !== unit.y)) {
    const mRes = moveUnit(state, unit.uid, plan.moveTo.x, plan.moveTo.y);
    events.push(...mRes.events);
  }
  if (state.status === 'playing' && plan.action) {
    state.actionMode = plan.action.mode;
    const aRes = executeAction(state, unit.uid, plan.action.targetX, plan.action.targetY, plan.action.mode);
    events.push(...aRes.events);
  }
  if (state.status === 'playing') {
    const eRes = endUnitTurn(state);
    events.push(...eRes.events);
  }
  return events;
}

/**
 * Stages deterministic screenshots by running REAL game rules forward from a fresh world.
 */
export function stageShotState(shotName, seed) {
  let state = createCampaignState(seed, 0);
  const effects = [];
  let hover = null;

  if (shotName === 'cover') {
    // Advance 3 real unit turns so forces begin engaging near mid-board terrain, stopping on a player unit's fresh turn
    for (let i = 0; i < 3 && state.status === 'playing'; i++) {
      stepOneUnit(state);
    }
    while (state.status === 'playing') {
      const act = getActiveUnit(state);
      if (act && act.team === 'player') {
        hover = { x: Math.min(9, act.x + 1), y: act.y };
        break;
      }
      stepOneUnit(state);
    }
    return { state, hover, effects, screen: 'battle' };
  }

  if (shotName === 'forecast') {
    // Advance until a player unit moves and has an offensive damage forecast with terrain/status modifiers
    for (let i = 0; i < 16 && state.status === 'playing'; i++) {
      const act = getActiveUnit(state);
      if (act && act.team === 'player' && i >= 6) {
        const plan = chooseBestTurnPlan(state, act);
        if (plan.action && !plan.action.forecast.isHeal && plan.action.forecast.modifiers.length > 0) {
          if (plan.moveTo && (plan.moveTo.x !== act.x || plan.moveTo.y !== act.y)) {
            moveUnit(state, act.uid, plan.moveTo.x, plan.moveTo.y);
          }
          state.actionMode = plan.action.mode;
          hover = { x: plan.action.targetX, y: plan.action.targetY };
          return { state, hover, effects, screen: 'battle' };
        }
      }
      stepOneUnit(state);
    }
    return { state, hover, effects, screen: 'battle' };
  }

  if (shotName === 'ability') {
    // Advance until Arcanist or Vanguard can stage a special ability with active combat status/popups
    let lastEvents = [];
    for (let i = 0; i < 20 && state.status === 'playing'; i++) {
      const act = getActiveUnit(state);
      if (act && act.team === 'player' && act.id === 'arcanist' && act.specialCd === 0 && i >= 2) {
        const reach = computeReachable(state, act);
        for (const node of reach.values()) {
          const targets = getValidTargetTiles(state, act, 'special', node.x, node.y);
          if (targets.length > 0) {
            if (node.x !== act.x || node.y !== act.y) {
              moveUnit(state, act.uid, node.x, node.y);
            }
            state.actionMode = 'special';
            hover = { x: targets[0].x, y: targets[0].y };
            const now = performance.now();
            for (const ev of lastEvents.slice(0, 3)) {
              effects.push({ ...ev, born: now - 150, duration: 2400 });
            }
            return { state, hover, effects, screen: 'battle' };
          }
        }
      }
      const evs = stepOneUnit(state);
      if (evs.length > 0) lastEvents = evs;
    }
    return { state, hover, effects, screen: 'battle' };
  }

  if (shotName === 'victory') {
    // Play full 3-map campaign forward via real autopilot rules to Campaign Victory
    let guard = 0;
    while (state.status !== 'campaign_won' && state.status !== 'lost' && guard < 600) {
      guard++;
      stepOneUnit(state);
      if (state.status === 'map_won') {
        state = createCampaignState(state.seed, state.mapIndex + 1, state.stats);
      }
    }
    return { state, hover: null, effects, screen: 'battle' };
  }

  return { state, hover, effects, screen: 'battle' };
}
