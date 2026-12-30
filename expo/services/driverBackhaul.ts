import type { User } from 'firebase/auth';

export type DriverBackhaulRecommendation = {
  shipmentId: string;
  loadNumber: string;
  pickup: { city: string; state: string };
  delivery: { city: string; state: string };
  payout: number;
  miles: number;
  rpm: number;
  equipment: string;
  cargo: string;
  deadheadEstimateMiles: number;
  deadheadLabel: string;
  matchRank: number;
  reason: string;
};

export type DriverBackhaulResponse = {
  shipmentId: string;
  plannedForAfterCurrentDelivery: true;
  destination: { city: string; state: string };
  routeEstimateType: 'city_to_city';
  aiPowered: boolean;
  recommendations: DriverBackhaulRecommendation[];
  generatedAt: string;
  cached?: boolean;
};

export const DRIVER_BACKHAUL_RECOMMENDATIONS_URL =
  'https://us-central1-hauldirect-16e5a.cloudfunctions.net/getDriverBackhaulRecommendations';

/** Call the authenticated backend; provider keys never ship in the Driver app. */
export async function fetchDriverBackhaulRecommendations(
  user: User,
  shipmentId: string,
): Promise<DriverBackhaulResponse> {
  const token = await user.getIdToken();
  const response = await fetch(DRIVER_BACKHAUL_RECOMMENDATIONS_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ shipmentId }),
  });

  if (!response.ok) {
    throw new Error(response.status === 401
      ? 'Your session expired. Sign in again.'
      : 'Backhaul suggestions are temporarily unavailable.');
  }

  const payload: unknown = await response.json();
  if (!payload || typeof payload !== 'object' || !Array.isArray((payload as DriverBackhaulResponse).recommendations)) {
    throw new Error('Backhaul suggestions returned an invalid response.');
  }
  return payload as DriverBackhaulResponse;
}
