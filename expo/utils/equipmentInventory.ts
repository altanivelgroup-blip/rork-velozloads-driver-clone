export const TRAILER_TYPES = [
  'Auto Open', 'Auto Enclosed', 'Open Car Hauler', 'Flatbed',
  'Flatbed with Mega Ramps', 'Gooseneck', 'Cargo Van', 'Box Truck', 'Reefer', 'Other',
] as const;
export type TrailerType = typeof TRAILER_TYPES[number];
export type EquipmentUnit = {
  id: string;
  kind: 'truck' | 'trailer';
  unitNumber: string;
  make: string;
  model: string;
  vin: string;
  plate: string;
  trailerType?: TrailerType;
  carCapacity?: number;
};
export type EquipmentInventory = { trucks: EquipmentUnit[]; trailers: EquipmentUnit[] };
export const emptyInventory = (): EquipmentInventory => ({ trucks: [], trailers: [] });
export const isAutoTrailer = (type?: string) =>
  type === 'Auto Open' || type === 'Auto Enclosed' || type === 'Open Car Hauler';
export const capacityLimit = (type?: string) => type === 'Auto Enclosed' ? 3 : 9;
export function validateUnit(unit: EquipmentUnit): string | null {
  if (!unit.unitNumber.trim()) return 'Enter a unit number or name.';
  if (unit.vin && !/^[A-HJ-NPR-Z0-9]{17}$/.test(unit.vin)) return 'VIN must contain 17 valid characters.';
  if (unit.kind === 'trailer' && !TRAILER_TYPES.includes(unit.trailerType as TrailerType)) return 'Select a trailer type.';
  if (unit.kind === 'trailer' && isAutoTrailer(unit.trailerType) &&
      (!Number.isInteger(unit.carCapacity) || unit.carCapacity! < 1 || unit.carCapacity! > capacityLimit(unit.trailerType)))
    return 'Select a valid car capacity.';
  return null;
}
export function upsertUnit(inventory: EquipmentInventory, unit: EquipmentUnit): EquipmentInventory {
  const key = unit.kind === 'truck' ? 'trucks' : 'trailers';
  const other = key === 'trucks' ? 'trailers' : 'trucks';
  return { ...inventory, [other]: inventory[other].filter(x => x.id !== unit.id),
    [key]: [...inventory[key].filter(x => x.id !== unit.id), unit] };
}
export function readInventory(value: unknown): EquipmentInventory {
  if (!value || typeof value !== 'object') return emptyInventory();
  const v = value as Partial<EquipmentInventory>;
  return { trucks: Array.isArray(v.trucks) ? v.trucks : [], trailers: Array.isArray(v.trailers) ? v.trailers : [] };
}
