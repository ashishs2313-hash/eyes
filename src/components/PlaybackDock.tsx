import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Columns2,
  Crop,
  Pause,
  Play,
  RotateCcw,
  Upload,
} from 'lucide-react';
import {
  CropAdjustment,
  DEFAULT_CROP_ADJUSTMENT,
} from '../utils/particleMath';

interface PlaybackDockProps {
  isOpen: boolean;
  onToggleOpen: () => void;
  playing: boolean;
  progress: number;
  canAdjustCrop: boolean;
  compareOpen: boolean;
  onToggleCompare: () => void;
  cropAdjustment: CropAdjustment;
  onTogglePlay: () => void;
  onReplay: () => void;
  onScrub: (value: number) => void;
  onUploadFile: (file: File) => void;
  onCropChange: (next: CropAdjustment) => void;
}

export function PlaybackDock({
  isOpen,
  onToggleOpen,
  playing,
  progress,
  canAdjustCrop,
  compareOpen,
  onToggleCompare,
  cropAdjustment,
  onTogglePlay,
  onReplay,
  onScrub,
  onUploadFile,
  onCropChange,
}: PlaybackDockProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [cropOpen, setCropOpen] = useState(false);

  const percent = Math.round(progress * 100);

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) {
      onUploadFile(file);
      event.target.value = '';
    }
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20 flex flex-col items-center pb-4 px-3">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="sr-only"
        aria-label="Choose photograph"
      />

      {!isOpen ? (
        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={false}
          aria-label="Show playback controls"
          className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#09090b]/75 px-3.5 py-1.5 text-xs font-medium text-neutral-300 opacity-30 transition-opacity duration-200 hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200/70 whitespace-nowrap shrink-0"
        >
          <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Controls</span>
        </button>
      ) : (
        <div className="pointer-events-auto flex w-full max-w-[740px] flex-col items-center gap-2">
          {cropOpen && canAdjustCrop && (
            <div
              role="region"
              aria-label="Eye crop adjustment"
              className="w-full rounded-xl border border-white/10 bg-[#0b0b0e]/95 px-4 py-3 text-xs text-neutral-300"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex flex-1 min-w-[140px] flex-col gap-1">
                  <span className="flex items-center justify-between text-[11px] text-neutral-400">
                    <span>Horizontal</span>
                    <span className="tabular-nums">
                      {Math.round(cropAdjustment.offsetX * 100)}%
                    </span>
                  </span>
                  <input
                    type="range"
                    min={-0.25}
                    max={0.25}
                    step={0.01}
                    value={cropAdjustment.offsetX}
                    onChange={(e) =>
                      onCropChange({
                        ...cropAdjustment,
                        offsetX: parseFloat(e.target.value),
                      })
                    }
                    className="timeline-slider w-full"
                  />
                </label>

                <label className="flex flex-1 min-w-[140px] flex-col gap-1">
                  <span className="flex items-center justify-between text-[11px] text-neutral-400">
                    <span>Vertical</span>
                    <span className="tabular-nums">
                      {Math.round(cropAdjustment.offsetY * 100)}%
                    </span>
                  </span>
                  <input
                    type="range"
                    min={-0.25}
                    max={0.25}
                    step={0.01}
                    value={cropAdjustment.offsetY}
                    onChange={(e) =>
                      onCropChange({
                        ...cropAdjustment,
                        offsetY: parseFloat(e.target.value),
                      })
                    }
                    className="timeline-slider w-full"
                  />
                </label>

                <label className="flex flex-1 min-w-[140px] flex-col gap-1">
                  <span className="flex items-center justify-between text-[11px] text-neutral-400">
                    <span>Zoom</span>
                    <span className="tabular-nums">{cropAdjustment.zoom.toFixed(2)}x</span>
                  </span>
                  <input
                    type="range"
                    min={0.75}
                    max={1.55}
                    step={0.05}
                    value={cropAdjustment.zoom}
                    onChange={(e) =>
                      onCropChange({
                        ...cropAdjustment,
                        zoom: parseFloat(e.target.value),
                      })
                    }
                    className="timeline-slider w-full"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => onCropChange(DEFAULT_CROP_ADJUSTMENT)}
                  className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-neutral-200 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200/70 whitespace-nowrap shrink-0"
                >
                  Reset
                </button>
              </div>
            </div>
          )}

          <div
            role="toolbar"
            aria-label="Particle reveal controls"
            className="flex w-full flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#0b0b0e]/92 px-3 py-2 sm:flex-nowrap sm:gap-3"
          >
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onTogglePlay}
                aria-label={playing ? 'Pause animation' : 'Play animation'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-neutral-100 transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200/70"
              >
                {playing ? (
                  <Pause className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Play className="h-4 w-4" aria-hidden="true" />
                )}
              </button>

              <button
                type="button"
                onClick={onReplay}
                aria-label="Replay particle reveal"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-neutral-100 transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200/70"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="flex min-w-[140px] flex-1 items-center gap-2.5">
              <label htmlFor="reveal-timeline" className="sr-only">
                Reconstruction progress
              </label>
              <input
                id="reveal-timeline"
                type="range"
                min={0}
                max={100}
                step={0.5}
                value={Number((progress * 100).toFixed(1))}
                onChange={(e) => onScrub(parseFloat(e.target.value) / 100)}
                aria-label="Reconstruction progress"
                className="timeline-slider w-full"
              />
              <span className="w-9 text-right text-xs font-medium text-neutral-300 tabular-nums shrink-0">
                {percent}%
              </span>
            </div>

            <div className="flex w-full items-center justify-between gap-1.5 sm:w-auto sm:justify-end shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  aria-label="Load photograph"
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 text-xs font-medium text-neutral-200 transition-colors hover:bg-white/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200/70 whitespace-nowrap shrink-0"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Photo</span>
                </button>

                {canAdjustCrop && (
                  <button
                    type="button"
                    onClick={onToggleCompare}
                    aria-pressed={compareOpen}
                    aria-label="Compare original eye crop"
                    className={`inline-flex h-9 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200/70 whitespace-nowrap shrink-0 ${
                      compareOpen
                        ? 'border-amber-200/40 bg-amber-100/15 text-amber-100'
                        : 'border-white/10 bg-white/5 text-neutral-200 hover:bg-white/15'
                    }`}
                  >
                    <Columns2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Compare</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {canAdjustCrop && (
                  <button
                    type="button"
                    onClick={() => setCropOpen((prev) => !prev)}
                    aria-expanded={cropOpen}
                    aria-label="Adjust eye crop"
                    className={`inline-flex h-9 w-9 items-center justify-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200/70 ${
                      cropOpen
                        ? 'border-amber-200/40 bg-amber-100/15 text-amber-100'
                        : 'border-white/10 bg-white/5 text-neutral-200 hover:bg-white/15'
                    }`}
                  >
                    <Crop className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setCropOpen(false);
                    onToggleOpen();
                  }}
                  aria-expanded={true}
                  aria-label="Hide playback controls"
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-neutral-300 transition-colors hover:bg-white/15 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200/70"
                >
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
