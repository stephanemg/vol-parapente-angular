import { Spot, WindHour } from './vol.models';
import { VolService } from './vol.service';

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

  it('Boutinière : SO/OSO (225° à 247.5°)', () => {
    expectSector(
      'Boutinière',
      makeSpot('Boutinière', { override: { label: 'SO/OSO', angles: [225, 247.5] } }),
      225,
      247.5,
    );
  });

  it('Dolmen : SO/O (225° à 270°)', () => {
    expectSector(
      'Dolmen',
      makeSpot('Dolmen', { override: { label: 'SO/O', angles: [225, 270] } }),
      225,
      270,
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

  it('Penestin : OSO/O (247.5° à 270°)', () => {
    expectSector(
      'Penestin',
      makeSpot('Penestin', { override: { label: 'OSO/O', angles: [247.5, 270] } }),
      247.5,
      270,
    );
  });

  it('Puy de Niermont : O/ONO (270° à 292.5°)', () => {
    expectSector(
      'Puy de Niermont',
      makeSpot('Puy de Niermont', { override: { label: 'O/ONO', angles: [270, 292.5] } }),
      270,
      292.5,
    );
  });

  it('masque SpotAiR : N seul (secteur idéal -10° à +10°, traversant le zéro)', () => {
    expectSector('masque N', makeSpot('N', { orientations: 1 }), 350, 370);
  });

  it('masque SpotAiR : N+NE (secteur idéal de -10° à +55°, traversant le zéro)', () => {
    expectSector('masque N/NE', makeSpot('N/NE', { orientations: 3 }), 350, 415);
  });

  it('masque SpotAiR : NO+N (secteur idéal de 305° à +10°, traversant le zéro)', () => {
    expectSector('masque NO/N', makeSpot('NO/N', { orientations: 1 + 128 }), 305, 370);
  });

  it('masque SpotAiR : E seul (secteur idéal 80° à 100°)', () => {
    expectSector('masque E', makeSpot('E', { orientations: 4 }), 80, 100);
  });

  it('masque SpotAiR : E+S (deux secteurs distincts)', () => {
    const spot = makeSpot('E/S', { orientations: 4 + 16 });
    expectSector('masque E/S — Est', spot, 80, 100); // secteur Est
    expectSector('masque E/S — Sud', spot, 170, 190); // secteur Sud
  });

  it('masque SpotAiR : toutes les directions (volable quel que soit le vent)', () => {
    const spot = makeSpot('Toutes', { orientations: 255 });
    for (const direction of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const result = evaluate(spot, direction);
      expect(result.flyable, `${direction}° devrait être volable`).toBe(true);
      expect(result.reason).toBe('conditions OK');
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
});