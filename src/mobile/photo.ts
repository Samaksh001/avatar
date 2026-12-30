const MAX_DIMENSION = 1280;
const JPEG_QUALITY = 0.72;
const MAX_OUTPUT_BYTES = 1_500_000; 

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not read the selected photo')); };
    img.src = url;
  });
}

async function compressToDataUrl(file: File): Promise<string> {
  const img = await loadImage(file);
  const scale = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.naturalWidth * scale);
  canvas.height = Math.round(img.naturalHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Photo compression is not supported on this device');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', JPEG_QUALITY);
}

function dataUrlByteLength(dataUrl: string): number {
  const base64 = dataUrl.split(',')[1] || '';
  return Math.floor((base64.length * 3) / 4);
}

export interface CapturedPhoto { dataUrl: string; approxBytes: number }

export function capturePhoto({ camera = true }: { camera?: boolean } = {}): Promise<CapturedPhoto | null> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    if (camera) input.setAttribute('capture', 'environment');
    input.style.display = 'none';
    input.onchange = async () => {
      const file = input.files?.[0];
      document.body.removeChild(input);
      if (!file) { resolve(null); return; }
      try {
        const dataUrl = await compressToDataUrl(file);
        const approxBytes = dataUrlByteLength(dataUrl);
        if (approxBytes > MAX_OUTPUT_BYTES) {
          reject(new Error('Photo is still too large after compression — try again in better light or a simpler shot'));
          return;
        }
        resolve({ dataUrl, approxBytes });
      } catch (e) {
        reject(e instanceof Error ? e : new Error('Could not process the photo'));
      }
    };
    document.body.appendChild(input);
    input.click();
  });
}
