/**
 * Les types de ce fichier décrivent les données échangées par l'application.
 *
 * Un type aide TypeScript à repérer les erreurs pendant l'écriture du code.
 * Il ne transforme pas automatiquement les données reçues d'un serveur : les
 * réponses HTTP doivent donc toujours être vérifiées à l'exécution.
 */

/** Un objet simple reçu dans une réponse JSON. */
export interface JsonObject {
  [key: string]: unknown;
}

/** Le remplacement d'orientation particulier défini pour certains sites. */
export interface OrientationOverride {
  /** Texte court utilisé dans l'interface, par exemple « N/NE ». */
  label: string;
  /** Bornes horaires (début et fin, en sens horaire) du secteur de vent favorable principal, en degrés. */
  angles: readonly number[];
  /** Secteurs de vent supplémentaires [début°, fin°], pour les sites à plusieurs décollages. */
  sectors?: Array<readonly number[]>;
}

/** Une ville de référence pour centrer la recherche : Nantes par défaut, modifiable. */
export interface ReferenceCity {
  /** Nom affiché dans l'interface et comparé à la saisie, par exemple « Nantes ». */
  label: string;
  lat: number;
  lon: number;
}

/** Un site de décollage retenu après filtrage. */
export interface Spot {
  nom: string;
  lat: number;
  lon: number;
  /** Distance arrondie en kilomètres depuis la ville de référence choisie. */
  km: number;
  /** Lien vers la page publique du site ; null si l'identifiant est inconnu. */
  url: string | null;
  /** Masque binaire des orientations favorables au décollage ; null signifie inconnu. */
  orientations: number | null;
  niveau: string;
  override: OrientationOverride | null;
}

/** Une valeur de vent enregistrée pour une heure donnée par Open-Meteo. */
export interface WindHour {
  y: number;
  m: number;
  d: number;
  hh: number;
  min: number;
  /** Texte horaire d'origine, utile pour le diagnostic. */
  t: string;
  v: number;
  dir: number | null;
  gust: number | null;
  /** True when this time falls within the non-flyable night hours (paragliding rule: 30 minutes before sunrise and 30 minutes after sunset). */
  night?: boolean;
}

/** Le lever et le coucher du soleil (heure locale Europe/Paris) d'un jour de prévision. */
export interface DaySunTimes {
  /** Date du jour, indépendante du fuseau horaire de l'appareil. */
  date: CalendarDate;
  /** Datetime ISO locale, par exemple « 2026-12-07T08:33 » ; null si indisponible. */
  sunrise: string | null;
  sunset: string | null;
}

/** Bornes horaires non volables d'une journée, selon la règle parapente « 30 minutes avant le lever du soleil et 30 minutes après le coucher », arrondies à l'heure pleine la plus proche. */
export interface NightLimits {
  /** Première heure volable du matin : « lever − 30 min » arrondi à l'heure pleine la plus proche (marge 08:29 → volable dès 08:00 ; marge 08:31 → volable dès 09:00). */
  morningStart: number;
  /** Première heure non volable du soir : « coucher + 30 min » arrondi à l'heure pleine la plus proche (marge 17:55 → volable jusquà 18:00 ; marge 18:01 → non volable dès 18:00). */
  eveningStart: number;
}

/** Les prévisions d'un site et ses conditions météo actuelles. */
export interface SpotForecast {
  nowTime: string | null;
  currentSpeed: number | null;
  currentDirection: number | null;
  currentGust: number | null;
  hours: WindHour[];
  /** Le lever/coucher du soleil de chaque jour prévu, demandés dans la même requête Open-Meteo. */
  sunDays: DaySunTimes[];
}

/** Un relevé de vent récent fourni par une station physique (OpenWindMap, etc.). */
export interface WindStation {
  /** Identifiant de la station chez OpenWindMap ; null si absent, ce qui interdit de rapatrier son historique. */
  id: string | null;
  name: string;
  lat: number;
  lon: number;
  /** Vitesse moyenne du vent en km/h ; null si inconnue. */
  averageSpeedKmh: number | null;
  /** Direction météorologique (d'où vient le vent), en degrés. */
  directionDeg: number | null;
  /** Rafales maximales en km/h ; null si inconnues. */
  gustKmh: number | null;
  /** Horodatage du relevé, en millisecondes depuis epoch. */
  observedAtMs: number;
}

/** Une journée de prévisions et ses périodes de vol possibles. */
export interface DayForecast {
  /** Date civile, indépendante du fuseau horaire de l'appareil. */
  date: CalendarDate;
  label: string;
  hours: WindHour[];
  /** Chaque période contient au moins deux heures consécutives volables. */
  windows: WindHour[][];
}

/** Date/heure civile du fuseau Europe/Paris. */
export interface CalendarDate {
  y: number;
  m: number;
  d: number;
  hh?: number;
  min?: number;
}

/** Un site avec l'état en direct et ses jours de prévisions. */
export interface SiteResult {
  spot: Spot;
  forecast: SpotForecast;
  flyable: boolean;
  reason: string;
  speed: number | null;
  direction: number | null;
  gust: number | null;
  source: string;

  /** Distance station ↔ site en kilomètres ; null quand aucune station n'est retenue. */
  stationDistanceKm: number | null;
  /** Nombre d'heures volables durant l'horizon sélectionné. */
  goodHours: number;
  days: DayForecast[];
  /** Les heures passées du jour (depuis minuit), rapatriées des archives OpenWindMap : relevés réels uniquement, jamais d'interpolation. Vide quand la balise retenue n'a pas fourni d'historique. */
  currentHour?: WindHour[];
}

/** L'ensemble des données calculées et prêtes à afficher par Angular. */
export interface FlightReport {
  radiusKm: number;
  daysToShow: number;
  now: CalendarDate | null;
  spots: Spot[];
  results: SiteResult[];
  errors: string[];
  isEmpty: boolean;
}

/** Résultat d'une évaluation selon les règles météo. */
export interface FlightEvaluation {
  flyable: boolean;
  reason: string;
}

