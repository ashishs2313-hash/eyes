import {
  computeEyeCropRect,
  CropAdjustment,
  DEFAULT_CROP_ADJUSTMENT,
} from './particleMath';

export const AMMA_PHOTO_URL =
  '/assets/aistudio/Screenshot_20261215_105725_Gallery_d3ba1f85.jpg';

export interface LoadedEyeSource {
  canvas: HTMLCanvasElement;
  imageData: ImageData;
  width: number;
  height: number;
  aspect: number;
  sourceKind: 'amma-photo' | 'user-upload';
  sourceImage: HTMLImageElement;
  isDefaultAmmaPhoto: boolean;
  cropPreviewDataUrl: string;
}

/**
 * Loads an actual photographic image from a URL or object URL and verifies it
 * decoded with non-zero pixel dimensions. Never fabricates or draws fallback artwork.
 */
export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        reject(new Error(`Source photograph decoded with zero dimensions: ${src}`));
      }
    };
    img.onerror = () =>
      reject(new Error(`Source photograph could not be loaded from ${src}`));
    img.src = src;
  });
}

/**
 * Extracts the exact tight two-eye close-up crop directly from the original
 * photograph at native pixel resolution without altering colours, skin texture,
 * eye shape, or facial details.
 */
export function buildCroppedEyeCanvas(
  img: HTMLImageElement,
  isDefaultAmmaPhoto: boolean,
  adjustment: CropAdjustment = DEFAULT_CROP_ADJUSTMENT,
  maxWidth = 1400,
): {
  canvas: HTMLCanvasElement;
  imageData: ImageData;
  width: number;
  height: number;
  cropPreviewDataUrl: string;
} {
  const crop = computeEyeCropRect(
    img.naturalWidth,
    img.naturalHeight,
    isDefaultAmmaPhoto,
    adjustment,
  );
  const scale = Math.min(1, maxWidth / Math.max(1, crop.sw));
  const outW = Math.max(64, Math.round(crop.sw * scale));
  const outH = Math.max(32, Math.round(crop.sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context');
  }

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, outW, outH);

  const imageData = ctx.getImageData(0, 0, outW, outH);
  const cropPreviewDataUrl = canvas.toDataURL('image/png');
  return { canvas, imageData, width: outW, height: outH, cropPreviewDataUrl };
}

/**
 * Loads the real uploaded Amma photograph (or user-selected photo) and extracts
 * exact photographic pixels of the two-eye region. Throws if unavailable so the
 * UI asks the user to upload the photo rather than drawing substitute artwork.
 */
export async function loadEyeSource(
  customUrl: string | null,
  adjustment: CropAdjustment = DEFAULT_CROP_ADJUSTMENT,
): Promise<LoadedEyeSource> {
  const isDefault = !customUrl;
  const url = customUrl ?? AMMA_PHOTO_URL;
  const img = await loadImageElement(url);
  const cropped = buildCroppedEyeCanvas(img, isDefault, adjustment);

  return {
    ...cropped,
    aspect: cropped.width / cropped.height,
    sourceKind: isDefault ? 'amma-photo' : 'user-upload',
    sourceImage: img,
    isDefaultAmmaPhoto: isDefault,
  };
}
