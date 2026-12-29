import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system/legacy';
import { collection, doc, getDocFromServer, getDocsFromServer } from 'firebase/firestore';
import { getFirebaseAuth, getFirebaseFirestore } from '@/services/firebase';
import { normalizeAssignedShipment } from '@/services/assignedShipment';
import { manifestVehicles } from '@/utils/vehicleVin';
import { isFreightShipment } from '@/utils/evidence';
import { assertDocumentAccess, buildSignedTransportDocument, type DocumentKind } from '@/utils/signedTransportDocument';

// Read-only. Sharing never changes evidence, shipment status, or payment.
export async function shareSignedTransportDocument(shipmentId:string, kind:DocumentKind) {
  if (Platform.OS === 'web' || !await Sharing.isAvailableAsync()) throw new Error('PDF sharing is available on compatible Android and iOS devices.');
  const auth=getFirebaseAuth(), uid=auth.currentUser?.uid;
  if (!uid) throw new Error('Sign in to share shipment documents.');
  const db=getFirebaseFirestore(), ref=doc(db,'shipments',shipmentId);
  const start=await getDocFromServer(ref);
  if (!start.exists()) throw new Error('Shipment unavailable.');
  const receipt=assertDocumentAccess(start.data(),shipmentId,uid,kind);
  const [pickup,delivery,photos,custody] = await Promise.all([
    getDocFromServer(doc(ref,'signatures','dealer')),
    kind==='pod'?getDocFromServer(doc(ref,'signatures','customer')):Promise.resolve(null),
    getDocsFromServer(collection(ref,'evidence')),
    getDocsFromServer(collection(ref,'custody')),
  ]);
  const final=await getDocFromServer(ref);
  if (!final.exists() || auth.currentUser?.uid!==uid || assertDocumentAccess(final.data(),shipmentId,uid,kind)!==receipt) throw new Error('Shipment assignment changed. Refresh and try again.');
  const data=normalizeAssignedShipment(final.data(),shipmentId);
  const {html,filename}=buildSignedTransportDocument(data,shipmentId,uid,kind,pickup.data(),delivery?.data(),photos.docs.map(d=>d.data()),custody.docs.map(d=>d.data()),manifestVehicles(data),isFreightShipment(data));
  const {uri,numberOfPages}=await Print.printToFileAsync({html,width:612,height:792});
  if (!uri || numberOfPages===0 || auth.currentUser?.uid!==uid) throw new Error('PDF could not be prepared.');
  if (!FileSystem.cacheDirectory) throw new Error('Device cache is unavailable.');
  const dir=FileSystem.cacheDirectory+'veloz-share-'+Date.now()+'/';
  await FileSystem.makeDirectoryAsync(dir,{intermediates:true});
  const named=dir+filename;
  await FileSystem.moveAsync({from:uri,to:named});
  const latest=await getDocFromServer(ref);
  if (!latest.exists() || auth.currentUser?.uid!==uid || assertDocumentAccess(latest.data(),shipmentId,uid,kind)!==receipt) {
    await FileSystem.deleteAsync(dir,{idempotent:true}).catch(()=>{});
    throw new Error('Shipment assignment changed. Refresh and try again.');
  }
  // Do not delete the cache file immediately: recipient apps may read it after the chooser closes.
  await Sharing.shareAsync(named,{mimeType:'application/pdf',UTI:'com.adobe.pdf',dialogTitle:kind==='bol'?'Share signed BOL':'Share signed POD'});
}
