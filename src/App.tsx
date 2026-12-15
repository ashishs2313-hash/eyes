import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Upload, X } from 'lucide-react';
import { PlaybackDock } from './components/PlaybackDock';
import { EyeParticleScene, SceneTelemetry } from './scene/EyeParticleScene';
import {
  buildCroppedEyeCanvas,
  LoadedEyeSource,
  loadEyeSource,
} from './utils/eyeImageSource';
import {
  clamp,
  CropAdjustment,
  DEFAULT_CROP_ADJUSTMENT,
  getAnimationPhase,
} from './utils/particleMath';

function readInitialQueryParams(): {
  initialProgress: number;
  initialPlaying: boolean;
  initialControlsOpen: boolean;
  initialCompareOpen: boolean;
} {
  const params = new URLSearchParams(window.location.search);
  const tRaw = params.get('t');
  const parsedT = tRaw !== null ? parseFloat(tRaw) : NaN;
  const hasExplicitT = Number.isFinite(parsedT);
  const pausedParam = params.get('paused') === '1';
  const controlsParam = params.get('controls') === '1';
  const compareParam = params.get('compare') === '1';

  return {
    initialProgress: hasExplicitT ? clamp(parsedT, 0, 1) : 0,
    initialPlaying: hasExplicitT ? !pausedParam && parsedT < 1 : !pausedParam,
    initialControlsOpen: controlsParam,
    initialCompareOpen: compareParam,
  };
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const missingFileInputRef = useRef<HTMLInputElement | null>(null);
  const sceneRef = useRef<EyeParticleScene | null>(null);
  const sourceRef = useRef<LoadedEyeSource | null>(null);
  const customUrlRef = useRef<string | null>(null);

  const initialQuery = useRef(readInitialQueryParams());

  const [telemetry, setTelemetry] = useState<SceneTelemetry>(() => ({
    progress: initialQuery.current.initialProgress,
    phase: getAnimationPhase(initialQuery.current.initialProgress),
    playing: initialQuery.current.initialPlaying,
    particleCount: 0,
  }));
  const [controlsOpen, setControlsOpen] = useState(
    initialQuery.current.initialControlsOpen,
  );
  const [compareOpen, setCompareOpen] = useState(
    initialQuery.current.initialCompareOpen,
  );
  const [sourceKind, setSourceKind] = useState<
    'loading' | 'amma-photo' | 'user-upload' | 'missing'
  >('loading');
  const [originalCropUrl, setOriginalCropUrl] = useState<string | null>(null);
  const [cropAdjustment, setCropAdjustment] = useState<CropAdjustment>(
    DEFAULT_CROP_ADJUSTMENT,
  );
  const [webglError, setWebglError] = useState(false);

  const telemetryHandlerRef = useRef<(state: SceneTelemetry) => void>(() => {});
  telemetryHandlerRef.current = (state: SceneTelemetry) => {
    setTelemetry(state);
  };

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const prefersReducedMotion =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    const { initialProgress, initialPlaying } = initialQuery.current;

    let scene: EyeParticleScene | null = null;
    try {
      scene = new EyeParticleScene({
        container: mountEl,
        initialProgress,
        initialPlaying,
        reducedMotion: prefersReducedMotion,
        onStateChange: (state) => telemetryHandlerRef.current(state),
      });
      sceneRef.current = scene;
    } catch {
      setWebglError(true);
    }

    let cancelled = false;
    loadEyeSource(null, DEFAULT_CROP_ADJUSTMENT)
      .then((loaded) => {
        if (cancelled) return;
        sourceRef.current = loaded;
        setSourceKind(loaded.sourceKind);
        setOriginalCropUrl(loaded.cropPreviewDataUrl);
        if (scene) {
          scene.setEyeSource(loaded);
        }
      })
      .catch(() => {
        if (cancelled) return;
        setSourceKind('missing');
      });

    return () => {
      cancelled = true;
      if (scene) {
        scene.dispose();
        sceneRef.current = null;
      }
      if (customUrlRef.current) {
        URL.revokeObjectURL(customUrlRef.current);
        customUrlRef.current = null;
      }
    };
  }, []);

  const handleTogglePlay = useCallback(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setPlaying(!telemetry.playing);
  }, [telemetry.playing]);

  const handleReplay = useCallback(() => {
    sceneRef.current?.replay();
  }, []);

  const handleScrub = useCallback((value: number) => {
    const scene = sceneRef.current;
    if (!scene) return;
    scene.setPlaying(false);
    scene.setProgress(value);
  }, []);

  const handleUploadFile = useCallback((file: File) => {
    if (!file.type.startsWith('image/')) return;
    if (customUrlRef.current) {
      URL.revokeObjectURL(customUrlRef.current);
    }
    const objectUrl = URL.createObjectURL(file);
    customUrlRef.current = objectUrl;
    setCropAdjustment(DEFAULT_CROP_ADJUSTMENT);

    loadEyeSource(objectUrl, DEFAULT_CROP_ADJUSTMENT)
      .then((loaded) => {
        sourceRef.current = loaded;
        setSourceKind(loaded.sourceKind);
        setOriginalCropUrl(loaded.cropPreviewDataUrl);
        if (sceneRef.current) {
          sceneRef.current.setEyeSource(loaded);
          sceneRef.current.replay();
        }
      })
      .catch(() => {
        // Keep current loaded source if uploaded file fails to decode
      });
  }, []);

  const handleCropChange = useCallback((next: CropAdjustment) => {
    setCropAdjustment(next);
    const current = sourceRef.current;
    if (!current || !current.sourceImage) return;

    const cropped = buildCroppedEyeCanvas(
      current.sourceImage,
      current.isDefaultAmmaPhoto,
      next,
    );
    const updated: LoadedEyeSource = {
      ...current,
      ...cropped,
      aspect: cropped.width / cropped.height,
    };
    sourceRef.current = updated;
    setOriginalCropUrl(updated.cropPreviewDataUrl);
    if (sceneRef.current) {
      sceneRef.current.setEyeSource(updated);
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (event.code === 'Space') {
        event.preventDefault();
        handleTogglePlay();
      } else if (event.key === 'r' || event.key === 'R') {
        event.preventDefault();
        handleReplay();
      } else if (event.key === 'h' || event.key === 'H') {
        event.preventDefault();
        setControlsOpen((prev) => !prev);
      } else if (event.key === 'c' || event.key === 'C') {
        event.preventDefault();
        setCompareOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleReplay, handleTogglePlay]);

  const handleDragOver = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
  };

  const handleDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault();
    const file = event.dataTransfer.files?.[0];
    if (file) {
      handleUploadFile(file);
    }
  };

  const hasPhoto = sourceKind === 'amma-photo' || sourceKind === 'user-upload';

  return (
    <main
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      data-phase={telemetry.phase}
      data-progress={Math.round(telemetry.progress * 100)}
      data-source={sourceKind}
      data-particles={telemetry.particleCount}
      className="relative h-screen w-screen overflow-hidden bg-black"
    >
      <div
        ref={canvasMountRef}
        className="h-full w-full"
        aria-label="Particle reconstruction of the original uploaded eyes and surrounding skin"
      />

      {sourceKind === 'missing' && (
        <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-black px-6 text-center">
          <input
            ref={missingFileInputRef}
            type="file"
            accept="image/*"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleUploadFile(file);
            }}
            className="sr-only"
            aria-label="Upload Amma's photograph"
          />
          <p className="max-w-md text-sm text-neutral-300">
            The original photograph could not be found in this project. Upload the
            photograph to animate its exact eye region.
          </p>
          <button
            type="button"
            onClick={() => missingFileInputRef.current?.click()}
            className="mt-4 inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-200/70"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            <span>Upload Photograph</span>
          </button>
        </div>
      )}

      {webglError && originalCropUrl && (
        <div className="absolute inset-0 flex items-center justify-center bg-black p-6">
          <img
            src={originalCropUrl}
            alt="Original eye-region crop from the uploaded photograph"
            referrerPolicy="no-referrer"
            className="max-h-[75vh] max-w-[85vw] object-contain"
          />
        </div>
      )}

      {compareOpen && originalCropUrl && (
        <aside
          aria-label="Original photographic eye-region reference"
          className="fixed top-4 right-4 z-20 w-[min(360px,calc(100vw-32px))] rounded-xl border border-white/15 bg-[#0a0a0d]/95 p-3"
        >
          <div className="mb-2 flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-neutral-300">
              Original Photo Crop
            </span>
            <button
              type="button"
              onClick={() => setCompareOpen(false)}
              aria-label="Close original crop comparison"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          <img
            src={originalCropUrl}
            alt="Unmodified original photographic crop of the two eyes and surrounding skin"
            referrerPolicy="no-referrer"
            className="w-full rounded-lg object-contain"
          />
        </aside>
      )}

      {hasPhoto && (
        <PlaybackDock
          isOpen={controlsOpen}
          onToggleOpen={() => setControlsOpen((prev) => !prev)}
          playing={telemetry.playing}
          progress={telemetry.progress}
          canAdjustCrop={hasPhoto}
          compareOpen={compareOpen}
          onToggleCompare={() => setCompareOpen((prev) => !prev)}
          cropAdjustment={cropAdjustment}
          onTogglePlay={handleTogglePlay}
          onReplay={handleReplay}
          onScrub={handleScrub}
          onUploadFile={handleUploadFile}
          onCropChange={handleCropChange}
        />
      )}
    </main>
  );
}
