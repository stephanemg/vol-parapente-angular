import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { App } from './app';
import { FlightReport, SiteResult } from './vol.models';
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
    expect(TestBed.inject(VolService).loadReport).toHaveBeenCalledWith(100, 3);
  });

  it('affiche les prévisions de chaque site au lieu de répéter celles du premier', async () => {
    const makeResult = (name: string, km: number, speed: number): SiteResult => ({
      spot: {
        nom: name,
        lat: 47.218,
        lon: -1.554,
        km,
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
    const forecastText = (fixture.nativeElement as HTMLElement).querySelectorAll(
      'main > section.card',
    )[1].textContent;

    expect(forecastText).toContain('11 km/h');
    expect(forecastText).toContain('23 km/h');
  });
});

describe('VolService — règles reprises du script Python', () => {
  const service = new VolService();
  const spot = {
    nom: 'Site de test',
    lat: 47.218,
    lon: -1.554,
    km: 0,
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
