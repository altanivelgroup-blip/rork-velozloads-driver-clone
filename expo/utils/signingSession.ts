/** A shipment's listed point of contact is only a suggestion, never an authorization. */
type Row = Record<string, unknown>;
export type SigningPhase = 'pickup' | 'delivery';

const record = (value: unknown): Row =>
  value && typeof value === 'object' && !Array.isArray(value) ? value as Row : {};

function cleanContact(value: unknown): string {
  if (typeof value !== 'string') return '';
  const name = value.trim().replace(/\s+/g, ' ');
  // Do not prefill a phone number, email, placeholder or a generic department.
  // Unicode names, hyphens and apostrophes remain valid.
  if (name.length < 2 || name.length > 100 || /[0-9@/:<>]/.test(name) ||
      !/\p{L}/u.test(name) ||
      /^(?:-|—|tbd|n\/?a|unknown|not provided|none|customer|dealer|shipper|receiver|dispatch|receiving|shipping|contact|representative|pending)$/i.test(name)) return '';
  return name;
}

function namedContact(value: unknown): string {
  const r = record(value);
  return cleanContact(r.name) || cleanContact(r.fullName) || cleanContact(r.contactName) || cleanContact(value);
}

/** Only use the matching stop. Never copy the pickup name to delivery or use a company name. */
export function suggestedSigner(shipment: unknown, phase: SigningPhase): string {
  const data = record(shipment);
  const legacy = phase === 'pickup' ? 'origin' : 'destination';
  const stops = [record(data[phase]), record(record(data.freight)[phase]), record(data[legacy])];
  const values = [
    ...stops.flatMap(stop => [stop.contactName, stop.representativeName,
      phase === 'delivery' ? stop.receiverName : stop.pickupContactName]),
    data[phase + 'ContactName'], data[legacy + 'ContactName'],
    ...stops.map(stop => stop.contact),
    data[phase + 'Contact'], data[legacy + 'Contact'],
  ];
  return values.map(namedContact).find(Boolean) || '';
}

/** Keep existing name validation; confirmation is explicit even for prefilled names. */
export function confirmedSigner(value: unknown, confirmed: boolean): string | null {
  if (!confirmed || typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length >= 2 ? trimmed : null;
}

/** Reserve the existing pad's own Clear control and gap; no clipping. */
export function signaturePadHeight(availableHeight: number): number {
  if (!Number.isFinite(availableHeight)) return 0;
  const height = Math.floor(availableHeight) - 42;
  return height >= 90 ? height : 0;
}

/** Landscape has a side action rail, portrait (including split screen) a bottom row. */
export function signatureWideLayout(width: number, height: number): boolean {
  return width >= 600 && width > height;
}

/** Draft-only guards; persisted Firestore signature remains the completion gate. */
export function canSubmitSignature(input: {
  name: unknown; confirmed: boolean; paths: readonly string[]; width: number; height: number;
  active: boolean; ready: boolean; saving: boolean;
}): boolean {
  return input.ready && !input.active && !input.saving && !!confirmedSigner(input.name, input.confirmed) &&
    Number.isFinite(input.width) && input.width > 0 && Number.isFinite(input.height) && input.height > 0 &&
    input.paths.some(path => typeof path === 'string' && path.trim().length > 0);
}
