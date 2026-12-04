// Point d'entrée navigateur : démarre l'application Angular autonome.
import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

// Une erreur de démarrage est envoyée à la console au lieu d'être masquée.
bootstrapApplication(App, appConfig).catch((error: unknown) => console.error(error));
