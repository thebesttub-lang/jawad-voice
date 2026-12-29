import React, { useRef } from 'react';
import {
  Activity,
  AlertTriangle,
  FolderOpen,
  Mic,
  Pause,
  Play,
  Sliders,
  Square,
  Upload,
} from 'lucide-react';
import type { LiveMeterSnapshot } from '../audio/liveCapture';
import { formatBytes, formatDb, formatDurationHms } from '../audio/transcriptUtils';
import type { ProcessingMode, RecordingRecord, StudioSettings } from '../audio/types';
import { LevelMeterBar } from './LevelMeterBar';
import { WaveformCanvas } from './WaveformCanvas';

interface RecordingWorkspaceProps {
  isDashboard?: boolean;
  recordingState: 'idle' | 'recording' | 'paused';
  liveMeter: LiveMeterSnapshot;
  recordingError: string | null;
  activeDeviceLabel: string;
  settings: StudioSettings;
  processingMode: ProcessingMode;
  recentRecordings: RecordingRecord[];
  activeRecording: RecordingRecord | null;
  recoveryAvailable: boolean;
  onStartRecord: () => void;
  onPauseRecord: () => void;
  onResumeRecord: () => void;
  onStopRecord: () => void;
  onImportFile: (file: File) => void;
  onCreateCalibrationSample: () => void;
  onChangeMode: (mode: ProcessingMode) => void;
  onOpenRecording: (id: string) => void;
  onNavigateTab: (tab: 'microphone' | 'processing' | 'library' | 'transcription' | 'player') => void;
  onRecoverSession: () => void;
  onDiscardRecovery: () => void;
}

export const RecordingWorkspace: React.FC<RecordingWorkspaceProps> = ({
  isDashboard = false,
  recordingState,
  liveMeter,
  recordingError,
  activeDeviceLabel,
  settings,
  processingMode,
  recentRecordings,
  activeRecording,
  recoveryAvailable,
  onStartRecord,
  onPauseRecord,
  onResumeRecord,
  onStopRecord,
  onImportFile,
  onCreateCalibrationSample,
  onChangeMode,
  onOpenRecording,
  onNavigateTab,
  onRecoverSession,
  onDiscardRecovery,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stateLabel =
    recordingState === 'recording'
      ? 'جارٍ التسجيل المباشر'
      : recordingState === 'paused'
        ? 'متوقف مؤقتاً'
        : 'جاهز للتسجيل';

  const modes: Array<{ id: ProcessingMode; label: string; desc: string }> = [
    { id: 'original', label: 'التسجيل الأصلي', desc: 'حفظ الإشارة الخام دون تعديل' },
    { id: 'clean_voice', label: 'صوت نقي', desc: 'تقليل الضوضاء مع الحفاظ على الطبيعة' },
    { id: 'podcast_studio', label: 'استوديو البودكاست', desc: 'تنقية، EQ، ضغط، De-ess وLUFS' },
  ];

  return (
    <div className="space-y-6">
      {recoveryAvailable && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-amber-500/35 bg-[#171e27] px-5 py-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-amber-300">تم اكتشاف تسجيل متقطع غير محفوظ</p>
              <p className="text-xs text-[#97a5b6]">
                وُجدت أجزاء صوتية محفوظة تلقائياً من جلسة سابقة. يمكنك استعادتها الآن كملف WAV آمن.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onRecoverSession}
              className="rounded-lg bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-[#0b0e12] hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
            >
              استعادة التسجيل
            </button>
            <button
              type="button"
              onClick={onDiscardRecovery}
              className="rounded-lg border border-[#2a3747] px-3.5 py-1.5 text-xs text-[#cbd5e1] hover:bg-[#1f2936] transition-colors whitespace-nowrap shrink-0"
            >
              تجاهل
            </button>
          </div>
        </div>
      )}

      {/* Primary Hero Recording Deck */}
      <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#1d2733]">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              {recordingState === 'recording' && (
                <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" aria-hidden="true" />
              )}
              <h1 className="text-xl font-semibold tracking-tight text-[#eef2f6]">
                {isDashboard ? 'لوحة استوديو التسجيل والمعالجة' : 'استوديو التسجيل المباشر'}
              </h1>
            </div>
            <p className="text-xs text-[#8b9bb0]">
              {stateLabel}
              <span className="mx-2 text-[#3c4d61]" aria-hidden="true">·</span>
              <span>{activeDeviceLabel}</span>
              <span className="mx-2 text-[#3c4d61]" aria-hidden="true">·</span>
              <span dir="ltr" className="inline-block font-mono tabular-nums">{settings.preferredSampleRate} Hz / {settings.preferredBitDepth}-bit WAV</span>
            </p>
          </div>

          <div
            data-testid="recording-timer"
            dir="ltr"
            className="font-mono text-3xl sm:text-4xl font-semibold tabular-nums tracking-wider text-[#eef2f6]"
          >
            {formatDurationHms(liveMeter.durationSec)}
          </div>
        </div>

        {/* Live Waveform */}
        <div className="mt-5">
          <WaveformCanvas
            samples={liveMeter.waveform}
            liveMode={recordingState !== 'idle'}
            accentColor={recordingState === 'recording' ? '#10b981' : '#22d3ee'}
            height={144}
            ariaLabel="شاشة الموجة الصوتية المباشرة"
          />
        </div>

        {/* Meters */}
        <div className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-2">
          <LevelMeterBar
            label="مستوى الذروة (Peak Level)"
            db={liveMeter.peakDb}
            highlightColor="emerald"
            isClipping={liveMeter.isClipping}
          />
          <LevelMeterBar
            label="المستوى المتوسط (RMS Level)"
            db={liveMeter.rmsDb}
            highlightColor="cyan"
          />
        </div>

        {/* Real-time signal warnings */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            {recordingState !== 'idle' && liveMeter.isClipping && (
              <span className="text-red-400 font-medium">تحذير: تشويه صوتي (Clipping) — اخفض كسب الميكروفون</span>
            )}
            {recordingState === 'recording' && !liveMeter.isClipping && liveMeter.isTooQuiet && (
              <span className="text-amber-400">تحذير: الصوت منخفض جداً ({formatDb(liveMeter.peakDb)}) — اقترب من الميكروفون</span>
            )}
            {recordingState === 'recording' && !liveMeter.isClipping && !liveMeter.isTooQuiet && (
              <span className="text-emerald-400">مستوى الإدخال مناسب ونقي</span>
            )}
            {recordingState === 'idle' && (
              <span className="text-[#8b9bb0]">
                يُحفظ التسجيل الأصلي خاماً غير مضغوط ولا يُعدَّل أبداً عند تطبيق الفلاتر.
              </span>
            )}
          </div>
          {activeRecording && (
            <button
              type="button"
              onClick={() => onNavigateTab('player')}
              className="max-w-full truncate text-right text-cyan-400 hover:text-cyan-300 transition-colors"
            >
              فتح آخر تسجيل للمقارنة ({activeRecording.title})
            </button>
          )}
        </div>

        {recordingError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-3 text-sm text-red-200"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-red-400" aria-hidden="true" />
            <span>{recordingError}</span>
          </div>
        )}

        {/* Primary Transport Controls */}
        <div className="mt-6 flex flex-wrap items-center gap-3">
          {recordingState === 'idle' ? (
            <button
              type="button"
              onClick={onStartRecord}
              className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 focus-visible:outline-2 focus-visible:outline-emerald-400 transition-colors whitespace-nowrap shrink-0"
            >
              <Mic className="h-4 w-4" aria-hidden="true" />
              بدء التسجيل
            </button>
          ) : (
            <>
              {recordingState === 'recording' ? (
                <button
                  type="button"
                  onClick={onPauseRecord}
                  className="inline-flex items-center gap-2 rounded-lg bg-amber-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-amber-500 transition-colors whitespace-nowrap shrink-0"
                >
                  <Pause className="h-4 w-4" aria-hidden="true" />
                  إيقاف مؤقت
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onResumeRecord}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  استئناف
                </button>
              )}
              <button
                type="button"
                onClick={onStopRecord}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-red-500 transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="h-4 w-4" aria-hidden="true" />
                إيقاف وحفظ WAV
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => onNavigateTab('microphone')}
            className="inline-flex items-center gap-2 rounded-lg border border-[#2a3747] px-4 py-2.5 text-sm text-[#cbd5e1] hover:bg-[#1a222c] transition-colors whitespace-nowrap shrink-0"
          >
            <Activity className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            اختبار الميكروفون
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-lg border border-[#2a3747] px-4 py-2.5 text-sm text-[#cbd5e1] hover:bg-[#1a222c] transition-colors whitespace-nowrap shrink-0"
          >
            <Upload className="h-4 w-4 text-[#97a5b6]" aria-hidden="true" />
            استيراد <span dir="ltr" className="inline-block">WAV / MP3</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*,.wav,.mp3,.ogg,.m4a,.webm"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImportFile(file);
              e.currentTarget.value = '';
            }}
          />

          <button
            type="button"
            onClick={onCreateCalibrationSample}
            className="inline-flex items-center gap-2 rounded-lg border border-[#2a3747] px-4 py-2.5 text-sm text-[#97a5b6] hover:text-[#eef2f6] hover:bg-[#1a222c] transition-colors whitespace-nowrap shrink-0"
          >
            إنشاء إشارة معايرة لاختبار المعالجة
          </button>
        </div>
      </section>

      {/* Processing Mode Quick Selector + Recent Library */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <section className="lg:col-span-5 rounded-xl border border-[#232e3b] bg-[#12171e] p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#1d2733]">
              <h2 className="text-sm font-semibold text-[#eef2f6]">نمط المعالجة الافتراضي</h2>
              <button
                type="button"
                onClick={() => onNavigateTab('processing')}
                className="inline-flex items-center gap-1.5 text-xs text-cyan-400 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0"
              >
                <Sliders className="h-3.5 w-3.5" aria-hidden="true" />
                الضبط الكامل
              </button>
            </div>
            <div className="mt-4 space-y-2">
              {modes.map((m) => {
                const active = processingMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onChangeMode(m.id)}
                    className={`w-full rounded-lg border px-4 py-3 text-right transition-colors ${
                      active
                        ? 'border-emerald-500/50 bg-emerald-500/10 text-[#eef2f6]'
                        : 'border-[#232e3b] bg-[#0e1319] text-[#97a5b6] hover:border-[#334357] hover:text-[#eef2f6]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">{m.label}</span>
                      {active && <span className="text-xs text-emerald-400">نشط</span>}
                    </div>
                    <p className="mt-0.5 text-xs text-[#8b9bb0]">{m.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
          <p className="mt-4 text-xs text-[#6e7e93]">
            إلغاء الصدى الحقيقي (AEC) يحتاج إلى إشارة مرجعية للصوت الخارج من السماعات؛ راجع لوحة المعالجة للتفاصيل.
          </p>
        </section>

        <section className="lg:col-span-7 rounded-xl border border-[#232e3b] bg-[#12171e] p-5 flex flex-col">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#1d2733]">
            <h2 className="text-sm font-semibold text-[#eef2f6]">أحدث التسجيلات في المكتبة المحلية</h2>
            <button
              type="button"
              onClick={() => onNavigateTab('library')}
              className="inline-flex items-center gap-1.5 text-xs text-cyan-400 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0"
            >
              <FolderOpen className="h-3.5 w-3.5" aria-hidden="true" />
              عرض الكل ({recentRecordings.length})
            </button>
          </div>

          {recentRecordings.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center py-10 text-center">
              <p className="text-sm text-[#97a5b6]">لا توجد تسجيلات محفوظة بعد.</p>
              <p className="mt-1 text-xs text-[#6e7e93]">
                ابدأ التسجيل من الميكروفون أو استورد ملف WAV/MP3 أو أنشئ إشارة معايرة لاختبار سلسلة المعالجة.
              </p>
            </div>
          ) : (
            <div className="mt-2 divide-y divide-[#1d2733]">
              {recentRecordings.slice(0, 5).map((rec) => (
                <div key={rec.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#eef2f6]">{rec.title}</p>
                    <p className="mt-0.5 text-xs text-[#8b9bb0] tabular-nums">
                      <span>{formatDurationHms(rec.durationSec)}</span>
                      <span className="mx-1.5 text-[#3c4d61]" aria-hidden="true">·</span>
                      <span>{formatBytes(rec.sizeBytes)}</span>
                      <span className="mx-1.5 text-[#3c4d61]" aria-hidden="true">·</span>
                      <span>
                        {rec.source === 'microphone'
                          ? 'ميكروفون'
                          : rec.source === 'imported'
                            ? 'ملف مستورد'
                            : 'إشارة معايرة'}
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenRecording(rec.id)}
                      className="rounded-lg border border-[#2a3747] px-3 py-1.5 text-xs text-[#eef2f6] hover:bg-[#1a222c] transition-colors whitespace-nowrap shrink-0"
                    >
                      فتح ومقارنة
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
