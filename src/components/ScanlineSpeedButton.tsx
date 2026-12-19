import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown, Play, ScanLine } from 'lucide-react';
import { motion } from 'motion/react';
import { SCANLINE_SPEED_PRESETS, useTheme } from '../context/ThemeContext';

interface ScanlineSpeedButtonProps {
  className?: string;
}

function formatSpeed(speed: number): string {
  return `${Number(speed.toFixed(1))}×`;
}

/**
 * Header button & popover to configure top-to-bottom Cyber Scanline sweep speed.
 */
export const ScanlineSpeedButton: React.FC<ScanlineSpeedButtonProps> = ({
  className = '',
}) => {
  const { theme, scanlineSpeed, setScanlineSpeed, triggerScanlineReplay } = useTheme();
  const [open, setOpen] = useState(false);
  const [previewTick, setPreviewTick] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const isAstral = theme === 'midnight-astral';
  const isCyberHud = theme === 'emerald-cyber' || isAstral;

  if (!isCyberHud) {
    return null;
  }

  const iconColorClass = isAstral ? 'text-amber-400' : 'text-emerald-400';

  const durationMs = Math.round((0.44 / Math.max(0.3, scanlineSpeed)) * 1000);
  const previewDuration = Math.max(0.16, Number((0.44 / Math.max(0.3, scanlineSpeed)).toFixed(3)));

  const handleSelectSpeed = (nextSpeed: number) => {
    setScanlineSpeed(nextSpeed);
    setPreviewTick((t) => t + 1);
    triggerScanlineReplay();
  };

  const handleReplay = () => {
    setPreviewTick((t) => t + 1);
    triggerScanlineReplay();
  };

  const previewBeamGradient = isAstral
    ? 'linear-gradient(180deg, transparent 0%, rgba(217, 119, 6, 0.16) 40%, rgba(245, 158, 11, 0.52) 90%, rgba(253, 224, 71, 0.85) 100%)'
    : 'linear-gradient(180deg, transparent 0%, rgba(16, 185, 129, 0.16) 40%, rgba(52, 211, 153, 0.52) 90%, rgba(94, 234, 212, 0.85) 100%)';

  const previewLineColor = isAstral ? '#f59e0b' : '#34d399';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`Kecepatan Sapuan Scanline: ${formatSpeed(scanlineSpeed)} (${durationMs}ms)`}
        aria-label={`Atur kecepatan sapuan scanline, saat ini ${formatSpeed(scanlineSpeed)}`}
        className="theme-trigger inline-flex items-center gap-1.5 rounded-lg border border-[#DED7C8] bg-[#FCFAF6] px-2.5 py-1.5 text-xs font-semibold text-[#1B2421] whitespace-nowrap shrink-0 transition-all duration-200 hover:-translate-y-[1px] hover:border-[#0A5C43]/50 hover:bg-white active:scale-95"
      >
        <ScanLine className={`h-3.5 w-3.5 shrink-0 ${iconColorClass}`} />
        <span className="hidden md:inline text-[11px] font-semibold">Scanline</span>
        <span className="font-mono text-[11px] font-bold tabular-nums">
          {formatSpeed(scanlineSpeed)}
        </span>
        <ChevronDown
          className={`h-3 w-3 text-slate-500 transition-transform duration-200 ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Pengaturan Kecepatan Sapuan Scanline"
          className="theme-popover absolute right-0 z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] origin-top-right rounded-xl border border-[#DED7C8] bg-white p-3.5 shadow-xl backdrop-blur-xl sm:w-96"
        >
          <div className="mb-2.5 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold tracking-wide text-[#1B2421] uppercase">
                Kecepatan Sapuan Scanline
              </p>
              <p className="text-[10px] text-[#53625C]">
                Durasi sapuan: <span className="font-mono font-semibold">{durationMs} ms</span>
              </p>
            </div>
            <span className="rounded-lg border border-[#DED7C8] bg-[#FCFAF6] px-2 py-0.5 font-mono text-xs font-bold text-[#0A5C43]">
              {formatSpeed(scanlineSpeed)}
            </span>
          </div>

          {/* Preset Buttons */}
          <div className="grid grid-cols-4 gap-1.5">
            {SCANLINE_SPEED_PRESETS.map((preset) => {
              const active = Math.abs(scanlineSpeed - preset.value) < 0.05;
              return (
                <button
                  key={preset.value}
                  type="button"
                  onClick={() => handleSelectSpeed(preset.value)}
                  className={`flex flex-col items-center justify-center rounded-xl border px-1.5 py-2 text-center transition-all ${
                    active
                      ? isAstral
                        ? 'border-amber-400/70 bg-amber-500/25 text-amber-100 shadow-sm'
                        : 'border-emerald-400/70 bg-emerald-500/25 text-emerald-50 shadow-sm'
                      : 'border-[#DED7C8] bg-[#FCFAF6] text-[#1B2421] hover:border-[#0A5C43]/50 hover:bg-white'
                  }`}
                >
                  <span className="font-mono text-xs font-bold leading-none">
                    {preset.shortLabel}
                  </span>
                  <span className="mt-1 text-[10px] font-medium leading-none opacity-85">
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Fine Slider + Replay Button */}
          <div className="mt-3 rounded-xl border border-[#DED7C8] bg-[#FCFAF6] p-2.5">
            <div className="mb-1.5 flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[#53625C]">Atur Halus (0.3× – 2.5×)</span>
              <button
                type="button"
                onClick={handleReplay}
                className="inline-flex items-center gap-1 rounded-lg border border-[#0A5C43]/30 bg-[#E8F3EE] px-2 py-0.5 text-[10px] font-bold text-[#0A5C43] transition hover:bg-[#E8F3EE]/80"
              >
                <Play className="h-2.5 w-2.5 fill-current" />
                Uji Sapuan
              </button>
            </div>
            <input
              type="range"
              min={0.3}
              max={2.5}
              step={0.1}
              value={scanlineSpeed}
              onChange={(e) => setScanlineSpeed(Number(e.target.value))}
              onPointerUp={handleReplay}
              onKeyUp={handleReplay}
              aria-label="Slider kecepatan sapuan scanline"
              className={`h-2 w-full cursor-pointer !border-0 !bg-transparent !p-0 ${
                isAstral ? 'accent-amber-400' : 'accent-emerald-400'
              }`}
            />

            {/* Mini Live Top-to-Bottom Scanline Preview */}
            <div
              className="relative mt-2.5 h-10 overflow-hidden rounded-lg border border-slate-700/40 bg-slate-950/90"
              aria-hidden="true"
            >
              <div className="flex h-full items-center justify-between px-2.5 font-mono text-[10px] text-slate-300">
                <span>PREVIEW ATAS → BAWAH</span>
                <span>{durationMs}ms</span>
              </div>
              <motion.div
                key={`mini-scan-${previewTick}-${scanlineSpeed}`}
                initial={{ top: '0%', y: '-100%', opacity: 0.95 }}
                animate={{ top: '100%', y: '10%', opacity: 0 }}
                transition={{ duration: previewDuration, ease: [0.16, 1, 0.3, 1] }}
                className="pointer-events-none absolute inset-x-0 h-6"
              >
                <div className="h-full w-full blur-[1px]" style={{ background: previewBeamGradient }} />
                <div
                  className="absolute inset-x-0 bottom-0 h-[2px]"
                  style={{
                    backgroundColor: previewLineColor,
                    boxShadow: `0 0 8px 1px ${previewLineColor}`,
                  }}
                />
              </motion.div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
