import { describe, expect, test } from 'bun:test';
import { dashboardActionGrid } from '../utils/dashboardActionGrid';

describe('dashboard action grid', () => {
  test('fits three cards on standard phones', () => {
    expect(dashboardActionGrid(328).columns).toBe(3);
    expect(dashboardActionGrid(358).columns).toBe(3);
  });
  test('reflows for tablets and wide desktop monitors', () => {
    expect(dashboardActionGrid(724).columns).toBe(5);
    expect(dashboardActionGrid(1400).columns).toBe(9);
  });
  test('reduces columns for larger text and narrow windows', () => {
    expect(dashboardActionGrid(328, 1.5).columns).toBe(2);
    expect(dashboardActionGrid(220, 2).columns).toBe(1);
  });
  test('never exceeds the usable row width', () => {
    for (const width of [1, 200, 280, 328, 358, 724, 1024, 1400, 1800]) {
      for (const scale of [1, 1.25, 2]) {
        const grid = dashboardActionGrid(width, scale);
        expect(grid.columns * grid.cardWidth + (grid.columns - 1) * grid.gap <= width).toBe(true);
      }
    }
  });
});
