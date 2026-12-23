// Efek suara sintetis (Web Audio API), tanpa file audio.

let ctx = null;

/** Harus dipanggil dari sentuhan/klik pertama agar browser HP mengizinkan suara. */
export function aktifkanSuara() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  if (!ctx) ctx = new AC();
  if (ctx.state === 'suspended') ctx.resume();
}

function nada(freq, mulai, durasi, { tipe = 'sine', volume = 0.2, akhir = freq } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + mulai;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = tipe;
  osc.frequency.setValueAtTime(freq, t);
  osc.frequency.exponentialRampToValueAtTime(akhir, t + durasi);
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + durasi);
  osc.connect(gain).connect(ctx.destination);
  osc.start(t);
  osc.stop(t + durasi);
}

export const suara = {
  piring() { nada(1800, 0, 0.07, { tipe: 'triangle', akhir: 1400 }); nada(2700, 0.01, 0.05, { volume: 0.08 }); },
  koin()   { nada(988, 0, 0.09, { tipe: 'square', volume: 0.1 }); nada(1319, 0.08, 0.3, { tipe: 'square', volume: 0.1 }); },
  bel()    { [0, 0.22].forEach((d) => { nada(1047, d, 0.6); nada(2637, d, 0.35, { volume: 0.06 }); }); },
  buzzer() { nada(160, 0, 0.6, { tipe: 'sawtooth', volume: 0.18, akhir: 110 }); },
};
