import { useLanguage } from '@/providers/language';
import { useAppearance } from '@/providers/appearance';
import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, View } from 'react-native';
import { Camera, CheckCircle2, FileText, PenLine } from 'lucide-react-native';
import { ActionButton, Card, Pill, Screen, SectionTitle, getUiStyles } from '@/components/ui';

import { LocalizedText as Text } from '@/components/LocalizedText';
import { useEcosystem } from '@/providers/ecosystem';

type Slot = 'pickup' | 'delivery' | 'vin' | 'damage' | 'bol' | 'pod';

type SlotRow = { label: string; slot: Slot };

const PICKUP_ROWS: SlotRow[] = [
  { label: 'Front photo', slot: 'pickup' },
  { label: 'Rear photo', slot: 'pickup' },
  { label: 'Driver side', slot: 'pickup' },
  { label: 'Passenger side', slot: 'pickup' },
  { label: 'VIN photo', slot: 'vin' },
  { label: 'Damage photos', slot: 'damage' },
];

const DELIVERY_ROWS: SlotRow[] = [
  { label: 'Final condition photo', slot: 'delivery' },
  { label: 'Signature capture', slot: 'pod' },
  { label: 'Damage notes', slot: 'damage' },
  { label: 'Digital BOL PDF', slot: 'bol' },
];

export default function BolScreen() {
  const { t } = useLanguage();
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = getUiStyles(appearanceMode);
  const { activeShipment, uploadShipmentEvidence } = useEcosystem();
  const [uploaded, setUploaded] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const handleUpload = async (key: string, slot: Slot) => {
    if (!activeShipment) {
      Alert.alert(t("No active shipment"), t("Uploads will sync to the dealer portal once HQ assigns a shipment."));
      return;
    }
    setBusy(key);
    try {
      const result = await uploadShipmentEvidence(activeShipment.id, slot);
      if (result) {
        setUploaded((prev) => ({ ...prev, [key]: true }));
      }
    } catch (e) {
      Alert.alert(t("Upload failed"), e instanceof Error ? e.message : t("Could not sync evidence."));
    } finally {
      setBusy(null);
    }
  };

  const renderGroup = (title: string, rows: SlotRow[]) => (
    <Card key={title}>
      <Text style={{ fontSize: 19, fontWeight: '900', marginBottom: 10 }}>{title}</Text>
      {rows.map((row) => {
        const key = `${title}:${row.label}`;
        const done = uploaded[key];
        return (
          <Pressable
            key={key}
            onPress={() => handleUpload(key, row.slot)}
            style={{ flexDirection: 'row', gap: 12, paddingVertical: 9, alignItems: 'center' }}
          >
            {done ? <CheckCircle2 color={palette.green} size={20} /> : <Camera color={palette.blue} size={20} />}
            <Text style={{ flex: 1, fontWeight: '800' }}>{row.label}</Text>
            <Text style={[styles.muted, { color: done ? palette.green : busy === key ? palette.muted : palette.blue }]}>
              {done ? 'Synced' : busy === key ? 'Uploading…' : 'Upload'}
            </Text>
          </Pressable>
        );
      })}
    </Card>
  );

  return (
    <Screen>
      <ScrollView contentContainerStyle={[styles.content, styles.centered]}>
        <SectionTitle title="BOL & Photo System" action={activeShipment ? 'Live • dealer portal synced' : 'Awaiting assignment'} />
        <Card>
          <Pill label={activeShipment?.bolStatus === 'uploaded' ? 'BOL Synced' : 'Awaiting BOL'} color={activeShipment?.bolStatus === 'uploaded' ? statusColors.delivered : statusColors.attention} />
          <Text style={{ fontSize: 22, fontWeight: '900', marginTop: 12 }}>
            {activeShipment ? `${activeShipment.origin?.city ?? '—'} → ${activeShipment.destination?.city ?? '—'}` : 'No active shipment'}
          </Text>
          <Text style={styles.muted}>Every upload streams through the shared OperationalUpload pipeline with attachment intelligence.</Text>
        </Card>
        {renderGroup('Pickup Photos', PICKUP_ROWS)}
        {renderGroup('Delivery Proof', DELIVERY_ROWS)}
        <Card>
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <PenLine color={palette.blue} />
            <View style={{ flex: 1 }}>
              <Text style={{ fontWeight: '900', fontSize: 18 }}>Signature & PDF</Text>
              <Text style={styles.muted}>Digital BOL signoff and PDF export prepared for the ecosystem document service.</Text>
            </View>
          </View>
        </Card>
        <ActionButton
          label="Upload BOL Document"
          icon={FileText}
          tone="black"
          onPress={() => handleUpload('Delivery Proof:Digital BOL PDF', 'bol')}
        />
      </ScrollView>
    </Screen>
  );
}
