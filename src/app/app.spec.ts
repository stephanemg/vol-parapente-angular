import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { App } from './app';
import { FlightReport, SiteResult } from './vol.models';
import { SpotsCacheService } from './spots-cache.service';
import { VolService } from './vol.service';

describe('App', () => {
  // On remplace l'API réseau pour que le test reste rapide et reproductible.
  const fakeReport: FlightReport = {
    radiusKm: 100,
    daysToShow: 1,
    now: { y: 2026, m: 12, d: 3, hh: 10, min: 30 },
    spots: [],
    results: [],
    errors: [],
    isEmpty: true,
  };
  const fakeVolService = {
    loadReport: vi.fn().mockResolvedValue(fakeReport),
    // Le composant lit cette ville au démarrage : le double doit l'exposer aussi.
    defaultCity: { label: 'Nantes', lat: 47.218, lon: -1.554 },
    formatCurrentTime: () => 'jeu 03/12/2026 10h30',
    formatWind: () => 'vent de test',
    formatForecastWind: (hours: SiteResult['days'][number]['hours']) =>
      `${hours[0]?.v ?? 'vide'} km/h`,
    formatOrientations: () => 'N',
    getWindowAnnotations: () => [],
    formatWindowDetail: () => 'détail de test',
    formatHour: (hour: number) => `${hour}h`,
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [{ provide: VolService, useValue: fakeVolService }],
    }).compileComponents();
  });

  it('should create the app', () => {
    const fixture = TestBed.createComponent(App);
    const app = fixture.componentInstance;
    expect(app).toBeTruthy();
  });

  it('affiche le titre français et les réglages initiaux', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('h1')?.textContent).toContain('Vols parapente');
    expect(compiled.querySelector('input')?.value).toBe('100');
    expect(compiled.querySelector('select')?.value).toBe('3');
  });

  it('démarre le chargement du rapport à la création du composant', async () => {
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    // loadReport reçoit aussi la ville de référence par défaut du service.
    expect(TestBed.inject(VolService).loadReport).toHaveBeenCalledWith(
      100,
      3,
      expect.objectContaining({ label: 'Nantes' }),
    );
  });

  it('relance le rapport automatiquement quand on choisit une suggestion de ville', async () => {
    const angers = { label: 'Angers, France', lat: 47.478, lon: -0.563 };
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    // Le premier chargement (ville par défaut) est déjà terminé ici.
    expect(TestBed.inject(VolService).loadReport).toHaveBeenCalledTimes(1);

    fixture.componentInstance.selectCity(angers);

    // La ville choisie devient la référence sans relancer Nominatim, et le rapport
    // s'actualise automatiquement pour les sites de cette nouvelle ville.
    expect(fixture.componentInstance.referenceCity().label).toBe('Angers, France');
    await vi.waitFor(() => {
      expect(TestBed.inject(VolService).loadReport).toHaveBeenCalledTimes(2);
    });
    expect(TestBed.inject(VolService).loadReport).toHaveBeenLastCalledWith(100, 3, angers);
  });

  it('affiche les prévisions de chaque site au lieu de répéter celles du premier', async () => {
    const makeResult = (name: string, km: number, speed: number): SiteResult => ({
      spot: {
        nom: name,
        lat: 47.218,
        lon: -1.554,
        km,
        url: null,
        orientations: 1,
        niveau: '',
        override: null,
      },
      forecast: {
        nowTime: null,
        currentSpeed: 10,
        currentDirection: 0,
        currentGust: 12,
        hours: [],
        sunDays: [],
      },
      flyable: false,
      reason: 'vent trop faible',
      speed: 10,
      direction: 0,
      gust: 12,
      source: 'Open-Meteo',
      goodHours: 0,
      days: [
        {
          date: { y: 2026, m: 12, d: 4 },
          label: 'Demain',
          hours: [
            {
              y: 2026,
              m: 12,
              d: 4,
              hh: 10,
              min: 0,
              t: '2026-12-04T10:00',
              v: speed,
              dir: 0,
              gust: speed + 2,
            },
          ],
          windows: [],
        },
      ],
    });
    const twoSiteReport: FlightReport = {
      ...fakeReport,
      isEmpty: false,
      results: [makeResult('Premier site', 10, 11), makeResult('Deuxième site', 20, 23)],
    };
    fakeVolService.loadReport.mockResolvedValue(twoSiteReport);

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    // La chaîne async de refresh() (ville → loadReport → signaux) se termine sur des
    // microtâches : un tick macrotâche + une détection forcée figent le DOM final.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    const forecastText = (fixture.nativeElement as HTMLElement).querySelectorAll(
      'main > section.card',
    )[1].textContent;

    expect(forecastText).toContain('11 km/h');
    expect(forecastText).toContain('23 km/h');
  });
});

describe('VolService — règles reprises du script Python', () => {
  const service = new VolService(new SpotsCacheService());
  const spot = {
    nom: 'Site de test',
    lat: 47.218,
    lon: -1.554,
    km: 0,
    url: null,
    orientations: 1,
    niveau: '',
    override: null,
  };

  it('garde le nom SpotAiR le plus long et le nom spécial de Gohaud', () => {
    expect(service.selectDisplayName(['A', 'Site de test'])).toBe('Site de test');
    expect(service.selectDisplayName(['Saint-Michel-Chef-Chef', 'Gohaud'])).toBe('Plage de Gohaud');
  });

  it('respecte les seuils de vitesse et les rafales', () => {
    expect(service.evaluateMoment(9, 0, { ...spot, gust: 10 }).reason).toBe(
      'vent trop faible (9 km/h)',
    );
    expect(service.evaluateMoment(10, 0, { ...spot, gust: 20 }).flyable).toBe(true);
    expect(service.evaluateMoment(10, 0, { ...spot, gust: 21 }).reason).toContain(
      'rafales trop irrégulières',
    );
    expect(service.evaluateMoment(30, 0, { ...spot, gust: 30 }).reason).toBe(
      'conditions difficiles',
    );
  });

  it('ne forme une fenêtre qu’avec deux heures consécutives volables', () => {
    const hours = [10, 11, 13].map((hh) => ({
      y: 2026,
      m: 12,
      d: 3,
      hh,
      min: 0,
      t: `2026-12-03T${String(hh).padStart(2, '0')}:00`,
      v: 12,
      dir: 0,
      gust: 16,
    }));

    const windows = service.windowsForDay(hours, spot);
    expect(windows).toHaveLength(1);
    expect(windows[0].map((hour) => hour.hh)).toEqual([10, 11]);
  });
});

describe('App — lien vers la page SpotAiR du site', () => {
  const spotairUrl = 'https://www.spotair.mobi/spot/42834';
  const loadReport = vi.fn();

  /** Rapport de test dont l'unique site expose (ou non) son URL SpotAiR. */
  function buildReport(url: string | null): FlightReport {
    const spot = {
      nom: 'Premier site',
      lat: 47.218,
      lon: -1.554,
      km: 10,
      url,
      orientations: 1,
      niveau: '',
      override: null,
    };
    return {
      radiusKm: 100,
      daysToShow: 3,
      now: { y: 2026, m: 12, d: 3, hh: 10, min: 30 },
      spots: [spot],
      results: [
        {
          spot,
          forecast: {
            nowTime: null,
            currentSpeed: 15,
            currentDirection: 0,
            currentGust: 20,
            hours: [],
            sunDays: [],
          },
          flyable: true,
          reason: 'conditions OK',
          speed: 15,
          direction: 0,
          gust: 20,
          source: 'Open-Meteo',
          goodHours: 0,
          days: [
            {
              date: { y: 2026, m: 12, d: 4 },
              label: 'Demain',
              hours: [
                {
                  y: 2026,
                  m: 12,
                  d: 4,
                  hh: 10,
                  min: 0,
                  t: '2026-12-04T10:00',
                  v: 15,
                  dir: 0,
                  gust: 20,
                },
                {
                  y: 2026,
                  m: 12,
                  d: 4,
                  hh: 11,
                  min: 0,
                  t: '2026-12-04T11:00',
                  v: 15,
                  dir: 0,
                  gust: 20,
                },
              ],
              windows: [],
            },
          ],
        },
      ],
      errors: [],
      isEmpty: false,
    };
  }

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        {
          provide: VolService,
          useValue: {
            loadReport,
            // Le composant lit la ville par défaut du service dans son titre.
            defaultCity: { label: 'Nantes', lat: 47.218, lon: -1.554 },
            formatCurrentTime: () => 'jeu 03/12/2026 10h30',
            formatWind: (speed?: number | null) => `${speed ?? 'vide'} km/h`,
            formatForecastWind: (hours: SiteResult['days'][number]['hours']) =>
              hours.length === 0
                ? 'vent nul'
                : `de ${Math.min(...hours.map((hour) => hour.v))} à ${Math.max(...hours.map((hour) => hour.v))} km/h`,
            formatOrientations: () => 'N',
            getWindowAnnotations: () => [],
            formatWindowDetail: () => '',
            formatHour: (hour: number) => `${hour}h`,
          },
        },
      ],
    }).compileComponents();
  });

  it('affiche le nom du site comme lien vers sa page SpotAiR', async () => {
    loadReport.mockResolvedValue(buildReport(spotairUrl));

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    // La chaîne async de refresh() (ville → loadReport → signaux) se termine sur des
    // microtâches : un tick macrotâche + une détection forcée figent le DOM final.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    // Le nom est relié à la page publique du site dans chaque carte qui l'affiche.
    const links = Array.from(compiled.querySelectorAll<HTMLAnchorElement>('a.name'));
    expect(links.length).toBeGreaterThan(0);
    for (const link of links) {
      expect(link.textContent).toContain('Premier site');
      expect(link.getAttribute('href')).toBe(spotairUrl);
      // Le lien reste dans l'onglet : le bouton « retour » ramène à l'application.
      expect(link.hasAttribute('target')).toBe(false);
    }
  });

  it("affiche un simple nom quand l'URL SpotAiR est inconnue", async () => {
    loadReport.mockResolvedValue(buildReport(null));

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    // La chaîne async de refresh() (ville → loadReport → signaux) se termine sur des
    // microtâches : un tick macrotâche + une détection forcée figent le DOM final.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelectorAll('a.name').length).toBe(0);
    expect(compiled.querySelector('.name')?.textContent).toContain('Premier site');
  });
});

describe('App — animation de chargement des prévisions', () => {
  const loadReport = vi.fn();
  const emptyReport: FlightReport = {
    radiusKm: 100,
    daysToShow: 3,
    now: { y: 2026, m: 12, d: 3, hh: 10, min: 30 },
    spots: [],
    results: [],
    errors: [],
    isEmpty: true,
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        {
          provide: VolService,
          useValue: {
            loadReport,
            // Le composant lit la ville par défaut du service dans son titre.
            defaultCity: { label: 'Nantes', lat: 47.218, lon: -1.554 },
            formatCurrentTime: () => 'jeu 03/12/2026 10h30',
            formatWind: (speed?: number | null) => `${speed ?? 'vide'} km/h`,
            formatForecastWind: (hours: SiteResult['days'][number]['hours']) =>
              hours.length === 0
                ? 'vent nul'
                : `de ${Math.min(...hours.map((hour) => hour.v))} à ${Math.max(...hours.map((hour) => hour.v))} km/h`,
            formatOrientations: () => 'N',
            getWindowAnnotations: () => [],
            formatWindowDetail: () => '',
            formatHour: (hour: number) => `${hour}h`,
          },
        },
      ],
    }).compileComponents();
  });

  it('affiche la barre de chargement pendant le rapport et la masque une fois terminé', async () => {
    let resolveReport!: (report: FlightReport) => void;
    // Le rapport reste volontairement en attente pour observer l'état de chargement.
    loadReport.mockReturnValue(
      new Promise<FlightReport>((resolve) => {
        resolveReport = resolve;
      }),
    );

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    const compiled = fixture.nativeElement as HTMLElement;

    expect(compiled.querySelector('.loading-bar')).not.toBeNull();

    resolveReport(emptyReport);
    await fixture.whenStable();
    fixture.detectChanges();

    expect(compiled.querySelector('.loading-bar')).toBeNull();
  });
});
