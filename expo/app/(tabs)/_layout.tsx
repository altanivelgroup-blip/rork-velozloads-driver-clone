import { useAppearance } from '@/providers/appearance';
import { accentForeground } from '@/constants/appearance';
import { Tabs } from 'expo-router';
import { CircleDollarSign, LayoutDashboard, Route, ShieldAlert, Truck, UserRound } from 'lucide-react-native';
import React from 'react';
import { useWindowDimensions, View } from 'react-native';

import { useActivityUnread, useShipmentUnread } from '@/providers/readState';
import { useEcosystem } from '@/providers/ecosystem';
import { useActiveSos, useEmergencyReturnAlert } from '@/providers/emergencyCommand';
import { useLanguage } from '@/providers/language';

export default function TabLayout() {
  const { width } = useWindowDimensions();
  const { palette, mode: appearanceMode } = useAppearance();
  const { t } = useLanguage();
  const { activeShipment } = useEcosystem();
  const { count: unreadActivity } = useActivityUnread();
  const shipUnread = useShipmentUnread(activeShipment?.id);
  const { activeSosId, hasActiveSos } = useActiveSos();
  const emergencyAlert = useEmergencyReturnAlert(activeSosId);

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: palette.cyan,
        tabBarInactiveTintColor: palette.chromeMuted,
        tabBarStyle: { height: 88, paddingTop: 10, paddingBottom: 18, backgroundColor: palette.abyss, borderTopWidth: 1, borderTopColor: palette.hairline },
        tabBarLabelStyle: { fontSize: width >= 600 ? 13 : 11, fontWeight: '800' as const, letterSpacing: 0 },
        tabBarBadgeStyle: { backgroundColor: palette.blue, color: palette.onAccent, fontWeight: '900' as const, fontSize: 11 },
        headerStyle: { backgroundColor: palette.abyss },
        headerShadowVisible: false,
        headerTitleStyle: { fontWeight: '900' as const, color: palette.chrome, letterSpacing: 0.4 },
        headerRight: () => null,
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: t('Dashboard'),
          tabBarIcon: ({ color }) => <LayoutDashboard color={color} size={22} />,
          tabBarBadge: unreadActivity > 0 ? (unreadActivity > 99 ? '99+' : String(unreadActivity)) : undefined,
        }}
      />
      <Tabs.Screen name="loads" options={{ title: t('Loads'), tabBarIcon: ({ color }) => <Truck color={color} size={22} /> }} />
      <Tabs.Screen
        name="trips"
        options={{
          title: t('Trips'),
          tabBarIcon: ({ color }) => <Route color={color} size={22} />,
          tabBarBadge: shipUnread.count > 0 ? (shipUnread.count > 99 ? '99+' : String(shipUnread.count)) : undefined,
          tabBarBadgeStyle: { backgroundColor: shipUnread.hasCritical ? palette.red : shipUnread.hasAttention ? palette.yellow : palette.blue, color: appearanceMode === 'tactical' ? (shipUnread.hasCritical ? palette.white : palette.onAccent) : accentForeground(appearanceMode, shipUnread.hasCritical ? palette.red : shipUnread.hasAttention ? palette.yellow : palette.blue), fontWeight: '900' as const, fontSize: 11 },
          tabBarActiveBackgroundColor: 'transparent',
        }}
      />
      <Tabs.Screen
        name="emergency"
        options={{
          title: t('Emergency'),
          tabBarBadge: emergencyAlert.unreadCount > 0 ? (emergencyAlert.unreadCount > 99 ? '99+' : String(emergencyAlert.unreadCount)) : undefined,
          tabBarBadgeStyle: { backgroundColor: palette.red, color: accentForeground(appearanceMode, palette.red), fontWeight: '900' as const, fontSize: 11 },
          tabBarIcon: ({ color }) => (
            <View>
              <ShieldAlert color={hasActiveSos ? palette.red : color} size={22} />
              {hasActiveSos ? (
                <View
                  style={{
                    position: 'absolute',
                    top: -3,
                    right: -5,
                    width: emergencyAlert.hasUnread ? 13 : 11,
                    height: emergencyAlert.hasUnread ? 13 : 11,
                    borderRadius: 7,
                    backgroundColor: emergencyAlert.hasUnread ? palette.yellow : palette.red,
                    borderWidth: 1.5,
                    borderColor: palette.abyss,
                  }}
                />
              ) : null}
            </View>
          ),
          tabBarActiveTintColor: palette.red,
        }}
      />
      <Tabs.Screen name="wallet" options={{ title: t('Wallet'), tabBarIcon: ({ color }) => <CircleDollarSign color={color} size={22} /> }} />
      <Tabs.Screen name="profile" options={{ title: t('Profile'), tabBarIcon: ({ color }) => <UserRound color={color} size={22} /> }} />
    </Tabs>
  );
}
