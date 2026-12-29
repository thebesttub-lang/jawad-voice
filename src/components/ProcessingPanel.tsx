import React, { useState } from 'react';
import { Check, Download, Info, Pause, Play, Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import {
  CLEAN_VOICE_SETTINGS,
  ORIGINAL_SETTINGS,
  PODCAST_STUDIO_SETTINGS,
} from '../audio/presets';
import { formatDb, formatDurationMs } from '../audio/transcriptUtils';
import type {
  AudioMetrics,
  ExportFormat,
  NoiseSuppressionLevel,
  PlaybackVersion,
  PresetDefinition,
  ProcessingMode,
  ProcessingSettings,
  RecordingRecord,
} from '../audio/types';

interface ProcessingPanelProps {
  settings: ProcessingSettings;
  presets: PresetDefinition[];
  activeRecording: RecordingRecord | null;
  ffmpegAvailable: boolean;
  ffmpegMetrics: { integratedLufs: number | null; loudnessRangeLu: number | null; truePeakDb: number | null } | null;
  analyzingFfmpeg: boolean;
  processingBusy: boolean;
  isPlaying: boolean;
  activeVersion: PlaybackVersion;
  currentTimeSec: number;
  exportingId: string | null;
  onUpdateSettings: (next: ProcessingSettings) => void;
  onApplyPreset: (preset: PresetDefinition) => void;
  onSaveCustomPreset: (nameAr: string, descriptionAr: string) => void;
  onDeleteCustomPreset: (id: string) => void;
  onReprocessActive: () => void;
  onVerifyWithFfmpeg: () => void;
  onTogglePlay: () => void;
  onSelectVersion: (v: PlaybackVersion) => void;
  onDownloadProcessed: (format: ExportFormat) => void;
}

export const ProcessingPanel: React.FC<ProcessingPanelProps> = ({
  settings,
  presets,
  activeRecording,
  ffmpegAvailable,
  ffmpegMetrics,
  analyzingFfmpeg,
  processingBusy,
  isPlaying,
  activeVersion,
  currentTimeSec,
  exportingId,
  onUpdateSettings,
  onApplyPreset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  onReprocessActive,
  onVerifyWithFfmpeg,
  onTogglePlay,
  onSelectVersion,
  onDownloadProcessed,
}) => {
  const [newPresetName, setNewPresetName] = useState('');
  const [newPresetDesc, setNewPresetDesc] = useState('');
  const [downloadFormat, setDownloadFormat] = useState<ExportFormat>('wav24');

  const update = <K extends keyof ProcessingSettings>(key: K, value: ProcessingSettings[K]) => {
    onUpdateSettings({ ...settings, [key]: value });
  };

  const selectMode = (mode: ProcessingMode) => {
    if (mode === 'original') onUpdateSettings({ ...ORIGINAL_SETTINGS });
    else if (mode === 'clean_voice') onUpdateSettings({ ...CLEAN_VOICE_SETTINGS });
    else onUpdateSettings({ ...PODCAST_STUDIO_SETTINGS });
  };

  const before: AudioMetrics | undefined = activeRecording?.metricsOriginal;
  const after: AudioMetrics | undefined =
    settings.mode === 'podcast_studio'
      ? activeRecording?.metricsProcessed
      : settings.mode === 'clean_voice'
        ? activeRecording?.metricsCleaned
        : activeRecording?.metricsOriginal;

  const nsLevels: Array<{ id: NoiseSuppressionLevel; label: string }> = [
    { id: 'off', label: 'إيقاف' },
    { id: 'low', label: 'منخفض' },
    { id: 'medium', label: 'متوسط' },
    { id: 'high', label: 'عالٍ' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#eef2f6]">لوحة المعالجة الصوتية غير المدمرة</h1>
          <p className="mt-1 text-xs text-[#8b9bb0]">
            تُطبّق المعالجة على نسخة مستقلة دون تعديل الملف الأصلي أو تغيير هوية صوت المتحدث أو طبقته.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onUpdateSettings({ ...PODCAST_STUDIO_SETTINGS })}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a3747] px-3.5 py-2 text-xs text-[#cbd5e1] hover:bg-[#1a222c] transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            إعادة الضبط المتوازن
          </button>
          <button
            type="button"
            disabled={!activeRecording || processingBusy}
            onClick={onReprocessActive}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <Check className="h-3.5 w-3.5" aria-hidden="true" />
            {processingBusy ? 'جارٍ التطبيق...' : 'تطبيق على التسجيل النشط'}
          </button>
        </div>
      </div>

      {/* Direct Play & Download Bar after Editing */}
      {activeRecording && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-500/35 bg-[#12171e] px-5 py-4">
          <div className="min-w-0 space-y-1">
            <p className="truncate text-sm font-semibold text-[#eef2f6]">
              التسجيل النشط: {activeRecording.title}
            </p>
            <p className="text-xs text-[#8b9bb0]">
              <span dir="ltr" className="inline-block font-mono tabular-nums">
                {formatDurationMs(currentTimeSec)} / {formatDurationMs(activeRecording.durationSec)}
              </span>
              <span className="mx-1.5 text-[#3c4d61]" aria-hidden="true">·</span>
              <span>
                الاستماع الآن:{' '}
                {activeVersion === 'original' ? 'الأصلي' : activeVersion === 'cleaned' ? 'المنظف' : 'المعالج'}
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-lg bg-[#0d1117] p-0.5 border border-[#232e3b]">
              {[
                { id: 'original' as const, label: 'الأصلي' },
                { id: 'cleaned' as const, label: 'المنظف' },
                { id: 'processed' as const, label: 'المعالج' },
              ].map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => onSelectVersion(v.id)}
                  className={`rounded-md px-2.5 py-1.5 text-xs transition-colors whitespace-nowrap ${
                    activeVersion === v.id
                      ? 'bg-[#1f2936] text-cyan-300 font-medium'
                      : 'text-[#8b9bb0] hover:text-[#eef2f6]'
                  }`}
                >
                  {v.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onTogglePlay}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
            >
              {isPlaying ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
              {isPlaying ? 'إيقاف مؤقت' : 'تشغيل التسجيل'}
            </button>

            <select
              value={downloadFormat}
              onChange={(e) => setDownloadFormat(e.target.value as ExportFormat)}
              aria-label="صيغة تحميل التسجيل المعالج"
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
              disabled={exportingId === activeRecording.id}
              onClick={() => onDownloadProcessed(downloadFormat)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/50 bg-cyan-500/10 px-4 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              {exportingId === activeRecording.id ? 'جارٍ التحميل...' : 'تحميل التسجيل'}
            </button>
          </div>
        </section>
      )}

      {/* Mode Switcher */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {[
          { id: 'original' as const, title: 'Original Recording', sub: 'التسجيل الخام دون أي مرشحات أو ضغط' },
          { id: 'clean_voice' as const, title: 'Clean Voice', sub: 'High-pass + تنقية ضوضاء + بوابة + AGC' },
          { id: 'podcast_studio' as const, title: 'Podcast Studio', sub: 'سلسلة كاملة مع EQ وCompressor وDe-esser وLUFS' },
        ].map((item) => {
          const active = settings.mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => selectMode(item.id)}
              className={`rounded-xl border p-4 text-right transition-colors ${
                active
                  ? 'border-emerald-500/60 bg-emerald-500/10'
                  : 'border-[#232e3b] bg-[#12171e] hover:border-[#334357]'
              }`}
            >
              <p className="text-sm font-semibold text-[#eef2f6]">{item.title}</p>
              <p className="mt-1 text-xs text-[#8b9bb0]">{item.sub}</p>
            </button>
          );
        })}
      </div>

      {/* Before / After Measurement Comparison */}
      {activeRecording && before && (
        <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#1d2733]">
            <h2 className="text-sm font-semibold text-[#eef2f6]">
              مقارنة القياسات الرقمية قبل وبعد المعالجة — {activeRecording.title}
            </h2>
            <button
              type="button"
              disabled={!ffmpegAvailable || analyzingFfmpeg}
              onClick={onVerifyWithFfmpeg}
              className="rounded-lg border border-[#2a3747] px-3 py-1.5 text-xs text-cyan-400 hover:bg-[#1a222c] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
            >
              {analyzingFfmpeg ? 'جارٍ قياس FFmpeg...' : 'تحقق عبر FFmpeg (ebur128)'}
            </button>
          </div>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-[#8b9bb0] border-b border-[#1d2733]">
                  <th className="py-2 text-right font-medium">المؤشر</th>
                  <th className="py-2 text-left font-medium">الأصلي</th>
                  <th className="py-2 text-left font-medium">بعد المعالجة الحالية</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#1d2733] font-mono tabular-nums text-xs">
                <tr>
                  <td className="py-2.5 font-sans text-[#cbd5e1]">Peak Level</td>
                  <td dir="ltr" className="py-2.5 text-left text-[#97a5b6]">{formatDb(before.peakDb)}</td>
                  <td dir="ltr" className="py-2.5 text-left text-emerald-400">{after ? formatDb(after.peakDb) : '—'}</td>
                </tr>
                <tr>
                  <td className="py-2.5 font-sans text-[#cbd5e1]">True Peak (4x est.)</td>
                  <td dir="ltr" className="py-2.5 text-left text-[#97a5b6]">{formatDb(before.truePeakDb)}</td>
                  <td dir="ltr" className="py-2.5 text-left text-emerald-400">{after ? formatDb(after.truePeakDb) : '—'}</td>
                </tr>
                <tr>
                  <td className="py-2.5 font-sans text-[#cbd5e1]">RMS Level</td>
                  <td dir="ltr" className="py-2.5 text-left text-[#97a5b6]">{formatDb(before.rmsDb)}</td>
                  <td dir="ltr" className="py-2.5 text-left text-cyan-400">{after ? formatDb(after.rmsDb) : '—'}</td>
                </tr>
                <tr>
                  <td className="py-2.5 font-sans text-[#cbd5e1]">Integrated Loudness (LUFS est.)</td>
                  <td dir="ltr" className="py-2.5 text-left text-[#97a5b6]">{before.estimatedLufs.toFixed(1)} LUFS</td>
                  <td dir="ltr" className="py-2.5 text-left text-cyan-400">{after ? `${after.estimatedLufs.toFixed(1)} LUFS` : '—'}</td>
                </tr>
                <tr>
                  <td className="py-2.5 font-sans text-[#cbd5e1]">Noise Floor (15th pct.)</td>
                  <td dir="ltr" className="py-2.5 text-left text-[#97a5b6]">{formatDb(before.noiseFloorDb)}</td>
                  <td dir="ltr" className="py-2.5 text-left text-emerald-400">{after ? formatDb(after.noiseFloorDb) : '—'}</td>
                </tr>
                {ffmpegMetrics && (
                  <tr>
                    <td className="py-2.5 font-sans text-cyan-300">قياس FFmpeg ebur128 الفعلي</td>
                    <td dir="ltr" className="py-2.5 text-left text-[#97a5b6]" colSpan={2}>
                      I: {ffmpegMetrics.integratedLufs ?? '—'} LUFS · LRA: {ffmpegMetrics.loudnessRangeLu ?? '—'} LU · True Peak: {ffmpegMetrics.truePeakDb ?? '—'} dBFS
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* DSP Controls Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Noise Suppression, AEC & Gate */}
        <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-5 space-y-5">
          <h2 className="text-sm font-semibold text-[#eef2f6] pb-3 border-b border-[#1d2733]">
            تنقية الضوضاء والبوابة وإلغاء الصدى
          </h2>

          <div className="space-y-2">
            <label className="text-xs font-medium text-[#cbd5e1]">تقليل الضوضاء (Noise Suppression)</label>
            <div className="grid grid-cols-4 gap-1 rounded-lg bg-[#0d1117] p-1 border border-[#1d2733]">
              {nsLevels.map((lvl) => (
                <button
                  key={lvl.id}
                  type="button"
                  onClick={() => update('noiseSuppression', lvl.id)}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                    settings.noiseSuppression === lvl.id
                      ? 'bg-emerald-600 text-white'
                      : 'text-[#8b9bb0] hover:text-[#eef2f6]'
                  }`}
                >
                  {lvl.label}
                </button>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-[#232e3b] bg-[#0e1319] p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#cbd5e1]">إلغاء الصدى الصوتي (AEC)</span>
              <span className="text-xs text-amber-400">يتطلب مرجع إخراج</span>
            </div>
            <p className="text-xs leading-relaxed text-[#8b9bb0] flex items-start gap-2">
              <Info className="h-3.5 w-3.5 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
              <span>
                الإلغاء الحقيقي للصدى يحتاج إلى إشارة مرجعية للصوت الخارج من مكبرات الصوت (Loopback). داخل المتصفح يُفعَّل فقط عند طلب الميكروفون، وفي نسخة Windows 11 يتطلب مسار WASAPI Loopback.
              </span>
            </p>
            <label className="flex items-center gap-2 text-xs text-[#cbd5e1] cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={settings.aecRequested}
                onChange={(e) => update('aecRequested', e.target.checked)}
                className="accent-emerald-500 h-4 w-4"
              />
              طلب تفعيل AEC من محرك التقاط المتصفح عند بدء تسجيل جديد
            </label>
          </div>

          {/* Noise Gate */}
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-medium text-[#cbd5e1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.noiseGateEnabled}
                  onChange={(e) => update('noiseGateEnabled', e.target.checked)}
                  className="accent-emerald-500 h-4 w-4"
                />
                بوابة الضوضاء (Noise Gate)
              </label>
              <span className="font-mono text-xs tabular-nums text-[#97a5b6]">{settings.noiseGateThresholdDb} dB</span>
            </div>
            <input
              type="range"
              min={-65}
              max={-20}
              step={1}
              value={settings.noiseGateThresholdDb}
              onChange={(e) => update('noiseGateThresholdDb', Number(e.target.value))}
              className="studio-slider w-full"
              aria-label="عتبة بوابة الضوضاء"
            />
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <div className="flex justify-between text-[#8b9bb0] mb-1">
                  <span>Attack</span>
                  <span className="font-mono tabular-nums">{settings.noiseGateAttackMs} ms</span>
                </div>
                <input
                  type="range"
                  min={2}
                  max={50}
                  value={settings.noiseGateAttackMs}
                  onChange={(e) => update('noiseGateAttackMs', Number(e.target.value))}
                  className="studio-slider w-full"
                  aria-label="زمن فتح بوابة الضوضاء"
                />
              </div>
              <div>
                <div className="flex justify-between text-[#8b9bb0] mb-1">
                  <span>Release</span>
                  <span className="font-mono tabular-nums">{settings.noiseGateReleaseMs} ms</span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={450}
                  step={10}
                  value={settings.noiseGateReleaseMs}
                  onChange={(e) => update('noiseGateReleaseMs', Number(e.target.value))}
                  className="studio-slider w-full"
                  aria-label="زمن إغلاق بوابة الضوضاء"
                />
              </div>
            </div>
          </div>

          {/* AGC & Gain */}
          <div className="space-y-3 pt-2 border-t border-[#1d2733]">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-xs font-medium text-[#cbd5e1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.agcEnabled}
                  onChange={(e) => update('agcEnabled', e.target.checked)}
                  className="accent-emerald-500 h-4 w-4"
                />
                ضبط الكسب التلقائي (AGC) مع حماية الذروة
              </label>
              <span className="font-mono text-xs tabular-nums text-[#97a5b6]">هدف {settings.agcTargetDb} dB</span>
            </div>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <div className="flex justify-between text-[#8b9bb0] mb-1">
                  <span>المستوى الهدف</span>
                  <span className="font-mono tabular-nums">{settings.agcTargetDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-28}
                  max={-10}
                  value={settings.agcTargetDb}
                  onChange={(e) => update('agcTargetDb', Number(e.target.value))}
                  className="studio-slider w-full"
                  aria-label="المستوى الهدف لـ AGC"
                />
              </div>
              <div>
                <div className="flex justify-between text-[#8b9bb0] mb-1">
                  <span>الكسب اليدوي</span>
                  <span className="font-mono tabular-nums">{settings.manualGainDb > 0 ? '+' : ''}{settings.manualGainDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={settings.manualGainDb}
                  onChange={(e) => update('manualGainDb', Number(e.target.value))}
                  className="studio-slider w-full"
                  aria-label="الكسب اليدوي"
                />
              </div>
            </div>
          </div>
        </section>

        {/* EQ, Compression, De-esser, Limiter & LUFS */}
        <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-5 space-y-5">
          <h2 className="text-sm font-semibold text-[#eef2f6] pb-3 border-b border-[#1d2733]">
            التشكيل الصوتي والضغط والحماية (Podcast Studio)
          </h2>

          {/* High-pass */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 text-[#cbd5e1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.highPassEnabled}
                  onChange={(e) => update('highPassEnabled', e.target.checked)}
                  className="accent-emerald-500 h-4 w-4"
                />
                مرشح الترددات المنخفضة (High-pass Filter)
              </label>
              <span dir="ltr" className="inline-block font-mono tabular-nums text-[#97a5b6]">{settings.highPassFreqHz} Hz</span>
            </div>
            <input
              type="range"
              min={40}
              max={160}
              step={5}
              value={settings.highPassFreqHz}
              onChange={(e) => update('highPassFreqHz', Number(e.target.value))}
              className="studio-slider w-full"
              aria-label="تردد القطع للمرشح العالي"
            />
          </div>

          {/* 3-Band Voice EQ */}
          <div className="grid grid-cols-3 gap-3 text-xs">
            {[
              { label: 'دفء (170Hz)', key: 'eqWarmthDb' as const, min: -6, max: 6 },
              { label: 'وضوح (3.2kHz)', key: 'eqPresenceDb' as const, min: -6, max: 6 },
              { label: 'هواء (8.5kHz)', key: 'eqAirDb' as const, min: -6, max: 6 },
            ].map((band) => (
              <div key={band.key}>
                <div className="flex justify-between text-[#8b9bb0] mb-1">
                  <span>{band.label}</span>
                  <span dir="ltr" className="inline-block font-mono tabular-nums">{settings[band.key] > 0 ? '+' : ''}{settings[band.key].toFixed(1)}</span>
                </div>
                <input
                  type="range"
                  min={band.min}
                  max={band.max}
                  step={0.2}
                  value={settings[band.key]}
                  onChange={(e) => update(band.key, Number(e.target.value))}
                  className="studio-slider w-full"
                  aria-label={band.label}
                />
              </div>
            ))}
          </div>

          {/* Compressor */}
          <div className="space-y-2 pt-2 border-t border-[#1d2733]">
            <label className="flex items-center gap-2 text-xs font-medium text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={settings.compressorEnabled}
                onChange={(e) => update('compressorEnabled', e.target.checked)}
                className="accent-emerald-500 h-4 w-4"
              />
              الضاغط الديناميكي (Compressor)
            </label>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <div className="flex justify-between text-[#8b9bb0] mb-1">
                  <span>العتبة</span>
                  <span className="font-mono tabular-nums">{settings.compressorThresholdDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-35}
                  max={-6}
                  value={settings.compressorThresholdDb}
                  onChange={(e) => update('compressorThresholdDb', Number(e.target.value))}
                  className="studio-slider w-full"
                  aria-label="عتبة الضغط"
                />
              </div>
              <div>
                <div className="flex justify-between text-[#8b9bb0] mb-1">
                  <span>النسبة</span>
                  <span className="font-mono tabular-nums">{settings.compressorRatio.toFixed(1)}:1</span>
                </div>
                <input
                  type="range"
                  min={1.2}
                  max={6}
                  step={0.2}
                  value={settings.compressorRatio}
                  onChange={(e) => update('compressorRatio', Number(e.target.value))}
                  className="studio-slider w-full"
                  aria-label="نسبة الضغط"
                />
              </div>
            </div>
          </div>

          {/* De-esser */}
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <label className="flex items-center gap-2 text-[#cbd5e1] cursor-pointer mb-1.5">
                <input
                  type="checkbox"
                  checked={settings.deEsserEnabled}
                  onChange={(e) => update('deEsserEnabled', e.target.checked)}
                  className="accent-emerald-500 h-4 w-4"
                />
                De-esser ({settings.deEsserReductionDb.toFixed(1)} dB)
              </label>
              <input
                type="range"
                min={0}
                max={12}
                step={0.5}
                value={settings.deEsserReductionDb}
                onChange={(e) => update('deEsserReductionDb', Number(e.target.value))}
                className="studio-slider w-full"
                aria-label="شدة تقليل الصفير"
              />
            </div>
            <div>
              <label className="flex items-center gap-2 text-[#cbd5e1] cursor-pointer mb-1.5">
                <input
                  type="checkbox"
                  checked={settings.limiterEnabled}
                  onChange={(e) => update('limiterEnabled', e.target.checked)}
                  className="accent-emerald-500 h-4 w-4"
                />
                Limiter ({settings.limiterCeilingDb.toFixed(1)} dB)
              </label>
              <input
                type="range"
                min={-3.0}
                max={-0.1}
                step={0.1}
                value={settings.limiterCeilingDb}
                onChange={(e) => update('limiterCeilingDb', Number(e.target.value))}
                className="studio-slider w-full"
                aria-label="سقف الحماية"
              />
            </div>
          </div>

          {/* Loudness normalization */}
          <div className="space-y-2 pt-2 border-t border-[#1d2733]">
            <div className="flex items-center justify-between text-xs">
              <label className="flex items-center gap-2 text-[#cbd5e1] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.loudnessNormalizeEnabled}
                  onChange={(e) => update('loudnessNormalizeEnabled', e.target.checked)}
                  className="accent-emerald-500 h-4 w-4"
                />
                موازنة العلو (Loudness Normalization)
              </label>
              <span className="font-mono tabular-nums text-[#97a5b6]">{settings.targetLufs.toFixed(1)} LUFS</span>
            </div>
            <input
              type="range"
              min={-23}
              max={-12}
              step={0.5}
              value={settings.targetLufs}
              onChange={(e) => update('targetLufs', Number(e.target.value))}
              className="studio-slider w-full"
              aria-label="العلو الهدف بـ LUFS"
            />
          </div>
        </section>
      </div>

      {/* Presets Library */}
      <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-5 space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-[#1d2733]">
          <Sparkles className="h-4 w-4 text-emerald-400" aria-hidden="true" />
          <h2 className="text-sm font-semibold text-[#eef2f6]">القوالب الجاهزة والمخصصة (Presets)</h2>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {presets.map((preset) => {
            const active = settings.presetId === preset.id;
            return (
              <div
                key={preset.id}
                className={`rounded-lg border p-3.5 transition-colors ${
                  active
                    ? 'border-emerald-500/50 bg-emerald-500/10'
                    : 'border-[#232e3b] bg-[#0e1319]'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium text-[#eef2f6]">{preset.nameAr}</p>
                    <p className="text-[11px] text-[#6e7e93]">{preset.nameEn}</p>
                  </div>
                  {!preset.builtIn && (
                    <button
                      type="button"
                      onClick={() => onDeleteCustomPreset(preset.id)}
                      aria-label={`حذف القالب ${preset.nameAr}`}
                      className="text-[#6e7e93] hover:text-red-400 transition-colors p-1"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
                <p className="mt-2 text-xs leading-relaxed text-[#8b9bb0]">{preset.descriptionAr}</p>
                <button
                  type="button"
                  onClick={() => onApplyPreset(preset)}
                  className="mt-3 w-full rounded-md border border-[#2a3747] py-1.5 text-xs text-[#eef2f6] hover:bg-[#1a222c] transition-colors"
                >
                  {active ? 'مفعّل حالياً' : 'تطبيق القالب'}
                </button>
              </div>
            );
          })}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newPresetName.trim()) return;
            onSaveCustomPreset(newPresetName.trim(), newPresetDesc.trim() || 'إعداد معالجة مخصص');
            setNewPresetName('');
            setNewPresetDesc('');
          }}
          className="flex flex-wrap items-end gap-3 pt-4 border-t border-[#1d2733]"
        >
          <div className="flex-1 min-w-[180px]">
            <label htmlFor="preset-name" className="block text-xs text-[#8b9bb0] mb-1">اسم القالب الجديد</label>
            <input
              id="preset-name"
              type="text"
              value={newPresetName}
              onChange={(e) => setNewPresetName(e.target.value)}
              placeholder="مثال: وثائقي ليلي هادئ"
              className="w-full rounded-lg border border-[#232e3b] bg-[#0d1117] px-3 py-2 text-sm text-[#eef2f6] placeholder:text-[#556578] focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="flex-[2] min-w-[220px]">
            <label htmlFor="preset-desc" className="block text-xs text-[#8b9bb0] mb-1">وصف مختصر</label>
            <input
              id="preset-desc"
              type="text"
              value={newPresetDesc}
              onChange={(e) => setNewPresetDesc(e.target.value)}
              placeholder="ملاحظة عن نوع الصوت أو الميكروفون"
              className="w-full rounded-lg border border-[#232e3b] bg-[#0d1117] px-3 py-2 text-sm text-[#eef2f6] placeholder:text-[#556578] focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={!newPresetName.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            حفظ الإعدادات الحالية
          </button>
        </form>
      </section>
    </div>
  );
};
