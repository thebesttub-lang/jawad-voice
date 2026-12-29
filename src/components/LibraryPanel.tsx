import React, { useMemo, useState } from 'react';
import { Download, Edit3, Play, Search, Trash2, Check, X } from 'lucide-react';
import { formatBytes, formatDurationHms } from '../audio/transcriptUtils';
import type { ExportFormat, RecordingRecord } from '../audio/types';

interface LibraryPanelProps {
  recordings: RecordingRecord[];
  activeRecordingId: string | null;
  ffmpegAvailable: boolean;
  exportingId: string | null;
  onOpen: (id: string) => void;
  onRename: (id: string, newTitle: string) => void;
  onRequestDelete: (record: RecordingRecord) => void;
  onExportAudio: (record: RecordingRecord, format: ExportFormat, version: 'original' | 'processed') => void;
}

export const LibraryPanel: React.FC<LibraryPanelProps> = ({
  recordings,
  activeRecordingId,
  ffmpegAvailable,
  exportingId,
  onOpen,
  onRename,
  onRequestDelete,
  onExportAudio,
}) => {
  const [query, setQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'microphone' | 'imported' | 'calibration'>('all');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [selectedExportFormat, setSelectedExportFormat] = useState<ExportFormat>('wav24');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return recordings.filter((r) => {
      if (sourceFilter !== 'all' && r.source !== sourceFilter) return false;
      if (!q) return true;
      return r.title.toLowerCase().includes(q) || r.microphoneName.toLowerCase().includes(q);
    });
  }, [recordings, query, sourceFilter]);

  const startRename = (rec: RecordingRecord) => {
    setEditingId(rec.id);
    setEditTitle(rec.title);
  };

  const commitRename = (id: string) => {
    if (editTitle.trim()) onRename(id, editTitle.trim());
    setEditingId(null);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#eef2f6]">مكتبة التسجيلات المحلية</h1>
          <p className="mt-1 text-xs text-[#8b9bb0]">
            جميع التسجيلات مخزنة محلياً في المتصفح (IndexedDB) مع الاحتفاظ الدائم بالنسخة الأصلية دون الكتابة فوقها.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="export-fmt" className="text-xs text-[#8b9bb0]">صيغة التصدير:</label>
          <select
            id="export-fmt"
            value={selectedExportFormat}
            onChange={(e) => setSelectedExportFormat(e.target.value as ExportFormat)}
            className="rounded-lg border border-[#232e3b] bg-[#0d1117] px-3 py-1.5 text-xs text-[#eef2f6] focus:border-emerald-500 focus:outline-none"
          >
            <option value="wav16">WAV PCM 16-bit</option>
            <option value="wav24">WAV PCM 24-bit</option>
            <option value="wav32f">WAV Float 32-bit</option>
            <option value="mp3_128" disabled={!ffmpegAvailable}>MP3 128 kbps (FFmpeg)</option>
            <option value="mp3_192" disabled={!ffmpegAvailable}>MP3 192 kbps (FFmpeg)</option>
            <option value="mp3_256" disabled={!ffmpegAvailable}>MP3 256 kbps (FFmpeg)</option>
            <option value="mp3_320" disabled={!ffmpegAvailable}>MP3 320 kbps (FFmpeg)</option>
          </select>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[220px] max-w-md">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6e7e93]" aria-hidden="true" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث باسم التسجيل أو الميكروفون..."
            aria-label="البحث في المكتبة"
            className="w-full rounded-lg border border-[#232e3b] bg-[#12171e] pr-9 pl-3 py-2 text-sm text-[#eef2f6] placeholder:text-[#6e7e93] focus:border-emerald-500 focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-[#12171e] p-1 border border-[#232e3b]">
          {[
            { id: 'all' as const, label: 'الكل' },
            { id: 'microphone' as const, label: 'ميكروفون' },
            { id: 'imported' as const, label: 'مستورد' },
            { id: 'calibration' as const, label: 'معايرة' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSourceFilter(item.id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                sourceFilter === item.id
                  ? 'bg-[#1f2936] text-[#eef2f6]'
                  : 'text-[#8b9bb0] hover:text-[#eef2f6]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <section className="rounded-xl border border-[#232e3b] bg-[#12171e] overflow-hidden">
        {filtered.length === 0 ? (
          <div className="py-14 text-center px-6">
            <p className="text-sm text-[#97a5b6]">
              {recordings.length === 0 ? 'المكتبة فارغة حالياً.' : 'لا توجد نتائج تطابق بحثك.'}
            </p>
            <p className="mt-1 text-xs text-[#6e7e93]">
              سجّل من الميكروفون أو استورد ملف WAV/MP3 ليظهر هنا مع كل بياناته.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#1d2733]">
            {filtered.map((rec) => {
              const isSelected = rec.id === activeRecordingId;
              const isEditing = editingId === rec.id;
              return (
                <div
                  key={rec.id}
                  className={`flex flex-wrap items-center justify-between gap-4 px-5 py-4 transition-colors ${
                    isSelected ? 'bg-emerald-500/5' : 'hover:bg-[#161d26]'
                  }`}
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    {isEditing ? (
                      <div className="flex items-center gap-2 max-w-md">
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') commitRename(rec.id);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="flex-1 rounded-md border border-emerald-500 bg-[#0d1117] px-2.5 py-1 text-sm text-[#eef2f6] focus:outline-none"
                          aria-label="الاسم الجديد للتسجيل"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => commitRename(rec.id)}
                          aria-label="حفظ الاسم"
                          className="p-1.5 text-emerald-400 hover:bg-[#1a222c] rounded"
                        >
                          <Check className="h-4 w-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          aria-label="إلغاء التعديل"
                          className="p-1.5 text-[#8b9bb0] hover:bg-[#1a222c] rounded"
                        >
                          <X className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    ) : (
                      <p className="truncate text-sm font-semibold text-[#eef2f6]">{rec.title}</p>
                    )}

                    <p className="text-xs text-[#8b9bb0] tabular-nums">
                      <span>{new Date(rec.createdAt).toLocaleString('ar-MA')}</span>
                      <span className="mx-1.5 text-[#3c4d61]" aria-hidden="true">·</span>
                      <span>{formatDurationHms(rec.durationSec)}</span>
                      <span className="mx-1.5 text-[#3c4d61]" aria-hidden="true">·</span>
                      <span>{formatBytes(rec.sizeBytes)}</span>
                      <span className="mx-1.5 text-[#3c4d61]" aria-hidden="true">·</span>
                      <span>{rec.formatLabel}</span>
                      <span className="mx-1.5 text-[#3c4d61]" aria-hidden="true">·</span>
                      <span>{rec.microphoneName}</span>
                    </p>
                    <p className="text-xs text-[#6e7e93]">
                      <span>
                        المعالجة: {rec.processingStatus === 'processed' ? 'Podcast Studio' : rec.processingStatus === 'cleaned' ? 'Clean Voice' : 'الأصلية فقط'}
                      </span>
                      <span className="mx-1.5 text-[#3c4d61]" aria-hidden="true">·</span>
                      <span>
                        التفريغ: {rec.transcript.length > 0 ? `${rec.transcript.length} مقاطع` : 'غير مفرغ'}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onOpen(rec.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-500 transition-colors whitespace-nowrap"
                    >
                      <Play className="h-3.5 w-3.5" aria-hidden="true" />
                      فتح وتشغيل
                    </button>
                    <button
                      type="button"
                      disabled={exportingId === rec.id}
                      onClick={() => onExportAudio(rec, selectedExportFormat, 'processed')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a3747] px-3 py-1.5 text-xs text-[#eef2f6] hover:bg-[#1a222c] disabled:opacity-45 transition-colors whitespace-nowrap"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      {exportingId === rec.id ? 'جارٍ التصدير...' : 'تصدير المعالج'}
                    </button>
                    <button
                      type="button"
                      disabled={exportingId === rec.id}
                      onClick={() => onExportAudio(rec, selectedExportFormat, 'original')}
                      className="rounded-lg border border-[#2a3747] px-3 py-1.5 text-xs text-[#97a5b6] hover:text-[#eef2f6] hover:bg-[#1a222c] transition-colors whitespace-nowrap"
                    >
                      الأصلي
                    </button>
                    <button
                      type="button"
                      onClick={() => startRename(rec)}
                      aria-label={`إعادة تسمية ${rec.title}`}
                      className="rounded-lg border border-[#2a3747] p-1.5 text-[#97a5b6] hover:text-[#eef2f6] hover:bg-[#1a222c] transition-colors"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onRequestDelete(rec)}
                      aria-label={`حذف ${rec.title}`}
                      className="rounded-lg border border-[#2a3747] p-1.5 text-[#97a5b6] hover:text-red-400 hover:border-red-500/40 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
