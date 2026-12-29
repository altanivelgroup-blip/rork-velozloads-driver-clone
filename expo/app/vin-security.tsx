import { useLanguage } from '@/providers/language';
import { useAppearance } from '@/providers/appearance';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Animated, Modal, Pressable, ScrollView, View } from 'react-native';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { extractTextFromImage, isSupported as ocrSupported } from 'expo-text-extractor';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ActionButton, Card, Screen, getUiStyles } from '@/components/ui';
import { LocalizedText as Text } from '@/components/LocalizedText';

import { useEcosystem } from '@/providers/ecosystem';
import { useVinSecurity } from '@/providers/vinSecurity';
import { allVehiclesVerified, isCameraVerified, manifestVehicles, validVin, vinCandidatesFromOcr, vinFromBarcode, windshieldCrop } from '@/utils/vehicleVin';
import { captureOperationalImage, uploadOperationalAttachment } from '@/services/operationalUpload';
import { useAuth } from '@/providers/auth';

export default function VinSecurityScreen() {
  const { t } = useLanguage();
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = getUiStyles(appearanceMode);
  const router = useRouter();
  const params = useLocalSearchParams<{ shipmentId?: string; loadId?: string; vin?: string }>();
  const { shipments } = useEcosystem();
  const { user } = useAuth();
  const { recordVerification, reportSecurityEvent, verificationsForShipment } = useVinSecurity();
  const id = String(params.shipmentId ?? params.loadId ?? '');
  const shipment = shipments.find(s => s.id === id);
  const vehicles = useMemo(() => manifestVehicles(shipment), [shipment]);
  const records = verificationsForShipment(id);
  const [index, setIndex] = useState(() => Math.max(0, vehicles.findIndex(v => v.vin === params.vin)));
  const expected = vehicles[index]?.vin ?? '';
  const [permission, requestPermission] = useCameraPermissions();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [scanned, setScanned] = useState('');
  const [scanMode, setScanMode] = useState<'barcode' | 'windshield'>('barcode');
  const [scanMethod, setScanMethod] = useState<'camera-barcode' | 'camera-ocr'>('camera-barcode');
  const [capturedVinPhoto, setCapturedVinPhoto] = useState<ImagePicker.ImagePickerAsset | null>(null);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const cameraRef = useRef<CameraView>(null);
  const scanLock = useRef(false);
  const busyLock = useRef(false);
  const openCamera = async (mode: 'barcode' | 'windshield') => {
    if (!validVin(expected)) {
      Alert.alert(t("Check shipment VIN"), t("Dispatch must correct the VIN before pickup."));
      return;
    }
    try {
      const perm = permission?.granted ? permission : await requestPermission();
      if (!perm.granted) {
        Alert.alert(t("Camera required"), t("Enable camera permission in Settings to scan the vehicle VIN."));
        return;
      }
      setScanMode(mode);
      setCameraReady(false);
      setCapturedVinPhoto(null);
      setScanned('');
      scanLock.current = false;
      setCameraOpen(true);
    } catch {
      Alert.alert(t("Camera unavailable"), t("Check camera permissions and try again."));
    }
  };
  const onScan = (result: BarcodeScanningResult) => {
    if (scanLock.current) return;
    scanLock.current = true;
    setCameraOpen(false);
    const value = vinFromBarcode(result.data);
    if (!value) {
      setScanned('');
      void reportSecurityEvent({ shipmentId: id, kind: 'pickup-blocked', severity: 'attention',
        summary: 'Pickup evidence blocked: VIN barcode could not be validated.' });
      Alert.alert(t("VIN could not be validated"), t("Scan the barcode on the vehicle VIN label again. Contact dispatch if it remains unreadable."));
      return;
    }
    if (value !== expected) {
      setScanned('');
      void reportSecurityEvent({ shipmentId: id, kind: 'vin-mismatch', severity: 'critical',
        summary: 'Scanned vehicle VIN does not match the shipment manifest.' });
      void reportSecurityEvent({ shipmentId: id, kind: 'pickup-blocked', severity: 'attention',
        summary: 'Pickup evidence blocked: scanned VIN does not match the manifest.' });
      Alert.alert(t("VIN mismatch — stop pickup"), `Shipment VIN: ${expected}\nBarcode read: ${value}\nCheck both values with dispatch before pickup.`);
      return;
    }
    setScanMethod('camera-barcode');
    setCapturedVinPhoto(null);
    setScanned(value);
  };
  const captureWindshieldVin = async () => {
    if (scanLock.current || !cameraReady) return;
    if (!ocrSupported) {
      Alert.alert(t("Text scanning unavailable"), t("This device cannot read printed VIN text. Use the VIN barcode or try another device."));
      return;
    }
    scanLock.current = true;
    setReading(true);
    try {
      const picture = await cameraRef.current?.takePictureAsync({ quality: 0.9, exif: true });
      if (!picture?.uri) throw new Error('The camera did not capture an image. Try again.');
      // Read the guide region first. Fall back to the original photo if the
      // preview and captured image have different aspect ratios.
      let candidates: string[] = [];
      const crop = windshieldCrop(picture.width, picture.height);
      if (crop) {
        try {
          const region = await manipulateAsync(picture.uri, [{ crop }], { compress: 1, format: SaveFormat.JPEG });
          candidates = vinCandidatesFromOcr(await extractTextFromImage(region.uri));
        } catch {
          // The original image remains available for OCR.
        }
      }
      if (!candidates.includes(expected)) {
        const full = vinCandidatesFromOcr(await extractTextFromImage(picture.uri));
        candidates = [...new Set([...candidates, ...full])];
      }
      if (candidates.includes(expected)) {
        setCapturedVinPhoto({ uri: picture.uri, width: picture.width, height: picture.height, type: 'image',
          fileName: `vin-${expected}.jpg` });
        setScanMethod('camera-ocr');
        setScanned(expected);
        setCameraOpen(false);
        return;
      }
      if (candidates.length > 0) {
        void reportSecurityEvent({ shipmentId: id, kind: 'vin-mismatch', severity: 'critical',
          summary: 'Windshield VIN text does not match the shipment manifest.' });
        void reportSecurityEvent({ shipmentId: id, kind: 'pickup-blocked', severity: 'attention',
          summary: 'Pickup evidence blocked: windshield VIN does not match the manifest.' });
        setCameraOpen(false);
        Alert.alert(t("VIN mismatch — stop pickup"), `Shipment VIN: ${expected}\nText read: ${candidates.join(', ')}\nThe camera may have misread the text. Check the values and retry or contact dispatch.`);
        return;
      }
      scanLock.current = false;
      void reportSecurityEvent({ shipmentId: id, kind: 'pickup-blocked', severity: 'attention',
        summary: 'Pickup evidence blocked: windshield VIN could not be read.' });
      Alert.alert(t("VIN not clear"), t("Move closer, reduce glare, and center the full 17-character windshield VIN inside the guide box."));
    } catch (e) {
      scanLock.current = false;
      void reportSecurityEvent({ shipmentId: id, kind: 'pickup-blocked', severity: 'attention',
        summary: 'Pickup evidence blocked: windshield VIN scan failed.' });
      Alert.alert(t("Could not read VIN"), e instanceof Error ? e.message : t("Try again with the VIN centered in the guide box."));
    } finally {
      setReading(false);
    }
  };
  const save = async () => {
    if (busyLock.current || !user || !shipment || !validVin(expected) || scanned !== expected) return;
    busyLock.current = true;
    setBusy(true);
    try {
      let photoAsset = capturedVinPhoto;
      if (!photoAsset) {
        const photo = await captureOperationalImage({ allowLibraryFallback: false });
        if (photo.status === 'denied') throw new Error(photo.message);
        if (photo.status !== 'captured') return;
        photoAsset = photo.asset;
      }
      const attachment = await uploadOperationalAttachment(photoAsset, {
        kind: 'shipment', driverId: user.uid, shipmentId: id, slot: 'vin',
      });
      const saved = await recordVerification({ shipmentId: id, expectedVin: expected,
        scannedVin: scanned, scanMethod, photos: [attachment] });
      if (!saved || saved.status !== 'verified') throw new Error('VIN verification could not be saved to HQ. Retry.');
      setScanned('');
      setCapturedVinPhoto(null);
      const updated = [...records.filter(r => r.expectedVin !== expected), saved];
      if (allVehiclesVerified(vehicles, updated)) {
        await reportSecurityEvent({ shipmentId: id, kind: 'pickup-unblocked', severity: 'info',
          summary: 'Pickup VIN verification complete; pickup evidence is unblocked.' });
        router.replace({ pathname: '/evidence', params: { id, phase: 'pickup', vin: expected } } as never);
      } else {
        const next = vehicles.findIndex(v => !isCameraVerified(v.vin, updated));
        if (next >= 0) setIndex(next);
        Alert.alert(t("VIN saved"), t("Continue with the next vehicle on the manifest."));
      }
    } catch (e) {
      void reportSecurityEvent({ shipmentId: id, kind: 'pickup-blocked', severity: 'attention',
        summary: 'Pickup evidence blocked: VIN proof could not be saved.' });
      Alert.alert(t("Could not save VIN"), e instanceof Error ? e.message : t("Try again."));
    } finally {
      busyLock.current = false;
      setBusy(false);
    }
  };
  if (!shipment || !vehicles.length || new Set(vehicles.map(v => v.vin)).size !== vehicles.length) {
    return <Screen><Card><Text style={styles.muted}>Vehicle manifest missing or duplicated. Contact dispatch before pickup.</Text>
      <ActionButton label="Back" tone="black" onPress={() => router.back()} /></Card></Screen>;
  }
  return <Screen>
    <ScrollView contentContainerStyle={styles.content}>
      <Card>
        <Text style={{ color: palette.ink, fontSize: 22, fontWeight: '900' }}>Scan vehicle VIN</Text>
        <Text style={styles.muted}>Scan the barcode on the vehicle itself. A VIN photo is required after a match.</Text>
        <Text style={styles.muted}>Shipment {shipment.loadNumber ?? id}</Text>
      </Card>
      {vehicles.map((v, i) => <Pressable key={v.vin + i} disabled={busy} onPress={() => { setIndex(i); setScanned(''); }}>
        <Card style={{ borderColor: index === i ? palette.cyan : palette.hairline }}>
          <Text style={{ color: palette.ink, fontWeight: '800' }}>Vehicle {i + 1} · {v.year} {v.make} {v.model}</Text>
          <Text style={styles.muted}>{v.vin || 'VIN missing'} · {isCameraVerified(v.vin, records) ? 'Verified' : 'Scan required'}</Text>
        </Card>
      </Pressable>)}
      <ActionButton label="Scan VIN barcode" tone="blue" onPress={() => { void openCamera('barcode'); }} />
      <ActionButton label="Scan windshield VIN" tone="black" onPress={() => { void openCamera('windshield'); }} />
      {scanned ? <>
        <Text style={{ color: palette.green, fontWeight: '800' }}>VIN matches the manifest</Text>
        <ActionButton label={busy ? 'Saving…' : 'Capture VIN photo and save'} tone="blue" onPress={() => { if (!busy) void save(); }} />
      </> : null}
      {allVehiclesVerified(vehicles, records) ? <ActionButton label="Continue to pickup evidence" tone="blue"
        onPress={() => router.replace({ pathname: '/evidence', params: { id, phase: 'pickup', vin: expected } } as never)} /> : null}
      <ActionButton label="Back" tone="black" onPress={() => router.back()} />
    </ScrollView>
    <Modal visible={cameraOpen} animationType="slide" onRequestClose={() => { scanLock.current = true; setCameraOpen(false); }}>
      <View style={{ flex: 1, backgroundColor: '#000' }}>
        <View style={{ flex: 1 }}>
        {cameraOpen ? <CameraView ref={cameraRef} style={{ flex: 1 }} facing="back"
          onCameraReady={() => setCameraReady(true)}
          onMountError={() => {
            setCameraReady(false);
            setCameraOpen(false);
            Alert.alert(t("Camera unavailable"), t("Check camera permissions and try again."));
          }}
          barcodeScannerSettings={scanMode === 'barcode'
            ? { barcodeTypes: ['code39', 'code128', 'qr', 'datamatrix', 'pdf417'] }
            : undefined}
          onBarcodeScanned={scanMode === 'barcode' ? onScan : undefined} /> : null}
        <ScanGuide reading={reading && scanMode === 'windshield'} />
        </View>
        <View style={{ padding: 20, gap: 10 }}>
          <Text style={{ color: '#fff', textAlign: 'center' }}>
            {scanMode === 'barcode'
              ? 'Center the VIN barcode inside the guide box.'
              : 'Center the full 17-character VIN printed at the windshield inside the guide box.'}
          </Text>
          {scanMode === 'windshield' ? (reading ? <ActivityIndicator color={palette.cyan} /> : <ActionButton label="Capture and read windshield VIN" tone="blue" disabled={!cameraReady}
            onPress={() => { void captureWindshieldVin(); }} />) : null}
          <ActionButton label="Cancel scan" tone="black" onPress={() => { scanLock.current = true; setCameraOpen(false); }} />
        </View>
      </View>
    </Modal>
  </Screen>;
}


/** The moving line indicates photo processing, not continuous OCR. */
function ScanGuide({ reading }: { reading: boolean }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!reading) { progress.setValue(0); return; }
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(progress, { toValue: 1, duration: 900, useNativeDriver: false }),
      Animated.timing(progress, { toValue: 0, duration: 900, useNativeDriver: false }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [progress, reading]);
  return <View pointerEvents="none" style={{ position: 'absolute', top: '35%', left: '7%', width: '86%', height: '30%',
    borderWidth: 2, borderColor: palette.cyan, borderRadius: 14, overflow: 'hidden' }}>
    {reading ? <Animated.View style={{ position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: palette.cyan,
      top: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }} /> : null}
  </View>;
}
