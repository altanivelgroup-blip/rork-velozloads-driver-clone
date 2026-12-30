import React,{useEffect,useRef,useState} from 'react';
import {AppState,Modal,ScrollView,TextInput,View,Pressable} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {useAppearance} from '../providers/appearance';
import {useLanguage} from '../providers/language';
import {AppearanceText as Text} from '../components/AppearanceText';
import {ActionButton,Card} from '../components/ui';
import {getHaulDirectAuth,readHaulDirectIdentity} from './firebase-auth';
import {liveMessageClient,type LiveConversation,type LiveMessageThread,type AuthIdentity} from './connection';

type Props={uid:string;driverId:string;isSessionActive:()=>boolean;onClose:()=>void};
type Input={identity:AuthIdentity;expectedDriverId:string;signal:AbortSignal};
const scope=(a:LiveConversation)=>a.key+':'+a.driverId;
// A retry ID only; authentication and authorization are on the server.
function newNonce(){return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.floor(Math.random()*16);return (c==='x'?r:(r&3)|8).toString(16);});}
export default function LiveMessageCenter({uid,driverId,isSessionActive,onClose}:Props){
  const {palette}=useAppearance(),{language}=useLanguage(),tr=(en:string,es:string)=>language==='es'?es:en;
  const [rows,setRows]=useState<LiveConversation[]>([]),[thread,setThread]=useState<LiveMessageThread|null>(null),[selected,setSelected]=useState('');
  const [draft,setDraft]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[loaded,setLoaded]=useState(false);
  const mounted=useRef(true),job=useRef<AbortController|null>(null),target=useRef<LiveConversation|null>(null),marked=useRef('');
  const pending=useRef<{scope:string;body:string;nonce:string}|null>(null);
  const active=()=>mounted.current&&AppState.currentState==='active'&&isSessionActive()&&getHaulDirectAuth().currentUser?.uid===uid;
  useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;job.current?.abort();job.current=null;pending.current=null;target.current=null;};},[]);
  async function run<T>(fn:(input:Input,check:()=>boolean)=>Promise<T>):Promise<T|null>{
    if(!active()||job.current)return null;
    const controller=new AbortController();job.current=controller;setBusy(true);
    const timer=setTimeout(()=>controller.abort(),25000);
    const check=()=>active()&&job.current===controller&&!controller.signal.aborted;
    try{
      const user=getHaulDirectAuth().currentUser;if(!user||user.uid!==uid)throw Error();
      const identity=await readHaulDirectIdentity(user,false);
      if(!check())return null;
      const result=await fn({identity,expectedDriverId:driverId,signal:controller.signal},check);
      return check()?result:null;
    } catch(e) {
      if(active()&&job.current===controller){
        setError((e as {code?:string})?.code||'message_unavailable');setThread(null);setRows([]);
      }
      return null;
    } finally{clearTimeout(timer);if(job.current===controller){job.current=null;if(mounted.current)setBusy(false);}}
  }
  async function refresh(){
    const current=target.current;
    const result=await run(async(input,check)=>{
      const list=await liveMessageClient.list(input);if(!check())throw Error();
      const row=current?list.conversations.find(r=>scope(r)===scope(current)):undefined;
      const next=row?await liveMessageClient.thread(input,row):null;
      return {list,next};
    });
    if(!result||!active()||target.current!==current)return;
    setLoaded(true);setRows(result.list.conversations);setThread(result.next);setError('');
    if(current&&!result.next){target.current=null;setSelected('');setDraft('');pending.current=null;setError('stale_assignment');}
  }
  useEffect(()=>{void refresh();const timer=setInterval(()=>void refresh(),8000);return()=>clearInterval(timer);},[uid,driverId]);
  function choose(row:LiveConversation){
    if(job.current||!active())return;
    target.current=row;setSelected(scope(row));setThread(null);setDraft('');setError('');pending.current=null;marked.current='';
    void refresh();
  }
  const last=thread?.messages.at(-1)?.at??'';
  useEffect(()=>{
    if(!thread?.conversation.unread||!last||busy||!active())return;
    const key=scope(thread.conversation)+':'+last;if(marked.current===key)return;
    marked.current=key;
    const row=thread.conversation;
    void run(input=>liveMessageClient.mutate(input,row,{action:'read',seenAt:last})).then(result=>{
      if(result&&active()&&target.current&&scope(target.current)===scope(row)){setThread(result);setRows(old=>old.map(r=>scope(r)===scope(row)?result.conversation:r));}
      else marked.current='';
    });
  },[last,thread?.conversation.unread,busy,selected]);
  async function send(){
    if(!thread||thread.conversation.closed||!draft.trim()||job.current||!active())return;
    const row=thread.conversation,body=draft.trim(),key=scope(row),old=pending.current;
    const next=old?.scope===key&&old.body===body?old:{scope:key,body,nonce:newNonce()};pending.current=next;
    const result=await run(input=>liveMessageClient.mutate(input,row,{action:'send',body,nonce:next.nonce}));
    if(result&&active()&&target.current&&scope(target.current)===key){setThread(result);setRows(old=>old.map(r=>scope(r)===key?result.conversation:r));setDraft('');pending.current=null;setError('');}
  }
  const note=error==='stale_assignment'?tr('Assignment changed. Refresh conversations.','La asignación cambió. Actualiza las conversaciones.'):error==='message_unconfirmed'?tr('Send not confirmed. Refresh, then retry the same message if needed.','Envío sin confirmar. Actualiza y reintenta el mismo mensaje si hace falta.'):error?tr('Messages could not be verified. Refresh while parked.','No se pudieron verificar los mensajes. Actualiza mientras estás estacionado.'):'';
  return <Modal visible animationType="slide" onRequestClose={onClose}>
    <SafeAreaView style={{flex:1,backgroundColor:palette.void}}>
      <ScrollView contentContainerStyle={{padding:16,gap:12}} keyboardShouldPersistTaps="handled">
        <ActionButton label={tr('Back to dispatch','Volver a despacho')} tone="black" onPress={onClose}/>
        <Text style={{fontSize:24,fontWeight:'900',color:palette.ink}}>{tr('Message Center','Centro de mensajes')}</Text>
        <Text style={{color:palette.muted}}>{tr('Private shipment conversations. Use only while parked.','Conversaciones privadas del envío. Usa solo cuando estés estacionado.')}</Text>
        <ActionButton label={busy?tr('Connecting…','Conectando…'):tr('Refresh messages','Actualizar mensajes')} disabled={busy} tone="black" onPress={()=>void refresh()}/>
        {note?<Text accessibilityRole="alert" style={{color:palette.red}}>{note}</Text>:null}
        <Card>
          <Text style={{fontWeight:'900',color:palette.yellow}}>{tr('Conversations','Conversaciones')} · {rows.filter(r=>r.unread).length} {tr('unread','sin leer')}</Text>
          {rows.map(row=><Pressable key={scope(row)} accessibilityRole="button" disabled={busy} onPress={()=>choose(row)} style={{padding:12,marginTop:8,borderWidth:1,borderColor:selected===scope(row)?palette.yellow:palette.line,borderRadius:10,backgroundColor:palette.cloud}}>
            <Text style={{color:palette.yellow,fontWeight:'800'}}>{row.reference}{row.unread?' ●':''}</Text>
            <Text style={{color:palette.ink,fontWeight:'700'}}>{row.vehicle||row.reference}</Text>
            <Text style={{color:palette.muted}}>{row.driver} · {row.lastMessage||tr('No messages yet','Sin mensajes')}</Text>
          </Pressable>)}
          {loaded&&!rows.length&&!error?<Text style={{color:palette.muted,marginTop:10}}>{tr('No assigned transport conversations.','No hay conversaciones de envíos asignados.')}</Text>:null}
        </Card>
        {thread?<Card>
          <Text style={{color:palette.yellow,fontWeight:'900'}}>{thread.conversation.reference} · {thread.conversation.driver}</Text>
          {thread.messages.map(m=><View key={m.id} style={{alignSelf:m.sender===thread.role?'flex-end':'flex-start',maxWidth:'90%',backgroundColor:palette.cloud,borderWidth:1,borderColor:m.sender===thread.role?palette.yellow:palette.line,borderRadius:10,padding:10,marginVertical:5}}>
            <Text style={{color:palette.yellow,fontWeight:'700'}}>{m.author}</Text><Text style={{color:palette.ink}}>{m.body}</Text>
            <Text style={{color:palette.muted,fontSize:11}}>{new Date(m.at).toLocaleString()}{m.sender===thread.role?' · '+(m.read?tr('Read','Leído'):tr('Sent','Enviado')):''}</Text>
          </View>)}
          {!thread.messages.length?<Text style={{color:palette.muted,marginVertical:8}}>{tr('Start the conversation.','Inicia la conversación.')}</Text>:null}
          {thread.limited?<Text style={{color:palette.muted}}>{tr('History limited to 1,000 messages.','Historial limitado a 1.000 mensajes.')}</Text>:null}
          {thread.conversation.closed?<Text style={{color:palette.muted}}>{tr('Delivered · read-only','Entregado · solo lectura')}</Text>:<>
            <TextInput accessibilityLabel={tr('Message','Mensaje')} placeholder={tr('Write a message…','Escribe un mensaje…')} placeholderTextColor={palette.muted} value={draft} onChangeText={setDraft} editable={!busy} multiline maxLength={2000} style={{marginVertical:10,minHeight:66,color:palette.ink,backgroundColor:palette.cloud,padding:12,borderColor:palette.line,borderWidth:1,borderRadius:10}}/>
            <ActionButton label={tr('Send message','Enviar mensaje')} disabled={busy||!draft.trim()} tone="blue" onPress={()=>void send()}/>
          </>}
        </Card>:null}
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}
