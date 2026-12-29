import { useAppearance } from '@/providers/appearance';
import { accentForeground, readableAccent, appearanceTokens, buildAppearanceVariants, type Palette } from '@/constants/appearance';
import { useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Brain, Flame, Search, SlidersHorizontal, Wind } from 'lucide-react-native';
import { ActionButton, Card, LiveDot, Pill, ScanSweep, Screen, SectionTitle, Stat, getUiStyles } from '@/components/ui';

import { useDriverLoads, type CargoFilterKey, type DriverLoad, type LoadFilterKey, type LoadSortKey } from '@/providers/driverLoads';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { PaymentTermsBadge } from '@/components/PaymentTermsBadge';
import { useLanguage } from '@/providers/language';
import { useDriverLoadEconomics, type DriverLoadEconomics } from '@/hooks/useDriverLoadEconomics';
import { RouteSearchPanel } from '@/components/RouteSearchPanel';
import { hasRoute } from '@/utils/routeSearch';

const CARGO_TABS: { key: CargoFilterKey; label: string }[] = [
  { key: 'auto', label: 'AUTO' },
  { key: 'freight', label: 'FREIGHT' },
  { key: 'equipment', label: 'EQUIPMENT' },
];

/** Per-cargo active accent: Auto = Veloz blue, Freight = cyan, Equipment = purple. */
const CARGO_TAB_ACCENTVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
  auto: palette.blue,
  freight: palette.cyan,
  equipment: palette.purple,
}; });

/** Filter pills are context-sensitive to the selected cargo tab. */
const CARGO_FILTERS: Record<CargoFilterKey, { key: LoadFilterKey; label: string }[]> = {
  auto: [
    { key: 'all', label: 'All' },
    { key: 'hot', label: 'Hot' },
    { key: 'open', label: 'Open' },
    { key: 'enclosed', label: 'Enclosed' },
    { key: 'cdl', label: 'CDL' },
    { key: 'noncdl', label: 'Non-CDL' },
    { key: 'dealer-priority', label: 'Dealer Priority' },
    { key: 'low-deadhead', label: 'Low Deadhead' },
    { key: 'high-rpm', label: 'High RPM' },
  ],
  freight: [
    { key: 'all', label: 'All' },
    { key: 'flatbed', label: 'Flatbed' },
    { key: 'hotshot', label: 'Hotshot' },
    { key: 'box-truck', label: 'Box Truck' },
    { key: 'cargo-van', label: 'Cargo Van' },
    { key: 'reefer', label: 'Reefer' },
    { key: 'hazmat', label: 'Hazmat' },
    { key: 'low-deadhead', label: 'Low Deadhead' },
    { key: 'high-rpm', label: 'High RPM' },
  ],
  equipment: [
    { key: 'all', label: 'All' },
    { key: 'skid-steer', label: 'Skid Steer' },
    { key: 'forklift', label: 'Forklift' },
    { key: 'mini-excavator', label: 'Mini Excavator' },
    { key: 'tractor', label: 'Tractor' },
    { key: 'boom-lift', label: 'Boom Lift' },
    { key: 'low-deadhead', label: 'Low Deadhead' },
    { key: 'high-rpm', label: 'High RPM' },
  ],
};

const SORTS: { key: LoadSortKey; label: string }[] = [
  { key: 'ai', label: 'AI Ranked' },
  { key: 'payout', label: 'Payout' },
  { key: 'rpm', label: 'RPM' },
  { key: 'deadhead', label: 'Deadhead' },
  { key: 'newest', label: 'Newest' },
];

function riskColor(level: string, palette: Palette = appearanceTokens('tactical').palette): string {
  return level === 'Low' ? palette.green : level === 'High' ? palette.red : palette.yellow;
}

function FreightFact({ label, value, t }: { label: string; value: string; t: (text: string) => string }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const loadCardStyles = loadCardStylesVariants[appearanceMode];
  return (
    <View style={loadCardStyles.freightFact}>
      <Text style={loadCardStyles.freightFactLabel}>{t(label).toUpperCase()}</Text>
      <Text style={loadCardStyles.freightFactValue} numberOfLines={1}>{value}</Text>
    </View>
  );
}

function LoadCard({ load, economics, onView, onAccept, accepting, t }: { load: DriverLoad; economics?: DriverLoadEconomics; onView: () => void; onAccept: () => void; accepting: boolean; t: (text: string) => string }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const loadCardStyles = loadCardStylesVariants[appearanceMode];
  const isHot = load.hotDemand;
  const isAiTop = load.aiConfidence >= 90;
  const isFreight = load.cargoType === 'freight' || load.cargoType === 'equipment';
  const fs = load.freightSummary;
  return (
    <Card style={{ borderColor: isHot ? `${palette.red}66` : isAiTop ? `${palette.cyan}66` : palette.line, borderWidth: isHot || isAiTop ? 1.4 : 1 }}>
      {isAiTop ? <ScanSweep tone="cyan" /> : null}
      <LinearGradient
        colors={isHot ? [palette.red, palette.yellow] : isAiTop ? [palette.cyan, palette.blue] : [palette.blue, palette.purple]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 0 }}
        style={loadCardStyles.accent}
      />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 30, fontWeight: '900', color: palette.ink, letterSpacing: -0.5 }}>${load.payout.toLocaleString()}</Text>
          <Text style={{ color: palette.muted, fontWeight: '700', marginTop: 2 }} numberOfLines={1}>
            {load.pickup.city}, {load.pickup.state} → {load.delivery.city}, {load.delivery.state}
          </Text>
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          <View style={[loadCardStyles.sourceChip, { backgroundColor: `${palette.green}18`, borderColor: `${palette.green}66` }]}>
            <LiveDot tone="green" size={6} />
            <Text style={{ color: palette.green, fontWeight: '900', fontSize: 11, letterSpacing: 0.4 }}>{t('LIVE')}</Text>
          </View>
          <Pill label={isFreight ? load.freightSummary?.equipmentRequired ?? 'Freight' : load.transportType} color={statusColors.enRoute} />
          {isHot ? (
            <View style={loadCardStyles.hotChip}>
              <Flame color={palette.red} size={11} />
              <Text style={{ color: readableAccent(appearanceMode, palette.red), fontWeight: '800', fontSize: 11, letterSpacing: 0.4 }}>{t('HIGH DEMAND')}</Text>
            </View>
          ) : null}
          {load.dealerPriority ? (
            <View style={[loadCardStyles.hotChip, { backgroundColor: `${palette.purple}15`, borderColor: `${palette.purple}55` }]}>
              <LiveDot tone="purple" size={6} />
              <Text style={{ color: readableAccent(appearanceMode, palette.purple), fontWeight: '800', fontSize: 11, letterSpacing: 0.4 }}>{t('DEALER PRIORITY')}</Text>
            </View>
          ) : null}
        </View>
      </View>

      {/* Mini route visualization */}
      <View style={loadCardStyles.routeRow}>
        <View style={[loadCardStyles.routeDot, { backgroundColor: palette.green }]} />
        <View style={loadCardStyles.routeLine}>
          <LinearGradient colors={[palette.green, palette.blue, palette.purple]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={StyleSheet.absoluteFill} />
        </View>
        <View style={[loadCardStyles.routeDot, { backgroundColor: palette.purple }]} />
      </View>

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 14 }}>
        <Stat label={t('Net est.')} value={economics ? "$" + economics.net.toFixed(2) : "—"} tone="green" />
        <Stat label={t('Fuel')} value={economics ? "$" + economics.fuel.toFixed(2) : "—"} tone="yellow" />
        <Stat label="RPM" value={`${load.rpm.toFixed(2)}`} tone="blue" />
      </View>
      <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '700', marginTop: 6 }}>
        {economics
          ? `${economics.isLiveFuelPrice ? t('Live fuel') : t('Estimated fuel')} · $${economics.pricePerGallon.toFixed(2)}/gal · ${economics.mpgUsed.toFixed(1)} ${t('MPG towing')}`
          : t('Fuel estimate unavailable until route distance is ready.')}
      </Text>

      {/* AI confidence */}
      <View style={loadCardStyles.aiRow}>
        <Brain color={palette.purple} size={14} />
        <Text style={loadCardStyles.aiLabel}>{t('AI CONFIDENCE')}</Text>
        <View style={loadCardStyles.confidenceBar}>
          <LinearGradient colors={[palette.purple, palette.cyan]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={[StyleSheet.absoluteFill, { width: `${load.aiConfidence}%` }]} />
        </View>
        <Text style={{ color: readableAccent(appearanceMode, palette.purple), fontWeight: '800', fontSize: 12 }}>{load.aiConfidence}%</Text>
      </View>

      <View style={{ marginTop: 12, gap: 6 }}>
        {isFreight && fs ? (
          <>
            <Text style={{ color: palette.ink, fontWeight: '800' }} numberOfLines={1}>{fs.commodity}</Text>
            <View style={loadCardStyles.freightGrid}>
              <FreightFact label="Weight" value={`${fs.weightLbs.toLocaleString()} lbs`} t={t} />
              <FreightFact label="Pieces" value={`${fs.pieceCount}`} t={t} />
              <FreightFact label="Pallets" value={fs.palletCount > 0 ? `${fs.palletCount}` : '—'} t={t} />
            </View>
            <Text style={{ color: palette.muted, fontWeight: '700' }} numberOfLines={1}>{t('Equipment:')} {fs.equipmentRequired}</Text>
          </>
        ) : (
          <Text style={{ color: palette.ink, fontWeight: '800' }} numberOfLines={1}>
            {load.vehicles.length} {t(load.vehicles.length === 1 ? 'vehicle' : 'vehicles')} • {load.trailer}
          </Text>
        )}
        <Text style={{ color: palette.muted, fontWeight: '700' }}>{load.cdl} • {load.miles > 0 ? `${load.distanceEstimated ? "~" : ""}${load.miles} mi` : t("Distance pending")} • {load.corridor}</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Wind color={riskColor(load.risk.level, palette)} size={13} />
          <Text style={{ color: riskColor(load.risk.level, palette), fontWeight: '900', fontSize: 12 }}>{t('Weather:')} {t(load.risk.label)}</Text>
        </View>
      </View>

      {/* Shipper payment deadline — visible before the driver taps Accept. */}
      <PaymentTermsBadge hours={load.paymentTermsHours} />

      <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
        <View style={{ flex: 1 }}><ActionButton label={t('View Details')} tone="black" onPress={onView} /></View>
        <View style={{ flex: 1 }}><ActionButton label={t(accepting ? 'Activating…' : 'Accept Load')} tone="blue" onPress={onAccept} /></View>
      </View>
    </Card>
  );
}

export default function LoadsScreen() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const CARGO_TAB_ACCENT = CARGO_TAB_ACCENTVariants[appearanceMode];
  const loadCardStyles = loadCardStylesVariants[appearanceMode];
  const styles = getUiStyles(appearanceMode);
  const router = useRouter();
  const { t } = useLanguage();
  const { page, hasMore, loadMore, filtered, diagnostics, marketplaceError, marketplaceLoading, marketplaceWindow, marketplaceWindowFull, expandMarketplaceWindow, marketplaceMaxWindow, isSecureMarketplaceEnabled, route, setRoute, search, setSearch, cargoFilter, setCargoFilter, filter, setFilter, sort, setSort, acceptLoad, accepting } = useDriverLoads();
  const economicsById = useDriverLoadEconomics(page);
  const [showSort, setShowSort] = useState<boolean>(false);

  // Switching cargo tabs resets the context-sensitive filter to 'All' so a
  // freight-only pill never lingers when browsing auto/equipment loads.
  const handleCargoTab = useCallback(
    (key: CargoFilterKey) => {
      setCargoFilter(key);
      setFilter('all');
    },
    [setCargoFilter, setFilter],
  );

  const handleAccept = useCallback(
    async (load: DriverLoad) => {
      try {
        const id = await acceptLoad(load);
        if (id) router.push(`/(tabs)/trips` as never);
      } catch (e) {
        Alert.alert(t('Accept failed'), e instanceof Error ? t(e.message) : t('The load could not be accepted.'));
      }
    },
    [acceptLoad, router, t],
  );

  const handleView = useCallback(
    (load: DriverLoad) => {
      router.push(`/load-details?id=${load.id}` as never);
    },
    [router],
  );

  const ListHeader = useMemo(
    () => (
      <View style={{ gap: 12 }}>
        <SectionTitle title={t('Smart Load Board')} action={`${filtered.length} ${t('live')}`} />
        {marketplaceError ? (
          <View style={loadCardStyles.marketplaceNotice}>
            <Text style={loadCardStyles.marketplaceNoticeTitle}>{t('Marketplace unavailable')}</Text>
            <Text style={loadCardStyles.marketplaceNoticeBody}>{marketplaceError}</Text>
          </View>
        ) : null}

        {/* Source diagnostics */}
        <View style={loadCardStyles.diagRow}>
          <View style={loadCardStyles.diagItem}>
            <LiveDot tone="green" size={6} />
            <Text style={loadCardStyles.diagValue}>{diagnostics.live}</Text>
            <Text style={loadCardStyles.diagLabel}>{t('LIVE')}</Text>
          </View>
          <View style={loadCardStyles.diagDivider} />
          <View style={loadCardStyles.diagItem}>
            <Text style={[loadCardStyles.diagValue, { color: palette.blue }]}>{diagnostics.auto}</Text>
            <Text style={loadCardStyles.diagLabel}>{t('AUTO')}</Text>
          </View>
          <View style={loadCardStyles.diagItem}>
            <Text style={[loadCardStyles.diagValue, { color: palette.cyan }]}>{diagnostics.freight}</Text>
            <Text style={loadCardStyles.diagLabel}>{t('FREIGHT')}</Text>
          </View>
          <View style={loadCardStyles.diagItem}>
            <Text style={[loadCardStyles.diagValue, { color: palette.purple }]}>{diagnostics.equipment}</Text>
            <Text style={loadCardStyles.diagLabel}>{t('EQUIP')}</Text>
          </View>
        </View>

        {/* Cargo tabs */}
        <View style={loadCardStyles.cargoRow}>
          {CARGO_TABS.map((c) => {
            const active = cargoFilter === c.key;
            const accent = CARGO_TAB_ACCENT[c.key];
            return (
              <Pressable
                key={c.key}
                onPress={() => handleCargoTab(c.key)}
                style={[
                  loadCardStyles.cargoTab,
                  active && { backgroundColor: accent, borderColor: accent, shadowColor: accent, shadowOffset: { width: 0, height: 0 }, shadowOpacity: 0.22, shadowRadius: 7, elevation: 3 },
                ]}
              >
                <Text style={[loadCardStyles.cargoTabText, active && { color: accentForeground(appearanceMode, accent) }]}>
                  {t(c.label)} • {diagnostics[c.key]}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <RouteSearchPanel route={route} onApply={setRoute} />
        {marketplaceWindowFull ? <View style={loadCardStyles.marketplaceNotice}>
          <Text style={loadCardStyles.marketplaceNoticeTitle}>{t('More listings may be available')}</Text>
          <Text style={loadCardStyles.marketplaceNoticeBody}>{t('Searching up to {count} live listings. Results may be incomplete.', { count: marketplaceWindow })}</Text>
          {marketplaceWindow < marketplaceMaxWindow ? <Pressable accessibilityRole="button" style={loadCardStyles.sortBtn} onPress={expandMarketplaceWindow} disabled={marketplaceLoading}>
            <Text style={{ color: palette.cyan, fontWeight: '900', fontSize: 13 }}>{t('Search more listings')}</Text>
          </Pressable> : <Text style={loadCardStyles.marketplaceNoticeBody}>{t('Search window limit reached.')}</Text>}
        </View> : null}

        {/* Keyword search */}
        <View style={loadCardStyles.searchWrap}>
          <Search color={palette.muted} size={16} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder={t('Search city, dealer, lane, load ID')}
            placeholderTextColor={palette.muted}
            style={loadCardStyles.searchInput}
            autoCapitalize="none"
            autoCorrect={false}
          />
          <Pressable onPress={() => setShowSort((v) => !v)} style={loadCardStyles.sortBtn}>
            <SlidersHorizontal color={palette.cyan} size={16} />
            <Text style={{ color: palette.cyan, fontWeight: '900', fontSize: 11, letterSpacing: 0.6 }}>{t(SORTS.find((s) => s.key === sort)?.label ?? '').toUpperCase()}</Text>
          </Pressable>
        </View>

        {showSort ? (
          <View style={loadCardStyles.sortRow}>
            {SORTS.map((s) => {
              const active = sort === s.key;
              return (
                <Pressable
                  key={s.key}
                  onPress={() => { setSort(s.key); setShowSort(false); }}
                  style={[loadCardStyles.chip, active && { backgroundColor: `${palette.cyan}22`, borderColor: palette.cyan }]}
                >
                  <Text style={[loadCardStyles.chipText, active && { color: palette.cyan }]}>{t(s.label)}</Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        {/* Context-sensitive filters */}
        <View style={loadCardStyles.filterRow}>
          {CARGO_FILTERS[cargoFilter as CargoFilterKey].map((f) => {
            const active = filter === f.key;
            return (
              <Pressable key={f.key} onPress={() => setFilter(f.key)} style={[loadCardStyles.chip, active && { backgroundColor: `${palette.blue}22`, borderColor: palette.blue }]}>
                <Text style={[loadCardStyles.chipText, active && { color: palette.blue }]}>{t(f.label)}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    ),
    [filtered.length, diagnostics, marketplaceError, marketplaceLoading, marketplaceWindow, marketplaceWindowFull, expandMarketplaceWindow, marketplaceMaxWindow, route, setRoute, search, setSearch, cargoFilter, handleCargoTab, filter, setFilter, sort, setSort, showSort, t],
  );

  return (
    <Screen>
      <FlatList
        data={page}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        ListHeaderComponent={ListHeader}
        renderItem={({ item }) => (
          <LoadCard
            load={item}
            economics={economicsById.get(item.id)}
            onView={() => handleView(item)}
            onAccept={() => handleAccept(item)}
            accepting={accepting === item.id}
            t={t}
          />
        )}
        onEndReachedThreshold={0.4}
        onEndReached={() => hasMore && loadMore()}
        ListFooterComponent={hasMore ? <View style={{ paddingVertical: 24, alignItems: 'center' }}><ActivityIndicator color={palette.cyan} /></View> : null}
        ListEmptyComponent={
          <Card>
            {marketplaceLoading ? <ActivityIndicator color={palette.cyan} /> : null}
            <Text style={{ color: palette.ink, fontWeight: '900' }}>
              {marketplaceLoading ? t('Loading secure marketplace…') : marketplaceError ? t('Marketplace unavailable') : hasRoute(route) ? t('No loads match this route.') : t('No available loads at this time.')}
            </Text>
            <Text style={styles.muted}>
              {marketplaceError ?? (hasRoute(route) && !marketplaceLoading ? t('Try another city or state, clear the route, or check your cargo and keyword filters.') : isSecureMarketplaceEnabled ? t('Published secure listings will appear here when available.') : t('No available loads at this time.'))}
            </Text>
          </Card>
        }
      />
    </Screen>
  );
}

const loadCardStylesVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return StyleSheet.create({
  accent: { position: 'absolute', top: 0, left: 0, right: 0, height: 3 },
  sourceChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, borderWidth: 1 },
  diagRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, backgroundColor: palette.glass, borderWidth: 1, borderColor: palette.hairline },
  diagItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  diagDivider: { width: 1, alignSelf: 'stretch', backgroundColor: palette.line },
  diagValue: { color: palette.ink, fontSize: 15, fontWeight: '900' },
  diagLabel: { color: palette.chromeMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.2 },
  hotChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, backgroundColor: `${palette.red}15`, borderWidth: 1, borderColor: `${palette.red}55` },
  routeRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 14 },
  routeDot: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: palette.white, shadowColor: palette.blue, shadowOpacity: 0.5, shadowRadius: 6 },
  routeLine: { flex: 1, height: 3, borderRadius: 2, overflow: 'hidden' },
  aiRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: palette.line },
  aiLabel: { color: readableAccent(appearanceMode, palette.purple), fontSize: 11, fontWeight: '800', letterSpacing: 0.4 },
  confidenceBar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: `${palette.purple}22`, overflow: 'hidden' },
  searchWrap: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, backgroundColor: palette.glass, borderWidth: 1, borderColor: palette.hairline },
  searchInput: { flex: 1, color: palette.ink, fontSize: 15, fontWeight: '700', paddingVertical: 4 },
  sortBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: palette.hairlineHot, backgroundColor: `${palette.cyan}10` },
  cargoRow: { flexDirection: 'row', gap: 6 },
  cargoTab: { flex: 1, alignItems: 'center', paddingVertical: 11, borderRadius: 12, borderWidth: 1, borderColor: palette.blueSoft, backgroundColor: palette.steel },
  cargoTabText: { color: palette.chromeMuted, fontSize: 12, fontWeight: '900', letterSpacing: 0.6 },
  freightGrid: { flexDirection: 'row', gap: 8, marginTop: 2 },
  freightFact: { flex: 1, paddingVertical: 6, paddingHorizontal: 8, borderRadius: 10, backgroundColor: palette.glass, borderWidth: 1, borderColor: palette.hairline },
  freightFactLabel: { color: palette.chromeMuted, fontSize: 11, fontWeight: '800', letterSpacing: 0.2 },
  freightFactValue: { color: palette.ink, fontSize: 13, fontWeight: '900', marginTop: 2 },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  sortRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: palette.hairline, backgroundColor: palette.glass },
  chipText: { color: palette.chromeMuted, fontSize: 12, fontWeight: '800', letterSpacing: 0.3 },
  marketplaceNotice: { padding: 12, borderRadius: 12, borderWidth: 1, borderColor: `${palette.yellow}66`, backgroundColor: `${palette.yellow}12` },
  marketplaceNoticeTitle: { color: palette.yellow, fontSize: 12, fontWeight: '900', letterSpacing: 0.5 },
  marketplaceNoticeBody: { color: palette.muted, fontSize: 12, fontWeight: '700', marginTop: 3 },
}); });
