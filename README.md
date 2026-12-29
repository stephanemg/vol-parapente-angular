# Vols parapente — Angular 21

Cette application est la conversion Angular de `../vol_parapente.html`.
Le script `../vol_parapente.py` et la page HTML d'origine ne sont pas modifiés.
Les commentaires du code sont en français pour servir de support
d'apprentissage.

## 1. Prérequis

Angular 21 prend en charge Node.js 20.19+, 22.12+ ou 24.x. Node.js 24 est
conseillé pour ce projet.

Pour vérifier les versions installées dans un terminal :

```powershell
node --version
npm --version
```

## 2. Installer et lancer en local

Ouvrir un terminal dans le dossier `vol-parapente-angular`, puis exécuter :

```powershell
npm install
npm start
```

Ouvrir ensuite `http://localhost:4200/` dans le navigateur. `Ctrl+C` arrête le
serveur local.

## 3. Comprendre les fichiers principaux

- `src/main.ts` démarre l'application Angular dans le navigateur.
- `src/app/app.ts` contient l'état de l'écran et les actions du formulaire.
- `src/app/app.html` décrit l'interface avec les blocs Angular `@if` et `@for`.
- `src/app/app.css` contient la mise en page des cartes et des sites.
- `src/app/cookie.service.ts` conserve le consentement aux cookies et, avec lui,
  la ville de référence mémorisée.
- `src/app/vol.models.ts` documente la forme des données TypeScript.
- `src/app/vol.service.ts` traduit les appels SpotAiR/Open-Meteo et applique
  les règles de calcul du rapport.
- `src/app/app.spec.ts` contient les tests automatiques de règles essentielles.
- `src/styles.css` définit le thème général clair/sombre et la mise en page
  mobile.

Les services Angular sont créés par injection (`inject(VolService)`). Le
composant utilise des signaux (`signal`) pour notifier Angular quand une valeur
de l'écran change. Les champs `@Input` du HTML envoient leurs événements vers
les méthodes `onRadiusInput` et `onDaysChange`.

## 4. Vérifications avant publication

```powershell
npm test -- --watch=false
npm run build
```

Les fichiers prêts à publier sont créés dans `dist/vol-parapente-angular/`.
Le sous-dossier `browser` contient normalement le site statique.

## 5. Publication privée

Une compilation Angular est un site statique. **Un dépôt privé ou une URL
difficile à deviner ne rend pas à lui seul le site privé** : il faut activer une
authentification ou un contrôle d'accès fourni par l'hébergeur.

Avant de publier, choisir un hébergeur gratuit qui permet de protéger
effectivement le site et vérifier ses limites de confidentialité. Ne jamais
mettre un mot de passe, un jeton personnel ou une clé privée dans les fichiers
`src/` : tout code livré au navigateur peut être lu par les visiteurs autorisés
et non autorisés.

SpotAiR publie actuellement ses clés API dans son script de démarrage; comme
dans la version HTML, l'application lit ces clés publiques à l'exécution et ne
stocke aucun secret. Les prévisions proviennent de l'API gratuite
Open-Meteo (endpoint Météo-France, modèles ARPEGE + AROME). L'accès aux deux services demande une connexion Internet et dépend
de leurs règles CORS et disponibilités.

Après le choix de l'hébergeur, adapter sa configuration et son contrôle d'accès
à celui-ci avant de partager le lien. Une prévisualisation locale n'est pas une
protection d'accès.
