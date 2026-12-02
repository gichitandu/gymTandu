import { describe, expect, it } from 'vitest';
import { safeRadius } from '../src/app/shared/canvas-safe';

describe('raggio dei disegni su canvas', () => {
  it('azzera i valori negativi o non numerici e lascia invariati gli altri', () => {
    expect(safeRadius(-1.70988)).toBe(0);
    expect(safeRadius(Number.NaN)).toBe(0);
    expect(safeRadius(0)).toBe(0);
    expect(safeRadius(2.5)).toBe(2.5);
  });
});
