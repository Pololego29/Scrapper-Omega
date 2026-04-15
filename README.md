# Scrapper-Omega

Outil de collecte et d'analyse des données techniques des montres Omega, composé d'une extension Chrome et de scripts Python.

---

## Fonctionnalités

- **Extension Chrome** : collecte les specs techniques directement depuis omegawatches.com pendant la navigation
- **Scraper Python** : extraction automatique via requêtes HTTP sur les fiches produit
- **Analyse CSV** : nettoyage et statistiques avec Pandas
- **Rapport HTML interactif** : tableau de comparaison, graphiques SVG, répartitions

---

## Structure du projet

```
Scrapper-Omega/
├── omega-extension/        # Extension Chrome (Manifest V3)
│   ├── manifest.json
│   ├── content.js          # Injection sur omegawatches.com
│   ├── background.js       # Service worker (stockage, queue)
│   ├── popup.html / popup.js  # Interface popup
│   └── icons/
├── Scrapper.py             # Scraper HTTP Python (une montre à la fois)
├── analyse_omega.py        # Nettoyage et analyse du CSV
├── tableau_omega.py        # Génération du rapport HTML interactif
└── omega_cleaned.csv       # Exemple de données nettoyées
```

---

## Extension Chrome

### Installation

1. Ouvrir Chrome et aller sur `chrome://extensions`
2. Activer le **mode développeur** (bouton en haut à droite)
3. Cliquer sur **"Charger l'extension non empaquetée"**
4. Sélectionner le dossier `omega-extension/`

### Utilisation

#### Collecter une montre (fiche produit)
1. Naviguer vers une fiche produit sur `omegawatches.com`
2. Cliquer sur l'icône de l'extension
3. Cliquer sur **"Collecter cette montre"**

#### Collecter depuis le catalogue
1. Sur une page catalogue, des badges de sélection apparaissent sur chaque carte
2. Cliquer sur les badges pour sélectionner les montres souhaitées
3. Utiliser la barre flottante en bas pour **"Collecter la sélection"**
4. L'extension visite chaque fiche automatiquement et collecte les données

#### Exporter les données
Depuis le popup :
- **Exporter CSV** — télécharge `omega_watches.csv`
- **Rapport** — ouvre un rapport HTML interactif dans un nouvel onglet

---

## Scripts Python

### Prérequis

```bash
pip install requests beautifulsoup4 pandas
```

### Scraper direct (`Scrapper.py`)

Extrait les données d'une fiche produit Omega via HTTP (sans navigateur).

```bash
python Scrapper.py
```

Modifiez la variable `url` dans `main()` pour cibler une autre montre. Génère un fichier `omega_one_product.csv`.

**Données extraites :** référence, collection, sous-collection, diamètre, épaisseur, entre-cornes, lug-to-lug, matériau boîtier, couleur cadran, verre, étanchéité, poids, calibre, type de mouvement, réserve de marche, image, URL.

### Analyse CSV (`analyse_omega.py`)

Nettoie et analyse un CSV exporté par l'extension.

```bash
python analyse_omega.py omega_watches.csv
```

- Détection automatique de l'encodage (UTF-8, CP1252, Latin-1)
- Suppression des artefacts HTML dans les noms de colonnes
- Extraction des valeurs numériques (gestion des formats français : `13,20 mm`, `8'800 €`)
- Affiche : catalogue, statistiques techniques, répartition par collection, pivot diamètre
- Exporte `omega_cleaned.csv`

### Rapport HTML (`tableau_omega.py`)

Génère un rapport HTML interactif et l'ouvre dans le navigateur.

```bash
python tableau_omega.py omega_watches.csv
```

Le rapport inclut :
- **KPI cards** : prix moyen, diamètre, épaisseur, réserve de marche
- **Tableau de comparaison** : specs en lignes, montres en colonnes, avec mini-barres proportionnelles
- **Statistiques détaillées** : moyenne, médiane, min, max, écart-type
- **Graphiques SVG** : barres horizontales avec ligne de moyenne
- **Répartitions** : par collection, sous-collection, type de mouvement
- **Filtre** et **tri** interactifs

---

## Données collectées

| Champ | Description |
|---|---|
| `collection` / `subcollection` | Ligne et sous-ligne Omega |
| `reference` / `breadcrumb_title` | Référence commerciale |
| `price` | Prix en euros |
| `Diamètre du boîtier` | Diamètre en mm |
| `Épaisseur` | Épaisseur en mm |
| `Entre-corne` | Entre-cornes en mm |
| `Hauteur corne à corne` | Lug-to-lug en mm |
| `Boîtier` | Matériau du boîtier |
| `Couleur du cadran` | Couleur du cadran |
| `Verre` | Type de verre |
| `Étanchéité` | Résistance à l'eau en bars |
| `Calibre` | Référence du calibre |
| `Type de mouvement` | Automatique / Manuel / Quartz |
| `Réserve de marche` | En heures |
| `url` | URL de la fiche produit |
| `scraped_at` | Horodatage de la collecte |

---

## Permissions de l'extension

| Permission | Usage |
|---|---|
| `storage` | Stockage des montres collectées |
| `activeTab` | Lecture de la page active |
| `host_permissions: omegawatches.com` | Injection du script de collecte |
