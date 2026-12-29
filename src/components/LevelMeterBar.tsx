import React from 'react';
import { formatDb } from '../audio/transcriptUtils';

interface LevelMeterBarProps {
  label: string;
  db: number;
  highlightColor?: 'emerald' | 'cyan' | 'amber' | 'red';
  isClipping?: boolean;
}

export const LevelMeterBar: React.FC<LevelMeterBarProps> = ({
  label,
  db,
  highlightColor = 'emerald',
  isClipping = false,
}) => {
  // Map -60 dB .. 0 dB -> 0..100%
  const pct = Math.max(0, Math.min(100, ((db + 60) / 60) * 100));
  const barClass =
    isClipping || db > -1.0
      ? 'bg-red-500'
      : db > -6
        ? 'bg-amber-400'
        : highlightColor === 'cyan'
          ? 'bg-cyan-400'
          : highlightColor === 'amber'
            ? 'bg-amber-400'
            : highlightColor === 'red'
              ? 'bg-red-500'
              : 'bg-emerald-500';

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-[#97a5b6]">{label}</span>
        <span
          dir="ltr"
          className={`inline-block font-mono tabular-nums ${
            isClipping || db > -1.0 ? 'text-red-400 font-semibold' : 'text-[#eef2f6]'
          }`}
        >
          {formatDb(db)}
        </span>
      </div>
      <div dir="ltr" className="relative h-2.5 w-full overflow-hidden rounded bg-[#0d1117] border border-[#232e3b]">
        <div
          className={`h-full transition-transform duration-75 origin-left ${barClass}`}
          style={{ transform: `scaleX(${pct / 100})` }}
        />
        {/* -12 dB and -3 dB reference ticks */}
        <span className="pointer-events-none absolute top-0 bottom-0 left-[80%] w-px bg-[#334357]" aria-hidden="true" />
        <span className="pointer-events-none absolute top-0 bottom-0 left-[95%] w-px bg-red-500/40" aria-hidden="true" />
      </div>
    </div>
  );
};
