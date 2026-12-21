// Primetime: MCP-Server für Claude (Remote-MCP, „Streamable HTTP“, zustandslos).
// Claude meldet sich per OAuth 2.1 über Supabase Auth an (Zustimmungsseite: oauth.html).
// Jede Abfrage läuft mit dem Zugang der angemeldeten Person, Row Level Security gilt also
// genau wie in der App: Claude sieht und ändert nur, was diese Person auch darf.
// Bereitstellen mit verify_jwt = false (die Function prüft den Zugang selbst und antwortet mit 401 + WWW-Authenticate).
import {createClient, type SupabaseClient} from 'npm:@supabase/supabase-js@2';

const URL_ = Deno.env.get('SUPABASE_URL') ?? 'https://jreagrgdlfjnfpejsdiy.supabase.co';
// Öffentlicher Schlüssel (steht auch in config.js), reicht zusammen mit dem Zugang der Person
const KEY = 'sb_publishable_ZiInCqWJdhZNKOI5poVRhg_P1YGoHOT';
const RESOURCE = URL_ + '/functions/v1/mcp';
const META = RESOURCE + '/.well-known/oauth-protected-resource';
const VERSION = '2025-06-18';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type, mcp-protocol-version, mcp-session-id, accept',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Expose-Headers': 'WWW-Authenticate, Mcp-Session-Id',
};
const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), {status, headers: {...CORS, 'Content-Type': 'application/json', ...extra}});

// ---------- Hilfen ----------
type Ev = {id: string; calendar_id: string; title: string; start_date: string; end_date: string | null; all_day: boolean; start_time: string;
  end_time: string; location: string; address: string; description: string; people: string[]; rec: string; until: string | null; exdates: string[]; remind: string};
class UserError extends Error {}
const fail = (m: string): never => { throw new UserError(m); };
const isDate = (s: unknown) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z'));
const isTime = (s: unknown) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
const pd = (s: string) => new Date(s + 'T00:00:00Z');
const ymd = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 864e5);
const today = () => new Intl.DateTimeFormat('sv-SE', {timeZone: 'Europe/Berlin'}).format(new Date());
const WD = new Intl.DateTimeFormat('de-DE', {weekday: 'long', timeZone: 'UTC'});
const REC = ['none', 'daily', 'weekly', 'monthly', 'yearly'];
const REM = ['', '0', '10', '30', '60', '120', '1440', '2880', '10080'];
const ROLE: Record<string, string> = {admin: 'Admin', member: 'Mitglied', viewer: 'Nur lesen'};

function step(base: Date, rec: string, i: number): Date | null {
  if (rec === 'daily') return addDays(base, i);
  if (rec === 'weekly') return addDays(base, 7 * i);
  if (rec === 'monthly') { const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + i, base.getUTCDate())); return d.getUTCDate() === base.getUTCDate() ? d : null; }
  if (rec === 'yearly') { const d = new Date(Date.UTC(base.getUTCFullYear() + i, base.getUTCMonth(), base.getUTCDate())); return d.getUTCMonth() === base.getUTCMonth() ? d : null; }
  return null;
}
// Alle Vorkommen eines Termins im Zeitraum (wie in der App)
function occurrences(e: Ev, from: string, to: string): {date: string; end: string}[] {
  const dur = Math.round((pd(e.end_date || e.start_date).getTime() - pd(e.start_date).getTime()) / 864e5);
  if (!e.rec || e.rec === 'none') { const en = e.end_date || e.start_date; return e.start_date <= to && en >= from ? [{date: e.start_date, end: en}] : []; }
  const out: {date: string; end: string}[] = [], base = pd(e.start_date), until = e.until || '9999-12-31';
  for (let i = 0; i < 4000; i++) {
    const d = i ? step(base, e.rec, i) : base; if (!d) continue;
    const s = ymd(d); if (s > to || s > until) break;
    const en = ymd(addDays(d, dur));
    if (en >= from && !(e.exdates || []).includes(s)) out.push({date: s, end: en});
  }
  return out;
}

async function q<T>(p: PromiseLike<{data: T | null; error: {message: string} | null}>): Promise<T> {
  const {data, error} = await p;
  if (error) fail('Datenbank: ' + error.message);
  return data as T;
}

type Ctx = {sb: SupabaseClient; uid: string};
async function calendars(c: Ctx) {
  const [cals, mem, profs] = await Promise.all([
    q<{id: string; name: string}[]>(c.sb.from('calendars').select('id,name').order('created_at')),
    q<{calendar_id: string; user_id: string; role: string}[]>(c.sb.from('members').select('calendar_id,user_id,role')),
    q<{id: string; name: string}[]>(c.sb.from('profiles').select('id,name')),
  ]);
  const name = new Map(profs.map((p) => [p.id, p.name || 'Ohne Namen']));
  return cals.map((k) => ({
    id: k.id, name: k.name,
    meine_rolle: ROLE[mem.find((m) => m.calendar_id === k.id && m.user_id === c.uid)?.role ?? ''] ?? '?',
    mitglieder: mem.filter((m) => m.calendar_id === k.id).map((m) => name.get(m.user_id) ?? 'Unbekannt'),
    _members: mem.filter((m) => m.calendar_id === k.id).map((m) => ({id: m.user_id, name: name.get(m.user_id) ?? ''})),
  }));
}
async function pickCal(c: Ctx, id: unknown) {
  const cals = await calendars(c);
  if (!id) { if (cals.length === 1) return cals[0]; fail('Bitte kalender_id angeben. Kalender: ' + cals.map((k) => `${k.name} (${k.id})`).join(', ')); }
  const k = cals.find((x) => x.id === id || x.name.toLowerCase() === String(id).toLowerCase());
  return k ?? fail('Kalender nicht gefunden oder kein Zugriff: ' + id);
}
async function act(c: Ctx, cid: string, text: string) {
  await c.sb.from('activity').insert({calendar_id: cid, text: (text + ' (über Claude)').slice(0, 290)});
}
function peopleIds(members: {id: string; name: string}[], names: unknown): string[] {
  if (!Array.isArray(names)) return [];
  return names.map((n) => {
    const s = String(n).trim().toLowerCase();
    const m = members.find((x) => x.name.toLowerCase() === s) ?? members.find((x) => x.name.toLowerCase().startsWith(s));
    return m ? m.id : fail(`Person „${n}“ ist nicht in diesem Kalender. Mitglieder: ${members.map((x) => x.name).join(', ')}`);
  });
}
const evOut = (e: Ev, cal: string, who: Map<string, string>, o?: {date: string; end: string}) => ({
  id: e.id, kalender: cal, titel: e.title,
  datum: o?.date ?? e.start_date, wochentag: WD.format(pd(o?.date ?? e.start_date)),
  ...((o?.end ?? e.end_date) && (o?.end ?? e.end_date) !== (o?.date ?? e.start_date) ? {ende_datum: o?.end ?? e.end_date} : {}),
  ganztaegig: e.all_day, ...(e.all_day ? {} : {beginn: e.start_time || undefined, ende: e.end_time || undefined}),
  ...(e.location ? {ort: e.location} : {}), ...(e.address ? {adresse: e.address} : {}), ...(e.description ? {beschreibung: e.description} : {}),
  ...(e.people?.length ? {personen: e.people.map((p) => who.get(p) ?? '?')} : {}),
  ...(e.rec !== 'none' ? {wiederholung: e.rec, ...(e.until ? {wiederholen_bis: e.until} : {}), serie_beginnt: e.start_date} : {}),
  ...(e.remind !== '' ? {erinnerung_minuten_vorher: Number(e.remind)} : {}),
});

// Felder aus den Werkzeug-Argumenten in eine Datenbank-Zeile übertragen (nur gesetzte Felder)
function toRow(a: Record<string, unknown>, members: {id: string; name: string}[]) {
  const r: Record<string, unknown> = {};
  const str = (k: string, col: string, max: number) => { if (a[k] !== undefined) { const v = String(a[k] ?? '').trim(); if (v.length > max) fail(`${k} ist zu lang (max. ${max} Zeichen)`); r[col] = v; } };
  str('titel', 'title', 200); str('ort', 'location', 200); str('adresse', 'address', 300); str('beschreibung', 'description', 5000);
  if (r.title === '') fail('titel darf nicht leer sein');
  if (a.datum !== undefined) { if (!isDate(a.datum)) fail('datum muss JJJJ-MM-TT sein'); r.start_date = a.datum; }
  if (a.ende_datum !== undefined) { if (a.ende_datum && !isDate(a.ende_datum)) fail('ende_datum muss JJJJ-MM-TT sein'); r.end_date = a.ende_datum || null; }
  if (a.ganztaegig !== undefined) r.all_day = !!a.ganztaegig;
  if (a.beginn !== undefined) { if (a.beginn && !isTime(a.beginn)) fail('beginn muss HH:MM sein'); r.start_time = a.beginn || ''; }
  if (a.ende !== undefined) { if (a.ende && !isTime(a.ende)) fail('ende muss HH:MM sein'); r.end_time = a.ende || ''; }
  if (a.wiederholung !== undefined) { if (!REC.includes(String(a.wiederholung))) fail('wiederholung: none, daily, weekly, monthly oder yearly'); r.rec = a.wiederholung; }
  if (a.wiederholen_bis !== undefined) { if (a.wiederholen_bis && !isDate(a.wiederholen_bis)) fail('wiederholen_bis muss JJJJ-MM-TT sein'); r.until = a.wiederholen_bis || null; }
  if (a.erinnerung_minuten_vorher !== undefined) {
    const v = a.erinnerung_minuten_vorher === null ? '' : String(a.erinnerung_minuten_vorher);
    if (!REM.includes(v)) fail('erinnerung_minuten_vorher: 0, 10, 30, 60, 120, 1440, 2880 oder 10080 (oder null für keine)'); r.remind = v;
  }
  if (a.personen !== undefined) r.people = peopleIds(members, a.personen);
  if (r.all_day) { r.start_time = ''; r.end_time = ''; }
  return r;
}

// ---------- Werkzeuge ----------
const S = (description: string, extra: Record<string, unknown> = {}) => ({type: 'string', description, ...extra});
const evProps = {
  titel: S('Titel des Termins'),
  datum: S('Startdatum JJJJ-MM-TT'),
  ende_datum: S('Enddatum JJJJ-MM-TT bei mehrtägigen Terminen (sonst weglassen)'),
  ganztaegig: {type: 'boolean', description: 'Ganztägig (ohne Uhrzeit)'},
  beginn: S('Beginn HH:MM (deutsche Zeit)'),
  ende: S('Ende HH:MM (deutsche Zeit)'),
  ort: S('Ort, z. B. „Oma“ oder „Schwimmbad“'),
  adresse: S('Adresse für Karten-Links'),
  beschreibung: S('Beschreibung'),
  personen: {type: 'array', items: {type: 'string'}, description: 'Namen beteiligter Mitglieder des Kalenders'},
  wiederholung: S('Wiederholung', {enum: REC}),
  wiederholen_bis: S('Letztes Datum der Wiederholung JJJJ-MM-TT'),
  erinnerung_minuten_vorher: {type: ['integer', 'null'], enum: [0, 10, 30, 60, 120, 1440, 2880, 10080, null], description: 'Push-Erinnerung so viele Minuten vorher (ganztägig: 8 Uhr am Tag bzw. Tage vorher)'},
};
const RO = {readOnlyHint: true, openWorldHint: false};
const TOOLS = [
  {name: 'kalender_liste', title: 'Kalender anzeigen', annotations: RO,
    description: 'Zeigt alle Primetime-Kalender, auf die du Zugriff hast, mit deiner Rolle und den Mitgliedern, sowie das heutige Datum (deutsche Zeit). Am besten zuerst aufrufen.',
    inputSchema: {type: 'object', properties: {}}},
  {name: 'termine_suchen', title: 'Termine suchen', annotations: RO,
    description: 'Listet Termine in einem Zeitraum (wiederkehrende Termine einzeln je Vorkommen). Optional nur ein Kalender und/oder ein Suchtext (Titel, Ort, Beschreibung).',
    inputSchema: {type: 'object', properties: {von: S('Erster Tag JJJJ-MM-TT (Standard: heute)'), bis: S('Letzter Tag JJJJ-MM-TT (Standard: von + 30 Tage, höchstens 400 Tage)'),
      kalender_id: S('ID oder Name eines Kalenders (optional)'), suchtext: S('Suchtext (optional)')}}},
  {name: 'termin_anlegen', title: 'Termin anlegen', annotations: {readOnlyHint: false, destructiveHint: false, openWorldHint: false},
    description: 'Legt einen neuen Termin an. Alle Mitglieder des Kalenders bekommen dazu eine Push-Benachrichtigung. Ohne Uhrzeit und ohne ganztaegig wird er ganztägig.',
    inputSchema: {type: 'object', properties: {kalender_id: S('ID oder Name des Kalenders (nur nötig bei mehreren Kalendern)'), ...evProps}, required: ['titel', 'datum']}},
  {name: 'termin_aendern', title: 'Termin ändern', annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false},
    description: 'Ändert einen Termin (nur die angegebenen Felder). Bei wiederkehrenden Terminen gilt die Änderung für die ganze Serie; datum ist dann der Beginn der Serie.',
    inputSchema: {type: 'object', properties: {id: S('ID des Termins'), ...evProps}, required: ['id']}},
  {name: 'termin_loeschen', title: 'Termin löschen', annotations: {readOnlyHint: false, destructiveHint: true, openWorldHint: false},
    description: 'Löscht einen Termin für alle. Mit nur_am_datum wird bei einem wiederkehrenden Termin nur dieses eine Vorkommen abgesagt. Vorher bei der Person nachfragen.',
    inputSchema: {type: 'object', properties: {id: S('ID des Termins'), nur_am_datum: S('Nur dieses Vorkommen absagen, JJJJ-MM-TT (optional)')}, required: ['id']}},
  {name: 'listen_anzeigen', title: 'Listen anzeigen', annotations: RO,
    description: 'Zeigt Listen (z. B. Einkaufsliste) mit ihren Einträgen.',
    inputSchema: {type: 'object', properties: {kalender_id: S('ID oder Name eines Kalenders (optional)'), nur_offene: {type: 'boolean', description: 'Nur nicht abgehakte Einträge'}}}},
  {name: 'listeneintraege_hinzufuegen', title: 'Zur Liste hinzufügen', annotations: {readOnlyHint: false, destructiveHint: false, openWorldHint: false},
    description: 'Fügt einer Liste einen oder mehrere Einträge hinzu.',
    inputSchema: {type: 'object', properties: {liste_id: S('ID der Liste'), eintraege: {type: 'array', items: {type: 'string'}, description: 'Texte der neuen Einträge'}}, required: ['liste_id', 'eintraege']}},
  {name: 'listeneintrag_abhaken', title: 'Eintrag abhaken', annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false},
    description: 'Hakt einen Listeneintrag ab (oder macht das Abhaken rückgängig).',
    inputSchema: {type: 'object', properties: {eintrag_id: S('ID des Eintrags'), erledigt: {type: 'boolean', description: 'true = abhaken (Standard), false = wieder offen'}}, required: ['eintrag_id']}},
  {name: 'notizen_anzeigen', title: 'Notizen anzeigen', annotations: RO,
    description: 'Zeigt Notizen, optional nur aus einem Kalender oder mit Suchtext.',
    inputSchema: {type: 'object', properties: {kalender_id: S('ID oder Name eines Kalenders (optional)'), suchtext: S('Suchtext (optional)')}}},
];

async function getEvent(c: Ctx, id: unknown) {
  if (typeof id !== 'string' || !id) fail('id fehlt');
  const rows = await q<Ev[]>(c.sb.from('events').select('*').eq('id', id).limit(1));
  return rows[0] ?? fail('Termin nicht gefunden oder kein Zugriff');
}
function checkRow(r: Record<string, unknown>, e?: Ev) {
  const start = (r.start_date ?? e?.start_date) as string, end = (r.end_date !== undefined ? r.end_date : e?.end_date) as string | null;
  if (end && end < start) fail('ende_datum liegt vor datum');
  const until = (r.until !== undefined ? r.until : e?.until) as string | null;
  if (until && until < start) fail('wiederholen_bis liegt vor datum');
}

async function call(c: Ctx, name: string, a: Record<string, unknown>): Promise<unknown> {
  switch (name) {
    case 'kalender_liste': {
      const cals = await calendars(c);
      return {heute: today(), wochentag: WD.format(pd(today())), zeitzone: 'Europe/Berlin', kalender: cals.map(({_members, ...k}) => k)};
    }
    case 'termine_suchen': {
      const from = a.von ? String(a.von) : today();
      if (!isDate(from)) fail('von muss JJJJ-MM-TT sein');
      const to = a.bis ? String(a.bis) : ymd(addDays(pd(from), 30));
      if (!isDate(to) || to < from) fail('bis muss JJJJ-MM-TT und nach von sein');
      if ((pd(to).getTime() - pd(from).getTime()) / 864e5 > 400) fail('Zeitraum höchstens 400 Tage');
      const cals = await calendars(c);
      const cal = a.kalender_id ? await pickCal(c, a.kalender_id) : null;
      let qq = c.sb.from('events').select('*').lte('start_date', to);
      if (cal) qq = qq.eq('calendar_id', cal.id);
      const evs = await q<Ev[]>(qq);
      const s = a.suchtext ? String(a.suchtext).toLowerCase() : '';
      const who = new Map(cals.flatMap((k) => k._members.map((m) => [m.id, m.name] as [string, string])));
      const cname = new Map(cals.map((k) => [k.id, k.name]));
      const out = evs.filter((e) => !s || [e.title, e.location, e.address, e.description].some((x) => (x || '').toLowerCase().includes(s)))
        .flatMap((e) => occurrences(e, from, to).map((o) => ({e, o})))
        .sort((x, y) => x.o.date.localeCompare(y.o.date) || Number(y.e.all_day) - Number(x.e.all_day) || (x.e.start_time || '').localeCompare(y.e.start_time || ''));
      return {von: from, bis: to, anzahl: out.length, termine: out.slice(0, 300).map(({e, o}) => evOut(e, cname.get(e.calendar_id) ?? '', who, o)),
        ...(out.length > 300 ? {hinweis: 'Nur die ersten 300 Termine; bitte Zeitraum verkleinern.'} : {})};
    }
    case 'termin_anlegen': {
      const cal = await pickCal(c, a.kalender_id);
      const r = toRow(a, cal._members);
      if (!r.title) fail('titel fehlt');
      if (!r.start_date) fail('datum fehlt');
      if (a.ganztaegig === undefined) r.all_day = !r.start_time;
      if (r.all_day) { r.start_time = ''; r.end_time = ''; }
      checkRow(r);
      const rows = await q<Ev[]>(c.sb.from('events').insert({...r, calendar_id: cal.id}).select('*'));
      if (!rows?.length) fail('Keine Berechtigung, in diesem Kalender Termine anzulegen');
      await act(c, cal.id, `hat „${rows[0].title}“ eingetragen`);
      return {ok: true, termin: evOut(rows[0], cal.name, new Map(cal._members.map((m) => [m.id, m.name])))};
    }
    case 'termin_aendern': {
      const e = await getEvent(c, a.id);
      const cals = await calendars(c), cal = cals.find((k) => k.id === e.calendar_id)!;
      const r = toRow(a, cal._members);
      if (r.start_time && a.ganztaegig === undefined) r.all_day = false;
      if (!Object.keys(r).length) fail('Keine Änderungen angegeben');
      checkRow(r, e);
      const rows = await q<Ev[]>(c.sb.from('events').update(r).eq('id', e.id).select('*'));
      if (!rows?.length) fail('Keine Berechtigung, diesen Termin zu ändern');
      await act(c, e.calendar_id, `hat „${rows[0].title}“ geändert`);
      return {ok: true, termin: evOut(rows[0], cal.name, new Map(cal._members.map((m) => [m.id, m.name])))};
    }
    case 'termin_loeschen': {
      const e = await getEvent(c, a.id);
      if (a.nur_am_datum) {
        const d = String(a.nur_am_datum);
        if (!isDate(d)) fail('nur_am_datum muss JJJJ-MM-TT sein');
        if (e.rec === 'none') fail('Der Termin wiederholt sich nicht; zum Löschen nur_am_datum weglassen');
        if (!occurrences(e, d, d).some((o) => o.date === d)) fail('An diesem Tag gibt es kein Vorkommen dieses Termins');
        const rows = await q<Ev[]>(c.sb.from('events').update({exdates: [...(e.exdates || []), d]}).eq('id', e.id).select('id'));
        if (!rows?.length) fail('Keine Berechtigung, diesen Termin zu ändern');
        await act(c, e.calendar_id, `hat „${e.title}“ am ${d.split('-').reverse().join('.')} abgesagt`);
        return {ok: true, abgesagt_am: d};
      }
      const rows = await q<{id: string; photos: string[]; docs: {path: string}[]}[]>(c.sb.from('events').delete().eq('id', e.id).select('id,photos,docs'));
      if (!rows?.length) fail('Keine Berechtigung, diesen Termin zu löschen');
      if (rows[0].photos?.length) await c.sb.storage.from('photos').remove(rows[0].photos);
      if (Array.isArray(rows[0].docs) && rows[0].docs.length) await c.sb.storage.from('docs').remove(rows[0].docs.map((d) => d.path));
      await act(c, e.calendar_id, `hat „${e.title}“ gelöscht`);
      return {ok: true, geloescht: e.title};
    }
    case 'listen_anzeigen': {
      const cals = await calendars(c);
      const cal = a.kalender_id ? await pickCal(c, a.kalender_id) : null;
      let ql = c.sb.from('lists').select('id,name,calendar_id').order('created_at');
      if (cal) ql = ql.eq('calendar_id', cal.id);
      const lists = await q<{id: string; name: string; calendar_id: string}[]>(ql);
      const items = lists.length ? await q<{id: string; list_id: string; text: string; done: boolean}[]>(
        c.sb.from('list_items').select('id,list_id,text,done').in('list_id', lists.map((l) => l.id)).order('created_at')) : [];
      return {listen: lists.map((l) => ({id: l.id, name: l.name, kalender: cals.find((k) => k.id === l.calendar_id)?.name,
        eintraege: items.filter((i) => i.list_id === l.id && !(a.nur_offene && i.done)).map((i) => ({id: i.id, text: i.text, erledigt: i.done}))}))};
    }
    case 'listeneintraege_hinzufuegen': {
      const texts = (Array.isArray(a.eintraege) ? a.eintraege : []).map((t) => String(t).trim()).filter(Boolean);
      if (!texts.length) fail('eintraege fehlt');
      if (texts.some((t) => t.length > 300)) fail('Ein Eintrag ist zu lang (max. 300 Zeichen)');
      const l = (await q<{id: string; name: string; calendar_id: string}[]>(c.sb.from('lists').select('id,name,calendar_id').eq('id', String(a.liste_id ?? '')).limit(1)))[0]
        ?? fail('Liste nicht gefunden oder kein Zugriff');
      const rows = await q<{id: string}[]>(c.sb.from('list_items').insert(texts.map((t) => ({list_id: l.id, text: t}))).select('id'));
      if (!rows?.length) fail('Keine Berechtigung für diese Liste');
      await act(c, l.calendar_id, texts.length === 1 ? `hat „${texts[0]}“ zu „${l.name}“ hinzugefügt` : `hat ${texts.length} Einträge zu „${l.name}“ hinzugefügt`);
      return {ok: true, liste: l.name, hinzugefuegt: texts};
    }
    case 'listeneintrag_abhaken': {
      const done = a.erledigt !== false;
      const rows = await q<{id: string; text: string; list_id: string}[]>(c.sb.from('list_items').update({done}).eq('id', String(a.eintrag_id ?? '')).select('id,text,list_id'));
      if (!rows?.length) fail('Eintrag nicht gefunden oder keine Berechtigung');
      if (done) {
        const l = (await q<{name: string; calendar_id: string}[]>(c.sb.from('lists').select('name,calendar_id').eq('id', rows[0].list_id)))[0];
        if (l) await act(c, l.calendar_id, `hat „${rows[0].text}“ abgehakt`);
      }
      return {ok: true, eintrag: rows[0].text, erledigt: done};
    }
    case 'notizen_anzeigen': {
      const cals = await calendars(c);
      const cal = a.kalender_id ? await pickCal(c, a.kalender_id) : null;
      let qn = c.sb.from('notes').select('id,title,body,calendar_id,event_id,updated_at').order('updated_at', {ascending: false}).limit(200);
      if (cal) qn = qn.eq('calendar_id', cal.id);
      const s = a.suchtext ? String(a.suchtext).toLowerCase() : '';
      const notes = (await q<{id: string; title: string; body: string; calendar_id: string; event_id: string | null; updated_at: string}[]>(qn))
        .filter((n) => !s || (n.title + ' ' + n.body).toLowerCase().includes(s));
      return {notizen: notes.map((n) => ({id: n.id, titel: n.title, text: n.body, kalender: cals.find((k) => k.id === n.calendar_id)?.name,
        ...(n.event_id ? {termin_id: n.event_id} : {}), geaendert: n.updated_at.slice(0, 10)}))};
    }
  }
  return fail('Unbekanntes Werkzeug: ' + name);
}

// ---------- MCP-Protokoll (JSON-RPC über HTTP) ----------
type Rpc = {jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Record<string, unknown>};
async function handle(m: Rpc, ctx: Ctx): Promise<unknown | undefined> {
  const ok = (result: unknown) => ({jsonrpc: '2.0', id: m.id, result});
  const err = (code: number, message: string) => ({jsonrpc: '2.0', id: m.id ?? null, error: {code, message}});
  if (m.id === undefined) return undefined; // Benachrichtigungen brauchen keine Antwort
  switch (m.method) {
    case 'initialize': {
      const v = String(m.params?.protocolVersion ?? VERSION);
      return ok({protocolVersion: ['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25'].includes(v) ? v : VERSION,
        capabilities: {tools: {listChanged: false}},
        serverInfo: {name: 'primetime', title: 'Primetime Familienkalender', version: '1.0.0'},
        instructions: 'Primetime ist der Familienkalender. Datum immer als JJJJ-MM-TT, Uhrzeiten als HH:MM in deutscher Zeit. Zuerst kalender_liste aufrufen, um Kalender-IDs und das heutige Datum zu erfahren. Vor dem Löschen nachfragen.'});
    }
    case 'ping': return ok({});
    case 'tools/list': return ok({tools: TOOLS});
    case 'tools/call': {
      const name = String(m.params?.name ?? ''), args = (m.params?.arguments ?? {}) as Record<string, unknown>;
      if (!TOOLS.some((t) => t.name === name)) return err(-32602, 'Unbekanntes Werkzeug: ' + name);
      try {
        const res = await call(ctx, name, args);
        return ok({content: [{type: 'text', text: JSON.stringify(res, null, 1)}], structuredContent: res, isError: false});
      } catch (e) {
        const msg = e instanceof UserError ? e.message : 'Interner Fehler';
        if (!(e instanceof UserError)) console.error(e);
        return ok({content: [{type: 'text', text: msg}], isError: true});
      }
    }
    case 'resources/list': return ok({resources: []});
    case 'prompts/list': return ok({prompts: []});
    default: return err(-32601, 'Methode nicht unterstützt: ' + m.method);
  }
}

const unauthorized = (desc: string) => json({error: 'invalid_token', error_description: desc}, 401,
  {'WWW-Authenticate': `Bearer realm="primetime", error="invalid_token", error_description="${desc}", resource_metadata="${META}"`});

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, {status: 204, headers: CORS});
  const path = new URL(req.url).pathname;
  // Beschreibung für OAuth: wer die Zugänge ausstellt (Supabase Auth dieses Projekts)
  if (path.endsWith('/.well-known/oauth-protected-resource') || path.includes('/.well-known/oauth-protected-resource/')) {
    return json({resource: RESOURCE, authorization_servers: [URL_ + '/auth/v1'], bearer_methods_supported: ['header'],
      scopes_supported: ['email'], resource_name: 'Primetime Familienkalender'});
  }
  if (req.method === 'GET' || req.method === 'DELETE') return json({error: 'Nur POST'}, 405, {Allow: 'POST'});
  if (req.method !== 'POST') return json({error: 'Methode nicht erlaubt'}, 405);

  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  if (!token) return unauthorized('Login required');
  const sb = createClient(URL_, KEY, {auth: {persistSession: false, autoRefreshToken: false}, global: {headers: {Authorization: 'Bearer ' + token}}});
  const {data, error} = await sb.auth.getUser(token);
  if (error || !data?.user) return unauthorized('Token invalid or expired');
  const ctx = {sb, uid: data.user.id};

  let body: Rpc | Rpc[];
  try { body = await req.json(); } catch { return json({jsonrpc: '2.0', id: null, error: {code: -32700, message: 'Ungültiges JSON'}}, 400); }
  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map((m) => handle(m, ctx)))).filter((x) => x !== undefined);
    return out.length ? json(out) : new Response(null, {status: 202, headers: CORS});
  }
  const out = await handle(body, ctx);
  return out === undefined ? new Response(null, {status: 202, headers: CORS}) : json(out);
});
