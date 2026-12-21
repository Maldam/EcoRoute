export function calculateTripCosts(distanceMeters, vehicle) {
  const distanceKm = distanceMeters / 1000;
  const isElectric = vehicle.motorization === 'electric';
  const energyCost =
    isElectric
      ? (distanceKm * (Number(vehicle.consumption) || 0) / 100) *
        (Number(vehicle.energyPrice) || 0)
      : (distanceKm * (Number(vehicle.consumption) || 0) / 100) *
        (Number(vehicle.fuelPrice) || 0);

  const wearCost = distanceKm * (Number(vehicle.wearPerKm) || 0);

  return {
    distanceKm,
    energyCost,
    wearCost,
    total: energyCost + wearCost,
  };
}

export function estimateCo2(distanceMeters, vehicle) {
  if (vehicle.motorization === 'electric') return 0;
  const distanceKm = distanceMeters / 1000;
  const liters = distanceKm * (Number(vehicle.consumption) || 0) / 100;
  const factors = {
    gasoline: 2.31,
    diesel: 2.68,
    lpg: 1.64,
  };
  return liters * (factors[vehicle.fuelType] ?? 2.31);
}
