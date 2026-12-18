// Graphiques en SVG, sans bibliothèque. Les couleurs viennent des classes CSS
// (variables --series-*), ce qui gère le mode sombre en un seul endroit.

import { ajouterJours, joursEntre, tMoyJour, consigneDuJour, CONSIGNE_DEFAUT } from './calc.js';
import { fmt, fmtDate, fmtDateCourte } from './format.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** Graduations « rondes » couvrant [min, max]. */
export function graduations(min, max, cible = 5) {
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const brut = (max - min) / cible;
  const puissance = 10 ** Math.floor(Math.log10(brut));
  const pas = [1, 2, 2.5, 5, 10].map((k) => k * puissance).find((p) => p >= brut);
  const debut = Math.floor(min / pas) * pas;
  const fin = Math.ceil(max / pas) * pas;
  const ticks = [];
  for (let v = debut; v <= fin + pas / 2; v += pas) ticks.push(Math.round(v * 1e6) / 1e6);
  return ticks;
}

function echelle(d0, d1, r0, r1) {
  const k = (r1 - r0) / (d1 - d0 || 1);
  return (v) => r0 + (v - d0) * k;
}

/** Rectangle dont seuls les coins du haut sont arrondis (le bas reste ancré à la ligne de base). */
function barreArrondie(x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h));
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

function creerSvg(largeur, hauteur, titre) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${largeur} ${hauteur}`);
  svg.setAttribute('width', largeur);
  svg.setAttribute('height', hauteur);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', titre);
  return svg;
}

function infobulle(conteneur) {
  let bulle = conteneur.querySelector('.infobulle');
  if (!bulle) {
    bulle = document.createElement('div');
    bulle.className = 'infobulle';
    bulle.hidden = true;
    conteneur.appendChild(bulle);
  }
  return {
    montrer(html, x, y) {
      bulle.innerHTML = html;
      bulle.hidden = false;
      const lb = bulle.offsetWidth;
      const lc = conteneur.clientWidth;
      let gauche = x + 14;
      if (gauche + lb > lc - 4) gauche = Math.max(4, x - lb - 14);
      bulle.style.left = `${gauche}px`;
      bulle.style.top = `${Math.max(4, y - 10)}px`;
    },
    cacher() {
      bulle.hidden = true;
    },
  };
}

/** Repères de mois pour l'axe du temps, espacés selon la place disponible. */
function reperesMois(debut, fin, largeurUtile) {
  const mois = [];
  let a = Number(debut.slice(0, 4));
  let m = Number(debut.slice(5, 7));
  for (;;) {
    m += 1;
    if (m > 12) {
      m = 1;
      a += 1;
    }
    const j = `${a}-${String(m).padStart(2, '0')}-01`;
    if (j > fin) break;
    mois.push(j);
  }
  const maxReperes = Math.max(2, Math.floor(largeurUtile / 56));
  const pas = [1, 2, 3, 6, 12].find((p) => mois.length / p <= maxReperes) ?? 12;
  return mois.filter((j) => (Number(j.slice(5, 7)) - 1) % pas === 0);
}

const NOMS_MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];

/**
 * Chronologie : trois panneaux superposés, même axe du temps, chacun son axe vertical
 * (pas de double axe sur un même tracé).
 * - kg/jour de chaque période (barre aussi large que la période) ;
 * - température moyenne de chaque jour, avec la consigne du thermostat (base des DJU) ;
 * - heures de soleil de chaque jour.
 */
export function dessinerChronologie(conteneur, { periodes, meteo, aujourdhui, consignes = [] }) {
  conteneur.querySelector('svg')?.remove();
  const conso = periodes.filter((p) => !p.depart);
  if (!periodes.length) return;

  const debut = periodes[0].date;
  const fin = aujourdhui > periodes[periodes.length - 1].date ? aujourdhui : periodes[periodes.length - 1].date;
  const totalJours = Math.max(1, joursEntre(debut, fin));

  const L = Math.max(300, conteneur.clientWidth);
  const marge = { g: 44, d: 12 };
  const p1 = { haut: 26, h: 150 };
  const p2 = { haut: p1.haut + p1.h + 44, h: 130 };
  const p3 = { haut: p2.haut + p2.h + 44, h: 80 };
  const H = p3.haut + p3.h + 28;
  const largeurUtile = L - marge.g - marge.d;
  const xJour = (j) => marge.g + (joursEntre(debut, j) / totalJours) * largeurUtile;

  const svg = creerSvg(L, H, 'Consommation par période, température et ensoleillement journaliers dans le temps');
  let html = '';

  // Grille verticale des mois, commune aux deux panneaux
  // Peu de mois couverts : on date simplement le début et la fin.
  const mois = reperesMois(debut, fin, largeurUtile);
  const reperes = mois.length >= 2 ? mois : [debut, fin];
  for (const j of reperes) {
    const x = xJour(j);
    const m = Number(j.slice(5, 7));
    let libelle = m === 1 ? j.slice(0, 4) : NOMS_MOIS[m - 1];
    if (reperes !== mois) libelle = `${Number(j.slice(8))} ${NOMS_MOIS[m - 1]}`;
    const ancre = reperes !== mois ? (j === debut ? 'start' : 'end') : 'middle';
    html += `<line class="grille" x1="${x}" x2="${x}" y1="${p1.haut}" y2="${p3.haut + p3.h}"/>`;
    html += `<text class="axe" x="${x}" y="${p3.haut + p3.h + 18}" text-anchor="${ancre}">${libelle}</text>`;
  }

  // Panneau 1 : kg/jour
  const maxKg = Math.max(1, ...conso.map((p) => p.kgParJour));
  const ticks1 = graduations(0, maxKg * 1.05, 4);
  const y1 = echelle(0, ticks1[ticks1.length - 1], p1.haut + p1.h, p1.haut);
  html += `<text class="titre-panneau" x="${marge.g}" y="${p1.haut - 10}">Consommation (kg/jour)</text>`;
  for (const t of ticks1) {
    html += `<line class="grille" x1="${marge.g}" x2="${L - marge.d}" y1="${y1(t)}" y2="${y1(t)}"/>`;
    html += `<text class="axe" x="${marge.g - 6}" y="${y1(t) + 4}" text-anchor="end">${fmt(t, 1)}</text>`;
  }
  for (const p of conso) {
    const x0 = xJour(p.debut) + 1;
    const x1 = xJour(p.date) - 1;
    const w = Math.max(1.5, x1 - x0);
    const y = y1(p.kgParJour);
    html += `<path class="barre" d="${barreArrondie(x0, y, w, p1.haut + p1.h - y, 4)}"/>`;
  }
  html += `<line class="ligne-base" x1="${marge.g}" x2="${L - marge.d}" y1="${p1.haut + p1.h}" y2="${p1.haut + p1.h}"/>`;
  const dernier = periodes[periodes.length - 1].date;
  if (dernier < fin) {
    const x = xJour(dernier);
    html += `<rect class="en-cours" x="${x}" y="${p1.haut}" width="${xJour(fin) - x}" height="${p1.h}"/>`;
    if (xJour(fin) - x > 50) {
      html += `<text class="axe" x="${(x + xJour(fin)) / 2}" y="${p1.haut + p1.h - 8}" text-anchor="middle">en cours</text>`;
    }
  }

  // Panneau 2 : température moyenne du jour
  const temps = [];
  for (let j = debut; j < fin; j = ajouterJours(j, 1)) {
    if (meteo[j]) temps.push(tMoyJour(meteo[j]));
  }
  const consigneJour = new Map();
  for (let j = debut; j < fin; j = ajouterJours(j, 1)) consigneJour.set(j, consigneDuJour(consignes, j));
  const tMin = Math.min(0, ...temps);
  const tMax = Math.max(...consigneJour.values(), CONSIGNE_DEFAUT) + 2;
  const tMaxAxe = Math.max(tMax, ...temps);
  const ticks2 = graduations(tMin, tMaxAxe, 4);
  const y2 = echelle(ticks2[0], ticks2[ticks2.length - 1], p2.haut + p2.h, p2.haut);
  html += `<text class="titre-panneau" x="${marge.g}" y="${p2.haut - 10}">Température moyenne du jour (°C)</text>`;
  for (const t of ticks2) {
    html += `<line class="grille${t === 0 ? ' zero' : ''}" x1="${marge.g}" x2="${L - marge.d}" y1="${y2(t)}" y2="${y2(t)}"/>`;
    html += `<text class="axe" x="${marge.g - 6}" y="${y2(t) + 4}" text-anchor="end">${fmt(t, 1)}</text>`;
  }
  // Consigne du thermostat, en escalier jour par jour : l'écart avec la courbe, ce sont les DJU.
  let escalier = '';
  let precedente = null;
  for (const [j, c] of consigneJour) {
    const yc = y2(c).toFixed(1);
    escalier += precedente === null ? `M${xJour(j).toFixed(1)},${yc}` : c !== precedente ? `V${yc}` : '';
    escalier += `H${xJour(ajouterJours(j, 1)).toFixed(1)}`;
    precedente = c;
  }
  if (escalier) html += `<path class="base-dju" d="${escalier}"/>`;
  const demiJour = largeurUtile / totalJours / 2;
  let d = '';
  let enTrait = false;
  for (let j = debut; j < fin; j = ajouterJours(j, 1)) {
    const m = meteo[j];
    if (!m) {
      enTrait = false;
      continue;
    }
    d += `${enTrait ? 'L' : 'M'}${(xJour(j) + demiJour).toFixed(1)},${y2(tMoyJour(m)).toFixed(1)}`;
    enTrait = true;
  }
  if (d) html += `<path class="courbe-temp" d="${d}"/>`;
  else html += `<text class="axe" x="${marge.g + largeurUtile / 2}" y="${p2.haut + p2.h / 2}" text-anchor="middle">Pas encore de données météo</text>`;
  const consigneFin = precedente ?? CONSIGNE_DEFAUT;
  html += `<text class="axe etiquette" x="${L - marge.d}" y="${y2(Math.max(consigneFin, CONSIGNE_DEFAUT)) - 5}" text-anchor="end">consigne du thermostat</text>`;

  // Panneau 3 : heures de soleil du jour (aire, plus lisible que des barres d'un pixel)
  let maxSoleil = 0;
  for (let j = debut; j < fin; j = ajouterJours(j, 1)) {
    if (typeof meteo[j]?.soleil === 'number') maxSoleil = Math.max(maxSoleil, meteo[j].soleil);
  }
  const ticks3 = graduations(0, Math.max(4, maxSoleil), 2);
  const y3 = echelle(0, ticks3[ticks3.length - 1], p3.haut + p3.h, p3.haut);
  html += `<text class="titre-panneau" x="${marge.g}" y="${p3.haut - 10}">Ensoleillement du jour (h)</text>`;
  for (const t of ticks3) {
    html += `<line class="grille" x1="${marge.g}" x2="${L - marge.d}" y1="${y3(t)}" y2="${y3(t)}"/>`;
    html += `<text class="axe" x="${marge.g - 6}" y="${y3(t) + 4}" text-anchor="end">${fmt(t, 1)}</text>`;
  }
  const base3 = (p3.haut + p3.h).toFixed(1);
  let aire = '';
  let trait = '';
  let morceau = [];
  const fermer = () => {
    if (!morceau.length) return;
    const pts = morceau.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`);
    trait += `M${pts.join('L')}`;
    aire += `M${morceau[0][0].toFixed(1)},${base3}L${pts.join('L')}L${morceau[morceau.length - 1][0].toFixed(1)},${base3}Z`;
    morceau = [];
  };
  for (let j = debut; j < fin; j = ajouterJours(j, 1)) {
    const v = meteo[j]?.soleil;
    if (typeof v !== 'number') {
      fermer();
      continue;
    }
    morceau.push([xJour(j) + demiJour, y3(v)]);
  }
  fermer();
  if (trait) html += `<path class="aire-soleil" d="${aire}"/><path class="courbe-soleil" d="${trait}"/>`;
  else html += `<text class="axe" x="${marge.g + largeurUtile / 2}" y="${p3.haut + p3.h / 2}" text-anchor="middle">Pas encore de données d'ensoleillement</text>`;
  html += `<line class="ligne-base" x1="${marge.g}" x2="${L - marge.d}" y1="${base3}" y2="${base3}"/>`;

  // Réticule et zone de survol
  html += `<line class="reticule" x1="0" x2="0" y1="${p1.haut}" y2="${p3.haut + p3.h}" visibility="hidden"/>`;
  html += `<rect class="zone-survol" x="${marge.g}" y="${p1.haut}" width="${largeurUtile}" height="${p3.haut + p3.h - p1.haut}"/>`;
  svg.innerHTML = html;
  conteneur.prepend(svg);

  const bulle = infobulle(conteneur);
  const reticule = svg.querySelector('.reticule');
  const zone = svg.querySelector('.zone-survol');
  const survoler = (ev) => {
    const r = svg.getBoundingClientRect();
    const x = ((ev.clientX - r.left) / r.width) * L;
    const n = Math.min(totalJours - 1, Math.max(0, Math.floor(((x - marge.g) / largeurUtile) * totalJours)));
    const jour = ajouterJours(debut, n);
    const m = meteo[jour];
    const periode = conso.find((p) => p.debut <= jour && jour < p.date);
    const xc = xJour(jour) + demiJour;
    reticule.setAttribute('x1', xc);
    reticule.setAttribute('x2', xc);
    reticule.setAttribute('visibility', 'visible');
    let h = `<strong>${fmtDate(jour)}</strong>`;
    h += m
      ? `<div>${fmt(tMoyJour(m), 1)} °C en moyenne <span class="discret">(min ${fmt(m.tmin, 1)}, max ${fmt(m.tmax, 1)})</span></div>`
      : '<div class="discret">pas de météo pour ce jour</div>';
    if (typeof m?.soleil === 'number') h += `<div>${fmt(m.soleil, 1)} h de soleil</div>`;
    const cj = consigneJour.get(jour);
    if (cj !== undefined && Math.abs(cj - CONSIGNE_DEFAUT) >= 0.05) h += `<div>Thermostat : ${fmt(cj, 1)} °C en moyenne ce jour</div>`;
    if (periode) {
      h += `<div class="sep">Du ${fmtDateCourte(periode.debut)} au ${fmtDateCourte(periode.date)} : <strong>${fmt(periode.kgParJour, 1)} kg/jour</strong>`;
      if (periode.soleil !== null) h += `<br><span class="discret">${fmt(periode.tMoy, 1)} °C et ${fmt(periode.soleil, 1)} h de soleil par jour en moyenne</span>`;
      if (periode.consigneModifiee) h += `<br><span class="discret">thermostat à ${fmt(periode.consigne, 1)} °C en moyenne</span>`;
      h += '</div>';
    } else if (jour >= dernier) {
      h += '<div class="sep discret">Période en cours</div>';
    }
    bulle.montrer(h, ev.clientX - conteneur.getBoundingClientRect().left, ev.clientY - conteneur.getBoundingClientRect().top);
  };
  zone.addEventListener('pointermove', survoler);
  zone.addEventListener('pointerdown', survoler);
  zone.addEventListener('pointerleave', () => {
    reticule.setAttribute('visibility', 'hidden');
    bulle.cacher();
  });
}

/** Nuage : un point par période, kg/jour selon la température moyenne, avec droite de tendance. */
export function dessinerNuage(conteneur, { points, regression }) {
  conteneur.querySelector('svg')?.remove();
  if (!points.length) return;

  const L = Math.max(300, conteneur.clientWidth);
  const H = 300;
  const m = { g: 44, d: 14, h: 26, b: 44 };
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const ticksX = graduations(Math.min(...xs) - 1, Math.max(...xs) + 1, Math.max(3, Math.floor((L - m.g) / 70)));
  const ticksY = graduations(0, Math.max(...ys) * 1.1, 4);
  const x = echelle(ticksX[0], ticksX[ticksX.length - 1], m.g, L - m.d);
  const y = echelle(0, ticksY[ticksY.length - 1], H - m.b, m.h);

  const svg = creerSvg(L, H, 'Consommation par jour selon la température moyenne de la période');
  let html = `<text class="titre-panneau" x="${m.g}" y="${m.h - 12}">kg/jour</text>`;
  for (const t of ticksY) {
    html += `<line class="grille" x1="${m.g}" x2="${L - m.d}" y1="${y(t)}" y2="${y(t)}"/>`;
    html += `<text class="axe" x="${m.g - 6}" y="${y(t) + 4}" text-anchor="end">${fmt(t, 1)}</text>`;
  }
  for (const t of ticksX) {
    html += `<line class="grille${t === 0 ? ' zero' : ''}" x1="${x(t)}" x2="${x(t)}" y1="${m.h}" y2="${H - m.b}"/>`;
    html += `<text class="axe" x="${x(t)}" y="${H - m.b + 18}" text-anchor="middle">${fmt(t, 1)}</text>`;
  }
  html += `<text class="axe" x="${(m.g + L - m.d) / 2}" y="${H - 6}" text-anchor="middle">Température moyenne de la période (°C)</text>`;
  html += `<line class="ligne-base" x1="${m.g}" x2="${L - m.d}" y1="${H - m.b}" y2="${H - m.b}"/>`;

  if (regression && regression.n >= 3) {
    const xa = ticksX[0];
    const xb = ticksX[ticksX.length - 1];
    // On coupe la droite là où elle sortirait du cadre (sous zéro, au-dessus du max).
    const yMax = ticksY[ticksY.length - 1];
    const borne = (v) => (regression.pente === 0 ? v : Math.min(xb, Math.max(xa, v)));
    const xPourY = (v) => (v - regression.ordonnee) / regression.pente;
    let u = xa;
    let v = xb;
    if (regression.pente !== 0) {
      const lim = [xPourY(0), xPourY(yMax)].sort((p, q) => p - q);
      u = borne(Math.max(xa, lim[0]));
      v = borne(Math.min(xb, lim[1]));
    }
    const f = (t) => regression.pente * t + regression.ordonnee;
    if (v > u) html += `<line class="tendance" x1="${x(u)}" y1="${y(f(u))}" x2="${x(v)}" y2="${y(f(v))}"/>`;
  }
  points.forEach((p, i) => {
    html += `<circle class="point${p.consigneModifiee ? ' creux' : ''}" data-i="${i}" cx="${x(p.x)}" cy="${y(p.y)}" r="5"/>`;
  });
  html += `<rect class="zone-survol" x="${m.g}" y="${m.h}" width="${L - m.g - m.d}" height="${H - m.h - m.b}"/>`;
  svg.innerHTML = html;
  conteneur.prepend(svg);

  const bulle = infobulle(conteneur);
  const cercles = [...svg.querySelectorAll('.point')];
  const zone = svg.querySelector('.zone-survol');
  const survoler = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * L;
    const py = ((ev.clientY - r.top) / r.height) * H;
    let meilleur = -1;
    let dist = 30 ** 2;
    points.forEach((p, i) => {
      const dd = (x(p.x) - px) ** 2 + (y(p.y) - py) ** 2;
      if (dd < dist) {
        dist = dd;
        meilleur = i;
      }
    });
    cercles.forEach((c, i) => c.classList.toggle('actif', i === meilleur));
    if (meilleur < 0) return bulle.cacher();
    const { periode } = points[meilleur];
    const cr = conteneur.getBoundingClientRect();
    bulle.montrer(
      `<strong>Du ${fmtDateCourte(periode.debut)} au ${fmtDateCourte(periode.date)}</strong>` +
        `<div>${fmt(periode.kgParJour, 1)} kg/jour à ${fmt(periode.tMoy, 1)} °C</div>` +
        (periode.soleil !== null ? `<div>${fmt(periode.soleil, 1)} h de soleil par jour</div>` : '') +
        (periode.consigneModifiee ? `<div>thermostat à ${fmt(periode.consigne, 1)} °C en moyenne (hors tendance)</div>` : '') +
        `<div class="discret">${fmt(periode.sacs)} sac${periode.sacs > 1 ? 's' : ''} en ${periode.jours} jours</div>`,
      (x(points[meilleur].x) / L) * r.width + r.left - cr.left,
      (y(points[meilleur].y) / H) * r.height + r.top - cr.top,
    );
  };
  zone.addEventListener('pointermove', survoler);
  zone.addEventListener('pointerdown', survoler);
  zone.addEventListener('pointerleave', () => {
    cercles.forEach((c) => c.classList.remove('actif'));
    bulle.cacher();
  });
}

export { esc };
