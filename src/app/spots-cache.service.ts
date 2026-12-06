import { Injectable } from '@angular/core';
import { createStore, get, set, clear as clearStore } from 'idb-keyval';

/** Enveloppe stockée dans le cache : la valeur et l'heure de sa capture. */
export interface CachedSpotAirEntry<T> {
  /** Horodatage (ms) de la dernière réception correcte de cette réponse. */
  savedAt: number;
  value: T;
}

/**
 * Cache local des réponses SpotAiR, conservé dans IndexedDB via idb-keyval.
 *
 * Seules les données « sites » de l'API SpotAiR y sont archivées : clés API
 * publiques, liste des spots et balises. Les prévisions Open-Meteo n'y passent
 * jamais. Si le site SpotAiR devient indisponible, VolService relit ici la
 * dernière réponse valide reçue pour continuer à afficher les sites connus.
 */
@Injectable({ providedIn: 'root' })
export class SpotsCacheService {
  /** Base et magasin IndexedDB dédiés au cache SpotAiR de l'application. */
  private readonly spotAirStore = createStore('vol-parapente', 'spotair');

  /** Lit une valeur mise en cache ; null si absente, corrompue ou sans IndexedDB. */
  async read<T>(key: string): Promise<CachedSpotAirEntry<T> | null> {
    try {
      const entry = await get<CachedSpotAirEntry<T>>(key, this.spotAirStore);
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
      await set(key, { savedAt: Date.now(), value }, this.spotAirStore);
    } catch {
      // Sans IndexedDB on continue simplement sans cache local.
    }
  }

  /** Vide tout le cache SpotAiR ; utile pour repartir de zéro. */
  async clear(): Promise<void> {
    try {
      await clearStore(this.spotAirStore);
    } catch {
      // Idem : le cache est un confort, jamais une dépendance bloquante.
    }
  }
}
