import React from 'react';
import { Text as NativeText, type TextProps } from 'react-native';
import { useAppearance } from '@/providers/appearance';
import { useLanguage } from '@/providers/language';

export function LocalizedText({ children, ...props }: TextProps) {
  const { t } = useLanguage();
  const { palette } = useAppearance();
  const translatedChildren = React.Children.map(children, (child) =>
    typeof child === 'string' ? t(child) : child,
  );

  return <NativeText {...props} style={[{ color: palette.ink }, props.style]}>{translatedChildren}</NativeText>;
}
