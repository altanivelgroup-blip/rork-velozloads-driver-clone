import { describe, expect, test } from 'vitest';
import { assignedLifecycle, assignedStop, normalizeAssignedShipment } from '@/services/assignedShipment';

describe('assigned shipment normalization', () => {
  test('maps the marketplace assignment status without treating ontime as a trip phase', () => {
    expect(assignedLifecycle({ status: 'ontime', operationalStatus: 'assigned', freightStatus: 'accepted' })).toBe('Load Accepted');
  });
  test('preserves explicit later lifecycle states', () => {
    expect(assignedLifecycle({ status: 'In Transit', operationalStatus: 'assigned' })).toBe('In Transit');
    expect(assignedLifecycle({ status: 'ontime', operationalStatus: 'in_transit' })).toBe('In Transit');
    expect(assignedLifecycle({ status: 'ontime', freightStatus: 'delivered' })).toBe('Delivered');
  });
  test('hydrates flat freight stops for trip navigation', () => {
    const shipment = normalizeAssignedShipment({
      status: 'ontime', operationalStatus: 'assigned',
      pickupAddress: '1111 N Lamb Blvd', pickupCity: 'Las Vegas', pickupState: 'NV',
      deliveryAddress: '875 N Lamb Blvd', deliveryCity: 'Las Vegas', deliveryState: 'NV',
    }, 'shipment-doc');
    expect(shipment.id).toBe('shipment-doc');
    expect(shipment.status).toBe('Load Accepted');
    expect(shipment.pickup).toMatchObject({ address: '1111 N Lamb Blvd', city: 'Las Vegas', state: 'NV' });
    expect(shipment.delivery).toMatchObject({ address: '875 N Lamb Blvd', city: 'Las Vegas', state: 'NV' });
    expect(shipment.destination).toMatchObject({ city: 'Las Vegas', state: 'NV' });
  });
  test('supports nested freight stops and preserves stop metadata', () => {
    expect(assignedStop({ freight: { pickup: { street: '12 Main St', city: 'Henderson', state: 'NV', instructions: 'Gate A' } } }, 'pickup'))
      .toMatchObject({ address: '12 Main St', city: 'Henderson', state: 'NV', instructions: 'Gate A' });
  });
  test('does not invent a lifecycle for unknown values', () => {
    expect(assignedLifecycle({ status: 'unrecognized' })).toBe('unrecognized');
  });
});
