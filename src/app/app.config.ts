// La configuration regroupe les fournisseurs partagés de toute l'application.
import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';

export const appConfig: ApplicationConfig = {
  providers: [
    // Les erreurs non interceptées sont écrites dans la console du navigateur.
    provideBrowserGlobalErrorListeners(),
  ],
};
