import React, { useMemo } from 'react';
import {
  Download,
  Info,
  Play,
  Plus,
  Redo2,
  Trash2,
  Undo2,
  Waves,
} from 'lucide-react';
import { LOCAL_MODEL_CATALOG } from '../audio/presets';
import {
  exportToSrt,
  exportToTxt,
  exportToVtt,
  formatDurationMs,
  sanitizeArabicFilename,
} from '../audio/transcriptUtils';
import type { LanguageMode, RecordingRecord, StudioSettings, TranscriptSegment } from '../audio/types';

interface TranscriptionPanelProps {
  activeRecording: RecordingRecord | null;
  settings: StudioSettings;
  installedModels: string[];
  canUndo: boolean;
  canRedo: boolean;
  onUpdateLanguageConfig: (mode: LanguageMode, code: string) => void;
  onSelectModel: (modelId: string) => void;
  onRunLocalVadSegmentation: () => void;
  onUpdateSegments: (next: TranscriptSegment[]) => void;
  onUndo: () => void;
  onRedo: () => void;
  onPlaySegment: (startSec: number, endSec: number) => void;
}

function downloadTextFile(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const TranscriptionPanel: React.FC<TranscriptionPanelProps> = ({
  activeRecording,
  settings,
  installedModels,
  canUndo,
  canRedo,
  onUpdateLanguageConfig,
  onSelectModel,
  onRunLocalVadSegmentation,
  onUpdateSegments,
  onUndo,
  onRedo,
  onPlaySegment,
}) => {
  const selectedModel = useMemo(
    () => LOCAL_MODEL_CATALOG.find((m) => m.id === settings.selectedModelId) ?? LOCAL_MODEL_CATALOG[2],
    [settings.selectedModelId]
  );

  const hasModelInstalled = installedModels.some((m) => m.toLowerCase().includes(selectedModel.id));
  const segments = activeRecording?.transcript ?? [];

  const handleEditText = (id: string, text: string) => {
    onUpdateSegments(segments.map((s) => (s.id === id ? { ...s, text } : s)));
  };

  const handleAddSegment = () => {
    const lastEnd = segments.length > 0 ? segments[segments.length - 1].endSec : 0;
    const maxEnd = activeRecording?.durationSec ?? lastEnd + 5;
    const startSec = Math.min(lastEnd, Math.max(0, maxEnd - 0.5));
    const endSec = Math.min(maxEnd, startSec + 3);
    onUpdateSegments([
      ...segments,
      {
        id: `seg-${Date.now()}`,
        startSec,
        endSec,
        text: '',
        isEstimated: false,
      },
    ]);
  };

  const handleDeleteSegment = (id: string) => {
    onUpdateSegments(segments.filter((s) => s.id !== id));
  };

  const safeBase = sanitizeArabicFilename(activeRecording?.title ?? 'transcript');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#eef2f6]">محرر تفريغ الصوت إلى نص (RTL Offline)</h1>
          <p className="mt-1 text-xs text-[#8b9bb0]">
            يدعم العربية الفصحى والدارجة المغربية دون ترجمة أو تحويل تلقائي للفصحى. التوقيتات تُربط مباشرة بالمشغل.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canUndo}
            onClick={onUndo}
            className="inline-flex items-center gap-1 rounded-lg border border-[#2a3747] px-3 py-1.5 text-xs text-[#cbd5e1] hover:bg-[#1a222c] disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
            تراجع
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onClick={onRedo}
            className="inline-flex items-center gap-1 rounded-lg border border-[#2a3747] px-3 py-1.5 text-xs text-[#cbd5e1] hover:bg-[#1a222c] disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
            إعادة
          </button>
          <button
            type="button"
            disabled={segments.length === 0}
            onClick={() => downloadTextFile(exportToTxt(segments), `${safeBase}.txt`, 'text/plain;charset=utf-8')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a3747] px-3 py-1.5 text-xs text-[#eef2f6] hover:bg-[#1a222c] disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            TXT
          </button>
          <button
            type="button"
            disabled={segments.length === 0}
            onClick={() => downloadTextFile(exportToSrt(segments), `${safeBase}.srt`, 'text/plain;charset=utf-8')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a3747] px-3 py-1.5 text-xs text-[#eef2f6] hover:bg-[#1a222c] disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            SRT
          </button>
          <button
            type="button"
            disabled={segments.length === 0}
            onClick={() => downloadTextFile(exportToVtt(segments), `${safeBase}.vtt`, 'text/vtt;charset=utf-8')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a3747] px-3 py-1.5 text-xs text-[#eef2f6] hover:bg-[#1a222c] disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            VTT
          </button>
        </div>
      </div>

      {/* Model & Language Controls */}
      <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-5 space-y-4">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label htmlFor="lang-mode" className="block text-xs text-[#8b9bb0] mb-1">وضع اكتشاف اللغة</label>
            <select
              id="lang-mode"
              value={settings.languageMode}
              onChange={(e) => onUpdateLanguageConfig(e.target.value as LanguageMode, settings.manualLanguageCode)}
              className="w-full rounded-lg border border-[#232e3b] bg-[#0d1117] px-3 py-2 text-sm text-[#eef2f6] focus:border-emerald-500 focus:outline-none"
            >
              <option value="auto">اكتشاف تلقائي (Auto Language Detection)</option>
              <option value="manual">اختيار يدوي للغة (Manual)</option>
            </select>
          </div>
          <div>
            <label htmlFor="manual-lang" className="block text-xs text-[#8b9bb0] mb-1">اللغة المختارة</label>
            <select
              id="manual-lang"
              disabled={settings.languageMode === 'auto'}
              value={settings.manualLanguageCode}
              onChange={(e) => onUpdateLanguageConfig(settings.languageMode, e.target.value)}
              className="w-full rounded-lg border border-[#232e3b] bg-[#0d1117] px-3 py-2 text-sm text-[#eef2f6] disabled:opacity-50 focus:border-emerald-500 focus:outline-none"
            >
              <option value="ar">العربية / اللهجات (تقدير الدارجة المغربية)</option>
              <option value="fr">الفرنسية (Français)</option>
              <option value="en">الإنجليزية (English)</option>
            </select>
          </div>
          <div>
            <label htmlFor="whisper-model" className="block text-xs text-[#8b9bb0] mb-1">النموذج المحلي (Whisper / faster-whisper)</label>
            <select
              id="whisper-model"
              value={settings.selectedModelId}
              onChange={(e) => onSelectModel(e.target.value)}
              className="w-full rounded-lg border border-[#232e3b] bg-[#0d1117] px-3 py-2 text-sm text-[#eef2f6] focus:border-emerald-500 focus:outline-none"
            >
              {LOCAL_MODEL_CATALOG.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} — {m.sizeMb} MB / {m.ramRequiredGb} GB RAM
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[#1d2733] text-xs">
          <div className="text-[#97a5b6]">
            <span>النموذج: {selectedModel.tierAr}</span>
            <span className="mx-1.5 text-[#3c4d61]" aria-hidden="true">·</span>
            <span>السرعة: {selectedModel.speedHintAr}</span>
            <span className="mx-1.5 text-[#3c4d61]" aria-hidden="true">·</span>
            <span className={hasModelInstalled ? 'text-emerald-400' : 'text-amber-400'}>
              {hasModelInstalled ? 'مثبت محلياً في models/' : 'غير مثبت في مجلد models/ بهذه البيئة'}
            </span>
          </div>
          <button
            type="button"
            disabled={!activeRecording}
            onClick={onRunLocalVadSegmentation}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
          >
            <Waves className="h-3.5 w-3.5" aria-hidden="true" />
            تقطيع الكلام تلقائياً بـ VAD المحلي
          </button>
        </div>

        <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3.5 py-2.5 text-xs leading-relaxed text-amber-200/90">
          <Info className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" aria-hidden="true" />
          <div>
            <strong>تنويه هندسي حول التفريغ والدارجة المغربية:</strong>{' '}
            في بيئة الويب الحالية لا تتوفر أوزان نموذج <span className="font-mono">faster-whisper</span> محلياً داخل المجلد <span className="font-mono">models/</span>، لذلك يعمل هذا الزر على تقطيع بدايات ونهايات الكلام فعلياً عبر خوارزمية VAD المحلية وإعداد الجمل المؤقتة للتفريغ والتصحيح اليدوي. التفريغ التلقائي الكامل يعمل دون إنترنت عبر حزمة <span className="font-mono">desktop/</span> على Windows 11 بعد تثبيت النموذج. تصنيف <strong>الدارجة المغربية</strong> يُعرض دائماً كنتيجة تقديرية وليست مؤكدة.
          </div>
        </div>
      </section>

      {/* Segments Editor */}
      <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1d2733]">
          <div>
            <h2 className="text-sm font-semibold text-[#eef2f6]">
              المقاطع الزمنية والنص {activeRecording ? `— ${activeRecording.title}` : ''}
            </h2>
            {activeRecording && (
              <p className="mt-0.5 text-xs text-[#8b9bb0]">
                اللغة المكتشفة: {activeRecording.detectedLanguage || 'غير محددة'}
                <span className="mx-1.5 text-[#3c4d61]" aria-hidden="true">·</span>
                <span>{activeRecording.languageNote || 'النتيجة تقديرية حتى مراجعة المستخدم.'}</span>
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={!activeRecording}
            onClick={handleAddSegment}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a3747] px-3 py-1.5 text-xs text-[#eef2f6] hover:bg-[#1a222c] disabled:opacity-40 transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            إضافة جملة يدوياً
          </button>
        </div>

        {!activeRecording ? (
          <p className="py-10 text-center text-sm text-[#8b9bb0]">
            اختر تسجيلاً من المكتبة أو سجّل مقطعاً جديداً للبدء في التقطيع والتفريغ.
          </p>
        ) : segments.length === 0 ? (
          <p className="py-10 text-center text-sm text-[#8b9bb0]">
            لا توجد مقاطع زمنية بعد. اضغط «تقطيع الكلام تلقائياً بـ VAD المحلي» لاكتشاف الجمل أو «إضافة جملة يدوياً».
          </p>
        ) : (
          <div className="space-y-3">
            {segments.map((seg, idx) => (
              <div
                key={seg.id}
                className="rounded-lg border border-[#232e3b] bg-[#0e1319] p-3.5 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 text-[#97a5b6]">
                    <span className="font-mono tabular-nums text-[#eef2f6]">#{idx + 1}</span>
                    <span dir="ltr" className="font-mono tabular-nums text-cyan-400">
                      {formatDurationMs(seg.startSec)} → {formatDurationMs(seg.endSec)}
                    </span>
                    {seg.isEstimated && (
                      <span className="text-[#8b9bb0]">· تقديري</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onPlaySegment(seg.startSec, seg.endSec)}
                      className="inline-flex items-center gap-1 rounded-md border border-[#2a3747] px-2.5 py-1 text-xs text-emerald-400 hover:bg-[#1a222c] transition-colors"
                    >
                      <Play className="h-3 w-3" aria-hidden="true" />
                      استماع للمقطع
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSegment(seg.id)}
                      aria-label={`حذف الجملة رقم ${idx + 1}`}
                      className="rounded-md p-1.5 text-[#6e7e93] hover:text-red-400 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <textarea
                  dir="rtl"
                  rows={2}
                  value={seg.text}
                  onChange={(e) => handleEditText(seg.id, e.target.value)}
                  placeholder="اكتب أو صحح النص كما نُطق (دارجة مغربية أو عربية فصحى دون تحويل تلقائي)..."
                  className="w-full rounded-md border border-[#232e3b] bg-[#0b0e12] px-3 py-2 text-sm text-[#eef2f6] placeholder:text-[#556578] focus:border-emerald-500 focus:outline-none resize-y"
                />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
