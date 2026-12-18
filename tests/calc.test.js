import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ajouterJours,
  bilanSaisons,
  calculerPeriodes,
  consigneDuJour,
  djuJour,
  effetSoleil,
  estDateValide,
  estimationEnCours,
  joursEntre,
  kgParDjuMoyen,
  listeJours,
  normaliserRemplissages,
  plagesSeChevauchent,
  pointsNuage,
  regressionLineaire,
  regressionMultiple,
  saisonDe,
  statsMeteo,
} from '../js/calc.js';

/** Météo constante sur [debut, finExclue[. */
function meteoConstante(debut, finExclue, tmin, tmax, base = {}) {
  const m = { ...base };
  for (const j of listeJours(debut, finExclue)) m[j] = { tmin, tmax, src: 'a' };
  return m;
}

test('dates : arithmétique insensible au passage à l\u2019heure d\u2019été', () => {
  assert.equal(joursEntre('2026-03-28', '2026-03-30'), 2);
  assert.equal(joursEntre('2026-10-24', '2026-10-26'), 2);
  assert.equal(ajouterJours('2026-12-31', 1), '2027-01-01');
  assert.equal(ajouterJours('2024-02-28', 1), '2024-02-29');
  assert.deepEqual(listeJours('2026-01-30', '2026-02-02'), ['2026-01-30', '2026-01-31', '2026-02-01']);
  assert.ok(estDateValide('2024-02-29'));
  assert.ok(!estDateValide('2026-02-29'));
  assert.ok(!estDateValide('29/02/2024'));
});

test('DJU : 18 °C moins la moyenne, jamais négatif', () => {
  assert.equal(djuJour(-2, 6), 16);
  assert.equal(djuJour(15, 25), 0);
  assert.equal(djuJour(10, 20), 3);
});

test('le premier remplissage est un point de départ, les suivants donnent la conso', () => {
  const meteo = meteoConstante('2026-11-01', '2026-11-21', 0, 8); // moyenne 4 °C, 14 DJU/jour
  const p = calculerPeriodes(
    [
      { id: 'b', date: '2026-11-11', sacs: 6 },
      { id: 'a', date: '2026-11-01', sacs: 10 },
      { id: 'c', date: '2026-11-21', sacs: 7 },
    ],
    meteo,
  );
  assert.equal(p.length, 3);
  assert.equal(p[0].id, 'a');
  assert.equal(p[0].depart, true);
  assert.equal(p[1].jours, 10);
  assert.equal(p[1].kg, 90);
  assert.equal(p[1].kgParJour, 9);
  assert.equal(p[1].tMoy, 4);
  assert.equal(p[1].dju, 140);
  assert.ok(Math.abs(p[1].kgParDju - 90 / 140) < 1e-12);
  assert.equal(p[2].debut, '2026-11-11');
  assert.equal(p[2].kg, 105);
});

test('le jour du remplissage appartient à la période suivante', () => {
  // Seul le 10 est très froid : il doit compter dans la période qui commence le 10.
  const meteo = meteoConstante('2026-11-01', '2026-11-20', 10, 10);
  meteo['2026-11-10'] = { tmin: -10, tmax: -10 };
  const p = calculerPeriodes(
    [
      { id: 'a', date: '2026-11-01', sacs: 1 },
      { id: 'b', date: '2026-11-10', sacs: 4 },
      { id: 'c', date: '2026-11-20', sacs: 4 },
    ],
    meteo,
  );
  assert.equal(p[1].tMoy, 10);
  assert.equal(p[2].tMoy, (9 * 10 - 10) / 10);
});

test('deux saisies le même jour sont additionnées', () => {
  const n = normaliserRemplissages([
    { id: 'a', date: '2026-11-01', sacs: 3 },
    { id: 'b', date: '2026-11-01', sacs: 2 },
  ]);
  assert.equal(n.length, 1);
  assert.equal(n[0].sacs, 5);
});

test('météo partielle : DJU extrapolés, période écartée sous 80 % de couverture', () => {
  const meteo = meteoConstante('2026-11-01', '2026-11-10', 0, 8); // 9 jours sur 10
  const s = statsMeteo(meteo, '2026-11-01', '2026-11-11');
  assert.equal(s.couverture, 0.9);
  assert.equal(s.partiel, true);
  assert.equal(s.dju, 140);

  const p = calculerPeriodes(
    [
      { id: 'a', date: '2026-11-01', sacs: 1 },
      { id: 'b', date: '2026-11-11', sacs: 6 },
      { id: 'c', date: '2026-11-21', sacs: 6 }, // aucune météo
    ],
    meteo,
  );
  assert.equal(p[1].fiable, true);
  assert.equal(p[2].fiable, false);
  assert.equal(p[2].tMoy, null);
  assert.equal(p[2].kgParDju, null);
  assert.equal(pointsNuage(p).length, 1);
});

test('régression : retrouve une droite exacte, refuse les cas dégénérés', () => {
  const r = regressionLineaire([
    { x: 0, y: 12 },
    { x: 5, y: 9 },
    { x: 10, y: 6 },
  ]);
  assert.ok(Math.abs(r.pente + 0.6) < 1e-12);
  assert.ok(Math.abs(r.ordonnee - 12) < 1e-12);
  assert.ok(Math.abs(r.r2 - 1) < 1e-12);
  assert.equal(regressionLineaire([{ x: 1, y: 1 }]), null);
  assert.equal(regressionLineaire([{ x: 1, y: 1 }, { x: 1, y: 3 }]), null);
});

test('saisons de chauffe du 1er juillet au 30 juin', () => {
  assert.equal(saisonDe('2026-06-30'), '2025-2026');
  assert.equal(saisonDe('2026-07-01'), '2026-2027');
  const meteo = meteoConstante('2026-05-01', '2026-11-01', 5, 5);
  const p = calculerPeriodes(
    [
      { id: 'a', date: '2026-05-01', sacs: 1 },
      { id: 'b', date: '2026-06-01', sacs: 4 },
      { id: 'c', date: '2026-10-01', sacs: 8 },
      { id: 'd', date: '2026-11-01', sacs: 10 },
    ],
    meteo,
  );
  const b = bilanSaisons(p);
  assert.deepEqual(
    b.map((s) => [s.saison, s.sacs, s.remplissages]),
    [
      ['2026-2027', 18, 2],
      ['2025-2026', 4, 1],
    ],
  );
  assert.equal(b[0].tMoy, 5);
});

test('estimation depuis le dernier plein, par les DJU puis par les jours', () => {
  const meteo = meteoConstante('2026-11-01', '2026-12-10', 0, 8); // 14 DJU/jour
  const p = calculerPeriodes(
    [
      { id: 'a', date: '2026-11-01', sacs: 1 },
      { id: 'b', date: '2026-11-11', sacs: 7 }, // 105 kg pour 140 DJU → 0,75 kg/DJU
    ],
    meteo,
  );
  assert.equal(kgParDjuMoyen(p), 0.75);
  const e = estimationEnCours(p, meteo, '2026-11-15'); // 4 jours, 56 DJU
  assert.equal(e.methode, 'dju');
  assert.equal(e.jours, 4);
  assert.equal(e.kg, 42);
  assert.equal(e.sacs, 2.8);

  const sansMeteo = estimationEnCours(p, {}, '2026-11-15');
  assert.equal(sansMeteo.methode, 'jours');
  assert.equal(sansMeteo.kg, 4 * 10.5);

  assert.equal(estimationEnCours(p, meteo, '2026-11-11').kg, 0);
});

test('ensoleillement moyen par période, ignoré si trop de jours inconnus', () => {
  const meteo = meteoConstante('2026-11-01', '2026-11-11', 0, 8);
  for (const j of listeJours('2026-11-01', '2026-11-11')) Object.assign(meteo[j], { soleil: 3, rayonnement: 2 });
  meteo['2026-11-01'].soleil = 5;
  meteo['2026-11-01'].rayonnement = 4;
  const s = statsMeteo(meteo, '2026-11-01', '2026-11-11');
  assert.ok(Math.abs(s.soleil - 3.2) < 1e-12);
  assert.ok(Math.abs(s.rayonnement - 2.2) < 1e-12);
  for (const j of listeJours('2026-11-01', '2026-11-04')) meteo[j].soleil = null; // 3 jours sur 10 inconnus
  assert.equal(statsMeteo(meteo, '2026-11-01', '2026-11-11').soleil, null);
});

test('régression multiple : retrouve des coefficients exacts', () => {
  // y = 2 + 0,5·a − 0,8·b
  const lignes = [];
  for (const a of [4, 8, 12, 16]) for (const b of [1, 3, 6]) lignes.push({ x: [1, a, b], y: 2 + 0.5 * a - 0.8 * b, poids: a });
  const r = regressionMultiple(lignes);
  assert.ok(Math.abs(r.coef[0] - 2) < 1e-9);
  assert.ok(Math.abs(r.coef[1] - 0.5) < 1e-9);
  assert.ok(Math.abs(r.coef[2] + 0.8) < 1e-9);
  assert.ok(r.erreurType[2] < 1e-6);
  assert.equal(regressionMultiple([{ x: [1, 2], y: 1 }, { x: [1, 2], y: 3 }, { x: [1, 2], y: 4 }]), null); // colinéaire
});

/** Remplissages tous les 10 jours ; conso simulée = 1,5 + 0,6·DJU/j − soleil·R/j (+ bruit). */
function hiverSimule(effetParMJ, nPeriodes = 14, bruit = 0) {
  const meteo = {};
  const remplissages = [{ id: 'r0', date: '2026-10-01', sacs: 1 }];
  let debut = '2026-10-01';
  for (let i = 1; i <= nPeriodes; i++) {
    const fin = ajouterJours(debut, 10);
    // froid et soleil varient indépendamment d'une période à l'autre
    const t = 2 + ((i * 7) % 11);
    const r = 1 + ((i * 5) % 6);
    for (const j of listeJours(debut, fin)) meteo[j] = { tmin: t - 3, tmax: t + 3, soleil: r * 1.2, rayonnement: r };
    const kgJour = 1.5 + 0.6 * (18 - t) - effetParMJ * r + (i % 2 ? bruit : -bruit);
    remplissages.push({ id: `r${i}`, date: fin, sacs: (kgJour * 10) / 15 });
    debut = fin;
  }
  return calculerPeriodes(remplissages, meteo);
}

test('effet du soleil : en attente sous 10 périodes de chauffe, puis mesuré à froid égal', () => {
  assert.equal(effetSoleil(hiverSimule(0.5, 9)).etat, 'attente');
  assert.equal(effetSoleil(hiverSimule(0.5, 11)).n, 9); // 2 périodes à 11 et 12 °C écartées
  assert.equal(effetSoleil(hiverSimule(0.5, 11)).etat, 'attente');
  const e = effetSoleil(hiverSimule(0.5, 14, 0.1));
  assert.equal(e.etat, 'mesure');
  assert.ok(Math.abs(e.kgParMJ - 0.5) < 0.05, `kg/MJ ${e.kgParMJ}`);
  assert.ok(e.soleilLumineux > e.soleilGris);
  assert.ok(e.ecartKgJour > 0);
});

test('effet du soleil : rien d\u2019annoncé quand il se perd dans le bruit', () => {
  const e = effetSoleil(hiverSimule(0, 14, 1.5));
  assert.equal(e.etat, 'non-mesurable');
});

test('estimation en cours : utilise le modèle soleil quand il est mesuré', () => {
  const periodes = hiverSimule(0.5, 14, 0.1);
  const dernier = periodes[periodes.length - 1].date;
  const meteo = {};
  for (const j of listeJours(dernier, ajouterJours(dernier, 4))) meteo[j] = { tmin: 0, tmax: 6, soleil: 6, rayonnement: 5 };
  const e = estimationEnCours(periodes, meteo, ajouterJours(dernier, 4));
  assert.equal(e.methode, 'soleil');
  // 4 jours × (1,5 + 0,6·15 − 0,5·5) = 4 × 8 = 32 kg
  assert.ok(Math.abs(e.kg - 32) < 1, `kg ${e.kg}`);
  assert.equal(e.soleil, 6);
});

test('effet du soleil : l\u2019été sans chauffe ne masque pas l\u2019effet d\u2019hiver', () => {
  const periodes = hiverSimule(0.5, 14, 0.1);
  // on ajoute un été très lumineux où la chaudière ne consomme presque rien
  const meteo = {};
  const remplissages = periodes.map((p) => ({ id: p.id, date: p.date, sacs: p.sacs }));
  let debut = periodes[periodes.length - 1].date;
  for (let i = 0; i < 4; i++) {
    const fin = ajouterJours(debut, 30);
    for (const j of listeJours(debut, fin)) meteo[j] = { tmin: 14, tmax: 28, soleil: 10, rayonnement: 22 };
    remplissages.push({ id: `ete${i}`, date: fin, sacs: 1 });
    debut = fin;
  }
  const toutes = calculerPeriodes(remplissages, { ...meteoDe(periodes), ...meteo });
  const e = effetSoleil(toutes);
  assert.equal(e.etat, 'mesure');
  assert.ok(Math.abs(e.kgParMJ - 0.5) < 0.05, `kg/MJ ${e.kgParMJ}`);
});

/** Reconstitue la météo d'un jeu de périodes simulé (mêmes valeurs que hiverSimule). */
function meteoDe(periodes) {
  const meteo = {};
  periodes.forEach((p, i) => {
    if (p.depart) return;
    const t = 2 + ((i * 7) % 11);
    const r = 1 + ((i * 5) % 6);
    for (const j of listeJours(p.debut, p.date)) meteo[j] = { tmin: t - 3, tmax: t + 3, soleil: r * 1.2, rayonnement: r };
  });
  return meteo;
}

test('consigne du jour : 18 °C par défaut, plages au prorata des heures', () => {
  const plages = [{ debut: '2026-12-20T18:00', fin: '2026-12-23T06:00', consigne: 15 }];
  assert.equal(consigneDuJour([], '2026-12-21'), 18);
  assert.equal(consigneDuJour(plages, '2026-12-19'), 18);
  assert.equal(consigneDuJour(plages, '2026-12-20'), (18 * 18 + 6 * 15) / 24); // à partir de 18 h
  assert.equal(consigneDuJour(plages, '2026-12-21'), 15);
  assert.equal(consigneDuJour(plages, '2026-12-23'), (6 * 15 + 18 * 18) / 24); // jusqu'à 6 h
  assert.equal(consigneDuJour(plages, '2026-12-24'), 18);
});

test('plages : chevauchement détecté, plages bout à bout acceptées', () => {
  const a = { debut: '2026-12-20T18:00', fin: '2026-12-23T06:00' };
  assert.ok(plagesSeChevauchent(a, { debut: '2026-12-22T00:00', fin: '2026-12-24T00:00' }));
  assert.ok(plagesSeChevauchent(a, { debut: '2026-12-21T00:00', fin: '2026-12-21T12:00' }));
  assert.ok(!plagesSeChevauchent(a, { debut: '2026-12-23T06:00', fin: '2026-12-24T00:00' }));
});

test('les DJU se calculent à la consigne réglée', () => {
  const meteo = meteoConstante('2026-12-01', '2026-12-11', 2, 6); // 4 °C → 14 DJU/jour à 18 °C
  const absence = [{ debut: '2026-12-05T00:00', fin: '2026-12-08T00:00', consigne: 14 }]; // 3 jours à 10 DJU
  const s = statsMeteo(meteo, '2026-12-01', '2026-12-11', absence);
  assert.equal(s.dju, 7 * 14 + 3 * 10);
  assert.ok(Math.abs(s.consigne - (7 * 18 + 3 * 14) / 10) < 1e-12);
  // une consigne sous la température extérieure ne donne pas de DJU négatifs
  assert.equal(statsMeteo(meteo, '2026-12-05', '2026-12-06', [{ debut: '2026-12-05T00:00', fin: '2026-12-06T00:00', consigne: 3 }]).dju, 0);

  const p = calculerPeriodes(
    [
      { id: 'a', date: '2026-12-01', sacs: 1 },
      { id: 'b', date: '2026-12-11', sacs: 8 },
    ],
    meteo,
    absence,
  );
  assert.equal(p[1].dju, 128);
  assert.equal(p[1].kgParDju, 120 / 128);
  assert.equal(p[1].consigneModifiee, true);
  assert.equal(calculerPeriodes([{ id: 'a', date: '2026-12-01', sacs: 1 }, { id: 'b', date: '2026-12-11', sacs: 8 }], meteo)[1].consigneModifiee, false);
});

test('estimation en cours : une absence en cours réduit l\u2019estimation', () => {
  const meteo = meteoConstante('2026-11-01', '2026-12-10', 0, 8); // 14 DJU/jour à 18 °C
  const p = calculerPeriodes(
    [
      { id: 'a', date: '2026-11-01', sacs: 1 },
      { id: 'b', date: '2026-11-11', sacs: 7 }, // 0,75 kg/DJU
    ],
    meteo,
  );
  const normal = estimationEnCours(p, meteo, '2026-11-15');
  const absent = estimationEnCours(p, meteo, '2026-11-15', [{ debut: '2026-11-11T00:00', fin: '2026-11-20T00:00', consigne: 12 }]);
  assert.equal(normal.kg, 42); // 56 DJU
  assert.equal(absent.kg, 0.75 * 4 * 8); // 4 jours à (12 − 4) DJU
  assert.equal(absent.consigne, 12);
});
