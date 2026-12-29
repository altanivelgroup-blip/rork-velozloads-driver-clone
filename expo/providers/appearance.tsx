import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { appearanceTokens, parseAppearance, type AppearanceMode } from '@/constants/appearance';

const storageKey = 'hauldirect.driver.appearance.v1';
type Value = ReturnType<typeof appearanceTokens> & { mode: AppearanceMode; setMode: (mode: AppearanceMode) => void; storageError: boolean };
const AppearanceContext = createContext<Value>({ ...appearanceTokens('tactical'), mode: 'tactical', setMode: () => {}, storageError: false });
export function AppearanceProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<AppearanceMode>('tactical');
  const [storageError, setStorageError] = useState(false);
  const chosen = useRef(false);
  const pending = useRef(Promise.resolve());
  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(storageKey).then(value => { if (active && !chosen.current) setModeState(parseAppearance(value)); }).catch(() => { if (active) setStorageError(true); });
    return () => { active = false; };
  }, []);
  const value = useMemo<Value>(() => ({
    ...appearanceTokens(mode), mode, storageError,
    setMode: next => {
      chosen.current = true;
      setModeState(next);
      pending.current = pending.current.catch(() => {}).then(() => AsyncStorage.setItem(storageKey, next)).then(() => setStorageError(false), () => setStorageError(true));
    },
  }), [mode, storageError]);
  return <AppearanceContext.Provider value={value}>{children}</AppearanceContext.Provider>;
}
export const useAppearance = () => useContext(AppearanceContext);
