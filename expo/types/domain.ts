export type EquipmentType = 'truck' | 'trailer';

/**
 * Workflow discriminator for the cargo being moved.
 * NOTE: this is distinct from `transportType` ('Open' | 'Enclosed'), which
 * describes the auto-hauling trailer style. `cargoType` is the future
 * discriminator for Auto / Freight / Equipment workflows.
 */
export type CargoType = 'auto' | 'freight' | 'equipment';

/**
 * Resolve the effective cargo type for any record. Records created before
 * `cargoType` existed (or any record missing the field) safely resolve to
 * `'auto'`, preserving 100% of current behavior.
 */
export function resolveCargoType(input?: { cargoType?: CargoType } | null): CargoType {
  return input?.cargoType ?? 'auto';
}

/* ---------- Freight load foundation (cargoType: 'freight') ---------- */

/**
 * Contact role for a freight endpoint (shipper / receiver / facility).
 * All fields optional so partial data never blocks a record.
 */
export type FreightContact = {
  name?: string;
  phone?: string;
  company?: string;
};

/**
 * The cargo being moved on a freight load. Mirrors the auto block's role but
 * uses freight vocabulary (NMFC class, pallets, pieces, billable weight).
 */
export type FreightCommodity = {
  /** Human description, e.g. "Palletized dry goods". */
  description: string;
  /** Freight class, e.g. "70", "85", "175". */
  nmfcClass?: string;
  /** Total billable weight in pounds. */
  weightLbs: number;
  /** Total handling units / pieces. */
  pieceCount?: number;
  /** Total pallets. */
  palletCount?: number;
  /** Footprint dimensions (per handling unit or total). */
  dimensions?: {
    lengthIn?: number;
    widthIn?: number;
    heightIn?: number;
  };
  hazmat?: boolean;
  /** Declared cargo value (USD) for claims. */
  cargoValueUsd?: number;
};

/**
 * Trailer / equipment requirements for a freight load. Distinct from the
 * auto-hauling `transportType` ('Open' | 'Enclosed').
 */
export type FreightEquipment = {
  trailerType: 'Dry Van' | 'Reefer' | 'Flatbed' | 'Step Deck' | 'Power Only' | 'Box Truck';
  lengthFeet?: number;
  /** Reefer set-point temperature in °F (when refrigerated). */
  reeferTempF?: number;
  tarpRequired?: boolean;
  liftgateRequired?: boolean;
  palletJackRequired?: boolean;
};

/**
 * Endpoint for a freight load. Mirrors the auto `LoadEndpoint` spine but uses
 * a structured `FreightContact` and a generic `facility` (vs auto `dealer`).
 */
export type FreightEndpoint = {
  city: string;
  state: string;
  address?: string;
  /** Warehouse / dock / facility name. */
  facility?: string;
  window?: string;
  contact?: FreightContact;
  instructions?: string;
};

/**
 * Freight equivalent of `DriverLoad`. Shares the financial + endpoint spine and
 * swaps the auto-only block (`vehicles`, `transportType`) for a freight block
 * (`commodity`, `equipment`). Always carries `cargoType: 'freight'`.
 *
 * NOTE: foundation only — no freight loads are created yet.
 */
export type FreightLoad = {
  id: string;
  cargoType: 'freight';
  /* financial spine */
  payout: number;
  fuel: number;
  tolls: number;
  profit: number;
  rpm: number;
  deadhead: number;
  miles: number;
  /* endpoints */
  pickup: FreightEndpoint;
  delivery: FreightEndpoint;
  /* freight specifics */
  commodity: FreightCommodity;
  equipment: FreightEquipment;
  bolNumber?: string;
  sealNumber?: string;
  cdl: 'CDL' | 'Non-CDL OK';
  specialInstructions?: string;
  /* shared meta (mirrors DriverLoad) */
  risk?: { level: 'Low' | 'Medium' | 'High'; label: string; weather: 'Clear' | 'Moderate' | 'Severe' };
  aiConfidence?: number;
  hotDemand?: boolean;
  etaIso?: string;
  dispatchNotes?: string;
  corridor?: string;
  postedAt?: number;
};

export type TruckProfile = {
  id: string;
  year: number;
  make: string;
  model: string;
  mileage: number;
  fuelType: 'Diesel' | 'Gas';
  mpgEstimate: number;
};

export type TrailerProfile = {
  id: string;
  year: number;
  make: string;
  model: string;
  trailerType: 'Open' | 'Enclosed';
  gvwr: number;
  trailerLengthFeet: number;
};

export type EmergencyIssueType =
  | 'flat tire'
  | 'wheel bearing'
  | 'trailer issue'
  | 'brake issue'
  | 'engine issue'
  | 'accident'
  | 'weather emergency'
  | 'fuel delivery'
  | 'towing request';
