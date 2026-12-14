import { getActionSpec, getAoeTiles, keyOf, manhattan, tileAt, unitAt } from './pathfinding.js';
import { getActiveUnit } from './rules.js';
import { GRID_COLS, GRID_ROWS, PALETTE } from './tuning.js';

const COL_LABELS = 'ABCDEFGHIJ'.split('');

export function computeBoardLayout(canvas) {
  const w = canvas.width;
  const h = canvas.height;
  const padLeft = 36;
  const padTop = 30;
  const padRight = 18;
  const padBottom = 18;
  const tileW = Math.floor((w - padLeft - padRight) / GRID_COLS);
  const tileH = Math.floor((h - padTop - padBottom) / GRID_ROWS);
  const size = Math.max(40, Math.min(tileW, tileH));
  const boardW = size * GRID_COLS;
  const boardH = size * GRID_ROWS;
  const originX = Math.floor((w - boardW + padLeft - padRight) / 2);
  const originY = Math.floor((h - boardH + padTop - padBottom) / 2);
  return { originX, originY, size, boardW, boardH };
}

export function screenToGrid(canvas, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  const cx = (clientX - rect.left) * scaleX;
  const cy = (clientY - rect.top) * scaleY;
  const layout = computeBoardLayout(canvas);
  const gx = Math.floor((cx - layout.originX) / layout.size);
  const gy = Math.floor((cy - layout.originY) / layout.size);
  if (gx < 0 || gx >= GRID_COLS || gy < 0 || gy >= GRID_ROWS) return null;
  return { x: gx, y: gy };
}

function drawTile(ctx, tile, x, y, size, gx, gy) {
  const checker = (gx + gy) % 2 === 0;
  let fill = checker ? '#253141' : '#2a3748';
  let topLip = null;

  if (tile.id === 'high') {
    fill = checker ? '#3c4f66' : '#435870';
    topLip = '#6d89a8';
  } else if (tile.id === 'cover') {
    fill = checker ? '#354150' : '#3a4757';
  } else if (tile.id === 'rough') {
    fill = checker ? '#2e362b' : '#343c30';
  } else if (tile.id === 'hazard') {
    fill = '#441f1c';
  } else if (tile.id === 'wall') {
    fill = '#131922';
  }

  ctx.fillStyle = fill;
  ctx.fillRect(x + 1, y + 1, size - 2, size - 2);

  if (tile.id === 'high') {
    ctx.fillStyle = topLip;
    ctx.fillRect(x + 2, y + 2, size - 4, 5);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.fillRect(x + 2, y + size - 6, size - 4, 4);
    // Elevation chevron +1 badge
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `700 ${Math.round(size * 0.16)}px system-ui, sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('+1', x + size - 6, y + 8);
  } else if (tile.id === 'cover') {
    // Low stone barricade along bottom-left corner + shield pip
    ctx.fillStyle = '#64748b';
    ctx.fillRect(x + 6, y + 6, size - 12, 8);
    ctx.fillStyle = '#94a3b8';
    ctx.fillRect(x + 8, y + 7, (size - 18) * 0.45, 5);
    ctx.fillRect(x + 12 + (size - 18) * 0.5, y + 7, (size - 18) * 0.45, 5);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = `700 ${Math.round(size * 0.14)}px system-ui, sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('COV', x + size - 5, y + 15);
  } else if (tile.id === 'rough') {
    ctx.strokeStyle = 'rgba(163, 177, 138, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + 10, y + size * 0.65);
    ctx.quadraticCurveTo(x + size * 0.35, y + size * 0.55, x + size * 0.5, y + size * 0.65);
    ctx.quadraticCurveTo(x + size * 0.7, y + size * 0.75, x + size - 10, y + size * 0.65);
    ctx.stroke();
    ctx.fillStyle = '#a3b18a';
    ctx.font = `700 ${Math.round(size * 0.14)}px system-ui, sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('2x', x + size - 6, y + 6);
  } else if (tile.id === 'hazard') {
    ctx.strokeStyle = '#f97316';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x + 12, y + size * 0.35);
    ctx.lineTo(x + size * 0.45, y + size * 0.55);
    ctx.lineTo(x + size * 0.75, y + size * 0.38);
    ctx.moveTo(x + size * 0.35, y + size * 0.75);
    ctx.lineTo(x + size * 0.65, y + size * 0.6);
    ctx.stroke();
    ctx.fillStyle = '#fdba74';
    ctx.font = `700 ${Math.round(size * 0.15)}px system-ui, sans-serif`;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText('-4', x + size - 6, y + 6);
  } else if (tile.id === 'wall') {
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(x + 6, y + 6, size - 12, size - 12);
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 6, y + 6, size - 12, size - 12);
    ctx.beginPath();
    ctx.moveTo(x + 10, y + 10);
    ctx.lineTo(x + size - 10, y + size - 10);
    ctx.moveTo(x + size - 10, y + 10);
    ctx.lineTo(x + 10, y + size - 10);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(15, 23, 42, 0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, size - 1, size - 1);
}

export function drawUnitSilhouette(ctx, clsId, team, cx, cy, r) {
  const main = team === 'player' ? PALETTE.player : PALETTE.enemy;
  const trim = team === 'player' ? PALETTE.playerTrim : PALETTE.enemyTrim;
  const dark = team === 'player' ? PALETTE.playerDark : PALETTE.enemyDark;

  ctx.save();
  ctx.translate(cx, cy);

  // Base disc
  ctx.fillStyle = dark;
  ctx.beginPath();
  ctx.arc(0, r * 0.1, r * 0.85, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = main;
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.fillStyle = main;
  ctx.strokeStyle = trim;
  ctx.lineWidth = 2;

  if (clsId === 'vanguard') {
    // Broad shield + upright sword
    ctx.beginPath();
    ctx.moveTo(-r * 0.52, -r * 0.25);
    ctx.lineTo(r * 0.1, -r * 0.25);
    ctx.lineTo(r * 0.1, r * 0.25);
    ctx.lineTo(-r * 0.21, r * 0.55);
    ctx.lineTo(-r * 0.52, r * 0.25);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Sword
    ctx.beginPath();
    ctx.moveTo(r * 0.34, -r * 0.62);
    ctx.lineTo(r * 0.48, -r * 0.42);
    ctx.lineTo(r * 0.4, r * 0.42);
    ctx.lineTo(r * 0.26, r * 0.42);
    ctx.closePath();
    ctx.fillStyle = trim;
    ctx.fill();
  } else if (clsId === 'marksman') {
    // Hooded head + curved bow
    ctx.beginPath();
    ctx.arc(-r * 0.12, -r * 0.18, r * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.45, r * 0.45);
    ctx.lineTo(-r * 0.12, -r * 0.05);
    ctx.lineTo(r * 0.2, r * 0.45);
    ctx.closePath();
    ctx.fill();
    // Bow arc
    ctx.beginPath();
    ctx.arc(r * 0.1, 0, r * 0.52, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.strokeStyle = trim;
    ctx.lineWidth = 3;
    ctx.stroke();
  } else if (clsId === 'cleric') {
    // Halo + robed figure + cross staff
    ctx.beginPath();
    ctx.arc(0, -r * 0.38, r * 0.28, 0, Math.PI * 2);
    ctx.strokeStyle = trim;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.32);
    ctx.lineTo(-r * 0.44, r * 0.48);
    ctx.lineTo(r * 0.44, r * 0.48);
    ctx.closePath();
    ctx.fill();
    // Plus crest
    ctx.fillStyle = '#34d399';
    ctx.fillRect(-r * 0.08, -r * 0.05, r * 0.16, r * 0.36);
    ctx.fillRect(-r * 0.18, r * 0.05, r * 0.36, r * 0.16);
  } else if (clsId === 'arcanist') {
    // Pointed hat + orb
    ctx.beginPath();
    ctx.moveTo(-r * 0.08, -r * 0.65);
    ctx.lineTo(-r * 0.46, r * 0.08);
    ctx.lineTo(r * 0.3, r * 0.08);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-r * 0.38, r * 0.48);
    ctx.lineTo(-r * 0.08, r * 0.08);
    ctx.lineTo(r * 0.22, r * 0.48);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fb923c';
    ctx.beginPath();
    ctx.arc(r * 0.42, -r * 0.12, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (clsId === 'raider') {
    // Horned helm + axe
    ctx.beginPath();
    ctx.arc(-r * 0.08, 0, r * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-r * 0.38, -r * 0.18);
    ctx.lineTo(-r * 0.56, -r * 0.55);
    ctx.lineTo(-r * 0.2, -r * 0.3);
    ctx.moveTo(r * 0.22, -r * 0.18);
    ctx.lineTo(r * 0.4, -r * 0.55);
    ctx.lineTo(r * 0.04, -r * 0.3);
    ctx.fillStyle = trim;
    ctx.fill();
  } else if (clsId === 'skirmisher') {
    // Jagged hood + crossbow T
    ctx.beginPath();
    ctx.moveTo(-r * 0.1, -r * 0.52);
    ctx.lineTo(-r * 0.48, r * 0.38);
    ctx.lineTo(r * 0.28, r * 0.38);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = trim;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(r * 0.1, -r * 0.15);
    ctx.lineTo(r * 0.54, -r * 0.15);
    ctx.moveTo(r * 0.4, -r * 0.45);
    ctx.lineTo(r * 0.4, r * 0.15);
    ctx.stroke();
  } else if (clsId === 'hexer') {
    // Crowned skull silhouette + rune ring
    ctx.beginPath();
    ctx.arc(0, -r * 0.08, r * 0.36, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c084fc';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(-r * 0.32, -r * 0.38);
    ctx.lineTo(-r * 0.16, -r * 0.62);
    ctx.lineTo(0, -r * 0.42);
    ctx.lineTo(r * 0.16, -r * 0.62);
    ctx.lineTo(r * 0.32, -r * 0.38);
    ctx.stroke();
  } else {
    // Warden: heavy crowned boss silhouette
    ctx.fillRect(-r * 0.48, -r * 0.28, r * 0.96, r * 0.72);
    ctx.strokeRect(-r * 0.48, -r * 0.28, r * 0.96, r * 0.72);
    ctx.fillStyle = trim;
    ctx.beginPath();
    ctx.moveTo(-r * 0.38, -r * 0.32);
    ctx.lineTo(-r * 0.22, -r * 0.62);
    ctx.lineTo(0, -r * 0.4);
    ctx.lineTo(r * 0.22, -r * 0.62);
    ctx.lineTo(r * 0.38, -r * 0.32);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

export function renderBoard(ctx, canvas, state, ui, nowMs) {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = PALETTE.bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const layout = computeBoardLayout(canvas);
  const { originX, originY, size } = layout;

  // Board frame
  ctx.fillStyle = '#0a0e14';
  ctx.fillRect(originX - 4, originY - 4, layout.boardW + 8, layout.boardH + 8);
  ctx.strokeStyle = PALETTE.border;
  ctx.lineWidth = 2;
  ctx.strokeRect(originX - 4, originY - 4, layout.boardW + 8, layout.boardH + 8);

  // Coordinate labels
  ctx.fillStyle = PALETTE.muted;
  ctx.font = '700 13px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let gx = 0; gx < GRID_COLS; gx++) {
    ctx.fillText(COL_LABELS[gx], originX + gx * size + size / 2, originY - 15);
  }
  for (let gy = 0; gy < GRID_ROWS; gy++) {
    ctx.fillText(String(gy + 1), originX - 18, originY + gy * size + size / 2);
  }

  // Draw terrain tiles
  for (let gy = 0; gy < GRID_ROWS; gy++) {
    for (let gx = 0; gx < GRID_COLS; gx++) {
      const tile = state.grid[gy][gx];
      drawTile(ctx, tile, originX + gx * size, originY + gy * size, size, gx, gy);
    }
  }

  const active = getActiveUnit(state);
  const isPlayerTurn = active && active.team === 'player' && state.status === 'playing';

  // Translucent movement overlay (never obscures terrain)
  if (isPlayerTurn && !state.movedThisTurn && !state.actedThisTurn && ui.reachable) {
    for (const node of ui.reachable.values()) {
      if (node.x === active.x && node.y === active.y) continue;
      const tx = originX + node.x * size;
      const ty = originY + node.y * size;
      ctx.fillStyle = PALETTE.moveFill;
      ctx.fillRect(tx + 3, ty + 3, size - 6, size - 6);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(tx + 3.5, ty + 3.5, size - 7, size - 7);
    }
  }

  // Attack / ability range ring & valid targets
  if (isPlayerTurn && !state.actedThisTurn) {
    const spec = getActionSpec(active, state.actionMode);
    if (!(spec.isSpecial && active.specialCd > 0)) {
      const isHeal = spec.targetTeam === 'ally';
      for (let gy = 0; gy < GRID_ROWS; gy++) {
        for (let gx = 0; gx < GRID_COLS; gx++) {
          const d = manhattan(active.x, active.y, gx, gy);
          if (d >= spec.minRange && d <= spec.maxRange) {
            const tile = tileAt(state.grid, gx, gy);
            if (!tile.passable) continue;
            const tx = originX + gx * size;
            const ty = originY + gy * size;
            ctx.strokeStyle = isHeal ? 'rgba(52, 211, 153, 0.45)' : 'rgba(251, 146, 60, 0.45)';
            ctx.lineWidth = 1.25;
            ctx.setLineDash([4, 4]);
            ctx.strokeRect(tx + 5, ty + 5, size - 10, size - 10);
            ctx.setLineDash([]);
          }
        }
      }

      for (const t of ui.validTargets || []) {
        const tx = originX + t.x * size;
        const ty = originY + t.y * size;
        ctx.fillStyle = isHeal ? PALETTE.healFill : PALETTE.targetFill;
        ctx.fillRect(tx + 2, ty + 2, size - 4, size - 4);
        ctx.strokeStyle = isHeal ? PALETTE.healStroke : PALETTE.targetStroke;
        ctx.lineWidth = 2.5;
        ctx.strokeRect(tx + 3, ty + 3, size - 6, size - 6);
      }

      // AoE cross preview on hover
      if (ui.hover && spec.aoe === 'cross' && ui.validTargets.some((v) => v.x === ui.hover.x && v.y === ui.hover.y)) {
        for (const pt of getAoeTiles(ui.hover.x, ui.hover.y, 'cross')) {
          const tx = originX + pt.x * size;
          const ty = originY + pt.y * size;
          ctx.fillStyle = 'rgba(251, 146, 60, 0.34)';
          ctx.fillRect(tx + 4, ty + 4, size - 8, size - 8);
          ctx.strokeStyle = '#fb923c';
          ctx.lineWidth = 2;
          ctx.strokeRect(tx + 4, ty + 4, size - 8, size - 8);
        }
      }
    }
  }

  // Path preview line when hovering reachable tile
  if (isPlayerTurn && !state.movedThisTurn && ui.hoverPath && ui.hoverPath.length > 1) {
    ctx.save();
    ctx.strokeStyle = '#e0f2fe';
    ctx.lineWidth = 3;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ui.hoverPath.forEach((pt, idx) => {
      const px = originX + pt.x * size + size / 2;
      const py = originY + pt.y * size + size / 2;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    const last = ui.hoverPath[ui.hoverPath.length - 1];
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(originX + last.x * size + size / 2, originY + last.y * size + size / 2, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Hover / keyboard cursor brackets
  if (ui.hover) {
    const hx = originX + ui.hover.x * size;
    const hy = originY + ui.hover.y * size;
    const b = 11;
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(hx + 2, hy + b); ctx.lineTo(hx + 2, hy + 2); ctx.lineTo(hx + b, hy + 2);
    ctx.moveTo(hx + size - b, hy + 2); ctx.lineTo(hx + size - 2, hy + 2); ctx.lineTo(hx + size - 2, hy + b);
    ctx.moveTo(hx + 2, hy + size - b); ctx.lineTo(hx + 2, hy + size - 2); ctx.lineTo(hx + b, hy + size - 2);
    ctx.moveTo(hx + size - b, hy + size - 2); ctx.lineTo(hx + size - 2, hy + size - 2); ctx.lineTo(hx + size - 2, hy + size - b);
    ctx.stroke();
  }

  // Units
  for (const unit of state.units) {
    if (unit.hp <= 0) continue;
    const ux = originX + unit.x * size + size / 2;
    const uy = originY + unit.y * size + size / 2;
    const isAct = active && active.uid === unit.uid;

    if (isAct) {
      const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.006);
      ctx.strokeStyle = unit.team === 'player' ? '#fde047' : '#fb923c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(ux, uy + size * 0.04, size * (0.4 + pulse * 0.04), 0, Math.PI * 2);
      ctx.stroke();
    }

    drawUnitSilhouette(ctx, unit.id, unit.team, ux, uy + 2, size * 0.34);

    // HP Bar + Shield
    const barW = size - 12;
    const barH = 7;
    const bx = originX + unit.x * size + 6;
    const by = originY + unit.y * size + 4;
    ctx.fillStyle = '#090d12';
    ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
    const hpRatio = Math.max(0, unit.hp / unit.maxHp);
    ctx.fillStyle = unit.team === 'player' ? '#22c55e' : '#ef4444';
    ctx.fillRect(bx, by, Math.round(barW * hpRatio), barH);
    if (unit.shield > 0) {
      const shdW = Math.min(barW, Math.round(barW * (unit.shield / unit.maxHp)));
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(bx, by + barH - 2, shdW, 2);
    }

    // Status pills along bottom of tile
    const badges = [];
    if (unit.statuses.marked > 0) badges.push({ label: 'MRK', color: '#facc15' });
    if (unit.statuses.burning > 0) badges.push({ label: 'BRN', color: '#fb923c' });
    if (unit.statuses.regen > 0) badges.push({ label: 'RGN', color: '#34d399' });
    if (unit.shield > 0) badges.push({ label: `S${unit.shield}`, color: '#38bdf8' });

    if (badges.length > 0) {
      ctx.font = '800 10px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      let px = originX + unit.x * size + 4;
      const py = originY + (unit.y + 1) * size - 3;
      for (const b of badges.slice(0, 3)) {
        const bw = ctx.measureText(b.label).width + 6;
        ctx.fillStyle = 'rgba(13, 18, 25, 0.88)';
        ctx.fillRect(px, py - 12, bw, 12);
        ctx.fillStyle = b.color;
        ctx.fillText(b.label, px + 3, py - 1);
        px += bw + 2;
      }
    }
  }

  // Active slash/beam effects and floating text popups
  for (const fx of ui.effects || []) {
    const age = nowMs - fx.born;
    const t = Math.min(1, age / fx.duration);
    if (fx.type === 'attack' || fx.type === 'heal') {
      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = fx.type === 'heal' ? '#34d399' : fx.team === 'player' ? '#fde047' : '#fb7185';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(originX + fx.fromX * size + size / 2, originY + fx.fromY * size + size / 2);
      ctx.lineTo(originX + fx.toX * size + size / 2, originY + fx.toY * size + size / 2);
      ctx.stroke();
      ctx.restore();
    } else if (fx.type === 'float') {
      const px = originX + fx.x * size + size / 2;
      const py = originY + fx.y * size + size * 0.25 - t * 24;
      ctx.save();
      ctx.globalAlpha = Math.max(0, 1 - t * 0.85);
      ctx.font = '800 14px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const tw = ctx.measureText(fx.text).width + 12;
      ctx.fillStyle = 'rgba(9, 13, 18, 0.88)';
      ctx.fillRect(px - tw / 2, py - 11, tw, 22);
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px - tw / 2, py - 11, tw, 22);
      ctx.fillStyle = fx.color;
      ctx.fillText(fx.text, px, py);
      ctx.restore();
    }
  }
}

export function drawMiniUnitIcon(canvasEl, clsId, team) {
  const ctx = canvasEl.getContext('2d');
  ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
  drawUnitSilhouette(ctx, clsId, team, canvasEl.width / 2, canvasEl.height / 2, canvasEl.width * 0.36);
}
