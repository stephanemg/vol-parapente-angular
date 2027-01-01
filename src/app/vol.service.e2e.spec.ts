import { vi } from 'vitest';

import { VolService } from './vol.service';

/**
 * Tests de bout en bout du parcours complet, avec tout le réseau simulé.
 *
 * Les trois API publiques sont représentées par des réponses fixes calquées sur
 * ce que le service consomme réellement : SpotAiR (« data/sites-parapente.json »),
 * Open-Meteo (prévisions + courant) et OpenWindMap (« /v1/live/all » pour les stations, « /v1/archive/ » pour l'historique).
 *
 * Les fixtures sont positionnées autour de Nantes (ville de référence par défaut) :
 * seul « Plage de Gohaud » doit survivre aux filtres, et son vent « en ce moment »
 * vient de la station physique (15 km/h), pas du courant Open-Meteo (12 km/h).
 * L'heure de référence est celle de l'API courante (10:30 + 30 min → 15 juillet
 * 11:30) : assertions déterministes, indépendantes de l'horloge d'exécution.
 */

/** Grille horaire locale tous les 3 heures, du 15 au 18 juillet 2026. */
function buildHourlyGrid(): {
  time: string[];
  wind_speed_10m: number[];
  wind_direction_10m: number[];
  wind_gusts_10m: number[];
} {
  const time: string[] = [];
  const wind_speed_10m: number[] = [];
  const wind_direction_10m: number[] = [];
  const wind_gusts_10m: number[] = [];

  for (const day of [15, 16, 17, 18]) {
    for (const hh of [0, 3, 6, 9, 12, 15, 18, 21]) {
      time.push(`2026-07-${String(day).padStart(2, '0')}T${String(hh).padStart(2, '0')}:00`);
      wind_speed_10m.push(15); // vent modéré constant : volable partout sur la grille
      wind_direction_10m.push(280); // O — dans le secteur override de Gohaud [270°, 292,5°]
      wind_gusts_10m.push(20);
    }
  }

  return { time, wind_speed_10m, wind_direction_10m, wind_gusts_10m };
}

const OPEN_METEO_RESPONSE = {
  // « Maintenant » de référence : 15 juillet 10:30 (+ 30 min côté service → 11:30).
  current: { time: '2026-07-15T10:30', wind_speed_10m: 12, wind_direction_10m: 280, wind_gusts_10m: 18 },
  hourly: buildHourlyGrid(),
  daily: {
    time: ['2026-07-15', '2026-07-16', '2026-07-17', '2026-07-18'],
    sunrise: ['2026-07-15T06:32', '2026-07-16T06:33', '2026-07-17T06:34', '2026-07-18T06:35'],
    sunset: ['2026-07-15T21:39', '2026-07-16T21:38', '2026-07-17T21:36', '2026-07-18T21:34'],
  },
};

/** Sites autour de Nantes + leurres devant être filtrés par getSpots. */
const SITES_RESPONSE = {
  sites: [
    // Conservé : parapente (bit 1), dans le rayon, override d'orientation « Gohaud ».
    { id: 'gohaud1', nom: 'Plage de Gohaud', lat: 47.25, lon: -1.5, type: 1, orientations: null, defavo: null, niveau: 'Facile' },
    // Écarté : le nom contient « brain ».
    { id: 'brain1', nom: 'Secteur du Brain', lat: 47.3, lon: -1.62, type: 1, orientations: null, defavo: null, niveau: 'Facile' },
    // Écarté : treuil (bit 8 du type).
    { id: 'winch1', nom: 'Treuil de Test', lat: 47.28, lon: -1.58, type: 9, orientations: null, defavo: null, niveau: 'Facile' },
    // Écarté : pas du parapente (bit 1 absent).
    { id: 'rando1', nom: 'Rando des Collines', lat: 47.29, lon: -1.56, type: 0, orientations: null, defavo: null, niveau: 'Facile' },
    // Écarté : à plus de 100 km de la ville de référence.
    { id: 'far1', nom: 'Site Lointain', lat: 48.6, lon: -0.9, type: 1, orientations: null, defavo: null, niveau: 'Facile' },
  ],
};

/** Enveloppe OpenWindMap : une station près de Gohaud, relevé à l'instant demandé ; identifiant numérique (comme l'API réelle) absent si withId vaut false. */
function stationsResponse(observedAtMs: number, withId = true): unknown {
  return {
    data: [
      {
        // L'API OpenWindMap renvoie un id numérique ; sans lui, le service ne peut pas rapatrier l'historique de la station.
        ...(withId ? { id: 1042 } : {}),
        meta: { name: 'Station Test Gohaud' },
        location: { latitude: 47.26, longitude: -1.51 },
        measurements: {
          wind_speed_avg: 15, // valeur « en ce moment » attendue pour Gohaud
          wind_heading: 280,
          wind_speed_max: 20,
          date: new Date(observedAtMs).toISOString(),
        },
      },
    ],
  };
}

/** Archive OpenWindMap : relevés horaires réels du 15 juillet 2026, publiés en UTC. */
function archiveResponse(): { legend: string[]; data: Array<Array<string | number | null>> } {
  const legend = ['time', 'lat', 'lon', 'wind_speed_min', 'wind_speed_avg', 'wind_speed_max', 'wind_heading'];
  const data: Array<Array<string | number | null>> = [];

  // Un relevé par heure murale de 0 h à 11 h : minuit Paris (15 juillet) tombe à 22 h UTC la veille (UTC+2 en été).
  for (const hh of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) {
    const utc = new Date(Date.UTC(2026, 6, 14, 22 + hh)).toISOString();
    data.push([utc, 47.26, -1.51, 12, 14, 18, 280]);
  }

  return { legend, data };
}

/** Objet imitant la réponse fetch (ok / status / text / json), sans dépendre de Response. */
function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

/** URLs réellement appelées par le test en cours. */
let fetchCalls: string[] = [];

/** Installe le stub fetch routant les trois API ; options pour la station et Nominatim. */
function installFetchStub(
  options: {
    observedAtMs?: number;
    nominatim?: unknown;
    omitStationId?: boolean;
    openMeteo?: unknown;
  } = {},
): void {
  fetchCalls = [];
  vi.stubGlobal('fetch', (input: unknown) => {
    const url = String(input);
    fetchCalls.push(url);

    if (url.endsWith('sites-parapente.json')) {
      return Promise.resolve(jsonResponse(SITES_RESPONSE));
    }
    if (url.includes('api.openwindmap.org/v1/archive/')) {
      // Historique de la station : c'est ici que « En ce moment » rapatrie ses observations passées.
      return Promise.resolve(jsonResponse(archiveResponse()));
    }
    if (url.includes('api.openwindmap.org')) {
      // Par défaut : relevé d'il y a une minute → frais (« en ce moment »).
      return Promise.resolve(
        jsonResponse(stationsResponse(options.observedAtMs ?? Date.now() - 60_000, !options.omitStationId)),
      );
    }
    if (url.includes('nominatim.openstreetmap.org')) {
      if (!options.nominatim) {
        throw new Error(`appel Nominatim inattendu dans ce test : ${url}`);
      }
      return Promise.resolve(jsonResponse(options.nominatim));
    }
    if (url.includes('api.open-meteo.com')) {
      return Promise.resolve(jsonResponse(options.openMeteo ?? OPEN_METEO_RESPONSE));
    }
    throw new Error(`URL inattendue dans le test E2E : ${url}`);
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// Parcours complet du rapport
// ---------------------------------------------------------------------------

describe('VolService — parcours de bout en bout avec réseau simulé', () => {
  it('charge le rapport complet : sites filtrés, override d’orientation et vent de la station physique', async () => {
    installFetchStub();
    const service = new VolService();

    const report = await service.loadReport(100, 3);

    expect(report.isEmpty).toBe(false);

    // Seul Gohaud survit : les autres sont écartés (nom, bit treuil, bit parapente, distance).
    expect(report.results.map((result) => result.spot.nom)).toEqual(['Plage de Gohaud']);

    const result = report.results[0];

    // Page publique du site construite depuis l'identifiant SpotAiR.
    expect(result.spot.url).toBe('https://www.spotair.mobi/spot/gohaud1');

    // Override d'orientation manuel pour « Gohaud » (O/ONO).
    expect(result.spot.override?.label).toBe('O/ONO');

    // « En ce moment » : relevé de la station (15 km/h), pas l'actuel Open-Meteo (12 km/h).
    expect(result.speed).toBe(15);
    expect(result.direction).toBe(280);
    expect(result.gust).toBe(20);
    expect(result.source).toContain('Station Test Gohaud');
    expect(typeof result.stationDistanceKm).toBe('number');

    // Volable : 15 km/h suffisants, rafales cohérentes, direction dans le secteur O/ONO.
    expect(result.flyable).toBe(true);
    expect(result.reason).toBe('conditions OK');

    // Prévisions de vent : endpoint Météo-France d'Open-Meteo (modèles ARPEGE + AROME), pas /v1/forecast.
    expect(fetchCalls.some((url) => url.includes('/v1/meteofrance'))).toBe(true);
    expect(fetchCalls.some((url) => url.includes('api.open-meteo.com/v1/forecast'))).toBe(false);
  });

  it('construit quatre jours de prévision avec les heures à venir comptées', async () => {
    installFetchStub();
    const service = new VolService();

    const report = await service.loadReport(100, 3);
    const result = report.results[0];

    // L'heure de référence vient du courant Open-Meteo (10:30 + 30 min → 15 juillet).
    expect(report.now).not.toBeNull();

    // Aujourd'hui puis J+1 à J+3.
    expect(result.days.length).toBe(4);

    // Grille tous les 3 h : aujourd'hui ne garde que ≥ 11:30, soit {12, 15, 18, 21} — aucune n'est une heure de nuit.
    expect(result.days[0].hours.map((hour) => hour.hh)).toEqual([12, 15, 18, 21]);

    // Heures passées rapatriées de l'archive OpenWindMap (14 km/h réels, pas la grille Open-Meteo à 15) : {6, 9} — 00:00 et 03:00 sont des heures de nuit, écartées (lever 06:32 → marge 06:02 arrondie à 06:00).
    expect(result.currentHour?.map((hour) => hour.hh)).toEqual([6, 9]);
    expect(result.currentHour?.every((hour) => hour.v === 14 && hour.gust === 18)).toBe(true);

    // Heures volables : 4 aujourd'hui + 6 pour chacun des J+1 à J+3 (00:00 et 03:00 non volables) = 22.
    expect(result.goodHours).toBe(22);
  });

  it('sans identifiant de station, aucun historique n’est rapatrié sans interroger l’archive', async () => {
    installFetchStub({ omitStationId: true });
    const service = new VolService();

    const report = await service.loadReport(100, 3);

    // Sans identifiant de station, l'archive est ininterrogeable : « En ce moment » ne contient aucun historique plutôt que des valeurs interpolées Open-Meteo.
    expect(report.results[0].currentHour).toEqual([]);
    expect(fetchCalls.some((url) => url.includes('/v1/archive/'))).toBe(false);
  });

  it('retombe sur « aucune station météo » quand le relevé est trop ancien', async () => {
    // Relevé datant de deux heures : hors de la fenêtre de fraîcheur d'une heure.
    installFetchStub({ observedAtMs: Date.now() - 2 * 3600_000 });
    const service = new VolService();

    const report = await service.loadReport(100, 3);
    const result = report.results[0];

    expect(result.source).toBe('aucune station météo');
    expect(result.speed).toBeNull();
    expect(result.gust).toBeNull();
    expect(result.stationDistanceKm).toBeNull();
  });

  it('marque « en ce moment » et les heures de nuit non volables (règle parapente : 30 min avant le lever / 30 min après le coucher)', async () => {
    // Heure de référence 05:00 (+ 30 min → 05:30) : encore nuit, lever 06:32 → marge 06:02 arrondie à 06:00.
    const openMeteo = {
      ...OPEN_METEO_RESPONSE,
      current: { ...OPEN_METEO_RESPONSE.current, time: '2026-07-15T05:00' },
    };
    installFetchStub({ openMeteo });

    const service = new VolService();
    const report = await service.loadReport(100, 3);
    const result = report.results[0];

    expect(result.flyable).toBe(false);
    expect(result.reason).toBe('nuit (lever 06h32, coucher 21h39)');

    // Prévisions du jour : 05:30 reste nuit ; 06:00 est volable (marge 06:02 arrondie à 06:00), le reste de la journée est conservé.
    expect(result.days[0].hours.map((hour) => hour.hh)).toEqual([6, 9, 12, 15, 18, 21]);

    // Les heures passées de nuit (00:00, 03:00) sont écartées du graphique.
    expect(result.currentHour).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// Recherche de villes (Nominatim)
// ---------------------------------------------------------------------------

describe('VolService — recherche de villes avec Nominatim simulé', () => {
  it('n’interroge pas le réseau pour une requête de moins de trois caractères', async () => {
    installFetchStub();
    const service = new VolService();

    expect(await service.searchCities('ab')).toEqual([]);
    expect(fetchCalls).toHaveLength(0);
  });

  it('garde la ville valide et écarte les entrées exploitables non', async () => {
    installFetchStub({
      nominatim: [
        // Ville valide : coordonnées en texte, comme Nominatim les renvoie.
        { name: 'Angers', lat: '47.47', lon: '-0.55', class: 'place', type: 'city', address: { city: 'Angers', county: 'Maine-et-Loire', country: 'France' } },
        // Sans nom → écartée.
        { name: '', lat: '48.9', lon: '2.35', address: {} },
        // Coordonnées non numériques → écartées.
        { name: 'Ville fantôme', lat: 'pas-un-nombre', lon: '2.35' },
      ],
    });
    const service = new VolService();

    const cities = await service.searchCities('angers');

    expect(cities).toHaveLength(1);
    expect(cities[0].lat).toBe(47.47);
    expect(cities[0].lon).toBe(-0.55);
  });
});