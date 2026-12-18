// Températures et ensoleillement journaliers de Neuilly-Crimolois via Open-Meteo
// (gratuit, sans clé).
// - L'API d'archive couvre le passé jusqu'à hier. Ses derniers jours peuvent encore
//   être révisés : ils sont marqués provisoires et redemandés plus tard.
// - L'API de prévision (past_days) ne sert qu'en secours, si l'archive n'a pas
//   encore les tout derniers jours ou ne répond pas.

import { ajouterJours, joursEntre, listeJours } from './calc.js';

export const LIEU = { nom: 'Neuilly-Crimolois', latitude: 47.276, longitude: 5.112 };

const URL_ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive';
const URL_PREVISION = 'https://api.open-meteo.com/v1/forecast';
const PROVISOIRE_JOURS = 7; // une valeur de moins de 7 jours peut encore être révisée
const PROVISOIRE_MAX_JOURS = 10; // au-delà, une valeur provisoire est redemandée à l'archive
const PASSE_MAX_PREVISION = 92; // limite de past_days

const PARAMS_COMMUNS = {
  latitude: LIEU.latitude,
  longitude: LIEU.longitude,
  daily: 'temperature_2m_min,temperature_2m_max,sunshine_duration,shortwave_radiation_sum',
  timezone: 'Europe/Paris',
};

/** Jours de [debut, finExclue[ à (re)demander. */
export function joursManquants(cache, debut, finExclue, aujourdhui) {
  const fin = finExclue < aujourdhui ? finExclue : aujourdhui; // aujourd'hui n'est pas fini
  return listeJours(debut, fin).filter((j) => {
    const m = cache[j];
    if (!m) return true;
    if (!('soleil' in m)) return true; // jour enregistré avant l'ajout de l'ensoleillement
    return m.src === 'p' && joursEntre(j, aujourdhui) > PROVISOIRE_MAX_JOURS;
  });
}

export function lireJournalier(json) {
  const d = json?.daily;
  if (!d || !Array.isArray(d.time)) throw new Error('Réponse météo inattendue');
  const jours = [];
  d.time.forEach((date, i) => {
    const tmin = d.temperature_2m_min?.[i];
    const tmax = d.temperature_2m_max?.[i];
    const soleil = d.sunshine_duration?.[i];
    const rayonnement = d.shortwave_radiation_sum?.[i];
    if (typeof tmin === 'number' && typeof tmax === 'number') {
      jours.push({
        date,
        tmin,
        tmax,
        soleil: typeof soleil === 'number' ? soleil / 3600 : null, // secondes → heures
        rayonnement: typeof rayonnement === 'number' ? rayonnement : null, // MJ/m²
      });
    }
  });
  return jours;
}

async function appeler(fetchFn, url, params) {
  const qs = new URLSearchParams({ ...PARAMS_COMMUNS, ...params });
  const rep = await fetchFn(`${url}?${qs}`);
  if (!rep.ok) {
    let raison = '';
    try {
      raison = (await rep.json())?.reason ?? '';
    } catch {
      /* corps illisible : on garde le code HTTP */
    }
    throw new Error(`Open-Meteo a répondu ${rep.status}${raison ? ` : ${raison}` : ''}`);
  }
  const json = await rep.json();
  // Open-Meteo peut signaler une erreur (quota dépassé…) avec un code HTTP de succès.
  if (json?.error) throw new Error(`Open-Meteo : ${json.reason ?? 'erreur inconnue'}`);
  return lireJournalier(json);
}

/**
 * Complète le cache pour [debut, finExclue[ et renvoie un nouveau cache.
 * Ne lève pas : les erreurs sont renvoyées pour être affichées.
 */
export async function completerMeteo(cache, debut, finExclue, aujourdhui, fetchFn = fetch) {
  const resultat = { ...cache };
  const erreurs = [];
  let ajouts = 0;

  const limiteDefinitive = ajouterJours(aujourdhui, -PROVISOIRE_JOURS);
  const manquants = joursManquants(resultat, debut, finExclue, aujourdhui);
  if (manquants.length) {
    try {
      const jours = await appeler(fetchFn, URL_ARCHIVE, {
        start_date: manquants[0],
        end_date: manquants[manquants.length - 1],
      });
      for (const { date, ...valeurs } of jours) {
        if (date >= aujourdhui) continue;
        resultat[date] = { ...valeurs, src: date > limiteDefinitive ? 'p' : 'a' };
        ajouts += 1;
      }
    } catch (e) {
      erreurs.push(e.message);
    }
  }

  const secours = joursManquants(resultat, debut, finExclue, aujourdhui).filter(
    (j) => !(resultat[j] && 'soleil' in resultat[j]) && joursEntre(j, aujourdhui) <= PASSE_MAX_PREVISION,
  );
  if (secours.length) {
    try {
      const jours = await appeler(fetchFn, URL_PREVISION, {
        past_days: Math.max(1, joursEntre(secours[0], aujourdhui)),
        forecast_days: 1,
      });
      for (const { date, ...valeurs } of jours) {
        if (date >= aujourdhui) continue;
        if (resultat[date] && 'soleil' in resultat[date]) continue;
        resultat[date] = { ...valeurs, src: 'p' };
        ajouts += 1;
      }
    } catch (e) {
      erreurs.push(e.message);
    }
  }

  return { cache: resultat, ajouts, erreurs };
}
