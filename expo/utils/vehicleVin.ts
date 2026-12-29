/** VIN checks shared with the Shipper checksum algorithm. */
const VALUES: Record<string, number> = {
  A:1,B:2,C:3,D:4,E:5,F:6,G:7,H:8,J:1,K:2,L:3,M:4,N:5,P:7,R:9,
  S:2,T:3,U:4,V:5,W:6,X:7,Y:8,Z:9,
};
const WEIGHTS = [8,7,6,5,4,3,2,10,0,9,8,7,6,5,4,3,2];
export function validVin(value: unknown): value is string {
  if (typeof value !== 'string' || !/^[A-HJ-NPR-Z0-9]{17}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 17; i++) sum += (/[0-9]/.test(value[i]) ? Number(value[i]) : VALUES[value[i]]) * WEIGHTS[i];
  const remainder = sum % 11;
  return value[8] === (remainder === 10 ? 'X' : String(remainder));
}
export type ManifestVehicle = { vin: string; year?: number | string; make?: string; model?: string };
const record = (v: unknown): Record<string, unknown> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
export function manifestVehicles(shipment: unknown): ManifestVehicle[] {
  const data = record(shipment);
  const detail = Array.isArray(data.vehiclesDetail) ? data.vehiclesDetail : [];
  const vins = Array.isArray(data.vehicleVins) ? data.vehicleVins : [];
  const source = detail.length ? detail : vins.length ? vins :
    Array.isArray(data.vehicles) && data.vehicles.length ? data.vehicles :
    data.vehicle ? [data.vehicle] : typeof data.vin === 'string' ? [data.vin] : [];
  return source.map((entry: unknown) => {
    const obj = record(entry);
    const vin = typeof entry === 'string' ? entry : typeof obj.vin === 'string' ? obj.vin : '';
    return { vin: vin.trim().toUpperCase(), year: typeof obj.year === 'number' || typeof obj.year === 'string' ? obj.year : undefined,
      make: typeof obj.make === 'string' ? obj.make : undefined, model: typeof obj.model === 'string' ? obj.model : undefined };
  });
}
export type ScanRecord = { expectedVin: string; scannedVin: string; status: string; scanMethod?: string; photos?: unknown[] };
export function isCameraVerified(vin: string, records: ScanRecord[]): boolean {
  return validVin(vin) && records.some(r => r.expectedVin === vin && r.scannedVin === vin &&
    r.status === 'verified' && (r.scanMethod === 'camera-barcode' || r.scanMethod === 'camera-ocr') && Array.isArray(r.photos) &&
    r.photos.some(p => typeof record(p).storagePath === 'string' && !!record(p).storagePath));
}

/** Find checksum-valid VINs in OCR text without guessing ambiguous characters. */
export function vinCandidatesFromOcr(lines: string[]): string[] {
  const candidates = new Set<string>();
  const readings = [...lines, lines.join(' ')];
  for (const line of readings) {
    const compact = line.toUpperCase().replace(/[^A-Z0-9]/g, '');
    for (let i = 0; i <= compact.length - 17; i++) {
      const candidate = compact.slice(i, i + 17);
      if (validVin(candidate)) candidates.add(candidate);
    }
  }
  return [...candidates];
}
export function allVehiclesVerified(vehicles: ManifestVehicle[], records: ScanRecord[]): boolean {
  return vehicles.length > 0 && new Set(vehicles.map(v => v.vin)).size === vehicles.length &&
    vehicles.every(v => isCameraVerified(v.vin, records));
}


/** Accept common barcode framing without guessing or changing VIN characters. */
export function vinFromBarcode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  let value = raw.trim().toUpperCase().replace(/^VIN\s*[:=]\s*/, '');
  if (value.startsWith('*') && value.endsWith('*')) value = value.slice(1, -1);
  value = value.replace(/\s/g, '');
  return validVin(value) ? value : null;
}

/** Center guide crop in captured-image pixels. Full-image OCR is the fallback. */
export function windshieldCrop(width: number, height: number) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 2 || height < 2) return null;
  const originX = Math.floor(width * 0.07);
  const originY = Math.floor(height * 0.35);
  return { originX, originY, width: Math.max(1, Math.floor(width * 0.86)), height: Math.max(1, Math.floor(height * 0.30)) };
}
