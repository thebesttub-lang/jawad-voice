import type { TranscriptSegment, VadSegment } from './types';

function pad2(n: number): string {
  return String(Math.floor(Math.max(0, n))).padStart(2, '0');
}

function pad3(n: number): string {
  return String(Math.floor(Math.max(0, n))).padStart(3, '0');
}

export function formatDurationHms(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  return `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
}

export function formatDurationMs(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const tenths = Math.floor((safe % 1) * 10);
  return `${pad2(m)}:${pad2(s)}.${tenths}`;
}

export function formatTimecodeSrt(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe - Math.floor(safe)) * 1000);
  const carryS = ms >= 1000 ? 1 : 0;
  return `${pad2(h)}:${pad2(m)}:${pad2(s + carryS)},${pad3(ms % 1000)}`;
}

export function formatTimecodeVtt(seconds: number): string {
  return formatTimecodeSrt(seconds).replace(',', '.');
}

export function exportToTxt(segments: TranscriptSegment[]): string {
  return segments
    .filter((s) => s.text.trim().length > 0)
    .map((s) => `[${formatDurationHms(s.startSec)} - ${formatDurationHms(s.endSec)}] ${s.text.trim()}`)
    .join('\n');
}

export function exportToSrt(segments: TranscriptSegment[]): string {
  return segments
    .filter((s) => s.text.trim().length > 0)
    .map(
      (s, idx) =>
        `${idx + 1}\n${formatTimecodeSrt(s.startSec)} --> ${formatTimecodeSrt(Math.max(s.endSec, s.startSec + 0.1))}\n${s.text.trim()}\n`
    )
    .join('\n');
}

export function exportToVtt(segments: TranscriptSegment[]): string {
  const body = segments
    .filter((s) => s.text.trim().length > 0)
    .map(
      (s, idx) =>
        `${idx + 1}\n${formatTimecodeVtt(s.startSec)} --> ${formatTimecodeVtt(Math.max(s.endSec, s.startSec + 0.1))}\n${s.text.trim()}\n`
    )
    .join('\n');
  return `WEBVTT\n\n${body}`;
}

export function createEditableSegmentsFromVad(vadSegments: VadSegment[]): TranscriptSegment[] {
  const speech = vadSegments.filter((s) => s.type === 'speech' && s.endSec - s.startSec >= 0.25);
  return speech.map((seg, idx) => ({
    id: `vad-${idx + 1}-${Math.round(seg.startSec * 1000)}`,
    startSec: seg.startSec,
    endSec: seg.endSec,
    text: '',
    isEstimated: true,
  }));
}

/**
 * Keeps Arabic letters, digits, underscores, hyphens, and spaces safely while removing forbidden Windows filename chars.
 */
export function sanitizeArabicFilename(name: string, fallback = 'recording'): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  if (!cleaned || cleaned === '.' || cleaned === '..') return fallback;
  return cleaned;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function formatDb(db: number): string {
  if (!Number.isFinite(db) || db <= -90) return '-∞ dB';
  return `${db > 0 ? '+' : ''}${db.toFixed(1)} dB`;
}
