/**
 * Fichier de préparation des tests vitest (option « setupFiles » d'angular.json).
 *
 * jsdom ne fournit pas d'IndexedDB ; on installe donc fake-indexeddb pour que
 * le cache SpotAiR (idb-keyval) fonctionne dans les tests comme en navigateur.
 */
import { IDBFactory } from 'fake-indexeddb';

if (!globalThis.indexedDB) {
  globalThis.indexedDB = new IDBFactory();
}
