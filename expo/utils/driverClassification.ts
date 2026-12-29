// Self-reported onboarding metadata only. Never use as proof of authority or eligibility.
export const OPERATING_TYPES = ['own_authority', 'leased_on', 'company_driver'] as const;
export const COMPENSATION_TYPES = ['independent_contractor', 'employee', 'other_or_unsure'] as const;
export type OperatingType = typeof OPERATING_TYPES[number];
export type CompensationType = typeof COMPENSATION_TYPES[number];
export type DriverClassification = { operatingType: OperatingType; compensationType: CompensationType };
export type LegacyCarrierType = 'Owner Operator' | 'Fleet';

export function parseDriverClassification(value: unknown): DriverClassification | null {
  if (!value || typeof value !== 'object') return null;
  const { operatingType, compensationType } = value as Record<string, unknown>;
  if (!OPERATING_TYPES.includes(operatingType as OperatingType) ||
      !COMPENSATION_TYPES.includes(compensationType as CompensationType)) return null;
  // Return only the two allowlisted self-reported fields.
  return { operatingType: operatingType as OperatingType, compensationType: compensationType as CompensationType };
}

export function legacyCarrierTypeFor(operatingType: OperatingType, ownAuthorityType: LegacyCarrierType): LegacyCarrierType {
  if (operatingType === 'company_driver') return 'Fleet';
  if (operatingType === 'leased_on') return 'Owner Operator';
  return ownAuthorityType;
}

export const OPERATING_LABELS: Record<OperatingType, string> = {
  own_authority: 'Owner Operator — Own Authority',
  leased_on: 'Owner Operator — Leased On',
  company_driver: 'Company Driver',
};
export const COMPENSATION_LABELS: Record<CompensationType, string> = {
  independent_contractor: '1099 Independent Contractor',
  employee: 'W-2 Employee',
  other_or_unsure: 'Other / Not sure',
};
