import { Injectable, signal } from '@angular/core';

/** Informations du compte administrateur authentifié. */
export interface AdminAccount {
  /** Email administrateur (toujours stephane.mg@gmail.com). */
  email: string;
  /** Nom d'affichage dérivé de l'email. */
  displayName: string;
}

/**
 * Service de gestion de l'authentification administrateur.
 * 
 * L'application est statique (compatible GitHub Pages), donc pas de backend :
 * - Le compte admin a toujours l'email stephane.mg@gmail.com
 * - Le mot de passe est stocké dans localStorage après hachage SHA-256
 * - La gestion du mot de passe se fait via email : le lien "Mot de passe oublié"
 *   ouvre un client mail pré-rempli pour demander la réinitialisation
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  /** Email fixe du compte administrateur. */
  readonly adminEmail = 'stephane.mg@gmail.com';

  /** Signal réactif indiquant si un admin est connecté. */
  private readonly authenticatedSignal = signal<boolean>(false);

  /** Retourne le signal public d'état d'authentification. */
  readonly isAuthenticated$ = this.authenticatedSignal.asReadonly();

  /** Clé de stockage du hash du mot de passe dans localStorage. */
  private readonly passwordKey = 'vol-parapente-admin-password-hash';

  /** Clé de stockage de la session active dans sessionStorage. */
  private readonly sessionKey = 'vol-parapente-admin-session';

  /** Constructeur : vérifie si une session est déjà active au démarrage. */
  constructor() {
    // Restaure l'état d'authentification depuis sessionStorage au démarrage.
    this.authenticatedSignal.set(this.isAuthenticated());
  }

  /**
   * Vérifie si un administrateur est connecté (session valide).
   */
  isAuthenticated(): boolean {
    try {
      const session = sessionStorage.getItem(this.sessionKey);
      if (!session) return false;
      
      const data = JSON.parse(session!) as AdminAccount & { expiresAt: number };
      // Session expire après 24h
      return Date.now() < data.expiresAt;
    } catch {
      return false;
    }
  }

  /**
   * Récupère le compte admin actuellement connecté, ou null.
   */
  getSession(): AdminAccount | null {
    if (!this.isAuthenticated()) return null;
    
    try {
      const session = sessionStorage.getItem(this.sessionKey);
      const data = JSON.parse(session!) as AdminAccount;
      return { email: data.email, displayName: data.displayName };
    } catch {
      return null;
    }
  }

  /**
   * Tente une connexion avec l'email et le mot de passe fournis.
   * Retourne true si la connexion réussit.
   */
  async login(email: string, password: string): Promise<boolean> {
    // Vérification que l'email est bien celui du compte admin
    if (email.toLowerCase() !== this.adminEmail) {
      return false;
    }

    const storedHash = localStorage.getItem(this.passwordKey);
    
    // Premier lancement : pas de mot de passe défini, on le crée
    if (!storedHash) {
      await this.setPassword(password);
      this.createSession();
      this.authenticatedSignal.set(true);
      return true;
    }

    // Vérification du hash
    const inputHash = await this.hashPassword(password);
    if (inputHash !== storedHash) {
      return false;
    }

    this.createSession();
    this.authenticatedSignal.set(true);
    return true;
  }

  /**
   * Déconnecte l'administrateur.
   */
  logout(): void {
    sessionStorage.removeItem(this.sessionKey);
    this.authenticatedSignal.set(false);
  }

  /**
   * Change le mot de passe (nécessite d'être authentifié).
   */
  async changePassword(oldPassword: string, newPassword: string): Promise<boolean> {
    if (!this.isAuthenticated()) return false;
    
    const storedHash = localStorage.getItem(this.passwordKey);
    if (!storedHash) return false;

    const oldHash = await this.hashPassword(oldPassword);
    if (oldHash !== storedHash) return false;

    await this.setPassword(newPassword);
    return true;
  }

  /**
   * Génère le hash SHA-256 d'un mot de passe.
   */
  private async hashPassword(password: string): Promise<string> {
    const encoder = new TextEncoder();
    const data = encoder.encode(password + 'vol-parapente-salt'); // Salt statique
    const hashBuffer = await crypto.subtle.digest('SHA-256', data);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
  }

  /**
   * Stocke le mot de passe haché dans localStorage.
   */
  private async setPassword(password: string): Promise<void> {
    const hash = await this.hashPassword(password);
    localStorage.setItem(this.passwordKey, hash);
  }

  /**
   * Crée une session admin valide pour 24h.
   */
  private createSession(): void {
    const account: AdminAccount & { expiresAt: number } = {
      email: this.adminEmail,
      displayName: 'Administrateur',
      expiresAt: Date.now() + 24 * 60 * 60 * 1000 // 24h
    };
    sessionStorage.setItem(this.sessionKey, JSON.stringify(account));
  }

  /**
   * Ouvre le client mail pour demander une réinitialisation de mot de passe.
   */
  requestPasswordReset(): void {
    const subject = 'Réinitialisation mot de passe - Vol Parapente Admin';
    const body = `Bonjour,\n\nJe souhaite réinitialiser mon mot de passe administrateur.\n\nEmail: ${this.adminEmail}\nDate: ${new Date().toLocaleString('fr-FR')}\n\nMerci.`;
    window.location.href = `mailto:${this.adminEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  /**
   * Vérifie si un mot de passe a déjà été défini.
   */
  hasPassword(): boolean {
    return localStorage.getItem(this.passwordKey) !== null;
  }
}