import { describe, expect, it } from 'vitest';
import { calculateTripCosts, estimateCo2 } from './costs.js';

describe('trip cost helpers', () => {
  const vehicle = {
    motorization: 'combustion',
    fuelType: 'gasoline',
    consumption: 6,
    fuelPrice: 1.7,
    wearPerKm: 0.08,
  };

  it('calculates fuel and wear costs', () => {
    const result = calculateTripCosts(100000, vehicle);
    expect(result.energyCost).toBeCloseTo(10.2);
    expect(result.wearCost).toBeCloseTo(8);
    expect(result.total).toBeCloseTo(18.2);
  });

  it('calculates gasoline CO2 from litres', () => {
    expect(estimateCo2(100000, vehicle)).toBeCloseTo(13.86);
  });
});
