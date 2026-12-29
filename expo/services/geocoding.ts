import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

/**
 * VelozLoads Driver — GPS Phase 2: real-address geocoding.
 *
 * Converts a shipment's actual pickup / delivery street address into a precise
 * lat/lng so geofence math runs against the true location rather than a city
 * centroid. Results are cached in AsyncStorage keyed by the normalized address
 * string — geocoding is rate-limited by the OS, so we never re-resolve a known
 * address. Web has no native geocoder, so it returns null and callers fall back
 * to the corridor centroid lookup.
 */

export type GeoPoint = { lat: number; lng: number };

const CACHE_PREFIX = 'velozloads.geocode.v1.';

function normalizeKey(address: string): string {
  return address.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Resolve a full street address to coordinates, with persistent caching. */
export async function geocodeAddress(address: string): Promise<GeoPoint | null> {
  const key = normalizeKey(address);
  if (!key) return null;

  try {
    const cached = await AsyncStorage.getItem(CACHE_PREFIX + key);
    if (cached) {
      const parsed = JSON.parse(cached) as GeoPoint;
      if (typeof parsed?.lat === 'number' && typeof parsed?.lng === 'number') {
        return parsed;
      }
    }
  } catch (e) {
    console.log('[geocoding] cache read failed', e);
  }

  // No native geocoder on web — caller falls back to centroid lookup.
  if (Platform.OS === 'web') return null;

  try {
    const results = await Location.geocodeAsync(address);
    const first = results?.[0];
    if (!first) return null;
    const point: GeoPoint = { lat: first.latitude, lng: first.longitude };
    try {
      await AsyncStorage.setItem(CACHE_PREFIX + key, JSON.stringify(point));
    } catch (e) {
      console.log('[geocoding] cache write failed', e);
    }
    return point;
  } catch (e) {
    console.log('[geocoding] geocodeAddress failed', e);
    return null;
  }
}
