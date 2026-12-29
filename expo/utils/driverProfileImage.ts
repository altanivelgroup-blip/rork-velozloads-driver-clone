// A compact, self-reported cosmetic thumbnail, never an identity credential.
export type DriverProfileImageKind = 'photo' | 'logo';
export type DriverProfileImage = { kind: DriverProfileImageKind; uri: string };

export const MAX_PROFILE_IMAGE_URI_LENGTH = 48 * 1024;
export const MAX_PROFILE_IMAGE_SOURCE_BYTES = 20 * 1024 * 1024;

export function parseDriverProfileImage(value: unknown): DriverProfileImage | null {
  if (!value || typeof value !== 'object') return null;
  const { kind, uri } = value as Record<string, unknown>;
  if ((kind !== 'photo' && kind !== 'logo') || typeof uri !== 'string' || uri.length > MAX_PROFILE_IMAGE_URI_LENGTH) return null;
  // Restrict rendering to bounded, locally generated raster image data.
  // No arbitrary remote URLs, SVGs or other executable formats.
  const match = /^data:image\/(jpeg|png);base64,([A-Za-z0-9+/]+={0,2})$/.exec(uri);
  if (!match || match[2].length % 4 !== 0) return null;
  if (match[1] === 'jpeg' ? !match[2].startsWith('/9j/') : !match[2].startsWith('iVBORw0KGgo')) return null;
  return { kind, uri };
}

export function profileImageResize(width: number, height: number, maxEdge: number): { width: number } | { height: number } {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0 || maxEdge <= 0 || width * height > 40_000_000) {
    throw new Error('invalid-profile-image-size');
  }
  return width >= height ? { width: Math.min(maxEdge, Math.round(width)) } : { height: Math.min(maxEdge, Math.round(height)) };
}
