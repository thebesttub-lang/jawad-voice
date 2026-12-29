import React, { useEffect, useRef } from 'react';
import type { VadSegment } from '../audio/types';

interface WaveformCanvasProps {
  samples: Float32Array | null;
  liveMode?: boolean;
  progress?: number; // 0..1
  accentColor?: string;
  vadSegments?: VadSegment[];
  durationSec?: number;
  height?: number;
  onSeek?: (ratio: number) => void;
  ariaLabel?: string;
}

export const WaveformCanvas: React.FC<WaveformCanvasProps> = ({
  samples,
  liveMode = false,
  progress = 0,
  accentColor = '#22d3ee',
  vadSegments = [],
  durationSec = 0,
  height = 140,
  onSeek,
  ariaLabel = 'الموجة الصوتية',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = canvas.clientWidth || 640;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Background field
    ctx.fillStyle = '#0d1117';
    ctx.fillRect(0, 0, width, height);

    // Subtle dB reference gridlines
    ctx.strokeStyle = 'rgba(139, 155, 176, 0.12)';
    ctx.lineWidth = 1;
    const midY = height / 2;
    for (const frac of [0.25, 0.5, 0.75]) {
      const y = height * frac;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // VAD speech highlight overlays (non-live mode)
    if (!liveMode && durationSec > 0 && vadSegments.length > 0) {
      for (const seg of vadSegments) {
        if (seg.type !== 'speech') continue;
        const x1 = (seg.startSec / durationSec) * width;
        const x2 = (seg.endSec / durationSec) * width;
        ctx.fillStyle = 'rgba(16, 185, 129, 0.08)';
        ctx.fillRect(x1, 0, Math.max(1, x2 - x1), height);
      }
    }

    if (!samples || samples.length === 0) {
      ctx.strokeStyle = 'rgba(139, 155, 176, 0.28)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(width, midY);
      ctx.stroke();
      return;
    }

    if (liveMode) {
      ctx.strokeStyle = accentColor;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      const step = Math.max(1, Math.floor(samples.length / width));
      for (let x = 0; x < width; x++) {
        const idx = Math.min(samples.length - 1, x * step);
        const y = midY - samples[idx] * (height * 0.44);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      return;
    }

    // Static peak envelope bars
    const barCount = Math.max(60, Math.floor(width / 3));
    const bucket = Math.max(1, Math.floor(samples.length / barCount));
    const barWidth = width / barCount;
    const progressX = Math.max(0, Math.min(1, progress)) * width;

    for (let i = 0; i < barCount; i++) {
      const start = i * bucket;
      const end = Math.min(samples.length, start + bucket);
      let peak = 0;
      for (let j = start; j < end; j++) {
        const av = Math.abs(samples[j]);
        if (av > peak) peak = av;
      }
      const amp = Math.max(1.5, peak * (height * 0.45));
      const x = i * barWidth;
      const played = x <= progressX;
      ctx.fillStyle = peak >= 0.99 ? '#ef4444' : played ? accentColor : 'rgba(139, 155, 176, 0.36)';
      ctx.fillRect(x, midY - amp, Math.max(1, barWidth - 1), amp * 2);
    }

    // Playhead indicator
    if (progress > 0 && progress <= 1) {
      ctx.strokeStyle = '#eef2f6';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(progressX, 0);
      ctx.lineTo(progressX, height);
      ctx.stroke();
    }
  }, [samples, liveMode, progress, accentColor, vadSegments, durationSec, height]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!onSeek || liveMode) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = (e.clientX - rect.left) / Math.max(1, rect.width);
    onSeek(Math.max(0, Math.min(1, ratio)));
  };

  return (
    <div dir="ltr" className="w-full overflow-hidden rounded-lg border border-[#232e3b] bg-[#0d1117]">
      <canvas
        ref={canvasRef}
        onClick={handleClick}
        role="img"
        aria-label={ariaLabel}
        data-testid="waveform-canvas"
        style={{ height: `${height}px` }}
        className={`block w-full ${onSeek && !liveMode ? 'cursor-pointer' : ''}`}
      />
    </div>
  );
};
