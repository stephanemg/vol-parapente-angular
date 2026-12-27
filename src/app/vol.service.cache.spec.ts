import { vi } from 'vitest';
import { SpotsCacheService } from './spots-cache.service';
import { VolService } from './vol.service';

/**
 * Stabilité du repli sur le cache local quand le site SpotAiR est indisponible.
 *
 * Les clés publiques et les balises — seules données encore fetchées depuis SpotAiR
 * dans loadReport — doivent rester affichées à partir de la dernière réponse reçue
 * correctement. Les sites parapente proviennent du fichier local
 * public/data/sites-parapente.json, hébergé par l'application elle-même : quand
 * SpotAiR est indisponible, ce fichier reste accessible. Les prévisions Open-Meteo
 * restent toujours en direct et ne sont jamais servies depuis ce cache.
 */

const bootdataResponse = `var apiKeys=${JSON.stringify({ spots: 'cles-spots-test', balises: 'cles-balises-test' })};`;

/** Contenu du fichier local public/data/sites-parapente.json (site près de Nantes). */
const localSites = {
  sites: [
    { id: 12345, nom: 'Chaudefonds', lat: 47.56, lon: -1.55, type: 1, orientations: 1, defavo: null, niveau: '' },
  ],
};

/** Balise SpotAiR fraîche près du site, relevé d'il y a dix minutes. */
function beaconsResponse(): string {
  const dateReleve = Math.floor(Date.now() / 1000) - 600;
  return JSON.stringify({
    code: '200',
    msg: '',
    data: [
      {
        latitude: 47.56,
        longitude: -1.55,
        nom: 'Balise test',
        active: true,
        releves: [{ date_releve: dateReleve, vmoy: 15, direction: 0, vmax: 20 }],
      },
    ],
  });
}

/** Vent constant et volable : 15 km/h de nord, rafales à 20. */
const openMeteoResponse = JSON.stringify({
  current: { time: '2026-07-15T10:30', wind_speed_10m: 15, wind_direction_10m: 0, wind_gusts_10m: 20 },
  hourly: {
    time: ['2026-07-15T10:00', '2026-07-15T11:00'],
    wind_speed_10m: [15, 15],
    wind_direction_10m: [0, 0],
    wind_gusts_10m: [20, 20],
  },
});

/** Réponse de type Response minimale (le service n'utilise que .ok et .text()). */
function jsonResponse(body: string): { ok: boolean; text: () => Promise<string> } {
  return { ok: true, text: () => Promise.resolve(body) };
}

/** Réponse de type Response minimale pour le fichier local (.json() y est utilisé). */
function localSitesResponse(): { ok: boolean; json: () => Promise<{ sites: unknown[] }> } {
  return { ok: true, json: () => Promise.resolve(localSites) };
}

/** Réseau nominal : SpotAiR (clés + balises), fichier local et Open-Meteo répondent. */
function stubNominalNetwork(): void {
  vi.stubGlobal('fetch', (input: unknown) => {
    const url = String(input);
    if (url.includes('bootdata')) return Promise.resolve(jsonResponse(bootdataResponse));
    if (url.includes('releves-get')) return Promise.resolve(jsonResponse(beaconsResponse()));
    if (url.includes('data/sites-parapente.json')) return Promise.resolve(localSitesResponse());
    return Promise.resolve(jsonResponse(openMeteoResponse));
  });
}

describe('VolService — repli sur le cache local des données SpotAiR', () => {
  let service: VolService;
  let cache: SpotsCacheService;

  beforeEach(async () => {
    // IndexedDB simulé partagé par fichier de test : on repart toujours d'un cache vide.
    cache = new SpotsCacheService();
    await cache.clear();
    service = new VolService(cache);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('archive les réponses SpotAiR lors d’une réception correcte', async () => {
    stubNominalNetwork();

    await service.loadReport(150, 3);

    expect(await cache.read<string>('spotair/keys')).not.toBeNull();
    // La valeur cachée est le tableau brut SpotAiR, déjà parsé par spotAirPost.
    // getBeacons reçoit radiusKm + 10 : le rayon est donc « r160 », aux coordonnées de Nantes.
    const nantes = '47.218|-1.554';
    const beacons = await cache.read<unknown[]>(`spotair/beacons/${nantes}|r160`);
    expect(JSON.stringify(beacons?.value ?? '')).toContain('Balise test');
  });

  it('continue d’afficher les sites connus quand SpotAiR est hors-ligne', async () => {
    // 1) Une première visite, réseau nominal, remplit le cache local.
    stubNominalNetwork();
    await service.loadReport(150, 3);

    // 2) SpotAiR devient injoignable ; Open-Meteo et le fichier de sites local,
    // hébergé par l'application elle-même, restent disponibles.
    vi.stubGlobal('fetch', (input: unknown) => {
      const url = String(input);
      if (url.includes('data/sites-parapente.json')) return Promise.resolve(localSitesResponse());
      if (url.includes('open-meteo.com')) return Promise.resolve(jsonResponse(openMeteoResponse));
      return Promise.reject(new TypeError(`fetch failed : ${url}`));
    });

    const report = await service.loadReport(150, 3);

    expect(report.isEmpty).toBe(false);
    expect(report.spots.map((spot) => spot.nom)).toContain('Chaudefonds');
    // Les prévisions restent en direct : le site est évalué et volable (vent de N).
    const result = report.results.find((candidate) => candidate.spot.nom === 'Chaudefonds');
    expect(result?.flyable).toBe(true);
    // L’utilisateur est informé du repli sur les données locales.
    expect(report.errors.some((error) => error.includes('repli sur le cache local'))).toBe(true);
  }, 60_000);

  it('propage l’erreur quand SpotAiR échoue et que le cache est vide', async () => {
    vi.stubGlobal('fetch', (input: unknown) => Promise.reject(new TypeError(`fetch failed : ${String(input)}`)));

    await expect(service.loadReport(150, 3)).rejects.toThrow(/échec HTTP/);
  }, 60_000);

  it('garde les balises du cache quand seule leur requête SpotAiR échoue', async () => {
    // Une première visite complète remplit le cache (réseau nominal).
    stubNominalNetwork();
    await service.loadReport(150, 3);

    // Seule la requête des balises devient injoignable ; clés et fichier local répondent.
    vi.stubGlobal('fetch', (input: unknown) => {
      const url = String(input);
      if (url.includes('releves-get')) return Promise.reject(new TypeError(`fetch failed : ${url}`));
      if (url.includes('bootdata')) return Promise.resolve(jsonResponse(bootdataResponse));
      if (url.includes('data/sites-parapente.json')) return Promise.resolve(localSitesResponse());
      return Promise.resolve(jsonResponse(openMeteoResponse));
    });

    const report = await service.loadReport(150, 3);

    expect(report.spots.map((spot) => spot.nom)).toContain('Chaudefonds');
    // Les balises proviennent du cache : l'utilisateur est informé du repli.
    expect(report.errors.some((error) => error.includes('repli sur le cache local pour les balises'))).toBe(true);
  }, 60_000);
});
