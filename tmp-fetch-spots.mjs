// Script temporaire : lit les données SpotAiR réelles pour lister les masques d'orientation.
const directions = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'];

function pythonRound(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

const lat = 47.218;
const lon = -1.554;
const radiusKm = 100;
const latitudeDelta = (radiusKm / 111.32) * 1.05;
const longitudeDelta = (radiusKm / (111.32 * Math.cos((lat * Math.PI) / 180))) * 1.05;

const boot = await fetch('https://www.spotair.mobi/js/com.pedro.kelspot.bootdata.js.php').then((r) => r.text());
const match = /apiKeys\s*=\s*(\{.*?\})/s.exec(boot);
if (!match) throw new Error('apiKeys introuvables');
const keys = JSON.parse(match[1]);

const payload = new URLSearchParams({
  sud: String(pythonRound(lat - latitudeDelta, 4)),
  nord: String(pythonRound(lat + latitudeDelta, 4)),
  ouest: String(pythonRound(lon - longitudeDelta, 4)),
  est: String(pythonRound(lon + longitudeDelta, 4)),
  pratique: '1',
});

const response = await fetch('https://data.spotair.mobi/spots/spots-get.php', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
    'X-Spotair-Apikey': keys.spots,
  },
  body: payload.toString(),
}).then((r) => r.json());

const data = response.data;
if (!Array.isArray(data)) {
  console.error('Réponse inattendue :', JSON.stringify(response).slice(0, 500));
  process.exit(1);
}

console.log(`Total spots SpotAiR renvoyés : ${data.length}`);
for (const spot of data) {
  const names = [spot, ...(Array.isArray(spot.children) ? spot.children : [])]
    .map((e) => (e.noms && (e.noms.fr || e.noms.en)) || e.nom)
    .filter(Boolean)
    .join(' + ');
  const entries = [spot, ...(Array.isArray(spot.children) ? spot.children : [])];
  for (const entry of entries) {
    if ((entry.type & 1) === 0) continue; // paragliding uniquement
    const mask = entry.orientations ?? null;
    const defavo = entry.orientations_defavo ?? null;
    const bits = mask !== null ? directions.filter((_, i) => (mask & (1 << i)) !== 0).join('/') : 'null';
    console.log(
      [names, `type=${entry.type}`, `orientations=${bits}(${mask})`, defavo === null ? '' : `defavo=${defavo}`]
        .filter(Boolean)
        .join(' | '),
    );
  }
}
