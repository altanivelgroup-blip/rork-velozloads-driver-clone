import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/providers/auth';
import { useEcosystem } from '@/providers/ecosystem';
import { fetchDriverFuelQuote, fuelPriceForType, type DriverFuelQuote } from '@/services/driverFuelPrice';

export type LoadEconomicsInput = {
  id: string;
  payout: number;
  miles: number;
  deadhead?: number;
  tolls?: number;
  pickup: { state?: string | null };
};

export type DriverLoadEconomics = {
  fuel: number;
  net: number;
  netRpm: number;
  roiPercent: number;
  mpgUsed: number;
  pricePerGallon: number;
  fuelType: 'diesel' | 'gas';
  isLiveFuelPrice: boolean;
  totalMiles: number;
};

function positive(value: unknown): number | undefined {
  const parsed = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.replace(/[$,]/g, '').trim()) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function resolveProfile(profile: Record<string, unknown> | null) {
  const mpg = positive(profile?.mpgTowing)
    ?? positive(profile?.mpgLoaded)
    ?? positive(profile?.mpgEstimate)
    ?? positive(profile?.mpgEmpty)
    ?? 8.2;
  const fuelType = String(profile?.fuelType ?? 'Diesel').toLowerCase() === 'gas' ? 'gas' as const : 'diesel' as const;
  return { mpg, fuelType };
}

/** One shared driver-specific estimate for marketplace cards, load details, and Trips. */
export function useDriverLoadEconomics(loads: readonly LoadEconomicsInput[]) {
  const { user } = useAuth();
  const { loadDriverTruckProfile } = useEcosystem();
  const [truckProfile, setTruckProfile] = useState<Record<string, unknown> | null>(null);
  const [quotesByState, setQuotesByState] = useState<Record<string, DriverFuelQuote>>({});

  useEffect(() => {
    let cancelled = false;
    if (!user) {
      setTruckProfile(null);
      return () => { cancelled = true; };
    }
    loadDriverTruckProfile()
      .then((profile) => { if (!cancelled) setTruckProfile(profile); })
      .catch((error: unknown) => {
        if (!cancelled) {
          setTruckProfile(null);
          console.warn('[driverLoadEconomics] truck profile unavailable', error instanceof Error ? error.message : 'profile_fetch_failed');
        }
      });
    return () => { cancelled = true; };
  }, [user, loadDriverTruckProfile]);

  const stateKey = useMemo(
    () => [...new Set(loads.map((load) => load.pickup.state?.trim().toUpperCase()).filter((state): state is string => !!state))].sort().join('|'),
    [loads],
  );

  useEffect(() => {
    let cancelled = false;
    if (!user || !stateKey) return () => { cancelled = true; };
    const states = stateKey.split('|');
    Promise.all(states.map(async (state) => {
      try {
        return [state, await fetchDriverFuelQuote(user, state)] as const;
      } catch (error: unknown) {
        console.warn('[driverLoadEconomics] live fuel lookup failed', state, error instanceof Error ? error.message : 'fuel_lookup_failed');
        return null;
      }
    })).then((entries) => {
      if (cancelled) return;
      setQuotesByState((current) => {
        const next = { ...current };
        for (const entry of entries) if (entry) next[entry[0]] = entry[1];
        return next;
      });
    });
    return () => { cancelled = true; };
  }, [user, stateKey]);

  const resolvedProfile = resolveProfile(truckProfile);
  const economicsById = useMemo(() => {
    const result = new Map<string, DriverLoadEconomics>();
    for (const load of loads) {
      const loadedMiles = Math.max(0, Number(load.miles) || 0);
      const deadheadMiles = Math.max(0, Number(load.deadhead) || 0);
      // A missing loaded route cannot support a reliable fuel or net estimate.
      if (loadedMiles <= 0) continue;
      const totalMiles = loadedMiles + deadheadMiles;
      const state = load.pickup.state?.trim().toUpperCase() ?? '';
      const { pricePerGallon, isLive } = fuelPriceForType(quotesByState[state], resolvedProfile.fuelType);
      const fuel = Math.round((totalMiles / resolvedProfile.mpg) * pricePerGallon * 100) / 100;
      const tolls = Math.max(0, Number(load.tolls) || 0);
      const net = Math.round(((Number(load.payout) || 0) - fuel - tolls) * 100) / 100;
      result.set(load.id, {
        fuel,
        net,
        netRpm: totalMiles > 0 ? Math.round((net / totalMiles) * 100) / 100 : 0,
        roiPercent: load.payout > 0 ? Math.round((net / load.payout) * 100) : 0,
        mpgUsed: resolvedProfile.mpg,
        pricePerGallon,
        fuelType: resolvedProfile.fuelType,
        isLiveFuelPrice: isLive,
        totalMiles,
      });
    }
    return result;
  }, [loads, quotesByState, resolvedProfile.mpg, resolvedProfile.fuelType]);

  return economicsById;
}
