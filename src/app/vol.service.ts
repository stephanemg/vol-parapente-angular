import { Injectable } from '@angular/core';

import { SpotsCacheService } from './spots-cache.service';

import {

  BeaconReading,

  CalendarDate,

  DayForecast,

  DaySunTimes,

  FlightEvaluation,

  FlightReport,

  JsonObject,

  OrientationOverride,

  ReferenceCity,

  SiteResult,

  Spot,

  SpotForecast,

  WindHour,

} from './vol.models';



/** Un site brut tel que stocké dans public/data/sites-parapente.json. */

export interface LocalSite {

  id: number;

  nom: string;

  lat: number | null;

  lon: number | null;

  /** Masque binaire des pratiques SpotAiR (bit 1 = parapente, bit 8 = treuil). */

  type: number;

  orientations: number | null;

  defavo: number | null;

  niveau: string;

  pays: string;

}



/** Structure du fichier JSON produit par scripts/fetch-spotair.mjs. */

export interface LocalSitesFile {

  source: string;

  pratique: string;

  updatedAt: string;

  count: number;

  sites: LocalSite[];

}



/**

 * Ce service contient les règles métier et les appels vers les deux API.

 *

 * Un service Angular sert à partager du code qui ne concerne pas directement

 * le dessin de l'écran. Le composant pourra demander un rapport complet sans

 * connaître les détails des requêtes HTTP.

 */

@Injectable({ providedIn: 'root' })

export class VolService {

  /** Cache local des données SpotAiR : repli quand l'API est indisponible. */

  constructor(

    private readonly spotAirCache: SpotsCacheService,

  ) {}



  /** Notices « repli sur le cache » accumulées pendant la construction d'un rapport. */

  private cacheNotices: string[] = [];

  // Les réglages et limites de vol utilisés par le service.

  /** Ville de référence par défaut : Nantes (remplaçable dans l'interface). */

  readonly defaultCity: ReferenceCity = { label: 'Nantes', lat: 47.218, lon: -1.554 };

  private readonly windMinimum = 10;

  /** Vent au-dessous duquel le vol reste autorisé mais signalé « vent faible ». */

  private readonly windWeakThreshold = 15;

  private readonly windDifficult = 25;

  /** Vent maximum autorisé : non volable au-delà (« vent trop fort »). */

  private readonly windMaximum = 35;

  /** Plafond des rafales ; l'écart maximal au vent moyen reste gouverné par gustSpreadMaximum. */

  private readonly gustMaximum = 40;

  private readonly gustSpreadMaximum = 10;

  /** Marge tolérée en degrés de part et d'autre des orientations idéales (« orientation limite »). */

  private readonly orientationMargin = 10;

  /** Un relevé plus ancien que cette durée n'est plus considéré « en ce moment ». */

  private readonly beaconFreshnessSeconds = 3600;



  // Ces adresses sont publiques, comme dans la version HTML autonome.

  private readonly spotAirHost = 'https://www.spotair.mobi';

  private readonly bootDataUrl = `${this.spotAirHost}/js/com.pedro.kelspot.bootdata.js.php`;

  /** Préfixe des pages publiques de site SpotAiR : https://www.spotair.mobi/spot/<id>. */

  private readonly spotPagePrefix = `${this.spotAirHost}/spot/`;

  private readonly dataHost = 'https://data.spotair.mobi';

  private readonly openMeteoUrl = 'https://api.open-meteo.com/v1/forecast';

  /** Recherche de villes Nominatim (OpenStreetMap) pour la ville de référence. */

  private readonly nominatimUrl = 'https://nominatim.openstreetmap.org/search';



  // SpotAiR utilise les bits de type pour indiquer les pratiques.

  private readonly paraglidingType = 1;

  private readonly winchType = 8;

  private readonly excludedNames = ['coutures', 'brain', 'chemellier', 'couffe', 'mathurin'];

  private readonly directions = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];

  private readonly weekdays = ['lun', 'mar', 'mer', 'jeu', 'ven', 'sam', 'dim'];



  // Certaines orientations ont été définies manuellement dans le script.

  private readonly orientationOverrides: Record<string, OrientationOverride> = {

    maltiere: { label: 'SSE/S', angles: [157.5, 180] },

    boutinardiere: { label: 'SO/O', angles: [225, 270] },

    dolmen: { label: 'SO/SSE', angles: [157.5, 225] },

    gohaud: { label: 'O/ONO', angles: [270, 292.5] },

    'saint michel chef': { label: 'O/ONO', angles: [270, 292.5] },

    chaudefonds: { label: 'N/NE', angles: [0, 45] },

    piquet: { label: 'S/SSO', angles: [180, 202.5] },

    penestin: { label: 'SO/O', angles: [225, 270] },

    'puy de niermont': { label: 'O/OSO', angles: [247.5, 270] },

    // Sites de la liste fournie par l'utilisateur (Normandie) : SpotAiR diffère de cette référence.

    landemer: { label: 'NNO/NNE', angles: [335, 25] },

    bouffay: { label: 'NNO/NNE', angles: [335, 20] },

    senneville: { label: 'NO/N', angles: [310, 360] },

    'val st nicolas': { label: 'NO/N', angles: [310, 360] },

    'vaches noires': { label: 'NO/N', angles: [315, 360] },

    'deux amants': { label: 'NO/N+O/SO', angles: [315, 360], sectors: [[220, 270]] },

    vierville: { label: 'N/NE', angles: [0, 45] },

    tracy: { label: 'N/NE', angles: [0, 40] },

    osmoy: { label: 'N/NE', angles: [0, 45] },

    omonville: { label: 'NNE/ENE', angles: [25, 65] },

    ouilly: { label: 'NNE/ENE', angles: [25, 65] },

    vernier: { label: 'NNE/ENE', angles: [25, 65] },

    onglai: { label: 'NNE/ENE', angles: [25, 65] },

    busnel: { label: 'E/ESE', angles: [85, 115] },

    londinieres: { label: 'SSE/S', angles: [145, 185] },

    roquette: { label: 'SSE/S', angles: [150, 180] },

    heve: { label: 'SO/SSO', angles: [210, 245] },

    'saint omer': { label: 'S/O', angles: [180, 240], sectors: [[255, 295]] },

    henouville: { label: 'OSO/SO', angles: [215, 255] },

    pouquelee: { label: 'OSO/SO', angles: [235, 260] },

    biville: { label: 'OSO/ONO', angles: [255, 295] },

    equihen: { label: 'OSO/ONO', angles: [255, 295] },

    ecalgrain: { label: 'ONO/NNO', angles: [295, 325] },

    rozel: { label: 'ONO/NNO', angles: [300, 335] },

    // Absents de SpotAiR : notre version stockée pour anticiper leur éventuelle apparition.

    landelle: { label: 'N/NE', angles: [0, 45] },

    jeufosse: { label: 'NNE/ENE', angles: [25, 65] },

    duclair: { label: 'OSO/SO', angles: [215, 255] },

    // Site SpotAiR « Le-piquet - Beaulieu-sur-layon » : orientation resserrée de 10°

    // de chaque côté du secteur SSO/OSO d'origine (202,5°–247,5°).

    'beaulieu sur layon': { label: 'OSO/SSO', angles: [212.5, 237.5] },

  };



  /**

   * Récupère les sites, balises et prévisions.

   *

   * Le rayon est la distance maximale depuis la ville de référence choisie.

   * Les prévisions affichées commencent aujourd'hui et couvrent le nombre de jours

   * choisi dans l'interface, jusqu'à J+N inclus.

   */

  async loadReport(

    radiusKm: number,

    daysToShow: number,

    referenceCity: ReferenceCity = this.defaultCity,

  ): Promise<FlightReport> {

    // Un rapport ne réutilise jamais les notices d'un rapport précédent.

    this.cacheNotices = [];



    const keys = await this.getSpotAirKeys();

    const spots = await this.getSpots(keys.spots, referenceCity, radiusKm);

    const beacons = await this.getBeacons(keys.balises, referenceCity, radiusKm + 10);



    if (spots.length === 0) {

      return {

        radiusKm,

        daysToShow,

        now: null,

        spots,

        results: [],

        errors: [...this.cacheNotices],

        isEmpty: true,

      };

    }



    // On garde les erreurs météo isolées par spot: les autres sites restent visibles.

    const forecasts: Array<{ spot: Spot; forecast: SpotForecast }> = [];

    // Les notices de repli cache précèdent les erreurs météo éventuelles.

    const errors: string[] = [...this.cacheNotices];



    for (const spot of spots) {

      try {

        forecasts.push({ spot, forecast: await this.getForecast(spot) });

      } catch (error: unknown) {

        errors.push(`Prévision indisponible pour ${spot.nom} : ${this.errorMessage(error)}`);

      }



      // Une petite pause évite d'envoyer toutes les requêtes météo d'un coup.

      await this.pause(200);

    }



    // Open-Meteo fournit l'heure locale du premier site dont la réponse est valide.

    const now = this.getLocalReferenceTime(forecasts);

    const nowTimestamp = Date.now() / 1000;

    const results: SiteResult[] = [];



    for (const { spot, forecast } of forecasts) {

      // « En ce moment » : la balise SpotAiR active la plus proche du site dont le
      // relevé est récent ; les données interpolées d'Open-Meteo ne servent jamais.

      const beacon = this.findNearestBeacon(spot, beacons, nowTimestamp);

      const current = this.getCurrentConditions(spot, beacon);

      const evaluation = this.evaluateMoment(current.speed, current.direction, {

        ...spot,

        gust: current.gust,

      });



      // Le classement retient les heures volables restantes, d'aujourd'hui à J+N :

      // la journée en cours ne compte que ce qui reste à venir.

      let goodHours = 0;

      for (const hour of forecast.hours) {

        const dayOffset = this.dateKey(hour) - this.dateKey(now);

        if (dayOffset > daysToShow) {

          break;

        }

        if (!this.isUpcomingHour(hour, now)) {

          continue;

        }

        if (this.evaluateMoment(hour.v, hour.dir, { ...spot, gust: hour.gust }).flyable) {

          goodHours += 1;

        }

      }



      // La liste commence aujourd'hui puis couvre les N jours suivants.

      const days: DayForecast[] = [];

      for (let offset = 0; offset <= daysToShow; offset += 1) {

        const date = this.addDays(now, offset);

        const hours = forecast.hours.filter(

          (hour) => this.sameDay(hour, date) && this.isUpcomingHour(hour, now),

        );

        days.push({

          date,

          label: this.dayLabel(date, now),

          hours,

          windows: this.windowsForDay(hours, spot),

        });

      }



      // Les heures du jour en cours, depuis minuit jusqu'à maintenant (pour l'historique).

      const today = this.addDays(now, 0);

      const pastHours = forecast.hours.filter(

        (hour) => this.sameDay(hour, today) && !this.isUpcomingHour(hour, now),

      );



      results.push({

        spot,

        forecast,

        flyable: evaluation.flyable,

        reason: evaluation.reason,

        speed: current.speed,

        direction: current.direction,

        gust: current.gust,

        source: current.source,

        beaconDistanceKm: current.beaconDistanceKm,

        goodHours,

        days,

        currentHour: pastHours,

      });

    }



    // Le plus grand nombre d'heures volables passe en premier.

    results.sort((first, second) => second.goodHours - first.goodHours);



    return {

      radiusKm,

      daysToShow,

      now,

      spots,

      results,

      errors,

      isEmpty: false,

    };

  }



  /**

   * Recherche des villes via Nominatim pour changer la ville de référence.

   *

   * La réponse est volontairement courte (cinq résultats) : le service public

   * Nominatim demande une utilisation raisonnable depuis un navigateur.

   */

  async searchCities(query: string): Promise<ReferenceCity[]> {

    const trimmed = query.trim();

    if (trimmed.length < 3) {

      return [];

    }



    const url = `${this.nominatimUrl}?format=jsonv2&limit=5&accept-language=fr&q=${encodeURIComponent(trimmed)}`;

    let raw: unknown;

    try {

      raw = JSON.parse(await this.request(url));

    } catch (error: unknown) {

      if (error instanceof SyntaxError) {

        throw new Error('recherche de villes impossible : réponse Nominatim non JSON');

      }

      // L'échec réseau conserve le message des trois tentatives de request().

      if (error instanceof Error && error.message.startsWith('échec HTTP')) {

        throw new Error(`recherche de villes impossible : ${this.errorMessage(error)}`);

      }

      throw error;

    }



    if (!Array.isArray(raw)) {

      return [];

    }



    // Nominatim renvoie parfois plusieurs entrées pour une même ville (nœud de la

    // ville, limite administrative du même nom…). On ne garde que des villes

    // distinctes : on écarte d'abord les entités non urbaines quand une vraie

    // ville existe, puis on supprime doublons et étiquettes identiques.

    type Candidate = {

      label: string;

      lat: number;

      lon: number;

      name: string;

      county: string | null;

      state: string | null;

      country: string | null;

      settlement: boolean;

    };



    const candidates: Candidate[] = [];

    for (const entry of raw) {

      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {

        continue;

      }

      const item = this.asObject(entry, 'ville Nominatim');

      const name = this.textProperty(item, 'name') ?? '';

      // Nominatim renvoie les coordonnées en texte, jamais en nombre.

      const latitude = Number(this.textProperty(item, 'lat'));

      const longitude = Number(this.textProperty(item, 'lon'));

      if (!name || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {

        continue;

      }



      // « Paris » devient « Paris, France » pour distinguer les homonymes.

      const addressRaw = item['address'];

      const address: JsonObject =

        typeof addressRaw === 'object' && addressRaw !== null

          ? this.asObject(addressRaw, 'adresse Nominatim')

          : {};

      // En France le département arrive sous « county », la région sous « state ».

      const country = this.textProperty(address, 'country');

      const county = this.textProperty(address, 'county');

      const state = this.textProperty(address, 'state');

      // Le département et la région distinguent mieux les homonymes que le pays :

      // on évite deux « Angers, France » indiscernables. Quand ils manquent, on

      // retombe sur l'ancien libellé « Ville, Pays ».

      const administrativeParts: string[] = [];

      for (const part of [county, state]) {

        if (!part || part === name || administrativeParts.includes(part)) continue;

        administrativeParts.push(part);

      }

      const label =

        administrativeParts.length > 0

          ? `${name}, ${administrativeParts.join(', ')}`

          : country

            ? `${name}, ${country}`

            : name;



      // Un lieu habité se reconnaît à son nom présent sous city/town/village.

      const settlement = Boolean(

        this.textProperty(address, 'city') ||

        this.textProperty(address, 'town') ||

        this.textProperty(address, 'village'),

      );

      candidates.push({

        label,

        lat: latitude,

        lon: longitude,

        name,

        county,

        state,

        country,

        settlement,

      });

    }



    // Si Nominatim a trouvé au moins une vraie ville, les entrées non urbaines

    // (arrondissements, zones…) ne font que brouiller la liste.

    const settlements = candidates.filter((candidate) => candidate.settlement);

    const chosen = settlements.length > 0 ? settlements : candidates;



    const cities: ReferenceCity[] = [];

    const seenKeys = new Set<string>();

    const seenLabels = new Set<string>();

    for (const candidate of chosen) {

      // Doublon : même nom avec les mêmes informations administratives.

      const key = [candidate.name, candidate.county, candidate.state, candidate.country]

        .map((part) => part?.toLowerCase() ?? '')

        .join('|');

      if (seenKeys.has(key)) {

        continue;

      }

      seenKeys.add(key);

      // Sécurité ultime : ne jamais afficher deux lignes identiques.

      if (seenLabels.has(candidate.label)) {

        continue;

      }

      seenLabels.add(candidate.label);

      cities.push({ label: candidate.label, lat: candidate.lat, lon: candidate.lon });

    }



    return cities;

  }



  /**

   * Formate un nombre avec arrondi aux unités les plus proches.

   * La règle spéciale des demi-unités correspond à l'arrondi « ties to even ».

   */

  formatNumber(value: number, digits = 0): string {

    const factor = 10 ** digits;

    const scaled = value * factor;

    const floor = Math.floor(scaled);

    const fraction = scaled - floor;

    const rounded = fraction === 0.5 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(scaled);



    return digits > 0 ? (rounded / factor).toFixed(digits) : String(rounded);

  }



  /** Affiche un nombre d'heures comme « 09h ». */

  formatHour(hour: number): string {

    return `${String(hour).padStart(2, '0')}h`;

  }



  /** Formate l'heure et la date locale comme dans l'en-tête de la page HTML. */

  formatCurrentTime(date: CalendarDate): string {

    const weekday = this.weekdays[this.weekday(date)];

    return (

      `${weekday} ${String(date.d).padStart(2, '0')}/` +

      `${String(date.m).padStart(2, '0')}/${date.y} ` +

      `${String(date.hh ?? 0).padStart(2, '0')}h` +

      `${String(date.min ?? 0).padStart(2, '0')}`

    );

  }



  /** Résume direction, vent moyen et rafales d'une fenêtre de vol. */

  formatWindowDetail(hours: WindHour[]): string {

    const speeds = hours.map((hour) => hour.v);

    const gusts = hours.map((hour) => hour.gust).filter(this.isNumber);

    const direction = this.averageDirection(hours.map((hour) => hour.dir).filter(this.isNumber));

    const bearing =

      direction === null

        ? '?'

        : `${this.formatNumber(direction, 1)}° (${this.cardinalPoint(direction)})`;

    const gust = gusts.length > 0 ? `${this.formatNumber(Math.max(...gusts))} km/h` : '?';



    return (

      `${bearing} / ${this.formatNumber(Math.min(...speeds))}-` +

      `${this.formatNumber(Math.max(...speeds))} km/h / raf. max ${gust}`

    );

  }



  /** Donne le point cardinal le plus proche d'une direction en degrés. */

  cardinalPoint(direction: number | null): string {

    if (direction === null) {

      return '?';

    }

    return this.directions[this.mod(this.roundEven(direction / 45), 8)];

  }



  /** Construit l'orientation lisible d'un site. */

  formatOrientations(spot: Spot): string {

    if (spot.override) {

      return spot.override.label;

    }



    const points = this.directions.filter(

      (_, index) => spot.orientations !== null && (spot.orientations & (1 << index)) !== 0,

    );

    return points.join('/') || 'non renseignée';

  }



  /** Formate le vent courant et les rafales. */

  formatWind(speed: number | null, direction: number | null, gust: number | null): string {

    const bearing =

      direction === null

        ? '?'

        : `${this.formatNumber(this.mod(direction, 360), 1)}° (${this.cardinalPoint(direction)})`;

    const average = speed === null ? '? km/h' : `${this.formatNumber(speed)} km/h`;

    const gustText = gust === null ? '?' : `${this.formatNumber(gust)} km/h`;



    return `${bearing} / ${average} / raf. ${gustText}`;

  }



  /** Résume le vent moyen pendant une période ou une journée complète. */

  formatForecastWind(hours: WindHour[]): string {

    const speeds = hours.map((hour) => hour.v).filter(this.isNumber);

    const directions = hours.map((hour) => hour.dir).filter(this.isNumber);

    const gusts = hours.map((hour) => hour.gust).filter(this.isNumber);

    const averageDirection = this.averageDirection(directions);

    const bearing =

      averageDirection !== null

        ? `${this.formatNumber(averageDirection, 1)}° (${this.cardinalPoint(averageDirection)})`

        : directions.length > 0

          ? 'variable'

          : '?';

    const speedRange =

      speeds.length > 0

        ? `${this.formatNumber(Math.min(...speeds))}-${this.formatNumber(Math.max(...speeds))} km/h`

        : '? km/h';

    const maximumGust = gusts.length > 0 ? `${this.formatNumber(Math.max(...gusts))} km/h` : '?';



    return `${bearing} / ${speedRange} / raf. max ${maximumGust}`;

  }



  /** Retourne le texte employé pour les dates des prévisions. */

  formatDayLabel(date: CalendarDate, now: CalendarDate): string {

    return this.dayLabel(date, now);

  }



  /** Résume les avertissements d'une période (difficile, vent faible, orientation limite). */

  getWindowAnnotations(hours: WindHour[], spot: Spot): string[] {

    const annotations: string[] = [];

    if (hours.some((hour) => hour.v >= this.windDifficult)) {

      annotations.push('conditions difficiles');

    }

    // Une fenêtre ne contient que des heures volables : le minimum de vent est déjà garanti.

    if (hours.some((hour) => hour.v < this.windWeakThreshold)) {

      annotations.push('vent faible');

    }

    if (hours.some((hour) => this.orientationExceedsSector(hour.dir, spot))) {

      annotations.push('orientation limite');

    }

    return annotations;

  }



  /** Évalue le vent avec les seuils et orientations du script de référence. */

  evaluateMoment(

    speed: number | null,

    direction: number | null,

    spot: Spot & { gust: number | null },

  ): FlightEvaluation {

    let orientationInMargin = false;

    const sectors = this.orientationSectors(spot);

    if (direction !== null && sectors.length > 0) {

      // Hors du secteur idéal : toléré uniquement dans la marge, sinon non volable.

      if (!this.directionInSectors(direction, sectors)) {

        if (!this.directionInSectors(direction, sectors, this.orientationMargin)) {

          return { flyable: false, reason: 'mal orienté' };

        }

        orientationInMargin = true;

      }

    }



    if (speed === null) {

      return { flyable: false, reason: 'pas de données' };

    }

    if (speed < this.windMinimum) {

      return {

        flyable: false,

        reason: `vent trop faible (${this.formatNumber(speed)} km/h)`,

      };

    }

    if (speed > this.windMaximum) {

      const gustText = spot.gust ? `, rafales ${spot.gust}` : '';

      return {

        flyable: false,

        reason: `vent trop fort (${this.formatNumber(speed)} km/h)${gustText}`,

      };

    }

    if (spot.gust === null) {

      return { flyable: false, reason: 'rafales non renseignées' };

    }

    if (spot.gust > this.gustMaximum) {

      return {

        flyable: false,

        reason: `rafales trop fortes (${this.formatNumber(spot.gust)} km/h)`,

      };

    }

    if (spot.gust - speed > this.gustSpreadMaximum) {

      return {

        flyable: false,

        reason:

          `rafales trop irrégulières (${this.formatNumber(spot.gust)} km/h, ` +

          `+${this.formatNumber(spot.gust - speed)} km/h sur le vent moyen)`,

      };

    }

    if (sectors.length === 0) {

      return { flyable: false, reason: 'orientations non renseignées' };

    }

    if (direction === null) {

      return { flyable: false, reason: 'direction non renseignée' };

    }



    const reasons: string[] = [];

    if (speed >= this.windDifficult) {

      reasons.push('conditions difficiles');

    }

    // Entre le minimum de vol et 15 km/h, le site reste volable mais est signalé.

    if (speed < this.windWeakThreshold) {

      reasons.push('vent faible');

    }

    if (orientationInMargin) {

      reasons.push('orientation limite');

    }



    return {

      flyable: true,

      reason: reasons.join(', ') || 'conditions OK',

    };

  }



  /** Secteurs horaires idéaux [début°, fin°] d'un site, exposés pour la rose des vents. */

  orientationSectorsForDisplay(spot: Spot): Array<readonly [number, number]> {

    return this.orientationSectors(spot);

  }



  /** Marge tolérée (degrés) de part et d'autre des orientations idéales. */

  get orientationMarginDegrees(): number {

    return this.orientationMargin;

  }



  /**

   * Statut d'une direction par rapport aux orientations du site, pour la rose des vents :

   * « ok » dans le secteur idéal, « limit » dans la marge tolérée, « no » ailleurs.

   */

  orientationStatus(direction: number | null, spot: Spot): 'ok' | 'limit' | 'no' {

    if (direction === null) {

      return 'no';

    }

    const sectors = this.orientationSectors(spot);

    if (sectors.length === 0) {

      return 'no'; // orientations inconnues : impossible de valider la direction.

    }

    if (this.directionInSectors(direction, sectors)) {

      return 'ok';

    }

    if (this.directionInSectors(direction, sectors, this.orientationMargin)) {

      return 'limit';

    }

    return 'no';

  }



  /**

   * Statut de la force du vent seul, pour les barres du graphe : il ne dépend

   * jamais de l'orientation. « weak » (bleu) sous le seuil faible, « ok » (vert)

   * entre ce seuil et le seuil difficile, « difficult » (orange) ensuite,

   * « no » (rouge) au-delà du maximum ou hors plage, données manquantes comprises.

   */

  windForceStatus(speed: number | null): 'weak' | 'ok' | 'difficult' | 'no' {

    if (speed === null || speed > this.windMaximum) {

      return 'no';

    }

    // Vent faible : en dessous du seuil de 15 km/h, même sous le minimum de vol.

    if (speed < this.windWeakThreshold) {

      return 'weak';

    }

    return speed >= this.windDifficult ? 'difficult' : 'ok';

  }



  /** Choisit le nom le plus long de la liste de noms de SpotAiR. */

  selectDisplayName(names: string[]): string {

    if (

      names.some((name) => {

        const normalized = this.normalizeName(name);

        return normalized.includes('plage de gohaud') || normalized.includes('saint michel chef');

      })

    ) {

      return 'Plage de Gohaud';

    }



    if (names.length === 0) {

      return 'site sans nom';

    }



    // L'expansion [...nom] compte chaque caractère Unicode séparément.

    return names

      .slice(1)

      .reduce((best, name) => ([...name].length > [...best].length ? name : best), names[0]);

  }



  /** Trouve les séquences d'au moins une heure consécutives volables. */

  windowsForDay(hours: WindHour[], spot: Spot): WindHour[][] {

    const windows: WindHour[][] = [];

    let run: WindHour[] = [];



    // Une petite fonction termine la séquence courante si elle atteint 1 h.

    const saveRun = (): void => {

      if (run.length >= 1) {

        windows.push(run);

      }

      run = [];

    };



    for (const hour of hours) {

      const evaluation = this.evaluateMoment(hour.v, hour.dir, {

        ...spot,

        gust: hour.gust,

      });



      if (!evaluation.flyable) {

        saveRun();

        continue;

      }



      const previous = run.at(-1);

      const isConsecutive =

        previous !== undefined &&

        this.dateKey(hour) * 24 + hour.hh - (this.dateKey(previous) * 24 + previous.hh) === 1;



      if (run.length > 0 && !isConsecutive) {

        saveRun();

      }

      run.push(hour);

    }



    saveRun();

    return windows;

  }



  /** Convertit les degrés en point cardinal après un arrondi « ties to even ». */

  private roundEven(value: number): number {

    const floor = Math.floor(value);

    const fraction = value - floor;

    if (fraction === 0.5) {

      return floor % 2 === 0 ? floor : floor + 1;

    }

    return Math.round(value);

  }



  /** Rend le modulo positif, même pour les angles négatifs. */

  private mod(value: number, divisor: number): number {

    return ((value % divisor) + divisor) % divisor;

  }



  /** Produit un indice de jour UTC sans laisser le fuseau du téléphone agir. */

  private dateKey(date: CalendarDate): number {

    return Math.floor(Date.UTC(date.y, date.m - 1, date.d) / 86_400_000);

  }



  /** Ajoute des jours civils à une date sans dépendre de l'heure locale. */

  private addDays(date: CalendarDate, count: number): CalendarDate {

    const result = new Date((this.dateKey(date) + count) * 86_400_000);

    return {

      y: result.getUTCFullYear(),

      m: result.getUTCMonth() + 1,

      d: result.getUTCDate(),

    };

  }



  /** Renvoie l'indice de jour de la semaine, avec lundi égal à zéro. */

  private weekday(date: CalendarDate): number {

    return this.mod(this.dateKey(date) + 3, 7);

  }



  /** Compare uniquement l'année, le mois et le jour. */

  private sameDay(first: CalendarDate, second: CalendarDate): boolean {

    return first.y === second.y && first.m === second.m && first.d === second.d;

  }



  /** Indique si une heure reste à venir : journées suivantes, ou aujourd'hui après l'heure courante. */

  private isUpcomingHour(hour: WindHour, now: CalendarDate): boolean {

    const dayOffset = this.dateKey(hour) - this.dateKey(now);

    if (dayOffset > 0) {

      return true;

    }

    // Journée en cours : seules les heures non encore passées sont retenues.

    return dayOffset === 0 && hour.hh >= (now.hh ?? 0);

  }



  /** Fabrique le libellé français « Demain » ou « sam 05/12 ». */

  private dayLabel(date: CalendarDate, now: CalendarDate): string {

    const offset = this.dateKey(date) - this.dateKey(now);

    if (offset === 0) {

      return "Aujourd'hui";

    }

    if (offset === 1) {

      return 'Demain';

    }

    return `${this.weekdays[this.weekday(date)]} ${String(date.d).padStart(2, '0')}/${String(date.m).padStart(2, '0')}`;

  }



  /** Adapte et vérifie le contenu JSON obtenu auprès d'un serveur. */

  private asObject(value: unknown, source: string): JsonObject {

    if (typeof value !== 'object' || value === null || Array.isArray(value)) {

      throw new Error(`Réponse ${source} invalide.`);

    }

    return value as JsonObject;

  }



  /** Extrait une propriété texte sans convertir silencieusement les autres types. */

  private textProperty(object: JsonObject, key: string): string | null {

    const value = object[key];

    return typeof value === 'string' ? value : null;

  }



  /** Extrait une valeur numérique JSON, en traitant null comme « inconnue ». */

  private numberProperty(object: JsonObject, key: string): number | null {

    const value = object[key];

    return typeof value === 'number' && Number.isFinite(value) ? value : null;

  }



  /** Vérifie qu'une valeur JavaScript est un nombre fini. */

  private isNumber(value: unknown): value is number {

    return typeof value === 'number' && Number.isFinite(value);

  }



  /** Met en pause l'exécution asynchrone entre deux appels météo. */

  private pause(milliseconds: number): Promise<void> {

    return new Promise((resolve) => setTimeout(resolve, milliseconds));

  }



  /** Transforme une erreur JavaScript ou réseau en texte explicite. */

  private errorMessage(error: unknown): string {

    return error instanceof Error ? error.message : String(error);

  }



  /**

   * Effectue la requête avec au plus trois tentatives.

   *

   * AbortController permet d'abandonner une requête qui dépasse le délai de 40 s.

   */

  private async request(url: string, options: RequestInit = {}): Promise<string> {

    let lastError: unknown;



    for (let attempt = 0; attempt < 3; attempt += 1) {

      const controller = new AbortController();

      const timeout = setTimeout(() => controller.abort(), 40_000);



      try {

        const response = await fetch(url, {

          ...options,

          signal: controller.signal,

        });

        if (!response.ok) {

          throw new Error(`HTTP ${response.status}`);

        }

        return await response.text();

      } catch (error: unknown) {

        lastError = error;

        if (attempt < 2) {

          await this.pause(1500 * (attempt + 1));

        }

      } finally {

        clearTimeout(timeout);

      }

    }



    throw new Error(`échec HTTP ${url} : ${this.errorMessage(lastError)}`);

  }



  /**

   * Récupère une donnée SpotAiR avec repli sur le cache local.

   *

   * Chaque réponse valide est archivée pour que, si l'API devient injoignable,

   * les sites connus restent affichés depuis la dernière réception correcte.

   * Les prévisions Open-Meteo ne passent jamais par ce cache.

   */

  private async fetchWithCache<T>(

    cacheKey: string,

    label: string,

    live: () => Promise<T>,

  ): Promise<T> {

    try {

      const value = await live();

      await this.spotAirCache.write(cacheKey, value);

      return value;

    } catch (error) {

      const cached = await this.spotAirCache.read<T>(cacheKey);

      if (cached !== null) {

        const date = new Date(cached.savedAt).toLocaleDateString('fr-FR', {

          day: '2-digit',

          month: '2-digit',

        });

        const notice = `Site SpotAiR injoignable : repli sur le cache local pour ${label} (dernière réception le ${date}).`;

        if (!this.cacheNotices.includes(notice)) {

          this.cacheNotices.push(notice);

        }

        return cached.value;

      }

      throw error;

    }

  }



  /** Récupère les clés publiques SpotAiR, mises à jour à chaque lancement. */

  private async getSpotAirKeys(): Promise<{ spots: string; balises: string }> {

    const source = await this.fetchWithCache('spotair/keys', 'les clés publiques', () =>

      this.request(this.bootDataUrl),

    );

    const match = /apiKeys\s*=\s*(\{.*?\})/s.exec(source);



    if (!match) {

      throw new Error('apiKeys introuvables dans bootdata.js.php (site modifié ?)');

    }



    const keys = this.asObject(JSON.parse(match[1]), 'SpotAiR');

    const spots = this.textProperty(keys, 'spots');

    const balises = this.textProperty(keys, 'balises');

    if (!spots || !balises) {

      throw new Error('Les clés SpotAiR des sites ou des balises sont absentes.');

    }

    return { spots, balises };

  }



  /** Envoie un formulaire à l'API SpotAiR et vérifie sa réponse. */

  private async spotAirPost(path: string, payload: URLSearchParams, key: string): Promise<unknown> {

    const body = await this.request(`${this.dataHost}${path}`, {

      method: 'POST',

      headers: {

        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',

        'X-Spotair-Apikey': key,

      },

      body: payload.toString(),

    });



    let response: JsonObject;

    try {

      response = this.asObject(JSON.parse(body), 'SpotAiR');

    } catch (error: unknown) {

      if (error instanceof SyntaxError) {

        throw new Error('réponse SpotAiR non JSON');

      }

      throw error;

    }



    const code = String(response['code']);

    const data = response['data'];

    if (!['200', '0'].includes(code) && data == null) {

      throw new Error(`réponse SpotAiR anormale : ${String(response['msg'] ?? '')}`);

    }

    if (data === undefined) {

      throw new Error('réponse SpotAiR sans données');

    }

    return data;

  }



  /** Construit les quatre coordonnées de la boîte autour de Nantes. */

  private boxAround(lat: number, lon: number, radiusKm: number): Record<string, number> {

    const latitudeDelta = (radiusKm / 111.32) * 1.05;

    const longitudeDelta = (radiusKm / (111.32 * Math.cos((lat * Math.PI) / 180))) * 1.05;



    return {

      sud: this.roundToDigits(lat - latitudeDelta, 4),

      nord: this.roundToDigits(lat + latitudeDelta, 4),

      ouest: this.roundToDigits(lon - longitudeDelta, 4),

      est: this.roundToDigits(lon + longitudeDelta, 4),

    };

  }



  /** Applique l'arrondi aux décimales demandées pour les boîtes géographiques. */

  private roundToDigits(value: number, digits: number): number {

    const factor = 10 ** digits;

    return this.roundEven(value * factor) / factor;

  }



  /** Estime la distance en kilomètres entre deux coordonnées. */

  private distanceKm(

    firstLat: number,

    firstLon: number,

    secondLat: number,

    secondLon: number,

  ): number {

    return Math.hypot(

      (firstLat - secondLat) * 111.32,

      (firstLon - secondLon) * 111.32 * Math.cos((((firstLat + secondLat) / 2) * Math.PI) / 180),

    );

  }



  /** Retourne tous les spots parapente acceptés dans le rayon demandé. */

  private async getSpots(

    key: string,

    referenceCity: ReferenceCity,

    radiusKm: number,

  ): Promise<Spot[]> {

    // Charge le fichier JSON local généré par scripts/fetch-spotair.mjs.

    let fileContent: LocalSitesFile;

    try {

      const response = await fetch('data/sites-parapente.json');

      if (!response.ok) {

        throw new Error(`HTTP ${response.status}`);

      }

      fileContent = (await response.json()) as LocalSitesFile;

    } catch (error: unknown) {

      this.cacheNotices.push(

        `Impossible de charger les sites locaux : ${this.errorMessage(error)}. Vérifiez que public/data/sites-parapente.json existe.`,

      );

      return [];

    }



    if (!Array.isArray(fileContent.sites)) {

      throw new Error('Le fichier de sites local est invalide.');

    }



    // Plusieurs sites peuvent être une même aire avec plusieurs décollages.

    const groups = new Map<string, SpotGroup>();

    for (const site of fileContent.sites) {

      if (site.lat === null || site.lon === null) {

        continue;

      }



      const groupKey = `${this.roundToDigits(site.lat, 2)}|${this.roundToDigits(site.lon, 2)}`;

      let group = groups.get(groupKey);

      if (!group) {

        group = {

          lat: site.lat,

          id: site.id,

          lon: site.lon,

          type: site.type ?? 0,

          orientations: site.orientations,

          defavo: site.defavo,

          names: [site.nom],

          levels: [site.niveau],

        };

        groups.set(groupKey, group);

      } else {

        // Fusionne les pratiques et noms si le même groupe existe déjà.

        group.type |= site.type ?? 0;

        if (site.orientations !== null) {

          group.orientations = (group.orientations ?? 0) | site.orientations;

        }

        if (site.defavo !== null) {

          group.defavo = group.defavo === null ? site.defavo : group.defavo & site.defavo;

        }

        group.names.push(site.nom);

        if (site.niveau && !group.levels.includes(site.niveau)) {

          group.levels.push(site.niveau);

        }

      }

    }



    const spots: Spot[] = [];

    for (const group of groups.values()) {

      // Le bit 8 est le treuil : s'il figure dans le groupe, le groupe est exclu.

      if ((group.type & this.winchType) !== 0) {

        continue;

      }

      if ((group.type & this.paraglidingType) === 0) {

        continue;

      }



      const distance = this.distanceKm(group.lat, group.lon, referenceCity.lat, referenceCity.lon);

      if (distance > radiusKm || this.hasExcludedName(group.names)) {

        continue;

      }



      let orientations = group.orientations;

      if (orientations === null && group.defavo !== null) {

        orientations = ~group.defavo & 0xff;

      }



      spots.push({

        nom: this.selectDisplayName(group.names),

        lat: group.lat,

        lon: group.lon,

        km: this.roundEven(distance),

        url: group.id === null ? null : `${this.spotPagePrefix}${group.id}`,

        orientations,

        niveau: [...new Set(group.levels)].sort().join('/'),

        override: this.orientationOverrideFor(group.names),

      });

    }



    // Les sites sont triés du plus proche au plus éloigné.

    return spots.sort((first, second) => first.km - second.km);

  }



  /** Regroupe les champs d'un site ou d'un de ses décollages enfants. */

  private addSpotEntry(group: SpotGroup, entry: JsonObject): void {

    // Le premier appel porte le site lui-même : on retient son id pour la page publique

    // (ou celui du décollage si le site parent n'en expose pas).

    if (group.id === null) {

      group.id = this.numberProperty(entry, 'id');

    }



    const type = this.numberProperty(entry, 'type') ?? 0;

    group.type |= type;



    if ((type & this.paraglidingType) !== 0) {

      const orientations = this.numberProperty(entry, 'orientations');

      if (orientations) {

        group.orientations = (group.orientations ?? 0) | orientations;

      }



      const defavo = this.numberProperty(entry, 'orientations_defavo');

      if (defavo !== null) {

        group.defavo = group.defavo === null ? defavo : group.defavo & defavo;

      }

    }



    const names = this.readNames(entry['noms']);

    const name =

      names['fr'] ??

      names['en'] ??

      Object.values(names).find((candidate) => candidate.trim()) ??

      this.textProperty(entry, 'nom');

    if (name && !group.names.includes(name)) {

      group.names.push(name);

    }



    const level = entry['niveau'];

    if (typeof level === 'string' || typeof level === 'number') {

      if (String(level)) {

        group.levels.push(String(level));

      }

    }

  }



  /** Lit les noms traduits sans supposer la forme des données JSON. */

  private readNames(value: unknown): Record<string, string> {

    if (typeof value !== 'object' || value === null || Array.isArray(value)) {

      return {};

    }



    const names: Record<string, string> = {};

    for (const [language, name] of Object.entries(value)) {

      if (typeof name === 'string' && name.trim()) {

        names[language] = name;

      }

    }

    return names;

  }



  /** Normalise un nom pour ignorer les accents et les tirets. */

  private normalizeName(name: string): string {

    return name

      .toLowerCase()

      .normalize('NFD')

      .replace(/[\u0300-\u036f]/g, '')

      .replace(/-/g, ' ');

  }



  /** Cherche les noms appartenant à la liste noire du script. */

  private hasExcludedName(names: string[]): boolean {

    return names.some((name) => {

      const normalized = this.normalizeName(name);

      return this.excludedNames.some((excluded) => normalized.includes(excluded));

    });

  }



  /** Applique l'orientation personnalisée correspondant au nom du site. */

  private orientationOverrideFor(names: string[]): OrientationOverride | null {

    // Un nom peut contenir plusieurs mots-clés (« Le-piquet - Beaulieu-sur-layon ») :

    // on retient le mot-clé le plus long, donc le plus précis, quel que soit l'ordre.

    let best: { keyword: string; override: OrientationOverride } | null = null;

    for (const name of names) {

      const normalized = this.normalizeName(name);

      for (const [keyword, override] of Object.entries(this.orientationOverrides)) {

        if (!normalized.includes(keyword)) {

          continue;

        }

        if (best === null || keyword.length > best.keyword.length) {

          best = { keyword, override };

        }

      }

    }

    return best?.override ?? null;

  }



  /** Construit la liste des balises météo dans la zone demandée. */

  private async getBeacons(

    key: string,

    referenceCity: ReferenceCity,

    radiusKm: number,

  ): Promise<Beacon[]> {

    const bounds = this.boxAround(referenceCity.lat, referenceCity.lon, radiusKm);

    const payload = new URLSearchParams({

      sud: String(bounds['sud']),

      nord: String(bounds['nord']),

      ouest: String(bounds['ouest']),

      est: String(bounds['est']),

    });

    // Clé de cache par ville et rayon : la boîte est déterministe pour les deux.

    const raw = await this.fetchWithCache(

      `spotair/beacons/${referenceCity.lat}|${referenceCity.lon}|r${radiusKm}`,

      'les balises météo',

      () => this.spotAirPost('/balises/releves-get.php', payload, key),

    );



    if (!Array.isArray(raw)) {

      throw new Error('La liste de balises SpotAiR est invalide.');

    }



    return raw.flatMap((item: unknown) => {

      if (typeof item !== 'object' || item === null || Array.isArray(item)) {

        return [];

      }

      const beacon = item as JsonObject;

      const latitude = this.numberProperty(beacon, 'latitude');

      const longitude = this.numberProperty(beacon, 'longitude');

      if (latitude === null || longitude === null) {

        return [];

      }



      const readings = Array.isArray(beacon['releves']) ? beacon['releves'] : [];

      const reading = this.readBeaconReading(readings[0]);

      return [

        {

          name: this.textProperty(beacon, 'nom') ?? 'balise sans nom',

          lat: latitude,

          lon: longitude,

          // Un champ « active » non vide est considéré comme vrai.

          active: Boolean(beacon['active']),

          reading,

          km: this.roundEven(

            this.distanceKm(latitude, longitude, referenceCity.lat, referenceCity.lon),

          ),

        },

      ];

    });

  }



  /** Adapte le dernier relevé connu d'une balise SpotAiR. */

  private readBeaconReading(value: unknown): BeaconReading {

    if (typeof value !== 'object' || value === null || Array.isArray(value)) {

      return {

        date: null,

        averageSpeed: null,

        direction: null,

        maximumSpeed: null,

      };

    }



    const reading = value as JsonObject;

    return {

      date: this.numberProperty(reading, 'date_releve'),

      averageSpeed: this.numberProperty(reading, 'vmoy'),

      direction: this.numberProperty(reading, 'direction'),

      maximumSpeed: this.numberProperty(reading, 'vmax'),

    };

  }



  /** Récupère le vent prévisionnel horaire d'un site, d'aujourd'hui inclus jusqu'à J+3. */

  private async getForecast(spot: Spot): Promise<SpotForecast> {

    const parameters = new URLSearchParams({

      latitude: String(spot.lat),

      longitude: String(spot.lon),

      current: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m',

      hourly: 'wind_speed_10m,wind_direction_10m,wind_gusts_10m',

      daily: 'sunrise,sunset',

      forecast_days: '4',

      timezone: 'Europe/Paris',

    });

    const response = this.asObject(

      JSON.parse(await this.request(`${this.openMeteoUrl}?${parameters.toString()}`)),

      'Open-Meteo',

    );

    const hourly = this.asObject(response['hourly'], 'prévision Open-Meteo');

    const times = hourly['time'];

    const speeds = hourly['wind_speed_10m'];

    const directions = hourly['wind_direction_10m'];

    const gusts = hourly['wind_gusts_10m'];



    if (

      !Array.isArray(times) ||

      !Array.isArray(speeds) ||

      !Array.isArray(directions) ||

      !Array.isArray(gusts)

    ) {

      throw new Error('Les valeurs horaires Open-Meteo sont incomplètes.');

    }



    const hours: WindHour[] = [];

    for (let index = 0; index < times.length; index += 1) {

      const time = times[index];

      if (typeof time !== 'string') {

        continue;

      }

      const date = this.parseApiDate(time);

      if (date === null) {

        continue;

      }

      const speed = this.numberInArray(speeds[index]) ?? 0;

      hours.push({

        ...date,

        t: time,

        v: speed,

        dir: this.numberInArray(directions[index]),

        gust: this.numberInArray(gusts[index]),

      });

    }



    const current =

      typeof response['current'] === 'object' &&

      response['current'] !== null &&

      !Array.isArray(response['current'])

        ? (response['current'] as JsonObject)

        : {};



    return {

      nowTime: this.textProperty(current, 'time'),

      currentSpeed: this.numberProperty(current, 'wind_speed_10m'),

      currentDirection: this.numberProperty(current, 'wind_direction_10m'),

      currentGust: this.numberProperty(current, 'wind_gusts_10m'),

      hours,

      sunDays: this.parseSunTimes(response['daily']),

    };

  }



  /**

   * Convertit le bloc « daily » d'Open-Meteo en lever/coucher du soleil par jour prévu.

   * Les datetimes sont en heure locale Europe/Paris (paramètre de la requête). Renvoie une

   * liste vide si le bloc est absent ou illisible, pour ne jamais bloquer l'affichage des vents.

   */

  parseSunTimes(dailyValue: unknown): DaySunTimes[] {

    if (typeof dailyValue !== 'object' || dailyValue === null || Array.isArray(dailyValue)) {

      return [];

    }

    const daily = dailyValue as JsonObject;

    const times = daily['time'];

    const sunrises = daily['sunrise'];

    const sunsets = daily['sunset'];

    if (!Array.isArray(times) || !Array.isArray(sunrises) || !Array.isArray(sunsets)) {

      return [];

    }



    const days: DaySunTimes[] = [];

    for (let index = 0; index < times.length; index += 1) {

      const date = this.parseApiDateOnly(times[index]);

      if (date === null) {

        continue; // Jour illisible : ignoré, les autres jours sont conservés.

      }

      days.push({

        date,

        sunrise: typeof sunrises[index] === 'string' ? sunrises[index] : null,

        sunset: typeof sunsets[index] === 'string' ? sunsets[index] : null,

      });

    }

    return days;

  }



  /** Lit une date « YYYY-MM-DD » (sans l'heure) renvoyée par Open-Meteo. */

  private parseApiDateOnly(value: unknown): CalendarDate | null {

    if (typeof value !== 'string') {

      return null;

    }

    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);

    if (!match) {

      return null;

    }

    return {

      y: Number(match[1]),

      m: Number(match[2]),

      d: Number(match[3]),

    };

  }



  /** Convertit une valeur inconnue en nombre uniquement si elle est valide. */

  private numberInArray(value: unknown): number | null {

    return typeof value === 'number' && Number.isFinite(value) ? value : null;

  }



  /** Lit la date « YYYY-MM-DDTHH:mm » renvoyée par les deux services web. */

  private parseApiDate(value: string | null): ParsedDateTime | null {

    if (value === null) {

      return null;

    }

    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);

    if (!match) {

      return null;

    }

    return {

      y: Number(match[1]),

      m: Number(match[2]),

      d: Number(match[3]),

      hh: Number(match[4]),

      min: Number(match[5]),

    };

  }



  /** Utilise l'heure Open-Meteo + 30 minutes comme référence locale. */

  private getLocalReferenceTime(

    forecasts: Array<{ spot: Spot; forecast: SpotForecast }>,

  ): CalendarDate {

    for (const { forecast } of forecasts) {

      const parsed = this.parseApiDate(forecast.nowTime);

      if (parsed?.hh !== undefined && parsed.min !== undefined) {

        const minutes = parsed.hh * 60 + parsed.min + 30;

        const dayOffset = Math.floor(minutes / 1440);

        const date = this.addDays(parsed, dayOffset);

        const withinDay = this.mod(minutes, 1440);

        return {

          ...date,

          hh: Math.floor(withinDay / 60),

          min: withinDay % 60,

        };

      }

    }

    return this.getParisTime();

  }



  /** Obtient la date courante du fuseau Europe/Paris en cas de repli réseau. */

  private getParisTime(): CalendarDate {

    const parts = new Intl.DateTimeFormat('en-GB', {

      timeZone: 'Europe/Paris',

      year: 'numeric',

      month: '2-digit',

      day: '2-digit',

      hour: '2-digit',

      minute: '2-digit',

      hourCycle: 'h23',

    }).formatToParts(new Date());

    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

    return {

      y: Number(values['year']),

      m: Number(values['month']),

      d: Number(values['day']),

      hh: Number(values['hour']),

      min: Number(values['minute']),

    };

  }



  /** Sélectionne la balise active la plus proche du site dont le relevé est récent. */

  private findNearestBeacon(spot: Spot, beacons: Beacon[], nowTimestamp: number): Beacon | null {

    let nearest: Beacon | null = null;

    let nearestDistance = Number.POSITIVE_INFINITY;



    for (const beacon of beacons) {

      if (!beacon.active) {

        continue;

      }

      const distance = this.distanceKm(beacon.lat, beacon.lon, spot.lat, spot.lon);

      const reading = beacon.reading;

      // Sans limite de distance : la plus proche prime toujours ; seule la fraîcheur
      // du relevé (moins d'une heure) garantit un état « en ce moment ».

      if (

        reading.date === null ||

        nowTimestamp - reading.date > this.beaconFreshnessSeconds ||

        reading.averageSpeed === null

      ) {

        continue;

      }

      if (distance < nearestDistance) {

        nearest = beacon;

        nearestDistance = distance;

      }

    }

    return nearest;

  }



  /**
   * Vent « en ce moment » : uniquement le relevé réel de la balise SpotAiR la plus
   * proche, jamais les valeurs interpolées d'Open-Meteo. Sans balise exploitable,
   * tout reste à null et l'évaluation répondra « pas de données ».
   */

  private getCurrentConditions(spot: Spot, beacon: Beacon | null): CurrentConditions {

    if (beacon === null) {

      return {

        speed: null,

        direction: null,

        gust: null,

        source: 'aucune balise',

        // Sans balise retenue, aucune distance à colorer dans l'affichage.

        beaconDistanceKm: null,

      };

    }



    const distance = this.distanceKm(beacon.lat, beacon.lon, spot.lat, spot.lon);

    return {

      speed: beacon.reading.averageSpeed,

      direction: beacon.reading.direction,

      gust: beacon.reading.maximumSpeed,

      // Le nom de la balise et sa distance au site sont affichés dans les résultats.

      source:

        `balise ${beacon.name} (` +

        `${this.formatNumber(distance, 1)} km)`,

      // La couleur du relevé « en ce moment » dépend de cette distance (orange > 10 km, rouge > 20 km).

      beaconDistanceKm: distance,

    };

  }



  /** Renvoie les secteurs horaires idéaux [début°, fin°] d'un site (fin peut dépasser 360). */

  private orientationSectors(spot: Spot): Array<readonly [number, number]> {

    if (spot.override !== null) {

      const angles = spot.override.angles;

      if (angles.length === 0) {

        return [];

      }

      // Les angles de l'override sont les bornes du secteur favorable principal ;

      // certains sites (plusieurs décollages) ajoutent des secteurs secondaires.

      const start = this.mod(angles[0] ?? 0, 360);

      let end = this.mod(angles[angles.length - 1] ?? 0, 360);

      if (end < start) {

        end += 360;

      }

      const sectors: Array<readonly [number, number]> = [[start, end]];

      for (const extra of spot.override.sectors ?? []) {

        let s = this.mod(extra[0] ?? 0, 360);

        let e = this.mod(extra[extra.length - 1] ?? 0, 360);

        if (e < s) {

          e += 360;

        }

        sectors.push([s, e]);

      }

      return sectors;

    }



    const mask = spot.orientations ?? 0;

    if (mask === 0) {

      return [];

    }

    return this.maskOrientationSectors(mask);

  }



  /** Décompose le masque SpotAiR en secteurs entre la première et la dernière direction favorables. */

  private maskOrientationSectors(orientations: number): Array<readonly [number, number]> {

    const isSet = (index: number): boolean => ((orientations >> index) & 1) !== 0;



    // Cas particulier : toutes les directions sont favorables.

    if (this.directions.every((_, index) => isSet(index))) {

      return [[0, 360]];

    }



    const sectors: Array<readonly [number, number]> = [];

    for (let index = 0; index < this.directions.length; index += 1) {

      const previous = (index + this.directions.length - 1) % this.directions.length;

      if (!isSet(index) || isSet(previous)) {

        continue; // pas un début de secteur favorable

      }



      // Compte les directions favorables consécutives, en sens horaire.

      let length = 0;

      for (let step = 0; ; step += 1) {

        if (!isSet((index + step) % this.directions.length)) {

          break;

        }

        length += 1;

      }



      // Bornes au centre des directions extrêmes (ex. « N/NE » → [0°, 45°]), comme pour

      // les overrides manuels : la marge tolérée de ±orientationMargin° est appliquée

      // ensuite par evaluateMoment, pas ici.

      const start = index * 45;

      const end = index * 45 + (length - 1) * 45;

      sectors.push([start, end]);

    }

    return sectors;

  }



  /** Vérifie si la direction est dans un secteur, éventuellement avec une marge tolérée. */

  private directionInSectors(

    direction: number,

    sectors: Array<readonly [number, number]>,

    margin = 0,

  ): boolean {

    return sectors.some(([start, end]) => {

      const width = end - start; // de 0 (direction unique) à 360°

      if (width >= 360) {

        return true;

      }

      const relative = this.mod(direction - start, 360); // [0, 360)

      return relative <= width + margin || (margin > 0 && relative >= 360 - margin);

    });

  }



  /** Indique si le vent est dans la marge au-delà des orientations idéales. */

  private orientationExceedsSector(direction: number | null, spot: Spot): boolean {

    if (direction === null) {

      return false;

    }

    const sectors = this.orientationSectors(spot);

    if (sectors.length === 0) {

      return false;

    }

    return (

      !this.directionInSectors(direction, sectors) &&

      this.directionInSectors(direction, sectors, this.orientationMargin)

    );

  }



  /** Regroupe des directions en une moyenne circulaire (0° = 360°). */

  private averageDirection(directions: number[]): number | null {

    if (directions.length === 0) {

      return null;

    }

    const sine = directions.reduce(

      (sum, direction) => sum + Math.sin((direction * Math.PI) / 180),

      0,

    );

    const cosine = directions.reduce(

      (sum, direction) => sum + Math.cos((direction * Math.PI) / 180),

      0,

    );

    if (Math.hypot(sine, cosine) < 1e-9) {

      return null;

    }

    return this.mod((Math.atan2(sine, cosine) * 180) / Math.PI, 360);

  }

  /**
   * Synchronise les sites depuis SpotAiR et régénère le fichier JSON local.
   */
  async syncSitesFromSpotAir(): Promise<void> {
    const keys = await this.getSpotAirKeys();
    const allSites: LocalSite[] = [];

    for (const pratique of ['parapente', 'treuil']) {
      try {
        const payload = new URLSearchParams({
          sud: '41', nord: '51.5', ouest: '-5', est: '9',
          pratique: pratique === 'parapente' ? '1' : '8'
        });
        const raw = await this.spotAirPost('/spots/spots-get.php', payload, keys.spots);
        if (!Array.isArray(raw)) continue;

        for (const rawSpot of raw) {
          const spot = this.asObject(rawSpot, 'site');
          allSites.push({
            id: this.numberProperty(spot, 'id') ?? 0,
            nom: Object.values(this.readNames(spot['noms']))[0] || 'Site',
            lat: this.numberProperty(spot, 'latitude'),
            lon: this.numberProperty(spot, 'longitude'),
            type: this.numberProperty(spot, 'type') ?? 0,
            orientations: this.numberProperty(spot, 'orientations'),
            defavo: this.numberProperty(spot, 'orientations_defavo'),
            niveau: 'A/B/C',
            pays: 'France'
          });
        }
      } catch (error) {
        this.cacheNotices.push(
          `Erreur sync ${pratique} : ${this.errorMessage(error)}`
        );
      }
    }

    const uniqueSites = Array.from(new Map(allSites.map(s => [s.id, s])).values());
    this.cacheNotices.push(
      `${uniqueSites.length} sites récupérés. Exécutez: node scripts/fetch-spotair.mjs`
    );
    await this.spotAirCache.clear();
  }

}



/**

 * Un groupe intermédiaire sert uniquement à fusionner un spot et ses enfants.

 * Les propriétés sont mutables pendant la fusion, contrairement à Spot.

 */

interface SpotGroup {

  lat: number;

  /** Id du site (ou de son décollage) pour la page publique SpotAiR. */

  id: number | null;

  lon: number;

  type: number;

  orientations: number | null;

  defavo: number | null;

  names: string[];

  levels: string[];

}



/** Une balise enrichie avec le relevé lu dans la réponse SpotAiR. */

interface Beacon {

  name: string;

  lat: number;

  lon: number;

  active: boolean;

  reading: BeaconReading;

  km: number;

}



/** La météo sélectionnée pour l'affichage de l'état en direct. */

interface CurrentConditions {

  speed: number | null;

  direction: number | null;

  gust: number | null;

  source: string;

  /** Distance balise ↔ site en kilomètres ; null quand aucune balise n'est retenue. */

  beaconDistanceKm: number | null;

}



/** Date/heure reconnue dans un texte transmis par une API. */

interface ParsedDateTime extends CalendarDate {

  hh: number;

  min: number;






}
