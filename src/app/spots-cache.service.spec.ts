import { createStore, set } from 'idb-keyval';
import { SpotsCacheService } from './spots-cache.service';

describe('SpotsCacheService — cache local des données des sources', () => {
  // Magasin brut, servi aux tests qui écrivent une valeur sans enveloppe.
  const rawStore = createStore('vol-parapente', 'sources');
  let service: SpotsCacheService;

  beforeEach(async () => {
    service = new SpotsCacheService();
    await service.clear();
  });

  it('relit une valeur mise en cache, avec son horodatage', async () => {
    const before = Date.now();
    await service.write('openwindmap/stations', '[{ "nom": "Chaudefonds" }]');

    const entry = await service.read<string>('openwindmap/stations');

    expect(entry).not.toBeNull();
    expect(entry?.value).toBe('[{ "nom": "Chaudefonds" }]');
    expect(entry?.savedAt).toBeGreaterThanOrEqual(before);
  });

  it('renvoie null pour une clé inexistante', async () => {
    await expect(service.read<string>('cle-absente')).resolves.toBeNull();
  });

  it('remplace la valeur précédente à chaque écriture', async () => {
    await service.write('c1', 'premiere');
    await service.write('c1', 'seconde');

    const entry = await service.read<string>('c1');

    expect(entry?.value).toBe('seconde');
  });

  it('ignore une entrée corrompue, sans enveloppe horodatée', async () => {
    // Écriture brute via idb-keyval : la valeur n'est pas de forme { savedAt, value }.
    await set('cle-corrompue', 'valeur nue', rawStore);

    await expect(service.read<string>('cle-corrompue')).resolves.toBeNull();
  });

  it('vide tout le cache avec clear()', async () => {
    await service.write('a', '1');
    await service.write('b', '2');
    await service.clear();

    await expect(service.read<string>('a')).resolves.toBeNull();
    await expect(service.read<string>('b')).resolves.toBeNull();
  });
});

