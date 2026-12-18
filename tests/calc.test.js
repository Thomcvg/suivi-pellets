import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ajouterJours,
  bilanSaisons,
  calculerPeriodes,
  djuJour,
  estDateValide,
  estimationEnCours,
  joursEntre,
  kgParDjuMoyen,
  listeJours,
  normaliserRemplissages,
  pointsNuage,
  regressionLineaire,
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
