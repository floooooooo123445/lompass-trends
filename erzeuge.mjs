// Stufe 415 — die Trends des Monats, erzeugt einmal im Monat für alle.
//
// > „Da ist doof das man sich die über einen KI Knopf holen muss, es wäre
// > besser wenn das einfach monatlich von selbst für jeden Nutzer gleich
// > aktualisiert." (der Nutzer, 13.10.2026) — seine Wahl: „Vorschaubilder,
// > Tipp öffnet App (Recommended)"
//
// Dieses Skript läuft im öffentlichen Repo `lompass-trends` als GitHub-Job
// (`.github/workflows/monat.yml`), am 1. jedes Monats. Es fragt die
// Messages-API von Anthropic einmal, mit Websuche, nach den Trends des
// laufenden Monats auf TikTok und Instagram, prüft jede Video-Adresse über
// oEmbed und schreibt `aktuell.json` und `archiv/JJJJ-MM.json`. Der Schlüssel
// kommt als Secret `ANTHROPIC_API_KEY` herein — er liegt nie im Repo und nie in
// der App (harte Regel 6, Vermerk 415).
//
// Node 22, keine Abhängigkeit.
//
//   node erzeuge.mjs                 der Lauf (braucht ANTHROPIC_API_KEY)
//   node erzeuge.mjs --pruefe -      prüft eine Datei von stdin, ohne Netz,
//                                    und schreibt das Ergebnis als JSON
//                                    (`null` für eine Datei, die wie keine ist)
//   node erzeuge.mjs --creator -     liest `{ plattform, antwort }` von stdin
//                                    und schreibt den Creator, den der Job aus
//                                    dieser oEmbed-Antwort nimmt (ohne Netz)
//   node erzeuge.mjs --schritt -     liest `{ nachrichten, antwort }` von stdin
//                                    und schreibt den nächsten Schritt der
//                                    Unterhaltung (Stufe 999, ohne Netz)
//   node erzeuge.mjs --inhaltmonat <Zeitpunkt>
//                                    schreibt den Monat des Inhalts eines
//                                    Laufs zu diesem Zeitpunkt (Stufe 999)
//   node erzeuge.mjs --woche         der kleine Lauf der Woche (Stufe 1186)
//   node erzeuge.mjs --zusammen -    liest `{ neu, alt }` von stdin und
//                                    schreibt die Datei der Woche (ohne Netz)
//
// Stufe 1186 (29.12.2026): „Und die trends wöchentlich statt monatlich" (der
// Nutzer), dazu seine Wahl „Wöchentlich, kleiner". Am 1. läuft der große Lauf
// wie bisher, jeden Montag dazwischen (`trends-woche.yml`) ein kleiner mit
// etwa einem Drittel der Suchen. Er ersetzt die Datei nicht, er legt seine
// neuen Trends vor die der letzten Läufe (`zusammen`).
//
// Stufe 999 (08.12.2026): Die Datei trägt `inhaltMonat` — den Monat, aus dem
// die Trends stammen (die App nennt ihn in der Überschrift); und die Schleife
// der Unterhaltung beantwortet `tool_use` und setzt `pause_turn` fort (der Lauf
// vom 02.12.2026 brach mit 400 ab, siehe `naechsterSchritt`).
//
// **Die Regeln sind eine Kopie** von `src/domain/trends-datei.ts` in der App.
// Der Test `src/domain/__tests__/trends-datei-vorlage.test.ts` im Hauptrepo
// vergleicht die Grenzen unten mit denen der App und lässt beide Prüfungen
// über dieselben Eingaben laufen. Wer hier etwas ändert, ändert es dort mit.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

// GRENZEN-ANFANG
const GRENZEN = {
  "version": 1,
  "titelMax": 40,
  "beschreibungMax": 200,
  "trendsJePlattformMax": 12,
  "videosMax": 8,
  "kennungMax": 60,
  "plattformen": ["tiktok", "instagram"],
  "bereiche": ["format", "sound", "spruch", "bewegung", "verhalten", "humor"],
  "videoHosts": {
    "tiktok": ["www.tiktok.com", "tiktok.com", "m.tiktok.com"],
    "youtube": ["www.youtube.com", "youtube.com", "m.youtube.com", "youtu.be"],
    "instagram": ["www.instagram.com", "instagram.com"]
  },
  "playlistsMax": 8,
  "playlistTitelMax": 60,
  "playlistAdresseMax": 500,
  "playlistHosts": {
    "applemusic": ["music.apple.com"],
    "spotify": ["open.spotify.com"]
  },
  "playlistPfade": {
    "applemusic": "^\\/[a-z]{2}\\/playlist\\/(?:[^/?#\\s]+\\/)?pl\\.[A-Za-z0-9._-]+(?:[/?#]|$)",
    "spotify": "^\\/(?:intl-[a-z]{2}\\/)?playlist\\/[A-Za-z0-9]{10,40}(?:[/?#]|$)"
  },
  "quelleNameMax": 40
};
// GRENZEN-ENDE

const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const KENNUNG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CREATOR_MAX = 60;
const VIDEO_PLATTFORMEN = Object.keys(GRENZEN.videoHosts);

// ---------------------------------------------------------------------------
// Die Prüfung — dieselben Regeln wie `src/domain/trends-datei.ts`.
// ---------------------------------------------------------------------------

function istObjekt(wert) {
  return typeof wert === 'object' && wert !== null && !Array.isArray(wert);
}

function text(wert, max) {
  if (typeof wert !== 'string') {
    return null;
  }
  const getrimmt = wert.trim();
  return getrimmt.length === 0 || getrimmt.length > max ? null : getrimmt;
}

function zweisprachig(wert, max) {
  if (!istObjekt(wert)) {
    return null;
  }
  const de = text(wert.de, max);
  const en = text(wert.en, max);
  return de === null || en === null ? null : { de, en };
}

function httpsTeile(adresse) {
  if (typeof adresse !== 'string') {
    return null;
  }
  const treffer = /^https:\/\/([a-z0-9.-]+)(?::\d+)?(\/[^\s]*)?$/i.exec(adresse.trim());
  if (treffer === null) {
    return null;
  }
  return { host: treffer[1].toLowerCase(), rest: treffer[2] ?? '/' };
}

// Schluss-Prüfung Runde 25 (R2, R3): die Kennung immer aus der Adresse, nie
// aus dem Feld `id`; ohne Videopfad kein Video — wie `kennungVon` in der App.
function kennungVon(plattform, host, rest) {
  if (plattform === 'youtube') {
    const kandidat =
      host === 'youtu.be'
        ? /^\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/.exec(rest)?.[1]
        : (/^\/watch\?(?:[^#]*?&)?v=([A-Za-z0-9_-]{11})(?:[&#]|$)/.exec(rest)?.[1] ??
          /^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{11})(?:[/?#]|$)/.exec(rest)?.[1]);
    return kandidat ?? null;
  }
  if (plattform === 'tiktok') {
    return /^\/(?:@[^/?#]+\/)?video\/(\d{1,25})(?:[/?#]|$)/.exec(rest)?.[1] ?? null;
  }
  return /^\/(?:[A-Za-z0-9._]{1,30}\/)?(?:reel|p)\/([A-Za-z0-9_-]{1,40})(?:[/?#]|$)/.exec(rest)?.[1] ?? null;
}

function videoAus(wert) {
  if (!istObjekt(wert) || !VIDEO_PLATTFORMEN.includes(wert.plattform)) {
    return null;
  }
  const plattform = wert.plattform;
  const teile = httpsTeile(wert.url);
  if (teile === null || !GRENZEN.videoHosts[plattform].includes(teile.host)) {
    return null;
  }
  const id = kennungVon(plattform, teile.host, teile.rest);
  if (id === null) {
    return null;
  }
  return {
    plattform,
    url: wert.url.trim(),
    id,
    creator: text(wert.creator, CREATOR_MAX),
  };
}

function videosAus(wert) {
  if (!Array.isArray(wert)) {
    return [];
  }
  const gesehen = new Set();
  const videos = [];
  for (const eintrag of wert) {
    const video = videoAus(eintrag);
    if (video === null || gesehen.has(video.url)) {
      continue;
    }
    gesehen.add(video.url);
    videos.push(video);
    if (videos.length === GRENZEN.videosMax) {
      break;
    }
  }
  return videos;
}

// Stufe 563 — Name und Datum der Quelle, beide optional; ein Feld, das eine
// Regel bricht, fällt allein (dieselben Regeln wie `quelleFelder` in
// `src/domain/trends-datei.ts`).
function quelleFelder(wert, bis) {
  const name = typeof wert.quelleName === 'string' ? wert.quelleName.trim() : '';
  const datum = typeof wert.quelleDatum === 'string' ? wert.quelleDatum.trim() : '';
  const tagGueltig =
    /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(datum) &&
    new Date(`${datum}T00:00:00Z`).toISOString().slice(0, 10) === datum &&
    (bis === null || datum <= bis);
  return {
    ...(name.length > 0 && name.length <= GRENZEN.quelleNameMax ? { quelleName: name } : {}),
    ...(tagGueltig ? { quelleDatum: datum } : {}),
  };
}

function trendAus(wert, bis = null) {
  if (!istObjekt(wert)) {
    return null;
  }
  const id = typeof wert.id === 'string' ? wert.id : '';
  if (id.length === 0 || id.length > GRENZEN.kennungMax || !KENNUNG.test(id)) {
    return null;
  }
  if (!GRENZEN.bereiche.includes(wert.bereich)) {
    return null;
  }
  const titel = zweisprachig(wert.titel, GRENZEN.titelMax);
  const beschreibung = zweisprachig(wert.beschreibung, GRENZEN.beschreibungMax);
  if (titel === null || beschreibung === null) {
    return null;
  }
  if (httpsTeile(wert.quelle) === null) {
    return null;
  }
  const videos = videosAus(wert.videos);
  if (videos.length === 0) {
    return null;
  }
  return {
    id,
    bereich: wert.bereich,
    titel,
    beschreibung,
    quelle: wert.quelle.trim(),
    ...quelleFelder(wert, bis),
    videos,
  };
}

function pruefeTrendListe(wert, bis = null) {
  if (!Array.isArray(wert)) {
    return [];
  }
  const gesehen = new Set();
  const trends = [];
  for (const eintrag of wert) {
    const trend = trendAus(eintrag, bis);
    if (trend === null || gesehen.has(trend.id)) {
      continue;
    }
    gesehen.add(trend.id);
    trends.push(trend);
    if (trends.length === GRENZEN.trendsJePlattformMax) {
      break;
    }
  }
  return trends;
}

// Stufe 999 — der Monat des Inhalts, dieselbe Regel wie `inhaltMonatAus` in
// `src/domain/trends-datei.ts`: ein Monat `JJJJ-MM`, nicht nach `monat`.
// „bei „trends" hat es die Überschrift „trends im november" aber es werden mir
// trends vom oktober angezeigt" (der Nutzer, 08.12.2026)
function inhaltMonatAus(wert, monat) {
  return typeof wert === 'string' && MONAT.test(wert) && wert <= monat ? wert : null;
}

/**
 * Stufe 999 — der Monat, aus dem die Trends eines Laufs stammen: gefragt wird
 * nach den letzten vier Wochen, ihre Mitte liegt 14 Tage vor dem Lauf. Am 1.
 * Dezember ist das der November, bei einem Lauf von Hand am 20. der Dezember.
 */
function inhaltMonatVon(jetzt) {
  return new Date(jetzt.getTime() - 14 * 24 * 60 * 60 * 1000).toISOString().slice(0, 7);
}

function pruefeDatei(json) {
  if (!istObjekt(json) || json.version !== GRENZEN.version) {
    return null;
  }
  if (typeof json.monat !== 'string' || !MONAT.test(json.monat) || typeof json.erzeugtAm !== 'string') {
    return null;
  }
  const plattformen = json.plattformen;
  if (!istObjekt(plattformen) || !GRENZEN.plattformen.every((name) => Array.isArray(plattformen[name]))) {
    return null;
  }
  // Stufe 563 — ein Datum der Quelle nach dem Tag der Datei fällt als Feld.
  const bis = /^\d{4}-\d{2}-\d{2}/.test(json.erzeugtAm) ? json.erzeugtAm.slice(0, 10) : null;
  const tiktok = pruefeTrendListe(plattformen.tiktok, bis);
  const instagram = pruefeTrendListe(plattformen.instagram, bis);
  if (tiktok.length === 0 && instagram.length === 0) {
    return null;
  }
  // Stufe 528 — das optionale Feld `playlists`; leer steht es nicht da.
  const playlists = pruefePlaylists(json.playlists);
  // Stufe 999 — der Monat des Inhalts, optional; ein schiefer fällt allein.
  const inhaltMonat = inhaltMonatAus(json.inhaltMonat, json.monat);
  return {
    version: 1,
    monat: json.monat,
    ...(inhaltMonat === null ? {} : { inhaltMonat }),
    erzeugtAm: json.erzeugtAm,
    plattformen: { tiktok, instagram },
    ...(playlists.length === 0 ? {} : { playlists }),
  };
}

// Stufe 528 — die Playlists des Monats, dieselben Regeln wie `pruefePlaylists`
// in `src/domain/trends-datei.ts`: Titel, Anbieter, ein Link auf eine Playlist
// genau dieses Anbieters, optional ein Bild; schiefe und doppelte fallen.
const PLAYLIST_PFADE = Object.fromEntries(
  Object.entries(GRENZEN.playlistPfade).map(([anbieter, muster]) => [anbieter, new RegExp(muster)]),
);

function playlistAus(wert) {
  if (!istObjekt(wert) || !Object.keys(GRENZEN.playlistHosts).includes(wert.anbieter)) {
    return null;
  }
  const anbieter = wert.anbieter;
  const titel = text(wert.titel, GRENZEN.playlistTitelMax);
  const teile = httpsTeile(wert.url);
  if (
    titel === null ||
    teile === null ||
    wert.url.trim().length > GRENZEN.playlistAdresseMax ||
    !GRENZEN.playlistHosts[anbieter].includes(teile.host) ||
    !PLAYLIST_PFADE[anbieter].test(teile.rest)
  ) {
    return null;
  }
  const bild =
    httpsTeile(wert.bild) !== null && wert.bild.trim().length <= GRENZEN.playlistAdresseMax ? wert.bild.trim() : null;
  return { titel, anbieter, url: wert.url.trim(), bild };
}

function pruefePlaylists(wert) {
  if (!Array.isArray(wert)) {
    return [];
  }
  const gesehen = new Set();
  const playlists = [];
  for (const eintrag of wert) {
    const playlist = playlistAus(eintrag);
    if (playlist === null || gesehen.has(playlist.url)) {
      continue;
    }
    gesehen.add(playlist.url);
    playlists.push(playlist);
    if (playlists.length === GRENZEN.playlistsMax) {
      break;
    }
  }
  return playlists;
}

// ---------------------------------------------------------------------------
// Der Lauf.
// ---------------------------------------------------------------------------

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const TIKTOK_OEMBED = 'https://www.tiktok.com/oembed?url=';
const YOUTUBE_OEMBED = 'https://www.youtube.com/oembed?format=json&url=';
const MODELL = process.env.TRENDS_MODELL || 'claude-sonnet-5-5';
// Runde 39 (01.11.2026): 20 Suchen reichten nicht — die Probe kam mit leeren
// Listen zurück („Mein Suchlimit war nach wenigen Abfragen aufgebraucht").
const SUCHEN_MAX = Number(process.env.TRENDS_SUCHEN_MAX || 40);
const VIDEO_SUCHEN_MAX = 15;
// Stufe 1186 — der kleine Lauf der Woche: ein Drittel der Suchen.
const KLEIN = { suchen: 13, videoSuchen: 5, tageAlt: 42, jePlattform: 8 };
const NAME = 'lompass-trends (Job der Trends; github.com/floooooooo123445/lompass-trends)';

function auftrag(monat, woche = null) {
  // Runde 39: Der Lauf ist am 1. des Monats — „dieser Monat" hatte da noch keine
  // Artikel. Gefragt wird deshalb nach den letzten vier Wochen; `monat` bleibt
  // der Monat der Datei. Stufe 1186: `woche` (JJJJ-MM-TT) macht daraus den
  // kleinen Auftrag über die letzten zwei Wochen.
  const de = woche === null ? `in den letzten vier Wochen (bis Anfang ${monat})` : `in den letzten zwei Wochen (bis ${woche})`;
  const en = woche === null ? `in the last four weeks (up to the start of ${monat})` : `in the last two weeks (up to ${woche})`;
  const spanne = woche === null ? ['3 bis 8 Trends der letzten vier Wochen', '3 to 8 trends of the last four weeks'] : ['2 bis 4 neue Trends der letzten zwei Wochen', '2 to 4 new trends of the last two weeks'];
  return `Du beobachtest TikTok und Instagram und beschreibst, was dort ${de} gelaufen ist und noch läuft. Du beobachtest, du berätst nicht.
You observe TikTok and Instagram and describe what has been trending there ${en} and still is. You observe, you do not advise.

Aufgabe / Task:
- Je Plattform (TikTok, Instagram) ${spanne[0]}; lieber weniger, dafür belegt. For each platform (TikTok, Instagram) ${spanne[1]}; fewer but sourced is better.
- Zuerst Deutschland, Österreich und die Schweiz (DACH); andere Länder nur, wenn der Trend dort nachweislich angekommen ist. Germany, Austria and Switzerland (DACH) first; other countries only if the trend has demonstrably arrived there.
- Nur Trends, über die ein Medium berichtet (Zeitung, Sender, Nachrichtenseite, Fachportal); kein Marketing-Blog, kein Trend-Tool, keine KI-Seite. Only trends a news outlet reports on (newspaper, broadcaster, news site, trade portal); no marketing blog, no trend tool, no AI site.
- Je Trend / per trend: "id" (Kleinbuchstaben, Ziffern, Bindestriche / lowercase, digits, hyphens), "bereich" (genau einer von / exactly one of: ${GRENZEN.bereiche.join(', ')}), "titel" {"de","en"} (höchstens / at most ${GRENZEN.titelMax} Zeichen/characters), "beschreibung" {"de","en"} (ein Satz, höchstens / one sentence, at most ${GRENZEN.beschreibungMax} Zeichen/characters), "quelle" (Pflicht: die https-Adresse des Artikels, in dem du ihn gelesen hast / required: the https address of the article you read it in), "quelleName" (Pflicht: der Name des Mediums, höchstens ${GRENZEN.quelleNameMax} Zeichen / required: the outlet's name, at most ${GRENZEN.quelleNameMax} characters), "quelleDatum" (Pflicht: das Erscheinungsdatum des Artikels, JJJJ-MM-TT / required: the article's publication date, YYYY-MM-DD), "videos": 1 bis 5 öffentliche Videos / 1 to 5 public videos, je / each {"plattform": "youtube"|"tiktok"|"instagram", "url", "id", "creator"}.
- Nimm bevorzugt YouTube-Videos (Shorts), dazu TikTok-Videos; Instagram-Links nur, wenn es nichts anderes gibt. Prefer YouTube videos (Shorts), add TikTok videos; Instagram links only if nothing else exists.
- Nur Adressen, die du wirklich gefunden hast. Erfinde niemals eine Adresse, eine Quelle oder ein Datum. Only addresses you actually found. Never invent an address, a source or a date.
- Keine gefährlichen Trends: nichts, wovor Medien, Behörden, Schulen oder Verkehrsbetriebe warnen, keine Mutproben, nichts, was den Filmenden oder andere gefährdet (seine Freigabe vom 01.11.2026). No dangerous trends: nothing media, authorities, schools or transit operators warn about, no dares, nothing that endangers the person filming or others.
- Kein Rat, kein Marketing, keine Aussage über Personen außer dem Namen des Creators. No advice, no marketing, nothing about people except the creator's name.
- Dazu 3 bis ${GRENZEN.playlistsMax} öffentliche Playlists, die gerade viel gehört werden (Apple Music oder Spotify), je {"titel" (ihr Name beim Anbieter, höchstens ${GRENZEN.playlistTitelMax} Zeichen), "anbieter": "applemusic"|"spotify", "url" (die Adresse der Playlist: https://music.apple.com/<land>/playlist/… oder https://open.spotify.com/playlist/…), "bild" (die https-Adresse ihres Titelbilds, wenn du sie gefunden hast, sonst null)}. Also 3 to ${GRENZEN.playlistsMax} public playlists that are widely played right now (Apple Music or Spotify), each as above. Nur Adressen, die du wirklich gefunden hast / only addresses you actually found.

Antworte nur mit JSON, ohne Text davor oder danach / Answer with JSON only:
{"tiktok": [Trend, …], "instagram": [Trend, …], "playlists": [Playlist, …]}`;
}

function schlafe(ms) {
  return new Promise((fertig) => setTimeout(fertig, ms));
}

// Runde 39: Der erste echte Lauf (01.11.2026) brach mit „fetch failed" ab — ein
// Netzfehler ohne Antwort, die Proben davor liefen durch. Zwei Wiederholungen mit
// Pause; der Grund (`cause.code`) steht im Protokoll.
async function holeMitWiederholung(adresse, optionen) {
  for (let versuch = 1; ; versuch += 1) {
    try {
      return await fetch(adresse, optionen);
    } catch (fehler) {
      console.log(`Abruf ${versuch} fehlgeschlagen: ${fehler.message} ${fehler.cause?.code ?? fehler.cause?.message ?? ''}`);
      if (versuch === 3) throw fehler;
      await schlafe(15000 * versuch);
    }
  }
}

// Stufe 999 — **die Schleife der Unterhaltung.** Der Lauf vom 02.12.2026
// brach ab: erst „Antwort ohne JSON (stop_reason tool_use)", dann 400
// „tool_use ids were found without tool_result blocks". Die Antwort trug einen
// `tool_use`-Block, und die Schleife hängte dahinter nur die Bitte um JSON —
// die API verlangt aber direkt nach jedem `tool_use` sein `tool_result`.
// Seither entscheidet `naechsterSchritt` (rein, ohne Netz; der Test im
// Hauptrepo ruft ihn über `--schritt -`):
//
// - `pause_turn` (die Websuche hat eine lange Runde unterbrochen): die Antwort
//   anhängen und ohne neue Nachricht weiterfragen — der Anbieter setzt fort;
// - offene `tool_use`-Blöcke (`stop_reason` `tool_use`): die Antwort anhängen
//   und je Block ein `tool_result` mit `is_error` — der Job führt selbst kein
//   Werkzeug aus, die Websuche läuft beim Anbieter; die Nachricht trägt nur
//   diese Ergebnisse;
// - Text mit JSON: fertig;
// - Text ohne JSON: um nur das JSON bitten (Runde 39), höchstens zweimal.
//
// Trägt eine Antwort einen `container` (die Websuche filtert in einer
// Code-Umgebung), geht seine Kennung mit jeder weiteren Frage mit.
const RUNDEN_MAX = 10;
const NACHFRAGEN_MAX = 2;
// Runde 67 (08.12.2026) — der Monatslauf endete ohne Text: Das Modell schreibt
// Text zwischen Werkzeugaufrufen als Fortschrittsblock (`thinking`, ohne
// Inhalt zurückgegeben), auch ein JSON, auf das noch eine Suche folgen sollte.
// Die Bitte nennt deshalb die Suchen oben und das ganze JSON.
const NUR_JSON =
  'Antworte jetzt nur mit dem JSON im verlangten Format, vollständig, mit allen Trends aus deinen Suchen oben, ohne Text davor oder danach. Answer now with the complete JSON only, with all trends from your searches above.';
const KEIN_WERKZEUG =
  'Dieses Werkzeug gibt es hier nicht; nutze nur web_search und antworte danach nur mit dem JSON. This tool does not exist here; use web_search only, then answer with the JSON only.';

function hatJson(text) {
  return text.includes('{') && text.lastIndexOf('}') > text.indexOf('{');
}

// Runde 67 (08.12.2026) — der Monatslauf endete wieder mit „Antwort ohne JSON
// (stop_reason tool_use)" und leerem Text: die Antwort trug keinen eigenen
// `tool_use`-Block. Die Websuche (Version 20260209 filtert in einer
// Code-Umgebung beim Anbieter) kann einen `server_tool_use` ohne Ergebnis offen
// lassen; der wird wie `pause_turn` fortgesetzt — die Antwort anhängen, ohne
// neue Nachricht. Das Protokoll nennt seither die Blockarten jeder Antwort, die
// nicht fertig ist (`bloeckeVon`).
function offeneServerWerkzeuge(inhalt) {
  const beantwortet = new Set(
    inhalt.filter((block) => istObjekt(block) && typeof block.tool_use_id === 'string').map((block) => block.tool_use_id),
  );
  return inhalt.filter((block) => istObjekt(block) && block.type === 'server_tool_use' && !beantwortet.has(block.id));
}

export function bloeckeVon(daten) {
  const inhalt = Array.isArray(daten?.content) ? daten.content : [];
  return inhalt
    .map((block) => (istObjekt(block) ? (typeof block.name === 'string' ? `${block.type}:${block.name}` : String(block.type)) : typeof block))
    .join(', ');
}

export function naechsterSchritt(nachrichten, daten) {
  const inhalt = Array.isArray(daten?.content) ? daten.content : [];
  const mitAntwort = [...nachrichten, { role: 'assistant', content: inhalt }];
  if (daten?.stop_reason === 'pause_turn') {
    return { art: 'weiter', nachrichten: mitAntwort };
  }
  const offen = inhalt.filter((block) => istObjekt(block) && block.type === 'tool_use');
  if (offen.length > 0) {
    return {
      art: 'weiter',
      nachrichten: [
        ...mitAntwort,
        {
          role: 'user',
          content: offen.map((block) => ({ type: 'tool_result', tool_use_id: block.id, is_error: true, content: KEIN_WERKZEUG })),
        },
      ],
    };
  }
  if (daten?.stop_reason === 'tool_use' && offeneServerWerkzeuge(inhalt).length > 0) {
    return { art: 'weiter', nachrichten: mitAntwort };
  }
  const text = inhalt
    .filter((block) => istObjekt(block) && block.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text)
    .join('');
  if (hatJson(text)) {
    return { art: 'fertig', text };
  }
  return { art: 'nachfragen', text, nachrichten: [...mitAntwort, { role: 'user', content: NUR_JSON }] };
}

// Runde 39: `inhalt` und `domains` für den zweiten Schritt (Videos je Trend),
// sonst wie bisher der Auftrag des Monats ohne Domänen-Grenze.
async function frageAnthropic(schluessel, monat, inhalt = auftrag(monat), domains = null, klein = false) {
  let nachrichten = [{ role: 'user', content: inhalt }];
  let behaelter = null;
  let nachgefragt = 0;
  for (let runde = 0; runde < RUNDEN_MAX; runde += 1) {
    const antwort = await holeMitWiederholung(ANTHROPIC, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': schluessel,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODELL,
        max_tokens: 16000,
        tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: domains ? (klein ? KLEIN.videoSuchen : VIDEO_SUCHEN_MAX) : klein ? KLEIN.suchen : SUCHEN_MAX, ...(domains ? { allowed_domains: domains } : {}) }],
        ...(behaelter === null ? {} : { container: behaelter }),
        messages: nachrichten,
      }),
    });
    if (!antwort.ok) {
      throw new Error(`Anthropic antwortet ${antwort.status}: ${(await antwort.text()).slice(0, 300)}`);
    }
    const daten = await antwort.json();
    if (typeof daten?.container?.id === 'string') behaelter = daten.container.id;
    const schritt = naechsterSchritt(nachrichten, daten);
    if (schritt.art === 'fertig') return schritt.text;
    if (schritt.art === 'weiter') {
      if (daten?.stop_reason !== 'pause_turn') console.log(`Runde ${runde + 1}: stop_reason ${daten?.stop_reason}, weiter (${bloeckeVon(daten)}).`);
      nachrichten = schritt.nachrichten;
      continue;
    }
    // Runde 39: Die vierte Probe endete mit Text ohne JSON. Dann geht dieselbe
    // Unterhaltung weiter mit der Bitte um nur das JSON.
    console.log(`Antwort ohne JSON (stop_reason ${daten?.stop_reason}; Blöcke ${bloeckeVon(daten)}): ${schritt.text.slice(0, 800)}`);
    if (nachgefragt === NACHFRAGEN_MAX) return schritt.text;
    nachgefragt += 1;
    nachrichten = schritt.nachrichten;
  }
  throw new Error(`Die Websuche kam in ${RUNDEN_MAX} Runden nicht zu Ende.`);
}

function jsonAus(text) {
  const anfang = text.indexOf('{');
  const ende = text.lastIndexOf('}');
  if (anfang < 0 || ende <= anfang) {
    throw new Error('Die Antwort enthält kein JSON.');
  }
  return JSON.parse(text.slice(anfang, ende + 1));
}

/**
 * Der Creator aus einer oEmbed-Antwort (Schluss-Prüfung Runde 25, R1, harte
 * Regel 1): TikTok `author_unique_id`, sonst `author_name`; YouTube
 * `author_name`; Instagram wird nicht gefragt und bekommt keinen. Den Namen
 * aus der Antwort des Modells übernimmt der Job nicht mehr — er stand ungeprüft
 * unter einem echten Video.
 */
function creatorAusOembed(plattform, daten) {
  if (plattform === 'instagram' || !istObjekt(daten)) {
    return null;
  }
  const roh =
    (plattform === 'tiktok' ? text(daten.author_unique_id, CREATOR_MAX) : null) ??
    text(daten.author_name, CREATOR_MAX);
  return roh === null ? null : text(roh.replace(/^@+/, ''), CREATOR_MAX);
}

/**
 * Fragt oEmbed nach einem Video — `lebt`, wenn es öffentlich antwortet, und
 * der Creator aus der Antwort. Instagram bleibt ungeprüft und ohne Creator.
 */
async function pruefeVideo(video) {
  if (video.plattform === 'instagram') {
    return { lebt: true, creator: null };
  }
  const basis = video.plattform === 'tiktok' ? TIKTOK_OEMBED : YOUTUBE_OEMBED;
  try {
    const antwort = await fetch(`${basis}${encodeURIComponent(video.url)}`, { headers: { 'user-agent': NAME } });
    if (!antwort.ok) {
      return { lebt: false, creator: null };
    }
    const daten = await antwort.json();
    return { lebt: istObjekt(daten), creator: creatorAusOembed(video.plattform, daten) };
  } catch {
    return { lebt: false, creator: null };
  } finally {
    // Eine Anfrage je Sekunde — höflich wie der Abruf der App.
    await schlafe(1000);
  }
}

async function nurLebendeVideos(trends) {
  const geprueft = [];
  for (const trend of trends) {
    const videos = [];
    for (const video of trend.videos) {
      const pruefung = await pruefeVideo(video);
      if (pruefung.lebt) {
        videos.push({ ...video, creator: pruefung.creator });
      }
    }
    geprueft.push({ ...trend, videos });
  }
  return geprueft;
}

// Stufe 563 — **die Probe am Rechner** (harte Regel 6, Nachtrag 563 am
// Vermerk 415): `node erzeuge.mjs --probe <pfad>` läuft wie der Monatsjob,
// schreibt die geprüfte Datei aber nur an `<pfad>` — **außerhalb des Repos**,
// ohne Archiv und ohne Commit (committen tut ohnehin nur der Workflow). Der
// Schlüssel kommt aus `ANTHROPIC_API_KEY` oder aus der Datei, die
// `ANTHROPIC_API_KEY_DATEI` nennt (auch sie außerhalb des Repos).

/** Die Wurzel des Repos, in dem dieses Skript liegt — das erste Verzeichnis darüber mit `.git`. */
function repoWurzel() {
  let ordner = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    if (existsSync(join(ordner, '.git'))) return ordner;
    const darueber = dirname(ordner);
    if (darueber === ordner) return dirname(fileURLToPath(import.meta.url));
    ordner = darueber;
  }
}

/** Ob ein Pfad im Repo liegt (dann schreibt die Probe nicht). */
export function liegtImRepo(pfad, wurzel = repoWurzel()) {
  const ziel = resolve(pfad).toLowerCase();
  const repo = resolve(wurzel).toLowerCase();
  return ziel === repo || ziel.startsWith(`${repo}${sep}`);
}

function schluesselAusUmgebung() {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  const datei = process.env.ANTHROPIC_API_KEY_DATEI;
  if (datei) {
    if (liegtImRepo(datei)) {
      throw new Error('ANTHROPIC_API_KEY_DATEI liegt im Repo — der Schlüssel gehört außerhalb.');
    }
    return readFileSync(datei, 'utf8').trim();
  }
  return '';
}

// Runde 39 (01.11.2026) — **der zweite Schritt: Videos je Trend.** Die erste
// Suche findet Trends in Medien, aber kaum Video-Adressen (Probe vom 01.11.:
// sechs belegte Trends, alle mit `videos: []`). Deshalb sucht je Plattform eine
// zweite Anfrage nur auf deren Domäne nach Videos zu genau diesen Trends; die
// Adressen prüft danach wie immer oEmbed.
const VIDEO_SUCHE = [
  { plattform: 'youtube', domains: ['youtube.com', 'www.youtube.com'], art: 'YouTube-Videos oder -Shorts (https://www.youtube.com/watch?v=… oder /shorts/…)' },
  { plattform: 'tiktok', domains: ['tiktok.com', 'www.tiktok.com'], art: 'TikTok-Videos (https://www.tiktok.com/@konto/video/…)' },
];

function videoAuftrag(trends, art) {
  const liste = trends.map((t) => ({ id: t.id, titel: t.titel?.de ?? '', beschreibung: t.beschreibung?.de ?? '' }));
  return `Finde zu jedem dieser Social-Media-Trends 1 bis 3 öffentliche ${art}, die genau diesen Trend zeigen. Find 1 to 3 public videos per trend that show exactly this trend.
Nur Adressen, die du in den Suchergebnissen wirklich gefunden hast; erfinde nie eine Adresse. Findest du zu einem Trend nichts Passendes, lass ihn weg. Only addresses you actually found; never invent one. If nothing fits a trend, leave it out.
Trends: ${JSON.stringify(liste)}
Antworte nur mit JSON / Answer with JSON only: {"<id>": [{"url": "…", "creator": "…"}], …}`;
}

async function videosErgaenzen(schluessel, monat, roh, klein = false) {
  const trends = GRENZEN.plattformen.flatMap((p) => (Array.isArray(roh[p]) ? roh[p] : [])).filter(istObjekt);
  if (trends.length === 0) return;
  for (const suche of VIDEO_SUCHE) {
    let gefunden;
    try {
      gefunden = jsonAus(await frageAnthropic(schluessel, monat, videoAuftrag(trends, suche.art), suche.domains, klein));
    } catch (fehler) {
      console.log(`Videosuche ${suche.plattform}: ${fehler.message}`);
      continue;
    }
    for (const trend of trends) {
      const neu = Array.isArray(gefunden?.[trend.id]) ? gefunden[trend.id] : [];
      const videos = Array.isArray(trend.videos) ? trend.videos : [];
      for (const v of neu) {
        if (istObjekt(v) && typeof v.url === 'string') videos.push({ plattform: suche.plattform, url: v.url, creator: v.creator ?? '' });
      }
      trend.videos = videos;
    }
  }
}

/** Runde 39 — warum ein Trend der Antwort fiel (nur für das Protokoll der Probe). */
function grundGegen(wert) {
  if (!istObjekt(wert)) return 'kein Objekt';
  const id = typeof wert.id === 'string' ? wert.id : '';
  if (id.length === 0 || id.length > GRENZEN.kennungMax || !KENNUNG.test(id)) return `Kennung ${JSON.stringify(wert.id)}`;
  if (!GRENZEN.bereiche.includes(wert.bereich)) return `Bereich ${JSON.stringify(wert.bereich)}`;
  if (zweisprachig(wert.titel, GRENZEN.titelMax) === null) return 'Titel';
  if (zweisprachig(wert.beschreibung, GRENZEN.beschreibungMax) === null) return 'Beschreibung';
  if (httpsTeile(wert.quelle) === null) return `Quelle ${JSON.stringify(wert.quelle)}`;
  if (videosAus(wert.videos).length === 0) return `Videos ${JSON.stringify(wert.videos)?.slice(0, 300)}`;
  return 'ok';
}

function probeBefund(roh) {
  const zeilen = [`Schlüssel der Antwort: ${istObjekt(roh) ? Object.keys(roh).join(', ') : typeof roh}`];
  for (const plattform of ['tiktok', 'instagram']) {
    const liste = istObjekt(roh) && Array.isArray(roh[plattform]) ? roh[plattform] : null;
    zeilen.push(`${plattform}: ${liste === null ? 'keine Liste' : `${liste.length} Einträge`}`);
    for (const eintrag of liste ?? []) zeilen.push(`  - ${istObjekt(eintrag) ? eintrag.id : '?'}: ${grundGegen(eintrag)}`);
  }
  zeilen.push(`Roh (gekürzt): ${JSON.stringify(roh).slice(0, 6000)}`);
  return zeilen.join('\n');
}

/**
 * Stufe 1186 — die Datei der Woche: die neuen Trends zuerst, dahinter die der
 * letzten Läufe, solange ihre Quelle höchstens sechs Wochen alt ist (ohne Datum:
 * solange die alte Datei es ist), höchstens acht je Plattform, jede Kennung und
 * jede Quelle einmal. Findet der kleine Lauf keine Playlists, bleiben die alten.
 */
function zusammen(neu, alt) {
  if (alt === null) return neu;
  const grenze = new Date(Date.parse(neu.erzeugtAm) - KLEIN.tageAlt * 86400000).toISOString().slice(0, 10);
  const plattformen = {};
  for (const name of GRENZEN.plattformen) {
    const liste = [...neu.plattformen[name]];
    for (const trend of alt.plattformen[name]) {
      const doppelt = liste.some((eins) => eins.id === trend.id || eins.quelle === trend.quelle);
      if (!doppelt && (trend.quelleDatum ?? alt.erzeugtAm.slice(0, 10)) >= grenze) liste.push(trend);
    }
    plattformen[name] = liste.slice(0, Math.max(KLEIN.jePlattform, neu.plattformen[name].length));
  }
  const playlists = neu.playlists ?? alt.playlists;
  return { ...neu, plattformen, ...(playlists === undefined ? {} : { playlists }) };
}

function alteDatei(wurzel) {
  const pfad = join(wurzel, 'aktuell.json');
  return existsSync(pfad) ? pruefeDatei(JSON.parse(readFileSync(pfad, 'utf8'))) : null;
}

async function lauf(probe = null, klein = false) {
  if (probe !== null && liegtImRepo(probe)) {
    throw new Error('Die Probe schreibt nur außerhalb des Repos — bitte einen Pfad außerhalb nennen.');
  }
  const schluessel = schluesselAusUmgebung();
  if (!schluessel) {
    throw new Error(
      probe === null
        ? 'ANTHROPIC_API_KEY fehlt (Secret im Repo setzen).'
        : 'ANTHROPIC_API_KEY fehlt (Umgebungsvariable oder ANTHROPIC_API_KEY_DATEI außerhalb des Repos).',
    );
  }
  const jetzt = new Date();
  const monat = jetzt.toISOString().slice(0, 7);
  // Runde 67 (08.12.2026) — **ein zweiter Versuch.** Der Lauf vom 08.12. brachte
  // nach der Bitte um nur das JSON keinen Trend, die Probe eine Stunde davor
  // vier. Bleibt im ersten Versuch nichts Brauchbares, fragt der Job einmal neu,
  // mit frischer Unterhaltung; das Protokoll zeigt, woran der erste scheiterte.
  let fehler = null;
  for (let versuch = 1; versuch <= VERSUCHE_MAX; versuch += 1) {
    try {
      await einVersuch(schluessel, monat, jetzt, probe, klein);
      return;
    } catch (grund) {
      fehler = grund;
      console.log(`Versuch ${versuch}: ${grund.message}`);
    }
  }
  throw fehler;
}

const VERSUCHE_MAX = 2;

async function einVersuch(schluessel, monat, jetzt, probe, klein) {
  const inhaltDesAuftrags = klein ? auftrag(monat, jetzt.toISOString().slice(0, 10)) : auftrag(monat);
  const roh = jsonAus(await frageAnthropic(schluessel, monat, inhaltDesAuftrags, null, klein));
  await videosErgaenzen(schluessel, monat, roh, klein);

  const vorab = pruefeDatei({
    version: 1,
    monat,
    // Stufe 999 — der Monat des Inhalts für die Überschrift der App.
    // Der kleine Lauf (Stufe 1186) blickt nur zwei Wochen zurück: sein Monat.
    inhaltMonat: klein ? monat : inhaltMonatVon(jetzt),
    erzeugtAm: jetzt.toISOString(),
    plattformen: { tiktok: roh.tiktok, instagram: roh.instagram },
    // Stufe 528
    playlists: roh.playlists,
  });
  if (vorab === null) {
    // Runde 39: In der Probe zeigt das Protokoll, woran es lag — die rohe Antwort
    // (ohne Schlüssel) und je Trend der erste Grund, aus dem er fiel. Seit
    // Runde 67 auch im vollen Lauf (die Antwort des Modells trägt nichts Geheimes).
    console.log(probeBefund(roh));
    throw new Error('Die Antwort trägt keinen brauchbaren Trend.');
  }

  const wurzel = dirname(fileURLToPath(import.meta.url));
  const geprueft = pruefeDatei({
    ...vorab,
    plattformen: {
      tiktok: await nurLebendeVideos(vorab.plattformen.tiktok),
      instagram: await nurLebendeVideos(vorab.plattformen.instagram),
    },
  });
  // Stufe 1186: In der Woche muss mindestens einer neu sein, die übrigen kommen aus den letzten Läufen.
  const datei = klein && geprueft !== null ? zusammen(geprueft, alteDatei(wurzel)) : geprueft;
  // Runde 39: Mindestens drei Trends zusammen — die App mischt TikTok und Instagram
  // ohnehin („Bitte tiktok und instagram mischen das braucht es nicht zu unterteilen“,
  // der Nutzer); Medien berichten über Instagram seltener (Probe vom 01.11.: 0 Trends).
  // Sonst bleibt die alte Datei.
  if (probe !== null) {
    for (const p of GRENZEN.plattformen) {
      console.log(`${p}: ${vorab.plattformen[p].length} Trends vor der Videoprüfung, ${datei?.plattformen?.[p]?.length ?? 0} danach`);
      for (const t of vorab.plattformen[p]) console.log(`  - ${t.id}: ${t.videos.map((v) => v.url).join(' ')}`);
    }
  }
  if (datei === null || datei.plattformen.tiktok.length + datei.plattformen.instagram.length < 3) {
    throw new Error('Nach der Prüfung der Videos bleiben keine drei Trends. Die alte Datei bleibt.');
  }

  const inhalt = `${JSON.stringify(datei, null, 2)}\n`;
  // Stufe 563 — die Probe: nur an den Pfad außerhalb des Repos, sonst nichts.
  if (probe !== null) {
    writeFileSync(resolve(probe), inhalt);
    const zeilen = [...datei.plattformen.tiktok, ...datei.plattformen.instagram].map(
      (trend) => `- ${trend.titel.de} — ${trend.quelleName ?? trend.quelle}${trend.quelleDatum ? `, ${trend.quelleDatum}` : ''} (${trend.quelle})`,
    );
    console.log(`Probe ${monat}: ${zeilen.length} Trends in ${resolve(probe)}\n${zeilen.join('\n')}`);
    return;
  }
  mkdirSync(join(wurzel, 'archiv'), { recursive: true });
  writeFileSync(join(wurzel, 'aktuell.json'), inhalt);
  writeFileSync(join(wurzel, 'archiv', `${monat}.json`), inhalt);
  console.log(
    `Trends ${monat}: ${datei.plattformen.tiktok.length} TikTok, ${datei.plattformen.instagram.length} Instagram.`,
  );
}

async function pruefeStdin() {
  const json = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(pruefeDatei(json)));
}

// Runde 25 (R1): liest `{ plattform, antwort }` von stdin und schreibt den
// Creator, den der Job aus dieser oEmbed-Antwort nähme — ohne Netz, für den
// Test im Hauptrepo.
async function creatorStdin() {
  const { plattform, antwort } = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(creatorAusOembed(plattform, antwort)));
}

// Stufe 563 — der Auftrag eines Monats auf stdout, ohne Netz (für den Test im Hauptrepo).
async function auftragAusgeben() {
  process.stdout.write(auftrag(process.argv[3] ?? new Date().toISOString().slice(0, 7), process.argv[4] ?? null));
}

// Stufe 999 — der nächste Schritt der Unterhaltung zu `{ nachrichten, antwort }`
// von stdin, und der Monat des Inhalts zu einem Zeitpunkt; beides ohne Netz,
// für den Test im Hauptrepo.
async function schrittStdin() {
  const { nachrichten, antwort } = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(naechsterSchritt(nachrichten, antwort)));
}

// Stufe 1186 — die Datei der Woche aus `{ neu, alt }` von stdin, ohne Netz.
async function zusammenStdin() {
  const { neu, alt } = JSON.parse(readFileSync(0, 'utf8'));
  process.stdout.write(JSON.stringify(pruefeDatei(zusammen(neu, alt))));
}

async function inhaltMonatAusgeben() {
  process.stdout.write(inhaltMonatVon(new Date(process.argv[3] ?? Date.now())));
}

const ablauf =
  process.argv[2] === '--pruefe'
    ? pruefeStdin()
    : process.argv[2] === '--creator'
      ? creatorStdin()
      : process.argv[2] === '--auftrag'
        ? auftragAusgeben()
        : process.argv[2] === '--schritt'
          ? schrittStdin()
          : process.argv[2] === '--inhaltmonat'
            ? inhaltMonatAusgeben()
            : process.argv[2] === '--probe'
              ? lauf(process.argv[3] ?? '')
              : process.argv[2] === '--zusammen'
                ? zusammenStdin()
                : lauf(null, process.argv[2] === '--woche');
ablauf.catch((fehler) => {
  console.error(fehler instanceof Error ? fehler.message : fehler);
  process.exit(1);
});
