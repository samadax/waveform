/**
 * High-Precision Stereo & Binaural AudioWorkletProcessor
 * - Double-precision (IEEE-754 53-bit mantissa) phase accumulators (zero phase drift/aliasing)
 * - Per-sample exponential parameter smoothing (zero clicks, zero zipper noise, zero automation collisions)
 * - Continuous stereo-width crossfeed + anti-phase spatial LFO modulation
 * - Deterministic headroom normalization + gentle soft-clipping ceiling (-1.5 dBFS)
 *   replacing DynamicsCompressorNode to eliminate bass sine ripple distortion & high-pitched IMD
 */

const TWO_PI = Math.PI * 2;

class WaveformSynthProcessor extends AudioWorkletProcessor {
  constructor() {
    super();

    // Double-precision phase accumulators [0, 2*pi)
    this.phase1 = 0;
    this.phase2 = 0;
    this.phaseOct = 0;
    this.phaseLfo = 0;

    // Target parameters
    this.target = {
      f1: 58.73,
      f2: 66.56,
      fOct: 125.28,
      stereoWidth: 1.0,
      modRate: 0.15,
      modDepth: 0.35,
      lowBoost: 1.0,
      oct: 0.0,
      vol: 0.25,
      active: 1.0,
    };

    // Smoothed per-sample state
    this.curr = { ...this.target, vol: 0.0 };

    // Smoothing time constants (seconds)
    this.alphaFreq = 1 - Math.exp(-1 / (0.025 * sampleRate));
    this.alphaGain = 1 - Math.exp(-1 / (0.035 * sampleRate));

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'params') {
        const p = msg.payload;
        const nyquistGuard = Math.min(2000, sampleRate * 0.5 - 500);
        if (typeof p.f1 === 'number') this.target.f1 = Math.max(20, Math.min(nyquistGuard, p.f1));
        if (typeof p.f2 === 'number') this.target.f2 = Math.max(20, Math.min(nyquistGuard, p.f2));
        if (typeof p.fOct === 'number') this.target.fOct = Math.max(40, Math.min(nyquistGuard, p.fOct));
        if (typeof p.stereoWidth === 'number') this.target.stereoWidth = Math.max(0, Math.min(1, p.stereoWidth));
        if (typeof p.modRate === 'number') this.target.modRate = Math.max(0, Math.min(4, p.modRate));
        if (typeof p.modDepth === 'number') this.target.modDepth = Math.max(0, Math.min(1, p.modDepth));
        if (typeof p.lowBoost === 'number') this.target.lowBoost = Math.max(0.5, Math.min(1.6, p.lowBoost));
        if (typeof p.oct === 'number') this.target.oct = Math.max(0, Math.min(0.25, p.oct));
        if (typeof p.vol === 'number') this.target.vol = Math.max(0, Math.min(0.5, p.vol));
        if (typeof p.active === 'number') this.target.active = p.active ? 1.0 : 0.0;

        if (msg.immediate) {
          this.curr.f1 = this.target.f1;
          this.curr.f2 = this.target.f2;
          this.curr.fOct = this.target.fOct;
          this.curr.stereoWidth = this.target.stereoWidth;
          this.curr.modRate = this.target.modRate;
          this.curr.modDepth = this.target.modDepth;
          this.curr.lowBoost = this.target.lowBoost;
          this.curr.oct = this.target.oct;
          // Keep curr.vol at 0 so startup always fades in clicklessly
        }
      }
    };
  }

  process(_inputs, outputs) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outL = output[0];
    const outR = output.length > 1 ? output[1] : null;
    const n = outL.length;

    const invSr = TWO_PI / sampleRate;
    const af = this.alphaFreq;
    const ag = this.alphaGain;
    const t = this.target;
    const c = this.curr;

    let p1 = this.phase1;
    let p2 = this.phase2;
    let pOct = this.phaseOct;
    let pLfo = this.phaseLfo;

    const targetVol = t.active > 0.5 ? t.vol : 0.0;

    for (let i = 0; i < n; i++) {
      // Per-sample clickless smoothing
      c.f1 += (t.f1 - c.f1) * af;
      c.f2 += (t.f2 - c.f2) * af;
      c.fOct += (t.fOct - c.fOct) * af;
      c.stereoWidth += (t.stereoWidth - c.stereoWidth) * ag;
      c.modRate += (t.modRate - c.modRate) * ag;
      c.modDepth += (t.modDepth - c.modDepth) * ag;
      c.lowBoost += (t.lowBoost - c.lowBoost) * ag;
      c.oct += (t.oct - c.oct) * ag;
      c.vol += (targetVol - c.vol) * ag;

      // Pure double-precision sine generation
      const s1 = Math.sin(p1) * (0.5 * c.lowBoost);
      const s2 = Math.sin(p2) * 0.5;
      const sOct = Math.sin(pOct) * (0.5 * c.oct);

      // Advance phase accumulators with clean wrap
      p1 += c.f1 * invSr;
      if (p1 >= TWO_PI) p1 -= TWO_PI;

      p2 += c.f2 * invSr;
      if (p2 >= TWO_PI) p2 -= TWO_PI;

      pOct += c.fOct * invSr;
      if (pOct >= TWO_PI) pOct -= TWO_PI;

      // Stereo crossfeed matrix (0 = mono speaker sum, 1 = pure binaural L/R)
      const direct = 0.5 + 0.5 * c.stereoWidth;
      const cross = 0.5 * (1.0 - c.stereoWidth);

      let l = s1 * direct + s2 * cross + sOct;
      let r = s2 * direct + s1 * cross + sOct;

      // Anti-phase spatial LFO modulation (disabled automatically in mono mode)
      const effDepth = c.modRate > 0.005 ? c.modDepth * c.stereoWidth : 0.0;
      if (effDepth > 0.0001) {
        const lfoVal = Math.sin(pLfo);
        const swing = 0.35 * effDepth;
        const center = 1.0 - swing;
        l *= center + swing * lfoVal;
        r *= center - swing * lfoVal;

        pLfo += c.modRate * invSr;
        if (pLfo >= TWO_PI) pLfo -= TWO_PI;
      }

      // Deterministic headroom normalization so peak never clips even at max lowBoost + oct
      const norm = 1.0 / (0.5 * c.lowBoost + 0.5 + 0.5 * c.oct);
      const scale = c.vol * norm * 1.45; // Preserves healthy loudness while staying strictly < -1.5 dBFS

      l *= scale;
      r *= scale;

      // Gentle soft-safety ceiling (-1.5 dBFS = 0.841) with zero bass ripple distortion
      const ceil = 0.84;
      outL[i] = ceil * Math.tanh(l / ceil);
      if (outR) {
        outR[i] = ceil * Math.tanh(r / ceil);
      }
    }

    this.phase1 = p1;
    this.phase2 = p2;
    this.phaseOct = pOct;
    this.phaseLfo = pLfo;

    return true;
  }
}

registerProcessor('waveform-synth-processor', WaveformSynthProcessor);
