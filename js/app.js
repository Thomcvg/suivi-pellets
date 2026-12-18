import {
  CONSIGNE_DEFAUT,
  POIDS_SAC_KG,
  bilanSaisons,
  calculerPeriodes,
  effetSoleil,
  estDateHeureValide,
  estDateValide,
  estimationEnCours,
  jourLocal,
  kgParDjuMoyen,
  kgParJourMoyen,
  plagesSeChevauchent,
  pointsNuage,
  regressionLineaire,
  saisonDe,
} from './calc.js';
import { completerMeteo } from './meteo.js';
import { dessinerChronologie, dessinerNuage, esc } from './charts.js';
import { fmt, fmtDate, fmtDateCourte, fmtDateHeure } from './format.js';

const VERSION = '1.2.0';
const SACS_PAR_DEFAUT = 6;
const CONSIGNE_ABSENCE_PAR_DEFAUT = 15;
const CLE_REMPLISSAGES = 'suivi-pellets:remplissages';
const CLE_CONSIGNES = 'suivi-pellets:consignes';
const CLE_METEO = 'suivi-pellets:meteo';

const $ = (id) => document.getElementById(id);

// --- Stockage -------------------------------------------------------------

function lire(cle, defaut) {
  try {
    const brut = localStorage.getItem(cle);
    return brut ? JSON.parse(brut) : defaut;
  } catch {
    return defaut;
  }
}

function ecrire(cle, valeur) {
  localStorage.setItem(cle, JSON.stringify(valeur));
}

const etat = {
  remplissages: lire(CLE_REMPLISSAGES, []),
  meteo: lire(CLE_METEO, {}),
  consignes: lire(CLE_CONSIGNES, []), // plages où le thermostat n'est pas à CONSIGNE_DEFAUT
  enEdition: null, // id du remplissage modifié
  consigneEnEdition: null, // id de la plage modifiée
  meteoEnCours: false,
  erreurMeteo: null,
};

function sauverRemplissages() {
  ecrire(CLE_REMPLISSAGES, etat.remplissages);
}

function sauverConsignes() {
  ecrire(CLE_CONSIGNES, etat.consignes);
}

function nouvelId() {
  return crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

// --- Validation -----------------------------------------------------------

/** Renvoie un message d'erreur, ou null si la saisie est valable. */
export function verifierSaisie(remplissages, { date, sacs, id }, aujourdhui) {
  if (!estDateValide(date)) return 'Indique une date.';
  if (date > aujourdhui) return 'La date ne peut pas être dans le futur.';
  if (!Number.isFinite(sacs) || sacs <= 0) return 'Indique un nombre de sacs supérieur à zéro.';
  if (sacs > 100) return 'Plus de 100 sacs d\u2019un coup ? Vérifie le nombre.';
  if (Math.round(sacs * 2) !== sacs * 2) return 'Le nombre de sacs se compte par demi-sac.';
  const doublon = remplissages.find((r) => r.date === date && r.id !== id);
  if (doublon) return `Il y a déjà un remplissage le ${fmtDate(date)} : modifie-le plutôt.`;
  return null;
}

/** Plage de consigne : renvoie un message d'erreur, ou null si elle est valable. */
export function verifierPlage(consignes, { id, debut, fin, consigne }) {
  if (!estDateHeureValide(debut)) return 'Indique le début (date et heure).';
  if (!estDateHeureValide(fin)) return 'Indique la fin (date et heure).';
  if (fin <= debut) return 'La fin doit venir après le début.';
  if (!Number.isFinite(consigne) || consigne < 5 || consigne > 25) return 'La consigne doit être entre 5 et 25 °C.';
  if (consigne === CONSIGNE_DEFAUT) return `${CONSIGNE_DEFAUT} °C, c'est déjà la consigne habituelle : pas besoin de plage.`;
  const autre = consignes.find((c) => c.id !== id && plagesSeChevauchent(c, { debut, fin }));
  if (autre) return `Cette plage chevauche celle du ${fmtDateHeure(autre.debut)} au ${fmtDateHeure(autre.fin)}.`;
  return null;
}

// --- Formulaire -----------------------------------------------------------

function afficherMessage(texte, type = '') {
  const m = $('message');
  m.textContent = texte;
  m.className = `message ${type}`;
}

function majAideKg() {
  const sacs = Number($('sacs').value);
  $('aide-kg').textContent = sacs > 0 ? `soit ${fmt(sacs * POIDS_SAC_KG, 1)} kg` : '';
}

function reinitialiserFormulaire() {
  etat.enEdition = null;
  $('titre-saisie').textContent = 'Nouveau remplissage';
  $('bouton-enregistrer').textContent = 'Enregistrer';
  $('bouton-annuler').hidden = true;
  $('bouton-supprimer').hidden = true;
  $('date').value = jourLocal();
  $('sacs').value = SACS_PAR_DEFAUT;
  majAideKg();
}

function commencerEdition(id) {
  const r = etat.remplissages.find((x) => x.id === id);
  if (!r) return;
  etat.enEdition = id;
  $('titre-saisie').textContent = `Modifier le remplissage du ${fmtDate(r.date)}`;
  $('bouton-enregistrer').textContent = 'Mettre à jour';
  $('bouton-annuler').hidden = false;
  $('bouton-supprimer').hidden = false;
  $('date').value = r.date;
  $('sacs').value = r.sacs;
  majAideKg();
  afficherMessage('');
  $('titre-saisie').scrollIntoView({ behavior: 'smooth', block: 'start' });
  $('sacs').focus({ preventScroll: true });
}

function supprimer(id) {
  const r = etat.remplissages.find((x) => x.id === id);
  if (!r) return;
  const ok = confirm(`Supprimer le remplissage du ${fmtDate(r.date)} (${fmt(r.sacs, 1)} sacs) ?`);
  if (!ok) return;
  etat.remplissages = etat.remplissages.filter((x) => x.id !== id);
  sauverRemplissages();
  reinitialiserFormulaire();
  afficherMessage('Remplissage supprimé.', 'succes');
  rendre();
}

function enregistrer(ev) {
  ev.preventDefault();
  const saisie = {
    id: etat.enEdition,
    date: $('date').value,
    sacs: Number(String($('sacs').value).replace(',', '.')),
  };
  const erreur = verifierSaisie(etat.remplissages, saisie, jourLocal());
  if (erreur) {
    afficherMessage(erreur, 'erreur');
    return;
  }
  if (etat.enEdition) {
    etat.remplissages = etat.remplissages.map((r) =>
      r.id === etat.enEdition ? { ...r, date: saisie.date, sacs: saisie.sacs } : r,
    );
    afficherMessage('Remplissage mis à jour.', 'succes');
  } else {
    etat.remplissages.push({ id: nouvelId(), date: saisie.date, sacs: saisie.sacs });
    const n = etat.remplissages.length;
    afficherMessage(
      n === 1
        ? 'Point de départ enregistré. La consommation apparaîtra au prochain remplissage.'
        : `${fmt(saisie.sacs, 1)} sacs enregistrés le ${fmtDate(saisie.date)}.`,
      'succes',
    );
  }
  sauverRemplissages();
  reinitialiserFormulaire();
  rendre();
  actualiserMeteo();
}

// --- Thermostat -------------------------------------------------------------

function afficherMessageConsigne(texte, type = '') {
  const m = $('message-consigne');
  m.textContent = texte;
  m.className = `message ${type}`;
}

function maintenantArrondi() {
  return `${jourLocal()}T${String(new Date().getHours()).padStart(2, '0')}:00`;
}

function reinitialiserConsigne() {
  etat.consigneEnEdition = null;
  $('bouton-consigne').textContent = 'Ajouter la plage';
  $('bouton-consigne-annuler').hidden = true;
  $('bouton-consigne-supprimer').hidden = true;
  $('consigne-debut').value = maintenantArrondi();
  $('consigne-fin').value = '';
  $('consigne-valeur').value = CONSIGNE_ABSENCE_PAR_DEFAUT;
}

function commencerEditionConsigne(id) {
  const c = etat.consignes.find((x) => x.id === id);
  if (!c) return;
  etat.consigneEnEdition = id;
  $('bouton-consigne').textContent = 'Mettre à jour';
  $('bouton-consigne-annuler').hidden = false;
  $('bouton-consigne-supprimer').hidden = false;
  $('consigne-debut').value = c.debut;
  $('consigne-fin').value = c.fin;
  $('consigne-valeur').value = c.consigne;
  afficherMessageConsigne('');
  $('titre-thermostat').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function enregistrerConsigne(ev) {
  ev.preventDefault();
  const plage = {
    id: etat.consigneEnEdition,
    debut: $('consigne-debut').value,
    fin: $('consigne-fin').value,
    consigne: Number(String($('consigne-valeur').value).replace(',', '.')),
  };
  const erreur = verifierPlage(etat.consignes, plage);
  if (erreur) {
    afficherMessageConsigne(erreur, 'erreur');
    return;
  }
  if (etat.consigneEnEdition) {
    etat.consignes = etat.consignes.map((c) => (c.id === plage.id ? plage : c));
    afficherMessageConsigne('Plage mise à jour.', 'succes');
  } else {
    etat.consignes.push({ ...plage, id: nouvelId() });
    afficherMessageConsigne(`Thermostat à ${fmt(plage.consigne, 1)} °C du ${fmtDateHeure(plage.debut)} au ${fmtDateHeure(plage.fin)}.`, 'succes');
  }
  sauverConsignes();
  reinitialiserConsigne();
  rendre();
}

function supprimerConsigne() {
  const c = etat.consignes.find((x) => x.id === etat.consigneEnEdition);
  if (!c || !confirm(`Supprimer la plage à ${fmt(c.consigne, 1)} °C du ${fmtDateHeure(c.debut)} au ${fmtDateHeure(c.fin)} ?`)) return;
  etat.consignes = etat.consignes.filter((x) => x.id !== c.id);
  sauverConsignes();
  reinitialiserConsigne();
  afficherMessageConsigne('Plage supprimée.', 'succes');
  rendre();
}

function rendreConsignes() {
  const maintenant = `${jourLocal()}T${String(new Date().getHours()).padStart(2, '0')}:${String(new Date().getMinutes()).padStart(2, '0')}`;
  const active = etat.consignes.find((c) => c.debut <= maintenant && maintenant < c.fin);
  $('consigne-actuelle').innerHTML = active
    ? `En ce moment : <strong>${fmt(active.consigne, 1)} °C</strong> jusqu'au ${fmtDateHeure(active.fin)}.`
    : `En ce moment : <strong>${CONSIGNE_DEFAUT} °C</strong>, la consigne habituelle.`;
  const triees = [...etat.consignes].sort((a, b) => b.debut.localeCompare(a.debut));
  $('liste-consignes').innerHTML = triees
    .map(
      (c) =>
        `<li><button type="button" class="lien" data-consigne="${esc(c.id)}">${fmt(c.consigne, 1)} °C</button> <span class="discret">du ${fmtDateHeure(c.debut)} au ${fmtDateHeure(c.fin)}</span>${
          c === active ? ' <span class="pastille">en cours</span>' : ''
        }</li>`,
    )
    .join('');
  $('liste-consignes').hidden = !triees.length;
}

// --- Météo ----------------------------------------------------------------

async function actualiserMeteo({ manuel = false } = {}) {
  if (etat.meteoEnCours || !etat.remplissages.length) {
    majEtatMeteo();
    return;
  }
  if (!navigator.onLine) {
    etat.erreurMeteo = 'Hors ligne : la météo sera complétée à la prochaine connexion.';
    majEtatMeteo();
    return;
  }
  etat.meteoEnCours = true;
  etat.erreurMeteo = null;
  majEtatMeteo();
  const premier = etat.remplissages.reduce((min, r) => (r.date < min ? r.date : min), etat.remplissages[0].date);
  const aujourdhui = jourLocal();
  const { cache, ajouts, erreurs } = await completerMeteo(etat.meteo, premier, aujourdhui, aujourdhui);
  etat.meteoEnCours = false;
  etat.meteo = cache;
  if (ajouts) ecrire(CLE_METEO, cache);
  etat.erreurMeteo = erreurs.length ? `Météo incomplète : ${erreurs.join(' ; ')}` : null;
  if (ajouts || manuel) rendre();
  else majEtatMeteo();
}

function majEtatMeteo() {
  const el = $('etat-meteo');
  const jours = Object.keys(etat.meteo).sort();
  if (etat.meteoEnCours) {
    el.textContent = 'Récupération de la météo…';
  } else if (etat.erreurMeteo) {
    el.textContent = etat.erreurMeteo;
  } else if (jours.length) {
    el.textContent = `Météo de Neuilly-Crimolois connue jusqu'au ${fmtDate(jours[jours.length - 1])}.`;
  } else {
    el.textContent = 'La météo sera récupérée dès le premier remplissage.';
  }
  $('bouton-meteo').disabled = etat.meteoEnCours || !etat.remplissages.length;
}

// --- Rendu ----------------------------------------------------------------

function tuile(libelle, valeur, unite, detail) {
  return `<div class="tuile"><div class="libelle">${libelle}</div><div class="valeur">${valeur} <span class="unite">${unite}</span></div>${
    detail ? `<div class="detail">${detail}</div>` : ''
  }</div>`;
}

function pluriel(n, mot) {
  return `${fmt(n, 1)} ${mot}${n >= 2 ? 's' : ''}`;
}

function rendreEnCours(periodes, aujourdhui) {
  const est = estimationEnCours(periodes, etat.meteo, aujourdhui, etat.consignes);
  const bloc = $('en-cours');
  if (!est || periodes.length < 2) {
    bloc.hidden = !est;
    if (est) {
      $('en-cours-contenu').innerHTML = `<p>Point de départ le ${fmtDate(est.depuis)}, il y a ${pluriel(est.jours, 'jour')}. Au prochain plein, note le nombre de sacs versés : la consommation apparaîtra.</p>`;
    }
    return;
  }
  bloc.hidden = false;
  if (est.jours === 0) {
    $('en-cours-contenu').innerHTML = `<p>Plein fait aujourd\u2019hui (${fmtDate(est.depuis)}).</p>`;
    return;
  }
  let html = '';
  if (est.kg !== null) {
    html += `<p class="estimation">Environ <strong>${fmt(est.sacs, 1)} sacs</strong> brûlés <span class="discret">(${fmt(est.kg)} kg)</span></p>`;
  }
  const details = [`${pluriel(est.jours, 'jour')} depuis le ${fmtDate(est.depuis)}`];
  if (est.tMoy !== null) details.push(`${fmt(est.tMoy, 1)} °C en moyenne`);
  if (est.soleil !== null) details.push(`${fmt(est.soleil, 1)} h de soleil par jour`);
  if (est.consigne !== null && Math.abs(est.consigne - CONSIGNE_DEFAUT) >= 0.05) details.push(`thermostat à ${fmt(est.consigne, 1)} °C en moyenne`);
  if (est.dju !== null) details.push(`${fmt(est.dju)} DJU`);
  html += `<p class="aide">${details.join(' · ')}</p>`;
  if (est.methode === 'soleil') html += '<p class="aide">Estimation : ton modèle froid + soleil, appliqué à la météo jusqu\u2019à hier.</p>';
  if (est.methode === 'dju') html += '<p class="aide">Estimation : DJU écoulés jusqu\u2019à hier × ton kg/DJU moyen.</p>';
  if (est.methode === 'jours') html += '<p class="aide">Estimation sans météo : jours écoulés × ta consommation moyenne par jour.</p>';
  $('en-cours-contenu').innerHTML = html;
}

function rendreTuiles(periodes, aujourdhui) {
  const conso = periodes.filter((p) => !p.depart);
  const el = $('tuiles');
  el.hidden = !conso.length;
  if (!conso.length) return;
  const kgj = kgParJourMoyen(periodes);
  const kgdju = kgParDjuMoyen(periodes);
  const saisons = bilanSaisons(periodes);
  const courante = saisons.find((s) => s.saison === saisonDe(aujourdhui));
  el.innerHTML =
    tuile('Consommation moyenne', fmt(kgj, 1), 'kg/jour', `soit ${fmt((kgj * 7) / POIDS_SAC_KG, 1)} sacs par semaine`) +
    tuile(
      'Par degré-jour',
      kgdju === null ? '—' : fmt(kgdju, 2),
      'kg/DJU',
      kgdju === null ? 'en attente de la météo' : 'consommation corrigée de la météo',
    ) +
    tuile(
      `Saison ${saisonDe(aujourdhui)}`,
      courante ? fmt(courante.sacs, 1) : '0',
      'sacs',
      courante ? `${fmt(courante.kg)} kg sur ${pluriel(courante.remplissages, 'remplissage')}` : 'aucun remplissage cette saison',
    );
}

function celluleNum(v, dec, partiel = false) {
  return `<td class="num${v === null ? ' discret' : ''}">${partiel && v !== null ? '≈ ' : ''}${fmt(v, dec)}</td>`;
}

function rendreTableau(periodes) {
  $('bloc-periodes').hidden = !periodes.length;
  const lignes = [...periodes].reverse().map((p) => {
    const date = `<td><button type="button" class="lien" data-modifier="${esc(p.id)}" aria-label="Modifier le remplissage du ${fmtDate(p.date)}">${fmtDateCourte(p.date)}</button></td>`;
    if (p.depart) {
      return `<tr>${date}<td class="num">${fmt(p.sacs, 1)}</td><td colspan="7" class="discret">point de départ</td></tr>`;
    }
    return `<tr>${date}<td class="num">${fmt(p.sacs, 1)}</td><td class="num">${p.jours}</td>${celluleNum(p.kgParJour, 1)}${celluleNum(
      p.tMoy,
      1,
    )}${celluleNum(p.soleil, 1)}<td class="num${p.consigneModifiee ? '' : ' discret'}">${fmt(p.consigne, 1)}</td>${celluleNum(
      p.dju,
      0,
      p.partiel,
    )}${celluleNum(p.kgParDju, 2)}</tr>`;
  });
  $('corps-periodes').innerHTML = lignes.join('');
}

function rendreSaisons(periodes) {
  const saisons = bilanSaisons(periodes);
  $('bloc-saisons').hidden = !saisons.length;
  $('corps-saisons').innerHTML = saisons
    .map(
      (s) =>
        `<tr><td>${s.saison}</td><td class="num">${fmt(s.sacs, 1)}</td><td class="num">${fmt(s.kg)}</td>${celluleNum(s.kgParJour, 1)}${celluleNum(
          s.tMoy,
          1,
        )}${celluleNum(s.soleil, 1)}${celluleNum(s.dju, 0)}${celluleNum(s.kgParDju, 2)}</tr>`,
    )
    .join('');
}

function rendreGraphiques(periodes, aujourdhui) {
  const conso = periodes.filter((p) => !p.depart);
  $('bloc-chrono').hidden = !conso.length;
  if (conso.length) dessinerChronologie($('chrono'), { periodes, meteo: etat.meteo, aujourdhui, consignes: etat.consignes });

  const points = pointsNuage(periodes);
  $('bloc-nuage').hidden = !conso.length;
  if (!conso.length) return;
  // La tendance ne retient que les périodes à consigne habituelle : une semaine d'absence
  // à 15 °C consomme moins sans qu'il fasse plus doux.
  const habituels = points.filter((p) => !p.consigneModifiee);
  const reg = regressionLineaire(habituels.map(({ x, y }) => ({ x, y })));
  dessinerNuage($('nuage'), { points, regression: reg });
  const legende = $('legende-nuage');
  if (!points.length) {
    legende.textContent = 'Les points apparaîtront dès que la météo des périodes sera connue.';
  } else if (!reg || reg.n < 3) {
    legende.textContent = `${pluriel(points.length, 'période')} pour l'instant : la tendance apparaîtra à partir de 3.`;
  } else {
    const parDegre = -reg.pente;
    const sens =
      parDegre > 0
        ? `chaque degré de moins coûte environ <strong>${fmt(parDegre, 2)} kg/jour</strong> de plus`
        : 'la consommation ne suit pas (encore) la température';
    legende.innerHTML = `Tendance (pointillés) : ${sens}. Fiabilité de la droite : r² = ${fmt(reg.r2, 2)} sur ${reg.n} périodes (1 = parfait).`;
  }
  const modifiees = points.length - habituels.length;
  if (modifiees) {
    legende.innerHTML += ` Points creux : ${pluriel(modifiees, 'période')} avec le thermostat réglé autrement qu'à ${CONSIGNE_DEFAUT} °C, hors tendance.`;
  }
}

function rendreSoleil(periodes) {
  const conso = periodes.filter((p) => !p.depart);
  $('bloc-soleil').hidden = !conso.length;
  if (!conso.length) return;
  const e = effetSoleil(periodes);
  let html;
  if (e.etat === 'attente') {
    html = `<p>Pour séparer l'effet du soleil de celui du froid, il faut au moins <strong>${e.min} périodes de chauffe</strong> (température moyenne de 10 °C ou moins). Tu en as <strong>${e.n}</strong> : encore ${pluriel(e.min - e.n, 'remplissage')} par temps froid.</p>`;
  } else if (e.etat === 'non-mesurable') {
    html = `<p>Sur tes ${e.n} périodes de chauffe, l'effet du soleil ne se distingue pas encore du hasard. Il est peut-être faible chez toi (peu de vitrages au sud), ou il faut plus de recul.</p>`;
  } else if (e.etat === 'inattendu') {
    html = `<p>Sur tes ${e.n} périodes de chauffe, les plus ensoleillées semblent consommer <em>plus</em> à froid égal : c'est sans doute un autre facteur qui se mêle (réglages, absences, saison). Rien n'est retenu pour l'estimation.</p>`;
  } else {
    html = `<p class="estimation">À froid égal, une période lumineuse (≈ ${fmt(e.soleilLumineux, 1)} h de soleil par jour) consomme environ <strong>${fmt(e.ecartKgJour, 1)} kg/jour</strong> de moins qu'une période grise (≈ ${fmt(e.soleilGris, 1)} h par jour).</p>`;
    html += `<p class="aide">Soit ${fmt(e.kgParMJ, 2)} kg/jour de moins par MJ/m² de rayonnement solaire quotidien, mesuré sur ${e.n} périodes de chauffe. L'estimation depuis le dernier plein en tient compte.</p>`;
  }
  $('soleil-contenu').innerHTML = html;
}

function rendre() {
  const aujourdhui = jourLocal();
  const periodes = calculerPeriodes(etat.remplissages, etat.meteo, etat.consignes);
  $('vide').hidden = periodes.length > 0;
  rendreConsignes();
  rendreEnCours(periodes, aujourdhui);
  rendreTuiles(periodes, aujourdhui);
  rendreTableau(periodes);
  rendreSaisons(periodes);
  rendreGraphiques(periodes, aujourdhui);
  rendreSoleil(periodes);
  majEtatMeteo();
}

// --- Sauvegarde / restauration ---------------------------------------------

function telecharger(nom, contenu, type) {
  const url = URL.createObjectURL(new Blob([contenu], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = nom;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exporterJson() {
  const donnees = {
    application: 'suivi-pellets',
    version: 1,
    exporteLe: new Date().toISOString(),
    remplissages: [...etat.remplissages].sort((a, b) => a.date.localeCompare(b.date)),
    consignes: [...etat.consignes].sort((a, b) => a.debut.localeCompare(b.debut)),
  };
  telecharger(`suivi-pellets-${jourLocal()}.json`, JSON.stringify(donnees, null, 2), 'application/json');
}

function exporterCsv() {
  const periodes = calculerPeriodes(etat.remplissages, etat.meteo, etat.consignes);
  const num = (v, d) => (v === null || v === undefined ? '' : v.toFixed(d).replace('.', ','));
  const lignes = [['date', 'sacs', 'kg', 'debut_periode', 'jours', 'kg_par_jour', 't_moy_C', 'soleil_h_par_jour', 'rayonnement_MJ_m2_par_jour', 'consigne_moy_C', 'dju', 'kg_par_dju'].join(';')];
  for (const p of periodes) {
    lignes.push(
      [p.date, num(p.sacs, 1), num(p.sacs * POIDS_SAC_KG, 1), p.debut ?? '', p.jours ?? '', num(p.kgParJour ?? null, 2), num(p.tMoy ?? null, 1), num(p.soleil ?? null, 1), num(p.rayonnement ?? null, 2), num(p.consigne ?? null, 1), num(p.dju ?? null, 1), num(p.kgParDju ?? null, 3)].join(';'),
    );
  }
  telecharger(`suivi-pellets-${jourLocal()}.csv`, `\ufeff${lignes.join('\r\n')}\r\n`, 'text/csv;charset=utf-8');
}

/**
 * Lit une sauvegarde ; lève une erreur lisible si le fichier ne convient pas.
 * `consignes` vaut null pour une sauvegarde d'avant le thermostat (rien à restaurer).
 */
export function lireSauvegarde(texte) {
  let json;
  try {
    json = JSON.parse(texte);
  } catch {
    throw new Error('Ce fichier n\u2019est pas une sauvegarde valable (JSON illisible).');
  }
  const liste = Array.isArray(json) ? json : json?.remplissages;
  if (!Array.isArray(liste)) throw new Error('Aucun remplissage trouvé dans ce fichier.');
  const parDate = new Map();
  for (const r of liste) {
    const sacs = Number(r?.sacs);
    if (!estDateValide(r?.date) || !Number.isFinite(sacs) || sacs <= 0) {
      throw new Error(`Ligne invalide dans la sauvegarde : ${JSON.stringify(r)}`);
    }
    const existant = parDate.get(r.date);
    if (existant) existant.sacs += sacs;
    else parDate.set(r.date, { id: typeof r.id === 'string' && r.id ? r.id : nouvelId(), date: r.date, sacs });
  }
  let consignes = null;
  if (!Array.isArray(json) && json?.consignes !== undefined) {
    if (!Array.isArray(json.consignes)) throw new Error('Les plages du thermostat de cette sauvegarde sont illisibles.');
    consignes = [];
    for (const c of json.consignes) {
      const plage = {
        id: typeof c?.id === 'string' && c.id ? c.id : nouvelId(),
        debut: c?.debut,
        fin: c?.fin,
        consigne: Number(c?.consigne),
      };
      if (verifierPlage(consignes, plage)) throw new Error(`Plage de thermostat invalide dans la sauvegarde : ${JSON.stringify(c)}`);
      consignes.push(plage);
    }
  }
  return { remplissages: [...parDate.values()], consignes };
}

async function importer(fichier) {
  try {
    const { remplissages: liste, consignes } = lireSauvegarde(await fichier.text());
    const ok = confirm(
      `Remplacer tes ${etat.remplissages.length} remplissage(s) actuels par les ${liste.length} de la sauvegarde${
        consignes ? `, et tes plages de thermostat par ses ${consignes.length}` : ''
      } ?`,
    );
    if (!ok) return;
    etat.remplissages = liste;
    sauverRemplissages();
    if (consignes) {
      etat.consignes = consignes;
      sauverConsignes();
      reinitialiserConsigne();
    }
    reinitialiserFormulaire();
    afficherMessage(`${liste.length} remplissage(s)${consignes ? ` et ${consignes.length} plage(s) de thermostat` : ''} restauré(s).`, 'succes');
    rendre();
    actualiserMeteo();
  } catch (e) {
    afficherMessage(e.message, 'erreur');
  }
}

// --- Démarrage ------------------------------------------------------------

function demarrer() {
  $('version').textContent = `Version ${VERSION}.`;
  $('date').max = jourLocal();
  reinitialiserFormulaire();

  $('formulaire').addEventListener('submit', enregistrer);
  $('bouton-annuler').addEventListener('click', () => {
    reinitialiserFormulaire();
    afficherMessage('');
  });
  $('sacs').addEventListener('input', majAideKg);
  document.querySelectorAll('[data-delta]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = Number($('sacs').value) || 0;
      $('sacs').value = Math.max(1, v + Number(b.dataset.delta));
      majAideKg();
    }),
  );
  $('corps-periodes').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (b?.dataset.modifier) commencerEdition(b.dataset.modifier);
  });
  $('bouton-supprimer').addEventListener('click', () => supprimer(etat.enEdition));

  reinitialiserConsigne();
  $('formulaire-consigne').addEventListener('submit', enregistrerConsigne);
  $('bouton-consigne-annuler').addEventListener('click', () => {
    reinitialiserConsigne();
    afficherMessageConsigne('');
  });
  $('bouton-consigne-supprimer').addEventListener('click', supprimerConsigne);
  document.querySelectorAll('[data-delta-consigne]').forEach((b) =>
    b.addEventListener('click', () => {
      const v = Number($('consigne-valeur').value) || CONSIGNE_ABSENCE_PAR_DEFAUT;
      $('consigne-valeur').value = Math.min(25, Math.max(5, v + Number(b.dataset.deltaConsigne)));
    }),
  );
  $('consigne-debut').addEventListener('change', () => {
    // Fin proposée le lendemain à la même heure, si rien n'est encore saisi.
    const d = $('consigne-debut').value;
    if (!$('consigne-fin').value && estDateHeureValide(d)) {
      const lendemain = new Date(Date.parse(`${d.slice(0, 10)}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      $('consigne-fin').value = `${lendemain}${d.slice(10)}`;
    }
  });
  $('liste-consignes').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (b?.dataset.consigne) commencerEditionConsigne(b.dataset.consigne);
  });
  $('bouton-meteo').addEventListener('click', () => actualiserMeteo({ manuel: true }));
  $('bouton-export-json').addEventListener('click', exporterJson);
  $('bouton-export-csv').addEventListener('click', exporterCsv);
  $('bouton-import').addEventListener('click', () => $('fichier-import').click());
  $('fichier-import').addEventListener('change', (ev) => {
    const f = ev.target.files?.[0];
    if (f) importer(f);
    ev.target.value = '';
  });
  window.addEventListener('online', () => actualiserMeteo());

  let attente;
  let largeur = window.innerWidth;
  window.addEventListener('resize', () => {
    if (window.innerWidth === largeur) return; // ignore la barre d'adresse mobile qui se replie
    largeur = window.innerWidth;
    clearTimeout(attente);
    attente = setTimeout(rendre, 150);
  });

  rendre();
  actualiserMeteo();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

if (typeof document !== 'undefined') demarrer();
