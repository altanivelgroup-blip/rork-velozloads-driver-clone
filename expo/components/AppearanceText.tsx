import React from 'react';
import { Text as NativeText, type TextProps } from 'react-native';
import { useAppearance } from '@/providers/appearance';

/** Native text default without intercepting React Native's global renderer. */
export function AppearanceText({ style, ...props }: TextProps) {
  const { palette } = useAppearance();
  return <NativeText {...props} style={[{ color: palette.ink }, style]} />;
}
