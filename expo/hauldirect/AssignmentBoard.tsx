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
        {!snapshot ? <Text style={{color:palette.muted,marginTop:10}}>{tr('Refresh required to show current assignments.','Actualiza para ver las asignaciones actuales.')}</Text>
          : snapshot.assignments.length===0 ? <Text style={{color:palette.muted,marginTop:14}}>{live?tr('No shipments assigned.','No hay envíos asignados.'):tr('No test shipments assigned. Ask your dispatcher to assign a designated test shipment.','No tienes envíos de prueba asignados. Pide al operador que te asigne uno.')}</Text> : null}
      </Card>
      {snapshot?.assignments.map(item=>(
        <Card key={item.id}>
          <View style={{flexDirection:'row',justifyContent:'space-between',alignItems:'center',gap:8,flexWrap:'wrap'}}>
            <Text style={{color:palette.ink,fontWeight:'900',fontSize:16}}>{item.reference}</Text>
            <Text style={{color:item.status==='delivered'?palette.green:palette.yellow,fontWeight:'800',fontSize:12}}>{statuses[item.status]}</Text>
          </View>
          <Text style={{color:palette.muted,fontWeight:'700',marginTop:8}}>{item.shipmentKind==='auto'?tr('Auto transport','Transporte de autos'):item.shipmentKind==='freight'?tr('Freight','Carga'):tr('Transport','Transporte')}</Text>
          {!!item.cargo && <Text style={{color:palette.ink,marginTop:4,fontWeight:'700'}}>{item.cargo}</Text>}
          <Text style={{color:palette.muted,fontSize:12,marginTop:14}}>{tr('PICKUP','RECOGIDA')} · {item.pickupDate || '—'}</Text>
          <Text style={{color:palette.ink,fontSize:16,fontWeight:'800',marginTop:2}}>{item.originCity}{item.originState?', '+item.originState:''}</Text>
          <View style={{width:2,height:14,backgroundColor:palette.yellow,marginLeft:6,marginVertical:5}}/>
          <Text style={{color:palette.muted,fontSize:12}}>{tr('DELIVERY','ENTREGA')} · {item.deliveryDate || '—'}</Text>
          <Text style={{color:palette.ink,fontSize:16,fontWeight:'800',marginTop:2,marginBottom:14}}>{item.destCity}{item.destState?', '+item.destState:''}</Text>
          <View style={{flexDirection:'row',gap:8}}>
            {evidence(tr('Pickup / BOL','Recogida / BOL'),item.pickup)}
            {evidence(tr('Delivery / POD','Entrega / POD'),item.delivery)}
          </View>
          {renderActions?.(item)}
        </Card>
      ))}
    </>
  );
}
