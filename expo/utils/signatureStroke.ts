export type SignaturePoint = { x: number; y: number };

const pair = (p: SignaturePoint) =>
  `${Math.round(p.x * 10) / 10} ${Math.round(p.y * 10) / 10}`;

const distance = (a: SignaturePoint, b: SignaturePoint) => Math.hypot(b.x - a.x, b.y - a.y);

// Bound the tangent by the shorter adjacent segment to limit overshoot at turns.
function tangent(a: SignaturePoint, b: SignaturePoint, c: SignaturePoint): SignaturePoint {
  const ab = distance(a, b), bc = distance(b, c);
  if (!ab || !bc) return { x: 0, y: 0 };
  const x = (b.x - a.x) / ab + (c.x - b.x) / bc;
  const y = (b.y - a.y) / ab + (c.y - b.y) / bc;
  const scale = Math.min(ab, bc) / 6;
  return { x: x * scale, y: y * scale };
}

/** Interpolate the recorded touch points, preserving corners and endpoints. */
export function signatureStrokePath(points: readonly SignaturePoint[]): string {
  if (!points.length) return '';
  if (points.length === 1) return `M ${pair(points[0])} l 0.1 0`;
  let path = `M ${pair(points[0])}`;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i], b = points[i + 1];
    if (points.length === 2) return `${path} L ${pair(b)}`;
    const ta = i > 0 ? tangent(points[i - 1], a, b)
      : { x: (b.x - a.x) / 3, y: (b.y - a.y) / 3 };
    const tb = i + 2 < points.length ? tangent(a, b, points[i + 2])
      : { x: (b.x - a.x) / 3, y: (b.y - a.y) / 3 };
    path += ` C ${pair({ x: a.x + ta.x, y: a.y + ta.y })} ${pair({ x: b.x - tb.x, y: b.y - tb.y })} ${pair(b)}`;
  }
  return path;
}
