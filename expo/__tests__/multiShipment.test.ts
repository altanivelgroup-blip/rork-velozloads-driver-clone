import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  SHIPPER_DRIVER_DOCUMENT_ACCESS,
  applyStatusUpdate,
  buildLocationWrites,
  locationVisibleToShipper,
  openAssignments,
  restoreBoard,
  retainAssignedShipments,
  selectAssignment,
  sosShipmentScope,
  switchSelection,
  vehicleCountOf,
  vehicleDeliveryScope,
  type AssignmentRow,
} from '@/services/assignmentBoard';
import { planShipmentConversation } from '@/utils/shipmentConversation';
import type { Shipment } from '@/providers/ecosystem';

/**
 * Isolated multi-shipment contract. Mock records only.
 * No Firestore, no network, no production writes.
 */

const DRIVER = 'driverMockUid0000000001';
const SHIPPER_A = 'shipperAlphaUid00000001';
const SHIPPER_B = 'shipperBravoUid00000002';
const SHIPPER_C = 'shipperCharlieUid000003';

type MockShipment = AssignmentRow & {
  cargoType: 'auto';
  vehicles?: string;
  vehiclesDetail?: { vin: string }[];
  createdBy: string;
  updatedAt?: number;
  origin?: { city: string; state: string };
  destination?: { city: string; state: string };
};

function source(relativePath: string): string {
  return readFileSync(fileURLToPath(new URL(relativePath, import.meta.url).href), 'utf8');
}

function load(id: string, status: string, createdBy: string, extra: Partial<MockShipment> = {}): MockShipment {
  return {
    id,
    loadNumber: id,
    driverId: DRIVER,
    status,
    cargoType: 'auto',
    updatedAt: id.charCodeAt(id.length - 1),
    createdBy,
    origin: { city: 'Dallas', state: 'TX' },
    destination: { city: 'Atlanta', state: 'GA' },
    ...extra,
  };
}

const shipmentA = load('VL-MOCK-A', 'In Transit', SHIPPER_A, {
  vehicles: '2022 Honda Civic',
  vehiclesDetail: [{ vin: '1HGCM82633A004352' }],
  updatedAt: 100,
});
const shipmentB = load('VL-MOCK-B', 'Load Accepted', SHIPPER_B, {
  vehicles: '2024 Toyota Camry, 2023 Ford F-150',
  vehiclesDetail: [{ vin: '4T1C11AK5RU000001' }, { vin: '1FTFW1E50PFA00002' }],
  updatedAt: 200,
});
const shipmentC = load('VL-MOCK-C', 'Pickup', SHIPPER_C, {
  vehicles: '2021 Jeep Wrangler',
  vehiclesDetail: [{ vin: '1C4HJXDG2MW000003' }],
  updatedAt: 300,
});

describe('three assigned auto shipments', () => {
  const assigned = [shipmentA, shipmentB, shipmentC];

  test('accepting three loads leaves all three visible, independent of the legacy pointer', () => {
    const pointer = { currentShipmentId: shipmentA.id };
    const visible = openAssignments(assigned, DRIVER);
    expect(visible.map((row) => row.id)).toEqual(['VL-MOCK-A', 'VL-MOCK-B', 'VL-MOCK-C']);
    expect(pointer.currentShipmentId).toBe(shipmentA.id);
    expect(visible.length).toBe(3);
  });

  test('all three remain visible after a restart, and the stored selection is restored', () => {
    const restored = restoreBoard(shipmentB.id, assigned, DRIVER);
    expect(restored.visible.map((row) => row.id)).toEqual(['VL-MOCK-A', 'VL-MOCK-B', 'VL-MOCK-C']);
    expect(restored.selectedId).toBe(shipmentB.id);
  });

  test('a missing stored selection does not drop any assignment', () => {
    const restored = restoreBoard(null, assigned, DRIVER);
    expect(restored.visible.length).toBe(3);
    expect(restored.selectedId).toBe(shipmentA.id);
  });

  test('updating shipment B does not change A or C', () => {
    const next = applyStatusUpdate(assigned, shipmentB.id, 'Pickup');
    expect(next.find((row) => row.id === shipmentA.id)).toEqual(shipmentA);
    expect(next.find((row) => row.id === shipmentC.id)).toEqual(shipmentC);
    expect(next.find((row) => row.id === shipmentB.id)?.status).toBe('Pickup');
  });

  test('completing B leaves A and C active', () => {
    const completed = applyStatusUpdate(assigned, shipmentB.id, 'Completed');
    const open = openAssignments(completed, DRIVER);
    expect(open.map((row) => row.id)).toEqual(['VL-MOCK-A', 'VL-MOCK-C']);
    expect(completed.find((row) => row.id === shipmentB.id)?.status).toBe('Completed');
  });

  test('switching selection does not rewrite the other assignments', () => {
    const switched = switchSelection(assigned, shipmentC.id);
    expect(switched.assignments).toEqual(assigned);
    expect(switched.selectedId).toBe(shipmentC.id);
    expect(switched.legacy.currentShipmentId).toBe(shipmentC.id);
    expect(switched.legacy).not.toHaveProperty('driverId');
    expect(assigned.map((row) => row.status)).toEqual(['In Transit', 'Load Accepted', 'Pickup']);
  });

  test('open assignments survive a history window full of completed loads', () => {
    const completed = Array.from({ length: 20 }, (_, index) => load(`VL-DONE-${index}`, 'Completed', SHIPPER_A, { updatedAt: 1000 + index }));
    const retained = retainAssignedShipments([...completed, ...assigned], 20);
    expect(openAssignments(retained, DRIVER).map((row) => row.id)).toEqual(['VL-MOCK-A', 'VL-MOCK-B', 'VL-MOCK-C']);
  });
});

describe('messaging, GPS, and SOS stay shipment-scoped', () => {
  const assigned = [shipmentA, shipmentB, shipmentC];

  test('each shipment keeps its own shipper thread', () => {
    const plans = assigned.map((row) => planShipmentConversation(row as Shipment & Record<string, unknown>, DRIVER));
    expect(new Set(plans.map((plan) => plan.conversationId)).size).toBe(3);
    expect(plans.map((plan) => plan.peerId)).toEqual([SHIPPER_A, SHIPPER_B, SHIPPER_C]);
    expect(plans[0].shipmentId).toBe(shipmentA.id);
  });

  test('driver GPS is separate from the selected screen and does not publish other shipment ids on the driver snapshot', () => {
    const plan = buildLocationWrites({
      driverId: DRIVER,
      lat: 32.7,
      lng: -96.8,
      speedMps: 10,
      speedMph: 22,
      heading: 90,
      accuracy: 5,
      altitude: 120,
      timestamp: 1,
      selectedShipmentId: shipmentB.id,
      activeShipmentIds: assigned.map((row) => row.id),
      routePhase: 'in-transit',
    });
    expect(plan.driver.gps).toEqual({ lat: 32.7, lng: -96.8 });
    expect(plan.driver.gps_shipmentId).toBe(shipmentB.id);
    expect(plan.driver).not.toHaveProperty('gps_activeShipmentIds');
    expect(plan.history.activeShipmentIds).toEqual(['VL-MOCK-A', 'VL-MOCK-B', 'VL-MOCK-C']);
    expect(plan.shipperProjections.length).toBe(3);
    for (const projection of plan.shipperProjections) {
      expect(Object.keys(projection).sort()).toEqual(['driverId', 'lat', 'lng', 'shipmentId']);
      expect(locationVisibleToShipper(projection, projection.shipmentId)?.shipmentId).toBe(projection.shipmentId);
      expect(locationVisibleToShipper(projection, 'someone-elses-load')).toBeNull();
    }
    expect(SHIPPER_DRIVER_DOCUMENT_ACCESS).toBe('denied');
  });

  test('SOS keeps driver location and names every affected shipment without dropping the selected id', () => {
    const scope = sosShipmentScope(assigned, shipmentB.id);
    expect(scope.shipmentId).toBe(shipmentB.id);
    expect(scope.affectedShipmentIds).toEqual(['VL-MOCK-A', 'VL-MOCK-B', 'VL-MOCK-C']);
    expect(scope.loaded).toBe(true);
  });
});

describe('several VINs on one shipment', () => {
  test('two VINs stay one shipment and are not marked delivered individually', () => {
    expect(vehicleCountOf(shipmentB)).toBe(2);
    const scope = vehicleDeliveryScope(vehicleCountOf(shipmentB));
    expect(scope.model).toBe('shipment');
    expect(scope.perVehicleStatusSupported).toBe(false);
    expect(scope.marksIndividualVehiclesDelivered).toBe(false);
    expect(scope.requiresSeparateModel).toBe(true);
    expect(selectAssignment([shipmentB], shipmentB.id)?.id).toBe(shipmentB.id);
  });

  test('a single-vehicle shipment does not require a per-VIN model', () => {
    expect(vehicleDeliveryScope(vehicleCountOf(shipmentA)).requiresSeparateModel).toBe(false);
  });
});

describe('single-shipment workflows still resolve', () => {
  test('one open assignment remains the working shipment', () => {
    const only = [shipmentA];
    expect(openAssignments(only, DRIVER).length).toBe(1);
    expect(selectAssignment(only, null)?.id).toBe(shipmentA.id);
    const updated = applyStatusUpdate(only, shipmentA.id, 'Pickup');
    expect(updated[0].status).toBe('Pickup');
    expect(openAssignments(updated, DRIVER).length).toBe(1);
  });

  test('a driver cannot see another driver assignment', () => {
    expect(openAssignments([{ ...shipmentA, driverId: 'other-driver' }], DRIVER).length).toBe(0);
  });
});

describe('source contract', () => {
  const ecosystem = source('../providers/ecosystem.tsx');
  const loads = source('../providers/driverLoads.tsx');
  const trips = source('../app/(tabs)/trips.tsx');
  const tracking = source('../services/locationTracking.ts');
  const navigation = source('../providers/driverNavigation.tsx');
  const emergency = source('../providers/emergencyCommand.tsx');

  test('acceptance still does not write currentShipmentId', () => {
    const acceptStart = loads.indexOf('const acceptLoad = useCallback');
    const acceptBody = loads.slice(acceptStart, loads.indexOf('return useMemo', acceptStart));
    expect(acceptBody).toContain('acceptSecureMarketplaceShipment');
    expect(acceptBody).not.toContain('currentShipmentId');
  });

  test('status updates are gated to the working shipment before touching the legacy pointer', () => {
    expect(ecosystem).toContain('workingId === shipmentId');
    expect(ecosystem).toContain('updateDoc(doc(db, \'shipments\', shipmentId), buildLifecyclePatch(next, user.uid))');
    const patchStart = ecosystem.indexOf('function buildLifecyclePatch');
    const patchBody = ecosystem.slice(patchStart, ecosystem.indexOf('export const [EcosystemProvider'));
    expect(patchBody).not.toContain('vehiclesDetail');
    expect(patchBody).not.toContain('deliveredVins');
  });

  test('Active Trips lists every open assignment and selects without a status write', () => {
    expect(trips).toContain('openShipments.map');
    expect(trips).toContain('selectShipment(load.id)');
    const selectStart = ecosystem.indexOf('const selectShipment = useCallback');
    const selectBody = ecosystem.slice(selectStart, ecosystem.indexOf('Persist geocoded', selectStart));
    expect(selectBody).not.toContain('updateShipmentStatus');
    expect(selectBody).not.toContain('updateDoc(');
  });

  test('GPS context carries every open assignment and does not publish shipper projections', () => {
    expect(navigation).toContain('activeShipmentIds: openShipments.map');
    expect(navigation).toContain('const shouldTrack = openShipments.length > 0');
    expect(tracking).toContain('buildLocationWrites');
    expect(tracking).not.toContain('driverLocation');
  });

  test('SOS writes the affected shipment list', () => {
    expect(emergency).toContain('affectedShipmentIds: context.affectedShipmentIds');
    expect(ecosystem).toContain('affectedShipmentIds:');
  });
});
