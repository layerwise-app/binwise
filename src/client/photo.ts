import { limits, photoTypes } from '~/config';
import { AppError } from '~/core/errors';

/** Checks and shrinks a photo in the browser, so uploads stay small. */
export async function preparePhoto(file: File, longestSide: number = limits.photoPixels): Promise<Blob> {
  if (!(photoTypes as readonly string[]).includes(file.type)) throw new AppError('invalid', 'Use a JPEG, PNG or WebP photo.');
  if (file.size > limits.photoBytes) throw new AppError('limit', `This photo is ${(file.size / 1024 / 1024).toFixed(1)} MB. The limit is 10 MB.`);
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new AppError('invalid', 'This file can\u2019t be read as a photo.');
  }
  const scale = Math.min(1, longestSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d')!;
  // JPEG has no transparency, so give clear areas a white background.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const toBlob = (type: string) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, 0.85));
  // Safari can't write WebP and answers with a PNG instead.
  const webp = await toBlob('image/webp');
  const blob = webp?.type === 'image/webp' ? webp : await toBlob('image/jpeg');
  if (!blob) throw new AppError('failed', 'The photo couldn\u2019t be prepared. Try another one.');
  return blob;
}

export function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
