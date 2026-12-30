import React,{useEffect,useRef,useState} from 'react';
import {Modal,View,ScrollView,TextInput,Pressable,ActivityIndicator} from 'react-native';
import {SafeAreaView} from 'react-native-safe-area-context';
import {AppearanceText as Text} from '../components/AppearanceText';
import {ActionButton,Card} from '../components/ui';
import {useAppearance} from '../providers/appearance';
import {useLanguage} from '../providers/language';
import {ConnectionError,EquipmentError,type LiveEquipmentChange,type LiveEquipmentSnapshot,type LiveEquipmentDraft,type LiveEquipmentKey,type LiveEquipmentKind,type LiveUnit} from './connection';

type Props={onLoad:(change?:LiveEquipmentChange)=>Promise<LiveEquipmentSnapshot>;onClose:()=>void};
type Field=[LiveEquipmentKey,string,string,'text'|'decimal'|'integer'|'choice',string[]?];
const common:Field[]=[['make','Make','Marca','text'],['model','Model','Modelo','text'],['year','Year','Año','integer']];
const truck:Field[]=[['truckType','Truck type','Tipo de camión','text'],['rearWheelSetup','Rear wheel setup','Ruedas traseras','choice',['Single Rear Wheel','Dually']],['fuelType','Fuel type','Combustible','choice',['Diesel','Gas','Electric','Other']],['mpgEmpty','Average MPG empty','MPG vacío','decimal'],['mpgLoaded','Average MPG loaded','MPG cargado','decimal'],['mpgTowing','Average MPG towing','MPG remolcando','decimal'],['tankGallons','Tank size (gallons)','Tanque (galones)','decimal'],['odometer','Current odometer','Odómetro actual','integer']];
const trailer:Field[]=[['trailerType','Trailer type','Tipo de remolque','text'],['carCapacity','Vehicle capacity (if applicable)','Capacidad de vehículos','integer']];
const registration:Field[]=[['vin','VIN','VIN','text'],['plate','License plate','Matrícula','text'],['registrationState','Registration state (2 letters)','Estado de registro (2 letras)','text'],['registrationType','Registration type','Tipo de registro','choice',['Standard','Permanent']],['registrationExpiration','Registration expiration (YYYY-MM-DD)','Vencimiento de registro (AAAA-MM-DD)','text'],['inspectionExpiration','Inspection expiration (YYYY-MM-DD)','Vencimiento de inspección (AAAA-MM-DD)','text'],['notes','Notes','Notas','text']];
const draftOf=(kind:LiveEquipmentKind,unit?:LiveUnit):LiveEquipmentDraft=>({kind,unitNumber:unit?.unitNumber??'',specs:unit?.specs??'',driverId:unit?.driverId??'owner',details:{...unit?.details}});

export default function EquipmentProfile({onLoad,onClose}:Props){
  const {palette}=useAppearance(),{language}=useLanguage();
  const tr=(en:string,es:string)=>language==='es'?es:en;
  const [data,setData]=useState<LiveEquipmentSnapshot|null>(null);
  const [draft,setDraft]=useState<LiveEquipmentDraft|null>(null),[existing,setExisting]=useState<LiveUnit|undefined>();
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const active=useRef(true),lock=useRef(false);
  const fieldStyle={minHeight:48,paddingHorizontal:12,paddingVertical:9,borderRadius:10,borderWidth:1,borderColor:palette.line,backgroundColor:palette.cloud,color:palette.ink};
  const explanation=(e:unknown)=>{
    const code=e instanceof EquipmentError||e instanceof ConnectionError?e.code:'save_unconfirmed';
    switch(code){
      case 'duplicate_unit':return tr('That unit number is already registered.','Ese número de unidad ya está registrado.');
      case 'invalid_fields':return tr('Check unit details, VIN, dates and numeric values.','Revisa los datos, VIN, fechas y valores numéricos.');
      case 'invalid_driver':return tr('Choose an active driver.','Elige un conductor activo.');
      case 'stale_equipment':return tr('Equipment changed. Refresh before editing again.','El equipo cambió. Actualiza antes de editar.');
      case 'backend_update_required':return tr('Equipment editing requires the matching Dispatch update.','La edición requiere la actualización de Despacho.');
      case 'owner_required':case 'identity-mismatch':case 'session-expired':return tr('Equipment access could not be verified. Close and sign in again.','No se pudo verificar el acceso. Cierra e inicia sesión de nuevo.');
      default:return tr('Inventory could not be verified. Refresh before retrying any save.','No se pudo verificar el inventario. Actualiza antes de volver a guardar.');
    }
  };
  const load=async(change?:LiveEquipmentChange)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);setError('');setNotice('');
    try{
      const next=await onLoad(change);
      if(!active.current)return;
      setData(next);
      if(change){setDraft(null);setExisting(undefined);setNotice(tr('Equipment saved to Dispatch.','Equipo guardado en Despacho.'));}
    }catch(e){
      if(active.current){
        setError(explanation(e));
        // Do not let a failed or ambiguous save be blindly retried.
        if(!(change&&e instanceof EquipmentError&&['invalid_fields','duplicate_unit','invalid_driver'].includes(e.code))){
          setData(null);setDraft(null);setExisting(undefined);
        }
      }
    }finally{lock.current=false;if(active.current)setBusy(false);}
  };
  useEffect(()=>{active.current=true;void load();return()=>{active.current=false;};},[]);
  const start=(kind:LiveEquipmentKind,unit?:LiveUnit)=>{
    if(!data?.canEdit||busy)return;
    setExisting(unit);setDraft(draftOf(kind,unit));setError('');setNotice('');
  };
  const save=()=>{if(!draft||!data?.canEdit||busy)return;if(!draft.unitNumber.trim()){setError(tr('Enter a unit number.','Ingresa un número de unidad.'));return;}
    const specs=draft.specs.trim()||[draft.details.year,draft.details.make,draft.details.model,draft.details.trailerType].filter(Boolean).join(' ').slice(0,120);
    void load({draft:{...draft,specs},existing});
  };
  const fields=draft?[...common,...(draft.kind==='truck'?truck:trailer),...registration]:[];
  const pick=(value:string,option:string,onPress:()=>void,label:string)=><Pressable key={option} accessibilityRole="button" accessibilityState={{selected:value===option,disabled:busy}} disabled={busy} onPress={onPress} style={{borderRadius:10,borderWidth:1,borderColor:value===option?palette.yellow:palette.line,backgroundColor:value===option?palette.cloud:palette.void,padding:10}}>
    <Text style={{color:value===option?palette.yellow:palette.ink,fontWeight:'700'}}>{label}</Text>
  </Pressable>;
  return <Modal visible animationType="slide" onRequestClose={()=>{if(!lock.current)onClose();}}>
    <SafeAreaView style={{flex:1,backgroundColor:palette.void}}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{padding:18,gap:12}}>
        <Text style={{color:palette.ink,fontSize:26,fontWeight:'900'}}>{tr('Equipment inventory','Inventario de equipo')}</Text>
        <ActionButton label={tr('Back to driver dashboard','Volver al panel del conductor')} tone="black" disabled={busy} onPress={onClose}/>
        {busy?<ActivityIndicator color={palette.yellow}/>:null}
        {error?<Text accessibilityRole="alert" style={{color:palette.red,fontWeight:'700'}}>{error}</Text>:null}
        {notice?<Text accessibilityRole="alert" style={{color:palette.green,fontWeight:'700'}}>{notice}</Text>:null}
        {!data?<ActionButton label={tr('Refresh inventory','Actualizar inventario')} tone="blue" disabled={busy} onPress={()=>void load()}/>:null}
        {data&&!draft?<Card>
          <Text style={{color:palette.ink,fontSize:18,fontWeight:'900'}}>{data.units.filter(u=>u.kind==='truck').length} {tr('Trucks','Camiones')} · {data.units.filter(u=>u.kind==='trailer').length} {tr('Trailers','Remolques')}</Text>
          <Text style={{color:palette.muted,marginVertical:10}}>{data.role==='driver'?tr('Your assigned equipment · view only','Tu equipo asignado · solo lectura'):data.canEdit?tr('Manage the same equipment used by Dispatch.','Administra el mismo equipo de Despacho.'):tr('The Dispatch update is required before editing.','Se requiere actualizar Despacho antes de editar.')}</Text>
          {data.canEdit?<View style={{gap:8}}><ActionButton label={tr('Add truck','Agregar camión')} tone="blue" disabled={busy} onPress={()=>start('truck')}/><ActionButton label={tr('Add trailer','Agregar remolque')} tone="black" disabled={busy} onPress={()=>start('trailer')}/></View>:null}
          <ActionButton label={tr('Refresh inventory','Actualizar inventario')} tone="black" disabled={busy} onPress={()=>void load()}/>
        </Card>:null}
        {data&&!draft?data.units.map(unit=><Card key={unit.id}>
          <Text style={{color:palette.ink,fontSize:18,fontWeight:'900'}}>{unit.kind==='truck'?tr('Truck','Camión'):tr('Trailer','Remolque')} #{unit.unitNumber}</Text>
          <Text style={{color:palette.muted,marginTop:4}}>{unit.specs||[unit.details.year,unit.details.make,unit.details.model].filter(Boolean).join(' ')||'—'}</Text>
          <Text style={{color:unit.status==='maintenance'?palette.yellow:palette.green,marginVertical:5}}>{unit.status==='maintenance'?tr('Maintenance','Mantenimiento'):unit.onLoad?tr('On load','En carga'):tr('Available','Disponible')}</Text>
          {[...common,...(unit.kind==='truck'?truck:trailer),...registration].map(([key,en,es])=>unit.details[key]?<View key={key} style={{flexDirection:'row',justifyContent:'space-between',gap:12,paddingVertical:5}}><Text style={{color:palette.muted,flex:1}}>{tr(en,es)}</Text><Text style={{color:palette.ink,flex:1,textAlign:'right'}}>{unit.details[key]}</Text></View>:null)}
          {data.canEdit&&unit.revision?<ActionButton label={tr('Edit unit','Editar unidad')} tone="black" disabled={busy} onPress={()=>start(unit.kind,unit)}/>:null}
        </Card>):null}
        {draft&&data?.canEdit?<Card>
          <Text style={{color:palette.ink,fontSize:20,fontWeight:'900',marginBottom:10}}>{existing?tr('Edit unit','Editar unidad'):draft.kind==='truck'?tr('Add truck','Agregar camión'):tr('Add trailer','Agregar remolque')}</Text>
          <Text style={{color:palette.muted,marginBottom:10}}>{tr('Unit number is required. Other details are optional.','El número de unidad es obligatorio. Los demás datos son opcionales.')}</Text>
          <Text style={{color:palette.ink,marginBottom:5}}>{tr('Unit number','Número de unidad')}</Text>
          <TextInput accessibilityLabel={tr('Unit number','Número de unidad')} style={fieldStyle} value={draft.unitNumber} editable={!busy} maxLength={20} onChangeText={unitNumber=>setDraft(d=>d?{...d,unitNumber}:d)}/>
          <Text style={{color:palette.ink,marginVertical:5}}>{tr('Equipment description','Descripción del equipo')}</Text>
          <TextInput accessibilityLabel={tr('Equipment description','Descripción del equipo')} style={fieldStyle} value={draft.specs} editable={!busy} maxLength={120} onChangeText={specs=>setDraft(d=>d?{...d,specs}:d)}/>
          {fields.map(([key,en,es,kind,options])=><View key={key} style={{marginTop:12,gap:6}}>
            <Text style={{color:palette.ink,fontWeight:'700'}}>{tr(en,es)}</Text>
            {options?<View style={{flexDirection:'row',flexWrap:'wrap',gap:8}}>{options.map(option=>pick(draft.details[key]??'',option,()=>setDraft(d=>d?{...d,details:{...d.details,[key]:option}}:d),option))}{pick(draft.details[key]??'','',()=>setDraft(d=>d?{...d,details:{...d.details,[key]:''}}:d),tr('Not set','Sin definir'))}</View>:<TextInput accessibilityLabel={tr(en,es)} style={fieldStyle} keyboardType={kind==='decimal'?'decimal-pad':kind==='integer'?'number-pad':'default'} autoCapitalize={['vin','plate','registrationState'].includes(key)?'characters':'sentences'} value={draft.details[key]??''} maxLength={key==='notes'?1000:120} editable={!busy} multiline={key==='notes'} onChangeText={value=>setDraft(d=>d?{...d,details:{...d.details,[key]:value}}:d)}/>}
          </View>)}
          <Text style={{color:palette.ink,fontWeight:'700',marginTop:15}}>{tr('Default assigned driver','Conductor asignado')}</Text>
          <View style={{flexDirection:'row',flexWrap:'wrap',gap:8,marginVertical:10}}>
            {pick(draft.driverId,'owner',()=>setDraft(d=>d?{...d,driverId:'owner'}:d),tr('Owner-operator','Propietario conductor'))}
            {pick(draft.driverId,'',()=>setDraft(d=>d?{...d,driverId:''}:d),tr('Unassigned','Sin asignar'))}
            {data.drivers.map(driver=>pick(draft.driverId,driver.id,()=>setDraft(d=>d?{...d,driverId:driver.id}:d),driver.name))}
            {!!existing?.driverId&&existing.driverId!=='owner'&&!data.drivers.some(d=>d.id===existing.driverId)?pick(draft.driverId,existing.driverId,()=>setDraft(d=>d?{...d,driverId:existing?.driverId??''}:d),tr('Keep existing assignment','Mantener asignación existente')):null}
          </View>
          <ActionButton label={tr('Save equipment','Guardar equipo')} tone="blue" disabled={busy||!draft.unitNumber.trim()} onPress={save}/>
          <ActionButton label={tr('Cancel','Cancelar')} tone="black" disabled={busy} onPress={()=>{setDraft(null);setExisting(undefined);}}/>
        </Card>:null}
      </ScrollView>
    </SafeAreaView>
  </Modal>;
}
