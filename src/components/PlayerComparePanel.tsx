import React, { useState } from 'react';
import {
  Download,
  FastForward,
  Pause,
  Play,
  Repeat,
  Rewind,
  Volume2,
} from 'lucide-react';
import { formatDb, formatDurationMs } from '../audio/transcriptUtils';
import type { AudioMetrics, ExportFormat, PlaybackVersion, RecordingRecord, VadSegment } from '../audio/types';
import { WaveformCanvas } from './WaveformCanvas';

interface PlayerComparePanelProps {
  activeRecording: RecordingRecord | null;
  activeVersion: PlaybackVersion;
  currentSamples: Float32Array | null;
  vadSegments: VadSegment[];
  isPlaying: boolean;
  currentTimeSec: number;
  durationSec: number;
  volume: number;
  loop: boolean;
  metricsOriginal?: AudioMetrics;
  metricsCleaned?: AudioMetrics;
  metricsProcessed?: AudioMetrics;
  ffmpegAvailable: boolean;
  isExporting: boolean;
  onSelectVersion: (v: PlaybackVersion) => void;
  onTogglePlay: () => void;
  onSeekRatio: (ratio: number) => void;
  onSkip: (deltaSec: number) => void;
  onVolumeChange: (v: number) => void;
  onToggleLoop: () => void;
  onDownloadVersion: (format: ExportFormat) => void;
}

export const PlayerComparePanel: React.FC<PlayerComparePanelProps> = ({
  activeRecording,
  activeVersion,
  currentSamples,
  vadSegments,
  isPlaying,
  currentTimeSec,
  durationSec,
  volume,
  loop,
  metricsOriginal,
  metricsCleaned,
  metricsProcessed,
  ffmpegAvailable,
  isExporting,
  onSelectVersion,
  onTogglePlay,
  onSeekRatio,
  onSkip,
  onVolumeChange,
  onToggleLoop,
  onDownloadVersion,
}) => {
  const [downloadFormat, setDownloadFormat] = useState<ExportFormat>('wav24');
  const progress = durationSec > 0 ? Math.min(1, currentTimeSec / durationSec) : 0;

  const versions: Array<{ id: PlaybackVersion; label: string; keyHint: string; metrics?: AudioMetrics }> = [
    { id: 'original', label: 'الأصلية (Original)', keyHint: '1', metrics: metricsOriginal },
    { id: 'cleaned', label: 'المنظفة (Clean Voice)', keyHint: '2', metrics: metricsCleaned },
    { id: 'processed', label: 'المعالجة (Podcast Studio)', keyHint: '3', metrics: metricsProcessed },
  ];

  const activeMetrics =
    activeVersion === 'original'
      ? metricsOriginal
      : activeVersion === 'cleaned'
        ? metricsCleaned
        : metricsProcessed;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold text-[#eef2f6]">مشغل الصوت والمقارنة المتزامنة A/B/C</h1>
        <p className="mt-1 text-xs text-[#8b9bb0]">
          بدّل فوراً بين النسخة الأصلية والمنظفة والمعالجة عند نفس اللحظة الزمنية لسماع الفارق بدقة.
        </p>
      </div>

      {!activeRecording ? (
        <section className="rounded-xl border border-[#232e3b] bg-[#12171e] py-14 text-center px-6">
          <p className="text-sm text-[#97a5b6]">لم يتم اختيار أي تسجيل بعد.</p>
          <p className="mt-1 text-xs text-[#6e7e93]">
            افتح تسجيلاً من المكتبة أو سجّل مقطعاً جديداً أو أنشئ إشارة معايرة للمقارنة.
          </p>
        </section>
      ) : (
        <>
          <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#1d2733]">
              <div>
                <h2 className="text-base font-semibold text-[#eef2f6]">{activeRecording.title}</h2>
                <p className="mt-0.5 text-xs text-[#8b9bb0] tabular-nums">
                  <span dir="ltr" className="inline-block">{activeRecording.sampleRate} Hz</span>
                  <span className="mx-1.5 text-[#3c4d61]" aria-hidden="true">·</span>
                  <span dir="ltr" className="inline-block">{activeRecording.bitDepth}-bit</span>
                  <span className="mx-1.5 text-[#3c4d61]" aria-hidden="true">·</span>
                  <span>{activeRecording.microphoneName}</span>
                </p>
              </div>
              <div dir="ltr" className="font-mono text-lg tabular-nums text-[#eef2f6]">
                {formatDurationMs(currentTimeSec)} / {formatDurationMs(durationSec)}
              </div>
            </div>

            {/* A/B/C Synchronized Switcher */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {versions.map((v) => {
                const active = activeVersion === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onSelectVersion(v.id)}
                    className={`rounded-lg border px-4 py-3 text-right transition-colors ${
                      active
                        ? 'border-cyan-400/70 bg-cyan-500/10 text-[#eef2f6]'
                        : 'border-[#232e3b] bg-[#0e1319] text-[#8b9bb0] hover:text-[#eef2f6]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold">{v.label}</span>
                      <span className="font-mono text-[#6e7e93]">[{v.keyHint}]</span>
                    </div>
                    {v.metrics && (
                      <p dir="ltr" className="mt-1 font-mono text-[11px] tabular-nums text-[#8b9bb0] text-right">
                        Peak {formatDb(v.metrics.peakDb)} · {v.metrics.estimatedLufs.toFixed(1)} LUFS
                      </p>
                    )}
                  </button>
                );
              })}
            </div>

            <WaveformCanvas
              samples={currentSamples}
              progress={progress}
              accentColor={activeVersion === 'original' ? '#97a5b6' : activeVersion === 'cleaned' ? '#22d3ee' : '#10b981'}
              vadSegments={vadSegments}
              durationSec={durationSec}
              height={160}
              onSeek={onSeekRatio}
              ariaLabel="شريط الموجة الصوتية التفاعلي للمقارنة"
            />

            {/* Transport Controls */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSkip(-5)}
                  aria-label="ترجيع 5 ثوانٍ"
                  className="rounded-lg border border-[#2a3747] p-2.5 text-[#cbd5e1] hover:bg-[#1a222c] transition-colors"
                >
                  <Rewind className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onTogglePlay}
                  aria-label={isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap"
                >
                  {isPlaying ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
                  {isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                </button>
                <button
                  type="button"
                  onClick={() => onSkip(5)}
                  aria-label="تقديم 5 ثوانٍ"
                  className="rounded-lg border border-[#2a3747] p-2.5 text-[#cbd5e1] hover:bg-[#1a222c] transition-colors"
                >
                  <FastForward className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onToggleLoop}
                  aria-label="تشغيل متكرر"
                  aria-pressed={loop}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2.5 text-xs transition-colors whitespace-nowrap ${
                    loop
                      ? 'border-cyan-400/60 bg-cyan-500/10 text-cyan-300'
                      : 'border-[#2a3747] text-[#8b9bb0] hover:text-[#eef2f6]'
                  }`}
                >
                  <Repeat className="h-4 w-4" aria-hidden="true" />
                  تكرار
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-2">
                  <select
                    value={downloadFormat}
                    onChange={(e) => setDownloadFormat(e.target.value as ExportFormat)}
                    aria-label="صيغة التحميل"
                    className="rounded-lg border border-[#2a3747] bg-[#0d1117] px-2.5 py-2 text-xs text-[#eef2f6] focus:border-emerald-500 focus:outline-none"
                  >
                    <option value="wav24">WAV 24-bit</option>
                    <option value="wav16">WAV 16-bit</option>
                    <option value="wav32f">WAV 32-bit Float</option>
                    <option value="mp3_192" disabled={!ffmpegAvailable}>MP3 192 kbps</option>
                    <option value="mp3_320" disabled={!ffmpegAvailable}>MP3 320 kbps</option>
                  </select>
                  <button
                    type="button"
                    disabled={isExporting}
                    onClick={() => onDownloadVersion(downloadFormat)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/50 bg-cyan-500/10 px-3.5 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-45 transition-colors whitespace-nowrap"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                    {isExporting ? 'جارٍ التحميل...' : 'تحميل النسخة'}
                  </button>
                </div>

                <div className="flex items-center gap-2.5 min-w-[160px]">
                  <Volume2 className="h-4 w-4 text-[#8b9bb0]" aria-hidden="true" />
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={volume}
                    onChange={(e) => onVolumeChange(Number(e.target.value))}
                    aria-label="مستوى صوت التشغيل"
                    className="studio-slider flex-1"
                  />
                  <span className="font-mono text-xs tabular-nums text-[#97a5b6] w-9 text-left">
                    {Math.round(volume * 100)}%
                  </span>
                </div>
              </div>
            </div>

            <p className="text-[11px] text-[#6e7e93]">
              اختصارات لوحة المفاتيح: <span className="font-mono">Space</span> تشغيل/إيقاف · <span className="font-mono">1 / 2 / 3</span> تبديل A/B/C · <span className="font-mono">L</span> تكرار · <span className="font-mono">← / →</span> ±5 ثوانٍ.
            </p>
          </section>

          {activeMetrics && (
            <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-5">
              <h3 className="text-sm font-semibold text-[#eef2f6] mb-3">قياسات النسخة النشطة</h3>
              <div dir="ltr" className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6 text-xs text-left">
                {[
                  { label: 'Peak', value: formatDb(activeMetrics.peakDb) },
                  { label: 'True Peak', value: formatDb(activeMetrics.truePeakDb) },
                  { label: 'RMS', value: formatDb(activeMetrics.rmsDb) },
                  { label: 'LUFS (est.)', value: `${activeMetrics.estimatedLufs.toFixed(1)} LUFS` },
                  { label: 'Noise Floor', value: formatDb(activeMetrics.noiseFloorDb) },
                  { label: 'SNR est.', value: `${activeMetrics.snrEstimateDb.toFixed(1)} dB` },
                ].map((m) => (
                  <div key={m.label} className="space-y-1">
                    <span className="block text-[#8b9bb0]">{m.label}</span>
                    <span className="block font-mono text-sm font-semibold tabular-nums text-[#eef2f6]">
                      {m.value}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
