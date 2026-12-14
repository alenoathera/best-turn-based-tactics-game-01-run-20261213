import { GRID_COLS, GRID_ROWS } from './tuning.js';
import { screenToGrid } from './render.js';

export function attachInput({
  canvas,
  getUi,
  getState,
  onTileHover,
  onTileActivate,
  onSetMode,
  onUndo,
  onEndTurn,
  onToggleMute,
  onTogglePause,
  onConfirmModal,
}) {
  function handleMouseMove(ev) {
    const pos = screenToGrid(canvas, ev.clientX, ev.clientY);
    if (pos) onTileHover(pos);
  }

  function handleClick(ev) {
    const pos = screenToGrid(canvas, ev.clientX, ev.clientY);
    if (pos) onTileActivate(pos);
  }

  function handleKeyDown(ev) {
    const state = getState();
    const ui = getUi();
    if (!state) return;

    if (ui.screen !== 'battle') {
      if (ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault();
        onConfirmModal();
      } else if (ev.key === 'Escape' && ui.screen === 'pause') {
        ev.preventDefault();
        onTogglePause();
      }
      return;
    }

    const cur = ui.hover || { x: 0, y: 0 };
    if (ev.key === 'ArrowUp' || ev.key === 'w' || ev.key === 'W') {
      if (ev.key === 'w' || ev.key === 'W') {
        if (!ev.shiftKey && ev.key.toLowerCase() === 'w' && ev.ctrlKey) return;
      }
      if (ev.key === 'ArrowUp') {
        ev.preventDefault();
        onTileHover({ x: cur.x, y: Math.max(0, cur.y - 1) });
      }
    }
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      onTileHover({ x: cur.x, y: Math.min(GRID_ROWS - 1, cur.y + 1) });
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      onTileHover({ x: Math.max(0, cur.x - 1), y: cur.y });
    } else if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      onTileHover({ x: Math.min(GRID_COLS - 1, cur.x + 1), y: cur.y });
    } else if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      onTileActivate(cur);
    } else if (ev.key === '1') {
      onSetMode('basic');
    } else if (ev.key === '2') {
      onSetMode('special');
    } else if (ev.key === 'u' || ev.key === 'U') {
      onUndo();
    } else if (ev.key === 'e' || ev.key === 'E' || ev.key === 'w' || ev.key === 'W') {
      onEndTurn();
    } else if (ev.key === 'm' || ev.key === 'M') {
      onToggleMute();
    } else if (ev.key === 'Escape' || ev.key === 'p' || ev.key === 'P') {
      onTogglePause();
    }
  }

  canvas.addEventListener('mousemove', handleMouseMove);
  canvas.addEventListener('click', handleClick);
  window.addEventListener('keydown', handleKeyDown);

  return () => {
    canvas.removeEventListener('mousemove', handleMouseMove);
    canvas.removeEventListener('click', handleClick);
    window.removeEventListener('keydown', handleKeyDown);
  };
}
