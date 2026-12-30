import type { User } from 'firebase/auth';

export type DriverFuelType = 'diesel' | 'gas';
export type DriverFuelQuote = {
  dieselPricePerGallon: number | null;
  regularPricePerGallon: number | null;
  averagePricePerGallon: number | null;
  fetchedAt: number;
};

type FuelResponse = { fuel?: Partial<DriverFuelQuote> };
const GET_FUEL_PRICES_URL = 'https://us-central1-hauldirect-16e5a.cloudfunctions.net/getFuelPrices';
const CACHE_TTL_MS = 15 * 60 * 1000;
const quoteCache = new Map<string, { expiresAt: number; quote: DriverFuelQuote }>();
const pendingRequests = new Map<string, Promise<DriverFuelQuote>>();

function positivePrice(value: unknown): number | null {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

/** Calls the authenticated HQ fuel function; the provider key stays server-side. */
export async function fetchDriverFuelQuote(user: User, state: string): Promise<DriverFuelQuote> {
  const normalizedState = state.trim().toUpperCase();
  if (!normalizedState) throw new Error('A pickup state is required for fuel pricing.');

  const cached = quoteCache.get(normalizedState);
  if (cached && cached.expiresAt > Date.now()) return cached.quote;

  const pending = pendingRequests.get(normalizedState);
  if (pending) return pending;

  const request = (async () => {
    const token = await user.getIdToken();
    const response = await fetch(GET_FUEL_PRICES_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ state: normalizedState }),
    });
    if (!response.ok) throw new Error(`Fuel prices unavailable (${response.status}).`);

    const payload = await response.json() as FuelResponse;
    const fuel = payload?.fuel;
    if (!fuel) throw new Error('Fuel prices returned an invalid response.');

    const quote: DriverFuelQuote = {
      dieselPricePerGallon: positivePrice(fuel.dieselPricePerGallon),
      regularPricePerGallon: positivePrice(fuel.regularPricePerGallon),
      averagePricePerGallon: positivePrice(fuel.averagePricePerGallon),
      fetchedAt: Number(fuel.fetchedAt) || Date.now(),
    };
    quoteCache.set(normalizedState, { expiresAt: Date.now() + CACHE_TTL_MS, quote });
    return quote;
  })();

  pendingRequests.set(normalizedState, request);
  try {
    return await request;
  } finally {
    pendingRequests.delete(normalizedState);
  }
}

export function fuelPriceForType(
  quote: DriverFuelQuote | undefined,
  fuelType: DriverFuelType,
  fallbackPerGallon = 3.95,
): { pricePerGallon: number; isLive: boolean } {
  const livePrice = fuelType === 'gas'
    ? quote?.regularPricePerGallon ?? quote?.averagePricePerGallon
    : quote?.dieselPricePerGallon ?? quote?.averagePricePerGallon;
  return livePrice && livePrice > 0
    ? { pricePerGallon: livePrice, isLive: true }
    : { pricePerGallon: fallbackPerGallon, isLive: false };
}
