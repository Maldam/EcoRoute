import { CostService } from './cost.service';
import { VehicleProfile } from '../models';

describe('CostService', () => {
  let service: CostService;
  let vehicle: VehicleProfile;

  beforeEach(() => {
    service = new CostService();
    vehicle = {
      brand: '', model: '', year: null, engine: '', fuelType: 'essence',
      consumption: 6, fuelPrice: 1.70,
      tiresCost: 500, tiresLifeKm: 40_000,
      maintenanceCost: 600, maintenanceLifeKm: 20_000,
      brakeCost: 300, brakeLifeKm: 30_000,
      depreciationCostPerKm: 0.05,
      wearEnabled: true
    };
  });

  it('calcule le carburant pour 50 km', () => {
    const cost = service.calculate(50, vehicle);
    expect(cost.fuel).toBeCloseTo(5.10, 2);
  });

  it('additionne les postes d’usure sans double comptage', () => {
    const cost = service.calculate(50, vehicle);
    expect(cost.tires).toBeCloseTo(0.625, 3);
    expect(cost.maintenance).toBeCloseTo(1.5, 3);
    expect(cost.brakes).toBeCloseTo(0.5, 3);
    expect(cost.total).toBeGreaterThan(cost.fuel);
  });

  it('peut désactiver l’usure', () => {
    vehicle.wearEnabled = false;
    expect(service.calculate(50, vehicle).wear).toBe(0);
  });
});
