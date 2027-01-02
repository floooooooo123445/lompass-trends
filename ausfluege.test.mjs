// Stufe 1246 — `ausfluege.mjs` ohne Netz und ohne Schlüssel: die reinen Teile und ganze Läufe mit künstlichen Antworten.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  alsOpeningHours,
  alsText,
  ARTEN,
  auszugAus,
  AUSZUG_MAX,
  DECKEL_DOLLAR,
  DeckelErreicht,
  dollarAus,
  eintragFuer,
  fragesteller,
  FRAGEN_JE_LAUF,
  GEBIETE,
  grundGegenZeiten,
  kandidatenAus,
  kasse,
  LAENDER,
  LAUF_MS,
  laufe,
  ORTE_MAX,
  PAARE,
  pruefeDatei,
  pruefeOeffnung,
  PRUEFUNGEN_JE_LAUF,
  PRUEFUNGEN_MAX,
  seiteFuer,
  TAGE,
  textAus,
  waehleFragen,
  waehlePruefungen,
  zeitenLink,
} from './ausfluege.mjs';

const HEUTE = '2027-01-10';
const DI_SO = TAGE.slice(1);
const von10bis18 = [{ von: '10:00', bis: '18:00' }];
const oeffnung = (regeln, geschlossen = []) => ({ regeln, geschlossen });
const ZEITEN = oeffnung([{ tage: DI_SO, zeiten: von10bis18 }]);
const zeile = (id, mehr = {}) => ({
  id,
  name: `Burg ${id}`,
  art: 'burg-schloss',
  ort: 'Musterstadt',
  land: 'Bayern',
  koordinate: { latitude: 49.5, longitude: 11.1 },
  koordinateAus: 'wikidata',
  wikidata: 'Q1',
  oeffnung: ZEITEN,
  quelle: `https://${id}.example/zeiten`,
  geprueftAm: '2026-09-10',
  ...mehr,
});

// --- Die Datei ----------------------------------------------------------------

test('die Datei geht unverändert durch ihre Prüfung, und jede Zeile steht für sich', () => {
  const orte = [zeile('adler'), zeile('bussard', { wikidata: null, koordinateAus: 'seite' })];
  assert.deepEqual(pruefeDatei(JSON.parse(alsText('2027-01', orte))), { monat: '2027-01', orte });
  assert.equal(alsText('2027-01', orte).split('\n').length, 5);
});

test('eine Zeile mit einem falschen Feld fällt, und ohne Zeile gilt die Datei nicht', () => {
  const falsch = [
    { id: 'Ädler' },
    { name: '' },
    { art: 'kino' },
    { land: 'Tirol' },
    { koordinate: { latitude: 52.5, longitude: 13.4 } },
    { koordinate: { latitude: '49.5', longitude: 11.1 } },
    { koordinateAus: 'geraten' },
    { quelle: 'http://adler.example/' },
    { quelle: undefined },
    { geprueftAm: '2026-02-30' },
    { oeffnung: oeffnung([]) },
  ];
  for (const mehr of falsch) assert.equal(pruefeDatei({ version: 1, monat: '2027-01', orte: [zeile('adler', mehr)] }), null, JSON.stringify(mehr));
  assert.equal(pruefeDatei({ version: 2, monat: '2027-01', orte: [zeile('adler')] }), null);
  assert.equal(pruefeDatei({ version: 1, monat: '2027-01', orte: [zeile('adler', { art: 'kino' }), zeile('bussard')] }).orte.length, 1);
});

test('die Zeiten: je Tag höchstens eine Regel, jede Angabe vollständig', () => {
  const sommer = { von: '04-01', bis: '10-31', tage: [...TAGE], zeiten: von10bis18 };
  const winter = { von: '11-01', bis: '03-31', tage: ['sa', 'so'], zeiten: [{ von: '11:00', bis: '16:00' }] };
  assert.deepEqual(pruefeOeffnung(oeffnung([sommer, winter])), oeffnung([sommer, winter]));
  assert.equal(pruefeOeffnung(oeffnung([sommer, { ...winter, bis: '04-01' }])), null, 'beide Regeln am 1. April');
  assert.equal(pruefeOeffnung(oeffnung([{ tage: ['sa'], zeiten: von10bis18 }, winter])), null, 'ganzjährig und im Winter');
  assert.equal(pruefeOeffnung(oeffnung([{ ...sommer, bis: undefined }])), null);
  assert.equal(pruefeOeffnung(oeffnung([{ ...sommer, bis: '02-30' }])), null);
  assert.equal(pruefeOeffnung(oeffnung([{ tage: ['montag'], zeiten: von10bis18 }])), null);
  assert.equal(pruefeOeffnung(oeffnung([{ tage: ['mo'], zeiten: [{ von: '10:00', bis: '25:00' }] }])), null);
  assert.equal(pruefeOeffnung(oeffnung([{ tage: ['mo'], zeiten: von10bis18 }], [{ von: '12-24' }])), null);
});

test('die Zeiten in der Schreibweise von OpenStreetMap', () => {
  const zeiten = oeffnung([{ von: '04-01', bis: '10-31', tage: ['di', 'so'], zeiten: [{ von: '10:00', bis: '12:00' }, { von: '14:00', bis: '18:00' }] }], [
    { von: '12-24', bis: '12-26' },
    { von: '12-31', bis: '12-31' },
  ]);
  assert.equal(alsOpeningHours(zeiten), 'Apr 1-Oct 31 Tu,Su 10:00-12:00,14:00-18:00; Dec 24-Dec 26 off; Dec 31 off');
});

// --- Die Auswahl ----------------------------------------------------------------

test('reihum: jede Gegend in drei Läufen, jede Art in zwei, jedes Paar in gut zwei Jahren', () => {
  assert.ok(GEBIETE.every(({ land }) => Object.hasOwn(LAENDER, land)));
  assert.deepEqual(new Set(GEBIETE.map(({ land }) => land)), new Set(Object.keys(LAENDER)));
  let gefragt = {};
  const laeufe = Array.from({ length: Math.ceil(PAARE.length / FRAGEN_JE_LAUF) }, (_, monat) => {
    const tag = new Date(Date.UTC(2027, monat, 10)).toISOString().slice(0, 10);
    const gewaehlt = waehleFragen(gefragt, tag);
    gefragt = { ...gefragt, ...Object.fromEntries(gewaehlt.map(({ id }) => [id, tag])) };
    return gewaehlt;
  });
  assert.ok(laeufe.every((lauf) => new Set(lauf.map(({ id }) => id)).size === FRAGEN_JE_LAUF));
  assert.equal(new Set(laeufe.slice(0, 3).flat().map(({ gebiet }) => gebiet.id)).size, GEBIETE.length);
  assert.equal(new Set(laeufe.slice(0, 2).flat().map(({ art }) => art)).size, Object.keys(ARTEN).length);
  assert.equal(new Set(laeufe.flat().map(({ id }) => id)).size, PAARE.length);
  assert.ok(laeufe.length <= 26);
});

test('geprüft werden die ältesten Zeilen zuerst, keine junge, und jede einmal im Jahr', () => {
  const orte = [zeile('jung', { geprueftAm: '2026-12-10' }), zeile('mittel', { geprueftAm: '2026-08-10' }), zeile('alt', { geprueftAm: '2026-07-10' }), zeile('zu', { geprueftAm: '2026-06-10' })];
  assert.deepEqual(waehlePruefungen(orte, { zu: '2026-12-10' }, HEUTE).map(({ id }) => id), ['alt', 'mittel', 'zu']);
  const viele = (zahl) => Array.from({ length: zahl }, (_, nummer) => zeile(`o${nummer}`));
  assert.equal(waehlePruefungen(viele(300), {}, HEUTE).length, PRUEFUNGEN_JE_LAUF);
  assert.equal(waehlePruefungen(viele(ORTE_MAX), {}, HEUTE).length, PRUEFUNGEN_MAX);
});

test('Vorschläge: nur mit eigener Seite, nur neue, jeder einmal', () => {
  const paar = PAARE.find(({ id }) => id === 'franken|burg-schloss');
  const vorschlag = (name, seiten, ort = 'Kulmbach') => ({ name, ort, seiten });
  const antwort = {
    orte: [
      vorschlag(' Plassenburg ', ['https://de.wikipedia.org/wiki/Plassenburg', 'https://plassenburg.example/', 'https://kulmbach.example/a', 'https://kulmbach.example/b']),
      vorschlag('PLASSENBURG', ['https://plassenburg.example/']),
      vorschlag('Burg adler', ['https://adler.example/']),
      vorschlag('Burg Ohneseite', ['https://www.tripadvisor.de/x', 'http://unsicher.example/']),
      vorschlag('Burg Rabenstein', ['https://rabenstein.example/'], 'Ahorntal'),
      'kein Objekt',
    ],
  };
  assert.deepEqual(kandidatenAus(antwort, paar, [zeile('adler')]), [
    { id: 'plassenburg-kulmbach', name: 'Plassenburg', art: 'burg-schloss', ort: 'Kulmbach', land: 'Bayern', seiten: ['https://plassenburg.example/', 'https://kulmbach.example/a'] },
    { id: 'burg-rabenstein-ahorntal', name: 'Burg Rabenstein', art: 'burg-schloss', ort: 'Ahorntal', land: 'Bayern', seiten: ['https://rabenstein.example/'] },
  ]);
  assert.deepEqual(kandidatenAus(null, paar, []), []);
  const stadtmuseum = vorschlag('Stadtmuseum', ['https://fuerth.example/'], 'Fürth');
  assert.equal(kandidatenAus({ orte: [stadtmuseum] }, paar, [zeile('x', { name: 'Stadtmuseum', ort: 'Erlangen' })]).length, 1);
  assert.equal(kandidatenAus({ orte: [stadtmuseum] }, paar, [zeile('x', { name: 'Stadtmuseum', ort: 'Fürth' })]).length, 0);
});

// --- Die Seiten -------------------------------------------------------------------

const FUELLUNG = 'Die Burg steht seit dem Mittelalter auf einem Felsen über dem Tal und erzählt von vielen Jahrhunderten. '.repeat(12);
const seite = (inhalt, kopf = '') => `<html><head>${kopf}</head><body><nav>Öffnungszeiten 1-2 Uhr</nav><h1>Burg Adler in Musterstadt</h1><p>${FUELLUNG}</p>${inhalt}<p>${FUELLUNG}</p></body></html>`;
const ld = (daten) => `<script type="application/ld+json">${JSON.stringify(daten)}</script>`;
const ADLER = { name: 'Burg Adler', ort: 'Musterstadt', land: 'Bayern' };

test('der Text einer Seite: Zeichen, Striche und Leerzeichen in einer Schreibweise, ohne Menü', () => {
  assert.equal(textAus('<nav>Menü</nav><p>&Ouml;ffnungs&shy;zeiten:&nbsp;10&#8211;18&#x20;Uhr &amp; mehr</p><script>1</script>'), 'Öffnungszeiten: 10-18 Uhr & mehr');
});

test('der Auszug enthält die Stelle mit den Zeiten und bleibt kurz', () => {
  const auszug = auszugAus(`${'Lorem ipsum '.repeat(2000)}Öffnungszeiten: Dienstag bis Sonntag 10 bis 18 Uhr${' dolor sit'.repeat(2000)}`);
  assert.match(auszug, /Dienstag bis Sonntag 10 bis 18 Uhr/);
  assert.ok(auszug.length <= AUSZUG_MAX);
  assert.equal(auszugAus('Öffnungszeiten Anfahrt Kontakt '.repeat(50)), '');
});

test('der Weg zur Seite mit den Öffnungszeiten, nur auf derselben Gegenstelle', () => {
  const start = 'https://www.adler.example/start';
  assert.equal(zeitenLink('<a class="x" href="/besuch?a=1&amp;b=2#oben"><b>&Ouml;ffnungszeiten</b></a>', start), 'https://www.adler.example/besuch?a=1&b=2');
  assert.equal(zeitenLink('<a href="/oeffnungszeiten-weihnachtsferien">mehr</a><a href="https://adler.example/%C3%B6ffnungszeiten">mehr</a>', start), 'https://adler.example/%C3%B6ffnungszeiten');
  assert.equal(zeitenLink('<a href="https://portal.example/oeffnungszeiten">Öffnungszeiten</a><a href="#oeffnungszeiten">Öffnungszeiten</a>', start), null);
  assert.equal(zeitenLink('<a href="/b">Öffnungszeiten</a>', 'https://www.adler.example/oeffnungszeiten'), null);
});

test('was eine Seite hergibt, und sonst der Grund', () => {
  const lies = (html, status = 200, adresse = 'https://kreis.example/a') => seiteFuer({ status, html, adresse }, ADLER);
  assert.match(lies(seite('Öffnungszeiten: täglich 10-18 Uhr')).auszug, /täglich 10-18 Uhr/);
  assert.deepEqual(lies('', 404), { grund: 'die Seite gibt es nicht', offen: false });
  assert.deepEqual(lies('', 503), { grund: 'die Seite ist nicht lesbar', offen: true });
  assert.equal(lies('<div id="app"></div>').offen, true);
  assert.equal(lies(seite('')).grund, 'die Seite nennt keine Öffnungszeiten');
  const fremd = seite('Öffnungszeiten: täglich 10-18 Uhr').replace('Musterstadt', 'Anderswo');
  assert.equal(lies(fremd).grund, 'die Seite nennt den Ort nicht');
  assert.equal(lies(fremd, 200, 'https://www.burg-adler.example/').grund, null);
  const daten = { '@type': 'Museum', name: 'Burg Adler', openingHoursSpecification: [{ dayOfWeek: 'Monday', opens: '10:00:00', closes: '18:00:00' }] };
  assert.match(lies(seite('', ld(daten))).auszug, /"opens":"10:00"/);
  assert.equal(lies(seite('', ld({ ...daten, name: 'Café Turm' }))).grund, 'die Seite nennt keine Öffnungszeiten');
});

// --- Zeiten gegen den Wortlaut ------------------------------------------------------

const SOMMER = { von: '04-01', bis: '10-31' };
const WINTER = { von: '11-01', bis: '03-31' };
const regel = (tage, von, bis, saison = {}) => ({ ...saison, tage, zeiten: [{ von, bis }] });
const grund = (zeiten, ...belege) => grundGegenZeiten(pruefeOeffnung(zeiten), belege, `Vorher ${belege.join(' … ')} nachher`, HEUTE);

test('Zeiten, die die Stelle trägt', () => {
  const belegt = [
    [oeffnung([regel(DI_SO, '10:00', '18:00')]), 'Dienstag bis Sonntag von 10 bis 18 Uhr, Montag geschlossen'],
    [oeffnung([regel(DI_SO, '10:00', '18:00')]), 'Di–So 10.00–18.00 Uhr'],
    [oeffnung([regel(DI_SO, '10:00', '18:00')]), 'täglich außer montags 10:00 - 18:00 Uhr'],
    [oeffnung([regel(TAGE, '09:00', '17:30')]), 'Öffnungszeiten: 9 Uhr bis 17.30 Uhr', 'täglich geöffnet'],
    [oeffnung([regel(['mo', 'di', 'mi', 'do', 'fr'], '09:00', '17:00'), regel(['sa', 'so'], '10:00', '18:00')]), 'Mo. - Fr.: 9 - 17 Uhr', 'am Wochenende 10 - 18 Uhr'],
    [oeffnung([regel(TAGE, '09:00', '18:00', SOMMER), regel(TAGE, '10:00', '16:00', WINTER)]), 'April bis Oktober täglich 9-18 Uhr, November bis März täglich 10-16 Uhr'],
    [oeffnung([regel(TAGE, '09:00', '18:00', SOMMER), regel(TAGE, '10:00', '16:00', WINTER)]), 'Sommer: 1. April bis 31. Oktober täglich 9-18 Uhr', 'im Winter täglich 10-16 Uhr'],
    [oeffnung([regel(TAGE, '09:00', '18:00', { von: '03-15', bis: '11-06' })]), 'täglich 9-18 Uhr vom 15.03. bis 6.11.2027'],
    [oeffnung([regel(DI_SO, '10:00', '18:00')], [{ von: '12-24', bis: '12-26' }, { von: '12-31', bis: '12-31' }]), 'Di-So 10-18 Uhr', 'Geschlossen: 24., 25., 26. und 31. Dezember'],
    [oeffnung([regel(DI_SO, '10:00', '18:00')], [{ von: '12-24', bis: '12-24' }]), 'Di-So 10-18 Uhr', 'an Heiligabend geschlossen'],
    [oeffnung([regel(TAGE, '00:00', '24:00')]), 'Der Turm ist jederzeit frei zugänglich'],
    [oeffnung([{ tage: [...TAGE], zeiten: [{ von: '10:00', bis: '12:00' }, { von: '14:00', bis: '18:00' }] }]), 'täglich 10 bis 12 Uhr und 14 bis 18 Uhr'],
  ];
  for (const [zeiten, ...belege] of belegt) assert.equal(grund(zeiten, ...belege), null, belege.join(' | '));
});

test('Zeiten, die die Stelle nicht trägt, fallen', () => {
  const jeden = regel(TAGE, '10:00', '18:00');
  const falsch = [
    ['die Uhrzeiten stehen nicht da', oeffnung([regel(DI_SO, '10:00', '17:00')]), 'Di-So 10-18 Uhr'],
    ['die Uhrzeiten stehen nicht da', oeffnung([jeden]), 'täglich geöffnet ab 10 Uhr'],
    ['die Uhrzeiten stehen nicht da', oeffnung([regel(TAGE, '00:00', '24:00')]), 'täglich geöffnet'],
    ['eine Zeit der Seite fehlt', oeffnung([jeden]), 'täglich 10-18 Uhr, freitags 10-21 Uhr'],
    ['ein Wochentag steht nicht da', oeffnung([jeden]), 'Di-So 10-18 Uhr'],
    ['ein Wochentag fehlt', oeffnung([regel(['sa', 'so'], '10:00', '18:00')]), 'Freitag bis Sonntag 10-18 Uhr'],
    ['ein Wochentag fehlt', oeffnung([regel(DI_SO, '10:00', '18:00')]), 'täglich 10-18 Uhr'],
    ['die Seite nennt einen Ruhetag', oeffnung([jeden]), 'täglich 10-18 Uhr, Montag Ruhetag'],
    ['die Saison steht nicht da', oeffnung([regel(TAGE, '10:00', '18:00', SOMMER)]), 'täglich 10-18 Uhr, April bis September'],
    ['ein Datum der Seite fehlt', oeffnung([jeden]), 'April bis Oktober täglich 10-18 Uhr'],
    ['ein Schließtag steht nicht da', oeffnung([jeden], [{ von: '12-24', bis: '12-24' }]), 'täglich 10-18 Uhr'],
    ['die Zeiten sind von 2025', oeffnung([jeden]), 'Saison 2025: täglich 10-18 Uhr'],
  ];
  for (const [erwartet, zeiten, beleg] of falsch) assert.equal(grund(zeiten, beleg), erwartet, beleg);
  const wortlaut = 'die Stelle steht nicht auf der Seite';
  assert.equal(grundGegenZeiten(oeffnung([jeden]), ['täglich 10-18 Uhr'], 'täglich 10-17 Uhr', HEUTE), wortlaut);
  assert.equal(grundGegenZeiten(oeffnung([jeden]), undefined, 'täglich 10-18 Uhr', HEUTE), wortlaut);
});

// --- Wikidata ---------------------------------------------------------------------

const eintrag = (id, name, { latitude = 49.5, longitude = 11.1, ...mehr } = {}, text = 'Burg in Musterstadt') => ({
  id,
  labels: { de: { value: name } },
  descriptions: { de: { value: text } },
  claims: Object.fromEntries(Object.entries({ P625: { latitude, longitude }, ...mehr }).map(([merkmal, wert]) => [merkmal, [{ rank: 'normal', mainsnak: { datavalue: { value: wert } } }]])),
});

test('der Eintrag bei Wikidata: im Land, mit dem Namen oder der Website, und nur ein eindeutiger', () => {
  const ort = { ...ADLER, quelle: 'https://www.adler.example/zeiten' };
  const kennung = (...eintraege) => eintragFuer(ort, eintraege)?.id ?? null;
  assert.equal(kennung(eintrag('Q1', 'Burg Adler')), 'Q1');
  assert.equal(kennung(eintrag('Q1', 'Burg Adler (Musterstadt)')), 'Q1');
  assert.equal(kennung(eintrag('Q1', 'Burg Bussard')), null);
  assert.equal(kennung(eintrag('Q1', 'Burg Adler', { latitude: 47, longitude: 12.5 })), null, 'nicht in Bayern');
  assert.equal(kennung(eintrag('Q1', 'Burg Adler', { P576: { time: '+2020' } })), null, 'es gibt ihn nicht mehr');
  assert.equal(kennung(eintrag('Q1', 'Adlerburg Musterstadt'), eintrag('Q2', 'Adler-Burg', { P856: 'http://adler.example/' })), 'Q2');
  assert.equal(kennung(eintrag('Q1', 'Burg Adler'), eintrag('Q2', 'Burg Adler', { latitude: 48.2 })), null, 'zwei gleichnamige');
  assert.equal(eintragFuer({ ...ort, name: 'Stadtmuseum' }, [eintrag('Q1', 'Stadtmuseum', {}, 'Museum in Anderswo')]), null);
  assert.equal(eintragFuer({ ...ort, name: 'Stadtmuseum' }, [eintrag('Q1', 'Stadtmuseum', {}, 'Museum in Musterstadt')])?.id, 'Q1');
});

// --- Das Geld -----------------------------------------------------------------------

const USAGE = { input_tokens: 48_000, output_tokens: 4000, server_tool_use: { web_search_requests: 4 } };

test('der Preis einer Anfrage aus ihrer Quittung', () => {
  assert.equal(Number(dollarAus(USAGE).toFixed(4)), 0.176);
  assert.equal(Number(dollarAus({ input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000 }).toFixed(4)), 4.1);
});

test('die Kasse: nichts geht hinaus, was nicht mehr unter den Deckel passt', () => {
  const geld = kasse(1);
  const reserve = geld.reserve(2000, 8000, 4);
  assert.ok(reserve > 2 * dollarAus(USAGE), 'weit mehr als das Übliche');
  assert.ok(geld.reicht(reserve));
  geld.buche({ input_tokens: 300_000, output_tokens: 0 }, reserve, true);
  assert.equal(geld.stand().dollar, 0.6);
  assert.ok(Math.abs(geld.reserve(2000, 8000, 4) - 0.9) < 1e-9, 'nach einer teuren Suche gilt das Anderthalbfache');
  assert.ok(!geld.reicht(geld.reserve(2000, 8000, 4)));
  geld.buche(undefined, 0.3, false);
  assert.equal(geld.stand().dollar, 0.9, 'ohne Quittung gilt die Reserve');
});

const antwortet = (daten, status = 200) => new Response(JSON.stringify(daten), { status });
const fertig = (json, usage = USAGE) => antwortet({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(json) }], usage });
const ohnePause = async () => undefined;

test('eine angehaltene Antwort geht mit denselben Werkzeugen und demselben Behälter weiter', async () => {
  const gesendet = [];
  const antworten = [antwortet({ stop_reason: 'pause_turn', container: { id: 'c1' }, content: [{ type: 'text', text: 'Ich suche.' }], usage: USAGE }), antwortet({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Nichts.' }], usage: USAGE }), fertig({ orte: [] })];
  const geld = kasse(3);
  const frage = fragesteller({ schluessel: 'x', geld, schlafe: ohnePause, hole: async (_, { body }) => (gesendet.push(JSON.parse(body)), antworten.shift()) });
  assert.deepEqual(await frage('Suche', { suchen: 4 }), { orte: [] });
  assert.deepEqual(gesendet[1].tools, gesendet[0].tools);
  assert.equal(gesendet[1].container, 'c1');
  assert.match(gesendet[2].messages.at(-1).content, /nur mit dem JSON/);
  assert.equal(geld.stand().suchen, 12);
});

test('Fehler: 429 kostet nichts, ein Abbruch nach dem Senden die Reserve, 400 wird nicht wiederholt', async () => {
  const mit = (...schritte) => {
    const geld = kasse(3);
    const hole = async () => {
      const schritt = schritte.shift();
      if (schritt instanceof Error) throw schritt;
      return schritt;
    };
    return { geld, frage: fragesteller({ schluessel: 'x', geld, schlafe: ohnePause, hole }) };
  };
  const voll = mit(antwortet({}, 429), fertig({ orte: [] }));
  await voll.frage('Lies');
  assert.equal(voll.geld.stand().anfragen, 1);
  const weg = mit(Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }), Object.assign(new Error('fetch failed'), { cause: { code: 'UND_ERR_SOCKET' } }), fertig({ orte: [] }));
  await weg.frage('Lies');
  assert.equal(weg.geld.stand().anfragen, 2);
  await assert.rejects(mit(antwortet({ error: 'falsch' }, 400), fertig({})).frage('Lies'), /400/);
});

test('ist der Deckel erreicht, geht keine Anfrage hinaus', async () => {
  let anfragen = 0;
  const frage = fragesteller({ schluessel: 'x', geld: kasse(0.2), schlafe: ohnePause, hole: async () => ((anfragen += 1), fertig({})) });
  await assert.rejects(frage('Suche', { suchen: 4 }), DeckelErreicht);
  assert.equal(anfragen, 0);
});

// --- Ganze Läufe mit künstlichen Antworten ---------------------------------------------

/** Ein Netz aus künstlichen Seiten; `frage` beantwortet die Anfragen an die KI. */
function netz({ seiten = {}, suche = () => ({ orte: [] }), lies, usage = USAGE }) {
  const gesendet = [];
  const hole = async (adresse, { body } = {}) => {
    const url = new URL(adresse);
    if (url.host === 'api.anthropic.com') {
      const inhalt = JSON.parse(body).messages[0].content;
      gesendet.push(inhalt);
      if (inhalt.includes('Ausflugsziele:\n[')) {
        const orte = JSON.parse(inhalt.slice(inhalt.indexOf('Ausflugsziele:\n[') + 15, inhalt.indexOf('\n\nRegeln:')));
        return fertig({ orte: orte.flatMap((ort) => lies(ort) ?? []) }, { input_tokens: 5000, output_tokens: 1000 });
      }
      const antwort = suche(inhalt, gesendet.length);
      return antwort instanceof Response ? antwort : fertig(antwort, usage);
    }
    if (url.host === 'www.wikidata.org') {
      if (url.searchParams.get('action') === 'wbsearchentities') return antwortet({ search: [{ id: 'Q7' }] });
      if (url.searchParams.get('action') === 'query') return antwortet({ query: { search: [] } });
      return antwortet({ entities: { Q7: eintrag('Q7', 'Burg Adler', { latitude: 49.77, longitude: 11.4 }) } });
    }
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /geheim', { status: 200 });
    const inhalt = seiten[adresse];
    if (inhalt instanceof Error) throw inhalt;
    return inhalt === undefined ? new Response('', { status: 404 }) : inhalt instanceof Response ? inhalt.clone() : new Response(inhalt, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  };
  return { hole, gesendet };
}

const liest = ({ id, text }) => {
  const beleg = /(?:täglich|Di-So) \d+-\d+ Uhr/.exec(text)?.[0];
  if (beleg === undefined) return null;
  const [von, bis] = beleg.match(/\d+/g).map((stunde) => `${stunde.padStart(2, '0')}:00`);
  return { id, oeffnung: oeffnung([regel(beleg.startsWith('täglich') ? TAGE : DI_SO, von, bis)]), belege: [beleg] };
};

async function imOrdner(tu) {
  const ordner = mkdtempSync(join(tmpdir(), 'ausfluege-'));
  const stumm = console.log;
  const protokoll = [];
  console.log = (worte) => protokoll.push(worte);
  try {
    return await tu({ ordner, protokoll, json: (name) => JSON.parse(readFileSync(join(ordner, name), 'utf8')) });
  } finally {
    console.log = stumm;
    rmSync(ordner, { recursive: true });
  }
}

const mitBestand = (ordner, orte) => writeFileSync(join(ordner, 'aktuell.json'), alsText('2026-12', orte));
const starte = (ordner, { hole }, mehr = {}) => laufe({ probe: false, heute: HEUTE, schluessel: 'x', hole, schlafe: ohnePause, ordner, ...mehr });
const nurErste = (orte) => (_, nummer) => ({ orte: nummer === 1 ? orte : [] });

test('ein erster Lauf: die Vorschläge mit belegten Zeiten und Koordinate werden Zeilen, der Rest wird verworfen', () =>
  imOrdner(async ({ ordner, json, protokoll }) => {
    const vorschlaege = [
      { name: 'Burg Adler', ort: 'Musterstadt', seiten: ['https://adler.example/'] },
      { name: 'Schloss Falkenau', ort: 'Musterstadt', seiten: ['https://falkenau.example/'] },
      { name: 'Burg Geheim', ort: 'Musterstadt', seiten: ['https://geheim.example/geheim'] },
      { name: 'Burg Weg', ort: 'Musterstadt', seiten: ['https://weg.example/'] },
    ];
    const falkenau = seite('Öffnungszeiten: Di-So 11-17 Uhr', ld({ name: 'Schloss Falkenau', geo: { latitude: '49.9', longitude: '10.9' } })).replace('Burg Adler', 'Schloss Falkenau');
    const kuenstlich = netz({
      suche: nurErste(vorschlaege),
      lies: liest,
      seiten: { 'https://adler.example/': seite('<a href="/oeffnungszeiten">Öffnungszeiten</a> Heute 10-12 Uhr'), 'https://adler.example/oeffnungszeiten': seite('Öffnungszeiten: täglich 9-18 Uhr'), 'https://falkenau.example/': falkenau },
    });
    const bericht = await starte(ordner, kuenstlich);

    const { monat, orte } = pruefeDatei(json('aktuell.json'));
    assert.equal(monat, '2027-01');
    assert.deepEqual(orte.map(({ id, quelle, wikidata, koordinateAus, koordinate, geprueftAm }) => [id, quelle, wikidata, koordinateAus, koordinate.latitude, geprueftAm]), [
      ['burg-adler-musterstadt', 'https://adler.example/oeffnungszeiten', 'Q7', 'wikidata', 49.77, HEUTE],
      ['schloss-falkenau-musterstadt', 'https://falkenau.example/', null, 'seite', 49.9, HEUTE],
    ]);
    assert.equal(alsOpeningHours(orte[0].oeffnung), 'Mo,Tu,We,Th,Fr,Sa,Su 09:00-18:00');
    assert.deepEqual(bericht.verworfen.map(({ name, grund: warum }) => [name, warum]), [['Burg Geheim', 'die Seite ist nicht lesbar'], ['Burg Weg', 'die Seite gibt es nicht']]);
    assert.equal(Object.keys(json('gefragt.json').fragen).length, FRAGEN_JE_LAUF);
    const [lauf] = json('archiv/2027-01.json').laeufe;
    assert.deepEqual(lauf.neu, orte.map(({ id }) => id));
    assert.equal(lauf.kosten.suchen, 32);
    assert.ok(Math.abs(lauf.kosten.dollar - (8 * 0.176 + 0.02)) < 1e-6);
    assert.match(protokoll.at(-1), /^Kosten: 1\.43 \$ \(9 Anfragen, 32 Suchen/);
  }));

test('ein Vorschlag mit einer Unterseite, die es nicht gibt, wird über die Startseite gefunden', () =>
  imOrdner(async ({ ordner, json }) => {
    const kuenstlich = netz({
      suche: nurErste([{ name: 'Burg Adler', ort: 'Musterstadt', seiten: ['https://adler.example/besuch/zeiten'] }]),
      lies: liest,
      seiten: { 'https://adler.example/': seite('<a href="/oeffnungszeiten.html">Öffnungszeiten</a>'), 'https://adler.example/oeffnungszeiten.html': seite('Öffnungszeiten: täglich 9-18 Uhr') },
    });
    const bericht = await starte(ordner, kuenstlich);
    assert.deepEqual(bericht.verworfen, []);
    assert.deepEqual(pruefeDatei(json('aktuell.json')).orte.map(({ quelle }) => quelle), ['https://adler.example/oeffnungszeiten.html']);
  }));

test('die Prüfung: bestätigt, geändert, umgezogen, weg, gerade nicht lesbar', () =>
  imOrdner(async ({ ordner, json }) => {
    mitBestand(ordner, ['gleich', 'neuzeit', 'umzug', 'weg', 'zu', 'uralt', 'netzlos'].map((id) => zeile(id, id === 'uralt' ? { geprueftAm: '2025-11-01' } : {})));
    const html = (id, zeiten) => seite(`Öffnungszeiten: ${zeiten}`).replace('Burg Adler', `Burg ${id}`);
    const gesperrt = new Response('', { status: 503 });
    const kuenstlich = netz({
      lies: liest,
      seiten: {
        'https://gleich.example/zeiten': html('gleich', 'Di-So 10-18 Uhr'),
        'https://neuzeit.example/zeiten': html('neuzeit', 'täglich 9-17 Uhr'),
        'https://umzug.example/': seite('<a href="/neu">Öffnungszeiten</a>').replace('Burg Adler', 'Burg umzug'),
        'https://umzug.example/neu': html('umzug', 'Di-So 10-18 Uhr'),
        'https://zu.example/zeiten': gesperrt,
        'https://uralt.example/zeiten': gesperrt,
        'https://netzlos.example/zeiten': Object.assign(new Error('fetch failed'), { cause: { code: 'ENOTFOUND' } }),
      },
    });
    const bericht = await starte(ordner, kuenstlich);
    const orte = Object.fromEntries(json('aktuell.json').orte.map((ort) => [ort.id, ort]));
    assert.deepEqual(Object.keys(orte), ['gleich', 'netzlos', 'neuzeit', 'umzug', 'zu']);
    assert.deepEqual([orte.gleich.geprueftAm, orte.neuzeit.geprueftAm, orte.zu.geprueftAm], [HEUTE, HEUTE, '2026-09-10']);
    assert.equal(alsOpeningHours(orte.neuzeit.oeffnung), 'Mo,Tu,We,Th,Fr,Sa,Su 09:00-17:00');
    assert.equal(orte.umzug.quelle, 'https://umzug.example/neu');
    assert.deepEqual(json('gefragt.json').unlesbar, { netzlos: HEUTE, zu: HEUTE });
    assert.equal(bericht.bestaetigt, 2);
    assert.deepEqual(bericht.geaendert, [{ id: 'neuzeit', vorher: ZEITEN, geprueftAm: '2026-09-10' }]);
    assert.deepEqual(bericht.gefallen.map(({ grund: warum, zeile: { id } }) => [id, warum]).sort(), [['uralt', 'die Seite ist nicht lesbar'], ['weg', 'die Seite gibt es nicht']]);
  }));

test('jeder Teil wird gleich gesichert, und ein Ausfall kostet nur seinen Teil', () =>
  imOrdner(async ({ ordner, json }) => {
    const staende = [];
    const kuenstlich = netz({
      lies: liest,
      seiten: { 'https://adler.example/': seite('Öffnungszeiten: täglich 9-18 Uhr') },
      suche: (_, nummer) => {
        staende.push(existsSync(join(ordner, 'aktuell.json')) ? json('aktuell.json').orte.length : 0);
        if (nummer === 4) return antwortet({ error: 'kaputt' }, 400);
        return { orte: nummer === 1 ? [{ name: 'Burg Adler', ort: 'Musterstadt', seiten: ['https://adler.example/'] }] : [] };
      },
    });
    await starte(ordner, kuenstlich);
    assert.deepEqual(staende, [0, 1, 1, 1, 1, 1, 1, 1]);
    assert.equal(Object.keys(json('gefragt.json').fragen).length, FRAGEN_JE_LAUF - 1);
  }));

test('der Deckel hält den Monat: teure Antworten beenden den Lauf, und ein zweiter Lauf zählt sie mit', () =>
  imOrdner(async ({ ordner, json }) => {
    const teuer = { input_tokens: 350_000, output_tokens: 8000, server_tool_use: { web_search_requests: 4 } };
    const erster = netz({ usage: teuer });
    await starte(ordner, erster);
    assert.equal(erster.gesendet.length, 3);
    const zweiter = netz({ usage: teuer });
    await assert.rejects(starte(ordner, zweiter), /Kein Teil/);
    assert.equal(zweiter.gesendet.length, 0);
    const { laeufe } = json('archiv/2027-01.json');
    assert.equal(laeufe.length, 2);
    assert.ok(laeufe.reduce((summe, { kosten }) => summe + kosten.dollar, 0) <= DECKEL_DOLLAR);
  }));

test('die Probe schreibt nichts und fragt wenig', () =>
  imOrdner(async ({ ordner }) => {
    const kuenstlich = netz({});
    await starte(ordner, kuenstlich, { probe: true });
    assert.equal(kuenstlich.gesendet.length, 2);
    assert.ok(!existsSync(join(ordner, 'gefragt.json')) && !existsSync(join(ordner, 'archiv')));
  }));

test('nach 25 Minuten beginnt kein neuer Teil', () =>
  imOrdner(async ({ ordner, json }) => {
    const zeiten = [0, 0, LAUF_MS + 1];
    await starte(ordner, netz({}), { uhr: () => zeiten.shift() });
    assert.equal(Object.keys(json('gefragt.json').fragen).length, 1);
  }));

test('eine volle Datei wird nur noch geprüft', () =>
  imOrdner(async ({ ordner }) => {
    mitBestand(ordner, Array.from({ length: ORTE_MAX }, (_, nummer) => zeile(`o${nummer}`, { geprueftAm: '2026-12-20' })));
    const kuenstlich = netz({});
    await starte(ordner, kuenstlich);
    assert.equal(kuenstlich.gesendet.length, 0);
  }));

test('eine unlesbare Datei hält den Lauf an, und scheitert jeder Teil, ist der Lauf rot', () =>
  imOrdner(async ({ ordner }) => {
    await assert.rejects(starte(ordner, netz({ suche: () => antwortet({ error: 'Schlüssel' }, 401) })), /Kein Teil/);
    assert.ok(!existsSync(join(ordner, 'aktuell.json')));
    writeFileSync(join(ordner, 'aktuell.json'), '{"version":2}');
    await assert.rejects(starte(ordner, netz({})), /nicht lesbar/);
    assert.equal(readFileSync(join(ordner, 'aktuell.json'), 'utf8'), '{"version":2}');
  }));
