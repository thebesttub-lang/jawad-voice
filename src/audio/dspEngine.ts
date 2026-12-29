import type { AudioMetrics, NoiseSuppressionLevel, ProcessingSettings, VadSegment, WavBitDepth } from './types';

const EPS = 1e-12;

export function linearToDb(value: number): number {
  const abs = Math.max(Math.abs(value), EPS);
  return 20 * Math.log10(abs);
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function calculatePeakLinear(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const a = Math.abs(samples[i]);
    if (a > peak) peak = a;
  }
  return peak;
}

export function calculatePeakDb(samples: Float32Array): number {
  if (samples.length === 0) return -120;
  return clamp(linearToDb(calculatePeakLinear(samples)), -120, 6);
}

export function calculateRmsLinear(samples: Float32Array): number {
  if (samples.length === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i++) {
    sumSq += samples[i] * samples[i];
  }
  return Math.sqrt(sumSq / samples.length);
}

export function calculateRmsDb(samples: Float32Array): number {
  if (samples.length === 0) return -120;
  return clamp(linearToDb(calculateRmsLinear(samples)), -120, 6);
}

export function detectClipping(samples: Float32Array, threshold = 0.99): { clippedSamples: number; isClipping: boolean } {
  let clippedSamples = 0;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= threshold) clippedSamples++;
  }
  return {
    clippedSamples,
    isClipping: clippedSamples >= 3,
  };
}

/**
 * 4x linear/cubic-interpolated true-peak estimator (dBTP approximation).
 */
export function estimateTruePeakDb(samples: Float32Array): number {
  if (samples.length === 0) return -120;
  let maxPeak = 0;
  for (let i = 0; i < samples.length; i++) {
    const s1 = samples[i];
    if (Math.abs(s1) > maxPeak) maxPeak = Math.abs(s1);
    if (i > 0 && i < samples.length - 2) {
      const s0 = samples[i - 1];
      const s2 = samples[i + 1];
      const s3 = samples[i + 2];
      // Catmull-Rom interpolation at t = 0.25, 0.5, 0.75
      for (let step = 1; step <= 3; step++) {
        const t = step * 0.25;
        const t2 = t * t;
        const t3 = t2 * t;
        const v =
          0.5 *
          (2 * s1 +
            (-s0 + s2) * t +
            (2 * s0 - 5 * s1 + 4 * s2 - s3) * t2 +
            (-s0 + 3 * s1 - 3 * s2 + s3) * t3);
        const av = Math.abs(v);
        if (av > maxPeak) maxPeak = av;
      }
    }
  }
  return clamp(linearToDb(maxPeak), -120, 6);
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function runBiquad(samples: Float32Array, coeffs: BiquadCoeffs): Float32Array {
  const out = new Float32Array(samples.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x0 = samples[i];
    const y0 = coeffs.b0 * x0 + coeffs.b1 * x1 + coeffs.b2 * x2 - coeffs.a1 * y1 - coeffs.a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

export function applyHighPassFilter(samples: Float32Array, sampleRate: number, cutoffHz: number, q = Math.SQRT1_2): Float32Array {
  if (samples.length === 0 || cutoffHz <= 0) return new Float32Array(samples);
  const clampedFreq = clamp(cutoffHz, 20, sampleRate * 0.45);
  const w0 = (2 * Math.PI * clampedFreq) / sampleRate;
  const cosw0 = Math.cos(w0);
  const sinw0 = Math.sin(w0);
  const alpha = sinw0 / (2 * q);
  const a0 = 1 + alpha;
  return runBiquad(samples, {
    b0: (1 + cosw0) / 2 / a0,
    b1: -(1 + cosw0) / a0,
    b2: (1 + cosw0) / 2 / a0,
    a1: (-2 * cosw0) / a0,
    a2: (1 - alpha) / a0,
  });
}

export function applyLowPassFilter(samples: Float32Array, sampleRate: number, cutoffHz: number, q = Math.SQRT1_2): Float32Array {
  if (samples.length === 0 || cutoffHz <= 0) return new Float32Array(samples);
  const clampedFreq = clamp(cutoffHz, 20, sampleRate * 0.45);
  const w0 = (2 * Math.PI * clampedFreq) / sampleRate;
  const cosw0 = Math.cos(w0);
  const sinw0 = Math.sin(w0);
  const alpha = sinw0 / (2 * q);
  const a0 = 1 + alpha;
  return runBiquad(samples, {
    b0: (1 - cosw0) / 2 / a0,
    b1: (1 - cosw0) / a0,
    b2: (1 - cosw0) / 2 / a0,
    a1: (-2 * cosw0) / a0,
    a2: (1 - alpha) / a0,
  });
}

export function applyPeakingEq(samples: Float32Array, sampleRate: number, freqHz: number, gainDb: number, q = 1.0): Float32Array {
  if (samples.length === 0 || Math.abs(gainDb) < 0.05) return new Float32Array(samples);
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * clamp(freqHz, 30, sampleRate * 0.45)) / sampleRate;
  const cosw0 = Math.cos(w0);
  const sinw0 = Math.sin(w0);
  const alpha = sinw0 / (2 * q);
  const a0 = 1 + alpha / A;
  return runBiquad(samples, {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cosw0) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cosw0) / a0,
    a2: (1 - alpha / A) / a0,
  });
}

export function applyShelfEq(
  samples: Float32Array,
  sampleRate: number,
  freqHz: number,
  gainDb: number,
  type: 'low' | 'high'
): Float32Array {
  if (samples.length === 0 || Math.abs(gainDb) < 0.05) return new Float32Array(samples);
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * clamp(freqHz, 30, sampleRate * 0.45)) / sampleRate;
  const cosw0 = Math.cos(w0);
  const sinw0 = Math.sin(w0);
  const alpha = (sinw0 / 2) * Math.SQRT2;
  const sqrtA2Alpha = 2 * Math.sqrt(A) * alpha;
  if (type === 'low') {
    const a0 = A + 1 + (A - 1) * cosw0 + sqrtA2Alpha;
    return runBiquad(samples, {
      b0: (A * (A + 1 - (A - 1) * cosw0 + sqrtA2Alpha)) / a0,
      b1: (2 * A * (A - 1 - (A + 1) * cosw0)) / a0,
      b2: (A * (A + 1 - (A - 1) * cosw0 - sqrtA2Alpha)) / a0,
      a1: (-2 * (A - 1 + (A + 1) * cosw0)) / a0,
      a2: (A + 1 + (A - 1) * cosw0 - sqrtA2Alpha) / a0,
    });
  }
  const a0 = A + 1 - (A - 1) * cosw0 + sqrtA2Alpha;
  return runBiquad(samples, {
    b0: (A * (A + 1 + (A - 1) * cosw0 + sqrtA2Alpha)) / a0,
    b1: (-2 * A * (A - 1 + (A + 1) * cosw0)) / a0,
    b2: (A * (A + 1 + (A - 1) * cosw0 - sqrtA2Alpha)) / a0,
    a1: (2 * (A - 1 - (A + 1) * cosw0)) / a0,
    a2: (A + 1 - (A - 1) * cosw0 - sqrtA2Alpha) / a0,
  });
}

/**
 * Estimates integrated loudness using simplified BS.1770 K-weighting
 * (HPF at 60 Hz + +4 dB high-shelf at 1500 Hz) with absolute -70 LUFS gate.
 */
export function estimateLoudnessLufs(samples: Float32Array, sampleRate: number): number {
  if (samples.length === 0) return -70;
  let weighted = applyHighPassFilter(samples, sampleRate, 60, 0.707);
  weighted = applyShelfEq(weighted, sampleRate, 1500, 4.0, 'high');
  const blockSize = Math.max(1, Math.floor(sampleRate * 0.4));
  const hop = Math.max(1, Math.floor(blockSize * 0.25));
  const powers: number[] = [];

  for (let start = 0; start < weighted.length; start += hop) {
    const end = Math.min(weighted.length, start + blockSize);
    if (end - start < Math.min(blockSize, 256)) continue;
    let sumSq = 0;
    for (let i = start; i < end; i++) sumSq += weighted[i] * weighted[i];
    const meanSq = sumSq / (end - start);
    const lufs = -0.691 + 10 * Math.log10(Math.max(meanSq, EPS));
    if (lufs > -70) powers.push(meanSq);
  }

  if (powers.length === 0) {
    const ms = Math.max(calculateRmsLinear(weighted) ** 2, EPS);
    return clamp(-0.691 + 10 * Math.log10(ms), -70, 0);
  }

  const avgAbs = powers.reduce((a, b) => a + b, 0) / powers.length;
  const relGateLufs = -0.691 + 10 * Math.log10(Math.max(avgAbs, EPS)) - 10;
  const gated = powers.filter((p) => -0.691 + 10 * Math.log10(Math.max(p, EPS)) >= relGateLufs);
  const finalPowers = gated.length > 0 ? gated : powers;
  const finalMean = finalPowers.reduce((a, b) => a + b, 0) / finalPowers.length;
  return clamp(-0.691 + 10 * Math.log10(Math.max(finalMean, EPS)), -70, 0);
}

/**
 * Estimates background noise floor from the 15th percentile of short frame RMS levels.
 */
export function estimateNoiseFloorDb(samples: Float32Array, sampleRate: number): number {
  if (samples.length === 0) return -90;
  const frameLen = Math.max(128, Math.floor(sampleRate * 0.025));
  const frameDbs: number[] = [];
  for (let i = 0; i + frameLen <= samples.length; i += frameLen) {
    let sumSq = 0;
    for (let j = i; j < i + frameLen; j++) sumSq += samples[j] * samples[j];
    const rms = Math.sqrt(sumSq / frameLen);
    frameDbs.push(clamp(linearToDb(rms), -100, 0));
  }
  if (frameDbs.length === 0) return clamp(calculateRmsDb(samples), -100, 0);
  frameDbs.sort((a, b) => a - b);
  const idx = Math.floor(frameDbs.length * 0.15);
  return frameDbs[idx];
}

export function analyzeAudioMetrics(samples: Float32Array, sampleRate: number, channels = 1): AudioMetrics {
  const durationSec = samples.length / Math.max(sampleRate, 1);
  const peakDb = calculatePeakDb(samples);
  const truePeakDb = estimateTruePeakDb(samples);
  const rmsDb = calculateRmsDb(samples);
  const estimatedLufs = estimateLoudnessLufs(samples, sampleRate);
  const noiseFloorDb = estimateNoiseFloorDb(samples, sampleRate);
  const snrEstimateDb = Math.max(0, rmsDb - noiseFloorDb);
  const crestFactorDb = Math.max(0, peakDb - rmsDb);
  const { clippedSamples, isClipping } = detectClipping(samples);

  return {
    durationSec,
    sampleRate,
    channels,
    peakDb,
    truePeakDb,
    rmsDb,
    estimatedLufs,
    noiseFloorDb,
    snrEstimateDb,
    crestFactorDb,
    clippedSamples,
    isClipping,
    isTooQuiet: peakDb < -26 && samples.length > 0,
    isTooLoud: peakDb > -1.0 || isClipping,
  };
}

/**
 * Adaptive soft-knee noise suppression preserving speech consonants & transients.
 * Estimates noise floor per recording and attenuates sub-threshold frames smoothly
 * while attenuating out-of-band rumble/hiss proportionally to the suppression level.
 */
export function applyNoiseSuppression(
  samples: Float32Array,
  sampleRate: number,
  level: NoiseSuppressionLevel
): Float32Array {
  if (samples.length === 0 || level === 'off') return new Float32Array(samples);

  const configMap: Record<Exclude<NoiseSuppressionLevel, 'off'>, { marginDb: number; reductionDb: number; lpHz: number }> = {
    low: { marginDb: 5, reductionDb: 9, lpHz: 14500 },
    medium: { marginDb: 8, reductionDb: 15, lpHz: 12000 },
    high: { marginDb: 11, reductionDb: 22, lpHz: 9800 },
  };
  const cfg = configMap[level];

  // Remove DC/sub-rumble before estimating floor
  let work = applyHighPassFilter(samples, sampleRate, 65, 0.707);
  const floorDb = estimateNoiseFloorDb(work, sampleRate);
  const threshDb = clamp(floorDb + cfg.marginDb, -62, -28);
  const kneeDb = 6;
  const maxAtten = dbToLinear(-cfg.reductionDb);

  const out = new Float32Array(work.length);
  const frameLen = Math.max(64, Math.floor(sampleRate * 0.015));
  const attackCoeff = Math.exp(-1 / (sampleRate * 0.004));
  const releaseCoeff = Math.exp(-1 / (sampleRate * 0.085));
  let smoothGain = 1.0;

  for (let start = 0; start < work.length; start += frameLen) {
    const end = Math.min(work.length, start + frameLen);
    let sumSq = 0;
    for (let i = start; i < end; i++) sumSq += work[i] * work[i];
    const frameDb = linearToDb(Math.sqrt(sumSq / (end - start)));

    let targetGain = 1.0;
    if (frameDb < threshDb - kneeDb * 0.5) {
      targetGain = maxAtten;
    } else if (frameDb < threshDb + kneeDb * 0.5) {
      const ratio = (frameDb - (threshDb - kneeDb * 0.5)) / kneeDb;
      targetGain = maxAtten + (1 - maxAtten) * ratio;
    }

    for (let i = start; i < end; i++) {
      const coeff = targetGain > smoothGain ? attackCoeff : releaseCoeff;
      smoothGain = coeff * smoothGain + (1 - coeff) * targetGain;
      out[i] = work[i] * smoothGain;
    }
  }

  return applyLowPassFilter(out, sampleRate, cfg.lpHz, 0.6);
}

export function applyNoiseGate(
  samples: Float32Array,
  sampleRate: number,
  thresholdDb: number,
  attackMs: number,
  releaseMs: number
): Float32Array {
  if (samples.length === 0) return new Float32Array(samples);
  const out = new Float32Array(samples.length);
  const threshold = dbToLinear(thresholdDb);
  const envAttack = Math.exp(-1 / Math.max(1, sampleRate * 0.003));
  const envRelease = Math.exp(-1 / Math.max(1, sampleRate * 0.04));
  const gateAttack = Math.exp(-1 / Math.max(1, sampleRate * (attackMs / 1000)));
  const gateRelease = Math.exp(-1 / Math.max(1, sampleRate * (releaseMs / 1000)));
  const floorGain = dbToLinear(-36);

  let env = 0;
  let gain = 1;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    env = abs > env ? envAttack * env + (1 - envAttack) * abs : envRelease * env + (1 - envRelease) * abs;
    const target = env >= threshold ? 1 : floorGain;
    gain = target > gain ? gateAttack * gain + (1 - gateAttack) * target : gateRelease * gain + (1 - gateRelease) * target;
    out[i] = samples[i] * gain;
  }
  return out;
}

export function applyAgc(
  samples: Float32Array,
  sampleRate: number,
  targetDb = -18,
  maxGainDb = 12,
  attackMs = 25,
  releaseMs = 220
): Float32Array {
  if (samples.length === 0) return new Float32Array(samples);
  const out = new Float32Array(samples.length);
  const floorDb = estimateNoiseFloorDb(samples, sampleRate);
  const activeGateDb = Math.max(floorDb + 6, -50);
  const attackCoeff = Math.exp(-1 / Math.max(1, sampleRate * (attackMs / 1000)));
  const releaseCoeff = Math.exp(-1 / Math.max(1, sampleRate * (releaseMs / 1000)));

  const frameLen = Math.max(128, Math.floor(sampleRate * 0.02));
  let currentGainDb = 0;

  for (let start = 0; start < samples.length; start += frameLen) {
    const end = Math.min(samples.length, start + frameLen);
    let sumSq = 0;
    for (let i = start; i < end; i++) sumSq += samples[i] * samples[i];
    const frameDb = linearToDb(Math.sqrt(sumSq / (end - start)));

    // Never boost background noise floor when nobody is speaking
    let desiredGainDb = currentGainDb;
    if (frameDb > activeGateDb) {
      desiredGainDb = clamp(targetDb - frameDb, -14, maxGainDb);
    } else {
      desiredGainDb = clamp(currentGainDb * 0.96, -14, maxGainDb);
    }

    for (let i = start; i < end; i++) {
      const coeff = desiredGainDb < currentGainDb ? attackCoeff : releaseCoeff;
      currentGainDb = coeff * currentGainDb + (1 - coeff) * desiredGainDb;
      const g = dbToLinear(currentGainDb);
      // Built-in peak protection at -1 dBFS
      out[i] = clamp(samples[i] * g, -0.89, 0.89);
    }
  }
  return out;
}

export function applyCompressor(
  samples: Float32Array,
  sampleRate: number,
  thresholdDb: number,
  ratio: number,
  attackMs: number,
  releaseMs: number,
  makeupDb = 0
): Float32Array {
  if (samples.length === 0 || ratio <= 1) return new Float32Array(samples);
  const out = new Float32Array(samples.length);
  const attackCoeff = Math.exp(-1 / Math.max(1, sampleRate * (attackMs / 1000)));
  const releaseCoeff = Math.exp(-1 / Math.max(1, sampleRate * (releaseMs / 1000)));
  const makeup = dbToLinear(makeupDb);
  let gainReductionDb = 0;

  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    const inputDb = linearToDb(abs);
    let targetGrDb = 0;
    if (inputDb > thresholdDb) {
      const excess = inputDb - thresholdDb;
      targetGrDb = excess * (1 - 1 / ratio);
    }
    const coeff = targetGrDb > gainReductionDb ? attackCoeff : releaseCoeff;
    gainReductionDb = coeff * gainReductionDb + (1 - coeff) * targetGrDb;
    out[i] = samples[i] * dbToLinear(-gainReductionDb) * makeup;
  }
  return out;
}

export function applyDeEsser(
  samples: Float32Array,
  sampleRate: number,
  centerFreqHz = 6200,
  thresholdDb = -24,
  reductionDb = 6
): Float32Array {
  if (samples.length === 0 || reductionDb <= 0) return new Float32Array(samples);
  const sibilanceBand = applyHighPassFilter(samples, sampleRate, Math.max(3000, centerFreqHz - 1800), 1.0);
  const out = new Float32Array(samples.length);
  const thresh = dbToLinear(thresholdDb);
  const attack = Math.exp(-1 / Math.max(1, sampleRate * 0.002));
  const release = Math.exp(-1 / Math.max(1, sampleRate * 0.035));
  let env = 0;
  let grDb = 0;

  for (let i = 0; i < samples.length; i++) {
    const s = Math.abs(sibilanceBand[i]);
    env = s > env ? attack * env + (1 - attack) * s : release * env + (1 - release) * s;
    const targetGr = env > thresh ? clamp(linearToDb(env / thresh) * 0.65, 0, reductionDb) : 0;
    grDb = targetGr > grDb ? attack * grDb + (1 - attack) * targetGr : release * grDb + (1 - release) * targetGr;
    const mix = 1 - dbToLinear(-grDb);
    out[i] = samples[i] - sibilanceBand[i] * mix * 0.75;
  }
  return out;
}

export function applyLimiter(samples: Float32Array, sampleRate: number, ceilingDb = -1.0): Float32Array {
  if (samples.length === 0) return new Float32Array(samples);
  const out = new Float32Array(samples.length);
  const ceiling = dbToLinear(ceilingDb);
  const release = Math.exp(-1 / Math.max(1, sampleRate * 0.06));
  let gain = 1.0;

  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const abs = Math.abs(x);
    const needed = abs > ceiling ? ceiling / abs : 1.0;
    if (needed < gain) {
      gain = needed;
    } else {
      gain = release * gain + (1 - release) * Math.min(needed, 1.0);
    }
    out[i] = clamp(x * gain, -ceiling, ceiling);
  }
  return out;
}

export function normalizeLoudness(
  samples: Float32Array,
  sampleRate: number,
  targetLufs = -16,
  ceilingDb = -1.0
): Float32Array {
  if (samples.length === 0) return new Float32Array(samples);
  const currentLufs = estimateLoudnessLufs(samples, sampleRate);
  if (currentLufs <= -65) return new Float32Array(samples);
  const neededDb = clamp(targetLufs - currentLufs, -18, 18);
  const gained = new Float32Array(samples.length);
  const factor = dbToLinear(neededDb);
  for (let i = 0; i < samples.length; i++) {
    gained[i] = samples[i] * factor;
  }
  return applyLimiter(gained, sampleRate, ceilingDb);
}

/**
 * Non-destructive master processing pipeline.
 * Always allocates a new Float32Array; never mutates the original buffer.
 */
export function processAudioPipeline(
  originalSamples: Float32Array,
  sampleRate: number,
  settings: ProcessingSettings
): Float32Array {
  if (originalSamples.length === 0) return new Float32Array(0);
  if (settings.mode === 'original') {
    return new Float32Array(originalSamples);
  }

  let buf: Float32Array = new Float32Array(originalSamples);

  // Manual input gain
  if (Math.abs(settings.manualGainDb) > 0.05) {
    const g = dbToLinear(settings.manualGainDb);
    for (let i = 0; i < buf.length; i++) buf[i] *= g;
  }

  // High-pass filter (rumble removal)
  if (settings.highPassEnabled) {
    buf = applyHighPassFilter(buf, sampleRate, settings.highPassFreqHz, 0.707);
  }

  // Noise suppression
  if (settings.noiseSuppression !== 'off') {
    buf = applyNoiseSuppression(buf, sampleRate, settings.noiseSuppression);
  }

  // Noise gate
  if (settings.noiseGateEnabled) {
    buf = applyNoiseGate(
      buf,
      sampleRate,
      settings.noiseGateThresholdDb,
      settings.noiseGateAttackMs,
      settings.noiseGateReleaseMs
    );
  }

  // AGC
  if (settings.agcEnabled) {
    buf = applyAgc(buf, sampleRate, settings.agcTargetDb, settings.agcMaxGainDb);
  }

  // Podcast-grade shaping chain
  if (settings.mode === 'podcast_studio') {
    buf = applyShelfEq(buf, sampleRate, 170, settings.eqWarmthDb, 'low');
    buf = applyPeakingEq(buf, sampleRate, 3200, settings.eqPresenceDb, 1.1);
    buf = applyShelfEq(buf, sampleRate, 8500, settings.eqAirDb, 'high');

    if (settings.deEsserEnabled) {
      buf = applyDeEsser(buf, sampleRate, settings.deEsserFreqHz, -25, settings.deEsserReductionDb);
    }

    if (settings.compressorEnabled) {
      buf = applyCompressor(
        buf,
        sampleRate,
        settings.compressorThresholdDb,
        settings.compressorRatio,
        settings.compressorAttackMs,
        settings.compressorReleaseMs,
        2.0
      );
    }

    if (settings.loudnessNormalizeEnabled) {
      buf = normalizeLoudness(buf, sampleRate, settings.targetLufs, settings.limiterCeilingDb);
    }
  }

  // Final protective limiter
  if (settings.limiterEnabled) {
    buf = applyLimiter(buf, sampleRate, settings.limiterCeilingDb);
  }

  return buf;
}

/**
 * Local energy-based VAD / silence segment detector.
 */
export function detectSpeechSegmentsVad(
  samples: Float32Array,
  sampleRate: number,
  frameMs = 50,
  thresholdDb = -38,
  minSilenceSec = 0.45
): VadSegment[] {
  if (samples.length === 0) return [];
  const frameLen = Math.max(128, Math.floor((sampleRate * frameMs) / 1000));
  const labels: Array<{ start: number; end: number; speech: boolean; db: number }> = [];

  for (let i = 0; i < samples.length; i += frameLen) {
    const end = Math.min(samples.length, i + frameLen);
    let sumSq = 0;
    for (let j = i; j < end; j++) sumSq += samples[j] * samples[j];
    const db = clamp(linearToDb(Math.sqrt(sumSq / (end - i))), -100, 0);
    labels.push({
      start: i / sampleRate,
      end: end / sampleRate,
      speech: db >= thresholdDb,
      db,
    });
  }

  if (labels.length === 0) return [];
  const merged: VadSegment[] = [];
  let current: VadSegment = {
    startSec: labels[0].start,
    endSec: labels[0].end,
    type: labels[0].speech ? 'speech' : 'silence',
    avgDb: labels[0].db,
  };
  let count = 1;

  for (let i = 1; i < labels.length; i++) {
    const type: 'speech' | 'silence' = labels[i].speech ? 'speech' : 'silence';
    if (type === current.type) {
      current.endSec = labels[i].end;
      current.avgDb = (current.avgDb * count + labels[i].db) / (count + 1);
      count++;
    } else {
      merged.push(current);
      current = { startSec: labels[i].start, endSec: labels[i].end, type, avgDb: labels[i].db };
      count = 1;
    }
  }
  merged.push(current);

  // Merge tiny silence dips shorter than minSilenceSec inside speech
  const cleaned: VadSegment[] = [];
  for (const seg of merged) {
    const dur = seg.endSec - seg.startSec;
    if (
      seg.type === 'silence' &&
      dur < minSilenceSec &&
      cleaned.length > 0 &&
      cleaned[cleaned.length - 1].type === 'speech'
    ) {
      cleaned[cleaned.length - 1].endSec = seg.endSec;
    } else if (
      cleaned.length > 0 &&
      cleaned[cleaned.length - 1].type === seg.type
    ) {
      cleaned[cleaned.length - 1].endSec = seg.endSec;
    } else {
      cleaned.push({ ...seg });
    }
  }
  return cleaned;
}

/**
 * Generates a clearly labeled synthetic calibration audio signal (speech-formant tone + low noise floor)
 * strictly for DSP pipeline verification when no hardware microphone is available.
 */
export function generateCalibrationSignal(sampleRate = 48000, durationSec = 6): Float32Array {
  const length = Math.floor(sampleRate * durationSec);
  const out = new Float32Array(length);
  // Deterministic PRNG for repeatable calibration & unit tests
  let seed = 13379;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    // Alternating speech-like bursts and pauses so VAD, Gate, and Noise Suppression are visibly measurable
    const phraseEnvelope =
      (t > 0.4 && t < 1.9) || (t > 2.6 && t < 4.1) || (t > 4.6 && t < 5.6) ? 1.0 : 0.0;
    const mod = 0.5 + 0.5 * Math.sin(2 * Math.PI * 3.8 * t);
    const f0 = 148 + 18 * Math.sin(2 * Math.PI * 1.1 * t);
    const voiced =
      0.52 * Math.sin(2 * Math.PI * f0 * t) +
      0.28 * Math.sin(2 * Math.PI * f0 * 2 * t) +
      0.16 * Math.sin(2 * Math.PI * f0 * 3 * t) +
      0.08 * Math.sin(2 * Math.PI * 2400 * t);
    const noiseFloor = rand() * 0.014;
    out[i] = clamp(voiced * phraseEnvelope * (0.35 + 0.65 * mod) * 0.42 + noiseFloor, -0.95, 0.95);
  }
  return out;
}

/**
 * Encodes mono Float32Array into valid RIFF WAVE binary (PCM 16-bit, PCM 24-bit, or IEEE Float 32-bit).
 */
export function encodeWav(samples: Float32Array, sampleRate: number, bitDepth: WavBitDepth = 16): ArrayBuffer {
  const channels = 1;
  const bytesPerSample = bitDepth / 8;
  const dataSize = samples.length * channels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, bitDepth === 32 ? 3 : 1, true); // 3 = IEEE float, 1 = PCM
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * bytesPerSample, true);
  view.setUint16(32, channels * bytesPerSample, true);
  view.setUint16(34, bitDepth, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const s = clamp(samples[i], -1, 1);
    if (bitDepth === 16) {
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    } else if (bitDepth === 24) {
      const val = Math.round(s < 0 ? s * 0x800000 : s * 0x7fffff);
      view.setUint8(offset, val & 0xff);
      view.setUint8(offset + 1, (val >> 8) & 0xff);
      view.setUint8(offset + 2, (val >> 16) & 0xff);
      offset += 3;
    } else {
      view.setFloat32(offset, s, true);
      offset += 4;
    }
  }
  return buffer;
}

/**
 * Decodes PCM 16/24-bit or IEEE Float 32-bit RIFF WAVE bytes into mono Float32Array.
 */
export function parseWav(buffer: ArrayBuffer): {
  samples: Float32Array;
  sampleRate: number;
  channels: number;
  bitDepth: WavBitDepth;
} {
  const view = new DataView(buffer);
  if (buffer.byteLength < 44) {
    throw new Error('ملف WAV غير مكتمل أو تالف (الحجم أقل من 44 بايت).');
  }
  const riff = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  const wave = String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11));
  if (riff !== 'RIFF' || wave !== 'WAVE') {
    throw new Error('صيغة الملف غير صالحة كملف RIFF/WAVE.');
  }

  let offset = 12;
  let audioFormat = 1;
  let channels = 1;
  let sampleRate = 48000;
  let bitDepth = 16;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= buffer.byteLength) {
    const chunkId = String.fromCharCode(
      view.getUint8(offset),
      view.getUint8(offset + 1),
      view.getUint8(offset + 2),
      view.getUint8(offset + 3)
    );
    const chunkSize = view.getUint32(offset + 4, true);
    if (chunkId === 'fmt ') {
      audioFormat = view.getUint16(offset + 8, true);
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bitDepth = view.getUint16(offset + 22, true);
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataSize = Math.min(chunkSize, buffer.byteLength - dataOffset);
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataOffset < 0 || dataSize <= 0) {
    throw new Error('لم يتم العثور على مقطع البيانات الصوتية داخل ملف WAV.');
  }
  if (audioFormat !== 1 && audioFormat !== 3) {
    throw new Error(`ترميز WAV غير مدعوم (${audioFormat}).`);
  }

  const bytesPerSample = bitDepth / 8;
  const frameSize = bytesPerSample * channels;
  const frameCount = Math.floor(dataSize / frameSize);
  const samples = new Float32Array(frameCount);

  for (let i = 0; i < frameCount; i++) {
    let monoSum = 0;
    for (let ch = 0; ch < channels; ch++) {
      const pos = dataOffset + i * frameSize + ch * bytesPerSample;
      let val = 0;
      if (audioFormat === 3 && bitDepth === 32) {
        val = view.getFloat32(pos, true);
      } else if (bitDepth === 16) {
        val = view.getInt16(pos, true) / 0x8000;
      } else if (bitDepth === 24) {
        let int24 = view.getUint8(pos) | (view.getUint8(pos + 1) << 8) | (view.getUint8(pos + 2) << 16);
        if (int24 & 0x800000) int24 |= ~0xffffff;
        val = int24 / 0x800000;
      } else {
        throw new Error(`عمق البت غير مدعوم (${bitDepth}-bit).`);
      }
      monoSum += val;
    }
    samples[i] = monoSum / channels;
  }

  return {
    samples,
    sampleRate,
    channels,
    bitDepth: (bitDepth === 24 ? 24 : bitDepth === 32 ? 32 : 16) as WavBitDepth,
  };
}
