import React, { useEffect, useState } from 'react';
import { FileCode2, HardDrive, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { LOCAL_MODEL_CATALOG } from '../audio/presets';
import type { LogEntry, ServerHealth, StudioSettings } from '../audio/types';

interface SettingsModelsPanelProps {
  health: ServerHealth | null;
  browserStorage: { usageMb: number; quotaMb: number } | null;
  settings: StudioSettings;
  logs: LogEntry[];
  onRefreshHealth: () => void;
  onClearLogs: () => void;
  onUpdateBackupPref: (autoSaveChunks: boolean, autoBackupEnabled: boolean) => void;
}

export const SettingsModelsPanel: React.FC<SettingsModelsPanelProps> = ({
  health,
  browserStorage,
  settings,
  logs,
  onRefreshHealth,
  onClearLogs,
  onUpdateBackupPref,
}) => {
  const [desktopFiles, setDesktopFiles] = useState<string[]>([]);
  const [selectedDesktopFile, setSelectedDesktopFile] = useState<string | null>(null);
  const [selectedFileContent, setSelectedFileContent] = useState<string>('');
  const [loadingFile, setLoadingFile] = useState(false);

  useEffect(() => {
    fetch('/api/desktop-manifest')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.files) setDesktopFiles(data.files as string[]);
      })
      .catch(() => undefined);
  }, []);

  const inspectFile = async (filePath: string) => {
    setSelectedDesktopFile(filePath);
    setLoadingFile(true);
    try {
      const res = await fetch(`/api/desktop-file?path=${encodeURIComponent(filePath)}`);
      if (res.ok) {
        const data = await res.json();
        setSelectedFileContent(String(data.content ?? ''));
      } else {
        setSelectedFileContent('تعذر قراءة الملف.');
      }
    } catch {
      setSelectedFileContent('تعذر الاتصال بالخادم المحلي لقراءة الملف.');
    } finally {
      setLoadingFile(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#eef2f6]">الإعدادات والنماذج المحلية وحزمة Windows 11</h1>
          <p className="mt-1 text-xs text-[#8b9bb0]">
            تشخيص حالة المحركات المحلية، وفحص التخزين، وسجل الأخطاء الخالي من البيانات الصوتية، واستعراض ملفات تطبيق PySide6 لنظام Windows 11.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefreshHealth}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a3747] px-3.5 py-2 text-xs text-[#cbd5e1] hover:bg-[#1a222c] transition-colors whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          إعادة فحص البيئة
        </button>
      </div>

      {/* System Diagnostics & Privacy */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-5 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#1d2733]">
            <HardDrive className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#eef2f6]">تشخيص البيئة والتخزين المحلي</h2>
          </div>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1.5 border-b border-[#1a232e]">
              <span className="text-[#8b9bb0]">النظام الحالي</span>
              <span className="font-mono text-[#eef2f6]">{health?.platform ?? 'غير متصل بالخادم'}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-[#1a232e]">
              <span className="text-[#8b9bb0]">المعالج والذاكرة</span>
              <span className="font-mono tabular-nums text-[#eef2f6]">
                {health ? `${health.cpus} أنوية · ${health.freeMemMb} / ${health.totalMemMb} MB متاح` : '—'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-[#1a232e]">
              <span className="text-[#8b9bb0]">مساحة القرص المتاحة</span>
              <span className="font-mono tabular-nums text-emerald-400">
                {health?.freeDiskGb !== null && health?.freeDiskGb !== undefined ? `${health.freeDiskGb} GB` : 'غير متاح'}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-[#1a232e]">
              <span className="text-[#8b9bb0]">حالة FFmpeg المحلي</span>
              <span className={health?.ffmpegAvailable ? 'text-emerald-400' : 'text-red-400'}>
                {health?.ffmpegAvailable ? 'متاح وجاهز' : 'غير متوفر'}
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-[#8b9bb0]">تخزين المتصفح (IndexedDB)</span>
              <span className="font-mono tabular-nums text-[#eef2f6]">
                {browserStorage
                  ? `${browserStorage.usageMb.toFixed(2)} MB / ${browserStorage.quotaMb.toFixed(0)} MB`
                  : 'غير مدعوم'}
              </span>
            </div>
          </div>

          <div className="pt-3 border-t border-[#1d2733] space-y-2.5 text-xs">
            <label className="flex items-center gap-2 text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoSaveChunks}
                onChange={(e) => onUpdateBackupPref(e.target.checked, settings.autoBackupEnabled)}
                className="accent-emerald-500 h-4 w-4"
              />
              الحفظ التلقائي المرحلي أثناء التسجيل للاستعادة بعد الأعطال
            </label>
            <label className="flex items-center gap-2 text-[#cbd5e1] cursor-pointer">
              <input
                type="checkbox"
                checked={settings.autoBackupEnabled}
                onChange={(e) => onUpdateBackupPref(settings.autoSaveChunks, e.target.checked)}
                className="accent-emerald-500 h-4 w-4"
              />
              الاحتفاظ بالنسخة الأصلية دائماً ومنع الاستبدال أو الحذف التلقائي
            </label>
          </div>
        </section>

        <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-5 space-y-4">
          <div className="flex items-center gap-2 pb-3 border-b border-[#1d2733]">
            <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#eef2f6]">الخصوصية والعمل دون إنترنت</h2>
          </div>
          <ul className="space-y-2 text-xs leading-relaxed text-[#97a5b6] list-disc pr-4">
            <li>لا يُرسل أي صوت أو نص أو إحصاءات استخدام إلى خوادم خارجية.</li>
            <li>التسجيل ومعالجة الصوت (High-pass، تنقية الضوضاء، البوابة، AGC، EQ، Compressor، De-esser، Limiter، VAD) تعمل محلياً بالكامل.</li>
            <li>تصدير MP3 وقياس LUFS الدقيق (<span className="font-mono">ebur128</span>) ينفَّذان عبر نسخة FFmpeg المحلية على الخادم فقط.</li>
            <li>السجل المحلي أدناه يخلو تماماً من أي محتوى صوتي أو نصوص مفرغة.</li>
          </ul>
          <div className="rounded-lg border border-[#232e3b] bg-[#0e1319] p-3 text-xs text-[#8b9bb0]">
            مكان حفظ تسجيلاتك: <span className="text-[#eef2f6]">{settings.defaultSaveLabel}</span>
          </div>
        </section>
      </div>

      {/* Local Model Catalog */}
      <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-5 space-y-4">
        <h2 className="text-sm font-semibold text-[#eef2f6] pb-3 border-b border-[#1d2733]">
          كتالوج نماذج التفريغ المحلية (Whisper / faster-whisper)
        </h2>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-[#8b9bb0] border-b border-[#1d2733]">
                <th className="py-2 text-right font-medium">النموذج</th>
                <th className="py-2 text-right font-medium">الحجم</th>
                <th className="py-2 text-right font-medium">RAM المطلوبة</th>
                <th className="py-2 text-right font-medium">العربية الفصحى</th>
                <th className="py-2 text-right font-medium">الدارجة المغربية</th>
                <th className="py-2 text-right font-medium">الحالة المحلية</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1d2733]">
              {LOCAL_MODEL_CATALOG.map((m) => {
                const installed = health?.installedModels?.some((x) => x.toLowerCase().includes(m.id)) ?? false;
                return (
                  <tr key={m.id}>
                    <td className="py-2.5 font-mono text-[#eef2f6]">{m.name}</td>
                    <td className="py-2.5 tabular-nums text-[#97a5b6]">{m.sizeMb} MB</td>
                    <td className="py-2.5 tabular-nums text-[#97a5b6]">{m.ramRequiredGb} GB</td>
                    <td className="py-2.5 text-[#cbd5e1]">{m.arabicQualityAr}</td>
                    <td className="py-2.5 text-[#97a5b6]">{m.darijaQualityAr}</td>
                    <td className={`py-2.5 ${installed ? 'text-emerald-400' : 'text-amber-400'}`}>
                      {installed ? 'مثبت' : 'غير مثبت'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Windows 11 PySide6 Desktop Source Package Inspector */}
      <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 pb-3 border-b border-[#1d2733]">
          <div className="flex items-center gap-2">
            <FileCode2 className="h-4 w-4 text-cyan-400" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-[#eef2f6]">
              حزمة تطبيق Windows 11 الأصلي (Python 3.11 + PySide6 + PyInstaller + Inno Setup)
            </h2>
          </div>
          <span className="font-mono text-xs text-[#8b9bb0] tabular-nums">{desktopFiles.length} ملف</span>
        </div>
        <p className="text-xs leading-relaxed text-[#97a5b6]">
          هذا المجلد يحتوي على البنية المصدرية الكاملة لتطبيق سطح المكتب الأصلي الجاهز للتجميع إلى <span className="font-mono">.exe</span> ومثبّت Windows 11 على جهازك. ملاحظة: لم يتم تشغيل <span className="font-mono">PySide6</span> أو إنتاج ملف <span className="font-mono">.exe</span> فعلياً داخل هذه الحاوية لأنها بيئة Linux.
        </p>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="lg:col-span-4 space-y-1 max-h-72 overflow-y-auto pl-1">
            {desktopFiles.length === 0 ? (
              <p className="text-xs text-[#6e7e93]">لم يتم تحميل قائمة ملفات desktop/ بعد.</p>
            ) : (
              desktopFiles.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => inspectFile(f)}
                  dir="ltr"
                  className={`w-full truncate rounded-md px-3 py-1.5 text-left font-mono text-xs transition-colors ${
                    selectedDesktopFile === f
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                      : 'text-[#97a5b6] hover:bg-[#1a222c] hover:text-[#eef2f6]'
                  }`}
                >
                  {f}
                </button>
              ))
            )}
          </div>
          <div className="lg:col-span-8">
            <pre
              dir="ltr"
              className="h-72 overflow-auto rounded-lg border border-[#232e3b] bg-[#0b0e12] p-3.5 font-mono text-[11px] leading-relaxed text-[#cbd5e1]"
            >
              {loadingFile
                ? 'Loading...'
                : selectedFileContent || 'اختر أي ملف من القائمة لاستعراض الشيفرة المصدرية لنسخة Windows 11.'}
            </pre>
          </div>
        </div>
      </section>

      {/* Local Privacy-Safe Logs */}
      <section className="rounded-xl border border-[#232e3b] bg-[#12171e] p-5 space-y-3">
        <div className="flex items-center justify-between pb-3 border-b border-[#1d2733]">
          <h2 className="text-sm font-semibold text-[#eef2f6]">سجل الأحداث والأخطاء المحلي</h2>
          <button
            type="button"
            onClick={onClearLogs}
            className="inline-flex items-center gap-1 rounded-lg border border-[#2a3747] px-3 py-1.5 text-xs text-[#97a5b6] hover:text-red-400 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            مسح السجل
          </button>
        </div>
        {logs.length === 0 ? (
          <p className="py-4 text-xs text-[#6e7e93]">السجل فارغ حالياً.</p>
        ) : (
          <div className="max-h-52 overflow-y-auto divide-y divide-[#1a232e] text-xs font-mono">
            {logs.map((entry, idx) => (
              <div key={entry.id ?? idx} className="flex flex-wrap items-start gap-3 py-2">
                <span className="text-[#6e7e93] tabular-nums shrink-0">
                  {new Date(entry.timestamp).toLocaleTimeString('en-GB')}
                </span>
                <span
                  className={
                    entry.level === 'error'
                      ? 'text-red-400'
                      : entry.level === 'warn'
                        ? 'text-amber-400'
                        : 'text-emerald-400'
                  }
                >
                  [{entry.level}]
                </span>
                <span className="text-cyan-400 shrink-0">{entry.module}</span>
                <span className="font-sans text-[#cbd5e1]">{entry.message}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
