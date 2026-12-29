import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants, legacyColor } from '@/constants/appearance';
import { Link, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, TextInput, View } from 'react-native';
import { AppearanceText as Text } from '@/components/AppearanceText';
import { ActionButton, Card, Screen, SectionTitle, getUiStyles } from '@/components/ui';

import { useAuth } from '@/providers/auth';
import { useLanguage } from '@/providers/language';
import { DriverClassificationFields } from '@/components/DriverClassificationFields';
import { legacyCarrierTypeFor, parseDriverClassification, type OperatingType, type CompensationType } from '@/utils/driverClassification';
import { US_HOME_STATES, normalizeHomeState, type HomeStateCode } from '@/utils/homeRegion';

type Choice<T extends string> = { label: T; value: T };

function Selector<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Choice<T>[];
  value: T;
  onChange: (v: T) => void;
}) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const label = labelVariants[appearanceMode];
  const { t } = useLanguage();
  return (
    <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <Pressable
            key={opt.value}
            onPress={() => onChange(opt.value)}
            style={{
              paddingHorizontal: 14,
              paddingVertical: 10,
              borderRadius: 999,
              backgroundColor: active ? legacyColor(appearanceMode, 'rgba(34,211,238,0.18)') : legacyColor(appearanceMode, 'rgba(15,26,46,0.55)'),
              borderWidth: 1,
              borderColor: active ? palette.cyan : palette.hairline,
            }}
          >
            <Text style={{ color: active ? palette.cyan : palette.chrome, fontWeight: '900', fontSize: 13 }}>
              {t(opt.label)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function SignupScreen() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const input = inputVariants[appearanceMode];
  const label = labelVariants[appearanceMode];
  const styles = getUiStyles(appearanceMode);
  const router = useRouter();
  const { signUp } = useAuth();
  const { t } = useLanguage();
  const [homeState, setHomeState] = useState<HomeStateCode | ''>('');
  const [statePickerOpen, setStatePickerOpen] = useState(false);

  const [displayName, setDisplayName] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [truckCount, setTruckCount] = useState<string>('1');
  const [trailerCount, setTrailerCount] = useState<string>('1');
  const [cdlStatus, setCdlStatus] = useState<'CDL' | 'Non-CDL'>('Non-CDL');
  const [transportType, setTransportType] = useState<'Open' | 'Enclosed'>('Open');
  const [carrierType, setCarrierType] = useState<'Owner Operator' | 'Fleet'>('Owner Operator');
  const [operatingType, setOperatingType] = useState<OperatingType | ''>('');
  const [compensationType, setCompensationType] = useState<CompensationType | ''>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = useCallback(async () => {
    setError(null);
    if (!email.trim() || !password || password.length < 6) {
      setError('Enter an email and a password of at least 6 characters.');
      return;
    }
    if (!normalizeHomeState(homeState)) {
      setError(t('Select your home state before creating your account.'));
      return;
    }
    const driverClassification = parseDriverClassification({ operatingType, compensationType });
    if (!driverClassification) {
      setError(t('Select your operating relationship and compensation arrangement.'));
      return;
    }
    const trucks = Math.max(0, Math.min(5, parseInt(truckCount || '0', 10) || 0));
    const trailers = Math.max(0, Math.min(5, parseInt(trailerCount || '0', 10) || 0));
    setLoading(true);
    try {
      await signUp({
        email,
        password,
        homeState,
        displayName: displayName.trim() || undefined,
        cdlStatus,
        transportType,
        carrierType: legacyCarrierTypeFor(driverClassification.operatingType, carrierType),
        driverClassification,
        truckCount: trucks,
        trailerCount: trailers,
      });
      router.replace('/(tabs)');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unable to create account.';
      setError(t(msg.replace('Firebase: ', '')));
    } finally {
      setLoading(false);
    }
  }, [homeState, t, email, password, displayName, truckCount, trailerCount, cdlStatus, transportType, carrierType, operatingType, compensationType, signUp, router]);

  return (
    <Screen>
      <ScrollView contentContainerStyle={[styles.content, styles.centered]} keyboardShouldPersistTaps="handled">
        <SectionTitle title="Driver Onboarding" action="VelozOS Identity" />
        <Card>
          <Text style={{ fontSize: 24, fontWeight: '900' }}>{t("Build your carrier profile")}</Text>
          <Text style={styles.muted}>{t("Creates your VelozOS driver identity, ecosystem role, and operational profile in Firestore.")}</Text>
          <Text style={[styles.muted, { marginTop: 8 }]}>{t('You have 14 days after signup to work on your document checklist. You may finish later without creating a new account.')}</Text>
          <TextInput placeholder={t("Full name")} value={displayName} onChangeText={setDisplayName} style={input} placeholderTextColor={palette.muted} />
          <Text style={label}>{t('Home state (required)')}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('Select home state')}
            accessibilityState={{ expanded: statePickerOpen }}
            onPress={() => setStatePickerOpen(true)}
            style={[input, { justifyContent: 'center' }]}
          >
            <Text style={{ color: homeState ? palette.ink : palette.muted }}>
              {homeState ? US_HOME_STATES.find((state) => state.code === homeState)?.name : t('Select home state')}
            </Text>
          </Pressable>
          <Text style={[styles.muted, { marginTop: 8 }]}>{t('Choose the state where you are based, not your current trip location.')}</Text>
          <Modal visible={statePickerOpen} transparent animationType="slide" onRequestClose={() => setStatePickerOpen(false)}>
            <View style={{ flex: 1, justifyContent: 'center', backgroundColor: legacyColor(appearanceMode, 'rgba(0,0,0,0.65)'), padding: 24 }}>
              <View style={{ maxHeight: '80%', backgroundColor: palette.cloud, borderRadius: 16, padding: 16 }}>
                <Text style={{ color: palette.ink, fontSize: 20, fontWeight: '900' }}>{t('Select home state')}</Text>
                <ScrollView keyboardShouldPersistTaps="handled">
                  {US_HOME_STATES.map((state) => (
                    <Pressable key={state.code} accessibilityRole="button" accessibilityState={{ selected: homeState === state.code }}
                      onPress={() => { setHomeState(state.code); setStatePickerOpen(false); }}
                      style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: palette.line }}>
                      <Text style={{ color: homeState === state.code ? palette.blue : palette.ink }}>{state.name} ({state.code})</Text>
                    </Pressable>
                  ))}
                </ScrollView>
                <Pressable accessibilityRole="button" onPress={() => setStatePickerOpen(false)} style={{ paddingVertical: 14 }}>
                  <Text style={{ color: palette.blue, fontWeight: '900' }}>{t('Cancel')}</Text>
                </Pressable>
              </View>
            </View>
          </Modal>
          <TextInput placeholder={t("Email")} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" style={input} placeholderTextColor={palette.muted} />
          <TextInput placeholder={t("Password (6+ chars)")} value={password} onChangeText={setPassword} secureTextEntry style={input} placeholderTextColor={palette.muted} />
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <TextInput placeholder={t("Trucks (max 5)")} value={truckCount} onChangeText={setTruckCount} keyboardType="number-pad" style={[input, { flex: 1 }]} placeholderTextColor={palette.muted} />
            <TextInput placeholder={t("Trailers (max 5)")} value={trailerCount} onChangeText={setTrailerCount} keyboardType="number-pad" style={[input, { flex: 1 }]} placeholderTextColor={palette.muted} />
          </View>

          <Text style={label}>{t("License")}</Text>
          <Selector
            options={[{ label: 'CDL', value: 'CDL' }, { label: 'Non-CDL', value: 'Non-CDL' }]}
            value={cdlStatus}
            onChange={setCdlStatus}
          />
          <Text style={label}>{t("Transport")}</Text>
          <Selector
            options={[{ label: 'Open', value: 'Open' }, { label: 'Enclosed', value: 'Enclosed' }]}
            value={transportType}
            onChange={setTransportType}
          />
          <DriverClassificationFields operatingType={operatingType} compensationType={compensationType}
            setOperatingType={setOperatingType} setCompensationType={setCompensationType} disabled={loading} />
          {operatingType === 'own_authority' ? (
            <View>
              <Text style={label}>{t('Carrier setup')}</Text>
              <Selector
                options={[{ label: 'Owner Operator', value: 'Owner Operator' }, { label: 'Fleet', value: 'Fleet' }]}
                value={carrierType}
                onChange={setCarrierType}
              />
            </View>
          ) : null}

          {error ? (
            <Text style={{ color: palette.red, fontWeight: '800', marginTop: 14 }}>{t(error)}</Text>
          ) : null}

          <View style={{ marginTop: 18 }}>
            <ActionButton
              label={loading ? 'Creating account…' : 'Create VelozOS Driver Account'}
              tone="blue"
              onPress={loading ? undefined : onSubmit}
            />
          </View>
          {loading ? (
            <View style={{ marginTop: 12, alignItems: 'center' }}>
              <ActivityIndicator color={palette.blue} />
            </View>
          ) : null}
          <View style={{ marginTop: 16, alignItems: 'center' }}>
            <Link href="/login" style={{ color: palette.cyan, fontWeight: '900' }}>
              Already have an account? Sign in
            </Link>
          </View>
        </Card>
      </ScrollView>
    </Screen>
  );
}

const inputVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
  minHeight: 54,
  borderRadius: 16,
  backgroundColor: palette.cloud,
  paddingHorizontal: 14,
  marginTop: 12,
  borderWidth: 1,
  borderColor: palette.line,
  fontWeight: '700' as const,
  color: palette.ink,
}; });

const labelVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
  marginTop: 16,
  marginBottom: 8,
  fontSize: 12,
  fontWeight: '900' as const,
  color: palette.muted,
  letterSpacing: 1,
  textTransform: 'uppercase' as const,
}; });
