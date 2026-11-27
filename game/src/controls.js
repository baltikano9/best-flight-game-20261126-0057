// controls.js — keyboard (and click-to-start) input. One job: turn key
// presses into a single flight-input object the flight model reads.
//
// Mapping (shown on the start screen):
//   ArrowUp / ArrowDown .... pitch up / down
//   ArrowLeft / ArrowRight . bank left / right (A / D work too)
//   W / Shift .............. throttle up
//   S / Ctrl ............... throttle down
//   R ...................... restart,  P ................ pause
export function createControls(onStart, onPause, onRestart) {
  const keys = new Set();

  function key(e) {
    return e.code === 'Space' ? 'Space' : e.key;
  }

  window.addEventListener('keydown', (e) => {
    const k = key(e);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) {
      e.preventDefault();
    }
    if (e.repeat) return;
    keys.add(k);
    if (k === 'p' || k === 'P') onPause();
    if (k === 'r' || k === 'R') onRestart();
  });
  window.addEventListener('keyup', (e) => keys.delete(key(e)));
  window.addEventListener('blur', () => keys.clear());
  // Clicking the canvas starts / resumes the flight.
  window.addEventListener('pointerdown', (e) => {
    if (e.target && (e.target.id === 'scene' || e.target.closest('.overlay'))) onStart();
  });

  function read() {
    const down = (...ks) => ks.some((k) => keys.has(k));
    return {
      // ArrowUp pulls the nose up; ArrowDown pushes it down.
      pitch: (down('ArrowUp') ? 1 : 0) - (down('ArrowDown') ? 1 : 0),
      // ArrowRight / D banks right; ArrowLeft / A banks left.
      roll: (down('ArrowRight', 'd', 'D') ? 1 : 0) - (down('ArrowLeft', 'a', 'A') ? 1 : 0),
      throttleUp: down('w', 'W', 'Shift'),
      throttleDown: down('s', 'S', 'Control'),
    };
  }

  return { read, keys };
}
