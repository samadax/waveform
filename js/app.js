import { WaveformAudioEngine } from './audio.js';
import { WaveformVisualizer } from './visualizer.js';

const el = (id) => document.getElementById(id);

const engine = new WaveformAudioEngine();
const visualizer = new WaveformVisualizer(el('waveformCanvas'));

const controls = {
  carrier: el('carrier'),
  beat: el('beat'),
  stereoWidth: el('stereoWidth'),
  modRate: el('modRate'),
  modDepth: el('modDepth'),
  lowBoost: el('lowBoost'),
  oct: el('oct'),
  vol: el('vol'),
};

const outputs = {
  cVal: el('cVal'),
  bVal: el('bVal'),
  wVal: el('wVal'),
  mrVal: el('mrVal'),
  mdVal: el('mdVal'),
  lVal: el('lVal'),
  oVal: el('oVal'),
  vVal: el('vVal'),
  freqL: el('freqL'),
  freqR: el('freqR'),
  beatReadout: el('beatReadout'),
  stereoModeLabel: el('stereoModeLabel'),
};

const ui = {
  playButtons: [el('playToggle'), el('playToggleDesktop')].filter(Boolean),
  playIcons: [el('playIcon'), el('playIconDesktop')].filter(Boolean),
  playLabels: [el('playLabel'), el('playLabelDesktop')].filter(Boolean),
  engineStates: [el('engineState'), el('engineStateDesktop')].filter(Boolean),
  statusDot: el('statusDot'),
  scopeHint: el('scopeHint'),
  btnHeadphones: el('btnHeadphones'),
  btnSpeakers: el('btnSpeakers'),
  liveRegion: el('liveRegion'),
};

function announce(msg) {
  ui.liveRegion.textContent = '';
  requestAnimationFrame(() => {
    ui.liveRegion.textContent = msg;
  });
}

function readParams() {
  return {
    carrier: Number(controls.carrier.value),
    beat: Number(controls.beat.value),
    stereoWidth: Number(controls.stereoWidth.value),
    modRate: Number(controls.modRate.value),
    modDepth: Number(controls.modDepth.value),
    lowBoost: Number(controls.lowBoost.value),
    oct: Number(controls.oct.value),
    vol: Number(controls.vol.value),
  };
}

function syncUI(params) {
  const { f1, f2 } = engine.getFrequencies(params.carrier, params.beat);

  outputs.cVal.textContent = `${params.carrier.toFixed(2)} Hz`;
  outputs.bVal.textContent = `${params.beat.toFixed(2)} Hz`;
  outputs.wVal.textContent = `${Math.round(params.stereoWidth * 100)}%`;
  outputs.mrVal.textContent = params.modRate === 0 ? 'Off' : `${params.modRate.toFixed(2)} Hz`;
  outputs.mdVal.textContent = `${Math.round(params.modDepth * 100)}%`;
  outputs.lVal.textContent = `${params.lowBoost.toFixed(2)}×`;
  outputs.oVal.textContent = params.oct.toFixed(2);
  outputs.vVal.textContent = `${Math.round((params.vol / 0.5) * 100)}%`;

  outputs.freqL.textContent = f1.toFixed(2);
  outputs.freqR.textContent = f2.toFixed(2);
  outputs.beatReadout.textContent = params.beat.toFixed(2);

  controls.carrier.setAttribute('aria-valuetext', `${params.carrier.toFixed(2)} Hertz`);
  controls.beat.setAttribute('aria-valuetext', `${params.beat.toFixed(2)} Hertz`);
  controls.stereoWidth.setAttribute('aria-valuetext', `${Math.round(params.stereoWidth * 100)} percent`);
  controls.vol.setAttribute('aria-valuetext', `${Math.round((params.vol / 0.5) * 100)} percent`);

  const isMono = params.stereoWidth < 0.05;
  const isPureBinaural = params.stereoWidth > 0.95;

  if (isMono) {
    outputs.stereoModeLabel.textContent = 'Mono Sum (Speakers)';
  } else if (isPureBinaural) {
    outputs.stereoModeLabel.textContent = params.modRate > 0 && params.modDepth > 0
      ? 'Binaural + Spatial LFO'
      : 'Pure Binaural L/R';
  } else {
    outputs.stereoModeLabel.textContent = `Crossfeed ${Math.round(params.stereoWidth * 100)}%`;
  }

  ui.btnHeadphones.classList.toggle('active', !isMono);
  ui.btnHeadphones.setAttribute('aria-pressed', String(!isMono));
  ui.btnSpeakers.classList.toggle('active', isMono);
  ui.btnSpeakers.setAttribute('aria-pressed', String(isMono));
}

function updateActivePreset(carrier, beat) {
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    const c = Number(btn.dataset.carrier);
    const b = Number(btn.dataset.beat);
    const match = Math.abs(c - carrier) < 0.01 && Math.abs(b - beat) < 0.01;
    btn.classList.toggle('active', match);
  });
}

function handleParamChange() {
  const params = readParams();
  syncUI(params);
  updateActivePreset(params.carrier, params.beat);
  engine.updateParams(params);
}

Object.values(controls).forEach((input) => {
  input.addEventListener('input', handleParamChange);
});

// Presets
const presetButtons = Array.from(document.querySelectorAll('.preset-btn'));
function applyPresetButton(btn) {
  if (!btn) return;
  controls.carrier.value = btn.dataset.carrier;
  controls.beat.value = btn.dataset.beat;
  handleParamChange();
  announce(`Preset selected: ${btn.dataset.beat} Hz beat at ${btn.dataset.carrier} Hz carrier`);
}

presetButtons.forEach((btn) => {
  btn.addEventListener('click', () => applyPresetButton(btn));
});

// Output Mode Quick Switch (Headphones vs Speakers)
function setHeadphonesMode() {
  controls.stereoWidth.value = '1';
  if (Number(controls.modDepth.value) === 0) {
    controls.modDepth.value = '0.35';
  }
  handleParamChange();
  announce('Headphones mode: full binaural stereo separation');
}

function setSpeakersMode() {
  controls.stereoWidth.value = '0';
  handleParamChange();
  announce('Speakers mode: mono acoustic sum');
}

ui.btnHeadphones.addEventListener('click', setHeadphonesMode);
ui.btnSpeakers.addEventListener('click', setSpeakersMode);

// Oscilloscope View Mode
document.querySelectorAll('.mini-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.scope;
    visualizer.setMode(mode);
    document.querySelectorAll('.mini-btn').forEach((b) => {
      const active = b === btn;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  });
});

// Transport Start / Stop
function setTransportUI(playing, ctxState = 'suspended') {
  ui.playButtons.forEach((btn) => {
    btn.classList.toggle('playing', playing);
    btn.setAttribute('aria-pressed', String(playing));
  });
  ui.playIcons.forEach((icon) => {
    icon.textContent = playing ? '■' : '▶';
  });
  ui.playLabels.forEach((lbl) => {
    lbl.textContent = playing ? 'Stop' : 'Start';
  });

  ui.statusDot.classList.toggle('active', playing && ctxState === 'running');
  ui.scopeHint.classList.toggle('hidden', playing);

  const label = playing
    ? (ctxState === 'running' ? 'Running · Stereo DSP' : `State: ${ctxState}`)
    : 'Stopped';
  ui.engineStates.forEach((elState) => {
    elState.textContent = label;
  });
}

engine.onStateChange = (ctxState, isRunning) => {
  setTransportUI(isRunning, ctxState);
};

async function togglePlayback() {
  try {
    if (engine.isRunning) {
      visualizer.stop();
      await engine.stop();
      setTransportUI(false);
      announce('Audio stopped');
    } else {
      const params = readParams();
      await engine.start(params);
      visualizer.start(engine.getAnalysers());
      setTransportUI(true, engine.ctx ? engine.ctx.state : 'running');
      announce('Audio started');
    }
  } catch (err) {
    ui.engineStates.forEach((elState) => {
      elState.textContent = `Audio error: ${err.message || err}`;
    });
    console.error(err);
  }
}

ui.playButtons.forEach((btn) => {
  btn.addEventListener('click', togglePlayback);
});

// Desktop Keyboard Shortcuts (Space = Start/Stop, 1-4 = Presets, H/S = Headphones/Speakers)
document.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlayback();
  } else if (e.key >= '1' && e.key <= '4') {
    applyPresetButton(presetButtons[Number(e.key) - 1]);
  } else if (e.key === 'h' || e.key === 'H') {
    setHeadphonesMode();
  } else if (e.key === 's' || e.key === 'S') {
    setSpeakersMode();
  }
});

// Pause visualizer cleanly when tab is hidden
document.addEventListener('visibilitychange', () => {
  if (document.hidden && engine.isRunning) {
    visualizer.stop();
  } else if (!document.hidden && engine.isRunning) {
    if (engine.ctx && engine.ctx.state === 'suspended') {
      engine.ctx.resume().catch(() => {});
    }
    visualizer.start(engine.getAnalysers());
  }
});

// Expose handle for diagnostics/testing
window.__waveformEngine = engine;

// Register Service Worker for PWA offline capability
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Initial render
syncUI(readParams());
