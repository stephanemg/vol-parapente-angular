import { ComponentFixture, TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { App } from './app';
import { AutoRefreshService } from './auto-refresh.service';
import { FlightReport, SiteResult } from './vol.models';
import { CookieService } from './cookie.service';
import { VolService } from './vol.service';

/** Efface tous les cookies : chaque test repart d'un navigateur vierge. */
function clearAllCookies(): void {
  document.cookie.split(';').forEach((pair) => {
    const name = pair.split('=')[0]?.trim() ?? '';
    if (name !== '') {
      document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    }
  });
}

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
    // Le graphique évalue chaque instant et son orientation face au site : le double
    // doit reproduire ces deux méthodes pour que les computed du composant tournent.
    evaluateMoment: (speed: number | null): { flyable: boolean; reason: string } => {
      if (speed === null) {
        return { flyable: false, reason: 'pas de données' };
      }
      if (speed < 10) {
        return { flyable: false, reason: `vent trop faible (${speed} km/h)` };
      }
      if (speed >= 35) {
        return { flyable: true, reason: 'conditions difficiles' }; // bande difficile
      }
      return { flyable: true, reason: 'conditions OK' };
    },
    orientationStatus: (direction: number | null): 'ok' | 'limit' | 'no' => {
      if (direction === null) {
        return 'no';
      }
      // Site de test : secteur idéal 0°→45°, marge tolérée ±10°.
      if (direction >= 0 && direction <= 45) {
        return 'ok';
      }
      const margin = 10;
      if (direction > -margin && direction < margin + 45 + margin) {
        // Dans la marge avant ou après le secteur idéal.
        return direction >= 45 || direction <= 45 ? 'limit' : 'no';
      }
      return 'no';
    },
    get orientationMarginDegrees(): number {
      return 10;
    },
    // Site de test « Puy de Dôme » : deux orientations N (0°) et NE (45°).
    orientationSectorsForDisplay: () => [[0, 45] as const],

    // Statut de force du vent pour les barres du graphe, mêmes seuils que le service.
    windForceStatus: (speed: number | null): 'weak' | 'ok' | 'difficult' | 'no' => {
      if (speed === null || speed > 35) return 'no';
      if (speed < 15) return 'weak';
      return speed >= 25 ? 'difficult' : 'ok';
    },
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    clearAllCookies();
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
      stationDistanceKm: null,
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

  it('met en valeur les sites volables avec avertissement dans « En ce moment »', async () => {
    const makeResult = (name: string, flyable: boolean, reason: string): SiteResult => ({
      spot: {
        nom: name,
        lat: 47.218,
        lon: -1.554,
        km: 10,
        url: null,
        orientations: 1,
        niveau: '',
        override: null,
      },
      forecast: {
        nowTime: null,
        currentSpeed: 20,
        currentDirection: 0,
        currentGust: 25,
        hours: [],
        sunDays: [],
      },
      flyable,
      reason,
      speed: 20,
      direction: 0,
      gust: 25,
      source: 'Open-Meteo',
      stationDistanceKm: null,
      goodHours: 0,
      days: [
        { date: { y: 2026, m: 12, d: 4 }, label: 'Demain', hours: [], windows: [] },
      ],
    });
    fakeVolService.loadReport.mockResolvedValue({
      ...fakeReport,
      isEmpty: false,
      results: [
        makeResult('Site OK', true, 'conditions OK'),
        makeResult('Site limité', true, 'vent faible'),
        makeResult('Site refusé', false, 'vent trop fort (40 km/h)'),
      ],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    // La chaîne async de refresh() se termine sur des microtâches : un tick macrotâche +
    // une détection forcée figent le DOM final.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    const sites = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('main > section.card')[0].querySelectorAll('.site'),
    );
    expect(sites.length).toBe(3);
    // Sans avertissement : le texte « volable » reste neutre.
    expect(sites[0]?.textContent).toContain('volable');
    expect(sites[0]?.querySelector('.warning')).toBeNull();
    // Volable avec avertissement : l'indication est soulignée comme dans les prévisions.
    const warning = sites[1]?.querySelector('.warning');
    expect(warning?.textContent).toBe('vent faible');
    // Non volable : la raison reste affichée sans mise en valeur.
    expect(sites[2]?.textContent).toContain('vent trop fort (40 km/h)');
    expect(sites[2]?.querySelector('.warning')).toBeNull();

    // Comme sur les prévisions, l'indication précède la mesure du vent.
    const detailsTexts = sites.map((site) => site.querySelector('.details')?.textContent ?? '');
    for (const [status, index] of [['volable', 0], ['vent faible', 1], ['vent trop fort', 2]] as const) {
      const text = detailsTexts[index] ?? '';
      expect(text.indexOf(status)).toBeGreaterThanOrEqual(0);
      // « vent de test » est la mesure produite par le double du service.
      expect(text.indexOf(status)).toBeLessThan(text.indexOf('vent de test'));
    }
  });

  it('colore le relevé « en ce moment » selon la distance de la station au site', async () => {
    const makeSitedResult = (name: string, stationDistanceKm: number | null): SiteResult => ({
      spot: {
        nom: name,
        lat: 47.218,
        lon: -1.554,
        km: 10,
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
      flyable: true,
      reason: 'conditions OK',
      speed: 10,
      direction: 0,
      gust: 12,
      source: `station ${name}`,
      stationDistanceKm,
      goodHours: 0,
      days: [],
    });
    fakeVolService.loadReport.mockResolvedValue({
      ...fakeReport,
      isEmpty: false,
      results: [
        makeSitedResult('Sans station', null),
        makeSitedResult('Près', 8),
        makeSitedResult('Limite', 15),
        makeSitedResult('Exactement 20', 20),
        makeSitedResult('Loin', 25),
      ],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    // La chaîne async de refresh() se termine sur des microtâches : un tick macrotâche +
    // une détection forcée figent le DOM final.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    const sourceSpans = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('main > section.card')[0].querySelectorAll('.source'),
    );
    expect(sourceSpans.length).toBe(5);
    // Sans station ou à ≤ 10 km : le relevé reste neutre.
    expect(sourceSpans[0]?.classList.contains('limit')).toBe(false);
    expect(sourceSpans[0]?.classList.contains('far')).toBe(false);
    expect(sourceSpans[1]?.classList.contains('limit')).toBe(false);
    expect(sourceSpans[1]?.classList.contains('far')).toBe(false);
    // Au-delà de 10 km jusqu'à 20 km inclus : orange.
    expect(sourceSpans[2]?.classList.contains('limit')).toBe(true);
    expect(sourceSpans[2]?.classList.contains('far')).toBe(false);
    expect(sourceSpans[3]?.classList.contains('limit')).toBe(true);
    expect(sourceSpans[3]?.classList.contains('far')).toBe(false);
    // Au-delà de 20 km : rouge.
    expect(sourceSpans[4]?.classList.contains('far')).toBe(true);
  });

  /** Construit un SiteResult complet pour tester le panneau du graphe. */
  function makeChartSite(): SiteResult {
    const spot = {
      nom: 'Puy de Dôme',
      lat: 45.79,
      lon: 2.96,
      km: 10,
      url: null,
      orientations: 3, // N+NE : secteur idéal centré sur 0°→45°.
      niveau: 'Bon',
      override: null,
    };
    return {
      spot,
      forecast: { nowTime: null, currentSpeed: 12, currentDirection: 20, currentGust: 20, hours: [], sunDays: [] },
      flyable: true,
      reason: 'conditions OK',
      speed: 12,
      direction: 20,
      gust: 20,
      source: 'test',
      stationDistanceKm: null,
      goodHours: 3,
      days: [
        {
          date: { y: 2026, m: 12, d: 4 },
          label: 'jeu 04/12',
          hours: [
            { y: 2026, m: 12, d: 4, hh: 9, min: 0, t: '', v: 15, dir: 30, gust: 22 },
            { y: 2026, m: 12, d: 4, hh: 10, min: 0, t: '', v: 20, dir: 40, gust: 28 },
            { y: 2026, m: 12, d: 4, hh: 11, min: 0, t: '', v: 35, dir: 90, gust: 45 },
          ],
          windows: [],
        },
      ],
      currentHour: [
        { y: 2026, m: 12, d: 4, hh: 7, min: 0, t: '', v: 8, dir: 10, gust: 15 },
        { y: 2026, m: 12, d: 4, hh: 8, min: 0, t: '', v: 10, dir: 20, gust: 18 },
      ],
    };
  }

  it('ouvre le panneau du graphe quand on clique sur un lien « Graphe »', async () => {
    fakeVolService.loadReport.mockResolvedValueOnce({
      ...fakeReport,
      isEmpty: false,
      results: [makeChartSite()],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    // La chaîne async de refresh() se termine sur des microtâches : un tick macrotâche fige le DOM.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    const link = compiled.querySelector('.chart-link') as HTMLButtonElement;
    expect(link).not.toBeNull();
    expect(link.textContent?.trim()).toBe('Graphe');

    // Aucun panneau n'est ouvert au départ.
    expect(compiled.querySelector('.chart-panel')).toBeNull();

    // Un clic ouvre le panneau du site choisi.
    link.click();
    fixture.detectChanges();

    const panel = compiled.querySelector('.chart-panel') as HTMLElement;
    expect(panel).not.toBeNull();
    expect(panel.querySelector('h2')?.textContent).toContain('Puy de Dôme');
  });

  it('ferme le panneau du graphe via le bouton « Fermer »', async () => {
    fakeVolService.loadReport.mockResolvedValueOnce({
      ...fakeReport,
      isEmpty: false,
      results: [makeChartSite()],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    (compiled.querySelector('.chart-link') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(compiled.querySelector('.chart-panel')).not.toBeNull();

    const close = compiled.querySelector('#chart-close') as HTMLButtonElement;
    expect(close.textContent?.trim()).toBe('Fermer');
    close.click();
    fixture.detectChanges();

    expect(compiled.querySelector('.chart-panel')).toBeNull();
  });

  it('resynchronise le graphe ouvert quand les prévisions sont rechargées', async () => {
    fakeVolService.loadReport.mockResolvedValueOnce({
      ...fakeReport,
      isEmpty: false,
      results: [makeChartSite()],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    // La chaîne async de refresh() se termine sur des microtâches : un tick macrotâche fige le DOM.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    // On ouvre le panneau du graphe pour le site de test.
    (compiled.querySelector('.chart-link') as HTMLButtonElement).click();
    fixture.detectChanges();
    const app = fixture.componentInstance;
    expect(app.chartResult()?.speed).toBe(12);

    // Actualisation silencieuse : le même site revient avec des vitesses mises à jour.
    fakeVolService.loadReport.mockResolvedValueOnce({
      ...fakeReport,
      isEmpty: false,
      results: [{ ...makeChartSite(), speed: 34 }],
    });
    await app.refresh(true);

    // Le graphe affiche désormais les nouvelles données au lieu de valeurs périmées.
    expect(app.chartResult()?.speed).toBe(34);
    fixture.destroy();
  });

  it('garde le contenu affiché pendant une actualisation silencieuse sans voile bloquant', async () => {
    fakeVolService.loadReport.mockResolvedValueOnce({
      ...fakeReport,
      isEmpty: false,
      results: [makeChartSite()],
    });
    let resolveSilent!: (report: FlightReport) => void;
    // L'actualisation silencieuse reste volontairement en attente.
    fakeVolService.loadReport.mockReturnValueOnce(
      new Promise<FlightReport>((resolve) => {
        resolveSilent = resolve;
      }),
    );

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const app = fixture.componentInstance;
    expect(app.report()?.results).toHaveLength(1);
    // On efface la fraîcheur pour vérifier qu'une lecture réussie la repose ensuite.
    TestBed.inject(AutoRefreshService).lastUpdateAt.set(null);

    void app.refresh(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    // Aucune donnée précédente n'est effacée et aucun voile de chargement n'apparaît.
    expect(TestBed.inject(VolService).loadReport).toHaveBeenCalledTimes(2);
    expect(app.isLoading()).toBe(false);
    expect(app.report()?.results).toHaveLength(1);
    const compiled = fixture.nativeElement as HTMLElement;
    expect(compiled.querySelector('main')?.classList.contains('is-loading')).toBe(false);

    resolveSilent({ ...fakeReport, isEmpty: false, results: [makeChartSite()] });
    await new Promise((resolve) => setTimeout(resolve, 0));

    // Les nouvelles données sont en place et le site est marqué comme fraîchement informé.
    expect(app.report()).not.toBeNull();
    expect(TestBed.inject(AutoRefreshService).lastUpdateAt()).not.toBeNull();
    fixture.destroy();
  });

  it("conserve les données précédentes quand l'actualisation silencieuse échoue", async () => {
    fakeVolService.loadReport.mockResolvedValueOnce({
      ...fakeReport,
      isEmpty: false,
      results: [makeChartSite()],
    });
    // Puis le réseau tombe pendant l'actualisation automatique.
    fakeVolService.loadReport.mockRejectedValueOnce(new Error('réseau'));

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const app = fixture.componentInstance;

    await app.refresh(true);

    // Les anciennes données restent affichées et le message le précise.
    expect(app.report()?.results).toHaveLength(1);
    expect(app.statusMessage()).toContain('données précédentes conservées');
    expect(app.isLoading()).toBe(false);
    fixture.destroy();
  });

  it('affiche une observation unique dans le contexte « En ce moment »', async () => {
    fakeVolService.loadReport.mockResolvedValueOnce({
      ...fakeReport,
      isEmpty: false,
      results: [makeChartSite()],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    // Le premier lien « Graphe » dans la zone EN CE MOMENT ouvre les observations uniquement.
    (compiled.querySelector('.chart-link') as HTMLButtonElement).click();
    fixture.detectChanges();

    const app = fixture.componentInstance;
    expect(app.chartDayIndex()).toBeNull();
    // makeChartSite() a 2 heures passées + l'observation en direct.
    expect(app.chartPoints()).toHaveLength(3);
    // Le dernier point est l'observation en direct.
    expect(app.chartPoints()[app.chartPoints().length - 1].isObs).toBe(true);
  });

  it('affiche les heures de prévision du jour quand on clique depuis PRÉVISIONS — AUJOURD\'HUI', async () => {
    fakeVolService.loadReport.mockResolvedValueOnce({
      ...fakeReport,
      isEmpty: false,
      results: [makeChartSite()],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    // Le deuxième lien « Graphe » (dans PRÉVISIONS — AUJOURD'HUI) affiche le jour d'aujourd'hui.
    const links = compiled.querySelectorAll('.chart-link');
    expect(links.length).toBeGreaterThanOrEqual(2);
    (links[1] as HTMLButtonElement).click();
    fixture.detectChanges();

    const app = fixture.componentInstance;
    expect(app.chartDayIndex()).toBe(0);
    // makeChartSite() a 3 heures pour aujourd'hui, pas de point obs.
    expect(app.chartPoints()).toHaveLength(3);
    expect(app.chartPoints().every((p) => !p.isObs)).toBe(true);
  });

  it('dessine une barre par heure, colorée selon le statut volable', async () => {
    fakeVolService.loadReport.mockResolvedValueOnce({
      ...fakeReport,
      isEmpty: false,
      results: [makeChartSite()],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    // On ouvre directement le graphe pour aujourd'hui (3 heures dans makeChartSite).
    const app = fixture.componentInstance;
    const result = app.report()?.results[0];
    if (result !== undefined) {
      app.openChart(result, 0);
    }
    fixture.detectChanges();

    // Une colonne par heure de prévision, pas d'observation.
    expect(compiled.querySelectorAll('.chart-col').length).toBe(3);
    expect(compiled.querySelector('.chart-col.is-obs')).toBeNull();

    // Les barres portent la classe du statut et une hauteur en pourcentage.
    const bars = compiled.querySelectorAll<HTMLElement>('.chart-bar');
    expect(bars.length).toBe(3);
    for (const bar of bars) {
      expect(
        bar.classList.contains('ok') || bar.classList.contains('difficult') || bar.classList.contains('no'),
      ).toBe(true);
      expect(bar.style.height).toMatch(/%$/);
    }

    // L'échelle du graphe est exposée et strictement positive.
    expect(app.chartScale()).toBeGreaterThan(0);
  });

  it("détaille dans l'info-bulle l'intervalle couvert par chaque colonne", async () => {
    fakeVolService.loadReport.mockResolvedValueOnce({
      ...fakeReport,
      isEmpty: false,
      results: [makeChartSite()],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();

    // On ouvre directement le graphe pour aujourd'hui (3 heures dans makeChartSite).
    const app = fixture.componentInstance;
    const result = app.report()?.results[0];
    if (result !== undefined) {
      app.openChart(result, 0);
    }
    fixture.detectChanges();

    const compiled = fixture.nativeElement as HTMLElement;
    const titles = [...compiled.querySelectorAll<HTMLElement>('.chart-col')].map((col) => col.title);
    // makeChartSite() a des heures à 9h, 10h et 11h : chaque info-bulle cite l'intervalle
    // complet de la colonne, pour ne pas lire « 11h » comme la fin du créneau.
    expect(titles[0]).toContain('9h → 10h');
    expect(titles[1]).toContain('10h → 11h');
    expect(titles[2]).toContain('11h → 12h');
  });
  it('trace une ligne de repère à 15 km/h sur le graphe des forces', async () => {
    fakeVolService.loadReport.mockResolvedValueOnce({
      ...fakeReport,
      isEmpty: false,
      results: [makeChartSite()],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    // Le lien « Graphe » ouvre le panneau avec les heures de prévision.
    (compiled.querySelector('.chart-link') as HTMLButtonElement).click();
    fixture.detectChanges();

    const app = fixture.componentInstance;
    expect(app.chartRefLineKmh).toBe(15);
    // Une ligne de repère par colonne, positionnée selon l'échelle du graphe.
    const lines = compiled.querySelectorAll('.chart-ref-line');
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.length).toBe(app.chartPoints().length);
    // Position attendue : 15 km/h rapporté à l'échelle, arrondie en pourcentage.
    const expected = Math.round((15 / app.chartScale()) * 100);
    for (const line of lines) {
      expect((line as HTMLElement).style.bottom).toBe(`${expected}%`);
    }
  });

  it('affiche la légende conditionnelle selon le contexte du graphe', async () => {
    fakeVolService.loadReport.mockResolvedValueOnce({
      ...fakeReport,
      isEmpty: false,
      results: [makeChartSite()],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    // Graphe « En ce moment » (dayIndex=null) → mentionne « obs » (relevés passés et présents).
    const app = fixture.componentInstance;
    const result = app.report()?.results[0];
    if (result !== undefined) {
      app.openChart(result, null);
    }
    fixture.detectChanges();
    let caption = compiled.querySelector('p.muted')?.textContent ?? '';
    expect(caption).toContain('Relevés passés et présents');

    // Graphe de prévisions (dayIndex=0) → mentionne les prévisions Open-Meteo.
    if (result !== undefined) {
      app.openChart(result, 0);
    }
    fixture.detectChanges();
    caption = compiled.querySelector('p.muted')?.textContent ?? '';
    expect(caption).toContain('Prévisions par Open-Meteo');
  });

  it('construit la rose des vents en bagues horaires proportionnelles aux points', async () => {
    fakeVolService.loadReport.mockResolvedValueOnce({
      ...fakeReport,
      isEmpty: false,
      results: [makeChartSite()],
    });

    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const compiled = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    const app = fixture.componentInstance;
    // On ouvre directement le graphe pour aujourd'hui (3 heures dans makeChartSite).
    const result = app.report()?.results[0];
    if (result !== undefined) {
      app.openChart(result, 0);
    }
    fixture.detectChanges();

    // Les points du graphe : les heures de prévision uniquement.
    expect(app.chartPoints()).toHaveLength(3);

    // Une bague par point, chaque couronne plus éloignée que la précédente.
    const radii = app.compassRingRadii();
    expect(radii).toHaveLength(3);
    for (let i = 1; i < radii.length; i += 1) {
      expect(radii[i]).toBeGreaterThan(radii[i - 1]);
    }

    // La géométrie reste centrée sur zéro et assez large pour les cardinaux.
    const viewBox = app.compassViewBox().split(' ').map(Number);
    expect(viewBox[0]).toBeLessThan(0);
    expect(viewBox[1]).toBeLessThan(0);
    expect(app.compassPixelSize()).toBeGreaterThan(0);

    // Les secteurs du site sont posés sur le disque (vert idéal, orange marge).
    const sectors = app.compassSectors();
    expect(sectors.length).toBeGreaterThan(0);
    for (const sector of sectors) {
      expect(sector.d.startsWith('M')).toBe(true); // chemin SVG valide
      expect(sector.status === 'ok' || sector.status === 'limit').toBe(true);
    }

    // Les graduations horaires suivent les heures clés du jour sélectionné.
    const ticks = app.compassTimeTicks();
    expect(ticks.length).toBeGreaterThan(0);
    // makeChartSite() a des heures à 9h, 10h et 11h ; le format est "9h", "10h", etc.
    expect(ticks[0].text).toMatch(/^\d+h$/); // Une heure au format numérique avec h.
  });
});

describe('App — consentement aux cookies et ville mémorisée', () => {
  const loadReport = vi.fn();
  // Double de Nominatim : chaque test pilote la liste des villes proposées.
  const searchCities = vi.fn();
  // Rapport vide : seul le comportement des cookies intéresse ces tests.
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
    clearAllCookies();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [
        {
          provide: VolService,
          useValue: {
            loadReport,
            searchCities,
            defaultCity: { label: 'Nantes', lat: 47.218, lon: -1.554 },
            formatCurrentTime: () => 'jeu 03/12/2026 10h30',
            formatWind: (speed?: number | null) => `${speed ?? 'vide'} km/h`,
            formatForecastWind: (hours: SiteResult['days'][number]['hours']) =>
              hours.length === 0
                ? 'vent nul'
                : `de ${Math.min(...hours.map((hour) => hour.v))} à ${Math.max(
                    ...hours.map((hour) => hour.v),
                  )} km/h`,
            formatOrientations: () => 'N',
            getWindowAnnotations: () => [],
            formatWindowDetail: () => '',
            formatHour: (hour: number) => `${hour}h`,
          },
        },
      ],
    }).compileComponents();
  });

  // Crée un composant propre : les cookies posés avant l'appel sont lus au démarrage.
  async function createApp(): Promise<{
    fixture: ComponentFixture<App>;
    compiled: HTMLElement;
  }> {
    loadReport.mockResolvedValue(emptyReport);
    const fixture = TestBed.createComponent(App);
    await fixture.whenStable();
    return { fixture, compiled: fixture.nativeElement as HTMLElement };
  }

  it('demande le consentement une seule fois, sans stocker de ville', async () => {
    const { fixture, compiled } = await createApp();

    // Première visite : la question est posée et rien n'est encore stocké.
    expect(compiled.querySelector('.cookie-banner')).not.toBeNull();
    expect(document.cookie).not.toContain('vol-parapente-consent');

    document.getElementById('cookie-yes')?.click();
    fixture.detectChanges();

    // Le consentement est mémorisé et la bannière disparaît du DOM.
    expect(new CookieService().getConsent()).toBe('yes');
    expect(compiled.querySelector('.cookie-banner')).toBeNull();
    // Sans ville choisie, rien n'est mémorisé.
    expect(document.cookie).not.toContain('vol-parapente-city');

    // Un rechargement (nouveau composant) ne repose pas la question.
    fixture.destroy();
    const again = await createApp();
    expect(again.compiled.querySelector('.cookie-banner')).toBeNull();
  });

  it('précharge la ville mémorisée et ne repose pas la question', async () => {
    // Le visiteur revient avec un consentement et une ville déjà enregistrés.
    const service = new CookieService();
    service.setConsent(true);
    service.storePreferredCity({ label: 'Angers, France', lat: 47.478, lon: -0.563 });

    const { compiled } = await createApp();

    expect(compiled.querySelector('.cookie-banner')).toBeNull(); // déjà consenti.
    const cityInput = compiled.querySelector<HTMLInputElement>('#city');
    expect(cityInput?.value).toBe('Angers, France');
    // La recherche démarre sur la ville mémorisée.
    expect(loadReport).toHaveBeenCalledWith(
      100,
      3,
      expect.objectContaining({ label: 'Angers, France' }),
    );
  });

  it('refuse les cookies sans bloquer le rapport', async () => {
    const { fixture, compiled } = await createApp();

    document.getElementById('cookie-no')?.click();
    fixture.detectChanges();

    expect(new CookieService().getConsent()).toBe('no');
    expect(compiled.querySelector('.cookie-banner')).toBeNull();
    // Le refus n'empêche pas le rapport : il est chargé sur la ville par défaut.
    expect(loadReport).toHaveBeenCalledWith(
      100,
      3,
      expect.objectContaining({ label: 'Nantes' }),
    );
  });

  it("repose la question quand l'utilisateur change d'avis", async () => {
    const service = new CookieService();
    service.setConsent(true);
    service.storePreferredCity({ label: 'Angers, France', lat: 47.478, lon: -0.563 });

    const { fixture, compiled } = await createApp();
    expect(compiled.querySelector('.cookie-banner')).toBeNull(); // déjà consenti.

    document.getElementById('cookie-reset')?.click();
    fixture.detectChanges();

    // La bannière revient et la décision précédente est effacée.
    expect(compiled.querySelector('.cookie-banner')).not.toBeNull();
    expect(new CookieService().hasConsentDecision()).toBe(false);
  });

  it('parcourt tout le cycle cookies et ville dans un navigateur simulé', async () => {
    const angers = { label: 'Angers, France', lat: 47.478, lon: -0.563 };
    searchCities.mockResolvedValue([angers]);

    // --- Première visite : la question est posée et l'utilisateur refuse d'abord.
    const first = await createApp();
    expect(first.compiled.querySelector('.cookie-banner')).not.toBeNull();
    document.getElementById('cookie-no')?.click();
    first.fixture.detectChanges();

    // Le refus est conservé ; sans consentement, rien n'est mémorisable.
    expect(new CookieService().getConsent()).toBe('no');
    expect(document.cookie).not.toContain('vol-parapente-city');

    // --- Rechargement : le navigateur garde les cookies, la question ne se repose pas.
    first.fixture.destroy();
    const second = await createApp();
    expect(second.compiled.querySelector('.cookie-banner')).toBeNull();
    expect((second.compiled.querySelector('#city') as HTMLInputElement).value).toBe('Nantes');

    // --- L'utilisateur change d'avis via le pied de page, puis accepte.
    document.getElementById('cookie-reset')?.click();
    second.fixture.detectChanges();
    expect(second.compiled.querySelector('.cookie-banner')).not.toBeNull();
    document.getElementById('cookie-yes')?.click();
    second.fixture.detectChanges();
    expect(new CookieService().getConsent()).toBe('yes');

    // --- Il tape « Angers » et choisit la suggestion du double de Nominatim.
    const cityInput = second.compiled.querySelector('#city') as HTMLInputElement;
    cityInput.value = 'Angers';
    cityInput.dispatchEvent(new Event('input'));

    // Le délai de frappe (400 ms) est réel dans jsdom : on attend un bouton actif.
    await vi.waitFor(
      () => {
        second.fixture.detectChanges();
        expect(second.compiled.querySelector<HTMLButtonElement>('.suggestions button')?.disabled).toBe(false);
      },
      { timeout: 3000 },
    );

    second.compiled.querySelector<HTMLButtonElement>('.suggestions button')?.click();
    await vi.waitFor(
      () => expect(loadReport).toHaveBeenLastCalledWith(100, 3, angers),
      { timeout: 3000 },
    );

    // La ville choisie est maintenant mémorisée pour la prochaine visite.
    expect(document.cookie).toContain('vol-parapente-city');

    // --- Rechargement final : même brouillon de cookies, page rechargée → Angers préchargé.
    second.fixture.destroy();
    const third = await createApp();
    expect(third.compiled.querySelector('.cookie-banner')).toBeNull();
    expect((third.compiled.querySelector('#city') as HTMLInputElement).value).toBe('Angers, France');
    expect(loadReport).toHaveBeenLastCalledWith(100, 3, angers);
  });
});

describe('VolService — règles de calcul du rapport', () => {
  const service = new VolService();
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
    // De 10 à 15 km/h : volable mais signalé « vent faible » ; à 15 km/h, conditions OK.
    const weakWind = service.evaluateMoment(12, 0, { ...spot, gust: 16 });
    expect(weakWind.flyable).toBe(true);
    expect(weakWind.reason).toContain('vent faible');
    expect(service.evaluateMoment(15, 0, { ...spot, gust: 20 }).reason).toBe('conditions OK');
    expect(service.evaluateMoment(10, 0, { ...spot, gust: 20 }).flyable).toBe(true);
    expect(service.evaluateMoment(10, 0, { ...spot, gust: 21 }).reason).toContain(
      'rafales trop irrégulières',
    );
    expect(service.evaluateMoment(30, 0, { ...spot, gust: 30 }).reason).toBe(
      'conditions difficiles',
    );
    // La bande difficile s'étend jusqu'à 35 km/h ; au-delà le site est non volable.
    const strongWind = service.evaluateMoment(35, 0, { ...spot, gust: 40 });
    expect(strongWind.flyable).toBe(true);
    expect(strongWind.reason).toContain('conditions difficiles');
    const tooStrong = service.evaluateMoment(36, 0, { ...spot, gust: 42 });
    expect(tooStrong.flyable).toBe(false);
    expect(tooStrong.reason).toContain('vent trop fort');
  });

  it('forme une fenêtre avec au moins une heure volable', () => {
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
    // Maintenant : heures 10-11 forment une fenêtre, et l'heure 13 forme aussi sa propre fenêtre.
    expect(windows).toHaveLength(2);
    expect(windows[0].map((hour) => hour.hh)).toEqual([10, 11]);
    expect(windows[1].map((hour) => hour.hh)).toEqual([13]);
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
          stationDistanceKm: null,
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
    clearAllCookies();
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
    clearAllCookies();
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
