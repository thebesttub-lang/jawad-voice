import React, { useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, Mic, RefreshCw, Square } from 'lucide-react';
import { calculatePeakDb, calculateRmsDb, detectClipping } from '../audio/dspEngine';
import { describeMediaErrorArabic, type AudioInputDeviceInfo } from '../audio/liveCapture';
import { formatDb } from '../audio/transcriptUtils';
import type { StudioSettings } from '../audio/types';
import { LevelMeterBar } from './LevelMeterBar';
import { WaveformCanvas } from './WaveformCanvas';

interface MicrophonePanelProps {
  devices: AudioInputDeviceInfo[];
  settings: StudioSettings;
  onRefreshDevices: () => void;
  onSelectDevice: (deviceId: string, label: string) => void;
  onUpdateAudioPrefs: (sampleRate: number, bitDepth: 16 | 24 | 32) => void;
}

export const MicrophonePanel: React.FC<MicrophonePanelProps> = ({
  devices,
  settings,
  onRefreshDevices,
  onSelectDevice,
  onUpdateAudioPrefs,
}) => {
  const [testing, setTesting] = useState(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [peakDb, setPeakDb] = useState(-90);
  const [rmsDb, setRmsDb] = useState(-90);
  const [noiseFloorReport, setNoiseFloorReport] = useState<string | null>(null);
  const [isClipping, setIsClipping] = useState(false);
  const [wave, setWave] = useState<Float32Array | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const samplesCollectedRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
    };
  }, []);

  const stopTest = () => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    setTesting(false);
    const arr = samplesCollectedRef.current;
    if (arr.length > 0) {
      const sorted = [...arr].sort((a, b) => a - b);
      const floor = sorted[Math.floor(sorted.length * 0.25)];
      const maxPeak = sorted[sorted.length - 1];
      const verdict =
        floor > -38
          ? 'ضوضاء الخلفية مرتفعة نسبياً — يُنصح بتفعيل تقليل الضوضاء المتوسط أو العالي.'
          : floor > -50
            ? 'ضوضاء الخلفية مقبولة — نمط Clean Voice أو Low Noise Suppression مناسب.'
            : 'غرفة هادئة ممتازة للتسجيل الاحترافي.';
      setNoiseFloorReport(`متوسط الضوضاء: ${formatDb(floor)} · أعلى ذروة: ${formatDb(maxPeak)} — ${verdict}`);
    }
  };

  const startTest = async () => {
    setTestError(null);
    setNoiseFloorReport(null);
    samplesCollectedRef.current = [];
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          deviceId: settings.selectedDeviceId !== 'default' ? { ideal: settings.selectedDeviceId } : undefined,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const src = ctx.createMediaStreamSource(stream);
      const proc = ctx.createScriptProcessor(2048, 1, 1);
      const zero = ctx.createGain();
      zero.gain.value = 0;

      proc.onaudioprocess = (ev) => {
        const data = ev.inputBuffer.getChannelData(0);
        const copy = new Float32Array(data.length);
        copy.set(data);
        const p = calculatePeakDb(copy);
        const r = calculateRmsDb(copy);
        samplesCollectedRef.current.push(r);
        setPeakDb(p);
        setRmsDb(r);
        setIsClipping(detectClipping(copy).isClipping);
        setWave(copy);
      };

      src.connect(proc);
      proc.connect(zero);
      zero.connect(ctx.destination);
      setTesting(true);

      cleanupRef.current = () => {
        proc.disconnect();
        src.disconnect();
        zero.disconnect();
        for (const t of stream.getTracks()) t.stop();
        void ctx.close().catch(() => undefined);
      };
    } catch (err) {
      setTestError(describeMediaErrorArabic(err));
      setTesting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-[#eef2f6]">إعدادات الميكروفون واختبار الضوضاء</h1>
          <p className="mt-1 text-xs text-[#8b9bb0]">
            اكتشف أجهزة الإدخال المتصلة، واختر الميكروفون الافتراضي، واختبر مستوى الإشارة وضوضاء الغرفة قبل التسجيل.
          </p>
        </div>
        <button
          type="button"
          onClick={onRefreshDevices}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a3747] px-3.5 py-2 text-xs text-[#cbd5e1] hover:bg-[#1a222c] transition-colors whitespace-nowrap shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          تحديث قائمة الأجهزة
        </button>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="lg:col-span-6 rounded-xl border border-[#232e3b] bg-[#12171e] p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#eef2f6] pb-3 border-b border-[#1d2733]">
            أجهزة الإدخال المكتشفة
          </h2>
          {devices.length === 0 ? (
            <div className="rounded-lg border border-[#232e3b] bg-[#0e1319] p-4 text-xs text-[#97a5b6]">
              لم تُكشف أجهزة ميكروفون في هذه الجلسة حتى الآن. عند توصيل ميكروفون أو منح الإذن، اضغط «تحديث قائمة الأجهزة».
            </div>
          ) : (
            <div className="space-y-2">
              {devices.map((dev) => {
                const selected = dev.deviceId === settings.selectedDeviceId;
                return (
                  <button
                    key={dev.deviceId}
                    type="button"
                    onClick={() => onSelectDevice(dev.deviceId, dev.label)}
                    className={`w-full rounded-lg border px-4 py-3 text-right transition-colors ${
                      selected
                        ? 'border-emerald-500/60 bg-emerald-500/10'
                        : 'border-[#232e3b] bg-[#0e1319] hover:border-[#334357]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2 text-sm text-[#eef2f6] min-w-0">
                        <Mic className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                        <span className="truncate">{dev.label}</span>
                      </span>
                      <span className="text-xs text-[#8b9bb0] shrink-0">
                        {selected ? 'مختار' : dev.isDefault ? 'افتراضي' : ''}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          <div className="pt-4 border-t border-[#1d2733] grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pref-sr" className="block text-xs text-[#8b9bb0] mb-1">معدل العينات المفضل</label>
              <select
                id="pref-sr"
                value={settings.preferredSampleRate}
                onChange={(e) => onUpdateAudioPrefs(Number(e.target.value), settings.preferredBitDepth)}
                className="w-full rounded-lg border border-[#232e3b] bg-[#0d1117] px-3 py-2 text-sm text-[#eef2f6] focus:border-emerald-500 focus:outline-none"
              >
                <option value={48000}>48000 Hz (موصى به للبث والفيديو)</option>
                <option value={44100}>44100 Hz (جودة CD)</option>
                <option value={16000}>16000 Hz (مناسب للتفريغ فقط)</option>
              </select>
            </div>
            <div>
              <label htmlFor="pref-depth" className="block text-xs text-[#8b9bb0] mb-1">عمق البت (WAV)</label>
              <select
                id="pref-depth"
                value={settings.preferredBitDepth}
                onChange={(e) => onUpdateAudioPrefs(settings.preferredSampleRate, Number(e.target.value) as 16 | 24 | 32)}
                className="w-full rounded-lg border border-[#232e3b] bg-[#0d1117] px-3 py-2 text-sm text-[#eef2f6] focus:border-emerald-500 focus:outline-none"
              >
                <option value={16}>16-bit PCM (توافق واسع)</option>
                <option value={24}>24-bit PCM (ديناميكية عالية)</option>
                <option value={32}>32-bit Float (وسيط احترافي)</option>
              </select>
            </div>
          </div>
          <p className="text-[11px] text-[#6e7e93]">
            ملاحظة: يكتشف المحرك القدرات الفعلية لعتاد الجهاز تلقائياً ويعرض معدل العينات الحقيقي عند بدء التسجيل.
          </p>
        </section>

        <section className="lg:col-span-6 rounded-xl border border-[#232e3b] bg-[#12171e] p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-[#1d2733]">
            <h2 className="text-sm font-semibold text-[#eef2f6]">اختبار مستوى الصوت وضوضاء الخلفية</h2>
            {!testing ? (
              <button
                type="button"
                onClick={startTest}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
              >
                <Activity className="h-3.5 w-3.5" aria-hidden="true" />
                بدء الاختبار
              </button>
            ) : (
              <button
                type="button"
                onClick={stopTest}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-red-500 transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="h-3.5 w-3.5" aria-hidden="true" />
                إيقاف وحساب الضوضاء
              </button>
            )}
          </div>

          <WaveformCanvas samples={wave} liveMode={testing} accentColor="#22d3ee" height={120} ariaLabel="موجة اختبار الميكروفون" />

          <div className="space-y-3">
            <LevelMeterBar label="ذروة الإشارة (Peak)" db={peakDb} isClipping={isClipping} />
            <LevelMeterBar label="المستوى المتوسط (RMS)" db={rmsDb} highlightColor="cyan" />
          </div>

          {testError && (
            <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" aria-hidden="true" />
              <span>{testError}</span>
            </div>
          )}

          {noiseFloorReport && (
            <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200">
              {noiseFloorReport}
            </div>
          )}

          <p className="text-xs leading-relaxed text-[#8b9bb0]">
            لاختبار ضوضاء الغرفة بدقة: اضغط «بدء الاختبار» وابقَ صامتاً لمدة 5 ثوانٍ، ثم تحدث بمستوى صوتك الطبيعي واضغط «إيقاف وحساب الضوضاء».
          </p>
        </section>
      </div>
    </div>
  );
};
