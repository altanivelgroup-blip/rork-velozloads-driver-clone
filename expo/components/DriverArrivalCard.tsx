import React, {useState,useRef} from "react";
import {Alert,TextInput,View,Pressable} from "react-native";
import {httpsCallable} from "firebase/functions";
import {getFirebaseFunctions} from "@/services/firebase";
import {ActionButton,Card} from "@/components/ui";
import {LocalizedText as Text} from "@/components/LocalizedText";
import {useAppearance} from "@/providers/appearance";
import {useLanguage} from "@/providers/language";
import {arrivalWindowLabel,draftAt,draftWindow,windowDraft,currentArrivalWindows,type WindowDraft,type ArrivalWindows} from "@/utils/driverArrivalWindows";
import type {Shipment} from "@/providers/ecosystem";

function WindowEditor({title,value,set}:{title:string;value:WindowDraft;set:(v:WindowDraft)=>void}) {
 const {palette}=useAppearance();const {t}=useLanguage();
 const chip=(label:string,onPress:()=>void,selected=false)=><Pressable key={label} onPress={onPress} style={{padding:9,borderRadius:8,borderWidth:1,borderColor:selected?palette.cyan:palette.hairline,backgroundColor:palette.chrome}}><Text style={{color:palette.ink,fontWeight:"700",fontSize:12}}>{t(label)}</Text></Pressable>;
 const field={color:palette.ink,borderWidth:1,borderColor:palette.hairline,borderRadius:8,padding:10,flex:1};
 const chooseDay=(offset:number)=>{const date=new Date();date.setDate(date.getDate()+offset);set({...value,date:draftAt(date).date});};
 return <View style={{gap:8,marginTop:10}}>
  <Text style={{color:palette.ink,fontWeight:"900"}}>{t(title)}</Text>
  <View style={{flexDirection:"row",flexWrap:"wrap",gap:6}}>
   {chip("0–4 hrs",()=>set(draftAt(new Date(),4)))}
   {chip("4–8 hrs",()=>set(draftAt(new Date(Date.now()+4*3600000),4)))}
   {chip("Today",()=>chooseDay(0))}
   {chip("Tomorrow",()=>chooseDay(1))}
  </View>
  <View style={{flexDirection:"row",gap:8}}>
   <TextInput accessibilityLabel={t("Arrival date")} style={field} value={value.date} onChangeText={date=>set({...value,date})} placeholder="YYYY-MM-DD" placeholderTextColor={palette.chromeMuted}/>
   <TextInput accessibilityLabel={t("Arrival start time")} style={field} value={value.time} onChangeText={time=>set({...value,time})} placeholder="HH:mm (24h)" placeholderTextColor={palette.chromeMuted}/>
  </View>
  <Text style={{color:palette.chromeMuted,fontSize:12}}>{t("Arrival window length")}</Text>
  <View style={{flexDirection:"row",flexWrap:"wrap",gap:6}}>{[4,8,12,24].map(hours=>chip(`${hours}h`,()=>set({...value,hours}),value.hours===hours))}</View>
  <Text style={{color:palette.chromeMuted,fontSize:12}}>{draftWindow(value)?arrivalWindowLabel(draftWindow(value)):t("Choose date and start time")}</Text>
 </View>;
}
export default function DriverArrivalCard({shipment}:{shipment:Shipment}) {
 const {palette}=useAppearance();const {t}=useLanguage();
 const saved=currentArrivalWindows(shipment as Shipment & Record<string,unknown>);
 const pickupDone=shipment.pickupEvidenceComplete===true || shipment.status==="In Transit";
 const [pickup,setPickup]=useState(()=>windowDraft(saved.pickup));
 const [delivery,setDelivery]=useState(()=>windowDraft(saved.delivery));
 const [editing,setEditing]=useState(pickupDone||!saved.pickup||!saved.delivery);
 const [busy,setBusy]=useState(false);const lock=useRef(false);
 const shown=saved;
 const p=draftWindow(pickup),d=draftWindow(delivery);
 async function save(){
  if(lock.current||!d||(!pickupDone&&!p))return;
  lock.current=true;setBusy(true);
  try{
   const confirm=httpsCallable<{shipmentId:string;pickup?:typeof p;delivery:NonNullable<typeof d>},{ok:boolean;windows:ArrivalWindows}>(getFirebaseFunctions(),"confirmDriverArrivalWindows");
   const result=await confirm({shipmentId:shipment.id,...(!pickupDone&&p?{pickup:p}:{}),delivery:d});
   if(!result.data.ok)throw new Error("Unable to save");
   setEditing(false);
  }catch(e){Alert.alert(t("ETA not saved"),e instanceof Error?e.message:t("Please try again."));}
  finally{lock.current=false;setBusy(false);}
 }
 return <Card>
  <Text style={{color:palette.ink,fontSize:17,fontWeight:"900"}}>{t(pickupDone?"Confirm delivery ETA":"Confirm pickup and delivery ETA")}</Text>
  <Text style={{color:palette.chromeMuted,fontSize:12,marginTop:4}}>{t("Driver estimate • local device time • not a scheduled appointment")}</Text>
  {!editing?<View style={{gap:8,marginTop:8}}>
   <Text style={{color:palette.ink}}>{t("Pickup")}: {arrivalWindowLabel(shown.pickup)}</Text>
   <Text style={{color:palette.ink}}>{t("Delivery")}: {arrivalWindowLabel(shown.delivery)}</Text>
   <ActionButton label={t("Update ETA")} tone="blue" onPress={()=>setEditing(true)}/>
  </View>:<View style={{gap:10}}>
   {!pickupDone?<WindowEditor title="Estimated pickup" value={pickup} set={setPickup}/>:null}
   <WindowEditor title="Estimated delivery" value={delivery} set={setDelivery}/>
   <ActionButton label={t(busy?"Saving…":"Confirm arrival windows")} tone="blue" disabled={busy||!d||(!pickupDone&&!p)} onPress={()=>void save()}/>
   <ActionButton label={t("Later")} tone="black" disabled={busy} onPress={()=>setEditing(false)}/>
  </View>}
 </Card>;
}
