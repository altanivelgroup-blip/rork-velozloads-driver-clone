import type { InspectionState } from '@/types/checklist';
import type { DriverEcosystemProfile } from '@/providers/auth';

/**
 * Driver Departure Validation — pure derivation helpers.
 *
 * This module does NOT run any validation. It only interprets the result the
 * production Equipment Validation Engine already produced (an `InspectionState`)
 * and combines it with the organization's operational policy to decide the
 * driver's departure status shown on the Dashboard. No Firestore access, no
 * duplicate validation logic, no new collections.
 */

export type DepartureStatus =
  | 'ready'
  | 'pending_approval'
  | 'in_progress'
  | 'inspection_required'
  | 'out_of_service'
  | 'blocked';

export type OrgPolicyTier = 'independent' | 'small_fleet' | 'enterprise';

export type OrgPolicy = {
  tier: OrgPolicyTier;
  /** Enterprise organizations may require a dispatcher to approve departure. */
  requiresDispatcherApproval: boolean;
  /** Small fleets clear automatically but Fleet is notified. */
  notifyFleetOnClear: boolean;
};

export const DEPARTURE_LABEL: Record<DepartureStatus, string> = {
  ready: 'Ready For Dispatch',
  pending_approval: 'Awaiting Dispatcher Approval',
  in_progress: 'Inspection In Progress',
  inspection_required: 'Inspection Required',
  out_of_service: 'Out Of Service',
  blocked: 'Dispatch Blocked',
};

/**
 * Derive the organization's departure policy from the existing driver profile
 * (users/{uid}). No new tenant fields are required: owner-operators are
 * independent, fleets are treated as small fleets by default, and dispatcher
 * approval is only enabled when the org explicitly opts in via the optional
 * `requiresDispatcherApproval` flag — never hardcoded on for every customer.
 */
export function deriveOrgPolicy(profile: DriverEcosystemProfile | null): OrgPolicy {
  const isFleet = profile?.carrierType === 'Fleet';
  const approvalFlag = profile?.requiresDispatcherApproval === true;

  if (!isFleet) {
    return { tier: 'independent', requiresDispatcherApproval: false, notifyFleetOnClear: false };
  }

  // A fleet that opts into dispatcher approval operates as an enterprise fleet.
  if (approvalFlag) {
    return { tier: 'enterprise', requiresDispatcherApproval: true, notifyFleetOnClear: true };
  }

  return { tier: 'small_fleet', requiresDispatcherApproval: false, notifyFleetOnClear: true };
}

/** True when the inspection has meaningfully begun (any item assessed or photo captured). */
function hasStarted(inspection: InspectionState): boolean {
  if (inspection.checklist.startedAt) return true;
  if (inspection.checklist.items.some((i) => i.status !== 'unassessed')) return true;
  return Object.values(inspection.photos).some((p) => p.status !== 'required');
}

/**
 * Map the engine's `InspectionState` (already validated) plus org policy into a
 * single Dashboard departure status. `today` is an ISO date (YYYY-MM-DD); an
 * inspection from a previous day counts as "inspection required" again.
 */
export function deriveDepartureStatus(
  inspection: InspectionState | null,
  policy: OrgPolicy,
  today: string,
): DepartureStatus {
  if (!inspection || inspection.inspectionDate !== today) {
    return 'inspection_required';
  }

  // Out-of-Service always wins — critical safety failures block departure.
  if (inspection.oosEquipmentIds.length > 0) {
    return 'out_of_service';
  }

  if (inspection.status === 'complete' && inspection.departureUnlocked) {
    // Enterprise orgs that require dispatcher approval hold at pending. Orgs
    // that do not require approval clear automatically.
    if (policy.requiresDispatcherApproval) {
      return 'pending_approval';
    }
    return 'ready';
  }

  if (inspection.status === 'blocked') {
    return 'blocked';
  }

  if (inspection.status === 'in_progress' || hasStarted(inspection)) {
    return 'in_progress';
  }

  return 'inspection_required';
}

/** Short guidance line describing the next action for the driver. */
export function departureGuidance(status: DepartureStatus, policy: OrgPolicy): string {
  switch (status) {
    case 'ready':
      return policy.notifyFleetOnClear
        ? 'Inspection passed. Fleet notified — cleared to activate your trip.'
        : 'Inspection passed. You are cleared to activate your trip.';
    case 'pending_approval':
      return 'Inspection passed. Waiting on dispatcher approval before departure.';
    case 'in_progress':
      return 'Finish the pre-trip inspection to unlock departure.';
    case 'inspection_required':
      return 'Complete the start-of-day pre-trip inspection to clear for dispatch.';
    case 'out_of_service':
      return 'Critical safety failure. Equipment is Out of Service — resolve before departure.';
    case 'blocked':
      return 'Departure blocked. Resolve the failed validation checks to continue.';
    default:
      return '';
  }
}

/** Whether trip activation is permitted for this departure status. */
export function canActivateTrip(status: DepartureStatus): boolean {
  return status === 'ready';
}
