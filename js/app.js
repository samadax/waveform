import { WaveformAudioEngine } from './audio.js';
import { WaveformVisualizer } from './visualizer.js';
import { HARDWARE_PROFILES, snapCarrier } from './harmonics.js';

const el = (id) => document.getElementById(id);

const engine = new WaveformAudioEngine();
const visualizer = new WaveformVisualizer(el('waveformCanvas'));

const state = {
  profile: 'studio', // 'studio' | 'earbuds' | 'phone'
  lockMode: 'octave', // 'octave' | 'harmonic' | 'free'
  lastMatch: null,
};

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
  matchBadge: el('matchBadge'),
  profileRangeBadge: el('profileRangeBadge'),
  profileDesc: el('profileDesc'),
  matchList: el('matchList'),
};

const ui = {
  playButtons: [el('playToggle'), el('playToggleDesktop')].filter(Boolean),
  playIcons: [el('playIcon'), el('playIconDesktop')].filter(Boolean),
  playLabels: [el('playLabel'), el('playLabelDesktop')].filter(Boolean),
  engineStates: [el('engineState'), el('engineStateDesktop')].filter(Boolean),
  safetyTags: [el('safetyTagMobile'), el('safetyTagDesktop')].filter(Boolean),
  statusDot: el('statusDot'),
  scopeHint: el('scopeHint'),
  btnHeadphones: el('btnHeadphones'),
  btnSpeakers: el('btnSpeakers'),
  btnPrevMatch: el('btnPrevMatch'),
  btnNextMatch: el('btnNextMatch'),
  liveRegion: el('liveRegion'),
};

function announce(msg) {
  ui.liveRegion.textContent = '';
  requestAnimationFrame(() => {
    ui.liveRegion.textContent = msg;
  });
}

function getActiveProfile() {
  return HARDWARE_PROFILES[state.profile] || HARDWARE_PROFILES.studio;
}

function readRawParams() {
  return {
    carrier: Number(controls.carrier.value),
    beat: Number(controls.beat.value),
    stereoWidth: Number(controls.stereoWidth.value),
    modRate: Number(controls.modRate.value),
    modDepth: Number(controls.modDepth.value),
    lowBoost: Number(controls.lowBoost.value),
    oct: Number(controls.oct.value),
    vol: Number(controls.vol.value),
    profile: state.profile,
  };
}

function renderMatchPills(snap) {
  outputs.matchList.innerHTML = '';
  if (state.lockMode === 'free' || !snap.matches || snap.matches.length === 0) {
    ui.btnPrevMatch.disabled = true;
    ui.btnNextMatch.disabled = true;
    return;
  }

  ui.btnPrevMatch.disabled = snap.index <= 0;
  ui.btnNextMatch.disabled = snap.index >= snap.matches.length - 1;

  // Show up to 6 closest matches as clickable pills (all pure octaves easily fit)
  const matches = snap.matches;
  let start = 0;
  let end = matches.length;
  if (matches.length > 6) {
    start = Math.max(0, Math.min(snap.index - 2, matches.length - 6));
    end = start + 6;
  }

  for (let i = start; i < end; i++) {
    const m = matches[i];
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = `match-pill${i === snap.index ? ' active' : ''}`;
    pill.textContent = `×${m.mult}`;
    pill.title = `${m.freq.toFixed(2)} Hz · ${m.label}`;
    pill.addEventListener('click', () => {
      controls.carrier.value = String(m.freq);
      handleParamChange(true);
      announce(`Carrier jumped to ${m.freq.toFixed(2)} Hz (${m.label})`);
    });
    outputs.matchList.appendChild(pill);
  }
}

function applySnapping(params) {
  const profile = getActiveProfile();
  controls.carrier.min = String(profile.minHz);
  controls.carrier.max = String(profile.maxHz);

  const snap = snapCarrier(params.carrier, params.beat, state.lockMode, profile.minHz, profile.maxHz);
  state.lastMatch = snap;
  params.carrier = snap.freq;
  controls.carrier.value = String(snap.freq);
  return snap;
}

function syncUI(params, snap) {
  const profile = getActiveProfile();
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
  outputs.matchBadge.textContent = snap.label;
  outputs.profileRangeBadge.textContent = `${profile.minHz}–${profile.maxHz} Hz`;
  outputs.profileDesc.textContent = profile.description;

  controls.carrier.setAttribute('aria-valuetext', `${params.carrier.toFixed(2)} Hertz, ${snap.label}`);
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

  renderMatchPills(snap);
}

function updateActivePreset(beat) {
  document.querySelectorAll('.preset-btn').forEach((btn) => {
    const b = Number(btn.dataset.beat);
    const match = Math.abs(b - beat) < 0.02;
    btn.classList.toggle('active', match);
  });
}

function handleParamChange() {
  const params = readRawParams();
  const snap = applySnapping(params);
  syncUI(params, snap);
  updateActivePreset(params.beat);
  engine.updateParams(params);
}

Object.values(controls).forEach((input) => {
  input.addEventListener('input', handleParamChange);
});

// Carrier Stepper Buttons (Jump between exact octave / harmonic matches)
function jumpCarrierStep(delta) {
  const snap = state.lastMatch;
  if (!snap || !snap.matches || snap.matches.length === 0) return;
  const nextIdx = Math.max(0, Math.min(snap.matches.length - 1, snap.index + delta));
  const target = snap.matches[nextIdx];
  if (!target) return;
  controls.carrier.value = String(target.freq);
  handleParamChange();
  announce(`Carrier jumped to ${target.freq.toFixed(2)} Hz (${target.label})`);
}

ui.btnPrevMatch.addEventListener('click', () => jumpCarrierStep(-1));
ui.btnNextMatch.addEventListener('click', () => jumpCarrierStep(1));

// Carrier Lock Mode Buttons (2^n Octave / Harmonic / Free)
document.querySelectorAll('.lock-modes .mini-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.lockMode = btn.dataset.lock;
    document.querySelectorAll('.lock-modes .mini-btn').forEach((b) => {
      const active = b === btn;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
    handleParamChange();
    announce(`Carrier lock mode: ${btn.textContent}`);
  });
});

// Hardware Range Profiles (Studio / Earbuds / Phone Speaker)
function selectProfile(profileId) {
  const profile = HARDWARE_PROFILES[profileId] || HARDWARE_PROFILES.studio;
  state.profile = profile.id;

  document.querySelectorAll('.profile-btn').forEach((btn) => {
    const active = btn.dataset.profile === profile.id;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });

  controls.stereoWidth.value = String(profile.defaultStereoWidth);
  controls.lowBoost.value = String(profile.defaultLowBoost);
  controls.oct.value = String(profile.defaultOctWarmth);

  handleParamChange();
  announce(`Hardware range profile: ${profile.label} (${profile.minHz} to ${profile.maxHz} Hz)`);
}

document.querySelectorAll('.profile-btn').forEach((btn) => {
  btn.addEventListener('click', () => selectProfile(btn.dataset.profile));
});

// Presets
const presetButtons = Array.from(document.querySelectorAll('.preset-btn'));
function applyPresetButton(btn) {
  if (!btn) return;
  controls.beat.value = btn.dataset.beat;
  controls.carrier.value = btn.dataset.carrier;
  handleParamChange();
  announce(`Preset selected: ${btn.dataset.beat} Hz beat`);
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
document.querySelectorAll('.scope-modes .mini-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.scope;
    visualizer.setMode(mode);
    document.querySelectorAll('.scope-modes .mini-btn').forEach((b) => {
      const active = b === btn;
      b.classList.toggle('active', active);
      b.setAttribute('aria-pressed', String(active));
    });
  });
});

// Transport Start / Stop
function setTransportUI(playing, ctxState = 'suspended', engineMode = engine.engineMode) {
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

  const engineLabel = engineMode === 'worklet' ? 'AudioWorklet 64-bit' : 'Native DSP';
  const label = playing
    ? (ctxState === 'running' ? `Running · ${engineLabel}` : `State: ${ctxState}`)
    : 'Stopped';
  ui.engineStates.forEach((elState) => {
    elState.textContent = label;
  });

  const tag = engineMode === 'worklet' ? 'Worklet · −1.5 dBFS' : 'Clean DSP · −1.5 dBFS';
  ui.safetyTags.forEach((elTag) => {
    elTag.textContent = tag;
  });
}

engine.onStateChange = (ctxState, isRunning, engineMode) => {
  setTransportUI(isRunning, ctxState, engineMode);
};

async function togglePlayback() {
  try {
    if (engine.isRunning) {
      visualizer.stop();
      await engine.stop();
      setTransportUI(false);
      announce('Audio stopped');
    } else {
      const params = readRawParams();
      applySnapping(params);
      await engine.start(params);
      visualizer.start(engine.getAnalysers());
      setTransportUI(true, engine.ctx ? engine.ctx.state : 'running', engine.engineMode);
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

// Desktop Keyboard Shortcuts
document.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (e.code === 'Space') {
    e.preventDefault();
    togglePlayback();
  } else if (e.key === '[') {
    jumpCarrierStep(-1);
  } else if (e.key === ']') {
    jumpCarrierStep(1);
  } else if (e.key >= '1' && e.key <= '4') {
    applyPresetButton(presetButtons[Number(e.key) - 1]);
  } else if (e.key === 'h' || e.key === 'H') {
    setHeadphonesMode();
  } else if (e.key === 's' || e.key === 'S') {
    setSpeakersMode();
  }
});

// Clean mobile interruption & page lifecycle handling
document.addEventListener('visibilitychange', () => {
  if (document.hidden && engine.isRunning) {
    visualizer.stop();
  } else if (!document.hidden && engine.isRunning) {
    if (engine.ctx && (engine.ctx.state === 'suspended' || engine.ctx.state === 'interrupted')) {
      engine.ctx.resume().catch(() => {});
    }
    visualizer.start(engine.getAnalysers());
  }
});

window.addEventListener('pagehide', () => {
  if (engine.isRunning) {
    engine.stop();
  }
});

window.__waveformEngine = engine;

// Register Service Worker
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}

// Initial render
handleParamChange();
