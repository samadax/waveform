# Waveform Lab

Clean deep-bass harmonic and binaural entrainment synthesizer built with a double-precision `AudioWorklet` DSP engine, exact octave/harmonic carrier matching, stereo headphone modulation, and hardware range profiles for limited-range phone speakers and earbuds.

**Live Demo (GitHub Pages):** https://samadax.github.io/waveform/

## Features

- **Clean AudioWorklet DSP (Anti-Scratch / Anti-Clipping):**
  - Runs on a dedicated `AudioWorkletProcessor` ([js/dsp-worklet.js](js/dsp-worklet.js)) using double-precision phase accumulators and per-sample exponential smoothing (zero zipper noise, zero overlapping automation ramps).
  - Replaces `DynamicsCompressorNode` (which causes ripple distortion on bass sine waves) with deterministic headroom normalization and a `-1.5 dBFS` soft-safety ceiling (`tanh`), plus 2nd-order Butterworth high-pass & low-pass band-limiting filters to block sub-bass rattle and high-pitched DAC/aliasing whine.
  - Uses `AudioContext({ latencyHint: 'playback' })` for glitch-free mobile buffering, with automatic fallback to a clean native graph if `AudioWorklet` is unavailable.
- **Exact Octave & Harmonic Carrier Matching ([js/harmonics.js](js/harmonics.js)):**
  - **2ⁿ Octave Lock (default):** Carrier automatically jumps between exact power-of-two octaves of the target beat frequency (e.g. for `7.83 Hz`: `62.64 Hz (×8)`, `125.28 Hz (×16)`, `250.56 Hz (×32)`, `501.12 Hz (×64)`).
  - **Harmonic Mode:** Adds clean low-prime harmonic ratios (`3·2ⁿ`, `5·2ⁿ`, `7·2ⁿ`) alongside pure octaves, with clickable multiplier pills and `◀ Lower` / `Higher ▶` jump buttons.
  - **Free Mode:** Continuous manual tuning when desired.
- **Hardware Range Profiles (Low-Quality Speakers & Earbuds):**
  - **Full-Range / Studio (`50–650 Hz`):** Deep bass headphones & monitors.
  - **Standard Earbuds (`110–650 Hz`):** Protects compact earbud drivers from sub-bass buzz.
  - **Phone / Small Speakers (`210–650 Hz`):** Automatically jumps the carrier to the nearest exact octave `≥ 210 Hz` (e.g. `250.56 Hz ×32` for `7.83 Hz`), engages mono acoustic beat mode, and applies a `185 Hz` high-pass filter so small speakers play cleanly without rattling.
- **Stereo Modulation for Headphones & Real-Time Oscilloscope:**
  - Discrete binaural L/R routing with continuous **Stereo Width** (`0%` mono ↔ `100%` binaural) and anti-phase **Spatial LFO** motion.
  - HiDPI `<canvas>` oscilloscope (`L / R`, `Overlay`, `XY` Lissajous) optimized without GPU `shadowBlur` and throttled to `≤ 30 fps` on mobile to prevent audio thread contention.
- **Desktop (PC) & Mobile PWA:**
  - Two-column studio layout on PC (`Space` Start/Stop, `[`/`]` Octave jump, `1`–`4` Presets, `H`/`S` Mode) and touch-first single-column PWA on phones.

## Structure

- `index.html` — Main entry point for GitHub Pages
- `styles.css` — Responsive Desktop (PC) & Mobile dark studio theme
- `js/dsp-worklet.js` — Double-precision `AudioWorkletProcessor` stereo synth
- `js/audio.js` — Web Audio controller, Butterworth band-limiting filters, and fallback graph
- `js/harmonics.js` — Exact octave/harmonic carrier matching & hardware range profiles
- `js/visualizer.js` — Zero-shadowBlur HiDPI dual-channel oscilloscope
- `js/app.js` — UI bindings, stepper controls, keyboard shortcuts, and PWA registration
- `manifest.json` & `sw.js` — Offline PWA assets
- `waveform.html` — Original single-file prototype
