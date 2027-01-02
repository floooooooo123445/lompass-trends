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
  besuchLink,
  DECKEL_DOLLAR,
  DeckelErreicht,
  deutscheFassung,
  dollarAus,
  fragesteller,
  grundGegenZeiten,
  istOffen,
  jedesMit,
  kasse,
  LAUF_MS,
  laufe,
  mitGemeinde,
  NEBENEINANDER,
  nenntOrt,
  ORTE_MAX,
  orteAus,
  pruefeDatei,
  pruefeOeffnung,
  PRUEFUNGEN_JE_LAUF,
  PRUEFUNGEN_MAX,
  quelleAus,
  seiteFuer,
  SPERRE_TAGE,
  SPERRE_UNLESBAR_TAGE,
  TAGE,
  textAus,
  VORSCHLAEGE_JE_ART,
  vorschlaegeAus,
  waehlePruefungen,
  waehleVorschlaege,
  wikidata,
  zeitenLink,
  zeitenAus,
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

const vorschlag = (nummer, land, sprachen, mehr = {}) => ({ wikidata: `Q${nummer}`, id: `burg-o${nummer}`, name: `Burg O${nummer}`, art: 'burg-schloss', ort: 'Musterstadt', land, sprachen, ...mehr });
const kennungen = (orte) => orte.map(({ wikidata: kennung }) => kennung);

test('Vorschläge: die bekanntesten zuerst, reihum durch die Länder, die vier größten öfter', () => {
  const offene = [vorschlag(1, 'Bayern', 90), vorschlag(2, 'Bayern', 80), vorschlag(3, 'Bayern', 70), vorschlag(4, 'Bayern', 60), vorschlag(5, 'Hessen', 50), vorschlag(6, 'Hessen', 40), vorschlag(7, 'Saarland', 3)];
  assert.deepEqual(kennungen(waehleVorschlaege(offene, [], {}, 6)), ['Q1', 'Q2', 'Q3', 'Q5', 'Q7', 'Q4']);
  const bestand = ['a', 'b', 'c'].map((id) => zeile(id, { wikidata: `Q9${id}` }));
  assert.deepEqual(kennungen(waehleVorschlaege(offene, bestand, {}, 3)), ['Q5', 'Q7', 'Q1'], 'Bayern hat schon drei');
  assert.equal(waehleVorschlaege(Array.from({ length: 40 }, (_, nummer) => vorschlag(nummer, 'Hessen', 1)), [], {}).length, VORSCHLAEGE_JE_ART);
});

test('Vorschläge: nichts Bekanntes, nichts doppelt, und Verworfenes erst nach der Sperre und hinter den anderen', () => {
  const verworfen = { Q1: { tag: '2026-12-10', grund: 'x' }, Q2: { tag: '2026-06-10', grund: 'x' } };
  assert.ok(SPERRE_TAGE > 31 && SPERRE_TAGE < 214);
  assert.ok(SPERRE_UNLESBAR_TAGE > 31 && SPERRE_UNLESBAR_TAGE < 59, 'setzt genau einen Lauf aus');
  const unlesbar = { Q5: { tag: '2026-12-10', grund: 'die Seite ist nicht lesbar' } };
  assert.deepEqual(['2027-01-10', '2027-02-10'].map((tag) => istOffen(vorschlag(5), [], unlesbar, tag)), [false, true]);
  assert.deepEqual([1, 2, 3, 4].map((nummer) => istOffen(vorschlag(nummer), [zeile('x', { wikidata: 'Q3' })], verworfen, HEUTE)), [false, true, false, true]);
  assert.deepEqual(kennungen(waehleVorschlaege([vorschlag(2, 'Hessen', 50), vorschlag(4, 'Hessen', 5)], [], verworfen)), ['Q4', 'Q2']);
  const gleich = [vorschlag(5, 'Bayern', 9), vorschlag(6, 'Bayern', 8, { id: 'burg-o5' }), vorschlag(7, 'Bayern', 7, { id: 'adler', name: 'Adler' }), vorschlag(8, 'Bayern', 6)];
  assert.deepEqual(kennungen(waehleVorschlaege(gleich, [zeile('adler')], {})), ['Q5', 'Q8']);
  const stadtmuseum = (ort) => ({ name: 'Stadtmuseum', ort, land: 'Bayern', id: `stadtmuseum-${ort.toLowerCase()}` });
  assert.equal(waehleVorschlaege([vorschlag(1, 'Bayern', 1, stadtmuseum('Roth'))], [zeile('x', stadtmuseum('Erlangen'))], {}).length, 1);
});

test('geprüft werden die ältesten Zeilen zuerst, keine junge, und jede einmal im Jahr', () => {
  const orte = [zeile('jung', { geprueftAm: '2026-12-10' }), zeile('mittel', { geprueftAm: '2026-08-10' }), zeile('alt', { geprueftAm: '2026-07-10' }), zeile('zu', { geprueftAm: '2026-06-10' })];
  assert.deepEqual(waehlePruefungen(orte, { zu: '2026-12-10' }, HEUTE).map(({ id }) => id), ['alt', 'mittel', 'zu']);
  const viele = (zahl) => Array.from({ length: zahl }, (_, nummer) => zeile(`o${nummer}`));
  assert.equal(waehlePruefungen(viele(300), {}, HEUTE).length, PRUEFUNGEN_JE_LAUF);
  assert.equal(waehlePruefungen(viele(ORTE_MAX), {}, HEUTE).length, PRUEFUNGEN_MAX);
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
  assert.equal(zeitenLink('<a href="/preise-oeffnungszeiten/angebote">Angebote</a><a href="/preise-oeffnungszeiten">Preise</a>', start), 'https://www.adler.example/preise-oeffnungszeiten');
});

test('der Weg zur Seite für Besucher, die genaueste zuerst', () => {
  const start = 'https://www.adler.example/';
  const finde = (...links) => besuchLink(links.map(([ziel, text]) => `<a href="${ziel}">${text}</a>`).join(''), start);
  assert.equal(finde(['/besuch/', 'Besuch'], ['/a', 'Besucherinformationen']), 'https://www.adler.example/a');
  assert.equal(finde(['/service/preise-zeiten', 'Mehr']), 'https://www.adler.example/service/preise-zeiten');
  assert.equal(finde(['/b', 'Ihr Besuch']), 'https://www.adler.example/b');
  assert.equal(finde(['/besuchte-laender', 'Besuchte Länder'], ['/shop', 'Gutscheine']), null);
});

test('die deutsche Fassung einer fremdsprachigen Seite', () => {
  const englisch = '<html lang="en"><head><link rel="alternate" hreflang="de" href="/schloss"></head>';
  assert.equal(deutscheFassung(englisch, 'https://adler.example/en/castle'), 'https://adler.example/schloss');
  assert.equal(deutscheFassung(englisch.replace('"en"', '"de-DE"'), 'https://adler.example/en/castle'), null);
  assert.equal(deutscheFassung('<html lang="en">', 'https://adler.example/en/castle'), null);
});

test('ob eine Seite den Ort nennt: auch mit dem Namen der Gemeinde darin, aber nicht jede Seite der Stadt', () => {
  const schloss = { name: 'Heidelberger Schloss', ort: 'Heidelberg' };
  assert.ok(nenntOrt('Schloss Heidelberg: Öffnungszeiten', schloss));
  assert.ok(!nenntOrt('Rathaus Heidelberg: Öffnungszeiten', schloss));
  assert.ok(nenntOrt('Der Zoo der Stadt Saarbrücken', { name: 'Saarbrücker Zoo', ort: 'Saarbrücken' }));
  assert.ok(nenntOrt('Dr.-Carl-Häberlin-Friesen-Museum in Wyk auf Föhr', { name: 'Friesenmuseum', ort: 'Wyk auf Föhr' }));
  assert.ok(nenntOrt('Kloster Maulbronn', { name: 'Zisterzienserabtei Maulbronn', ort: 'Maulbronn' }));
  assert.ok(!nenntOrt('Schloss Anderswo', { name: 'Schloss Falkenau', ort: 'Musterstadt' }));
});

test('was eine Seite hergibt, und sonst der Grund', () => {
  const lies = (html, status = 200, adresse = 'https://kreis.example/a') => seiteFuer({ status, html, adresse }, ADLER);
  assert.match(lies(seite('Öffnungszeiten: täglich 10-18 Uhr')).auszug, /täglich 10-18 Uhr/);
  assert.deepEqual(lies('', 404), { grund: 'die Seite gibt es nicht', offen: false });
  assert.deepEqual(lies('', 503), { grund: 'die Seite ist nicht lesbar', offen: true });
  assert.equal(lies('<div id="app"></div>').offen, true);
  assert.equal(lies(seite('')).grund, 'die Seite nennt keine Öffnungszeiten');
  assert.equal(lies(seite('Öffnungszeiten: heute bis 18 Uhr geöffnet. Sie können Ihre Einwilligung jederzeit widerrufen.')).grund, 'die Seite nennt keine Öffnungszeiten');
  assert.equal(lies(seite('Öffnungszeiten täglich von bis Winterzeit 09.00 Uhr 17.00 Uhr')).grund, null);
  assert.equal(lies(seite('Öffnungszeiten: Das Gelände ist jederzeit frei zugänglich')).grund, null);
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
    ['die Uhrzeiten stehen nicht da', oeffnung([regel(TAGE, '00:00', '24:00')]), 'Führungen sind jederzeit möglich'],
    ['die Zeiten enden mit dem Jahr', oeffnung([regel(TAGE, '10:00', '16:00', { von: '11-01', bis: '12-31' }), regel(TAGE, '10:00', '18:00', SOMMER)]), 'November/Dezember täglich 10-16 Uhr, April bis Oktober täglich 10-18 Uhr'],
  ];
  for (const [erwartet, zeiten, beleg] of falsch) assert.equal(grund(zeiten, beleg), erwartet, beleg);
  const wortlaut = 'die Stelle steht nicht auf der Seite';
  assert.equal(grundGegenZeiten(oeffnung([jeden]), ['täglich 10-18 Uhr'], 'täglich 10-17 Uhr', HEUTE), wortlaut);
  assert.equal(grundGegenZeiten(oeffnung([jeden]), undefined, 'täglich 10-18 Uhr', HEUTE), wortlaut);
});

// --- Wikidata ---------------------------------------------------------------------

const fund = (nummer, mehr = {}) => ({ ort: `Q${nummer}`, name: `Burg O${nummer}`, website: `http://www.o${nummer}.example/`, punkt: 'Point(11.1 49.5)', sprachen: '5', ...mehr });

test('die Zeilen von Wikidata werden Orte: jeder einmal, mit https, die bekanntesten zuerst', () => {
  const zeilen = [
    fund(1, { website: 'https://adler.example/en/castle' }),
    fund(1, { website: 'http://adler.example/' }),
    fund(2, { name: 'Burg Bussard (Musterstadt)', sprachen: '12', punkt: 'Point(11.123456789 49.5)' }),
    fund(3, { website: 'https://www.umweltatlas.bayern.de/bericht.pdf' }),
    fund(4, { website: 'https://www.facebook.com/burg' }),
    fund(5, { name: 'KZ-Gedenkstätte Musterstadt' }),
    fund(6, { punkt: 'unbekannt' }),
  ];
  assert.deepEqual(orteAus(zeilen, 'burg-schloss'), [
    { wikidata: 'Q2', name: 'Burg Bussard', art: 'burg-schloss', koordinate: { latitude: 49.5, longitude: 11.12346 }, seiten: ['https://www.o2.example/'], sprachen: 12 },
    { wikidata: 'Q1', name: 'Burg O1', art: 'burg-schloss', koordinate: { latitude: 49.5, longitude: 11.1 }, seiten: ['https://adler.example/', 'https://adler.example/en/castle'], sprachen: 5 },
  ]);
  assert.equal(quelleAus('http://www.adler.example/'), 'https://www.adler.example/');
  assert.equal(quelleAus('https://www.wsa-toenning.wsv.de/turm'), null);
});

test('Gemeinde und Land kommen aus dem Gemeindeschlüssel und müssen zum Punkt passen', () => {
  const [ort] = orteAus([fund(1, { name: 'Frauenkirche, Nürnberg' })], 'kloster-kirche');
  const gemeinde = (schluessel, name) => ({ ort: 'Q1', schluessel, gemeinde: name });
  const gefunden = mitGemeinde(ort, [{ ...gemeinde('09162000', 'München'), ort: 'Q2' }, gemeinde('01001000', 'Flensburg'), gemeinde('09564000', 'Nürnberg')]);
  assert.deepEqual([gefunden.id, gefunden.name, gefunden.ort, gefunden.land], ['frauenkirche-nuernberg', 'Frauenkirche', 'Nürnberg', 'Bayern']);
  assert.equal(mitGemeinde(ort, [gemeinde('01001000', 'Flensburg')]), null);
  assert.equal(mitGemeinde(ort, []), null);
});

test('ein Ort mit mehreren Klassen gehört zur ersten Art, und fällt Wikidata aus, bleibt, was schon da ist', async () => {
  const antworten = async (abfrage) => {
    if (abfrage.includes('?schluessel')) return [...abfrage.matchAll(/wd:(Q\d+)/g)].map(([, ort]) => ({ ort, schluessel: '09564000', gemeinde: 'Nürnberg' }));
    if (abfrage.includes(`wd:${ARTEN.therme[0]}`)) throw new Error('Wikidata antwortet nicht');
    return abfrage.includes(`wd:${ARTEN['burg-schloss'][0]}`) ? [fund(1), fund(2)] : abfrage.includes(`wd:${ARTEN.tierpark[0]}`) ? [fund(1), fund(3)] : [];
  };
  const stumm = console.log;
  console.log = () => undefined;
  try {
    const orte = await vorschlaegeAus(antworten, { orte: [], verworfen: {} }, HEUTE);
    assert.deepEqual(orte.map(({ wikidata: kennung, art }) => [kennung, art]), [['Q1', 'burg-schloss'], ['Q3', 'tierpark'], ['Q2', 'burg-schloss']]);
  } finally {
    console.log = stumm;
  }
});

test('Wikidata: ein zweiter Versuch nach der genannten Pause, dann ist Schluss', async () => {
  const pausen = [];
  const mit = (...schritte) => wikidata(async () => schritte.shift(), async (ms) => void pausen.push(ms));
  const gut = () => new Response(JSON.stringify({ results: { bindings: [{ ort: { value: 'http://www.wikidata.org/entity/Q1' } }] } }));
  assert.deepEqual(await mit(new Response('', { status: 429, headers: { 'retry-after': '40' } }), gut())('x'), [{ ort: 'Q1' }]);
  assert.ok(pausen.includes(40_000));
  await assert.rejects(mit(new Response('{"results": {"bind'), new Response('', { status: 503 }), gut())('x'), /antwortet nicht/);
});

// --- Das Geld -----------------------------------------------------------------------

const USAGE = { input_tokens: 5000, output_tokens: 1000 };

test('der Preis einer Anfrage aus ihrer Quittung', () => {
  assert.equal(Number(dollarAus(USAGE).toFixed(4)), 0.02);
  assert.equal(Number(dollarAus({ input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1_000_000, cache_read_input_tokens: 1_000_000 }).toFixed(4)), 4.1);
});

test('die Kasse: nichts geht hinaus, was nicht mehr unter den Deckel passt', () => {
  const geld = kasse(1);
  const reserve = geld.reserve(2000);
  assert.ok(reserve > 4 * dollarAus(USAGE), 'weit mehr als das Übliche');
  assert.ok(geld.reicht(reserve));
  geld.buche({ input_tokens: 300_000, output_tokens: 0 }, reserve);
  assert.equal(geld.stand().dollar, 0.6);
  geld.buche(undefined, 0.35);
  assert.equal(geld.stand().dollar, 0.95, 'ohne Quittung gilt die Reserve');
  assert.ok(!geld.reicht(reserve));
});

const antwortet = (daten, status = 200) => new Response(JSON.stringify(daten), { status });
const fertig = (json, usage = USAGE) => antwortet({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(json) }], usage });
const ohnePause = async () => undefined;

test('eine Antwort ohne JSON wird einmal nachgefragt, und die KI bekommt keine Werkzeuge', async () => {
  const gesendet = [];
  const ohneJson = () => antwortet({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'Nichts.' }], usage: USAGE });
  const mit = (...antworten) => fragesteller({ schluessel: 'x', geld: kasse(3), schlafe: ohnePause, hole: async (_, { body }) => (gesendet.push(JSON.parse(body)), antworten.shift()) });
  assert.deepEqual(await mit(ohneJson(), fertig({ orte: [] }))('Lies'), { orte: [] });
  assert.match(gesendet[1].messages.at(-1).content, /nur mit dem JSON/);
  assert.ok(gesendet.every((body) => body.tools === undefined));
  await assert.rejects(mit(ohneJson(), ohneJson(), fertig({}))('Lies'), /kein JSON/);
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
  const frage = fragesteller({ schluessel: 'x', geld: kasse(0.05), schlafe: ohnePause, hole: async () => ((anfragen += 1), fertig({})) });
  await assert.rejects(frage('Lies'), DeckelErreicht);
  assert.equal(anfragen, 0);
});

// --- Ganze Läufe mit künstlichen Antworten ---------------------------------------------

/** Ein Netz aus künstlichen Seiten; `funde` nennt Wikidata als Burgen, `lies` beantwortet die Anfragen an die KI. */
function netz({ seiten = {}, funde = [], lies = () => null, usage = USAGE }) {
  const gesendet = [];
  const abfragen = [];
  const hole = async (adresse, { body } = {}) => {
    const url = new URL(adresse);
    if (url.host === 'api.anthropic.com') {
      const inhalt = JSON.parse(body).messages[0].content;
      gesendet.push(inhalt);
      const antwort = lies === null ? null : JSON.parse(inhalt.slice(inhalt.indexOf('Ausflugsziele:\n[') + 15, inhalt.indexOf('\n\nRegeln:'))).map((ort) => lies(ort, gesendet.length));
      const fehler = antwort?.find((eintrag) => eintrag instanceof Response);
      return fehler ?? fertig({ orte: antwort.filter((eintrag) => eintrag !== null) }, usage);
    }
    if (url.host === 'query.wikidata.org') {
      const abfrage = new URLSearchParams(body).get('query');
      abfragen.push(abfrage);
      if (funde === null) return new Response('überlastet', { status: 503 });
      const zeilen = abfrage.includes('?schluessel')
        ? [...abfrage.matchAll(/wd:(Q\d+)/g)].map(([, ort]) => ({ ort, schluessel: '09999999', gemeinde: 'Musterstadt' }))
        : abfrage.includes(`wd:${ARTEN['burg-schloss'][0]} `) ? funde : [];
      return antwortet({ results: { bindings: zeilen.map((eine) => Object.fromEntries(Object.entries(eine).map(([name, value]) => [name, { value }]))) } });
    }
    if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /geheim', { status: 200 });
    const inhalt = seiten[adresse];
    if (inhalt instanceof Error) throw inhalt;
    return inhalt === undefined ? new Response('', { status: 404 }) : inhalt instanceof Response ? inhalt.clone() : new Response(inhalt, { headers: { 'content-type': 'text/html; charset=utf-8' } });
  };
  return { hole, gesendet, abfragen };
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
/** So viele Burgen, jede mit ihrer Seite. */
const burgen = (anzahl) => {
  const nummern = Array.from({ length: anzahl }, (_, stelle) => stelle + 1);
  return {
    funde: nummern.map((nummer) => fund(nummer, { name: `Burg Adler${nummer}`, sprachen: String(100 - nummer) })),
    seiten: Object.fromEntries(nummern.map((nummer) => [`https://www.o${nummer}.example/`, seite('Öffnungszeiten: täglich 9-18 Uhr').replace('Burg Adler', `Burg Adler${nummer}`)])),
  };
};

test('ein erster Lauf: die Vorschläge mit belegten Zeiten werden Zeilen, der Rest wird verworfen und nicht gleich wieder gelesen', () =>
  imOrdner(async ({ ordner, json, protokoll }) => {
    const falkenau = (punkt) => seite('Öffnungszeiten: Di-So 11-17 Uhr', ld({ name: 'Schloss Falkenau', geo: punkt })).replace('Burg Adler', 'Schloss Falkenau');
    const kuenstlich = netz({
      funde: [
        fund(1, { name: 'Burg Adler', website: 'http://adler.example/', sprachen: '90' }),
        fund(2, { name: 'Schloss Falkenau', website: 'https://falkenau.example/', sprachen: '80' }),
        fund(3, { name: 'Schloss Falkenau am Berg', website: 'https://falkenau.example/berg', sprachen: '70' }),
        fund(4, { name: 'Burg Geheim', website: 'https://geheim.example/geheim', sprachen: '60' }),
        fund(5, { name: 'Burg Weg', website: 'https://weg.example/', sprachen: '50' }),
        fund(6, { name: 'Burg Unklar', website: 'https://unklar.example/', sprachen: '40' }),
      ],
      lies: liest,
      seiten: {
        'https://adler.example/': seite('<a href="/oeffnungszeiten">Öffnungszeiten</a> Heute 10-12 Uhr'),
        'https://adler.example/oeffnungszeiten': seite('Öffnungszeiten: täglich 9-18 Uhr'),
        'https://falkenau.example/': falkenau({ latitude: '49.51', longitude: '11.1' }),
        'https://falkenau.example/berg': falkenau({ latitude: '49.9', longitude: '10.9' }).replaceAll('Schloss Falkenau', 'Schloss Falkenau am Berg'),
        'https://unklar.example/': seite('Öffnungszeiten: samstags 10-12 Uhr').replace('Burg Adler', 'Burg Unklar'),
      },
    });
    const bericht = await starte(ordner, kuenstlich);

    const { monat, orte } = pruefeDatei(json('aktuell.json'));
    assert.equal(monat, '2027-01');
    assert.deepEqual(orte.map(({ id, quelle, wikidata: kennung, koordinateAus, koordinate, geprueftAm }) => [id, quelle, kennung, koordinateAus, koordinate.latitude, geprueftAm]), [
      ['burg-adler-musterstadt', 'https://adler.example/oeffnungszeiten', 'Q1', 'wikidata', 49.5, HEUTE],
      ['schloss-falkenau-musterstadt', 'https://falkenau.example/', 'Q2', 'wikidata', 49.5, HEUTE],
    ]);
    assert.equal(alsOpeningHours(orte[0].oeffnung), 'Mo,Tu,We,Th,Fr,Sa,Su 09:00-18:00');
    const gruende = { Q3: 'zwei Koordinaten widersprechen sich', Q4: 'die Seite ist nicht lesbar', Q5: 'die Seite gibt es nicht', Q6: 'die Seite nennt keine klaren Zeiten' };
    assert.deepEqual(Object.fromEntries(bericht.verworfen.map(({ wikidata: kennung, grund: warum }) => [kennung, warum])), gruende);
    assert.deepEqual(json('gemerkt.json').verworfen, Object.fromEntries(Object.entries(gruende).map(([kennung, warum]) => [kennung, { tag: HEUTE, grund: warum }])));
    const [lauf] = json('archiv/2027-01.json').laeufe;
    assert.deepEqual(lauf.neu, orte.map(({ id }) => id));
    assert.deepEqual(lauf.kosten, { dollar: 0.02, anfragen: 1, eingabe: 5000, ausgabe: 1000 });
    assert.match(protokoll.at(-1), /^Kosten: 0\.02 \$ \(1 Anfragen/);

    const zweiter = await starte(ordner, kuenstlich, { heute: '2027-02-10' });
    assert.deepEqual([zweiter.neu, zweiter.verworfen, kuenstlich.gesendet.length], [[], [], 1]);
  }));

test('eine Unterseite, die es nicht gibt, wird über die Startseite gefunden, auch über die Seite für Besucher', () =>
  imOrdner(async ({ ordner, json }) => {
    const kuenstlich = netz({
      funde: [fund(1, { name: 'Burg Adler', website: 'https://adler.example/alt/burg' })],
      lies: liest,
      seiten: {
        'https://adler.example/': seite('<a href="/besuch">Ihr Besuch</a>'),
        'https://adler.example/besuch': seite('<a href="/oeffnungszeiten.html">Öffnungszeiten</a>'),
        'https://adler.example/oeffnungszeiten.html': seite('Öffnungszeiten: täglich 9-18 Uhr'),
      },
    });
    const bericht = await starte(ordner, kuenstlich);
    assert.deepEqual(bericht.verworfen, []);
    assert.deepEqual(pruefeDatei(json('aktuell.json')).orte.map(({ quelle }) => quelle), ['https://adler.example/oeffnungszeiten.html']);
  }));

test('fällt Wikidata aus, prüft der Lauf die vorhandenen Orte und endet ohne Fehler', () =>
  imOrdner(async ({ ordner, json, protokoll }) => {
    const ohneAlles = netz({ funde: null });
    assert.deepEqual((await starte(ordner, ohneAlles)).neu, []);
    assert.equal(ohneAlles.abfragen.length, 2, 'nach dem zweiten Versuch ist Schluss');
    mitBestand(ordner, [zeile('gleich')]);
    const bericht = await starte(ordner, netz({ funde: null, lies: liest, seiten: { 'https://gleich.example/zeiten': seite('Öffnungszeiten: Di-So 10-18 Uhr').replace('Burg Adler', 'Burg gleich') } }));
    assert.equal(bericht.bestaetigt, 1);
    assert.equal(json('aktuell.json').orte[0].geprueftAm, HEUTE);
    assert.ok(protokoll.some((worte) => worte.startsWith('Wikidata antwortet nicht')));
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
    assert.deepEqual(json('gemerkt.json').unlesbar, { netzlos: HEUTE, zu: HEUTE });
    assert.equal(bericht.bestaetigt, 2);
    assert.deepEqual(bericht.geaendert, [{ id: 'neuzeit', vorher: ZEITEN, geprueftAm: '2026-09-10' }]);
    assert.deepEqual(bericht.gefallen.map(({ grund: warum, zeile: { id } }) => [id, warum]).sort(), [['uralt', 'die Seite ist nicht lesbar'], ['weg', 'die Seite gibt es nicht']]);
  }));

test('jeder Teil wird gleich gesichert, und ein Ausfall kostet nur seinen Teil', () =>
  imOrdner(async ({ ordner, json }) => {
    const staende = [];
    const kuenstlich = netz({
      ...burgen(12),
      lies: (ort, nummer) => {
        staende[nummer - 1] = existsSync(join(ordner, 'aktuell.json')) ? json('aktuell.json').orte.length : 0;
        return nummer === 2 ? antwortet({ error: 'kaputt' }, 400) : liest(ort);
      },
    });
    const bericht = await starte(ordner, kuenstlich);
    assert.deepEqual(staende, [0, 5, 5]);
    assert.equal(json('aktuell.json').orte.length, 7);
    assert.deepEqual([bericht.verworfen, json('gemerkt.json').verworfen], [[], {}], 'die fünf kommen im nächsten Lauf wieder');
  }));

test('der Deckel hält den Monat: teure Antworten beenden den Lauf, und ein zweiter Lauf zählt sie mit', () =>
  imOrdner(async ({ ordner, json }) => {
    const teuer = { input_tokens: 1_000_000, output_tokens: 95_000 };
    const erster = netz({ ...burgen(12), usage: teuer });
    await starte(ordner, erster);
    assert.equal(erster.gesendet.length, 1);
    const zweiter = netz({ ...burgen(24), usage: teuer });
    await assert.rejects(starte(ordner, zweiter), /Kein Teil/);
    assert.equal(zweiter.gesendet.length, 0);
    const { laeufe } = json('archiv/2027-01.json');
    assert.equal(laeufe.length, 2);
    assert.ok(laeufe.reduce((summe, { kosten }) => summe + kosten.dollar, 0) <= DECKEL_DOLLAR);
  }));

test('die Probe schreibt nichts und fragt wenig', () =>
  imOrdner(async ({ ordner }) => {
    const kuenstlich = netz({ ...burgen(12), lies: liest });
    assert.equal((await starte(ordner, kuenstlich, { probe: true })).neu.length, 2);
    assert.equal(kuenstlich.gesendet.length, 1);
    assert.ok(!existsSync(join(ordner, 'gemerkt.json')) && !existsSync(join(ordner, 'archiv')));
  }));

test('nach 25 Minuten beginnt kein neuer Teil, und auch Wikidata fragt niemand mehr', () =>
  imOrdner(async ({ ordner, json }) => {
    const kuenstlich = netz({ ...burgen(12), lies: liest });
    await starte(ordner, kuenstlich, { uhr: () => (kuenstlich.gesendet.length === 0 ? 0 : LAUF_MS + 1) });
    assert.equal(json('aktuell.json').orte.length, 5);
    const spaet = netz(burgen(3));
    let gefragt = 0;
    await starte(ordner, spaet, { heute: '2027-02-10', uhr: () => (gefragt++ === 0 ? 0 : LAUF_MS + 1) });
    assert.deepEqual(spaet.abfragen, []);
  }));

test('eine volle Datei wird nur noch geprüft', () =>
  imOrdner(async ({ ordner }) => {
    mitBestand(ordner, Array.from({ length: ORTE_MAX }, (_, nummer) => zeile(`o${nummer}`, { geprueftAm: '2026-12-20' })));
    const kuenstlich = netz(burgen(3));
    await starte(ordner, kuenstlich);
    assert.deepEqual([kuenstlich.gesendet, kuenstlich.abfragen], [[], []]);
  }));

test('eine unlesbare Datei hält den Lauf an, und scheitert jeder Teil, ist der Lauf rot', () =>
  imOrdner(async ({ ordner }) => {
    await assert.rejects(starte(ordner, netz({ ...burgen(3), lies: () => antwortet({ error: 'Schlüssel' }, 401) })), /Kein Teil/);
    assert.ok(!existsSync(join(ordner, 'aktuell.json')));
    writeFileSync(join(ordner, 'aktuell.json'), '{"version":2}');
    await assert.rejects(starte(ordner, netz({})), /nicht lesbar/);
    assert.equal(readFileSync(join(ordner, 'aktuell.json'), 'utf8'), '{"version":2}');
  }));

test('liest die KI keine Zeiten ab, steht ihr Grund im Protokoll', () => {
  const orte = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  const antwort = { orte: [{ id: 'a', grund: 'nur die Zeiten\n von heute' }, { id: 'b', grund: { ohne: 'Text' } }] };
  assert.deepEqual(zeitenAus(antwort, orte, HEUTE).map(({ grund }) => grund), [
    'die Seite nennt keine klaren Zeiten (nur die Zeiten von heute)',
    'die Seite nennt keine klaren Zeiten',
    'die Seite nennt keine klaren Zeiten',
  ]);
});

test('eine Winterpause darf neben der Saison stehen, ein anderes Datum nicht', () => {
  const regeln = [{ von: '04-01', bis: '11-01', tage: ['di', 'mi', 'do', 'fr', 'sa', 'so'], zeiten: [{ von: '10:00', bis: '17:00' }] }];
  const grund = (pause) => {
    const text = `${pause} geschlossen 1. April bis 1. November Di - So 10:00 - 17:00 Uhr`;
    return grundGegenZeiten({ regeln, geschlossen: [] }, [text], text, HEUTE);
  };
  assert.equal(grund('2. November bis 31. März'), null);
  assert.equal(grund('15. November bis 31. März'), 'ein Datum der Seite fehlt');
});

test('der Lauf holt nicht alle Seiten zugleich und behält die Reihenfolge', async () => {
  const liste = Array.from({ length: 3 * NEBENEINANDER + 1 }, (_, stelle) => stelle);
  let offen = 0;
  let meiste = 0;
  const ergebnis = await jedesMit(liste, async (zahl) => {
    offen += 1;
    meiste = Math.max(meiste, offen);
    await new Promise((fertig) => setTimeout(fertig, (zahl * 7) % 5));
    offen -= 1;
    return zahl * 2;
  });
  assert.deepEqual(ergebnis, liste.map((zahl) => zahl * 2));
  assert.equal(meiste, NEBENEINANDER);
});

test('neben „täglich" zählt die eigene Zeit eines Wochentags, die Zeit einer Führung nicht', () => {
  const regel = (tage, von, bis) => ({ tage, zeiten: [{ von, bis }] });
  const alleTage = ['mo', 'di', 'mi', 'do', 'fr', 'sa', 'so'];
  const dom = 'Besichtigung: täglich in der Regel von 10:00 Uhr bis 17:45 Uhr (letzter Einlass: 17:30 Uhr) sonntags und an kirchlichen Feiertagen in der Regel von 13:30 Uhr bis 16:30 Uhr (letzter Einlass: 16:15 Uhr)';
  const taeglich = 'täglich in der Regel von 10:00 Uhr bis 17:45 Uhr';
  const sonntags = 'sonntags und an kirchlichen Feiertagen in der Regel von 13:30 Uhr bis 16:30 Uhr';
  const nur = pruefeOeffnung({ regeln: [regel(alleTage, '10:00', '17:45')], geschlossen: [] });
  const beide = pruefeOeffnung({ regeln: [regel(alleTage.slice(0, 6), '10:00', '17:45'), regel(['so'], '13:30', '16:30')], geschlossen: [] });
  assert.equal(grundGegenZeiten(nur, [taeglich], dom, HEUTE), 'neben „täglich" steht eine andere Zeit');
  assert.equal(grundGegenZeiten(beide, [taeglich, sonntags], dom, HEUTE), null);
  const stadt = 'Öffnungszeiten täglich 10 - 17 Uhr öffentliche Führungen: SA, SO und feiertags 11 - 13 Uhr';
  assert.equal(grundGegenZeiten(pruefeOeffnung({ regeln: [regel(alleTage, '10:00', '17:00')], geschlossen: [] }), ['täglich 10 - 17 Uhr'], stadt, HEUTE), null);
});
