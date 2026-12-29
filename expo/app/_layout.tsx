import { AppearanceProvider, useAppearance } from '@/providers/appearance';
import { legacyColor } from '@/constants/appearance';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack, useRouter, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, View } from 'react-native';
import { AppearanceText as Text } from '@/components/AppearanceText';
import * as Haptics from 'expo-haptics';
import { LifeBuoy, MessageSquare } from 'lucide-react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';

import { AuthProvider, useAuth } from '@/providers/auth';
import { EcosystemProvider } from '@/providers/ecosystem';
import { ReadStateProvider, useReadState } from '@/providers/readState';
import { LanguageProvider, useLanguage } from '@/providers/language';
import { DriverLoadProvider } from '@/providers/driverLoads';
import { VinSecurityProvider } from '@/providers/vinSecurity';
import { DriverStatusProvider } from '@/providers/driverStatus';
import { DriverNavigationProvider } from '@/providers/driverNavigation';
import { EmergencyCommandProvider, useActiveSos, useEmergencyCommand, useEmergencyReturnAlert } from '@/providers/emergencyCommand';
import { NavigateSheet } from '@/components/NavigateSheet';
import { ArrivalPrompt } from '@/components/ArrivalPrompt';
// Side-effect import: registers the background location TaskManager task at
// top-level scope so iOS can relaunch the app directly into it.
import '@/services/locationTracking';
import { useEcosystem } from '@/providers/ecosystem';
import { useDriverStatus } from '@/providers/driverStatus';
import { initNetworkMonitor } from '@/services/networkMonitor';
import { initSyncQueue } from '@/services/syncQueue';
import { runCacheMigration } from '@/services/cacheMigration';
import { SyncStatus } from '@/components/SyncStatus';
import { getFirebaseFirestore } from '@/services/firebase';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { unreadIncoming, type EmergencyMessage } from '@/utils/emergencyResponse';

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

function AuthGate({ children }: { children: React.ReactNode }) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const { status } = useAuth();
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (status === 'loading') return;
    const seg0 = segments[0] as string | undefined;
    const inTabs = seg0 === '(tabs)';
    const onAuthScreen = seg0 === 'login' || seg0 === 'signup' || seg0 === 'forgot-password';

    if (status === 'authed' && onAuthScreen) {
      router.replace('/(tabs)');
    } else if (status !== 'authed' && inTabs) {
      router.replace('/login');
    } else if (status === 'wrong-role' && !onAuthScreen) {
      router.replace('/login');
    }
  }, [status, segments, router]);

  if (status === 'loading') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.void }}>
        <ActivityIndicator color={palette.blue} size="large" />
      </View>
    );
  }
  return <>{children}</>;
}

/** Foreground-only alert using the same authorized message stream as chat.
 * No new collection, permissions, push token, or message write. */
function EmergencyIncomingBanner({ activeSosId, conversationId }: { activeSosId: string | null; conversationId?: string }) {
  const { palette } = useAppearance();
  const { t } = useLanguage();
  const { user, status } = useAuth();
  const router = useRouter();
  const segments = useSegments();
  const insets = useSafeAreaInsets();
  const { conversations: seen, hydrated } = useReadState();
  const uid = user?.uid;
  const key = uid && activeSosId && conversationId ? `${uid}:${activeSosId}:${conversationId}` : '';
  const [snapshot, setSnapshot] = useState<{ key: string; messages: EmergencyMessage[] }>({ key: '', messages: [] });
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const lastAlert = useRef({ key: '', message: '' });
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (!key || !conversationId || status !== 'authed') return;
    let active = true;
    let stop: (() => void) | undefined;
    try {
      stop = onSnapshot(query(collection(getFirebaseFirestore(), 'messages'), where('conversationId', '==', conversationId)), { includeMetadataChanges: true }, snap => {
      // Only server-confirmed messages may trigger an emergency alert.
      if (!active || snap.metadata.fromCache) return;
      setSnapshot({ key, messages: snap.docs.filter(d => !d.metadata.hasPendingWrites).map(d => ({ ...d.data(), id: d.id })) });
    }, () => { if (active) setSnapshot({ key: '', messages: [] }); });
    } catch { setSnapshot({ key: '', messages: [] }); }
    return () => { active = false; stop?.(); };
  }, [key, conversationId, status]);
  const unread = key && snapshot.key === key && uid && conversationId && hydrated
    ? unreadIncoming(snapshot.messages, uid, seen[conversationId] ?? 0) : [];
  const newest = unread[0];
  const canNotify = status === 'authed' && foreground && !!newest;
  useEffect(() => {
    if (!canNotify || !newest) return;
    const message = `${newest.id}:${newest.at}`;
    if (lastAlert.current.key === key && lastAlert.current.message === message) return;
    lastAlert.current = { key, message };
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  }, [canNotify, key, newest?.id, newest?.at]);
  const route = segments[0] as string | undefined;
  if (!canNotify || !conversationId || route === 'login' || route === 'signup') return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLiveRegion="assertive"
      accessibilityLabel={`${unread.length} ${t('unread emergency messages')}. ${t('Open emergency command')}`}
      onPress={() => router.push({ pathname: '/conversation', params: { id: conversationId } } as never)}
      style={{ position: 'absolute', left: 12, right: 12, top: insets.top + 74, padding: 12,
        flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12,
        backgroundColor: '#B91C1C', borderColor: palette.white, borderWidth: 1, zIndex: 30, elevation: 24 }}>
      <MessageSquare size={22} color="#FFFFFF" />
      <View style={{ flex: 1 }}>
        <Text style={{ color: '#FFFFFF', fontWeight: '900' }}>{t('Emergency Ops message')} • {unread.length}</Text>
        <Text style={{ color: '#FFFFFF' }}>{t('Open messages to respond')}</Text>
      </View>
    </Pressable>
  );
}

function FloatingEmergencyButton() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const { t } = useLanguage();
  const router = useRouter();
  const segments = useSegments();
  const insets = useSafeAreaInsets();
  const { alerts } = useEcosystem();
  const { mode } = useDriverStatus();
  const { createEmergencyCaseFromSosPress } = useEmergencyCommand();
  const { activeSosId } = useActiveSos();
  const emergencyAlert = useEmergencyReturnAlert(activeSosId);
  const seg0 = segments[0] as string | undefined;
  const hidden = seg0 === 'login' || seg0 === 'signup' || seg0 === 'forgot-password';
  const activeEmergency = emergencyAlert.hasActiveSos || alerts.some((a) => a.kind === 'emergency' && a.severity === 'critical') || mode === 'emergency';
  const emergencyUnreadCount = emergencyAlert.unreadCount;
  const emergencyBadgeLabel = emergencyUnreadCount > 99 ? '99+' : String(emergencyUnreadCount);

  if (hidden) return null;

  return (
    <>
    <Pressable
      onPress={async () => {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
        if (activeSosId) {
          router.push('/(tabs)/emergency' as never);
          return;
        }
        try {
          const id = await createEmergencyCaseFromSosPress();
          if (id) {
            router.push({ pathname: '/emergency', params: { sosId: id } } as never);
            return;
          }
        } catch (e) {
          console.log('[emergency] SOS case creation failed', e);
        }
        router.push('/emergency' as never);
      }}
      accessibilityRole="button"
      accessibilityLabel={emergencyUnreadCount > 0 ? `${t('Open emergency command')}, ${emergencyBadgeLabel} ${t('unread emergency updates')}` : t('Open emergency command')}
      style={({ pressed }) => ({
        position: 'absolute',
        right: 16,
        top: insets.top + 8,
        minWidth: activeEmergency ? 116 : 58,
        height: 58,
        borderRadius: 29,
        paddingHorizontal: activeEmergency ? 16 : 0,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 8,
        backgroundColor: activeEmergency ? (appearanceMode === 'tactical' ? palette.red : '#B91C1C') : '#7A1218',
        borderWidth: 1.5,
        borderColor: activeEmergency ? palette.white : legacyColor(appearanceMode, 'rgba(255,255,255,0.32)'),
        shadowColor: palette.red,
        shadowOpacity: pressed ? 0.95 : 0.72,
        shadowRadius: activeEmergency ? 24 : 18,
        shadowOffset: { width: 0, height: 8 },
        elevation: 18,
        transform: [{ scale: pressed ? 0.94 : 1 }],
      })}
    >
      <LifeBuoy color={palette.white} size={22} />
      {activeEmergency ? <Text style={{ color: palette.white, fontSize: 12, fontWeight: '900', letterSpacing: 1, textTransform: 'uppercase' }}>{t('SOS active')}</Text> : null}
      {emergencyUnreadCount > 0 ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: -7,
            right: -7,
            minWidth: 23,
            height: 23,
            paddingHorizontal: 6,
            borderRadius: 12,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: palette.blue,
            borderWidth: 2,
            borderColor: palette.abyss,
            shadowColor: palette.blue,
            shadowOpacity: 0.8,
            shadowRadius: 8,
            shadowOffset: { width: 0, height: 2 },
            elevation: 20,
          }}
        >
          <Text style={{ color: palette.onAccent, fontSize: 11, fontWeight: '900', lineHeight: 13 }}>{emergencyBadgeLabel}</Text>
        </View>
      ) : null}
    </Pressable>
    <EmergencyIncomingBanner activeSosId={emergencyAlert.hasActiveSos ? activeSosId : null} conversationId={emergencyAlert.conversationId} />
    </>
  );
}

function RootLayoutNav() {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const { user } = useAuth();
  const { t } = useLanguage();

  useEffect(() => {
    initNetworkMonitor();
    // Run a one-time versioned cache migration on app launch to clear
    // obsolete operational data from older TestFlight/APK builds.
    runCacheMigration().catch((e) => console.log('[layout] cache migration failed', e));
  }, []);

  useEffect(() => {
    if (user?.uid) {
      initSyncQueue(user.uid);
    }
  }, [user?.uid]);

  return (
    <View style={{ flex: 1 }}>
      <Stack
        screenOptions={{
          // Only the active evidence signature session requests landscape.
          orientation: 'portrait_up',
          headerBackTitle: t('Back'),
          headerStyle: { backgroundColor: palette.abyss },
          headerTintColor: palette.chrome,
          headerShadowVisible: false,
          headerTitleStyle: {
            fontWeight: '900' as const,
            letterSpacing: 0.4,
            color: palette.chrome,
          } as { fontWeight: '900'; color: string },
          contentStyle: { backgroundColor: palette.void },
        }}
      >
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ title: t('Driver Login') }} />
        <Stack.Screen name="signup" options={{ title: t('Driver Setup') }} />
        <Stack.Screen name="forgot-password" options={{ title: t('Reset Password') }} />
        <Stack.Screen name="load-details" options={{ title: t('Load Intelligence') }} />
        <Stack.Screen name="emergency" options={{ title: t('Emergency Assistance') }} />
        <Stack.Screen name="inspection" options={{ title: t('Inspection Workflow') }} />
        <Stack.Screen name="documents" options={{ title: t('Document Wallet') }} />
        <Stack.Screen name="messages" options={{ title: t('Messages') }} />
        <Stack.Screen name="conversation" options={{ title: t('Conversation') }} />
        <Stack.Screen name="bol" options={{ title: t('BOL & Photos') }} />
        <Stack.Screen name="maintenance" options={{ title: t('Maintenance Center') }} />
        <Stack.Screen name="activity" options={{ title: t('Ecosystem Activity') }} />
        <Stack.Screen name="shipment-timeline" options={{ title: t('Shipment Timeline') }} />
        <Stack.Screen name="evidence" options={{ title: t('Vehicle Evidence') }} />
        <Stack.Screen name="vin-security" options={{ title: t('VIN Security') }} />
        <Stack.Screen name="scanner" options={{ headerShown: false, animation: 'slide_from_bottom' }} />
        <Stack.Screen name="weather" options={{ title: t('Weather & Risk Center') }} />
      </Stack>
      {user?.uid ? (
        <View
          style={{
            position: 'absolute',
            bottom: 100,
            alignSelf: 'center',
          }}
        >
          <SyncStatus driverId={user.uid} mode="floating" />
        </View>
      ) : null}
    </View>
  );
}

function AppearanceStatusBar() {
  const { mode } = useAppearance();
  return <StatusBar style={mode === "classic-light" ? "dark" : "light"} />;
}

export default function RootLayout() {
  useEffect(() => {
    SplashScreen.hideAsync();
  }, []);

  return (
    <AppearanceProvider>
    <QueryClientProvider client={queryClient}>
      <LanguageProvider>
      <AuthProvider>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <AppearanceStatusBar />
          <AuthGate>
            <EcosystemProvider>
              <ReadStateProvider>
                <DriverLoadProvider>
                  <VinSecurityProvider>
                    <DriverStatusProvider>
                      <DriverNavigationProvider>
                        <EmergencyCommandProvider>
                          <RootLayoutNav />
                          <NavigateSheet />
                          <ArrivalPrompt />
                          <FloatingEmergencyButton />
                        </EmergencyCommandProvider>
                      </DriverNavigationProvider>
                    </DriverStatusProvider>
                  </VinSecurityProvider>
                </DriverLoadProvider>
              </ReadStateProvider>
            </EcosystemProvider>
          </AuthGate>
        </GestureHandlerRootView>
      </AuthProvider>
      </LanguageProvider>
    </QueryClientProvider>
    </AppearanceProvider>
  );
}

