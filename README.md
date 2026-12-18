# Suivi pellets

Une petite application web pour suivre la consommation de pellets d'une chaudière, à chaque
remplissage de la cuve, et la mettre en regard de la météo de **Neuilly-Crimolois**
(température et ensoleillement) et du **réglage du thermostat**.

## Le principe

La cuve est remplie **à ras** à chaque fois : les sacs (de 15 kg) versés à un remplissage
correspondent donc exactement à ce qui a brûlé depuis le remplissage précédent. Le tout premier
remplissage saisi sert de point de départ.

Pour chaque période entre deux remplissages, l'application calcule :

| Mesure | Calcul |
|---|---|
| **kg/jour** | sacs × 15 kg ÷ nombre de jours |
| **T moy** | moyenne de (min + max) / 2 de chaque jour, d'après [Open-Meteo](https://open-meteo.com/) |
| **Thermostat** | 18 °C par défaut ; on ne saisit que les plages d'exception (absence à 15 °C, soirée à 20 °C…), à l'heure près |
| **DJU** | somme, jour par jour, de la consigne du thermostat − T moyenne (0 s'il fait plus chaud dehors) : à 18 °C ce sont les DJU officiels |
| **kg/DJU** | consommation corrigée de la météo : comparable d'un hiver à l'autre |
| **Soleil** | heures de soleil par jour en moyenne (et rayonnement solaire en MJ/m², pour le calcul) |

Elle affiche aussi :

- l'**effet du soleil, à froid égal** : « une période lumineuse consomme X kg/jour de moins qu'une
  période grise ». En hiver, les jours ensoleillés sont souvent les plus froids : l'application
  ajuste donc ensemble kg/jour ≈ a + b × DJU/jour + c × rayonnement/jour, sur les seules périodes de
  chauffe (moyenne ≤ 10 °C). L'effet n'est annoncé qu'à partir de 10 de ces périodes, et seulement
  s'il dépasse deux erreurs types ;
- une **estimation de ce qui a brûlé depuis le dernier plein** (modèle froid + soleil quand l'effet
  est mesuré, sinon DJU écoulés × kg/DJU moyen) ;
- une **chronologie** : consommation par période, température et ensoleillement du jour, sur le
  même axe du temps ;
- un **nuage de points** kg/jour selon la température, avec sa droite de tendance (« chaque degré
  de moins coûte X kg/jour ») ; les périodes où le thermostat s'écarte de 18 °C y sont des points
  creux, tenus hors de la tendance ;
- un **bilan par saison de chauffe** (1er juillet → 30 juin).

## Vie privée

Aucun compte, aucun serveur : les saisies restent dans le `localStorage` du navigateur. Seules les
requêtes météo sortent de l'appareil, vers Open-Meteo, et ne contiennent que les coordonnées de la
commune et des dates. Les boutons **Sauvegarder (JSON)** / **Restaurer** permettent de garder une
copie ou de changer d'appareil ; **Exporter pour tableur (CSV)** produit un fichier lisible par
Excel ou LibreOffice (séparateur `;`, virgule décimale).

## Développer

Aucune dépendance, aucune compilation : HTML, CSS et modules JavaScript.

```sh
npm run serve   # http://localhost:8080 (python3 -m http.server)
npm test        # tests des calculs, de la météo et de la saisie (node --test, Node ≥ 20)
```

| Fichier | Rôle |
|---|---|
| `js/calc.js` | calculs purs : périodes, DJU, régressions, effet du soleil, saisons, estimation |
| `js/meteo.js` | récupération et mise en cache de la météo (archive Open-Meteo, prévision en secours) |
| `js/charts.js` | graphiques SVG faits main, avec infobulles |
| `js/app.js` | interface, stockage, sauvegarde/restauration |
| `sw.js`, `manifest.webmanifest` | application installable et utilisable hors ligne |

Le lieu se change dans `js/meteo.js` (`LIEU`), le poids d'un sac et la base des DJU dans
`js/calc.js`.

Météo : [Open-Meteo.com](https://open-meteo.com/), sous licence CC BY 4.0.
