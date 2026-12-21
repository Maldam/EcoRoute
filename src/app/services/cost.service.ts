import { Injectable } from '@angular/core';
import { TripCost, VehicleProfile } from '../models';

@Injectable({ providedIn: 'root' })
export class CostService {
  calculate(distanceKm: number, vehicle: VehicleProfile): TripCost {
    const fuel = (distanceKm / 100) * vehicle.consumption * vehicle.fuelPrice;
    const tires = vehicle.tiresLifeKm > 0 ? (vehicle.tiresCost / vehicle.tiresLifeKm) * distanceKm : 0;
    const maintenance = vehicle.maintenanceLifeKm > 0 ? (vehicle.maintenanceCost / vehicle.maintenanceLifeKm) * distanceKm : 0;
    const brakes = vehicle.brakeLifeKm > 0 ? (vehicle.brakeCost / vehicle.brakeLifeKm) * distanceKm : 0;
    const depreciation = vehicle.depreciationCostPerKm * distanceKm;
    const wear = vehicle.wearEnabled ? tires + maintenance + brakes + depreciation : 0;
    const liters = vehicle.fuelType === 'electrique' ? 0 : (distanceKm / 100) * vehicle.consumption;
    const emissionFactorKgPerLiter = vehicle.fuelType === 'diesel' ? 2.68 : 2.31;
    const emissionsKg = liters * emissionFactorKgPerLiter;
    return { fuel, wear, tires, maintenance, brakes, depreciation, total: fuel + wear, emissionsKg };
  }
}
