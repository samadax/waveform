/**
 * HiDPI Dual-Channel Stereo Oscilloscope & XY Phase Visualizer
 * - Zero canvas shadowBlur (eliminates mobile GPU compositing stalls & audio stutter)
 * - 30 fps analyser copy throttle on mobile / reduced-motion, 60 fps on desktop
 * - Supports: 'split' (L/R), 'overlay' (L+R), and 'xy' (Lissajous stereo phase)
 */

export class WaveformVisualizer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mode = 'split';
    this.rafId = null;
    this.analysers = null;
    this.bufL = null;
    this.bufR = null;
    this.width = 0;
    this.height = 0;
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.isMobile = window.matchMedia('(max-width: 959px)').matches;

    this._resize();
    this._ro = new ResizeObserver(() => {
      this._resize();
      this.isMobile = window.matchMedia('(max-width: 959px)').matches;
      if (!this.rafId) this.drawIdle();
    });
    this._ro.observe(this.canvas.parentElement || this.canvas);
    this.drawIdle();
  }

  setMode(mode) {
    this.mode = mode;
    if (!this.rafId) this.drawIdle();
  }

  _resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.canvas.width = Math.round(this.width * dpr);
    this.canvas.height = Math.round(this.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  start(analysers) {
    this.analysers = analysers;
    if (!analysers) return;
    const len = analysers.analyserL.fftSize;
    this.bufL = new Float32Array(len);
    this.bufR = new Float32Array(len);

    if (this.rafId) cancelAnimationFrame(this.rafId);
    let lastDraw = 0;
    const minInterval = (this.reducedMotion || this.isMobile) ? 33 : 0; // <=30fps on mobile/reduced-motion
    const loop = (ts) => {
      if (!minInterval || ts - lastDraw >= minInterval) {
        this._drawFrame();
        lastDraw = ts;
      }
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  stop() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.analysers = null;
    this.drawIdle();
  }

  _drawGrid() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const cols = 8;
    const rows = 4;
    for (let i = 1; i < cols; i++) {
      const x = (w / cols) * i;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let j = 1; j < rows; j++) {
      const y = (h / rows) * j;
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
    ctx.beginPath();
    if (this.mode === 'split') {
      ctx.moveTo(0, h * 0.25);
      ctx.lineTo(w, h * 0.25);
      ctx.moveTo(0, h * 0.75);
      ctx.lineTo(w, h * 0.75);
    } else if (this.mode === 'xy') {
      ctx.moveTo(w * 0.5, 0);
      ctx.lineTo(w * 0.5, h);
      ctx.moveTo(0, h * 0.5);
      ctx.lineTo(w, h * 0.5);
    } else {
      ctx.moveTo(0, h * 0.5);
      ctx.lineTo(w, h * 0.5);
    }
    ctx.stroke();
  }

  drawIdle() {
    this._drawGrid();
  }

  _findTrigger(buf) {
    const limit = Math.floor(buf.length / 2);
    for (let i = 1; i < limit; i++) {
      if (buf[i - 1] < 0 && buf[i] >= 0) {
        return i;
      }
    }
    return 0;
  }

  _drawWave(buf, startIdx, count, centerY, amp, color) {
    const ctx = this.ctx;
    const w = this.width;
    // Decimate slightly on mobile for fast, crisp 2px vector strokes without GPU shadowBlur
    const stride = this.isMobile ? 2 : 1;
    const pts = Math.floor(count / stride);
    const stepX = w / Math.max(1, pts - 1);

    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();

    for (let p = 0; p < pts; p++) {
      const sample = buf[startIdx + p * stride] || 0;
      const x = p * stepX;
      const y = centerY - sample * amp;
      if (p === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  _drawXY() {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;
    const cx = w * 0.5;
    const cy = h * 0.5;
    const radius = Math.min(w, h) * 0.44;
    const count = Math.min(this.bufL.length, 1024);
    const stride = this.isMobile ? 2 : 1;

    let peak = 0.08;
    for (let i = 0; i < count; i += 4) {
      const a = Math.abs(this.bufL[i]);
      const b = Math.abs(this.bufR[i]);
      if (a > peak) peak = a;
      if (b > peak) peak = b;
    }
    const scale = radius / Math.min(1, peak * 1.15);

    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2;
    ctx.beginPath();

    for (let i = 0; i < count; i += stride) {
      const x = cx + this.bufL[i] * scale;
      const y = cy - this.bufR[i] * scale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  _drawFrame() {
    if (!this.analysers) return;
    this.analysers.analyserL.getFloatTimeDomainData(this.bufL);
    this.analysers.analyserR.getFloatTimeDomainData(this.bufR);

    this._drawGrid();

    if (this.mode === 'xy') {
      this._drawXY();
      return;
    }

    const trigL = this._findTrigger(this.bufL);
    const trigR = this.mode === 'split' ? this._findTrigger(this.bufR) : trigL;
    const samplesToShow = Math.floor(this.bufL.length / 2);

    let peak = 0.1;
    for (let i = 0; i < samplesToShow; i += 8) {
      const l = Math.abs(this.bufL[trigL + i]);
      const r = Math.abs(this.bufR[trigR + i]);
      if (l > peak) peak = l;
      if (r > peak) peak = r;
    }
    const norm = 1 / Math.min(1, peak * 1.2);

    if (this.mode === 'split') {
      const amp = this.height * 0.2 * norm;
      this._drawWave(this.bufL, trigL, samplesToShow, this.height * 0.25, amp, '#38bdf8');
      this._drawWave(this.bufR, trigR, samplesToShow, this.height * 0.75, amp, '#f472b6');

      this.ctx.font = '600 11px ui-monospace, SFMono-Regular, monospace';
      this.ctx.fillStyle = 'rgba(56, 189, 248, 0.9)';
      this.ctx.fillText('L', 8, 16);
      this.ctx.fillStyle = 'rgba(244, 114, 182, 0.9)';
      this.ctx.fillText('R', 8, this.height * 0.5 + 16);
    } else {
      const amp = this.height * 0.38 * norm;
      this._drawWave(this.bufL, trigL, samplesToShow, this.height * 0.5, amp, '#38bdf8');
      this._drawWave(this.bufR, trigR, samplesToShow, this.height * 0.5, amp, '#f472b6');
    }
  }
}
