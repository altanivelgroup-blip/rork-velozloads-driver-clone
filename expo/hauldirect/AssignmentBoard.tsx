import React from 'react';
import { View } from 'react-native';
import { AppearanceText as Text } from '../components/AppearanceText';
import { ActionButton, Card } from '../components/ui';
import { useAppearance } from '../providers/appearance';
import { useLanguage } from '../providers/language';
import type { Phase3Assignment, Phase3Evidence, Phase3Snapshot } from './connection';

export default function AssignmentBoard({ snapshot, busy, onRefresh, renderActions, live = false, phase4 = false }: {
  snapshot: Phase3Snapshot | null; busy: boolean; onRefresh: () => void; renderActions?: (item:Phase3Assignment)=>React.ReactNode; live?:boolean; phase4?:boolean;
}) {
  const { palette } = useAppearance();
  const { language } = useLanguage();
  const tr=(en:string,es:string)=>language==='es'?es:en;
  const statuses: Record<Phase3Assignment['status'],string> = {
    booked:tr('Assigned','Asignado'),en_route:tr('En route to pickup','En ruta a recogida'),
    in_transit:tr('In transit','En tránsito'),delivered:tr('Delivered','Entregado'),
  };
  const stop=(item:Phase3Assignment,phase:'pickup'|'delivery')=>{
    const detail=item.liveDetails?.[phase];
    const city=phase==='pickup'?item.originCity:item.destCity;
    const state=phase==='pickup'?item.originState:item.destState;
    const date=phase==='pickup'?item.pickupDate:item.deliveryDate;
    const cityLine=[city,state].filter(Boolean).join(', ')+(detail?.zip?' '+detail.zip:'');
    return <View style={{marginTop:12}}>
      <Text style={{color:palette.muted,fontSize:12}}>{phase==='pickup'?tr('PICKUP','RECOGIDA'):tr('DELIVERY','ENTREGA')} · {date||'—'}</Text>
      {!!(detail?.start||detail?.end)&&<Text style={{color:palette.muted,fontSize:12,marginTop:2}}>{[detail?.start,detail?.end].filter(Boolean).join(' – ')}</Text>}
      {!!detail?.business&&<Text style={{color:palette.ink,fontWeight:'800',marginTop:3}}>{detail.business}</Text>}
      {!!detail?.street&&<Text style={{color:palette.ink,marginTop:3}}>{detail.street}</Text>}
      <Text style={{color:palette.ink,fontSize:16,fontWeight:'800',marginTop:2}}>{cityLine||'—'}</Text>
      {!!(detail?.contactName||detail?.contactPhone)&&<Text style={{color:palette.muted,marginTop:4}}>{[detail?.contactName,detail?.contactPhone].filter(Boolean).join(' · ')}</Text>}
    </View>;
  };
  const evidence=(label:string,item:Phase3Evidence)=>(
    <View style={{flex:1,padding:10,borderRadius:10,borderWidth:1,borderColor:palette.line,backgroundColor:palette.cloud}}>
      <Text style={{color:palette.ink,fontWeight:'800',fontSize:13}}>{label}</Text>
      <Text style={{color:palette.muted,fontSize:12,marginTop:4}}>{item.photoCount} {tr('photos recorded','fotos registradas')}</Text>
      <Text style={{color:item.signatureRecorded?palette.green:palette.muted,fontSize:12,marginTop:4}}>{item.signatureRecorded?tr('Signature recorded','Firma registrada'):tr('Signature pending','Firma pendiente')}</Text>
      <Text style={{color:item.complete?palette.green:palette.yellow,fontWeight:'800',fontSize:12,marginTop:4}}>{item.complete?tr('Evidence complete','Evidencia completa'):tr('Evidence pending','Evidencia pendiente')}</Text>
    </View>
  );
  return (
    <>
      <Card>
        <Text style={{color:palette.yellow,fontSize:12,fontWeight:'900',marginBottom:7}}>{live?tr('LIVE DISPATCH','DESPACHO EN VIVO'):phase4?tr('PHASE 4 · TEST EVIDENCE','FASE 4 · EVIDENCIA DE PRUEBA'):tr('PHASE 3 · READ-ONLY PILOT','FASE 3 · PRUEBA DE SOLO LECTURA')}</Text>
        <Text style={{color:palette.ink,fontSize:23,fontWeight:'900'}}>{tr('My assigned shipments','Mis envíos asignados')}</Text>
        <Text style={{color:palette.muted,marginVertical:10}}>{live?tr('Changes are saved to Dispatch.','Los cambios se guardan en Despacho.'):tr('Only designated test shipments assigned to your verified driver profile are shown.','Solo se muestran envíos de prueba asignados a tu perfil de conductor verificado.')}</Text>
        <ActionButton label={busy?tr('Refreshing…','Actualizando…'):tr('Refresh assignments','Actualizar envíos')} tone="blue" disabled={busy} onPress={onRefresh}/>
        {!snapshot ? <Text style={{color:palette.muted,marginTop:10}}>{busy?tr('Checking current assignments…','Consultando asignaciones…'):tr('Assignments unavailable. Refresh to check again.','Asignaciones no disponibles. Actualiza para consultar de nuevo.')}</Text>
          : snapshot.assignments.length===0 ? <Text style={{color:palette.muted,marginTop:14}}>{live?tr('No shipments assigned.','No hay envíos asignados.'):tr('No test shipments assigned. Ask your dispatcher to assign a designated test shipment.','No tienes envíos de prueba asignados. Pide al operador que te asigne uno.')}</Text> : live?<Text style={{color:palette.muted,marginTop:12}}>{snapshot.assignments.filter(a=>a.status!=='delivered').length} {tr('active','activos')} · {snapshot.assignments.filter(a=>a.status==='delivered').length} {tr('delivered','entregados')}</Text>:null}
      </Card>
      {snapshot?.assignments.map(item=>(
        <Card key={item.id}>
          <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}}>
            <Text style={{color:palette.ink,fontWeight:'900',fontSize:16}}>{item.reference}</Text>
            <Text style={{color:item.status==='delivered'?palette.green:palette.yellow,fontWeight:'800',fontSize:12}}>{statuses[item.status]}</Text>
          </View>
          <Text style={{color:palette.muted,fontWeight:'700',marginTop:8}}>{item.shipmentKind==='auto'?tr('Auto transport','Transporte de autos'):item.shipmentKind==='freight'?tr('Freight','Carga'):tr('Transport','Transporte')}</Text>
          {!!item.cargo && <Text style={{color:palette.ink,marginTop:4,fontWeight:'700'}}>{item.cargo}</Text>}
          {item.shipmentKind==='freight'&&item.liveDetails&&<Text style={{color:palette.muted,marginTop:4}}>{[
            item.liveDetails.freightWeightLbs?item.liveDetails.freightWeightLbs+' lb':'',
            item.liveDetails.freightPieces?item.liveDetails.freightPieces+' '+tr('pieces','piezas'):'',
            item.liveDetails.freightPallets?item.liveDetails.freightPallets+' '+tr('pallets','tarimas'):'',
          ].filter(Boolean).join(' · ')}</Text>}
          {stop(item,'pickup')}
          <View style={{width:2,height:14,backgroundColor:palette.yellow,marginLeft:6,marginVertical:5}}/>
          {stop(item,'delivery')}
          {!!item.liveDetails?.notes&&<View style={{marginTop:12}}><Text style={{color:palette.muted,fontSize:12}}>{tr('Driver instructions','Instrucciones del conductor')}</Text><Text style={{color:palette.ink,marginTop:4}}>{item.liveDetails.notes}</Text></View>}
          <View style={{flexDirection:'row',gap:8,marginTop:14}}>
            {evidence(tr('Pickup / BOL','Recogida / BOL'),item.pickup)}
            {evidence(tr('Delivery / POD','Entrega / POD'),item.delivery)}
          </View>
          {renderActions?.(item)}
        </Card>
      ))}
    </>
  );
}
