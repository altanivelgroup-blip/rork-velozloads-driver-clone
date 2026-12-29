import { describe, expect, test } from 'bun:test';
import { translate } from '../utils/translation';

describe('Spanish driver UI', () => {
  test('translates core, recently added and previously missing driver labels', () => {
    const labels = {
      'Quick Actions': 'Acciones rápidas',
      'Search Loads': 'Buscar cargas',
      'Classic Light': 'Clásico claro',
      'Additional Photos': 'Fotos adicionales',
      'Risk Index': 'Índice de riesgo',
      'Complete Inspection': 'Completar inspección',
      'Camera access required': 'Se requiere acceso a la cámara',
      'No messages yet.': 'Todavía no hay mensajes.',
      'Save unit': 'Guardar unidad',
      'No active emergency': 'No hay una emergencia activa',
      'Back to profile': 'Volver al perfil',
    };
    for (const [en, es] of Object.entries(labels)) {
      expect(translate('es', en)).toBe(es);
      expect(translate('en', en)).toBe(en);
    }
  });
  test('preserves unknown values, identifiers, brand names and language selector labels', () => {
    for (const value of ['VL-19167', '1HGCM82633A004352', 'Robert G', 'Google Maps', 'English', 'Español', 'constructor', '__proto__', 'Please call Robert at pickup.']) {
      expect(translate('es', value)).toBe(value);
    }
  });
  test('preserves variable identity and exact formatting outside known labels', () => {
    expect(translate('es', 'Active SOS • {id}', { id: 'ABC123' })).toBe('SOS activo • ABC123');
    expect(translate('en', 'Shipment • {id}', { id: 'VL-19167' })).toBe('Shipment • VL-19167');
    expect(translate('es', '  Risk   Index  ')).toBe('  Índice de riesgo  ');
    expect(translate('es', 'Risk Index for VL-19167')).toBe('Risk Index for VL-19167');
  });
});
