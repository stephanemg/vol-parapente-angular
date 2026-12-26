#!/usr/bin/env node
/**
 * Récupère tous les sites de parapente et de treuil depuis l'API publique SpotAiR.
 *
 * Sorties (fichiers JSON statiques, servis tels quels par GitHub Pages) :
 *   - public/data/sites-parapente.json  → utilisé par l'application Angular
 *   - public/data/sites-treuil.json     → stocké pour usage futur (l'app ne traite que le parapente)
 *
 * Usage : node scripts/fetch-spotair.mjs [--france-only]
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BOOT_DATA_URL = 'https://www.spotair.mobi/js/com.pedro.kelspot.bootdata.js.php';
const SPOTS_API = 'https://data.spotair.mobi/spots/spots-get.php';

/** Pratiques récupérées : parapente et treuil. Clé interne → nom de fichier. */
const PRACTICES = { paragliding: 1, winch: 5 };

/** Nom français du fichier produit pour chaque pratique. */
const FILE_NAMES = { paragliding: 'sites-parapente.json', winch: 'sites-treuil.json' };

/** Nombre maximal de sites attendu par requête ; au-delà on divise la zone en deux. */
const MAX_SITES_PER_REQUEST = 400;

/** Monde découpé en bandes de latitude grossières pour couvrir tous les fuseaux. */
function worldBands() {
  const bands = [];
  for (let sud = -90; sud < 88; sud += 2) {
    bands.push({ sud, nord: sud + 2, ouest: -180, est: 180 });
  }
  return bands;
}

/** Divise une boîte en deux moitiés nord/sud. */
function splitNorthSouth(box) {
  const middle = (box.sud + box.nord) / 2;
  return [{ ...box, nord: middle }, { ...box, sud: middle }];
}

/** Divise une boîte en deux moitiés ouest/est. */
function splitEastWest(box) {
  const middle = (box.ouest + box.est) / 2;
  return [{ ...box, est: middle }, { ...box, ouest: middle }];
}

/** Récupère les clés publiques SpotAiR depuis la page de démarrage du site. */
async function getApiKeys() {
  const response = await fetch(BOOT_DATA_URL);
  if (!response.ok) {
    throw new Error(`bootdata HTTP ${response.status}`);
  }
  const source = await response.text();
  const match = /apiKeys\s*=\s*(\{.*?\})/s.exec(source);
  if (!match) {
    throw new Error('apiKeys introuvables dans bootdata.js.php (site modifié ?)');
  }
  return JSON.parse(match[1]);
}

/** Envoie une requête « spots-get » et renvoie la liste brute des sites. */
async function fetchSpots(key, pratique, box) {
  const body = new URLSearchParams({
    sud: String(box.sud),
    nord: String(box.nord),
    ouest: String(box.ouest),
    est: String(box.est),
    pratique: String(pratique),
  });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(SPOTS_API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-Spotair-Apikey': key,
      },
      body: body.toString(),
    });

    const text = await response.text();
    if (response.ok && text.trim() !== '') {
      try {
        const json = JSON.parse(text);
        if (Array.isArray(json.data)) {
          return json.data;
        }
        // code 0 + data null : zone sans site, c'est une réponse valide.
        if (json.code === 0 && json.data == null) {
          return [];
        }
      } catch {
        // Réponse illisible : on retente.
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
  }

  throw new Error(
    `Échec après 3 tentatives pour pratique=${pratique} zone=${JSON.stringify(box)}`,
  );
}

/** Récupère récursivement tous les sites d'une pratique sur le monde. */
async function fetchAll(key, pratique) {
  const byId = new Map();
  const queue = [...worldBands()];

  while (queue.length > 0) {
    const box = queue.shift();
    let spots;
    try {
      spots = await fetchSpots(key, pratique, box);
    } catch (error) {
      console.warn(`  zone ignorée ${JSON.stringify(box)} : ${error.message}`);
      continue;
    }

    if (spots.length > MAX_SITES_PER_REQUEST && box.nord - box.sud > 0.25) {
      queue.push(...splitNorthSouth(box));
      continue;
    }
    if (spots.length > MAX_SITES_PER_REQUEST && box.est - box.ouest > 0.25) {
      queue.push(...splitEastWest(box));
      continue;
    }

    for (const spot of spots) {
      const id = Number(spot.id);
      if (!Number.isFinite(id)) {
        continue;
      }
      byId.set(`${pratique}:${id}`, spot);
    }
    process.stdout.write(`\r  ${byId.size} sites…`);
  }

  console.log('');
  return [...byId.values()];
}

/** Variante France métropolitaine + Corse : la zone tient rarement dans une seule requête. */
async function fetchAllFrance(key, pratique) {
  const byId = new Map();
  for (let sud = 41; sud < 52; sud += 0.5) {
    const box = { sud, nord: sud + 0.5, ouest: -6, est: 10 };
    let spots = [];
    try {
      spots = await fetchSpots(key, pratique, box);
    } catch (error) {
      console.warn(`  bande ${sud} ignorée : ${error.message}`);
      continue;
    }
    for (const spot of spots) {
      const id = Number(spot.id);
      if (Number.isFinite(id)) {
        byId.set(`${pratique}:${id}`, spot);
      }
    }
  }
  return [...byId.values()];
}

/** Extrait le nom français, sinon tout autre nom traduit. */
function displayName(spot) {
  const names = spot.noms;
  if (names && typeof names === 'object') {
    for (const language of ['fr', 'en']) {
      if (typeof names[language] === 'string' && names[language].trim()) {
        return names[language];
      }
    }
    for (const value of Object.values(names)) {
      if (typeof value === 'string' && value.trim()) {
        return value;
      }
    }
  }
  return typeof spot.nom === 'string' ? spot.nom : '';
}

/** Convertit un site brut SpotAiR en ligne JSON compacte pour l'application. */
function toSite(spot) {
  const latitude = Number(spot.latitude);
  const longitude = Number(spot.longitude);
  return {
    id: Number(spot.id),
    nom: displayName(spot),
    lat: Number.isFinite(latitude) ? latitude : null,
    lon: Number.isFinite(longitude) ? longitude : null,
    type: Number(spot.type ?? 0),
    orientations: spot.orientations == null ? null : Number(spot.orientations),
    defavo: spot.orientations_defavo == null ? null : Number(spot.orientations_defavo),
    niveau: String(spot.niveau ?? ''),
    pays: typeof spot.pays === 'string' ? spot.pays : '',
  };
}

async function main() {
  const franceOnly = process.argv.includes('--france-only');
  console.log('Récupération des clés API SpotAiR…');
  const keys = await getApiKeys();
  if (!keys.spots) {
    throw new Error('Clé « spots » absente du bootdata.');
  }

  for (const [practiceName, pratique] of Object.entries(PRACTICES)) {
    console.log(`Pratique « ${practiceName} » (${pratique})…`);
    const spots = franceOnly
      ? await fetchAllFrance(keys.spots, pratique)
      : await fetchAll(keys.spots, pratique);

    const raw = [];
    for (const spot of spots) {
      const site = toSite(spot);
      if (site.lat === null || site.lon === null || site.nom === '') {
        continue;
      }
      raw.push(site);
    }

    raw.sort((first, second) => first.id - second.id);
    const output = {
      source: 'SpotAiR — https://www.spotair.mobi',
      pratique: practiceName,
      updatedAt: new Date().toISOString(),
      count: raw.length,
      sites: raw,
    };

    const target = path.join(ROOT, 'public', 'data', FILE_NAMES[practiceName]);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, `${JSON.stringify(output)}\n`, 'utf8');
    console.log(`  → ${target} (${raw.length} sites)`);
  }

  console.log('Terminé.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});