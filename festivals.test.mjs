// Stufe 1193 — die reinen Teile von `festivals.mjs`, ohne Netz und ohne Schlüssel: `node --test`.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  auftrag,
  ausgabenAus,
  FESTIVALS_JE_LAUF,
  grundGegenSeite,
  inTeile,
  LAUF_MS,
  laufe,
  naechsterSchritt,
  naechstesJahr,
  protokollZeile,
  pruefeDatei,
  pruefeQuelle,
  waehle,
  zusammen,
} from './festivals.mjs';

const HEUTE = '2027-01-03';
const festival = (id, mehr = {}) => ({ id, titel: id, stadt: 'Berlin', land: 'Deutschland', monate: [6], quelle: `https://${id}.example/`, bekannt: [], ...mehr });
const zeile = (id, von, bis = von) => ({ id, von, bis, quelle: `https://${id}.example/termine`, geprueftAm: HEUTE });

test('die Liste der Festivals ist ganz lesbar und ohne doppelte Kennung', () => {
  const quellen = JSON.parse(readFileSync(new URL('./festivals-quellen.json', import.meta.url), 'utf8'));
  assert.ok(quellen.length > 300);
  assert.ok(quellen.every((quelle) => pruefeQuelle(quelle) !== null));
  assert.equal(new Set(quellen.map(({ id }) => id)).size, quellen.length);
});

test('die nächste Ausgabe: dieses Jahr, solange ihr Monat nicht vorbei ist, sonst das nächste, im richtigen Rhythmus', () => {
  assert.equal(naechstesJahr({ monate: [6] }, '2027-06-30'), 2027);
  assert.equal(naechstesJahr({ monate: [6, 7] }, '2027-07-03'), 2027);
  assert.equal(naechstesJahr({ monate: [6] }, '2027-07-03'), 2028);
  assert.equal(naechstesJahr({ monate: [6], jahre: 'gerade' }, '2027-01-03'), 2028);
});

test('gefragt wird nur ohne Tage, nur für die kommenden Monate, zuerst nach dem am längsten nicht Gefragten', () => {
  const liste = [
    festival('neu-juni'),
    festival('neu-maerz', { monate: [3] }),
    festival('gefragt', { monate: [2] }),
    festival('in-der-app', { bekannt: [2027] }),
    festival('in-der-datei'),
    festival('nur-gerade', { jahre: 'gerade' }),
  ];
  const datei = { monat: '2026-12', ausgaben: [zeile('in-der-datei', '2027-06-04', '2027-06-06')] };
  assert.deepEqual(waehle(liste, datei, { gefragt: '2026-12' }, HEUTE).map(({ id, jahr }) => [id, jahr]), [
    ['neu-maerz', 2027],
    ['neu-juni', 2027],
    ['gefragt', 2027],
  ]);
  // Ein Jahr später gelten die Tage von 2027 nicht mehr.
  assert.equal(waehle([festival('in-der-app', { bekannt: [2027] })], null, {}, '2027-09-03')[0].jahr, 2028);
});

test('höchstens so viele je Lauf, in Fragen zu zehn', () => {
  const viele = Array.from({ length: 200 }, (_, i) => festival(`fest-${i}`));
  const gewaehlt = waehle(viele, null, {}, HEUTE);
  assert.equal(gewaehlt.length, FESTIVALS_JE_LAUF);
  assert.deepEqual(inTeile(gewaehlt, 10).map(({ length }) => length), [10, 10, 10, 10, 10, 10]);
});

test('der Auftrag nennt nur Name, Stadt, Land, Jahr, Monat und Seite', () => {
  const text = auftrag(waehle([festival('juni-fest')], null, {}, HEUTE), HEUTE);
  const liste = JSON.parse(text.slice(text.indexOf('['), text.indexOf(']') + 1));
  assert.deepEqual(liste, [{ id: 'juni-fest', titel: 'juni-fest', stadt: 'Berlin', land: 'Deutschland', jahr: 2027, ueblich: 'Juni', seite: 'https://juni-fest.example/' }]);
});

test('aus der Antwort zählt nur ein gefragtes Festival im gefragten Jahr, nahe der üblichen Zeit, mit einer Seite', () => {
  const teil = waehle([festival('a'), festival('b'), festival('c'), festival('d'), festival('e')], null, {}, HEUTE);
  const antwort = {
    ausgaben: [
      { id: 'a', von: '2027-06-04', bis: '2027-06-06', quelle: 'https://a.example/' },
      { id: 'a', von: '2027-06-11', bis: '2027-06-13', quelle: 'https://a.example/' },
      { id: 'b', von: '2026-06-04', bis: '2026-06-06', quelle: 'https://b.example/' },
      { id: 'c', von: '2027-10-04', bis: '2027-10-06', quelle: 'https://c.example/' },
      { id: 'd', von: '2027-06-04', bis: '2027-06-06', quelle: 'https://www.facebook.com/d' },
      { id: 'e', von: '2027-06-31', bis: '2027-07-01', quelle: 'https://e.example/' },
      { id: 'fremd', von: '2027-06-04', bis: '2027-06-06', quelle: 'https://fremd.example/' },
      'schief',
    ],
  };
  assert.deepEqual(ausgabenAus(antwort, teil, HEUTE), [{ id: 'a', von: '2027-06-04', bis: '2027-06-06', quelle: 'https://a.example/', geprueftAm: HEUTE }]);
  assert.deepEqual(ausgabenAus({ ausgaben: 'nichts' }, teil, HEUTE), []);
});

test('eine Seite, die es nicht gibt oder die das Jahr nicht nennt, belegt nichts; eine gesperrte widerlegt nichts', () => {
  const lang = 'Programm und Anreise. '.repeat(40);
  const tage = zeile('a', '2027-06-04');
  assert.match(grundGegenSeite({ status: 404, text: '' }, tage), /gibt es nicht/);
  assert.match(grundGegenSeite({ status: 0, text: '' }, tage), /gibt es nicht/);
  assert.match(grundGegenSeite({ status: 200, text: `<p>${lang} 4. bis 6. Juni 2026</p><script>2027</script>` }, tage), /nennt 2027 nicht/);
  assert.equal(grundGegenSeite({ status: 200, text: `<p>${lang} 4. bis 6. Juni 2027</p>` }, tage), null);
  assert.equal(grundGegenSeite({ status: 200, text: '<div id="app"></div>' }, tage), null);
  assert.equal(grundGegenSeite({ status: 403, text: '' }, tage), null);
});

// Stufe 1193b
test('im Protokoll heißt nur „gelesen", was der Job gelesen hat', () => {
  const lang = 'Programm und Anreise. '.repeat(40);
  const tage = zeile('a', '2027-06-04');
  const befund = (seite) => protokollZeile(seite, tage).split(':')[0];
  assert.equal(befund({ status: 200, text: `<p>${lang} 4. bis 6. Juni 2027</p>` }), 'gelesen');
  for (const seite of [{ status: 403, text: '' }, { status: 503, text: '' }, { status: 200, text: '<div id="app"></div>' }]) {
    assert.equal(befund(seite), 'nicht lesbar');
  }
  assert.equal(befund({ status: 404, text: '' }), 'fällt, die Seite gibt es nicht');
});

/** Ein Lauf ohne Netz: 25 Festivals in drei Fragen; die Seite ist gesperrt, also zählt jeder Termin. */
async function probelauf(mehr, pruefe) {
  const ordner = mkdtempSync(join(tmpdir(), 'festivals-'));
  const pfade = { datei: join(ordner, 'festivals', 'aktuell.json'), gefragt: join(ordner, 'festivals', 'gefragt.json') };
  const stand = () => (existsSync(pfade.datei) ? JSON.parse(readFileSync(pfade.datei, 'utf8')).ausgaben.length : 0);
  const gefragt = () => (existsSync(pfade.gefragt) ? Object.keys(JSON.parse(readFileSync(pfade.gefragt, 'utf8'))).length : 0);
  const antwort = (text) => {
    const teil = JSON.parse(text.slice(text.indexOf('['), text.indexOf(']') + 1));
    return { ausgaben: teil.map(({ id }) => ({ id, von: '2027-06-04', bis: '2027-06-06', quelle: `https://${id}.example/` })) };
  };
  const { log } = console;
  console.log = () => undefined;
  try {
    const quellen = Array.from({ length: 25 }, (_, i) => festival(`fest-${i}`));
    await pruefe({ stand, gefragt, antwort, laufe: (rest) => laufe({ probe: false, heute: HEUTE, quellen, seite: async () => ({ status: 403, text: '' }), pfade, ...mehr, ...rest }) });
  } finally {
    console.log = log;
    rmSync(ordner, { recursive: true, force: true });
  }
}

test('nach jedem Teil liegt alles Beantwortete auf der Platte, auch wenn der Lauf danach abbricht', () =>
  probelauf({}, async ({ stand, gefragt, antwort, laufe: los }) => {
    const davor = [];
    await assert.rejects(
      los({
        frage: async (text) => {
          davor.push([stand(), gefragt()]);
          return antwort(text);
        },
        seite: async () => {
          if (davor.length === 3) throw new Error('abgebrochen');
          return { status: 403, text: '' };
        },
      }),
      /abgebrochen/,
    );
    assert.deepEqual(davor, [[0, 0], [10, 10], [20, 20]]);
    assert.deepEqual([stand(), gefragt()], [20, 20]);
  }));

test('nach 25 Minuten beginnt kein neuer Teil, und die Probe schreibt nichts', async () => {
  let zeit = 0;
  await probelauf({}, async ({ stand, antwort, laufe: los }) => {
    await los({ uhr: () => zeit, frage: async (text) => ((zeit += LAUF_MS * 0.6), antwort(text)) });
    assert.equal(stand(), 20);
  });
  await probelauf({ probe: true }, async ({ stand, gefragt, antwort, laufe: los }) => {
    await los({ frage: async (text) => antwort(text) });
    assert.deepEqual([stand(), gefragt()], [0, 0]);
  });
});

test('ein Teil ohne Antwort gilt nicht als gefragt; ohne eine einzige Antwort bleibt alles, wie es war', () =>
  probelauf({}, async ({ stand, gefragt, antwort, laufe: los }) => {
    await assert.rejects(los({ frage: async () => Promise.reject(new Error('529')) }), /Keine Frage beantwortet/);
    assert.deepEqual([stand(), gefragt()], [0, 0]);
    let nr = 0;
    await los({ frage: async (text) => ((nr += 1) === 2 ? Promise.reject(new Error('529')) : antwort(text)) });
    assert.deepEqual([stand(), gefragt()], [15, 15]);
  }));

test('die neue Datei behält, was noch kommt, ersetzt neu Gelesenes und lässt Vergangenes fallen', () => {
  const alt = { monat: '2026-12', ausgaben: [zeile('vorbei', '2027-01-01'), zeile('bleibt', '2027-02-01'), zeile('neu', '2027-06-01')] };
  const datei = zusammen(alt, [zeile('neu', '2027-06-04')], HEUTE);
  assert.equal(datei.monat, '2027-01');
  assert.deepEqual(datei.ausgaben.map(({ id, von }) => [id, von]), [
    ['bleibt', '2027-02-01'],
    ['neu', '2027-06-04'],
  ]);
  assert.deepEqual(pruefeDatei(datei)?.ausgaben, datei.ausgaben);
  assert.equal(pruefeDatei(zusammen(null, [], HEUTE)), null);
});

test('die Unterhaltung geht weiter, bis ein JSON da ist', () => {
  const frage = [{ role: 'user', content: 'Frage' }];
  assert.equal(naechsterSchritt(frage, { stop_reason: 'pause_turn', content: [] }).art, 'weiter');
  const werkzeug = naechsterSchritt(frage, { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 't1' }] });
  assert.deepEqual(werkzeug.nachrichten.at(-1).content.map(({ tool_use_id, is_error }) => [tool_use_id, is_error]), [['t1', true]]);
  assert.equal(naechsterSchritt(frage, { stop_reason: 'tool_use', content: [{ type: 'server_tool_use', id: 's1' }] }).art, 'weiter');
  assert.equal(naechsterSchritt(frage, { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Ich habe gesucht.' }] }).art, 'nachfragen');
  assert.equal(naechsterSchritt(frage, { stop_reason: 'end_turn', content: [{ type: 'text', text: '{"ausgaben":[]}' }] }).art, 'fertig');
});
