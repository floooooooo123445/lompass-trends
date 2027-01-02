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

## Ausflugsziele mit Öffnungszeiten (seit Stufe 1246)

Am 10. jedes Monats um 04:41 UTC tut `ausfluege.mjs` zweierlei:

1. **Prüfen:** Er öffnet die Seiten der Zeilen, die am längsten niemand geprüft
   hat (60 je Lauf, bei mehr als 720 Zeilen ein Zwölftel, höchstens 120, keine
   jünger als 90 Tage), und lässt die Zeiten neu ablesen.
2. **Ergänzen:** Wikidata nennt je Art die Orte mit Website und Koordinate. Der Lauf
   nimmt zwölf je Art, also 120: die bekanntesten zuerst (gezählt an den
   Sprachfassungen bei Wikipedia), reihum durch die Länder. Was die Datei schon hat,
   lässt er weg. Ab 1440 Zeilen prüft er nur noch.

**Jede Zeile ist nachgelesen.** Name, Gemeinde, Land und Koordinate kommen von
Wikidata (CC0), die Zeiten nur von der Seite des Orts. Der Job öffnet sie selbst
(höflich, mit `robots.txt`) und folgt ihrem Link „Öffnungszeiten", sonst dem für
Besucher. Die KI sucht nichts: Sie liest die Zeiten aus dem Auszug und nennt die
Stellen im Wortlaut; der Job vergleicht jede Uhrzeit, jeden Wochentag und jede
Saison damit. Was fehlt oder widerspricht, fällt.

**Verworfenes** steht mit Grund und Tag in `ausfluege/gemerkt.json` und kommt 180 Tage
nicht wieder dran, danach erst hinter allen anderen seines Landes. War die Seite nur
nicht zu lesen, sind es 45 Tage.

**Fällt Wikidata aus,** prüft der Lauf nur die vorhandenen Zeilen und endet ohne Fehler.

Findet eine Prüfung die Seite nicht mehr oder keine klaren Zeiten, fällt die Zeile.
Ist die Seite nur gerade nicht zu lesen, bleibt sie mit ihrem alten Prüfdatum stehen,
höchstens 400 Tage.

### Die Datei

Die App lädt nur diese, ohne Schlüssel:
`https://raw.githubusercontent.com/floooooooo123445/lompass-trends/main/ausfluege/aktuell.json`

```json
{
  "version": 1,
  "monat": "2027-01",
  "orte": [
    {
      "id": "burg-muster-musterstadt",
      "name": "Burg Muster",
      "art": "burg-schloss",
      "ort": "Musterstadt",
      "land": "Bayern",
      "koordinate": { "latitude": 49.77, "longitude": 11.4 },
      "koordinateAus": "wikidata",
      "wikidata": "Q1",
      "oeffnung": {
        "regeln": [
          { "von": "04-01", "bis": "10-31", "tage": ["di", "mi", "do", "fr", "sa", "so"], "zeiten": [{ "von": "10:00", "bis": "18:00" }] },
          { "von": "11-01", "bis": "03-31", "tage": ["sa", "so"], "zeiten": [{ "von": "11:00", "bis": "16:00" }] }
        ],
        "geschlossen": [{ "von": "12-24", "bis": "12-26" }]
      },
      "quelle": "https://burg-muster.example/oeffnungszeiten",
      "geprueftAm": "2027-01-10"
    }
  ]
}
```

| Feld | Bedeutung |
| --- | --- |
| `id` | Kennung aus Name und Ort, bleibt gleich, solange die Zeile steht |
| `art` | eine der zehn Arten unten |
| `ort`, `land` | Stadt oder Gemeinde, Bundesland |
| `koordinate` | liegt immer im Bundesland |
| `koordinateAus` | `wikidata`; das Format kennt auch `seite` |
| `wikidata` | Kennung des Eintrags oder `null`; dieselbe steht bei OpenStreetMap am Ort |
| `oeffnung.regeln` | je Regel Wochentage (`mo` bis `so`) und ein bis drei Zeiten. `von` und `bis` (MM-TT, beide Tage mitgezählt) grenzen die Saison ein, sie darf über Neujahr gehen; ohne sie gilt die Regel das ganze Jahr |
| `oeffnung.geschlossen` | Schließtage jedes Jahres, gehen den Regeln vor |
| `quelle` | die Seite, auf der die Zeiten stehen |
| `geprueftAm` | der Tag, an dem sie zuletzt dort gelesen wurden |

Für jeden Tag gilt höchstens eine Regel. **Ein Tag ohne Regel heißt geschlossen.**
`00:00` bis `24:00` heißt immer offen; ist `bis` kleiner als `von`, endet die Zeit am
nächsten Tag. Andere Zeiten an Feiertagen und in Ferien stehen nicht in der Datei.

`alsOpeningHours(oeffnung)` in `ausfluege.mjs` schreibt die Zeiten in der
Schreibweise `opening_hours` von OpenStreetMap, die die App schon liest.
`node ausfluege.mjs --pruefe -` prüft eine Datei von stdin mit denselben Regeln, die
die App anlegen soll, ohne Netz.

| `art` | Art unter den Ausflugszielen der App |
| --- | --- |
| `burg-schloss`, `kloster-kirche`, `hoehle-bergwerk` | `sehenswuerdigkeit` |
| `museum`, `freilicht-technik` | `museum` |
| `tierpark`, `freizeitpark`, `therme` | `erlebnis` |
| `garten`, `aussicht-natur` | `natur` |

`ausfluege/archiv/JJJJ-MM.json` hält je Lauf die Kosten, was neu, geändert, gefallen
(mit der alten Zeile) und verworfen ist, und warum.

### Was er kostet

Gerechnet mit Claude Sonnet 5.5 (2 $ je Million Token Eingabe, 10 $ Ausgabe). Eine
Anfrage liest fünf Orte, gemessen an 93 echten Seiten rund 13 000 Zeichen, und kostet
damit 0,02 bis 0,04 $:

| Teil | Rechnung | Dollar |
| --- | --- | --- |
| 120 Vorschläge, rund 95 davon mit lesbaren Zeiten | 19 Anfragen | 0,45 bis 0,75 |
| 60 bis 120 Prüfungen | 12 bis 24 Anfragen | 0,25 bis 1,00 |

Also rund 0,70 bis 1,75 $ je Lauf; in den ersten drei Monaten, solange keine Zeile alt
genug zum Prüfen ist, und sobald die Datei voll ist, höchstens 1 $. Was ein Lauf
wirklich gekostet hat, steht am Ende des Protokolls und im Archiv.

**Der Deckel:** höchstens 3 $ im Kalendermonat, auch über mehrere Läufe
(`DECKEL_DOLLAR`). Vor jeder Anfrage steht, was sie schlimmstenfalls kostet; passt das
nicht mehr darunter, endet der Lauf und sichert, was er hat. Weil die KI nicht sucht,
ist das eine feste Grenze. Die Probe zählt nicht mit und hat ihren eigenen Deckel von
0,50 $.

**Einrichten:** nichts Neues. Der Lauf nimmt das Secret `ANTHROPIC_API_KEY` und die
„Read and write permissions" der Trends. Actions → „Ausflugsziele des Monats" → „Run
workflow": Der Schalter „Nur Probe" ist vorgewählt; er zeigt zwei neue Orte je Art und
fünf Prüfungen im Protokoll, ohne zu speichern.
