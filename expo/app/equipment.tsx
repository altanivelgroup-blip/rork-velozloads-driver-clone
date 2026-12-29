import { useLanguage } from '@/providers/language';
import { useAppearance } from '@/providers/appearance';
import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { LocalizedText as Text } from '@/components/LocalizedText';

import { useEquipmentInventory } from '@/providers/equipmentInventory';
import { useEcosystem } from '@/providers/ecosystem';
import { TRAILER_TYPES, capacityLimit, isAutoTrailer, validateUnit, type EquipmentUnit, type TrailerType } from '@/utils/equipmentInventory';

function newUnit(kind: 'truck' | 'trailer'): EquipmentUnit {
  return { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 10), kind,
    unitNumber: '', make: '', model: '', vin: '', plate: '',
    ...(kind === 'trailer' ? { trailerType: 'Auto Open' as const, carCapacity: 1 } : {}) };
}

export default function EquipmentScreen() {
  const { t } = useLanguage();
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const router = useRouter();
  const { inventory, error, saveUnit, removeUnit } = useEquipmentInventory();
  const { equipmentTruckProfile, equipmentTrailerProfile } = useEcosystem();
  const [draft, setDraft] = useState<EquipmentUnit | null>(null);
  const [busy, setBusy] = useState(false);
  function patch(value: Partial<EquipmentUnit>) { setDraft(current => current ? { ...current, ...value } : null); }
  async function save() {
    if (!draft || busy) return;
    const { carCapacity, ...rest } = draft;
    const unit: EquipmentUnit = { ...rest, ...(draft.kind === 'trailer' && isAutoTrailer(draft.trailerType) ? { carCapacity } : {}), unitNumber: draft.unitNumber.trim(), make: draft.make.trim(),
      model: draft.model.trim(), vin: draft.vin.trim().toUpperCase(), plate: draft.plate.trim().toUpperCase() };
    const issue = validateUnit(unit);
    if (issue) { Alert.alert(t("Check equipment"), t(issue)); return; }
    setBusy(true);
    try { await saveUnit(unit); setDraft(null); }
    catch (e) { Alert.alert(t("Could not save"), e instanceof Error ? e.message : t("Try again.")); }
    finally { setBusy(false); }
  }
  function remove(id: string) {
    Alert.alert(t("Remove equipment?"), t("This removes the unit from this inventory."), [
      { text: t("Cancel"), style: 'cancel' },
      { text: t("Remove"), style: 'destructive', onPress: async () => {
        try { await removeUnit(id); } catch (e) { Alert.alert(t("Could not remove"), e instanceof Error ? e.message : t("Try again.")); }
      } },
    ]);
  }
  function importLegacy(kind: 'truck' | 'trailer') {
    const source = (kind === 'truck' ? equipmentTruckProfile : equipmentTrailerProfile) as unknown as Record<string, unknown> | null;
    if (!source) return;
    const text = (value: unknown) => typeof value === 'string' ? value : '';
    const unit = newUnit(kind);
    setDraft({ ...unit, unitNumber: text(source.unitNumber), make: text(source.make) || text(source.truckMake),
      model: text(source.model) || text(source.truckModel), vin: text(source.vin).toUpperCase(),
      plate: text(source.plate).toUpperCase(),
      ...(kind === 'trailer' ? { trailerType: 'Other' as const } : {}) });
  }
  const button = (label: string, action: () => void, selected = false, disabled = false) => (
    <Pressable disabled={disabled} onPress={action} style={{ padding: 10, borderRadius: 10, borderWidth: 1,
      borderColor: selected ? palette.cyan : palette.hairline, backgroundColor: selected ? palette.blueSoft : palette.steel,
      opacity: disabled ? 0.5 : 1 }}>
      <Text style={{ color: palette.ink, fontWeight: '800' }}>{label}</Text>
    </Pressable>
  );
  return <ScrollView style={{ flex: 1, backgroundColor: palette.void }} keyboardShouldPersistTaps="handled"
    contentContainerStyle={{ padding: 20, gap: 14 }}>
    <Text style={{ fontSize: 23, fontWeight: '900', color: palette.ink }}>Equipment inventory</Text>
    {error ? <Text style={{ color: palette.red }}>{error}</Text> : null}
    {draft ? <>
      <Text style={{ color: palette.ink, fontSize: 18, fontWeight: '900' }}>{t(draft.kind === 'truck' ? 'Truck details' : 'Trailer details')}</Text>
      {(['unitNumber', 'make', 'model', 'vin', 'plate'] as const).map((field, i) => <View key={field} style={{ gap: 4 }}>
        <Text style={{ color: palette.muted }}>{['Unit number or name', 'Make', 'Model', 'VIN (optional)', 'Plate (optional)'][i]}</Text>
        <TextInput value={draft[field]} autoCapitalize={field === 'vin' || field === 'plate' ? 'characters' : 'words'}
          onChangeText={value => patch({ [field]: value })} style={{ color: palette.ink, backgroundColor: palette.steel,
            borderWidth: 1, borderColor: palette.hairline, borderRadius: 10, padding: 12 }} />
      </View>)}
      {draft.kind === 'trailer' ? <>
        <Text style={{ color: palette.ink, fontWeight: '800' }}>Trailer type</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {TRAILER_TYPES.map(type => <React.Fragment key={type}>{button(type, () => patch({
            trailerType: type as TrailerType, carCapacity: isAutoTrailer(type) ? 1 : undefined,
          }), draft.trailerType === type)}</React.Fragment>)}
        </View>
        {isAutoTrailer(draft.trailerType) ? <>
          <Text style={{ color: palette.ink, fontWeight: '800' }}>Car capacity</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {Array.from({ length: capacityLimit(draft.trailerType) }, (_, i) => i + 1).map(n =>
              <React.Fragment key={n}>{button(String(n), () => patch({ carCapacity: n }), draft.carCapacity === n)}</React.Fragment>)}
          </View>
        </> : null}
      </> : null}
      {button(busy ? 'Saving…' : 'Save unit', save, true, busy)}
      {button('Cancel', () => setDraft(null), false, busy)}
    </> : <>
      {(['truck', 'trailer'] as const).map(kind => <View key={kind} style={{ gap: 10 }}>
        <Text style={{ color: palette.ink, fontSize: 18, fontWeight: '900' }}>{kind === 'truck' ? 'Trucks' : 'Trailers'}</Text>
        {(kind === 'truck' ? inventory?.trucks : inventory?.trailers)?.map(unit => <View key={unit.id}
          style={{ padding: 12, gap: 8, borderWidth: 1, borderColor: palette.hairline, borderRadius: 12 }}>
          <Text style={{ color: palette.ink, fontWeight: '900' }}>{unit.unitNumber} · {unit.make} {unit.model}</Text>
          {kind === 'trailer' ? <Text style={{ color: palette.muted }}>{unit.trailerType}{unit.carCapacity ? ' · ' + t('{count} cars', { count: unit.carCapacity }) : ''}</Text> : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {button('Edit', () => setDraft({ ...unit }))}
            {button('Remove', () => remove(unit.id))}
          </View>
        </View>)}
        {button(kind === 'truck' ? 'Add truck' : 'Add trailer', () => setDraft(newUnit(kind)), true, !inventory)}
        {(kind === 'truck' ? equipmentTruckProfile : equipmentTrailerProfile) ? button(kind === 'truck' ? 'Copy existing truck profile' : 'Copy existing trailer profile', () => importLegacy(kind), false, !inventory) : null}
      </View>)}
      {button('Back to profile', () => router.back())}
    </>}
  </ScrollView>;
}
