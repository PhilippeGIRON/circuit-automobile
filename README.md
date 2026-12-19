# Circuit automobile

Course de F1 autonome sur le circuit de Monaco, observée de façon subjective depuis la voiture. On ne conduit pas : on « programme » la voiture par des réglages.

## Lancer

Double-clic sur « Lancer Circuit automobile » (dans `02-PROJETS`), ou `lancer.bat`. Une fenêtre s'ouvre ; la fermer arrête l'application. Le raccourci se refait avec `raccourci/creer-raccourci.ps1`.

## Ce que fait l'étape 1

- Une voiture, sur le tracé de Monaco relevé sur les routes (IGN BD TOPO, environ 3 080 m, virages nommés, tunnel, dénivelé du LiDAR), dans un décor réel : terrain LiDAR HD et immeubles gris à l'emprise et à la hauteur réelles. Vue du cockpit ou de derrière.
- Le décor est fabriqué par `python circuit/relever_monaco.py` à partir des données de l'application Carte Menton (`../carte-menton/donnees`, lues seulement). La chicane du port est ajoutée à la main (décalage de l'axe de 9 m sur 58 m après la sortie du tunnel, réglable en tête du script) ; pas de largeurs réelles de piste (10,5 m),  façades, arbres ni bateaux.
- Le pilote automatique ne voit que ses capteurs : positions relatives des bords de piste devant la voiture, voitures devant et derrière, vitesse, usure et température des freins.
- Réglages (onglet « Réglages de la voiture ») : asservissement de la colonne de direction, vitesse, trajectoire, freinage, pneus et arrêts aux stands, tactique, capteurs. « Enregistrer » les applique tout de suite à la course en cours.
- Résultats : temps par tour et par secteur, vitesse maximale, vitesse moyenne, usure des pneus et des freins, température des freins, contacts, courbe de vitesse du tour, plan, vue des capteurs.
- Touches : espace = pause, C = changer de vue.

## Casque VR (étape 2)

Bouton « Casque VR… » / « Entrer en VR ». Casque autonome (Quest) : ouvrir dans son navigateur l'adresse `https://<adresse du PC>:5073/` affichée dans l'onglet « À propos » (accepter l'avertissement de certificat une fois) ; casque relié au PC : `http://localhost:5072/` dans Chrome. Dans le casque : volant qui tourne avec la direction, afficheur (vitesse, rapport, tour, usure), gâchette = pause. Ambiance sonore (`static/js/son.js`, Web Audio, sans fichier son) : moteur V6 dont la hauteur suit le régime, turbo, coupure au passage des rapports, claquements en lâchant les gaz, vent et roulement selon la vitesse, crissement des pneus en virage, freins, choc contre un mur, réverbération dans le tunnel. Elle démarre en entrant en VR ; bouton « Son » pour l'avoir aussi sur l'écran du PC. L'application doit tourner sur le PC. Écrit mais pas encore essayé avec un vrai casque.

## À venir

Plusieurs voitures, chacune avec ses réglages.

## Essais sans écran

`node essais/essai_moteur.mjs 5` (5 tours) ; `node essais/essai_moteur.mjs 12 arret_usure=18` (réglage modifié).

## Météo : pluie et pneus intermédiaires

Page « Météo » : une pluie réglable (intensité, début, durée, accélération du temps) dépose une pellicule d'eau sur la piste, par cases de 10 m (le tunnel reste sec, les voitures chassent l'eau sur leur trajectoire). Les slicks perdent la moitié de leur adhérence à 0,5 mm d'eau ; les gommes intermédiaires et de pluie évacuent l'eau mais adhèrent moins sur le sec et y surchauffent ; au-delà d'une vitesse critique la gomme flotte (aquaplanage). Le pilote peut voir l'eau, s'arrêter changer de pneus selon la météo (seuils réglables) et revenir aux slicks quand la piste sèche. Rendu : pluie, ciel gris, route sombre et bandeau d'état.

## Voiture de commissaire

Réglage « Voiture de commissaire » (page Perturbations, section Épreuve) : au départ, le pilote doit suivre pendant un tour (ou plusieurs) une voiture de commissaire qui impose l'allure et qu'il ne dépasse pas. À la fin de son dernier tour, elle entre dans la voie des stands, la traverse et se gare après la sortie (elle reste visible) ; la course et le chronomètre démarrent au passage de la ligne suivant. Les pneus et les freins ont alors chauffé pendant le tour de suivi. Sans l'option, départ arrêté sur la grille comme avant.

## Voiture fantôme

Réglage « Voiture fantôme » (page Perturbations, section Épreuve) : une seconde voiture, bleue et transparente, roule en même temps sur le même circuit, sans gêner la première ni être gênée. Elle a ses **propres réglages** : la barre « Réglages de : Voiture 1 | Fantôme » sous les pages d'étude choisit la voiture dont on modifie les pages (les figures et oscilloscopes suivent). L'épreuve (nombre de tours, graine) et les perturbations de la piste sont communes ; « Copier les réglages de l'autre voiture » part d'un jeu pour faire varier un seul réglage. La page Course affiche l'écart en direct (mètres et secondes), le tableau des tours comparés, les profils de vitesse et la position du fantôme sur le plan.

## Étalonnage

`node essais/etalonnage.mjs` compare le modèle à la réalité et mesure ce que le pilote fait de la voiture. Il calcule le **tour théorique** de la voiture (trajectoire de courbure minimale, vitesse limite en chaque point, passes d'accélération et de freinage sur le cercle d'adhérence : une borne, sans pilote), puis fait rouler le pilote.

| Grandeur | Modèle | Réel | Fiabilité du repère |
|---|---|---|---|
| Moyenne d'un tour lancé (tendre) | 166 km/h | 172 km/h (pole 2025 : 1 min 09,954 s sur 3 337 m) | sourcée (formula1.com) |
| Vitesse de pointe | 290 km/h | ≈ 290 km/h | ordre de grandeur |
| Masse à vide | 800 kg | 800 kg | règlement 2025 |
| Freinage maximal | 6,2 g (borne) ; 4,7 g (pilote) | 5 à 6 g | ordre de grandeur |
| Écart entre gommes voisines | 0,7 s/tour | ≈ 0,5 à 0,8 s/tour | ordre de grandeur |
| Durée de vie des pneus (tendre, moyen, dur) | 27, 40, 55 tours | ≈ 25-30, 40, 55-60 tours | ordre de grandeur |

Constats : la voiture est calée à moins de 4 % de la pole réelle (le circuit modélisé fait 3 069 m au lieu de 3 337 m ; la comparaison porte sur la vitesse moyenne). Le pilote automatique fait 130 % du tour théorique (87 s contre 67 s) : c'est sa prudence et son suivi de trajectoire, pas la voiture, qui limitent le temps au tour. Les gommes et leur usure ont été recalées sur ces repères. Les repères « ordre de grandeur » viennent de valeurs courantes citées pour la F1, non vérifiées ici : à remplacer par de la télémétrie si on en dispose.

## Pages d'étude : l'ingénieur de course

L'application est organisée en pages (barre sous l'en-tête) : **Course** (vue de la voiture), puis une page par aspect de la programmation du robot, pensées pour l'enseignement de l'automatique :

| Page | Contenu |
|---|---|
| Plan circuit | plan du circuit : secteurs, 19 virages nommés, tunnel, voie des stands, position de la voiture |
| Système | schéma général : pilote, voiture, trajectoire, perspective, consignes et piste |
| Architecture | schéma-bloc du pilote (cliquable), rôle de l'ingénieur |
| Capteurs | portée, résolution, lissage ; ce que voient les capteurs (vrais bords et bords mesurés), courbure estimée |
| Direction | asservissement du 2e ordre de la colonne (Kp, Kd, vitesse limite, filtre) ; réponse à un échelon, diagramme de Bode, ωn, ζ, dépassement |
| Prédictif | pilote prédictif (MPC) de la direction, seul pilote : prédiction sur horizon glissant, coût, contraintes molles, compensation du retard de commande (estimation du retard, prédicteur de Smith), trajectoire prédite en direct |
| Trajectoire | corde, ouverture, marge ; courbe de réglage et position latérale sur le tour |
| Vitesse | plan de vitesse (adhérence supposée / réelle), estimation de l'adhérence par le pilote (observateur à saturation), régulateur PI, compensation du retard sur les pédales ; réponse à un échelon sur la vraie mécanique, rejet de rafale, plan calculé en direct |
| Mémoire | carnet de piste du pilote : sensations notées case par case dans les virages prononcés (adhérence, vitesse, usures), relues aux tours suivants pour anticiper, y compris l'efficacité du freinage (usure des freins) ; carte des cases et liste des virages en direct |
| Freinage | agressivité du pilote (freinage tardif, 4 à 5 g), distance de freinage prévue / réelle, température des freins, usure des freins |
| Mécanique | réglages de la voiture à quatre roues : répartition du freinage (transfert de charge longitudinal), raideur au roulis (transfert latéral, sensibilité des pneus à la charge, sous-virage / survirage), blocage du différentiel (traction, moment de lacet) ; charge et température de chaque roue en direct |
| Pneus | adhérence selon l'usure et selon la température, température des pneus en direct, usure tour par tour, arrêts |
| Carburant | masse du carburant, consommation par tour, économie, panne sèche |
| Tactique | règles « si… alors… » et leur état |
| Perturbations | nombre de tours, graine, bruit, décalage, retard, pertes de mesure, adhérence (perte, variation, zone glissante), vent, rafales, masse, couple sur la colonne |
| Essais | historique des courses terminées (réglages, résultats) pour comparer ; « Recharger » remet les réglages d'un essai |
| Vocabulaire | les mots de l'automatique utilisés dans les pages |

Les réglages se modifient sur chaque page (curseur ou saisie), les figures de laboratoire se recalculent aussitôt ; **Enregistrer / Annuler** (barre du haut) valent pour toutes les pages et l'enregistrement s'applique à la course en cours. Les perturbations sont tirées avec une graine : mêmes perturbations à chaque essai.

Code : `static/js/pages.js` (pages et figures), `reglages.js` (champs, enregistrement), `trace.js` (courbes, oscilloscopes), `moteur.js` (perturbations, `reponseColonne`, `reponseVitesse`, `Trace`).

## Jouer en ligne (sans installation)

Version en ligne : https://philippegiron.github.io/circuit-automobile/ — le jeu tourne entièrement dans le navigateur (HTTPS, donc utilisable aussi dans le casque VR). Sans serveur, les réglages et l'historique des essais sont gardés dans le navigateur de chacun. Le site est la racine du dépôt (`index.html`, `static/`) publiée par GitHub Pages ; il se met à jour à chaque `push` sur `master`.

## Licence et sources des données

Le code est publié sous licence MIT (fichier `LICENSE`).

- Tracé, terrain et bâtiments de Monaco : dérivés de la **BD TOPO®** et du **LiDAR HD** de l'**IGN**, publiés sous Licence Ouverte (Etalab) ; source : IGN. Les fichiers `static/circuit.json`, `terrain.json`, `terrain.bin` et `batiments.json` en sont des produits dérivés (lissage, rééchantillonnage, chicane ajoutée à la main).
- **Three.js** (`static/vendor/`) : licence MIT, voir `static/vendor/LICENSE`.
- Simulation à but pédagogique : sans lien avec la Formule 1, l'Automobile Club de Monaco ou leurs marques.

Remarques et corrections : ouvrir une « issue » ou une « pull request » sur la page du dépôt.
