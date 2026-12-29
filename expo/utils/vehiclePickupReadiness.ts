import { buildReadinessInput, computeReadiness, type Readiness } from './evidence';
import { isCameraVerified, manifestVehicles, type ScanRecord } from './vehicleVin';

export function vehiclePickupReadiness(shipment: unknown, records: ScanRecord[],
  photos: { phase: string; slot: string; vehicleVin?: string | null }[],
  signature: { paths?: string[]; signerName?: string } | undefined, odometerValue?: number | null): Readiness {
  const vehicles = manifestVehicles(shipment);
  if (!vehicles.length || new Set(vehicles.map(v => v.vin)).size !== vehicles.length) {
    return { complete: false, progress: 0, satisfied: 0, total: 1, missing: ['Valid, unique vehicle manifest'] };
  }
  let satisfied = 0, total = 0;
  const missing: string[] = [];
  vehicles.forEach((v, i) => {
    const scoped = photos.filter(p => p.vehicleVin === v.vin);
    if (isCameraVerified(v.vin, records)) scoped.push({ phase: 'pickup', slot: 'vinPlate', vehicleVin: v.vin });
    const readiness = computeReadiness('pickup', buildReadinessInput('pickup', scoped, signature, {
      odometerValue, hasVehicles: true, vinVerified: isCameraVerified(v.vin, records),
      vinBlocked: false,
    }));
    satisfied += readiness.satisfied;
    total += readiness.total;
    missing.push(...readiness.missing.map(m => 'Vehicle ' + (i + 1) + ': ' + m));
  });
  return { complete: missing.length === 0, progress: total ? satisfied / total : 0, satisfied, total, missing };
}
