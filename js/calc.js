// Calculs purs : aucune dépendance au navigateur, testés avec `node --test`.
// Les dates sont des chaînes 'AAAA-MM-JJ' ; l'arithmétique se fait en UTC
// pour ne jamais être piégée par le passage à l'heure d'été.

export const POIDS_SAC_KG = 15;
export const BASE_DJU = 18; // °C, convention « méthode météo » des degrés-jours unifiés
export const COUVERTURE_MIN = 0.8; // part minimale de jours avec météo pour qu'une période compte

const JOUR_MS = 86_400_000;
const FORMAT_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function estDateValide(d) {
  if (typeof d !== 'string' || !FORMAT_DATE.test(d)) return false;
  const t = Date.parse(`${d}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
}

/** Date locale du navigateur (pas UTC) au format AAAA-MM-JJ. */
export function jourLocal(date = new Date()) {
  const a = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const j = String(date.getDate()).padStart(2, '0');
  return `${a}-${m}-${j}`;
}

export function joursEntre(debut, fin) {
  return Math.round((Date.parse(`${fin}T00:00:00Z`) - Date.parse(`${debut}T00:00:00Z`)) / JOUR_MS);
}

export function ajouterJours(jour, n) {
  return new Date(Date.parse(`${jour}T00:00:00Z`) + n * JOUR_MS).toISOString().slice(0, 10);
}

/** Jours de `debut` (inclus) à `finExclue` (exclue). */
export function listeJours(debut, finExclue) {
  const jours = [];
  for (let j = debut; j < finExclue; j = ajouterJours(j, 1)) jours.push(j);
  return jours;
}

export function tMoyJour(m) {
  return (m.tmin + m.tmax) / 2;
}

export function djuJour(tmin, tmax, base = BASE_DJU) {
  return Math.max(0, base - (tmin + tmax) / 2);
}

/**
 * Trie par date et fusionne deux saisies tombées le même jour (sacs additionnés),
 * pour qu'aucune période ne dure zéro jour.
 */
export function normaliserRemplissages(remplissages) {
  const parDate = new Map();
  for (const r of remplissages) {
    const existant = parDate.get(r.date);
    if (existant) existant.sacs += r.sacs;
    else parDate.set(r.date, { ...r });
  }
  return [...parDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Météo agrégée sur [debut, finExclue[.
 * Les DJU des jours manquants sont extrapolés à partir des jours connus
 * (`partiel` le signale) : une période à 95 % couverte reste comparable.
 */
export function statsMeteo(meteo, debut, finExclue) {
  const jours = listeJours(debut, finExclue);
  let n = 0;
  let sommeT = 0;
  let sommeDju = 0;
  for (const j of jours) {
    const m = meteo[j];
    if (!m) continue;
    n += 1;
    sommeT += tMoyJour(m);
    sommeDju += djuJour(m.tmin, m.tmax);
  }
  const couverture = jours.length ? n / jours.length : 0;
  return {
    jours: jours.length,
    joursAvecMeteo: n,
    couverture,
    partiel: n > 0 && n < jours.length,
    tMoy: n ? sommeT / n : null,
    dju: n ? (sommeDju * jours.length) / n : null,
  };
}

/**
 * Une ligne par remplissage. La cuve étant remplie à ras à chaque fois,
 * les sacs versés au remplissage i correspondent à ce qui a brûlé depuis
 * le remplissage i-1. Le tout premier n'est donc qu'un point de départ.
 */
export function calculerPeriodes(remplissages, meteo = {}) {
  const liste = normaliserRemplissages(remplissages);
  return liste.map((r, i) => {
    if (i === 0) return { id: r.id, date: r.date, sacs: r.sacs, depart: true };
    const debut = liste[i - 1].date;
    const jours = joursEntre(debut, r.date);
    const kg = r.sacs * POIDS_SAC_KG;
    const m = statsMeteo(meteo, debut, r.date);
    const fiable = m.couverture >= COUVERTURE_MIN;
    return {
      id: r.id,
      date: r.date,
      sacs: r.sacs,
      depart: false,
      debut,
      jours,
      kg,
      kgParJour: kg / jours,
      tMoy: m.tMoy,
      dju: m.dju,
      kgParDju: fiable && m.dju >= 1 ? kg / m.dju : null,
      couverture: m.couverture,
      partiel: m.partiel,
      fiable,
    };
  });
}

/** Moindres carrés y = pente·x + ordonnee. Null s'il n'y a pas de quoi tracer une droite. */
export function regressionLineaire(points) {
  const n = points.length;
  if (n < 2) return null;
  const mx = points.reduce((s, p) => s + p.x, 0) / n;
  const my = points.reduce((s, p) => s + p.y, 0) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of points) {
    sxx += (p.x - mx) ** 2;
    sxy += (p.x - mx) * (p.y - my);
    syy += (p.y - my) ** 2;
  }
  if (sxx === 0) return null;
  const pente = sxy / sxx;
  return {
    pente,
    ordonnee: my - pente * mx,
    r2: syy === 0 ? 1 : (sxy * sxy) / (sxx * syy),
    n,
  };
}

/** Points du nuage conso / température : une période = un point. */
export function pointsNuage(periodes) {
  return periodes
    .filter((p) => !p.depart && p.fiable && p.tMoy !== null)
    .map((p) => ({ x: p.tMoy, y: p.kgParJour, periode: p }));
}

/** Saison de chauffe : du 1er juillet au 30 juin, nommée « 2025-2026 ». */
export function saisonDe(jour) {
  const annee = Number(jour.slice(0, 4));
  const mois = Number(jour.slice(5, 7));
  const debut = mois >= 7 ? annee : annee - 1;
  return `${debut}-${debut + 1}`;
}

/** Totaux par saison ; chaque période est rangée dans la saison de son remplissage de fin. */
export function bilanSaisons(periodes) {
  const saisons = new Map();
  for (const p of periodes) {
    if (p.depart) continue;
    const nom = saisonDe(p.date);
    const s = saisons.get(nom) ?? {
      saison: nom, sacs: 0, kg: 0, jours: 0, remplissages: 0,
      djuFiable: 0, kgFiable: 0, sommeTJours: 0, joursT: 0,
    };
    s.sacs += p.sacs;
    s.kg += p.kg;
    s.jours += p.jours;
    s.remplissages += 1;
    if (p.kgParDju !== null) {
      s.djuFiable += p.dju;
      s.kgFiable += p.kg;
    }
    if (p.tMoy !== null) {
      s.sommeTJours += p.tMoy * p.jours;
      s.joursT += p.jours;
    }
    saisons.set(nom, s);
  }
  return [...saisons.values()]
    .sort((a, b) => b.saison.localeCompare(a.saison))
    .map((s) => ({
      saison: s.saison,
      remplissages: s.remplissages,
      sacs: s.sacs,
      kg: s.kg,
      jours: s.jours,
      kgParJour: s.jours ? s.kg / s.jours : null,
      tMoy: s.joursT ? s.sommeTJours / s.joursT : null,
      dju: s.djuFiable || null,
      kgParDju: s.djuFiable >= 1 ? s.kgFiable / s.djuFiable : null,
    }));
}

/** kg par degré-jour, toutes périodes fiables confondues. */
export function kgParDjuMoyen(periodes) {
  let kg = 0;
  let dju = 0;
  for (const p of periodes) {
    if (p.depart || p.kgParDju === null) continue;
    kg += p.kg;
    dju += p.dju;
  }
  return dju >= 1 ? kg / dju : null;
}

export function kgParJourMoyen(periodes) {
  let kg = 0;
  let jours = 0;
  for (const p of periodes) {
    if (p.depart) continue;
    kg += p.kg;
    jours += p.jours;
  }
  return jours ? kg / jours : null;
}

/**
 * Estimation de ce qui a brûlé depuis le dernier plein, jusqu'à hier inclus.
 * Avec la météo : DJU écoulés × kg/DJU moyen. Sans : jours × kg/jour moyen.
 */
export function estimationEnCours(periodes, meteo, aujourdhui) {
  if (!periodes.length) return null;
  const dernier = periodes[periodes.length - 1];
  const jours = joursEntre(dernier.date, aujourdhui);
  if (jours < 0) return null;
  const m = jours > 0 ? statsMeteo(meteo, dernier.date, aujourdhui) : null;
  const refDju = kgParDjuMoyen(periodes);
  const refJour = kgParJourMoyen(periodes);
  let kg = null;
  let methode = null;
  if (jours === 0) {
    kg = 0;
    methode = 'aucune';
  } else if (refDju !== null && m && m.couverture >= COUVERTURE_MIN) {
    kg = m.dju * refDju;
    methode = 'dju';
  } else if (refJour !== null) {
    kg = jours * refJour;
    methode = 'jours';
  }
  return {
    depuis: dernier.date,
    jours,
    dju: m ? m.dju : null,
    tMoy: m ? m.tMoy : null,
    kg,
    sacs: kg === null ? null : kg / POIDS_SAC_KG,
    methode,
  };
}
