import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

const LADDER = [
  { width: 1280, compress: 0.82 },
  { width: 1024, compress: 0.78 },
  { width: 832, compress: 0.74 },
  { width: 640, compress: 0.7 },
  { width: 512, compress: 0.65 },
] as const;

function stripDataUriPrefix(value: string): string {
  if (!value.startsWith('data:')) return value;
  const comma = value.indexOf(',');
  return comma === -1 ? value : value.slice(comma + 1);
}

function base64ByteLength(value: string): number {
  const cleaned = value.replace(/=+$/, '');
  return Math.floor((cleaned.length * 3) / 4);
}

/**
 * Resize a local image URI into a raw-base64 JPEG that fits a byte budget.
 * Used before document photos are sent to the approval agent.
 */
export async function resizeForUpload(
  imageUri: string,
  maxBytes: number,
): Promise<{ base64: string; mimeType: 'image/jpeg' }> {
  for (const step of LADDER) {
    const context = ImageManipulator.manipulate(imageUri);
    context.resize({ width: step.width });
    const rendered = await context.renderAsync();
    const saved = await rendered.saveAsync({
      format: SaveFormat.JPEG,
      compress: step.compress,
      base64: true,
    });
    const release = (value: unknown) => {
      if (value && typeof value === 'object' && 'release' in value && typeof value.release === 'function') {
        value.release();
      }
    };
    release(rendered);
    release(context);
    const base64 = saved.base64 ? stripDataUriPrefix(saved.base64) : '';
    if (base64 && base64ByteLength(base64) <= maxBytes) {
      return { base64, mimeType: 'image/jpeg' };
    }
  }
  throw new Error('IMAGE_TOO_LARGE');
}
