import { Injectable } from '@angular/core';
import { VehicleProfile } from '../models';

const STORAGE_KEY = 'ecoroute.vehicle';

@Injectable({ providedIn: 'root' })
export class VehicleService {
  load(): VehicleProfile {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? JSON.parse(stored) : {
      brand: '', model: '', year: null, engine: '', fuelType: 'essence',
      consumption: 6, fuelPrice: 1.70,
      tiresCost: 500, tiresLifeKm: 40_000,
      maintenanceCost: 600, maintenanceLifeKm: 20_000,
      brakeCost: 300, brakeLifeKm: 30_000,
      depreciationCostPerKm: 0.05,
      wearEnabled: true
    };
  }

  save(vehicle: VehicleProfile): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(vehicle));
  }
}
