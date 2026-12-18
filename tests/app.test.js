import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lireSauvegarde, verifierPlage, verifierSaisie } from '../js/app.js';

test('saisie : refuse le futur, zéro, les doublons de date', () => {
  const existants = [{ id: 'a', date: '2026-12-01', sacs: 5 }];
  const ok = (s) => verifierSaisie(existants, s, '2026-12-18');
  assert.equal(ok({ date: '2026-12-10', sacs: 6 }), null);
  assert.equal(ok({ date: '2026-12-10', sacs: 5.5 }), null);
  assert.match(ok({ date: '2026-12-19', sacs: 6 }), /futur/);
  assert.match(ok({ date: '2026-12-10', sacs: 0 }), /supérieur à zéro/);
  assert.match(ok({ date: '2026-12-10', sacs: 1.3 }), /demi-sac/);
  assert.match(ok({ date: '2026-12-01', sacs: 6 }), /déjà un remplissage/);
  assert.equal(ok({ id: 'a', date: '2026-12-01', sacs: 6 }), null); // modifier sa propre ligne
  assert.match(ok({ date: '', sacs: 6 }), /date/);
});

test('restauration : accepte la sauvegarde, fusionne les dates en double, refuse le reste', () => {
  const { remplissages: liste, consignes } = lireSauvegarde(
    JSON.stringify({
      remplissages: [
        { id: 'x', date: '2026-11-01', sacs: 4 },
        { date: '2026-11-01', sacs: 2 },
        { date: '2026-11-15', sacs: '7' },
      ],
    }),
  );
  assert.equal(consignes, null); // sauvegarde d'avant le thermostat : rien à restaurer
  assert.equal(liste.length, 2);
  assert.equal(liste[0].sacs, 6);
  assert.equal(liste[1].sacs, 7);
  assert.ok(liste[1].id);
  assert.throws(() => lireSauvegarde('pas du json'), /JSON illisible/);
  assert.throws(() => lireSauvegarde('{"a":1}'), /Aucun remplissage/);
  assert.throws(() => lireSauvegarde('[{"date":"2026-13-01","sacs":1}]'), /invalide/);
});

test('plages du thermostat : dates, ordre, bornes, chevauchements', () => {
  const existantes = [{ id: 'a', debut: '2026-12-20T18:00', fin: '2026-12-27T10:00', consigne: 15 }];
  const v = (p) => verifierPlage(existantes, p);
  assert.equal(v({ debut: '2026-12-27T10:00', fin: '2026-12-28T10:00', consigne: 20 }), null);
  assert.match(v({ debut: '', fin: '2026-12-28T10:00', consigne: 15 }), /début/);
  assert.match(v({ debut: '2026-12-28T10:00', fin: '2026-12-28T09:00', consigne: 15 }), /après le début/);
  assert.match(v({ debut: '2026-12-28T10:00', fin: '2026-12-29T09:00', consigne: 30 }), /entre 5 et 25/);
  assert.match(v({ debut: '2026-12-28T10:00', fin: '2026-12-29T09:00', consigne: 18 }), /déjà la consigne habituelle/);
  assert.match(v({ debut: '2026-12-26T00:00', fin: '2026-12-29T09:00', consigne: 14 }), /chevauche/);
  assert.equal(v({ id: 'a', debut: '2026-12-20T18:00', fin: '2026-12-28T10:00', consigne: 14 }), null); // sa propre plage
});

test('restauration : plages du thermostat lues et vérifiées', () => {
  const { consignes } = lireSauvegarde(
    JSON.stringify({
      remplissages: [{ date: '2026-12-01', sacs: 6 }],
      consignes: [{ id: 'c', debut: '2026-12-20T18:00', fin: '2026-12-27T10:00', consigne: 15 }],
    }),
  );
  assert.deepEqual(consignes, [{ id: 'c', debut: '2026-12-20T18:00', fin: '2026-12-27T10:00', consigne: 15 }]);
  assert.throws(
    () =>
      lireSauvegarde(
        JSON.stringify({
          remplissages: [],
          consignes: [
            { debut: '2026-12-20T18:00', fin: '2026-12-27T10:00', consigne: 15 },
            { debut: '2026-12-21T18:00', fin: '2026-12-22T10:00', consigne: 14 },
          ],
        }),
      ),
    /invalide/,
  );
});
