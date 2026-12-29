import { useAppearance } from '@/providers/appearance';
import React, { useEffect, useMemo, useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { ActionButton, Card } from '@/components/ui';
import { LocalizedText as Text } from '@/components/LocalizedText';

import { isProductionFlaggedShipment } from '@/providers/ecosystem';
import { useLanguage } from '@/providers/language';
import { getFirebaseFirestore } from '@/services/firebase';
import { getStoredLoadMiles } from '@/utils/earnings';
import { summarizeMileage } from '@/utils/mileageHistory';

export default function MileageHistoryCard({ driverId }: { driverId: string }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const { language, t } = useLanguage();
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth();
  const [year, setYear] = useState(currentYear);
  const [attempt, setAttempt] = useState(0);
  const [history, setHistory] = useState<ReturnType<typeof summarizeMileage> | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [exportError, setExportError] = useState(false);

  useEffect(() => {
    setLoadError(false);
    const shipments = query(collection(getFirebaseFirestore(), 'shipments'), where('driverId', '==', driverId));
    return onSnapshot(
      shipments,
      (snapshot) => {
        setLoadError(false);
        const rows = snapshot.docs
          .map((doc) => ({ ...doc.data(), shipmentId: doc.id }))
          .filter((row) => !isProductionFlaggedShipment(row));
        setHistory(summarizeMileage(rows, (row) => getStoredLoadMiles({
          miles: row.miles,
          distanceMiles: row.distanceMiles,
          pricing: row.pricing,
        })));
      },
      () => {
        setHistory(null);
        setLoadError(true);
      },
    );
  }, [driverId, attempt]);

  const locale = language === 'es' ? 'es-US' : 'en-US';
  const formatMiles = (miles: number) => t('{count} mi', {
    count: miles.toLocaleString(locale, { maximumFractionDigits: 2 }),
  });
  const months = useMemo(() => {
    const count = year === currentYear ? currentMonth + 1 : 12;
    return Array.from({ length: count }, (_, month) => (
      history?.months.find((entry) => entry.year === year && entry.month === month)
      ?? { year, month, miles: 0, loads: 0, missingMiles: 0 }
    ));
  }, [history, year, currentYear, currentMonth]);
  const years = Array.from(new Set([currentYear, ...(history?.months.map((entry) => entry.year) ?? [])]))
    .sort((a, b) => b - a);
  const yearIndex = years.indexOf(year);
  const currentMiles = history?.months.find((month) => month.year === currentYear && month.month === currentMonth)?.miles ?? 0;
  const total = months.reduce((sum, month) => sum + month.miles, 0);
  const missingMiles = months.reduce((sum, month) => sum + month.missingMiles, 0);

  async function exportMileage(): Promise<void> {
    setExportError(false);
    const csv = [
      'month,completed_load_miles,completed_loads,loads_missing_miles',
      ...months.map((month) => `${year}-${String(month.month + 1).padStart(2, '0')},${month.miles.toFixed(2)},${month.loads},${month.missingMiles}`),
    ].join('\n');
    try {
      if (Platform.OS === 'web') {
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `velozloads-mileage-${year}.csv`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else {
        await Share.share({ message: csv, title: t('Completed Load Miles') });
      }
    } catch {
      setExportError(true);
    }
  }

  return (
    <Card>
      <View style={{ gap: 10 }}>
        <Text style={{ color: palette.chrome, fontSize: 18, fontWeight: '900' }}>Completed Load Miles</Text>
        <Text style={{ color: palette.chromeMuted }}>Saved load mileage grouped by delivery date.</Text>
        {loadError && <ActionButton label={t('Retry mileage history')} onPress={() => setAttempt((value) => value + 1)} />}
        {!history && <Text style={{ color: palette.chromeMuted }}>{t(loadError ? 'Mileage history could not load.' : 'Loading mileage history…')}</Text>}
        {history && (
          <>
            <Text style={{ color: palette.cyan, fontWeight: '900' }}>{t('This month')} · {formatMiles(currentMiles)}</Text>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              {yearIndex < years.length - 1 && <ActionButton label={t('Previous year')} onPress={() => setYear(years[yearIndex + 1])} />}
              <Text style={{ color: palette.chrome, fontWeight: '900' }}>{year} · {formatMiles(total)}</Text>
              {yearIndex > 0 && <ActionButton label={t('Next year')} onPress={() => setYear(years[yearIndex - 1])} />}
            </View>
            {months.slice().reverse().map((month) => (
              <View key={month.month} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                <Text style={{ color: palette.chromeMuted }}>{new Date(year, month.month, 1).toLocaleDateString(locale, { month: 'long' })}</Text>
                <Text style={{ color: palette.chrome }}>{formatMiles(month.miles)}</Text>
              </View>
            ))}
            {missingMiles > 0 && <Text style={{ color: palette.chromeMuted }}>{t('Completed loads without saved miles this year: {count}', { count: missingMiles })}</Text>}
            {history.missingDates > 0 && <Text style={{ color: palette.chromeMuted }}>{t('Completed loads excluded because the delivery date is missing: {count}', { count: history.missingDates })}</Text>}
            <ActionButton label={t(Platform.OS === 'web' ? 'Export CSV' : 'Share CSV text')} onPress={() => void exportMileage()} />
            {exportError && <Text style={{ color: palette.chromeMuted }}>Mileage export failed.</Text>}
          </>
        )}
      </View>
    </Card>
  );
}
