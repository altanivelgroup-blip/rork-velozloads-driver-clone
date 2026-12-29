import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants, legacyColor } from '@/constants/appearance';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import * as ImagePicker from 'expo-image-picker';
import { BadgeCheck, Camera, ImagePlus, ShieldAlert, UserRound, X } from 'lucide-react-native';
import { doc, onSnapshot } from 'firebase/firestore';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useLanguage } from '@/providers/language';

import { getFirebaseFirestore } from '@/services/firebase';
import { makeDriverProfileImage, saveDriverProfileImage } from '@/services/driverProfileImage';
import { parseDriverProfileImage, type DriverProfileImage, type DriverProfileImageKind } from '@/utils/driverProfileImage';

type Props = { uid?: string; initials: string; approved: boolean; approvalColor: string };

function AvatarImage({ image, initials, large = false }: { image: DriverProfileImage | null; initials: string; large?: boolean }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const s = sVariants[appearanceMode];
  const [failedUri, setFailedUri] = useState<string | null>(null);
  return (
    <View style={[s.imageFrame, large && s.largeFrame]}>
      <LinearGradient colors={[legacyColor(appearanceMode, '#083D9D'), legacyColor(appearanceMode, '#1268F3'), legacyColor(appearanceMode, '#22D3EE')]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      <Text style={[s.initials, large && { fontSize: 32 }]}>{initials || 'VL'}</Text>
      {image && failedUri !== image.uri ? (
        <Image key={image.uri} source={{ uri: image.uri }} resizeMode={image.kind === 'logo' ? 'contain' : 'cover'} style={[StyleSheet.absoluteFillObject, s.raster, { backgroundColor: legacyColor(appearanceMode, '#10243B') }]} onError={() => setFailedUri(image.uri)} />
      ) : null}
    </View>
  );
}

export function DriverProfileAvatar({ uid, initials, approved, approvalColor }: Props) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const s = sVariants[appearanceMode];
  const { t } = useLanguage();
  const [saved, setSaved] = useState<DriverProfileImage | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [readFailed, setReadFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<DriverProfileImage | null | undefined>(undefined);
  const [busy, setBusy] = useState<'processing' | 'saving' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);

  // Listen only while Profile is focused; refreshes after another device saves.
  // The parent keys this component by uid to prevent cross-account image reuse.
  useFocusEffect(useCallback(() => {
    if (!uid) return;
    setReadFailed(false);
    const unsubscribe = onSnapshot(doc(getFirebaseFirestore(), 'users', uid), snap => {
      setSaved(parseDriverProfileImage(snap.data()?.driverProfileImage));
      setLoaded(snap.exists());
      setReadFailed(!snap.exists());
    }, () => {
      setReadFailed(true);
      setLoaded(false);
    });
    return () => {
      request.current += 1;
      unsubscribe();
      setOpen(false);
      setDraft(undefined);
      setBusy(null);
    };
  }, [uid]));

  const close = () => {
    // Closing never traps a driver on a slow network. An already submitted save
    // may finish in the background and will be reflected by the snapshot.
    request.current += 1;
    setBusy(null);
    setOpen(false);
    setDraft(undefined);
    setError(null);
  };

  const choose = async (kind: DriverProfileImageKind) => {
    if (busy || !uid) return;
    const id = ++request.current;
    setError(null);
    try {
      // Invoke directly from the press event for web user activation.
      // Do not lock the dialog while the OS picker is open: web cancel may
      // not return a result. A new pick or closing invalidates stale results.
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: false,
        quality: 1,
        exif: false,
      });
      if (id !== request.current || result.canceled || !result.assets?.[0]) return;
      setBusy('processing');
      const image = await makeDriverProfileImage(result.assets[0], kind);
      if (id === request.current) setDraft(image);
    } catch {
      if (id === request.current) setError('Could not prepare that image. Choose a smaller JPG or PNG.');
    } finally {
      if (id === request.current) setBusy(null);
    }
  };

  const save = async () => {
    if (!uid || busy || draft === undefined || !loaded || readFailed) return;
    const id = ++request.current;
    setBusy('saving');
    setError(null);
    try {
      await saveDriverProfileImage(uid, draft);
      if (id === request.current) {
        setSaved(draft);
        setDraft(undefined);
        setOpen(false);
      }
    } catch {
      if (id === request.current) setError('Could not save your profile image. Please try again.');
    } finally {
      if (id === request.current) setBusy(null);
    }
  };

  const preview = draft === undefined ? saved : draft;

  return (
    <>
      <Pressable
        accessibilityRole={uid ? 'button' : undefined}
        accessibilityLabel={t('Edit profile image')}
        disabled={!uid}
        onPress={() => { setDraft(undefined); setError(null); setOpen(true); }}
        style={s.avatarButton}
      >
        <AvatarImage image={saved} initials={initials} />
        {uid ? <View style={s.camera}><Camera size={12} color={palette.onAccent} /></View> : null}
        <View style={[s.verifyBadge, { backgroundColor: approvalColor }]} pointerEvents="none">
          {approved ? <BadgeCheck color={palette.inkDark} size={14} /> : <ShieldAlert color={palette.inkDark} size={14} />}
        </View>
      </Pressable>
      {uid && open ? (
        <Modal visible transparent animationType="fade" onRequestClose={close}>
          <View style={s.backdrop}>
            <View style={s.dialog} accessibilityViewIsModal>
              <ScrollView contentContainerStyle={s.dialogContent} keyboardShouldPersistTaps="handled" bounces={false}>
                <View style={s.dialogHeader}>
                  <Text style={s.title}>Profile image</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={t('Close profile image editor')} onPress={close} style={s.close}>
                    <X size={22} color={palette.ink}/>
                  </Pressable>
                </View>
                <View style={s.preview}>
                  <AvatarImage image={preview} initials={initials} large />
                  <Text style={s.caption}>Choose a driver photo or company logo. Neither is required for approval.</Text>
                </View>
                {readFailed ? <Text style={s.error}>Could not load your saved profile image. Reopen Profile to try again.</Text> : null}
                {!loaded && !readFailed ? <ActivityIndicator color={palette.cyan} /> : null}
                <Pressable accessibilityRole="button" disabled={!!busy || !loaded || readFailed} onPress={() => { void choose('photo'); }} style={[s.option, (!!busy || !loaded || readFailed) && s.disabled]}>
                  <UserRound size={20} color={palette.cyan}/><Text style={s.optionLabel}>Choose driver photo</Text>
                </Pressable>
                <Pressable accessibilityRole="button" disabled={!!busy || !loaded || readFailed} onPress={() => { void choose('logo'); }} style={[s.option, (!!busy || !loaded || readFailed) && s.disabled]}>
                  <ImagePlus size={20} color={palette.cyan}/><Text style={s.optionLabel}>Choose company logo</Text>
                </Pressable>
                <Pressable accessibilityRole="button" disabled={!!busy || !preview || !loaded || readFailed} onPress={() => { request.current += 1; setDraft(saved ? null : undefined); setError(null); }} style={[s.option, (!!busy || !preview || !loaded || readFailed) && s.disabled]}>
                  <Text style={s.optionLabel}>Restore default initials</Text>
                </Pressable>
                {error ? <Text style={s.error}>{error}</Text> : null}
                {busy ? <View style={s.working}><ActivityIndicator color={palette.cyan}/><Text style={s.caption}>{busy === 'saving' ? 'Saving profile image…' : 'Preparing profile image…'}</Text></View> : null}
                <Pressable accessibilityRole="button" disabled={!!busy || draft === undefined || !loaded || readFailed} onPress={() => { void save(); }} style={[s.save, (!!busy || draft === undefined || !loaded || readFailed) && s.disabled]}>
                  <Text style={s.saveLabel}>Save profile image</Text>
                </Pressable>
              </ScrollView>
            </View>
          </View>
        </Modal>
      ) : null}
    </>
  );
}

const sVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return StyleSheet.create({
  avatarButton: { width: 64, height: 64, position: 'relative' },
  imageFrame: { width: 64, height: 64, borderRadius: 22, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderWidth: 1.5, borderColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.5)') },
  largeFrame: { width: 112, height: 112, borderRadius: 28 },
  raster: { width: '100%', height: '100%' },
  initials: { color: palette.onAccent, fontWeight: '900', fontSize: 22, letterSpacing: 0.5 },
  camera: { position: 'absolute', top: -4, right: -4, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: legacyColor(appearanceMode, '#1268F3'), borderWidth: 1.5, borderColor: palette.white },
  verifyBadge: { position: 'absolute', bottom: -4, right: -4, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: palette.white },
  backdrop: { flex: 1, backgroundColor: legacyColor(appearanceMode, 'rgba(0,0,0,0.72)'), alignItems: 'center', justifyContent: 'center', padding: 16 },
  dialog: { width: '100%', maxWidth: 430, maxHeight: '92%', borderWidth: 1, borderColor: palette.line, borderRadius: 22, backgroundColor: legacyColor(appearanceMode, '#0D1B2C'), overflow: 'hidden' },
  dialogContent: { padding: 20, gap: 12 },
  dialogHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { color: palette.ink, fontWeight: '900', fontSize: 20 },
  close: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  preview: { alignItems: 'center', gap: 10, marginBottom: 4 },
  caption: { color: palette.muted, fontSize: 13, textAlign: 'center' },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 48, borderWidth: 1, borderColor: palette.line, borderRadius: 12, gap: 10, padding: 10, backgroundColor: legacyColor(appearanceMode, '#142740') },
  optionLabel: { color: palette.ink, fontWeight: '800', fontSize: 14, textAlign: 'center' },
  save: { minHeight: 48, borderRadius: 12, backgroundColor: legacyColor(appearanceMode, '#1268F3'), justifyContent: 'center', alignItems: 'center', padding: 12 },
  saveLabel: { color: palette.onAccent, fontWeight: '900', fontSize: 14, textAlign: 'center' },
  disabled: { opacity: 0.45 },
  error: { color: palette.yellow, fontSize: 13, textAlign: 'center' },
  working: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
}); });
