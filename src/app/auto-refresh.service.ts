import { Injectable, signal } from '@angular/core';

/** Callback appelé quand le site doit actualiser silencieusement ses données. */
export type AutoRefreshCallback = () => void;

/**
 * Garde les informations affichées fraîches tant que le site est ouvert.
 *
 * Tant que la page est visible, une vérification a lieu chaque minute : si la
 * dernière lecture réussie est trop ancienne (plus d'une heure) ou date d'un
 * autre jour calendaire (« aujourd'hui » des prévisions serait alors erroné),
 * le callback enregistré déclenche un actualisation silencieuse.
 *
 * Performance : les vérifications sont de simples comparaisons d'horodatages ;
 * aucun rafraîchissement n'a lieu sur un onglet masqué (les minuteurs y sont de
 * toute façon bridés par les navigateurs) et les tentatives infructueuses sont
 * espacées d'au moins `retryDelayMs` pour ne pas saturer les API réseau.
 */
@Injectable({ providedIn: 'root' })
export class AutoRefreshService {
  /** Ancienneté maximale des données avant de les considérer périmées (1 h). */
  readonly maxAgeMs = 3_600_000;

  /** Intervalle minimal entre deux tentatives d'actualisation automatique. */
  private readonly retryDelayMs = 5 * 60_000;

  /** Intervalle entre deux vérifications de fraîcheur, page visible. */
  private readonly checkIntervalMs = 60_000;

  /** Horodatage (ms) de la dernière lecture réussie ; null avant la première. */
  readonly lastUpdateAt = signal<number | null>(null);

  private callback: AutoRefreshCallback | null = null;

  private timerId: ReturnType<typeof setInterval> | null = null;

  private lastAttemptAt = 0;

  /** Relance une vérification dès que l'onglet redevient visible. */
  private readonly onVisibilityChange = (): void => {
    if (!document.hidden) {
      this.refreshIfNeeded();
    }
  };

  /**
   * Enregistre le callback d'actualisation silencieuse et démarre la
   * surveillance de la fraîcheur des données.
   */
  setCallback(callback: AutoRefreshCallback): void {
    this.callback = callback;

    if (this.timerId === null) {
      document.addEventListener('visibilitychange', this.onVisibilityChange);
      this.timerId = setInterval(() => this.refreshIfNeeded(), this.checkIntervalMs);
    }
  }

  /** Arrête la surveillance : plus de vérification ni d'actualisation auto. */
  clearCallback(): void {
    this.callback = null;

    if (this.timerId !== null) {
      clearInterval(this.timerId);
      this.timerId = null;
    }

    document.removeEventListener('visibilitychange', this.onVisibilityChange);
  }

  /** Marque une lecture réussie des données et relance le compte à rebours. */
  markUpdated(): void {
    this.lastUpdateAt.set(Date.now());
  }

  /**
   * Vérifie la fraîcheur des données et déclenche l'actualisation si besoin.
   * Retourne true quand le callback a été appelé.
   */
  refreshIfNeeded(): boolean {
    if (this.callback === null || document.hidden) {
      return false;
    }

    const now = Date.now();

    // Espacement des tentatives : évite de relancer un chargement complet
    // chaque minute quand une actualisation vient d'échouer.
    if (now - this.lastAttemptAt < this.retryDelayMs) {
      return false;
    }

    const lastUpdate = this.lastUpdateAt();

    // Sans première lecture réussie, ou données trop anciennes, ou encore
    // datant d'un autre jour calendaire : il faut rafraîchir.
    const stale =
      lastUpdate === null || now - lastUpdate >= this.maxAgeMs || !this.isSameDay(lastUpdate, now);

    if (!stale) {
      return false;
    }

    this.lastAttemptAt = now;
    this.callback();

    return true;
  }

  /** Vrai quand les deux horodatages tombent le même jour calendaire local. */
  private isSameDay(first: number, second: number): boolean {
    const a = new Date(first);
    const b = new Date(second);

    return (
      a.getFullYear() === b.getFullYear() &&
      a.getMonth() === b.getMonth() &&
      a.getDate() === b.getDate()
    );
  }
}
