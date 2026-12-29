import React, { useCallback, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import ScannerView, { type ScanResult, type ScanStep } from '@/components/ScannerView';
import { useAuth } from '@/providers/auth';
import { palette } from '@/constants/theme';

/**
 * Scanner Screen — full-screen camera-based barcode/QR scanner for the
 * pre-trip inspection flow. Drivers scan truck and trailer VINs using the
 * device camera. The scanner:
 *
 *   - Continuously processes video frames — no shutter button needed.
 *   - Passes scanned VINs directly to the deduplication engine.
 *   - Supports QR codes, Code 128/39 barcodes, and manual VIN entry.
 *   - Shows a targeting guide with corner brackets.
 *   - Includes flashlight toggle for low-light conditions.
 *
 * Navigation: pushed onto the Stack from the shift check-in dashboard
 * or inspection flow. Returns to the previous screen on close.
 */
export default function ScannerScreen() {
  const router = useRouter();
  const { user } = useAuth();

  // Parse route params — truck/trailer assignments come from the equipment session
  const params = useLocalSearchParams<{
    truckId?: string;
    truckVin?: string;
    trailerId?: string;
    trailerVin?: string;
    step?: string;
  }>();

  const initialTarget: ScanStep = (params.step === 'trailer' ? 'trailer' : 'truck');
  const [scanTarget, setScanTarget] = useState<ScanStep>(initialTarget);
  const [truckResult, setTruckResult] = useState<ScanResult | null>(null);

  const handleTruckScanned = useCallback((result: ScanResult) => {
    setTruckResult(result);
    // Auto-advance to trailer scan per workflow spec
    setScanTarget('trailer');
  }, []);

  const handleTrailerScanned = useCallback(
    (_result: ScanResult) => {
      // Both truck and trailer scanned — navigate to checklist
      setScanTarget('both_done');
      // Navigate to the inspection checklist
      router.replace({
        pathname: '/inspection',
        params: {
          truckId: params.truckId ?? truckResult?.vin ?? '',
          trailerId: params.trailerId ?? '',
        },
      });
    },
    [router, params.truckId, params.trailerId, truckResult],
  );

  const handleClose = useCallback(() => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  }, [router]);

  return (
    <View style={styles.container}>
      <ScannerView
        scanTarget={scanTarget === 'truck' ? 'truck' : 'trailer'}
        onTruckScanned={handleTruckScanned}
        onTrailerScanned={handleTrailerScanned}
        onClose={handleClose}
        truckVin={params.truckVin}
        truckId={params.truckId}
        trailerVin={params.trailerVin}
        trailerId={params.trailerId}
        driverId={user?.uid}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: palette.void,
  },
});
