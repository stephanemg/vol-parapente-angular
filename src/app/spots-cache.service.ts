import { Injectable } from '@angular/core';
import { createStore, get, set, clear as clearStore } from 'idb-keyval';

/** Enveloppe stockée dans le cache : la valeur et l'heure de sa capture. */
export interface CachedSourceEntry<T> {
  /** Horodatage (ms) de la dernière réception correcte de cette réponse. */
  savedAt: number;
  value: T;
}

/**
 * Cache local des réponses publiques, conservé dans IndexedDB via idb-keyval.
 *
 * S'y archive la liste complète des stations météo OpenWindMap avec leurs
 * derniers relevés (données « en ce moment »). Les prévisions Open-Meteo n'y
 * passent jamais. Si une source devient indisponible, VolService relit ici la
 * dernière réponse valide reçue pour continuer à afficher les données connues.
 */
@Injectable({ providedIn: 'root' })
export class SpotsCacheService {
  /** Base et magasin IndexedDB dédiés au cache des données publiques. */
  private readonly sourceStore = createStore('vol-parapente', 'sources');

  /** Lit une valeur mise en cache ; null si absente, corrompue ou sans IndexedDB. */
  async read<T>(key: string): Promise<CachedSourceEntry<T> | null> {
    try {
      const entry = await get<CachedSourceEntry<T>>(key, this.sourceStore);
      if (entry === undefined || entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
        return null;
      }
      if (!Number.isFinite(entry.savedAt)) {
        return null;
      }
      return { savedAt: entry.savedAt, value: entry.value };
    } catch {
      // IndexedDB indisponible (mode privé, stockage refusé…) : pas de cache.
      return null;
    }
  }

  /** Mémorise une valeur avec son horodatage ; l'échec n'est jamais fatal. */
  async write<T>(key: string, value: T): Promise<void> {
    try {
      await set(key, { savedAt: Date.now(), value }, this.sourceStore);
    } catch {
      // Sans IndexedDB on continue simplement sans cache local.
    }
  }

  /** Vide tout le cache des sources ; utile pour repartir de zéro. */
  async clear(): Promise<void> {
    try {
      await clearStore(this.sourceStore);
    } catch {
      // Idem : le cache est un confort, jamais une dépendance bloquante.
    }
  }
}

