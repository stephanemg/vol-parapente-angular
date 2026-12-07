import { Injectable } from '@angular/core';
import { ReferenceCity } from './vol.models';

/** Réponse de l'utilisateur à la question des cookies, conservée dans un cookie. */
export type CookieConsent = 'yes' | 'no';

/**
 * Conserve dans des cookies persistants (un an) le consentement aux cookies et,
 * seulement quand il est accepté, la ville de référence préférée.
 *
 * Tout se passe côté navigateur : aucune donnée n'est envoyée à un serveur.
 */
@Injectable({ providedIn: 'root' })
export class CookieService {
  /** Un an en secondes : le consentement survit aux fermetures du navigateur. */
  private static readonly oneYearSeconds = 31536000;

  /** Noms de cookies préfixés pour ne pas entrer en collision avec d'autres sites. */
  private static readonly consentKey = 'vol-parapente-consent';
  private static readonly cityKey = 'vol-parapente-city';

  /** Lit la réponse précédente, ou null si l'utilisateur ne s'est jamais prononcé. */
  getConsent(): CookieConsent | null {
    const raw = this.readCookie(CookieService.consentKey);
    return raw === 'yes' || raw === 'no' ? raw : null;
  }

  /** Vrai si le consentement a déjà été enregistré, que la réponse soit oui ou non. */
  hasConsentDecision(): boolean {
    return this.getConsent() !== null;
  }

  /**
   * Enregistre la réponse pour un an. Un refus efface aussi la ville mémorisée :
   * sans accord, aucune donnée personnelle ne doit subsister dans le navigateur.
   */
  setConsent(accepted: boolean): void {
    this.writeCookie(CookieService.consentKey, accepted ? 'yes' : 'no');
    if (!accepted) {
      this.deleteCookie(CookieService.cityKey);
    }
  }

  /**
   * Relit la ville préférée. Sans consentement « oui » explicite, renvoie null :
   * l'application n'a accès aux données que si l'utilisateur les a autorisées.
   */
  getPreferredCity(): ReferenceCity | null {
    if (this.getConsent() !== 'yes') {
      return null;
    }

    const raw = this.readCookie(CookieService.cityKey);
    if (raw === null) {
      return null;
    }

    try {
      const candidate: Partial<ReferenceCity> = JSON.parse(raw);
      if (typeof candidate.label !== 'string' || candidate.label.trim() === '') {
        return null;
      }
      if (
        typeof candidate.lat !== 'number' ||
        !Number.isFinite(candidate.lat) ||
        typeof candidate.lon !== 'number' ||
        !Number.isFinite(candidate.lon)
      ) {
        return null;
      }
      return { label: candidate.label, lat: candidate.lat, lon: candidate.lon };
    } catch {
      // Cookie illisible (JSON corrompu ou valeur étrangère) : on repart sur le défaut.
      return null;
    }
  }

  /** Mémorise la ville choisie pour un an, mais uniquement si les cookies sont acceptés. */
  storePreferredCity(city: ReferenceCity): void {
    if (this.getConsent() !== 'yes') {
      return;
    }
    this.writeCookie(CookieService.cityKey, JSON.stringify(city));
  }

  /** Oublie la décision et la ville mémorisée : la question sera re-posée à la prochaine visite. */
  resetConsent(): void {
    this.deleteCookie(CookieService.consentKey);
    this.deleteCookie(CookieService.cityKey);
  }

  /** Pose un cookie persistant d'un an, limité à ce site. */
  private writeCookie(name: string, value: string): void {
    document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${CookieService.oneYearSeconds}; path=/; samesite=lax`;
  }

  /** Lit la valeur d'un cookie ou null si le navigateur ne le connaît pas. */
  private readCookie(name: string): string | null {
    const pair = document.cookie.split('; ').find((entry) => entry.startsWith(`${name}=`));
    return pair === undefined ? null : decodeURIComponent(pair.slice(name.length + 1));
  }

  /** Supprime un cookie en lui donnant une durée de vie nulle. */
  private deleteCookie(name: string): void {
    document.cookie = `${name}=; max-age=0; path=/`;
  }
}