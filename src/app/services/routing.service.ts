import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map, Observable } from 'rxjs';
import { GeoLocation, RouteResult } from '../models';

interface ValhallaResponse {
  trip?: {
    summary: { length: number; time: number };
    legs: Array<{ maneuvers: Array<{ text: string }> }>;
  };
  paths?: Array<{ distance: number; time: number; points: string }>;
  error?: unknown;
}

@Injectable({ providedIn: 'root' })
export class RoutingService {
  private readonly http = inject(HttpClient);

  route(start: GeoLocation, destination: GeoLocation): Observable<RouteResult[]> {
    const body = {
      locations: [
        { lat: start.lat, lon: start.lon },
        { lat: destination.lat, lon: destination.lon }
      ],
      costing: 'auto',
      alternatives: 2,
      units: 'kilometers',
      directions_options: { units: 'kilometers', language: 'fr-FR' }
    };

    return this.http.post<ValhallaResponse>('https://valhalla1.openstreetmap.de/route', body).pipe(
      map((response) => {
        if (!response.trip) throw new Error('Le service de routage n’a pas retourne d’itineraire.');
        const trip = response.trip;
        const instructions = trip.legs.flatMap((leg) => leg.maneuvers.map((maneuver) => maneuver.text));
        return [{
          kind: 'rapide',
          distanceKm: trip.summary.length,
          durationMin: trip.summary.time / 60,
          geometry: [decodeEncodedGeometry((response as unknown as { trip: { legs: Array<{ shape: string }> } }).trip.legs[0].shape)],
          instructions,
          uncertain: false
        }];
      })
    );
  }
}

function decodeEncodedGeometry(encoded: string): [number, number][] {
  let index = 0;
  let lat = 0;
  let lon = 0;
  const coordinates: [number, number][] = [];
  while (index < encoded.length) {
    let shift = 0;
    let value = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      value |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lat += value & 1 ? ~(value >> 1) : value >> 1;
    shift = 0;
    value = 0;
    do {
      byte = encoded.charCodeAt(index++) - 63;
      value |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    lon += value & 1 ? ~(value >> 1) : value >> 1;
    coordinates.push([lon / 10_000_000, lat / 10_000_000]);
  }
  return coordinates;
}
