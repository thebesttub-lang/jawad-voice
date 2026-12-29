import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileText,
  FolderOpen,
  Headphones,
  LayoutDashboard,
  Mic,
  Pause,
  Play,
  Settings,
  Sliders,
  Volume2,
} from 'lucide-react';
import {
  analyzeAudioMetrics,
  detectSpeechSegmentsVad,
  encodeWav,
  generateCalibrationSignal,
  parseWav,
  processAudioPipeline,
} from './audio/dspEngine';
import {
  decodeUploadedAudioFile,
  describeMediaErrorArabic,
  enumerateAudioInputDevices,
  mergeFloat32Chunks,
  startLiveRecording,
  type AudioInputDeviceInfo,
  type LiveMeterSnapshot,
  type LiveRecorderHandle,
} from './audio/liveCapture';
import {
  BUILT_IN_PRESETS,
  CLEAN_VOICE_SETTINGS,
  DEFAULT_STUDIO_SETTINGS,
  ORIGINAL_SETTINGS,
  PODCAST_STUDIO_SETTINGS,
} from './audio/presets';
import { createEditableSegmentsFromVad, formatDurationMs, sanitizeArabicFilename } from './audio/transcriptUtils';
import type {
  ActiveTab,
  ExportFormat,
  LanguageMode,
  LogEntry,
  PlaybackVersion,
  PresetDefinition,
  ProcessingMode,
  ProcessingSettings,
  RecordingRecord,
  ServerHealth,
  StudioSettings,
  TranscriptSegment,
  VadSegment,
} from './audio/types';
import { ConfirmDialog } from './components/ConfirmDialog';
import { LibraryPanel } from './components/LibraryPanel';
import { MicrophonePanel } from './components/MicrophonePanel';
import { PlayerComparePanel } from './components/PlayerComparePanel';
import { ProcessingPanel } from './components/ProcessingPanel';
import { RecordingWorkspace } from './components/RecordingWorkspace';
import { SettingsModelsPanel } from './components/SettingsModelsPanel';
import { TranscriptionPanel } from './components/TranscriptionPanel';
import {
  appendLog,
  clearLogs,
  clearRecoverySession,
  deleteCustomPreset,
  deleteRecording,
  estimateBrowserStorage,
  listCustomPresets,
  listLogs,
  listRecordings,
  listRecoveryChunks,
  loadStudioSettings,
  saveCustomPreset,
  saveRecording,
  saveRecoveryChunk,
  saveStudioSettings,
} from './storage/studioDb';

const EMPTY_METER: LiveMeterSnapshot = {
  peakDb: -90,
  rmsDb: -90,
  isClipping: false,
  isTooQuiet: false,
  isTooLoud: false,
  waveform: new Float32Array(0),
  sampleRate: 48000,
  durationSec: 0,
};

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [settings, setSettings] = useState<StudioSettings>(DEFAULT_STUDIO_SETTINGS);
  const [processingSettings, setProcessingSettings] = useState<ProcessingSettings>({ ...PODCAST_STUDIO_SETTINGS });
  const [customPresets, setCustomPresets] = useState<PresetDefinition[]>([]);
  const [recordings, setRecordings] = useState<RecordingRecord[]>([]);
  const [activeRecordingId, setActiveRecordingId] = useState<string | null>(null);
  const [devices, setDevices] = useState<AudioInputDeviceInfo[]>([]);
  const [logs, setLogs] = useState<LogEntry[]>([]);
  const [health, setHealth] = useState<ServerHealth | null>(null);
  const [browserStorage, setBrowserStorage] = useState<{ usageMb: number; quotaMb: number } | null>(null);

  // Live recording state
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [liveMeter, setLiveMeter] = useState<LiveMeterSnapshot>(EMPTY_METER);
  const [recordingError, setRecordingError] = useState<string | null>(null);
  const [recoveryAvailable, setRecoveryAvailable] = useState(false);
  const recorderRef = useRef<LiveRecorderHandle | null>(null);

  // Active decoded buffers for A/B/C comparison
  const [originalSamples, setOriginalSamples] = useState<Float32Array | null>(null);
  const [cleanedSamples, setCleanedSamples] = useState<Float32Array | null>(null);
  const [processedSamples, setProcessedSamples] = useState<Float32Array | null>(null);
  const [activeSampleRate, setActiveSampleRate] = useState<number>(48000);
  const [vadSegments, setVadSegments] = useState<VadSegment[]>([]);

  // Audio playback engine (synchronized A/B/C)
  const [activeVersion, setActiveVersion] = useState<PlaybackVersion>('processed');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [volume, setVolume] = useState(0.9);
  const [loop, setLoop] = useState(false);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const gainNodeRef = useRef<GainNode | null>(null);
  const sourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const playStartCtxTimeRef = useRef(0);
  const playStartOffsetRef = useRef(0);
  const rafRef = useRef<number | null>(null);
  const stopAtSecRef = useRef<number | null>(null);

  // UI feedback, FFmpeg & confirmation dialogs
  const [notice, setNotice] = useState<{ type: 'info' | 'success' | 'error'; text: string } | null>(null);
  const [processingBusy, setProcessingBusy] = useState(false);
  const [analyzingFfmpeg, setAnalyzingFfmpeg] = useState(false);
  const [exportingId, setExportingId] = useState<string | null>(null);
  const [ffmpegMetrics, setFfmpegMetrics] = useState<{
    integratedLufs: number | null;
    loudnessRangeLu: number | null;
    truePeakDb: number | null;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RecordingRecord | null>(null);

  // Transcript undo/redo history for active recording
  const [undoStack, setUndoStack] = useState<TranscriptSegment[][]>([]);
  const [redoStack, setRedoStack] = useState<TranscriptSegment[][]>([]);

  const activeRecording = useMemo(
    () => recordings.find((r) => r.id === activeRecordingId) ?? null,
    [recordings, activeRecordingId]
  );

  const allPresets = useMemo(() => [...BUILT_IN_PRESETS, ...customPresets], [customPresets]);

  const showNotice = useCallback((type: 'info' | 'success' | 'error', text: string) => {
    setNotice({ type, text });
  }, []);

  const logEvent = useCallback(async (level: 'info' | 'warn' | 'error', module: string, message: string) => {
    await appendLog({ level, module, message });
    const updated = await listLogs();
    setLogs(updated);
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const res = await fetch('/api/health');
      if (res.ok) {
        const data = (await res.json()) as ServerHealth;
        setHealth(data);
      }
    } catch {
      // Offline mode: local browser studio remains usable without backend
    }
    const est = await estimateBrowserStorage();
    setBrowserStorage(est);
  }, []);

  const refreshDevices = useCallback(async () => {
    try {
      const found = await enumerateAudioInputDevices();
      setDevices(found);
      if (found.length > 0 && settings.selectedDeviceId !== 'default') {
        const stillExists = found.some((d) => d.deviceId === settings.selectedDeviceId);
        if (!stillExists) {
          const fallback = found[0];
          const nextSettings = { ...settings, selectedDeviceId: fallback.deviceId, selectedDeviceLabel: fallback.label };
          setSettings(nextSettings);
          await saveStudioSettings(nextSettings);
          showNotice('info', `اختفى الميكروفون السابق — تم التحويل تلقائياً إلى: ${fallback.label}`);
          void logEvent('warn', 'DeviceManager', `Fallback to device: ${fallback.label}`);
        }
      }
    } catch {
      setDevices([]);
    }
  }, [logEvent, settings, showNotice]);

  // Initial local hydration
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [loadedSettings, loadedPresets, loadedRecs, loadedLogs, chunks] = await Promise.all([
          loadStudioSettings(),
          listCustomPresets(),
          listRecordings(),
          listLogs(),
          listRecoveryChunks(),
        ]);
        if (!mounted) return;
        setSettings(loadedSettings);
        setCustomPresets(loadedPresets);
        setRecordings(loadedRecs);
        setLogs(loadedLogs);
        setRecoveryAvailable(chunks.length > 0);
        if (loadedRecs.length > 0) setActiveRecordingId(loadedRecs[0].id);
        await refreshHealth();
        const found = await enumerateAudioInputDevices().catch(() => []);
        if (mounted) setDevices(found);
        void logEvent('info', 'Studio', 'تم تشغيل الجلسة المحلية.');
      } catch (err) {
        if (mounted) {
          showNotice('error', err instanceof Error ? err.message : 'تعذر تحميل البيانات المحلية.');
        }
      }
    })();

    const onDeviceChange = () => {
      void refreshDevices();
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);
    return () => {
      mounted = false;
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Prevent accidental close while recording
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (recordingState !== 'idle') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [recordingState]);

  const stopPlayback = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.onended = null;
        sourceNodeRef.current.stop();
        sourceNodeRef.current.disconnect();
      } catch {
        // Already stopped
      }
      sourceNodeRef.current = null;
    }
    stopAtSecRef.current = null;
    setIsPlaying(false);
  }, []);

  // Decode and generate A/B/C versions when activeRecording changes
  useEffect(() => {
    stopPlayback();
    setCurrentTimeSec(0);
    setFfmpegMetrics(null);
    setUndoStack([]);
    setRedoStack([]);
    if (!activeRecording) {
      setOriginalSamples(null);
      setCleanedSamples(null);
      setProcessedSamples(null);
      setVadSegments([]);
      return;
    }
    try {
      const parsed = parseWav(activeRecording.originalWav);
      setActiveSampleRate(parsed.sampleRate);
      setOriginalSamples(parsed.samples);
      const cleaned = processAudioPipeline(parsed.samples, parsed.sampleRate, CLEAN_VOICE_SETTINGS);
      const procCfg = activeRecording.processingSettings.mode === 'podcast_studio'
        ? activeRecording.processingSettings
        : PODCAST_STUDIO_SETTINGS;
      const processed = processAudioPipeline(parsed.samples, parsed.sampleRate, procCfg);
      setCleanedSamples(cleaned);
      setProcessedSamples(processed);
      setVadSegments(detectSpeechSegmentsVad(parsed.samples, parsed.sampleRate));
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'ملف الصوت تالف أو غير مدعوم.');
      void logEvent('error', 'AudioEngine', 'Failed to decode WAV buffer from library.');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeRecordingId]);

  const getSamplesForVersion = useCallback(
    (v: PlaybackVersion): Float32Array | null => {
      if (v === 'original') return originalSamples;
      if (v === 'cleaned') return cleanedSamples ?? originalSamples;
      return processedSamples ?? originalSamples;
    },
    [originalSamples, cleanedSamples, processedSamples]
  );

  const startPlaybackFrom = useCallback(
    (version: PlaybackVersion, offsetSec: number, stopAtSec?: number | null, samplesOverride?: Float32Array | null) => {
      const samples = samplesOverride ?? getSamplesForVersion(version);
      if (!samples || samples.length === 0) return;

      stopPlayback();
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }
      if (!gainNodeRef.current) {
        gainNodeRef.current = ctx.createGain();
        gainNodeRef.current.connect(ctx.destination);
      }
      gainNodeRef.current.gain.value = volume;

      const audioBuffer = ctx.createBuffer(1, samples.length, activeSampleRate);
      audioBuffer.getChannelData(0).set(samples);

      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;
      src.loop = loop && stopAtSec == null;
      src.connect(gainNodeRef.current);

      const safeOffset = Math.max(0, Math.min(offsetSec, Math.max(0, audioBuffer.duration - 0.01)));
      playStartCtxTimeRef.current = ctx.currentTime;
      playStartOffsetRef.current = safeOffset;
      stopAtSecRef.current = stopAtSec ?? null;

      if (stopAtSec != null && stopAtSec > safeOffset) {
        src.start(0, safeOffset, stopAtSec - safeOffset);
      } else {
        src.start(0, safeOffset);
      }

      src.onended = () => {
        if (sourceNodeRef.current === src) {
          stopPlayback();
          if (!loop && stopAtSec == null) setCurrentTimeSec(0);
        }
      };

      sourceNodeRef.current = src;
      setIsPlaying(true);

      const tick = () => {
        if (!sourceNodeRef.current || !audioCtxRef.current) return;
        const elapsed = audioCtxRef.current.currentTime - playStartCtxTimeRef.current;
        const pos = playStartOffsetRef.current + elapsed;
        const dur = audioBuffer.duration;
        setCurrentTimeSec(loop && dur > 0 ? pos % dur : Math.min(dur, pos));
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    },
    [activeSampleRate, getSamplesForVersion, loop, stopPlayback, volume]
  );

  // Live volume adjustment
  useEffect(() => {
    if (gainNodeRef.current) gainNodeRef.current.gain.value = volume;
  }, [volume]);

  const handleTogglePlay = useCallback(() => {
    if (isPlaying) {
      stopPlayback();
    } else {
      startPlaybackFrom(activeVersion, currentTimeSec);
    }
  }, [activeVersion, currentTimeSec, isPlaying, startPlaybackFrom, stopPlayback]);

  const handleSelectVersion = useCallback(
    (nextVersion: PlaybackVersion) => {
      const keepTime = currentTimeSec;
      const wasPlaying = isPlaying;
      setActiveVersion(nextVersion);
      if (wasPlaying) {
        startPlaybackFrom(nextVersion, keepTime);
      }
    },
    [currentTimeSec, isPlaying, startPlaybackFrom]
  );

  const handleSeekRatio = useCallback(
    (ratio: number) => {
      const dur = activeRecording?.durationSec ?? 0;
      const target = Math.max(0, Math.min(dur, dur * ratio));
      setCurrentTimeSec(target);
      if (isPlaying) startPlaybackFrom(activeVersion, target);
    },
    [activeRecording?.durationSec, activeVersion, isPlaying, startPlaybackFrom]
  );

  const handleSkip = useCallback(
    (delta: number) => {
      const dur = activeRecording?.durationSec ?? 0;
      const target = Math.max(0, Math.min(dur, currentTimeSec + delta));
      setCurrentTimeSec(target);
      if (isPlaying) startPlaybackFrom(activeVersion, target);
    },
    [activeRecording?.durationSec, activeVersion, currentTimeSec, isPlaying, startPlaybackFrom]
  );

  // Keyboard shortcuts for player/comparison
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if (!activeRecording) return;

      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === '1') {
        handleSelectVersion('original');
      } else if (e.key === '2') {
        handleSelectVersion('cleaned');
      } else if (e.key === '3') {
        handleSelectVersion('processed');
      } else if (e.key.toLowerCase() === 'l') {
        setLoop((prev) => !prev);
      } else if (e.key === 'ArrowRight') {
        handleSkip(5);
      } else if (e.key === 'ArrowLeft') {
        handleSkip(-5);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeRecording, handleSelectVersion, handleSkip, handleTogglePlay]);

  const createAndPersistRecording = useCallback(
    async (
      title: string,
      samples: Float32Array,
      sampleRate: number,
      microphoneName: string,
      source: 'microphone' | 'imported' | 'calibration',
      bitDepth: 16 | 24 | 32 = settings.preferredBitDepth
    ) => {
      const originalWav = encodeWav(samples, sampleRate, bitDepth);
      const metricsOriginal = analyzeAudioMetrics(samples, sampleRate, 1);
      const cleaned = processAudioPipeline(samples, sampleRate, CLEAN_VOICE_SETTINGS);
      const processed = processAudioPipeline(samples, sampleRate, processingSettings.mode === 'original' ? PODCAST_STUDIO_SETTINGS : processingSettings);
      const metricsCleaned = analyzeAudioMetrics(cleaned, sampleRate, 1);
      const metricsProcessed = analyzeAudioMetrics(processed, sampleRate, 1);
      const now = new Date().toISOString();

      const rec: RecordingRecord = {
        id: `jawad-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        title,
        createdAt: now,
        updatedAt: now,
        durationSec: samples.length / Math.max(sampleRate, 1),
        sampleRate,
        channels: 1,
        bitDepth,
        sizeBytes: originalWav.byteLength,
        microphoneName,
        source,
        formatLabel: `WAV ${bitDepth}-bit`,
        originalWav,
        processingSettings: { ...processingSettings },
        transcriptionStatus: 'none',
        processingStatus:
          processingSettings.mode === 'podcast_studio'
            ? 'processed'
            : processingSettings.mode === 'clean_voice'
              ? 'cleaned'
              : 'original_only',
        detectedLanguage: 'غير محددة',
        languageConfidence: null,
        languageNote: 'يتطلب التفريغ التلقائي نموذج faster-whisper محلي؛ يمكنك التقطيع عبر VAD والتحرير يدوياً الآن.',
        transcript: [],
        metricsOriginal,
        metricsCleaned,
        metricsProcessed,
      };

      await saveRecording(rec);
      const updated = await listRecordings();
      setRecordings(updated);
      setActiveRecordingId(rec.id);
      setBrowserStorage(await estimateBrowserStorage());
      void logEvent('info', 'Library', `تم حفظ تسجيل جديد (${source}): ${title}`);
      return rec;
    },
    [logEvent, processingSettings, settings.preferredBitDepth]
  );

  // Recording actions
  const handleStartRecord = async () => {
    setRecordingError(null);
    stopPlayback();
    try {
      const handle = await startLiveRecording({
        deviceId: settings.selectedDeviceId,
        preferredSampleRate: settings.preferredSampleRate,
        echoCancellation: processingSettings.aecRequested,
        noiseSuppression: false,
        autoGainControl: false,
        onMeter: (snapshot) => setLiveMeter(snapshot),
        onChunk: settings.autoSaveChunks
          ? (sessionId, chunkIndex, sr, samples) => {
              void saveRecoveryChunk({
                sessionId,
                chunkIndex,
                sampleRate: sr,
                samples,
                createdAt: Date.now(),
              });
            }
          : undefined,
        onDeviceLost: (msg) => {
          setRecordingError(msg);
          void logEvent('warn', 'Capture', msg);
        },
      });
      recorderRef.current = handle;
      setRecordingState('recording');
      void logEvent('info', 'Capture', `بدأ التسجيل من: ${handle.deviceLabel} @ ${handle.sampleRate} Hz`);
    } catch (err) {
      const msg = describeMediaErrorArabic(err);
      setRecordingError(msg);
      setRecordingState('idle');
      void logEvent('error', 'Capture', msg);
    }
  };

  const handlePauseRecord = () => {
    recorderRef.current?.pause();
    setRecordingState('paused');
  };

  const handleResumeRecord = () => {
    recorderRef.current?.resume();
    setRecordingState('recording');
  };

  const handleStopRecord = async () => {
    const handle = recorderRef.current;
    if (!handle) return;
    recorderRef.current = null;
    setRecordingState('idle');
    try {
      const result = await handle.stop();
      await clearRecoverySession(handle.sessionId);
      setRecoveryAvailable(false);
      if (result.samples.length === 0) {
        showNotice('error', 'لم تُلتقط أي عينات صوتية صالحة.');
        return;
      }
      const dateTag = new Date().toLocaleTimeString('en-GB', { hour12: false }).replace(/:/g, '-');
      const rec = await createAndPersistRecording(
        `تسجيل استوديو ${dateTag}`,
        result.samples,
        result.sampleRate,
        result.deviceLabel,
        'microphone'
      );
      showNotice('success', `تم حفظ التسجيل الأصلي بأمان (${rec.title}).`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'تعذر حفظ التسجيل.');
    }
  };

  const handleRecoverSession = async () => {
    try {
      const chunks = await listRecoveryChunks();
      if (chunks.length === 0) {
        setRecoveryAvailable(false);
        return;
      }
      chunks.sort((a, b) => a.chunkIndex - b.chunkIndex);
      const merged = mergeFloat32Chunks(chunks.map((c) => c.samples));
      const sr = chunks[0].sampleRate || 48000;
      await createAndPersistRecording(
        `تسجيل مستعاد ${new Date().toLocaleTimeString('en-GB', { hour12: false }).replace(/:/g, '-')}`,
        merged,
        sr,
        'استعادة تلقائية بعد انقطاع',
        'microphone'
      );
      await clearRecoverySession();
      setRecoveryAvailable(false);
      showNotice('success', 'تمت استعادة التسجيل المنقطع وحفظه في المكتبة.');
    } catch {
      showNotice('error', 'تعذر استعادة الأجزاء المحفوظة.');
    }
  };

  const handleDiscardRecovery = async () => {
    await clearRecoverySession();
    setRecoveryAvailable(false);
    showNotice('info', 'تم تجاهل الأجزاء المؤقتة السابقة.');
  };

  const handleImportFile = async (file: File) => {
    try {
      const decoded = await decodeUploadedAudioFile(file);
      const baseTitle = sanitizeArabicFilename(file.name.replace(/\.[^/.]+$/, ''), 'ملف-مستورد');
      const rec = await createAndPersistRecording(
        baseTitle,
        decoded.samples,
        decoded.sampleRate,
        `ملف مستورد (${file.type || 'audio'})`,
        'imported',
        24
      );
      showNotice('success', `تم استيراد الملف ومعالجته غير المدمرة بنجاح: ${rec.title}`);
      setActiveTab('player');
    } catch {
      showNotice('error', 'ملف الصوت غير مدعوم أو تالف. جرّب ملف WAV أو MP3 صالح.');
      void logEvent('error', 'Import', `Failed to decode uploaded file: ${file.name}`);
    }
  };

  const handleCreateCalibrationSample = async () => {
    const sr = 48000;
    const samples = generateCalibrationSignal(sr, 6);
    const rec = await createAndPersistRecording(
      'إشارة معايرة اختبارية (ليست تسجيلاً ميكروفونياً)',
      samples,
      sr,
      'مولّد معايرة محلي لاختبار DSP',
      'calibration',
      24
    );
    showNotice('info', `تم إنشاء إشارة معايرة اصطناعية لاختبار المرشحات والمقارنة A/B/C: ${rec.title}`);
  };

  const handleReprocessActive = async () => {
    if (!activeRecording || !originalSamples) return;
    setProcessingBusy(true);
    try {
      const cleaned = processAudioPipeline(originalSamples, activeSampleRate, CLEAN_VOICE_SETTINGS);
      const processed = processAudioPipeline(originalSamples, activeSampleRate, processingSettings);
      setCleanedSamples(cleaned);
      setProcessedSamples(processed);

      const updatedRec: RecordingRecord = {
        ...activeRecording,
        updatedAt: new Date().toISOString(),
        processingSettings: { ...processingSettings },
        processingStatus:
          processingSettings.mode === 'podcast_studio'
            ? 'processed'
            : processingSettings.mode === 'clean_voice'
              ? 'cleaned'
              : 'original_only',
        metricsCleaned: analyzeAudioMetrics(cleaned, activeSampleRate, 1),
        metricsProcessed: analyzeAudioMetrics(processed, activeSampleRate, 1),
      };
      await saveRecording(updatedRec);
      setRecordings((prev) => prev.map((r) => (r.id === updatedRec.id ? updatedRec : r)));
      showNotice('success', 'تم تحديث النسخة المعالجة بنجاح دون المساس بالملف الأصلي.');
      void logEvent('info', 'DSP', `Applied ${processingSettings.mode} to ${updatedRec.title}`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'فشلت معالجة الصوت.');
    } finally {
      setProcessingBusy(false);
    }
  };

  const handleVerifyWithFfmpeg = async () => {
    if (!activeRecording) return;
    setAnalyzingFfmpeg(true);
    try {
      const samples = getSamplesForVersion(activeVersion) ?? originalSamples;
      if (!samples) return;
      const wavBuf = encodeWav(samples, activeSampleRate, 24);
      const res = await fetch('/api/audio/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'audio/wav' },
        body: wavBuf,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'فشل تحليل FFmpeg');
      }
      const data = await res.json();
      setFfmpegMetrics({
        integratedLufs: data.integratedLufs ?? null,
        loudnessRangeLu: data.loudnessRangeLu ?? null,
        truePeakDb: data.truePeakDb ?? null,
      });
      showNotice('success', 'تم التحقق الفعلي من LUFS وTrue Peak عبر FFmpeg المحلي.');
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'تعذر تحليل FFmpeg.');
    } finally {
      setAnalyzingFfmpeg(false);
    }
  };

  const handleExportAudio = async (
    record: RecordingRecord,
    format: ExportFormat,
    version: 'original' | 'cleaned' | 'processed',
    settingsOverride?: ProcessingSettings
  ) => {
    setExportingId(record.id);
    try {
      const parsed = parseWav(record.originalWav);
      const targetSamples =
        version === 'original'
          ? parsed.samples
          : version === 'cleaned'
            ? processAudioPipeline(parsed.samples, parsed.sampleRate, CLEAN_VOICE_SETTINGS)
            : processAudioPipeline(parsed.samples, parsed.sampleRate, settingsOverride ?? record.processingSettings);
      const safeTitle = sanitizeArabicFilename(record.title);

      if (format === 'wav16' || format === 'wav24' || format === 'wav32f') {
        const depth = format === 'wav16' ? 16 : format === 'wav24' ? 24 : 32;
        const wavBuf = encodeWav(targetSamples, parsed.sampleRate, depth);
        triggerBlobDownload(new Blob([wavBuf], { type: 'audio/wav' }), `${safeTitle}-${version}-${format}.wav`);
        showNotice('success', `تم تصدير ملف ${format.toUpperCase()} محلياً بنجاح.`);
      } else {
        const wavBuf = encodeWav(targetSamples, parsed.sampleRate, 24);
        const res = await fetch(
          `/api/audio/export?format=${encodeURIComponent(format)}&title=${encodeURIComponent(safeTitle)}&loudnorm=${version === 'processed' ? '1' : '0'}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'audio/wav' },
            body: wavBuf,
          }
        );
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.error || 'فشل تحويل MP3 عبر FFmpeg');
        }
        const blob = await res.blob();
        triggerBlobDownload(blob, `${safeTitle}-${version}-${format}.mp3`);
        showNotice('success', `تم تصدير ملف ${format.toUpperCase()} عبر FFmpeg المحلي بنجاح.`);
      }
      void logEvent('info', 'Export', `Exported ${record.title} as ${format} (${version})`);
    } catch (err) {
      showNotice('error', err instanceof Error ? err.message : 'تعذر تصدير الملف.');
    } finally {
      setExportingId(null);
    }
  };

  const handleRenameRecording = async (id: string, newTitle: string) => {
    const rec = recordings.find((r) => r.id === id);
    if (!rec) return;
    const updated = { ...rec, title: newTitle, updatedAt: new Date().toISOString() };
    await saveRecording(updated);
    setRecordings((prev) => prev.map((r) => (r.id === id ? updated : r)));
    showNotice('success', 'تم تحديث اسم التسجيل.');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget.id;
    await deleteRecording(id);
    setRecordings((prev) => {
      const next = prev.filter((r) => r.id !== id);
      if (activeRecordingId === id) {
        setActiveRecordingId(next[0]?.id ?? null);
      }
      return next;
    });
    setDeleteTarget(null);
    setBrowserStorage(await estimateBrowserStorage());
    showNotice('info', 'تم حذف التسجيل من المكتبة المحلية.');
  };

  // Transcript operations with Undo / Redo
  const handleUpdateSegments = async (next: TranscriptSegment[]) => {
    if (!activeRecording) return;
    setUndoStack((prev) => [...prev.slice(-19), activeRecording.transcript]);
    setRedoStack([]);
    const updated: RecordingRecord = {
      ...activeRecording,
      transcript: next,
      transcriptionStatus: next.some((s) => s.text.trim().length > 0) ? 'edited' : 'local_vad_only',
      updatedAt: new Date().toISOString(),
    };
    await saveRecording(updated);
    setRecordings((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const handleUndo = async () => {
    if (!activeRecording || undoStack.length === 0) return;
    const prevSegs = undoStack[undoStack.length - 1];
    setUndoStack((s) => s.slice(0, -1));
    setRedoStack((r) => [...r, activeRecording.transcript]);
    const updated = { ...activeRecording, transcript: prevSegs, updatedAt: new Date().toISOString() };
    await saveRecording(updated);
    setRecordings((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const handleRedo = async () => {
    if (!activeRecording || redoStack.length === 0) return;
    const nextSegs = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((s) => [...s, activeRecording.transcript]);
    const updated = { ...activeRecording, transcript: nextSegs, updatedAt: new Date().toISOString() };
    await saveRecording(updated);
    setRecordings((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const handleRunLocalVadSegmentation = async () => {
    if (!activeRecording || !originalSamples) return;
    const vad = detectSpeechSegmentsVad(originalSamples, activeSampleRate, 50, -35, 0.45);
    setVadSegments(vad);
    const segs = createEditableSegmentsFromVad(vad);
    if (segs.length === 0) {
      showNotice('info', 'لم يُكتشف نشاط كلامي واضح أعلى من عتبة الصمت (-35 dB). يمكنك إضافة الجمل يدوياً.');
      return;
    }
    setUndoStack((prev) => [...prev.slice(-19), activeRecording.transcript]);
    const updated: RecordingRecord = {
      ...activeRecording,
      transcript: segs,
      transcriptionStatus: 'local_vad_only',
      detectedLanguage: settings.languageMode === 'manual' ? settings.manualLanguageCode : 'غير محددة (VAD فقط)',
      languageNote: 'تقطيع زمني محلي فقط — لتفريغ النص آلياً يلزم نموذج faster-whisper مثبت في نسخة desktop/.',
      updatedAt: new Date().toISOString(),
    };
    await saveRecording(updated);
    setRecordings((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
    showNotice('success', `تم اكتشاف ${segs.length} مقاطع كلامية وتوقيتها محلياً عبر VAD.`);
  };

  const handleSaveCustomPreset = async (nameAr: string, descriptionAr: string) => {
    const preset: PresetDefinition = {
      id: `custom-${Date.now()}`,
      nameAr,
      nameEn: 'Custom Preset',
      descriptionAr,
      builtIn: false,
      settings: { ...processingSettings, presetId: `custom-${Date.now()}` },
    };
    preset.settings.presetId = preset.id;
    await saveCustomPreset(preset);
    setCustomPresets((prev) => [...prev, preset]);
    setProcessingSettings(preset.settings);
    showNotice('success', `تم حفظ القالب المخصص: ${nameAr}`);
  };

  const handleDeleteCustomPreset = async (id: string) => {
    await deleteCustomPreset(id);
    setCustomPresets((prev) => prev.filter((p) => p.id !== id));
    showNotice('info', 'تم حذف القالب المخصص.');
  };

  const navItems: Array<{ id: ActiveTab; label: string; icon: typeof Mic }> = [
    { id: 'dashboard', label: 'لوحة التحكم', icon: LayoutDashboard },
    { id: 'record', label: 'التسجيل', icon: Mic },
    { id: 'microphone', label: 'الميكروفون', icon: Volume2 },
    { id: 'processing', label: 'المعالجة', icon: Sliders },
    { id: 'transcription', label: 'التفريغ', icon: FileText },
    { id: 'library', label: 'المكتبة', icon: FolderOpen },
    { id: 'player', label: 'المقارنة A/B', icon: Headphones },
    { id: 'settings', label: 'الإعدادات', icon: Settings },
  ];

  const handleModeQuickChange = (mode: ProcessingMode) => {
    if (mode === 'original') setProcessingSettings({ ...ORIGINAL_SETTINGS });
    else if (mode === 'clean_voice') setProcessingSettings({ ...CLEAN_VOICE_SETTINGS });
    else setProcessingSettings({ ...PODCAST_STUDIO_SETTINGS });
  };

  return (
    <div dir="rtl" className="min-h-screen bg-[#0b0e12] text-[#eef2f6] flex flex-col">
      {/* Top Bar — clean 3-zone contract */}
      <header className="sticky top-0 z-30 border-b border-[#1d2733] bg-[#0b0e12]/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-6 px-4 sm:px-6 py-3.5">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            dir="ltr"
            className="text-base sm:text-lg font-semibold tracking-tight text-[#eef2f6] whitespace-nowrap shrink-0 hover:text-emerald-400 transition-colors"
          >
            JAWAD VOICE STUDIO
          </button>

          <nav aria-label="التنقل الرئيسي" className="hidden lg:flex items-center gap-5 text-sm text-[#97a5b6]">
            {[
              { id: 'record' as const, label: 'التسجيل' },
              { id: 'processing' as const, label: 'المعالجة' },
              { id: 'transcription' as const, label: 'التفريغ' },
              { id: 'library' as const, label: 'المكتبة' },
              { id: 'player' as const, label: 'المقارنة' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`whitespace-nowrap shrink-0 transition-colors ${
                  activeTab === item.id
                    ? 'text-[#eef2f6] font-medium'
                    : 'hover:text-[#eef2f6]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => setActiveTab('settings')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#2a3747] bg-[#12171e] px-3.5 py-2 text-xs font-medium text-[#eef2f6] hover:bg-[#1a222c] transition-colors whitespace-nowrap shrink-0"
          >
            <Settings className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
            الإعدادات والنماذج
          </button>
        </div>
      </header>

      {/* Main Layout: Sidebar + Content Viewport */}
      <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col lg:flex-row">
        {/* Sidebar Navigation (Desktop) */}
        <aside className="hidden lg:flex w-56 shrink-0 flex-col justify-between border-l border-[#1d2733] bg-[#0d1117] px-3 py-5 pb-8">
          <nav className="space-y-1" aria-label="أقسام الاستوديو">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-emerald-500/15 text-emerald-300 font-medium'
                      : 'text-[#97a5b6] hover:bg-[#141b24] hover:text-[#eef2f6]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="mt-6 border-t border-[#1d2733] pt-4 px-2 space-y-1.5 text-[11px] text-[#8b9bb0]">
            <p className="text-[#cbd5e1] font-medium">حالة التشغيل المحلي</p>
            <p>معالجة: محلية دون إنترنت</p>
            <p>FFmpeg: {health?.ffmpegAvailable ? 'جاهز محلياً' : 'غير متصل'}</p>
            <p>الميكروفون: {devices.length > 0 ? `${devices.length} جهاز` : 'غير مكتشف'}</p>
          </div>
        </aside>

        {/* Mobile horizontal nav */}
        <nav
          aria-label="أقسام الهاتف"
          className="flex lg:hidden items-center gap-1.5 overflow-x-auto border-b border-[#1d2733] bg-[#0d1117] px-4 py-2"
        >
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`rounded-lg px-3 py-1.5 text-xs whitespace-nowrap shrink-0 transition-colors ${
                  active ? 'bg-emerald-600 text-white font-medium' : 'text-[#97a5b6] hover:bg-[#161d26]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Primary Workspace */}
        <main className="flex-1 min-w-0 px-4 sm:px-6 lg:px-8 py-6">
          {notice && (
            <div
              role="status"
              className={`mb-5 flex items-center justify-between gap-3 rounded-lg border px-4 py-2.5 text-xs ${
                notice.type === 'error'
                  ? 'border-red-500/35 bg-red-500/10 text-red-200'
                  : notice.type === 'success'
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200'
                    : 'border-cyan-500/30 bg-cyan-500/10 text-cyan-200'
              }`}
            >
              <span>{notice.text}</span>
              <button
                type="button"
                onClick={() => setNotice(null)}
                className="text-current opacity-70 hover:opacity-100 whitespace-nowrap"
              >
                إغلاق
              </button>
            </div>
          )}

          {(activeTab === 'dashboard' || activeTab === 'record') && (
            <RecordingWorkspace
              isDashboard={activeTab === 'dashboard'}
              recordingState={recordingState}
              liveMeter={liveMeter}
              recordingError={recordingError}
              activeDeviceLabel={settings.selectedDeviceLabel}
              settings={settings}
              processingMode={processingSettings.mode}
              recentRecordings={recordings}
              activeRecording={activeRecording}
              recoveryAvailable={recoveryAvailable}
              onStartRecord={handleStartRecord}
              onPauseRecord={handlePauseRecord}
              onResumeRecord={handleResumeRecord}
              onStopRecord={handleStopRecord}
              onImportFile={handleImportFile}
              onCreateCalibrationSample={handleCreateCalibrationSample}
              onChangeMode={handleModeQuickChange}
              onOpenRecording={(id) => {
                setActiveRecordingId(id);
                setActiveTab('player');
              }}
              onNavigateTab={(tab) => setActiveTab(tab)}
              onRecoverSession={handleRecoverSession}
              onDiscardRecovery={handleDiscardRecovery}
            />
          )}

          {activeTab === 'microphone' && (
            <MicrophonePanel
              devices={devices}
              settings={settings}
              onRefreshDevices={refreshDevices}
              onSelectDevice={async (deviceId, label) => {
                const next = { ...settings, selectedDeviceId: deviceId, selectedDeviceLabel: label };
                setSettings(next);
                await saveStudioSettings(next);
                showNotice('info', `تم اختيار الميكروفون: ${label}`);
              }}
              onUpdateAudioPrefs={async (sampleRate, bitDepth) => {
                const next = { ...settings, preferredSampleRate: sampleRate, preferredBitDepth: bitDepth };
                setSettings(next);
                await saveStudioSettings(next);
              }}
            />
          )}

          {activeTab === 'processing' && (
            <ProcessingPanel
              settings={processingSettings}
              presets={allPresets}
              activeRecording={activeRecording}
              ffmpegAvailable={health?.ffmpegAvailable ?? false}
              ffmpegMetrics={ffmpegMetrics}
              analyzingFfmpeg={analyzingFfmpeg}
              processingBusy={processingBusy}
              isPlaying={isPlaying}
              activeVersion={activeVersion}
              currentTimeSec={currentTimeSec}
              exportingId={exportingId}
              onUpdateSettings={setProcessingSettings}
              onApplyPreset={(preset) => {
                setProcessingSettings({ ...preset.settings });
                showNotice('info', `تم تحميل إعدادات القالب: ${preset.nameAr}`);
              }}
              onSaveCustomPreset={handleSaveCustomPreset}
              onDeleteCustomPreset={handleDeleteCustomPreset}
              onReprocessActive={handleReprocessActive}
              onVerifyWithFfmpeg={handleVerifyWithFfmpeg}
              onTogglePlay={() => {
                if (isPlaying) {
                  stopPlayback();
                  return;
                }
                if (activeVersion === 'processed' && originalSamples) {
                  const preview = processAudioPipeline(originalSamples, activeSampleRate, processingSettings);
                  setProcessedSamples(preview);
                  startPlaybackFrom('processed', currentTimeSec, null, preview);
                } else {
                  startPlaybackFrom(activeVersion, currentTimeSec);
                }
              }}
              onSelectVersion={handleSelectVersion}
              onDownloadProcessed={(format) => {
                if (!activeRecording) return;
                void handleExportAudio(
                  activeRecording,
                  format,
                  activeVersion,
                  activeVersion === 'processed' ? processingSettings : undefined
                );
              }}
            />
          )}

          {activeTab === 'transcription' && (
            <TranscriptionPanel
              activeRecording={activeRecording}
              settings={settings}
              installedModels={health?.installedModels ?? []}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              onUpdateLanguageConfig={async (mode: LanguageMode, code: string) => {
                const next = { ...settings, languageMode: mode, manualLanguageCode: code };
                setSettings(next);
                await saveStudioSettings(next);
              }}
              onSelectModel={async (modelId) => {
                const next = { ...settings, selectedModelId: modelId };
                setSettings(next);
                await saveStudioSettings(next);
              }}
              onRunLocalVadSegmentation={handleRunLocalVadSegmentation}
              onUpdateSegments={handleUpdateSegments}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onPlaySegment={(startSec, endSec) => {
                setActiveTab('player');
                startPlaybackFrom(activeVersion, startSec, endSec);
              }}
            />
          )}

          {activeTab === 'library' && (
            <LibraryPanel
              recordings={recordings}
              activeRecordingId={activeRecordingId}
              ffmpegAvailable={health?.ffmpegAvailable ?? false}
              exportingId={exportingId}
              onOpen={(id) => {
                setActiveRecordingId(id);
                setActiveTab('player');
              }}
              onRename={handleRenameRecording}
              onRequestDelete={(rec) => setDeleteTarget(rec)}
              onExportAudio={handleExportAudio}
            />
          )}

          {activeTab === 'player' && (
            <PlayerComparePanel
              activeRecording={activeRecording}
              activeVersion={activeVersion}
              currentSamples={getSamplesForVersion(activeVersion)}
              vadSegments={vadSegments}
              isPlaying={isPlaying}
              currentTimeSec={currentTimeSec}
              durationSec={activeRecording?.durationSec ?? 0}
              volume={volume}
              loop={loop}
              metricsOriginal={activeRecording?.metricsOriginal}
              metricsCleaned={activeRecording?.metricsCleaned}
              metricsProcessed={activeRecording?.metricsProcessed}
              ffmpegAvailable={health?.ffmpegAvailable ?? false}
              isExporting={Boolean(activeRecording && exportingId === activeRecording.id)}
              onSelectVersion={handleSelectVersion}
              onTogglePlay={handleTogglePlay}
              onSeekRatio={handleSeekRatio}
              onSkip={handleSkip}
              onVolumeChange={setVolume}
              onToggleLoop={() => setLoop((v) => !v)}
              onDownloadVersion={(format) => {
                if (!activeRecording) return;
                void handleExportAudio(
                  activeRecording,
                  format,
                  activeVersion,
                  activeVersion === 'processed' ? processingSettings : undefined
                );
              }}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsModelsPanel
              health={health}
              browserStorage={browserStorage}
              settings={settings}
              logs={logs}
              onRefreshHealth={refreshHealth}
              onClearLogs={async () => {
                await clearLogs();
                setLogs([]);
              }}
              onUpdateBackupPref={async (autoSaveChunks, autoBackupEnabled) => {
                const next = { ...settings, autoSaveChunks, autoBackupEnabled };
                setSettings(next);
                await saveStudioSettings(next);
              }}
            />
          )}
        </main>
      </div>

      {/* Persistent Compact Quick Play & Download Bar when a recording is active */}
      {activeRecording && recordingState === 'idle' && activeTab !== 'player' && (
        <div
          aria-label="شريط التشغيل والتحميل السريع"
          className="sticky bottom-0 z-20 border-t border-[#232e3b] bg-[#0e1319]/95 backdrop-blur-sm"
        >
          <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-2.5">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={handleTogglePlay}
                aria-label={isPlaying ? 'إيقاف مؤقت للتسجيل' : 'تشغيل التسجيل'}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors whitespace-nowrap shrink-0"
              >
                {isPlaying ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
                {isPlaying ? 'إيقاف' : 'تشغيل'}
              </button>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-[#eef2f6] max-w-[240px] sm:max-w-[360px]">
                  {activeRecording.title}
                </p>
                <p dir="ltr" className="font-mono text-[11px] tabular-nums text-[#8b9bb0] text-right">
                  {formatDurationMs(currentTimeSec)} / {formatDurationMs(activeRecording.durationSec)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="hidden sm:flex items-center rounded-lg bg-[#0b0e12] p-0.5 border border-[#232e3b]">
                {[
                  { id: 'original' as const, label: 'الأصلي' },
                  { id: 'cleaned' as const, label: 'المنظف' },
                  { id: 'processed' as const, label: 'المعالج' },
                ].map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => handleSelectVersion(v.id)}
                    className={`rounded-md px-2.5 py-1 text-[11px] transition-colors whitespace-nowrap ${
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
                disabled={exportingId === activeRecording.id}
                onClick={() =>
                  void handleExportAudio(
                    activeRecording,
                    'wav24',
                    activeVersion,
                    activeVersion === 'processed' ? processingSettings : undefined
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/50 bg-cyan-500/10 px-3 py-1.5 text-xs font-medium text-cyan-300 hover:bg-cyan-500/20 disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                {exportingId === activeRecording.id ? 'جارٍ التحميل...' : 'تحميل WAV'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="تأكيد حذف التسجيل"
        description={
          deleteTarget
            ? `هل تريد حذف التسجيل «${deleteTarget.title}» نهائياً من المكتبة المحلية؟ لا يمكن التراجع عن هذا الإجراء.`
            : ''
        }
        confirmLabel="حذف نهائي"
        cancelLabel="إلغاء"
        danger
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
