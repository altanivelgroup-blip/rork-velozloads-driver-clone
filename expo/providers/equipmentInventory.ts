import { useEffect, useState } from 'react';
import { doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore';
import { getFirebaseFirestore } from '@/services/firebase';
import { useAuth } from '@/providers/auth';
import { emptyInventory, readInventory, upsertUnit, validateUnit, type EquipmentInventory, type EquipmentUnit } from '@/utils/equipmentInventory';

export function useEquipmentInventory() {
  const { user } = useAuth();
  const [inventory, setInventory] = useState<EquipmentInventory | null>(null);
  const [hasInventory, setHasInventory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const uid = user?.uid;
  useEffect(() => {
    setInventory(null);
    setHasInventory(false);
    setError(null);
    if (!uid) return;
    return onSnapshot(doc(getFirebaseFirestore(), 'drivers', uid), snapshot => {
      const data = snapshot.data()?.equipmentInventory;
      setHasInventory(!!data);
      setInventory(data ? readInventory(data) : emptyInventory());
    }, e => setError(e.message));
  }, [uid]);

  async function changeInventory(change: (current: EquipmentInventory) => EquipmentInventory) {
    if (!uid) throw new Error('Sign in to manage equipment.');
    const db = getFirebaseFirestore();
    const ref = doc(db, 'drivers', uid);
    await runTransaction(db, async tx => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Driver profile is not available.');
      const next = change(readInventory(snap.data().equipmentInventory));
      tx.set(ref, { equipmentInventory: next, updatedAt: serverTimestamp() }, { merge: true });
    });
  }
  async function saveUnit(unit: EquipmentUnit) {
    const error = validateUnit(unit);
    if (error) throw new Error(error);
    await changeInventory(current => {
      if ([...current.trucks, ...current.trailers].some(x =>
        x.id !== unit.id && x.unitNumber.toLowerCase() === unit.unitNumber.toLowerCase()))
        throw new Error('That unit number is already in use.');
      return upsertUnit(current, unit);
    });
  }
  async function removeUnit(id: string) {
    await changeInventory(current => ({
      trucks: current.trucks.filter(x => x.id !== id),
      trailers: current.trailers.filter(x => x.id !== id),
    }));
  }
  return { inventory, hasInventory, error, saveUnit, removeUnit };
}
