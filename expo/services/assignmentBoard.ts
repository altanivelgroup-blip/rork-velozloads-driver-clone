/**
 * Multi-shipment board for the Driver app.
 *
 * Assigned shipment documents are the source of truth. `currentShipmentId`
 * is only a compatibility pointer for older HQ consumers — it must never
 * hide or rewrite the other assignments.
 *
 * Shipper location enforcement is NOT done here. `shipperLocationProjection`
 * is the shape a future rules-backed mirror would publish. The app does not
 * write that mirror until those rules are approved.
 */

export const SELECTION_STORAGE_PREFIX = 'velozloads.selectedShipment.v1.';

const CLOSED_STATUSES = new Set(['Delivered', 'Completed']);

export type AssignmentRow = {
  id: string;
  driverId?: string | null;
  status?: string | null;
  loadNumber?: string | null;
};

export type LegacyPointer = {
  currentShipmentId: string | null;
  currentLoadId: string | null;
  currentLoadStatus: string | null;
  shipmentId: string | null;
};

export type ShipperLocationProjection = {
  shipmentId: string;
  driverId: string;
  lat: number;
  lng: number;
};

export type LocationWritePlan = {
  driver: {
    gps: { lat: number; lng: number };
    gps_speedMps: number | null;
    gps_speedMph: number | null;
    gps_heading: number | null;
    gps_accuracy: number | null;
    gps_altitude: number | null;
    gps_deviceTimestamp: number;
    gps_shipmentId: string | null;
    gps_routePhase: string | null;
  };
  history: {
    driverId: string;
    shipmentId: string | null;
    activeShipmentIds: string[];
    routePhase: string | null;
    lat: number;
    lng: number;
    speedMps: number | null;
    speedMph: number | null;
    heading: number | null;
    accuracy: number | null;
    altitude: number | null;
    deviceTimestamp: number;
  };
  /** Computed only. Not written until Firestore rules can hide foreign shipment ids. */
  shipperProjections: ShipperLocationProjection[];
};

export function isOpenAssignment(status: string | null | undefined): boolean {
  return !status || !CLOSED_STATUSES.has(status);
}

export function openAssignments<T extends AssignmentRow>(rows: T[], driverId: string): T[] {
  return rows.filter((row) => row.driverId === driverId && isOpenAssignment(row.status));
}

/** Keep every open assignment inside the listener cap so completed history cannot push them out. */
export function retainAssignedShipments<T extends AssignmentRow>(rows: T[], cap = 20): T[] {
  const open = rows.filter((row) => isOpenAssignment(row.status));
  const closed = rows.filter((row) => !isOpenAssignment(row.status));
  const keptOpen = open.slice(0, cap);
  return [...keptOpen, ...closed.slice(0, Math.max(0, cap - keptOpen.length))];
}

export function selectAssignment<T extends AssignmentRow>(rows: T[], selectedId: string | null | undefined): T | null {
  if (rows.length === 0) return null;
  if (selectedId) {
    const chosen = rows.find((row) => row.id === selectedId);
    if (chosen) return chosen;
  }
  return rows[0];
}

/** Status changes touch one shipment. Other rows are returned unchanged. */
export function applyStatusUpdate<T extends AssignmentRow>(rows: T[], shipmentId: string, next: string): T[] {
  return rows.map((row) => (row.id === shipmentId ? { ...row, status: next } : row));
}

export function switchSelection<T extends AssignmentRow>(rows: T[], shipmentId: string): {
  assignments: T[];
  selectedId: string | null;
  legacy: LegacyPointer;
} {
  const selected = rows.find((row) => row.id === shipmentId) ?? null;
  return {
    assignments: rows,
    selectedId: selected?.id ?? null,
    legacy: legacyPointer(selected?.id ?? null, selected?.status ?? null),
  };
}

export function legacyPointer(shipmentId: string | null, status: string | null): LegacyPointer {
  return {
    currentShipmentId: shipmentId,
    currentLoadId: shipmentId,
    currentLoadStatus: status,
    shipmentId,
  };
}

export function restoreBoard<T extends AssignmentRow>(storedSelection: string | null, rows: T[], driverId: string): {
  visible: T[];
  selectedId: string | null;
} {
  const visible = openAssignments(rows, driverId);
  return {
    visible,
    selectedId: selectAssignment(visible, storedSelection)?.id ?? null,
  };
}

export function sosShipmentScope(rows: AssignmentRow[], selectedId: string | null): {
  shipmentId: string | null;
  affectedShipmentIds: string[];
  loaded: boolean;
} {
  const selected = selectedId && rows.some((row) => row.id === selectedId) ? selectedId : rows[0]?.id ?? null;
  return {
    shipmentId: selected,
    affectedShipmentIds: rows.map((row) => row.id),
    loaded: rows.some((row) => !!row.status && row.status !== 'Load Accepted'),
  };
}

export function vehicleDeliveryScope(vehicleCount: number): {
  model: 'shipment';
  perVehicleStatusSupported: false;
  marksIndividualVehiclesDelivered: false;
  requiresSeparateModel: boolean;
} {
  return {
    model: 'shipment',
    perVehicleStatusSupported: false,
    marksIndividualVehiclesDelivered: false,
    requiresSeparateModel: vehicleCount > 1,
  };
}

export function vehicleCountOf(shipment: { vehicles?: string | null; vehiclesDetail?: unknown }): number {
  if (Array.isArray(shipment.vehiclesDetail) && shipment.vehiclesDetail.length > 0) return shipment.vehiclesDetail.length;
  if (typeof shipment.vehicles === 'string' && shipment.vehicles.includes(',')) {
    return shipment.vehicles.split(',').map((part) => part.trim()).filter(Boolean).length;
  }
  return shipment.vehicles?.trim() ? 1 : 0;
}

function uniqueIds(ids: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

export function buildLocationWrites(input: {
  driverId: string;
  lat: number;
  lng: number;
  speedMps: number | null;
  speedMph: number | null;
  heading: number | null;
  accuracy: number | null;
  altitude: number | null;
  timestamp: number;
  selectedShipmentId: string | null;
  activeShipmentIds: string[];
  routePhase: string | null;
}): LocationWritePlan {
  const activeShipmentIds = uniqueIds(input.activeShipmentIds);
  const driver = {
    gps: { lat: input.lat, lng: input.lng },
    gps_speedMps: input.speedMps,
    gps_speedMph: input.speedMph,
    gps_heading: input.heading,
    gps_accuracy: input.accuracy,
    gps_altitude: input.altitude,
    gps_deviceTimestamp: input.timestamp,
    gps_shipmentId: input.selectedShipmentId,
    gps_routePhase: input.routePhase,
  };
  return {
    driver,
    history: {
      driverId: input.driverId,
      shipmentId: input.selectedShipmentId,
      activeShipmentIds,
      routePhase: input.routePhase,
      lat: input.lat,
      lng: input.lng,
      speedMps: input.speedMps,
      speedMph: input.speedMph,
      heading: input.heading,
      accuracy: input.accuracy,
      altitude: input.altitude,
      deviceTimestamp: input.timestamp,
    },
    shipperProjections: activeShipmentIds.map((shipmentId) => ({
      shipmentId,
      driverId: input.driverId,
      lat: input.lat,
      lng: input.lng,
    })),
  };
}

/** A shipper may see only the projection for their own shipment, never another load's id. */
export function locationVisibleToShipper(
  projection: ShipperLocationProjection,
  shipperShipmentId: string,
): ShipperLocationProjection | null {
  if (projection.shipmentId !== shipperShipmentId) return null;
  return {
    shipmentId: projection.shipmentId,
    driverId: projection.driverId,
    lat: projection.lat,
    lng: projection.lng,
  };
}

/** Shippers must not read the driver document. Rules have to enforce this; the client cannot. */
export const SHIPPER_DRIVER_DOCUMENT_ACCESS = 'denied' as const;
