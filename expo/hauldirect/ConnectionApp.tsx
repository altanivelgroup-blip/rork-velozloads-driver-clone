import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, ScrollView, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { signInWithEmailAndPassword, signOut } from 'firebase/auth';
import { AppearanceProvider, useAppearance } from '../providers/appearance';
import { LanguageProvider, useLanguage } from '../providers/language';
import { LanguageSelector } from '../components/LanguageSelector';
import { AppearanceText as Text } from '../components/AppearanceText';
import { ActionButton, Card, Hero, Screen, getUiStyles } from '../components/ui';
import { getHaulDirectAuth, readHaulDirectIdentity } from './firebase-auth';
import { liveFleet, liveEquipment, type LiveEquipmentChange, readLiveEvidencePhoto, verifyLiveFleetIdentity, ConnectionError, normalizeEmail, verifyDriverProfile, verifyFirebaseDriverIdentity, readFirebaseDriverAssignments, readPhase3Assignments, type CheckedDriver, type Phase3Snapshot, type AuthIdentity, readPhase4Assignments, advancePhase4, uploadPhase4, downloadPhase4Document, downloadLiveFleetDocument, Phase4Error, type Phase4Snapshot, type Phase4Assignment, type Phase4Upload, type Phase4Phase, resolveIntegratedPreview } from './connection';
import AssignmentBoard from './AssignmentBoard';
import Phase4Board from './Phase4Board';
import Phase5Board from './Phase5Board';
import EquipmentProfile from './EquipmentProfile';
import LiveMessageCenter from './LiveMessageCenter';
import LiveTrackingBoard from './LiveTrackingBoard';

const field = process.env.EXPO_PUBLIC_HAULDIRECT_FIELD === '1';
const firebasePilot = process.env.EXPO_PUBLIC_HAULDIRECT_FIREBASE_PILOT === '1';
const apiOrigin = process.env.EXPO_PUBLIC_HAULDIRECT_API_ORIGIN;
const phase3Origin = process.env.EXPO_PUBLIC_HAULDIRECT_PHASE3_API_ORIGIN;
const phase3Enabled = !firebasePilot && Boolean(phase3Origin?.trim());
const phase4Origin = process.env.EXPO_PUBLIC_HAULDIRECT_PHASE4_API_ORIGIN;
const phase4Enabled = field || (!firebasePilot && Boolean(phase4Origin?.trim()));
const configuredPhase5Origin=process.env.EXPO_PUBLIC_HAULDIRECT_PHASE5_API_ORIGIN;
let phase5Origin:string|null=null,phase5ConfigurationInvalid=false;
try{phase5Origin=field || firebasePilot?null:resolveIntegratedPreview(phase4Origin,configuredPhase5Origin);}catch{phase5ConfigurationInvalid=true;}
const firebasePilotConfigurationInvalid = (field && firebasePilot) || (field || firebasePilot) && [apiOrigin,phase3Origin,phase4Origin,configuredPhase5Origin].some(v=>!!v?.trim());
const phase5Enabled=!!phase5Origin;
const pilotEnabled = firebasePilot || phase3Enabled || phase4Enabled;
type PilotSnapshot = Phase3Snapshot | Phase4Snapshot;

type Session = { uid: string; email: string; driver: CheckedDriver | null; pilot: PilotSnapshot | null };
async function fetchPilot(identity: AuthIdentity, verifiedDriver?: CheckedDriver): Promise<PilotSnapshot> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15_000);
  try {
    if (field) {
      if(!verifiedDriver)throw new ConnectionError('identity-mismatch');
      return await liveFleet({identity,signal:abort.signal,expectedDriverId:verifiedDriver.id});
    }
    if (firebasePilot) {
      if (!verifiedDriver) throw new ConnectionError('invalid-profile');
      return await readFirebaseDriverAssignments({identity,signal:abort.signal},verifiedDriver);
    }
    return phase4Enabled ? await readPhase4Assignments({ apiOrigin:phase4Origin, identity, signal:abort.signal }) : await readPhase3Assignments({ apiOrigin: phase3Origin, identity, signal: abort.signal }); }
  finally { clearTimeout(timer); }
}
type Message = { en: string; es: string };
async function checkFirebasePilotIdentity(identity: AuthIdentity): Promise<CheckedDriver> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 15_000);
  try { return await verifyFirebaseDriverIdentity({identity,signal:abort.signal}); }
  finally { clearTimeout(timer); }
}
async function checkFieldIdentity(identity:AuthIdentity):Promise<CheckedDriver>{
  const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),15000);
  try{return await verifyLiveFleetIdentity({identity,signal:abort.signal});}
  finally{clearTimeout(timer);}
}
const assignmentUnavailable: Message = {
  en: 'Signed in. The assigned shipments service is not available or could not be verified. No shipments are shown; retry when it is connected.',
  es: 'Sesión iniciada. El servicio de envíos asignados no está disponible o no se pudo verificar. No se muestran envíos; vuelve a intentar cuando esté conectado.',
};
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
      if (field) return {en:'This account needs active driver or operator access in HaulDirect Dispatch.',es:'Esta cuenta necesita acceso activo de conductor u operador en HaulDirect.'};
      return { en: 'Ask your operator to activate your HaulDirect driver profile.', es: 'Pide a tu operador que active tu perfil de conductor de HaulDirect.' };
    case 'auth/network-request-failed':
    case 'backend-offline':
      return { en: 'The connection could not be verified. Try again later.', es: 'No se pudo verificar la conexión. Inténtalo más tarde.' };
    case 'auth/too-many-requests':
      return { en: 'Too many attempts. Wait before trying again.', es: 'Demasiados intentos. Espera antes de volver a intentarlo.' };
    case 'session-expired':
      return { en: 'Your session expired. Please sign in again.', es: 'Tu sesión expiró. Inicia sesión nuevamente.' };
    case 'backend-update-required':
      return {en:'HaulDirect Dispatch needs the matching backend release before this field app can connect. Your password is not the problem.',es:'El despacho de HaulDirect requiere la versión compatible del servidor. Tu contraseña no es el problema.'};
    case 'wrong-backend':
    case 'firebase-config':
    case 'identity-mismatch':
    case 'invalid-profile':
    case 'invalid_snapshot':
      return { en: 'Connection blocked: HaulDirect identity or backend could not be verified.', es: 'Conexión bloqueada: no se pudo verificar la identidad o el servidor de HaulDirect.' };
    case 'stale':
    case 'not_assigned':
      return {en:'Assignment changed. Refresh before trying again.',es:'La asignación cambió. Actualiza antes de intentar de nuevo.'};
    case 'evidence_required':
    case 'evidence_locked':
    case 'phase_locked':
    case 'evidence_held':
    case 'evidence_unavailable':
    case 'photo_required':
      return {en:'Evidence is missing, sealed or needs operator review. Refresh the test shipment.',es:'Falta evidencia, está sellada o necesita revisión. Actualiza el envío de prueba.'};
    case 'image_too_large':
    case 'invalid_image':
    case 'signer_required':
      return {en:'Capture a valid test image or signature before saving.',es:'Captura una imagen o firma de prueba válida antes de guardar.'};
    case 'document_locked':
    case 'document_too_large':
    case 'document_unavailable':
      return {en:'The document is not ready or could not be generated.',es:'El documento no está listo o no se pudo generar.'};
    case 'pilot_disabled':
    case 'pilot_not_connected':
    case 'pilot_unavailable':
      return {en:'The connected pilot is not available. Ask your operator to verify the test preview.',es:'La prueba conectada no está disponible. Pide al operador que revise la vista de prueba.'};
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
  const captureLock=useRef(false);
  const [capturing,setCapturing]=useState(false);
  const [profileOpen,setProfileOpen]=useState(false);
  const [messagesOpen,setMessagesOpen]=useState(false);
  const setCapture=(active:boolean)=>{captureLock.current=active;setCapturing(active);};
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

  useEffect(()=>{if(!isForeground&&messagesOpen){setMessagesOpen(false);setCapture(false);}},[isForeground,messagesOpen]);
  useEffect(()=>{if(!isForeground&&profileOpen){setProfileOpen(false);setCapture(false);}},[isForeground,profileOpen]);
  async function onSignIn() {
    if (running.current || (error && !password)) return;
    if(firebasePilotConfigurationInvalid){setError({en:'This build has obsolete preview settings. Use the HaulDirect Firebase pilot build.',es:'Esta compilación tiene una configuración de vista previa obsoleta. Usa la compilación de Firebase de HaulDirect.'});return;}
    if(phase5ConfigurationInvalid){setError({en:'Integrated test preview configuration is invalid. Sign-in is disabled.',es:'La configuración de prueba integrada no es válida. Inicio de sesión deshabilitado.'});return;}
    setError(null);
    setCapture(false);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalizeEmail(email)) || /@gmail\.coma$/i.test(email.trim())) {
      setError({en:'Check the email address, including the ending.',es:'Revisa el correo, incluida la terminación.'});
      return;
    }
    if (!password) {
      setError({ en: 'Enter your password.', es: 'Ingresa tu contraseña.' });
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      const auth = getHaulDirectAuth();
      if (auth.currentUser) await signOut(auth);
      const credential = await signInWithEmailAndPassword(auth, normalizeEmail(email), password);
      const identity = await readHaulDirectIdentity(credential.user, false);
      let driver: CheckedDriver | null = null;
      let pilot: PilotSnapshot | null = null;
      if(field){
        driver=await checkFieldIdentity(identity);
        if(getHaulDirectAuth().currentUser?.uid!==identity.uid)throw new ConnectionError('session-expired');
        try {
          pilot=await fetchPilot(identity,driver);
          if(pilot.driver.id!==driver.id)throw new ConnectionError('identity-mismatch');
        } catch(err) {
          // An authorized user may retry after a transient board failure.
          // Never retain a board or permit operations for a denied/mismatched user.
          if(!(err instanceof ConnectionError)||err.code!=='backend-offline')throw err;
          setError(assignmentUnavailable);
        }
        if(getHaulDirectAuth().currentUser?.uid!==identity.uid)throw new ConnectionError('session-expired');
      } else if (firebasePilot) {
        // Sign-in and driver authorization are independent from shipments.
        driver = await checkFirebasePilotIdentity(identity);
        if (getHaulDirectAuth().currentUser?.uid !== identity.uid) throw new ConnectionError('session-expired');
        try { pilot = await fetchPilot(identity, driver); }
        catch { setError(assignmentUnavailable); }
        if (getHaulDirectAuth().currentUser?.uid !== identity.uid) throw new ConnectionError('session-expired');
      } else if (pilotEnabled) {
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
    if (running.current || captureLock.current || !session?.driver || !pilotEnabled || !foreground.current) return;
    running.current = true;
    setBusy(true);
    // Do not retain stale records while rechecking assignment and driver access.
    setSession(current => current ? {...current,pilot:null}:null);
    try {
      const user=getHaulDirectAuth().currentUser;
      if(!user || user.uid!==session.uid) throw new ConnectionError('session-expired');
      const identity=await readHaulDirectIdentity(user, !field);
      if (firebasePilot) {
        // Recheck revocation and active driver status before every assignment read.
        const driver = await checkFirebasePilotIdentity(identity);
        if (driver.id !== session.driver.id || getHaulDirectAuth().currentUser?.uid !== session.uid) throw new ConnectionError('identity-mismatch');
        try {
          const pilot=await fetchPilot(identity,driver);
          if (getHaulDirectAuth().currentUser?.uid !== session.uid) throw new ConnectionError('session-expired');
          if (foreground.current) setSession(current=>current?.uid===identity.uid?{...current,driver,pilot}:null);
          setError(null);
        } catch {
          if (getHaulDirectAuth().currentUser?.uid !== session.uid) throw new ConnectionError('session-expired');
          setSession(current=>current?.uid===identity.uid?{...current,driver,pilot:null}:null);
          setError(assignmentUnavailable);
        }
      } else {
        const pilot=await fetchPilot(identity,session.driver);
        if (pilot.driver.id!==session.driver.id || getHaulDirectAuth().currentUser?.uid!==session.uid)
          throw new ConnectionError('identity-mismatch');
        if (foreground.current) setSession(current=>current?.uid===identity.uid?{...current,driver:pilot.driver,pilot}:null);
        setError(null);
      }
    } catch(err) {
      if(field && err instanceof ConnectionError && err.code==='backend-offline'){
        setError({en:'Cannot refresh assignments. Check your connection and retry.',es:'No se pueden actualizar los envíos. Revisa tu conexión.'});
        return;
      }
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
    if(!pilotEnabled || !session?.driver || !isForeground || capturing) return;
    if(!session.pilot && !running.current && !firebasePilot) void refreshPilot();
    const timer=setInterval(()=>{void refreshPilot();},30_000);
    return ()=>clearInterval(timer);
    // The profile/foreground transition—not every response—drives polling.
  },[session?.uid,session?.driver?.id,isForeground,capturing]);

  const activeSession=()=>!!session&&foreground.current&&getHaulDirectAuth().currentUser?.uid===session.uid;
  async function phase4Operation<T>(fn:(input:{apiOrigin:string|undefined;identity:AuthIdentity;signal:AbortSignal;expectedDriverId:string})=>Promise<T>):Promise<T>{
    if(!phase4Enabled||!session?.driver||running.current||!activeSession())throw new Phase4Error('pilot_unavailable');
    running.current=true;setBusy(true);setError(null);
    setSession(current=>current?{...current,pilot:null}:null);
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),40_000);
    try{
      const user=getHaulDirectAuth().currentUser;
      if(!user||user.uid!==session.uid)throw new ConnectionError('session-expired');
      const identity=await readHaulDirectIdentity(user, !field);
      if(!activeSession())throw new ConnectionError('session-expired');
      const result=await fn({apiOrigin:phase4Origin,identity,signal:abort.signal,expectedDriverId:session.driver.id});
      if(!activeSession())throw new ConnectionError('session-expired');
      if(result&&typeof result==='object'&&'mode' in result&&result.mode==='phase4'){
        const pilot=result as unknown as Phase4Snapshot;
        if(!pilot.driver||!Array.isArray(pilot.assignments)||pilot.driver.id!==session.driver.id)throw new ConnectionError('identity-mismatch');
        if(foreground.current)setSession(current=>current?.uid===identity.uid?{...current,pilot,driver:pilot.driver}:null);
      }
      return result;
    }catch(err){
      setError(connectionMessage(err));setSession(current=>current?{...current,pilot:null}:null);
      if(err instanceof ConnectionError&&['session-expired','driver-not-active','identity-mismatch','wrong-backend','backend-update-required','invalid-profile'].includes(err.code)){
        setSession(null);setCapture(false);try{await signOut(getHaulDirectAuth());}catch{}
      }
      throw err;
    }finally{clearTimeout(timer);running.current=false;setBusy(false);}
  }
  const onAdvance=async(a:Phase4Assignment)=>{await phase4Operation(input=>field?liveFleet(input,{assignment:a}):advancePhase4(input,a));};
  const onEvidence=async(a:Phase4Assignment,u:Phase4Upload)=>{await phase4Operation(input=>field?liveFleet(input,{assignment:a,upload:u}):uploadPhase4(input,a,u));};
  const onDocument=(a:Phase4Assignment,p:Phase4Phase)=>phase4Operation(input=>field?downloadLiveFleetDocument(input,a,p):downloadPhase4Document(input,a,p));
  const onConfirmEvidence=async(a:Phase4Assignment,p:Phase4Phase)=>{
    const next=await phase4Operation(input=>liveFleet(input,{assignment:a,confirmPhase:p}));
    const fresh=next.assignments.find(x=>x.id===a.id);
    if(!fresh?.controls.canSign||fresh.controls.phase!==p)throw new Phase4Error('stale');
    return fresh;
  };
  const onReviewPhoto=async(a:Phase4Assignment,p:Phase4Phase,id:string)=>{
    if(!field||!session?.driver||!activeSession())throw new ConnectionError('session-expired');
    const user=getHaulDirectAuth().currentUser;
    if(!user||user.uid!==session.uid)throw new ConnectionError('session-expired');
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),20000);
    try{
      const identity=await readHaulDirectIdentity(user,false);
      if(!activeSession())throw new ConnectionError('session-expired');
      const bytes=await readLiveEvidencePhoto({identity,signal:abort.signal,expectedDriverId:session.driver.id},a,p,id);
      if(!activeSession())throw new ConnectionError('session-expired');
      return bytes;
    }finally{clearTimeout(timer);}
  };

  const onEquipment=async(change?:LiveEquipmentChange)=>{
    if(!field||!session?.driver||!activeSession())throw new ConnectionError('session-expired');
    const user=getHaulDirectAuth().currentUser;
    if(!user||user.uid!==session.uid)throw new ConnectionError('session-expired');
    const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),25000);
    try{
      const identity=await readHaulDirectIdentity(user,false);
      if(!activeSession())throw new ConnectionError('session-expired');
      const result=await liveEquipment({identity,expectedDriverId:session.driver.id,signal:abort.signal},change);
      if(!activeSession())throw new ConnectionError('session-expired');
      return result;
    }finally{clearTimeout(timer);}
  };
  async function onSignOut() {
    if (running.current||captureLock.current) return;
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
              {field?tr('LIVE DISPATCH','DESPACHO EN VIVO'):firebasePilot?tr('FIREBASE DRIVER PILOT','PRUEBA DE CONDUCTOR FIREBASE'):phase4Enabled?tr('PHASE 4 EVIDENCE PILOT','PRUEBA DE EVIDENCIA FASE 4'):phase3Enabled ? tr('PHASE 3 DRIVER PILOT','PRUEBA DE CONDUCTOR FASE 3') : tr('CONNECTION TEST ONLY', 'SOLO PRUEBA DE CONEXIÓN')}
            </Text>
            {session ? (
              <>
                <Text style={{ color: palette.ink, marginBottom: 10 }}>{session.email}</Text>
                <Text style={{ color: palette.green, fontWeight: '800', marginBottom: 12 }}>
                  {tr('Firebase identity verified', 'Identidad de Firebase verificada')}
                </Text>
                <Text style={{ color: session.driver ? palette.green : palette.yellow, marginBottom: 16 }}>
                  {session.driver
                    ? session.driver.id==='owner' ? tr('Owner-operator','Propietario conductor') : tr('Active driver profile: ', 'Perfil de conductor activo: ') + session.driver.name
                    : tr('Driver profile not connected yet.', 'El perfil de conductor todavía no está conectado.')}
                </Text>
                {field&&session.driver?<ActionButton label={tr('Profile · Equipment inventory','Perfil · Inventario de equipo')} tone="black" disabled={busy||capturing||!isForeground} onPress={()=>{setCapture(true);setProfileOpen(true);}}/>:null}
                {field&&session.driver?<ActionButton label={tr('Message Center','Centro de mensajes')} tone="black" disabled={busy||capturing||!isForeground} onPress={()=>{setCapture(true);setMessagesOpen(true);}}/>:null}
                <ActionButton label={tr('Sign out', 'Cerrar sesión')} tone="blue" disabled={busy||capturing} onPress={onSignOut} />
              </>
            ) : (
              <>
                <TextInput accessibilityLabel={tr('Email', 'Correo')} placeholder={tr('Email', 'Correo')}
                  value={email} onChangeText={value=>{setEmail(value);setError(null)}} autoComplete="email" autoCapitalize="none" autoCorrect={false}
                  keyboardType="email-address" editable={!busy} style={input} placeholderTextColor={palette.muted} />
                <TextInput accessibilityLabel={tr('Password', 'Contraseña')} placeholder={tr('Password', 'Contraseña')}
                  value={password} onChangeText={value=>{setPassword(value);setError(null)}} autoCapitalize="none" autoCorrect={false} autoComplete="current-password"  secureTextEntry editable={!busy}
                  style={input} placeholderTextColor={palette.muted} />
                <ActionButton label={busy ? tr('Signing in…', 'Iniciando sesión…') : tr('Sign in', 'Iniciar sesión')}
                  tone="blue" disabled={busy||phase5ConfigurationInvalid||firebasePilotConfigurationInvalid||!!error&&!password} onPress={onSignIn} />
                <Text style={{ color: palette.muted, marginTop: 12 }}>
                  {field?tr('Use your HaulDirect driver or owner-operator account.','Usa tu cuenta de conductor o propietario de HaulDirect.'):tr('Use a dedicated test driver account created by your HaulDirect operator.',
                    'Usa una cuenta de conductor de prueba creada por tu operador de HaulDirect.')}
                </Text>
              </>
            )}
            {firebasePilotConfigurationInvalid && <Text accessibilityRole="alert" style={{color:palette.red,marginTop:12,fontWeight:'800'}}>{tr('Obsolete preview settings: use the corrected Firebase pilot build.','Configuración antigua: usa la compilación de Firebase corregida.')}</Text>}
            {phase5ConfigurationInvalid && <Text accessibilityRole="alert" style={{color:palette.red,marginTop:12,fontWeight:'800'}}>{tr('Integrated test preview configuration is invalid. Sign-in is disabled.','La configuración de prueba integrada no es válida. Inicio de sesión deshabilitado.')}</Text>}
            {error && <Text accessibilityRole="alert" style={{ color: palette.red, marginTop: 12, fontWeight: '800' }}>{error[language]}</Text>}
            {busy && <ActivityIndicator color={palette.blue} style={{ marginTop: 12 }} />}
          </Card>
          {phase4Enabled&&session?.driver?<Phase4Board live={field}
            snapshot={isForeground&&session.pilot&&'mode' in session.pilot&&session.pilot.mode==='phase4'?session.pilot:null}
            busy={busy||!isForeground} onRefresh={()=>void refreshPilot()} onCaptureChange={setCapture}
            onAdvance={onAdvance} onEvidence={onEvidence} onDocument={onDocument} onConfirmEvidence={field?onConfirmEvidence:undefined} onReviewPhoto={field?onReviewPhoto:undefined} isSessionActive={activeSession}/>
            :(firebasePilot || phase3Enabled) && session?.driver && <AssignmentBoard snapshot={isForeground ? session.pilot : null} busy={busy || !isForeground} onRefresh={()=>void refreshPilot()} />}
          {field&&session?.driver&&<LiveTrackingBoard key={session.uid+':'+session.driver.id} uid={session.uid} driverId={session.driver.id} foreground={isForeground} isSessionActive={activeSession}/>}
          {phase5Enabled&&phase5Origin&&session?.driver&&<Phase5Board key={session.uid+':'+session.driver.id} uid={session.uid} driverId={session.driver.id} apiOrigin={phase5Origin} foreground={isForeground} blocked={capturing} isSessionActive={activeSession}/>}
          {!field && <Card>
            <Text style={{ color: palette.ink, fontWeight: '900', marginBottom: 6 }}>{tr('Operational controls locked', 'Controles operativos bloqueados')}</Text>
            <Text style={{ color: palette.muted }}>
              {phase5Enabled?tr('Only designated test shipments may use evidence, messages and foreground GPS. Wallet, SOS and billing remain unavailable.','Solo envíos de prueba designados pueden usar evidencia, mensajes y GPS en primer plano. Billetera, SOS y facturación no están disponibles.'):phase4Enabled?tr('Only designated test shipments may be updated. GPS, wallet, messages, SOS and billing are unavailable.','Solo se pueden actualizar envíos de prueba designados. GPS, billetera, mensajes, SOS y facturación no están disponibles.'):tr('Load updates, evidence capture, GPS, wallet, messages and emergency dispatch remain unavailable in this read-only checkpoint.',
                'Las actualizaciones, captura de evidencia, GPS, billetera, mensajes y despacho de emergencias no están disponibles en este punto de solo lectura.')}
            </Text>
          </Card>}
        </ScrollView>
      </Screen>
      {field&&session?.driver&&messagesOpen&&isForeground?<LiveMessageCenter key={session.uid+':'+session.driver.id} uid={session.uid} driverId={session.driver.id} isSessionActive={activeSession} onClose={()=>{setMessagesOpen(false);setCapture(false);}}/>:null}
      {field&&session?.driver&&profileOpen&&isForeground?<EquipmentProfile key={session.uid+':'+session.driver.id} onLoad={onEquipment} onClose={()=>{setProfileOpen(false);setCapture(false);}}/>:null}
    </SafeAreaView>
  );
}

export default function ConnectionApp() {
  return (
    <GestureHandlerRootView style={{flex:1}}>
    <SafeAreaProvider>
      <AppearanceProvider>
        <LanguageProvider>
          <ConnectionScreen />
        </LanguageProvider>
      </AppearanceProvider>
    </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
