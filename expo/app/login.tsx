import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants } from '@/constants/appearance';
import { Link, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, TextInput, View } from 'react-native';
import { AppearanceText as Text } from '@/components/AppearanceText';
import { ActionButton, Card, Hero, Screen, getUiStyles } from '@/components/ui';

import { useAuth } from '@/providers/auth';
import { useLanguage } from '@/providers/language';
import { LanguageSelector } from '@/components/LanguageSelector';

export default function LoginScreen() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const input = inputVariants[appearanceMode];
  const styles = getUiStyles(appearanceMode);
  const router = useRouter();
  const { signIn } = useAuth();
  const { t } = useLanguage();
  const [email, setEmail] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = useCallback(async () => {
    setError(null);
    if (!email.trim() || !password) {
      setError(t('Email and password are required.'));
      return;
    }
    setLoading(true);
    try {
      await signIn(email, password);
      router.replace('/(tabs)');
    } catch (e) {
      // signIn already maps Firebase errors to distinct, user-safe messages
      // (credential vs network vs configuration vs authorization).
      const msg = e instanceof Error ? e.message : t('Unable to sign in.');
      setError(msg.replace('Firebase: ', ''));
    } finally {
      setLoading(false);
    }
  }, [email, password, signIn, router, t]);

  return (
    <Screen>
      <ScrollView contentContainerStyle={[styles.content, styles.centered]} keyboardShouldPersistTaps="handled">
        <LanguageSelector />
        <Hero
          eyebrow={t('VelozOS Identity')}
          title={t('Welcome back, driver')}
          body={t('Sign in with your VelozOS account. Driver-role access is verified securely against the ecosystem identity layer.')}
        />
        <Card>
          <TextInput
            placeholder={t('Email')}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            style={input}
            placeholderTextColor={palette.muted}
          />
          <TextInput
            placeholder={t('Password')}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            style={input}
            placeholderTextColor={palette.muted}
          />
          {error ? (
            <Text style={{ color: palette.red, fontWeight: '800', marginBottom: 10 }}>{t(error)}</Text>
          ) : null}
          <ActionButton
            label={loading ? t('Signing in…') : t('Login to Command Center')}
            tone="blue"
            onPress={loading ? undefined : onSubmit}
          />
          {loading ? (
            <View style={{ marginTop: 12, alignItems: 'center' }}>
              <ActivityIndicator color={palette.blue} />
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 16 }}>
            <Link href="/forgot-password" style={{ color: palette.blue, fontWeight: '800' }}>
              {t('Forgot password?')}
            </Link>
            <Link href="/signup" style={{ color: palette.cyan, fontWeight: '900' }}>
              {t('Create account')}
            </Link>
          </View>
        </Card>
      </ScrollView>
    </Screen>
  );
}

const inputVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return {
  minHeight: 56,
  borderRadius: 16,
  backgroundColor: palette.cloud,
  paddingHorizontal: 14,
  marginBottom: 12,
  borderWidth: 1,
  borderColor: palette.line,
  fontWeight: '700' as const,
  color: palette.ink,
}; });
