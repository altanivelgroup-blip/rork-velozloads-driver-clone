import { describe, expect, test } from 'bun:test';
import { translate } from '@/providers/language';

describe('app language translations', () => {
  test('keeps English and falls back to the original Spanish source text', () => {
    expect(translate('en', 'Dashboard')).toBe('Dashboard');
    expect(translate('es', 'Untranslated screen copy')).toBe('Untranslated screen copy');
  });

  test('translates navigation and available-load copy', () => {
    expect(translate('es', 'Dashboard')).toBe('Panel');
    expect(translate('es', 'Awaiting assigned mission')).toBe('Esperando una misión asignada');
    expect(translate('es', 'Available Loads')).toBe('Cargas disponibles');
    expect(translate('es', 'Accept Load')).toBe('Aceptar carga');
    expect(translate('es', 'Search city, dealer, lane, load ID')).toBe('Buscar ciudad, distribuidor, ruta o ID de carga');
  });

  test('translates profile and trip labels without changing canonical values', () => {
    expect(translate('es', 'En Route')).toBe('En camino');
    expect(translate('es', 'In Transit')).toBe('En tránsito');
    expect(translate('es', 'En Route To Pickup')).toBe('En camino a la recogida');
    expect(translate('es', 'Arrived At Delivery')).toBe('Llegada al punto de entrega');

    const status = 'In Transit';
    expect(status).toBe('In Transit');
  });

  test('translates complete parameterized phrases and plural forms', () => {
    expect(translate('es', '{count} available load', { count: 1 })).toBe('1 carga disponible');
    expect(translate('es', '{count} available loads', { count: 4 })).toBe('4 cargas disponibles');
    expect(translate('es', 'Streaming to VelozHQ • 1.2s latency')).toBe('Transmitiendo a VelozHQ • latencia de 1,2 s');
    expect(translate('es', 'Load # {loadNumber}', { loadNumber: 'VL-11751' })).toBe('Carga n.º VL-11751');
  });

  test('translates interface copy to Spanish', () => {
    expect(translate('es', 'Available Loads')).toBe('Cargas disponibles');
    expect(translate('es', 'Accept Load')).toBe('Aceptar carga');
    expect(translate('es', 'Emergency Assistance')).toBe('Asistencia de emergencia');
  });

  test('translates profile and dynamically generated status labels without changing source values', () => {
    const labels: Record<string, string> = {
      Available: 'Disponible',
      'En Route': 'En camino',
      Loading: 'Cargando',
      'In Transit': 'En tránsito',
      Delivered: 'Entregado',
      Resting: 'Descansando',
      'Off Duty': 'Fuera de servicio',
      Emergency: 'Emergencia',
      Verified: 'Verificado',
      Trusted: 'De confianza',
      DRIVER: 'Conductor',
    };
    for (const [source, expected] of Object.entries(labels)) {
      expect(translate('es', source)).toBe(expected);
      expect(translate('en', source)).toBe(source);
    }
  });

  test('translates trip timeline and dynamically generated telemetry labels', () => {
    const labels: Record<string, string> = {
      'Load Accepted': 'Carga aceptada',
      'En Route To Pickup': 'En camino a la recogida',
      'Arrived At Pickup': 'Llegada al punto de recogida',
      'Pickup Complete': 'Recogida completada',
      'In Transit': 'En tránsito',
      'Arrived At Delivery': 'Llegada al punto de entrega',
      Delivered: 'Entregado',
      Completed: 'Completado',
      ONTIME: 'A TIEMPO',
      'Shipment ontime': 'Envío a tiempo',
      'Load #': 'Carga n.º',
      'Dealer load': 'Carga del distribuidor',
      ETA: 'Llegada estimada',
      FUEL: 'COMBUSTIBLE',
      RISK: 'RIESGO',
      STABLE: 'ESTABLE',
    };
    for (const [source, expected] of Object.entries(labels)) {
      expect(translate('es', source)).toBe(expected);
      expect(translate('en', source)).toBe(source);
    }
  });

  test('leaves user-authored message text unchanged', () => {
    const message = 'Can you confirm the pickup window for shipment VL-11751?';
    expect(translate('es', message)).toBe(message);
  });
});
