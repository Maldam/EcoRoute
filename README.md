# EcoRoute

Prototype fonctionnel d’un GPS écologique et économique pour navigateur.

## Fonctionnalités incluses

- Géolocalisation avec consentement du navigateur.
- Recherche limitée à la Belgique via Photon.
- Destination sur la carte ou par adresse.
- Itinéraires alternatifs réels fournis par OSRM.
- Modes rapide, économique et débutant.
- Comptage indicatif des virages à gauche complexes.
- Recherche hors ligne visuelle limitée : la carte utilise le cache navigateur.
- Instructions vocales du navigateur.
- Détection indicative de sortie d’itinéraire.
- Carte orientée par défaut selon le cap GPS pendant la navigation, avec bouton Nord.
- Marqueur du véhicule en forme de flèche orientée selon sa direction.
- Plusieurs véhicules enregistrés dans le stockage local.
- Coûts carburant/énergie, usure et estimation CO₂.
- Interface responsive adaptée au smartphone.

## Technologies

- Svelte 5 et Vite : bundle léger et maintenance simple.
- Leaflet : cartographie raster légère, compatible avec les PWA et GitHub Pages.
- `@tomickigrzegorz/leaflet-rotate` : rotation de la carte et orientation véhicule.
- OpenStreetMap : fond de carte libre.
- Photon : recherche d’adresses, limité aux données Belgique dans l’interface.
- OSRM public : routage automobile réel pour le prototype.

## Limitations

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

## API utilisées

- Photon : `https://photon.komoot.io/api/`
- OSRM : `https://router.project-osrm.org/route/v1/driving/`
- OpenStreetMap : `https://tile.openstreetmap.org/{z}/{x}/{y}.png`

Consulter les conditions d’utilisation de chaque service avant publication.

## Confidentialité

EcoRoute ne crée pas de compte. Les véhicules sont enregistrés uniquement dans `localStorage` sur cet appareil. La position n’est pas historisée par l’application. Les fournisseurs de cartes, recherche et routage peuvent recevoir les coordonnées nécessaires à leurs requêtes.

## GitHub Pages

Le dépôt doit être nommé `EcoRoute`, puis GitHub Pages doit être configuré avec la source « GitHub Actions ».

1. Créer un dépôt GitHub nommé `EcoRoute`.
2. Pousser la branche `main`.
3. Dans **Settings > Pages**, choisir **GitHub Actions** comme source.
4. Une publication automatique démarrera à chaque modification de `main`.

L’application sera ensuite disponible à une adresse du type :

`https://UTILISATEUR.github.io/EcoRoute/`
