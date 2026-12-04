import { Component, OnInit, inject, signal } from '@angular/core';
import { DayForecast, FlightReport, SiteResult, Spot } from './vol.models';
import { VolService } from './vol.service';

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
  imports: [],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  /** Le service injecté s'occupe des API et des règles de vol. */
  private readonly volService = inject(VolService);

  /** Valeurs initiales reprises de la page HTML et du script Python. */
  readonly radiusKm = signal(100);
  readonly daysToShow = signal(3);

  /** États d'interface observables dans le modèle HTML Angular. */
  readonly report = signal<FlightReport | null>(null);
  readonly isLoading = signal(false);
  readonly statusMessage = signal('Chargement des sites et prévisions…');
  readonly errorMessage = signal('');

  /**
   * Angular appelle cette méthode une fois le composant prêt.
   * Elle lance le même chargement initial que la page HTML de référence.
   */
  ngOnInit(): void {
    void this.refresh();
  }

  /** Lit le rayon saisi sans laisser le type DOM entrer dans le calcul métier. */
  onRadiusInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    const value = Number(input.value);
    if (Number.isFinite(value)) {
      this.radiusKm.set(value);
    }
  }

  /** Met à jour l'horizon de prévisions sélectionné. */
  onDaysChange(event: Event): void {
    const select = event.target as HTMLSelectElement;
    const value = Number(select.value);
    if (Number.isInteger(value)) {
      this.daysToShow.set(value);
    }
  }

  /**
   * Recharge le rapport lorsque la personne appuie sur « Actualiser ».
   * Les erreurs de saisie et de réseau sont présentées dans la page.
   */
  async refresh(): Promise<void> {
    const radius = this.radiusKm();
    const days = this.daysToShow();

    if (!Number.isFinite(radius) || radius < 20 || radius > 200) {
      this.errorMessage.set('Le rayon doit être compris entre 20 et 200 km.');
      return;
    }
    if (!Number.isInteger(days) || days < 1 || days > 3) {
      this.errorMessage.set('Choisissez un horizon de 1 à 3 jours.');
      return;
    }

    this.isLoading.set(true);
    this.errorMessage.set('');
    this.statusMessage.set('Chargement des sites, balises et prévisions…');

    try {
      // Le service retourne des données prêtes à afficher par ce composant.
      const report = await this.volService.loadReport(radius, days);
      this.report.set(report);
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
      this.statusMessage.set('Échec du chargement');
    } finally {
      this.isLoading.set(false);
    }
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

  /** Liste des journées sélectionnées, utilisée par la carte des prévisions. */
  displayedDays(): DayForecast[] {
    return this.report()?.results[0]?.days ?? [];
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

  /** Résume le vent d'un créneau, au même format que le rapport Python. */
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
