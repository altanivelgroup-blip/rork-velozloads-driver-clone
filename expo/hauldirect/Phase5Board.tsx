import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,TextInput,View} from 'react-native';
import * as Location from 'expo-location';
import {useAppearance} from '../providers/appearance';
import {useLanguage} from '../providers/language';
import {AppearanceText as Text} from '../components/AppearanceText';
import {ActionButton,Card} from '../components/ui';
import {getHaulDirectAuth,readHaulDirectIdentity} from './firebase-auth';
import {phase5Client,validPhase5Point,type Phase5Assignment,type Phase5Thread,type Phase5Point,type Phase5Input} from './connection';

type Props={apiOrigin:string;uid:string;driverId:string;foreground:boolean;blocked:boolean;isSessionActive:()=>boolean};
type Consent={assignment:Phase5Assignment;lease:string};
export default function Phase5Board({apiOrigin,uid,driverId,foreground,blocked,isSessionActive}:Props){
  const {palette}=useAppearance(),{language}=useLanguage(),tr=(en:string,es:string)=>language==='es'?es:en;
  const [items,setItems]=useState<Phase5Assignment[]>([]),[selected,setSelected]=useState(''),[thread,setThread]=useState<Phase5Thread|null>(null);
  const [draft,setDraft]=useState(''),[busy,setBusy]=useState(false),[sharing,setSharing]=useState(false),[starting,setStarting]=useState(false),[error,setError]=useState('');
  const consent=useRef<Consent|null>(null),pending=useRef<{id:string;load:string;text:string}|null>(null);
  const job=useRef<AbortController|null>(null),generation=useRef(0),mounted=useRef(true),currently=useRef({foreground,blocked,isSessionActive});
  const selectedRef=useRef(selected);selectedRef.current=selected;currently.current={foreground,blocked,isSessionActive};
  function active(){return mounted.current&&currently.current.foreground&&!currently.current.blocked&&AppState.currentState==='active'&&currently.current.isSessionActive()&&getHaulDirectAuth().currentUser?.uid===uid;}
  function dropConsent(){consent.current=null;setSharing(false);setStarting(false);}
  function invalidate(){
    generation.current++;job.current?.abort();job.current=null;dropConsent();setThread(null);setItems([]);setBusy(false);setDraft('');pending.current=null;
  }
  useEffect(()=>{
    mounted.current=true;
    const listener=AppState.addEventListener('change',state=>{if(state!=='active')invalidate();});
    return()=>{mounted.current=false;listener.remove();generation.current++;job.current?.abort();job.current=null;consent.current=null;};
  },[]);
  useEffect(()=>{if(!foreground||blocked)invalidate();},[foreground,blocked]);
  async function run<T>(fn:(input:Phase5Input,check:()=>boolean)=>Promise<T>):Promise<T|null>{
    if(!active()||job.current)return null;
    const controller=new AbortController(),epoch=generation.current;job.current=controller;setBusy(true);
    const timer=setTimeout(()=>controller.abort(),25_000);
    const check=()=>active()&&generation.current===epoch&&!controller.signal.aborted&&job.current===controller;
    try{
      const user=getHaulDirectAuth().currentUser;if(!user||user.uid!==uid)throw Error();
      const identity=await readHaulDirectIdentity(user);if(!check())return null;
      const value=await fn({apiOrigin,identity,driverId,signal:controller.signal},check);
      if(!check())return null;return value;
    }catch(err){if(check()||active()&&generation.current===epoch&&job.current===controller){setError((err as {code?:string})?.code||'connection_failed');setThread(null);dropConsent();}return null;}
    finally{clearTimeout(timer);if(job.current===controller){job.current=null;if(mounted.current)setBusy(false);}}
  }
  function apply(next:Phase5Thread){
    if(!active()||selectedRef.current!==next.assignment.id)return;
    setThread(next);setError('');
    if(consent.current&&(next.gps.state!=='live'||next.gps.lease!==consent.current.lease))dropConsent();
  }
  async function refresh(){
    const requested=selectedRef.current;
    const result=await run(async(input,check)=>{
      const list=await phase5Client.list(input);if(!check())return null;
      const a=list.find(x=>x.id===requested);
      return {list,thread:a?await phase5Client.read(input,a):null};
    });
    if(!result||!active()||selectedRef.current!==requested)return;
    setItems(result.list);
    if(result.thread)apply(result.thread);
    else{setThread(null);dropConsent();if(requested){setSelected('');selectedRef.current='';}}
  }
  useEffect(()=>{
    if(!foreground||blocked)return;
    void refresh();const timer=setInterval(()=>void refresh(),8000);
    return()=>clearInterval(timer);
  },[foreground,blocked,selected,uid,driverId]);
  function choose(id:string){
    if(busy||sharing||starting)return;
    generation.current++;job.current?.abort();job.current=null;setThread(null);setError('');setDraft('');pending.current=null;selectedRef.current=id;setSelected(id);
  }
  async function send(){
    if(!thread||busy||!draft.trim())return;
    const a=thread.assignment,text=draft.trim(),old=pending.current;
    // Only a retry identifier, never a security token. Server verifies identity.
    const msg=old?.load===a.id&&old.text===text?old:{id:'msg-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2)+'-'+Math.random().toString(36).slice(2),load:a.id,text};
    pending.current=msg;
    const result=await run(input=>phase5Client.mutate(input,a,{action:'message',messageId:msg.id,text}));
    if(result&&selectedRef.current===a.id){apply(result);setDraft('');pending.current=null;}
  }
  async function point(check:()=>boolean):Promise<Phase5Point>{
    if(!check())throw Error();
    const permission=await Location.getForegroundPermissionsAsync();
    if(!permission.granted||!check())throw new Error('permission');
    const position=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Balanced});
    const sample={latitude:position.coords.latitude,longitude:position.coords.longitude,accuracy:position.coords.accuracy,capturedAt:position.timestamp};
    if(!check()||!validPhase5Point(sample))throw new Error('location');
    return sample;
  }
  async function start(){
    if(!thread||busy||starting||sharing||!active()||!(thread.assignment.status==='en_route'||thread.assignment.status==='in_transit'))return;
    const a=thread.assignment,epoch=generation.current;setStarting(true);setError('');
    try{
      // Only explicit taps request permission. The system dialog may suspend the
      // app; if it does, require another deliberate tap rather than auto-start.
      const permission=await Location.requestForegroundPermissionsAsync();
      if(!permission.granted){setError('permission_denied');return;}
      if(!active()||generation.current!==epoch||selectedRef.current!==a.id)return;
      const result=await run(async(input,check)=>{
        const sample=await point(check);if(!check())throw Error();
        return phase5Client.mutate(input,a,{action:'start',...sample});
      });
      if(result&&active()&&generation.current===epoch&&result.gps.lease&&selectedRef.current===a.id){
        consent.current={assignment:result.assignment,lease:result.gps.lease};setSharing(true);apply(result);
      }
    }catch{if(active())setError('location_unavailable');}
    finally{if(mounted.current)setStarting(false);}
  }
  async function renew(){
    const c=consent.current;if(!c||!active()||job.current)return;
    const result=await run(async(input,check)=>{
      const sample=await point(()=>check()&&consent.current?.lease===c.lease);
      if(!check()||consent.current?.lease!==c.lease)throw Error();
      return phase5Client.mutate(input,c.assignment,{action:'position',lease:c.lease,...sample});
    });
    if(result&&consent.current?.lease===c.lease)apply(result);
  }
  useEffect(()=>{if(!sharing||!foreground||blocked)return;const timer=setInterval(()=>void renew(),20_000);return()=>clearInterval(timer);},[sharing,foreground,blocked]);
  async function stop(){
    const c=consent.current;generation.current++;job.current?.abort();job.current=null;setBusy(false);dropConsent();
    setThread(current=>current?{...current,gps:{state:'off',fix:null,lease:null}}:null);
    if(!c||!active())return;
    const result=await run(input=>phase5Client.mutate(input,c.assignment,{action:'stop',lease:c.lease}));
    if(result)apply(result);else setError('stop_unconfirmed');
  }
  const ok=foreground&&!blocked;
  const canStart=!!thread&&(thread.assignment.status==='en_route'||thread.assignment.status==='in_transit');
  const note=error==='permission_denied'?tr('Location permission declined. Nothing is shared.','Permiso de ubicación denegado. No se comparte nada.'):error==='stop_unconfirmed'?tr('Sharing stopped on this device. Dispatch may display the last fix for up to 90 seconds.','Se detuvo el seguimiento en este dispositivo. Despacho puede ver la última ubicación durante hasta 90 segundos.'):error?tr('The test channel could not be verified. Refresh while parked.','No se pudo verificar el canal de prueba. Actualiza mientras estás estacionado.'):'';
  return <Card>
    <Text style={{color:palette.yellow,fontSize:18,fontWeight:'900'}}>{tr('PHASE 5 · TEST COMMUNICATIONS','FASE 5 · COMUNICACIONES DE PRUEBA')}</Text>
    <Text style={{color:palette.muted,marginVertical:10}}>{tr('Use only while parked; designated test shipments. Messaging and location are private to dispatch.','Usa solo mientras estás estacionado; envíos de prueba designados. Mensajes y ubicación privados para despacho.')}</Text>
    {ok&&items.map(a=><Pressable key={a.id} accessibilityRole="button" disabled={busy||sharing||starting} onPress={()=>choose(a.id)} style={{padding:14,marginBottom:6,borderRadius:10,borderWidth:1,borderColor:selected===a.id?palette.yellow:palette.line,backgroundColor:palette.cloud}}><Text style={{color:palette.ink,fontWeight:'700'}}>{a.reference} · {a.status}</Text></Pressable>)}
    {ok&&!items.length&&<Text style={{color:palette.muted}}>{tr('No eligible test shipments available.','No hay envíos de prueba elegibles.')}</Text>}
    {ok&&thread&&<View style={{gap:8,marginTop:12}}>
      <Text style={{color:palette.ink,fontWeight:'900'}}>{tr('Dispatch messages','Mensajes de despacho')}</Text>
      {thread.messages.map(m=><View key={m.id} style={{backgroundColor:palette.cloud,borderRadius:10,padding:10,marginLeft:m.sender==='driver'?20:0,marginRight:m.sender==='dispatch'?20:0}}><Text style={{color:palette.muted,fontSize:12}}>{m.sender==='driver'?tr('You','Tú'):tr('Dispatch','Despacho')} · {new Date(m.at).toLocaleTimeString()}</Text><Text style={{color:palette.ink}}>{m.text}</Text></View>)}
      {!thread.messages.length&&<Text style={{color:palette.muted}}>{tr('No messages yet.','Sin mensajes todavía.')}</Text>}
      <TextInput accessibilityLabel={tr('Message dispatch','Mensaje a despacho')} value={draft} onChangeText={setDraft} placeholder={tr('Message dispatch…','Mensaje a despacho…')} placeholderTextColor={palette.muted} editable={!busy} maxLength={1000} multiline style={{backgroundColor:palette.cloud,borderColor:palette.line,borderWidth:1,borderRadius:10,padding:12,minHeight:64,color:palette.ink}}/>
      <ActionButton label={tr('Send message','Enviar mensaje')} onPress={()=>void send()} tone="blue" disabled={busy||!draft.trim()}/>
      <Text style={{color:palette.ink,fontWeight:'900',marginTop:12}}>{tr('Location sharing','Compartir ubicación')}</Text>
      <Text style={{color:sharing?palette.green:palette.muted}}>{sharing?tr('Foreground sharing active','Compartiendo en primer plano'):tr('Not sharing on this device','No se comparte en este dispositivo')}</Text>
      <Text style={{color:palette.muted}}>{tr('Starts only when you tap. Stops locally when you leave the screen; the last fix expires after 90 seconds.','Solo comienza al tocar. Se detiene localmente al salir; la última ubicación caduca después de 90 segundos.')}</Text>
      {sharing||starting?<ActionButton label={tr('Stop sharing','Dejar de compartir')} onPress={()=>void stop()} tone="blue"/>:<ActionButton label={tr('Start test GPS sharing','Iniciar GPS de prueba')} onPress={()=>void start()} tone="blue" disabled={!canStart||busy}/>}
    </View>}
    {!thread&&(sharing||starting)&&<ActionButton label={tr('Stop sharing','Dejar de compartir')} onPress={()=>void stop()} tone="blue"/>}
    {ok&&<ActionButton label={tr('Refresh test channel','Actualizar canal de prueba')} onPress={()=>void refresh()} disabled={busy} tone="blue"/>}
    {!!note&&<Text accessibilityRole="alert" style={{color:palette.red,marginTop:8}}>{note}</Text>}
  </Card>;
}
