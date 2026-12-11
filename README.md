# Waveform Lab

Deep-bass harmonic and binaural entrainment synthesizer built with the Web Audio API, with responsive Desktop (PC) and Mobile interfaces.

**Live Demo (GitHub Pages):** https://samadax.github.io/waveform/

## Features

- **Stereo Modulation for Headphones:**
  - Discrete 2-channel `ChannelMergerNode` routing (`osc1` → Left, `osc2` → Right) for true binaural L/R separation.
  - Continuous **Stereo Width** crossfeed control (`0%` mono speaker sum ↔ `100%` pure binaural) plus quick **Headphones / Speakers** toggle.
  - Anti-phase **Spatial LFO** modulation (adjustable rate and depth) for smooth left-to-right stereo motion in headphones.
- **Real-Time Dual-Channel Waveform Display:**
  - HiDPI `<canvas>` oscilloscope powered by dual `AnalyserNode`s (Left & Right).
  - Switchable views: **L / R Split**, **Overlay**, and **XY (Lissajous stereo phase)**.
  - Rising zero-crossing trigger stabilization and `prefers-reduced-motion` support.
- **Responsive PC & Mobile Interface (PWA):**
  - **Desktop (PC):** Two-column studio console with large oscilloscope, header transport, and keyboard shortcuts (`Space` Start/Stop, `1`–`4` Presets, `H`/`S` Headphones/Speakers).
  - **Mobile:** Single-column touch-first layout with `viewport-fit=cover`, ≥44px sliders, sticky bottom transport bar, and offline PWA support (`manifest.json` + `sw.js`).
  - Mobile `AudioContext.resume()` unlock on user gesture, clickless gain ramps, phase-coherent oscillator startup, and a `-2 dBFS` (`20:1`) peak limiter before output.

## Structure

- `index.html` — Main entry point for GitHub Pages
- `styles.css` — Responsive Desktop (PC) & Mobile dark studio theme
- `js/audio.js` — Stereo & binaural Web Audio DSP engine
- `js/visualizer.js` — HiDPI dual-channel oscilloscope & XY phase renderer
- `js/app.js` — UI bindings, presets, keyboard shortcuts, and PWA registration
- `manifest.json` & `sw.js` — Installable offline PWA assets
- `waveform.html` — Original single-file prototype

## Usage

Open `index.html` via any static web server or visit https://samadax.github.io/waveform/. No build step or external dependencies required.
