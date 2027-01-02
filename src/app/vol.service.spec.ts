import { Spot, WindHour } from './vol.models';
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
  const service = new VolService();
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

  it('Gohaud : O/NO (270° à 305°)', () => {
    expectSector(
      'Gohaud',
      makeSpot('Gohaud', { override: { label: 'O/NO', angles: [270, 305] } }),
      270,
      305,
    );
  });

  it('Saint-Michel-Chef : O/NO (270° à 305°)', () => {
    expectSector(
      'Saint-Michel-Chef',
      makeSpot('Saint-Michel-Chef', { override: { label: 'O/NO', angles: [270, 305] } }),
      270,
      305,
    );
  });

  it('Plage de Gohaud : borne maximale effective à NO (315°), marge de 10° incluse', () => {
    // Verrouille la valeur réelle de la table (et non un secteur saisi à la main) :
    // la borne haute du secteur idéal (305°) augmentée de la marge (10°) atteint NO (315°).
    const internals = service as unknown as {
      orientationOverrideFor(names: string[]): Spot['override'];
    };
    const override = internals.orientationOverrideFor(['Plage de Gohaud']);
    expect(override).not.toBeNull();
    expect(override?.label).toBe('O/NO');
    expect(override?.angles).toEqual([270, 305]);

    // Comportement avec la vraie valeur de la table : 315° (NO) reste volable en marge,
    // 316° (dépassement de la marge) est refusé.
    const spot = makeSpot('Plage de Gohaud', { override });
    expect(evaluate(spot, 315).flyable).toBe(true);
    expect(evaluate(spot, 316).flyable).toBe(false);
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

  it('Puy de Niermont : SO/O resserré (235° à 270°)', () => {
    expectSector(
      'Puy de Niermont',
      makeSpot('Puy de Niermont', { override: { label: 'SO/O', angles: [235, 270] } }),
      235,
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

  it('découpe les fenêtres aux changements de zone d’orientation et de force du vent', () => {
    const spot = makeSpot('Test', { override: { label: 'N/NE', angles: [0, 45] } });
    const hour = (hh: number, dir: number, v: number): WindHour => ({
      y: 2026,
      m: 12,
      d: 4,
      hh,
      min: 0,
      t: `2026-12-04T${String(hh).padStart(2, '0')}:00`,
      v,
      dir,
      gust: v + 5,
    });

    // 10 h : secteur idéal, vent correct ; 11 h : même zone mais vent faible ; 12 h : marge orange.
    const windows = service.windowsForDay([hour(10, 30, 20), hour(11, 30, 12), hour(12, 50, 20)], spot);

    expect(windows.map((segment) => segment.map((item) => item.hh))).toEqual([[10], [11], [12]]);
    expect(service.getWindowAnnotations(windows[0], spot)).toHaveLength(0);
    expect(service.getWindowAnnotations(windows[1], spot)).toEqual(['vent faible']);
    expect(service.getWindowAnnotations(windows[2], spot)).toEqual(['orientation limite']);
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
  const service = new VolService();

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

describe('VolService — règle parapente de la nuit', () => {
  const service = new VolService();

  const winterDay = { date: { y: 2026, m: 12, d: 4 }, sunrise: '2026-12-04T08:33', sunset: '2026-12-04T17:25' };
  const summerDay = { date: { y: 2026, m: 7, d: 15 }, sunrise: '2026-07-15T06:32', sunset: '2026-07-15T21:39' };

  it('en hiver : volable dès 08h00 et jusqu’à 18h00 (lever 08:33, coucher 17:25)', () => {
    expect(service.nightLimitsFor([winterDay], winterDay.date)).toEqual({
      morningStart: 8,
      eveningStart: 18,
    });
  });

  it('en été : volable dès 06h00 et jusqu’à 22h00 (lever 06:32, coucher 21:39)', () => {
    expect(service.nightLimitsFor([summerDay], summerDay.date)).toEqual({
      morningStart: 6,
      // Marge du soir 22:09 : l'arrondi vers 23:00 pèserait 51 min (> 30) → on reste à 22:00.
      eveningStart: 22,
    });
  });

  it('arrondit la marge matinale à l’heure la plus proche : marge 08:29 → volable dès 08h00, marge 08:31 → volable dès 09h00', () => {
    // Lever 08:59 → marge 08:29 : l'arrondi vers 09:00 pèserait 31 min (> 30) → on démarre à 08:00.
    const early = { date: { y: 2027, m: 3, d: 1 }, sunrise: '2027-03-01T08:59', sunset: '2027-03-01T17:31' };
    expect(service.nightLimitsFor([early], early.date)!.morningStart).toBe(8);

    // Lever 09:01 → marge 08:31 : l'arrondi vers 09:00 ne pèse que 29 min (≤ 30) → on démarre à 09:00.
    const late = { date: { y: 2027, m: 3, d: 2 }, sunrise: '2027-03-02T09:01', sunset: '2027-03-02T17:31' };
    expect(service.nightLimitsFor([late], late.date)!.morningStart).toBe(9);
  });

  it('arrondit la marge du soir à l’heure la plus proche : marge 18:01 → non volable dès 18h00, marge 18:30 → volable jusquà 19h00', () => {
    // Dim. 3 janv. 2027 : lever 08:54 / coucher 17:31 → marges 08:24 et 18:01 ; l'arrondi du soir
    // vers 19:00 pèserait 59 min (> 30) → non volable dès 18:00, et la première barre reste 08:00.
    const sunday = { date: { y: 2027, m: 1, d: 3 }, sunrise: '2027-01-03T08:54', sunset: '2027-01-03T17:31' };
    expect(service.nightLimitsFor([sunday], sunday.date)).toEqual({ morningStart: 8, eveningStart: 18 });

    // Coucher 18:00 → marge 18:30 pile (arrondi de 30 min, accepté) → volable jusquà 19:00.
    const exact = { date: { y: 2027, m: 6, d: 1 }, sunrise: '2027-06-01T06:00', sunset: '2027-06-01T18:00' };
    expect(service.nightLimitsFor([exact], exact.date)!.eveningStart).toBe(19);

    // Coucher 17:59 → marge 18:29 (arrondi de 31 min > 30) → non volable dès 18:00.
    const before = { date: { y: 2027, m: 6, d: 2 }, sunrise: '2027-06-02T06:00', sunset: '2027-06-02T17:59' };
    expect(service.nightLimitsFor([before], before.date)!.eveningStart).toBe(18);
  });

  it('borne exacte sur l’heure pleine : lever 08:30 → volable dès 08h00, coucher 17:30 → non volable dès 18h00', () => {
    const day = { date: { y: 2026, m: 10, d: 10 }, sunrise: '2026-10-10T08:30', sunset: '2026-10-10T17:30' };

    expect(service.nightLimitsFor([day], day.date)).toEqual({ morningStart: 8, eveningStart: 18 });
  });

  it('laisse la journée entière volable si le jour est absent ou si lever/coucher sont illisibles', () => {
    expect(service.nightLimitsFor([], winterDay.date)).toBeNull();

    const nullSun = { date: winterDay.date, sunrise: null, sunset: null };
    expect(service.nightLimitsFor([nullSun], nullSun.date)).toBeNull();

    const badSun = { date: winterDay.date, sunrise: 'inconnu', sunset: 'inconnu' };
    expect(service.nightLimitsFor([badSun], badSun.date)).toBeNull();
  });

  it('ne filtre aucune heure aux pôles (lever 00:15, coucher 23:45)', () => {
    const polar = { date: { y: 2026, m: 6, d: 21 }, sunrise: '2026-06-21T00:15', sunset: '2026-06-21T23:45' };

    expect(service.nightLimitsFor([polar], polar.date)).toEqual({ morningStart: 0, eveningStart: 24 });
  });
});
