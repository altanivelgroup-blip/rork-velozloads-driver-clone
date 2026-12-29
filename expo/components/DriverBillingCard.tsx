import React from 'react';
import { Alert, Platform, TextInput, View } from 'react-native';
import { collection, doc, getDocsFromServer, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { getFirebaseFirestore, getFirebaseAuth } from '@/services/firebase';
import { isProductionFlaggedShipment } from '@/providers/ecosystem';
import { useAppearance } from '@/providers/appearance';
import { useLanguage } from '@/providers/language';
import { LocalizedText as Text } from '@/components/LocalizedText';
import { ActionButton, Card, SectionTitle } from '@/components/ui';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { amountInput, emptyAmounts, makeReport, presetRange, projectBilling, summary, type BillingRow, type Data, type PrivateAmounts, type ReportKind } from '@/utils/driverBillingReport';

const usd=(n:number|null)=>n===null?'—':'$'+(n/100).toFixed(2);
const inputVal=(n:number|null)=>n===null?'':(n/100).toFixed(2);
const keys=['fuelCents','tollCents','otherCents','receivedCents'] as const;
const labels=['Actual allocated fuel ($)','Actual allocated tolls ($)','Other allocated expenses ($)','Payment received ($, self-reported)'];
export default function DriverBillingCard({driverId,truckProfile}:{driverId:string;truckProfile:Record<string,unknown>|null}){
 const {palette}=useAppearance(),{t}=useLanguage();
 const [range,setRange]=React.useState(()=>presetRange('week'));
 const [rows,setRows]=React.useState<Data[]|null>(null);
 const [entries,setEntries]=React.useState<Record<string,Data>>({});
 const [error,setError]=React.useState('');
 const [busy,setBusy]=React.useState(false);
 const [price,setPrice]=React.useState('');
 const [mpg,setMpg]=React.useState('');
 const [mode,setMode]=React.useState<ReportKind>('billing');
 const [shipper,setShipper]=React.useState('');
 const [filter,setFilter]=React.useState('All');
 const [selected,setSelected]=React.useState<BillingRow|null>(null);
 const [draft,setDraft]=React.useState<Record<keyof PrivateAmounts,string>>({fuelCents:'',tollCents:'',otherCents:'',receivedCents:''});
 const generation=React.useRef(0), actionLock=React.useRef(false);
 const load=React.useCallback(async()=>{
   const serial=++generation.current;setRows(null);setError('');
   try{
     if(getFirebaseAuth().currentUser?.uid!==driverId)throw Error('Sign in to view history.');
     const db=getFirebaseFirestore();
     const [s,e]=await Promise.all([getDocsFromServer(query(collection(db,'shipments'),where('driverId','==',driverId))),getDocsFromServer(collection(db,'drivers',driverId,'billingEntries'))]);
     if(serial!==generation.current||getFirebaseAuth().currentUser?.uid!==driverId)return;
     setEntries(Object.fromEntries(e.docs.map(d=>[d.id,d.data()])));
     setRows(s.docs.map(d=>({...d.data(),shipmentId:d.id})).filter(row=>!isProductionFlaggedShipment(row)));
   }catch(e){if(serial===generation.current)setError(e instanceof Error?e.message:'History unavailable.');}
 },[driverId]);
 React.useEffect(()=>{void load();return ()=>{generation.current++;};},[load]);
 const profileMpg=String(truckProfile?.mpgLoaded??truckProfile?.mpgTowing??'');
 let result:ReturnType<typeof projectBilling>|null=null,rangeError='';
 if(rows)try{result=projectBilling(rows,driverId,entries,range.start,range.end,mpg||profileMpg,price);}catch(e){rangeError=e instanceof Error?e.message:'Invalid date range.';}
 const visible=(result?.rows??[]).filter(r=>(!shipper.trim()||r.shipper.toLowerCase().includes(shipper.trim().toLowerCase()))&&(filter==='All'||filter==='Not reconciled'&&r.balance===null||filter==='Received'&&r.balance===0||filter==='Outstanding'&&r.balance!==null&&r.balance>0||filter==='Overdue'&&r.payment.startsWith('Overdue')));
 const totals=summary(visible);
 const field={borderWidth:1,borderColor:palette.hairline,borderRadius:8,padding:10,color:palette.ink,minWidth:100};
 const select=(r:BillingRow)=>{setSelected(r);setDraft(Object.fromEntries(keys.map(k=>[k,inputVal(r.amounts[k])])) as typeof draft);};
 const save=async()=>{
   if(!selected||actionLock.current)return;
   actionLock.current=true;setBusy(true);
   try{
     if(getFirebaseAuth().currentUser?.uid!==driverId)throw Error('Sign in again.');
     const values={...emptyAmounts};for(const k of keys)values[k]=amountInput(draft[k]);
     const ref=doc(getFirebaseFirestore(),'drivers',driverId,'billingEntries',selected.id);
     await setDoc(ref,{...values,driverId,shipmentId:selected.id,updatedAt:serverTimestamp()});
     if(getFirebaseAuth().currentUser?.uid===driverId){setEntries(old=>({...old,[selected.id]:values}));setSelected(null);}
   }catch(e){Alert.alert(t('Could not save'),e instanceof Error?e.message:t('Try again.'));}
   finally{setBusy(false);actionLock.current=false;}
 };
 const exportFile=async(action:'print'|'pdf'|'csv')=>{
   if(!result||!visible.length||actionLock.current||getFirebaseAuth().currentUser?.uid!==driverId)return;
   // Browser print opens synchronously on user action to avoid popup blockers.
   const report=makeReport(visible,mode,range.start,range.end,result.missingDates);
   if(Platform.OS==='web'){
     try{
       if(action==='csv'){const url=URL.createObjectURL(new Blob([report.csv],{type:'text/csv;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download=report.filename+'.csv';document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
       else{const popup=window.open('','_blank');if(!popup)throw Error('Allow popups to print or save a PDF.');popup.opener=null;popup.document.write(report.html);popup.document.close();popup.focus();popup.print();}
     }catch(e){Alert.alert(t('Report unavailable'),e instanceof Error?e.message:t('Try again.'));}
     return;
   }
   actionLock.current=true;setBusy(true);
   try{
     if(action==='print'){await Print.printAsync({html:report.html,orientation:Print.Orientation.landscape});return;}
     if(!await Sharing.isAvailableAsync()||!FileSystem.cacheDirectory)throw Error('File sharing is unavailable on this device.');
     const dir=FileSystem.cacheDirectory+'veloz-billing-'+Date.now()+'/';await FileSystem.makeDirectoryAsync(dir,{intermediates:true});
     const dest=dir+report.filename+'.'+action;
     if(action==='csv')await FileSystem.writeAsStringAsync(dest,report.csv);
     else{const result=await Print.printToFileAsync({html:report.html,width:792,height:612});await FileSystem.moveAsync({from:result.uri,to:dest});}
     if(getFirebaseAuth().currentUser?.uid!==driverId)throw Error('Sign in again.');
     await Sharing.shareAsync(dest,{mimeType:action==='csv'?'text/csv':'application/pdf',UTI:action==='csv'?'public.comma-separated-values-text':'com.adobe.pdf',dialogTitle:'Share VelozOS report'});
   }catch(e){Alert.alert(t('Report unavailable'),e instanceof Error?e.message:t('Try again.'));}
   finally{setBusy(false);actionLock.current=false;}
 };
 return <>
  <SectionTitle title={t('Load History & Billing')}/>
  <Card>
   <Text style={{color:palette.ink,fontWeight:'800',fontSize:16}}>{t('Completed loads by delivery date')}</Text>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:6,marginVertical:8}}>
    {(['week','twoWeeks','month','year'] as const).map((k,i)=><ActionButton key={k} label={t(['Last 7 days','Last 14 days','This month','This year'][i])} tone="black" onPress={()=>setRange(presetRange(k))}/>)}
   </View>
   <Text style={{color:palette.chromeMuted}}>{t('Custom date range (YYYY-MM-DD, local time)')}</Text>
   <View style={{flexDirection:'row',flexWrap:'wrap',gap:8,marginVertical:8}}>
    <TextInput style={field} accessibilityLabel="Start date" value={range.start} onChangeText={start=>setRange(r=>({...r,start}))} placeholder="YYYY-MM-DD" placeholderTextColor={palette.chromeMuted}/>
    <TextInput style={field} accessibilityLabel="End date" value={range.end} onChangeText={end=>setRange(r=>({...r,end}))} placeholder="YYYY-MM-DD" placeholderTextColor={palette.chromeMuted}/>
   </View>
   <View style={{flexDirection:'row',gap:6,flexWrap:'wrap'}}><ActionButton label={t('Billing statement')} tone={mode==='billing'?'blue':'black'} onPress={()=>setMode('billing')}/><ActionButton label={t('Private operating report')} tone={mode==='expenses'?'blue':'black'} onPress={()=>setMode('expenses')}/></View>
   <TextInput style={[field,{marginVertical:8}]} value={shipper} onChangeText={setShipper} placeholder={t('Filter by shipper')} placeholderTextColor={palette.chromeMuted}/>
   <View style={{flexDirection:'row',gap:6,flexWrap:'wrap'}}>{['All','Not reconciled','Received','Outstanding','Overdue'].map(k=><ActionButton key={k} label={t(k)} tone={filter===k?'blue':'black'} onPress={()=>setFilter(k)}/>)}</View>
   {mode==='expenses'&&<View style={{gap:8,marginTop:10}}>
    <Text style={{color:palette.chromeMuted}}>{t('Optional fuel estimate assumptions; not historical price or actual spending.')}</Text>
    <TextInput style={field} value={mpg} onChangeText={setMpg} placeholder={profileMpg?'MPG: '+profileMpg:'MPG'} placeholderTextColor={palette.chromeMuted} keyboardType="decimal-pad"/>
    <TextInput style={field} value={price} onChangeText={setPrice} placeholder={t('Fuel price per gallon ($)')} placeholderTextColor={palette.chromeMuted} keyboardType="decimal-pad"/>
   </View>}
   {!!error&&<Text style={{color:palette.red}}>{error}</Text>}
   {!!rangeError&&<Text style={{color:palette.red}}>{rangeError}</Text>}
   {!rows&&!error&&<Text style={{color:palette.chromeMuted,marginTop:8}}>{t('Reading complete authorized history…')}</Text>}
   {result&&<View style={{gap:6,marginVertical:10}}>
    <Text style={{color:palette.ink,fontWeight:'800'}}>{visible.length} {t('completed loads')}</Text>
    <Text style={{color:palette.ink}}>{t('Recorded rates')}: {usd(totals.rate.cents)} ({totals.rate.missing} {t('missing')})</Text>
    <Text style={{color:palette.ink}}>{t('Self-reported received')}: {usd(totals.received.cents)} ({totals.received.missing} {t('unknown')})</Text>
    <Text style={{color:palette.ink}}>{t('Known outstanding')}: {usd(totals.balance.cents)} ({totals.balance.missing} {t('unknown')})</Text>
    {mode==='expenses'&&<Text style={{color:palette.ink}}>{t('Actual allocated fuel')}: {usd(totals.fuel.cents)} ({totals.fuel.missing} {t('missing')}) · {t('Estimated fuel')}: {usd(totals.estimate.cents)}</Text>}
    <Text style={{color:palette.chromeMuted}}>{t('Rates exclude unconfirmed extras. Payments are self-reported, not verified.')} {result.missingDates>0?result.missingDates+' '+t('completed loads in history have missing dates and are excluded.'):''}</Text>
    {visible.map(r=><View key={r.id} style={{borderTopWidth:1,borderTopColor:palette.hairline,paddingVertical:8,gap:4}}>
     <Text style={{color:palette.ink,fontWeight:'800'}}>{r.load} · {usd(r.charge)}</Text><Text style={{color:palette.chromeMuted}}>{r.shipper||t('Shipper not recorded')} · {new Date(r.delivered).toLocaleDateString()} · {t(r.payment)}</Text>
     {mode==='expenses'&&<Text style={{color:palette.chromeMuted}}>{t('Actual fuel')} {usd(r.amounts.fuelCents)} · {t('Estimate')} {usd(r.estimate)}</Text>}
     <ActionButton label={t('Record expenses / payment')} tone="black" disabled={busy} onPress={()=>select(r)}/>
     {selected?.id===r.id&&<View style={{gap:6}}>
      <Text style={{color:palette.chromeMuted}}>{t('Private amounts, blank means unknown. Allocate shared expenses across loads only once.')}</Text>
      {keys.map((k,i)=><TextInput key={k} accessibilityLabel={t(labels[i])} style={field} value={draft[k]} onChangeText={v=>setDraft(d=>({...d,[k]:v}))} placeholder={t(labels[i])} placeholderTextColor={palette.chromeMuted} keyboardType="decimal-pad"/>)}
      <ActionButton label={t('Save private amounts')} disabled={busy} onPress={()=>void save()}/><ActionButton label={t('Cancel')} tone="black" disabled={busy} onPress={()=>setSelected(null)}/>
     </View>}
    </View>)}
    <View style={{gap:6}}><ActionButton label={t('Print report')} disabled={busy||!visible.length} onPress={()=>void exportFile('print')}/><ActionButton label={t(Platform.OS==='web'?'Save PDF (print dialog)':'Share / save PDF')} disabled={busy||!visible.length} onPress={()=>void exportFile('pdf')}/><ActionButton label={t('Export CSV')} disabled={busy||!visible.length} onPress={()=>void exportFile('csv')}/></View>
   </View>}
   <ActionButton label={t('Refresh history')} tone="black" disabled={busy} onPress={()=>void load()}/>
  </Card>
 </>;
}
