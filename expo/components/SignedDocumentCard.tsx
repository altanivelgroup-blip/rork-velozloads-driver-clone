import React from 'react';
import { Alert, View } from 'react-native';
import { ActionButton, Card } from '@/components/ui';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { useAppearance } from '@/providers/appearance';
import { useLanguage } from '@/providers/language';
import type { Shipment } from '@/providers/ecosystem';
import { shareSignedTransportDocument } from '@/services/signedTransportShare';
import type { DocumentKind } from '@/utils/signedTransportDocument';

export default function SignedDocumentCard({shipment}: {shipment:Shipment}) {
  const {palette}=useAppearance(), {t}=useLanguage();
  const [busy,setBusy]=React.useState<DocumentKind|null>(null);
  const lock=React.useRef(false);
  const share=async(kind:DocumentKind)=>{
    if(lock.current)return;
    lock.current=true;setBusy(kind);
    try{await shareSignedTransportDocument(shipment.id,kind);}
    catch(e){Alert.alert(t('Document not shared'),e instanceof Error?e.message:t('Try again.'));}
    finally{lock.current=false;setBusy(null);}
  };
  return <Card>
    <Text style={{color:palette.ink,fontWeight:'800',fontSize:16}}>{t('Signed transportation documents')}</Text>
    <Text style={{color:palette.chromeMuted,fontSize:12,marginTop:4}}>{shipment.loadNumber || shipment.id}</Text>
    <Text style={{color:palette.chromeMuted,fontSize:12,marginTop:4}}>{t('Share a private PDF with the shipper or receiver. No payment information is included.')}</Text>
    <View style={{gap:8,marginTop:10}}>
      <ActionButton label={t(busy==='bol'?'Preparing PDF…':'Share signed BOL')} tone="blue" disabled={!!busy} onPress={()=>void share('bol')}/>
      {shipment.deliveryEvidenceComplete===true && ['Delivered','Completed'].includes(shipment.status)?<ActionButton label={t(busy==='pod'?'Preparing PDF…':'Share signed POD')} tone="blue" disabled={!!busy} onPress={()=>void share('pod')}/>:null}
    </View>
  </Card>;
}
