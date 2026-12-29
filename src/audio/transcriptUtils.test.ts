import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exportToSrt,
  exportToTxt,
  exportToVtt,
  formatBytes,
  formatDurationHms,
  formatTimecodeSrt,
  formatTimecodeVtt,
  sanitizeArabicFilename,
} from './transcriptUtils';

test('timecode formatters output valid HMS, SRT, and VTT timestamps', () => {
  assert.equal(formatDurationHms(3661), '01:01:01');
  assert.equal(formatTimecodeSrt(65.432), '00:01:05,432');
  assert.equal(formatTimecodeVtt(65.432), '00:01:05.432');
});

test('exporters format Arabic and Darija transcripts accurately without mutating text', () => {
  const segments = [
    { id: '1', startSec: 0, endSec: 2.5, text: 'السلام عليكم، هاد التجربة بالدارجة المغربية.' },
    { id: '2', startSec: 3.0, endSec: 5.2, text: 'مرحباً بكم في استوديو جواد للصوت.' },
  ];
  const srt = exportToSrt(segments);
  assert.ok(srt.includes('00:00:00,000 --> 00:00:02,500'));
  assert.ok(srt.includes('بالدارجة المغربية'));

  const vtt = exportToVtt(segments);
  assert.ok(vtt.startsWith('WEBVTT\n\n'));
  assert.ok(vtt.includes('00:00:03.000 --> 00:00:05.200'));

  const txt = exportToTxt(segments);
  assert.ok(txt.includes('[00:00:00 - 00:00:02]'));
});

test('Arabic filename sanitizer keeps Arabic characters and strips Windows illegal characters', () => {
  assert.equal(sanitizeArabicFilename('تسجيل: وثائقي/المغرب?*'), 'تسجيل وثائقيالمغرب');
  assert.equal(sanitizeArabicFilename('   '), 'recording');
});

test('formatBytes formats human-readable sizes', () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.00 MB');
});
