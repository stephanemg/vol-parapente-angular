import { Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';



import { FormField, form, max, min } from '@angular/forms/signals';



import {



  DayForecast,



  FlightEvaluation,



  FlightReport,



  ReferenceCity,



  SiteResult,



  Spot,



} from './vol.models';






import { CookieService } from './cookie.service';



import { VolService } from './vol.service';



import { AutoRefreshService } from './auto-refresh.service';







/** Un point du graphe horaire : relevé observé puis heure de prévision. */



interface ChartPoint {



  /** Heure affichée (« 14h ») ou « obs » pour le relevé courant. */



  hourLabel: string;



  /** Heure numérique de la colonne ; null pour le relevé courant (instantané, sans intervalle). */

  hour: number | null;



  /** Nom du jour quand ce point en ouvre un nouveau ; sinon null. */



  dayLabel: string | null;



  v: number | null;



  gust: number | null;



  dir: number | null;



  /** Couleur des points dans la rose des vents : reflète l'évaluation complète,



   * orientation comprise. Si l'orientation est correcte (« ok »), reflète la force du vent ;



   * sinon suit la couleur d'orientation (limite = orange, hors secteur = rouge). */



  status: 'ok' | 'difficult' | 'no';







  /** Couleur des barres du graphe : la force du vent seule, jamais l'orientation. */



  barStatus: 'weak' | 'ok' | 'difficult' | 'no';



  /** Couleur du marqueur sur la rose des vents : orientation seule face aux secteurs du site. */



  orient: 'ok' | 'limit' | 'no';



  /** Vrai pour le relevé d'observation, distinct des heures de prévision. */



  isObs: boolean;



}







/** Un secteur du site dessiné en part de disque sur la rose des vents. */



interface CompassWedge {



  /** Chemin SVG de la part de disque (attribut « d » du <path>). */



  d: string;



  /** Couleur : « ok » vert pour le secteur idéal, « limit » orange pour la marge tolérée. */



  status: 'ok' | 'limit';



}







/** Graduation de l'échelle horaire : alignée sur chaque bague de la rose des vents. */



interface CompassTimeTick {



  /** Ordonnée du trait et du texte sur l'axe vertical de droite. */



  y: number;



  /** Heures clés (midi, minuit) marquées d'un trait plus long ; sinon faux. */



  major: boolean;



  /** Texte affiché : « obs » ou une heure étiquetée (« 9h »). */



  text: string;



}







/** Point cardinal (N, E, S, O) placé autour de la rose des vents. */



interface CompassCardinal {



  x: number;



  y: number;



  label: string;



}







// Rose des vents « bagues horaires » : une bague par heure, du centre vers l'extérieur.



const COMPASS_INNER_RADIUS = 26; // disque central libre avant la première bague



const COMPASS_RING_STEP = 20;    // écart radial entre deux heures consécutives



const COMPASS_PAD = 44;          // marge autour de la dernière bague (cardinaux)



const COMPASS_TIME_AXIS_OFFSET = 16; // décalage à droite du disque pour l'échelle horaire







/**



 * Le composant racine relie les champs de l'écran au service météo.



 *



 * Dans Angular, un composant est composé d'une classe TypeScript, d'un modèle



 * HTML et d'une feuille de style. Les signaux déclenchent un nouveau rendu



 * dès que leur valeur change.



 */



@Component({



  selector: 'app-root',



  standalone: true,



  imports: [FormField],



  templateUrl: './app.html',



  styleUrl: './app.css',



})



export class App implements OnInit, OnDestroy {



  /** Le service injecté s'occupe des API et des règles de vol. */



  private readonly volService = inject(VolService);



  /** Garde les données fraîches tant que le site est ouvert (rafraîchissement auto). */

  private readonly autoRefreshService = inject(AutoRefreshService);



  /** Vrai pendant une actualisation automatique silencieuse, sans voile bloquant. */

  private silentRefreshing = false;







  /** Consentement aux cookies et ville mémorisée, conservés un an dans le navigateur. */



  private readonly cookieService = inject(CookieService);







  /** Service d'authentification administrateur (login, session, mot de passe). */










  /** Paramètres de recherche : rayon en km et nombre de jours de prévisions. */



  readonly searchParams = signal({ radiusKm: 100, daysToShow: 3 });







  /**



   * Le formulaire applique les règles métier au modèle : le rayon doit rester

   * entre 20 et 300 km et l'horizon de prévisions entre 1 et 3 jours.



   */



  readonly searchForm = form(this.searchParams, (f) => {



    min(f.radiusKm, 20, { message: 'Rayon minimal : 20 km.' });



    max(f.radiusKm, 300, { message: 'Rayon maximal : 300 km.' });



    min(f.daysToShow, 1, { message: 'Choisissez un horizon de 1 à 3 jours.' });



    max(f.daysToShow, 3, { message: 'Choisissez un horizon de 1 à 3 jours.' });



  });







  /** États d'interface observables dans le modèle HTML Angular. */



  readonly report = signal<FlightReport | null>(null);



  readonly isLoading = signal(false);



  readonly statusMessage = signal('Chargement des sites et prévisions…');



  readonly errorMessage = signal('');







  /** Ville de référence du rapport : la ville mémorisée prime, sinon Nantes par défaut. */



  readonly referenceCity = signal<ReferenceCity>(



    this.cookieService.getPreferredCity() ?? this.volService.defaultCity,



  );







  /** Popup de consentement aux cookies : visible tant que l'utilisateur n'a pas répondu. */



  readonly showCookieConsent = signal(!this.cookieService.hasConsentDecision());







  /** Suggestions Nominatim (villes complètes) affichées pendant la recherche. */



  readonly citySuggestions = signal<ReferenceCity[]>([]);







  /** Vrai entre le début d'une frappe et la fin de la recherche Nominatim. */



  readonly isSearchingCities = signal(false);







  /** Site dont le panneau « Graphe » est ouvert ; null quand il est fermé. */



  readonly chartResult = signal<SiteResult | null>(null);







  /**



   * Indice du jour affiché dans le graphe :



   * - `null` → observations passées et présentes uniquement (zone « En ce moment »)



   * - `0` → prévisions d'aujourd'hui



   * - `1`, `2`, ... → prévisions du jour correspondant dans result.days



   */



  readonly chartDayIndex = signal<number | null>(null);







  /** Index du point survolé (graphe en barres ou rose des vents) pour la surbrillance croisée. */



  readonly hoverPointIndex = signal<number | null>(null);







  /**



   * Points du graphe : le relevé courant puis les heures de prévision filtrées selon



   * le contexte d'ouverture (`chartDayIndex`).



   * - `null` → observations uniquement (« En ce moment »)



   * - `0..N` → prévisions du jour correspondant dans result.days



   */



  readonly chartPoints = computed<ChartPoint[]>(() => {



    const result = this.chartResult();



    if (result === null) {



      return [];



    }







    const dayIndex = this.chartDayIndex();







    // Le relevé courant n'apparaît que dans le contexte « En ce moment ».



    const points: ChartPoint[] = [];



    if (dayIndex === null) {



      // Les heures passées de la journée (minuit → maintenant), rapatriées des archives OpenWindMap : relevés réels de la station physique.



      for (const hour of result.currentHour ?? []) {



        points.push({



          hourLabel: this.volService.formatHour(hour.hh),



          hour: hour.hh,



          dayLabel: null,



          v: hour.v,



          gust: hour.gust,



          dir: hour.dir,



          status: this.chartStatus(



            this.volService.evaluateMoment(hour.v, hour.dir, { ...result.spot, gust: hour.gust }),



          ),



          barStatus: this.volService.windForceStatus(hour.v),



          orient: this.volService.orientationStatus(hour.dir, result.spot),



          isObs: false, // Relevé passé archivé (OpenWindMap) ; le point « obs » reste la station en direct.



        });



      }







      // L'observation en direct (maintenant).



      points.push({



        hourLabel: 'obs',



        hour: null,



        dayLabel: null,



        v: result.speed,



        gust: result.gust,



        dir: result.direction,



        status: this.chartStatus(



          this.volService.evaluateMoment(result.speed, result.direction, {



            ...result.spot,



            gust: result.gust,



          }),



        ),



        barStatus: this.volService.windForceStatus(result.speed),



        orient: this.volService.orientationStatus(result.direction, result.spot),



        isObs: true,



      });



    }







    // Les heures de prévision du jour sélectionné (si un jour est choisi).



    if (dayIndex !== null && dayIndex < result.days.length) {



      const day = result.days[dayIndex];



      let first = true;



      for (const hour of day.hours) {



        points.push({



          hourLabel: this.volService.formatHour(hour.hh),



          hour: hour.hh,



          dayLabel: first ? day.label : null,



          v: hour.v,



          gust: hour.gust,



          dir: hour.dir,



          status: this.chartStatus(



            this.volService.evaluateMoment(hour.v, hour.dir, { ...result.spot, gust: hour.gust }),



          ),



          barStatus: this.volService.windForceStatus(hour.v),



          orient: this.volService.orientationStatus(hour.dir, result.spot),



          isObs: false,



        });



        first = false;



      }



    }







    return points;



  });







  /** Échelle du graphe : plus grand vent ou rafale visible, arrondie à 5 km/h près. */



  readonly chartScale = computed(() => {



    let max = 0;



    for (const point of this.chartPoints()) {



      max = Math.max(max, point.v ?? 0, point.gust ?? 0);



    }



    return Math.max(10, Math.ceil(max / 5) * 5);



  });







  /** Vent de référence tracé en ligne sur le graphe des forces. */



  readonly chartRefLineKmh = 15;







  /**



   * Secteurs du site en parts de disque : vert pour l'orientation idéale, orange



   * pour la marge tolérée de ±10° de part et d'autre, posés sur le disque rouge.



   */



  readonly compassSectors = computed<CompassWedge[]>(() => {



    const result = this.chartResult();



    if (result === null) {



      return [];



    }



    const radius = this.compassDataRadius();



    const margin = this.volService.orientationMarginDegrees;



    const sectors: CompassWedge[] = [];



    for (const [start, end] of this.volService.orientationSectorsForDisplay(result.spot)) {



      // Une orientation unique donne un secteur de largeur nulle : on élargit



      // visuellement autour du centre pour qu'une part reste visible.



      const halfWidth = Math.max(end - start, 4) / 2;



      const center = start + (end - start) / 2;



      sectors.push({ status: 'ok', d: this.compassWedgePath(center - halfWidth, center + halfWidth, radius) });



      // Bandes orange : la marge tolérée juste avant et juste après le secteur.



      sectors.push({ status: 'limit', d: this.compassWedgePath(start - margin, start, radius) });



      sectors.push({ status: 'limit', d: this.compassWedgePath(end, end + margin, radius) });



    }



    return sectors;



  });







  /** Rayon de chaque bague horaire : une couronne par point du graphe, du centre vers l'extérieur. */



  readonly compassRingRadii = computed<number[]>(() =>



    this.chartPoints().map((_, index) => this.compassRadiusFor(index)),



  );







  /**



   * Fil horaire de la rose : relie les marqueurs des heures successives. Chaque



   * heure vivant sur sa propre bague, le fil décrit une spirale dont l'éloignement



   * radial au centre raconte l'écoulement du temps ; coupé là où une direction



   * manque (prévision sans vent exploitable).



   */



  readonly compassTracks = computed<string[]>(() => {



    const tracks: string[] = [];



    let current: Array<{ x: number; y: number }> = [];



    this.chartPoints().forEach((point, index) => {



      if (point.dir === null) {



        if (current.length > 1) {



          tracks.push(this.compassPolyline(current));



        }



        current = [];



        return;



      }



      current.push(this.compassPoint(point.dir, this.compassRadiusFor(index)));



    });



    if (current.length > 1) {



      tracks.push(this.compassPolyline(current));



    }



    return tracks;



  });







  /** Taille des textes SVG (étiquettes d'heure, cardinaux) : proportionnelle à la rose pour rester lisible une fois réduite. */



  readonly compassTextSize = computed(() =>



    Math.max(11, Math.round(((this.compassDataRadius() + COMPASS_PAD) / 24) * 10) / 10),



  );







  /**



   * Échelle horaire : graduations alignées sur chaque bague, le long d'un axe vertical



   * à droite du disque. C'est le repère qui permet de lire l'heure de n'importe quelle



   * couronne, y compris la plus extérieure, par simple correspondance horizontale.



   */



  readonly compassTimeTicks = computed<CompassTimeTick[]>(() => {



    const ticks: CompassTimeTick[] = [];



    this.chartPoints().forEach((point, index) => {



      // Une graduation par heure étiquetée : « obs » puis les heures multiples de trois.



      if (!point.isObs && !this.isLabeledHour(point.hourLabel)) {



        return;



      }



      const hour = Number.parseInt(point.hourLabel, 10);



      ticks.push({



        y: -this.compassRadiusFor(index),



        // Midi et minuit sont les repères du jour : leur trait se détache des autres.



        major: point.isObs || (!Number.isNaN(hour) && hour % 12 === 0),



        text: point.isObs ? 'obs' : point.hourLabel,



      });



    });



    return ticks;



  });







  /** Abscisse de l'axe vertical de l'échelle horaire, juste à droite du disque. */



  readonly compassTimeAxisX = computed(() => this.compassDataRadius() + COMPASS_TIME_AXIS_OFFSET);







  /** Segment vertical reliant les graduations, de la plus intérieure à la plus extérieure. */



  readonly compassTimeAxisSegment = computed<{ x: number; top: number; bottom: number } | null>(



    () => {



      const ticks = this.compassTimeTicks();



      if (ticks.length === 0) {



        return null;



      }



      const pad = this.compassTextSize() * 0.6;



      // Les graduations montent du centre vers le haut : la plus lointaine occupe le sommet.



      return { x: this.compassTimeAxisX(), top: ticks[ticks.length - 1].y - pad, bottom: ticks[0].y + pad };



    },



  );







  /** Longueur d'un trait de graduation : midi et minuit portent un repère plus long. */



  compassTickLength(major: boolean): number {



    return this.compassTextSize() * (major ? 1 : 0.6);



  }







  /** Abscisse des libellés de l'échelle horaire, alignée à droite des traits les plus longs. */



  compassLabelX(): number {



    return this.compassTimeAxisX() + this.compassTickLength(true) + this.compassTextSize() * 0.4;



  }







  /** Points cardinaux N/E/S/O, posés juste au-delà de la dernière bague horaire. */



  readonly compassCardinals = computed<CompassCardinal[]>(() => {



    const radius = this.compassDataRadius() + 20;



    return [



      { ...this.compassPoint(0, radius), label: 'N' },



      { ...this.compassPoint(90, radius), label: 'E' },



      { ...this.compassPoint(180, radius), label: 'S' },



      { ...this.compassPoint(270, radius), label: 'O' },



    ];



  });







  /** Dimension en pixels du SVG : une unité SVG = un pixel, bagues toujours distinctes. */



  readonly compassPixelSize = computed(() => (this.compassDataRadius() + COMPASS_PAD) * 2);







  /** viewBox centré sur zéro : la rose plus sa marge de cardinaux, et l'échelle horaire à droite. */



  readonly compassViewBox = computed(() => {



    const extent = this.compassDataRadius() + COMPASS_PAD;



    // À droite, l'échelle horaire (axe, traits, libellés) demande plus de place que la seule rose.



    const axisRight = this.compassLabelX() + this.compassTextSize() * 2.2;



    return `${-extent} ${-extent} ${extent + Math.max(extent, axisRight)} ${extent * 2}`;



  });







  /** Rayon du dernier anneau horaire : bord extérieur des données, hors marge. */



  compassDataRadius(): number {



    const count = Math.max(this.chartPoints().length, 1);



    return COMPASS_INNER_RADIUS + count * COMPASS_RING_STEP;



  }







  /** Abscisse SVG du marqueur horaire d'un point du graphe, sur sa bague. */



  chartDotX(point: ChartPoint, index: number): number {



    return this.compassPoint(point.dir ?? 0, this.compassRadiusFor(index)).x;



  }







  /** Ordonnée SVG du marqueur horaire d'un point du graphe, sur sa bague. */



  chartDotY(point: ChartPoint, index: number): number {



    return this.compassPoint(point.dir ?? 0, this.compassRadiusFor(index)).y;



  }







  /** Taille de base des marqueurs : proportionnelle à la rose pour rester visible quand beaucoup d'heures s'étalent. */



  readonly compassDotBase = computed(() => Math.max(3.5, (this.compassDataRadius() + COMPASS_PAD) / 80));







  /** Rayon d'un marqueur horaire : grossi au survol pour la surbrillance croisée. */



  compassDotRadius(point: ChartPoint, index: number): number {



    const base = this.compassDotBase() * (point.isObs ? 1.3 : 1);



    return this.hoverPointIndex() === index



      ? Math.round(base * 1.6 * 10) / 10



      : Math.round(base * 10) / 10;



  }







  /**

   * Resynchronise le graphe ouvert avec un rapport fraîchement rechargé, pour

   * qu'il ne continue pas d'afficher des données périmées (par exemple une

   * prévision « d'hier à 21 h » affichée après minuit).

   */

  private syncOpenChartWith(report: FlightReport): void {



    const current = this.chartResult();



    // Aucun graphe ouvert : rien à resynchroniser.

    if (current === null) {

      return;

    }



    // Le rapport est rechargé de zéro : on retrouve le site par son nom.

    const updated = report.results.find(

      (candidate) => candidate.spot.nom === current.spot.nom,

    );



    if (updated === undefined) {

      // Site absent du nouveau rapport : on ferme le graphe plutôt que d'afficher

      // des données orphelines.

      this.closeChart();

      return;

    }



    this.chartResult.set(updated);



    // Si l'horizon de prévisions a changé, on garde le jour sélectionné dans les bornes.

    const dayIndex = this.chartDayIndex();

    if (dayIndex !== null && dayIndex > updated.days.length - 1) {

      this.chartDayIndex.set(Math.max(0, updated.days.length - 1));

    }



  }



  /** Ouvre le panneau du graphe horaire pour un site et un jour donnés. */



  openChart(result: SiteResult, dayIndex: number | null = null): void {



    this.chartResult.set(result);



    this.chartDayIndex.set(dayIndex);



    this.scrollToChart();



  }







  /** Ferme le panneau du graphe horaire. */



  closeChart(): void {



    this.chartResult.set(null);



    this.chartDayIndex.set(null);



  }







  /** Ouvre le graphe d'un site listé sans résultat complet (carte des orientations). */



  openChartForSpot(spot: Spot): void {



    const result = this.report()?.results.find((candidate) => candidate.spot === spot);



    if (result !== undefined) {



      // Par défaut, on ouvre les observations uniquement.



      this.openChart(result, null);



    }



  }







  /**



   * Amène le panneau sous les yeux : il est rendu en haut des résultats,



   * alors qu'on clique souvent depuis une carte plus bas dans la page.



   */



  private scrollToChart(): void {



    setTimeout(() => {



      document



        .getElementById('chart-panel')



        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });



    }, 0);



  }







  /** Hauteur d'une barre de vent, en pourcentage de l'échelle du graphe. */



  chartBarHeight(point: ChartPoint): number {



    if (point.v === null || point.v <= 0) {



      return 2;



    }



    return Math.max(2, Math.round((point.v / this.chartScale()) * 100));



  }







  /** Position du trait de rafale, en pourcentage de l'échelle du graphe. */



  chartGustHeight(point: ChartPoint): number {



    if (point.gust === null) {



      return 0;



    }



    return Math.round((point.gust / this.chartScale()) * 100);



  }







  /** Position, en pourcentage de l'échelle, du repère horizontal des 15 km/h. */



  readonly chartRefLineBottom = computed(() => {



    const percent = (this.chartRefLineKmh / this.chartScale()) * 100;



    return Math.min(100, Math.max(0, Math.round(percent)));



  });







  /** Résumé texte d'une colonne du graphe, affiché en info-bulle native. */



  chartTitle(point: ChartPoint): string {



    const speed = point.v === null ? 'vent inconnu' : `${point.v} km/h`;



    const gust = point.gust === null ? 'rafales inconnues' : `rafales ${point.gust} km/h`;



    const dir = point.dir === null ? 'direction inconnue' : `vent de ${point.dir}°`;



    // La colonne « 17h » couvre l'intervalle 17 h → 18 h : l'étiquette seule se lit
    // comme la fin du créneau, alors qu'une fenêtre « 13h-18h » s'étend jusqu'à
    // 18 h non compris (dernière heure volable : 17h). Le relevé courant est
    // instantané (heure nulle) : il reste sans intervalle.
    const label =
      point.hour === null
        ? 'Relevé courant'
        : `${point.hourLabel} → ${this.volService.formatHour((point.hour + 1) % 24)}`;



    return `${label} · ${speed} · ${gust} · ${dir}`;



  }







  /**



   * Couleur des points dans la rose des vents : si l'orientation est correcte (« ok »),



   * reflète la force du vent (barStatus) ; sinon suit l'orientation seule.



   */



  compassDotColor(point: ChartPoint): 'weak' | 'ok' | 'difficult' | 'no' {



    // Si l'orientation est correcte, on utilise la couleur de la force du vent (barres).



    if (point.orient === 'ok') {



      return point.barStatus;



    }



    // Sinon, on suit la couleur d'orientation : limite = orange (difficult), hors secteur = rouge (no).



    if (point.orient === 'limit') {



      return 'difficult';



    }



    return 'no';



  }







  /** Position (x, y) d'un angle horaire sur la rose des vents, rayon donné. */



  private compassPoint(angleDeg: number, radius: number): { x: number; y: number } {



    // Le SVG mesure les angles depuis l'est dans le sens horaire : on décale de -90°



    // pour que 0° corresponde au nord (haut du cercle) et les degrés suivent la boussole.



    const radians = ((angleDeg - 90) * Math.PI) / 180;



    return {



      x: Math.round(radius * Math.cos(radians) * 100) / 100,



      y: Math.round(radius * Math.sin(radians) * 100) / 100,



    };



  }







  /** Rayon de la bague horaire d'un point : chaque heure a sa propre couronne. */



  private compassRadiusFor(index: number): number {



    return COMPASS_INNER_RADIUS + (index + 1) * COMPASS_RING_STEP;



  }







  /** Vrai pour les heures multiples de trois, étiquetées sur la rose pour donner l'échelle du temps. */



  private isLabeledHour(hourLabel: string): boolean {



    const hour = Number.parseInt(hourLabel, 10);



    return !Number.isNaN(hour) && hour % 3 === 0;



  }







  /** Chemin SVG d'une part de disque horaire [début°, fin°], du centre au rayon donné. */



  private compassWedgePath(startDeg: number, endDeg: number, radius: number): string {



    const from = this.compassPoint(startDeg, radius);



    const to = this.compassPoint(endDeg, radius);



    // Balayage horaire (sens croissant des degrés) ; grand arc au-delà de 180°.



    const largeArc = endDeg - startDeg > 180 ? 1 : 0;



    return `M 0 0 L ${from.x} ${from.y} A ${radius} ${radius} 0 ${largeArc} 1 ${to.x} ${to.y} Z`;



  }







  /** Chemin SVG reliant des points consécutifs (fil horaire de la rose des vents). */



  private compassPolyline(points: Array<{ x: number; y: number }>): string {



    const [first, ...rest] = points;



    return `M ${first.x} ${first.y} ` + rest.map((p) => `L ${p.x} ${p.y}`).join(' ');



  }







  /** Classe une évaluation en vert (OK), orange (limite/difficile) ou rouge. */



  private chartStatus(evaluation: FlightEvaluation): 'ok' | 'difficult' | 'no' {



    if (!evaluation.flyable) {



      return 'no';



    }



    // Volable mais signalé : « vent faible », « orientation limite » ou difficile.



    return evaluation.reason === 'conditions OK' ? 'ok' : 'difficult';



  }







  /** Temporisation de 400 ms : chaque frappe relance la recherche. */



  private searchTimer: ReturnType<typeof setTimeout> | null = null;







  /**



   * Angular appelle cette méthode une fois le composant prêt.



   * Elle lance le même chargement initial que la page HTML de référence.



   */



  ngOnInit(): void {



    // Actualisation silencieuse tant que le site est ouvert : au moins toutes les
    // heures, et immédiatement si le jour calendaire a changé depuis la dernière
    // lecture réussie (voir AutoRefreshService).

    this.autoRefreshService.setCallback(() => {

      void this.refresh(true);

    });





    void this.refresh();



  }







  /** Angular détruit le composant une seule fois ; on annule la recherche en cours. */



  ngOnDestroy(): void {



    // Stoppe la surveillance de fraîcheur : plus d'actualisation automatique.

    this.autoRefreshService.clearCallback();





    if (this.searchTimer !== null) {



      clearTimeout(this.searchTimer);



    }



  }







  /** Met à jour l'horizon de prévisions sélectionné. */



  onDaysChange(event: Event): void {



    const select = event.target as HTMLSelectElement;



    const value = Number(select.value);



    if (Number.isInteger(value)) {



      this.searchParams.update((params) => ({ ...params, daysToShow: value }));



    }



  }







  /**



   * Recharge le rapport lorsque la personne appuie sur « Actualiser », ou que

   * l'actualisation automatique (AutoRefreshService) le déclenche silencieusement.



   * @param silent true pour une actualisation sans voile bloquant : les données

   *               précédentes restent affichées et la saisie de ville n'est pas

   *               re-résolue. Les erreurs restent présentées dans la page.



   * Les erreurs de saisie et de réseau sont présentées dans la page.



   */



  async refresh(silent = false): Promise<void> {



    // Un chargement est déjà en cours (manuel ou automatique) : on ignore ce

    // déclenchement pour ne pas lancer de requêtes en doublon.

    if (this.isLoading() || this.silentRefreshing) {

      return;

    }



    // En actualisation silencieuse, une saisie invalide suspend le cycle sans

    // révéler d'erreur de validation à l'utilisateur.

    if (silent && this.searchForm().invalid()) {

      return;

    }





    const { radiusKm: radius, daysToShow: days } = this.searchParams();







    // Les règles de validation sont portées par le formulaire : en cas d'échec,



    // on marque les champs comme touchés pour révéler leur message d'erreur.



    if (this.searchForm().invalid()) {



      this.searchForm.radiusKm().markAsTouched();



      this.searchForm.daysToShow().markAsTouched();



      return;



    }







    // En mode silencieux, aucun voile bloquant : les données précédentes restent

    // affichées jusqu'à l'arrivée des nouvelles.

    if (!silent) {

      this.isLoading.set(true);

    } else {

      this.silentRefreshing = true;

    }



    this.errorMessage.set('');



    if (!silent) {

      this.statusMessage.set('Chargement des sites, stations et prévisions…');

    } else {

      this.statusMessage.set('Actualisation automatique en cours…');

    }







    try {



      // La saisie de ville est résolue avant le chargement : si elle échoue,



      // l'ancienne ville n'est pas utilisée par erreur pour ce rapport.



      await this.applyCityQuery();







      // Le service retourne des données prêtes à afficher par ce composant.



      const report = await this.volService.loadReport(radius, days, this.referenceCity());



      this.report.set(report);



      // Données fraîches : on relance le compte à rebours de l'actualisation

      // automatique et on resynchronise le graphe ouvert, s'il y en a un.

      this.errorMessage.set('');

      this.autoRefreshService.markUpdated();

      this.syncOpenChartWith(report);





      this.statusMessage.set(



        `Actualisé à ${new Date().toLocaleTimeString('fr-FR', {



          hour: '2-digit',



          minute: '2-digit',



        })}` +



          (report.errors.length > 0



            ? ` · ${report.errors.length} prévision(s) indisponible(s)`



            : ''),



      );



    } catch (error: unknown) {



      this.errorMessage.set(



        `Erreur : ${error instanceof Error ? error.message : String(error)}. ` +



          'Vérifiez la connexion et les autorisations réseau du navigateur.',



      );



      this.statusMessage.set(

        silent ? "Échec de l'actualisation automatique : données précédentes conservées" : 'Échec du chargement',

      );





    } finally {



      if (!silent) {

        this.isLoading.set(false);

      }

      this.silentRefreshing = false;





    }



  }







  /**



   * Chaque frappe dans le champ « Ville » relance une recherche Nominatim,



   * limitée à trois caractères minimum et espacée de 400 ms entre deux frappes.



   */



  onCitySearch(event: Event): void {



    const query = (event.target as HTMLInputElement).value.trim();







    if (this.searchTimer !== null) {



      clearTimeout(this.searchTimer);



    }







    // Moins de trois caractères : pas assez d'information pour une recherche utile.



    if (query.length < 3) {



      this.citySuggestions.set([]);



      this.isSearchingCities.set(false);



      return;



    }







    this.isSearchingCities.set(true);



    this.searchTimer = setTimeout(() => {



      void (async () => {



        try {



          const cities = await this.volService.searchCities(query);



          // La liste ne s'affiche que si la saisie est toujours d'actualité.



          if (this.cityValue() === query) {



            this.citySuggestions.set(cities);



          }



        } catch (error: unknown) {



          console.warn('Recherche de villes impossible :', error);



        } finally {



          if (this.cityValue() === query) {



            this.isSearchingCities.set(false);



          }



        }



      })();



    }, 400);



  }







  /** Applique la suggestion choisie et relance automatiquement le rapport pour cette ville. */



  selectCity(city: ReferenceCity): void {



    // Une recherche Nominatim peut être encore en attente : on l'annule pour éviter



    // de réafficher des suggestions par-dessus les résultats du nouveau rapport.



    if (this.searchTimer !== null) {



      clearTimeout(this.searchTimer);



      this.searchTimer = null;



    }



    const input = document.getElementById('city') as HTMLInputElement | null;



    if (input !== null) {



      input.value = city.label;



    }



    // La ville est déjà connue : applyCityQuery() ne relancera pas Nominatim.



    this.referenceCity.set(city);



    // Avec l'accord cookies, la ville suivra l'utilisateur à sa prochaine visite.



    this.cookieService.storePreferredCity(city);



    this.citySuggestions.set([]);



    this.isSearchingCities.set(false);



    void this.refresh();



  }







  /** Lit la valeur courante du champ « Ville » de l'interface. */



  private cityValue(): string {



    const input = document.getElementById('city') as HTMLInputElement | null;



    return (input?.value ?? '').trim();



  }







  /**



   * Convertit le nom saisi en ville de référence avant de charger le rapport.



   *



   * La saisie exacte prime, puis la suggestion commençant par ce nom ; si rien



   * ne correspond, l'ancienne ville est restaurée dans le champ et une erreur



   * remonte au chargement pour informer l'utilisateur.



   */



  private async applyCityQuery(): Promise<void> {



    const query = this.cityValue();







    // Champ vide ou déjà appliqué : on conserve la ville de référence actuelle.



    if (query === '' || query.toLowerCase() === this.referenceCity().label.toLowerCase()) {



      return;



    }







    try {



      const cities = await this.volService.searchCities(query);



      const key = query.toLowerCase();



      const city =



        cities.find((candidate) => candidate.label.toLowerCase() === key) ??



        cities.find((candidate) => candidate.label.toLowerCase().startsWith(key)) ??



        (cities.length > 0 ? cities[0] : null);







      if (city === null) {



        throw new Error(`Ville introuvable : ${query}`);



      }







      this.referenceCity.set(city);



      // La saisie validée devient aussi la ville mémorisée pour les visites à venir.



      this.cookieService.storePreferredCity(city);



    } catch (error: unknown) {



      // On restaure le dernier nom valide pour que la correction soit facile.



      const input = document.getElementById('city') as HTMLInputElement | null;



      if (input !== null) {



        input.value = this.referenceCity().label;



      }



      throw error instanceof Error ? error : new Error('Ville introuvable');



    }



  }







  /** L'utilisateur accepte : la popup ferme et la ville choisie pourra être mémorisée. */



  acceptCookies(): void {



    this.cookieService.setConsent(true);



    this.showCookieConsent.set(false);



  }







  /** Permet de changer d'avis : la réponse est effacée et la question repose. */



  changeCookieChoice(): void {



    this.cookieService.resetConsent();



    this.showCookieConsent.set(true);



  }







  /** L'utilisateur refuse : rien n'est stocké et la question ne se repose plus. */



  declineCookies(): void {



    this.cookieService.setConsent(false);



    this.showCookieConsent.set(false);



  }







  /** Compte les sites volables sans avertissement « conditions difficiles ». */



  countFlyableSites(results: SiteResult[]): number {



    return results.filter(



      (result) => result.flyable && !result.reason.includes('conditions difficiles'),



    ).length;



  }







  /** Compte les sites volables dans la catégorie de conditions difficiles. */



  countDifficultSites(results: SiteResult[]): number {



    return results.filter((result) => result.reason.includes('conditions difficiles')).length;



  }







  /** Choisit le texte du badge en direct à partir du résultat du service. */



  currentBadge(result: SiteResult): string {



    if (result.reason.includes('conditions difficiles')) {



      return 'DIFF';



    }



    return result.flyable ? 'OUI' : 'non';



  }







  /** Choisit la classe de couleur du badge en direct. */



  currentBadgeClass(result: SiteResult): string {



    if (result.reason.includes('conditions difficiles')) {



      return 'difficult';



    }



    return result.flyable ? 'ok' : 'no';



  }



  /** Couleur du relevé « en ce moment » selon la distance de la station météo au site :

    orange au-delà de 10 km, rouge au-delà de 20 km. */



  currentSourceClass(result: SiteResult): string {

    const distance = result.stationDistanceKm;

    if (distance === null) {

      return '';

    }

    if (distance > 20) {

      return 'far';

    }

    if (distance > 10) {

      return 'limit';

    }

    return '';

  }







  /** Liste des journées sélectionnées, utilisée par la carte des prévisions. */



  displayedDays(): DayForecast[] {



    return this.report()?.results[0]?.days ?? [];



  }







  /** Les journées suivantes (à partir de demain), pour affichage séparé. */



  upcomingDays(): DayForecast[] {



    const days = this.displayedDays();



    // Retourner tous les jours sauf le premier (aujourd'hui)



    return days.slice(1);



  }







  /** Produit l'étiquette horaire de début et de fin d'un créneau. */



  windowPeriod(hours: DayForecast['hours']): string {



    const first = hours[0];



    const last = hours[hours.length - 1];



    const endHour = (last.hh + 1) % 24;



    return (



      `${this.volService.formatHour(first.hh)}-` +



      `${this.volService.formatHour(endHour)} (${hours.length} h)`



    );



  }







  /** Affiche les avertissements météo du créneau sélectionné. */



  windowAnnotations(hours: DayForecast['hours'], spot: Spot): string {



    return this.volService.getWindowAnnotations(hours, spot).join('; ');



  }







  /** Résume le vent d'un créneau, au même format que le rapport. */



  windowWind(hours: DayForecast['hours']): string {



    return this.volService.formatForecastWind(hours);



  }







  /** Résume les statistiques du créneau dans le détail complet d'un site. */



  windowDetail(hours: DayForecast['hours']): string {



    return this.volService.formatWindowDetail(hours);



  }







  /** Un jour est « DIFF » si une période volable contient une heure difficile. */



  forecastBadge(day: DayForecast, spot: Spot): string {



    return this.isDifficultDay(day, spot) ? 'DIFF' : day.windows.length > 0 ? 'OUI' : 'non';



  }







  /** Renvoie la classe du badge correspondant aux créneaux de la journée. */



  forecastBadgeClass(day: DayForecast, spot: Spot): string {



    if (this.isDifficultDay(day, spot)) {



      return 'difficult';



    }



    return day.windows.length > 0 ? 'ok' : 'no';



  }







  /** Formate un vent courant en déléguant au service spécialisé. */



  formatWind(speed: number | null, direction: number | null, gust: number | null): string {



    return this.volService.formatWind(speed, direction, gust);



  }







  /** Affiche la date et l'heure locale du rapport. */



  formatCurrentTime(date: NonNullable<FlightReport['now']>): string {



    return this.volService.formatCurrentTime(date);



  }







  /** Année courante, affichée dans le copyright du pied de page. */



  year(): number {



    return new Date().getFullYear();



  }







  /** Formate les statistiques horaires d'une journée ou d'une fenêtre. */



  formatForecastWind(day: DayForecast): string {



    return this.volService.formatForecastWind(day.hours);



  }







  /** Formate les orientations favorables SpotAiR pour un site. */



  formatOrientations(spot: Spot): string {



    return this.volService.formatOrientations(spot);



  }







  /** Vérifie les annotations qui qualifient un jour de difficile. */



  private isDifficultDay(day: DayForecast, spot: Spot): boolean {



    return day.windows.some((window) =>



      this.volService.getWindowAnnotations(window, spot).includes('conditions difficiles'),



    );



  }





}









