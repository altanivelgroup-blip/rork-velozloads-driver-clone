import React,{useEffect,useRef,useState} from 'react';
import {AppState,Pressable,View} from 'react-native';
import * as Location from 'expo-location';
import {useAppearance} from '../providers/appearance';
import {useLanguage} from '../providers/language';
import {AppearanceText as Text} from '../components/AppearanceText';
import {ActionButton,Card} from '../components/ui';
import {getHaulDirectAuth,readHaulDirectIdentity} from './firebase-auth';
import {liveTrackingClient,validLiveGpsPoint,type LiveTrackingRow,type LiveGpsPoint,type AuthIdentity} from './connection';

type Props={uid:string;driverId:string;foreground:boolean;isSessionActive:()=>boolean};
type Input={identity:AuthIdentity;expectedDriverId:string;signal:AbortSignal};
type Consent={row:LiveTrackingRow;session:string};
// A session correlation ID, not an authorization credential.
function sessionId(){return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.floor(Math.random()*16);return(c==='x'?r:(r&3)|8).toString(16);});}
export default function LiveTrackingBoard({uid,driverId,foreground,isSessionActive}:Props){
  const {palette}=useAppearance(),{language}=useLanguage(),tr=(en:string,es:string)=>language==='es'?es:en;
  const [rows,setRows]=useState<LiveTrackingRow[]>([]),[selected,setSelected]=useState(''),[loaded,setLoaded]=useState(false);
  const [busy,setBusy]=useState(false),[starting,setStarting]=useState(false),[sharing,setSharing]=useState(false),[last,setLast]=useState<number|null>(null),[notice,setNotice]=useState('');
  const mounted=useRef(true),generation=useRef(0),job=useRef<AbortController|null>(null),consent=useRef<Consent|null>(null),startingRef=useRef(false),sampling=useRef(false);
  const latest=useRef({foreground,isSessionActive});latest.current={foreground,isSessionActive};
  const active=()=>mounted.current&&latest.current.foreground&&AppState.currentState==='active'&&latest.current.isSessionActive()&&getHaulDirectAuth().currentUser?.uid===uid;
  function drop(reason:string){
    generation.current++;job.current?.abort();job.current=null;consent.current=null;startingRef.current=false;sampling.current=false;
    setSharing(false);setStarting(false);setBusy(false);setLast(null);if(reason)setNotice(reason);
  }
  useEffect(()=>{
    mounted.current=true;
    const listener=AppState.addEventListener('change',state=>{if(state!=='active'){const wasSharing=!!consent.current||startingRef.current;drop(wasSharing?'paused':'');setRows([]);setSelected('');setLoaded(false);}});
    return()=>{mounted.current=false;listener.remove();generation.current++;job.current?.abort();job.current=null;consent.current=null;};
  },[]);
  useEffect(()=>{if(!foreground){drop(consent.current||startingRef.current?'paused':'');setRows([]);setSelected('');setLoaded(false);}},[foreground]);
  async function run<T>(fn:(input:Input)=>Promise<T>,epoch=generation.current):Promise<T>{
    if(!active()||job.current||generation.current!==epoch)throw Error('inactive');
    const controller=new AbortController();job.current=controller;setBusy(true);
    const timer=setTimeout(()=>controller.abort(),20000);
    try{
      const user=getHaulDirectAuth().currentUser;if(!user||user.uid!==uid)throw Error('inactive');
      const identity=await readHaulDirectIdentity(user,false);
      if(!active()||generation.current!==epoch||controller.signal.aborted)throw Error('inactive');
      const result=await fn({identity,expectedDriverId:driverId,signal:controller.signal});
      if(!active()||generation.current!==epoch||controller.signal.aborted)throw Error('inactive');
      return result;
    }finally{clearTimeout(timer);if(job.current===controller){job.current=null;if(mounted.current)setBusy(false);}}
  }
  async function refresh(){
    if(!active()||job.current||startingRef.current||sampling.current)return;
    const epoch=generation.current;
    try{
      const list=await run(input=>liveTrackingClient.list(input),epoch);
      if(!active()||generation.current!==epoch)return;
      setRows(list);setLoaded(true);
      const current=consent.current;
      if(current&&!list.some(r=>r.key===current.row.key&&r.assignmentId===current.row.assignmentId))drop('ended');
      setSelected(old=>list.some(r=>r.key===old)?old:'');
    }catch{if(active()&&generation.current===epoch&&!consent.current){setRows([]);setLoaded(false);setNotice('unavailable');}}
  }
  useEffect(()=>{if(!foreground)return;void refresh();const timer=setInterval(()=>void refresh(),30000);return()=>clearInterval(timer);},[foreground,uid,driverId]);
  async function point(epoch:number):Promise<LiveGpsPoint>{
    const permission=await Location.getForegroundPermissionsAsync();
    if(!permission.granted||!active()||generation.current!==epoch)throw Error('permission');
    let timeout:ReturnType<typeof setTimeout>|undefined;
    const pos=await Promise.race([Location.getCurrentPositionAsync({accuracy:Location.Accuracy.High}),new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(Error('gps_timeout')),20000);})]).finally(()=>{if(timeout)clearTimeout(timeout);});
    if(!active()||generation.current!==epoch)throw Error('inactive');
    const c=pos.coords, speed=c.speed, heading=c.heading;
    const result:LiveGpsPoint={lat:c.latitude,lng:c.longitude,timestampMs:pos.timestamp,
      ...(typeof speed==='number'&&Number.isFinite(speed)&&speed>=0&&speed*2.2369362921<=200?{speedMph:speed*2.2369362921}:{}),
      ...(typeof heading==='number'&&Number.isFinite(heading)&&heading>=0&&heading<360?{headingDegrees:heading}:{})};
    if(typeof c.accuracy!=='number'||!Number.isFinite(c.accuracy)||c.accuracy<0||c.accuracy>250||!validLiveGpsPoint(result))throw Error('invalid_fix');
    return result;
  }
  async function stop(){
    const s=consent.current;
    // Stop local sampling before any network request; late results are ignored.
    drop('stopped_local');
    if(!s||!active())return;
    const epoch=generation.current;
    try{const ack=await run(input=>liveTrackingClient.command(input,s.row,s.session,{action:'stop'}),epoch);if(active()&&generation.current===epoch)setNotice(ack.applied?'stopped':'stopped_local');}
    catch{if(active()&&generation.current===epoch)setNotice('stopped_local');}
  }
  async function start(){
    const row=rows.find(r=>r.key===selected);
    if(!row||!active()||consent.current||startingRef.current||job.current)return;
    const epoch=generation.current;startingRef.current=true;setStarting(true);setNotice('');
    let requested:Consent|null=null;
    try{
      // The explicit tap while parked is the only place that can request GPS permission.
      const permission=await Location.requestForegroundPermissionsAsync();
      if(!permission.granted){if(active()&&generation.current===epoch)setNotice('permission');return;}
      if(!active()||generation.current!==epoch)return;
      const sample=await point(epoch);
      const session=sessionId();requested={row,session};
      await run(input=>liveTrackingClient.command(input,row,session,{action:'start'}),epoch);
      const ack=await run(input=>liveTrackingClient.command(input,row,session,{action:'location',...sample}),epoch);
      if(!active()||generation.current!==epoch)return;
      consent.current=requested;setSharing(true);setLast(ack.timestampMs);setNotice('live');
    }catch{
      if(active()&&generation.current===epoch){
        if(requested){try{await run(input=>liveTrackingClient.command(input,requested!.row,requested!.session,{action:'stop'}),epoch);}catch{}}
        if(generation.current===epoch)drop('unavailable');
      }
    }finally{if(generation.current===epoch){startingRef.current=false;setStarting(false);}}
  }
  async function renew(){
    const s=consent.current;
    if(!s||!active()||job.current||sampling.current)return;
    const epoch=generation.current;sampling.current=true;
    try{
      const sample=await point(epoch);
      if(!active()||generation.current!==epoch||consent.current!==s)return;
      const ack=await run(input=>liveTrackingClient.command(input,s.row,s.session,{action:'location',...sample}),epoch);
      if(active()&&generation.current===epoch&&consent.current===s){setLast(ack.timestampMs);setNotice('live');}
    }catch{
      if(active()&&generation.current===epoch){
        // Stop on an unconfirmed update; never silently restart a sharing session.
        drop('ended');
        const stoppedEpoch=generation.current;
        try{await run(input=>liveTrackingClient.command(input,s.row,s.session,{action:'stop'}),stoppedEpoch);}catch{}
      }
    }finally{if(generation.current===epoch)sampling.current=false;}
  }
  useEffect(()=>{if(!sharing||!foreground)return;const timer=setInterval(()=>void renew(),20000);return()=>clearInterval(timer);},[sharing,foreground,uid,driverId]);
  const note=notice==='live'?tr('GPS confirmed by dispatch. Keep HaulDirect visible.','GPS confirmado por despacho. Mantén HaulDirect visible.'):notice==='paused'?tr('Sharing paused when the app left the foreground. Start again while parked.','El GPS se pausó al salir de primer plano. Reinicia mientras estés estacionado.'):notice==='permission'?tr('Location permission declined. Nothing shared.','Permiso de ubicación denegado. No se compartió nada.'):notice==='stopped'?tr('GPS stopped and confirmed.','GPS detenido y confirmado.'):notice==='stopped_local'?tr('Stopped on this device. The last fix expires on dispatch within two minutes.','Detenido en este dispositivo. La última posición caduca en despacho en dos minutos.'):notice==='ended'?tr('GPS session ended or was not confirmed. Start again while parked.','La sesión GPS terminó o no se confirmó. Reinicia mientras estés estacionado.'):notice?tr('GPS or connection unavailable. Refresh and retry while parked.','GPS o conexión no disponible. Actualiza y reintenta mientras estés estacionado.'):'';
  return <Card>
    <Text style={{color:palette.yellow,fontSize:18,fontWeight:'900'}}>{tr('LIVE GPS · DISPATCH','GPS EN VIVO · DESPACHO')}</Text>
    <Text style={{color:palette.muted,marginVertical:8}}>{tr('Start or stop only while parked. Shares this shipment only while HaulDirect is visible; no background GPS.','Inicia o detén solo mientras estés estacionado. Comparte este envío solo con HaulDirect visible; sin GPS en segundo plano.')}</Text>
    {foreground&&rows.map(row=><Pressable key={row.key} accessibilityRole="button" disabled={busy||starting||sharing} onPress={()=>setSelected(row.key)} style={{padding:12,borderRadius:10,marginVertical:4,borderWidth:1,borderColor:selected===row.key?palette.yellow:palette.line,backgroundColor:palette.cloud}}><Text style={{color:palette.ink,fontWeight:'800'}}>{row.reference} · {row.vehicle||row.status}</Text><Text style={{color:palette.muted}}>{row.status.replaceAll('_',' ')}</Text></Pressable>)}
    {foreground&&loaded&&!rows.length?<Text style={{color:palette.muted,marginVertical:8}}>{tr('En route or in-transit assignments can share GPS.','Los envíos en ruta o en tránsito pueden compartir GPS.')}</Text>:null}
    {foreground&&sharing?<ActionButton label={tr('Stop GPS sharing','Detener GPS')} tone="black" onPress={()=>void stop()}/>:<ActionButton label={starting?tr('Starting GPS…','Iniciando GPS…'):tr('Start GPS sharing','Compartir GPS')} disabled={!foreground||busy||starting||!selected} tone="blue" onPress={()=>void start()}/>}
    <ActionButton label={tr('Refresh GPS assignments','Actualizar envíos GPS')} disabled={!foreground||busy||starting} tone="black" onPress={()=>void refresh()}/>
    {sharing&&last!==null?<View style={{paddingTop:8}}><Text style={{color:palette.green,fontWeight:'800'}}>{tr('Last confirmed fix: ','Última posición confirmada: ')}{new Date(last).toLocaleTimeString()}</Text></View>:null}
    {note?<Text accessibilityLiveRegion="polite" style={{color:sharing?palette.green:palette.muted,marginTop:8}}>{note}</Text>:null}
  </Card>;
}
