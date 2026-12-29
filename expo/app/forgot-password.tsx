import { useLanguage } from '@/providers/language';
import { useAppearance } from '@/providers/appearance';
import { useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ScrollView, TextInput, View } from 'react-native';
import { AppearanceText as Text } from '@/components/AppearanceText';
import { ActionButton, Card, Hero, Screen, getUiStyles } from '@/components/ui';

import { useAuth } from '@/providers/auth';

export default function ForgotPasswordScreen() {
  const { t } = useLanguage();
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = getUiStyles(appearanceMode);
  const router = useRouter();
  const { sendReset } = useAuth();
  const [email, setEmail] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = useCallback(async () => {
    setError(null);
    setMessage(null);
    if (!email.trim()) {
      setError('Enter your account email.');
      return;
    }
    setLoading(true);
    try {
      await sendReset(email);
      setMessage('Reset link sent. Check your email to continue.');
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Unable to send reset email.';
      setError(msg.replace('Firebase: ', ''));
    } finally {
      setLoading(false);
    }
  }, [email, sendReset]);

  return (
    <Screen>
      <ScrollView contentContainerStyle={[styles.content, styles.centered]} keyboardShouldPersistTaps="handled">
        <Hero
          eyebrow="Account Recovery"
          title="Reset access fast"
          body="We'll email a secure VelozOS reset link so you can get back on the road."
        />
        <Card>
          <TextInput
            placeholder={t("Email address")}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            keyboardType="email-address"
            placeholderTextColor={palette.muted}
            style={{
              minHeight: 56,
              borderRadius: 16,
              backgroundColor: palette.cloud,
              paddingHorizontal: 14,
              marginBottom: 12,
              borderWidth: 1,
              borderColor: palette.line,
              color: palette.ink,
              fontWeight: '700' as const,
            }}
          />
          {message ? (
            <Text style={{ color: palette.green, fontWeight: '800', marginBottom: 10 }}>{t(message)}</Text>
          ) : null}
          {error ? (
            <Text style={{ color: palette.red, fontWeight: '800', marginBottom: 10 }}>{t(error)}</Text>
          ) : null}
          <ActionButton
            label={loading ? 'Sending…' : 'Send Reset Link'}
            tone="blue"
            onPress={loading ? undefined : onSubmit}
          />
          <View style={{ marginTop: 16, alignItems: 'center' }}>
            <Text onPress={() => router.replace('/login')} style={{ color: palette.cyan, fontWeight: '900' }}>{t("Back to sign in")}</Text>
          </View>
        </Card>
      </ScrollView>
    </Screen>
  );
}
