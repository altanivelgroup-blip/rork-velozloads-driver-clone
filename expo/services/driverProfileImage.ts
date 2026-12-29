import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { deleteField, doc, updateDoc } from 'firebase/firestore';
import { getFirebaseAuth, getFirebaseFirestore } from '@/services/firebase';
import { MAX_PROFILE_IMAGE_SOURCE_BYTES, parseDriverProfileImage, profileImageResize, type DriverProfileImage, type DriverProfileImageKind } from '@/utils/driverProfileImage';

export async function makeDriverProfileImage(asset: ImagePicker.ImagePickerAsset, kind: DriverProfileImageKind): Promise<DriverProfileImage> {
  if (asset.fileSize && asset.fileSize > MAX_PROFILE_IMAGE_SOURCE_BYTES) throw new Error('profile-image-too-large');
  const format = kind === 'logo' ? SaveFormat.PNG : SaveFormat.JPEG;
  for (const edge of [256, 192, 128, 96, 64]) {
    const resize = profileImageResize(asset.width, asset.height, edge);
    const result = await manipulateAsync(asset.uri, [{ resize }], { format, compress: 0.72, base64: true });
    if (!result.base64) throw new Error('profile-image-decode-failed');
    const image = parseDriverProfileImage({ kind, uri: `data:image/${kind === 'logo' ? 'png' : 'jpeg'};base64,${result.base64}` });
    if (image) return image;
  }
  throw new Error('profile-image-too-large');
}

// Save only the signed-in user's cosmetic field. Do not touch drivers,
// equipment, tenant identity, approval, document wallet or eligibility.
export async function saveDriverProfileImage(uid: string, image: DriverProfileImage | null): Promise<void> {
  if (!uid || getFirebaseAuth().currentUser?.uid !== uid) throw new Error('profile-image-session-changed');
  const parsed = parseDriverProfileImage(image);
  if (image !== null && !parsed) throw new Error('profile-image-invalid');
  await updateDoc(doc(getFirebaseFirestore(), 'users', uid), { driverProfileImage: parsed ?? deleteField() });
}
