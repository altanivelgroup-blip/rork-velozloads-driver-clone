import { describe, expect, test } from 'vitest';
import { allVehiclesVerified, isCameraVerified, manifestVehicles, validVin, vinCandidatesFromOcr } from '@/utils/vehicleVin';

const vin = '1HGCM82633A004352';
const second = '1M8GDM9AXKP042788';
const scan = (value: string) => ({ expectedVin: value, scannedVin: value, status: 'verified',
  scanMethod: 'camera-barcode', photos: [{ storagePath: 'vin/photo.jpg' }] });

describe('vehicle pickup VIN verification', () => {
  test('uses the Shipper VIN check digit and rejects invalid characters', () => {
    expect(validVin(vin)).toBe(true);
    expect(validVin(second)).toBe(true);
    expect(validVin('1HGCM82643A004352')).toBe(false);
    expect(validVin('1HGCM82633A00435I')).toBe(false);
  });
  test('legacy text and simulated verifications cannot clear a vehicle', () => {
    expect(isCameraVerified(vin, [{ ...scan(vin), scanMethod: undefined }])).toBe(false);
    expect(isCameraVerified(vin, [{ ...scan(vin), photos: [] }])).toBe(false);
    expect(isCameraVerified(vin, [{ ...scan(vin), scannedVin: second }])).toBe(false);
    expect(isCameraVerified(vin, [scan(vin)])).toBe(true);
    expect(isCameraVerified(vin, [{ ...scan(vin), scanMethod: 'camera-ocr' }])).toBe(true);
  });
  test('windshield OCR accepts exact checksum-valid VIN text and rejects ambiguous reads', () => {
    expect(vinCandidatesFromOcr(['VIN 1HGCM82633A004352'])).toEqual([vin]);
    expect(vinCandidatesFromOcr(['1HGCM82633A00435I'])).toEqual([]);
    expect(vinCandidatesFromOcr(['1HGCM82643A004352'])).toEqual([]);
  });
  test('every unique vehicle must be scanned', () => {
    const vehicles = manifestVehicles({ vehiclesDetail: [{ vin }, { vin: second }] });
    expect(allVehiclesVerified(vehicles, [scan(vin)])).toBe(false);
    expect(allVehiclesVerified(vehicles, [scan(vin), scan(second)])).toBe(true);
    expect(allVehiclesVerified([{ vin }, { vin }], [scan(vin)])).toBe(false);
    expect(allVehiclesVerified([], [])).toBe(false);
  });
  test('supports single VIN and VIN list manifests', () => {
    expect(manifestVehicles({ vehicle: { vin } })[0].vin).toBe(vin);
    expect(manifestVehicles({ vehicleVins: [vin, second] }).map(v => v.vin)).toEqual([vin, second]);
  });
});

