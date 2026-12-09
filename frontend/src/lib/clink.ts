/** A short glass "clink" for the KHEL-O stamp landing. Synthesised, so there is no file to load. Never throws. */
export function playClink(): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const c = new AC();
    if (c.state === 'suspended') void c.resume();
    const t = c.currentTime + 0.01;
    const master = c.createGain();
    master.gain.value = 0.35;
    master.connect(c.destination);
    // Bright inharmonic partials with a fast decay read as metal/glass tapping together.
    [[1568, 0.9, 0.55], [2349, 0.5, 0.4], [3136, 0.35, 0.28], [4186, 0.18, 0.18]].forEach(([f, v, d]) => {
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = 'sine';
      o.frequency.setValueAtTime(f, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(v, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(master);
      o.start(t);
      o.stop(t + d + 0.02);
    });
    window.setTimeout(() => { void c.close().catch(() => {}); }, 900);
  } catch { /* sound is a bonus, never an error */ }
}
