import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants } from '@/constants/appearance';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, Pressable, StyleSheet, Text as NativeText, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { ArrowDownUp, Bookmark, LocateFixed, MapPin, Search, X } from 'lucide-react-native';

import { LocalizedText as Text } from '@/components/LocalizedText';
import { useAuth } from '@/providers/auth';
import { useLanguage } from '@/providers/language';
import { addSavedRoute, cleanRoute, EMPTY_ROUTE, hasRoute, normalizeState, parseSavedRoutes, reverseRoute, routeKey, validRoute, type RouteSearch } from '@/utils/routeSearch';

const PREFIX = 'velozloads.savedRouteSearches.v1.';
type Props = { route: RouteSearch; onApply: (route: RouteSearch) => void };
type SavedState = { uid: string; routes: RouteSearch[]; ready: boolean };
export function RouteSearchPanel({ route, onApply }: Props) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const css = cssVariants[appearanceMode];
  const { t } = useLanguage();
  const { user } = useAuth();
  const uid = user?.uid ?? '';
  const [draft, setDraft] = useState<RouteSearch>(route);
  const [saved, setSaved] = useState<SavedState>({ uid: '', routes: [], ready: false });
  const [message, setMessage] = useState('');
  const [locating, setLocating] = useState(false);
  const locationAttempt = useRef(0);
  const savedRoutes = saved.uid === uid ? saved.routes : [];
  const ready = !!uid && saved.uid === uid && saved.ready;

  useEffect(() => {
    setDraft(route);
    setMessage('');
    locationAttempt.current++;
    setLocating(false);
  }, [route, uid]);
  useEffect(() => () => { locationAttempt.current++; }, []);
  useEffect(() => {
    let cancelled = false;
    setSaved({ uid, routes: [], ready: false });
    if (uid) {
      AsyncStorage.getItem(PREFIX + uid).then(raw => {
        if (cancelled) return;
        let parsed: unknown = [];
        try { parsed = raw ? JSON.parse(raw) : []; } catch { /* reset malformed preference data */ }
        setSaved({ uid, routes: parseSavedRoutes(parsed), ready: true });
      }).catch(() => {
        if (!cancelled) {
          setSaved({ uid, routes: [], ready: false });
          setMessage('Saved searches could not be loaded.');
        }
      });
    }
    return () => { cancelled = true; };
  }, [uid]);
  const persist = useCallback((routes: RouteSearch[]) => {
    if (!uid || !ready) return;
    setSaved({ uid, routes, ready: true });
    AsyncStorage.setItem(PREFIX + uid, JSON.stringify(routes)).catch(() => setMessage('Saved searches could not be saved.'));
  }, [uid, ready]);

  const update = (key: keyof RouteSearch, value: string) => {
    if (key === 'pickup') { locationAttempt.current++; setLocating(false); }
    setDraft(previous => ({ ...previous, [key]: value }));
    setMessage('');
  };
  const apply = (value: RouteSearch) => {
    const clean = cleanRoute(value);
    if (!validRoute(clean)) {
      setMessage('Use a city, a state, or City, ST (example: Las Vegas, NV).');
      return false;
    }
    locationAttempt.current++;
    setLocating(false);
    setDraft(clean);
    setMessage('');
    onApply(clean);
    Keyboard.dismiss();
    return true;
  };
  const locate = async () => {
    if (Platform.OS === 'web') {
      setMessage('Enter your pickup city or state manually on web.');
      return;
    }
    const attempt = ++locationAttempt.current;
    setLocating(true);
    setMessage('');
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (attempt !== locationAttempt.current) return;
      if (!permission.granted) { setMessage('Location permission unavailable. Enter your pickup manually.'); return; }
      const result = await Promise.race([
        (async () => {
          const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
          return Location.reverseGeocodeAsync({ latitude: position.coords.latitude, longitude: position.coords.longitude });
        })(),
        new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('timeout')), 20000); }),
      ]);
      if (attempt !== locationAttempt.current) return;
      const place = result[0];
      const state = normalizeState(place?.region);
      const city = place?.city?.trim();
      if (!state) { setMessage('Could not resolve your city or state. Enter pickup manually.'); return; }
      const value = city ? city + ', ' + state : state;
      setDraft(previous => ({ ...previous, pickup: value }));
      setMessage('Pickup location filled. Tap Search Loads to apply.');
    } catch {
      if (attempt === locationAttempt.current) setMessage('Could not resolve your city or state. Enter pickup manually.');
    } finally {
      if (timer) clearTimeout(timer);
      if (attempt === locationAttempt.current) setLocating(false);
    }
  };
  return (
    <View style={css.panel}>
      <View style={css.heading}>
        <MapPin size={17} color={palette.cyan} />
        <Text style={css.title}>{t('Search by route')}</Text>
        {hasRoute(route) ? <Pressable accessibilityRole="button" onPress={() => apply(EMPTY_ROUTE)} hitSlop={8}><Text style={css.link}>{t('Clear route')}</Text></Pressable> : null}
      </View>
      <Text style={css.label}>{t('Pickup city or state')}</Text>
      <View style={css.inputRow}>
        <TextInput accessibilityLabel={t('Pickup city or state')} style={css.input} value={draft.pickup} onChangeText={v => update('pickup', v)}
          placeholder={t('Any pickup · e.g. Wildomar, CA')} placeholderTextColor={palette.muted} autoCorrect={false} maxLength={100} returnKeyType="search" onSubmitEditing={() => apply(draft)} />
        <Pressable accessibilityRole="button" accessibilityLabel={t('Use my location')} onPress={locate} disabled={locating} style={css.location}>
          {locating ? <ActivityIndicator size="small" color={palette.cyan} /> : <LocateFixed size={20} color={palette.cyan} />}
        </Pressable>
      </View>
      <Pressable accessibilityRole="button" style={css.swap} onPress={() => apply(reverseRoute(draft))}>
        <ArrowDownUp size={14} color={palette.cyan} /><Text style={css.link}>{t('Reverse route')}</Text>
      </Pressable>
      <Text style={css.label}>{t('Delivery city or state')}</Text>
      <View style={css.inputRow}>
        <TextInput accessibilityLabel={t('Delivery city or state')} style={css.input} value={draft.delivery} onChangeText={v => update('delivery', v)}
          placeholder={t('Any delivery · e.g. Nevada')} placeholderTextColor={palette.muted} autoCorrect={false} maxLength={100} returnKeyType="search" onSubmitEditing={() => apply(draft)} />
      </View>
      <View style={css.actions}>
        <Pressable accessibilityRole="button" style={css.primary} onPress={() => apply(draft)}>
          <Search size={16} color={palette.onAccent} /><Text style={css.primaryText}>{t('Search Loads')}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" disabled={!ready || !hasRoute(draft)} style={[css.secondary, (!ready || !hasRoute(draft)) && { opacity: 0.45 }]} onPress={() => { if (apply(draft)) persist(addSavedRoute(savedRoutes, draft)); }}>
          <Bookmark size={15} color={palette.cyan} /><Text style={css.link}>{t('Save search')}</Text>
        </Pressable>
      </View>
      {hasRoute(route) ? <NativeText style={css.active}>{t('Showing route')}: {route.pickup || t('Any pickup')} → {route.delivery || t('Any delivery')}</NativeText> : null}
      {message ? <Text accessibilityLiveRegion="polite" style={css.notice}>{t(message)}</Text> : null}
      {!!savedRoutes.length && <>
        <Text style={css.label}>{t('Saved searches')}</Text>
        <View style={css.savedList}>{savedRoutes.map(item => (
          <View key={routeKey(item)} style={[css.savedRow, routeKey(item) === routeKey(route) && { borderColor: palette.cyan }]}>
            <Pressable accessibilityRole="button" onPress={() => apply(item)} style={css.savedApply}>
              <NativeText style={css.savedText}>{item.pickup || t('Any pickup')} → {item.delivery || t('Any delivery')}</NativeText>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel={t('Remove saved search')} onPress={() => persist(savedRoutes.filter(r => routeKey(r) !== routeKey(item)))} style={css.remove}>
              <X size={16} color={palette.muted} />
            </Pressable>
          </View>
        ))}</View>
      </>}
    </View>
  );
}
const cssVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return StyleSheet.create({
  panel: { padding: 13, gap: 8, backgroundColor: palette.glass, borderWidth: 1, borderColor: palette.hairline, borderRadius: 16 },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  title: { color: palette.chrome, fontSize: 16, fontWeight: '800', flex: 1 },
  label: { color: palette.chromeMuted, fontSize: 13, fontWeight: '800' },
  inputRow: { minHeight: 45, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: palette.hairline, borderRadius: 10, backgroundColor: palette.void },
  input: { flex: 1, minWidth: 0, paddingHorizontal: 10, paddingVertical: 9, color: palette.ink, fontSize: 16, fontWeight: '600' },
  location: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  swap: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: 5, minHeight: 30 },
  actions: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  primary: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, backgroundColor: palette.blue, borderRadius: 10, paddingHorizontal: 10 },
  primaryText: { color: palette.onAccent, fontSize: 14, fontWeight: '800' },
  secondary: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 1, borderColor: palette.hairlineHot, borderRadius: 10, paddingHorizontal: 10 },
  link: { color: palette.cyan, fontSize: 13, fontWeight: '800' },
  active: { color: palette.cyan, fontSize: 13, fontWeight: '700' },
  notice: { color: palette.chromeMuted, fontSize: 13 },
  savedList: { gap: 5 },
  savedRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: palette.hairline, borderRadius: 10 },
  savedApply: { flex: 1, padding: 10, minHeight: 40, justifyContent: 'center' },
  savedText: { color: palette.chrome, fontSize: 13, fontWeight: '700' },
  remove: { padding: 11 },
}); });
