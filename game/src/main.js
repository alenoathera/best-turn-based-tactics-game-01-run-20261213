import { chooseBestTurnPlan } from './ai.js';
import { CAMPAIGN_MAPS, PLAYER_CLASSES } from './data.js';
import { attachInput } from './input.js';
import {
  computeReachable,
  getActionSpec,
  getValidTargetTiles,
  reconstructPath,
  tileAt,
  unitAt,
} from './pathfinding.js';
import { drawMiniUnitIcon, renderBoard } from './render.js';
import {
  computeForecast,
  createCampaignState,
  endUnitTurn,
  executeAction,
  getActiveUnit,
  moveUnit,
  undoMove,
} from './rules.js';
import { stageShotState } from './shots.js';
import { isMuted, playSfx, toggleMute } from './sound.js';

const params = new URLSearchParams(window.location.search);
const seedParam = Number(params.get('seed')) || 42;
const shotParam = params.get('shot');

const els = {
  canvas: document.getElementById('board-canvas'),
  mapTitle: document.getElementById('hud-map'),
  objective: document.getElementById('hud-objective'),
  round: document.getElementById('hud-round'),
  turnStrip: document.getElementById('turn-strip'),
  btnMute: document.getElementById('btn-mute'),
  btnPause: document.getElementById('btn-pause'),
  unitCard: document.getElementById('unit-card'),
  forecastCard: document.getElementById('forecast-card'),
  logList: document.getElementById('log-list'),
  modalOverlay: document.getElementById('modal-overlay'),
  modalBody: document.getElementById('modal-body'),
};

const ctx = els.canvas.getContext('2d');

let state = createCampaignState(seedParam, 0);
let ui = {
  screen: 'title', // 'title' | 'battle' | 'pause'
  hover: null,
  inspectedUnitUid: null,
  reachable: new Map(),
  validTargets: [],
  hoverPath: [],
  effects: [],
  aiBusy: false,
};

function spawnEffects(events) {
  const now = performance.now();
  for (const ev of events) {
    ui.effects.push({
      ...ev,
      born: now,
      duration: ev.type === 'float' ? 1300 : 320,
    });
  }
}

function refreshOverlays() {
  const active = getActiveUnit(state);
  if (active && active.team === 'player' && state.status === 'playing') {
    ui.reachable = !state.movedThisTurn && !state.actedThisTurn ? computeReachable(state, active) : new Map();
    ui.validTargets = !state.actedThisTurn ? getValidTargetTiles(state, active, state.actionMode) : [];
  } else {
    ui.reachable = new Map();
    ui.validTargets = [];
  }
  const hoveringTarget = ui.hover && ui.validTargets.some((t) => t.x === ui.hover.x && t.y === ui.hover.y);
  if (ui.hover && !hoveringTarget && active && active.team === 'player' && !state.movedThisTurn) {
    ui.hoverPath = reconstructPath(ui.reachable, ui.hover.x, ui.hover.y);
  } else {
    ui.hoverPath = [];
  }
}

function renderTurnStrip() {
  els.turnStrip.innerHTML = '';
  const active = getActiveUnit(state);
  const queue = state.turnQueue
    .map((uid) => state.units.find((u) => u.uid === uid && u.hp > 0))
    .filter(Boolean);

  // Rotate so active unit is first
  const idx = active ? queue.findIndex((u) => u.uid === active.uid) : 0;
  const ordered = idx >= 0 ? [...queue.slice(idx), ...queue.slice(0, idx)] : queue;

  for (const u of ordered.slice(0, 8)) {
    const chip = document.createElement('div');
    chip.className = `turn-chip ${u.team} ${active && active.uid === u.uid ? 'active' : ''}`;
    const c = document.createElement('canvas');
    c.width = 28;
    c.height = 28;
    drawMiniUnitIcon(c, u.id, u.team);
    const label = document.createElement('span');
    label.textContent = u.name.replace('Iron ', '');
    chip.appendChild(c);
    chip.appendChild(label);
    els.turnStrip.appendChild(chip);
  }
}

function renderUnitCard() {
  const active = getActiveUnit(state);
  const inspected = ui.inspectedUnitUid
    ? state.units.find((u) => u.uid === ui.inspectedUnitUid && u.hp > 0)
    : null;
  const shown = inspected || active;

  if (!shown) {
    els.unitCard.innerHTML = '<div class="muted">No active unit</div>';
    return;
  }

  const isActivePlayer = active && shown.uid === active.uid && active.team === 'player' && state.status === 'playing';
  const basicSpec = getActionSpec(shown, 'basic');
  const specialSpec = shown.special ? getActionSpec(shown, 'special') : null;

  const statuses = [];
  if (shown.statuses.marked > 0) statuses.push(`<span class="pill warn">Marked (${shown.statuses.marked})</span>`);
  if (shown.statuses.burning > 0) statuses.push(`<span class="pill bad">Burning (${shown.statuses.burning})</span>`);
  if (shown.statuses.regen > 0) statuses.push(`<span class="pill good">Regen (${shown.statuses.regen})</span>`);

  const cdText = shown.specialCd > 0 ? `CD ${shown.specialCd}` : 'Ready';

  els.unitCard.innerHTML = `
    <div class="card-header">
      <canvas id="card-portrait" width="46" height="46"></canvas>
      <div class="card-title">
        <div class="name-row">
          <strong>${shown.name}</strong>
          <span class="team-tag ${shown.team}">${shown.role}</span>
        </div>
        <div class="stat-row">
          <span>HP <b>${shown.hp}/${shown.maxHp}</b></span>
          ${shown.shield > 0 ? `<span class="shd">SHD <b>+${shown.shield}</b></span>` : ''}
          <span>MOV <b>${shown.move}</b></span>
          <span>RNG <b>${shown.minRange}-${shown.maxRange}</b></span>
          <span>DMG <b>${shown.dmgMin}-${shown.dmgMax}</b></span>
        </div>
      </div>
    </div>
    ${statuses.length ? `<div class="status-row">${statuses.join('')}</div>` : ''}
    ${
      isActivePlayer
        ? `
      <div class="ability-list">
        <button class="ability-btn ${state.actionMode === 'basic' ? 'selected' : ''}" data-mode="basic" ${state.actedThisTurn ? 'disabled' : ''}>
          <div class="ab-top"><span>[1] ${basicSpec.name}</span><span class="ab-rng">RNG ${basicSpec.minRange}-${basicSpec.maxRange}</span></div>
          <div class="ab-desc">${basicSpec.dmgMin}-${basicSpec.dmgMax} DMG</div>
        </button>
        ${
          specialSpec
            ? `
        <button class="ability-btn ${state.actionMode === 'special' ? 'selected' : ''}" data-mode="special" ${
                state.actedThisTurn || shown.specialCd > 0 ? 'disabled' : ''
              }>
          <div class="ab-top"><span>[2] ${specialSpec.name}</span><span class="ab-cd ${shown.specialCd > 0 ? 'cooling' : ''}">${cdText}</span></div>
          <div class="ab-desc">${shown.special.desc}</div>
        </button>`
            : ''
        }
      </div>
      <div class="turn-actions">
        <button id="btn-undo" class="btn-secondary" ${!state.movedThisTurn || state.actedThisTurn ? 'disabled' : ''}>Undo Move [U]</button>
        <button id="btn-wait" class="btn-primary">End Turn [W]</button>
      </div>`
        : `<div class="muted small-note">${shown.team === 'enemy' ? 'Enemy unit — inspect terrain & threat range.' : 'Waiting for turn order.'}</div>`
    }
  `;

  const port = document.getElementById('card-portrait');
  if (port) drawMiniUnitIcon(port, shown.id, shown.team);

  els.unitCard.querySelectorAll('.ability-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.actionMode = btn.dataset.mode;
      playSfx('select');
      refreshOverlays();
      syncHud();
    });
  });
  const undoBtn = document.getElementById('btn-undo');
  if (undoBtn) undoBtn.addEventListener('click', handleUndo);
  const waitBtn = document.getElementById('btn-wait');
  if (waitBtn) waitBtn.addEventListener('click', handleEndTurn);
}

function renderForecastCard() {
  const active = getActiveUnit(state);
  const pos = ui.hover;

  if (active && active.team === 'player' && !state.actedThisTurn && pos && state.status === 'playing') {
    const isTarget = ui.validTargets.some((t) => t.x === pos.x && t.y === pos.y);
    if (isTarget) {
      const fc = computeForecast(state, active, pos.x, pos.y, state.actionMode);
      if (fc) {
        const tgt = fc.targetUnit;
        const projHp = fc.isHeal
          ? Math.min(tgt.maxHp, tgt.hp + fc.healAmount)
          : Math.max(0, tgt.hp - Math.max(0, fc.dmgMin - tgt.shield));
        const modHtml = fc.modifiers
          .map((m) => `<div class="mod-chip ${m.tone}"><span>${m.label}</span><b>${m.value}</b></div>`)
          .join('');

        els.forecastCard.innerHTML = `
          <div class="fc-head ${fc.isHeal ? 'heal' : 'attack'}">
            <span>${fc.isHeal ? 'SUPPORT FORECAST' : 'DAMAGE FORECAST'}</span>
            <strong>${fc.spec.name}</strong>
          </div>
          <div class="fc-matchup">
            <span>${active.name} &rarr; <b>${tgt.name}</b></span>
            <span class="hp-preview">${tgt.hp} &rarr; ${projHp} / ${tgt.maxHp} HP</span>
          </div>
          <div class="fc-numbers">
            <div class="fc-big">
              <div class="fc-lbl">HIT</div>
              <div class="fc-val">${fc.hitChance}%</div>
            </div>
            <div class="fc-big">
              <div class="fc-lbl">${fc.isHeal ? 'HEAL' : 'DAMAGE'}</div>
              <div class="fc-val">${fc.isHeal ? `+${fc.healAmount} HP` : `${fc.dmgMin}-${fc.dmgMax}`}</div>
            </div>
          </div>
          <div class="mod-list">${modHtml || '<div class="muted">No terrain modifiers</div>'}</div>
          ${
            fc.counter && fc.counter.canCounter
              ? `<div class="fc-counter">Counterattack risk: <b>${fc.counter.dmgMin}-${fc.counter.dmgMax} DMG @ ${fc.counter.hitChance}%</b></div>`
              : `<div class="fc-nocounter">${fc.isHeal ? 'Click or press Enter to cast' : 'No counterattack — safe strike'}</div>`
          }
        `;
        return;
      }
    }
  }

  // Fallback: Terrain & Hover Inspector
  if (pos) {
    const tile = tileAt(state.grid, pos.x, pos.y);
    const occ = unitAt(state.units, pos.x, pos.y);
    const coord = `${'ABCDEFGHIJ'[pos.x]}${pos.y + 1}`;
    els.forecastCard.innerHTML = `
      <div class="fc-head neutral">
        <span>TERRAIN (${coord})</span>
        <strong>${tile.name}</strong>
      </div>
      <div class="muted">${tile.desc}</div>
      ${
        occ
          ? `<div class="fc-occ"><b>${occ.name}</b> (${occ.role}) &bull; HP ${occ.hp}/${occ.maxHp}${
              occ.shield > 0 ? ` +${occ.shield} SHD` : ''
            } &bull; RNG ${occ.minRange}-${occ.maxRange}</div>`
          : '<div class="muted small-note">Hover an enemy/ally in range for Damage Forecast.</div>'
      }
    `;
  } else {
    els.forecastCard.innerHTML = `
      <div class="fc-head neutral"><span>TACTICAL GUIDE</span><strong>Hover Board</strong></div>
      <div class="muted">Blue tiles = Move &bull; Dashed = Range &bull; Red = Target. Hover a target to inspect Hit % &amp; modifiers before attacking.</div>
    `;
  }
}

function renderLogs() {
  els.logList.innerHTML = state.logs
    .slice(0, 5)
    .map((l) => `<div class="log-item ${l.tone}">${l.text}</div>`)
    .join('');
}

function renderModal() {
  if (ui.screen === 'title') {
    const roster = Object.values(PLAYER_CLASSES)
      .map(
        (c) => `<div class="roster-item"><b>${c.name}</b><span>${c.role} &bull; ${c.special.name}</span></div>`
      )
      .join('');
    els.modalOverlay.classList.remove('hidden');
    els.modalBody.innerHTML = `
      <div class="modal-badge">TURN-BASED SQUAD TACTICS</div>
      <h1>STONEWARD</h1>
      <p class="modal-sub">Command 4 heroes across 3 elevated strongholds. Stack High Ground, Cover, Marks, Burn, and Knockback into Ember Pits.</p>
      <div class="roster-grid">${roster}</div>
      <div class="modal-actions">
        <button id="btn-start" class="btn-primary btn-lg">Start Campaign [Enter]</button>
        <button id="btn-m2" class="btn-secondary">Map II</button>
        <button id="btn-m3" class="btn-secondary">Map III</button>
      </div>
      <div class="controls-note">Mouse: Click tile/target &bull; Keys: Arrows move cursor, Enter confirm, 1/2 skill, U undo, W end turn</div>
    `;
    document.getElementById('btn-start').addEventListener('click', () => startBattle(0));
    document.getElementById('btn-m2').addEventListener('click', () => startBattle(1));
    document.getElementById('btn-m3').addEventListener('click', () => startBattle(2));
    return;
  }

  if (ui.screen === 'pause') {
    els.modalOverlay.classList.remove('hidden');
    els.modalBody.innerHTML = `
      <div class="modal-badge">PAUSED</div>
      <h2>${state.mapName}</h2>
      <p class="modal-sub">Arrows/Mouse to select &bull; 1/2 switch attack/ability &bull; U Undo Move &bull; W/E End Turn &bull; M Mute</p>
      <div class="modal-actions">
        <button id="btn-resume" class="btn-primary btn-lg">Resume [Esc]</button>
        <button id="btn-restart-map" class="btn-secondary">Restart Map</button>
        <button id="btn-to-title" class="btn-secondary">Title Screen</button>
      </div>
    `;
    document.getElementById('btn-resume').addEventListener('click', () => {
      ui.screen = 'battle';
      renderModal();
    });
    document.getElementById('btn-restart-map').addEventListener('click', () => startBattle(state.mapIndex));
    document.getElementById('btn-to-title').addEventListener('click', () => {
      ui.screen = 'title';
      renderModal();
    });
    return;
  }

  if (state.status === 'map_won' || state.status === 'campaign_won' || state.status === 'lost') {
    const isWin = state.status !== 'lost';
    const acc = state.stats.attacksMade > 0 ? Math.round((state.stats.attacksHit / state.stats.attacksMade) * 100) : 100;
    const alivePlayers = state.units.filter((u) => u.team === 'player' && u.hp > 0).length;
    const title =
      state.status === 'campaign_won'
        ? 'CAMPAIGN VICTORY'
        : state.status === 'map_won'
        ? 'STRONGHOLD SECURED'
        : 'SQUAD DEFEATED';

    els.modalOverlay.classList.remove('hidden');
    els.modalBody.innerHTML = `
      <div class="modal-badge ${isWin ? 'win' : 'lose'}">${state.mapName}</div>
      <h2>${title}</h2>
      <div class="stats-grid">
        <div class="stat-box"><span>Turns Acted</span><b>${state.stats.turns}</b></div>
        <div class="stat-box"><span>Damage Dealt</span><b>${state.stats.dmgDealt}</b></div>
        <div class="stat-box"><span>Accuracy</span><b>${acc}%</b></div>
        <div class="stat-box"><span>Healing Done</span><b>${state.stats.healingDone}</b></div>
        <div class="stat-box"><span>Combo / Hazard KOs</span><b>${state.stats.comboKos}</b></div>
        <div class="stat-box"><span>Heroes Standing</span><b>${alivePlayers} / 4</b></div>
      </div>
      <div class="modal-actions">
        ${
          state.status === 'map_won'
            ? `<button id="btn-next-map" class="btn-primary btn-lg">Advance to ${CAMPAIGN_MAPS[state.mapIndex + 1].name} [Enter]</button>`
            : `<button id="btn-play-again" class="btn-primary btn-lg">${isWin ? 'Play Again [Enter]' : 'Retry Map [Enter]'}</button>`
        }
        <button id="btn-back-title" class="btn-secondary">Title Screen</button>
      </div>
    `;
    const nextBtn = document.getElementById('btn-next-map');
    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        state = createCampaignState(state.seed, state.mapIndex + 1, state.stats);
        afterStateTransition();
      });
    }
    const retryBtn = document.getElementById('btn-play-again');
    if (retryBtn) {
      retryBtn.addEventListener('click', () => {
        const idx = state.status === 'campaign_won' ? 0 : state.mapIndex;
        startBattle(idx);
      });
    }
    document.getElementById('btn-back-title').addEventListener('click', () => {
      ui.screen = 'title';
      renderModal();
    });
    return;
  }

  els.modalOverlay.classList.add('hidden');
}

function syncHud() {
  els.mapTitle.textContent = state.mapName;
  els.objective.textContent = state.objective;
  els.round.textContent = `Round ${state.round}`;
  els.btnMute.textContent = isMuted() ? 'Sound: Off' : 'Sound: On';
  renderTurnStrip();
  renderUnitCard();
  renderForecastCard();
  renderLogs();
  renderModal();
}

function afterStateTransition() {
  ui.screen = 'battle';
  ui.inspectedUnitUid = null;
  const active = getActiveUnit(state);
  if (active) ui.hover = { x: active.x, y: active.y };
  refreshOverlays();
  syncHud();
  maybeRunEnemyTurn();
}

function startBattle(mapIndex) {
  state = createCampaignState(seedParam, mapIndex);
  ui.effects = [];
  afterStateTransition();
}

function maybeRunEnemyTurn() {
  if (ui.aiBusy || state.status !== 'playing' || shotParam) return;
  const active = getActiveUnit(state);
  if (!active || active.team !== 'enemy') return;

  ui.aiBusy = true;
  const plan = chooseBestTurnPlan(state, active);

  setTimeout(() => {
    if (state.status !== 'playing') {
      ui.aiBusy = false;
      syncHud();
      return;
    }
    if (plan.moveTo && (plan.moveTo.x !== active.x || plan.moveTo.y !== active.y)) {
      const mRes = moveUnit(state, active.uid, plan.moveTo.x, plan.moveTo.y);
      spawnEffects(mRes.events);
      playSfx('move');
    }
    refreshOverlays();
    syncHud();

    setTimeout(() => {
      if (state.status === 'playing' && plan.action) {
        const aRes = executeAction(state, active.uid, plan.action.targetX, plan.action.targetY, plan.action.mode);
        spawnEffects(aRes.events);
        playSfx(aRes.events.some((e) => e.text && e.text.startsWith('MISS')) ? 'miss' : 'hit');
      }
      if (state.status === 'playing') {
        const eRes = endUnitTurn(state);
        spawnEffects(eRes.events);
      } else if (state.status === 'map_won' || state.status === 'campaign_won') {
        playSfx('win');
      }
      ui.aiBusy = false;
      const nextAct = getActiveUnit(state);
      if (nextAct) ui.hover = { x: nextAct.x, y: nextAct.y };
      refreshOverlays();
      syncHud();
      maybeRunEnemyTurn();
    }, 320);
  }, 260);
}

function handleUndo() {
  if (ui.aiBusy || state.status !== 'playing') return;
  if (undoMove(state)) {
    playSfx('select');
    refreshOverlays();
    syncHud();
  }
}

function handleEndTurn() {
  if (ui.aiBusy || state.status !== 'playing') return;
  const active = getActiveUnit(state);
  if (!active || active.team !== 'player') return;
  const res = endUnitTurn(state);
  spawnEffects(res.events);
  ui.inspectedUnitUid = null;
  playSfx('select');
  refreshOverlays();
  syncHud();
  maybeRunEnemyTurn();
}

function handleTileActivate(pos) {
  if (ui.aiBusy || ui.screen !== 'battle' || state.status !== 'playing') return;
  const active = getActiveUnit(state);
  if (!active || active.team !== 'player') return;

  // 1. Check if valid action target
  const isTarget = !state.actedThisTurn && ui.validTargets.some((t) => t.x === pos.x && t.y === pos.y);
  if (isTarget) {
    const res = executeAction(state, active.uid, pos.x, pos.y, state.actionMode);
    if (res.ok) {
      spawnEffects(res.events);
      const spec = getActionSpec(active, state.actionMode);
      playSfx(spec.targetTeam === 'ally' ? 'heal' : 'hit');
      if (state.status === 'playing') {
        const eRes = endUnitTurn(state);
        spawnEffects(eRes.events);
      } else if (state.status === 'map_won' || state.status === 'campaign_won') {
        playSfx('win');
      }
      ui.inspectedUnitUid = null;
      refreshOverlays();
      syncHud();
      maybeRunEnemyTurn();
    }
    return;
  }

  // 2. Check if reachable move tile
  const key = `${pos.x},${pos.y}`;
  if (!state.movedThisTurn && !state.actedThisTurn && ui.reachable.has(key) && (pos.x !== active.x || pos.y !== active.y)) {
    const res = moveUnit(state, active.uid, pos.x, pos.y);
    if (res.ok) {
      spawnEffects(res.events);
      playSfx('move');
      ui.inspectedUnitUid = null;
      refreshOverlays();
      syncHud();
    }
    return;
  }

  // 3. Otherwise inspect unit on tile
  const occ = unitAt(state.units, pos.x, pos.y);
  ui.inspectedUnitUid = occ ? occ.uid : null;
  playSfx('select');
  syncHud();
}

els.btnMute.addEventListener('click', () => {
  toggleMute();
  syncHud();
});

els.btnPause.addEventListener('click', () => {
  if (ui.screen === 'battle') ui.screen = 'pause';
  else if (ui.screen === 'pause') ui.screen = 'battle';
  syncHud();
});

attachInput({
  canvas: els.canvas,
  getUi: () => ui,
  getState: () => state,
  onTileHover: (pos) => {
    if (ui.hover && ui.hover.x === pos.x && ui.hover.y === pos.y) return;
    ui.hover = pos;
    refreshOverlays();
    renderForecastCard();
  },
  onTileActivate: handleTileActivate,
  onSetMode: (mode) => {
    const active = getActiveUnit(state);
    if (!active || active.team !== 'player' || state.actedThisTurn) return;
    if (mode === 'special' && (!active.special || active.specialCd > 0)) return;
    state.actionMode = mode;
    playSfx('select');
    refreshOverlays();
    syncHud();
  },
  onUndo: handleUndo,
  onEndTurn: handleEndTurn,
  onToggleMute: () => {
    toggleMute();
    syncHud();
  },
  onTogglePause: () => {
    if (ui.screen === 'battle' && state.status === 'playing') ui.screen = 'pause';
    else if (ui.screen === 'pause') ui.screen = 'battle';
    syncHud();
  },
  onConfirmModal: () => {
    if (ui.screen === 'title') startBattle(0);
    else if (state.status === 'map_won') {
      state = createCampaignState(state.seed, state.mapIndex + 1, state.stats);
      afterStateTransition();
    } else if (state.status === 'campaign_won') startBattle(0);
    else if (state.status === 'lost') startBattle(state.mapIndex);
  },
});

function frame(now) {
  ui.effects = ui.effects.filter((fx) => now - fx.born < fx.duration);
  renderBoard(ctx, els.canvas, state, ui, now);
  requestAnimationFrame(frame);
}

if (shotParam) {
  const staged = stageShotState(shotParam, seedParam);
  state = staged.state;
  ui.hover = staged.hover;
  ui.effects = staged.effects;
  ui.screen = staged.screen;
  refreshOverlays();
  syncHud();
  requestAnimationFrame((now) => {
    renderBoard(ctx, els.canvas, state, ui, now);
    requestAnimationFrame((now2) => {
      renderBoard(ctx, els.canvas, state, ui, now2);
      window.__shotReady = true;
    });
  });
} else {
  refreshOverlays();
  syncHud();
  requestAnimationFrame(frame);
}
