// hud.js — the DOM instrument overlay and the start / pause / end screens,
// plus the little attitude indicator (artificial horizon) drawn on a 2D
// canvas. One job: everything the pilot reads on screen.
function $(id) { return document.getElementById(id); }

function fmtTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function createHud() {
  const hud = $('hud');
  const els = {
    alt: $('alt'), spd: $('spd'), hdg: $('hdg'), thr: $('thr'),
    score: $('score'), rings: $('rings'), time: $('time'), objective: $('objective'),
    fuelfill: $('fuelfill'), fueltext: $('fueltext'),
    message: $('message'), submessage: $('submessage'), stallwarn: $('stallwarn'),
    start: $('startScreen'), pause: $('pauseScreen'), end: $('endScreen'),
    endTitle: $('endTitle'), endReason: $('endReason'), endScore: $('endScore'), endDetail: $('endDetail'),
    status: $('status'),
  };
  const att = $('attcanvas').getContext('2d');
  let messageTimer = 0;

  function showMessage(text, sub = '', seconds = 2.5) {
    els.message.textContent = text;
    els.submessage.textContent = sub;
    messageTimer = seconds;
  }

  function clearMessage() {
    els.message.textContent = '';
    els.submessage.textContent = '';
    messageTimer = 0;
  }

  // Artificial horizon: sky/ground split rotated by bank, shifted by pitch.
  function drawAttitude(pitch, bank) {
    const W = 132, H = 132, cx = W / 2, cy = H / 2, R = 58;
    att.clearRect(0, 0, W, H);
    att.save();
    att.beginPath();
    att.arc(cx, cy, R, 0, Math.PI * 2);
    att.clip();
    att.translate(cx, cy);
    att.rotate(-bank);
    const pitchPx = Math.max(-R, Math.min(R, pitch * 90));
    att.translate(0, pitchPx);
    att.fillStyle = '#3f8fd2';
    att.fillRect(-R, -R * 2, R * 2, R * 2);
    att.fillStyle = '#7a5230';
    att.fillRect(-R, 0, R * 2, R * 2);
    att.strokeStyle = '#ffffff';
    att.lineWidth = 2;
    att.beginPath();
    att.moveTo(-R, 0);
    att.lineTo(R, 0);
    att.stroke();
    att.restore();
    // Fixed aircraft symbol + bezel.
    att.strokeStyle = '#ffd479';
    att.lineWidth = 3;
    att.beginPath();
    att.moveTo(cx - 20, cy);
    att.lineTo(cx + 20, cy);
    att.moveTo(cx, cy - 6);
    att.lineTo(cx, cy + 6);
    att.stroke();
    att.strokeStyle = 'rgba(255,255,255,0.85)';
    att.lineWidth = 2;
    att.beginPath();
    att.arc(cx, cy, R, 0, Math.PI * 2);
    att.stroke();
  }

  function update(state, rings, objective) {
    els.alt.textContent = String(Math.max(0, Math.round(state.position.y)));
    els.spd.textContent = String(Math.round(state.speed));
    els.hdg.textContent = String(Math.round(state.heading)).padStart(3, '0');
    els.thr.textContent = String(Math.round(state.throttle * 100));
    els.score.textContent = String(state.score);
    els.rings.textContent = `${rings.done} / ${rings.total}`;
    els.time.textContent = fmtTime(state.time);
    els.objective.textContent = objective;
    const fuel = Math.max(0, Math.round(state.fuel));
    els.fuelfill.style.width = `${fuel}%`;
    els.fuelfill.classList.toggle('low', fuel < 25);
    els.fueltext.textContent = fuel <= 0
      ? 'FUEL EMPTY — gliding, find the runway'
      : `${fuel}% — full throttle burns fuel fast`;
    els.stallwarn.style.display = state.stalled ? 'block' : 'none';
    drawAttitude(state.pitch, state.bank);
    if (messageTimer > 0) {
      messageTimer -= 1 / 60;
      if (messageTimer <= 0) clearMessage();
    }
  }

  function showStart() {
    hud.classList.remove('on');
    els.start.classList.remove('hidden');
    els.pause.classList.add('hidden');
    els.end.classList.add('hidden');
  }
  function showFlying() {
    hud.classList.add('on');
    els.start.classList.add('hidden');
    els.pause.classList.add('hidden');
    els.end.classList.add('hidden');
    clearMessage();
  }
  function showPause() {
    els.pause.classList.remove('hidden');
  }
  function hidePause() {
    els.pause.classList.add('hidden');
  }
  function showEnd(title, reason, score, detail) {
    hud.classList.add('on');
    els.endTitle.textContent = title;
    els.endReason.textContent = reason;
    els.endScore.textContent = `${score} pts`;
    els.endDetail.textContent = detail;
    els.end.classList.remove('hidden');
    els.status.textContent = `${title}. ${reason} Score ${score}.`;
  }

  return {
    update, showMessage, clearMessage,
    showStart, showFlying, showPause, hidePause, showEnd,
  };
}
