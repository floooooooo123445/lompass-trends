// Stufe 1193 — die Termine der Festivals, einmal im Monat für alle aufgefrischt.
//
// > „Beides": Festivalliste ausbauen, monatlicher Lauf in `lompass-trends` (sein KI-Guthaben) frischt die Termine auf;
// > „Festivals ohne Termin: „Termin noch offen" mit üblichem Monat." (der Nutzer, 30.12.2026)
//
// Dieses Skript läuft im öffentlichen Repo `lompass-trends` als GitHub-Job (`.github/workflows/festivals-monat.yml`), am
// 3. jedes Monats. Es fragt die Messages-API von Anthropic mit Websuche nach den Tagen der nächsten Ausgabe der Festivals,
// von denen die App nur den üblichen Monat kennt (`festivals-quellen.json`), liest zu jedem Termin bis zu drei genannte
// Seiten und schreibt, was eine davon auf den Tag belegt (Stufe 1193d), nach `festivals/aktuell.json`. Der Schlüssel kommt als Secret `ANTHROPIC_API_KEY` herein; er liegt nie im Repo und nie in der
// App (harte Regel 6, Nachtrag 1193). Hinaus gehen nur Name, Stadt, Land, Monat und Seite der Festivals.
//
// Node 22, keine Abhängigkeit.
//
//   node festivals.mjs                   der Lauf (braucht ANTHROPIC_API_KEY)
//   node festivals.mjs --probe           dasselbe, schreibt aber nichts und zeigt die Tage mit ihrer Seite
//   node festivals.mjs --auftrag [Tag]   der Auftrag der ersten Frage an diesem Tag, ohne Netz
//   node festivals.mjs --pruefe -        prüft eine Datei von stdin wie die App, ohne Netz (`null` für keine)
//   node --test                          die Tests der reinen Teile (`festivals.test.mjs`)
//
// **Die Regeln der Datei sind eine Kopie** von `src/domain/reisen/festivals-datei.ts` in der App. Der Test
// `src/domain/__tests__/festivals-datei-vorlage.test.ts` im Hauptrepo lässt beide Prüfungen über dieselben Eingaben laufen
// und vergleicht `festivals-quellen.json` mit der Liste der App (`node tools/trends/festivals-quellen.mjs` schreibt sie neu).

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { GESPERRTE_HOSTS, heuteInBerlin, robotsErlaubt, robotsRegeln } from './nahe.mjs';

// --- Kopie der Regeln der App (src/domain/reisen/festivals-datei.ts) ---------

export const AUSGABEN_MAX = 1500;
export const AUSGABE_TAGE_MAX = 130;
const QUELLE_MAX = 500;
const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
const KENNUNG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const istObjekt = (wert) => typeof wert === 'object' && wert !== null && !Array.isArray(wert);

function istTag(wert) {
  if (typeof wert !== 'string' || !TAG.test(wert)) return false;
  const datum = new Date(`${wert}T00:00:00Z`);
  return !Number.isNaN(datum.getTime()) && datum.toISOString().slice(0, 10) === wert;
}

const tageZwischen = (von, bis) => Math.round((Date.parse(`${bis}T00:00:00Z`) - Date.parse(`${von}T00:00:00Z`)) / 86_400_000);

/** Eine öffentliche https-Seite, die nicht auf einer Plattform liegt; sonst `null`. */
export function belegSeite(wert) {
  if (typeof wert !== 'string' || wert.length > QUELLE_MAX || !/^https:\/\/[^\s]+$/i.test(wert)) return null;
  const host = /^https:\/\/([^/?#]+)/i.exec(wert)?.[1]?.toLowerCase() ?? '';
  const gueltig = /^[a-z0-9.-]+\.[a-z0-9-]{2,}$/.test(host);
  return !gueltig || GESPERRTE_HOSTS.some((gesperrt) => host === gesperrt || host.endsWith(`.${gesperrt}`)) ? null : wert;
}

/** Die Tage einer Ausgabe, streng gelesen; `null`, sobald ein Feld fehlt oder nicht stimmt. */
export function pruefeTage(roh) {
  if (!istObjekt(roh) || typeof roh.id !== 'string' || !KENNUNG.test(roh.id)) return null;
  const { von, bis, geprueftAm } = roh;
  const quelle = belegSeite(roh.quelle);
  if (!istTag(von) || !istTag(bis) || !istTag(geprueftAm) || quelle === null || bis < von || tageZwischen(von, bis) + 1 > AUSGABE_TAGE_MAX) {
    return null;
  }
  return { id: roh.id, von, bis, quelle, geprueftAm };
}

/** Die ganze Datei, geprüft; `null` ohne Monat, mit fremder Version oder ohne eine brauchbare Zeile. */
export function pruefeDatei(json) {
  if (!istObjekt(json) || json.version !== 1 || typeof json.monat !== 'string' || !MONAT.test(json.monat)) return null;
  const ausgaben = (Array.isArray(json.ausgaben) ? json.ausgaben : []).slice(0, AUSGABEN_MAX).flatMap((zeile) => {
    const tage = pruefeTage(zeile);
    return tage === null ? [] : [tage];
  });
  return ausgaben.length === 0 ? null : { monat: json.monat, ausgaben };
}

// --- Wonach gefragt wird ----------------------------------------------------

/** Höchstens so viele Festivals je Lauf; die übrigen nimmt der nächste Monat. */
export const FESTIVALS_JE_LAUF = 60;
export const FESTIVALS_JE_FRAGE = 10;
/** Höchstens so viele Suchen je Frage, also 72 je Lauf. */
export const SUCHEN_JE_FRAGE = 12;
// Stufe 1193d
/** So viele Seiten je Termin liest der Job höchstens; die erste, die beide Tage nennt, ist die Quelle. */
export const QUELLEN_JE_TERMIN = 3;
/** So viele Monate im Voraus: Früher stehen Tage selten fest. */
export const MONATE_VORAUS = 11;

export function pruefeQuelle(roh) {
  if (!istObjekt(roh) || typeof roh.id !== 'string' || !KENNUNG.test(roh.id)) return null;
  const worte = [roh.titel, roh.stadt, roh.land];
  const monate = Array.isArray(roh.monate) && roh.monate.length > 0 && roh.monate.every((zahl) => Number.isInteger(zahl) && zahl >= 1 && zahl <= 12);
  if (!worte.every((wort) => typeof wort === 'string' && wort.trim() !== '') || !monate || belegSeite(roh.quelle) === null) return null;
  return {
    id: roh.id,
    titel: roh.titel,
    stadt: roh.stadt,
    land: roh.land,
    monate: roh.monate,
    ...(roh.jahre === 'gerade' || roh.jahre === 'ungerade' ? { jahre: roh.jahre } : {}),
    quelle: roh.quelle,
    bekannt: Array.isArray(roh.bekannt) ? roh.bekannt.filter(Number.isInteger) : [],
  };
}

/** Das Jahr der nächsten Ausgabe, deren übliche Zeit nicht vorbei ist. */
export function naechstesJahr({ monate, jahre }, heute) {
  const [jahr, monat] = [Number(heute.slice(0, 4)), Number(heute.slice(5, 7))];
  let naechstes = monat <= Math.max(...monate) ? jahr : jahr + 1;
  if (jahre !== undefined && (naechstes % 2 === 0) !== (jahre === 'gerade')) naechstes += 1;
  return naechstes;
}

/**
 * **Welche Festivals dieser Lauf fragt:** deren nächste Ausgabe in den kommenden {@link MONATE_VORAUS} Monaten liegt und
 * noch keine Tage hat, weder in der App (`bekannt`) noch in der Datei. Zuerst, wonach am längsten nicht gefragt wurde
 * (`gefragt`: Kennung → Monat), dann die nächsten.
 */
export function waehle(festivals, datei, gefragt, heute) {
  const jetzt = Number(heute.slice(0, 4)) * 12 + Number(heute.slice(5, 7));
  const hat = new Set((datei?.ausgaben ?? []).map(({ id, von }) => `${id}|${von.slice(0, 4)}`));
  return festivals
    .map((festival) => {
      const jahr = naechstesJahr(festival, heute);
      return { ...festival, jahr, abstand: jahr * 12 + Math.min(...festival.monate) - jetzt };
    })
    .filter(({ id, jahr, abstand, bekannt }) => abstand <= MONATE_VORAUS && !bekannt.includes(jahr) && !hat.has(`${id}|${jahr}`))
    .sort((a, b) => (gefragt[a.id] ?? '').localeCompare(gefragt[b.id] ?? '') || a.abstand - b.abstand || a.id.localeCompare(b.id))
    .slice(0, FESTIVALS_JE_LAUF);
}

export function inTeile(liste, groesse) {
  return Array.from({ length: Math.ceil(liste.length / groesse) }, (_, i) => liste.slice(i * groesse, (i + 1) * groesse));
}

const MONATSNAMEN = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

export function auftrag(teil, heute) {
  const liste = teil.map(({ id, titel, stadt, land, monate, quelle, jahr }) => ({
    id,
    titel,
    stadt,
    land,
    jahr,
    ueblich: monate.map((monat) => MONATSNAMEN[monat - 1]).join(' bis '),
    seite: quelle,
  }));
  return `Heute ist der ${heute}. Suche für jedes Festival unten die Tage seiner Ausgabe im genannten Jahr. Nutze dafür web_search, höchstens ${SUCHEN_JE_FRAGE} Suchen für alle zusammen; beginne mit der genannten Seite.

Festivals:
${JSON.stringify(liste, null, 1)}

Regeln:
- Nur, was eine Seite belegt, die du in dieser Suche gelesen hast. "quellen" sind die Adressen von einer bis ${QUELLEN_JE_TERMIN} solchen Seiten, die verlässlichste zuerst: die des Festivals, der Stadt, des Veranstalters, einer Zeitung oder eines verlässlichen Kalenders. Jede nennt selbst den ersten und den letzten Tag. Du erfindest kein Datum und keine Adresse.
- Der Termin gilt für das genannte Jahr und steht so auf der Seite. Den Termin einer früheren Ausgabe überträgst du nie.
- Steht der Termin noch nicht fest, fällt die Ausgabe aus oder widersprechen sich die Seiten, lässt du das Festival weg.
- "von" ist der erste, "bis" der letzte Tag, beide als JJJJ-MM-TT. Ein Tag allein steht in beiden Feldern.
- Es zählen die Haupttage, für die man hinfährt. Beginnt die Saison Wochen vorher oder läuft vorab ein Rahmenprogramm in der Stadt, lässt du das weg: beim Karneval zählen die Tage der großen Umzüge am Ende, nicht die Eröffnung im Januar, beim Musikfestival die Konzerttage. Ein Fest, das die ganze Zeit sein volles Programm spielt (Festspiele, Fringe), behält seinen ersten und letzten Tag.
- Keine Seite von Facebook, Instagram, TikTok, X, YouTube oder Threads als Quelle.

Antworte nur mit diesem JSON, ohne Text davor oder danach. Ohne einen einzigen belegten Termin ist die Liste leer:
{"ausgaben": [{"id": "<id von oben>", "von": "JJJJ-MM-TT", "bis": "JJJJ-MM-TT", "quellen": ["https://…"]}]}`;
}

/**
 * Was die Antwort nennt: nur Festivals aus der Frage, im gefragten Jahr, höchstens einen Monat neben der üblichen Zeit, je
 * mit den Seiten, die der Job danach liest (`seiten`).
 */
export function ausgabenAus(antwort, teil, heute) {
  const gesehen = new Set();
  return (istObjekt(antwort) && Array.isArray(antwort.ausgaben) ? antwort.ausgaben : []).flatMap((roh) => {
    const genannt = istObjekt(roh) ? (Array.isArray(roh.quellen) ? roh.quellen : [roh.quelle]) : [];
    const seiten = [...new Set(genannt)].filter((seite) => belegSeite(seite) !== null).slice(0, QUELLEN_JE_TERMIN);
    const tage = istObjekt(roh) ? pruefeTage({ ...roh, quelle: seiten[0], geprueftAm: heute }) : null;
    const festival = tage === null ? undefined : teil.find(({ id }) => id === tage.id);
    if (festival === undefined || gesehen.has(tage.id) || tage.bis < heute || Number(tage.von.slice(0, 4)) !== festival.jahr) return [];
    const monat = Number(tage.von.slice(5, 7));
    if (monat < Math.min(...festival.monate) - 1 || monat > Math.max(...festival.monate) + 1) return [];
    gesehen.add(tage.id);
    return [{ ...tage, seiten }];
  });
}

/** Was in Seiten an benannten Zeichen vorkommt, soweit es Monatsnamen und Spannen betrifft. */
const ZEICHEN = { nbsp: ' ', thinsp: ' ', ensp: ' ', emsp: ' ', ndash: '–', mdash: '—', minus: '-', amp: '&', auml: 'ä', ouml: 'ö', uuml: 'ü', eacute: 'é', egrave: 'è', ecirc: 'ê', ucirc: 'û', ccedil: 'ç', aacute: 'á', oacute: 'ó', uacute: 'ú', iacute: 'í' };
const zeichen = (nummer) => (nummer > 0 && nummer <= 0x10ffff ? String.fromCodePoint(nummer) : ' ');

/** Der Text einer Seite ohne Auszeichnung und Skripte. */
const nurText = (html) =>
  html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, zahl) => zeichen(Number.parseInt(zahl, 16)))
    .replace(/&#(\d+);/g, (_, zahl) => zeichen(Number(zahl)))
    .replace(/&([a-z]+);/gi, (ganz, name) => ZEICHEN[name.toLowerCase()] ?? ganz)
    .replace(/\s+/g, ' ');
/** Unter so vielen Zeichen ist eine Seite erst im Browser gefüllt; dann sagt ihr Text nichts. */
const SEITE_LEER = 400;

// Stufe 1193d — „beheb die zwei schwächen beim festival lauf auch gleich" (der Nutzer, 01.01.2027): Bis dahin genügte das
// Jahr irgendwo auf der Seite, und eine Seite, die der Job nicht lesen konnte, ließ den Termin stehen.
/** In diesen Sprachen kennt der Job die Monate; Node bringt ihre Namen mit. */
const SPRACHEN = ['de', 'en', 'fr', 'it', 'es', 'ca', 'pt', 'nl', 'da', 'sv', 'nb', 'fi', 'is', 'et', 'lv', 'lt', 'pl', 'cs', 'sk', 'sl', 'hr', 'sr', 'sr-Latn', 'bs', 'mk', 'sq', 'bg', 'ro', 'hu', 'el', 'tr', 'uk', 'ru', 'id', 'vi', 'ja', 'ko', 'zh'];
/** Ein Monat, der auf der Seite als Zahl stand, nach {@link mitMonatszahlen}. */
const alsZahl = (monat) => `§${monat}§`;
/** So weit (Zeichen) um den Monat stehen beide Tage und, wenn die Stelle eines nennt, das Jahr. */
const STELLE = 90;
/** So weit (Zeichen) liegen Anfang und Ende in den Daten einer Seite (JSON-LD, `datetime`) höchstens auseinander. */
const DATEN_STELLE = 600;

/** Alle Namen eines Monats: allein und hinter einem Tag („czerwiec", „4 czerwca"), lang und kurz. */
const MONATSWORTE = Array.from({ length: 12 }, (_, stelle) => {
  const tag = new Date(Date.UTC(2027, stelle, 15));
  const namen = SPRACHEN.flatMap((sprache) =>
    ['long', 'short'].flatMap((month) =>
      [{ month }, { month, day: 'numeric' }].map((form) =>
        new Intl.DateTimeFormat(sprache, { ...form, timeZone: 'UTC' }).formatToParts(tag).find(({ type }) => type === 'month')?.value.toLowerCase().replace(/\.$/, ''),
      ),
    ),
  );
  const worte = [...new Set(namen)].filter((name) => name !== undefined && /\p{L}/u.test(name));
  const klar = (name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const mitZahl = worte.filter((name) => /^\d/.test(name)).map((name) => `(?<!\\d)${klar(name)}`);
  const ohne = worte.filter((name) => !/^\d/.test(name)).sort((a, b) => b.length - a.length).map(klar);
  return [alsZahl(stelle + 1), ...mitZahl, `(?<!\\p{L})(?:${ohne.join('|')})(?!\\p{L})`].join('|');
});

/** „04.06.2027", „2027-06-04" und „04.06." mit benanntem Monat; `amerikanisch` liest „06/04/2027". */
function mitMonatszahlen(text, amerikanisch) {
  const datum = (ganz, a, b, jahr) => {
    const [tag, monat] = amerikanisch ? [b, a] : [a, b];
    if (Number(monat) < 1 || Number(monat) > 12 || Number(tag) < 1 || Number(tag) > 31) return ganz;
    return `${Number(tag)} ${alsZahl(Number(monat))} ${jahr === undefined ? '' : jahr.length === 2 ? `20${jahr}` : jahr} `;
  };
  return text
    .replace(/\b\d{1,2}:\d{2}\b/g, ' ')
    .replace(/(?<!\d)(20\d\d)[-/.](\d{1,2})[-/.](\d{1,2})(?!\d)/g, (ganz, jahr, monat, tag) => (amerikanisch ? datum(ganz, monat, tag, jahr) : datum(ganz, tag, monat, jahr)))
    .replace(/(?<!\d)(\d{1,2})\s?[./-]\s?(\d{1,2})\s?[./-]\s?(20\d\d|\d\d)(?!\d)/g, datum)
    .replace(/(?<!\d)(\d{1,2})(?:\.\s?(\d{1,2})\.|\/(\d{1,2}))(?![\d/])/g, (ganz, a, b, c) => datum(ganz, a, b ?? c));
}

/** Ob eine Stelle des Textes den ersten und den letzten Tag nennt, im gefragten Jahr oder ohne ein anderes daneben. */
function textNenntTage(text, { von, bis }) {
  const [jahr, ersterMonat, ersterTag] = von.split('-').map(Number);
  const [letztesJahr, letzterMonat, letzterTag] = bis.split('-').map(Number);
  const tagVor = (zahl) => new RegExp(`(?<!\\d)0?${zahl}(?!\\d)`, 'g');
  const stellen = new RegExp(MONATSWORTE[ersterMonat - 1], 'giu');
  const ende = new RegExp(MONATSWORTE[letzterMonat - 1], 'iu');
  return [...text.matchAll(stellen)].some(({ index, 0: wort }) => {
    const stelle = text.slice(Math.max(0, index - STELLE), index + wort.length + STELLE);
    const jahre = [...stelle.matchAll(/(?<!\d)20\d\d(?!\d)/g)].map(([zahl]) => Number(zahl));
    if (jahre.length > 0 && !jahre.includes(jahr) && !jahre.includes(letztesJahr)) return false;
    const erster = [...stelle.matchAll(tagVor(ersterTag))][0]?.index;
    const letzter = [...stelle.matchAll(tagVor(letzterTag))].at(-1)?.index;
    return erster !== undefined && letzter !== undefined && ende.test(stelle) && (von === bis || erster < letzter);
  });
}

/** Ob die Daten der Seite (JSON-LD, `datetime`, eingebettetes JSON) beide Tage nah beieinander nennen. */
function datenNennenTage(html, { von, bis }) {
  for (let ab = html.indexOf(von); ab !== -1; ab = html.indexOf(von, ab + 1)) {
    if (html.slice(Math.max(0, ab - DATEN_STELLE), ab + DATEN_STELLE).includes(bis)) return true;
  }
  return false;
}

/**
 * **Ob die genannte Seite den Termin trägt:** Der Job hat sie gelesen, und sie nennt das Jahr und an einer Stelle den
 * ersten und den letzten Tag. Was er nicht lesen darf oder kann (gesperrt, ausgelastet, erst im Browser gefüllt), belegt
 * nichts. Zurück kommt der Grund, aus dem die Seite nicht zählt, sonst `null`.
 */
export function grundGegenSeite({ status, text }, tage) {
  const jahr = tage.von.slice(0, 4);
  if (status === 0 || status === 404 || status === 410) return 'die Seite gibt es nicht';
  if (status < 200 || status >= 300) return 'die Seite ist nicht lesbar';
  if (datenNennenTage(text, tage)) return null;
  const inhalt = nurText(text);
  const fassungen = [false, true].map((amerikanisch) => mitMonatszahlen(inhalt, amerikanisch));
  if (!fassungen.some((fassung) => fassung.includes(jahr))) return inhalt.length < SEITE_LEER ? 'die Seite ist nicht lesbar' : `die Seite nennt ${jahr} nicht`;
  return fassungen.some((fassung) => textNenntTage(fassung, tage)) ? null : 'die Seite nennt die Tage nicht';
}

/** Die Zeile im Protokoll: „belegt", oder warum diese Seite nicht zählt. */
export const protokollZeile = (seite, tage) => `${grundGegenSeite(seite, tage) ?? 'belegt'}: ${tage.id} ${tage.von} bis ${tage.bis} ${tage.quelle}`;

/** Die neue Datei: die neuen Tage und von den alten, was noch nicht vorbei ist und nicht neu gelesen wurde. */
export function zusammen(alt, neu, heute) {
  const schluessel = ({ id, von }) => `${id}|${von.slice(0, 4)}`;
  const neueKennungen = new Set(neu.map(schluessel));
  const bleibt = (alt?.ausgaben ?? []).filter((zeile) => zeile.bis >= heute && !neueKennungen.has(schluessel(zeile)));
  const ausgaben = [...bleibt, ...neu].sort((a, b) => a.von.localeCompare(b.von) || a.id.localeCompare(b.id)).slice(0, AUSGABEN_MAX);
  return { version: 1, monat: heute.slice(0, 7), ausgaben };
}

// --- Die Unterhaltung mit der Schnittstelle ---------------------------------
// Dieselbe Schleife wie in `erzeuge.mjs` (Stufe 999, Runde 67), hier als Kopie: Jenes Skript startet beim Einlesen seinen
// Lauf und lässt sich deshalb nicht importieren.

const ANTHROPIC = 'https://api.anthropic.com/v1/messages';
const MODELL = process.env.TRENDS_MODELL || 'claude-sonnet-5-5';
const RUNDEN_MAX = 10;
const NUR_JSON = 'Antworte jetzt nur mit dem JSON im verlangten Format, mit allen belegten Terminen aus deinen Suchen oben, ohne Text davor oder danach.';
const KEIN_WERKZEUG = 'Dieses Werkzeug gibt es hier nicht; nutze nur web_search und antworte danach nur mit dem JSON.';

const hatJson = (text) => text.includes('{') && text.lastIndexOf('}') > text.indexOf('{');

export function naechsterSchritt(nachrichten, daten) {
  const inhalt = Array.isArray(daten?.content) ? daten.content.filter(istObjekt) : [];
  const mitAntwort = [...nachrichten, { role: 'assistant', content: inhalt }];
  if (daten?.stop_reason === 'pause_turn') return { art: 'weiter', nachrichten: mitAntwort };
  const offen = inhalt.filter(({ type }) => type === 'tool_use');
  if (offen.length > 0) {
    const ergebnisse = offen.map(({ id }) => ({ type: 'tool_result', tool_use_id: id, is_error: true, content: KEIN_WERKZEUG }));
    return { art: 'weiter', nachrichten: [...mitAntwort, { role: 'user', content: ergebnisse }] };
  }
  const beantwortet = new Set(inhalt.map((block) => block.tool_use_id).filter((id) => typeof id === 'string'));
  if (daten?.stop_reason === 'tool_use' && inhalt.some(({ type, id }) => type === 'server_tool_use' && !beantwortet.has(id))) {
    return { art: 'weiter', nachrichten: mitAntwort };
  }
  const text = inhalt.map((block) => (block.type === 'text' && typeof block.text === 'string' ? block.text : '')).join('');
  return hatJson(text) ? { art: 'fertig', text } : { art: 'nachfragen', text, nachrichten: [...mitAntwort, { role: 'user', content: NUR_JSON }] };
}

export const jsonAus = (text) => JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));

const schlafe = (ms) => new Promise((fertig) => setTimeout(fertig, ms));

async function holeMitWiederholung(adresse, optionen) {
  for (let versuch = 1; ; versuch += 1) {
    try {
      return await fetch(adresse, optionen);
    } catch (fehler) {
      console.log(`Abruf ${versuch} fehlgeschlagen: ${fehler.message} ${fehler.cause?.code ?? ''}`);
      if (versuch === 3) throw fehler;
      await schlafe(15_000 * versuch);
    }
  }
}

async function frageAnthropic(schluessel, inhalt) {
  let nachrichten = [{ role: 'user', content: inhalt }];
  let behaelter = null;
  let nachgefragt = false;
  let gesucht = 0;
  for (let runde = 0; runde < RUNDEN_MAX; runde += 1) {
    const antwort = await holeMitWiederholung(ANTHROPIC, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': schluessel, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: MODELL,
        max_tokens: 16000,
        tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: Math.max(1, SUCHEN_JE_FRAGE - gesucht) }],
        ...(behaelter === null ? {} : { container: behaelter }),
        messages: nachrichten,
      }),
    });
    if (!antwort.ok) throw new Error(`Anthropic antwortet ${antwort.status}: ${(await antwort.text()).slice(0, 300)}`);
    const daten = await antwort.json();
    // Der Deckel gilt für die ganze Frage, auch wenn die Antwort über mehrere Runden kommt.
    gesucht += daten?.usage?.server_tool_use?.web_search_requests ?? 0;
    if (typeof daten?.container?.id === 'string') behaelter = daten.container.id;
    const schritt = naechsterSchritt(nachrichten, daten);
    if (schritt.art === 'fertig') {
      console.log(`${gesucht} Suchen.`);
      return jsonAus(schritt.text);
    }
    if (schritt.art === 'nachfragen') {
      if (nachgefragt) break;
      nachgefragt = true;
    }
    nachrichten = schritt.nachrichten;
  }
  throw new Error('Die Antwort enthält kein JSON.');
}

// --- Die genannten Seiten ----------------------------------------------------

const USER_AGENT = 'lompass-trends/1.0 (+https://github.com/floooooooo123445/lompass-trends)';
const SEITE_MAX = 3_000_000;
/** Höchstens so lange je Abruf (bis Stufe 1193d 20 Sekunden): Mit drei Seiten je Termin muss ein Teil in die 40 Minuten des Jobs passen. */
const ABRUF_MS = 10_000;

/** Höflich: `robots.txt` zuerst, eine Anfrage je Sekunde. `status: 0` heißt, dass es die Gegenstelle nicht gibt. */
async function liesSeite(adresse) {
  const hole = async (url) => {
    await schlafe(1000);
    return fetch(url, { headers: { 'user-agent': USER_AGENT, accept: 'text/html, text/plain;q=0.9' }, signal: AbortSignal.timeout(ABRUF_MS) });
  };
  try {
    const url = new URL(adresse);
    const robots = await hole(`${url.origin}/robots.txt`);
    if (robots.ok && !robotsErlaubt(robotsRegeln((await robots.text()).slice(0, 500_000)), `${url.pathname}${url.search}`)) {
      return { status: 403, text: '' };
    }
    const antwort = await hole(adresse);
    return { status: antwort.status, text: antwort.ok ? (await antwort.text()).slice(0, SEITE_MAX) : '' };
  } catch (fehler) {
    return { status: fehler?.cause?.code === 'ENOTFOUND' ? 0 : 503, text: '' };
  }
}

// --- Der Lauf ----------------------------------------------------------------

const WURZEL = dirname(fileURLToPath(import.meta.url));
const DATEI = join(WURZEL, 'festivals', 'aktuell.json');
const GEFRAGT = join(WURZEL, 'festivals', 'gefragt.json');
// Stufe 1193b
/** Danach beginnt kein neuer Teil: Der Job endet nach 40 Minuten, und bis dahin muss auch der Commit fertig sein. */
export const LAUF_MS = 25 * 60_000;

const liesJson = (pfad) => (existsSync(pfad) ? JSON.parse(readFileSync(pfad, 'utf8')) : null);
const leseQuellen = () => (liesJson(join(WURZEL, 'festivals-quellen.json')) ?? []).map(pruefeQuelle).filter((quelle) => quelle !== null);

// Stufe 1193b
/** Schreibt den Stand; nach jedem Teil, damit ein Abbruch keine bezahlte Antwort kostet. */
function sichere({ datei, gefragt: gefragtDatei }, ausgaben, gefragt) {
  mkdirSync(dirname(datei), { recursive: true });
  writeFileSync(gefragtDatei, `${JSON.stringify(Object.fromEntries(Object.entries(gefragt).sort(([a], [b]) => a.localeCompare(b))), null, 1)}\n`);
  // Die App nimmt eine Datei ohne Zeilen nicht; dann bleibt die alte.
  if (pruefeDatei(ausgaben) !== null) writeFileSync(datei, `${JSON.stringify(ausgaben, null, 1)}\n`);
}

/** Der Lauf über alle Teile. `frage`, `seite`, `pfade` und `uhr` reicht nur der Test herein. */
export async function laufe({ probe, heute, quellen, frage, seite = liesSeite, pfade = { datei: DATEI, gefragt: GEFRAGT }, uhr = Date.now }) {
  const alt = pruefeDatei(liesJson(pfade.datei));
  const gefragt = liesJson(pfade.gefragt) ?? {};
  const teile = inTeile(waehle(quellen, alt, gefragt, heute), FESTIVALS_JE_FRAGE);
  const neu = [];
  const beginn = uhr();
  let beantwortet = 0;
  for (const teil of teile) {
    if (uhr() - beginn > LAUF_MS) {
      console.log('Die Zeit ist um; was offen ist, fragt der nächste Lauf zuerst.');
      break;
    }
    let gelesen;
    try {
      gelesen = ausgabenAus(await frage(auftrag(teil, heute)), teil, heute);
    } catch (fehler) {
      // Diese Festivals gelten als nicht gefragt; der nächste Lauf nimmt sie zuerst.
      console.log(`Ein Teil fällt aus (${teil.map(({ id }) => id).join(', ')}): ${fehler.message}`);
      continue;
    }
    beantwortet += 1;
    for (const { id } of teil) gefragt[id] = heute.slice(0, 7);
    for (const { seiten, ...termin } of gelesen) {
      for (const quelle of seiten) {
        const tage = { ...termin, quelle };
        const antwort = await seite(quelle);
        console.log(protokollZeile(antwort, tage));
        if (grundGegenSeite(antwort, tage) === null) {
          neu.push(tage);
          break;
        }
      }
    }
    if (!probe) sichere(pfade, zusammen(alt, neu, heute), gefragt);
  }
  console.log(`${teile.flat().length} Festivals gefragt, ${neu.length} Termine belegt.`);
  if (teile.length > 0 && beantwortet === 0) throw new Error('Keine Frage beantwortet. Die alte Datei bleibt.');
  if (!probe) sichere(pfade, zusammen(alt, neu, heute), gefragt);
}

async function lauf(probe) {
  const schluessel = process.env.ANTHROPIC_API_KEY ?? '';
  if (schluessel === '') throw new Error('ANTHROPIC_API_KEY fehlt.');
  await laufe({ probe, heute: heuteInBerlin(), quellen: leseQuellen(), frage: (inhalt) => frageAnthropic(schluessel, inhalt) });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const ablauf = async () => {
    if (process.argv[2] === '--pruefe') {
      process.stdout.write(JSON.stringify(pruefeDatei(JSON.parse(readFileSync(0, 'utf8')))));
    } else if (process.argv[2] === '--auftrag') {
      const heute = process.argv[3] ?? heuteInBerlin();
      const [teil = []] = inTeile(waehle(leseQuellen(), pruefeDatei(liesJson(DATEI)), liesJson(GEFRAGT) ?? {}, heute), FESTIVALS_JE_FRAGE);
      process.stdout.write(auftrag(teil, heute));
    } else {
      await lauf(process.argv[2] === '--probe');
    }
  };
  ablauf().catch((fehler) => {
    console.error(fehler instanceof Error ? fehler.message : fehler);
    process.exit(1);
  });
}
