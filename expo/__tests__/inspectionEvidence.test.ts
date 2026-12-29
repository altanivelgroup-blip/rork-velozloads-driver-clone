import { describe, test, expect } from 'bun:test';
import { ADDITIONAL_PHOTO_SLOT, assertInspectionTarget, groupDamage, assertDiscardTarget, removePhotoIndex, sameDamageGroup, isInspectionClosed } from '../utils/inspectionEvidence';
const vin = '1HGCM82633A004352';
const other = '1M8GDM9AXKP042788';
const base = {driverId:'driver-a', transportMode:'auto'};
describe('optional inspection evidence', () => {
  test('assigned driver can capture for either phase on a manifest VIN', () => {
    expect(() => assertInspectionTarget(base,'pickup',vin,[vin,other],'driver-a')).not.toThrow();
    expect(() => assertInspectionTarget(base,'delivery',other,[vin,other],'driver-a')).not.toThrow();
  });
  test('rejects missing shipment and unrelated drivers', () => {
    expect(() => assertInspectionTarget(undefined,'pickup',vin,[vin],'driver-a')).toThrow();
    expect(() => assertInspectionTarget(base,'pickup',vin,[vin],'driver-b')).toThrow();
  });
  test('rejects missing and mismatched VIN', () => {
    expect(() => assertInspectionTarget(base,'pickup',null,[vin],'driver-a')).toThrow();
    expect(() => assertInspectionTarget(base,'delivery',other,[vin],'driver-a')).toThrow();
  });
  test('completed pickup stays locked, delivery stays independent', () => {
    const completed = {...base,pickupEvidenceComplete:true};
    expect(() => assertInspectionTarget(completed,'pickup',vin,[vin],'driver-a')).toThrow();
    expect(() => assertInspectionTarget(completed,'delivery',vin,[vin],'driver-a')).not.toThrow();
  });
  test('completed delivery stays locked', () => {
    expect(() => assertInspectionTarget({...base,deliveryEvidenceComplete:true},'delivery',vin,[vin],'driver-a')).toThrow();
  });
  test('freight is shipment-level only', () => {
    const freight = {...base,transportMode:'freight'};
    expect(() => assertInspectionTarget(freight,'pickup',null,[],'driver-a')).not.toThrow();
    expect(() => assertInspectionTarget(freight,'pickup',vin,[vin],'driver-a')).toThrow();
  });
  test('equipment without VIN allows shipment-level photos', () => {
    expect(() => assertInspectionTarget({...base,transportMode:'equipment'},'pickup',null,[],'driver-a')).not.toThrow();
  });
  test('extra slot is not any existing mandatory photo slot', () => {
    expect(['front','rear','driverSide','passengerSide','interior','vinPlate','odometer','cargo','cargoDetail'].includes(ADDITIONAL_PHOTO_SLOT)).toBe(false);
  });
  test('groups multiple photos under root without losing any shot', () => {
    const root = {id:'a',phase:'pickup',vehicleVin:vin,damageGroupId:'a'};
    const supplemental = {...root,id:'b'};
    expect(groupDamage([supplemental,root])).toEqual([[root,supplemental]]);
  });
  test('never mixes vehicles or pickup and delivery', () => {
    const root = {id:'a',phase:'pickup',vehicleVin:vin,damageGroupId:'a'};
    expect(groupDamage([root,{...root,id:'b',vehicleVin:other},{...root,id:'c',phase:'delivery'}]).length).toBe(3);
  });
  test('preserves separate legacy damage photos without inventing a group', () => {
    expect(groupDamage([{id:'a',phase:'pickup'},{id:'b',phase:'pickup'}]).length).toBe(2);
  });
});

describe('bad draft photo corrections', () => {
  const shipment = { driverId: 'driver-a', status: 'Awaiting Pickup' };
  const photo = { driverId: 'driver-a', phase: 'pickup', slot: 'additional-photo' };
  test('assigned owner may discard a draft pickup photo', () => {
    expect(() => assertDiscardTarget(shipment, photo, 'driver-a', 'pickup')).not.toThrow();
  });
  test('rejects a different owner or different phase', () => {
    expect(() => assertDiscardTarget(shipment, photo, 'driver-b', 'pickup')).toThrow();
    expect(() => assertDiscardTarget(shipment, photo, 'driver-a', 'delivery')).toThrow();
    expect(() => assertDiscardTarget(shipment, {...photo, driverId:'driver-b'}, 'driver-a', 'pickup')).toThrow();
  });
  test('rejects removal after pickup completion, including older in-transit status', () => {
    expect(() => assertDiscardTarget({...shipment,pickupEvidenceComplete:true}, photo, 'driver-a', 'pickup')).toThrow();
    expect(() => assertDiscardTarget({...shipment,status:'In Transit'}, photo, 'driver-a', 'pickup')).toThrow();
    expect(() => assertDiscardTarget({...shipment,status:'In Transit',pickupEvidenceComplete:false}, photo, 'driver-a', 'pickup')).not.toThrow();
  });
  test('delivery photos remain editable after pickup but not delivery', () => {
    const delivery = {...photo,phase:'delivery'};
    expect(() => assertDiscardTarget({...shipment,pickupEvidenceComplete:true,status:'In Transit'}, delivery, 'driver-a', 'delivery')).not.toThrow();
    expect(() => assertDiscardTarget({...shipment,deliveryEvidenceComplete:true}, delivery, 'driver-a', 'delivery')).toThrow();
    expect(isInspectionClosed({...shipment,status:'Delivered'},'delivery')).toBe(true);
  });
  test('only matching phase photo paths leave the active index', () => {
    const match = {type:'photo',phase:'pickup',storagePath:'old'};
    const keep = [{type:'photo',phase:'delivery',storagePath:'old'},{type:'signature',phase:'pickup',storagePath:'old'},{type:'photo',phase:'pickup',storagePath:'new'}];
    expect(removePhotoIndex([match,...keep],'pickup',['old'])).toEqual(keep);
    expect(removePhotoIndex(undefined,'pickup',['old'])).toEqual([]);
  });
  test('a retained shot can anchor a damage group after the original root is retaken or deleted', () => {
    const anchor = {damageGroupId:'removed-root',phase:'pickup',vehicleVin:vin,driverId:'driver-a',category:'dent',severity:'minor'};
    expect(sameDamageGroup(anchor,'remaining','removed-root','pickup',vin,'driver-a','dent','minor')).toBe(true);
    expect(sameDamageGroup(anchor,'remaining','wrong','pickup',vin,'driver-a','dent','minor')).toBe(false);
    expect(sameDamageGroup(anchor,'remaining','removed-root','delivery',vin,'driver-a','dent','minor')).toBe(false);
    expect(sameDamageGroup(anchor,'remaining','removed-root','pickup',other,'driver-a','dent','minor')).toBe(false);
  });
});
