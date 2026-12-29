/** Normalize the private assigned shipment at the Firestore boundary. */
type Data = Record<string, unknown>;

const record = (value: unknown): Data =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Data : {};

const text = (value: unknown): string =>
  typeof value === 'string' && !/^(?:-|—|tbd|n\/?a|unknown|not provided)$/i.test(value.trim())
    ? value.trim() : '';

export function assignedStop(data: Data, kind: 'pickup' | 'delivery') {
  const legacy = kind === 'pickup' ? 'origin' : 'destination';
  const locations = [record(data[kind]), record(record(data.freight)[kind]), record(data[legacy])];
  const first = (...values: unknown[]) => values.map(text).find(Boolean) ?? '';
  const city = first(data[kind + 'City'], data[legacy + 'City'], ...locations.map(v => v.city));
  const state = first(data[kind + 'State'], data[legacy + 'State'], ...locations.map(v => v.state));
  const address = first(data[kind + 'Address'], data[kind + 'Street'], data[legacy + 'Address'],
    ...locations.flatMap(v => [v.address, v.street, v.streetAddress]));
  return { ...locations[2], ...locations[1], ...locations[0], city, state, address };
}

export function assignedLifecycle(data: Data): unknown {
  const names: Record<string, string> = {
    'load accepted': 'Load Accepted', accepted: 'Load Accepted', assigned: 'Load Accepted',
    'en route': 'En Route', pickup: 'Pickup', 'picked up': 'Pickup',
    'in transit': 'In Transit', delivered: 'Delivered', completed: 'Completed', delayed: 'Delayed',
  };
  const normalize = (v: unknown) => text(v).toLowerCase().replace(/[_-]+/g, ' ');
  const status = normalize(data.status);
  if (names[status]) return names[status];
  for (const value of [data.operationalStatus, data.freightStatus, data.currentState, data.loadState]) {
    const mapped = names[normalize(value)];
    if (mapped) return mapped;
  }
  return data.status;
}

export function normalizeAssignedShipment(data: Data, id: string): Data {
  const pickup = assignedStop(data, 'pickup');
  const delivery = assignedStop(data, 'delivery');
  return {
    ...data, id, status: assignedLifecycle(data),
    pickup, delivery,
    origin: { ...record(data.origin), city: pickup.city, state: pickup.state },
    destination: { ...record(data.destination), city: delivery.city, state: delivery.state },
  };
}
