import type { ImageRotationDegrees, TimetablePreviewPage } from '@/types';

export interface PreprocessedImageResult {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  lowQualityDetected: boolean;
  warnings: string[];
}

export async function loadImageFromFile(file: Blob): Promise<HTMLImageElement> {
  const objectUrl = URL.createObjectURL(file);

  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('Failed to decode image file for preview or OCR.'));
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function analyzeAndEnhanceCanvas(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  enhanceContrast: boolean,
): { lowQualityDetected: boolean; warnings: string[] } {
  const warnings: string[] = [];
  let lowQualityDetected = false;

  if (width < 600 || height < 400) {
    lowQualityDetected = true;
    warnings.push(
      `Low image resolution detected (${width}×${height}px). OCR accuracy may be reduced; review extracted rows carefully.`,
    );
  }

  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  let minLum = 255;
  let maxLum = 0;
  let sumLum = 0;
  let sampleCount = 0;

  // Sample every 4th pixel for fast luminance spread estimation
  for (let i = 0; i < data.length; i += 16) {
    const r = data[i] ?? 0;
    const g = data[i + 1] ?? 0;
    const b = data[i + 2] ?? 0;
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    if (lum < minLum) minLum = lum;
    if (lum > maxLum) maxLum = lum;
    sumLum += lum;
    sampleCount += 1;
  }

  const lumRange = maxLum - minLum;
  const meanLum = sampleCount > 0 ? sumLum / sampleCount : 128;

  if (lumRange < 75) {
    lowQualityDetected = true;
    warnings.push('Low contrast detected in image; applied contrast normalization before OCR.');
  }

  if (meanLum < 70) {
    lowQualityDetected = true;
    warnings.push('Image appears dark or underexposed; verify OCR values carefully.');
  }

  if (enhanceContrast) {
    const safeRange = Math.max(1, lumRange);
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const stretched = Math.min(255, Math.max(0, Math.round(((lum - minLum) / safeRange) * 255)));
      data[i] = stretched;
      data[i + 1] = stretched;
      data[i + 2] = stretched;
    }
    ctx.putImageData(imageData, 0, 0);
  }

  return { lowQualityDetected, warnings };
}

export function preprocessCanvas(
  source: HTMLImageElement | HTMLCanvasElement,
  options: {
    rotation?: ImageRotationDegrees;
    enhanceContrast?: boolean;
    maxDimension?: number;
  } = {},
): PreprocessedImageResult {
  const rotation = options.rotation ?? 0;
  const enhanceContrast = options.enhanceContrast ?? true;
  const maxDimension = options.maxDimension ?? 2400;

  const srcWidth =
    source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const srcHeight =
    source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;

  const scale = Math.min(1, maxDimension / Math.max(srcWidth, srcHeight, 1));
  const scaledWidth = Math.max(1, Math.round(srcWidth * scale));
  const scaledHeight = Math.max(1, Math.round(srcHeight * scale));

  const rotated = rotation === 90 || rotation === 270;
  const outWidth = rotated ? scaledHeight : scaledWidth;
  const outHeight = rotated ? scaledWidth : scaledHeight;

  const canvas = document.createElement('canvas');
  canvas.width = outWidth;
  canvas.height = outHeight;

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Browser canvas 2D context is unavailable.');
  }

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, outWidth, outHeight);

  ctx.save();
  ctx.translate(outWidth / 2, outHeight / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(source, -scaledWidth / 2, -scaledHeight / 2, scaledWidth, scaledHeight);
  ctx.restore();

  const quality = analyzeAndEnhanceCanvas(ctx, outWidth, outHeight, enhanceContrast);

  return {
    canvas,
    width: outWidth,
    height: outHeight,
    lowQualityDetected: quality.lowQualityDetected,
    warnings: quality.warnings,
  };
}

export async function generateImagePreview(
  file: File,
  rotation: ImageRotationDegrees = 0,
): Promise<TimetablePreviewPage> {
  const image = await loadImageFromFile(file);
  const processed = preprocessCanvas(image, {
    rotation,
    enhanceContrast: false,
    maxDimension: 1400,
  });

  return {
    pageNumber: 1,
    imageUrl: processed.canvas.toDataURL('image/png'),
    width: processed.width,
    height: processed.height,
  };
}
