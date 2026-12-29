import type { Shipment } from '@/providers/ecosystem';

/**
 * Resolved messaging destination for a shipment-linked conversation.
 *
 * The Driver can only communicate with a Shipper when they have the
 * Shipper's shipment (i.e. after acceptance). The scope distinguishes
 * between `shipper` (Driver↔Shipper, created on acceptance) and `dispatch`
 * (Driver↔Dispatch/HQ, the canonical fallback when no shipper owner exists).
 * Repeat calls reuse the single deterministic thread (`${scope}-${shipmentId}`)
 * so no duplicate conversations are ever produced.
 * `ownerLabel` / `title` carry the human-facing destination resolved from the
 * shipment record itself.
 */
export type ShipmentOwnerRoute = {
  scope: 'dispatch' | 'shipper';
  ownerLabel: string;
  title: string;
};

/** First non-empty trimmed string among the provided candidates. */
function firstString(...candidates: unknown[]): string | undefined {
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      const trimmed = candidate.trim();
      if (trimmed) return trimmed;
    }
  }
  return undefined;
}

/**
 * Resolve the current owner of a shipment from the existing shipment record.
 * Owner data is read defensively from whatever ownership fields the shipment
 * document already carries (owner, shipper, dispatcher, dealership, fleet
 * manager, tenant/organization). Nothing is mutated and no new schema is
 * introduced. Falls back cleanly to "Dispatch" when no owner is present.
 */
export function resolveShipmentOwner(shipment: Shipment): ShipmentOwnerRoute {
  const raw = shipment as unknown as Record<string, unknown>;

  // Check shipper-specific fields first. If a shipper owner is found,
  // the conversation scope is `shipper` — a Driver↔Shipper channel that
  // only exists because the driver has accepted this shipment.
  const shipperName = firstString(
    raw.shipperName,
    raw.shipper,
  );

  // Non-shipper owners (dealer, fleet manager, dispatcher, organization, etc.)
  // remain on the canonical `dispatch` scope — a Driver↔Dispatch/HQ channel.
  const otherOwnerName = firstString(
    raw.currentOwnerName,
    raw.currentOwner,
    raw.ownerName,
    raw.owner,
    raw.dealershipName,
    raw.dealership,
    raw.dealerName,
    raw.fleetManagerName,
    raw.fleetManager,
    raw.dispatcherName,
    raw.dispatcher,
    raw.organizationName,
    raw.orgName,
    raw.organization,
    raw.assignedDispatchOrg,
    raw.assignedOrg,
    raw.tenantName,
    raw.tenant,
    shipment.pickup?.dealer,
    shipment.companyId,
  );

  // Prefer shipper scope when a shipper owner is explicitly present —
  // this gates Driver↔Shipper messaging to only shipments the driver has
  // accepted (resolveShipmentOwner is only called with an activeShipment).
  if (shipperName) {
    const reference = shipment.loadNumber ?? shipment.id;
    const title = reference ? `${shipperName} • ${reference}` : shipperName;
    return { scope: 'shipper', ownerLabel: shipperName, title };
  }

  const ownerLabel = otherOwnerName ?? 'Dispatch';
  const reference = shipment.loadNumber ?? shipment.id;
  const title = reference ? `${ownerLabel} • ${reference}` : ownerLabel;

  return { scope: 'dispatch', ownerLabel, title };
}
