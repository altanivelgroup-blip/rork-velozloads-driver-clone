import { useAppearance } from '@/providers/appearance';
import React from 'react';
import { Pressable, View } from 'react-native';
import { AppearanceText as Text } from '@/components/AppearanceText';

import { useLanguage } from '@/providers/language';

export function LanguageSelector() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const { language, setLanguage, t } = useLanguage();

  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={t('Language')} style={{ flexDirection: 'row', alignSelf: 'flex-start', gap: 8 }}>
      {(['en', 'es'] as const).map((option) => {
        const selected = language === option;
        return (
          <Pressable
            key={option}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={option === 'en' ? 'English' : 'Español'}
            onPress={() => setLanguage(option)}
            style={{
              minHeight: 40,
              justifyContent: 'center',
              paddingHorizontal: 16,
              borderRadius: 20,
              borderWidth: 1,
              borderColor: selected ? palette.cyan : palette.line,
              backgroundColor: selected ? `${palette.cyan}24` : palette.glass,
            }}
          >
            <Text style={{ color: selected ? palette.cyan : palette.ink, fontWeight: '900' }}>
              {option === 'en' ? 'English' : 'Español'}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
