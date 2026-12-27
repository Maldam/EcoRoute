<script>
  import { onMount } from 'svelte';
  import { fade, slide } from 'svelte/transition';
  import L from 'leaflet';
  import * as protomapsL from 'protomaps-leaflet';
  import '@tomickigrzegorz/leaflet-rotate';
  import '@tomickigrzegorz/leaflet-rotate/css';
  import 'leaflet/dist/leaflet.css';
  import {
    distanceFromRouteMeters,
    enrichRoutes,
    formatDistance,
    formatDuration,
    formatManeuverInstruction,
    getNextRouteStep,
    polylineLengthMeters,
    remainingRouteProgress,
  } from './lib/route.js';
  import { calculateTripCosts, estimateCo2 } from './lib/costs.js';
  import {
    analyzeRoadSafety,
    estimateDurationWithMotorwaySpeed,
    fetchRoadSafetyData,
  } from './lib/road-safety.js';
  import {
    fetchCyclingInfrastructure,
    fetchCyclingInfrastructureInArea,
  } from './lib/cycling.js';
  import { fetchValhallaRoute } from './lib/directions.js';
  import { fetchParkAndRide } from './lib/parking.js';
  import {
    buildPhotonSearchUrl,
    extractHouseNumber,
    formatPhotonResults,
    mergeAddressCache,
    searchCachedAddresses,
  } from './lib/geocoding.js';
  import { loadJson, saveJson } from './lib/storage.js';
  import {
    createOfflineRoute,
    downloadOfflinePack,
    getOfflineRoutingStatus,
    loadOfflineBasemap,
    removeOfflinePack,
  } from './lib/offline.js';
  import {
    fetchTomTomIncidents,
    fetchTomTomRoutes,
    formatTrafficAge,
    getTomTomApiKey,
    incidentsNearRoute,
    readTrafficCache,
    saveTrafficCache,
    trafficCategoryLabel,
  } from './lib/traffic.js';

  let mapElement;
  let map;
  let onlineBasemapLayer;
  let offlineBasemapLayer;
  let locationMarker;
  let destinationMarker;
  let roadSafetyLayer;
  let parkAndRideLayer;
  let locatingForRoute = false;
  let lastHeading = null;
  let headingUp = true;
  let watchId;
  let routeProgressIndex = 0;
  let remainingDistanceMeters = 0;
  let remainingDurationSeconds = 0;
  let currentSpeedLimit = null;
  let nextSpeedCamera = null;
  let distanceToNextSpeedCameraMeters = 0;
  let roadSafetyStatus = '';
  let roadSafetyZones = [];
  let roadSafetyCameras = [];
  let rightPrioritySigns = [];
  let roadSafetyRequestId = 0;
  let roadSafetyController;
  let roadSafetyTimeout;
  let cyclingNetworkLayer;
  let cyclingStatus = '';
  let cyclingController;
  let cyclingRequestId = 0;
  let cyclingViewportTimer;
  let parkAndRideController;
  let parkAndRideRequestId = 0;
  let parkAndRideTimer;
  let parkAndRideStatus = '';
  let showParkAndRide = loadJson('ecoroute-show-park-and-ride', true);
  let preferCyclingInfrastructure = loadJson('ecoroute-prefer-cycle-routes', true);
  let wakeLock = null;
  let wakeLockRequestId = 0;
  let wakeLockStatus = '';
  let isMapOpening = false;
  let showStartupCover = true;
  let isStartupCoverFolding = false;
  let startupPhaseTimer;
  let startupPending = true;
  let startupStatus = 'Ouverture de la carte…';
  let rerouting = false;
  let searchTimers = {};
  let searchVersions = {};
  let searchResults = [];
  let originSearchResults = [];
  let destination = null;
  let origin = null;
  let originIsCurrentLocation = true;
  let stops = [];
  let nextStopId = 1;
  let draggedStopId = null;
  let draggedWaypointKey = null;
  let routes = [];
  let selectedRoute = null;
  let status = 'Prêt';
  let error = '';
  let isNavigating = false;
  let showNavigationDetails = false;
  let searchText = '';
  let originSearchText = '';
  let addressCache = loadJson('ecoroute-address-cache', []);
  let savedPlaces = loadJson('ecoroute-saved-places', []);
  let savedPlaceName = '';
  let savedPlaceAddress = '';
  let savedPlaceLocation = null;
  let savedPlaceIcon = '🏠';
  let savedPlaceResults = [];
  let showSavedPlaceForm = false;
  let navStep = null;
  let navStepDistanceMeters = 0;
  let mode = 'fast';
  let travelMode = loadJson('ecoroute-travel-mode', 'car');
  let sensitivity = 'intermediate';
  let activeTab = '';
  let offlineStatus = { supported: false, installed: false, currentVersion: false };
  let useOfflineRouting = false;
  let downloadingOfflinePack = false;
  let downloadProgress = 0;
  let downloadController;
  let trafficCache = null;
  let trafficStatus = '';
  let trafficRefreshTimer;
  let trafficRefreshInProgress = false;
  let lastIncidentRefreshAt = 0;
  let tomTomApiKey = '';
  const TRAFFIC_REFRESH_INTERVAL = 5 * 60 * 1000;
  const INCIDENT_REFRESH_INTERVAL = 15 * 60 * 1000;
  const MAX_ROUTE_STOPS = 18;
  const TRAVEL_MODES = ['car', 'bicycle', 'pedestrian'];

  if (!Array.isArray(savedPlaces)) savedPlaces = [];
  if (!Array.isArray(addressCache)) addressCache = [];
  if (!TRAVEL_MODES.includes(travelMode)) travelMode = 'car';
  if (typeof showParkAndRide !== 'boolean') showParkAndRide = true;
  if (typeof preferCyclingInfrastructure !== 'boolean') preferCyclingInfrastructure = true;

  const defaultVehicle = {
    name: 'Voiture actuelle',
    motorization: 'combustion',
    fuelType: 'gasoline',
    consumption: 6,
    fuelPrice: 1.7,
    energyPrice: 0.25,
    wearPerKm: 0.08,
  };
  let vehicles = loadJson('ecoroute-vehicles', [defaultVehicle]);
  if (!Array.isArray(vehicles) || vehicles.length === 0) vehicles = [defaultVehicle];
  const MOTORWAY_SPEED_OPTIONS = [70, 80, 90, 100, 110, 120, 130];
  let motorwaySpeedKmh = loadJson('ecoroute-motorway-speed', 90);
  if (!MOTORWAY_SPEED_OPTIONS.includes(motorwaySpeedKmh)) motorwaySpeedKmh = 90;
  const savedVehicleIndex = loadJson('ecoroute-vehicle-index', 0);
  let vehicleIndex = Number.isInteger(savedVehicleIndex) &&
    savedVehicleIndex >= 0 &&
    savedVehicleIndex < vehicles.length
    ? savedVehicleIndex
    : 0;

  $: vehicle = vehicles[vehicleIndex] ?? defaultVehicle;
  $: vehicleCosts = selectedRoute ? calculateTripCosts(selectedRoute.distance, vehicle) : null;
  $: co2 = selectedRoute ? estimateCo2(selectedRoute.distance, vehicle) : 0;

  onMount(() => {
    window.L = L;
    map = L.map(mapElement, {
      zoomControl: true,
      rotate: true,
      dragRotate: false,
      shiftKeyRotate: false,
      touchRotate: false,
      rotateControl: false,
    }).setView([50.8467, 4.3528], 7);
    onlineBasemapLayer = L.tileLayer(
      'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
      {
        maxZoom: 19,
        attribution: '&copy; Esri &copy; OpenStreetMap contributors',
      },
    );
    onlineBasemapLayer.addTo(map);
    roadSafetyLayer = L.layerGroup().addTo(map);
    parkAndRideLayer = L.layerGroup().addTo(map);
    map.on('click', (event) => onMapClick(event));
    map.on('moveend', scheduleMapOverlayRefresh);
    tomTomApiKey = getTomTomApiKey();
    try {
      trafficCache = readTrafficCache();
      if (trafficCache) {
        lastIncidentRefreshAt = trafficCache.savedAt;
        trafficStatus = `Données enregistrées ${formatTrafficAge(trafficCache.savedAt)}`;
      }
    } catch (cacheError) {
      error = cacheError.message;
    }
    window.addEventListener('online', onNetworkRestored);
    document.addEventListener('visibilitychange', onVisibilityChange);
    trafficRefreshTimer = window.setInterval(() => {
      if (
        isNavigating &&
        travelMode === 'car' &&
        navigator.onLine &&
        tomTomApiKey &&
        !useOfflineRouting &&
        !trafficRefreshInProgress
      ) {
        calculateRoutes({ trafficRefresh: true });
      }
    }, TRAFFIC_REFRESH_INTERVAL);
    refreshOfflineStatus();
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const initialLocation = getCurrentPosition()
      .then((position) => ({ position }))
      .catch(() => ({ position: null }));
    void completeStartup(beginMapOpening(prefersReducedMotion), initialLocation, prefersReducedMotion);
    scheduleMapOverlayRefresh();
    window.requestAnimationFrame(() => map.invalidateSize());
    return () => {
      if (watchId) navigator.geolocation.clearWatch(watchId);
      window.removeEventListener('online', onNetworkRestored);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.clearInterval(trafficRefreshTimer);
      window.clearTimeout(cyclingViewportTimer);
      window.clearTimeout(parkAndRideTimer);
      window.clearTimeout(startupPhaseTimer);
      downloadController?.abort();
      cyclingController?.abort();
      parkAndRideController?.abort();
      releaseScreenWakeLock();
      map?.remove();
    };
  });

  async function refreshOfflineStatus() {
    try {
      offlineStatus = await getOfflineRoutingStatus();
      if (offlineStatus.installed) {
        try {
          await showOfflineBasemap();
        } catch (basemapError) {
          offlineStatus = { ...offlineStatus, installed: false };
          throw basemapError;
        }
      }
    } catch (statusError) {
      error = `Chargement des données hors ligne impossible : ${statusError.message}`;
    }
  }

  async function showOfflineBasemap() {
    const source = await loadOfflineBasemap();
    if (onlineBasemapLayer && map.hasLayer(onlineBasemapLayer)) {
      map.removeLayer(onlineBasemapLayer);
    }
    if (offlineBasemapLayer) map.removeLayer(offlineBasemapLayer);
    offlineBasemapLayer = protomapsL.leafletLayer({
      url: source,
      flavor: 'light',
      lang: 'fr',
      attribution: '&copy; OpenStreetMap contributors &copy; OpenMapTiles',
    }).addTo(map);
  }

  function showOnlineBasemap() {
    if (offlineBasemapLayer && map.hasLayer(offlineBasemapLayer)) {
      map.removeLayer(offlineBasemapLayer);
    }
    if (onlineBasemapLayer && !map.hasLayer(onlineBasemapLayer)) {
      onlineBasemapLayer.addTo(map);
    }
  }

  async function installOfflinePack() {
    downloadingOfflinePack = true;
    downloadProgress = 0;
    downloadController = new AbortController();
    error = '';
    try {
      await downloadOfflinePack({
        signal: downloadController.signal,
        onProgress: (progress) => { downloadProgress = progress; },
      });
      await refreshOfflineStatus();
      status = 'Carte et routage hors ligne installés';
    } catch (downloadError) {
      if (downloadError.name !== 'AbortError') error = downloadError.message;
    } finally {
      downloadingOfflinePack = false;
      downloadController = null;
    }
  }

  async function uninstallOfflinePack() {
    if (!window.confirm('Supprimer les données de routage hors ligne de la Belgique ?')) return;
    try {
      await removeOfflinePack();
      offlineStatus = { ...offlineStatus, installed: false, currentVersion: false, size: 0 };
      useOfflineRouting = false;
      showOnlineBasemap();
      status = 'Données hors ligne supprimées';
    } catch (removeError) {
      error = `Suppression impossible : ${removeError.message}`;
    }
  }

  function getCurrentPosition() {
    if (!navigator.geolocation) {
      return Promise.reject(
        new Error('La géolocalisation n’est pas disponible dans ce navigateur.'),
      );
    }

    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        resolve,
        reject,
        { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 },
      );
    });
  }

  function waitForStartupPhase(duration) {
    return new Promise((resolve) => {
      startupPhaseTimer = window.setTimeout(resolve, duration);
    });
  }

  async function beginMapOpening(prefersReducedMotion) {
    if (prefersReducedMotion) {
      showStartupCover = false;
      startupStatus = 'Recherche de votre position…';
      return;
    }

    await waitForStartupPhase(900);
    isStartupCoverFolding = true;
    await waitForStartupPhase(760);
    showStartupCover = false;
    isStartupCoverFolding = false;
    isMapOpening = true;
    startupStatus = 'Ouverture de la carte…';
    await waitForStartupPhase(1800);
    isMapOpening = false;
  }

  async function completeStartup(mapOpening, initialLocation, prefersReducedMotion) {
    await mapOpening;
    startupStatus = 'Recherche de votre position…';
    const { position } = await initialLocation;
    if (position) {
      setOrigin(
        position.coords.latitude,
        position.coords.longitude,
        false,
        position.coords.heading,
      );
      startupStatus = 'Zoom sur votre position…';
      const location = [position.coords.latitude, position.coords.longitude];
      if (prefersReducedMotion) {
        map.setView(location, 15);
      } else {
        await new Promise((resolve) => {
          let timeout;
          const finishZoom = () => {
            window.clearTimeout(timeout);
            map.off('moveend', finishZoom);
            resolve();
          };
          map.once('moveend', finishZoom);
          timeout = window.setTimeout(finishZoom, 1400);
          map.flyTo(location, 15, { duration: 1.1 });
        });
      }
    } else {
      error = getLocationErrorMessage();
      status = 'Position indisponible';
    }
    startupPending = false;
  }

  function getLocationErrorMessage() {
    return navigator.geolocation
      ? 'Impossible d’obtenir votre position. Vérifiez les autorisations.'
      : 'La géolocalisation n’est pas disponible dans ce navigateur.';
  }

  async function locate() {
    clearCalculatedRoutes();
    status = 'Recherche de la position…';
    try {
      const position = await getCurrentPosition();
      setOrigin(
        position.coords.latitude,
        position.coords.longitude,
        true,
        position.coords.heading,
      );
    } catch {
      error = getLocationErrorMessage();
      status = 'Position indisponible';
    }
  }

  function setOrigin(latitude, longitude, recenter, heading = null) {
    origin = [longitude, latitude];
    originSearchText = 'Ma position';
    originIsCurrentLocation = true;
    originSearchResults = [];
    cancelAddressSearch('origin');
    error = '';
    if (!isNavigating) status = 'Position détectée';
    if (locationMarker) locationMarker.setLatLng([latitude, longitude]);
    else locationMarker = L.marker([latitude, longitude], {
      icon: L.divIcon({
        className: 'vehicle-marker-icon',
        html: '<div class="vehicle-arrow"><span></span></div>',
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      }),
      rotation: 0,
      rotateWithView: true,
      keyboard: false,
      zIndexOffset: 1000,
    }).addTo(map);
    updateVehicleHeading(heading);
    if (recenter) map.flyTo([latitude, longitude], 15);
  }

  function chooseOrigin(result) {
    clearCalculatedRoutes();
    origin = [result.longitude, result.latitude];
    originSearchText = result.label;
    originIsCurrentLocation = false;
    originSearchResults = [];
    cancelAddressSearch('origin');
    if (locationMarker) {
      locationMarker.remove();
      locationMarker = null;
    }
    error = '';
    status = 'Départ défini';
  }

  function updateVehicleHeading(heading) {
    if (typeof heading !== 'number' || !Number.isFinite(heading)) return;
    lastHeading = heading;
    if (locationMarker) {
      locationMarker.options.rotation = heading;
      locationMarker.update();
    }
    if (isNavigating && headingUp) {
      map.setHeading(heading, { ease: 0.25, deadzone: 2 });
    }
  }

  function toggleMapOrientation() {
    headingUp = !headingUp;
    if (headingUp) {
      if (lastHeading !== null) map.setHeading(lastHeading, { ease: 0.25, deadzone: 2 });
    } else {
      map.stopHeadingUp();
      map.setBearing(0);
    }
  }

  function onMapClick(event) {
    if (isNavigating) return;
    setDestination(event.latlng.lng, event.latlng.lat);
  }

  function setDestination(longitude, latitude, label = 'Destination') {
    clearCalculatedRoutes();
    error = '';
    destination = { longitude, latitude, label };
    searchText = label;
    searchResults = [];
    cancelAddressSearch('destination');
    updateDestinationMarker();
  }

  function updateDestinationMarker() {
    if (!destination) {
      if (destinationMarker) {
        destinationMarker.remove();
        destinationMarker = null;
      }
      return;
    }
    const { longitude, latitude } = destination;
    if (destinationMarker) destinationMarker.setLatLng([latitude, longitude]);
    else destinationMarker = L.circleMarker([latitude, longitude], {
      radius: 9,
      color: '#ffffff',
      weight: 2,
      fillColor: '#16a34a',
      fillOpacity: 1,
    }).addTo(map);
  }

  function cancelAddressSearch(key) {
    window.clearTimeout(searchTimers[key]);
    searchVersions = {
      ...searchVersions,
      [key]: (searchVersions[key] ?? 0) + 1,
    };
  }

  function searchAddresses(query, key, updateResults) {
    window.clearTimeout(searchTimers[key]);
    const version = (searchVersions[key] ?? 0) + 1;
    searchVersions = { ...searchVersions, [key]: version };
    const searchTextValue = query.trim();
    if (searchTextValue.length < 3) {
      updateResults([]);
      return;
    }

    if (!navigator.onLine) {
      const results = searchCachedAddresses(searchTextValue, addressCache, savedPlaces);
      updateResults(results);
      error = results.length
        ? ''
        : 'Adresse absente des recherches enregistrées. Cherchez-la en ligne ou choisissez une destination enregistrée.';
      return;
    }

    searchTimers = {
      ...searchTimers,
      [key]: window.setTimeout(async () => {
        try {
          const response = await fetch(buildPhotonSearchUrl(searchTextValue));
          if (!response.ok) throw new Error(`Recherche indisponible (${response.status})`);
          const data = await response.json();
          if (searchVersions[key] !== version) return;
          const results = formatPhotonResults(data.features ?? [], searchTextValue);
          addressCache = mergeAddressCache(addressCache, results);
          let cacheError = '';
          try {
            localStorage.setItem('ecoroute-address-cache', JSON.stringify(addressCache));
          } catch (storageError) {
            cacheError = `Impossible d’enregistrer les adresses hors ligne : ${storageError.message}`;
          }
          updateResults(results);
          const requestedHouseNumber = extractHouseNumber(searchTextValue);
          error = results.length
            ? cacheError
            : requestedHouseNumber
              ? `Le numéro ${requestedHouseNumber} n’est pas répertorié dans OpenStreetMap. Vérifiez le numéro ou choisissez une adresse proche.`
              : '';
        } catch (requestError) {
          if (searchVersions[key] !== version) return;
          const cachedResults = searchCachedAddresses(
            searchTextValue,
            addressCache,
            savedPlaces,
          );
          updateResults(cachedResults);
          error = cachedResults.length
            ? 'Connexion indisponible : suggestions provenant des adresses enregistrées.'
            : requestError.message;
        }
      }, 350),
    };
  }

  function setTravelMode(nextMode) {
    if (!TRAVEL_MODES.includes(nextMode)) return;
    if (travelMode === nextMode) return;
    travelMode = nextMode;
    saveJson('ecoroute-travel-mode', travelMode);
    clearCalculatedRoutes();
    cyclingStatus = '';
    scheduleMapOverlayRefresh();
  }

  function getCurrentMapBounds() {
    const bounds = map.getBounds();
    return {
      south: bounds.getSouth(),
      west: bounds.getWest(),
      north: bounds.getNorth(),
      east: bounds.getEast(),
    };
  }

  function scheduleMapOverlayRefresh() {
    if (!map || isNavigating) return;
    window.clearTimeout(cyclingViewportTimer);
    window.clearTimeout(parkAndRideTimer);
    if (travelMode === 'bicycle' && !selectedRoute) {
      cyclingViewportTimer = window.setTimeout(refreshCyclingViewport, 400);
    }
    if (showParkAndRide) {
      parkAndRideTimer = window.setTimeout(refreshParkAndRide, 500);
    }
  }

  function toggleParkAndRide(event) {
    showParkAndRide = event.currentTarget.checked;
    saveJson('ecoroute-show-park-and-ride', showParkAndRide);
    if (showParkAndRide) refreshParkAndRide();
    else {
      parkAndRideController?.abort();
      parkAndRideRequestId += 1;
      parkAndRideLayer?.clearLayers();
      parkAndRideStatus = 'Affichage des P+R désactivé.';
    }
  }

  function updateCyclingPreference(event) {
    preferCyclingInfrastructure = event.currentTarget.checked;
    saveJson('ecoroute-prefer-cycle-routes', preferCyclingInfrastructure);
    if (travelMode === 'bicycle' && selectedRoute && destination) {
      if (trafficRefreshInProgress) {
        status = 'La préférence sera appliquée au prochain calcul.';
      } else {
        calculateRoutes({ useCurrentPosition: originIsCurrentLocation });
      }
    }
  }

  async function refreshParkAndRide() {
    if (!map || !parkAndRideLayer) return;
    if (!showParkAndRide) {
      parkAndRideLayer.clearLayers();
      return;
    }
    if (!navigator.onLine) {
      parkAndRideStatus = 'Les données P+R nécessitent une connexion.';
      return;
    }
    if (map.getZoom() < 11) {
      parkAndRideLayer.clearLayers();
      parkAndRideStatus = 'Zoomez sur une ville pour afficher les P+R.';
      return;
    }

    parkAndRideController?.abort();
    const requestId = ++parkAndRideRequestId;
    const controller = new AbortController();
    parkAndRideController = controller;
    const timeout = window.setTimeout(() => controller.abort(), 30000);
    parkAndRideStatus = 'Recherche des parkings relais…';
    try {
      const parkings = await fetchParkAndRide(getCurrentMapBounds(), {
        signal: controller.signal,
      });
      if (requestId !== parkAndRideRequestId) return;
      parkAndRideLayer.clearLayers();
      for (const parking of parkings) {
        const icon = L.divIcon({
          className: parking.freeWithTransit
            ? 'park-and-ride-icon free'
            : 'park-and-ride-icon',
          html: '<span aria-hidden="true">P</span>',
          iconSize: [32, 32],
          iconAnchor: [16, 16],
        });
        const popup = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = parking.name;
        const fee = document.createElement('p');
        fee.textContent = parking.feeText;
        const source = document.createElement('small');
        source.textContent = 'Données OpenStreetMap; vérifiez les règles sur place.';
        popup.append(title, fee, source);
        L.marker([parking.latitude, parking.longitude], {
          icon,
          title: parking.name,
        }).bindPopup(popup).addTo(parkAndRideLayer);
      }
      parkAndRideStatus = `${parkings.length} P+R trouvés · gratuité signalée uniquement si les données OSM la confirment.`;
    } catch (requestError) {
      if (requestId !== parkAndRideRequestId) return;
      parkAndRideStatus = `Données des P+R indisponibles : ${requestError.message}`;
    } finally {
      window.clearTimeout(timeout);
      if (parkAndRideController === controller) parkAndRideController = null;
    }
  }

  async function requestScreenWakeLock() {
    const requestId = ++wakeLockRequestId;
    if (!navigator.wakeLock?.request) {
      wakeLockStatus = 'Ce navigateur ne peut pas empêcher l’écran de s’éteindre.';
      return;
    }
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (requestId !== wakeLockRequestId || !isNavigating) {
        await lock.release();
        return;
      }
      wakeLock = lock;
      wakeLockStatus = 'Écran maintenu allumé';
      lock.addEventListener('release', () => {
        if (wakeLock !== lock) return;
        wakeLock = null;
        if (isNavigating && document.visibilityState === 'visible') {
          window.setTimeout(() => requestScreenWakeLock(), 0);
        }
      });
    } catch (requestError) {
      wakeLockStatus = `Maintien de l’écran indisponible : ${requestError.message}`;
    }
  }

  function releaseScreenWakeLock() {
    wakeLockRequestId += 1;
    const lock = wakeLock;
    wakeLock = null;
    if (lock) {
      lock.release().catch((releaseError) => {
        wakeLockStatus = `Libération du verrouillage d’écran impossible : ${releaseError.message}`;
      });
    }
  }

  function onVisibilityChange() {
    if (isNavigating && document.visibilityState === 'visible' && !wakeLock) {
      requestScreenWakeLock();
    }
  }

  function searchOrigin() {
    clearCalculatedRoutes();
    error = '';
    origin = null;
    originIsCurrentLocation = false;
    if (locationMarker) {
      locationMarker.remove();
      locationMarker = null;
    }
    searchAddresses(originSearchText, 'origin', (results) => {
      originSearchResults = results;
    });
  }

  function searchDestination() {
    clearCalculatedRoutes();
    error = '';
    destination = null;
    if (destinationMarker) {
      destinationMarker.remove();
      destinationMarker = null;
    }
    searchAddresses(searchText, 'destination', (results) => {
      searchResults = results;
    });
  }

  function searchStop(stopId, event) {
    clearCalculatedRoutes();
    error = '';
    const query = event.currentTarget.value;
    stops = stops.map((stop) => (
      stop.id === stopId
        ? { ...stop, location: null, searchText: query, searchResults: [] }
        : stop
    ));
    searchAddresses(query, `stop-${stopId}`, (results) => {
      stops = stops.map((stop) => (
        stop.id === stopId ? { ...stop, searchResults: results } : stop
      ));
    });
  }

  function searchSavedPlaceAddress() {
    savedPlaceLocation = null;
    searchAddresses(savedPlaceAddress, 'saved-place', (results) => {
      savedPlaceResults = results;
    });
  }

  function chooseSavedPlaceAddress(result) {
    savedPlaceAddress = result.label;
    savedPlaceLocation = result;
    savedPlaceResults = [];
    cancelAddressSearch('saved-place');
    error = '';
  }

  function saveSavedPlace() {
    if (!savedPlaceName.trim() || !savedPlaceLocation) {
      error = 'Saisissez un nom et choisissez une adresse dans les suggestions.';
      return;
    }
    const savedPlace = {
      id: globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${savedPlaces.length}`,
      name: savedPlaceName.trim(),
      label: savedPlaceLocation.label,
      longitude: savedPlaceLocation.longitude,
      latitude: savedPlaceLocation.latitude,
      icon: savedPlaceIcon,
    };
    savedPlaces = [...savedPlaces, savedPlace];
    saveJson('ecoroute-saved-places', savedPlaces);
    showSavedPlaceForm = false;
    savedPlaceName = '';
    savedPlaceAddress = '';
    savedPlaceLocation = null;
    savedPlaceResults = [];
    savedPlaceIcon = '🏠';
    cancelAddressSearch('saved-place');
    status = 'Destination enregistrée';
  }

  function removeSavedPlace(placeId) {
    savedPlaces = savedPlaces.filter((place) => place.id !== placeId);
    saveJson('ecoroute-saved-places', savedPlaces);
  }

  function useSavedPlace(place) {
    setDestination(place.longitude, place.latitude, place.label);
    activeTab = '';
  }

  function chooseSearchResult(result) {
    setDestination(result.longitude, result.latitude, result.label);
  }

  function chooseStopResult(stopId, result) {
    clearCalculatedRoutes();
    stops = stops.map((stop) => (
      stop.id === stopId
        ? { ...stop, location: result, searchText: result.label, searchResults: [] }
        : stop
    ));
    cancelAddressSearch(`stop-${stopId}`);
    error = '';
  }

  function addStop() {
    if (stops.length >= MAX_ROUTE_STOPS) return;
    clearCalculatedRoutes();
    stops = [...stops, {
      id: nextStopId,
      location: null,
      searchText: '',
      searchResults: [],
    }];
    nextStopId += 1;
  }

  function removeStop(stopId) {
    clearCalculatedRoutes();
    cancelAddressSearch(`stop-${stopId}`);
    stops = stops.filter((stop) => stop.id !== stopId);
  }

  function reorderStops(fromId, toId) {
    const fromIndex = stops.findIndex((stop) => stop.id === fromId);
    const toIndex = stops.findIndex((stop) => stop.id === toId);
    if (fromIndex < 0 || toIndex < 0 || fromIndex === toIndex) return;
    clearCalculatedRoutes();
    const reordered = [...stops];
    const [moved] = reordered.splice(fromIndex, 1);
    reordered.splice(toIndex, 0, moved);
    stops = reordered;
    draggedStopId = null;
  }

  function moveStop(stopId, offset) {
    const index = stops.findIndex((stop) => stop.id === stopId);
    const target = index + offset;
    if (index < 0) return;
    if (target < 0) {
      swapWaypointLocations(`stop:${stopId}`, 'origin');
      return;
    }
    if (target >= stops.length) {
      swapWaypointLocations(`stop:${stopId}`, 'destination');
      return;
    }
    reorderStops(stopId, stops[target].id);
  }

  function startDraggingStop(event, stopId) {
    draggedStopId = stopId;
    startDraggingWaypoint(event, `stop:${stopId}`);
  }

  function startDraggingWaypoint(event, waypointKey) {
    draggedWaypointKey = waypointKey;
    event.dataTransfer?.setData('text/plain', waypointKey);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
  }

  function dropWaypoint(event, targetWaypointKey) {
    event.preventDefault();
    const sourceWaypointKey = event.dataTransfer?.getData('text/plain');
    if (!sourceWaypointKey || sourceWaypointKey === targetWaypointKey) return;
    if (sourceWaypointKey.startsWith('stop:') && targetWaypointKey.startsWith('stop:')) {
      reorderStops(
        Number(sourceWaypointKey.slice(5)),
        Number(targetWaypointKey.slice(5)),
      );
      return;
    }
    swapWaypointLocations(sourceWaypointKey, targetWaypointKey);
  }

  function swapWaypointLocations(firstKey, secondKey) {
    if (firstKey === secondKey) return;
    const first = getWaypointLocation(firstKey);
    const second = getWaypointLocation(secondKey);
    clearCalculatedRoutes();
    setWaypointLocation(firstKey, second);
    setWaypointLocation(secondKey, first);
  }

  function getWaypointLocation(key) {
    if (key === 'origin') {
      if (!origin) return null;
      return {
        longitude: origin[0],
        latitude: origin[1],
        label: originSearchText,
        currentLocation: originIsCurrentLocation,
      };
    }
    if (key === 'destination') return destination;
    if (key.startsWith('stop:')) {
      const stop = stops.find((item) => item.id === Number(key.slice(5)));
      return stop?.location ?? null;
    }
    return null;
  }

  function setWaypointLocation(key, location) {
    const point = location ? { ...location } : null;
    if (key === 'origin') {
      if (point?.currentLocation) {
        setOrigin(point.latitude, point.longitude, false, lastHeading);
        return;
      }
      origin = point ? [point.longitude, point.latitude] : null;
      originSearchText = point?.label ?? '';
      originIsCurrentLocation = false;
      originSearchResults = [];
      cancelAddressSearch('origin');
      if (locationMarker) {
        locationMarker.remove();
        locationMarker = null;
      }
      return;
    }
    if (key === 'destination') {
      destination = point
        ? {
          longitude: point.longitude,
          latitude: point.latitude,
          label: point.label ?? 'Destination',
          ...(point.currentLocation ? { currentLocation: true } : {}),
        }
        : null;
      searchText = destination?.label ?? '';
      searchResults = [];
      cancelAddressSearch('destination');
      updateDestinationMarker();
      return;
    }
    if (key.startsWith('stop:')) {
      const stopId = Number(key.slice(5));
      stops = stops.map((stop) => (
        stop.id === stopId
          ? {
            ...stop,
            location: point,
            searchText: point?.label ?? '',
            searchResults: [],
          }
          : stop
      ));
      cancelAddressSearch(`stop-${stopId}`);
    }
  }

  function clearCalculatedRoutes() {
    error = '';
    routes = [];
    selectedRoute = null;
    remainingDistanceMeters = 0;
    remainingDurationSeconds = 0;
    currentSpeedLimit = null;
    nextSpeedCamera = null;
    distanceToNextSpeedCameraMeters = 0;
    roadSafetyStatus = '';
    roadSafetyZones = [];
    roadSafetyCameras = [];
    rightPrioritySigns = [];
    roadSafetyRequestId += 1;
    roadSafetyController?.abort();
    window.clearTimeout(roadSafetyTimeout);
    roadSafetyController = null;
    roadSafetyTimeout = null;
    roadSafetyLayer?.clearLayers();
    cyclingController?.abort();
    cyclingRequestId += 1;
    cyclingNetworkLayer?.clearLayers();
    cyclingStatus = '';
    if (map?.routeLayer) {
      map.removeLayer(map.routeLayer);
      map.routeLayer = null;
    }
    if (map?.trafficRouteLayer) {
      map.removeLayer(map.trafficRouteLayer);
      map.trafficRouteLayer = null;
    }
    clearTrafficIncidentLayer();
  }

  function onNetworkRestored() {
    scheduleMapOverlayRefresh();
    if (
      isNavigating &&
      travelMode === 'car' &&
      origin &&
      destination &&
      tomTomApiKey &&
      !useOfflineRouting &&
      !trafficRefreshInProgress
    ) {
      calculateRoutes({ trafficRefresh: true, refreshIncidents: true });
    }
  }

  function clearTrafficIncidentLayer() {
    if (map?.trafficIncidentLayer) {
      map.removeLayer(map.trafficIncidentLayer);
      map.trafficIncidentLayer = null;
    }
  }

  function renderTrafficIncidents(features) {
    clearTrafficIncidentLayer();
    if (!features.length) return;

    map.trafficIncidentLayer = L.geoJSON(
      { type: 'FeatureCollection', features },
      {
        attribution: '&copy; TomTom',
        style: { color: '#dc2626', weight: 6, opacity: 0.9 },
        pointToLayer: (_feature, latlng) => L.circleMarker(latlng, {
          radius: 7,
          color: '#ffffff',
          weight: 2,
          fillColor: '#dc2626',
          fillOpacity: 1,
        }),
        onEachFeature: (feature, layer) => {
          const category = trafficCategoryLabel(feature.properties.iconCategory);
          const details = feature.properties.events
            ?.map((event) => event.description)
            .filter(Boolean)
            .join(' · ');
          const popup = document.createElement('div');
          popup.textContent = details ? `${category} — ${details}` : category;
          layer.bindPopup(popup);
        },
      },
    ).addTo(map);
  }

  async function applyCachedTrafficToRoute(route) {
    let cached = trafficCache;
    if (!cached) {
      try {
        cached = readTrafficCache();
        trafficCache = cached;
      } catch (cacheError) {
        error = cacheError.message;
        return;
      }
    }
    if (!cached) {
      clearTrafficIncidentLayer();
      trafficStatus = 'Aucune donnée de circulation enregistrée';
      return;
    }

    const age = formatTrafficAge(cached.savedAt);
    const useSavedData = window.confirm(
      `Les données de circulation enregistrées datent de ${age}. ` +
      'Elles peuvent être périmées. Voulez-vous les afficher pour ce trajet ?',
    );
    if (!useSavedData) {
      clearTrafficIncidentLayer();
      trafficStatus = `Données enregistrées ${age} ignorées`;
      return;
    }

    const relevantIncidents = incidentsNearRoute(
      cached.features,
      route.raw.geometry,
    );
    renderTrafficIncidents(relevantIncidents);
    const incidentCount = relevantIncidents.length;
    trafficStatus = `${incidentCount} incident${incidentCount === 1 ? '' : 's'} ` +
      `enregistré${incidentCount === 1 ? '' : 's'} près du trajet · ${age}`;
  }

  async function calculateRoutes({
    trafficRefresh = false,
    refreshIncidents = false,
    useCurrentPosition = false,
  } = {}) {
    if (!destination) {
      error = searchText.trim()
        ? 'Choisissez une adresse dans les suggestions pour l’arrivée.'
        : 'Choisissez une destination.';
      return;
    }
    if (stops.some((stop) => !stop.location)) {
      error = 'Choisissez une adresse pour chaque arrêt ou supprimez les arrêts vides.';
      return;
    }
    if (useCurrentPosition) {
      if (locatingForRoute) return;
      clearCalculatedRoutes();
      locatingForRoute = true;
      status = 'Recherche de votre position…';
      try {
        const position = await getCurrentPosition();
        setOrigin(
          position.coords.latitude,
          position.coords.longitude,
          true,
          position.coords.heading,
        );
      } catch {
        error = getLocationErrorMessage();
        status = 'Position indisponible';
        return;
      } finally {
        locatingForRoute = false;
      }
    } else if (!origin) {
      error = originSearchText.trim()
        ? 'Choisissez une adresse dans les suggestions pour le départ.'
        : 'Détectez votre position avant de calculer un itinéraire.';
      return;
    }
    error = '';
    const routeWaypoints = [
      origin,
      ...stops.map((stop) => [stop.location.longitude, stop.location.latitude]),
      [destination.longitude, destination.latitude],
    ];
    const offline = useOfflineRouting || !navigator.onLine;
    if (offline) {
      await calculateOfflineRoute(routeWaypoints);
      return;
    }
    if (trafficRefreshInProgress) return;
    trafficRefreshInProgress = true;
    status = 'Calcul des itinéraires…';
    try {
      if (travelMode !== 'car') {
        routes = [await fetchValhallaRoute(routeWaypoints, travelMode, {
          preferCyclingInfrastructure,
        })];
        chooseRoute(routes[0]);
        status = travelMode === 'bicycle'
          ? 'Itinéraire vélo trouvé'
          : 'Itinéraire piéton trouvé';
        trafficStatus = 'Le trafic automobile n’est pas appliqué à ce mode.';
        return;
      }

      let usedTomTom = false;
      let trafficWarning = '';
      if (tomTomApiKey) {
        try {
          routes = await fetchTomTomRoutes(origin, destination, {
            apiKey: tomTomApiKey,
            mode,
            via: routeWaypoints.slice(1, -1),
          });
          usedTomTom = true;
        } catch (tomTomError) {
          if (trafficRefresh) {
            trafficStatus = `Actualisation du trafic impossible : ${tomTomError.message}`;
            status = 'Trafic non actualisé';
            return;
          }
          trafficWarning = `TomTom indisponible (${tomTomError.message}) ; itinéraire sans trafic.`;
        }
      } else {
        trafficWarning = 'Clé TomTom absente ; itinéraire calculé sans données de circulation.';
      }

      if (!usedTomTom) {
        const coordinates = routeWaypoints.map((point) => point.join(',')).join(';');
        const url =
          'https://router.project-osrm.org/route/v1/driving/' +
          coordinates +
          '?alternatives=true&steps=true&overview=full&geometries=geojson';
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Calcul impossible (${response.status})`);
        const data = await response.json();
        if (data.code !== 'Ok' || !data.routes?.length) {
          throw new Error('Aucun itinéraire trouvé.');
        }
        routes = enrichRoutes(data.routes);
      }
      chooseRoute(recommendRoute(routes));
      status = trafficRefresh
        ? 'Itinéraire réactualisé'
        : `${routes.length} itinéraire${routes.length > 1 ? 's' : ''} trouvé${routes.length > 1 ? 's' : ''}`;
      if (usedTomTom) {
        const shouldRefreshIncidents = (
          !trafficRefresh ||
          refreshIncidents ||
          Date.now() - lastIncidentRefreshAt >= INCIDENT_REFRESH_INTERVAL
        );
        if (shouldRefreshIncidents) {
          lastIncidentRefreshAt = Date.now();
          try {
            trafficStatus = 'Téléchargement des incidents et travaux…';
            trafficCache = await fetchTomTomIncidents(selectedRoute, { apiKey: tomTomApiKey });
            saveTrafficCache(trafficCache);
            renderTrafficIncidents(trafficCache.features);
            const incidentCount = trafficCache.features.length;
            trafficStatus = `Trafic actualisé ${formatTrafficAge(trafficCache.savedAt)} · ` +
              `${incidentCount} incident${incidentCount === 1 ? '' : 's'}`;
          } catch (trafficError) {
            trafficStatus = `Incidents non actualisés : ${trafficError.message}`;
          }
        } else {
          trafficStatus = trafficCache
            ? `Itinéraire réactualisé avec le trafic · incidents enregistrés ${formatTrafficAge(trafficCache.savedAt)}`
            : 'Itinéraire réactualisé avec le trafic · incidents indisponibles';
        }
      } else {
        trafficStatus = trafficWarning;
        if (!trafficRefresh) await applyCachedTrafficToRoute(selectedRoute);
      }
    } catch (requestError) {
      if (offlineStatus.installed) {
        await calculateOfflineRoute(routeWaypoints);
        return;
      }
      error = requestError.message;
      status = 'Erreur de calcul';
    } finally {
      trafficRefreshInProgress = false;
    }
  }

  async function calculateOfflineRoute(routeWaypoints) {
    if (!offlineStatus.installed) {
      error = 'Installez d’abord le paquet de routage Belgique pour calculer sans connexion.';
      status = 'Données hors ligne manquantes';
      return;
    }
    if (travelMode !== 'car' && !offlineStatus.currentVersion) {
      error = 'Mettez à jour le paquet Belgique pour utiliser le vélo ou la marche hors ligne.';
      status = 'Mise à jour des données hors ligne requise';
      return;
    }

    status = 'Calcul hors ligne…';
    let worker;
    try {
      const result = await new Promise((resolve, reject) => {
        worker = new Worker(new URL('./lib/offline-router.worker.js', import.meta.url));
        worker.addEventListener('message', (event) => {
          if (event.data.progress) {
            status = event.data.progress;
            return;
          }
          if (event.data.success) resolve(event.data);
          else reject(new Error(event.data.error || 'Le calcul hors ligne a échoué.'));
        });
        worker.addEventListener('error', (event) => reject(new Error(event.message)));
        worker.postMessage({
          waypoints: routeWaypoints,
          regions: ['BE'],
          costing: travelMode === 'car' ? 'auto' : travelMode,
          costingOptions: travelMode === 'bicycle' && preferCyclingInfrastructure
            ? { bicycle: { use_roads: 0.15 } }
            : undefined,
        });
      });
      routes = [createOfflineRoute(result)];
      chooseRoute(routes[0]);
      status = 'Itinéraire calculé hors ligne';
      if (travelMode === 'car') await applyCachedTrafficToRoute(routes[0]);
    } catch (routeError) {
      error = `Calcul hors ligne impossible : ${routeError.message}`;
      status = 'Erreur de calcul hors ligne';
    } finally {
      worker?.terminate();
    }
  }

  function recommendRoute(items) {
    if (mode === 'fast') return [...items].sort((a, b) => a.duration - b.duration)[0];
    if (mode === 'economical') return [...items].sort((a, b) => a.distance - b.distance)[0];
    const penalty = sensitivity === 'light' ? 1 : sensitivity === 'strong' ? 4 : 2;
    return [...items].sort((a, b) =>
      (a.complexTurns * penalty + a.distance / 1000) -
      (b.complexTurns * penalty + b.distance / 1000),
    )[0];
  }

  function chooseRoute(route) {
    selectedRoute = { ...route, estimatedDuration: route.duration };
    route = selectedRoute;
    routeProgressIndex = 0;
    roadSafetyZones = [];
    roadSafetyCameras = [];
    rightPrioritySigns = [];
    currentSpeedLimit = null;
    nextSpeedCamera = null;
    roadSafetyLayer.clearLayers();
    roadSafetyStatus = travelMode === 'car'
      ? 'Recherche des limitations et radars fixes…'
      : '';
    cyclingController?.abort();
    cyclingRequestId += 1;
    cyclingNetworkLayer?.clearLayers();
    cyclingStatus = travelMode === 'bicycle'
      ? 'Recherche des RAVeL et pistes cyclables…'
      : '';
    if (map.routeLayer) map.removeLayer(map.routeLayer);
    if (map.trafficRouteLayer) map.removeLayer(map.trafficRouteLayer);
    map.routeLayer = L.geoJSON(route.raw.geometry, {
      style: {
        color: travelMode === 'bicycle'
          ? '#8b5cf6'
          : travelMode === 'pedestrian'
            ? '#2563eb'
            : '#16a34a',
        weight: 7,
        opacity: 0.9,
        lineCap: 'round',
        lineJoin: 'round',
      },
    }).addTo(map);
    drawTrafficRoute(route);
    if (origin) updateRemainingRoute(origin);
    if (isNavigating && origin) {
      map.setView([origin[1], origin[0]], 17);
    } else {
      const bounds = L.latLngBounds(
        route.raw.geometry.coordinates.map((coordinate) => [coordinate[1], coordinate[0]]),
      );
      map.fitBounds(bounds, { padding: [70, 70], maxZoom: 15, animate: true, duration: 0.45 });
    }
    refreshRoadSafety(route);
    if (travelMode === 'bicycle') refreshCyclingNetwork(route);
  }

  function renderCyclingNetwork(network) {
    if (!cyclingNetworkLayer) {
      cyclingNetworkLayer = L.geoJSON(network, {
        style: (feature) => ({
          color: feature.properties.kind === 'cycleway' ? '#ec4899' : '#7e22ce',
          weight: feature.properties.kind === 'cycleway' ? 5 : 4,
          opacity: 0.9,
        }),
        onEachFeature: (feature, layer) => {
          if (feature.properties.name) layer.bindPopup(feature.properties.name);
        },
      }).addTo(map);
    } else {
      cyclingNetworkLayer.clearLayers();
      cyclingNetworkLayer.addData(network);
    }
  }

  async function refreshCyclingViewport() {
    if (!map || travelMode !== 'bicycle' || selectedRoute) return;
    cyclingController?.abort();
    const requestId = ++cyclingRequestId;
    if (!navigator.onLine) {
      cyclingStatus = 'Hors ligne : les couches vélo détaillées nécessitent une connexion.';
      return;
    }
    if (map.getZoom() < 11) {
      cyclingNetworkLayer?.clearLayers();
      cyclingStatus = 'Zoomez sur la carte pour identifier les pistes et itinéraires vélo.';
      return;
    }
    const controller = new AbortController();
    cyclingController = controller;
    const timeout = window.setTimeout(() => controller.abort(), 30000);
    cyclingStatus = 'Recherche des pistes cyclables autour de la carte…';
    try {
      const network = await fetchCyclingInfrastructureInArea(
        getCurrentMapBounds(),
        { signal: controller.signal },
      );
      if (requestId !== cyclingRequestId) return;
      renderCyclingNetwork(network);
      cyclingStatus = network.features.length
        ? `${network.truncated ? 'Au moins ' : ''}${network.features.length} tronçons cyclables dans la zone affichée${network.truncated ? ' (affichage limité pour la fluidité)' : ''}`
        : 'Aucun itinéraire cyclable répertorié dans cette zone.';
    } catch (requestError) {
      if (requestId !== cyclingRequestId) return;
      cyclingStatus = `Réseau cyclable indisponible : ${requestError.message}`;
    } finally {
      window.clearTimeout(timeout);
      if (cyclingController === controller) cyclingController = null;
    }
  }

  async function refreshCyclingNetwork(route) {
    cyclingController?.abort();
    const requestId = ++cyclingRequestId;
    if (cyclingNetworkLayer) {
      cyclingNetworkLayer.clearLayers();
      cyclingNetworkLayer.addTo(map);
    }
    if (!navigator.onLine) {
      cyclingStatus = 'Hors ligne : le trajet reste affiché en mauve; le réseau cyclable détaillé nécessite une connexion.';
      return;
    }

    const controller = new AbortController();
    cyclingController = controller;
    const timeout = window.setTimeout(() => controller.abort(), 30000);
    try {
      const network = await fetchCyclingInfrastructure(
        route.raw.geometry.coordinates,
        { signal: controller.signal },
      );
      if (requestId !== cyclingRequestId) return;
      renderCyclingNetwork(network);
      cyclingStatus = network.features.length
        ? `${network.features.length} tronçons cyclables répertoriés`
        : 'Aucun RAVeL ou tronçon cyclable répertorié près du trajet.';
    } catch (requestError) {
      if (requestId !== cyclingRequestId) return;
      cyclingStatus = `Réseau cyclable indisponible : ${requestError.message}`;
    } finally {
      window.clearTimeout(timeout);
      if (cyclingController === controller) cyclingController = null;
    }
  }

  function getRoadSafetyRouteKey(route) {
    const coordinates = route.raw.geometry.coordinates;
    const indices = [0, 0.33, 0.66, 1].map((fraction) => (
      Math.round((coordinates.length - 1) * fraction)
    ));
    return indices.map((index) => coordinates[index].map((value) => (
      value.toFixed(3)
    )).join(',')).join('|');
  }

  function getCachedRoadSafety(routeKey) {
    const cached = loadJson('ecoroute-road-safety-cache', []);
    return Array.isArray(cached)
      ? cached.find((item) => (
        item?.routeKey === routeKey &&
        Number.isFinite(item.savedAt) &&
        Array.isArray(item.elements)
      )) ?? null
      : null;
  }

  function saveCachedRoadSafety(routeKey, snapshot) {
    const cached = loadJson('ecoroute-road-safety-cache', []);
    const entries = Array.isArray(cached) ? cached : [];
    saveJson('ecoroute-road-safety-cache', [
      { routeKey, ...snapshot },
      ...entries.filter((item) => item?.routeKey !== routeKey),
    ].slice(0, 3));
  }

  async function refreshRoadSafety(route) {
    roadSafetyController?.abort();
    window.clearTimeout(roadSafetyTimeout);
    roadSafetyController = null;
    const requestId = ++roadSafetyRequestId;
    const routeKey = getRoadSafetyRouteKey(route);
    const cached = getCachedRoadSafety(routeKey);
    let snapshot = null;
    if (cached && (!navigator.onLine || Date.now() - cached.savedAt < 6 * 60 * 60 * 1000)) {
      snapshot = cached;
      roadSafetyStatus = `Données OpenStreetMap enregistrées ${formatTrafficAge(cached.savedAt)}`;
    } else if (navigator.onLine) {
      const controller = new AbortController();
      roadSafetyController = controller;
      const timeout = window.setTimeout(() => controller.abort(), 30000);
      roadSafetyTimeout = timeout;
      try {
        snapshot = await fetchRoadSafetyData(route.raw.geometry.coordinates, {
          signal: controller.signal,
        });
        if (requestId !== roadSafetyRequestId) return;
        saveCachedRoadSafety(routeKey, snapshot);
        roadSafetyStatus = 'Données OpenStreetMap actualisées';
      } catch (requestError) {
        if (requestId !== roadSafetyRequestId) return;
        if (cached) {
          snapshot = cached;
          roadSafetyStatus = `OpenStreetMap indisponible; données enregistrées ${formatTrafficAge(cached.savedAt)}`;
        } else {
          roadSafetyStatus = `Limitations et radars indisponibles : ${requestError.message}`;
        }
      } finally {
        window.clearTimeout(timeout);
        if (roadSafetyController === controller) {
          roadSafetyController = null;
          roadSafetyTimeout = null;
        }
      }
    } else if (cached) {
      snapshot = cached;
      roadSafetyStatus = `Hors ligne · données OpenStreetMap ${formatTrafficAge(cached.savedAt)}`;
    } else {
      roadSafetyStatus = 'Données de limitation et de radars indisponibles hors ligne.';
    }

    if (requestId !== roadSafetyRequestId || !snapshot) return;
    let analysis;
    try {
      analysis = analyzeRoadSafety(route.raw.geometry.coordinates, snapshot.elements);
    } catch (analysisError) {
      roadSafetyStatus = `Données de sécurité routière invalides : ${analysisError.message}`;
      return;
    }
    roadSafetyZones = analysis.zones;
    roadSafetyCameras = analysis.cameras.sort(
      (first, second) => first.distanceAlongMeters - second.distanceAlongMeters,
    );
    rightPrioritySigns = analysis.prioritySigns;
    setEstimatedRouteDuration(route);
    renderRoadSafetyCameras();
    if (selectedRoute?.id === route.id && origin) updateRemainingRoute(origin);
    const speedLimitCount = roadSafetyZones.filter((zone) => zone.speedLimitKmh).length;
    roadSafetyStatus += ` · ${speedLimitCount} zones de vitesse, ${roadSafetyCameras.length} radars fixes, ${rightPrioritySigns.length} priorités de droite`;
  }

  function renderRoadSafetyCameras() {
    roadSafetyLayer.clearLayers();
    const icon = L.divIcon({
      className: 'speed-camera-icon',
      html: '<span aria-hidden="true">📷</span>',
      iconSize: [32, 32],
      iconAnchor: [16, 16],
    });
    for (const camera of roadSafetyCameras) {
      L.marker([camera.latitude, camera.longitude], {
        icon,
        title: 'Radar fixe — OpenStreetMap',
      })
        .bindPopup('Radar fixe répertorié dans OpenStreetMap')
        .addTo(roadSafetyLayer);
    }
    const priorityIcon = L.divIcon({
      className: 'right-priority-icon',
      html: '<span aria-hidden="true">↗</span>',
      iconSize: [30, 30],
      iconAnchor: [15, 15],
    });
    for (const sign of rightPrioritySigns) {
      L.marker([sign.latitude, sign.longitude], {
        icon: priorityIcon,
        title: 'Priorité de droite — panneau B17 répertorié',
      })
        .bindPopup('Panneau B17 : priorité de droite répertoriée dans OpenStreetMap.')
        .addTo(roadSafetyLayer);
    }
  }

  function setEstimatedRouteDuration(route) {
    const updatedRoute = {
      ...route,
      estimatedDuration: estimateDurationWithMotorwaySpeed(
        route.duration,
        roadSafetyZones,
        motorwaySpeedKmh,
      ),
    };
    routes = routes.map((item) => item.id === route.id ? updatedRoute : item);
    if (selectedRoute?.id === route.id) selectedRoute = updatedRoute;
    return updatedRoute;
  }

  function updateMotorwaySpeed(event) {
    const selectedSpeed = Number(event.currentTarget.value);
    if (!MOTORWAY_SPEED_OPTIONS.includes(selectedSpeed)) {
      throw new Error('Choisissez une vitesse autoroutière valide.');
    }
    motorwaySpeedKmh = selectedSpeed;
    saveJson('ecoroute-motorway-speed', motorwaySpeedKmh);
    if (selectedRoute) {
      setEstimatedRouteDuration(selectedRoute);
      if (origin) updateRemainingRoute(origin);
    }
  }

  function drawTrafficRoute(route, remaining = null) {
    if (map.trafficRouteLayer) map.removeLayer(map.trafficRouteLayer);
    const coordinates = route.raw.geometry.coordinates;
    const features = (route.trafficSections ?? []).flatMap((section) => {
      const start = Math.max(section.startIndex, remaining?.index ?? 0);
      if (section.endIndex <= start) return [];
      const segment = coordinates.slice(start, section.endIndex + 1);
      if (
        remaining &&
        section.startIndex <= remaining.index &&
        section.endIndex > remaining.index &&
        segment.length
      ) {
        segment[0] = remaining.coordinates[0];
      }
      if (segment.length < 2) return [];
      return [{
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: segment },
      }];
    });
    if (!features.length) return;
    map.trafficRouteLayer = L.geoJSON(
      { type: 'FeatureCollection', features },
      {
        attribution: '&copy; TomTom',
        style: {
          color: '#dc2626',
          weight: 8,
          opacity: 0.95,
          lineCap: 'round',
          lineJoin: 'round',
        },
      },
    ).addTo(map);
  }

  function updateRemainingRoute(position) {
    const remaining = remainingRouteProgress(
      selectedRoute.raw,
      position,
      routeProgressIndex,
    );
    routeProgressIndex = Math.max(routeProgressIndex, remaining.index);
    remainingDistanceMeters = selectedRoute.distance * remaining.remainingFraction;
    remainingDurationSeconds =
      (selectedRoute.estimatedDuration ?? selectedRoute.duration) *
      remaining.remainingFraction;
    const routeGeometryDistance = polylineLengthMeters(selectedRoute.raw.geometry.coordinates);
    const travelledDistance = routeGeometryDistance * (1 - remaining.remainingFraction);
    if (isNavigating) {
      const nextStep = getNextRouteStep(
        selectedRoute.raw,
        selectedRoute.distance * (1 - remaining.remainingFraction),
      );
      const previousStep = navStep;
      navStep = nextStep?.step ?? null;
      navStepDistanceMeters = nextStep?.distanceMeters ?? 0;
      if (navStep && navStep !== previousStep) {
        announceStep(navStep, navStepDistanceMeters);
      }
    }
    const currentZone = roadSafetyZones.reduce((nearest, zone) => (
      !nearest || Math.abs(zone.distanceAlongMeters - travelledDistance) <
        Math.abs(nearest.distanceAlongMeters - travelledDistance)
        ? zone
        : nearest
    ), null);
    const maximumZoneDistance = Math.max(
      300,
      routeGeometryDistance / Math.max(1, roadSafetyZones.length - 1),
    );
    currentSpeedLimit = currentZone &&
      Math.abs(currentZone.distanceAlongMeters - travelledDistance) <= maximumZoneDistance
      ? currentZone.speedLimitKmh ?? null
      : null;
    nextSpeedCamera = roadSafetyCameras.find((camera) => (
      camera.distanceAlongMeters >= travelledDistance - 30
    )) ?? null;
    distanceToNextSpeedCameraMeters = nextSpeedCamera
      ? Math.max(0, nextSpeedCamera.distanceAlongMeters - travelledDistance)
      : 0;
    drawTrafficRoute(selectedRoute, remaining);
    if (remaining.coordinates.length < 2) return;
    map.routeLayer.clearLayers();
    map.routeLayer.addData({
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'LineString',
        coordinates: remaining.coordinates,
      },
    });
  }

  function startNavigation() {
    if (!selectedRoute) {
      error = 'Calculez d’abord un itinéraire.';
      return;
    }
    isNavigating = true;
    showNavigationDetails = false;
    activeTab = '';
    navStep = null;
    navStepDistanceMeters = 0;
    routeProgressIndex = 0;
    requestScreenWakeLock();
    if (origin) {
      updateRemainingRoute(origin);
      map.setView([origin[1], origin[0]], 17);
      if (headingUp && lastHeading !== null) {
        map.setHeading(lastHeading, { ease: 0.25, deadzone: 2 });
      }
    }
    status = 'Navigation active';
    watchId = navigator.geolocation?.watchPosition(
      (position) => {
        setOrigin(
          position.coords.latitude,
          position.coords.longitude,
          false,
          position.coords.heading,
        );
        const currentPosition = [position.coords.longitude, position.coords.latitude];
        updateRemainingRoute(currentPosition);
        map.panTo([position.coords.latitude, position.coords.longitude], {
          animate: true,
          duration: 0.5,
        });
        const deviation = distanceFromRouteMeters(
          currentPosition,
          selectedRoute.raw,
        );
        if (deviation > 80 && !rerouting) {
          rerouting = true;
          status = 'Vous êtes hors du trajet';
          calculateRoutes().finally(() => { rerouting = false; });
        }
      },
      () => { error = 'Le suivi GPS a été interrompu.'; },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 },
    );
  }

  function stopNavigation() {
    isNavigating = false;
    showNavigationDetails = false;
    navStep = null;
    navStepDistanceMeters = 0;
    releaseScreenWakeLock();
    status = 'Navigation arrêtée';
    headingUp = true;
    map.stopHeadingUp();
    map.setBearing(0);
    if (watchId) navigator.geolocation.clearWatch(watchId);
    watchId = null;
  }

  function announceStep(step, distanceMeters = navStepDistanceMeters) {
    if (!step || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(new SpeechSynthesisUtterance(
      `${formatManeuverInstruction(step)}, dans ${formatDistance(distanceMeters)}.`,
    ));
  }

  function saveVehicles() {
    saveJson('ecoroute-vehicles', vehicles);
    saveJson('ecoroute-vehicle-index', vehicleIndex);
  }

  function addVehicle() {
    vehicles = [...vehicles, {
      name: `Véhicule ${vehicles.length + 1}`,
      motorization: 'combustion',
      fuelType: 'gasoline',
      consumption: 6,
      fuelPrice: 1.7,
      energyPrice: 0.25,
      wearPerKm: 0.08,
    }];
    vehicleIndex = vehicles.length - 1;
    saveVehicles();
  }

  function deleteVehicle() {
    if (vehicles.length <= 1) return;
    if (!window.confirm(`Supprimer le véhicule « ${vehicle.name} » ?`)) return;
    vehicles = vehicles.filter((_, index) => index !== vehicleIndex);
    vehicleIndex = Math.min(vehicleIndex, vehicles.length - 1);
    saveVehicles();
  }

  function formatArrivalTime(seconds) {
    return new Intl.DateTimeFormat('fr-BE', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(Date.now() + seconds * 1000));
  }
</script>

<main class:driving={isNavigating}>
  <div
    bind:this={mapElement}
    class="map"
    class:map-opening={isMapOpening}
    aria-label="Carte interactive"
  ></div>
  {#if startupPending && showStartupCover}
    <div
      class="startup-cover"
      class:folding={isStartupCoverFolding}
      aria-hidden="true"
    >
      <div class="cover-emblem">
        <svg class="belgium-logo" viewBox="0 0 80 90">
          <path d="M27 5 43 9 54 4 65 15 62 27 73 37 64 48 67 59 55 65 51 77 40 85 31 79 24 84 17 74 8 69 12 57 5 47 14 38 11 27 19 19Z" />
          <path class="belgium-route" d="M17 65C30 58 31 43 42 45S54 28 64 19" />
          <circle cx="17" cy="65" r="3.5" />
          <circle cx="64" cy="19" r="3.5" />
        </svg>
        <div class="cover-wordmark">
          <strong>EcoRoute</strong>
          <span>LA ROUTE AUTREMENT</span>
        </div>
      </div>
      <div class="cover-country">Belgique</div>
      <div class="cover-subtitle">Carte routière écologique</div>
      <div class="cover-corner cover-corner-top"></div>
      <div class="cover-corner cover-corner-bottom"></div>
    </div>
  {/if}
  {#if startupPending && !showStartupCover}
    <div class="startup-status" role="status" aria-live="polite">
      <span class="startup-spinner" aria-hidden="true"></span>
      <span>{startupStatus}</span>
    </div>
  {/if}
  {#if isNavigating}
    <button
      type="button"
      class="compass-button"
      transition:fade={{ duration: 180 }}
      on:click={toggleMapOrientation}
      aria-label={headingUp ? 'Afficher la carte orientée vers le nord' : 'Suivre la direction du véhicule'}
      title={headingUp ? 'Afficher le nord en haut' : 'Suivre la direction du véhicule'}
    >
      <span class="compass-icon" aria-hidden="true">{headingUp ? 'N' : '↑'}</span>
      <span>{headingUp ? 'Nord' : 'Suivre'}</span>
    </button>
  {/if}
  {#if isNavigating}
    <div class="navigation-overlay" role="region" aria-label="Informations de navigation" transition:fade={{ duration: 180 }}>
      {#if error}<div class="error" role="alert" transition:fade={{ duration: 140 }}>{error}</div>{/if}
      <div class="navigation-top">
        <button
          type="button"
          class="navigation-summary"
          aria-expanded={showNavigationDetails}
          aria-label={showNavigationDetails ? 'Masquer les détails de navigation' : 'Afficher les détails de navigation'}
          on:click={() => showNavigationDetails = !showNavigationDetails}
        >
          <span class="navigation-distance" aria-label="Distance au prochain changement">
            {navStep ? formatDistance(navStepDistanceMeters) : '…'}
          </span>
          <span class="navigation-instruction">
            <strong>{navStep ? formatManeuverInstruction(navStep) : 'Navigation en cours'}</strong>
            <small>{status}</small>
            {#if wakeLockStatus}<small class="wake-lock-status" aria-live="polite">{wakeLockStatus}</small>{/if}
          </span>
          <span class="navigation-expand" aria-hidden="true">{showNavigationDetails ? '−' : '+'}</span>
        </button>
        <button
          type="button"
          class="navigation-stop"
          on:click={stopNavigation}
          aria-label="Arrêter la navigation"
          title="Arrêter la navigation"
        >×</button>
      </div>
      <div class="navigation-progress" aria-label="Progression du trajet">
        <strong>{formatDistance(remainingDistanceMeters)} restants</strong>
        <span>~{formatDuration(remainingDurationSeconds)} · arrivée {formatArrivalTime(remainingDurationSeconds)}</span>
      </div>
      {#if travelMode === 'car'}
        <div class="navigation-road-safety" aria-label="Limitation de vitesse et radar">
          <strong class="speed-limit-badge">{currentSpeedLimit ? `${currentSpeedLimit} km/h` : 'Limite inconnue'}</strong>
          {#if nextSpeedCamera}
            <span>📷 Radar fixe à {formatDistance(distanceToNextSpeedCameraMeters)}</span>
          {:else if roadSafetyStatus.includes('Recherche')}
            <span>Recherche des radars…</span>
          {:else if roadSafetyStatus.includes('indisponible')}
            <span>Données de radars indisponibles</span>
          {:else}
            <span>Aucun radar répertorié plus loin sur le trajet</span>
          {/if}
        </div>
      {/if}
      {#if showNavigationDetails}
        <div class="navigation-details" transition:slide={{ duration: 180 }}>
          <div>
            <small>Trajet restant</small>
            <strong>{formatDistance(remainingDistanceMeters)} · environ {formatDuration(remainingDurationSeconds)}</strong>
            <small>Arrivée estimée à {formatArrivalTime(remainingDurationSeconds)}</small>
          </div>
          {#if navStep}
            <button
              type="button"
              class="navigation-speak"
              on:click={() => announceStep(navStep, navStepDistanceMeters)}
            >
              🔊 Répéter l’instruction
            </button>
          {/if}
          <div><small>Destination</small><strong>{destination?.label ?? 'Non définie'}</strong></div>
          <button type="button" class="stop" on:click={stopNavigation}>Arrêter la navigation</button>
        </div>
      {/if}
    </div>
  {:else if !startupPending}
  <section class="panel" aria-label="Recherche et itinéraire" transition:fade={{ duration: 240 }}>
    <header class="brand">
      <div><strong>EcoRoute</strong><span>{status}</span></div>
      {#if !isNavigating}
        <nav class="panel-tabs" aria-label="Panneaux de l’application">
          <button
            type="button"
            class:active={activeTab === 'settings'}
            aria-pressed={activeTab === 'settings'}
            on:click={() => activeTab = activeTab === 'settings' ? '' : 'settings'}
          >Paramètres</button>
          <button
            type="button"
            class:active={activeTab === 'vehicle'}
            aria-pressed={activeTab === 'vehicle'}
            on:click={() => activeTab = activeTab === 'vehicle' ? '' : 'vehicle'}
          >Véhicule</button>
        </nav>
      {/if}
    </header>

    {#if error}<div class="error" role="alert" transition:fade={{ duration: 140 }}>{error}</div>{/if}

    {#if !isNavigating && activeTab === 'settings'}
      <section class="offline-card" aria-label="Navigation hors ligne">
        <div class="info-heading">
          <strong>Navigation hors ligne</strong>
          <details class="info-details">
            <summary aria-label="Plus d’informations sur la navigation hors ligne" title="Plus d’informations">
              <sup>i</sup>
            </summary>
            <div class="info-copy">
              <p>
                Téléchargez une fois la carte et le routage de Belgique, de préférence en Wi-Fi.
                Les adresses déjà recherchées et les destinations enregistrées sont conservées sur
                cet appareil. Une nouvelle adresse doit d’abord être recherchée en ligne.
              </p>
              <p>© OpenStreetMap contributors · ODbL · © OpenMapTiles</p>
            </div>
          </details>
        </div>
        {#if !offlineStatus.supported}
          <span>Stockage hors ligne non pris en charge par ce navigateur.</span>
        {:else if downloadingOfflinePack}
          <span>Mise à jour du paquet Belgique : {downloadProgress}%</span>
          <progress max="100" value={downloadProgress}></progress>
          <button type="button" class="offline-remove" on:click={() => downloadController?.abort()}>
            Annuler
          </button>
        {:else if offlineStatus.installed}
          {#if offlineStatus.currentVersion}
          <span>Carte et routage Belgique prêts · {(offlineStatus.size / 1024 / 1024).toFixed(0)} Mo</span>
          {:else}
            <span>Ancien paquet disponible pour la voiture · mise à jour requise pour le vélo et la marche.</span>
            <button type="button" class="offline-install" on:click={installOfflinePack}>
              Mettre à jour le paquet Belgique
            </button>
          {/if}
          <label class="offline-toggle">
            <input
              type="checkbox"
              bind:checked={useOfflineRouting}
              disabled={!offlineStatus.currentVersion && travelMode !== 'car'}
            />
            Utiliser le calcul hors ligne
          </label>
          <button type="button" class="offline-remove" on:click={uninstallOfflinePack}>
            Supprimer les données
          </button>
        {:else}
          <span>Paquet Belgique à télécharger ou à mettre à jour (voiture, vélo et piéton).</span>
          <button type="button" class="offline-install" on:click={installOfflinePack}>
            Télécharger le paquet Belgique
          </button>
        {/if}
      </section>

      {#if travelMode === 'bicycle'}
        <section class="offline-card cycling-preference" aria-label="Préférences vélo">
          <label class="offline-toggle">
            <input
              type="checkbox"
              checked={preferCyclingInfrastructure}
              on:change={updateCyclingPreference}
            />
            Privilégier les itinéraires vélo
          </label>
          <small>
            Activé par défaut : le calcul favorise les routes adaptées au vélo, dont les pistes
            et voies cyclables. Désactivez-le pour un itinéraire vélo plus direct, sans cette
            préférence. La qualité dépend des données cartographiques.
          </small>
        </section>
      {/if}

      <section class="offline-card park-and-ride-settings" aria-label="Parkings relais">
        <label class="offline-toggle">
          <input
            type="checkbox"
            checked={showParkAndRide}
            on:change={toggleParkAndRide}
          />
          Afficher les parkings relais (P+R)
        </label>
        <span>{parkAndRideStatus || 'Affichés sur la carte à partir du niveau de zoom 11.'}</span>
        <small>
          La gratuité n’est indiquée que si elle est renseignée dans OpenStreetMap; les conditions
          liées aux transports en commun peuvent varier selon l’exploitant. Vérifiez les règles
          affichées sur place. © OpenStreetMap contributors · ODbL
        </small>
      </section>

      {#if travelMode === 'car'}
      <section class="offline-card traffic-card" aria-label="Informations de circulation">
        <div class="info-heading">
          <strong>Circulation en temps réel</strong>
          <details class="info-details">
            <summary aria-label="Plus d’informations sur la circulation" title="Plus d’informations">
              <sup>i</sup>
            </summary>
            <div class="info-copy">
              <p>
                TomTom tient compte du trafic pour calculer l’itinéraire. En navigation, il est
                actualisé toutes les 5 minutes lorsque Internet est disponible. Les ralentissements
                et incidents sont signalés en rouge.
              </p>
              <p>
                Les incidents enregistrés peuvent être proposés hors ligne, avec leur ancienneté ;
                ils ne modifient pas le calcul du trajet hors ligne.
              </p>
              <p>© TomTom · Données de circulation</p>
            </div>
          </details>
        </div>
        {#if trafficStatus}<span>{trafficStatus}</span>{/if}
        {#if !tomTomApiKey}<span>Trafic en direct non configuré.</span>{/if}
        <small>© TomTom · Données de circulation</small>
      </section>

      <section class="offline-card road-safety-card" aria-label="Limites de vitesse et radars fixes">
        <strong>Limites, radars et priorité de droite</strong>
        <span>{roadSafetyStatus || 'Calculés après le choix d’un itinéraire.'}</span>
        <small>
          Données communautaires OpenStreetMap : elles peuvent être incomplètes ou anciennes.
          Les panneaux B17 connus sont marqués en orange sur la carte. Les points du trajet sont
          transmis à Overpass et les résultats sont conservés localement. Respectez toujours les
          panneaux routiers. © OpenStreetMap contributors · ODbL
        </small>
      </section>

      <section class="offline-card speed-settings" aria-label="Estimation du temps de trajet">
        <label for="motorway-speed">Vitesse habituelle sur autoroute</label>
        <div class="speed-setting-control">
          <select
            id="motorway-speed"
            value={motorwaySpeedKmh}
            on:change={updateMotorwaySpeed}
          >
            {#each MOTORWAY_SPEED_OPTIONS as speed}
              <option value={speed}>{speed} km/h</option>
            {/each}
          </select>
        </div>
        <small>
          Cette vitesse ajuste l’estimation du temps sur les tronçons autoroutiers détectés.
          Les autres durées restent celles du calculateur d’itinéraire.
        </small>
      </section>
      {/if}

      <section class="saved-place-settings" aria-label="Destinations enregistrées">
        <div class="saved-place-heading">
          <strong>Destinations enregistrées</strong>
          <button
            type="button"
            class="offline-install"
            on:click={() => showSavedPlaceForm = !showSavedPlaceForm}
          >{showSavedPlaceForm ? 'Fermer' : 'Ajouter'}</button>
        </div>
        {#if showSavedPlaceForm}
          <div class="saved-place-form">
            <label for="saved-place-name">Nom</label>
            <input id="saved-place-name" bind:value={savedPlaceName} placeholder="Maison, travail…" />
            <label for="saved-place-address">Adresse</label>
            <div class="search">
              <input
                id="saved-place-address"
                bind:value={savedPlaceAddress}
                on:input={searchSavedPlaceAddress}
                placeholder="Rue de la Loi 16, Bruxelles"
              />
              {#if savedPlaceResults.length}
                <ul transition:fade={{ duration: 120 }}>
                  {#each savedPlaceResults as result}
                    <li><button type="button" on:click={() => chooseSavedPlaceAddress(result)}>{result.label}</button></li>
                  {/each}
                </ul>
              {/if}
            </div>
            <label for="saved-place-icon">Icône</label>
            <select id="saved-place-icon" bind:value={savedPlaceIcon}>
              <option value="🏠">🏠 Maison</option>
              <option value="💼">💼 Travail</option>
              <option value="⭐">⭐ Favori</option>
              <option value="🛒">🛒 Courses</option>
              <option value="📍">📍 Lieu</option>
              <option value="🏥">🏥 Santé</option>
              <option value="⚡">⚡ Recharge</option>
            </select>
            <div class="saved-place-form-actions">
              <button type="button" class="offline-install" on:click={saveSavedPlace}>Enregistrer</button>
              <button
                type="button"
                class="offline-remove"
                on:click={() => {
                  showSavedPlaceForm = false;
                  savedPlaceResults = [];
                  cancelAddressSearch('saved-place');
                }}
              >Annuler</button>
            </div>
          </div>
        {/if}
        {#if savedPlaces.length}
          <ul class="saved-place-list">
            {#each savedPlaces as place (place.id)}
              <li>
                <span>{place.icon} <strong>{place.name}</strong><small>{place.label}</small></span>
                <button
                  type="button"
                  class="remove-saved-place"
                  aria-label={`Supprimer ${place.name}`}
                  on:click={() => removeSavedPlace(place.id)}
                >×</button>
              </li>
            {/each}
          </ul>
        {:else}
          <small class="saved-place-empty">Aucune destination enregistrée.</small>
        {/if}
      </section>
    {/if}

    {#if savedPlaces.length}
      <nav class="saved-place-shortcuts" aria-label="Destinations enregistrées">
        {#each savedPlaces as place (place.id)}
          <button type="button" on:click={() => useSavedPlace(place)} title={place.label}>
            <span aria-hidden="true">{place.icon}</span><strong>{place.name}</strong>
          </button>
        {/each}
      </nav>
    {/if}

      <div class="route-planner">
        <div class="place-field">
          <label for="origin-search">Départ</label>
          <div
            class="place-input-row origin-input-row"
            class:drop-target={draggedWaypointKey && draggedWaypointKey !== 'origin'}
            role="group"
            aria-label="Adresse de départ"
            on:dragover={(event) => event.preventDefault()}
            on:drop={(event) => dropWaypoint(event, 'origin')}
          >
            <button
              type="button"
              class="drag-handle endpoint-drag-handle"
              draggable="true"
              aria-label="Faire glisser le départ pour échanger son ordre"
              title="Glisser pour échanger avec un arrêt"
              on:dragstart={(event) => startDraggingWaypoint(event, 'origin')}
              on:dragend={() => {
                draggedStopId = null;
                draggedWaypointKey = null;
              }}
            >⠿</button>
            <div class="search">
              <input
                id="origin-search"
                bind:value={originSearchText}
                on:input={searchOrigin}
                placeholder="Rue de la Loi 16, Bruxelles"
                aria-label="Adresse de départ"
              />
              {#if originSearchResults.length}
                <ul transition:fade={{ duration: 120 }}>
                  {#each originSearchResults as result}
                    <li><button type="button" on:click={() => chooseOrigin(result)}>{result.label}</button></li>
                  {/each}
                </ul>
              {/if}
            </div>
            <button type="button" class="location-button" on:click={locate} aria-label="Utiliser ma position actuelle">
              Ma position
            </button>
          </div>
        </div>

        {#each stops as stop, index (stop.id)}
          <div
            class="stop-item"
            class:dragging={draggedStopId === stop.id}
            class:drop-target={draggedWaypointKey && draggedWaypointKey !== `stop:${stop.id}`}
            role="group"
            aria-label={`Arrêt ${index + 1}`}
            on:dragover={(event) => event.preventDefault()}
            on:drop={(event) => dropWaypoint(event, `stop:${stop.id}`)}
          >
            <button
              type="button"
              class="drag-handle"
              draggable="true"
              aria-label={`Faire glisser l’arrêt ${index + 1}`}
              title="Glisser pour réordonner"
              on:dragstart={(event) => startDraggingStop(event, stop.id)}
              on:dragend={() => {
                draggedStopId = null;
                draggedWaypointKey = null;
              }}
            >⠿</button>
            <div class="place-field">
              <label for={`stop-${stop.id}`}>Arrêt {index + 1}</label>
              <div class="search">
                <input
                  id={`stop-${stop.id}`}
                  value={stop.searchText}
                  on:input={(event) => searchStop(stop.id, event)}
                  placeholder="Rue de la Loi 16, Bruxelles"
                  aria-label={`Adresse de l’arrêt ${index + 1}`}
                />
                {#if stop.searchResults.length}
                  <ul transition:fade={{ duration: 120 }}>
                    {#each stop.searchResults as result}
                      <li><button type="button" on:click={() => chooseStopResult(stop.id, result)}>{result.label}</button></li>
                    {/each}
                  </ul>
                {/if}
              </div>
            </div>
            <div class="stop-controls">
              <button
                type="button"
                title={index === 0 ? 'Échanger avec le départ' : 'Monter cet arrêt'}
                aria-label={index === 0 ? 'Échanger l’arrêt avec le départ' : `Monter l’arrêt ${index + 1}`}
                on:click={() => moveStop(stop.id, -1)}
              >{index === 0 ? '⇄' : '↑'}</button>
              <button
                type="button"
                title={index === stops.length - 1 ? 'Échanger avec l’arrivée' : 'Descendre cet arrêt'}
                aria-label={index === stops.length - 1 ? 'Échanger l’arrêt avec l’arrivée' : `Descendre l’arrêt ${index + 1}`}
                on:click={() => moveStop(stop.id, 1)}
              >{index === stops.length - 1 ? '⇄' : '↓'}</button>
              <button
                type="button"
                class="remove-stop"
                aria-label={`Supprimer l’arrêt ${index + 1}`}
                on:click={() => removeStop(stop.id)}
              >×</button>
            </div>
          </div>
        {/each}

        <button
          type="button"
          class="add-stop"
          disabled={stops.length >= MAX_ROUTE_STOPS}
          on:click={addStop}
        >
          {stops.length >= MAX_ROUTE_STOPS ? 'Maximum de 18 arrêts atteint' : '+ Ajouter un arrêt'}
        </button>

        <div class="place-field">
          <label for="destination-search">Arrivée</label>
          <div
            class="destination-input-row"
            class:drop-target={draggedWaypointKey && draggedWaypointKey !== 'destination'}
            role="group"
            aria-label="Adresse d’arrivée"
            on:dragover={(event) => event.preventDefault()}
            on:drop={(event) => dropWaypoint(event, 'destination')}
          >
            <button
              type="button"
              class="drag-handle endpoint-drag-handle"
              draggable="true"
              aria-label="Faire glisser l’arrivée pour échanger son ordre"
              title="Glisser pour échanger avec un arrêt"
              on:dragstart={(event) => startDraggingWaypoint(event, 'destination')}
              on:dragend={() => {
                draggedStopId = null;
                draggedWaypointKey = null;
              }}
            >⠿</button>
            <div class="search">
              <input
                id="destination-search"
                bind:value={searchText}
                on:input={searchDestination}
                placeholder="Rue de la Loi 16, Bruxelles"
                aria-label="Adresse d’arrivée"
              />
              {#if searchResults.length}
                <ul>
                  {#each searchResults as result}
                    <li><button type="button" on:click={() => chooseSearchResult(result)}>{result.label}</button></li>
                  {/each}
                </ul>
              {/if}
            </div>
          </div>
        </div>
      </div>

    {#if !isNavigating && activeTab === 'vehicle'}
      <div class="vehicles">
        <div class="vehicle-row">
          <select bind:value={vehicleIndex} on:change={saveVehicles}>
            {#each vehicles as item, index}<option value={index}>{item.name}</option>{/each}
          </select>
          <button type="button" on:click={addVehicle}>Ajouter</button>
          <button
            type="button"
            class="delete-vehicle"
            disabled={vehicles.length <= 1}
            title={vehicles.length <= 1 ? 'Conservez au moins un véhicule' : `Supprimer ${vehicle.name}`}
            on:click={deleteVehicle}
          >Supprimer</button>
        </div>
        <label>Nom <input bind:value={vehicle.name} on:input={saveVehicles} /></label>
        <label>Motorisation
          <select bind:value={vehicle.motorization} on:change={saveVehicles}>
            <option value="combustion">Thermique</option><option value="electric">Électrique</option>
          </select>
        </label>
        {#if vehicle.motorization === 'electric'}
          <label>Consommation kWh/100 km <input type="number" min="0" step="0.1" bind:value={vehicle.consumption} on:input={saveVehicles} /></label>
          <label>Prix €/kWh <input type="number" min="0" step="0.01" bind:value={vehicle.energyPrice} on:input={saveVehicles} /></label>
        {:else}
          <label>Carburant
            <select bind:value={vehicle.fuelType} on:change={saveVehicles}>
              <option value="gasoline">Essence</option><option value="diesel">Diesel</option><option value="lpg">GPL</option>
            </select>
          </label>
          <label>Consommation L/100 km <input type="number" min="0" step="0.1" bind:value={vehicle.consumption} on:input={saveVehicles} /></label>
          <label>Prix €/L <input type="number" min="0" step="0.01" bind:value={vehicle.fuelPrice} on:input={saveVehicles} /></label>
        {/if}
        <label>Usure indicative €/km <input type="number" min="0" step="0.01" bind:value={vehicle.wearPerKm} on:input={saveVehicles} /></label>
      </div>
    {/if}

    {#if !isNavigating}
      <div class="travel-modes" role="group" aria-label="Mode de déplacement">
        <button
          type="button"
          class:active={travelMode === 'car'}
          aria-pressed={travelMode === 'car'}
          on:click={() => setTravelMode('car')}
        ><span aria-hidden="true">🚗</span> Voiture</button>
        <button
          type="button"
          class:active={travelMode === 'bicycle'}
          aria-pressed={travelMode === 'bicycle'}
          on:click={() => setTravelMode('bicycle')}
        ><span aria-hidden="true">🚲</span> Vélo</button>
        <button
          type="button"
          class:active={travelMode === 'pedestrian'}
          aria-pressed={travelMode === 'pedestrian'}
          on:click={() => setTravelMode('pedestrian')}
        ><span aria-hidden="true">🚶</span> À pied</button>
      </div>
      {#if travelMode === 'bicycle'}
        <div class="cycling-legend" aria-live="polite" transition:slide={{ duration: 180 }}>
          <span><i class="cycling-route-key"></i>RAVeL et itinéraires vélo près du trajet</span>
          <span><i class="cycling-path-key"></i>Pistes cyclables</span>
          <span><i class="priority-road-key"></i>Priorité de droite B17 (orange)</span>
          <small>{cyclingStatus || 'Le réseau cyclable est recherché dès le choix du vélo.'}</small>
          <small>Les RAVeL sont identifiés le long du trajet calculé; les pistes de la zone apparaissent dès le choix du vélo. Données OpenStreetMap parfois incomplètes.</small>
        </div>
      {/if}
    {/if}

    {#if !isNavigating && travelMode === 'car'}
      <div class="modes">
        <button type="button" class:active={mode === 'fast'} on:click={() => mode = 'fast'}>Rapide</button>
        <button type="button" class:active={mode === 'economical'} on:click={() => mode = 'economical'}>Économique</button>
        <button type="button" class:active={mode === 'beginner'} on:click={() => mode = 'beginner'}>Débutant</button>
      </div>
      {#if mode === 'beginner'}
        <label class="sensitivity">Sensibilité
          <select bind:value={sensitivity}><option value="light">Légère</option><option value="intermediate">Intermédiaire</option><option value="strong">Renforcée</option></select>
        </label>
      {/if}
    {/if}
    {#if !isNavigating}
      <div class="actions route-actions">
        <button
          type="button"
          class="primary"
          disabled={locatingForRoute}
          on:click={() => calculateRoutes({
            useCurrentPosition: originIsCurrentLocation ||
              (!origin && !originSearchText.trim()),
          })}
        >
          {locatingForRoute ? 'Localisation…' : 'Calculer'}
        </button>
      </div>
    {/if}

    {#if routes.length}
      <div class="routes" transition:slide={{ duration: 180 }}>
        {#each routes as route}
          <button type="button" class:selected={selectedRoute?.id === route.id} on:click={() => chooseRoute(route)}>
            <strong>{formatDuration(route.estimatedDuration ?? route.duration)} · {formatDistance(route.distance)}</strong>
            <span>{route.complexTurns} virage{route.complexTurns > 1 ? 's' : ''} à gauche complexe estimé{route.complexTurns > 1 ? 's' : ''}</span>
            {#if route.trafficDelaySeconds > 0}<span>Retard trafic estimé : {formatDuration(route.trafficDelaySeconds)}</span>{/if}
            {#if travelMode === 'car' && selectedRoute?.id === route.id}<span>{calculateTripCosts(route.distance, vehicle).total.toFixed(2)} € · {estimateCo2(route.distance, vehicle).toFixed(1)} kg CO₂</span>{/if}
          </button>
        {/each}
      </div>
      {#if vehicleCosts && travelMode === 'car'}
        <div class="cost">
          <span>Carburant/énergie <strong>{vehicleCosts.energyCost.toFixed(2)} €</strong></span>
          <span>Usure estimée <strong>{vehicleCosts.wearCost.toFixed(2)} €</strong></span>
          <span>Total <strong>{vehicleCosts.total.toFixed(2)} €</strong></span>
          <small>Estimations indicatives. Les émissions électriques varient selon le mix énergétique.</small>
        </div>
      {/if}
      {#if !isNavigating}<button type="button" class="start" on:click={startNavigation}>Démarrer la navigation</button>
      {:else}<button type="button" class="stop" on:click={stopNavigation}>Arrêter</button>{/if}
    {/if}
  </section>
  {/if}
</main>
