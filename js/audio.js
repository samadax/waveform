/**
 * Clean Mobile & Desktop Stereo DSP Engine
 * - Primary engine: AudioWorkletProcessor (double-precision phase accumulators,
 *   per-sample clickless smoothing, deterministic headroom normalization, -1.5 dBFS soft ceiling)
 * - Automatic fallback: clean native OscillatorNode graph (with cancelScheduledValues & Nyquist guard)
 * - Hardware Range Profile band-limiting filters (2nd-order Butterworth HPF + LPF)
 *   to eliminate sub-bass phone speaker rattle and high-pitched DAC/aliasing noise
 * - AudioContext({ latencyHint: 'playback' }) for glitch-free mobile buffering
 */

import { HARDWARE_PROFILES } from './harmonics.js';

export class WaveformAudioEngine {
  constructor() {
    this.ctx = null;
    this.nodes = null;
    this.isRunning = false;
    this.engineMode = 'worklet'; // 'worklet' | 'native'
    this.onStateChange = null;
    this.analyserL = null;
    this.analyserR = null;
    this._workletLoaded = false;

    this.params = {
      carrier: 62.64,
      beat: 7.83,
      stereoWidth: 1.0,
      modRate: 0.15,
      modDepth: 0.35,
      lowBoost: 1.0,
      oct: 0.0,
      vol: 0.25,
      profile: 'studio',
    };
  }

  getProfile(profileId = this.params.profile) {
    return HARDWARE_PROFILES[profileId] || HARDWARE_PROFILES.studio;
  }

  getFrequencies(carrier = this.params.carrier, beat = this.params.beat) {
    const sr = this.ctx ? this.ctx.sampleRate : 48000;
    const nyquistGuard = Math.min(2000, sr * 0.5 - 500);
    const f1 = Math.max(20, Math.min(nyquistGuard, carrier - beat / 2));
    const f2 = Math.max(20, Math.min(nyquistGuard, carrier + beat / 2));
    const fOct = Math.max(40, Math.min(nyquistGuard, carrier * 2));
    return { f1, f2, fOct };
  }

  async start(initialParams = this.params) {
    this.params = { ...this.params, ...initialParams };

    if (this.isRunning && this.ctx) {
      if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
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
      try {
        this.ctx = new AudioCtx({ latencyHint: 'playback' });
      } catch {
        this.ctx = new AudioCtx();
      }
      this._workletLoaded = false;
      this.ctx.addEventListener('statechange', () => {
        if (typeof this.onStateChange === 'function') {
          this.onStateChange(this.ctx ? this.ctx.state : 'closed', this.isRunning, this.engineMode);
        }
      });
    }

    if (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') {
      await this.ctx.resume();
    }

    const canUseWorklet = Boolean(this.ctx.audioWorklet && typeof AudioWorkletNode !== 'undefined');
    if (canUseWorklet) {
      try {
        if (!this._workletLoaded) {
          const workletUrl = new URL('./dsp-worklet.js', import.meta.url);
          await this.ctx.audioWorklet.addModule(workletUrl);
          this._workletLoaded = true;
        }
        this._buildWorkletGraph();
        this.engineMode = 'worklet';
      } catch (err) {
        console.warn('AudioWorklet unavailable, falling back to clean native graph:', err);
        this._buildNativeGraph();
        this.engineMode = 'native';
      }
    } else {
      this._buildNativeGraph();
      this.engineMode = 'native';
    }

    this.isRunning = true;

    if (typeof this.onStateChange === 'function') {
      this.onStateChange(this.ctx.state, this.isRunning, this.engineMode);
    }
  }

  _createOutputChain(t0) {
    const ctx = this.ctx;
    const profile = this.getProfile();

    // 2nd-order Butterworth HPF (blocks DC offset & sub-bass speaker rattle)
    const hpf = ctx.createBiquadFilter();
    hpf.type = 'highpass';
    hpf.frequency.setValueAtTime(profile.hpfHz, t0);
    hpf.Q.setValueAtTime(0.7071, t0);

    // 2nd-order Butterworth LPF (eliminates high-pitched DAC/switching/aliasing whine)
    const lpf = ctx.createBiquadFilter();
    lpf.type = 'lowpass';
    lpf.frequency.setValueAtTime(profile.lpfHz, t0);
    lpf.Q.setValueAtTime(0.7071, t0);

    // Discrete L/R split -> in-series analysers -> merger -> destination
    // Keeps analysers directly in the live stereo signal path
    const splitter = ctx.createChannelSplitter(2);
    const analyserL = ctx.createAnalyser();
    const analyserR = ctx.createAnalyser();
    analyserL.fftSize = 2048;
    analyserR.fftSize = 2048;
    analyserL.smoothingTimeConstant = 0.8;
    analyserR.smoothingTimeConstant = 0.8;

    const merger = ctx.createChannelMerger(2);

    hpf.connect(lpf);
    lpf.connect(splitter);
    splitter.connect(analyserL, 0);
    splitter.connect(analyserR, 1);
    analyserL.connect(merger, 0, 0);
    analyserR.connect(merger, 0, 1);
    merger.connect(ctx.destination);

    this.analyserL = analyserL;
    this.analyserR = analyserR;

    return { hpf, lpf, splitter, analyserL, analyserR, merger };
  }

  _buildWorkletGraph() {
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const out = this._createOutputChain(t0);

    const workletNode = new AudioWorkletNode(ctx, 'waveform-synth-processor', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });

    workletNode.connect(out.hpf);

    const { f1, f2, fOct } = this.getFrequencies();
    workletNode.port.postMessage({
      type: 'params',
      immediate: true,
      payload: {
        f1,
        f2,
        fOct,
        stereoWidth: this.params.stereoWidth,
        modRate: this.params.modRate,
        modDepth: this.params.modDepth,
        lowBoost: this.params.lowBoost,
        oct: this.params.oct,
        vol: this.params.vol,
        active: 1.0,
      },
    });

    this.nodes = {
      type: 'worklet',
      workletNode,
      ...out,
    };
  }

  _buildNativeGraph() {
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const { stereoWidth, modRate, modDepth, lowBoost, oct, vol } = this.params;
    const { f1, f2, fOct } = this.getFrequencies();
    const out = this._createOutputChain(t0);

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
    oscOct.frequency.setValueAtTime(fOct, t0);
    lfo.frequency.setValueAtTime(Math.max(0.01, modRate), t0);

    const g1 = ctx.createGain();
    const g2 = ctx.createGain();
    const gOct = ctx.createGain();
    g1.gain.setValueAtTime(0.5 * lowBoost, t0);
    g2.gain.setValueAtTime(0.5, t0);
    gOct.gain.setValueAtTime(0.5 * oct, t0);

    const direct = 0.5 + 0.5 * stereoWidth;
    const cross = 0.5 * (1 - stereoWidth);
    const g1ToL = ctx.createGain();
    const g1ToR = ctx.createGain();
    const g2ToL = ctx.createGain();
    const g2ToR = ctx.createGain();
    g1ToL.gain.setValueAtTime(direct, t0);
    g1ToR.gain.setValueAtTime(cross, t0);
    g2ToR.gain.setValueAtTime(direct, t0);
    g2ToL.gain.setValueAtTime(cross, t0);

    const effDepth = modRate > 0.005 ? modDepth * stereoWidth : 0;
    const swing = 0.35 * effDepth;
    const center = 1.0 - swing;
    const modGainL = ctx.createGain();
    const modGainR = ctx.createGain();
    const lfoDepthL = ctx.createGain();
    const lfoDepthR = ctx.createGain();
    modGainL.gain.setValueAtTime(center, t0);
    modGainR.gain.setValueAtTime(center, t0);
    lfoDepthL.gain.setValueAtTime(swing, t0);
    lfoDepthR.gain.setValueAtTime(-swing, t0);

    const preMerger = ctx.createChannelMerger(2);

    const norm = 1.0 / (0.5 * lowBoost + 0.5 + 0.5 * oct);
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, t0);
    master.gain.linearRampToValueAtTime(Math.max(0.0001, vol * norm * 1.4), t0 + 0.05);

    osc1.connect(g1);
    osc2.connect(g2);
    oscOct.connect(gOct);

    g1.connect(g1ToL);
    g1.connect(g1ToR);
    g2.connect(g2ToL);
    g2.connect(g2ToR);

    g1ToL.connect(modGainL);
    g2ToL.connect(modGainL);
    gOct.connect(modGainL);

    g1ToR.connect(modGainR);
    g2ToR.connect(modGainR);
    gOct.connect(modGainR);

    lfo.connect(lfoDepthL);
    lfo.connect(lfoDepthR);
    lfoDepthL.connect(modGainL.gain);
    lfoDepthR.connect(modGainR.gain);

    modGainL.connect(preMerger, 0, 0);
    modGainR.connect(preMerger, 0, 1);

    preMerger.connect(master);
    master.connect(out.hpf);

    osc1.start(t0);
    osc2.start(t0);
    oscOct.start(t0);
    lfo.start(t0);

    this.nodes = {
      type: 'native',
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
      modGainL,
      modGainR,
      lfoDepthL,
      lfoDepthR,
      preMerger,
      master,
      ...out,
    };
  }

  _smoothParam(param, value, t, tau = 0.03) {
    param.cancelScheduledValues(t);
    param.setTargetAtTime(value, t, tau);
  }

  updateParams(nextParams) {
    this.params = { ...this.params, ...nextParams };
    if (!this.ctx || !this.nodes || !this.isRunning) return;

    const t = this.ctx.currentTime;
    const { stereoWidth, modRate, modDepth, lowBoost, oct, vol } = this.params;
    const { f1, f2, fOct } = this.getFrequencies();
    const profile = this.getProfile();

    // Update hardware range passband filters cleanly
    this._smoothParam(this.nodes.hpf.frequency, profile.hpfHz, t, 0.04);
    this._smoothParam(this.nodes.lpf.frequency, profile.lpfHz, t, 0.04);

    if (this.nodes.type === 'worklet') {
      this.nodes.workletNode.port.postMessage({
        type: 'params',
        payload: {
          f1,
          f2,
          fOct,
          stereoWidth,
          modRate,
          modDepth,
          lowBoost,
          oct,
          vol,
          active: 1.0,
        },
      });
      return;
    }

    // Native fallback update with cancelScheduledValues
    const n = this.nodes;
    this._smoothParam(n.osc1.frequency, f1, t, 0.025);
    this._smoothParam(n.osc2.frequency, f2, t, 0.025);
    this._smoothParam(n.oscOct.frequency, fOct, t, 0.025);

    this._smoothParam(n.g1.gain, 0.5 * lowBoost, t, 0.03);
    this._smoothParam(n.g2.gain, 0.5, t, 0.03);
    this._smoothParam(n.gOct.gain, 0.5 * oct, t, 0.03);

    const direct = 0.5 + 0.5 * stereoWidth;
    const cross = 0.5 * (1 - stereoWidth);
    this._smoothParam(n.g1ToL.gain, direct, t, 0.03);
    this._smoothParam(n.g1ToR.gain, cross, t, 0.03);
    this._smoothParam(n.g2ToR.gain, direct, t, 0.03);
    this._smoothParam(n.g2ToL.gain, cross, t, 0.03);

    const effDepth = modRate > 0.005 ? modDepth * stereoWidth : 0;
    const swing = 0.35 * effDepth;
    const center = 1.0 - swing;
    this._smoothParam(n.lfo.frequency, Math.max(0.01, modRate), t, 0.03);
    this._smoothParam(n.modGainL.gain, center, t, 0.03);
    this._smoothParam(n.modGainR.gain, center, t, 0.03);
    this._smoothParam(n.lfoDepthL.gain, swing, t, 0.03);
    this._smoothParam(n.lfoDepthR.gain, -swing, t, 0.03);

    const norm = 1.0 / (0.5 * lowBoost + 0.5 + 0.5 * oct);
    this._smoothParam(n.master.gain, Math.max(0, vol * norm * 1.4), t, 0.035);
  }

  async stop() {
    if (!this.isRunning) return;
    this.isRunning = false;

    const ctx = this.ctx;
    const nodes = this.nodes;
    this.nodes = null;

    if (ctx && nodes) {
      if (nodes.type === 'worklet') {
        try {
          nodes.workletNode.port.postMessage({
            type: 'params',
            payload: { active: 0.0 },
          });
        } catch {
          // Ignore if port closed
        }
        await new Promise((resolve) => setTimeout(resolve, 90));
        try {
          nodes.workletNode.disconnect();
        } catch {
          // Ignore
        }
      } else {
        const t = ctx.currentTime;
        try {
          nodes.master.gain.cancelScheduledValues(t);
          nodes.master.gain.setValueAtTime(nodes.master.gain.value, t);
          nodes.master.gain.linearRampToValueAtTime(0.0001, t + 0.06);
        } catch {
          // Ignore
        }
        await new Promise((resolve) => setTimeout(resolve, 80));
        for (const osc of [nodes.osc1, nodes.osc2, nodes.oscOct, nodes.lfo]) {
          try {
            osc.stop();
            osc.disconnect();
          } catch {
            // Ignore
          }
        }
      }

      try {
        nodes.hpf.disconnect();
        nodes.lpf.disconnect();
        nodes.splitter.disconnect();
        nodes.analyserL.disconnect();
        nodes.analyserR.disconnect();
        nodes.merger.disconnect();
      } catch {
        // Ignore
      }

      try {
        if (ctx.state === 'running') {
          await ctx.suspend();
        }
      } catch {
        // Ignore
      }
    }

    if (typeof this.onStateChange === 'function') {
      this.onStateChange(this.ctx ? this.ctx.state : 'closed', this.isRunning, this.engineMode);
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
