/** Small UI and game sounds made with Web Audio (no files to load). */
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let volume = 0.6;

function audio(): AudioContext | null {
  if (typeof AudioContext === "undefined") return null;
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = volume;
    master.connect(ctx.destination);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

export const sfx = {
  setVolume(v: number) {
    volume = v;
    if (master) master.gain.value = v;
  },
  /** A short beep: countdowns, gates, results. */
  beep(freq: number, duration: number, level = 0.25) {
    const a = audio();
    if (!a || !master || volume <= 0) return;
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = "square";
    osc.frequency.value = freq;
    const t = a.currentTime;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(level, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(master);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  },
  /** A thump for crashes, louder for harder hits. */
  thump(strength: number) {
    const a = audio();
    if (!a || !master || volume <= 0) return;
    const len = Math.floor(a.sampleRate * 0.25);
    const buf = a.createBuffer(1, len, a.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.15));
    const src = a.createBufferSource();
    src.buffer = buf;
    const filter = a.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 400 + strength * 60;
    const gain = a.createGain();
    gain.gain.value = Math.min(1, 0.2 + strength * 0.05);
    src.connect(filter).connect(gain).connect(master);
    src.start();
  },
  /** Wind rushing past: call every frame with the airspeed (m/s). */
  wind: (() => {
    let node: { src: AudioBufferSourceNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
    return (airspeed: number) => {
      const a = audio();
      if (!a || !master) return;
      if (!node) {
        const len = a.sampleRate * 2;
        const buf = a.createBuffer(1, len, a.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
        const src = a.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const filter = a.createBiquadFilter();
        filter.type = "bandpass";
        filter.Q.value = 0.7;
        const gain = a.createGain();
        gain.gain.value = 0;
        src.connect(filter).connect(gain).connect(master);
        src.start();
        node = { src, gain, filter };
      }
      const k = Math.min(1, airspeed / 35);
      node.gain.gain.setTargetAtTime(k * k * 0.35, a.currentTime, 0.1);
      node.filter.frequency.setTargetAtTime(300 + k * 1500, a.currentTime, 0.1);
    };
  })(),
};
