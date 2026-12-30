import React, { useEffect, useRef, useState } from "react";
import { Alert, Share, View } from "react-native";
import Svg, { Rect } from "react-native-svg";
import { QrCode, Share2 } from "lucide-react-native";
import { httpsCallable } from "firebase/functions";
import { getFirebaseFunctions } from "@/services/firebase";
import { encodeQrMatrix } from "@/utils/customerTrackingQr";
import { ActionButton, Card } from "@/components/ui";
import { LocalizedText as Text } from "@/components/LocalizedText";
import { useAppearance } from "@/providers/appearance";
import { useLanguage } from "@/providers/language";

const TRACK_ORIGIN="https://rork-velozloads-shipper-center.vercel.app";
export default function CustomerTrackingShare({shipmentId}:{shipmentId:string}) {
  const {palette}=useAppearance();
  const {t}=useLanguage();
  const [busy,setBusy]=useState(false);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const [qr,setQr]=useState<boolean[][] | null>(null);
  async function getLink() {
    const prepare=httpsCallable<{shipmentId:string},{token:string}>(getFirebaseFunctions(),"prepareDriverLiveTrack");
    const {data}=await prepare({shipmentId});
    if (!/^[A-Za-z0-9]{28}$/.test(data.token)) throw new Error("Tracking link unavailable.");
    // Confirm the public endpoint accepts the link before exposing it.
    const response=await fetch(`https://us-central1-hauldirect-16e5a.cloudfunctions.net/getCustomerLiveTrack?token=${encodeURIComponent(data.token)}`,{cache:"no-store"});
    if (!response.ok) throw new Error("Customer tracking is not available yet.");
    const body=await response.json();
    if (body.view?.token!==data.token) throw new Error("Tracking verification failed.");
    return `${TRACK_ORIGIN}/track/${data.token}`;
  }
  async function handle(mode:"qr"|"share") {
    if (busy) return;
    setBusy(true);setQr(null);
    try {
      const link=await getLink();
      if (!mounted.current) return;
      if (mode==="qr") setQr(encodeQrMatrix(link,"M"));
      else await Share.share({message:`VelozOS LiveTrack: ${link}`});
    } catch {
      if (mounted.current) Alert.alert(t("Live tracking unavailable"),t("Ask dispatch to verify this shipment's tracking link."));
    } finally {if(mounted.current)setBusy(false);}
  }
  const modules=(qr?.length ?? 0)+8;
  return <Card>
    <Text style={{color:palette.ink,fontSize:17,fontWeight:"900"}}>{t("Customer Live Tracking")}</Text>
    <Text style={{color:palette.chromeMuted,fontSize:12,marginVertical:8}}>{t("Share this shipment only. No customer login required.")}</Text>
    {qr ? <View style={{alignSelf:"center",backgroundColor:"#fff",padding:8,marginBottom:10}}>
      <Svg width={220} height={220} viewBox={`0 0 ${modules} ${modules}`}>
        <Rect width={modules} height={modules} fill="#fff"/>
        {qr.flatMap((row,y)=>row.map((dark,x)=>dark?<Rect key={`${x}-${y}`} x={x+4} y={y+4} width={1} height={1} fill="#000"/>:null))}
      </Svg>
    </View>:null}
    <View style={{gap:8}}>
      <ActionButton label={t("Show Tracking QR Code")} tone="black" icon={QrCode} disabled={busy} onPress={()=>void handle("qr")}/>
      <ActionButton label={t("Share Live Tracking")} tone="blue" icon={Share2} disabled={busy} onPress={()=>void handle("share")}/>
    </View>
  </Card>;
}
