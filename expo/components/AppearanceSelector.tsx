import React from 'react';
import { Pressable, View } from 'react-native';
import { useAppearance } from '@/providers/appearance';
import { appearanceModes, appearancePalette } from '@/constants/appearance';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useLanguage } from '@/providers/language';

const labels = { tactical: 'Tactical', 'classic-light': 'Classic Light', 'classic-dark': 'Classic Dark' } as const;
export function AppearanceSelector() {
  const { palette, mode, setMode, storageError } = useAppearance();
  const { t } = useLanguage();
  return <View style={{ gap: 10, padding: 14, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.glass, borderRadius: 16 }}>
    <Text style={{ color: palette.ink, fontSize: 16, fontWeight: '800' }}>Appearance</Text>
    <View accessibilityRole="radiogroup" accessibilityLabel={t('Appearance')} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {appearanceModes.map(option => {
        const preview = appearancePalette(option);
        return <Pressable key={option} accessibilityRole="radio" accessibilityState={{ selected: mode === option }} accessibilityLabel={t(labels[option])} onPress={() => setMode(option)} style={{ flexGrow: 1, minWidth: 90, padding: 10, gap: 7, minHeight: 72, borderRadius: 10, borderWidth: mode === option ? 2 : 1, borderColor: mode === option ? palette.cyan : palette.line }}>
          <View style={{ backgroundColor: preview.void, borderColor: preview.hairline, borderWidth: 1, height: 27, borderRadius: 5, flexDirection: 'row', padding: 5, gap: 4 }}>
            <View style={{ flex: 1, backgroundColor: preview.steel, borderColor: preview.line, borderWidth: 1, borderRadius: 3 }} />
            <View style={{ width: 20, backgroundColor: preview.blue, borderRadius: 3 }} />
          </View>
          <Text style={{ color: palette.ink, fontWeight: mode === option ? '900' : '600', fontSize: 12 }}>{labels[option]}</Text>
          {mode === option ? <Text style={{ fontSize: 10, color: palette.muted }}>Selected</Text> : null}
        </Pressable>;
      })}
    </View>
    {storageError ? <Text style={{ color: palette.red }}>Appearance could not be saved on this device.</Text> : null}
  </View>;
}
