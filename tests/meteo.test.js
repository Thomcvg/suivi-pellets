import { test } from 'node:test';
import assert from 'node:assert/strict';
import { completerMeteo, joursManquants, lireJournalier } from '../js/meteo.js';
import { listeJours } from '../js/calc.js';

function reponse(json, status = 200) {
  return { ok: status >= 200 && status < 300, status, json: async () => json };
}

/** Faux Open-Meteo : renvoie min = jour du mois, max = min + 10, sur la plage demandée. */
function fauxOpenMeteo({ nullsApres = null } = {}) {
  const appels = [];
  const fetchFn = async (url) => {
    const u = new URL(url);
    appels.push(u);
    let debut;
    let fin;
    if (u.hostname.startsWith('archive')) {
      debut = u.searchParams.get('start_date');
      fin = u.searchParams.get('end_date');
    } else {
      const passe = Number(u.searchParams.get('past_days'));
      fin = '2026-12-18';
      const d = new Date(Date.parse('2026-12-18T00:00:00Z') - passe * 86400000);
      debut = d.toISOString().slice(0, 10);
    }
    const time = [...listeJours(debut, fin), fin];
    const tmin = time.map((j) => (nullsApres && j > nullsApres && u.hostname.startsWith('archive') ? null : Number(j.slice(8))));
    const tmax = tmin.map((t) => (t === null ? null : t + 10));
    return reponse({ daily: { time, temperature_2m_min: tmin, temperature_2m_max: tmax } });
  };
  return { fetchFn, appels };
}

test('lit la réponse journalière en ignorant les valeurs nulles', () => {
  const jours = lireJournalier({
    daily: { time: ['2026-01-01', '2026-01-02'], temperature_2m_min: [1, null], temperature_2m_max: [5, 3] },
  });
  assert.deepEqual(jours, [{ date: '2026-01-01', tmin: 1, tmax: 5 }]);
  assert.throws(() => lireJournalier({}), /inattendue/);
});

test('archive jusqu\u2019à hier, derniers jours provisoires, jamais aujourd\u2019hui', async () => {
  const { fetchFn, appels } = fauxOpenMeteo();
  const { cache, erreurs } = await completerMeteo({}, '2026-11-01', '2026-12-18', '2026-12-18', fetchFn);
  assert.deepEqual(erreurs, []);
  assert.equal(appels.length, 1);
  assert.equal(appels[0].hostname, 'archive-api.open-meteo.com');
  assert.equal(appels[0].searchParams.get('start_date'), '2026-11-01');
  assert.equal(appels[0].searchParams.get('end_date'), '2026-12-17');
  assert.equal(appels[0].searchParams.get('timezone'), 'Europe/Paris');
  assert.equal(cache['2026-11-01'].src, 'a');
  assert.equal(cache['2026-12-11'].src, 'a');
  assert.equal(cache['2026-12-12'].src, 'p');
  assert.equal(cache['2026-12-17'].tmin, 17);
  assert.equal(cache['2026-12-18'], undefined);
  assert.equal(Object.keys(cache).length, 47);
});

test('la prévision comble les jours que l\u2019archive n\u2019a pas encore', async () => {
  const { fetchFn, appels } = fauxOpenMeteo({ nullsApres: '2026-12-14' });
  const { cache } = await completerMeteo({}, '2026-12-01', '2026-12-18', '2026-12-18', fetchFn);
  assert.equal(appels.length, 2);
  assert.equal(appels[1].hostname, 'api.open-meteo.com');
  assert.equal(appels[1].searchParams.get('past_days'), '3');
  assert.equal(cache['2026-12-14'].tmin, 14);
  assert.equal(cache['2026-12-16'].src, 'p');
  assert.equal(cache['2026-12-18'], undefined);
  assert.equal(Object.keys(cache).length, 17);
});

test('ne redemande rien quand le cache est complet, redemande le provisoire ancien', async () => {
  const cache = {};
  for (const j of listeJours('2026-11-01', '2026-12-18')) cache[j] = { tmin: 0, tmax: 1, src: 'a' };
  assert.deepEqual(joursManquants(cache, '2026-11-01', '2026-12-18', '2026-12-18'), []);
  cache['2026-11-20'].src = 'p';
  cache['2026-12-15'].src = 'p';
  assert.deepEqual(joursManquants(cache, '2026-11-01', '2026-12-18', '2026-12-18'), ['2026-11-20']);
});

test('une erreur réseau est renvoyée, pas levée', async () => {
  const fetchFn = async () => reponse({ error: true, reason: 'Limite atteinte' }, 429);
  const { cache, erreurs, ajouts } = await completerMeteo({}, '2026-12-01', '2026-12-18', '2026-12-18', fetchFn);
  assert.equal(ajouts, 0);
  assert.deepEqual(cache, {});
  assert.equal(erreurs.length, 2); // archive puis secours
  assert.match(erreurs[0], /429 : Limite atteinte/);
});
