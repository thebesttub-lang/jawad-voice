import { calculatePeakDb, calculateRmsDb, detectClipping } from './dspEngine';

export interface LiveMeterSnapshot {
  peakDb: number;
  rmsDb: number;
  isClipping: boolean;
  isTooQuiet: boolean;
  isTooLoud: boolean;
  waveform: Float32Array;
  sampleRate: number;
  durationSec: number;
}

export interface AudioInputDeviceInfo {
  deviceId: string;
  label: string;
  isDefault: boolean;
}

export async function enumerateAudioInputDevices(): Promise<AudioInputDeviceInfo[]> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
    return [];
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  const inputs = devices.filter((d) => d.kind === 'audioinput');
  return inputs.map((d, idx) => ({
    deviceId: d.deviceId || `input-${idx}`,
    label: d.label || `ميكروفون ${idx + 1} (يلزم إذن الميكروفون لعرض الاسم الكامل)`,
    isDefault: d.deviceId === 'default' || idx === 0,
  }));
}

export function mergeFloat32Chunks(chunks: Float32Array[]): Float32Array {
  const totalLen = chunks.reduce((sum, c) => sum + c.length, 0);
  const out = new Float32Array(totalLen);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

export function describeMediaErrorArabic(err: unknown): string {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'لم يتم العثور على أي ميكروفون متصل بهذا الجهاز. يمكنك استيراد ملف WAV/MP3 أو استخدام إشارة المعايرة الاختبارية لاختبار المعالجة.';
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return 'تم رفض إذن الوصول إلى الميكروفون. فعّل إذن الميكروفون من إعدادات المتصفح ثم أعد المحاولة.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'الميكروفون مستخدم حالياً من تطبيق آخر أو تعذر فتحه من نظام التشغيل.';
  }
  if (name === 'OverconstrainedError') {
    return 'الميكروفون المختار غير متوافق مع معدل العينات المطلوب. اختر جهازاً آخر أو الوضع الافتراضي.';
  }
  return `تعذر تشغيل التسجيل الصوتي: ${msg}`;
}

export interface LiveRecorderHandle {
  sessionId: string;
  sampleRate: number;
  deviceLabel: string;
  pause: () => void;
  resume: () => void;
  stop: () => Promise<{ samples: Float32Array; sampleRate: number; durationSec: number; deviceLabel: string }>;
  cancel: () => void;
}

export interface LiveRecorderOptions {
  deviceId?: string;
  preferredSampleRate?: number;
  echoCancellation?: boolean;
  noiseSuppression?: boolean;
  autoGainControl?: boolean;
  onMeter: (snapshot: LiveMeterSnapshot) => void;
  onChunk?: (sessionId: string, chunkIndex: number, sampleRate: number, samples: Float32Array) => void;
  onDeviceLost?: (message: string) => void;
}

/**
 * Real Web Audio microphone capture engine storing pure uncompressed Float32 PCM chunks.
 * Supports Pause/Resume/Stop, chunked recovery callback, live metering, and mic disconnect detection.
 */
export async function startLiveRecording(options: LiveRecorderOptions): Promise<LiveRecorderHandle> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    throw new Error('المتصفح الحالي لا يدعم التقاط الصوت عبر MediaDevices API.');
  }

  const audioConstraints: MediaTrackConstraints = {
    echoCancellation: Boolean(options.echoCancellation),
    noiseSuppression: Boolean(options.noiseSuppression),
    autoGainControl: Boolean(options.autoGainControl),
    channelCount: 1,
  };
  if (options.deviceId && options.deviceId !== 'default') {
    audioConstraints.deviceId = { ideal: options.deviceId };
  }
  if (options.preferredSampleRate) {
    audioConstraints.sampleRate = { ideal: options.preferredSampleRate };
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints, video: false });
  const track = stream.getAudioTracks()[0];
  const deviceLabel = track?.label || 'الميكروفون الافتراضي';

  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  const sampleRate = ctx.sampleRate;
  const source = ctx.createMediaStreamSource(stream);

  const processor = ctx.createScriptProcessor(4096, 1, 1);
  const silentGain = ctx.createGain();
  silentGain.gain.value = 0;

  const sessionId = `rec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const allChunks: Float32Array[] = [];
  let pendingRecoverySamples: Float32Array[] = [];
  let pendingLength = 0;
  let chunkIndex = 0;
  let totalSamples = 0;
  let paused = false;
  let stopped = false;

  const recoveryThresholdSamples = sampleRate * 4; // auto-save every ~4 seconds

  const onTrackEnded = () => {
    if (!stopped) {
      options.onDeviceLost?.('تم فصل الميكروفون أو إيقافه أثناء التسجيل. تم الاحتفاظ بما سُجِّل حتى الآن بأمان.');
    }
  };
  track?.addEventListener('ended', onTrackEnded);

  processor.onaudioprocess = (event: AudioProcessingEvent) => {
    if (paused || stopped) return;
    const input = event.inputBuffer.getChannelData(0);
    const copy = new Float32Array(input.length);
    copy.set(input);
    allChunks.push(copy);
    totalSamples += copy.length;

    if (options.onChunk) {
      pendingRecoverySamples.push(copy);
      pendingLength += copy.length;
      if (pendingLength >= recoveryThresholdSamples) {
        const merged = mergeFloat32Chunks(pendingRecoverySamples);
        options.onChunk(sessionId, chunkIndex++, sampleRate, merged);
        pendingRecoverySamples = [];
        pendingLength = 0;
      }
    }

    const peakDb = calculatePeakDb(copy);
    const rmsDb = calculateRmsDb(copy);
    const { isClipping } = detectClipping(copy);

    options.onMeter({
      peakDb,
      rmsDb,
      isClipping,
      isTooQuiet: peakDb < -30,
      isTooLoud: peakDb > -1.5 || isClipping,
      waveform: copy,
      sampleRate,
      durationSec: totalSamples / sampleRate,
    });
  };

  source.connect(processor);
  processor.connect(silentGain);
  silentGain.connect(ctx.destination);

  const cleanup = async () => {
    track?.removeEventListener('ended', onTrackEnded);
    processor.disconnect();
    source.disconnect();
    silentGain.disconnect();
    for (const t of stream.getTracks()) t.stop();
    if (ctx.state !== 'closed') {
      await ctx.close().catch(() => undefined);
    }
  };

  return {
    sessionId,
    sampleRate,
    deviceLabel,
    pause: () => {
      paused = true;
    },
    resume: () => {
      paused = false;
    },
    stop: async () => {
      stopped = true;
      await cleanup();
      const samples = mergeFloat32Chunks(allChunks);
      return {
        samples,
        sampleRate,
        durationSec: samples.length / Math.max(sampleRate, 1),
        deviceLabel,
      };
    },
    cancel: () => {
      stopped = true;
      void cleanup();
    },
  };
}

/**
 * Decodes any browser-supported audio file (WAV/MP3/OGG/WebM/M4A) into mono Float32Array PCM.
 */
export async function decodeUploadedAudioFile(file: File): Promise<{
  samples: Float32Array;
  sampleRate: number;
  channels: number;
}> {
  const arrBuf = await file.arrayBuffer();
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const audioBuf = await ctx.decodeAudioData(arrBuf.slice(0));
    const channels = audioBuf.numberOfChannels;
    const len = audioBuf.length;
    const mono = new Float32Array(len);
    for (let ch = 0; ch < channels; ch++) {
      const data = audioBuf.getChannelData(ch);
      for (let i = 0; i < len; i++) mono[i] += data[i] / channels;
    }
    return {
      samples: mono,
      sampleRate: audioBuf.sampleRate,
      channels,
    };
  } finally {
    if (ctx.state !== 'closed') {
      await ctx.close().catch(() => undefined);
    }
  }
}
