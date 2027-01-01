# lompass-trends

Die Trends des Monats für Haiko — eine Datei für alle (Stufe 415).

## Was der Job tut

Am 1. jedes Monats um 06:17 UTC fragt `erzeuge.mjs` die Schnittstelle von
Anthropic mit Websuche nach den Trends der letzten vier Wochen auf TikTok
und Instagram (seit Runde 39; bis dahin „dieser Monat", der am 1. noch keine
Artikel hatte): je Plattform 3–8 Trends mit Titel und Beschreibung (deutsch
und englisch), Quelle und öffentlichen Videos; dazu (seit Stufe 528) 3–8
Playlists bei Apple Music oder Spotify mit Titel, Link und, wenn gefunden,
Bild — die App zeigt sie auf „Lieder im Trend". Gefährliche Trends schließt
der Auftrag aus: nichts, wovor Medien, Behörden, Schulen oder
Verkehrsbetriebe warnen, keine Mutproben (Freigabe „Ja, gefährliche
ausschließen", 01.11.2026). In einem zweiten Schritt sucht er je Plattform
(YouTube, TikTok) Videos zu genau diesen Trends, nur auf deren Domäne. Jede
Video-Adresse wird über oEmbed von TikTok oder YouTube geprüft, tote fallen.
Bleiben zusammen mindestens drei Trends (bis Runde 38: je Plattform einer),
schreibt der Job `aktuell.json` und `archiv/JJJJ-MM.json` und committet
beide. Sonst bricht er ab, und die alte Datei bleibt. Ein Netzfehler wird
zweimal wiederholt, eine Antwort ohne JSON einmal nachgefragt.

Seit Stufe 1186 läuft dazwischen jeden Montag um 06:23 UTC ein kleiner Lauf
(`trends-woche.yml`, `node erzeuge.mjs --woche`): 2 bis 4 neue Trends der letzten
zwei Wochen je Plattform. Sie stehen vor den Trends der letzten Läufe, was älter
als sechs Wochen ist, fällt. In der Woche des großen Laufs setzt er aus.

Die App lädt nur `aktuell.json`, ohne Schlüssel:
`https://raw.githubusercontent.com/floooooooo123445/lompass-trends/main/aktuell.json`

## Was er kostet

Etwa 1–2 $ im Monat über deinen Anthropic-Schlüssel (Websuche 10 $ je 1000
Suchen, dazu die Tokens; Schätzung aus Stufe 415). Seit Runde 39 fragt ein
Lauf bis zu dreimal — der Auftrag mit höchstens 40 Suchen (bis dahin 20),
dann die Videosuche für YouTube und für TikTok mit je höchstens 15 —, also
eher mehr. Der kleine Lauf der Woche sucht höchstens 13-mal, dazu je Videosuche
höchstens 5-mal; zusammen etwa 2 bis 4 $ im Monat. GitHub Actions ist in einem öffentlichen Repo kostenlos.

## Einrichten

1. Öffentliches Repo `lompass-trends` anlegen, den Inhalt dieses Ordners
   hineinlegen (samt `.github/`).
2. Settings → Secrets and variables → Actions → New repository secret:
   Name `ANTHROPIC_API_KEY`, Wert dein Schlüssel.
3. Settings → Actions → General → Workflow permissions: „Read and write
   permissions".

## Von Hand anstoßen

Actions → „Trends des Monats" → „Run workflow". Der Schalter „Nur Probe" ist
vorgewählt (siehe unten); für einen echten Lauf ihn abwählen.

Ohne Commit im Repo schaltet GitHub einen Zeitplan nach 60 Tagen ab; der
monatliche Commit der Datei hält ihn wach.

## Erst die Probe (seit Stufe 563)

Der Auftrag verlangt seit Stufe 563 Trends aus Deutschland, Österreich und
der Schweiz zuerst, nur mit einem Medium als Quelle, je Trend `quelleName`
(Name des Mediums) und `quelleDatum` (Erscheinungsdatum, `JJJJ-MM-TT`). Vor
dem ersten monatlichen Lauf einmal am Rechner:

```
ANTHROPIC_API_KEY=… node erzeuge.mjs --probe /pfad/außerhalb/probe.json
```

oder mit `ANTHROPIC_API_KEY_DATEI=/pfad/außerhalb/schluessel.txt`. Die Probe
schreibt nur an diesen Pfad — einen im Repo weist sie ab —, ohne Archiv und
ohne Commit, und listet Trends mit Medium, Datum und Adresse. Den Auftrag
selbst zeigt `node erzeuge.mjs --auftrag JJJJ-MM`, ohne Netz. Der monatliche
Lauf bleibt aus, bis der Nutzer nach der Probe „ja" sagt (harte Regel 6,
Nachtrag 563).

**Seit Runde 39 läuft die Probe auf GitHub** (seine Wahl vom 01.11.2026,
Nachtrag 666): „Run workflow" mit dem vorgewählten Schalter „Nur Probe"
ruft `node erzeuge.mjs --probe "$RUNNER_TEMP/probe.json"` mit dem Secret
auf. Das Protokoll zeigt die Trends mit Medium, Datum und Adresse, je
gefallenem Trend den Grund und die Videos vor und nach der Prüfung;
gespeichert und committet wird nichts. Am Rechner geht es weiter wie oben.
Nach der Probe vom 01.11.2026 hat er den Lauf freigegeben („Ja, gefährliche
ausschließen"); der Zeitplan ist an.

## Die Musikvideos der Woche (seit Stufe 562)

Montags um 05:43 UTC liest `musikvideos.mjs` den Feed „most-played 50 songs
DE" von Apple, sucht je Lied über die YouTube Data API das offizielle
Musikvideo (Kanal des Interpreten oder VEVO, nur einbettbare Videos), setzt
15 Sekunden aus der Mitte (`start`/`end`), prüft jede Kennung über oEmbed und
schreibt `musikvideos.json`. Ein Lied ohne Treffer fehlt; findet er gar
nichts, bleibt die alte Datei. Keine KI.

Die App lädt nur diese Datei, ohne Schlüssel:
`https://raw.githubusercontent.com/floooooooo123445/lompass-trends/main/musikvideos.json`

**Kosten:** im freien Kontingent der YouTube Data API (je Lauf etwa 50
Suchen zu 100 Einheiten und ein `videos.list`; die Grenze sind 10 000
Einheiten am Tag — vor dem ersten Lauf in der Konsole prüfen).

**Einrichten:**

1. In der Google-Cloud-Konsole ein Projekt anlegen (oder das für YouTube
   readonly nehmen), „YouTube Data API v3" aktivieren, unter „Anmeldedaten"
   einen API-Schlüssel erzeugen und ihn auf diese API beschränken.
2. Im Repo `lompass-trends`: Settings → Secrets and variables → Actions →
   New repository secret: Name `YOUTUBE_API_KEY`, Wert der Schlüssel.
3. Actions → „Musikvideos der Woche" → „Run workflow" für den ersten Lauf.

## In der Nähe (seit Stufe 598)

Täglich um 03:29 UTC liest `nahe.mjs` die Quellen aus `nahe-quellen.json`
und schreibt je Stadt `nahe/<stadt>.json` — die Termine ab heute, die
nächsten zuerst, höchstens 600 (seit Stufe 742; die App zeigt bis zu 14
Tage, bis dahin 300). Keine KI, kein Schlüssel, kein Secret.

**Die Quellenliste** nennt je Quelle `stadt` (die Kennung wie in der App:
„Nürnberg" → `nuernberg`), `art` (`ical`, `rss` oder `jsonld`), `url` (genau
eine https-Adresse), `lizenz` (wörtlich, wie der Herausgeber sie nennt),
dazu `herausgeber`, `nachweis` (die Seite, auf der die Lizenz steht), `ort`
(der Ort eines Termins, wenn die Quelle keinen nennt) und `seite` (die Seite
für einen Termin ohne eigene Adresse). Bei `art: rss` gilt `pubDate` nur als
Beginn, wenn die Quelle `"beginnAus": "pubDate"` trägt (sonst ist es der Tag
der Meldung, und nur `ev:startdate` zählt); Mitternacht heißt dort „ohne
Uhrzeit". `"ortAus": "kopf"` nimmt den Ort aus dem fetten Kopf der Meldung
(„<Zeit> - <Ort> - ", Kalender der Stadt Karlsruhe). Online-Termine fallen.
Von einer iCal-Serie zählt nur der erste Termin (`RRULE` liest der Job
nicht). Seit Stufe 743: `"beginnAus": "termin"` und `"ortAus": "staette"`
lesen Beginn und Ort aus `<termin>` und `<staette>` in der Meldung (Kalender
der Stadt Ulm), und die Art `json` liest eine offene Sammel-Schnittstelle nur
in der Form, die `"form"` nennt — `simple-search` sind die Listen von
berlin.de (Straßen- und Volksfeste; ein Fest ab seinem ersten Tag, Bezirke aus
`"ohneBezirke"` fallen). Berlin steht noch nicht in der Liste: CC BY verlangt
eine Nennung in der App, die es noch nicht gibt. Die Städte der Liste stehen in der App gespiegelt in
`NAHE_DATEI_STAEDTE` (`src/domain/reisen/nahe.ts`, ein Wächter vergleicht
beide); eine Stadt ohne Datei nimmt die Datei der nächsten Stadt mit Datei
bis 40 km. Eine Quelle ohne Lizenz, ohne https
oder auf einer Plattform (TikTok, Instagram, Facebook, X, YouTube, Threads)
liest der Job nicht. Eine Stadt ohne Quelle mit klarer Lizenz steht nicht in
der Liste.

**Der Abruf** ist höflich: Name `lompass-trends/1.0`, `robots.txt`, eine
Anfrage je Sekunde und Gegenstelle, ohne Login, ohne Kekse, eine Weiterleitung
nur auf derselben Gegenstelle. Er holt nur die Adresse der Liste und folgt
keinem Link daraus. Bilder übernimmt er nicht (`bild: null`): Die Lizenz
einer Quelle gilt ihren Daten, nicht den Bildern darin.

**Die Datei** liest die App ohne Schlüssel:
`https://raw.githubusercontent.com/floooooooo123445/lompass-trends/main/nahe/<stadt>.json`.
Sie trägt `stadt`, `stand`, `quellen` (Herausgeber, Lizenz, Nachweis) und
`termine` (Titel, Ort, Beginn in Ortszeit, Kategorie, Adresse der Quelle).
Findet der Job für eine Stadt nichts, bleibt ihre alte Datei.

**Am Rechner:** `node nahe.mjs --stadt karlsruhe` (eine Stadt), `--ziel
<ordner>` (anderswohin schreiben). Ohne Netz: `--pruefe -`, `--quellen -` und
`--lies -` lesen von stdin (für die Tests im Hauptrepo).

**Einrichten:** nichts außer „Read and write permissions" (wie für die
Trends). Actions → „In der Nähe" → „Run workflow" für den ersten Lauf.

## Die Termine der Festivals (seit Stufe 1193)

Am 3. jedes Monats um 05:37 UTC fragt `festivals.mjs` die Schnittstelle von
Anthropic mit Websuche nach den Tagen der nächsten Ausgabe der Festivals, von
denen die App nur den üblichen Monat kennt, und schreibt
`festivals/aktuell.json`. Gefragt wird nur, was in den kommenden elf Monaten
liegt und noch keine Tage hat, zuerst, wonach am längsten nicht gefragt wurde
(`festivals/gefragt.json`): höchstens 60 Festivals je Lauf, zehn je Frage. Hinaus
gehen nur Name, Stadt, Land, Monat und Seite der Festivals.

**Jeder Termin trägt die Seite, auf der er steht.** Zu jedem nennt die KI bis zu
drei Seiten, und der Job öffnet sie danach selbst (höflich wie „In der Nähe", mit
`robots.txt`). Es zählt die erste, die er lesen kann und die den ersten und den
letzten Tag nennt; gibt es keine, fällt der Termin (Stufe 1193d). Gefragt ist nach
den Haupttagen, nicht nach der ganzen Saison. Ein Termin neben der üblichen Zeit, aus einem
anderen Jahr oder von einer Plattform wie Instagram fällt auch. Was nicht belegt
ist, bleibt in der App „Termin noch offen".

Die App lädt nur diese Datei, ohne Schlüssel, und legt die Tage über ihre
eingebaute Liste:
`https://raw.githubusercontent.com/floooooooo123445/lompass-trends/main/festivals/aktuell.json`

**Was er kostet:** höchstens 72 Suchen je Lauf (Websuche 10 $ je 1000 Suchen),
dazu die Tokens, über deinen Anthropic-Schlüssel. Was ein Lauf wirklich kostet,
zeigt nach der Probe die Anthropic-Konsole. Die Zahl der Festivals steht oben in
`festivals.mjs` (`FESTIVALS_JE_LAUF`).

**Einrichten:** nichts Neues. Der Lauf nimmt das Secret `ANTHROPIC_API_KEY` und die
„Read and write permissions" der Trends. Actions → „Festivals des Monats" → „Run
workflow": Der Schalter „Nur Probe" ist vorgewählt und zeigt die Termine mit ihrer
Seite im Protokoll, ohne zu speichern; für einen echten Lauf ihn abwählen.

**Die Liste** `festivals-quellen.json` kommt aus der App: Dort schreibt
`node tools/trends/festivals-quellen.mjs` sie neu, wenn die Festivalliste wächst.
Die Tests der reinen Teile laufen ohne Netz: `node --test`.
