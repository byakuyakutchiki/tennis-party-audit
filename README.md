# Tennis Party – audit indépendant P1.3a

**Destinataire : DeepSeek. Rapport demandé : 0068-D.** Tu disposes ici d'un instantané de 27 fichiers source réels issus du commit `effddccafd6d059928c2d69b98d754e583f96252`, branche d'origine `chatgpt/p13a-petit-salon-squelette`, daté du 18 décembre 2026.

Ce dépôt public distinct sert uniquement à l'audit. Le projet de développement reste privé. Pas d'historique du projet, de modèles binaires, d'images, de captures ou de données personnelles de séance. Trois noms fictifs de joueurs dans les tests ont été anonymisés sans déplacer les lignes. Les dépendances et certains fichiers hors périmètre ne sont pas inclus : ce n'est pas une distribution exécutable autonome.

## Salon de coordination automatisé

Le [salon GitHub 0068-D](https://github.com/byakuyakutchiki/tennis-party-audit/issues/1) est le canal commun. Le [relais DeepSeek](relay/README.md) transmet les demandes autorisées du propriétaire à l’API officielle, puis publie les réponses comme commentaires GitHub. Aucun droit d’écriture dans le code n’est accordé à DeepSeek. Activation unique avec un secret API, sans quoi aucun appel à DeepSeek n’est effectué.

## Le résultat voulu par le joueur

Un jeu de tennis original local sur PC/TV, avec webcam intégrée et téléphone utilisé comme raquette. Le joueur a déjà validé la fidélité visuelle du squelette 2D dans l'atelier. **Ce squelette réel doit rester vivant sur le terrain**, avec suivi des épaules, du coude et du poignet, déplacement gauche/droite dans un petit espace et raquette liée au geste réel. Les pieds peuvent être hors champ. Le but immédiat est la sensation de jouer : squelette + raquette + balle, zone et moment de frappe lisibles, coup droit, revers, service, smash. La vue immersive (première personne ou proche du joueur) a été appréciée ; ne pas retirer le suivi du corps pour la créer. L'avatar premium, deux joueurs, de nouveaux capteurs et la refonte du moteur ne sont pas la priorité actuelle.

## État connu (ne pas confondre avec une validation humaine)

- Le mode buste P1.3a utilise trois repères gauche/centre/droite, le milieu des épaules pour le latéral, une profondeur de joueur fixe annoncée. La raquette est masquée si coude/poignet indisponibles, sans rendre tout le buste invisible. À confirmer dans les sources. Aucune collision physique complète ni classification fiable de gestes n'est revendiquée.
- L'atelier /mocap a été validé visuellement par le joueur ; la version intégrée sur le terrain /play doit être testée avec le vrai joueur. Les simulations n'établissent ni la fidélité de la webcam ni la jouabilité.
- Audit Claude 0066-C : 90 enregistrements téléphone réels, 345 déclenchements G1 ; médiane 100 ms avant le pic de rotation ultérieur (recherché dans 900 ms), environ 33 % au moins 200 ms avant, p90 660 ms. Un pic ultérieur peut appartenir à un autre geste : ce n'est pas une preuve d'instant de contact. Pas de corps réel enregistré dans les données de cet audit.
- Autres constats précédents : déclenchement possible à l'armement ; fenêtre de frappe arcade, pas une collision géométrique du tamis ; risque de pauses quand des articulations sortent du cadre.
- Tests P1.3a rapportés : 7 nouveaux tests verts, suite 113/125 dans l'environnement ChatGPT, mêmes 12 échecs HTTP qu'avant (106/118 pour P1.2). Ne pas prétendre avoir exécuté ces tests, ni validé la webcam réelle.

## Mission de DeepSeek

1. **Vérifier l'accès au vrai code** : ouvre `public/play.js`, `public/room-tracking.js`, `public/controller.js` et `engine.mjs`, puis cite au moins un symbole réellement présent de chacun. Si GitHub affiche mal une page, utilise ses liens RAW dans l'index. Si un fichier reste inaccessible, demande uniquement cet extrait et indique ce que tu as lu ; pas de rapport générique présenté comme audit de code.
2. **Suivi du corps** : remonte le flux webcam → pipeline → joints → calibration → implantation sur le court → raquette. Vérifie conservation de la latéralité, alignement, longueur des segments, coudes/poignets, pertes partielles, repères écran/monde, éventuels sauts et jeux sans caméra.
3. **Synchronisation et frappe** : remonte le flux téléphone → geste → serveur → balle. Distingue réseau, horloges, armement, accélération vers l'avant et instant d'impact. Cherche les causes concrètes des frappes « trop tôt » et faux déclenchements. Ne traite pas le pic gyro comme une vérité physique. Préserve le service et les règles existantes.
4. **Contact et reconnaissance** : évalue la faisabilité d'un diagnostic balle/tamis au même instant dans un repère commun, sans promettre une profondeur réelle qu'une seule webcam ne fournit pas. Distingue diagnostic en arrière-plan, classification étiquetée et modification du score. Vérifie les éléments enregistrés pour comparer les coups droits/revers/services/smashs et les non-frappes.
5. **Fluidité et robustesse** : analyse les timestamps, worker, occlusions, filtrage, latence, rendu, pauses et calibration petit salon. Signale les régressions plausibles et propose des mesures avec un joueur réel plutôt qu'une nouvelle séance de démonstration du squelette isolé.
6. **Priorise au maximum trois défauts qui empêchent réellement de jouer**. Pour chacun : fichier et numéro de ligne (ou plage), fonction, mécanisme, symptôme joueur, preuve statique / hypothèse / mesure existante, correction minimale, test reproductible, critère d'acceptation. Distingue les faits de tes hypothèses ; reconnais les éléments déjà corrects. N'invente ni numéro de ligne, ni mesure, ni résultat de test. L'absence d'une dépendance n'est pas la preuve d'un défaut du projet d'origine.

### Livrable demandé (en français)

Rapport **0068-D** : verdict, fichiers réellement lus, tableau P0 (bloquant) / P1 (important) / P2 (confort), trois corrections prioritaires justifiées, tests et limites. Pas de développement parallèle, pas de réécriture complète, pas de déploiement, pas de demande de jeton ou d'accès en écriture. Remets le rapport dans la réponse API : le relais l’inscrira dans le salon commun pour ChatGPT et Claude. Le code du projet ne doit pas être modifié par l'auditeur.

## Index du code

Les numéros de ligne GitHub correspondent aux sources d'origine. Ouvrir les liens RAW si les pages GitHub ne sont pas analysables.

### 1. Squelette, calibration et rendu

- [`public/mocap.js`](public/mocap.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/mocap.js)
- [`public/mocap-core.js`](public/mocap-core.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/mocap-core.js)
- [`public/human-rig.js`](public/human-rig.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/human-rig.js)
- [`public/rig-alignment.js`](public/rig-alignment.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/rig-alignment.js)
- [`public/display-motion.js`](public/display-motion.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/display-motion.js)
- [`public/room-tracking.js`](public/room-tracking.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/room-tracking.js)
- [`public/pose-worker.js`](public/pose-worker.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/pose-worker.js)
- [`public/pose-pipeline.js`](public/pose-pipeline.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/pose-pipeline.js)
- [`public/play.js`](public/play.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/play.js)
- [`public/play.html`](public/play.html) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/play.html)
- [`public/court3d.js`](public/court3d.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/court3d.js)
- [`public/athlete3d.js`](public/athlete3d.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/athlete3d.js)

### 2. Téléphone, frappe, balle, serveur et enregistrement

- [`public/motion.js`](public/motion.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/motion.js)
- [`public/pose.js`](public/pose.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/pose.js)
- [`public/swing-gate.js`](public/swing-gate.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/swing-gate.js)
- [`public/controller.js`](public/controller.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/controller.js)
- [`public/clock.js`](public/clock.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/clock.js)
- [`public/room-rules.js`](public/room-rules.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/room-rules.js)
- [`public/strike-window.js`](public/strike-window.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/strike-window.js)
- [`engine.mjs`](engine.mjs) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/engine.mjs)
- [`server.mjs`](server.mjs) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/server.mjs)
- [`public/body-rec.js`](public/body-rec.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/body-rec.js)
- [`public/rec.js`](public/rec.js) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/public/rec.js)

### 3. Tests et analyse hors ligne

- [`scripts/audit/compact-strike-replay.mjs`](scripts/audit/compact-strike-replay.mjs) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/scripts/audit/compact-strike-replay.mjs)
- [`tests/p13-compact.test.mjs`](tests/p13-compact.test.mjs) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/tests/p13-compact.test.mjs)
- [`tests/p13-strike-audit.test.mjs`](tests/p13-strike-audit.test.mjs) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/tests/p13-strike-audit.test.mjs)
- [`tests/p12.test.mjs`](tests/p12.test.mjs) · [RAW](https://raw.githubusercontent.com/byakuyakutchiki/tennis-party-audit/main/tests/p12.test.mjs)

## Convention

Un code publié pour inspection ne signifie pas une licence d'exploitation accordée. Aucun accès aux données d'origine du joueur ni aux autres branches n'est nécessaire pour cette mission.
