import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import * as maplibregl from 'maplibre-gl';
import { GeoJSONSource, Map } from 'maplibre-gl';
import { GeocodingService } from './services/geocoding.service';
import { RoutingService } from './services/routing.service';
import { VehicleService } from './services/vehicle.service';
import { CostService } from './services/cost.service';
import { GeoLocation, RouteResult, TripCost, VehicleProfile } from './models';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css'
})
export class AppComponent implements OnInit, OnDestroy {
  private readonly geocoding = inject(GeocodingService);
  private readonly routing = inject(RoutingService);
  private readonly vehicleService = inject(VehicleService);
  private readonly costService = inject(CostService);

  map?: Map;
  title = 'EcoRoute';
  destinationQuery = '';
  destinations: GeoLocation[] = [];
  destination?: GeoLocation;
  position?: GeoLocation;
  routes: RouteResult[] = [];
  routeCosts: TripCost[] = [];
  selectedRoute = 0;
  vehicle: VehicleProfile = this.vehicleService.load();
  showVehicle = false;
  isLoading = false;
  error = '';
  beginner = false;
  beginnerLevel = 'normal';
  ecoMode = false;

  ngOnInit(): void {
    const map = new maplibregl.Map({
      container: 'map',
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [4.3517, 50.8503],
      zoom: 7
    });
    this.map = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'top-right');
  }

  ngOnDestroy(): void {
    this.map?.remove();
  }

  searchDestination(): void {
    this.error = '';
    this.geocoding.search(this.destinationQuery).subscribe({
      next: (results) => this.destinations = results,
      error: () => this.error = 'Recherche d’adresse indisponible. Vérifiez votre connexion.'
    });
  }

  selectDestination(location: GeoLocation): void {
    this.destination = location;
    this.destinationQuery = location.name;
    this.destinations = [];
    this.map?.flyTo({ center: [location.lon, location.lat], zoom: 14 });
    this.addMarker(location.lon, location.lat, 'destination');
  }

  locateUser(): void {
    if (!navigator.geolocation) {
      this.error = 'La géolocalisation n’est pas disponible sur cet appareil.';
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (result) => {
        this.position = { name: 'Ma position', lat: result.coords.latitude, lon: result.coords.longitude };
        this.map?.flyTo({ center: [result.coords.longitude, result.coords.latitude], zoom: 15 });
        this.addMarker(result.coords.longitude, result.coords.latitude, 'position');
      },
      () => this.error = 'Autorisation de localisation refusée ou position indisponible.',
      { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 }
    );
  }

  calculateRoute(): void {
    if (!this.destination) {
      this.error = 'Sélectionnez une destination dans les résultats.';
      return;
    }
    if (!this.position) {
      this.error = 'Activez votre position avant de calculer l’itinéraire.';
      return;
    }

    this.isLoading = true;
    this.error = '';
    this.routing.route(this.position, this.destination).subscribe({
      next: (routes) => {
        this.routes = routes;
        this.routeCosts = routes.map((route) => this.costService.calculate(route.distanceKm, this.vehicle));
        this.selectedRoute = 0;
        this.drawRoutes();
        this.isLoading = false;
      },
      error: (error) => {
        this.isLoading = false;
        this.error = error?.message || 'Impossible de calculer l’itinéraire avec le service externe.';
      }
    });
  }

  selectRoute(index: number): void {
    this.selectedRoute = index;
    this.drawRoutes();
  }

  saveVehicle(): void {
    this.vehicleService.save(this.vehicle);
    if (this.routes.length) {
      this.routeCosts = this.routes.map((route) => this.costService.calculate(route.distanceKm, this.vehicle));
    }
    this.showVehicle = false;
  }

  formatDuration(minutes: number): string {
    const rounded = Math.max(0, Math.round(minutes));
    if (rounded < 60) return `${rounded} min`;
    return `${Math.floor(rounded / 60)} h ${rounded % 60} min`;
  }

  private drawRoutes(): void {
    if (!this.map || !this.routes.length) return;
    const features = this.routes.map((route, index) => ({
      type: 'Feature' as const,
      properties: { index },
      geometry: {
        type: 'LineString' as const,
        coordinates: route.geometry[0]
      }
    }));

    const collection = { type: 'FeatureCollection' as const, features };
    if (!this.map.getSource('routes')) {
      this.map.addSource('routes', { type: 'geojson', data: collection });
      this.map.addLayer({
        id: 'routes',
        type: 'line',
        source: 'routes',
        paint: {
          'line-color': ['case', ['==', ['get', 'index'], this.selectedRoute], '#2563eb', '#22a559'],
          'line-width': ['case', ['==', ['get', 'index'], this.selectedRoute], 7, 4],
          'line-opacity': 0.95
        },
        layout: { 'line-cap': 'round', 'line-join': 'round' }
      });
    } else {
      (this.map.getSource('routes') as GeoJSONSource).setData(collection);
      this.map.setPaintProperty('routes', 'line-color',
        ['case', ['==', ['get', 'index'], this.selectedRoute], '#2563eb', '#22a559']);
      this.map.setPaintProperty('routes', 'line-width',
        ['case', ['==', ['get', 'index'], this.selectedRoute], 7, 4]);
    }

    const bounds = new maplibregl.LngLatBounds();
    this.routes.forEach((route) => route.geometry[0].forEach((point) => bounds.extend(point)));
    if (this.position) bounds.extend([this.position.lon, this.position.lat]);
    if (this.destination) bounds.extend([this.destination.lon, this.destination.lat]);
    this.map.fitBounds(bounds, { padding: 70, maxZoom: 15 });
  }

  private addMarker(lon: number, lat: number, kind: 'position' | 'destination'): void {
    new maplibregl.Marker({ color: kind === 'position' ? '#111827' : '#ea580c' })
      .setLngLat([lon, lat])
      .addTo(this.map!);
  }
}
