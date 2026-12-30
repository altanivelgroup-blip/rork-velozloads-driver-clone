import React,{useRef,useState} from 'react';
import { Alert,Modal,Platform,View,Image,ScrollView,ActivityIndicator } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SignatureSession,type SignatureCapture } from '../components/SignatureSession';
import { AppearanceText as Text } from '../components/AppearanceText';
import { ActionButton } from '../components/ui';
import { useAppearance } from '../providers/appearance';
import { useLanguage } from '../providers/language';
import AssignmentBoard from './AssignmentBoard';
import { MAX_PHASE4_CLIENT_FILE_BYTES,type Phase4Assignment,type Phase4Phase,type Phase4Snapshot,type Phase4Upload } from './connection';

type Props={live?:boolean;snapshot:Phase4Snapshot|null;busy:boolean;onRefresh:()=>void;
  onCaptureChange:(active:boolean)=>void;onAdvance:(a:Phase4Assignment)=>Promise<void>;
  onEvidence:(a:Phase4Assignment,u:Phase4Upload)=>Promise<void>;
  onDocument:(a:Phase4Assignment,p:Phase4Phase)=>Promise<ArrayBuffer>;
  onConfirmEvidence?:(a:Phase4Assignment,p:Phase4Phase)=>Promise<Phase4Assignment>;
  onReviewPhoto?:(a:Phase4Assignment,p:Phase4Phase,id:string)=>Promise<ArrayBuffer>;
  isSessionActive:()=>boolean};
async function cacheDelete(uri:string|null|undefined){
  if(uri&&FileSystem.cacheDirectory&&uri.startsWith(FileSystem.cacheDirectory))await FileSystem.deleteAsync(uri,{idempotent:true}).catch(()=>{});
}
async function fileSize(uri:string){
  if(!uri.startsWith('file://'))throw new Error('Private native file unavailable.');
  const info=await FileSystem.getInfoAsync(uri);
  const size=info.exists&&!info.isDirectory&&'size' in info?info.size:0;
  if(typeof size!=='number'||size<1||size>MAX_PHASE4_CLIENT_FILE_BYTES)throw new Error('Image is missing or too large. Capture again.');
  return size;
}
function encodeBase64(bytes:ArrayBuffer){
  const b=new Uint8Array(bytes),abc='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';let out='';
  for(let i=0;i<b.length;i+=3){
    const value=(b[i]<<16)|((b[i+1]??0)<<8)|(b[i+2]??0);
    out+=abc[(value>>18)&63]+abc[(value>>12)&63]+(i+1<b.length?abc[(value>>6)&63]:'=')+(i+2<b.length?abc[value&63]:'=');
  }
  return out;
}
export default function Phase4Board(props:Props){
  const {palette}=useAppearance(),{language}=useLanguage(),tr=(en:string,es:string)=>language==='es'?es:en;
  const [localBusy,setLocalBusy]=useState(false),[signing,setSigning]=useState<{assignment:Phase4Assignment;phase:Phase4Phase}|null>(null);
  const lock=useRef(false),signatureSaving=useRef(false);
  const [review,setReview]=useState<{assignment:Phase4Assignment;phase:Phase4Phase;index:number;uri:string;loaded:boolean;error:boolean}|null>(null);
  const reviewSerial=useRef(0),reviewSaving=useRef(false);
  const start=()=>{if(lock.current||props.busy||!props.isSessionActive())return false;lock.current=true;props.onCaptureChange(true);setLocalBusy(true);return true;};
  const finish=()=>{lock.current=false;props.onCaptureChange(false);setLocalBusy(false);};
  const err=()=>Alert.alert(tr('Update not confirmed','Actualización sin confirmar'),tr('Refresh the shipment before trying again.','Actualiza el envío antes de intentar de nuevo. No se supone que esté completado.'));
  const photo=async(a:Phase4Assignment)=>{
    if(!a.controls.phase||!a.controls.canPhoto||!start())return;
    const phase=a.controls.phase;
    let original:string|null=null,resized:string|null=null;
    try{
      if(Platform.OS==='web')throw new Error('Native camera only.');
      const permission=await ImagePicker.requestCameraPermissionsAsync();if(!permission.granted)throw new Error('Camera permission required.');
      const result=await ImagePicker.launchCameraAsync({mediaTypes:['images'],quality:0.8,allowsEditing:false,base64:false,exif:false});
      if(result.canceled)return;
      const asset=result.assets[0];if(!asset?.uri||!Number.isFinite(asset.width)||!Number.isFinite(asset.height)||asset.width<1||asset.height<1)throw new Error('Camera image unavailable.');
      original=asset.uri;
      const longest=Math.max(asset.width,asset.height);
      const resize=longest>1280?{resize:asset.width>=asset.height?{width:1280}:{height:1280}}:null;
      const image=await ImageManipulator.manipulateAsync(asset.uri,resize?[resize]:[],{compress:0.65,format:ImageManipulator.SaveFormat.JPEG});
      resized=image.uri;
      const size=await fileSize(image.uri);
      if(!props.isSessionActive())throw new Error('Reopen the test workspace.');
      await props.onEvidence(a,{phase,kind:'photo',signerName:'',size,file:{uri:image.uri,name:'test-photo.jpg',type:'image/jpeg'}});
    }catch{err();}
    finally{await cacheDelete(resized);if(original!==resized)await cacheDelete(original);finish();}
  };
  const reviewAt=async(a:Phase4Assignment,phase:Phase4Phase,index:number)=>{
    const ref=a[phase].photoRefs?.[index];
    if(!ref||!props.onReviewPhoto)return;
    const serial=++reviewSerial.current;
    setReview({assignment:a,phase,index,uri:'',loaded:false,error:false});
    try{
      const bytes=await props.onReviewPhoto(a,phase,ref.id);
      if(serial!==reviewSerial.current||!props.isSessionActive())return;
      setReview({assignment:a,phase,index,uri:'data:image/jpeg;base64,'+encodeBase64(bytes),loaded:false,error:false});
    }catch{if(serial===reviewSerial.current)setReview({assignment:a,phase,index,uri:'',loaded:false,error:true});}
  };
  const beginReview=(a:Phase4Assignment)=>{
    if(!a.controls.phase||!a.controls.canConfirm||!props.onReviewPhoto||!start())return;
    void reviewAt(a,a.controls.phase,0);
  };
  const closeReview=()=>{if(reviewSaving.current)return;++reviewSerial.current;setReview(null);finish();};
  const confirmReview=async()=>{
    if(!review||!review.loaded||review.index!==((review.assignment[review.phase].photoRefs?.length??0)-1)||!props.onConfirmEvidence||reviewSaving.current||!props.isSessionActive())return;
    reviewSaving.current=true;
    try{
      const fresh=await props.onConfirmEvidence(review.assignment,review.phase);
      // The signature pad opens only after the server confirms the exact photo set.
      ++reviewSerial.current;setReview(null);setSigning({assignment:fresh,phase:review.phase});
    }catch{err();++reviewSerial.current;setReview(null);finish();}
    finally{reviewSaving.current=false;}
  };
  const beginSignature=(a:Phase4Assignment)=>{
    if(!a.controls.phase||!a.controls.canSign||Platform.OS==='web'||!start())return;
    setSigning({assignment:a,phase:a.controls.phase});
  };
  const closeSignature=()=>{if(signatureSaving.current)return;setSigning(null);finish();};
  const saveSignature=async(capture:SignatureCapture)=>{
    const target=signing;signatureSaving.current=true;
    try{
      if(!target||!capture.pngUri||!capture.paths.length||!props.isSessionActive()||
        capture.type!==(target.phase==='pickup'?'dealer':'customer'))throw new Error(tr('PNG signature capture required.','Se requiere la firma PNG.'));
      const size=await fileSize(capture.pngUri);
      await props.onEvidence(target.assignment,{phase:target.phase,kind:'signature',signerName:capture.signerName,size,file:{uri:capture.pngUri,name:'test-signature.png',type:'image/png'}});
    }finally{await cacheDelete(capture.pngUri);signatureSaving.current=false;}
  };
  const advance=(a:Phase4Assignment)=>{
    const target=a.controls.advanceTo;if(!target)return;
    Alert.alert(tr('Confirm shipment update','Confirmar actualización'),
      props.live?tr('Save this change in Dispatch? Delivery may send an automatic invoice.','¿Guardar este cambio en Despacho? La entrega puede enviar una factura automática.'):tr('Save the next stage on the designated test load? Signed evidence will remain locked.','¿Guardar la siguiente etapa del envío de prueba? La evidencia firmada permanecerá bloqueada.'),[
      {text:tr('Cancel','Cancelar'),style:'cancel'},
      {text:tr('Confirm','Confirmar'),onPress:()=>{if(!start())return;void props.onAdvance(a).catch(err).finally(finish);}},
    ]);
  };
  const share=(a:Phase4Assignment,phase:Phase4Phase)=>{
    Alert.alert(props.live?tr('Signed shipment document','Documento firmado del envío'):tr('Test document','Documento de prueba'),props.live?tr('Open the secure document in the system share menu? Share only with an authorized recipient.','¿Abrir el documento en el menú para compartir? Compártelo solo con un destinatario autorizado.'):tr('Open the system share sheet for this TEST document? Only share it with your approved test operator.','¿Abrir el menú para compartir este documento de PRUEBA? Compártelo solo con tu operador de prueba autorizado.'),[
      {text:tr('Cancel','Cancelar'),style:'cancel'},
      {text:tr('Open document','Abrir documento'),onPress:()=>{
        if(!start())return;
        void (async()=>{
          let uri:string|null=null;
          try{
            if(Platform.OS==='web'||!await Sharing.isAvailableAsync()||!FileSystem.cacheDirectory)throw new Error('Native PDF sharing unavailable.');
            const bytes=await props.onDocument(a,phase);
            if(!props.isSessionActive())throw new Error('Session changed.');
            // Private cache, no public URL. User explicitly invokes the OS chooser.
            const name=`HD-${props.live?'':'TEST-'}${a.id}-${phase==='pickup'?'BOL':'POD'}-${Date.now()}.pdf`;
            uri=FileSystem.cacheDirectory+name;
            await FileSystem.writeAsStringAsync(uri,encodeBase64(bytes),{encoding:FileSystem.EncodingType.Base64});
            if(!props.isSessionActive())throw new Error('Session changed.');
            await Sharing.shareAsync(uri,{mimeType:'application/pdf',UTI:'com.adobe.pdf',dialogTitle:props.live?tr('Share signed document','Compartir documento firmado'):tr('Share TEST evidence','Compartir evidencia de PRUEBA')});
          }catch{err();}finally{await cacheDelete(uri);finish();}
        })();
      }},
    ]);
  };
  return <>
    <AssignmentBoard live={props.live} phase4 snapshot={props.snapshot} busy={props.busy||localBusy} onRefresh={props.onRefresh} renderActions={item=>{
      const a=props.snapshot?.assignments.find(x=>x.id===item.id);if(!a)return null;
      const c=a.controls,disabled=props.busy||localBusy;
      return <View style={{gap:9,marginTop:14}}>
        {c.held?<Text style={{color:palette.yellow,fontWeight:'800'}}>{tr('Evidence needs operator review. Actions locked.','La evidencia necesita revisión. Acciones bloqueadas.')}</Text>:null}
        {c.phase?<Text style={{color:palette.yellow,fontWeight:'800',fontSize:13}}>{c.phase==='pickup'?tr('PICKUP EVIDENCE','EVIDENCIA DE RECOGIDA'):tr('DELIVERY EVIDENCE','EVIDENCIA DE ENTREGA')}</Text>:null}
        {c.phase&&!c.held?<><ActionButton label={props.live?tr('Capture photo','Tomar foto'):tr('Capture test photo','Capturar foto de prueba')} tone="blue" disabled={disabled||!c.canPhoto} onPress={()=>void photo(a)}/>
          {props.live&&c.canConfirm?<ActionButton label={tr('Review & confirm evidence','Revisar y confirmar evidencia')} tone="black" disabled={disabled} onPress={()=>beginReview(a)}/>:null}
          {!props.live||c.canSign?<ActionButton label={c.phase==='pickup'?tr('Shipper signature','Firma del remitente'):tr('Receiver signature','Firma del destinatario')} tone="black" disabled={disabled||!c.canSign} onPress={()=>beginSignature(a)}/>:<Text style={{color:palette.muted,fontSize:12}}>{tr('Customer signature opens after evidence confirmation.','La firma del cliente se abre después de confirmar la evidencia.')}</Text>}</>:null}
        {c.advanceTo?<ActionButton label={c.advanceTo==='en_route'?tr('Start en route','Iniciar ruta'):c.advanceTo==='in_transit'?tr('Confirm pickup','Confirmar recogida'):tr('Confirm delivery','Confirmar entrega')} tone="blue" disabled={disabled} onPress={()=>advance(a)}/>:null}
        {c.bolReady?<ActionButton label={props.live?tr('Open BOL','Abrir BOL'):tr('Open TEST BOL','Abrir BOL de PRUEBA')} tone="black" disabled={disabled} onPress={()=>share(a,'pickup')}/>:null}
        {c.podReady?<ActionButton label={props.live?tr('Open POD','Abrir POD'):tr('Open TEST POD','Abrir POD de PRUEBA')} tone="black" disabled={disabled} onPress={()=>share(a,'delivery')}/>:null}
      </View>;
    }}/>
    <Modal visible={!!review} animationType="slide" onRequestClose={closeReview}>
      {review?<ScrollView contentContainerStyle={{padding:20,gap:14,backgroundColor:palette.void,flexGrow:1}}>
        <Text style={{color:palette.ink,fontSize:22,fontWeight:'900'}}>{tr('Review saved evidence','Revisar evidencia guardada')}</Text>
        <Text style={{color:palette.muted}}>{review.index+1} / {review.assignment[review.phase].photoRefs?.length??0}</Text>
        {review.uri?<Image source={{uri:review.uri}} resizeMode="contain" style={{width:'100%',height:350,backgroundColor:palette.cloud}} onLoad={()=>setReview(current=>current?.uri===review.uri?{...current,loaded:true}:current)} onError={()=>setReview(current=>current?.uri===review.uri?{...current,uri:'',loaded:false,error:true}:current)}/>:review.error?<ActionButton label={tr('Retry photo','Reintentar foto')} tone="black" disabled={props.busy} onPress={()=>void reviewAt(review.assignment,review.phase,review.index)}/>:<ActivityIndicator color={palette.yellow}/>}
        <Text style={{color:palette.muted}}>{tr('Check the cargo condition. Confirm only when every saved photo is correct.','Revisa el estado de la carga. Confirma solo cuando todas las fotos sean correctas.')}</Text>
        {review.index+1<(review.assignment[review.phase].photoRefs?.length??0)?<ActionButton label={tr('Next photo','Siguiente foto')} tone="blue" disabled={!review.loaded||props.busy} onPress={()=>void reviewAt(review.assignment,review.phase,review.index+1)}/>:<ActionButton label={tr('Confirm evidence complete','Confirmar evidencia completa')} tone="blue" disabled={!review.loaded||props.busy} onPress={()=>void confirmReview()}/>}
        <ActionButton label={tr('Back to add photos','Volver para agregar fotos')} tone="black" disabled={props.busy} onPress={closeReview}/>
      </ScrollView>:null}
    </Modal>
    <Modal visible={!!signing} animationType="slide" onRequestClose={closeSignature}>
      {signing?<GestureHandlerRootView style={{flex:1}}><SignatureSession phase={signing.phase} freight={signing.assignment.shipmentKind==='freight'} contactSuggestion="" onLandscapeChange={()=>{}} onClose={closeSignature} onSave={saveSignature}/></GestureHandlerRootView>:null}
    </Modal>
  </>;
}
