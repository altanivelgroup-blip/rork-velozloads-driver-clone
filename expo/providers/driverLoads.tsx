import createContextHook from '@nkzw/create-context-hook';
import {
  collection,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getFirebaseFirestore, provisionUserRole } from '@/services/firebase';
import { acceptSecureMarketplaceShipment, canAcceptAnotherMarketplaceLoad, prepareMarketplaceDriver, subscribeToSecureMarketplace, MARKETPLACE_WINDOW_STEP, MARKETPLACE_MAX_WINDOW } from '@/services/secureMarketplace';
import { BLOCKED_TEST_LOAD_NUMBERS, isAssignedShipment } from '@/services/loadVisibility';
import { isSecureMarketplaceEnabled } from '@/constants/features';
import { useAuth } from '@/providers/auth';
import { useEcosystem } from '@/providers/ecosystem';
import type { Shipment } from '@/providers/ecosystem';
import { resolveCargoType, type CargoType } from '@/types/domain';
import type { MarketplaceListing } from '@/types/marketplace';
import { estimateRouteMiles } from '@/utils/routeDistance';
import { resolvePaymentTermsHours } from '@/utils/paymentTerms';
import { EMPTY_ROUTE, cleanRoute, filterByRoute, validRoute, type RouteSearch } from '@/utils/routeSearch';

const HIDDEN_IDS_STORAGE_PREFIX = 'velozloads.hiddenLoadIds.v1.';

type ScopedShipmentDoc = Record<string, unknown>;

function asRecord(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}
function asStr(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim().length > 0 ? v : undefined;
}
function asNum(v: unknown): number | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string') {
    const parsed = Number(v.replace(/[$,]/g, '').trim());
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

// Load-board visibility/blocklist rules are shared pure logic — see services/loadVisibility.ts.
function shipmentEndpoint(data: ScopedShipmentDoc, kind: 'pickup' | 'delivery') {
  const freight = asRecord(data.freight);
  const direct = asRecord(data[kind]);
  const freightEndpoint = asRecord(freight?.[kind]);
  const legacy = asRecord(data[kind === 'pickup' ? 'origin' : 'destination']);
  const ep = direct ?? freightEndpoint ?? legacy ?? {};
  const loc = legacy ?? {};
  const contact = asRecord(ep.contact);
  const cityKey = kind === 'pickup' ? 'pickupCity' : 'deliveryCity';
  const stateKey = kind === 'pickup' ? 'pickupState' : 'deliveryState';
  const addressKey = kind === 'pickup' ? 'pickupAddress' : 'deliveryAddress';
  const contactKey = kind === 'pickup' ? 'pickupContact' : 'deliveryContact';
  return {
    city: asStr(data[cityKey]) ?? asStr(ep.city) ?? asStr(loc.city) ?? 'Unknown',
    state: asStr(data[stateKey]) ?? asStr(ep.state) ?? asStr(loc.state) ?? '',
    dealer: asStr(ep.facilityName) ?? asStr(ep.facility) ?? asStr(ep.dealer) ?? asStr(contact?.company) ?? '—',
    address: asStr(data[addressKey]) ?? asStr(ep.address) ?? '',
    window: asStr(ep.window) ?? [asStr(ep.appointmentDate), asStr(ep.appointmentTime)].filter(Boolean).join(' ') ?? '',
    contact: asStr(data[contactKey]) ?? asStr(contact?.phone) ?? asStr(ep.phone) ?? asStr(ep.contact) ?? asStr(contact?.name) ?? asStr(ep.contactName) ?? '',
    instructions: asStr(ep.instructions) ?? asStr(ep.specialInstructions) ?? asStr(data.notes) ?? '',
  };
}

function shipmentEquipment(data: ScopedShipmentDoc): string | undefined {
  const fe = asRecord(data.freightEquipment);
  const trailer = asStr(data.equipmentType) ?? asStr(fe?.trailerType) ?? asStr(data.trailerType);
  return trailer ? trailer.replace(/[_-]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()) : undefined;
}
function shipmentCommodity(data: ScopedShipmentDoc): string | undefined {
  const freight = asRecord(data.freight);
  const fc = asRecord(data.freightCommodity);
  if (asStr(data.commodity)) return data.commodity as string;
  const cr = asRecord(data.commodity);
  return asStr(freight?.commodityDescription) ?? asStr(cr?.description) ?? asStr(fc?.description) ?? asStr(data.commodityDescription) ?? asStr(freight?.commodityCategory);
}
function shipmentCategory(data: ScopedShipmentDoc, equipment?: string): string | undefined {
  const commodity = (shipmentCommodity(data) ?? '').toLowerCase();
  for (const cat of ['Skid Steer', 'Forklift', 'Mini Excavator', 'Tractor', 'Boom Lift']) {
    if (commodity.includes(cat.toLowerCase())) return cat;
  }
  const fe = asRecord(data.freightEquipment);
  const raw = asStr(data.equipmentCategory) ?? equipment ?? asStr(fe?.trailerType);
  return raw ? raw.replace(/[_-]+/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()) : undefined;
}
function shipmentCargoType(data: ScopedShipmentDoc, category?: string): CargoType {
  const explicit = data.cargoType;
  if (explicit === 'freight' || explicit === 'auto' || explicit === 'equipment') return explicit;
  const freight = asRecord(data.freight);
  const trailerRecommendation = asRecord(data.trailerRecommendation);
  const mode = (asStr(data.transportType) ?? asStr(data.transportMode) ?? asStr(trailerRecommendation?.transportMode))?.toUpperCase();
  if (mode === 'FREIGHT') return 'freight';
  if (mode === 'AUTO') return 'auto';
  if (mode === 'EQUIPMENT') return 'equipment';
  if (category && ['Skid Steer', 'Forklift', 'Mini Excavator', 'Tractor', 'Boom Lift'].includes(category)) return 'equipment';
  if (freight || asStr(data.freightStatus)) return 'freight';
  return 'auto';
}

function applySearch(items: any[], term: string) {
  const q = (term ?? '').trim().toLowerCase();
  if (!q) return items;
  return items.filter((l) => {
    const hay = [
      l?.id,
      l?.pickup?.city,
      l?.pickup?.state,
      l?.delivery?.city,
      l?.delivery?.state,
      l?.trailer,
      l?.freightSummary?.commodity,
    ]
      .filter((v) => typeof v === 'string' && v.length > 0)
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  });
}

function applyCargoFilter(items: any[], cargoFilter: any) {
  if (!cargoFilter || cargoFilter === 'all') return items;
  return items.filter((l) => resolveCargoType(l) === cargoFilter);
}

function applyFilter(items: any[], filter: any) {
  if (!filter || filter === 'all') return items;
  if (filter === 'hot') return items.filter((l) => l.hotDemand === true);
  if (filter === 'priority') return items.filter((l) => l.dealerPriority === true);
  return items;
}

function applySort(items: any[], sort: any) {
  const arr = [...items];
  switch (sort) {
    case 'payout':
      return arr.sort((a, b) => (b.payout ?? 0) - (a.payout ?? 0));
    case 'rpm':
      return arr.sort((a, b) => (b.rpm ?? 0) - (a.rpm ?? 0));
    case 'deadhead':
      return arr.sort((a, b) => (a.deadhead ?? Number.MAX_SAFE_INTEGER) - (b.deadhead ?? Number.MAX_SAFE_INTEGER));
    case 'newest':
      return arr.sort((a, b) => (b.postedAt ?? 0) - (a.postedAt ?? 0));
    case 'ai':
    default:
      return arr.sort((a, b) => (b.aiConfidence ?? 0) - (a.aiConfidence ?? 0));
  }
}

export function mapShipmentToLoad(id: string, data: ScopedShipmentDoc) {
  const equipment = shipmentEquipment(data);
  const category = shipmentCategory(data, equipment);
  const cargoType = shipmentCargoType(data, category);
  const pickup = shipmentEndpoint(data, 'pickup');
  const delivery = shipmentEndpoint(data, 'delivery');
  const pricing = asRecord(data.pricing);
  const pickupRaw = asRecord(data.pickup);
  const deliveryRaw = asRecord(data.delivery);
  const storedMiles = [asNum(data.distanceMiles), asNum(data.miles), asNum(data.distance), asNum(pricing?.distanceMiles)]
    .find((n) => n !== undefined && n > 0);
  const estimatedMiles = estimateRouteMiles({ city: pickup.city, state: pickup.state, lat: data.pickupLat ?? pickupRaw?.lat ?? pickupRaw?.latitude, lng: data.pickupLng ?? pickupRaw?.lng ?? pickupRaw?.longitude }, { city: delivery.city, state: delivery.state, lat: data.deliveryLat ?? deliveryRaw?.lat ?? deliveryRaw?.latitude, lng: data.deliveryLng ?? deliveryRaw?.lng ?? deliveryRaw?.longitude });
  const miles = storedMiles ?? estimatedMiles ?? 0;
  const carrierPay = asNum(pricing?.carrierPay) ?? asNum(data.carrierPay);
  const fuelSurcharge = asNum(pricing?.fuelSurcharge) ?? asNum(data.fuelSurcharge);
  const accessorialBudget = asNum(pricing?.accessorialBudget) ?? asNum(data.accessorialBudget);
  const detentionRate = asNum(pricing?.detentionRate) ?? asNum(data.detentionRate);
  const layoverRate = asNum(pricing?.layoverRate) ?? asNum(data.layoverRate);
  const hasPricing = carrierPay !== undefined || fuelSurcharge !== undefined || accessorialBudget !== undefined;
  const payout = asNum(data.payout) ?? (hasPricing ? Math.round((carrierPay ?? 0) + (fuelSurcharge ?? 0) + (accessorialBudget ?? 0)) : undefined) ?? (miles > 0 ? Math.round(miles * 2.4) : 0);
  const rpm = asNum(data.rpm) ?? (miles > 0 ? Math.round((payout / miles) * 100) / 100 : 0);
  const fuel = fuelSurcharge ?? asNum(data.fuelEstimate) ?? Math.round(miles * 0.48);
  const tolls = asNum(data.tolls) ?? 0;
  const deadhead = asNum(data.deadhead) ?? 0;
  const profit = payout - fuel - tolls;
  const freight = asRecord(data.freight);
  const fc = asRecord(data.freightCommodity);
  const weightLbs = asNum(data.weightLbs) ?? asNum(freight?.weightLbs) ?? asNum(fc?.weightLbs) ?? 0;
  const pieceCount = asNum(data.pieceCount) ?? asNum(freight?.pieceCount) ?? asNum(fc?.pieceCount) ?? 0;
  const palletCount = asNum(data.palletCount) ?? asNum(freight?.palletCount) ?? asNum(fc?.palletCount) ?? 0;
  const weatherRisk = asStr(data.weatherRisk);
  const risk = weatherRisk === 'High' ? { level: 'High', label: 'Severe weather advisory', weather: 'Severe' } : weatherRisk === 'Medium' ? { level: 'Medium', label: 'Moderate weather window', weather: 'Moderate' } : { level: 'Low', label: 'No active weather alerts', weather: 'Clear' };
  const vehiclesDetail = Array.isArray(data.vehiclesDetail) ? data.vehiclesDetail : [];
  const shipmentNumber = asStr(data.id) ?? asStr(data.canonicalShipmentId) ?? asStr(data.shipmentId) ?? id;
  return {
    id: shipmentNumber,
    documentId: id,
    state: 'AVAILABLE',
    payout,
    fuel,
    tolls,
    profit,
    rpm,
    deadhead,
    miles,
    distanceEstimated: data.distanceEstimated === true || (storedMiles === undefined && estimatedMiles !== undefined),
    pickup,
    delivery,
    vehicles: cargoType === 'auto' ? vehiclesDetail : [],
    freightSummary: cargoType !== 'auto' ? { commodity: shipmentCommodity(data) ?? (cargoType === 'equipment' ? 'Heavy equipment' : 'Freight'), weightLbs, pieceCount, palletCount, equipmentRequired: equipment } : undefined,
    pricing: hasPricing ? { carrierPay, fuelSurcharge, accessorialBudget, detentionRate, layoverRate, grossPayout: payout } : undefined,
    transportType: asStr(data.transportType) === 'Enclosed' ? 'Enclosed' : 'Open',
    cdl: cargoType !== 'auto' ? 'CDL' : asStr(data.cdl) === 'Non-CDL OK' ? 'Non-CDL OK' : 'CDL',
    cargoType,
    trailer: equipment ?? (cargoType === 'auto' ? 'Auto carrier' : 'Dry Van'),
    risk,
    aiConfidence: asNum(data.aiConfidence) ?? 82,
    hotDemand: data.hotDemand === true,
    dealerPriority: data.dealerPriority === true,
    etaIso: asStr(data.etaIso) ?? new Date().toISOString(),
    dispatchNotes: asStr(data.dispatchNotes) ?? asStr(data.specialInstructions) ?? 'Standard handoff.',
    corridor: `${pickup.city.slice(0, 3).toUpperCase()}-${delivery.city.slice(0, 3).toUpperCase()}`,
    postedAt: asNum(data.postedAt) ?? Date.now(),
    /** Shipper payment deadline after delivery (48 | 72 hrs); undefined on older loads. */
    paymentTermsHours: resolvePaymentTermsHours(data.paymentTermsHours, data.paymentTermsOption),
    source: 'LIVE',
  };
}

export type DriverLoad = ReturnType<typeof mapShipmentToLoad>;

/** Convert the whitelisted secure listing into the existing load-board view model. */
export function mapMarketplaceListingToLoad(listing: MarketplaceListing): DriverLoad {
  return {
    ...mapShipmentToLoad(listing.shipmentId, {
      shipmentId: listing.shipmentId,
      loadNumber: listing.loadNumber,
      cargoType: listing.cargoType,
      transportType: listing.transportType,
      equipmentType: listing.equipmentType,
      pickup: listing.pickup,
      delivery: listing.delivery,
      commodityDescription: listing.commodity,
      weightLbs: listing.weightLbs,
      pieceCount: listing.pieceCount,
      palletCount: listing.palletCount,
      miles: listing.miles,
      distanceEstimated: listing.distanceEstimated,
      deadhead: listing.deadhead,
      payout: listing.payout,
      carrierPay: listing.payout,
      fuelEstimate: listing.fuelEstimate,
      tolls: listing.tolls,
      rpm: listing.rpm,
      hotDemand: listing.hotDemand,
      aiConfidence: listing.aiConfidence,
      etaIso: listing.etaIso,
      postedAt: listing.updatedAtMs,
      paymentTermsHours: listing.paymentTermsHours,
      paymentTermsOption: listing.paymentTermsOption,
    }),
    documentId: listing.shipmentId,
    postedAt: listing.updatedAtMs,
    source: 'SECURE_MARKETPLACE',
  };
}

export type CargoFilterKey = 'auto' | 'freight' | 'equipment';

export type LoadFilterKey = string;

export type LoadSortKey = 'ai' | 'payout' | 'rpm' | 'deadhead' | 'newest';

export type BackhaulOpportunity = DriverLoad & {
  reloadConfidence: number;
  urgency: 'high' | 'medium' | 'low';
  estimatedRevenue: number;
  deadheadFromDestination: number;
};

export const [DriverLoadProvider, useDriverLoads] = createContextHook(() => {
  const { user } = useAuth();
  const { shipments } = useEcosystem();
  const [assignedShipments, setAssignedShipments] = useState<any[]>([]);
  const [secureLoads, setSecureLoads] = useState<DriverLoad[]>([]);
  const [marketplaceError, setMarketplaceError] = useState<string | null>(null);
  const [marketplaceLoading, setMarketplaceLoading] = useState<boolean>(true);
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const hiddenHydrated = useRef<boolean>(false);
  const acceptingRef = useRef<Set<string>>(new Set());
  const [search, setSearch] = useState<string>('');
  const uid = user?.uid ?? null;
  const [windowState, setWindowState] = useState({ uid: null as string | null, size: MARKETPLACE_WINDOW_STEP });
  const marketplaceWindow = windowState.uid === uid ? windowState.size : MARKETPLACE_WINDOW_STEP;
  const [marketplaceWindowFull, setMarketplaceWindowFull] = useState(false);
  const expandMarketplaceWindow = useCallback(() => {
    setWindowState(previous => ({ uid, size: Math.min(MARKETPLACE_MAX_WINDOW, (previous.uid === uid ? previous.size : MARKETPLACE_WINDOW_STEP) + MARKETPLACE_WINDOW_STEP) }));
  }, [uid]);
  const [routeState, setRouteState] = useState<{ uid: string | null; route: RouteSearch }>({ uid: null, route: EMPTY_ROUTE });
  const route = routeState.uid === uid ? routeState.route : EMPTY_ROUTE;
  const setRoute = useCallback((next: RouteSearch) => {
    if (!validRoute(next)) return;
    setRouteState({ uid, route: cleanRoute(next) });
  }, [uid]);
  useEffect(() => { setRouteState({ uid, route: EMPTY_ROUTE }); }, [uid]);
  const [cargoFilter, setCargoFilter] = useState<any>('auto');
  const [filter, setFilter] = useState<any>('all');
  const [sort, setSort] = useState<any>('ai');
  const [pageSize, setPageSize] = useState<number>(8);
  const [accepting, setAccepting] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      hiddenHydrated.current = false;
      setHiddenIds(new Set());
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(HIDDEN_IDS_STORAGE_PREFIX + user.uid);
        if (!cancelled && raw) {
          const parsed = JSON.parse(raw) as unknown;
          if (Array.isArray(parsed)) setHiddenIds(new Set(parsed.filter((v): v is string => typeof v === 'string')));
        }
      } catch (e) {
        console.log('[driverLoads] hidden hydrate failed', e);
      } finally {
        if (!cancelled) hiddenHydrated.current = true;
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user || !hiddenHydrated.current) return;
    AsyncStorage.setItem(HIDDEN_IDS_STORAGE_PREFIX + user.uid, JSON.stringify(Array.from(hiddenIds))).catch((e) => console.log('[driverLoads] hidden persist failed', e));
  }, [user, hiddenIds]);

  const acceptedLoadIds = useMemo<string[]>(() => shipments.filter((s) => s.status !== 'Completed' && s.status !== 'Delivered').map((s) => (s as Shipment & { loadId?: string }).loadId).filter((id): id is string => typeof id === 'string'), [shipments]);

  // Public Available Loads: the canonical marketplaceListings collection
  // (sanitized backend projection) is the ONLY marketplace-discovery source.
  useEffect(() => {
    // A different account must never inherit the previous account's snapshot.
    setSecureLoads([]);
    setMarketplaceError(null);
    setMarketplaceLoading(true);
    setMarketplaceWindowFull(false);
    return subscribeToSecureMarketplace(user, ({ listings, error, windowFull }) => {
      if (listings !== null) {
        setSecureLoads(listings.map(mapMarketplaceListingToLoad));
        setMarketplaceWindowFull(windowFull === true);
      }
      setMarketplaceError(error);
      setMarketplaceLoading(false);
    }, marketplaceWindow);
  }, [user, marketplaceWindow]);

  // Assigned loads: separate UID-filtered shipments query. Private shipment
  // access stays limited to docs assigned directly to the signed-in driver.
  useEffect(() => {
    if (!user) {
      setAssignedShipments([]);
      return;
    }
    const db = getFirebaseFirestore();
    const unsub = onSnapshot(
      query(collection(db, 'shipments'), where('driverId', '==', user.uid)),
      (snap) => {
        setAssignedShipments(snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Record<string, unknown>) }))
          .filter((s) => isAssignedShipment(s, user.uid)));
      },
      (err) => console.log('[driverLoads] assigned shipments listener error', err),
    );
    return () => { try { unsub(); } catch {} };
  }, [user]);

  const marketplace = useMemo(() => {
    const merged = secureLoads;
    const seen = new Set<string>();
    const deduped: any[] = [];
    for (const l of merged) {
      if (seen.has(l.id)) continue;
      seen.add(l.id);
      deduped.push(l);
    }
    const accepted = new Set(acceptedLoadIds);
    return deduped.filter((l) => {
      if (BLOCKED_TEST_LOAD_NUMBERS.has(l.id) || BLOCKED_TEST_LOAD_NUMBERS.has(String(l.documentId ?? ''))) return false;
      if (hiddenIds.has(l.id) || accepted.has(l.id)) return false;
      return l.state === 'AVAILABLE';
    });
  }, [secureLoads, hiddenIds, acceptedLoadIds]);

  const diagnostics = useMemo(() => {
    let live = 0;
    let auto = 0;
    let freight = 0;
    let equipment = 0;
    for (const l of marketplace) {
      if (l.source === 'LIVE' || l.source === 'SECURE_MARKETPLACE') live++;
      const c = resolveCargoType(l);
      if (c === 'auto') auto++;
      else if (c === 'freight') freight++;
      else equipment++;
    }
    return { total: marketplace.length, live, auto, freight, equipment };
  }, [marketplace]);

  const filtered = useMemo(() => applySort(applyFilter(applyCargoFilter(applySearch(filterByRoute(marketplace, route), search), cargoFilter), filter), sort), [marketplace, route, search, cargoFilter, filter, sort]);
  useEffect(() => { setPageSize(8); }, [route, search, cargoFilter, filter, sort]);
  const page = useMemo(() => filtered.slice(0, pageSize), [filtered, pageSize]);
  const hasMore = filtered.length > pageSize;
  const loadMore = useCallback(() => setPageSize((p) => Math.min(p + 8, MARKETPLACE_MAX_WINDOW)), []);

  const backhauls = useMemo(() => {
    return marketplace
      .filter((l) => l.state === 'AVAILABLE')
      .map((l) => ({ ...l, reloadConfidence: Math.max(0, Math.min(100, 100 - Math.round(l.deadhead * 2))), urgency: l.deadhead <= 25 ? 'high' : l.deadhead <= 60 ? 'medium' : 'low', estimatedRevenue: l.profit, deadheadFromDestination: l.deadhead }))
      .sort((a, b) => a.deadheadFromDestination - b.deadheadFromDestination)
      .slice(0, 10);
  }, [marketplace]);

  const getLoadById = useCallback((id: string) => marketplace.find((l) => l.id === id) ?? backhauls.find((b) => b.id === id), [marketplace, backhauls]);

  const acceptLoad = useCallback(async (load: any): Promise<string | null> => {
    if (!user) return null;
    if (acceptingRef.current.has(load.id)) return null;
    acceptingRef.current.add(load.id);
    setAccepting(load.id);
    try {
      // The marketplace function trusts DRIVER claims, not the in-app Pilot
      // identity. Register a claim-less driver the same way signup does, then
      // accept. Never overwrite another role, and never self-assign in Firestore.
      const token = await user.getIdTokenResult();
      const claims = token.claims as { role?: unknown; status?: unknown };
      const prep = prepareMarketplaceDriver({
        email: user.email,
        role: typeof claims.role === 'string' ? claims.role : null,
        status: typeof claims.status === 'string' ? claims.status : null,
      });
      if (!canAcceptAnotherMarketplaceLoad(acceptedLoadIds.length)) {
        throw new Error('The marketplace server still allows only one open load. This app can hold every car on the trailer, but the server has to assign the next one.');
      }
      if (prep.action === 'blocked') throw new Error(prep.message);
      if (prep.action === 'provision') {
        try {
          await provisionUserRole({ role: 'DRIVER', displayName: user.displayName ?? undefined });
          await user.getIdToken(true);
        } catch (provisionError) {
          console.log('[driverLoads] driver provision failed', (provisionError as { code?: string })?.code ?? 'provision-failed');
          throw new Error('This login is not registered as a Driver, so the marketplace will not assign a load to it.');
        }
      }
      const result = await acceptSecureMarketplaceShipment(user, load.id);
      setHiddenIds((prev) => {
        const next = new Set(prev);
        next.add(load.id);
        return next;
      });
      return result.shipmentId;
    } finally {
      acceptingRef.current.delete(load.id);
      setAccepting(null);
    }
  }, [user, acceptedLoadIds.length]);

  return useMemo(() => ({ marketplace, filtered, page, hasMore, loadMore, backhauls, diagnostics, assignedShipments, getLoadById, acceptLoad, accepting, marketplaceError, marketplaceLoading, marketplaceWindow, marketplaceWindowFull, expandMarketplaceWindow, marketplaceMaxWindow: MARKETPLACE_MAX_WINDOW, isSecureMarketplaceEnabled, route, setRoute, search, setSearch, cargoFilter, setCargoFilter, filter, setFilter, sort, setSort }), [marketplace, filtered, page, hasMore, loadMore, backhauls, diagnostics, assignedShipments, getLoadById, acceptLoad, accepting, marketplaceError, marketplaceLoading, marketplaceWindow, marketplaceWindowFull, expandMarketplaceWindow, route, setRoute, search, cargoFilter, filter, sort]);
});
