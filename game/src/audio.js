// audio.js — WebAudio engine hum, ring chime and crash thud. No audio
// files, no network: everything is synthesised oscillators. One job: sound.
export function createAudio() {
  let ctx = null;
  let osc = null, osc2 = null, gain = null;
  let enabled = false;

  function ensure() {
    if (ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      gain = ctx.createGain();
      gain.gain.value = 0;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 420;
      osc.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc2.start();
      return true;
    } catch {
      return false;
    }
  }

  function start() {
    if (!ensure()) return;
    if (ctx.state === 'suspended') void ctx.resume();
    enabled = true;
  }

  function stop() { enabled = false; if (gain) gain.gain.setTargetAtTime(0, ctx.currentTime, 0.1); }

  // Engine pitch follows throttle; volume follows speed. Call every frame.
  function update(throttle, speed, flying) {
    if (!ctx || !enabled) return;
    const t = ctx.currentTime;
    const freq = 55 + throttle * 95 + speed * 0.35;
    osc.frequency.setTargetAtTime(freq, t, 0.08);
    osc2.frequency.setTargetAtTime(freq * 2.01, t, 0.08);
    const vol = flying ? 0.028 + throttle * 0.05 : 0;
    gain.gain.setTargetAtTime(vol, t, 0.12);
  }

  function blip(freq, dur, type, vol, when = 0) {
    if (!ctx || !enabled) return;
    const t0 = ctx.currentTime + when;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(ctx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  function ringChime() {
    blip(880, 0.35, 'sine', 0.16);
    blip(1318, 0.5, 'sine', 0.12, 0.07);
  }

  function crashThud() {
    if (!ctx || !enabled) return;
    const t0 = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(160, t0);
    o.frequency.exponentialRampToValueAtTime(38, t0 + 0.5);
    g.gain.setValueAtTime(0.4, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.6);
    o.connect(g);
    g.connect(ctx.destination);
    o.start(t0);
    o.stop(t0 + 0.65);
  }

  function landFanfare() {
    blip(523, 0.3, 'triangle', 0.14);
    blip(659, 0.3, 'triangle', 0.14, 0.12);
    blip(784, 0.55, 'triangle', 0.16, 0.24);
  }

  return { start, stop, update, ringChime, crashThud, landFanfare };
}
