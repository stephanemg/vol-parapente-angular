# Système d'Authentification Administrateur

## Compte Admin par défaut

- **Email** : `stephane.mg@gmail.com`
- **Mot de passe initial** : `SpotAir2024!` (à changer immédiatement après la première connexion)

## Fonctionnalités

### Connexion Administrative

1. Cliquez sur le bouton **"Se connecter"** en haut à droite du site
2. Entrez l'email et le mot de passe administrateur
3. Une fois connecté, le bouton **"🔄 Synchro SpotAiR"** apparaît dans la barre d'outils

### Synchronisation SpotAiR

Le bouton **"🔄 Synchro SpotAiR"** permet de :
- Récupérer tous les sites parapente et treuil depuis l'API officielle SpotAiR
- Mettre à jour le fichier local `public/data/sites-parapente.json`
- **IMPORTANT** : Les corrections d'orientation locales sont **TOUJOURS conservées** et ne sont jamais écrasées

### Gestion du mot de passe

Le mot de passe est stocké dans `localStorage` sous la clé `vol_parapente_admin_session`.  
Il est hashé avec SHA-256 pour des raisons de sécurité.

#### Pour changer le mot de passe :

```javascript
// Dans la console du navigateur (F12) :
import('crypto').then(async ({ subtle }) => {
  const newPassword = 'VotreNouveauMotDePasse!';
  const encoder = new TextEncoder();
  const hashBuffer = await subtle.digest('SHA-256', encoder.encode(newPassword));
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  
  localStorage.setItem('vol_parapente_admin_password_hash', hashHex);
  console.log('Mot de passe mis à jour !');
});
```

## Sécurité

- ✅ Mot de passe hashé avec SHA-256
- ✅ Session avec expiration après 24 heures
- ✅ Pas de stockage en clair dans localStorage
- ⚠️ **Important** : Changez le mot de passe initial immédiatement !

## Notes techniques

- Le service `AuthService` gère toute l'authentification
- La session est persistée dans `localStorage` pour survivre aux rechargements de page
- Le signal `isAdmin$` permet la réactivité automatique dans les templates Angular