// Calculs purs : aucune dépendance au navigateur, testés avec `node --test`.
// Les dates sont des chaînes 'AAAA-MM-JJ' ; l'arithmétique se fait en UTC
// pour ne jamais être piégée par le passage à l'heure d'été.

export const POIDS_SAC_KG = 15;
export const BASE_DJU = 18; // °C, convention « méthode météo » des degrés-jours unifiés
// Consigne habituelle du thermostat. Les degrés-jours se calculent par rapport à la consigne
// réellement réglée : à 18 °C ce sont les DJU classiques, une absence à 15 °C en compte moins.
export const CONSIGNE_DEFAUT = BASE_DJU;
export const ECART_CONSIGNE_NOTABLE = 0.25; // °C : en deçà, une période est « à consigne habituelle »
export const COUVERTURE_MIN = 0.8; // part minimale de jours avec météo pour qu'une période compte
export const MIN_PERIODES_SOLEIL = 10; // en dessous, l'effet du soleil n'est pas estimé
// L'effet du soleil n'est cherché que sur les périodes de vraie chauffe (moyenne ≤ 10 °C) :
// à la mi-saison et en été la chaudière tourne peu quel que soit le soleil, et ces périodes
// lumineuses mais sans chauffage masqueraient l'effet.
export const SEUIL_CHAUFFE_DJU_JOUR = 8;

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

const FORMAT_DATE_HEURE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export function estDateHeureValide(dh) {
  return typeof dh === 'string' && FORMAT_DATE_HEURE.test(dh) && estDateValide(dh.slice(0, 10)) && Number(dh.slice(11, 13)) < 24 && Number(dh.slice(14)) < 60;
}

/** Minutes depuis l'origine pour 'AAAA-MM-JJTHH:MM' (heure murale, sans fuseau). */
function minutes(dh) {
  return Date.parse(`${dh}:00Z`) / 60_000;
}

/**
 * Consigne moyenne d'un jour : CONSIGNE_DEFAUT, sauf pendant les plages d'exception,
 * au prorata des heures (une plage qui commence à 18 h ne compte que pour 6 h ce jour-là).
 */
export function consigneDuJour(consignes, jour) {
  if (!consignes.length) return CONSIGNE_DEFAUT;
  const d0 = minutes(`${jour}T00:00`);
  const d1 = d0 + 1440;
  let somme = 0;
  let couvert = 0;
  for (const c of consignes) {
    const a = Math.max(d0, minutes(c.debut));
    const b = Math.min(d1, minutes(c.fin));
    if (b > a) {
      somme += (b - a) * c.consigne;
      couvert += b - a;
    }
  }
  return (somme + Math.max(0, 1440 - couvert) * CONSIGNE_DEFAUT) / Math.max(1440, couvert);
}

/** Les plages d'exception se chevauchent-elles ? */
export function plagesSeChevauchent(a, b) {
  return minutes(a.debut) < minutes(b.fin) && minutes(b.debut) < minutes(a.fin);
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
export function statsMeteo(meteo, debut, finExclue, consignes = []) {
  const jours = listeJours(debut, finExclue);
  let sommeConsigne = 0;
  let n = 0;
  let sommeT = 0;
  let sommeDju = 0;
  let nSoleil = 0;
  let sommeSoleil = 0;
  let sommeRayonnement = 0;
  for (const j of jours) {
    const consigne = consigneDuJour(consignes, j);
    sommeConsigne += consigne;
    const m = meteo[j];
    if (!m) continue;
    n += 1;
    sommeT += tMoyJour(m);
    sommeDju += djuJour(m.tmin, m.tmax, consigne);
    if (typeof m.soleil === 'number' && typeof m.rayonnement === 'number') {
      nSoleil += 1;
      sommeSoleil += m.soleil;
      sommeRayonnement += m.rayonnement;
    }
  }
  const couverture = jours.length ? n / jours.length : 0;
  const soleilConnu = jours.length > 0 && nSoleil / jours.length >= COUVERTURE_MIN;
  return {
    jours: jours.length,
    joursAvecMeteo: n,
    couverture,
    partiel: n > 0 && n < jours.length,
    tMoy: n ? sommeT / n : null,
    dju: n ? (sommeDju * jours.length) / n : null,
    consigne: jours.length ? sommeConsigne / jours.length : CONSIGNE_DEFAUT,
    // Moyennes par jour ; null si trop de jours sans ensoleillement connu.
    soleil: soleilConnu ? sommeSoleil / nSoleil : null, // h/jour
    rayonnement: soleilConnu ? sommeRayonnement / nSoleil : null, // MJ/m²/jour
  };
}

/**
 * Une ligne par remplissage. La cuve étant remplie à ras à chaque fois,
 * les sacs versés au remplissage i correspondent à ce qui a brûlé depuis
 * le remplissage i-1. Le tout premier n'est donc qu'un point de départ.
 */
export function calculerPeriodes(remplissages, meteo = {}, consignes = []) {
  const liste = normaliserRemplissages(remplissages);
  return liste.map((r, i) => {
    if (i === 0) return { id: r.id, date: r.date, sacs: r.sacs, depart: true };
    const debut = liste[i - 1].date;
    const jours = joursEntre(debut, r.date);
    const kg = r.sacs * POIDS_SAC_KG;
    const m = statsMeteo(meteo, debut, r.date, consignes);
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
      soleil: m.soleil,
      rayonnement: m.rayonnement,
      consigne: m.consigne,
      consigneModifiee: Math.abs(m.consigne - CONSIGNE_DEFAUT) >= ECART_CONSIGNE_NOTABLE,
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

/** Inverse d'une petite matrice carrée (Gauss-Jordan). Null si elle est singulière. */
function inverser(a) {
  const n = a.length;
  const m = a.map((ligne, i) => [...ligne, ...ligne.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let pivot = c;
    for (let i = c + 1; i < n; i++) if (Math.abs(m[i][c]) > Math.abs(m[pivot][c])) pivot = i;
    if (Math.abs(m[pivot][c]) < 1e-12) return null;
    [m[c], m[pivot]] = [m[pivot], m[c]];
    const p = m[c][c];
    for (let j = 0; j < 2 * n; j++) m[c][j] /= p;
    for (let i = 0; i < n; i++) {
      if (i === c) continue;
      const f = m[i][c];
      for (let j = 0; j < 2 * n; j++) m[i][j] -= f * m[c][j];
    }
  }
  return m.map((ligne) => ligne.slice(n));
}

/**
 * Moindres carrés pondérés y ≈ Σ coef[k]·x[k] (mettre 1 en x[0] pour la constante).
 * Renvoie aussi l'erreur type de chaque coefficient, pour juger s'il est mesurable.
 */
export function regressionMultiple(lignes) {
  const n = lignes.length;
  if (!n) return null;
  const k = lignes[0].x.length;
  if (n <= k) return null;
  const xtx = Array.from({ length: k }, () => new Array(k).fill(0));
  const xty = new Array(k).fill(0);
  let sommePoids = 0;
  for (const { x, y, poids = 1 } of lignes) {
    sommePoids += poids;
    for (let i = 0; i < k; i++) {
      xty[i] += poids * x[i] * y;
      for (let j = 0; j < k; j++) xtx[i][j] += poids * x[i] * x[j];
    }
  }
  const inv = inverser(xtx);
  if (!inv) return null;
  const coef = inv.map((ligne) => ligne.reduce((s, v, j) => s + v * xty[j], 0));
  const moyY = lignes.reduce((s, l) => s + (l.poids ?? 1) * l.y, 0) / sommePoids;
  let residus = 0;
  let total = 0;
  for (const { x, y, poids = 1 } of lignes) {
    const prevu = x.reduce((s, v, i) => s + v * coef[i], 0);
    residus += poids * (y - prevu) ** 2;
    total += poids * (y - moyY) ** 2;
  }
  // Var(coef) = σ²·(XᵀWX)⁻¹, indépendant de l'échelle des poids.
  const variance = residus / (n - k);
  const erreurType = inv.map((ligne, i) => Math.sqrt(Math.max(0, variance * ligne[i])));
  return { coef, erreurType, r2: total ? 1 - residus / total : 1, n };
}

/**
 * Effet propre du soleil, à froid égal : kg/jour ≈ a + b·DJU/jour + c·rayonnement/jour,
 * chaque période pesant selon sa durée. En hiver les jours ensoleillés sont aussi souvent
 * les plus froids : sans les DJU dans le calcul, les deux effets se confondraient.
 * L'effet n'est annoncé que si c est négatif et à plus de deux erreurs types de zéro.
 */
export function effetSoleil(periodes) {
  const utiles = periodes.filter(
    (p) =>
      !p.depart && p.fiable && p.dju !== null && p.rayonnement !== null && p.dju / p.jours >= SEUIL_CHAUFFE_DJU_JOUR,
  );
  const base = { n: utiles.length, min: MIN_PERIODES_SOLEIL };
  if (utiles.length < MIN_PERIODES_SOLEIL) return { ...base, etat: 'attente' };
  const reg = regressionMultiple(
    utiles.map((p) => ({ x: [1, p.dju / p.jours, p.rayonnement], y: p.kgParJour, poids: p.jours })),
  );
  if (!reg) return { ...base, etat: 'non-mesurable' };
  const [, , c] = reg.coef;
  const se = reg.erreurType[2];
  if (Math.abs(c) <= 2 * se) return { ...base, etat: 'non-mesurable', reg };
  if (c > 0) return { ...base, etat: 'inattendu', reg };
  // Pour parler concrètement : période grise (tiers le moins ensoleillé) contre
  // période lumineuse (tiers le plus ensoleillé), à froid égal.
  const tries = [...utiles].sort((a, b) => a.rayonnement - b.rayonnement);
  const tiers = Math.max(1, Math.floor(tries.length / 3));
  const moy = (liste, cle) => liste.reduce((s, p) => s + p[cle], 0) / liste.length;
  const grises = tries.slice(0, tiers);
  const lumineuses = tries.slice(-tiers);
  return {
    ...base,
    etat: 'mesure',
    reg,
    kgParMJ: -c,
    soleilGris: moy(grises, 'soleil'),
    soleilLumineux: moy(lumineuses, 'soleil'),
    ecartKgJour: -c * (moy(lumineuses, 'rayonnement') - moy(grises, 'rayonnement')),
  };
}

/** Points du nuage conso / température : une période = un point. */
export function pointsNuage(periodes) {
  return periodes
    .filter((p) => !p.depart && p.fiable && p.tMoy !== null)
    .map((p) => ({ x: p.tMoy, y: p.kgParJour, periode: p, consigneModifiee: p.consigneModifiee }));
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
      djuFiable: 0, kgFiable: 0, sommeTJours: 0, joursT: 0, sommeSoleilJours: 0, joursSoleil: 0,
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
    if (p.soleil !== null) {
      s.sommeSoleilJours += p.soleil * p.jours;
      s.joursSoleil += p.jours;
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
      soleil: s.joursSoleil ? s.sommeSoleilJours / s.joursSoleil : null,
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
 * Si l'effet du soleil est mesuré : le modèle froid + soleil.
 * Sinon, avec la météo : DJU écoulés × kg/DJU moyen. Sans : jours × kg/jour moyen.
 */
export function estimationEnCours(periodes, meteo, aujourdhui, consignes = []) {
  if (!periodes.length) return null;
  const dernier = periodes[periodes.length - 1];
  const jours = joursEntre(dernier.date, aujourdhui);
  if (jours < 0) return null;
  const m = jours > 0 ? statsMeteo(meteo, dernier.date, aujourdhui, consignes) : null;
  const refDju = kgParDjuMoyen(periodes);
  const refJour = kgParJourMoyen(periodes);
  const effet = effetSoleil(periodes);
  let kg = null;
  let methode = null;
  if (jours === 0) {
    kg = 0;
    methode = 'aucune';
  } else if (
    effet.etat === 'mesure' &&
    m &&
    m.couverture >= COUVERTURE_MIN &&
    m.rayonnement !== null &&
    m.dju / jours >= SEUIL_CHAUFFE_DJU_JOUR
  ) {
    const [a, b, c] = effet.reg.coef;
    kg = Math.max(0, a + (b * m.dju) / jours + c * m.rayonnement) * jours;
    methode = 'soleil';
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
    soleil: m ? m.soleil : null,
    consigne: m ? m.consigne : null,
    kg,
    sacs: kg === null ? null : kg / POIDS_SAC_KG,
    methode,
  };
}
