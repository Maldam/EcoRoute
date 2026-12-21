# EcoRoute

Prototype fonctionnel d’un GPS écologique et économique pour navigateur.

## Fonctionnalités incluses

- Géolocalisation avec consentement du navigateur.
- Recherche limitée à la Belgique via Photon.
- Destination sur la carte ou par adresse.
- Itinéraires alternatifs réels fournis par OSRM.
- Modes rapide, économique et débutant.
- Comptage indicatif des virages à gauche complexes.
- Navigation hors ligne en préparation : routage Valhalla WebAssembly, carte vectorielle PMTiles, téléchargement et stockage local.
- Itinéraires en ligne tenant compte du trafic TomTom, incidents affichés en rouge et incidents récents conservés localement pour consultation hors ligne.
- Actualisation de l’itinéraire toutes les cinq minutes pendant la navigation connectée ; actualisation immédiate au retour d’Internet.
- Instructions vocales du navigateur.
- Détection indicative de sortie d’itinéraire.
- Carte orientée par défaut selon le cap GPS pendant la navigation, avec bouton Nord.
- Marqueur du véhicule en forme de flèche orientée selon sa direction.
- Plusieurs véhicules enregistrés dans le stockage local.
- Coûts carburant/énergie, usure et estimation CO₂.
- Interface responsive adaptée au smartphone.

## Technologies

- Svelte 5 et Vite : bundle léger et maintenance simple.
- Leaflet et Protomaps Leaflet : carte web, avec fond raster en ligne et fond vectoriel PMTiles hors ligne.
- `@tomickigrzegorz/leaflet-rotate` : rotation de la carte et orientation véhicule.
- OpenStreetMap : données cartographiques libres, attribuées selon l’ODbL.
- PMTiles : archive cartographique vectorielle consultable localement depuis OPFS.
- Photon : recherche d’adresses, limité aux données Belgique dans l’interface.
- OSRM public : routage automobile réel pour le prototype.
- TomTom Routing API : calcul d’itinéraires avec trafic en temps réel ; TomTom Traffic Incidents API : accidents, embouteillages, fermetures et travaux en Belgique.
- Valhalla WebAssembly : moteur automobile hors ligne avec données stockées dans OPFS.

## Limitations

Le paquet Belgique doit être généré depuis **Actions > Build Belgium offline routing pack**. Le workflow publie les archives et les copie dans GitHub Pages pour permettre leur téléchargement depuis le navigateur sans problème CORS. La limite de sécurité actuelle du site déployé est de 900 Mo ; si les données dépassent cette taille, il faudra les héberger sur un stockage compatible CORS avant publication. La recherche d’adresse nécessite toujours une connexion. L’application native Android/iOS n’est pas encore empaquetée.

Le service OSRM public est adapté au développement, pas à un usage de production : ses conditions d’utilisation, sa charge, sa disponibilité et ses données doivent être vérifiées. Les routes débutantes sont une estimation sur les alternatives OSRM ; elles ne forment pas actuellement un moteur routier pénalisé côté serveur. Les alertes de priorité de droite ne sont pas encore affichées comme certaines : elles nécessitent une source OSM structurée, les règles nationales et une analyse de signalisation vérifiée.

Les coûts et les émissions sont indicatifs. L’estimation de l’usure est définie par l’utilisateur. L’estimation électrique dépend du mix énergétique réel.

## Installation

Prérequis : Node.js 20 ou récent.

```powershell
npm install
npm run dev
```

Ouvrir l’adresse indiquée par Vite, généralement `http://localhost:5173`.

Tests et compilation :

```powershell
npm test
npm run build
npm run preview
```

La géolocalisation peut exiger HTTPS ou `localhost`.

### Activer le trafic TomTom

Créer une clé TomTom qui autorise les API Routing et Traffic Incidents, puis :

- en local, la définir dans `.env.local` sous la forme `VITE_TOMTOM_API_KEY=...`;
- pour GitHub Pages, ajouter un secret Actions `TOMTOM_API_KEY` dans **Settings > Secrets and variables > Actions**.

Une clé utilisée dans une application web est visible dans les requêtes du navigateur : elle ne doit pas être considérée comme un secret. Restreignez-la au domaine GitHub Pages d’EcoRoute et surveillez les quotas et conditions d’utilisation TomTom. Sans clé, le routage existant reste disponible, mais il n’intègre pas le trafic.

Pendant la navigation, le calcul avec trafic est actualisé toutes les cinq minutes dès qu’Internet est disponible (Wi-Fi ou données mobiles). Les incidents sont téléchargés au début d’un calcul et au retour du réseau ; ils sont conservés dans le stockage local. Lors d’un calcul hors ligne, EcoRoute demande si les incidents enregistrés, avec leur ancienneté, doivent être affichés. Hors ligne, le moteur Valhalla ne peut pas recalculer une route en fonction de ces incidents : ils sont affichés en rouge à titre indicatif, tandis que le choix d’un itinéraire tenant compte du trafic nécessite TomTom et une connexion.

## API utilisées

- Photon : `https://photon.komoot.io/api/`
- OSRM : `https://router.project-osrm.org/route/v1/driving/`
- TomTom Routing API : `https://api.tomtom.com/routing/1/calculateRoute/`
- TomTom Traffic Incidents API : `https://api.tomtom.com/traffic/services/5/incidentDetails`
- Esri World Street Map : `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}`
- Geofabrik : extrait OSM Belgique utilisé pour construire les données hors ligne.

Consulter les conditions d’utilisation de chaque service avant publication.

## Confidentialité

EcoRoute ne crée pas de compte. Les véhicules et les dernières données de circulation sont enregistrés uniquement dans `localStorage` sur cet appareil. La position n’est pas historisée par l’application. Les paquets de carte et de routage téléchargés sont conservés dans le stockage local OPFS ; ils peuvent être supprimés depuis l’interface. Les fournisseurs de cartes, recherche, routage et trafic en ligne peuvent recevoir les coordonnées nécessaires à leurs requêtes.

## GitHub Pages

Le dépôt doit être nommé `EcoRoute`, puis GitHub Pages doit être configuré avec la source « GitHub Actions ».

1. Créer un dépôt GitHub nommé `EcoRoute`.
2. Pousser la branche `main`.
3. Dans **Settings > Pages**, choisir **GitHub Actions** comme source.
4. Une publication automatique démarrera à chaque modification de `main`.

L’application sera ensuite disponible à une adresse du type :

`https://UTILISATEUR.github.io/EcoRoute/`
