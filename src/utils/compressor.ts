import type { CompressionMethod, CompressionResult } from "../types/vault";

export type CompressionPreset = "smart" | "balanced" | "high-detail";

export const TARGET_REDUCTION_PERCENT = 70;

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / Math.pow(1024, idx);
  if (idx === 0) return `${Math.round(value)} B`;
  if (idx === 1) return `${value.toFixed(1)} KB`;
  return `${value.toFixed(2)} ${units[idx]}`;
}

export function formatSpaceSavedMBGB(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0.00 MB";
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) {
    return `${gb.toFixed(2)} GB`;
  }
  const mb = bytes / (1024 * 1024);
  if (mb >= 0.01) {
    return `${mb.toFixed(2)} MB`;
  }
  const kb = bytes / 1024;
  return `${kb.toFixed(1)} KB`;
}

function isCompressibleRasterImage(mimeType: string): boolean {
  return (
    mimeType === "image/jpeg" ||
    mimeType === "image/jpg" ||
    mimeType === "image/png" ||
    mimeType === "image/webp" ||
    mimeType === "image/bmp" ||
    mimeType === "image/avif"
  );
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality);
  });
}

async function encodeSurfaceToBlob(
  surface: OffscreenCanvas | HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  if (typeof OffscreenCanvas !== "undefined" && surface instanceof OffscreenCanvas) {
    return surface.convertToBlob({ type: mimeType, quality });
  }
  return canvasToBlob(surface as HTMLCanvasElement, mimeType, quality);
}

function loadImageElement(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Unable to decode image "${file.name}".`));
    };
    img.src = url;
  });
}

function stripExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx > 0 ? name.slice(0, idx) : name;
}

async function renderThumbBase64FromSource(
  source: ImageBitmap | HTMLImageElement,
  srcW: number,
  srcH: number
): Promise<string | undefined> {
  try {
    const maxDim = 384;
    const scale = Math.min(1, maxDim / Math.max(srcW, srcH));
    const tw = Math.max(1, Math.round(srcW * scale));
    const th = Math.max(1, Math.round(srcH * scale));

    const thumbCanvas =
      typeof OffscreenCanvas !== "undefined"
        ? new OffscreenCanvas(tw, th)
        : document.createElement("canvas");
    thumbCanvas.width = tw;
    thumbCanvas.height = th;
    const tCtx = thumbCanvas.getContext("2d") as
      | OffscreenCanvasRenderingContext2D
      | CanvasRenderingContext2D
      | null;
    if (!tCtx) return undefined;
    tCtx.drawImage(source, 0, 0, tw, th);
    const thumbBlob = await encodeSurfaceToBlob(thumbCanvas, "image/webp", 0.5);
    if (!thumbBlob) return undefined;
    return await blobToBase64(thumbBlob);
  } catch {
    return undefined;
  }
}

async function compressRasterImage(
  file: File,
  preset: CompressionPreset = "smart"
): Promise<CompressionResult> {
  const maxEdge = preset === "high-detail" ? 2800 : preset === "balanced" ? 1920 : 2200;
  const targetQuality =
    preset === "high-detail" ? 0.84 : preset === "balanced" ? 0.62 : 0.72;

  let source: ImageBitmap | HTMLImageElement;
  let targetW = 0;
  let targetH = 0;
  let isBitmap = false;

  // Fast hardware-accelerated decode & pre-resize via createImageBitmap when available
  if (typeof createImageBitmap === "function") {
    try {
      const probeBitmap = await createImageBitmap(file);
      const natW = probeBitmap.width;
      const natH = probeBitmap.height;
      if (Math.max(natW, natH) > maxEdge) {
        const scale = maxEdge / Math.max(natW, natH);
        targetW = Math.max(1, Math.round(natW * scale));
        targetH = Math.max(1, Math.round(natH * scale));
        probeBitmap.close();
        source = await createImageBitmap(file, {
          resizeWidth: targetW,
          resizeHeight: targetH,
          resizeQuality: "medium",
        });
      } else {
        targetW = natW;
        targetH = natH;
        source = probeBitmap;
      }
      isBitmap = true;
    } catch {
      const img = await loadImageElement(file);
      const natW = img.naturalWidth || img.width;
      const natH = img.naturalHeight || img.height;
      const scale = Math.max(natW, natH) > maxEdge ? maxEdge / Math.max(natW, natH) : 1;
      targetW = Math.max(1, Math.round(natW * scale));
      targetH = Math.max(1, Math.round(natH * scale));
      source = img;
    }
  } else {
    const img = await loadImageElement(file);
    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    const scale = Math.max(natW, natH) > maxEdge ? maxEdge / Math.max(natW, natH) : 1;
    targetW = Math.max(1, Math.round(natW * scale));
    targetH = Math.max(1, Math.round(natH * scale));
    source = img;
  }

  try {
    const surface =
      typeof OffscreenCanvas !== "undefined"
        ? new OffscreenCanvas(targetW, targetH)
        : document.createElement("canvas");
    surface.width = targetW;
    surface.height = targetH;

    const ctx = surface.getContext("2d") as
      | OffscreenCanvasRenderingContext2D
      | CanvasRenderingContext2D
      | null;
    if (!ctx) {
      throw new Error("Canvas 2D context is unavailable for image compression.");
    }

    ctx.drawImage(source, 0, 0, targetW, targetH);

    // Encode compressed WebP + tiny 384px AI thumbnail in parallel (single pass!)
    const [webpBlob, analysisThumbBase64] = await Promise.all([
      encodeSurfaceToBlob(surface, "image/webp", targetQuality),
      renderThumbBase64FromSource(source, targetW, targetH),
    ]);

    let bestBlob: Blob | null =
      webpBlob && webpBlob.type === "image/webp" ? webpBlob : null;
    let bestMethod: CompressionMethod = "webp";

    // Only encode a single JPEG fallback if WebP is unavailable or barely reduced file size
    if (!bestBlob || bestBlob.size > file.size * 0.9) {
      const jpegBlob = await encodeSurfaceToBlob(surface, "image/jpeg", targetQuality);
      if (jpegBlob && (!bestBlob || jpegBlob.size < bestBlob.size)) {
        bestBlob = jpegBlob;
        bestMethod = "jpeg";
      }
    }

    // Adaptive 70% target loop for "smart" mode (reuses already-decoded `source`)
    const targetMaxBytes = file.size * (1 - TARGET_REDUCTION_PERCENT / 100);
    if (preset === "smart" && (!bestBlob || bestBlob.size > targetMaxBytes)) {
      const adaptiveSteps: Array<{ maxDim: number; quality: number }> = [
        { maxDim: 2200, quality: 0.54 },
        { maxDim: 1600, quality: 0.48 },
        { maxDim: 1280, quality: 0.42 },
      ];
      for (const step of adaptiveSteps) {
        if (bestBlob && bestBlob.size <= targetMaxBytes) break;
        const stepScale = Math.min(1, step.maxDim / Math.max(targetW, targetH));
        const sw = Math.max(1, Math.round(targetW * stepScale));
        const sh = Math.max(1, Math.round(targetH * stepScale));

        let stepSurface: OffscreenCanvas | HTMLCanvasElement = surface;
        if (sw !== targetW || sh !== targetH) {
          stepSurface =
            typeof OffscreenCanvas !== "undefined"
              ? new OffscreenCanvas(sw, sh)
              : document.createElement("canvas");
          stepSurface.width = sw;
          stepSurface.height = sh;
          const sCtx = stepSurface.getContext("2d") as
            | OffscreenCanvasRenderingContext2D
            | CanvasRenderingContext2D
            | null;
          if (!sCtx) continue;
          sCtx.drawImage(source, 0, 0, sw, sh);
        }

        const candidateWebp = await encodeSurfaceToBlob(
          stepSurface,
          "image/webp",
          step.quality
        );
        if (
          candidateWebp &&
          candidateWebp.type === "image/webp" &&
          (!bestBlob || candidateWebp.size < bestBlob.size)
        ) {
          bestBlob = candidateWebp;
          bestMethod = "webp";
        } else if (!candidateWebp || candidateWebp.type !== "image/webp") {
          const candidateJpeg = await encodeSurfaceToBlob(
            stepSurface,
            "image/jpeg",
            step.quality
          );
          if (candidateJpeg && (!bestBlob || candidateJpeg.size < bestBlob.size)) {
            bestBlob = candidateJpeg;
            bestMethod = "jpeg";
          }
        }
      }
    }

    // Never bloat: if original was already smaller or equal, keep raw original
    if (!bestBlob || bestBlob.size >= file.size) {
      const previewUrl = URL.createObjectURL(file);
      return {
        originalFile: file,
        compressedBlob: file,
        outputFileName: file.name,
        outputMimeType: file.type || "image/png",
        originalSize: file.size,
        compressedSize: file.size,
        savedBytes: 0,
        reductionPercent: 0,
        method: "raw",
        width: targetW,
        height: targetH,
        previewBeforeUrl: previewUrl,
        previewAfterUrl: previewUrl,
        analysisThumbBase64,
      };
    }

    const ext = bestMethod === "webp" ? "webp" : "jpg";
    const outputMimeType = bestMethod === "webp" ? "image/webp" : "image/jpeg";
    const outputFileName = `${stripExtension(file.name)}.${ext}`;
    const savedBytes = Math.max(0, file.size - bestBlob.size);
    const reductionPercent =
      file.size > 0 ? Math.round((savedBytes / file.size) * 1000) / 10 : 0;

    return {
      originalFile: file,
      compressedBlob: bestBlob,
      outputFileName,
      outputMimeType,
      originalSize: file.size,
      compressedSize: bestBlob.size,
      savedBytes,
      reductionPercent,
      method: bestMethod,
      width: targetW,
      height: targetH,
      previewBeforeUrl: URL.createObjectURL(file),
      previewAfterUrl: URL.createObjectURL(bestBlob),
      analysisThumbBase64,
    };
  } finally {
    if (isBitmap && "close" in source) {
      source.close();
    }
  }
}

async function compressWithGzipStream(file: File): Promise<CompressionResult> {
  if (typeof CompressionStream === "undefined") {
    return {
      originalFile: file,
      compressedBlob: file,
      outputFileName: file.name,
      outputMimeType: file.type || "application/octet-stream",
      originalSize: file.size,
      compressedSize: file.size,
      savedBytes: 0,
      reductionPercent: 0,
      method: "raw",
    };
  }

  const compressedStream = file.stream().pipeThrough(new CompressionStream("gzip"));
  const compressedBlob = await new Response(compressedStream, {
    headers: { "Content-Type": "application/gzip" },
  }).blob();

  if (compressedBlob.size >= file.size || file.size === 0) {
    return {
      originalFile: file,
      compressedBlob: file,
      outputFileName: file.name,
      outputMimeType: file.type || "application/octet-stream",
      originalSize: file.size,
      compressedSize: file.size,
      savedBytes: 0,
      reductionPercent: 0,
      method: "raw",
    };
  }

  const savedBytes = Math.max(0, file.size - compressedBlob.size);
  const reductionPercent = Math.round((savedBytes / file.size) * 1000) / 10;

  return {
    originalFile: file,
    compressedBlob,
    outputFileName: `${file.name}.gz`,
    outputMimeType: "application/gzip",
    originalSize: file.size,
    compressedSize: compressedBlob.size,
    savedBytes,
    reductionPercent,
    method: "gzip",
  };
}

export async function compressFileClientSide(
  file: File,
  preset: CompressionPreset = "smart"
): Promise<CompressionResult> {
  const mime = file.type || "";
  if (isCompressibleRasterImage(mime)) {
    return compressRasterImage(file, preset);
  }
  return compressWithGzipStream(file);
}

export async function decompressBlobIfNeeded(
  blob: Blob,
  method: CompressionMethod,
  originalMimeType: string
): Promise<Blob> {
  if (method !== "gzip" || typeof DecompressionStream === "undefined") {
    return new Blob([blob], { type: originalMimeType || blob.type });
  }

  const decompressedStream = blob.stream().pipeThrough(new DecompressionStream("gzip"));
  const decompressed = await new Response(decompressedStream).blob();
  return new Blob([decompressed], {
    type: originalMimeType || "application/octet-stream",
  });
}

export function isTextLikeFile(fileName: string, mimeType: string): boolean {
  if (mimeType.startsWith("text/")) return true;
  if (
    mimeType === "application/json" ||
    mimeType === "application/xml" ||
    mimeType === "application/javascript" ||
    mimeType === "application/typescript"
  ) {
    return true;
  }
  const lower = fileName.toLowerCase();
  return (
    lower.endsWith(".md") ||
    lower.endsWith(".txt") ||
    lower.endsWith(".json") ||
    lower.endsWith(".csv") ||
    lower.endsWith(".ts") ||
    lower.endsWith(".tsx") ||
    lower.endsWith(".js") ||
    lower.endsWith(".jsx") ||
    lower.endsWith(".py") ||
    lower.endsWith(".yml") ||
    lower.endsWith(".yaml") ||
    lower.endsWith(".sql") ||
    lower.endsWith(".html") ||
    lower.endsWith(".css") ||
    lower.endsWith(".log") ||
    lower.endsWith(".env")
  );
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error("Failed to read file bytes."));
    reader.readAsDataURL(blob);
  });
}

export async function extractAnalysisPayload(compression: CompressionResult): Promise<{
  fileName: string;
  mimeType: string;
  textContent?: string;
  base64Data?: string;
}> {
  const { originalFile, compressedBlob, outputMimeType, analysisThumbBase64 } =
    compression;
  const origMime = originalFile.type || "application/octet-stream";

  if (isTextLikeFile(originalFile.name, origMime)) {
    const text = await originalFile.slice(0, 12000).text();
    return {
      fileName: originalFile.name,
      mimeType: origMime,
      textContent: text.slice(0, 8000),
    };
  }

  // Zero re-decoding: reuse pre-encoded 384px WebP thumbnail
  if (analysisThumbBase64) {
    return {
      fileName: originalFile.name,
      mimeType: "image/webp",
      base64Data: analysisThumbBase64,
    };
  }

  if (origMime.startsWith("image/") && compressedBlob.size <= 2 * 1024 * 1024) {
    const base64Data = await blobToBase64(compressedBlob);
    return {
      fileName: originalFile.name,
      mimeType: outputMimeType.startsWith("image/") ? outputMimeType : origMime,
      base64Data,
    };
  }

  // Send PDF up to 4MB for Gemini document understanding
  if (origMime === "application/pdf" && originalFile.size <= 4 * 1024 * 1024) {
    const base64Data = await blobToBase64(originalFile);
    return {
      fileName: originalFile.name,
      mimeType: origMime,
      base64Data,
    };
  }

  return {
    fileName: originalFile.name,
    mimeType: origMime,
  };
}

export async function compressFilesParallel(
  files: File[],
  preset: CompressionPreset = "smart",
  concurrency = Math.min(6, Math.max(3, navigator.hardwareConcurrency || 4))
): Promise<CompressionResult[]> {
  const results: CompressionResult[] = new Array(files.length);
  let currentIndex = 0;

  async function worker() {
    while (currentIndex < files.length) {
      const index = currentIndex++;
      results[index] = await compressFileClientSide(files[index], preset);
    }
  }

  const workers = Array.from(
    { length: Math.min(concurrency, files.length) },
    () => worker()
  );
  await Promise.all(workers);
  return results;
}
