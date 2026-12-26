# Script de Récupération des Sites SpotAiR

## Vue d'ensemble

Le script `fetch-spotair-sites.js` permet de récupérer tous les sites de parapente et de treuil depuis l'API officielle SpotAiR. Les données sont stockées dans des fichiers JSON statiques, compatibles avec GitHub Pages.

## Utilisation

### Récupérer tous les sites

```bash
node fetch-spotair-sites.js
```

Le script va :
1. Télécharger la liste des sites parapente depuis `https://spotair.net/api/spots`
2. Télécharger la liste des sites treuil (winch) depuis la même API
3. Sauvegarder les données dans :
   - `public/data/sites-parapente.json` (~965 KB, ~7481 sites)
   - `public/data/sites-treuil.json` (~28 KB, ~201 sites)

### Synchronisation depuis l'application (admin uniquement)

Une fois connecté en tant qu'administrateur (email : `stephane.mg@gmail.com`), le bouton **"🔄 Synchro SpotAiR"** apparaît dans l'en-tête du site.

**IMPORTANT** : La synchronisation **préserve toujours les corrections d'orientation locales**. Les orientations corrigées manuellement ne sont jamais écrasées lors d'une synchronisation.

## Structure des données

### Format JSON

```json
{
  "sites": [
    {
      "id": "spot-123",
      "name": "Nom du site",
      "latitude": 45.123,
      "longitude": 5.678,
      "elevation": 1200,
      "orientation": [
        {"label": "Sud-Est", "degrees": 135}
      ],
      "type": "parapente" | "treuil",
      "country": "FR",
      "region": "Rhône-Alpes"
    }
  ],
  "lastUpdated": "2024-01-15T10:30:00Z",
  "count": 7481
}
```

### Champs conservés

- **id** : Identifiant unique SpotAiR
- **name** : Nom du site
- **latitude/longitude** : Coordonnées GPS (WGS84)
- **elevation** : Altitude en mètres
- **orientation** : Liste des orientations favorites avec leur angle en degrés
- **type** : `parapente` ou `treuil`
- **country** : Code pays ISO 3166-1 alpha-2
- **region** : Région administrative

## Compatibilité GitHub Pages

Les fichiers JSON sont placés dans `public/data/` pour être copiés automatiquement dans le dossier `dist/` lors du build Angular. Ils sont ensuite servis statiquement par GitHub Pages.

### URLs d'accès

En production (GitHub Pages) :
- `https://votre-domaine.github.io/vol-parapente/data/sites-parapente.json`
- `https://votre-domaine.github.io/vol-parapente/data/sites-treuil.json`

En local (après `ng serve`) :
- `http://localhost:4200/data/sites-parapente.json`
- `http://localhost:4200/data/sites-treuil.json`

## Gestion des orientations corrigées

### Principe

L'application permet de corriger manuellement les orientations des sites lorsque celles de SpotAiR sont incorrectes. Ces corrections sont stockées dans `localStorage` sous la clé `vol-parapente-orientation-overrides`.

### Préservation lors de la synchronisation

Le script et le service de synchronisation :
1. **Lisent** les overrides locaux depuis `localStorage`
2. **Appliquent** ces overrides par-dessus les données SpotAiR
3. **N'écrasent jamais** les corrections locales

### Exemple de structure d'override

```json
{
  "spot-123": {
    "orientation": [
      {"label": "Sud", "degrees": 180}
    ],
    "correctedAt": "2024-01-15T10:30:00Z"
  }
}
```

## Maintenance

### Fréquence recommandée

- **Mise à jour automatique** : Tous les 30 jours (via GitHub Actions, si configuré)
- **Mise à jour manuelle** : Via le bouton admin dans l'interface

### Vérification des données

Après chaque synchronisation, vérifiez :
1. Le nombre de sites récupérés (`count` dans le JSON)
2. La présence des corrections d'orientation locales
3. L'intégrité des coordonnées GPS

## Dépannage

### Erreur CORS

Si vous rencontrez une erreur CORS lors de la synchronisation depuis le navigateur, utilisez le script Node.js en local et uploadez manuellement les fichiers JSON.

### Sites manquants

Certains sites peuvent ne pas avoir d'orientation définie. Dans ce cas, le champ `orientation` sera un tableau vide `[]`.

### Performance

Le fichier `sites-parapente.json` fait environ 1 MB. Pour améliorer les performances :
- Utilisez la compression gzip (activée automatiquement par GitHub Pages)
- Implémentez un cache côté client avec une expiration de 24h