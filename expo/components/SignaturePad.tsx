import React, { forwardRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, Platform, Pressable, View } from 'react-native';
import { NativeSignaturePad, type SignaturePadProps } from '@/components/NativeSignaturePad';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Svg, { Path } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import { Eraser, PenLine } from 'lucide-react-native';
import { palette } from '@/constants/theme';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { signatureStrokePath, type SignaturePoint } from '@/utils/signatureStroke';

/** Capture one pointer in the pad's local coordinate space. */
const FallbackSignaturePad = forwardRef<View, {
  onChange: (paths: string[], width: number, height: number) => void;
  height?: number;
  tone?: 'cyan' | 'green';
  onStrokeActiveChange?: (active: boolean) => void;
}>(function SignaturePad({ onChange, onStrokeActiveChange, height = 180, tone = 'cyan' }, ref) {
  const color = tone === 'green' ? palette.green : palette.cyan;
  const [paths, setPaths] = useState<string[]>([]);
  const [current, setCurrent] = useState<string>('');
  const sizeRef = useRef<{ w: number; h: number }>({ w: 0, h: height });
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height: measuredHeight } = event.nativeEvent.layout;
    sizeRef.current = { w: width, h: measuredHeight };
  }, []);
  const pointsRef = useRef<SignaturePoint[]>([]);
  const pointerRef = useRef<number | null>(null);
  const frameRef = useRef<number | null>(null);
  const pathsRef = useRef<string[]>([]);
  const changeRef = useRef(onChange);
  const activeRef = useRef(onStrokeActiveChange);
  changeRef.current = onChange;
  activeRef.current = onStrokeActiveChange;

  const cancelFrame = useCallback(() => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
  }, []);
  useEffect(() => () => cancelFrame(), [cancelFrame]);

  const appendPoint = useCallback((x: number, y: number) => {
    if (!pointsRef.current.length || !Number.isFinite(x) || !Number.isFinite(y)) return;
    const { w, h } = sizeRef.current;
    const point = { x: w > 0 ? Math.max(0, Math.min(w, x)) : x,
      y: h > 0 ? Math.max(0, Math.min(h, y)) : y };
    const last = pointsRef.current[pointsRef.current.length - 1];
    if (point.x === last.x && point.y === last.y) return;
    pointsRef.current.push(point);
  }, []);

  const scheduleDraw = useCallback(() => {
    if (frameRef.current !== null) return;
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = null;
      setCurrent(signatureStrokePath(pointsRef.current));
    });
  }, []);

  const finishStroke = useCallback(() => {
    if (pointerRef.current === null) return;
    pointerRef.current = null;
    cancelFrame();
    const finished = signatureStrokePath(pointsRef.current);
    pointsRef.current = [];
    setCurrent('');
    activeRef.current?.(false);
    if (!finished) return;
    const next = [...pathsRef.current, finished];
    pathsRef.current = next;
    setPaths(next);
    changeRef.current(next, sizeRef.current.w, sizeRef.current.h);
  }, [cancelFrame]);

  const gesture = useMemo(() => Gesture.Pan()
    .minDistance(0)
    .runOnJS(true)
    .shouldCancelWhenOutside(false)
    .onTouchesDown((event) => {
      if (pointerRef.current !== null) return;
      const touch = event.changedTouches[0];
      if (!touch || !Number.isFinite(touch.x) || !Number.isFinite(touch.y)) return;
      cancelFrame();
      pointerRef.current = touch.id;
      pointsRef.current = [{ x: touch.x, y: touch.y }];
      activeRef.current?.(true);
      setCurrent(signatureStrokePath(pointsRef.current));
    })
    .onTouchesMove((event) => {
      const touch = event.changedTouches.find((t) => t.id === pointerRef.current);
      if (!touch) return;
      appendPoint(touch.x, touch.y);
      scheduleDraw();
    })
    .onTouchesUp((event) => {
      const touch = event.changedTouches.find((t) => t.id === pointerRef.current);
      if (!touch) return;
      appendPoint(touch.x, touch.y);
      finishStroke();
    })
    .onFinalize(() => {
      // A cancelled gesture must not save an incomplete stroke.
      if (pointerRef.current === null) return;
      pointerRef.current = null;
      pointsRef.current = [];
      cancelFrame();
      setCurrent('');
      activeRef.current?.(false);
    }), [appendPoint, cancelFrame, finishStroke, scheduleDraw]);

  const clear = useCallback(() => {
    Haptics.selectionAsync().catch(() => {});
    cancelFrame();
    pointerRef.current = null;
    activeRef.current?.(false);
    pointsRef.current = [];
    pathsRef.current = [];
    setPaths([]);
    setCurrent('');
    changeRef.current([], sizeRef.current.w, sizeRef.current.h);
  }, [cancelFrame]);

  const empty = paths.length === 0 && !current;

  return (
    <View style={{ gap: 8 }}>
      <GestureDetector gesture={gesture}>
      <View
        ref={ref}
        collapsable={false}
        onLayout={onLayout}
        style={{
          height,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: empty ? palette.hairline : `${color}66`,
          backgroundColor: 'rgba(4,8,15,0.55)',
          overflow: 'hidden',
        }}
      >
        <View pointerEvents="none" style={{ position: 'absolute', inset: 0 }}>
        <Svg width="100%" height="100%">
          {paths.map((d, i) => (
            <Path key={i} d={d} stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          ))}
          {current ? (
            <Path d={current} stroke={color} strokeWidth={2.4} fill="none" strokeLinecap="round" strokeLinejoin="round" />
          ) : null}
        </Svg>
        </View>
        {empty ? (
          <View pointerEvents="none" style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 }}>
            <PenLine color={palette.chromeMuted} size={16} />
            <Text style={{ color: palette.chromeMuted, fontWeight: '800', fontSize: 12, letterSpacing: 0.4 }}>Sign here with your finger</Text>
          </View>
        ) : null}
        {/* baseline */}
        <View pointerEvents="none" style={{ position: 'absolute', left: 16, right: 16, bottom: 36, height: 1, backgroundColor: palette.hairline }} />
      </View>
      </GestureDetector>
      <Pressable
        onPress={clear}
        style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: 6, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: palette.hairline, opacity: pressed ? 0.7 : 1 })}
      >
        <Eraser color={palette.chromeMuted} size={13} />
        <Text style={{ color: palette.chromeMuted, fontWeight: '900', fontSize: 11, letterSpacing: 0.6 }}>CLEAR</Text>
      </Pressable>
    </View>
  );
});

export const SignaturePad = forwardRef<View, SignaturePadProps>(function SignaturePad(props, ref) {
  return Platform.OS === 'android'
    ? <NativeSignaturePad {...props} ref={ref} />
    : <FallbackSignaturePad {...props} ref={ref} />;
});

/**
 * Build a standalone SVG document from captured stroke paths. Used as the
 * reliable fallback signature artifact when PNG rasterization is unavailable.
 */
export function buildSignatureSvg(paths: string[], width: number, height: number, stroke = '#0B1A2B'): string {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const strokes = paths
    .map((d) => `<path d="${d}" stroke="${stroke}" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`)
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#FFFFFF"/>${strokes}</svg>`;
}
