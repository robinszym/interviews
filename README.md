# Interviews

Transcription d'interviews sur votre Mac. Importez l'enregistrement d'une interview : l'application le transcrit, met les questions de la journaliste en gras et relie chaque phrase à l'audio. Un clic sur une phrase, et l'enregistrement repart de cet endroit.

Vos interviews restent sur votre Mac : pas de compte, pas d'abonnement. Par défaut, tout est calculé sur le Mac et rien n'est envoyé sur internet. L'application se connecte pour télécharger ses modèles au premier lancement et pour chercher ses mises à jour, et, seulement si vous en réglez un, pour envoyer l'audio à un serveur de transcription (voir plus bas).

**Il faut :** un Mac avec puce Apple (M1 ou plus récent), macOS 13.5 ou plus récent, 12 Go d'espace libre, et internet pour le premier lancement. Si macOS est trop ancien : Réglages Système > Général > Mise à jour de logiciels.

## Installer

Ouvrez le Terminal (⌘ + Espace, tapez « Terminal », Entrée), collez cette ligne, puis appuyez sur Entrée :

```bash
d="$(mktemp -d)" && curl -fsSL -o "$d/Interviews.app.zip" https://github.com/robinszym/interviews/raw/main/updates/Interviews.app.zip && ditto -x -k "$d/Interviews.app.zip" "$d/x" && rm -rf /Applications/Interviews.app && mv "$d/x/Interviews.app" /Applications/ && open /Applications/Interviews.app
```

L'application s'installe dans Applications et s'ouvre, sans blocage de macOS. Au premier lancement, une fenêtre de progression installe ce qu'il faut : environ 7 Go, de 15 à 45 minutes. Vous pouvez utiliser le Mac pendant ce temps. L'application s'ouvre ensuite dans votre navigateur.

Si vous avez reçu l'application en zip (par mail, AirDrop…), macOS refusera de l'ouvrir la première fois. Ouvrez alors Réglages Système > Confidentialité et sécurité, descendez tout en bas et cliquez sur « Ouvrir quand même » à côté d'Interviews, juste après avoir essayé de l'ouvrir.

## Mises à jour

Elles sont automatiques. À chaque ouverture, l'application vérifie s'il existe une nouvelle version et l'installe. Chaque mise à jour est signée par l'auteur : une version qui ne porte pas sa signature est refusée. Une transcription en cours n'est jamais interrompue ; la mise à jour attend alors l'ouverture suivante.

## Transcription rapide par un serveur (facultatif)

Un serveur de transcription transcrit une heure d'interview en environ 3 minutes, contre une quarantaine sur un Mac M1. Le texte apparaît au fur et à mesure : vous pouvez lire et écouter le début pendant que la suite arrive. Les intervenants sont reconnus à la fin, sur le Mac.

- **Régler :** bouton « Serveur de transcription » en bas à gauche, collez l'adresse du serveur et la clé reçues dans leurs champs, puis « Enregistrer ». L'application vérifie aussitôt que le serveur accepte la clé ; s'il est momentanément arrêté, le réglage est gardé et le Mac transcrit en attendant.
- **Ce qui est envoyé :** l'audio, par morceaux d'environ 30 secondes, chiffré (HTTPS). Le serveur ne conserve rien ; vos interviews et vos corrections restent sur le Mac.
- **Interview sensible :** cochez « Transcrire sur ce Mac uniquement », sous le bouton d'import, avant de l'importer.
- **Serveur occupé** (déjà en plein travail, en redémarrage) : l'application l'attend jusqu'à 10 minutes, en l'indiquant sous l'interview, puis le Mac prend le relais.
- **Serveur injoignable** (pas d'internet, clé refusée) : le Mac transcrit lui-même tout de suite, plus lentement. La ligne d'infos de chaque interview indique « Transcrite sur le serveur » ou « Transcrite sur ce Mac ».
- **Retirer le serveur :** même bouton, « Retirer le serveur ».

## Utiliser

- **Importer :** bouton « Importer un enregistrement », ou glissez le fichier dans la fenêtre. Formats : m4a (Dictaphone), mp3, wav, aiff, flac, mp4, mov.
- **Transcription :** elle avance en arrière-plan, et plusieurs interviews passent l'une après l'autre. Sur un Mac M1, comptez environ 40 minutes pour une heure d'enregistrement, plus une trentaine de secondes de préparation par interview. C'est plus rapide sur un Mac récent.
- **Écouter :** cliquez sur une phrase ou un timecode pour écouter à partir de là. Barre d'espace : lecture / pause. Flèches ← → : reculer / avancer de 5 s. Vitesse de lecture de 0,75× à 4×.
- **Favoris :** sélectionnez un passage à la souris, de quelques mots à plusieurs phrases, puis « ☆ Mettre le passage en favori ». Ou cliquez sur une phrase, puis « ☆ Favori », pour la phrase entière. Le passage est souligné, et une ★ apparaît sur la ligne « Favoris » de la ligne de temps : cliquez dessus pour y revenir. Le bouton ★ à droite de la ligne de temps ouvre le panneau de tous les favoris. Pour en retirer un, cliquez sur une phrase du passage puis « Retirer des favoris » ; ⌘Z annule. Au clavier : F met en favori la phrase en cours de lecture, ⇧ + flèches sélectionnent un passage mot par mot, Entrée le garde.
- **Ligne de temps :** en haut, une ligne par personne montre quand elle parle, avec les favoris en dessous. Cliquez n'importe où pour y aller.
- **Voix :** l'application reconnaît les voix et devine qui est la journaliste, la personne qui pose les questions. Si elle se trompe sur un passage, cliquez sur le nom dans la marge, puis sur la bonne personne sous « Ce passage est en fait dit par ». Pour une seule phrase : « Corriger le texte », cliquez dans la phrase et choisissez au-dessus qui la prononce.
- **Noms :** chaque passage porte dans la marge le nom de qui parle. Cliquez sur « Journaliste » ou « Invité 1 », tapez le vrai nom, Entrée : il remplace partout, exports compris. « Pose les questions » désigne qui interviewe : ses phrases sont en gras. Le nom donné à la personne qui pose les questions est retenu : les interviews suivantes le reçoivent d'office.
- **En-tête :** le titre, « Corriger le texte », « Exporter » et la ligne de temps restent en haut de l'écran. « ⋯ » contient le dossier et la suppression de l'interview.
- **Plus de place :** le bouton à gauche du titre (ou ⌃⌘S) masque la liste des interviews, ★ à droite de la ligne de temps masque les favoris. En « Corriger le texte », les deux panneaux se masquent d'eux-mêmes et reviennent quand vous terminez.
- **Mauvaise séparation des voix :** en « Corriger le texte », choisissez le bon nombre d'intervenants puis « Relancer la reconnaissance des voix ». Seule la séparation est refaite, en environ une minute ; vos corrections et les noms donnés sont conservés.
- **Enlever un passage :** en « Corriger le texte », « Supprimer » sous le bloc concerné. Il disparaît de la transcription et des exports ; l'audio reste complet. ⌘Z rétablit le dernier bloc supprimé, même après avoir fermé la page.
- **Dossiers :** tapez un nom dans « ⋯ » > « Dossier » pour ranger l'interview, ou glissez-la sur un dossier dans l'historique à gauche (sur « Sans dossier » pour l'en sortir). Cliquez sur un dossier pour l'ouvrir ou le replier ; « Toutes » affiche toutes les interviews en une seule liste.
- **Exporter :** document Word (.docx) ou texte (.txt), avec les timecodes.
- **Corrections :** tout est enregistré automatiquement.

Fermer l'onglet du navigateur ne quitte pas l'application : elle continue de transcrire en arrière-plan. Pour l'arrêter vraiment, utilisez « Quitter Interviews » en bas à gauche de la page. Pour la rouvrir, double-cliquez sur Interviews. Le Mac ne s'endort pas pendant une transcription.

## En cas de problème

- **L'application affiche une ancienne version** (avant la version 3, elle ne savait pas se redémarrer seule) : collez dans le Terminal

  ```bash
  pkill -f interviews.server; open /Applications/Interviews.app
  ```

- **L'installation échoue sur « Applications »** (compte Mac non administrateur) : remplacez `/Applications` par `~/Applications` dans la ligne d'installation.
- **« Failure writing output to destination »** pendant l'installation : le disque est plein. Libérez de la place (il faut 12 Go pour une première installation), puis recollez la ligne.
- **Le téléchargement des 7 Go s'interrompt :** rouvrez l'application ; ce qui a déjà été téléchargé est conservé.

## Désinstaller

Mettez « Interviews » à la corbeille. Puis, dans le Finder : Aller > Aller au dossier…, tapez `~/.qwen-transcribe` et mettez ce dossier à la corbeille également : c'est là que sont les modèles (7 Go). Attention, cela efface aussi l'historique des interviews : exportez d'abord celles que vous voulez garder.
