import { vi, type Mock } from 'vitest';
import { AutoRefreshCallback, AutoRefreshService } from './auto-refresh.service';

/**
 * L'actualisation automatique doit garder les informations affichées fraîches sans
 * coût : des vérifications légères, aucun appel réseau sur un onglet masqué et les
 * tentatives infructueuses espacées pour ne pas saturer les API.
 */
describe('AutoRefreshService', () => {
  let service: AutoRefreshService;
  /** Callback d'actualisation factice comptabilisé par le spy. */
  let callback: Mock<AutoRefreshCallback>;

  /** Fonction de vérification périodique capturée au lieu d'être réellement programmée. */
  let intervalTick: (() => void) | null = null;

  beforeEach(() => {
    // Le service n'a aucune dépendance injectée : instance directe pour l'isoler des autres tests.
    service = new AutoRefreshService();
    callback = vi.fn<AutoRefreshCallback>();

    intervalTick = null;
    // Les minuteurs réels sont capturés : chaque test déclenche lui-même la vérification périodique.
    vi.spyOn(globalThis, 'setInterval').mockImplementation(((handler: () => void) => {
      intervalTick = handler;
      return 1;
    }) as unknown as typeof setInterval);
    // Horloge pilotable : les seuils (1 h, changement de jour calendaire) sont testés sans attendre.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 29, 12, 0));
  });

  afterEach(() => {
    service.clearCallback();
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('ne déclenche rien tant que la dernière lecture est récente', () => {
    service.setCallback(callback);
    service.markUpdated();

    expect(service.refreshIfNeeded()).toBe(false);
    expect(callback).not.toHaveBeenCalled();
  });

  it('déclenche une actualisation quand la dernière lecture dépasse une heure', () => {
    service.setCallback(callback);
    service.markUpdated();

    // Une heure et une seconde plus tard : les données sont périmées.
    vi.setSystemTime(new Date(2026, 11, 29, 13, 0, 1));
    expect(service.refreshIfNeeded()).toBe(true);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('déclenche au changement de jour calendaire même avant une heure', () => {
    service.setCallback(callback);
    vi.setSystemTime(new Date(2026, 11, 29, 23, 30));
    service.markUpdated();

    // 45 minutes plus tard : moins d'une heure, mais déjà « demain » — les
    // prévisions « aujourd'hui » affichées seraient alors erronées.
    vi.setSystemTime(new Date(2026, 11, 30, 0, 15));
    expect(service.refreshIfNeeded()).toBe(true);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('laisse au moins 5 minutes entre deux tentatives infructueuses', () => {
    service.setCallback(callback);
    // Sans première lecture réussie, les données sont considérées périmées.
    expect(service.refreshIfNeeded()).toBe(true);

    vi.setSystemTime(new Date(2026, 11, 29, 12, 4)); // 4 minutes plus tard.
    expect(service.refreshIfNeeded()).toBe(false); // trop tôt : on épargne les API réseau.

    vi.setSystemTime(new Date(2026, 11, 29, 12, 5, 1)); // 5 minutes et 1 seconde plus tard.
    expect(service.refreshIfNeeded()).toBe(true);
  });

  it("ne déclenche rien quand l'onglet est masqué", () => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    service.setCallback(callback);
    vi.setSystemTime(new Date(2026, 11, 30, 9, 0)); // dernières données d'hier.

    expect(service.refreshIfNeeded()).toBe(false);
    expect(callback).not.toHaveBeenCalled();
  });

  it("relance une vérification quand l'onglet redevient visible", () => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    service.setCallback(callback);
    vi.setSystemTime(new Date(2026, 11, 30, 9, 0)); // dernières données d'hier.

    document.dispatchEvent(new Event('visibilitychange'));
    expect(callback).not.toHaveBeenCalled(); // l'onglet reste masqué.

    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(callback).toHaveBeenCalledTimes(1); // visible : rattrapage immédiat.
  });

  it('vérifie la fraîcheur chaque minute tant que la page est ouverte', () => {
    service.setCallback(callback);
    // La surveillance périodique est bien branchée (intervalle capturé par le spy).
    expect(intervalTick).not.toBeNull();

    intervalTick!(); // 1re vérification : sans lecture réussie, les données sont périmées.
    expect(callback).toHaveBeenCalledTimes(1);

    intervalTick!(); // immédiatement après : l'espacement des tentatives est respecté.
    expect(callback).toHaveBeenCalledTimes(1);

    service.markUpdated(); // lecture réussie : plus rien à faire.
    vi.setSystemTime(new Date(2026, 11, 29, 12, 7)); // après l'espacement minimal de 5 minutes.
    intervalTick!();
    expect(callback).toHaveBeenCalledTimes(1);

    vi.setSystemTime(new Date(2026, 11, 29, 13, 8)); // plus d'une heure : rattrapage.
    intervalTick!();
    expect(callback).toHaveBeenCalledTimes(2);
  });

  it('arrête la surveillance quand le composant se détruit', () => {
    service.setCallback(callback);
    service.clearCallback();

    vi.setSystemTime(new Date(2026, 11, 30, 9, 0)); // dernières données d'hier.
    expect(service.refreshIfNeeded()).toBe(false);

    intervalTick!(); // même déclenché à la main : plus aucun callback enregistré.
    expect(callback).not.toHaveBeenCalled();
  });
});
