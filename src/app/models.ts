export interface GeoLocation {
  name: string;
  lat: number;
  lon: number;
}

export interface VehicleProfile {
  brand: string;
  model: string;
  year: number | null;
  engine: string;
  fuelType: 'essence' | 'diesel' | 'gpl' | 'electrique';
  consumption: number;
  fuelPrice: number;
  tiresCost: number;
  tiresLifeKm: number;
  maintenanceCost: number;
  maintenanceLifeKm: number;
  brakeCost: number;
  brakeLifeKm: number;
  depreciationCostPerKm: number;
  wearEnabled: boolean;
}

export interface RouteResult {
  kind: 'rapide' | 'court';
  distanceKm: number;
  durationMin: number;
  geometry: [number, number][][];
  instructions: string[];
  uncertain: boolean;
}

export interface TripCost {
  fuel: number;
  wear: number;
  tires: number;
  maintenance: number;
  brakes: number;
  depreciation: number;
  total: number;
  emissionsKg: number;
}
