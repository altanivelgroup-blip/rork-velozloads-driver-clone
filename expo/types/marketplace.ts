import type { CargoType } from '@/types/domain';

export type MarketplaceEndpoint = {
  city: string;
  state: string;
};

/** Sanitized public-to-driver listing returned by marketplaceListings. */
export type MarketplaceListing = {
  shipmentId: string;
  loadNumber?: string;
  marketplaceStatus: 'published';
  visible: true;
  isActive: true;
  archived: false;
  updatedAtMs: number;
  cargoType: CargoType;
  transportType?: string;
  equipmentType?: string;
  pickup: MarketplaceEndpoint;
  delivery: MarketplaceEndpoint;
  commodity?: string;
  weightLbs?: number;
  pieceCount?: number;
  palletCount?: number;
  miles?: number;
  distanceEstimated?: boolean;
  deadhead?: number;
  payout?: number;
  fuelEstimate?: number;
  tolls?: number;
  rpm?: number;
  hotDemand?: boolean;
  aiConfidence?: number;
  etaIso?: string;
  /** Shipper pays the driver within this many hours after proof of delivery (48 or 72). Undefined on older loads. */
  paymentTermsHours?: 48 | 72;
  /** Shipper payment option: 'A' = 48h, 'B' = 72h. */
  paymentTermsOption?: 'A' | 'B';
};

export type MarketplaceAcceptanceResult = {
  shipmentId: string;
  loadNumber?: string;
  accepted: true;
  performedAt: number | string | null;
};

export type MarketplaceSubscriptionState = {
  /** Null preserves the last snapshot during a temporary connection failure. */
  listings: MarketplaceListing[] | null;
  error: string | null;
  /** True when a full query window might omit other published listings. */
  windowFull?: boolean;
};
