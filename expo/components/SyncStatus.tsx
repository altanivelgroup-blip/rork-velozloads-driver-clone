import { useAppearance } from '@/providers/appearance';
import { appearanceTokens, buildAppearanceVariants, legacyColor } from '@/constants/appearance';
import React, { useEffect, useState, useRef, useCallback } from 'react';
import {
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  CloudUpload,
  RefreshCw,
  Upload,
  Wifi,
  WifiOff,
} from 'lucide-react-native';

import {
  getSyncSnapshot,
  retryAllFailed,
  retryItem,
  type SyncQueueItem,
  type SyncQueueSnapshot,
} from '@/services/syncQueue';
import {
  getNetworkSnapshot,
  isOnline,
  onNetworkChange,
  type NetworkSnapshot,
} from '@/services/networkMonitor';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useLanguage } from '@/providers/language';

/**
 * VelozLoads Driver — Sync Status UI Component.
 *
 * A persistent, non-intrusive upload status indicator that keeps the driver
 * informed about pending uploads without blocking their workflow. Designed
 * for the truck cab: glanceable, tactile, and never silent about failure.
 *
 * States:
 *   - Online, no pending: hidden (clean cockpit)
 *   - Uploading: animated upload icon + count
 *   - Pending (offline): "X items waiting for signal" with cloud-off icon
 *   - Failed: red alert with retry button
 *
 * The component auto-refreshes its snapshot when network state changes.
 */

/* ---------- types ---------- */

export type SyncStatusMode = 'floating' | 'inline' | 'compact';

type Props = {
  driverId?: string;
  /** Display mode — floating badge (global), inline bar (per-shipment), or compact dot. */
  mode?: SyncStatusMode;
  /** When provided, filters to items matching this scope (shipmentId or sosId). */
  scopeId?: string;
  /** Called when the user taps the indicator. */
  onPress?: () => void;
  /** Extra styles merged into the container. */
  style?: object;
};

/* ---------- sub-components ---------- */

function SpinningIcon({ children }: { children: React.ReactNode }) {
  const spin = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const anim = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 1200,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    anim.start();
    return () => anim.stop();
  }, [spin]);
  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  });
  return (
    <Animated.View style={{ transform: [{ rotate }] }}>
      {children}
    </Animated.View>
  );
}

function PulseDot({ color }: { color: string }) {
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(scale, { toValue: 1.6, duration: 700, easing: Easing.out(Easing.ease), useNativeDriver: true }),
        Animated.timing(scale, { toValue: 1, duration: 700, easing: Easing.in(Easing.ease), useNativeDriver: true }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [scale]);
  return (
    <Animated.View
      style={{
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: color,
        opacity: 0.9,
        transform: [{ scale }],
        shadowColor: color,
        shadowOpacity: 0.8,
        shadowRadius: 6,
      }}
    />
  );
}

/* ---------- main component ---------- */

export function SyncStatus({ driverId, mode = 'floating', scopeId, onPress, style }: Props) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  const { t } = useLanguage();
  const [snapshot, setSnapshot] = useState<SyncQueueSnapshot>({ items: [], pending: 0, uploading: 0, failed: 0, total: 0 });
  const [network, setNetwork] = useState<NetworkSnapshot | null>(null);
  const [retrying, setRetrying] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Refresh the sync snapshot periodically while visible.
  const refresh = useCallback(() => {
    const id = driverId;
    if (!id) return;
    getSyncSnapshot(id)
      .then((snap) => {
        if (scopeId) {
          const filtered = snap.items.filter((i) => i.scopeId === scopeId);
          setSnapshot({
            items: filtered,
            pending: filtered.filter((i) => i.status === 'pending').length,
            uploading: filtered.filter((i) => i.status === 'uploading').length,
            failed: filtered.filter((i) => i.status === 'failed').length,
            total: filtered.length,
          });
        } else {
          setSnapshot(snap);
        }
      })
      .catch(() => {});
  }, [driverId, scopeId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Poll every 3 seconds while visible.
  useEffect(() => {
    pollRef.current = setInterval(refresh, 3000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [refresh]);

  // Subscribe to network changes for connectivity display.
  useEffect(() => {
    getNetworkSnapshot().then(setNetwork).catch(() => {});
    const unsub = onNetworkChange((snap) => {
      setNetwork(snap);
      refresh(); // re-check queue on network change
    });
    return unsub;
  }, [refresh]);

  const handleRetry = useCallback(async () => {
    if (!driverId || retrying) return;
    setRetrying(true);
    Haptics.selectionAsync().catch(() => {});
    try {
      if (scopeId) {
        // Retry failed items for this scope only.
        const items = await getSyncSnapshot(driverId);
        for (const item of items.items) {
          if (item.scopeId === scopeId && item.status === 'failed') {
            await retryItem(driverId, item.id);
          }
        }
      } else {
        await retryAllFailed(driverId);
      }
      refresh();
    } catch {
      // Retry dispatch failed — the queue will self-recover.
    } finally {
      setRetrying(false);
    }
  }, [driverId, scopeId, retrying, refresh]);

  // Press animation ref — must be declared BEFORE any conditional return (Rules of Hooks).
  const pressing = useRef(new Animated.Value(0)).current;

  // Determine display state.
  const visible = snapshot.total > 0 || (network && !isOnline());
  const isOffline = network ? !isOnline() : false;
  const showFailed = snapshot.failed > 0;
  const showUploading = snapshot.uploading > 0;
  const showPending = snapshot.pending > 0;

  if (!visible) return null;

  const online = network?.status === 'online';
  const weak = network?.status === 'weak';

  // ---- COMPACT MODE (small dot with color) ----
  if (mode === 'compact') {
    const dotColor = showFailed ? palette.red : showUploading ? palette.statusCyan : showPending ? palette.yellow : palette.statusBlue;
    return (
      <Pressable onPress={onPress} hitSlop={8} style={style}>
        <View style={{ position: 'relative' }}>
          <PulseDot color={dotColor} />
        </View>
      </Pressable>
    );
  }

  // ---- INLINE MODE (horizontal bar) ----
  if (mode === 'inline') {
    const bgColor = showFailed ? legacyColor(appearanceMode, 'rgba(229,57,53,0.12)') : showUploading ? legacyColor(appearanceMode, 'rgba(34,211,238,0.08)') : showPending ? legacyColor(appearanceMode, 'rgba(245,184,46,0.08)') : legacyColor(appearanceMode, 'rgba(18,104,243,0.08)');
    const borderColor = showFailed ? legacyColor(appearanceMode, 'rgba(229,57,53,0.25)') : showUploading ? legacyColor(appearanceMode, 'rgba(34,211,238,0.2)') : showPending ? legacyColor(appearanceMode, 'rgba(245,184,46,0.2)') : legacyColor(appearanceMode, 'rgba(18,104,243,0.16)');

    return (
      <Pressable
        onPress={showFailed ? handleRetry : onPress}
        style={({ pressed }) => [
          styles.inlineBar,
          { backgroundColor: bgColor, borderColor, opacity: pressed ? 0.8 : 1 },
          style,
        ]}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {isOffline ? (
            <CloudOff color={palette.yellow} size={16} />
          ) : showUploading ? (
            <SpinningIcon>
              <RefreshCw color={palette.statusCyan} size={16} />
            </SpinningIcon>
          ) : showFailed ? (
            <AlertTriangle color={palette.red} size={16} />
          ) : showPending ? (
            <Upload color={palette.yellow} size={16} />
          ) : null}

          <Text style={styles.inlineText}>
            {isOffline
              ? t(snapshot.pending === 1 ? '{count} item waiting for signal' : '{count} items waiting for signal', { count: snapshot.pending })
              : showFailed
                ? t(snapshot.failed === 1 ? '{count} upload failed — tap to retry' : '{count} uploads failed — tap to retry', { count: snapshot.failed })
                : showUploading
                  ? t(snapshot.uploading === 1 ? 'Syncing {count} item…' : 'Syncing {count} items…', { count: snapshot.uploading })
                  : showPending
                    ? t(snapshot.pending === 1 ? '{count} item pending' : '{count} items pending', { count: snapshot.pending })
                    : t('Sync up to date')}
          </Text>
        </View>

        {showPending && !isOffline && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            {weak ? <Wifi color={palette.yellow} size={12} /> : <Wifi color={palette.blue} size={12} />}
            <Text style={styles.signalText}>{weak ? t('Weak') : online ? t('Online') : ''}</Text>
          </View>
        )}
      </Pressable>
    );
  }

  // ---- FLOATING MODE (default: pill badge) ----
  const scale = pressing.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 0.94],
  });

  const badgeColor = showFailed ? palette.red : showUploading ? palette.statusBlue : showPending ? palette.yellow : palette.statusBlue;
  const badgeBg = showFailed ? legacyColor(appearanceMode, 'rgba(229,57,53,0.15)') : showUploading ? appearanceMode === 'tactical' ? 'rgba(18,104,243,0.12)' : legacyColor(appearanceMode, 'rgba(18,104,243,0.12)') : legacyColor(appearanceMode, 'rgba(245,184,46,0.12)');

  return (
    <Animated.View style={[{ transform: [{ scale }] }, style]}>
      <Pressable
        onPress={showFailed ? handleRetry : onPress}
        onPressIn={() => {
          Animated.spring(pressing, { toValue: 1, useNativeDriver: true }).start();
        }}
        onPressOut={() => {
          Animated.spring(pressing, { toValue: 0, useNativeDriver: true }).start();
        }}
        style={[styles.floatingBadge, { backgroundColor: badgeBg, borderColor: `${badgeColor}44` }]}
      >
        {/* Icon */}
        {isOffline ? (
          <CloudOff color={palette.yellow} size={14} />
        ) : showUploading ? (
          <SpinningIcon>
            <RefreshCw color={palette.statusCyan} size={14} />
          </SpinningIcon>
        ) : showFailed ? (
          <AlertTriangle color={palette.red} size={14} />
        ) : showPending ? (
          <Upload color={palette.yellow} size={14} />
        ) : (
          <CheckCircle2 color={palette.green} size={14} />
        )}

        {/* Count */}
        {snapshot.total > 0 && (
          <Text style={[styles.badgeCount, { color: badgeColor }]}>
            {showFailed ? snapshot.failed : snapshot.pending + snapshot.uploading}
          </Text>
        )}

        {/* Label */}
        <Text style={styles.badgeLabel}>
          {t(isOffline ? 'Offline' : showFailed ? 'Failed' : showUploading ? 'Syncing' : showPending ? 'Pending' : 'Synced')}
        </Text>

        {/* Retry icon on failed */}
        {showFailed && retrying && (
          <SpinningIcon>
            <RefreshCw color={palette.red} size={12} />
          </SpinningIcon>
        )}
      </Pressable>
    </Animated.View>
  );
}

/* ---------- per-item status chip ---------- */

export type ItemSyncChipProps = {
  item?: SyncQueueItem;
  pendingCount?: number;
  failedCount?: number;
  onRetry?: () => void;
  style?: object;
};

/**
 * Small inline chip that shows the upload status of a single evidence item.
 * Used on shipment records to show "Pending" / "Uploading" / "Success" / "Failed"
 * directly on the thumbnail or evidence card.
 */
export function ItemSyncChip({ item, pendingCount, failedCount, onRetry, style }: ItemSyncChipProps) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  if (item) {
    const { status, attempts } = item;
    if (status === 'success') return null; // clean state — no chip needed

    if (status === 'uploading') {
      return (
        <View style={[styles.itemChip, { backgroundColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.12)'), borderColor: legacyColor(appearanceMode, 'rgba(34,211,238,0.3)') }, style]}>
          <SpinningIcon>
            <RefreshCw color={palette.statusCyan} size={10} />
          </SpinningIcon>
          <Text style={[styles.itemChipText, { color: palette.statusCyan }]}>Uploading…</Text>
        </View>
      );
    }

    if (status === 'failed') {
      return (
        <Pressable
          onPress={onRetry}
          style={({ pressed }) => [
            styles.itemChip,
            { backgroundColor: legacyColor(appearanceMode, 'rgba(229,57,53,0.12)'), borderColor: legacyColor(appearanceMode, 'rgba(229,57,53,0.3)'), opacity: pressed ? 0.7 : 1 },
            style,
          ]}
        >
          <AlertTriangle color={palette.red} size={10} />
          <Text style={[styles.itemChipText, { color: palette.red }]}>
            {attempts >= 8 ? 'Failed' : `Retry ${attempts}/8`}
          </Text>
        </Pressable>
      );
    }

    // pending
    return (
      <View style={[styles.itemChip, { backgroundColor: legacyColor(appearanceMode, 'rgba(245,184,46,0.1)'), borderColor: legacyColor(appearanceMode, 'rgba(245,184,46,0.25)') }, style]}>
        <Upload color={palette.yellow} size={10} />
        <Text style={[styles.itemChipText, { color: palette.yellow }]}>Pending</Text>
      </View>
    );
  }

  // Aggregate mode (pendingCount / failedCount).
  if (failedCount && failedCount > 0) {
    return (
      <Pressable
        onPress={onRetry}
        style={({ pressed }) => [
          styles.itemChip,
          { backgroundColor: legacyColor(appearanceMode, 'rgba(229,57,53,0.12)'), borderColor: legacyColor(appearanceMode, 'rgba(229,57,53,0.3)'), opacity: pressed ? 0.7 : 1 },
          style,
        ]}
      >
        <AlertTriangle color={palette.red} size={10} />
        <Text style={[styles.itemChipText, { color: palette.red }]}>{failedCount} failed</Text>
      </Pressable>
    );
  }

  if (pendingCount && pendingCount > 0) {
    return (
      <View style={[styles.itemChip, { backgroundColor: legacyColor(appearanceMode, 'rgba(245,184,46,0.1)'), borderColor: legacyColor(appearanceMode, 'rgba(245,184,46,0.25)') }, style]}>
        <Upload color={palette.yellow} size={10} />
        <Text style={[styles.itemChipText, { color: palette.yellow }]}>{pendingCount} pending</Text>
      </View>
    );
  }

  return null;
}

/* ---------- offline banner ---------- */

export type OfflineBannerProps = {
  network?: NetworkSnapshot | null;
  style?: object;
};

/** Full-width offline banner shown at the top of screens when connectivity is lost. */
export function OfflineBanner({ network, style }: OfflineBannerProps) {
  const { palette, statusColors, glow, shadow, mode: appearanceMode } = useAppearance();
  const styles = stylesVariants[appearanceMode];
  const [currentNetwork, setCurrentNetwork] = useState<NetworkSnapshot | null>(network ?? null);

  useEffect(() => {
    if (!network) {
      getNetworkSnapshot().then(setCurrentNetwork).catch(() => {});
    }
  }, [network]);

  const isOffline = currentNetwork ? !isOnline() : false;
  if (!isOffline) return null;

  return (
    <View style={[styles.offlineBanner, style]}>
      <WifiOff color={palette.white} size={14} />
      <Text style={styles.offlineText}>
        {currentNetwork?.status === 'offline' ? 'No connection — uploads queued' : 'Weak signal — sync may be delayed'}
      </Text>
    </View>
  );
}

/* ---------- styles ---------- */

const stylesVariants = buildAppearanceVariants((appearanceMode) => { const { palette, statusColors, glow, shadow } = appearanceTokens(appearanceMode); return StyleSheet.create({
  floatingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeCount: {
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.3,
    minWidth: 18,
    textAlign: 'center',
  },
  badgeLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: palette.muted,
    letterSpacing: 0.2,
  },
  inlineBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  inlineText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.chrome,
    letterSpacing: 0.2,
  },
  signalText: {
    fontSize: 10,
    fontWeight: '600',
    color: palette.muted,
    letterSpacing: 0.3,
  },
  itemChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  itemChipText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 16,
    backgroundColor: legacyColor(appearanceMode, 'rgba(245,184,46,0.15)'),
    borderBottomWidth: 1,
    borderBottomColor: legacyColor(appearanceMode, 'rgba(245,184,46,0.25)'),
  },
  offlineText: {
    fontSize: 12,
    fontWeight: '600',
    color: palette.chrome,
    letterSpacing: 0.2,
  },
}); });
