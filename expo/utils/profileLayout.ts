export type ProfileLayout = 'wide' | 'compact' | 'stacked';

/** Respect both screen width and the user's text-size preference without reducing font sizes. */
export function getProfileLayout(width: number, fontScale = 1): ProfileLayout {
  const effectiveWidth = width / Math.max(1, fontScale);
  if (effectiveWidth < 320) return 'stacked';
  if (effectiveWidth < 600) return 'compact';
  return 'wide';
}
