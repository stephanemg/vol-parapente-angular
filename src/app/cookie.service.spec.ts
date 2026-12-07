import { CookieService } from './cookie.service';

describe('CookieService — consentement et ville mémorisée', () => {
  let service: CookieService;

  beforeEach(() => {
    // Les tests partent d'un navigateur vierge : tous les cookies sont effacés.
    document.cookie.split(';').forEach((pair) => {
      const name = pair.split('=')[0]?.trim() ?? '';
      if (name !== '') {
        document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
      }
    });
    service = new CookieService();
  });

  it("ne connaît ni consentement ni ville tant que l'utilisateur ne s'est pas prononcé", () => {
    expect(service.getConsent()).toBeNull();
    expect(service.hasConsentDecision()).toBe(false);
    expect(service.getPreferredCity()).toBeNull();
  });

  it('mémorise et relit la ville une fois les cookies acceptés', () => {
    service.setConsent(true);
    const city = { label: 'Angers, France', lat: 47.478, lon: -0.563 };
    service.storePreferredCity(city);

    // Une nouvelle instance relit les cookies posés dans le navigateur.
    expect(new CookieService().getConsent()).toBe('yes');
    expect(new CookieService().getPreferredCity()).toEqual(city);
  });

  it('ne stocke pas la ville sans consentement préalable', () => {
    service.storePreferredCity({ label: 'Angers, France', lat: 47.478, lon: -0.563 });

    expect(service.getPreferredCity()).toBeNull();
    expect(document.cookie).not.toContain('vol-parapente-city');
  });

  it('efface la ville mémorisée quand le consentement est refusé', () => {
    service.setConsent(true);
    service.storePreferredCity({ label: 'Angers, France', lat: 47.478, lon: -0.563 });
    expect(service.getPreferredCity()).not.toBeNull();

    service.setConsent(false);

    // Le refus est conservé (la question ne se repose pas) mais sans ville stockée.
    expect(service.hasConsentDecision()).toBe(true);
    expect(service.getConsent()).toBe('no');
    expect(document.cookie).not.toContain('vol-parapente-city');
  });

  it('permet d’oublier la décision pour reposer la question', () => {
    service.setConsent(true);
    service.storePreferredCity({ label: 'Angers, France', lat: 47.478, lon: -0.563 });

    service.resetConsent();

    // Ni consentement ni ville ne subsiste : la question sera re-posée.
    expect(service.hasConsentDecision()).toBe(false);
    expect(document.cookie).not.toContain('vol-parapente-consent');
    expect(document.cookie).not.toContain('vol-parapente-city');
  });

  it('ignore une valeur de ville illisible ou incomplète', () => {
    service.setConsent(true);

    // Valeur non-JSON : le cookie est ignoré sans faire échouer la lecture.
    document.cookie = 'vol-parapente-city=12345';
    expect(service.getPreferredCity()).toBeNull();

    // JSON valide mais incomplet (lat/lon manquants) : rejet aussi.
    const incomplete = encodeURIComponent(JSON.stringify({ label: 'Angers' }));
    document.cookie = `vol-parapente-city=${incomplete}`;
    expect(service.getPreferredCity()).toBeNull();
  });
});