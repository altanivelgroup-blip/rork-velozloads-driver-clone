export type RoutePointInput = {
  city?: unknown;
  state?: unknown;
  lat?: unknown;
  lng?: unknown;
  latitude?: unknown;
  longitude?: unknown;
};

const ROAD_DISTANCE_FACTOR = 1.14;
const EARTH_RADIUS_MILES = 3958.7613;

const CITY_COORDINATES: Record<string, { lat: number; lng: number }> = {
  'atlanta|ga': { lat: 33.749, lng: -84.388 },
  'boston|ma': { lat: 42.3601, lng: -71.0589 },
  'charlotte|nc': { lat: 35.2271, lng: -80.8431 },
  'chicago|il': { lat: 41.8781, lng: -87.6298 },
  'cincinnati|oh': { lat: 39.1031, lng: -84.512 },
  'dallas|tx': { lat: 32.7767, lng: -96.797 },
  'denver|co': { lat: 39.7392, lng: -104.9903 },
  'detroit|mi': { lat: 42.3314, lng: -83.0458 },
  'houston|tx': { lat: 29.7604, lng: -95.3698 },
  'indianapolis|in': { lat: 39.7684, lng: -86.1581 },
  'kansas city|mo': { lat: 39.0997, lng: -94.5786 },
  'las vegas|nv': { lat: 36.1716, lng: -115.1391 },
  'los angeles|ca': { lat: 34.0522, lng: -118.2437 },
  'miami|fl': { lat: 25.7617, lng: -80.1918 },
  'minneapolis|mn': { lat: 44.9778, lng: -93.265 },
  'memphis|tn': { lat: 35.1495, lng: -90.049 },
  'nashville|tn': { lat: 36.1627, lng: -86.7816 },
  'new orleans|la': { lat: 29.9511, lng: -90.0715 },
  'new york|ny': { lat: 40.7128, lng: -74.006 },
  'north las vegas|nv': { lat: 36.1989, lng: -115.1175 },
  'orlando|fl': { lat: 28.5383, lng: -81.3792 },
  'phoenix|az': { lat: 33.4484, lng: -112.074 },
  'portland|or': { lat: 45.5152, lng: -122.6784 },
  'salt lake city|ut': { lat: 40.7608, lng: -111.891 },
  'san francisco|ca': { lat: 37.7749, lng: -122.4194 },
  'seattle|wa': { lat: 47.6062, lng: -122.3321 },
  'st louis|mo': { lat: 38.627, lng: -90.1994 },
  'tampa|fl': { lat: 27.9506, lng: -82.4572 },
};

function asFiniteNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Number(value.trim());
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function normalizeCityState(city: unknown, state: unknown): string | undefined {
  if (typeof city !== 'string' || typeof state !== 'string') return undefined;
  const cityKey = city.trim().toLowerCase().replace(/\s+/g, ' ');
  const stateKey = state.trim().toLowerCase();
  if (!cityKey || !stateKey) return undefined;
  return `${cityKey}|${stateKey}`;
}

function routePoint(input?: RoutePointInput | null): { lat: number; lng: number } | undefined {
  const lat = asFiniteNumber(input?.lat) ?? asFiniteNumber(input?.latitude);
  const lng = asFiniteNumber(input?.lng) ?? asFiniteNumber(input?.longitude);
  if (lat !== undefined && lng !== undefined && (lat !== 0 || lng !== 0)) return { lat, lng };

  const key = normalizeCityState(input?.city, input?.state);
  return key ? CITY_COORDINATES[key] : undefined;
}

/** Estimate truck-route miles from coordinates/city-state when Firestore mileage is missing or zero. */
export function estimateRouteMiles(from?: RoutePointInput | null, to?: RoutePointInput | null): number | undefined {
  const origin = routePoint(from);
  const destination = routePoint(to);
  if (!origin || !destination) return undefined;

  const dLat = ((destination.lat - origin.lat) * Math.PI) / 180;
  const dLng = ((destination.lng - origin.lng) * Math.PI) / 180;
  const lat1 = (origin.lat * Math.PI) / 180;
  const lat2 = (destination.lat * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const directMiles = EARTH_RADIUS_MILES * c;
  const roadMiles = directMiles * ROAD_DISTANCE_FACTOR;
  return Number.isFinite(roadMiles) && roadMiles > 0 ? Math.round(roadMiles) : undefined;
}
