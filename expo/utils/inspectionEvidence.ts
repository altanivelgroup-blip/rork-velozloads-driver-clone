export type InspectionPhase = 'pickup' | 'delivery';
export const ADDITIONAL_PHOTO_SLOT = 'additional-photo';

/** A supplement can never satisfy a required photo slot. */
export function assertInspectionTarget(data: Record<string, unknown> | undefined, phase: InspectionPhase,
  vehicleVin: string | null, manifestVins: string[], uid: string) {
  if (!data || data.driverId !== uid) throw new Error('This inspection is not assigned to your account.');
  if (isInspectionClosed(data, phase))
    throw new Error('This inspection is already complete. Contact dispatch to add evidence.');
  const mode = ['transportMode', 'transportType', 'cargoType'].map(k => String(data[k] ?? '').trim().toLowerCase())
    .find(k => ['auto', 'freight', 'equipment'].includes(k));
  if (mode === 'freight') {
    if (vehicleVin !== null) throw new Error('Freight evidence is shipment-level.');
    return;
  }
  const vins = manifestVins.filter(v => /^[A-HJ-NPR-Z0-9]{17}$/.test(v));
  if (mode === 'equipment' && vins.length === 0 && vehicleVin === null) return;
  if (!vehicleVin || !vins.includes(vehicleVin)) throw new Error('Select a vehicle VIN from this shipment.');
}
export type DamageShot = { id: string; phase: string; vehicleVin?: string | null; damageGroupId?: string };
export function groupDamage<T extends DamageShot>(records: T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const record of records) {
    // Scope even malformed legacy grouping IDs to the same phase and vehicle.
    const key = JSON.stringify([record.phase, record.vehicleVin ?? null, record.damageGroupId ?? record.id]);
    const group = groups.get(key) ?? [];
    group.push(record);
    groups.set(key, group);
  }
  return Array.from(groups.values()).map(group => {
    const root = group.find(r => r.id === r.damageGroupId);
    return root ? [root, ...group.filter(r => r.id !== root.id)] : group;
  });
}

/** A bad draft photo may be removed only by its current assigned owner, before submission. */
export function isInspectionClosed(shipment: Record<string, unknown>, phase: InspectionPhase): boolean {
  const status = String(shipment.status ?? '').trim().toLowerCase().replace(/[ -]+/g, '_');
  return shipment[phase === 'pickup' ? 'pickupEvidenceComplete' : 'deliveryEvidenceComplete'] === true ||
    shipment.deliveryEvidenceComplete === true ||
    ['delivered', 'completed', 'cancelled', 'canceled', 'archived'].includes(status) ||
    (phase === 'pickup' && shipment.pickupEvidenceComplete !== false && ['picked_up', 'in_transit'].includes(status));
}
export function assertDiscardTarget(shipment: Record<string, unknown> | undefined,
  record: Record<string, unknown> | undefined, uid: string, phase: InspectionPhase) {
  if (!shipment || shipment.driverId !== uid || !record || record.driverId !== uid)
    throw new Error('This photo is not assigned to your account.');
  if (record.phase !== phase) throw new Error('This photo belongs to another inspection.');
  if (isInspectionClosed(shipment, phase))
    throw new Error('This inspection is already complete. Photos cannot be removed.');
}
export function removePhotoIndex(index: unknown, phase: InspectionPhase, paths: string[]): unknown[] {
  if (!Array.isArray(index)) return [];
  return index.filter(entry => {
    if (!entry || typeof entry !== 'object') return true;
    const item = entry as Record<string, unknown>;
    return !(item.type === 'photo' && item.phase === phase &&
      typeof item.storagePath === 'string' && paths.includes(item.storagePath));
  });
}
export function sameDamageGroup(anchor: Record<string, unknown> | undefined, anchorId: string,
  groupId: string, phase: InspectionPhase, vin: string | null, uid: string,
  category: string, severity: string) {
  return !!anchor && (anchor.damageGroupId ?? anchorId) === groupId &&
    anchor.phase === phase && (anchor.vehicleVin ?? null) === vin &&
    anchor.driverId === uid && anchor.category === category && anchor.severity === severity;
}
