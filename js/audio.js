/**
 * Stereo & Binaural Web Audio DSP Engine
 * - Explicit 2-channel ChannelMergerNode routing for true L/R binaural separation
 * - Continuous stereo-width crossfeed matrix (0 = mono speaker sum, 1 = pure binaural)
 * - Complementary anti-phase LFO spatial modulation for headphone users
 * - Sample-synchronous oscillator startup for phase coherence
 * - Brick-wall peak limiter (-2 dBFS, 20:1) before destination
 * - Dual AnalyserNodes (L & R) for real-time stereo oscilloscope rendering
 */

export class WaveformAudioEngine {
  constructor() {
    this.ctx = null;
    this.nodes = null;
    this.isRunning = false;
    this.onStateChange = null;
    this.params = {
      carrier: 62.64,
      beat: 7.83,
      stereoWidth: 1.0,
      modRate: 0.15,
      modDepth: 0.35,
      lowBoost: 1.0,
      oct: 0.0,
      vol: 0.25,
    };
  }

  getFrequencies(carrier = this.params.carrier, beat = this.params.beat) {
    const f1 = Math.max(20, carrier - beat / 2);
    const f2 = carrier + beat / 2;
    return { f1, f2 };
  }

  async start(initialParams = this.params) {
    this.params = { ...this.params, ...initialParams };

    if (this.isRunning && this.ctx) {
      if (this.ctx.state === 'suspended') {
        await this.ctx.resume();
      }
      this.updateParams(this.params);
      return;
    }

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) {
      throw new Error('Web Audio API is not supported in this browser.');
    }

    if (!this.ctx || this.ctx.state === 'closed') {
      this.ctx = new AudioCtx();
      this.ctx.addEventListener('statechange', () => {
        if (typeof this.onStateChange === 'function') {
          this.onStateChange(this.ctx ? this.ctx.state : 'closed', this.isRunning);
        }
      });
    }

    // Mobile iOS/Android autoplay unlock
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }

    this._buildGraph();
    this.isRunning = true;

    if (typeof this.onStateChange === 'function') {
      this.onStateChange(this.ctx.state, this.isRunning);
    }
  }

  _buildGraph() {
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const { carrier, beat, stereoWidth, modRate, modDepth, lowBoost, oct, vol } = this.params;
    const { f1, f2 } = this.getFrequencies(carrier, beat);

    // Oscillators
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const oscOct = ctx.createOscillator();
    const lfo = ctx.createOscillator();

    osc1.type = 'sine';
    osc2.type = 'sine';
    oscOct.type = 'sine';
    lfo.type = 'sine';

    osc1.frequency.setValueAtTime(f1, t0);
    osc2.frequency.setValueAtTime(f2, t0);
    oscOct.frequency.setValueAtTime(carrier * 2, t0);
    lfo.frequency.setValueAtTime(Math.max(0.01, modRate), t0);

    // Per-oscillator base gains
    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    const gOct = ctx.createGain();
    g1.gain.setValueAtTime(0.5 * lowBoost, t0);
    g2.gain.setValueAtTime(0.5, t0);
    gOct.gain.setValueAtTime(oct, t0);

    // Crossfeed stereo-width matrix:
    // L = g1 * (0.5 + 0.5*w) + g2 * (0.5*(1 - w)) + 0.5 * gOct
    // R = g2 * (0.5 + 0.5*w) + g1 * (0.5*(1 - w)) + 0.5 * gOct
    const direct = 0.5 + 0.5 * stereoWidth;
    const cross = 0.5 * (1 - stereoWidth);
    const g1ToL = ctx.createGain();
    const g1ToR = ctx.createGain();
    const g2ToL = ctx.createGain();
    const g2ToR = ctx.createGain();
    const octToL = ctx.createGain();
    const octToR = ctx.createGain();
    g1ToL.gain.setValueAtTime(direct, t0);
    g1ToR.gain.setValueAtTime(cross, t0);
    g2ToR.gain.setValueAtTime(direct, t0);
    g2ToL.gain.setValueAtTime(cross, t0);
    octToL.gain.setValueAtTime(0.5, t0);
    octToR.gain.setValueAtTime(0.5, t0);

    // Stereo spatial modulation gains (anti-phase LFO on L and R)
    const effectiveDepth = modRate > 0 ? modDepth * stereoWidth : 0;
    const swing = 0.35 * effectiveDepth;
    const centerGain = 1.0 - swing;
    const modGainL = ctx.createGain();
    const modGainR = ctx.createGain();
    const lfoDepthL = ctx.createGain();
    const lfoDepthR = ctx.createGain();
    modGainL.gain.setValueAtTime(centerGain, t0);
    modGainR.gain.setValueAtTime(centerGain, t0);
    lfoDepthL.gain.setValueAtTime(swing, t0);
    lfoDepthR.gain.setValueAtTime(-swing, t0);

    // ChannelMergerNode(2) natively routes input 0 -> Left and input 1 -> Right
    // (per Web Audio spec, its per-input channelCount is fixed at 1 / explicit)
    const merger = ctx.createChannelMerger(2);

    // Master gain (clickless linear ramp from 0 to target volume)
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, t0);
    master.gain.linearRampToValueAtTime(Math.max(0.0001, vol), t0 + 0.04);

    // Peak limiter before destination (-2 dBFS, 20:1)
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-2.0, t0);
    limiter.knee.setValueAtTime(10.0, t0);
    limiter.ratio.setValueAtTime(20.0, t0);
    limiter.attack.setValueAtTime(0.001, t0);
    limiter.release.setValueAtTime(0.1, t0);

    // Dual-channel analysers for stereo oscilloscope
    const splitter = ctx.createChannelSplitter(2);
    const analyserL = ctx.createAnalyser();
    const analyserR = ctx.createAnalyser();
    analyserL.fftSize = 2048;
    analyserR.fftSize = 2048;
    analyserL.smoothingTimeConstant = 0.8;
    analyserR.smoothingTimeConstant = 0.8;

    // Connect oscillators -> base gains -> crossfeed matrix
    osc1.connect(g1);
    osc2.connect(g2);
    oscOct.connect(gOct);

    g1.connect(g1ToL);
    g1.connect(g1ToR);
    g2.connect(g2ToL);
    g2.connect(g2ToR);
    gOct.connect(octToL);
    gOct.connect(octToR);

    // Matrix -> L/R modulation gains -> discrete merger inputs (0=L, 1=R)
    g1ToL.connect(modGainL);
    g2ToL.connect(modGainL);
    octToL.connect(modGainL);

    g1ToR.connect(modGainR);
    g2ToR.connect(modGainR);
    octToR.connect(modGainR);

    // LFO modulation (anti-phase across L and R)
    lfo.connect(lfoDepthL);
    lfo.connect(lfoDepthR);
    lfoDepthL.connect(modGainL.gain);
    lfoDepthR.connect(modGainR.gain);

    modGainL.connect(merger, 0, 0);
    modGainR.connect(merger, 0, 1);

    // Merger -> Master -> Limiter -> Destination + Splitter -> Analysers
    merger.connect(master);
    master.connect(limiter);
    limiter.connect(ctx.destination);

    limiter.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);

    // Ensure Chromium/WebKit always pulls the splitter -> analyser branch
    const silentSink = ctx.createGain();
    silentSink.gain.setValueAtTime(0, t0);
    analyserL.connect(silentSink);
    analyserR.connect(silentSink);
    silentSink.connect(ctx.destination);

    // Phase-coherent synchronized startup
    osc1.start(t0);
    osc2.start(t0);
    oscOct.start(t0);
    lfo.start(t0);

    this.analyserL = analyserL;
    this.analyserR = analyserR;
    this.nodes = {
      osc1,
      osc2,
      oscOct,
      lfo,
      g1,
      g2,
      gOct,
      g1ToL,
      g1ToR,
      g2ToL,
      g2ToR,
      octToL,
      octToR,
      modGainL,
      modGainR,
      lfoDepthL,
      lfoDepthR,
      merger,
      master,
      limiter,
      splitter,
      analyserL,
      analyserR,
    };
  }

  updateParams(nextParams, isInitial = false) {
    this.params = { ...this.params, ...nextParams };
    if (!this.ctx || !this.nodes || !this.isRunning) return;

    const t = this.ctx.currentTime;
    const tau = isInitial ? 0.04 : 0.03;
    const { carrier, beat, stereoWidth, modRate, modDepth, lowBoost, oct, vol } = this.params;
    const { f1, f2 } = this.getFrequencies(carrier, beat);
    const n = this.nodes;

    n.osc1.frequency.setTargetAtTime(f1, t, tau);
    n.osc2.frequency.setTargetAtTime(f2, t, tau);
    n.oscOct.frequency.setTargetAtTime(carrier * 2, t, tau);

    n.g1.gain.setTargetAtTime(0.5 * lowBoost, t, tau);
    n.g2.gain.setTargetAtTime(0.5, t, tau);
    n.gOct.gain.setTargetAtTime(oct, t, tau);

    // Stereo width crossfeed (0 = mono sum, 1 = pure binaural)
    const direct = 0.5 + 0.5 * stereoWidth;
    const cross = 0.5 * (1 - stereoWidth);
    n.g1ToL.gain.setTargetAtTime(direct, t, tau);
    n.g1ToR.gain.setTargetAtTime(cross, t, tau);
    n.g2ToR.gain.setTargetAtTime(direct, t, tau);
    n.g2ToL.gain.setTargetAtTime(cross, t, tau);

    // Anti-phase stereo spatial LFO modulation (scaled by stereoWidth so mono mode stays steady)
    const effectiveDepth = modRate > 0 ? modDepth * stereoWidth : 0;
    const swing = 0.35 * effectiveDepth;
    const centerGain = 1.0 - swing;
    n.lfo.frequency.setTargetAtTime(Math.max(0.01, modRate), t, tau);
    n.modGainL.gain.setTargetAtTime(centerGain, t, tau);
    n.modGainR.gain.setTargetAtTime(centerGain, t, tau);
    n.lfoDepthL.gain.setTargetAtTime(swing, t, tau);
    n.lfoDepthR.gain.setTargetAtTime(-swing, t, tau);

    n.master.gain.setTargetAtTime(Math.max(0, vol), t, isInitial ? 0.05 : tau);
  }

  async stop() {
    if (!this.isRunning) return;
    this.isRunning = false;

    const ctx = this.ctx;
    const nodes = this.nodes;
    this.nodes = null;

    if (ctx && nodes) {
      const t = ctx.currentTime;
      try {
        nodes.master.gain.cancelScheduledValues(t);
        nodes.master.gain.setValueAtTime(nodes.master.gain.value, t);
        nodes.master.gain.linearRampToValueAtTime(0.0001, t + 0.06);
      } catch {
        // Ignore ramp error if context is already closing
      }

      await new Promise((resolve) => setTimeout(resolve, 75));

      for (const osc of [nodes.osc1, nodes.osc2, nodes.oscOct, nodes.lfo]) {
        try {
          osc.stop();
          osc.disconnect();
        } catch {
          // Ignore already stopped oscillators
        }
      }

      try {
        if (ctx.state === 'running') {
          await ctx.suspend();
        }
      } catch {
        // Ignore suspend error
      }
    }

    if (typeof this.onStateChange === 'function') {
      this.onStateChange(this.ctx ? this.ctx.state : 'closed', this.isRunning);
    }
  }

  getAnalysers() {
    if (!this.nodes) return null;
    return {
      analyserL: this.nodes.analyserL,
      analyserR: this.nodes.analyserR,
    };
  }
}
