export type ProcessingMode = 'original' | 'clean_voice' | 'podcast_studio';

export type NoiseSuppressionLevel = 'off' | 'low' | 'medium' | 'high';

export type WavBitDepth = 16 | 24 | 32;

export type ExportFormat = 'wav16' | 'wav24' | 'wav32f' | 'mp3_128' | 'mp3_192' | 'mp3_256' | 'mp3_320';

export type ActiveTab =
  | 'dashboard'
  | 'record'
  | 'microphone'
  | 'processing'
  | 'transcription'
  | 'library'
  | 'player'
  | 'settings';

export type PlaybackVersion = 'original' | 'cleaned' | 'processed';

export type LanguageMode = 'auto' | 'manual';

export interface ProcessingSettings {
  mode: ProcessingMode;
  presetId: string;
  noiseSuppression: NoiseSuppressionLevel;
  agcEnabled: boolean;
  agcTargetDb: number;
  agcMaxGainDb: number;
  manualGainDb: number;
  aecRequested: boolean;
  noiseGateEnabled: boolean;
  noiseGateThresholdDb: number;
  noiseGateAttackMs: number;
  noiseGateReleaseMs: number;
  highPassEnabled: boolean;
  highPassFreqHz: number;
  eqWarmthDb: number;
  eqPresenceDb: number;
  eqAirDb: number;
  compressorEnabled: boolean;
  compressorThresholdDb: number;
  compressorRatio: number;
  compressorAttackMs: number;
  compressorReleaseMs: number;
  deEsserEnabled: boolean;
  deEsserFreqHz: number;
  deEsserReductionDb: number;
  limiterEnabled: boolean;
  limiterCeilingDb: number;
  loudnessNormalizeEnabled: boolean;
  targetLufs: number;
}

export interface PresetDefinition {
  id: string;
  nameAr: string;
  nameEn: string;
  descriptionAr: string;
  builtIn: boolean;
  settings: ProcessingSettings;
}

export interface AudioMetrics {
  durationSec: number;
  sampleRate: number;
  channels: number;
  peakDb: number;
  truePeakDb: number;
  rmsDb: number;
  estimatedLufs: number;
  noiseFloorDb: number;
  snrEstimateDb: number;
  crestFactorDb: number;
  clippedSamples: number;
  isClipping: boolean;
  isTooQuiet: boolean;
  isTooLoud: boolean;
}

export interface VadSegment {
  startSec: number;
  endSec: number;
  type: 'speech' | 'silence';
  avgDb: number;
}

export interface TranscriptSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  speaker?: string;
  confidence?: number;
  isEstimated?: boolean;
}

export interface RecordingRecord {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  durationSec: number;
  sampleRate: number;
  channels: number;
  bitDepth: WavBitDepth;
  sizeBytes: number;
  microphoneName: string;
  source: 'microphone' | 'imported' | 'calibration';
  formatLabel: string;
  originalWav: ArrayBuffer;
  processingSettings: ProcessingSettings;
  transcriptionStatus: 'none' | 'draft' | 'edited' | 'local_vad_only';
  processingStatus: 'original_only' | 'cleaned' | 'processed';
  detectedLanguage: string;
  languageConfidence: number | null;
  languageNote: string;
  transcript: TranscriptSegment[];
  metricsOriginal: AudioMetrics;
  metricsCleaned?: AudioMetrics;
  metricsProcessed?: AudioMetrics;
  notes?: string;
}

export interface RecoveryChunk {
  id?: number;
  sessionId: string;
  chunkIndex: number;
  sampleRate: number;
  samples: Float32Array;
  createdAt: number;
}

export interface LogEntry {
  id?: number;
  timestamp: string;
  level: 'info' | 'warn' | 'error';
  module: string;
  message: string;
}

export interface LocalModelSpec {
  id: string;
  name: string;
  tierAr: string;
  sizeMb: number;
  ramRequiredGb: number;
  speedHintAr: string;
  arabicQualityAr: string;
  darijaQualityAr: string;
  recommendedFor4Gb: boolean;
}

export interface StudioSettings {
  selectedDeviceId: string;
  selectedDeviceLabel: string;
  preferredSampleRate: number;
  preferredBitDepth: WavBitDepth;
  defaultSaveLabel: string;
  autoSaveChunks: boolean;
  autoBackupEnabled: boolean;
  silenceWarningSec: number;
  lowDiskWarningMb: number;
  selectedModelId: string;
  languageMode: LanguageMode;
  manualLanguageCode: string;
  lastUpdated: string;
}

export interface ServerHealth {
  ok: boolean;
  mode: string;
  platform: string;
  arch: string;
  cpus: number;
  totalMemMb: number;
  freeMemMb: number;
  freeDiskGb: number | null;
  ffmpegAvailable: boolean;
  ffmpegVersion: string;
  modelsDir: string;
  installedModels: string[];
  desktopFilesCount: number;
}
