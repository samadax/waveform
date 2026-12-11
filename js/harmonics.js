/**
 * Exact Octave & Harmonic Carrier Matching Engine
 * Ensures carrier frequency jumps cleanly between exact mathematical matches
 * (powers of 2 octaves or low-prime harmonic multiples) of the target beat frequency,
 * bounded to the active Hardware Range Profile.
 */

export const HARDWARE_PROFILES = {
  studio: {
    id: 'studio',
    label: 'Studio / Full-Range',
    shortLabel: 'Full-Range',
    minHz: 50,
    maxHz: 650,
    hpfHz: 24,
    lpfHz: 2800,
    defaultStereoWidth: 1.0,
    defaultLowBoost: 1.0,
    defaultOctWarmth: 0.0,
    description: '50–650 Hz · Deep bass headphones & monitors',
  },
  earbuds: {
    id: 'earbuds',
    label: 'Standard Earbuds',
    shortLabel: 'Earbuds',
    minHz: 110,
    maxHz: 650,
    hpfHz: 90,
    lpfHz: 2400,
    defaultStereoWidth: 1.0,
    defaultLowBoost: 1.0,
    defaultOctWarmth: 0.04,
    description: '110–650 Hz · Protects compact drivers from sub-bass buzz',
  },
  phone: {
    id: 'phone',
    label: 'Phone / Small Speakers',
    shortLabel: 'Phone Speaker',
    minHz: 210,
    maxHz: 650,
    hpfHz: 185,
    lpfHz: 2200,
    defaultStereoWidth: 0.0,
    defaultLowBoost: 1.0,
    defaultOctWarmth: 0.08,
    description: '210–650 Hz · Clean limited-range passband, zero speaker rattle',
  },
};

function isPowerOfTwo(n) {
  return n > 0 && (n & (n - 1)) === 0;
}

function describeMultiplier(m) {
  if (isPowerOfTwo(m)) {
    const exp = Math.round(Math.log2(m));
    return `×${m} (2^${exp} Octave)`;
  }
  // Factor out powers of 2 to show clean prime base (e.g. 3·2^3, 5·2^2)
  let base = m;
  let exp = 0;
  while (base % 2 === 0) {
    base /= 2;
    exp++;
  }
  if (exp > 0) {
    return `×${m} (${base}·2^${exp} Harmonic)`;
  }
  return `×${m} (Prime Harmonic)`;
}

/**
 * Generate sorted list of exact carrier matches for a given beat frequency
 * within [minHz, maxHz].
 * @param {number} beatHz - Target entrainment beat frequency (Hz)
 * @param {'octave'|'harmonic'|'free'} lockMode
 * @param {number} minHz
 * @param {number} maxHz
 * @returns {Array<{freq: number, mult: number, label: string, isOctave: boolean}>}
 */
export function getCarrierMatches(beatHz, lockMode = 'octave', minHz = 50, maxHz = 650) {
  const safeBeat = Math.max(0.5, Number(beatHz) || 7.83);
  const candidates = new Map();

  // Always generate pure powers of 2 (exact octaves: 2^1 .. 2^10)
  for (let exp = 1; exp <= 10; exp++) {
    const mult = 1 << exp;
    const freq = Number((safeBeat * mult).toFixed(2));
    if (freq >= minHz && freq <= maxHz) {
      candidates.set(mult, {
        freq,
        mult,
        label: describeMultiplier(mult),
        isOctave: true,
      });
    }
  }

  // In 'harmonic' mode, also add clean low-prime harmonic multiples (3, 5, 7 × 2^k)
  if (lockMode === 'harmonic') {
    const primeBases = [3, 5, 7];
    for (const prime of primeBases) {
      for (let exp = 0; exp <= 8; exp++) {
        const mult = prime * (1 << exp);
        if (candidates.has(mult)) continue;
        const freq = Number((safeBeat * mult).toFixed(2));
        if (freq >= minHz && freq <= maxHz) {
          candidates.set(mult, {
            freq,
            mult,
            label: describeMultiplier(mult),
            isOctave: false,
          });
        }
      }
    }
  }

  const sorted = Array.from(candidates.values()).sort((a, b) => a.freq - b.freq);

  // Fallback if beatHz is extreme and no pure octave lands in [minHz, maxHz]:
  // pick the closest integer multiple inside [minHz, maxHz]
  if (sorted.length === 0) {
    const minMult = Math.max(2, Math.ceil(minHz / safeBeat));
    const maxMult = Math.max(minMult, Math.floor(maxHz / safeBeat));
    for (let mult = minMult; mult <= Math.min(maxMult, minMult + 8); mult++) {
      const freq = Number((safeBeat * mult).toFixed(2));
      if (freq >= minHz && freq <= maxHz) {
        sorted.push({
          freq,
          mult,
          label: describeMultiplier(mult),
          isOctave: isPowerOfTwo(mult),
        });
      }
    }
  }

  return sorted;
}

/**
 * Snap a desired carrier frequency to the nearest exact match in matches[].
 */
export function snapCarrier(targetCarrier, beatHz, lockMode, minHz, maxHz) {
  const clamped = Math.min(maxHz, Math.max(minHz, Number(targetCarrier) || minHz));
  if (lockMode === 'free') {
    return {
      freq: Number(clamped.toFixed(2)),
      mult: null,
      label: 'Free Tuning',
      isOctave: false,
      index: -1,
      matches: [],
    };
  }

  const matches = getCarrierMatches(beatHz, lockMode, minHz, maxHz);
  if (matches.length === 0) {
    return {
      freq: Number(clamped.toFixed(2)),
      mult: null,
      label: 'In-Range',
      isOctave: false,
      index: -1,
      matches: [],
    };
  }

  // Compare in log-frequency space (musical pitch distance) so octave jumps feel natural
  let bestIdx = 0;
  let bestDist = Infinity;
  const logTarget = Math.log2(clamped);
  for (let i = 0; i < matches.length; i++) {
    const dist = Math.abs(Math.log2(matches[i].freq) - logTarget);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = i;
    }
  }

  return {
    ...matches[bestIdx],
    index: bestIdx,
    matches,
  };
}
