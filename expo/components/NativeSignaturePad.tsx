import React, { forwardRef, useCallback, useRef, useState } from 'react';
import { NativeSyntheticEvent, Pressable, StyleSheet, View } from 'react-native';
import { requireNativeViewManager } from 'expo-modules-core';
import * as Haptics from 'expo-haptics';
import { Eraser, PenLine } from 'lucide-react-native';
import { palette } from '@/constants/theme';
import { LocalizedText as Text } from '@/components/LocalizedText';

type StrokeEvent = NativeSyntheticEvent<{ path: string; width: number; height: number }>;
type NativeProps = {
  tone: 'cyan' | 'green';
  style?: object;
  onStrokeStarted: () => void;
  onStrokeFinished: (event: StrokeEvent) => void;
  onStrokeCancelled: () => void;
};

export type SignaturePadProps = {
  onChange: (paths: string[], width: number, height: number) => void;
  height?: number;
  tone?: 'cyan' | 'green';
  onStrokeActiveChange?: (active: boolean) => void;
};

// Loaded only on Android, in builds that include the local native module.
export const NativeSignaturePad = forwardRef<View, SignaturePadProps>(function NativeSignaturePad(
  { onChange, onStrokeActiveChange, height = 180, tone = 'cyan' }, ref
) {
  const [NativeView] = useState(() => requireNativeViewManager<NativeProps>('VelozSignature'));
  const [generation, setGeneration] = useState(0);
  const [hasInk, setHasInk] = useState(false);
  const paths = useRef<string[]>([]);
  const color = tone === 'green' ? palette.green : palette.cyan;
  const clear = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    paths.current = [];
    setHasInk(false);
    setGeneration(n => n + 1);
    onStrokeActiveChange?.(false);
    onChange([], 0, height);
  }, [height, onChange, onStrokeActiveChange]);

  return (
    <View style={{ gap: 8 }}>
      <View ref={ref} collapsable={false} style={{
        height, borderRadius: 16, borderWidth: 1,
        borderColor: hasInk ? palette.hairlineHot : palette.hairline,
        backgroundColor: 'rgba(4,8,15,0.55)', overflow: 'hidden',
      }}>
        <View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, bottom: 36, height: 1, backgroundColor: palette.hairline }} />
        {!hasInk ? <View pointerEvents="none" style={StyleSheet.absoluteFillObject}>
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }}>
            <PenLine color={palette.chromeMuted} size={16} />
            <Text style={{ color: palette.chromeMuted, fontWeight: '800', fontSize: 12 }}>Sign here with your finger</Text>
          </View>
        </View> : null}
        <NativeView key={generation} tone={tone} style={StyleSheet.absoluteFillObject}
          onStrokeStarted={() => { setHasInk(true); onStrokeActiveChange?.(true); }}
          onStrokeFinished={({ nativeEvent }) => {
            if (!nativeEvent.path) return;
            const next = [...paths.current, nativeEvent.path];
            paths.current = next;
            setHasInk(true);
            onStrokeActiveChange?.(false);
            onChange(next, nativeEvent.width, nativeEvent.height);
          }}
          onStrokeCancelled={() => {
            setHasInk(paths.current.length > 0);
            onStrokeActiveChange?.(false);
          }}
        />
      </View>
      <Pressable onPress={clear} style={{ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: palette.hairline }}>
        <Eraser color={palette.chromeMuted} size={13} />
        <Text style={{ color: palette.chromeMuted, fontWeight: '900', fontSize: 11 }}>CLEAR</Text>
      </Pressable>
    </View>
  );
});
