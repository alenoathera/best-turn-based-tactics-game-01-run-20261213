import { CAMPAIGN_MAPS, ENEMY_TYPES, PLAYER_CLASSES, parseMapGrid } from './data.js';
import {
  getActionSpec,
  getAoeTiles,
  getCoverInfo,
  inBounds,
  manhattan,
  tileAt,
  unitAt,
} from './pathfinding.js';
import { COMBAT, createRng } from './tuning.js';

function makeUnit(def, team, x, y, uid, spawnOrder) {
  return {
    uid,
    id: def.id,
    name: def.name,
    role: def.role,
    team,
    x,
    y,
    hp: def.maxHp,
    maxHp: def.maxHp,
    shield: def.startShield || 0,
    move: def.move,
    init: def.init,
    minRange: def.minRange,
    maxRange: def.maxRange,
    dmgMin: def.dmgMin,
    dmgMax: def.dmgMax,
    basicName: def.basicName,
    special: def.special || null,
    specialCd: 0,
    facing: team === 'player' ? 1 : -1,
    statuses: {
      marked: 0,
      burning: 0,
      regen: 0,
    },
    spawnOrder,
  };
}

export function buildTurnQueue(units) {
  return units
    .filter((u) => u.hp > 0)
    .sort((a, b) => {
      if (b.init !== a.init) return b.init - a.init;
      if (a.team !== b.team) return a.team === 'player' ? -1 : 1;
      return a.spawnOrder - b.spawnOrder;
    })
    .map((u) => u.uid);
}

export function createCampaignState(seed = 42, mapIndex = 0, carryStats = null) {
  const mapDef = CAMPAIGN_MAPS[mapIndex] || CAMPAIGN_MAPS[0];
  const grid = parseMapGrid(mapDef);
  const units = [];
  let order = 0;

  for (const sp of mapDef.playerSpawns) {
    const def = PLAYER_CLASSES[sp.cls];
    units.push(makeUnit(def, 'player', sp.x, sp.y, `p-${sp.cls}`, order++));
  }
  const counts = {};
  for (const sp of mapDef.enemySpawns) {
    const def = ENEMY_TYPES[sp.cls];
    counts[sp.cls] = (counts[sp.cls] || 0) + 1;
    const suffix = counts[sp.cls] > 1 ? ` ${counts[sp.cls]}` : '';
    const u = makeUnit(def, 'enemy', sp.x, sp.y, `e-${sp.cls}-${counts[sp.cls]}`, order++);
    u.name = `${def.name}${suffix}`;
    units.push(u);
  }

  const turnQueue = buildTurnQueue(units);
  const stats = carryStats
    ? { ...carryStats }
    : {
        turns: 0,
        dmgDealt: 0,
        dmgTaken: 0,
        healingDone: 0,
        attacksMade: 0,
        attacksHit: 0,
        comboKos: 0,
        enemiesSlain: 0,
      };

  const state = {
    seed: Number(seed) || 42,
    rng: createRng((Number(seed) || 42) + mapIndex * 997),
    mapIndex,
    mapId: mapDef.id,
    mapName: mapDef.name,
    objective: mapDef.objective,
    grid,
    units,
    round: 1,
    turnQueue,
    activeUnitId: turnQueue[0] || null,
    movedThisTurn: false,
    actedThisTurn: false,
    actionMode: 'basic',
    undoSnapshot: null,
    status: 'playing',
    stats,
    logs: [{ text: `${mapDef.name}: ${mapDef.objective}`, tone: 'info' }],
  };
  return state;
}

export function getActiveUnit(state) {
  return state.units.find((u) => u.uid === state.activeUnitId && u.hp > 0) || null;
}

export function addLog(state, text, tone = 'info') {
  state.logs.unshift({ text, tone });
  if (state.logs.length > 24) state.logs.length = 24;
}

export function evaluateHitAndDamage(state, attacker, defender, spec, fromX = attacker.x, fromY = attacker.y) {
  const attTile = tileAt(state.grid, fromX, fromY);
  const defTile = tileAt(state.grid, defender.x, defender.y);
  let hitChance = COMBAT.baseHit;
  let dmgBonus = 0;
  const modifiers = [];

  if (attTile && defTile) {
    if (attTile.elevation > defTile.elevation) {
      hitChance += COMBAT.highGroundHitBonus;
      dmgBonus += COMBAT.highGroundDmgBonus;
      modifiers.push({ label: 'High Ground', value: '+15% Hit, +2 DMG', tone: 'good' });
    } else if (attTile.elevation < defTile.elevation) {
      hitChance -= COMBAT.lowGroundHitPenalty;
      modifiers.push({ label: 'Uphill Target', value: '-10% Hit', tone: 'bad' });
    }
  }

  const cover = getCoverInfo(state.grid, fromX, fromY, defender.x, defender.y);
  if (cover.hasCover) {
    if (spec.ignoresCover) {
      modifiers.push({ label: cover.reason, value: 'Ignored by Skill', tone: 'good' });
    } else {
      hitChance -= cover.bonus;
      modifiers.push({ label: cover.reason, value: `-${cover.bonus}% Hit`, tone: 'bad' });
    }
  }

  if (defender.statuses.marked > 0) {
    hitChance += COMBAT.markedHitBonus;
    dmgBonus += COMBAT.markedDmgBonus;
    modifiers.push({ label: 'Marked Target', value: '+25% Hit, +3 DMG', tone: 'good' });
  }

  hitChance = Math.max(COMBAT.minHit, Math.min(COMBAT.maxHit, hitChance));
  const dmgMin = Math.max(1, spec.dmgMin + dmgBonus);
  const dmgMax = Math.max(dmgMin, spec.dmgMax + dmgBonus);
  return { hitChance, dmgMin, dmgMax, modifiers, cover };
}

export function computeForecast(state, attacker, targetX, targetY, actionMode, fromX = attacker.x, fromY = attacker.y) {
  const spec = getActionSpec(attacker, actionMode);
  const primaryUnit = unitAt(state.units, targetX, targetY);

  if (spec.targetTeam === 'ally') {
    if (!primaryUnit || primaryUnit.team !== attacker.team) return null;
    return {
      isHeal: true,
      spec,
      attacker,
      targetUnit: primaryUnit,
      targetX,
      targetY,
      hitChance: 100,
      healAmount: spec.healAmount,
      shieldAmount: spec.shieldAmount,
      modifiers: [
        { label: 'Restore HP', value: `+${spec.healAmount} HP`, tone: 'good' },
        { label: 'Aegis Shield', value: `+${spec.shieldAmount} SHD`, tone: 'good' },
        { label: 'Regen', value: '+3 HP / 2 turns', tone: 'good' },
      ],
      counter: null,
    };
  }

  const aoePoints = getAoeTiles(targetX, targetY, spec.aoe);
  const hitTargets = aoePoints
    .map((p) => unitAt(state.units, p.x, p.y))
    .filter((u) => u && u.team !== attacker.team);

  const mainTarget = primaryUnit && primaryUnit.team !== attacker.team ? primaryUnit : hitTargets[0] || null;
  if (!mainTarget) return null;

  const evalMain = evaluateHitAndDamage(state, attacker, mainTarget, spec, fromX, fromY);
  const modifiers = [...evalMain.modifiers];
  if (spec.knockback > 0) {
    modifiers.push({ label: 'Knockback', value: `Push ${spec.knockback} tile`, tone: 'good' });
  }
  if (spec.applyStatus) {
    modifiers.push({ label: 'Applies', value: spec.applyStatus.toUpperCase(), tone: 'good' });
  }
  if (spec.aoe === 'cross' && hitTargets.length > 1) {
    modifiers.push({ label: 'Cross AoE', value: `${hitTargets.length} targets`, tone: 'good' });
  }

  let counter = null;
  if (spec.aoe === 'single' && mainTarget.team !== attacker.team) {
    const dist = manhattan(fromX, fromY, mainTarget.x, mainTarget.y);
    if (dist >= mainTarget.minRange && dist <= mainTarget.maxRange) {
      const counterSpec = getActionSpec(mainTarget, 'basic');
      const evalCounter = evaluateHitAndDamage(state, mainTarget, attacker, counterSpec, mainTarget.x, mainTarget.y);
      const cHit = Math.max(COMBAT.minHit, evalCounter.hitChance - COMBAT.counterHitPenalty);
      counter = {
        canCounter: true,
        hitChance: cHit,
        dmgMin: evalCounter.dmgMin,
        dmgMax: evalCounter.dmgMax,
      };
    }
  }

  return {
    isHeal: false,
    spec,
    attacker,
    targetUnit: mainTarget,
    targetX,
    targetY,
    aoePoints,
    hitTargets,
    hitChance: evalMain.hitChance,
    dmgMin: evalMain.dmgMin,
    dmgMax: evalMain.dmgMax,
    modifiers,
    counter,
  };
}

function applyDamage(state, target, rawDmg, isPlayerSource) {
  let rem = rawDmg;
  let absorbed = 0;
  if (target.shield > 0) {
    absorbed = Math.min(target.shield, rem);
    target.shield -= absorbed;
    rem -= absorbed;
  }
  target.hp = Math.max(0, target.hp - rem);
  if (isPlayerSource) {
    state.stats.dmgDealt += rawDmg;
    if (target.hp === 0 && target.team === 'enemy') state.stats.enemiesSlain += 1;
  } else if (target.team === 'player') {
    state.stats.dmgTaken += rawDmg;
  }
  return { hpDmg: rem, absorbed };
}

export function moveUnit(state, unitId, tx, ty) {
  const unit = state.units.find((u) => u.uid === unitId && u.hp > 0);
  if (!unit || state.movedThisTurn || state.actedThisTurn) return { ok: false, events: [] };
  if (unit.x === tx && unit.y === ty) return { ok: false, events: [] };

  state.undoSnapshot = {
    x: unit.x,
    y: unit.y,
    hp: unit.hp,
    shield: unit.shield,
    facing: unit.facing,
  };

  if (tx !== unit.x) unit.facing = tx > unit.x ? 1 : -1;
  unit.x = tx;
  unit.y = ty;
  state.movedThisTurn = true;

  const events = [];
  const tile = tileAt(state.grid, tx, ty);
  if (tile && tile.hazardDmg > 0) {
    const res = applyDamage(state, unit, tile.hazardDmg, false);
    addLog(state, `${unit.name} stepped into Ember Pit (-${tile.hazardDmg} HP)`, 'bad');
    events.push({
      type: 'float',
      x: tx,
      y: ty,
      text: `-${tile.hazardDmg} EMBER`,
      color: '#fb923c',
    });
    if (unit.hp === 0) {
      addLog(state, `${unit.name} perished in the Ember Pit!`, 'bad');
      if (unit.team === 'enemy') state.stats.enemiesSlain += 1;
      checkWinLoss(state);
    }
    void res;
  }
  return { ok: true, events };
}

export function undoMove(state) {
  const unit = getActiveUnit(state);
  if (!unit || !state.movedThisTurn || state.actedThisTurn || !state.undoSnapshot) return false;
  unit.x = state.undoSnapshot.x;
  unit.y = state.undoSnapshot.y;
  unit.hp = state.undoSnapshot.hp;
  unit.shield = state.undoSnapshot.shield;
  unit.facing = state.undoSnapshot.facing;
  state.movedThisTurn = false;
  state.undoSnapshot = null;
  state.status = 'playing';
  addLog(state, `${unit.name} undid movement`, 'info');
  return true;
}

function rollInt(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1));
}

function tryKnockback(state, attacker, defender, steps, events) {
  const dx = Math.sign(defender.x - attacker.x);
  const dy = Math.sign(defender.y - attacker.y);
  const pushX = dx !== 0 ? dx : 0;
  const pushY = dx !== 0 ? 0 : dy;
  if (pushX === 0 && pushY === 0) return;

  for (let i = 0; i < steps; i++) {
    const nx = defender.x + pushX;
    const ny = defender.y + pushY;
    if (!inBounds(nx, ny)) {
      applyDamage(state, defender, COMBAT.knockbackWallDmg, attacker.team === 'player');
      events.push({ type: 'float', x: defender.x, y: defender.y, text: `WALL -${COMBAT.knockbackWallDmg}`, color: '#fbbf24' });
      addLog(state, `${defender.name} slammed into border (-${COMBAT.knockbackWallDmg} HP)`, 'good');
      if (defender.hp === 0 && attacker.team === 'player') state.stats.comboKos += 1;
      break;
    }
    const nTile = tileAt(state.grid, nx, ny);
    const blocker = unitAt(state.units, nx, ny);
    if (!nTile.passable || blocker) {
      applyDamage(state, defender, COMBAT.knockbackWallDmg, attacker.team === 'player');
      events.push({ type: 'float', x: defender.x, y: defender.y, text: `SLAM -${COMBAT.knockbackWallDmg}`, color: '#fbbf24' });
      addLog(state, `${defender.name} collided for -${COMBAT.knockbackWallDmg} HP`, 'good');
      if (defender.hp === 0 && attacker.team === 'player') state.stats.comboKos += 1;
      break;
    }
    defender.x = nx;
    defender.y = ny;
    if (nTile.hazardDmg > 0) {
      const totalHaz = nTile.hazardDmg + COMBAT.knockbackHazardBonus;
      applyDamage(state, defender, totalHaz, attacker.team === 'player');
      events.push({ type: 'float', x: nx, y: ny, text: `HAZARD -${totalHaz}!`, color: '#fb923c' });
      addLog(state, `${defender.name} knocked into Ember Pit (-${totalHaz} HP)!`, 'good');
      if (defender.hp === 0 && attacker.team === 'player') state.stats.comboKos += 1;
    }
  }
}

export function executeAction(state, attackerId, targetX, targetY, actionMode) {
  const attacker = state.units.find((u) => u.uid === attackerId && u.hp > 0);
  if (!attacker || state.actedThisTurn || state.status !== 'playing') return { ok: false, events: [] };

  const spec = getActionSpec(attacker, actionMode);
  if (spec.isSpecial && attacker.specialCd > 0) return { ok: false, events: [] };

  if (targetX !== attacker.x) attacker.facing = targetX > attacker.x ? 1 : -1;
  const events = [];

  if (spec.selfShield > 0) {
    attacker.shield += spec.selfShield;
    events.push({ type: 'float', x: attacker.x, y: attacker.y, text: `+${spec.selfShield} SHD`, color: '#38bdf8' });
  }

  if (spec.targetTeam === 'ally') {
    const ally = unitAt(state.units, targetX, targetY);
    if (!ally || ally.team !== attacker.team) return { ok: false, events: [] };
    const before = ally.hp;
    ally.hp = Math.min(ally.maxHp, ally.hp + spec.healAmount);
    const healed = ally.hp - before;
    ally.shield += spec.shieldAmount;
    if (spec.applyStatus) ally.statuses[spec.applyStatus] = 2;
    state.stats.healingDone += healed;
    events.push({ type: 'heal', fromX: attacker.x, fromY: attacker.y, toX: ally.x, toY: ally.y });
    events.push({ type: 'float', x: ally.x, y: ally.y, text: `+${healed} HP +${spec.shieldAmount} SHD`, color: '#34d399' });
    addLog(state, `${attacker.name} used ${spec.name} on ${ally.name} (+${healed} HP, +${spec.shieldAmount} Shield)`, 'good');
  } else {
    const aoeTiles = getAoeTiles(targetX, targetY, spec.aoe);
    const targets = aoeTiles
      .map((p) => unitAt(state.units, p.x, p.y))
      .filter((u) => u && u.team !== attacker.team);
    if (targets.length === 0) return { ok: false, events: [] };

    events.push({ type: 'attack', fromX: attacker.x, fromY: attacker.y, toX: targetX, toY: targetY, aoeTiles, team: attacker.team });

    for (const def of targets) {
      const evalRes = evaluateHitAndDamage(state, attacker, def, spec);
      if (attacker.team === 'player') state.stats.attacksMade += 1;

      const roll = state.rng() * 100;
      if (roll < evalRes.hitChance) {
        if (attacker.team === 'player') state.stats.attacksHit += 1;
        const dmg = rollInt(state.rng, evalRes.dmgMin, evalRes.dmgMax);
        const wasMarked = def.statuses.marked > 0;
        applyDamage(state, def, dmg, attacker.team === 'player');
        if (def.hp === 0 && wasMarked && attacker.team === 'player') state.stats.comboKos += 1;

        const why = evalRes.modifiers.find((m) => m.tone === 'good')?.label || '';
        const label = why ? `-${dmg} (${why})` : `-${dmg}`;
        events.push({ type: 'float', x: def.x, y: def.y, text: label, color: '#f8fafc' });
        addLog(
          state,
          `${attacker.name} hit ${def.name} with ${spec.name} for ${dmg} DMG${why ? ` [${why}]` : ''}`,
          attacker.team === 'player' ? 'good' : 'bad'
        );

        if (def.hp > 0 && spec.applyStatus) {
          def.statuses[spec.applyStatus] = 2;
          events.push({ type: 'float', x: def.x, y: def.y, text: spec.applyStatus.toUpperCase(), color: '#fbbf24' });
        }
        if (def.hp > 0 && spec.knockback > 0) {
          tryKnockback(state, attacker, def, spec.knockback, events);
        }
      } else {
        const missReason = evalRes.cover.hasCover && !spec.ignoresCover
          ? 'COVER'
          : evalRes.modifiers.some((m) => m.label === 'Uphill Target')
          ? 'UPHILL'
          : 'DODGE';
        events.push({ type: 'float', x: def.x, y: def.y, text: `MISS (${missReason})`, color: '#94a3b8' });
        addLog(state, `${attacker.name} missed ${def.name} (${missReason}, ${evalRes.hitChance}%)`, 'info');
      }
    }

    // Counterattack check for single-target attacks
    if (spec.aoe === 'single') {
      const def = targets[0];
      if (def.hp > 0 && attacker.hp > 0) {
        const dist = manhattan(attacker.x, attacker.y, def.x, def.y);
        if (dist >= def.minRange && dist <= def.maxRange) {
          const cSpec = getActionSpec(def, 'basic');
          const cEval = evaluateHitAndDamage(state, def, attacker, cSpec);
          const cHit = Math.max(COMBAT.minHit, cEval.hitChance - COMBAT.counterHitPenalty);
          events.push({ type: 'attack', fromX: def.x, fromY: def.y, toX: attacker.x, toY: attacker.y, aoeTiles: [{ x: attacker.x, y: attacker.y }], team: def.team });
          if (state.rng() * 100 < cHit) {
            const cDmg = rollInt(state.rng, cEval.dmgMin, cEval.dmgMax);
            applyDamage(state, attacker, cDmg, def.team === 'player');
            events.push({ type: 'float', x: attacker.x, y: attacker.y, text: `COUNTER -${cDmg}`, color: '#fda4af' });
            addLog(state, `${def.name} countered ${attacker.name} for ${cDmg} DMG`, def.team === 'player' ? 'good' : 'bad');
          } else {
            events.push({ type: 'float', x: attacker.x, y: attacker.y, text: 'COUNTER MISS', color: '#94a3b8' });
          }
        }
      }
    }
  }

  if (spec.isSpecial) attacker.specialCd = COMBAT.specialCooldown;
  state.actedThisTurn = true;
  state.undoSnapshot = null;
  state.stats.turns += 1;
  checkWinLoss(state);
  return { ok: true, events };
}

export function checkWinLoss(state) {
  const playersAlive = state.units.some((u) => u.team === 'player' && u.hp > 0);
  const enemiesAlive = state.units.some((u) => u.team === 'enemy' && u.hp > 0);
  if (!playersAlive) {
    state.status = 'lost';
    addLog(state, 'Squad defeated! Retreat and regroup.', 'bad');
  } else if (!enemiesAlive) {
    state.status = state.mapIndex >= CAMPAIGN_MAPS.length - 1 ? 'campaign_won' : 'map_won';
    addLog(
      state,
      state.status === 'campaign_won' ? 'Citadel secured! Campaign Victory!' : `${state.mapName} cleared!`,
      'good'
    );
  }
  return state.status;
}

export function endUnitTurn(state) {
  if (state.status !== 'playing') return { events: [] };
  const events = [];
  const prev = getActiveUnit(state);
  if (prev && prev.hp > 0) {
    if (prev.specialCd > 0) prev.specialCd -= 1;
  }

  // Find next alive unit in queue; if queue exhausted, start new round
  const curIdx = state.turnQueue.indexOf(state.activeUnitId);
  let nextUid = null;
  for (let i = curIdx + 1; i < state.turnQueue.length; i++) {
    const cand = state.units.find((u) => u.uid === state.turnQueue[i] && u.hp > 0);
    if (cand) {
      nextUid = cand.uid;
      break;
    }
  }

  if (!nextUid) {
    state.round += 1;
    state.turnQueue = buildTurnQueue(state.units);
    nextUid = state.turnQueue[0] || null;
    addLog(state, `--- Round ${state.round} ---`, 'info');
  }

  state.activeUnitId = nextUid;
  state.movedThisTurn = false;
  state.actedThisTurn = false;
  state.actionMode = 'basic';
  state.undoSnapshot = null;

  const nextUnit = getActiveUnit(state);
  if (nextUnit) {
    // Tick start-of-turn statuses (regen / burn / marked decay)
    if (nextUnit.statuses.regen > 0) {
      const before = nextUnit.hp;
      nextUnit.hp = Math.min(nextUnit.maxHp, nextUnit.hp + COMBAT.regenHeal);
      const gained = nextUnit.hp - before;
      nextUnit.statuses.regen -= 1;
      if (gained > 0) {
        state.stats.healingDone += gained;
        events.push({ type: 'float', x: nextUnit.x, y: nextUnit.y, text: `+${gained} REGEN`, color: '#34d399' });
      }
    }
    if (nextUnit.statuses.burning > 0) {
      applyDamage(state, nextUnit, COMBAT.burnDmg, nextUnit.team === 'enemy');
      nextUnit.statuses.burning -= 1;
      events.push({ type: 'float', x: nextUnit.x, y: nextUnit.y, text: `-${COMBAT.burnDmg} BURN`, color: '#fb923c' });
      addLog(state, `${nextUnit.name} took ${COMBAT.burnDmg} Burn DMG`, 'info');
      if (nextUnit.hp === 0) {
        if (nextUnit.team === 'enemy') state.stats.comboKos += 1;
        checkWinLoss(state);
        if (state.status === 'playing') {
          const skip = endUnitTurn(state);
          events.push(...skip.events);
        }
      }
    }
    if (nextUnit.statuses.marked > 0) {
      nextUnit.statuses.marked -= 1;
    }
  }
  return { events };
}
