import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { catchError, map, Observable } from 'rxjs';
import { GeoLocation } from '../models';

@Injectable({ providedIn: 'root' })
export class GeocodingService {
  private readonly http = inject(HttpClient);

  search(query: string, countryCode = 'be'): Observable<GeoLocation[]> {
    if (query.trim().length < 3) return new Observable<GeoLocation[]>((observer) => observer.next([]));

    const photon = this.http.get<{
      features: Array<{
        geometry: { coordinates: [number, number] };
        properties: Record<string, string | undefined>;
      }>;
    }>('https://photon.komoot.io/api/', {
      params: {
        q: query.trim(),
        limit: '8',
        lang: 'fr',
        bbox: '2.5,49.4,6.5,51.6'
      }
    }).pipe(
      map((response) => response.features
        .filter((feature) => {
          if (countryCode !== 'be') return true;
          return feature.properties['countrycode']?.toUpperCase() === 'BE';
        })
        .map((feature) => {
          const properties = feature.properties;
          const parts = [
            properties['name'],
            properties['housenumber'],
            properties['street'],
            properties['postcode'],
            properties['city'],
            properties['country']
          ].filter((value, index, values): value is string =>
            Boolean(value) && values.indexOf(value) === index
          );

          return {
            name: parts.join(', '),
            lon: feature.geometry.coordinates[0],
            lat: feature.geometry.coordinates[1]
          };
        }))
    );

    const nominatim = this.http.get<Array<{ display_name: string; lat: string; lon: string }>>(
      'https://nominatim.openstreetmap.org/search',
      { params: { q: query, format: 'json', limit: '8', countrycodes: countryCode } }
    ).pipe(map((items) => items.map((item) => ({
      name: item.display_name,
      lat: Number(item.lat),
      lon: Number(item.lon)
    }))));

    return photon.pipe(catchError(() => nominatim));
  }
}
