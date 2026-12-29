import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeAudioMetrics,
  applyAgc,
  applyLimiter,
  applyNoiseSuppression,
  calculatePeakDb,
  calculateRmsDb,
  detectClipping,
  detectSpeechSegmentsVad,
  encodeWav,
  estimateNoiseFloorDb,
  generateCalibrationSignal,
  parseWav,
  processAudioPipeline,
} from './dspEngine';
import { CLEAN_VOICE_SETTINGS, ORIGINAL_SETTINGS, PODCAST_STUDIO_SETTINGS } from './presets';

test('WAV encode/decode round-trip preserves 16-bit, 24-bit, and 32-bit float audio', () => {
  const sr = 48000;
  const input = new Float32Array(2400);
  for (let i = 0; i < input.length; i++) {
    input[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sr);
  }

  for (const depth of [16, 24, 32] as const) {
    const encoded = encodeWav(input, sr, depth);
    const decoded = parseWav(encoded);
    assert.equal(decoded.sampleRate, sr);
    assert.equal(decoded.channels, 1);
    assert.equal(decoded.bitDepth, depth);
    assert.equal(decoded.samples.length, input.length);
    const tol = depth === 16 ? 1e-3 : 1e-5;
    for (let i = 0; i < input.length; i += 37) {
      assert.ok(Math.abs(decoded.samples[i] - input[i]) < tol, `depth=${depth} mismatch at ${i}`);
    }
  }
});

test('parseWav rejects truncated or corrupt headers cleanly', () => {
  assert.throws(() => parseWav(new ArrayBuffer(12)), /WAV/);
  const garbage = new Uint8Array(64);
  garbage.fill(42);
  assert.throws(() => parseWav(garbage.buffer), /RIFF\/WAVE/);
});

test('clipping detection catches saturated peaks and leaves clean audio unflagged', () => {
  const clean = new Float32Array([0.1, -0.2, 0.5, -0.6]);
  assert.equal(detectClipping(clean).isClipping, false);

  const clipped = new Float32Array([0.2, 0.995, -0.998, 1.0, 0.3]);
  assert.equal(detectClipping(clipped).isClipping, true);
  assert.equal(detectClipping(clipped).clippedSamples, 3);
});

test('limiter strictly enforces ceiling dB', () => {
  const hot = new Float32Array(1000);
  for (let i = 0; i < hot.length; i++) hot[i] = 1.6 * Math.sin(i * 0.1);
  const limited = applyLimiter(hot, 48000, -1.0);
  assert.ok(calculatePeakDb(limited) <= -0.99, `peak=${calculatePeakDb(limited)}`);
});

test('noise suppression lowers noise floor on calibration signal without destroying speech', () => {
  const sr = 48000;
  const sig = generateCalibrationSignal(sr, 4);
  const beforeFloor = estimateNoiseFloorDb(sig, sr);
  const beforePeak = calculatePeakDb(sig);
  const cleaned = applyNoiseSuppression(sig, sr, 'medium');
  const afterFloor = estimateNoiseFloorDb(cleaned, sr);
  const afterPeak = calculatePeakDb(cleaned);

  assert.ok(afterFloor < beforeFloor - 4, `expected floor reduction: before=${beforeFloor}, after=${afterFloor}`);
  assert.ok(Math.abs(afterPeak - beforePeak) < 6, `speech peak shifted too far: before=${beforePeak}, after=${afterPeak}`);
});

test('AGC boosts quiet signal smoothly without exceeding peak protection', () => {
  const sr = 48000;
  const quiet = generateCalibrationSignal(sr, 3).map((v) => v * 0.25);
  const beforeRms = calculateRmsDb(quiet);
  const leveled = applyAgc(quiet, sr, -18, 12);
  const afterRms = calculateRmsDb(leveled);

  assert.ok(afterRms > beforeRms + 2, `AGC did not lift quiet audio: before=${beforeRms}, after=${afterRms}`);
  assert.ok(calculatePeakDb(leveled) <= -0.9, `AGC exceeded ceiling: ${calculatePeakDb(leveled)}`);
});

test('processAudioPipeline is strictly non-destructive and handles all 3 modes', () => {
  const sr = 48000;
  const original = generateCalibrationSignal(sr, 3);
  const snapshot = new Float32Array(original);

  const outOriginal = processAudioPipeline(original, sr, ORIGINAL_SETTINGS);
  const outClean = processAudioPipeline(original, sr, CLEAN_VOICE_SETTINGS);
  const outPodcast = processAudioPipeline(original, sr, PODCAST_STUDIO_SETTINGS);

  assert.deepEqual(original, snapshot, 'original buffer must never be mutated');
  assert.deepEqual(outOriginal, snapshot);
  assert.notDeepEqual(outClean, snapshot);
  assert.notDeepEqual(outPodcast, outClean);

  const metricsPodcast = analyzeAudioMetrics(outPodcast, sr);
  assert.ok(metricsPodcast.peakDb <= -0.95);
  assert.ok(Number.isFinite(metricsPodcast.estimatedLufs));
});

test('VAD accurately detects alternating speech and silence phrases', () => {
  const sr = 16000;
  const sig = generateCalibrationSignal(sr, 6);
  const segs = detectSpeechSegmentsVad(sig, sr, 50, -34, 0.35);
  const speech = segs.filter((s) => s.type === 'speech');
  const silence = segs.filter((s) => s.type === 'silence');
  assert.ok(speech.length >= 2, `expected multiple speech phrases, got ${speech.length}`);
  assert.ok(silence.length >= 2, `expected multiple silence gaps, got ${silence.length}`);
});
