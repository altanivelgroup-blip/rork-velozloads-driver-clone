import { useLanguage } from '@/providers/language';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  Vibration,
  View,
} from 'react-native';
import {
  CameraView,
  BarcodeScanningResult,
  useCameraPermissions,
  BarcodeType,
} from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { Flashlight, FlashlightOff, X as XIcon, Check, TriangleAlert, Delete } from 'lucide-react-native';
import { palette } from '@/constants/theme';
import {
  EquipmentType,
  checkDedupe,
  getInspectionDate,
  buildLogId,
  DedupeResult,
} from '@/services/dedupeEngine';

/* ---------- types ---------- */

export type ScanStep = 'truck' | 'trailer' | 'both_done';

export type ScanResult = {
  equipmentType: EquipmentType;
  vin: string;
  logId: string;
};

export type ScannerViewProps = {
  /** Current scan target — which equipment type is being scanned now. */
  scanTarget: EquipmentType;
  /** Called when a truck is successfully scanned. */
  onTruckScanned: (result: ScanResult) => void;
  /** Called when a trailer is successfully scanned. */
  onTrailerScanned: (result: ScanResult) => void;
  /** Called when the driver taps the back/close button. */
  onClose: () => void;
  /** Assigned truck VIN (for dedupe context). */
  truckVin?: string;
  /** Assigned truck ID. */
  truckId?: string;
  /** Assigned trailer VIN. */
  trailerVin?: string;
  /** Assigned trailer ID. */
  trailerId?: string;
  /** Driver ID for dedupe engine. */
  driverId?: string;
};

/** All barcode types relevant to equipment labels in logistics. */
const SCAN_BARCODE_TYPES: BarcodeType[] = [
  'qr',
  'code128',
  'code39',
  'ean13',
  'ean8',
  'pdf417',
  'datamatrix',
  'codabar',
  'code93',
  'itf14',
  'upc_a',
  'upc_e',
];

const SCREEN_W = Dimensions.get('window').width;

/* ---------- sub-components ---------- */

/** Corner bracket targeting guide that pulses while scanning. */
function ScanTargetingGuide({ locked }: { locked: boolean }) {
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 1200,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
        Animated.timing(pulse, {
          toValue: 0,
          duration: 1200,
          easing: Easing.inOut(Easing.sin),
          useNativeDriver: true,
        }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [pulse]);

  const opacity = pulse.interpolate({
    inputRange: [0, 1],
    outputRange: [0.35, 0.75],
  });

  const color = locked ? palette.green : palette.cyanGlow;
  const bracketSize = 32;
  const boxSize = SCREEN_W * 0.65;

  return (
    <View style={styles.targetingOverlay} pointerEvents="none">
      <Animated.View style={[styles.targetingBox, { width: boxSize, height: boxSize * 0.7, borderColor: color, opacity }]}>
        {/* Top-left bracket */}
        <View style={[styles.bracketTL, { borderColor: color }]} />
        {/* Top-right bracket */}
        <View style={[styles.bracketTR, { borderColor: color }]} />
        {/* Bottom-left bracket */}
        <View style={[styles.bracketBL, { borderColor: color }]} />
        {/* Bottom-right bracket */}
        <View style={[styles.bracketBR, { borderColor: color }]} />
      </Animated.View>
    </View>
  );
}

/** Full-screen success overlay with animated checkmark. */
function ScanSuccessOverlay({
  equipmentType,
  vin,
  onDismiss,
}: {
  equipmentType: EquipmentType;
  vin: string;
  onDismiss: () => void;
}) {
  const scale = useRef(new Animated.Value(0.3)).current;
  const opacity = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scale, { toValue: 1, damping: 12, stiffness: 180, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 1, duration: 250, useNativeDriver: true }),
    ]).start();

    const timer = setTimeout(onDismiss, 2000);
    return () => clearTimeout(timer);
  }, [scale, opacity, onDismiss]);

  const label = equipmentType === 'truck' ? 'Truck scanned' : 'Trailer scanned';

  return (
    <Animated.View style={[styles.successOverlay, { opacity }]}>
      <Animated.View style={{ transform: [{ scale }], alignItems: 'center', gap: 16 }}>
        <View style={styles.checkmarkCircle}>
          <Check color={palette.green} size={48} strokeWidth={3} />
        </View>
        <Text style={styles.successTitle}>{label}</Text>
        <Text style={styles.successVin}>{vin}</Text>
      </Animated.View>
    </Animated.View>
  );
}

/** Soft bottom-sheet modal shown when a duplicate scan is detected. */
function DedupeModal({
  visible,
  vin,
  status,
  onViewExisting,
  onDismiss,
}: {
  visible: boolean;
  vin: string;
  status: string;
  onViewExisting: () => void;
  onDismiss: () => void;
}) {
  const { t } = useLanguage();
  const slideAnim = useRef(new Animated.Value(300)).current;

  useEffect(() => {
    if (visible) {
      Animated.spring(slideAnim, { toValue: 0, damping: 18, stiffness: 200, useNativeDriver: true }).start();
    } else {
      slideAnim.setValue(300);
    }
  }, [visible, slideAnim]);

  if (!visible) return null;

  const last6 = vin.length >= 6 ? vin.slice(-6) : vin;

  return (
    <Modal transparent visible={visible} animationType="none" onRequestClose={onDismiss}>
      <Pressable style={styles.modalBackdrop} onPress={onDismiss}>
        <Animated.View
          style={[styles.dedupeModal, { transform: [{ translateY: slideAnim }] }]}
          onStartShouldSetResponder={() => true}
        >
          <View style={styles.dedupeHandle} />
          <View style={styles.dedupeIconRow}>
            <TriangleAlert color={palette.amber} size={28} />
          </View>
          <Text style={styles.dedupeTitle}>{t("Already logged today")}</Text>
          <Text style={styles.dedupeBody}>
            {last6 !== vin ? `VIN …${last6}` : `VIN ${vin}`} {t("is already logged for today's pre-trip.")}</Text>
          <Text style={styles.dedupeStatus}>{t("Status:")} {status === 'complete' ? t("Completed") : status === 'in_progress' ? t("In Progress") : t("Pending")}
          </Text>
          <Pressable
            style={({ pressed }) => [styles.dedupePrimaryBtn, pressed && { opacity: 0.7 }]}
            onPress={onViewExisting}
          >
            <Text style={styles.dedupePrimaryText}>
              {status === 'complete' ? t("View completed inspection") : t("View existing inspection")}
            </Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.dedupeSecondaryBtn, pressed && { opacity: 0.6 }]}
            onPress={onDismiss}
          >
            <Text style={styles.dedupeSecondaryText}>{t("Scan different equipment")}</Text>
          </Pressable>
        </Animated.View>
      </Pressable>
    </Modal>
  );
}

/** Numeric keypad for manual VIN entry (last 4 digits). */
function VinKeypad({
  visible,
  onDigit,
  onBackspace,
  onClose,
  value,
}: {
  visible: boolean;
  onDigit: (d: string) => void;
  onBackspace: () => void;
  onClose: () => void;
  value: string;
}) {
  const { t } = useLanguage();
  if (!visible) return null;

  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', '⌫'];

  return (
    <View style={styles.keypadContainer}>
      <View style={styles.keypadHeader}>
        <Text style={styles.keypadTitle}>{t("Enter last 4 digits of VIN")}</Text>
        <Pressable onPress={onClose} hitSlop={12}>
          <XIcon color={palette.chromeMuted} size={22} />
        </Pressable>
      </View>
      <View style={styles.keypadDisplay}>
        <Text style={styles.keypadValue}>
          {value || '····'}
        </Text>
      </View>
      <View style={styles.keypadGrid}>
        {digits.map((d, i) => {
          if (d === '') return <View key={`empty-${i}`} style={styles.keypadKey} />;
          if (d === '⌫') {
            return (
              <Pressable
                key="backspace"
                style={({ pressed }) => [styles.keypadKey, styles.keypadKeyBackspace, pressed && { opacity: 0.5 }]}
                onPress={onBackspace}
                onLongPress={() => {
                  // Rapid clear on long press
                  for (let j = 0; j < value.length; j++) {
                    onBackspace();
                  }
                }}
              >
                <Delete color={palette.chrome} size={24} />
              </Pressable>
            );
          }
          return (
            <Pressable
              key={d}
              style={({ pressed }) => [styles.keypadKey, pressed && { opacity: 0.5 }]}
              onPress={() => onDigit(d)}
            >
              <Text style={styles.keypadDigit}>{d}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Permission blocked state shown when camera access is denied. */
function CameraPermissionBlocked({
  onRequestPermission,
  onManualEntry,
}: {
  onRequestPermission: () => void;
  onManualEntry: () => void;
}) {
  const { t } = useLanguage();
  return (
    <View style={styles.permissionBlocked}>
      <View style={styles.permissionIconCircle}>
        <XIcon color={palette.red} size={36} />
      </View>
      <Text style={styles.permissionTitle}>{t("Camera access required")}</Text>
      <Text style={styles.permissionBody}>{t("VelozLoads needs camera access to scan equipment barcodes and QR codes.")}</Text>
      <Pressable
        style={({ pressed }) => [styles.permissionPrimaryBtn, pressed && { opacity: 0.7 }]}
        onPress={onRequestPermission}
      >
        <Text style={styles.permissionPrimaryText}>{t("Open Settings")}</Text>
      </Pressable>
      <Pressable
        style={({ pressed }) => [styles.permissionSecondaryBtn, pressed && { opacity: 0.6 }]}
        onPress={onManualEntry}
      >
        <Text style={styles.permissionSecondaryText}>{t("Enter VIN manually")}</Text>
      </Pressable>
    </View>
  );
}

/* ---------- main component ---------- */

export default function ScannerView({
  scanTarget,
  onTruckScanned,
  onTrailerScanned,
  onClose,
  truckVin,
  truckId,
  trailerVin,
  trailerId,
  driverId,
}: ScannerViewProps) {
  const { t } = useLanguage();
  const [permission, requestPermission] = useCameraPermissions();
  const [torchOn, setTorchOn] = useState(false);
  const [showSuccess, setShowSuccess] = useState(false);
  const [scannedVin, setScannedVin] = useState('');
  const [scannedType, setScannedType] = useState<EquipmentType>('truck');
  const [manualVin, setManualVin] = useState('');
  const [showKeypad, setShowKeypad] = useState(false);
  const [dedupeVisible, setDedupeVisible] = useState(false);
  const [dedupeStatus, setDedupeStatus] = useState<string>('');
  const [dedupeVin, setDedupeVin] = useState('');
  const [dedupeViewCb, setDedupeViewCb] = useState<(() => void) | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const scanLocked = useRef(false);

  // Derived IDs — fall back to synthetic IDs based on VIN when props not provided
  const effectiveTruckId = useMemo(() => truckId ?? 'truck_pending', [truckId]);
  const effectiveTrailerId = useMemo(() => trailerId ?? 'trailer_pending', [trailerId]);
  const effectiveTruckVin = useMemo(() => truckVin ?? 'UNKNOWN_TRUCK', [truckVin]);
  const effectiveTrailerVin = useMemo(() => trailerVin ?? 'UNKNOWN_TRAILER', [trailerVin]);
  const effectiveDriverId = useMemo(() => driverId ?? 'driver_unknown', [driverId]);

  /* ---------- core scan handler ---------- */

  const handleScan = useCallback(
    async (vin: string, forType: EquipmentType) => {
      if (scanLocked.current) return;
      scanLocked.current = true;

      try {
        // Haptic feedback for scan detected
        try {
          await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        } catch {
          // Haptics may fail on some devices; non-critical
        }

        // Run dedupe check
        const result: DedupeResult = await checkDedupe({
          driverId: effectiveDriverId,
          truckId: effectiveTruckId,
          truckVin: effectiveTruckVin,
          trailerId: effectiveTrailerId,
          trailerVin: effectiveTrailerVin,
          scannedVin: vin,
          equipmentType: forType,
        });

        if (result.action === 'blocked') {
          setErrorMsg('Equipment not recognized — VIN not found');
          setTimeout(() => setErrorMsg(null), 4000);
          scanLocked.current = false;
          return;
        }

        if (result.action === 'redirect') {
          setDedupeVin(vin);
          setDedupeStatus(result.status);
          setDedupeViewCb(() => () => {
            // In production, navigate to existing inspection
            setDedupeVisible(false);
            scanLocked.current = false;
          });
          setDedupeVisible(true);
          scanLocked.current = false;
          return;
        }

        // Proceed — show success and emit result
        setScannedVin(vin);
        setScannedType(forType);
        setShowSuccess(true);

        const scanResult = { equipmentType: forType, vin, logId: result.logId };
        if (forType === 'truck') {
          onTruckScanned(scanResult);
        } else {
          onTrailerScanned(scanResult);
        }
      } catch (e) {
        console.log('[ScannerView] dedupe check failed', e);
        setErrorMsg('Scan processing failed — try again');
        setTimeout(() => setErrorMsg(null), 3000);
      } finally {
        // Unlock after success overlay dismisses
        if (showSuccess) {
          setTimeout(() => {
            scanLocked.current = false;
          }, 2500);
        }
      }
    },
    [
      effectiveDriverId,
      effectiveTruckId,
      effectiveTruckVin,
      effectiveTrailerId,
      effectiveTrailerVin,
      onTruckScanned,
      onTrailerScanned,
      showSuccess,
    ],
  );

  /* ---------- barcode callback ---------- */

  const onBarcodeScanned = useCallback(
    (result: BarcodeScanningResult) => {
      if (scanLocked.current || dedupeVisible) return;
      const vin = result.data.trim().toUpperCase();
      // Basic validation: VINs and equipment codes are alphanumeric
      if (!vin || vin.length < 4) return;
      handleScan(vin, scanTarget);
    },
    [scanTarget, handleScan, dedupeVisible],
  );

  /* ---------- manual VIN submit ---------- */

  const handleManualSubmit = useCallback(() => {
    if (manualVin.length < 4) {
      setErrorMsg('Enter at least 4 digits of the VIN');
      setTimeout(() => setErrorMsg(null), 3000);
      return;
    }
    setShowKeypad(false);
    handleScan(manualVin, scanTarget);
    setManualVin('');
  }, [manualVin, scanTarget, handleScan]);

  /* ---------- permission state ---------- */

  // Permission still loading
  if (!permission) {
    return (
      <View style={styles.container}>
        <View style={styles.navBar}>
          <Pressable onPress={onClose} hitSlop={12} style={styles.navBackBtn}>
            <XIcon color={palette.chrome} size={24} />
          </Pressable>
          <Text style={styles.navTitle}>{t("Scanner")}</Text>
          <View style={{ width: 48 }} />
        </View>
        <View style={styles.loadingContainer}>
          <Text style={styles.loadingText}>{t("Checking camera access…")}</Text>
        </View>
      </View>
    );
  }

  // Permission denied
  if (!permission.granted) {
    return (
      <View style={styles.container}>
        <View style={styles.navBar}>
          <Pressable onPress={onClose} hitSlop={12} style={styles.navBackBtn}>
            <XIcon color={palette.chrome} size={24} />
          </Pressable>
          <Text style={styles.navTitle}>{t("Scanner")}</Text>
          <View style={{ width: 48 }} />
        </View>
        <CameraPermissionBlocked
          onRequestPermission={requestPermission}
          onManualEntry={() => setShowKeypad(true)}
        />
      </View>
    );
  }

  /* ---------- main scanner UI ---------- */

  return (
    <View style={styles.container}>
      {/* Camera feed — fills entire screen behind everything */}
      <CameraView
        style={styles.camera}
        facing="back"
        autofocus="on"
        enableTorch={torchOn}
        barcodeScannerSettings={{ barcodeTypes: SCAN_BARCODE_TYPES }}
        onBarcodeScanned={onBarcodeScanned}
      />

      {/* Targeting guide overlay */}
      <ScanTargetingGuide locked={false} />

      {/* Error banner */}
      {errorMsg ? (
        <View style={styles.errorBanner}>
          <TriangleAlert color={palette.red} size={16} />
          <Text style={styles.errorText}>{errorMsg}</Text>
        </View>
      ) : null}

      {/* Top nav bar */}
      <View style={styles.navBar}>
        <Pressable onPress={onClose} hitSlop={12} style={styles.navBackBtn}>
          <XIcon color={palette.chrome} size={24} />
        </Pressable>
        <Text style={styles.navTitle}>{t("Scan") + " "}{scanTarget === 'truck' ? t("Truck") : t("Trailer")}</Text>
        <Pressable
          onPress={() => setTorchOn((t) => !t)}
          hitSlop={12}
          style={styles.flashBtn}
        >
          {torchOn ? (
            <FlashlightOff color={palette.amber} size={22} />
          ) : (
            <Flashlight color={palette.chromeMuted} size={22} />
          )}
        </Pressable>
      </View>

      {/* Bottom controls */}
      <View style={styles.bottomControls}>
        <Text style={styles.instructionText}>{t("Position barcode inside the frame")}</Text>

        {!showKeypad ? (
          <Pressable
            style={({ pressed }) => [
              styles.manualEntryBtn,
              pressed && { opacity: 0.6 },
            ]}
            onPress={() => setShowKeypad(true)}
          >
            <Text style={styles.manualEntryText}>{t("Can't scan? Enter VIN manually")}</Text>
          </Pressable>
        ) : null}

        <VinKeypad
          visible={showKeypad}
          value={manualVin}
          onDigit={(d) => {
            if (manualVin.length < 17) {
              setManualVin((prev) => prev + d);
            }
          }}
          onBackspace={() => setManualVin((prev) => prev.slice(0, -1))}
          onClose={() => {
            setShowKeypad(false);
            setManualVin('');
          }}
        />

        {showKeypad && manualVin.length >= 4 ? (
          <Pressable
            style={({ pressed }) => [
              styles.submitManualBtn,
              pressed && { opacity: 0.7 },
            ]}
            onPress={handleManualSubmit}
          >
            <Text style={styles.submitManualText}>{t("Submit VIN")}</Text>
          </Pressable>
        ) : null}
      </View>

      {/* Success overlay */}
      {showSuccess ? (
        <ScanSuccessOverlay
          equipmentType={scannedType}
          vin={scannedVin}
          onDismiss={() => {
            setShowSuccess(false);
            scanLocked.current = false;
          }}
        />
      ) : null}

      {/* Deduplication modal */}
      <DedupeModal
        visible={dedupeVisible}
        vin={dedupeVin}
        status={dedupeStatus}
        onViewExisting={() => {
          setDedupeVisible(false);
          scanLocked.current = false;
          dedupeViewCb?.();
        }}
        onDismiss={() => {
          setDedupeVisible(false);
          scanLocked.current = false;
        }}
      />
    </View>
  );
}

/* ---------- styles ---------- */

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.void,
  },
  camera: {
    ...StyleSheet.absoluteFillObject,
  },
  navBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Platform.OS === 'ios' ? 56 : 36,
    paddingHorizontal: 16,
    paddingBottom: 12,
    zIndex: 10,
  },
  navBackBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  navTitle: {
    fontSize: 17,
    fontWeight: '800' as const,
    color: palette.chrome,
    backgroundColor: 'rgba(0,0,0,0.5)',
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: 20,
    overflow: 'hidden',
  },
  flashBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: 'rgba(0,0,0,0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
  },
  targetingBox: {
    borderWidth: 2,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bracketTL: {
    position: 'absolute',
    top: -2,
    left: -2,
    width: 28,
    height: 28,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderTopLeftRadius: 4,
  },
  bracketTR: {
    position: 'absolute',
    top: -2,
    right: -2,
    width: 28,
    height: 28,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderTopRightRadius: 4,
  },
  bracketBL: {
    position: 'absolute',
    bottom: -2,
    left: -2,
    width: 28,
    height: 28,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderBottomLeftRadius: 4,
  },
  bracketBR: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 28,
    height: 28,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderBottomRightRadius: 4,
  },
  bottomControls: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    paddingBottom: Platform.OS === 'ios' ? 40 : 24,
    paddingHorizontal: 20,
    alignItems: 'center',
    gap: 16,
  },
  instructionText: {
    fontSize: 15,
    fontWeight: '700' as const,
    color: palette.chrome,
    backgroundColor: 'rgba(0,0,0,0.55)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 22,
    overflow: 'hidden',
  },
  manualEntryBtn: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 24,
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  manualEntryText: {
    fontSize: 14,
    fontWeight: '700' as const,
    color: palette.blue,
  },
  errorBanner: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 130 : 110,
    left: 20,
    right: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: palette.abyss,
    borderLeftWidth: 4,
    borderLeftColor: palette.red,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 8,
    zIndex: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '700' as const,
    color: palette.red,
  },
  successOverlay: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(4,8,15,0.92)',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 20,
  },
  checkmarkCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: 'rgba(24,178,107,0.15)',
    borderWidth: 3,
    borderColor: palette.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  successTitle: {
    fontSize: 22,
    fontWeight: '900' as const,
    color: palette.chrome,
  },
  successVin: {
    fontSize: 15,
    fontWeight: '600' as const,
    color: palette.chromeMuted,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  /* --- keypad --- */
  keypadContainer: {
    width: '100%',
    backgroundColor: palette.abyss,
    borderRadius: 20,
    padding: 20,
    gap: 16,
  },
  keypadHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  keypadTitle: {
    fontSize: 15,
    fontWeight: '800' as const,
    color: palette.chrome,
  },
  keypadDisplay: {
    backgroundColor: palette.steel,
    borderRadius: 12,
    paddingHorizontal: 20,
    paddingVertical: 14,
    alignItems: 'center',
  },
  keypadValue: {
    fontSize: 24,
    fontWeight: '900' as const,
    color: palette.chrome,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    letterSpacing: 4,
  },
  keypadGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 6,
  },
  keypadKey: {
    width: (SCREEN_W - 72) / 3,
    height: 56,
    borderRadius: 12,
    backgroundColor: palette.steel,
    alignItems: 'center',
    justifyContent: 'center',
  },
  keypadKeyBackspace: {
    backgroundColor: 'rgba(229,57,53,0.15)',
  },
  keypadDigit: {
    fontSize: 22,
    fontWeight: '800' as const,
    color: palette.chrome,
  },
  submitManualBtn: {
    backgroundColor: palette.blue,
    paddingHorizontal: 40,
    paddingVertical: 14,
    borderRadius: 28,
  },
  submitManualText: {
    fontSize: 16,
    fontWeight: '800' as const,
    color: palette.onAccent,
  },
  /* --- dedupe modal --- */
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  dedupeModal: {
    backgroundColor: palette.abyss,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 24,
    paddingBottom: Platform.OS === 'ios' ? 44 : 28,
    paddingTop: 12,
    gap: 12,
    alignItems: 'center',
  },
  dedupeHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: palette.hairline,
    marginBottom: 8,
  },
  dedupeIconRow: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(251,146,60,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dedupeTitle: {
    fontSize: 20,
    fontWeight: '900' as const,
    color: palette.chrome,
    textAlign: 'center',
  },
  dedupeBody: {
    fontSize: 15,
    fontWeight: '600' as const,
    color: palette.chromeMuted,
    textAlign: 'center',
    lineHeight: 21,
  },
  dedupeStatus: {
    fontSize: 14,
    fontWeight: '700' as const,
    color: palette.amber,
  },
  dedupePrimaryBtn: {
    width: '100%',
    backgroundColor: palette.blue,
    paddingVertical: 16,
    borderRadius: 16,
    alignItems: 'center',
    marginTop: 8,
  },
  dedupePrimaryText: {
    fontSize: 16,
    fontWeight: '800' as const,
    color: palette.onAccent,
  },
  dedupeSecondaryBtn: {
    width: '100%',
    backgroundColor: palette.glass,
    paddingVertical: 14,
    borderRadius: 16,
    alignItems: 'center',
  },
  dedupeSecondaryText: {
    fontSize: 15,
    fontWeight: '700' as const,
    color: palette.chromeMuted,
  },
  /* --- permission blocked --- */
  permissionBlocked: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 40,
    gap: 20,
  },
  permissionIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: 'rgba(229,57,53,0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionTitle: {
    fontSize: 20,
    fontWeight: '900' as const,
    color: palette.chrome,
    textAlign: 'center',
  },
  permissionBody: {
    fontSize: 15,
    fontWeight: '500' as const,
    color: palette.chromeMuted,
    textAlign: 'center',
    lineHeight: 21,
  },
  permissionPrimaryBtn: {
    backgroundColor: palette.blue,
    paddingHorizontal: 40,
    paddingVertical: 16,
    borderRadius: 16,
    width: '100%',
    alignItems: 'center',
  },
  permissionPrimaryText: {
    fontSize: 16,
    fontWeight: '800' as const,
    color: palette.onAccent,
  },
  permissionSecondaryBtn: {
    paddingVertical: 10,
  },
  permissionSecondaryText: {
    fontSize: 14,
    fontWeight: '700' as const,
    color: palette.blue,
  },
  loadingContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingText: {
    fontSize: 16,
    fontWeight: '600' as const,
    color: palette.chromeMuted,
  },
});
