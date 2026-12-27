import { ReferenceCity, Spot, WindHour } from './vol.models';
import { SpotsCacheService } from './spots-cache.service';
import { VolService } from './vol.service';
import { vi } from 'vitest';

/**
 * Tests de stabilité des secteurs d'orientation de vent.
 *
 * Règle attendue (exemple Chaudefonds « N/NE », secteur idéal 0°→45°) :
 * - vent dans le secteur idéal            → volable, sans avertissement ;
 * - vent à ±10° au plus du secteur idéal  → volable avec « orientation limite » ;
 * - tout autre vent                       → non volable (« mal orienté »).
 *
 * Le vent de test est neutre (15 km/h, rafales 20) pour n'isoler que la règle
 * d'orientation. Ces tests couvrent chaque site ayant un secteur défini ainsi
 * que les masques SpotAiR bruts.
 */
describe('VolService — secteurs d’orientation de vent', () => {
  const service = new VolService(new SpotsCacheService());
  /** Doit correspondre à orientationMargin dans vol.service.ts. */
  const margin = 10;

  function makeSpot(nom: string, patch?: Partial<Spot>): Spot {
    return {
      nom,
      lat: 47,
      lon: -2,
      km: 10,
      url: null,
      orientations: null,
      niveau: '',
      override: null,
      ...patch,
    };
  }

  /** Évalue un vent neutre (15 km/h, rafales 20) dans une direction donnée. */
  function evaluate(spot: Spot, direction: number): { flyable: boolean; reason: string } {
    return service.evaluateMoment(15, direction, { ...spot, gust: 20 });
  }

  /** Vérifie les trois zones (idéal / marge tolérée / hors marge) d'un secteur [start°, end°]. */
  function expectSector(nom: string, spot: Spot, start: number, end: number): void {
    const mod360 = (angle: number): number => ((angle % 360) + 360) % 360;

    // Secteur idéal : bornes comprises, volable sans avertissement.
    for (const direction of [start, (start + end) / 2, end]) {
      const result = evaluate(spot, mod360(direction));
      expect(result.flyable, `${nom} ${direction}° devrait être volable`).toBe(true);
      expect(result.reason).toBe('conditions OK');
    }

    // Marge tolérée (±10°) : volable avec « orientation limite ».
    for (const direction of [start - margin, end + margin]) {
      const result = evaluate(spot, mod360(direction));
      expect(result.flyable, `${nom} ${direction}° devrait être en orientation limite`).toBe(true);
      expect(result.reason).toContain('orientation limite');
    }

    // Hors de la marge : non volable.
    for (const direction of [start - margin - 1, end + margin + 1]) {
      const result = evaluate(spot, mod360(direction));
      expect(result.flyable, `${nom} ${direction}° devrait être refusé`).toBe(false);
      expect(result.reason).toBe('mal orienté');
    }
  }

  it('Chaudefonds : N/NE (0° à 45°)', () => {
    expectSector(
      'Chaudefonds',
      makeSpot('Chaudefonds', { override: { label: 'N/NE', angles: [0, 45] } }),
      0,
      45,
    );
  });

  it('Maltière : SSE/S (157.5° à 180°)', () => {
    expectSector(
      'Maltière',
      makeSpot('Maltière', { override: { label: 'SSE/S', angles: [157.5, 180] } }),
      157.5,
      180,
    );
  });

  it('Boutinière : SO/O (225° à 270°)', () => {
    expectSector(
      'Boutinière',
      makeSpot('Boutinière', { override: { label: 'SO/O', angles: [225, 270] } }),
      225,
      270,
    );
  });

  it('Dolmen : SO/SSE (157.5° à 225°)', () => {
    expectSector(
      'Dolmen',
      makeSpot('Dolmen', { override: { label: 'SO/SSE', angles: [157.5, 225] } }),
      157.5,
      225,
    );
  });

  it('Gohaud : O/ONO (270° à 292.5°)', () => {
    expectSector(
      'Gohaud',
      makeSpot('Gohaud', { override: { label: 'O/ONO', angles: [270, 292.5] } }),
      270,
      292.5,
    );
  });

  it('Saint-Michel-Chef : O/ONO (270° à 292.5°)', () => {
    expectSector(
      'Saint-Michel-Chef',
      makeSpot('Saint-Michel-Chef', { override: { label: 'O/ONO', angles: [270, 292.5] } }),
      270,
      292.5,
    );
  });

  it('Piquet : S/SSO (180° à 202.5°)', () => {
    expectSector(
      'Piquet',
      makeSpot('Piquet', { override: { label: 'S/SSO', angles: [180, 202.5] } }),
      180,
      202.5,
    );
  });

  it('Penestin : SO/O (225° à 270°)', () => {
    expectSector(
      'Penestin',
      makeSpot('Penestin', { override: { label: 'SO/O', angles: [225, 270] } }),
      225,
      270,
    );
  });

  it('Puy de Niermont : O/OSO (247.5° à 270°)', () => {
    expectSector(
      'Puy de Niermont',
      makeSpot('Puy de Niermont', { override: { label: 'O/OSO', angles: [247.5, 270] } }),
      247.5,
      270,
    );
  });

  it('Beaulieu-sur-Layon : OSO/SSO resserré (212.5° à 237.5°)', () => {
    expectSector(
      'Beaulieu-sur-Layon',
      makeSpot('Beaulieu-sur-Layon', { override: { label: 'OSO/SSO', angles: [212.5, 237.5] } }),
      212.5,
      237.5,
    );
  });

  it('nom combiné SpotAiR « Le-piquet - Beaulieu-sur-layon » : le mot-clé le plus précis gagne', () => {
    // Le site SpotAiR porte deux noms à la fois ; sans priorité au mot-clé le plus long,
    // l'entrée « piquet » (S/SSO) écraserait « beaulieu sur layon » (OSO/SSO).
    const internals = service as unknown as {
      orientationOverrideFor(names: string[]): { label: string } | null;
    };
    expect(internals.orientationOverrideFor(['Le-piquet - Beaulieu-sur-layon'])?.label).toBe(
      'OSO/SSO',
    );
    // Un site nommé simplement « Piquet » conserve toujours son override propre.
    expect(internals.orientationOverrideFor(['Piquet'])?.label).toBe('S/SSO');
  });

  it('masque SpotAiR : N seul (secteur idéal centré sur 0°)', () => {
    expectSector('masque N', makeSpot('N', { orientations: 1 }), 0, 0);
  });

  it('masque SpotAiR : N+NE (de 0° à 45°, même règle que l’override « N/NE »)', () => {
    expectSector('masque N/NE', makeSpot('N/NE', { orientations: 3 }), 0, 45);
  });

  it('masque SpotAiR : NO+N (de 315° à 360°, traversant le zéro)', () => {
    expectSector('masque NO/N', makeSpot('NO/N', { orientations: 1 + 128 }), 315, 360);
  });

  it('masque SpotAiR : E seul (secteur idéal centré sur 90°)', () => {
    expectSector('masque E', makeSpot('E', { orientations: 4 }), 90, 90);
  });

  it('masque SpotAiR : S+SO (de 180° à 225°)', () => {
    expectSector('masque S/SO', makeSpot('S/SO', { orientations: 16 + 32 }), 180, 225);
  });

  it('masque SpotAiR : E+S (deux secteurs distincts, centrés sur 90° et 180°)', () => {
    const spot = makeSpot('E/S', { orientations: 4 + 16 });
    expectSector('masque E/S — Est', spot, 90, 90); // secteur Est
    expectSector('masque E/S — Sud', spot, 180, 180); // secteur Sud
  });

  it('masque SpotAiR : toutes les directions (volable quel que soit le vent)', () => {
    const spot = makeSpot('Toutes', { orientations: 255 });
    for (const direction of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const result = evaluate(spot, direction);
      expect(result.flyable, `${direction}° devrait être volable`).toBe(true);
      expect(result.reason).toBe('conditions OK');
    }
  });

  it('masque N/NE et override « N/NE » de Chaudefonds donnent le même verdict sur tout l’horizon', () => {
    const byMask = makeSpot('Chaudefonds (masque API)', { orientations: 3 });
    const byOverride = makeSpot('Chaudefonds', { override: { label: 'N/NE', angles: [0, 45] } });

    // Balayage de tout l’horizon : pour « N/NE », la plage volable est [350°, 55°],
    // dont l'idéal est [0°, 45°] ; au-delà du ±10° autour des bornes, refus.
    for (let angle = 0; angle < 360; angle += 2.5) {
      const fromMask = evaluate(byMask, angle);
      const fromOverride = evaluate(byOverride, angle);
      expect(fromMask.flyable, `masque ${angle}°`).toBe(fromOverride.flyable);
      expect(fromMask.reason, `override ${angle}°`).toBe(fromOverride.reason);

      let expectedFlyable: boolean;
      if (angle <= 45) {
        expectedFlyable = true; // idéal : de N à NE
      } else if ((angle > 45 && angle <= 55) || angle >= 350) {
        expectedFlyable = true; // orientation limite : ±10° autour des bornes (bornes comprises)
      } else {
        expectedFlyable = false; // hors de la plage limite : site non volable
      }
      expect(fromMask.flyable, `${angle}°`).toBe(expectedFlyable);
    }
  });

  it('orientations inconnues : site non volable quelle que soit la direction', () => {
    const spot = makeSpot('Inconnu');
    for (const direction of [0, 90, 180, 270]) {
      expect(evaluate(spot, direction).flyable).toBe(false);
    }
  });

  it('marque « orientation limite » sur les heures d’une fenêtre (Chaudefonds, vent de 55°)', () => {
    const spot = makeSpot('Chaudefonds', { override: { label: 'N/NE', angles: [0, 45] } });
    const hour = (hh: number, dir: number): WindHour => ({
      y: 2026,
      m: 12,
      d: 4,
      hh,
      min: 0,
      t: `2026-12-04T${String(hh).padStart(2, '0')}:00`,
      v: 15,
      dir,
      gust: 20,
    });

    const windows = service.windowsForDay([hour(10, 55), hour(11, 55)], spot);
    expect(windows).toHaveLength(1);
    expect(service.getWindowAnnotations(windows[0], spot)).toContain('orientation limite');

    // Et rien n'est signalé quand le vent reste dans le secteur idéal.
    const idealWindows = service.windowsForDay([hour(14, 20), hour(15, 30)], spot);
    expect(service.getWindowAnnotations(idealWindows[0], spot)).toHaveLength(0);
  });

  it("accepte les créneaux d'une heure", () => {
    const spot = makeSpot('Test', { override: { label: 'N/NE', angles: [0, 45] } });
    // Heures volables isolées (vent entre seuils et orientation correcte).
    const hour1: WindHour = { y: 2026, m: 12, d: 4, hh: 10, min: 0, t: '2026-12-04T10:00', v: 15, dir: 30, gust: 20 };
    const hour2: WindHour = { y: 2026, m: 12, d: 4, hh: 12, min: 0, t: '2026-12-04T12:00', v: 15, dir: 30, gust: 20 };

    // Deux heures séparées → deux créneaux d'une heure chacun.
    const windows = service.windowsForDay([hour1, hour2], spot);
    expect(windows).toHaveLength(2);
    expect(windows[0]).toEqual([hour1]);
    expect(windows[1]).toEqual([hour2]);
  });
});

/**
 * Tests de stabilité du lever et du coucher du soleil (bloc « daily » d'Open-Meteo).
 * parseSunTimes est publique pour être testable directement, comme les autres règles
 * métier du service. Les datetimes attendus sont en heure locale Europe/Paris.
 */
describe('VolService — lever et coucher du soleil', () => {
  const service = new VolService(new SpotsCacheService());

  it('convertit le bloc « daily » en jours de lever/coucher', () => {
    const days = service.parseSunTimes({
      time: ['2026-12-04', '2026-12-05'],
      sunrise: ['2026-12-04T08:33', '2026-12-05T08:34'],
      sunset: ['2026-12-04T17:25', '2026-12-05T17:24'],
    });

    expect(days).toEqual([
      { date: { y: 2026, m: 12, d: 4 }, sunrise: '2026-12-04T08:33', sunset: '2026-12-04T17:25' },
      { date: { y: 2026, m: 12, d: 5 }, sunrise: '2026-12-05T08:34', sunset: '2026-12-05T17:24' },
    ]);
  });

  it('renvoie une liste vide quand le bloc « daily » est absent ou mal formé', () => {
    expect(service.parseSunTimes(undefined)).toEqual([]);
    expect(service.parseSunTimes(null)).toEqual([]);
    expect(service.parseSunTimes(['2026-12-04'])).toEqual([]);
    expect(service.parseSunTimes({ time: '2026-12-04' })).toEqual([]);
  });

  it('ignore les jours illisibles sans perdre les valides', () => {
    const days = service.parseSunTimes({
      time: ['2026-12-04', 'jour-inconnu', 20261205],
      sunrise: ['2026-12-04T08:33', null, '2026-12-05T08:34'],
      sunset: ['2026-12-04T17:25', '2026-12-05T17:24', '2026-12-05T17:24'],
    });

    expect(days).toEqual([
      { date: { y: 2026, m: 12, d: 4 }, sunrise: '2026-12-04T08:33', sunset: '2026-12-04T17:25' },
    ]);
  });

  it('tolère un tableau de coucher plus court et une date avec heure', () => {
    const days = service.parseSunTimes({
      time: ['2026-12-04T00:00'],
      sunrise: ['2026-12-04T08:33'],
      sunset: [],
    });

    expect(days).toEqual([
      { date: { y: 2026, m: 12, d: 4 }, sunrise: '2026-12-04T08:33', sunset: null },
    ]);
  });
});

describe('VolService — fichier local des sites parapente', () => {
  const service = new VolService(new SpotsCacheService());
  const spotairUrl = 'https://www.spotair.mobi/spot/42834';

  /** Réponse simulée de bootdata.js.php : les clés API publiques SpotAiR. */
  const bootdataResponse = `var apiKeys=${JSON.stringify({ spots: 'cles-spots-test', balises: 'cles-balises-test' })};`;

  /** Enveloppe vide SpotAiR pour les listes qui ne contiennent rien (balises). */
  const emptySpotAirEnvelope = JSON.stringify({ code: '200', msg: '', data: [] });

  /** Vent constant et volable : 15 km/h de nord, rafales 20. */
  const openMeteoResponse = JSON.stringify({
    current: {
      time: '2026-07-15T10:30',
      wind_speed_10m: 15,
      wind_direction_10m: 0,
      wind_gusts_10m: 20,
    },
    hourly: {
      time: ['2026-07-15T10:00', '2026-07-15T11:00'],
      wind_speed_10m: [15, 15],
      wind_direction_10m: [0, 0],
      wind_gusts_10m: [20, 20],
    },
  });

  /** Coupe le réseau et répond à ce que loadReport attend de chaque source. */
  function stubNetwork(entries = [localSite({ id: 42834 })]): void {
    // SpotAiR n'utilise que .ok/.text() des réponses ; le fichier local, .json().
    vi.stubGlobal('fetch', (input: unknown) => {
      const url = String(input);
      if (url.includes('bootdata')) {
        return Promise.resolve({ ok: true, text: () => Promise.resolve(bootdataResponse) });
      }
      // Les balises restent vides dans ces tests.
      if (url.includes('releves-get')) {
        return Promise.resolve({ ok: true, text: () => Promise.resolve(emptySpotAirEnvelope) });
      }
      // Les sites parapente viennent du fichier local public/data/sites-parapente.json.
      if (url.includes('data/sites-parapente.json')) {
        return Promise.resolve({ ok: true, json: () => Promise.resolve(localSitesFile(entries)) });
      }
      // Les autres requêtes sont les prévisions Open-Meteo des sites.
      return Promise.resolve({ ok: true, text: () => Promise.resolve(openMeteoResponse) });
    });
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("construit l'URL publique du site depuis son id du fichier local", async () => {
    stubNetwork();

    const report = await service.loadReport(150, 3);

    expect(report.errors).toEqual([]);
    // Le nom est conservé pour que l'interface puisse le lier à la page du site.
    expect(report.spots.map((spot) => spot.nom)).toContain('Chaudefonds');
    expect(report.spots.map((spot) => spot.url)).toContain(spotairUrl);
    const result = report.results.find((candidate) => candidate.spot.nom === 'Chaudefonds');
    expect(result?.spot.url).toBe(spotairUrl);
  });

  it('réunit en un seul site plusieurs entrées qui désignent la même aire', async () => {
    // Deux décollages à quelques mètres l'un de l'autre : arrondis à deux décimales
    // identiques → un seul groupe, comme dans le fichier de production.
    stubNetwork([
      localSite({ id: 42834 }),
      localSite({ id: 42835, nom: 'Chaudefonds Est', lat: 47.5616, lon: -1.5509 }),
    ]);

    const report = await service.loadReport(150, 3);

    expect(report.errors).toEqual([]);
    expect(report.spots.length).toBe(1);
    // Le groupe conserve l'id de la première entrée pour composer son URL publique.
    expect(report.spots[0].url).toContain(spotairUrl);
  });

  it('écarte les sites treuil et ceux sans coordonnées du fichier local', async () => {
    stubNetwork([
      // Bit 8 (treuil) posé : exclu même si le bit 1 (parapente) est aussi présent.
      localSite({ id: 9, nom: 'Treuil locale', type: 9 }),
      // Coordonnées manquantes : impossible de les situer dans le rayon.
      localSite({ id: 8, nom: 'Sans position', lat: null, lon: null }),
    ]);

    const report = await service.loadReport(150, 3);

    expect(report.errors).toEqual([]);
    expect(report.spots).toEqual([]);
  });
});

/**
 * Stabilité de la ville de référence : recherche Nominatim et centrage du rayon.
 *
 * Le service doit envoyer ses requêtes de balises SpotAiR dans une boîte centrée
 * sur la ville demandée (et non plus Nantes uniquement) sans toucher aux règles
 * de vol elles-mêmes ; les sites du fichier local public/data/sites-parapente.json
 * sont conservés s'ils tombent dans le rayon, écartés sinon.
 */
describe('VolService — ville de référence', () => {
  /** Réponse Nominatim simulée : homonymes à distinguer et résultat sans nom. */
  const nominatimResponse = JSON.stringify([
    { name: 'Toulouse', lat: '43.6043572', lon: '1.4439389', address: { country: 'France' } },
    { name: 'Toulouse-Lautrec', lat: '43.6201', lon: '1.4502', address: { country: 'France' } },
    // Ce résultat n'a pas de nom exploitable : il doit être ignoré silencieusement.
    { lat: '47.2184735', lon: '-1.5535906' },
  ]);

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('transforme la réponse Nominatim en villes distinguées par pays', async () => {
    let requestedUrl = '';
    vi.stubGlobal('fetch', (input: unknown) => {
      requestedUrl = String(input);
      return Promise.resolve({ ok: true, text: () => Promise.resolve(nominatimResponse) });
    });

    const cities = await new VolService(new SpotsCacheService()).searchCities('toulouse');

    expect(requestedUrl).toContain('format=jsonv2&limit=5');
    expect(requestedUrl).toContain('q=toulouse');
    expect(cities.map((city) => city.label)).toEqual([
      'Toulouse, France',
      'Toulouse-Lautrec, France',
    ]);
    expect(cities[0].lat).toBeCloseTo(43.6043572);
    expect(cities[0].lon).toBeCloseTo(1.4439389);
  });

  it('supprime le doublon d’une même ville (nœud et limite administrative)', async () => {
    // Cas réel : Nominatim renvoie la ville ET une entité du même nom
    // (arrondissement, zone…) avec des coordonnées légèrement différentes.
    const angers = JSON.stringify([
      {
        name: 'Angers',
        lat: '47.4641058',
        lon: '-0.4539215',
        address: {
          city: 'Angers',
          county: 'Maine-et-Loire',
          state: 'Pays de la Loire',
          country: 'France',
        },
      },
      // Entité non urbaine : son nom ne figure pas sous city/town/village.
      {
        name: 'Angers',
        lat: '47.5012341',
        lon: '-0.3891012',
        address: {
          county: 'Maine-et-Loire',
          state: 'Pays de la Loire',
          country: 'France',
        },
      },
    ]);
    vi.stubGlobal('fetch', () =>
      Promise.resolve({ ok: true, text: () => Promise.resolve(angers) }),
    );

    const cities = await new VolService(new SpotsCacheService()).searchCities('angers');

    expect(cities.map((city) => city.label)).toEqual(['Angers, Maine-et-Loire, Pays de la Loire']);
    // C'est le nœud de la ville (premier résultat) qui est conservé.
    expect(cities[0].lat).toBeCloseTo(47.4641058);
  });

  it('supprime les doublons même quand deux entrées se présentent comme des villes', async () => {
    // Deux entrées identiques par leur nom et leurs informations administratives,
    // mais avec des coordonnées légèrement différentes : une seule ligne reste.
    const angers = JSON.stringify([
      {
        name: 'Angers',
        lat: '47.4641058',
        lon: '-0.4539215',
        address: { city: 'Angers', county: 'Maine-et-Loire', country: 'France' },
      },
      {
        name: 'Angers',
        lat: '47.4647780',
        lon: '-0.4532190',
        address: { city: 'Angers', county: 'Maine-et-Loire', country: 'France' },
      },
    ]);
    vi.stubGlobal('fetch', () =>
      Promise.resolve({ ok: true, text: () => Promise.resolve(angers) }),
    );

    const cities = await new VolService(new SpotsCacheService()).searchCities('angers');

    expect(cities.map((city) => city.label)).toEqual(['Angers, Maine-et-Loire']);
  });

  it('conserve deux homonymes situés dans des départements différents', async () => {
    const homonyms = JSON.stringify([
      {
        name: 'Angers',
        lat: '47.4641058',
        lon: '-0.4539215',
        address: { city: 'Angers', county: 'Maine-et-Loire', country: 'France' },
      },
      {
        name: 'Angers',
        lat: '48.8234109',
        lon: '2.1612354',
        address: { city: 'Angers', county: 'Hauts-de-Seine', country: 'France' },
      },
    ]);
    vi.stubGlobal('fetch', () =>
      Promise.resolve({ ok: true, text: () => Promise.resolve(homonyms) }),
    );

    const cities = await new VolService(new SpotsCacheService()).searchCities('angers');

    expect(cities.map((city) => city.label)).toEqual([
      'Angers, Maine-et-Loire',
      'Angers, Hauts-de-Seine',
    ]);
  });

  it('conserve le nom seul quand aucune information administrative n’est renvoyée', async () => {
    const withoutDepartment = JSON.stringify([
      { name: 'Springfield', lat: '39.7817', lon: '-89.6501', address: {} },
    ]);
    vi.stubGlobal('fetch', () =>
      Promise.resolve({ ok: true, text: () => Promise.resolve(withoutDepartment) }),
    );

    const cities = await new VolService(new SpotsCacheService()).searchCities('springfield');

    expect(cities.map((city) => city.label)).toEqual(['Springfield']);
  });

  it('ne lance aucune recherche pour moins de trois caractères', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', (input: unknown) => {
      calls += 1;
      return Promise.resolve({ ok: true, text: () => Promise.resolve('[]') });
    });

    const cities = await new VolService(new SpotsCacheService()).searchCities('to');

    expect(calls).toBe(0);
    expect(cities).toEqual([]);
  });

  it('retourne une liste vide quand Nominatim ne renvoie pas un tableau', async () => {
    vi.stubGlobal('fetch', (input: unknown) =>
      Promise.resolve({ ok: true, text: () => Promise.resolve('{"error":"rate limit"}') }),
    );

    const cities = await new VolService(new SpotsCacheService()).searchCities('toulouse');

    expect(cities).toEqual([]);
  });

  it('centre le rayon sur la ville demandée et exclut les sites trop lointains', async () => {
    const toulouse: ReferenceCity = { label: 'Toulouse, France', lat: 43.604, lon: 1.444 };
    const emptyEnvelope = JSON.stringify({ code: '200', msg: '', data: [] });
    const openMeteo = JSON.stringify({
      current: {
        time: '2026-07-15T10:30',
        wind_speed_10m: 15,
        wind_direction_10m: 0,
        wind_gusts_10m: 20,
      },
      hourly: {
        time: ['2026-07-15T10:00'],
        wind_speed_10m: [15],
        wind_direction_10m: [0],
        wind_gusts_10m: [20],
      },
    });
    const bootdata =
      'var apiKeys=' +
      JSON.stringify({ spots: 'cles-spots-test', balises: 'cles-balises-test' }) +
      ';';

    // Les bornes de la boîte SpotAiR voyagent dans le corps POST, pas dans l'URL :
    // on les capture sur la requête des balises (une par loadReport).
    const beaconBodies: string[] = [];
    vi.stubGlobal('fetch', (input: unknown, init?: { body?: string }) => {
      const url = String(input);
      if (url.includes('bootdata')) {
        return Promise.resolve({ ok: true, text: () => Promise.resolve(bootdata) });
      }
      // Les balises SpotAiR restent vides dans ces tests.
      if (url.includes('releves-get')) {
        beaconBodies.push(init?.body ?? '');
        return Promise.resolve({ ok: true, text: () => Promise.resolve(emptyEnvelope) });
      }
      // Fichier local simulé : un site à ~2 km de Toulouse et plus de 450 km de Nantes.
      if (url.includes('data/sites-parapente.json')) {
        const toulouseSites = localSitesFile([localSite({ lat: 43.621, lon: 1.451 })]);
        return Promise.resolve({ ok: true, json: () => Promise.resolve(toulouseSites) });
      }
      return Promise.resolve({ ok: true, text: () => Promise.resolve(openMeteo) });
    });

    const service = new VolService(new SpotsCacheService());

    // Ville par défaut (Nantes) : le site du fichier local est trop loin et disparaît.
    const defaultReport = await service.loadReport(150, 3);
    expect(defaultReport.spots).toEqual([]);

    // Toulouse comme référence : le même fichier local donne un site à ~2 km.
    const toulouseReport = await service.loadReport(150, 3, toulouse);
    expect(toulouseReport.errors).toEqual([]);
    expect(toulouseReport.spots.map((candidate) => candidate.nom)).toContain('Chaudefonds');
    expect(toulouseReport.spots[0].km).toBeLessThan(20);

    // Deux boîtes de balises distinctes ont été demandées : l'une autour de Toulouse,
    // l'autre autour de Nantes (comparaison des bords nord de chaque boîte).
    expect(beaconBodies.length).toBe(2);
    // 47,2°N + ~1,5° ≈ 48,7° (Nantes) ; 43,6°N + ~1,5° ≈ 45,1° (Toulouse).
    expect(beaconBodies.some((body) => body.includes('nord=45.'))).toBe(true);
    expect(beaconBodies.some((body) => body.includes('nord=48.'))).toBe(true);
  });
});

/** Réponse Open-Meteo : vent idéal au nord (15 km/h, rafales 20) pour chaque heure demandée. */
function openMeteoFlyable(currentTime: string | null, times: string[]): string {
  return JSON.stringify({
    current: { time: currentTime },
    hourly: {
      time: times,
      wind_speed_10m: times.map(() => 15),
      wind_direction_10m: times.map(() => 0),
      wind_gusts_10m: times.map(() => 20),
    },
    daily: {
      time: [], // Pas de lever/coucher dans ce test.
      sunrise: [],
      sunset: [],
    },
  });
}

/** Liste les heures ISO d'une journée civile donnée (8 h et 9 h par défaut). */
function dayHours(dateKey: string, hours: number[] = [8, 9]): string[] {
  return hours.map((hh) => `${dateKey}T${String(hh).padStart(2, '0')}:00`);
}

/** Une entrée du fichier local public/data/sites-parapente.json : site Chaudefonds près de Nantes. */
function localSite(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 12345,
    nom: 'Chaudefonds',
    lat: 47.56,
    lon: -1.55, // Près de Nantes (47.218, -1.554) : ~35 km.
    type: 1, // Bit 1 (parapente) posé ; le bit 8 (treuil) reste vide.
    orientations: 1,
    defavo: null,
    niveau: '',
    ...overrides,
  };
}

/** Contenu du fichier local public/data/sites-parapente.json pour les tests de VolService. */
function localSitesFile(entries = [localSite()]): { sites: unknown[] } {
  return { sites: entries };
}

describe('VolService — prévisions de J à J+N', () => {
  /** Réponse simulée de bootdata.js.php : les clés API publiques SpotAiR. */
  const bootdata = `var apiKeys=${JSON.stringify({ spots: 'cles-spots-test', balises: 'cles-balises-test' })};`;

  afterEach(() => vi.unstubAllGlobals());

  it("commence aujourd'hui et écarte les heures déjà passées", async () => {
    // now = 10 h 30 + 30 min de décalage → 11 h : seules les heures 11 et 12 restent.
    const times = [...dayHours('2026-12-03', [9, 10, 11]), ...dayHours('2026-12-04', [8])];
    stubNetworkForDays(bootdata, openMeteoFlyable('2026-12-03T10:30', times));

    const report = await new VolService(new SpotsCacheService()).loadReport(150, 1);
    expect(report.errors).toEqual([]);
    const result = report.results[0];

    expect(result.days.map((day) => day.label)).toEqual(["Aujourd'hui", 'Demain']);
    // Aujourd'hui ne montre que les heures restantes de la journée.
    expect(result.days[0].hours.map((hour) => hour.hh)).toEqual([11]);
    expect(result.days[1].hours.map((hour) => hour.hh)).toEqual([8]);
    // Classement : 1 heure restante aujourd'hui + 1 demain = 2 heures volables.
    expect(result.goodHours).toBe(2);
  });

  it("couvre jusqu'à J+N inclus quand N journées sont demandées", async () => {
    // now = 07 h 30 : toutes les heures de la journée en cours restent à venir.
    const times = [
      ...dayHours('2026-12-03'),
      ...dayHours('2026-12-04'),
      ...dayHours('2026-12-05'),
      ...dayHours('2026-12-06'),
      // Au-delà de l'horizon J+3 : cette journée ne doit rien influencer.
      ...dayHours('2026-12-07'),
    ];
    stubNetworkForDays(bootdata, openMeteoFlyable('2026-12-03T07:00', times));

    const report = await new VolService(new SpotsCacheService()).loadReport(150, 3);
    const result = report.results[0];

    expect(result.days.map((day) => day.date.d)).toEqual([3, 4, 5, 6]);
    // J et J+1 à J+3 : 2 heures volables par journée, soit 8 au total.
    expect(result.goodHours).toBe(8);
  });
});

/** Simule les réponses réseau pour les tests de jours multiples. */
function stubNetworkForDays(bootdata: string, openMeteoBody = '{}'): void {
  vi.stubGlobal('fetch', (input: unknown) => {
    const url = String(input);
    if (url.includes('bootdata')) {
      return Promise.resolve({ ok: true, text: () => Promise.resolve(bootdata) });
    }
    // Les balises météo SpotAiR restent vides dans ces tests.
    const emptyEnvelope = JSON.stringify({ code: '200', msg: '', data: [] });
    if (url.includes('releves-get')) {
      return Promise.resolve({ ok: true, text: () => Promise.resolve(emptyEnvelope) });
    }
    // Les sites parapente viennent du fichier local public/data/sites-parapente.json.
    if (url.includes('data/sites-parapente.json')) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve(localSitesFile()) });
    }
    return Promise.resolve({ ok: true, text: () => Promise.resolve(openMeteoBody) });
  });
}
