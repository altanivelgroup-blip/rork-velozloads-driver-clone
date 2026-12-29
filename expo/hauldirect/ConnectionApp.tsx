import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { AppearanceProvider, useAppearance } from '../providers/appearance';
import { LanguageProvider, useLanguage } from '../providers/language';
import { LanguageSelector } from '../components/LanguageSelector';
import { AppearanceText as Text } from '../components/AppearanceText';
import { ActionButton, Card, Hero, Screen, getUiStyles } from '../components/ui';
import { getHaulDirectAuth, readHaulDirectIdentity } from './firebase-auth';
import { ConnectionError, normalizeEmail, verifyDriverProfile, readPhase3Assignments, type CheckedDriver, type Phase3Snapshot, type AuthIdentity } from './connection';
import AssignmentBoard from './AssignmentBoard';

const apiOrigin = process.env.EXPO_PUBLIC_HAULDIRECT_API_ORIGIN;
const phase3Origin = process.env.EXPO_PUBLIC_HAULDIRECT_PHASE3_API_ORIGIN;
const phase3Enabled = Boolean(phase3Origin?.trim());

type Session = { uid: string; email: string; driver: CheckedDriver | null; pilot: Phase3Snapshot | null };
async function fetchPilot(identity: AuthIdentity): Promise<Phase3Snapshot> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15_000);
  try { return await readPhase3Assignments({ apiOrigin: phase3Origin, identity, signal: abort.signal }); }
  finally { clearTimeout(timer); }
}
type Message = { en: string; es: string };
function connectionMessage(error: unknown): Message {
  const code = error instanceof ConnectionError ? error.code : (error as { code?: string } | null)?.code;
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
    case 'auth/invalid-email':
      return { en: 'Check your HaulDirect email and password.', es: 'Verifica tu correo y contraseña de HaulDirect.' };
    case 'auth/user-disabled':
    case 'driver-not-active':
      return { en: 'Ask your operator to activate your HaulDirect driver profile.', es: 'Pide a tu operador que active tu perfil de conductor de HaulDirect.' };
    case 'auth/network-request-failed':
    case 'backend-offline':
      return { en: 'The connection could not be verified. Try again later.', es: 'No se pudo verificar la conexión. Inténtalo más tarde.' };
    case 'auth/too-many-requests':
      return { en: 'Too many attempts. Wait before trying again.', es: 'Demasiados intentos. Espera antes de volver a intentarlo.' };
    case 'session-expired':
      return { en: 'Your session expired. Please sign in again.', es: 'Tu sesión expiró. Inicia sesión nuevamente.' };
    case 'wrong-backend':
    case 'firebase-config':
    case 'identity-mismatch':
    case 'invalid-profile':
      return { en: 'Connection blocked: HaulDirect identity or backend could not be verified.', es: 'Conexión bloqueada: no se pudo verificar la identidad o el servidor de HaulDirect.' };
    default:
      return { en: 'HaulDirect sign-in could not be completed. Contact your operator.', es: 'No se pudo iniciar sesión en HaulDirect. Contacta a tu operador.' };
  }
}

function ConnectionScreen() {
  const { palette, mode } = useAppearance();
  const { language } = useLanguage();
  const tr = (en: string, es: string) => language === 'es' ? es : en;
  const styles = getUiStyles(mode);
  const input = {
    minHeight: 56, borderRadius: 16, backgroundColor: palette.cloud,
    paddingHorizontal: 14, marginBottom: 12, borderWidth: 1,
    borderColor: palette.line, color: palette.ink, fontWeight: '700' as const,
  };
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Message | null>(null);
  const running = useRef(false);
  const foreground = useRef(AppState.currentState === 'active' || AppState.currentState == null);
  const [isForeground,setIsForeground] = useState(foreground.current);
  useEffect(() => {
    const listener=AppState.addEventListener('change',state=>{
      foreground.current=state==='active';
      setIsForeground(foreground.current);
      // On background the board is no longer current. Drop the local assignment
      // snapshot; do not start a network request or background tracking.
      if(!foreground.current) setSession(current=>current ? {...current,pilot:null}:null);
    });
    return ()=>listener.remove();
  },[]);

  async function onSignIn() {
    if (running.current) return;
    setError(null);
    if (!normalizeEmail(email) || !password) {
      setError({ en: 'Email and password are required.', es: 'Se requieren correo y contraseña.' });
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      const auth = getHaulDirectAuth();
      if (auth.currentUser) await signOut(auth);
      const credential = await signInWithEmailAndPassword(auth, normalizeEmail(email), password);
      const identity = await readHaulDirectIdentity(credential.user);
      let driver: CheckedDriver | null = null;
      let pilot: Phase3Snapshot | null = null;
      if (phase3Enabled) {
        pilot = await fetchPilot(identity);
        driver = pilot.driver;
      } else if ((apiOrigin ?? '').trim()) {
        // Only an explicitly configured, verified HaulDirect backend may
        // receive credentials. No operations or legacy collections are active.
        driver = await verifyDriverProfile({ apiOrigin, identity });
      }
      setSession({ uid: identity.uid, email: normalizeEmail(identity.email), driver, pilot: foreground.current ? pilot:null });
    } catch (err) {
      // Failed authorization never leaves an operational session behind.
      try { await signOut(getHaulDirectAuth()); } catch {}
      setSession(null);
      setError(connectionMessage(err));
    } finally {
      setPassword('');
      running.current = false;
      setBusy(false);
    }
  }

  async function refreshPilot() {
    if (running.current || !session?.driver || !phase3Enabled || !foreground.current) return;
    running.current = true;
    setBusy(true);
    // Do not retain stale records while rechecking assignment and driver access.
    setSession(current => current ? {...current,pilot:null}:null);
    try {
      const user=getHaulDirectAuth().currentUser;
      if(!user || user.uid!==session.uid) throw new ConnectionError('session-expired');
      const identity=await readHaulDirectIdentity(user);
      const pilot=await fetchPilot(identity);
      if (pilot.driver.id!==session.driver.id || getHaulDirectAuth().currentUser?.uid!==session.uid)
        throw new ConnectionError('identity-mismatch');
      if (foreground.current) setSession(current=>current?.uid===identity.uid?{...current,driver:pilot.driver,pilot}:null);
      setError(null);
    } catch(err) {
      setSession(null);
      setError(connectionMessage(err));
      try { await signOut(getHaulDirectAuth()); } catch {}
    } finally {
      running.current=false;
      setBusy(false);
    }
  }

  // Poll the opted-in pilot while visible only. No background GPS, sync or
  // cached assignments. Manual refresh remains available at any time.
  useEffect(()=>{
    if(!phase3Enabled || !session?.driver || !isForeground) return;
    if(!session.pilot && !running.current) void refreshPilot();
    const timer=setInterval(()=>{void refreshPilot();},30_000);
    return ()=>clearInterval(timer);
    // The profile/foreground transition—not every response—drives polling.
  },[session?.uid,session?.driver?.id,isForeground]);

  async function onSignOut() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      await signOut(getHaulDirectAuth());
      setError(null);
    } catch (err) {
      setError(connectionMessage(err));
    } finally {
      setSession(null);
      setPassword('');
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.void }}>
      <StatusBar style={mode === 'classic-light' ? 'dark' : 'light'} />
      <View style={{ paddingHorizontal: 18, paddingVertical: 14, backgroundColor: palette.abyss }}>
        <Text style={{ color: palette.chrome, fontSize: 18, fontWeight: '900' }}>HaulDirect Driver</Text>
      </View>
      <Screen>
        <ScrollView contentContainerStyle={[styles.content, styles.centered]} keyboardShouldPersistTaps="handled">
          <LanguageSelector />
          <Hero
            eyebrow="HaulDirect Identity"
            title={session
              ? tr('Connection verified', 'Conexión verificada')
              : tr('Welcome back, driver', 'Bienvenido, conductor')}
            body={session
              ? tr('Your Firebase session belongs to HaulDirect.', 'Tu sesión de Firebase pertenece a HaulDirect.')
              : tr('Sign in with your HaulDirect driver account.', 'Inicia sesión con tu cuenta de conductor de HaulDirect.')}
          />
          <Card>
            <Text style={{ color: palette.yellow, fontWeight: '900', marginBottom: 12 }}>
              {phase3Enabled ? tr('PHASE 3 DRIVER PILOT','PRUEBA DE CONDUCTOR FASE 3') : tr('CONNECTION TEST ONLY', 'SOLO PRUEBA DE CONEXIÓN')}
            </Text>
            {session ? (
              <>
                <Text style={{ color: palette.ink, marginBottom: 10 }}>{session.email}</Text>
                <Text style={{ color: palette.green, fontWeight: '800', marginBottom: 12 }}>
                  {tr('Firebase identity verified', 'Identidad de Firebase verificada')}
                </Text>
                <Text style={{ color: session.driver ? palette.green : palette.yellow, marginBottom: 16 }}>
                  {session.driver
                    ? tr('Active driver profile: ', 'Perfil de conductor activo: ') + session.driver.name
                    : tr('Driver profile not connected yet.', 'El perfil de conductor todavía no está conectado.')}
                </Text>
                <ActionButton label={tr('Sign out', 'Cerrar sesión')} tone="blue" disabled={busy} onPress={onSignOut} />
              </>
            ) : (
              <>
                <TextInput accessibilityLabel={tr('Email', 'Correo')} placeholder={tr('Email', 'Correo')}
                  value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false}
                  keyboardType="email-address" editable={!busy} style={input} placeholderTextColor={palette.muted} />
                <TextInput accessibilityLabel={tr('Password', 'Contraseña')} placeholder={tr('Password', 'Contraseña')}
                  value={password} onChangeText={setPassword} secureTextEntry editable={!busy}
                  style={input} placeholderTextColor={palette.muted} />
                <ActionButton label={busy ? tr('Signing in…', 'Iniciando sesión…') : tr('Sign in', 'Iniciar sesión')}
                  tone="blue" disabled={busy} onPress={onSignIn} />
                <Text style={{ color: palette.muted, marginTop: 12 }}>
                  {tr('Use a dedicated test driver account created by your HaulDirect operator.',
                    'Usa una cuenta de conductor de prueba creada por tu operador de HaulDirect.')}
                </Text>
              </>
            )}
            {error && <Text accessibilityRole="alert" style={{ color: palette.red, marginTop: 12, fontWeight: '800' }}>{error[language]}</Text>}
            {busy && <ActivityIndicator color={palette.blue} style={{ marginTop: 12 }} />}
          </Card>
          {phase3Enabled && session?.driver && <AssignmentBoard snapshot={isForeground ? session.pilot : null} busy={busy || !isForeground} onRefresh={()=>void refreshPilot()} />}
          <Card>
            <Text style={{ color: palette.ink, fontWeight: '900', marginBottom: 6 }}>{tr('Operational controls locked', 'Controles operativos bloqueados')}</Text>
            <Text style={{ color: palette.muted }}>
              {tr('Load updates, evidence capture, GPS, wallet, messages and emergency dispatch remain unavailable in this read-only checkpoint.',
                'Las actualizaciones, captura de evidencia, GPS, billetera, mensajes y despacho de emergencias no están disponibles en este punto de solo lectura.')}
            </Text>
          </Card>
        </ScrollView>
      </Screen>
    </SafeAreaView>
  );
}

export default function ConnectionApp() {
  return (
    <SafeAreaProvider>
      <AppearanceProvider>
        <LanguageProvider>
          <ConnectionScreen />
        </LanguageProvider>
      </AppearanceProvider>
    </SafeAreaProvider>
  );
}
