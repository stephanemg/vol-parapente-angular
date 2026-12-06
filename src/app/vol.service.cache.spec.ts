import { vi } from 'vitest';
import { SpotsCacheService } from './spots-cache.service';
import { VolService } from './vol.service';

/**
 * Stabilité du repli sur le cache local quand le site SpotAiR est indisponible.
 *
 * Les données « sites » (clés API, liste des spots, balises) doivent rester
 * affichées depuis la dernière réception correcte ; les prévisions Open-Meteo,
 * elles, restent toujours en direct et ne sont jamais servies depuis ce cache.
 */

const bootdataResponse = `var apiKeys=${JSON.stringify({ spots: 'cles-spots-test', balises: 'cles-balises-test' })};`;
const emptySpotAirEnvelope = JSON.stringify({ code: '200', msg: '', data: [] });

/** Réponse simulée de spots-get.php, calquée sur le site Chaudefonds. */
function spotsResponse(spotId: number | null): string {
  const spot: Record<string, unknown> = {
    latitude: 47.5614,
    longitude: -0.9087,
    type: 1,
    orientations: 1,
    noms: { fr: 'Chaudefonds' },
    niveau: 'débutant',
  };
  if (spotId !== null) {
    spot['id'] = spotId;
  }
  return JSON.stringify({ code: '200', msg: '', data: [spot] });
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

/** Réseau nominal : SpotAiR (clés, sites, balises) et Open-Meteo répondent. */
function stubNominalNetwork(): void {
  vi.stubGlobal('fetch', (input: unknown) => {
    const url = String(input);
    if (url.includes('bootdata')) return Promise.resolve(jsonResponse(bootdataResponse));
    if (url.includes('spots-get')) return Promise.resolve(jsonResponse(spotsResponse(42834)));
    if (url.includes('releves-get')) return Promise.resolve(jsonResponse(emptySpotAirEnvelope));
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
    // La clé embarque la ville de référence : la boîte SpotAiR change avec elle.
    const nantes = '47.218|-1.554';
    const spots = await cache.read<unknown[]>(`spotair/spots/${nantes}|r150`);
    expect(JSON.stringify(spots?.value ?? [])).toContain('Chaudefonds');
    // getBeacons reçoit radiusKm + 10 : le rayon est donc bien « r160 ».
    expect(await cache.read<unknown>(`spotair/beacons/${nantes}|r160`)).not.toBeNull();
  });

  it('continue d’afficher les sites connus quand SpotAiR est hors-ligne', async () => {
    // 1) Une première visite, réseau nominal, remplit le cache local.
    stubNominalNetwork();
    await service.loadReport(150, 3);

    // 2) SpotAiR devient injoignable ; Open-Meteo reste disponible.
    vi.stubGlobal('fetch', (input: unknown) => {
      const url = String(input);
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

  it('sert les sites du cache quand seule la liste des spots échoue', async () => {
    // Une première visite complète remplit le cache (réseau nominal).
    stubNominalNetwork();
    await service.loadReport(150, 3);

    // Seule la requête des sites devient injoignable ; clés et balises répondent.
    vi.stubGlobal('fetch', (input: unknown) => {
      const url = String(input);
      if (url.includes('open-meteo.com')) return Promise.resolve(jsonResponse(openMeteoResponse));
      if (url.includes('spots-get')) return Promise.reject(new TypeError(`fetch failed : ${url}`));
      if (url.includes('bootdata')) return Promise.resolve(jsonResponse(bootdataResponse));
      return Promise.resolve(jsonResponse(emptySpotAirEnvelope));
    });

    const report = await service.loadReport(150, 3);

    expect(report.spots.map((spot) => spot.nom)).toContain('Chaudefonds');
    expect(report.errors.some((error) => error.includes('repli sur le cache local'))).toBe(true);
  }, 60_000);
});
