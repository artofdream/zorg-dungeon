# Comment jouer à Zorg's Dungeon Maker

Ce guide en français présente les deux versions du jeu : le **Maker web** (`apps/web`) et la **version Godot** (`apps/godot`, qui tourne dans un navigateur, sur un ordinateur ou sur un téléphone Android). Chaque version a ci-dessous une courte vidéo commentée, sous-titrée en français. Les identifiants formels comme [[FR-5]] renvoient à la règle correspondante dans [[GAME_SPEC]]. Si cette page et la spécification ne sont pas d'accord, la spécification gagne. Pour les règles complètes en mots simples, voir le [[PLAYER_GUIDE|guide du joueur]] ; pour une version destinée aux enfants, voir [[LEARN|Apprendre les règles]].

> [!NOTE]
> Les vidéos et les captures sont de vraies parties enregistrées depuis `main` à `63d0d7e`. Le Maker web a été enregistré dans un navigateur, et la version Godot sur la version bureau de Godot 4.7.2, plus un court extrait sur téléphone Android. Le même moteur de règles décide de chaque résultat dans les deux versions ([[NFR-1]]). La voix des vidéos est une synthèse vocale. Les deux jeux affichent leurs boutons en anglais dans ces vidéos (la version Godot est en anglais seulement) ; le texte garde donc les libellés anglais tels qu'ils apparaissent à l'écran. Cette page montre comment jouer ; elle ne promeut rien au statut Live dans [[STATUS_LEDGER]].

## Vidéos

Une vidéo sous-titrée pour chaque version du jeu. Choisis celle à laquelle tu joues. Les sous-titres sont activés par défaut, et tu peux aussi télécharger le MP4 ou le fichier de sous-titres.

::videos web godot

## Le but

Tu construis un donjon avec les salles que te donne un niveau. Ensuite, les héros le traversent tout seuls, un par un ([[FR-26]]). Tu gagnes quand chaque héros est mort et que personne n'est entré dans la salle de Zorg ([[FR-43]]). Tu perds dès qu'un héros entre dans la salle de Zorg (`Z`, que le Maker web appelle la sortie) ([[FR-12]]). Si plus rien ne peut changer, le combat se termine par une impasse.

Chaque niveau a deux phases :

1. **Construction.** Pose toutes les salles sur le plateau pour former un seul donjon relié. Les salles doivent partager un côté entier ; se toucher par un coin ne compte pas ([[FR-5]], [[FR-6]]). Les portes de toutes les salles regardent dans le même sens, et ce sens vient de la salle de départ `A` ([[FR-7]], [[NFR-6]]). Tu ne peux pas lancer le combat tant que la disposition n'est pas légale ([[FR-8]]).
2. **Combat.** Les héros suivent des règles fixes et ne lancent jamais de dés. Par exemple, un Guerrier prend le plus court chemin vers Zorg et, en cas d'égalité, va à droite, puis en haut, puis à gauche, puis en bas ([[FR-20]], [[FR-31]]). Tu peux lancer des sorts à usage unique, mais seulement entre deux actions de héros terminées ([[FR-32]], [[FR-33]]).

| Salle | Ce qu'elle fait | Règle |
|---|---|---|
| `A` Départ | Les héros apparaissent ici. | [[FR-11]] |
| `Z` Zorg / Sortie | Si un héros y entre, tu perds immédiatement. | [[FR-12]] |
| `D(x)` Danger | Inflige `x` dégâts chaque fois qu'un héros y entre. Un `x` négatif soigne. | [[FR-13]] |
| `E(elem)` Élément | Le feu inflige 1 dégât par entrée. L'eau ne peut pas être traversée. La glace fait glisser les héros. Le poison donne +1 PV à la première visite, puis −3 PV à chaque visite suivante. | [[FR-14]] |
| `P`, `O`, `T` | Salles portail, or et péage. | [[FR-15]]–[[FR-17]] |

## Le Maker web

▶ Tu préfères regarder ? Voir la [vidéo du Maker web](#videos).

![Page de campagne](../media/how-to-play/shots/web-01-landing.jpg)

**Choisir un niveau.** La page de campagne propose un encadré **How to play**, les boutons **Start here — Difficulty 1** et **Start here — Generate Difficulty 1**, un générateur **Practice dungeon** pour les Difficultés 1 à 4, et des cartes de niveau groupées par Difficulté. Chaque carte liste les héros que tu vas affronter. Les noms de contrats ne sont que des étiquettes ; dépenser des points pour débloquer des contrats n'est pas construit ([[FR-4]]).

![Écran du niveau](../media/how-to-play/shots/web-02-level-screen.jpg)

**L'écran du niveau.**
- **À gauche :** les héros et les sorts, la liste des salles (la réserve), **Doors face** et **Place rooms in a line**.
- **Au milieu :** le plateau.
- **À droite :** **Validation** et **Fight**.

**Placer les salles** ([[FR-5]]–[[FR-8]]) :
- Sélectionne une salle dans la liste, puis clique sur une case pour l'y poser.
- Clique sur une salle posée pour la reprendre.
- Les cases marquées **Next**, avec un contour vert, touchent des salles déjà sur le plateau.
- Si des salles ne se touchent que par un coin, Validation indique **Start fight stays off until the rooms make one connected dungeon**.
- **Doors face right / up / left / down** tourne les portes de toutes les salles en même temps ([[FR-7]]).
- **Place rooms in a line** aligne le départ, les autres salles, puis la sortie.

**Le combat.** Appuie sur **Start fight**.
- **Step** laisse agir un héros.
- **Run** joue le reste du combat.
- **What happened** raconte chaque événement en mots simples, comme « Warrior entered the dungeon » ou « Warrior walked right ».
- **Heroes** montre les PV de chaque héros.
- **Technical log (raw events)** montre les événements bruts du moteur.
- **Back to Maker** revient à la construction, et tes salles restent en place.
- Le combat se termine par l'un de ces trois messages :
  - « You stopped them before they reached the exit! » (victoire)
  - « A hero reached the exit — you lose. »
  - « Stalemate — nothing further changes. »

![Combat avec le fil des événements](../media/how-to-play/shots/web-04-fight-feed.jpg)

**Sorts** ([[FR-32]]–[[FR-34]]). Exemple : **Low Blow** (dans le groupe No Difficulty) donne un Guerrier avec 4 PV, une salle `D(2)` et un sort `Attack(3)`.
- Sans le sort, le Guerrier atteint la sortie ([[FR-12]]).
- **Pour gagner :** appuie sur **Start fight**, appuie une fois sur **Step** pour que le Guerrier entre, choisis **Attack · 3 damage**, appuie sur le bouton **Cast**, puis sur **Run**. La salle de danger achève le travail.
- Si tu essaies de lancer un sort avant le premier Step, le Maker affiche « Press Step at least once before casting » ([[FR-33]]).
- Un sort lancé est marqué comme utilisé ([[FR-32]]).

![Lancer Attack](../media/how-to-play/shots/web-06-cast-attack.jpg)

**Aide.** **Learn the rules** et **Player guide** ouvrent les pages d'aide. **EN** et **FR** changent la langue. Le Maker web n'a **pas de bouton Show a solution** et **pas de caméra 3D** ; ils n'existent que dans la version Godot.

## La version Godot

▶ Tu préfères regarder ? Voir la [vidéo de la version Godot](#videos).

**Écrans.**
- **En haut à gauche :** le but (« Goal: every hero dies before reaching Zorg's room. ») et une ligne d'état.
- **En haut à droite :** **?** (aide) et le bouton **Level**, qui ouvre le choix du niveau.
- **En bas à gauche :** la réserve de salles.
- **En bas à droite :** **Undo**, **Play**, **Step** et **Build**.
- **Bord droit :** le pavé caméra.
- La première fois, une astuce pointe vers **?**. Appuie sur **Got it** pour la fermer.

**Construire** ([[FR-5]]–[[FR-8]]).
- **Poser une salle :** glisse une salle de la réserve sur le plateau, ou touche-la puis touche une case.
- **Couleurs des fantômes** pendant que tu poses une salle :
  - Vert : la salle va se poser là.
  - Orange : la place est libre mais ne touche encore aucune salle.
  - Rouge : tu ne peux pas la poser là, par exemple hors du plateau. La lâcher sur du rouge affiche « Can't place here: … ».
- **Déplacer et retirer :** glisse une salle posée pour la déplacer. Touche une salle posée pour la renvoyer dans la réserve.
- **Annuler :** **Undo**, Retour arrière ou Ctrl+Z annule la dernière salle.
- **Au clavier seulement :** Tab passe d'un bouton à l'autre, Entrée prend une salle, les flèches la déplacent, Entrée la pose et Échap annule.
- **Play** et **Step** se débloquent quand le donjon est complet et relié.

![Fantôme orange](../media/how-to-play/shots/godot-03-orange-ghost.jpg)

**Caméra.** La caméra change seulement la façon dont tu vois le plateau. Elle n'influence jamais qui gagne ([[NFR-1]]).

| | Souris / touches | Tactile |
|---|---|---|
| Zoom | Boutons Zoom +/−, molette, `+`/`−` | pincer |
| Inclinaison | Boutons d'inclinaison, Ctrl (ou Maj) + molette, `W`/`S` | boutons d'inclinaison |
| Rotation libre | glisser avec le bouton droit ou du milieu | torsion à deux doigts |
| Quart de tour | boutons `< 90°` / `90° >`, `Q`/`E` | boutons |
| Déplacement (pan) | glisser avec le bouton gauche | un doigt |
| Recadrer | bouton Fit, `F` | double-tap |
| Vue d'ensemble / suivi du héros (pendant une course) | bouton View, `C` | bouton View |

Survole un bouton de caméra (ou reste appuyé dessus sur un téléphone) pour voir son nom. Dès que tu zoomes, déplaces ou fais tourner la vue, la caméra cesse de cadrer le plateau toute seule jusqu'à ce que tu appuies sur **Fit**.

![Rotation de la caméra](../media/how-to-play/shots/godot-05-spin.jpg)

**La course.**
- **Step** (ou Espace) joue un tour. La ligne de tour, par exemple « Turn 1: Warrior 1 appears in A:0, enters A:0 », dit ce qui s'est passé.
- Chaque héros a une étiquette de PV.
- **Play** joue le reste du combat.
- **View** alterne entre le plateau entier et le suivi du héros.
- **Build** revient à la construction, et tes salles restent en place.
- La course se termine par l'un de ces messages :
  - « You win! Every hero died and the rules hold. » Le bouton **Next level >** apparaît.
  - « You lose: a hero reached Zorg. »
  - « Not won yet: a hero is stuck and can't move. » (la formulation Godot d'une impasse)

**Sorts** ([[FR-32]]–[[FR-34]]).
- La barre de sorts reste désactivée tant qu'un héros n'a pas terminé au moins une action. Son infobulle dit pourquoi ([[FR-33]]).
- Après un Step, les sorts inutilisés brillent, et une astuce unique dit « Cast a spell between steps to hit the heroes ».
- Survoler **Attack** met en évidence les héros qu'il va toucher et montre les dégâts. Clique dessus pour le lancer.
- Chaque sort ne fonctionne qu'une fois ([[FR-32]]).
- Au niveau 1.4 (Low Blow) : Step, Attack, puis Play permet de gagner. Play sans le sort fait perdre.

![Survol d'Attack](../media/how-to-play/shots/godot-09-attack-hover.jpg)

**Show a solution** ([[FR-47]]).
1. Ouvre **?** et appuie sur **Show a solution**.
2. Confirme avec **Clear board and show**, car cela vide ton plateau.

Le jeu construit alors la solution enregistrée par le moteur, une salle à la fois, puis la joue en lançant chaque sort au pas enregistré. Une légende explique chaque étape :
- ce que fait l'étape, par exemple « The Warrior takes 2 damage here »
- pourquoi elle est nécessaire, par exemple « Elsewhere it fails: the Warrior reaches Zorg at step 9 »
- quelles règles sont en jeu, sous forme d'étiquettes comme FR-13

**Pause** (ou **Play**), **Next** et **Stop** sont sur la légende, et Retour ou Échap arrête la relecture. Au niveau 4.3, la solution lance `Teleport(2)` deux fois pour renvoyer le Guerrier dans la salle de poison ([[FR-35]]).

Les niveaux que la recherche n'a pas résolus affichent « No stored solution yet for this level: the engine's search has not found one. » C'est actuellement le cas de 5.5 et 5.8 (voir [[FINDINGS]] CF-019).

![Légende de la solution](../media/how-to-play/shots/godot-10-solution-caption.jpg)
![Pas de solution enregistrée](../media/how-to-play/shots/godot-12-no-solution.jpg)

**Aide.** **?** liste ce que fait chaque salle et chaque sol élémentaire, avec les mots des règles du jeu. Échap (ou le bouton Retour d'Android) ferme les fenêtres. Si aucune fenêtre n'est ouverte, Échap demande « Quit Zorg? ». Quand le jeu est intégré sur itch.io, il n'y a pas d'option Quitter.

## Différences entre les deux versions

| | Maker web | Version Godot |
|---|---|---|
| Plateau | Grille plate de cases numérotées (`x,y`) | Donjon 3D avec héros, torches et murs |
| Poser une salle | La sélectionner dans la liste, puis cliquer sur une case | La glisser, ou la toucher puis toucher une case, ou utiliser le clavier (Tab, Entrée, flèches) |
| Retirer une salle | Cliquer dessus | La toucher (retour dans la réserve), ou Undo / Retour arrière / Ctrl+Z |
| Où poser | Cases vertes « Next », plus le panneau Validation | Fantômes verts, orange et rouges, plus la ligne d'état |
| Sens des portes | Boutons **Doors face** | Pas de réglage dans le jeu ; toutes les salles ont le même sens ([[FR-7]]) |
| Disposition rapide | **Place rooms in a line** | aucune (utilise **Show a solution** pour en voir une) |
| Commandes du combat | Start fight, Step, Run, Back to Maker | Play, Step (Espace), Build, Undo |
| Récit du combat | Fil **What happened** + Technical log | Ligne de tour + étiquettes de PV + View (suivi du héros) |
| Sorts | Choisir le sort, puis le bouton **Cast** | Icône de la barre de sorts (survoler pour prévisualiser, cliquer pour lancer) |
| Caméra | aucune | Zoom, inclinaison, rotation, quarts de tour, déplacement, Fit, View |
| Show a solution ([[FR-47]]) | non | oui |
| Niveaux | La campagne écrite par Difficulté, plus des donjons d'entraînement générés | 13 niveaux Deluxe dans le choix du niveau |
| Langue | Choix EN / FR | Anglais |

## Crédits

- Vidéos et captures : parties enregistrées depuis les builds de ce dépôt. Les graphismes du jeu sont CC0 (voir `apps/godot/CREDITS.md`).
- Voix des vidéos françaises : synthèse vocale Piper, voix `fr_FR-siwis-medium` ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)), crédit : SIWIS / University of Edinburgh.
- Voix des vidéos anglaises : synthèse vocale Piper, voix `en_GB-cori-high` (domaine public).
- Musique : une nappe de synthé originale générée pour ces vidéos.

Comment ces vidéos sont fabriquées (en anglais) : [video guide pipeline](../docs/VIDEO_GUIDE_PIPELINE.md).

Version anglaise : [How to play](../how-to-play.html).
