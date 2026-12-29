import * as ImagePicker from 'expo-image-picker';
import * as Location from 'expo-location';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { getDownloadURL, ref, uploadBytes, uploadString } from 'firebase/storage';
import { getFirebaseStorage } from '@/services/firebase';

/**
 * Shared OperationalUpload pipeline for the Veloz Drive node.
 *
 * Every operational artifact in the VelozOS ecosystem (BOL, POD, inspection,
 * maintenance evidence, SOS evidence, dispatcher messages, driver documents,
 * VIN/compliance uploads) flows through this single entry point so that:
 *   - Storage paths are normalized
 *   - Attachment intelligence tagging is consistent
 *   - HQ / Fleet / Loads / Drive all receive the same shape
 *   - Future AI document-analysis can subscribe to one canonical schema
 */
export type AttachmentContext =
  | { kind: 'sos'; driverId: string; sosId: string; issueType?: string }
  | { kind: 'message'; driverId: string; conversationId: string }
  | {
      kind: 'shipment';
      driverId: string;
      shipmentId: string;
      slot: 'bol' | 'pod' | 'evidence' | 'pickup' | 'delivery' | 'vin' | 'damage';
    }
  | {
      kind: 'evidence';
      driverId: string;
      shipmentId: string;
      phase: 'pickup' | 'transit' | 'delivery';
      slot: string;
      captureId?: string;
    }
  | {
      kind: 'signature';
      driverId: string;
      shipmentId: string;
      phase: 'pickup' | 'delivery';
      signer: 'dealer' | 'customer';
    }
  | {
      kind: 'inspection';
      driverId: string;
      inspectionId: string;
      checklist: 'truck' | 'trailer';
      item: string;
    }
  | {
      kind: 'maintenance';
      driverId: string;
      maintenanceId: string;
      unit: string;
      title: string;
    }
  | {
      kind: 'document';
      driverId: string;
      docType: string;
    }
  | {
      kind: 'compliance';
      driverId: string;
      complianceId: string;
      title: string;
    };

export type AttachmentIntelligence = {
  /** AI-style categorical label for downstream HQ/Fleet routing. */
  label: 'damage' | 'document' | 'vehicle' | 'roadside' | 'inspection' | 'maintenance' | 'compliance' | 'general';
  /** Severity hint inferred from the upload context. */
  severity: 'info' | 'attention' | 'critical';
  /** Short summary the operator dashboard can show without opening the asset. */
  summary: string;
  /** Tags useful for search / filtering in the ecosystem. */
  tags: string[];
};

export type OperationalAttachment = {
  url: string;
  storagePath: string;
  contentType: string;
  sizeBytes: number;
  capturedAt: string;
  intelligence: AttachmentIntelligence;
};

/** Light, deterministic attachment intelligence used until the ecosystem AI catches up. */
export function inferAttachmentIntelligence(context: AttachmentContext, fileName: string): AttachmentIntelligence {
  const lower = fileName.toLowerCase();
  const tags: string[] = [context.kind];
  let label: AttachmentIntelligence['label'] = 'general';
  let severity: AttachmentIntelligence['severity'] = 'info';
  let summary = 'Operational image attached.';

  if (context.kind === 'sos') {
    label = 'roadside';
    severity = 'critical';
    summary = `SOS evidence • ${context.issueType ?? 'incident'} • driver-captured`;
    if (context.issueType) tags.push(context.issueType);
  } else if (context.kind === 'shipment') {
    label = context.slot === 'bol' ? 'document' : context.slot === 'damage' ? 'damage' : context.slot === 'vin' ? 'document' : 'vehicle';
    severity = context.slot === 'damage' ? 'critical' : 'attention';
    summary =
      context.slot === 'bol'
        ? 'Bill of Lading uploaded by driver.'
        : context.slot === 'pod'
          ? 'Proof of Delivery uploaded by driver.'
          : context.slot === 'vin'
            ? 'VIN verification photo uploaded by driver.'
            : context.slot === 'damage'
              ? 'Damage photo uploaded by driver.'
              : context.slot === 'pickup'
                ? 'Pickup condition photo uploaded by driver.'
                : context.slot === 'delivery'
                  ? 'Delivery condition photo uploaded by driver.'
                  : 'Shipment evidence uploaded by driver.';
    tags.push(context.slot, context.shipmentId);
  } else if (context.kind === 'evidence') {
    const isDamage = context.slot.toLowerCase().includes('damage');
    label = isDamage ? 'damage' : context.slot.toLowerCase().includes('vin') ? 'document' : 'vehicle';
    severity = isDamage ? 'critical' : 'attention';
    summary = `${context.phase === 'pickup' ? 'Pickup' : context.phase === 'delivery' ? 'Delivery' : 'In-transit'} evidence • ${context.slot}`;
    tags.push(context.phase, context.slot.toLowerCase(), context.shipmentId);
  } else if (context.kind === 'signature') {
    label = 'document';
    severity = 'info';
    summary = `${context.phase === 'pickup' ? 'Dealer' : 'Customer'} signature captured by driver.`;
    tags.push('signature', context.phase, context.shipmentId);
  } else if (context.kind === 'message') {
    label = 'general';
    summary = 'Driver shared an image in conversation.';
    tags.push(context.conversationId);
  } else if (context.kind === 'inspection') {
    label = 'inspection';
    severity = 'attention';
    summary = `${context.checklist === 'truck' ? 'Truck' : 'Trailer'} inspection evidence • ${context.item}`;
    tags.push(context.checklist, context.item.toLowerCase());
  } else if (context.kind === 'maintenance') {
    label = 'maintenance';
    severity = 'attention';
    summary = `Maintenance evidence • ${context.unit} • ${context.title}`;
    tags.push(context.unit.toLowerCase().replace(/\s+/g, '-'));
  } else if (context.kind === 'document') {
    label = 'document';
    severity = 'info';
    summary = `Driver document uploaded • ${context.docType}`;
    tags.push(context.docType.toLowerCase().replace(/\s+/g, '-'));
  } else if (context.kind === 'compliance') {
    label = 'compliance';
    severity = 'attention';
    summary = `Compliance upload • ${context.title}`;
    tags.push('compliance', context.title.toLowerCase().replace(/\s+/g, '-'));
  }

  if (lower.includes('damage') || lower.includes('crash') || lower.includes('accident')) {
    label = 'damage';
    severity = 'critical';
    tags.push('damage');
  }
  if (lower.includes('vin') || lower.includes('plate')) {
    label = 'document';
    tags.push('vin');
  }
  return { label, severity, summary, tags };
}

/**
 * Device + GPS capture metadata bound to every chain-of-custody artifact so
 * each evidence record is independently provable (who / when / where / which
 * device). GPS is best-effort — capture never blocks on a missing fix.
 */
export type CaptureMeta = {
  capturedAt: string;
  gps: { lat: number; lng: number; accuracy: number | null } | null;
  device: { os: string; osVersion: string; model: string | null; appVersion: string | null };
};

/** Best-effort current GPS fix for evidence stamping. Never throws. */
export async function captureGps(): Promise<CaptureMeta['gps']> {
  try {
    let perm = await Location.getForegroundPermissionsAsync();
    if (!perm.granted && perm.canAskAgain) {
      perm = await Location.requestForegroundPermissionsAsync();
    }
    if (!perm.granted) return null;
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? null };
  } catch (e) {
    console.log('[evidence] gps capture failed', e);
    return null;
  }
}

/** Synchronous device fingerprint for the audit trail. */
export function deviceFingerprint(): CaptureMeta['device'] {
  return {
    os: Platform.OS,
    osVersion: String(Platform.Version ?? ''),
    model: Constants.deviceName ?? null,
    appVersion: Constants.expoConfig?.version ?? null,
  };
}

/** Collect the full capture metadata bundle (GPS + device + timestamp). */
export async function collectCaptureMeta(): Promise<CaptureMeta> {
  const gps = await captureGps();
  return { capturedAt: new Date().toISOString(), gps, device: deviceFingerprint() };
}

/**
 * Outcome of a capture attempt. We distinguish a user cancel (silent, expected)
 * from a hard permission denial (must surface a clear, actionable message) so
 * the evidence workflow never fails silently on a real device.
 */
export type CaptureOutcome =
  | { status: 'captured'; asset: ImagePicker.ImagePickerAsset }
  | { status: 'canceled' }
  | { status: 'denied'; message: string };

const PERMISSION_MESSAGE =
  'Camera and photo access are required to capture evidence. Enable them in Settings → Velozloads Driver → Camera & Photos, then try again.';

/**
 * Live camera capture for evidence workflows. Requests camera permission and
 * opens the device camera. In the cloud simulator (no physical camera) the
 * camera launch throws — we fall back to the library so the workflow stays
 * testable, but on real devices this is a true camera-first capture. Returns a
 * discriminated outcome so callers can tell a cancel apart from a denial.
 */
export async function captureOperationalImage(options?: { allowLibraryFallback?: boolean }): Promise<CaptureOutcome> {
  const allowLibraryFallback = options?.allowLibraryFallback ?? true;
  let cameraDenied = false;
  try {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (perm.granted) {
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.6,
        allowsEditing: false,
        exif: true,
      });
      if (result.canceled) return { status: 'canceled' };
      if (result.assets.length > 0) return { status: 'captured', asset: result.assets[0] };
      return { status: 'canceled' };
    }
    cameraDenied = !perm.canAskAgain;
  } catch (e) {
    console.log('[evidence] camera unavailable', e);
  }
  if (!allowLibraryFallback) {
    return { status: 'denied', message: PERMISSION_MESSAGE };
  }
  // Fall back to the photo library only for workflows that explicitly allow existing images.
  const libPerm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!libPerm.granted) {
    return { status: 'denied', message: cameraDenied ? PERMISSION_MESSAGE : PERMISSION_MESSAGE };
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    quality: 0.7,
    allowsEditing: false,
  });
  if (result.canceled || result.assets.length === 0) return { status: 'canceled' };
  return { status: 'captured', asset: result.assets[0] };
}

/** Prompt the OS image picker; safe to call from any operational workflow. */
export async function pickOperationalImage(): Promise<ImagePicker.ImagePickerAsset | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    quality: 0.7,
    allowsEditing: false,
  });
  if (result.canceled || result.assets.length === 0) return null;
  return result.assets[0];
}

/**
 * Read a local file/content URI into a Blob using XMLHttpRequest.
 *
 * On Android, `fetch(uri).blob()` is unreliable for `file://`/`content://`
 * URIs (it frequently throws "Network request failed" or yields a 0-byte blob),
 * which is exactly why field uploads were failing. XHR with responseType
 * 'blob' is the supported, reliable path on both Android and iOS.
 */
export async function uriToBlob(uri: string): Promise<Blob> {
  return await new Promise<Blob>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.onload = () => resolve(xhr.response as Blob);
    xhr.onerror = () => reject(new Error('Could not read the captured file from device storage.'));
    xhr.responseType = 'blob';
    xhr.open('GET', uri, true);
    xhr.send(null);
  });
}

/** Upload a local asset to Firebase Storage and return an OperationalAttachment record. */
export async function uploadOperationalAttachment(
  asset: ImagePicker.ImagePickerAsset,
  context: AttachmentContext,
): Promise<OperationalAttachment> {
  const storage = getFirebaseStorage();
  const ext = (asset.fileName?.split('.').pop() ?? 'jpg').toLowerCase();
  const safeName = context.kind === 'evidence' && context.captureId
    ? `${context.captureId}.${ext}` : `${Date.now()}.${ext}`;
  const storagePath = buildStoragePath(context, safeName);
  const blob = await uriToBlob(asset.uri);
  if (!blob || blob.size === 0) {
    throw new Error('The captured image was empty — please retake the photo.');
  }
  const contentType = blob.type || 'image/jpeg';
  const fileRef = ref(storage, storagePath);
  await uploadBytes(fileRef, blob, { contentType });
  const url = await getDownloadURL(fileRef);
  const intelligence = inferAttachmentIntelligence(context, asset.fileName ?? safeName);
  return {
    url,
    storagePath,
    contentType,
    sizeBytes: blob.size ?? 0,
    capturedAt: new Date().toISOString(),
    intelligence,
  };
}

/**
 * Offline-first variant that enqueues the upload through the Sync Queue Manager
 * instead of uploading directly. Returns immediately with a synthetic attachment
 * (the caller can treat this as "accepted" — the queue handles actual upload).
 *
 * Use this when the driver may be in a weak-signal zone; the direct upload path
 * is still available for guaranteed-online flows (e.g. Wi-Fi at the yard).
 */
export async function enqueueOperationalUpload(
  asset: ImagePicker.ImagePickerAsset,
  context: AttachmentContext,
): Promise<OperationalAttachment> {
  const ext = (asset.fileName?.split('.').pop() ?? 'jpg').toLowerCase();
  const safeName = `${Date.now()}.${ext}`;
  const storagePath = buildStoragePath(context, safeName);
  const intelligence = inferAttachmentIntelligence(context, asset.fileName ?? safeName);

  // Dynamically import the sync queue to avoid circular deps at module level.
  const { enqueueUpload } = await import('@/services/syncQueue');
  const { captureGps, deviceFingerprint } = await import('@/services/operationalUpload');

  const driverId = context.driverId;
  const scopeId =
    context.kind === 'sos' ? context.sosId :
    'shipmentId' in context ? context.shipmentId :
    context.kind === 'message' ? context.conversationId :
    driverId;

  const dedupKey = `${scopeId}:${storagePath.replace(/\//g, ':')}`;

  const kind =
    context.kind === 'sos' ? 'sos-evidence' as const :
    context.kind === 'signature' ? 'signature' as const :
    context.kind === 'document' || context.kind === 'compliance' ? 'document' as const :
    context.kind === 'message' ? 'message-attachment' as const :
    'photo' as const;

  const label =
    context.kind === 'sos' ? `SOS evidence • ${context.issueType ?? 'incident'}` :
    context.kind === 'shipment' ? `${context.slot.toUpperCase()} photo` :
    context.kind === 'evidence' ? `${context.phase} ${context.slot}` :
    context.kind === 'signature' ? `${context.signer} signature` :
    context.kind === 'inspection' ? `Inspection • ${context.item}` :
    context.kind === 'maintenance' ? `Maintenance • ${context.title}` :
    context.kind === 'document' ? `Document • ${context.docType}` :
    context.kind === 'compliance' ? `Compliance • ${context.title}` :
    'Operational attachment';

  const meta = {
    capturedAt: new Date().toISOString(),
    gps: await captureGps(),
    device: deviceFingerprint(),
  };

  // Enqueue — no await on the upload itself, just the queue write.
  await enqueueUpload({
    driverId,
    dedupKey,
    kind,
    label,
    storagePath,
    localUri: asset.uri,
    contentType: asset.mimeType ?? 'image/jpeg',
    sizeBytes: asset.fileSize ?? 0,
    capturedAt: meta.capturedAt,
    context,
    meta,
    scopeId,
  });

  // Return a synthetic attachment so callers can proceed with Firestore writes
  // immediately (the actual download URL is populated when the queue uploads).
  return {
    url: '',
    storagePath,
    contentType: asset.mimeType ?? 'image/jpeg',
    sizeBytes: asset.fileSize ?? 0,
    capturedAt: meta.capturedAt,
    intelligence,
  };
}

/**
 * Upload a captured signature to Firebase Storage and return an attachment.
 *
 * Prefers a rasterized PNG (from react-native-view-shot) so HQ sees a true
 * image. When rasterization is unavailable (e.g. Expo Go preview), it falls
 * back to uploading the vector SVG markup so the signature is still persisted
 * with a real download URL — the write never fails silently.
 */
export async function uploadSignatureAttachment(params: {
  driverId: string;
  shipmentId: string;
  phase: 'pickup' | 'delivery';
  signer: 'dealer' | 'customer';
  pngUri?: string | null;
  svgMarkup: string;
}): Promise<OperationalAttachment> {
  const storage = getFirebaseStorage();
  const context: AttachmentContext = {
    kind: 'signature',
    driverId: params.driverId,
    shipmentId: params.shipmentId,
    phase: params.phase,
    signer: params.signer,
  };
  let storagePath: string;
  let contentType: string;
  let sizeBytes = 0;

  if (params.pngUri) {
    const blob = await uriToBlob(params.pngUri);
    if (!blob || blob.size === 0) throw new Error('The signature image was empty — please sign again.');
    storagePath = buildStoragePath(context, `${Date.now()}.png`);
    await uploadBytes(ref(storage, storagePath), blob, { contentType: 'image/png' });
    contentType = 'image/png';
    sizeBytes = blob.size ?? 0;
  } else {
    storagePath = buildStoragePath(context, `${Date.now()}.svg`);
    await uploadString(ref(storage, storagePath), params.svgMarkup, 'raw', { contentType: 'image/svg+xml' });
    contentType = 'image/svg+xml';
    sizeBytes = params.svgMarkup.length;
  }

  const url = await getDownloadURL(ref(storage, storagePath));
  return {
    url,
    storagePath,
    contentType,
    sizeBytes,
    capturedAt: new Date().toISOString(),
    intelligence: inferAttachmentIntelligence(context, storagePath),
  };
}

function buildStoragePath(context: AttachmentContext, fileName: string): string {
  switch (context.kind) {
    case 'sos':
      return `emergency/${context.driverId}/${context.sosId}/${fileName}`;
    case 'shipment':
      return `shipments/${context.shipmentId}/${context.slot}/${fileName}`;
    case 'evidence':
      return `shipments/${context.shipmentId}/evidence/${context.phase}/${slugify(context.slot)}/${fileName}`;
    case 'signature':
      return `shipments/${context.shipmentId}/signatures/${context.phase}/${fileName}`;
    case 'message':
      return `messages/${context.conversationId}/${context.driverId}/${fileName}`;
    case 'inspection':
      return `inspections/${context.driverId}/${context.inspectionId}/${context.checklist}/${slugify(context.item)}/${fileName}`;
    case 'maintenance':
      return `maintenance/${context.driverId}/${context.maintenanceId}/${fileName}`;
    case 'document':
      return `driverDocuments/${context.driverId}/${slugify(context.docType)}/${fileName}`;
    case 'compliance':
      return `compliance/${context.driverId}/${context.complianceId}/${fileName}`;
  }
}

function slugify(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}
