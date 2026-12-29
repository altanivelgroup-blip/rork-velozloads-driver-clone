/**
 * Pure-TypeScript QR Code generator (byte mode, ISO/IEC 18004).
 *
 * Self-contained — no native dependencies — so it runs in Expo Go and on web.
 * Supports versions 1–10 with error correction levels L / M / Q / H, which
 * comfortably covers tracking URLs (up to ~270 bytes at L, ~190 at M).
 *
 * Public API:
 *   - `encodeQrMatrix(text, ecLevel)` → boolean[][] (true = dark module)
 */

export type EcLevel = "L" | "M" | "Q" | "H";

// ── Galois Field arithmetic for Reed–Solomon ────────────────────────────────

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) GF_EXP[i] = GF_EXP[i - 255];
})();

const gfMul = (a: number, b: number): number =>
  a === 0 || b === 0 ? 0 : GF_EXP[GF_LOG[a] + GF_LOG[b]];

function rsGeneratorPoly(degree: number): number[] {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], GF_EXP[i]);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: number[], eccCount: number): number[] {
  const gen = rsGeneratorPoly(eccCount);
  const buf = new Array(data.length + eccCount).fill(0);
  for (let i = 0; i < data.length; i += 1) buf[i] = data[i];
  for (let i = 0; i < data.length; i += 1) {
    const coef = buf[i];
    if (coef === 0) continue;
    for (let j = 0; j < gen.length; j += 1) {
      buf[i + j] ^= gfMul(gen[j], coef);
    }
  }
  return buf.slice(data.length);
}

// ── Capacity tables (byte mode) for versions 1–10 ───────────────────────────
// Index = version-1. Each entry: [totalCodewords, ecPerBlock(L,M,Q,H), blocksPerGroup]
// Simplified: single-group interleaving for v1–10.
type VersionSpec = {
  totalCodewords: number;
  ec: Record<EcLevel, number>;
  dataBits: number; // data codewords * 8
};

const VERSIONS: VersionSpec[] = [
  { totalCodewords: 26, ec: { L: 7, M: 10, Q: 13, H: 17 }, dataBits: 19 * 8 },
  { totalCodewords: 44, ec: { L: 10, M: 16, Q: 22, H: 28 }, dataBits: 34 * 8 },
  { totalCodewords: 70, ec: { L: 15, M: 26, Q: 18, H: 22 }, dataBits: 55 * 8 },
  { totalCodewords: 100, ec: { L: 20, M: 18, Q: 26, H: 16 }, dataBits: 80 * 8 },
  { totalCodewords: 134, ec: { L: 26, M: 24, Q: 18, H: 22 }, dataBits: 108 * 8 },
  { totalCodewords: 172, ec: { L: 18, M: 16, Q: 24, H: 28 }, dataBits: 136 * 8 },
  { totalCodewords: 196, ec: { L: 20, M: 18, Q: 18, H: 26 }, dataBits: 156 * 8 },
  { totalCodewords: 242, ec: { L: 24, M: 22, Q: 22, H: 26 }, dataBits: 194 * 8 },
  { totalCodewords: 292, ec: { L: 30, M: 22, Q: 20, H: 24 }, dataBits: 232 * 8 },
  { totalCodewords: 346, ec: { L: 18, M: 26, Q: 24, H: 28 }, dataBits: 272 * 8 },
];

const EC_BITS: Record<EcLevel, string> = { L: "01", M: "00", Q: "11", H: "10" };

// ── Bit buffer helpers ──────────────────────────────────────────────────────

class BitBuf {
  bits: number[] = [];
  pushBits(value: number, count: number): void {
    for (let i = count - 1; i >= 0; i -= 1) this.bits.push((value >> i) & 1);
  }
  pushByte(b: number): void {
    this.pushBits(b, 8);
  }
}

// ── Matrix construction ─────────────────────────────────────────────────────

const PENALTY_N1 = 3;
const PENALTY_N2 = 3;
const PENALTY_N3 = 40;
const PENALTY_N4 = 10;

function emptyMatrix(size: number): (number | null)[][] {
  return Array.from({ length: size }, () => new Array<number | null>(size).fill(null));
}

function placeFinder(m: (number | null)[][], r: number, c: number): void {
  for (let dr = -1; dr <= 7; dr += 1) {
    for (let dc = -1; dc <= 7; dc += 1) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= m.length || cc >= m.length) continue;
      const onEdge =
        (dr === 0 || dr === 6) && dc >= 0 && dc <= 6;
      const onSide =
        (dc === 0 || dc === 6) && dr >= 0 && dr <= 6;
      const center = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      const isBorder = dr === -1 || dr === 7 || dc === -1 || dc === 7;
      m[rr][cc] = isBorder ? 0 : onEdge || onSide || center ? 1 : 0;
    }
  }
}

function reserveFormat(m: (number | null)[][]): void {
  const size = m.length;
  for (let i = 0; i < 8; i += 1) {
    // Top-left → row 8
    if (m[8][i] === null) m[8][i] = 0;
    // Top-left → col 8 (skip 6)
    if (m[i][8] === null) m[i][8] = 0;
  }
  // Top-right + bottom-left timing-adjacent
  for (let i = size - 8; i < size; i += 1) {
    if (m[8][i] === null) m[8][i] = 0;
    if (m[i][8] === null) m[i][8] = 0;
  }
  // Dark module
  m[size - 8][8] = 1;
}

function placeAlign(m: (number | null)[][], r: number, c: number): void {
  for (let dr = -2; dr <= 2; dr += 1) {
    for (let dc = -2; dc <= 2; dc += 1) {
      const rr = r + dr;
      const cc = c + dc;
      const isBorder = Math.abs(dr) === 2 || Math.abs(dc) === 2;
      const isCenter = dr === 0 && dc === 0;
      m[rr][cc] = isBorder ? 1 : isCenter ? 1 : 0;
    }
  }
}

const ALIGN_POS: number[][] = [
  [],
  [],
  [6, 18],
  [6, 22],
  [6, 26],
  [6, 30],
  [6, 34],
  [6, 22, 38],
  [6, 24, 42],
  [6, 26, 46],
  [6, 28, 50],
];

function placeTiming(m: (number | null)[][]): void {
  const size = m.length;
  for (let i = 8; i < size - 8; i += 1) {
    if (m[6][i] === null) m[6][i] = i % 2 === 0 ? 1 : 0;
    if (m[i][6] === null) m[i][6] = i % 2 === 0 ? 1 : 0;
  }
}

function placeData(m: (number | null)[][], bits: number[]): void {
  const size = m.length;
  let bitIdx = 0;
  let upward = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1; // skip timing column
    for (let i = 0; i < size; i += 1) {
      const row = upward ? size - 1 - i : i;
      for (let c = 0; c < 2; c += 1) {
        const cc = col - c;
        if (m[row][cc] === null) {
          m[row][cc] = bitIdx < bits.length ? bits[bitIdx] : 0;
          bitIdx += 1;
        }
      }
    }
    upward = !upward;
  }
}

function maskFn(id: number, r: number, c: number): boolean {
  switch (id) {
    case 0: return (r + c) % 2 === 0;
    case 1: return r % 2 === 0;
    case 2: return c % 3 === 0;
    case 3: return (r + c) % 3 === 0;
    case 4: return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5: return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6: return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7: return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default: return false;
  }
}

function applyMask(m: (number | null)[][], reserved: boolean[][], id: number): (number | null)[][] {
  const size = m.length;
  const out = m.map((row) => [...row]);
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (!reserved[r][c] && maskFn(id, r, c)) {
        out[r][c] = (out[r][c] ?? 0) ^ 1;
      }
    }
  }
  return out;
}

function penalty(m: (number | null)[][]): number {
  const size = m.length;
  let p = 0;
  // N1: runs of 5+ same color
  for (let r = 0; r < size; r += 1) {
    let run = 1;
    for (let c = 1; c < size; c += 1) {
      if (m[r][c] === m[r][c - 1]) { run += 1; } else { if (run >= 5) p += PENALTY_N1 + (run - 5); run = 1; }
    }
    if (run >= 5) p += PENALTY_N1 + (run - 5);
  }
  for (let c = 0; c < size; c += 1) {
    let run = 1;
    for (let r = 1; r < size; r += 1) {
      if (m[r][c] === m[r - 1][c]) { run += 1; } else { if (run >= 5) p += PENALTY_N1 + (run - 5); run = 1; }
    }
    if (run >= 5) p += PENALTY_N1 + (run - 5);
  }
  // N2: 2x2 blocks
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = m[r][c];
      if (v === m[r][c + 1] && v === m[r + 1][c] && v === m[r + 1][c + 1]) p += PENALTY_N2;
    }
  }
  // N3: 1011101 pattern
  const pat = [1, 0, 1, 1, 1, 0, 1];
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c <= size - 7; c += 1) {
      let match = true;
      for (let i = 0; i < 7; i += 1) if (m[r][c + i] !== pat[i]) { match = false; break; }
      if (match) p += PENALTY_N3;
    }
  }
  for (let c = 0; c < size; c += 1) {
    for (let r = 0; r <= size - 7; r += 1) {
      let match = true;
      for (let i = 0; i < 7; i += 1) if (m[r + i][c] !== pat[i]) { match = false; break; }
      if (match) p += PENALTY_N3;
    }
  }
  // N4: dark module proportion
  let dark = 0;
  for (let r = 0; r < size; r += 1) for (let c = 0; c < size; c += 1) if (m[r][c] === 1) dark += 1;
  const ratio = dark / (size * size);
  p += Math.floor(Math.abs(ratio * 100 - 50) / 5) * PENALTY_N4;
  return p;
}

function bchFormat(ec: EcLevel, mask: number): number {
  const ecBits = ec === "L" ? 0b01 : ec === "M" ? 0b00 : ec === "Q" ? 0b11 : 0b10;
  let data = (ecBits << 3) | mask;
  let b = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((b >> i) & 1) b ^= 0b10100110111 << (i - 10);
  }
  return ((data << 10) | b) ^ 0b101010000010010;
}

function placeFormat(m: (number | null)[][], ec: EcLevel, mask: number): void {
  const f = bchFormat(ec, mask);
  const size = m.length;
  for (let i = 0; i < 15; i += 1) {
    const bit = (f >> i) & 1;
    // top-left
    if (i < 6) m[8][i] = bit;
    else if (i === 6) m[8][7] = bit;
    else if (i === 7) m[8][8] = bit;
    else if (i === 8) m[7][8] = bit;
    else m[14 - i][8] = bit;
    // top-right + bottom-left
    if (i < 8) m[8][size - 1 - i] = bit;
    else m[size - 15 + i][8] = bit;
  }
  m[size - 8][8] = 1; // dark module
}

function placeVersion(m: (number | null)[][], version: number): void {
  if (version < 7) return;
  const size = m.length;
  let b = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((b >> i) & 1) b ^= 0b1111100100101 << (i - 12);
  }
  const v = (version << 12) | (b & 0xfff);
  for (let i = 0; i < 18; i += 1) {
    const bit = (v >> i) & 1;
    const r = Math.floor(i / 3);
    const c = (i % 3);
    m[size - 11 + c][6 - r] = bit;
    m[6 - r][size - 11 + c] = bit;
  }
}

/**
 * Encode `text` into a QR matrix. Throws if the text is too long for v1–10.
 */
export function encodeQrMatrix(text: string, ecLevel: EcLevel = "M"): boolean[][] {
  const bytes = Array.from(new TextEncoder().encode(text));
  // pick smallest version that fits
  let version = -1;
  for (let v = 0; v < VERSIONS.length; v += 1) {
    // 4 mode bits + 8 char-count bits + data*8  (byte mode, v1–10 uses 8-bit count)
    const needed = 4 + 8 + bytes.length * 8;
    if (needed <= VERSIONS[v].dataBits) { version = v; break; }
  }
  if (version < 0) throw new Error("QR: text too long for v1–10 capacity");

  const spec = VERSIONS[version];
  const ecCount = spec.ec[ecLevel];
  const dataCodewords = Math.floor(spec.dataBits / 8);

  // Build bit stream
  const buf = new BitBuf();
  buf.pushBits(0b0100, 4); // byte mode
  buf.pushBits(bytes.length, 8); // char count (v1–10)
  for (const b of bytes) buf.pushByte(b);
  // terminator + pad
  const totalDataBits = dataCodewords * 8;
  while (buf.bits.length < totalDataBits) buf.bits.push(0);
  // pad bytes 0xEC / 0x11
  let padIdx = 0;
  const PAD = [0xec, 0x11];
  while (buf.bits.length % 8 !== 0) buf.bits.push(0);
  while (buf.bits.length < totalDataBits) {
    buf.pushByte(PAD[padIdx % 2]);
    padIdx += 1;
  }

  // Convert to codewords
  const dataCodewordArr: number[] = [];
  for (let i = 0; i < buf.bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | buf.bits[i + j];
    dataCodewordArr.push(b);
  }

  const ecc = rsEncode(dataCodewordArr, ecCount);
  const finalCodewords = [...dataCodewordArr, ...ecc];

  // Convert codewords → bit array
  const allBits: number[] = [];
  for (const cw of finalCodewords) {
    for (let i = 7; i >= 0; i -= 1) allBits.push((cw >> i) & 1);
  }

  const size = 17 + 4 * (version + 1);
  const m = emptyMatrix(size);

  // Finder patterns
  placeFinder(m, 0, 0);
  placeFinder(m, 0, size - 7);
  placeFinder(m, size - 7, 0);

  // Alignment patterns
  const aligns = ALIGN_POS[version + 1];
  for (const r of aligns) {
    for (const c of aligns) {
      // skip positions that overlap finder
      if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) continue;
      placeAlign(m, r, c);
    }
  }

  placeTiming(m);
  reserveFormat(m);
  placeVersion(m, version + 1);

  // Reserve version info area (mark as reserved so masking skips)
  const reserved: boolean[][] = Array.from({ length: size }, () => new Array(size).fill(false));
  // Mark finders + separators + format + timing + alignment + version as reserved
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (m[r][c] !== null) reserved[r][c] = true;
    }
  }
  // Version info areas (v7+) — reserve 3x6 blocks
  if (version + 1 >= 7) {
    for (let i = 0; i < 6; i += 1) {
      for (let j = 0; j < 3; j += 1) {
        reserved[size - 11 + j][i] = true;
        reserved[i][size - 11 + j] = true;
      }
    }
  }

  placeData(m, allBits);

  // Try all 8 masks, pick lowest penalty
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestMatrix = m;
  for (let mk = 0; mk < 8; mk += 1) {
    const masked = applyMask(m, reserved, mk);
    const withFmt = masked.map((row) => [...row]);
    placeFormat(withFmt, ecLevel, mk);
    if (version + 1 >= 7) placeVersion(withFmt, version + 1);
    const p = penalty(withFmt);
    if (p < bestPenalty) { bestPenalty = p; bestMask = mk; bestMatrix = withFmt; }
  }

  const finalM = applyMask(m, reserved, bestMask);
  placeFormat(finalM, ecLevel, bestMask);
  if (version + 1 >= 7) placeVersion(finalM, version + 1);

  return finalM.map((row) => row.map((v) => v === 1));
}
