/** Endpoint-only local filtering of already-authorized marketplace listings. */
export type RouteSearch = { pickup: string; delivery: string };
export type RouteEndpoint = { city?: string | null; state?: string | null };
export const EMPTY_ROUTE: RouteSearch = { pickup: '', delivery: '' };
const STATE_PAIRS = [
  ['AL','Alabama'],['AK','Alaska'],['AZ','Arizona'],['AR','Arkansas'],['CA','California'],
  ['CO','Colorado'],['CT','Connecticut'],['DE','Delaware'],['FL','Florida'],['GA','Georgia'],
  ['HI','Hawaii'],['ID','Idaho'],['IL','Illinois'],['IN','Indiana'],['IA','Iowa'],
  ['KS','Kansas'],['KY','Kentucky'],['LA','Louisiana'],['ME','Maine'],['MD','Maryland'],
  ['MA','Massachusetts'],['MI','Michigan'],['MN','Minnesota'],['MS','Mississippi'],['MO','Missouri'],
  ['MT','Montana'],['NE','Nebraska'],['NV','Nevada'],['NH','New Hampshire'],['NJ','New Jersey'],
  ['NM','New Mexico'],['NY','New York'],['NC','North Carolina'],['ND','North Dakota'],['OH','Ohio'],
  ['OK','Oklahoma'],['OR','Oregon'],['PA','Pennsylvania'],['RI','Rhode Island'],['SC','South Carolina'],
  ['SD','South Dakota'],['TN','Tennessee'],['TX','Texas'],['UT','Utah'],['VT','Vermont'],
  ['VA','Virginia'],['WA','Washington'],['WV','West Virginia'],['WI','Wisconsin'],['WY','Wyoming'],
  ['DC','District of Columbia'],['PR','Puerto Rico'],
] as const;
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim().replace(/\s+/g, ' ');
const stateLookup = new Map<string, string>();
for (const [code, name] of STATE_PAIRS) {
  stateLookup.set(normalize(code), code);
  stateLookup.set(normalize(name), code);
}
export const normalizeState = (value: string | null | undefined) => stateLookup.get(normalize(value ?? '')) ?? null;
const stateSuffixes = [...stateLookup.keys()].sort((a,b) => b.length-a.length);
type ParsedLocation = { city: string; state: string | null; invalid?: boolean };
export function parseRouteLocation(value: string): ParsedLocation {
  const cleaned = value.trim();
  if (!cleaned) return { city: '', state: null };
  if (cleaned.includes(',')) {
    const parts = cleaned.split(',').map(s => s.trim());
    const state = normalizeState(parts[1]);
    if (parts.length !== 2 || !parts[0] || !state) return { city: '', state: null, invalid: true };
    return { city: normalize(parts[0]), state };
  }
  const whole = normalize(cleaned);
  if (!whole) return { city: '', state: null, invalid: true };
  const state = normalizeState(whole);
  if (state) return { city: '', state };
  // Avoid treating "Los Angeles" as a state. A suffix is interpreted only
  // when separated by a space and preceded by a nonempty city.
  for (const suffix of stateSuffixes) {
    if (whole.endsWith(' ' + suffix)) return { city: whole.slice(0,-suffix.length-1), state: stateLookup.get(suffix)! };
  }
  return { city: whole, state: null };
}
export const cleanRoute = (route: RouteSearch): RouteSearch => ({ pickup: route.pickup.trim().slice(0,100), delivery: route.delivery.trim().slice(0,100) });
export const hasRoute = (route: RouteSearch) => Boolean(route.pickup.trim() || route.delivery.trim());
export const validRoute = (route: RouteSearch) => !parseRouteLocation(route.pickup).invalid && !parseRouteLocation(route.delivery).invalid;
export const reverseRoute = (route: RouteSearch): RouteSearch => ({ pickup: route.delivery, delivery: route.pickup });
const key = (value:string) => { const p = parseRouteLocation(value); return p.invalid ? 'invalid:' + normalize(value) : p.city + ':' + (p.state ?? ''); };
export const routeKey = (route:RouteSearch) => key(route.pickup) + '|' + key(route.delivery);
export function matchesRouteLocation(endpoint: RouteEndpoint | null | undefined, value: string): boolean {
  if (!value.trim()) return true;
  const search = parseRouteLocation(value);
  if (search.invalid || !endpoint) return false;
  if (search.state && normalizeState(endpoint.state) !== search.state) return false;
  if (search.city && normalize(endpoint.city ?? '') !== search.city) return false;
  return Boolean(search.city || search.state);
}
export function filterByRoute<T extends { pickup?: RouteEndpoint | null; delivery?: RouteEndpoint | null }>(loads: readonly T[], route: RouteSearch): T[] {
  return loads.filter(load => matchesRouteLocation(load.pickup, route.pickup) && matchesRouteLocation(load.delivery, route.delivery));
}
export const MAX_SAVED_ROUTES = 8;
export function addSavedRoute(routes: readonly RouteSearch[], route: RouteSearch): RouteSearch[] {
  const clean = cleanRoute(route);
  if (!hasRoute(clean) || !validRoute(clean)) return [...routes];
  return [clean, ...routes.filter(r => routeKey(r) !== routeKey(clean))].slice(0, MAX_SAVED_ROUTES);
}
export function parseSavedRoutes(value: unknown): RouteSearch[] {
  if (!Array.isArray(value)) return [];
  const result: RouteSearch[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || typeof entry.pickup !== 'string' || typeof entry.delivery !== 'string') continue;
    const route = cleanRoute(entry);
    if (!validRoute(route) || !hasRoute(route) || result.some(r => routeKey(r) === routeKey(route))) continue;
    result.push(route);
    if (result.length >= MAX_SAVED_ROUTES) break;
  }
  return result;
}
