import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, Keyboard, ScrollView, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '@/providers/language';
import { confirmedSigner, signaturePadHeight, signatureWideLayout, canSubmitSignature, type SigningPhase } from '@/utils/signingSession';
import * as Haptics from 'expo-haptics';
import { captureRef } from 'react-native-view-shot';
import { Check } from 'lucide-react-native';
import { ActionButton, Card, styles } from '@/components/ui';
import { SignaturePad, buildSignatureSvg } from '@/components/SignaturePad';
import { palette } from '@/constants/theme';
import { LocalizedText as Text } from '@/components/LocalizedText';

export type SignatureCapture = {
  type: 'dealer' | 'customer';
  signerName: string;
  paths: string[];
  width: number;
  height: number;
  svgMarkup: string;
  pngUri: string | null;
};

type Props = {
  phase: SigningPhase;
  contactSuggestion: string;
  freight?: boolean;
  onLandscapeChange: (landscape: boolean) => void;
  onClose: (result: 'saved' | 'cancelled') => void;
  onSave: (capture: SignatureCapture) => Promise<void>;
};

/** Single shared signing workflow. Persistence is injected by the caller:
 *  shipment evidence uploads normally; a test host can retain the artifact locally.
 *  Stay within the existing Android native capture view hierarchy. */
export function SignatureSession({ phase, contactSuggestion, freight = false, onLandscapeChange, onClose, onSave }: Props) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const [signerName, setSignerName] = useState<string>('');
  const [sigPaths, setSigPaths] = useState<string[]>([]);
  const [sigSize, setSigSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [savingSig, setSavingSig] = useState<boolean>(false);
  const [signatureStep, setSignatureStep] = useState<'identify' | 'sign'>('identify');
  const [manualSigner, setManualSigner] = useState(!contactSuggestion);
  const [padArea, setPadArea] = useState({ w: 0, h: 0 });
  const [padReady, setPadReady] = useState(false);
  const [padResized, setPadResized] = useState(false);
  const [strokeActive, setStrokeActive] = useState(false);
  const strokeActiveRef = useRef(false);
  const padAreaRef = useRef({ w: 0, h: 0 });
  const savingSigRef = useRef(false);
  const resizeWhileSavingRef = useRef<{ w: number; h: number } | null>(null);
  const clearDraft = useCallback(() => {
    setSigPaths([]);
    setSigSize({ w: 0, h: 0 });
    setStrokeActive(false);
    strokeActiveRef.current = false;
    setPadReady(false);
    setPadArea({ w: 0, h: 0 });
    padAreaRef.current = { w: 0, h: 0 };
    setPadResized(false);
    resizeWhileSavingRef.current = null;
  }, []);
  const closeSignature = useCallback(() => {
    if (savingSigRef.current) return;
    Keyboard.dismiss();
    clearDraft();
    setSignerName('');
    onClose('cancelled');
  }, [clearDraft, onClose]);
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeSignature();
      return true;
    });
    return () => subscription.remove();
  }, [closeSignature]);
  // Mount the existing signature view only after the orientation/layout has
  // settled. If the viewport changes afterwards, discard only unsaved ink
  // rather than saving a clipped or mis-scaled signature.
  useEffect(() => {
    if (signatureStep !== 'sign' || !signaturePadHeight(padArea.h) || !padArea.w) return;
    const timer = setTimeout(() => setPadReady(true), 300);
    return () => clearTimeout(timer);
  }, [signatureStep, padArea.w, padArea.h]);
  const onPadLayout = useCallback((event: import('react-native').LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    const next = { w: Math.floor(width), h: Math.floor(height) };
    const prev = padAreaRef.current;
    if (Math.abs(next.w - prev.w) <= 1 && Math.abs(next.h - prev.h) <= 1) return;
    if (savingSigRef.current) { resizeWhileSavingRef.current = next; return; }
    if (sigPaths.length || strokeActiveRef.current) setPadResized(true);
    setPadReady(false);
    setSigPaths([]);
    setSigSize({ w: 0, h: 0 });
    strokeActiveRef.current = false;
    setStrokeActive(false);
    padAreaRef.current = next;
    setPadArea(next);
  }, [sigPaths.length]);
  const startSigning = useCallback((name: string) => {
    const confirmed = confirmedSigner(name, true);
    if (!confirmed) {
      Alert.alert(t('Name required'), t('Enter the signer name.'));
      return;
    }
    Keyboard.dismiss();
    clearDraft();
    setSignerName(confirmed);
    setSignatureStep('sign');
    onLandscapeChange(true);
  }, [clearDraft, t, onLandscapeChange]);
  const sigCanvasRef = useRef<View>(null);

  const onSaveSignature = useCallback(async () => {
    if (savingSigRef.current || strokeActiveRef.current || !padReady) return;
    if (sigPaths.length === 0 || sigSize.w <= 0 || sigSize.h <= 0) {
      Alert.alert('Signature required', 'Capture the signature on the pad first.');
      return;
    }
    if (!confirmedSigner(signerName, signatureStep === 'sign')) {
      Alert.alert('Name required', `Enter the ${phase === 'pickup' ? 'dealer' : 'customer'} name.`);
      return;
    }
    if (!canSubmitSignature({ name: signerName, confirmed: signatureStep === 'sign', paths: sigPaths,
      width: sigSize.w, height: sigSize.h, active: strokeActiveRef.current, ready: padReady, saving: savingSigRef.current })) return;
    resizeWhileSavingRef.current = null;
    savingSigRef.current = true;
    setSavingSig(true);
    let saved = false;
    try {
      // Try to rasterize the signature to a PNG (works in release/dev builds).
      // Fall back to vector SVG markup when capture is unavailable (e.g. Expo Go).
      let pngUri: string | null = null;
      try {
        if (sigCanvasRef.current) {
          pngUri = await captureRef(sigCanvasRef, { format: 'png', quality: 0.9, result: 'tmpfile' });
        }
      } catch (capErr) {
        console.log('[evidence] signature rasterize unavailable, using SVG fallback', capErr);
      }
      // A concurrent resize can invalidate the raster snapshot. The vector
      // remains stable because it uses the completed paths and their old size.
      if (resizeWhileSavingRef.current) pngUri = null;
      await onSave({
        type: phase === 'pickup' ? 'dealer' : 'customer',
        signerName: signerName.trim(),
        paths: sigPaths,
        width: sigSize.w,
        height: sigSize.h,
        svgMarkup: buildSignatureSvg(sigPaths, sigSize.w, sigSize.h),
        pngUri,
      });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      saved = true;
    } catch (e) {
      const resized = resizeWhileSavingRef.current;
      if (resized) {
        clearDraft();
        padAreaRef.current = resized;
        setPadArea(resized);
        setPadResized(true);
      }
      Alert.alert('Could not save', e instanceof Error ? e.message : 'Try again.');
    } finally {
      resizeWhileSavingRef.current = null;
      savingSigRef.current = false;
      setSavingSig(false);
    }
    if (saved) onClose('saved');
  }, [sigPaths, signerName, sigSize, onSave, phase, signatureStep, padReady, clearDraft, onClose]);


  const wideSigning = signatureWideLayout(window.width, window.height);
  const signatureTitle = phase === 'pickup' ? 'Dealer Signature' : 'Customer Signature';
  const canSaveSignature = canSubmitSignature({ name: signerName, confirmed: signatureStep === 'sign', paths: sigPaths,
    width: sigSize.w, height: sigSize.h, active: strokeActive, ready: padReady, saving: savingSig });
  return (
    <View accessibilityViewIsModal style={[StyleSheet.absoluteFillObject, {
        zIndex: 100, elevation: 20, backgroundColor: palette.abyss,
        paddingTop: Math.max(insets.top, 10), paddingBottom: Math.max(insets.bottom, 10),
        paddingLeft: Math.max(insets.left, 12), paddingRight: Math.max(insets.right, 12), gap: 8,
      }]}>
        <View style={{ paddingRight: 120, minHeight: 40, justifyContent: 'center' }}>
          <Text style={{ color: palette.ink, fontWeight: '900', fontSize: 20 }}>{signatureTitle}</Text>
          {signatureStep === 'sign' ? <Text numberOfLines={1} style={[styles.muted, { fontSize: 12, lineHeight: 16, color: padResized ? palette.yellow : palette.chromeMuted }]}>{padResized ? t('Signing area changed. Please sign again.') : signerName}</Text> : null}
        </View>
        {signatureStep === 'identify' ? (
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', gap: 14, width: '100%', maxWidth: 520, alignSelf: 'center' }}
            keyboardShouldPersistTaps="handled">
            {contactSuggestion && !manualSigner ? <>
              <Text style={styles.muted}>Confirm the person signing.</Text>
              <Card>
                <Text style={{ color: palette.blue, fontSize: 12, fontWeight: '800' }}>Shipment contact</Text>
                <Text style={{ color: palette.ink, fontSize: 22, fontWeight: '900', marginTop: 6 }}>{contactSuggestion}</Text>
              </Card>
              <ActionButton label="Confirm name & sign" tone="blue" icon={Check} onPress={() => startSigning(contactSuggestion)} />
              <ActionButton label="Different signer" tone="black" onPress={() => { setManualSigner(true); setSignerName(''); }} />
            </> : <>
              <Text style={styles.muted}>Enter the actual signer's name.</Text>
              <TextInput value={signerName} onChangeText={setSignerName} returnKeyType="done"
                onSubmitEditing={() => startSigning(signerName)} disableFullscreenUI
                placeholder={t(freight ? 'Representative name' : phase === 'pickup' ? 'Dealer representative name' : 'Customer name')}
                placeholderTextColor={palette.chromeMuted}
                style={{ color: palette.ink, fontWeight: '800', fontSize: 16, paddingHorizontal: 14, paddingVertical: 12,
                  borderRadius: 12, borderWidth: 1, borderColor: palette.hairline, backgroundColor: 'rgba(4,8,15,0.5)' }} />
              <ActionButton label="Continue to signature" tone="blue" icon={Check} disabled={signerName.trim().length < 2}
                onPress={() => startSigning(signerName)} />
              {contactSuggestion ? <ActionButton label="Use shipment contact" tone="black" onPress={() => { Keyboard.dismiss(); setManualSigner(false); }} /> : null}
            </>}
            <ActionButton label="Cancel" tone="black" onPress={closeSignature} />
          </ScrollView>
        ) : (
          <>
            <View style={{ flex: 1, flexDirection: wideSigning ? 'row' : 'column', gap: 10, minHeight: 0 }}>
              <View style={{ flex: 1, minWidth: 0, minHeight: 0 }} onLayout={onPadLayout}
                pointerEvents={savingSig ? 'none' : 'auto'}>
                {padReady && signaturePadHeight(padArea.h) > 0 ? <SignaturePad
                  key={padArea.w + 'x' + padArea.h}
                  ref={sigCanvasRef} height={signaturePadHeight(padArea.h)} tone={phase === 'pickup' ? 'cyan' : 'green'}
                  onStrokeActiveChange={(active) => { strokeActiveRef.current = active; setStrokeActive(active); }}
                  onChange={(paths, w, h) => { setSigPaths(paths); setSigSize({ w, h }); if (paths.length) setPadResized(false); }} />
                  : <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
                    <Text style={styles.muted}>{padArea.h && !signaturePadHeight(padArea.h) ? 'Expand the signing area to continue.' : 'Preparing signature pad…'}</Text>
                  </View>}
              </View>
              <View style={{ width: wideSigning ? 166 : undefined, flexDirection: wideSigning ? 'column' : 'row', gap: 8, justifyContent: 'center' }}>
                <View style={{ flex: wideSigning ? 0 : 2 }}><ActionButton label={savingSig ? 'Saving…' : 'Save Signature'} tone="blue" icon={Check}
                  disabled={!canSaveSignature} onPress={onSaveSignature} /></View>
                <View style={{ flex: wideSigning ? 0 : 1 }}><ActionButton label="Cancel" tone="black" disabled={savingSig} onPress={closeSignature} /></View>
              </View>
            </View>
          </>
        )}
      </View>
  );
}
