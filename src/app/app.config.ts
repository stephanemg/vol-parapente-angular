// La configuration regroupe les fournisseurs partagés de toute l'application.
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';

export const appConfig: ApplicationConfig = {
  providers: [
    // Les erreurs non interceptées sont écrites dans la console du navigateur.
    provideBrowserGlobalErrorListeners(),
    // HttpClient permet de charger les fichiers JSON locaux et d'appeler Open-Meteo.
    provideHttpClient(),
  ],
};
