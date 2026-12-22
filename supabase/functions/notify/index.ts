// Primetime: verschickt Push-Benachrichtigungen bei neuen, geänderten und gelöschten Terminen
// und Erinnerungen vor Terminen (auch wenn die App geschlossen ist).
// Wird von der Datenbank aufgerufen (Trigger notify_events, jede Minute remind_tick), nie direkt von der App.
// Benötigte Secrets: PT_HOOK_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
import * as webpush from 'npm:web-push@4.0.0';
import {createClient} from 'npm:@supabase/supabase-js@2';

type Row = {id: string; calendar_id: string; title: string; start_date: string; end_date: string | null; all_day: boolean;
  start_time: string; end_time: string; location: string; address: string; rec: string; until: string | null; exdates: string[]};
type Msg = {title: string; body: string; ev?: string; d?: string; tag: string; ttl?: number; renotify?: boolean; tab?: string};

const env = (k: string) => Deno.env.get(k) ?? '';
webpush.setVapidDetails(env('VAPID_SUBJECT'), env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));
// Neuer Schlüssel (sb_secret_…) bevorzugt, sonst der alte service_role-Schlüssel
function serverKey(): string {
  try { const k = JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}'); const v = k.default || Object.values(k)[0]; if (typeof v === 'string' && v) return v; } catch (_) { /* ignorieren */ }
  return env('SUPABASE_SERVICE_ROLE_KEY');
}
const db = createClient(env('SUPABASE_URL'), serverKey(), {auth: {persistSession: false, autoRefreshToken: false}});

const fD = new Intl.DateTimeFormat('de-DE', {weekday: 'short', day: 'numeric', month: 'numeric', timeZone: 'UTC'});
const day = (s: string) => fD.format(new Date(s + 'T12:00:00Z')).replace(',', '');
const when = (r: Row) => day(r.start_date) + (r.all_day || !r.start_time ? '' : ', ' + r.start_time);
const cut = (s: string, n = 60) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const REC: Record<string, string> = {daily: 'täglich', weekly: 'wöchentlich', monthly: 'monatlich', yearly: 'jährlich'};

function changed(n: Row, o: Row, who: string, cal: string): Msg {
  const added = (n.exdates || []).filter((x) => !(o.exdates || []).includes(x));
  if (added.length) {
    return {title: `❌ Termin abgesagt · ${cal}`, body: `${who} hat „${cut(n.title)}“ am ${added.map(day).join(', ')} abgesagt`, ev: n.id, d: n.start_date, tag: 'ev-' + n.id};
  }
  const parts: string[] = [];
  if (n.title !== o.title) parts.push(`heißt jetzt „${cut(n.title)}“`);
  if (n.start_date !== o.start_date || n.start_time !== o.start_time || n.all_day !== o.all_day || n.end_date !== o.end_date || n.end_time !== o.end_time) {
    parts.push('jetzt ' + when(n) + (n.end_time && !n.all_day ? '–' + n.end_time : '') + (n.start_time && !n.all_day ? ' Uhr' : ''));
  }
  if (n.location !== o.location || n.address !== o.address) parts.push('Ort: ' + cut(n.location || n.address || 'keiner', 50));
  if (n.rec !== o.rec || n.until !== o.until) parts.push(n.rec === 'none' ? 'wiederholt sich nicht mehr' : 'wiederholt sich ' + (REC[n.rec] || ''));
  if (n.calendar_id !== o.calendar_id) parts.push('in diesen Kalender verschoben');
  return {title: `✏️ Termin geändert · ${cal}`, body: `${who}: „${cut(o.title)}“ ${parts.join(', ') || 'wurde geändert'}`, ev: n.id, d: n.start_date, tag: 'ev-' + n.id};
}

// ---------- Erinnerungen ----------
// Termine sind in deutscher Zeit gespeichert; ganztägige Termine erinnern ab 8 Uhr.
const TZ = 'Europe/Berlin';
const fParts = new Intl.DateTimeFormat('en-US', {timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'});
function tzOffset(t: number): number {
  const g: Record<string, number> = {};
  for (const x of fParts.formatToParts(new Date(t))) g[x.type] = +x.value;
  return Math.round((Date.UTC(g.year, g.month - 1, g.day, g.hour, g.minute) - Math.floor(t / 6e4) * 6e4) / 6e4);
}
function berlinTime(date: string, time: string): number {
  const [y, m, d] = date.split('-').map(Number), [hh, mm] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - tzOffset(guess) * 6e4;
  const o2 = tzOffset(t); if (guess - o2 * 6e4 !== t) t = guess - o2 * 6e4;
  return t;
}
const berlinDay = (t: number) => new Intl.DateTimeFormat('en-CA', {timeZone: TZ}).format(new Date(t));
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addD = (s: string, n: number) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return isoDay(d); };
function stepDate(base: string, rec: string, i: number): string | null {
  const b = new Date(base + 'T00:00:00Z');
  if (rec === 'daily') return addD(base, i);
  if (rec === 'weekly') return addD(base, 7 * i);
  if (rec === 'monthly') { const d = new Date(Date.UTC(b.getUTCFullYear(), b.getUTCMonth() + i, b.getUTCDate())); return d.getUTCDate() === b.getUTCDate() ? isoDay(d) : null; }
  if (rec === 'yearly') { const d = new Date(Date.UTC(b.getUTCFullYear() + i, b.getUTCMonth(), b.getUTCDate())); return d.getUTCMonth() === b.getUTCMonth() ? isoDay(d) : null; }
  return null;
}
// Alle Tage, an denen der Termin zwischen from und to stattfindet (wie occ() in app.js)
function dates(e: Row, from: string, to: string): string[] {
  if (!e.rec || e.rec === 'none') return e.start_date >= from && e.start_date <= to ? [e.start_date] : [];
  const out: string[] = [], until = e.until || '9999-12-31';
  for (let i = 0; i < 4000; i++) {
    const s = i ? stepDate(e.start_date, e.rec, i) : e.start_date; if (!s) continue;
    if (s > to || s > until) break;
    if (s >= from && !(e.exdates || []).includes(s)) out.push(s);
  }
  return out;
}
const CATCH_UP = 15 * 6e4;  // verpasste Läufe bis zu 15 Minuten nachholen
type RemRow = Row & {remind: string; people: string[]};

async function remind(): Promise<Response> {
  const now = Date.now(), today = berlinDay(now), from = addD(today, -1), to = addD(today, 8);
  const {data: evs, error} = await db.from('events')
    .select('id,calendar_id,title,start_date,end_date,all_day,start_time,end_time,location,address,rec,until,exdates,remind,people')
    .neq('remind', '').lte('start_date', to)
    .or(`and(rec.eq.none,start_date.gte.${from}),and(rec.neq.none,or(until.is.null,until.gte.${from}))`);
  if (error) { console.error('db', error.message); return new Response('db-fehler: ' + error.message, {status: 500}); }

  // Fällige Erinnerungen suchen
  const due: {e: RemRow; date: string; at: number}[] = [];
  for (const e of (evs || []) as RemRow[]) {
    const mins = +e.remind;
    for (const d of dates(e, from, to)) {
      const at = berlinTime(d, e.all_day || !e.start_time ? '08:00' : e.start_time), fire = at - mins * 6e4;
      if (fire <= now && fire > now - CATCH_UP) due.push({e, date: d, at});
    }
  }
  // Aufräumen: alte Einträge der Liste „schon erinnert“ entfernen
  await db.from('reminders_sent').delete().lt('sent_at', new Date(now - 30 * 864e5).toISOString());
  if (!due.length) return new Response('nichts fällig');

  // Jede Erinnerung nur einmal verschicken, auch wenn zwei Läufe gleichzeitig kommen
  const {data: claimed, error: e3} = await db.from('reminders_sent')
    .upsert(due.map((x) => ({event_id: x.e.id, occ_date: x.date, mins: +x.e.remind})), {onConflict: 'event_id,occ_date,mins', ignoreDuplicates: true})
    .select('event_id,occ_date');
  if (e3) { console.error('db', e3.message); return new Response('db-fehler: ' + e3.message, {status: 500}); }
  const ok = new Set((claimed || []).map((c) => c.event_id + c.occ_date));
  const todo = due.filter((x) => ok.has(x.e.id + x.date));
  if (!todo.length) return new Response('schon erledigt');

  const cids = [...new Set(todo.map((x) => x.e.calendar_id))];
  const [{data: cals}, {data: mem}] = await Promise.all([
    db.from('calendars').select('id,name').in('id', cids),
    db.from('members').select('calendar_id,user_id').in('calendar_id', cids),
  ]);
  const calName = new Map((cals || []).map((c) => [c.id, c.name as string]));
  const perUser = new Map<string, Msg[]>();
  for (const {e, date, at} of todo) {
    const members = (mem || []).filter((m) => m.calendar_id === e.calendar_id).map((m) => m.user_id as string);
    // Wie in der App: nur die eingetragenen Personen, sonst alle im Kalender
    const who = e.people?.length ? members.filter((u) => e.people.includes(u)) : members;
    const dayTxt = date === today ? 'Heute' : date === addD(today, 1) ? 'Morgen' : day(date);
    const timeTxt = e.all_day || !e.start_time ? 'ganztägig' : e.start_time + (e.end_time ? '–' + e.end_time : '') + ' Uhr';
    const place = e.location || e.address;
    const msg: Msg = {
      title: `⏰ ${cut(e.title)}`,
      body: `${dayTxt}, ${timeTxt}${place ? ' · ' + cut(place, 50) : ''}${calName.get(e.calendar_id) ? ' · ' + calName.get(e.calendar_id) : ''}`,
      ev: e.id, d: date, tag: 'rem-' + e.id + date,
    };
    for (const u of who) perUser.set(u, [...(perUser.get(u) || []), {...msg, ttl: Math.max(600, Math.round((at - now) / 1000) + 3600)}]);
  }
  if (!perUser.size) return new Response('niemand');
  const {data: subs} = await db.from('push_subs').select('endpoint,user_id,p256dh,auth').in('user_id', [...perUser.keys()]);
  const jobs: Promise<unknown>[] = [];
  let sent = 0;
  for (const [uid, msgs] of perUser) {
    for (const s of (subs || []).filter((x) => x.user_id === uid)) {
      for (const m of msgs) jobs.push(push(s, m, m.ttl || 3600, 'high').then((ok) => { if (ok) sent++; }));
    }
  }
  await Promise.all(jobs);
  return new Response(JSON.stringify({sent}), {headers: {'Content-Type': 'application/json'}});
}

type Sub = {endpoint: string; p256dh: string; auth: string};
function push(s: Sub, m: Msg, ttl: number, urgency: 'normal' | 'high'): Promise<boolean> {
  const {title, body, ev, d, tag, renotify, tab} = m;
  return webpush.sendNotification({endpoint: s.endpoint, keys: {p256dh: s.p256dh, auth: s.auth}}, JSON.stringify({title, body, ev, d, tag, renotify, tab}), {TTL: ttl, urgency})
    .then(() => true)
    .catch(async (e: {statusCode?: number}) => {
      // Gerät abgemeldet oder App gelöscht: Eintrag entfernen
      if (e.statusCode === 404 || e.statusCode === 410) await db.from('push_subs').delete().eq('endpoint', s.endpoint);
      else console.error('push', e.statusCode, (e as Error).message);
      return false;
    });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST' || !env('PT_HOOK_SECRET') || req.headers.get('x-pt-secret') !== env('PT_HOOK_SECRET')) {
    return new Response('nein', {status: 401});
  }
  const p = await req.json() as {op: string; actor: string; total: number; rows: {n?: Row; o?: Row}[]};
  if (p.op === 'REMIND') return remind();
  const rows = p.rows || [];
  if (!rows.length) return new Response('leer');

  // Nachrichten je Kalender sammeln
  const byCal = new Map<string, {n?: Row; o?: Row}[]>();
  for (const r of rows) {
    const cid = (r.n || r.o)!.calendar_id;
    byCal.set(cid, [...(byCal.get(cid) || []), r]);
  }
  const cids = [...byCal.keys()];
  const [{data: cals, error: e1}, {data: mem, error: e2}, {data: actor}] = await Promise.all([
    db.from('calendars').select('id,name').in('id', cids),
    db.from('members').select('calendar_id,user_id').in('calendar_id', cids),
    db.from('profiles').select('name').eq('id', p.actor).maybeSingle(),
  ]);
  if (e1 || e2) { console.error('db', e1?.message, e2?.message); return new Response('db-fehler: ' + (e1?.message || e2?.message), {status: 500}); }
  const who = actor?.name || 'Jemand';
  const perUser = new Map<string, Msg[]>();
  for (const c of cals || []) {
    const list = byCal.get(c.id)!;
    // Änderungen dieser Person in diesem Kalender zählen (gleitend 30 Minuten) → nur EINE Benachrichtigung,
    // die bei jeder weiteren Änderung still aktualisiert wird
    const isCancel = (r: {n?: Row; o?: Row}) => p.op === 'DELETE' || (p.op === 'UPDATE' && (r.n!.exdates || []).some((x) => !(r.o!.exdates || []).includes(x)));
    const k = {ins: p.op === 'INSERT' ? list.length : 0, del: list.filter(isCancel).length, upd: 0};
    k.upd = list.length - k.ins - k.del;
    const titles = [...new Set(list.map((r) => (r.n || r.o)!.title))];
    const {data: b, error: e4} = await db.rpc('bump_notify_batch', {p_actor: p.actor, p_cal: c.id, p_ins: k.ins, p_upd: k.upd, p_del: k.del, p_titles: titles});
    if (e4) console.error('batch', e4.message);
    const bb = (Array.isArray(b) ? b[0] : b) as {ins: number; upd: number; del: number; titles: string[]} | null;
    const tot = bb ? bb.ins + bb.upd + bb.del : list.length;
    const tag = 'b-' + p.actor + '-' + c.id;
    let msgs: Msg[];
    if (tot <= 1 && list.length === 1) {
      const r = list[0];
      const one: Msg = p.op === 'INSERT' ? {title: `🗓️ Neuer Termin · ${c.name}`, body: `${who} hat eingetragen: ${cut(r.n!.title)} · ${when(r.n!)}`, ev: r.n!.id, d: r.n!.start_date, tag: ''}
        : p.op === 'DELETE' ? {title: `❌ Termin abgesagt · ${c.name}`, body: `${who} hat abgesagt: ${cut(r.o!.title)} · ${when(r.o!)}`, tag: ''}
        : changed(r.n!, r.o!, who, c.name);
      msgs = [{...one, tag, renotify: true}];
    } else {
      const s = bb || {...k, titles};
      const parts = [s.ins ? `${s.ins} neu` : '', s.upd ? `${s.upd} geändert` : '', s.del ? `${s.del} abgesagt` : ''].filter(Boolean);
      const names = (s.titles || []).slice(0, 3).map((t) => cut(t, 30)).join(', ') + ((s.titles || []).length > 3 ? ' …' : '');
      msgs = [{title: `🗓️ ${tot} Änderungen · ${c.name}`, body: `${who}: ${parts.join(', ')}${names ? ' – ' + names : ''}`, tag, renotify: false, tab: 'aktivitaet'}];
    }
    for (const m of mem || []) {
      if (m.calendar_id !== c.id || m.user_id === p.actor) continue;
      perUser.set(m.user_id + '|' + c.id, msgs);
    }
  }
  if (!perUser.size) return new Response('niemand');

  const uids = [...new Set([...perUser.keys()].map((k) => k.split('|')[0]))];
  const [{data: subs}, {data: prefs}] = await Promise.all([
    db.from('push_subs').select('endpoint,user_id,p256dh,auth').in('user_id', uids),
    db.from('profiles').select('id,notify_off').in('id', uids),
  ]);
  const off = new Map((prefs || []).map((x) => [x.id, new Set<string>(x.notify_off || [])]));

  const jobs: Promise<unknown>[] = [];
  let sent = 0;
  for (const [key, msgs] of perUser) {
    const [uid, cid] = key.split('|');
    if (off.get(uid)?.has(cid)) continue;
    const list = msgs;
    for (const s of (subs || []).filter((x) => x.user_id === uid)) {
      for (const m of list) jobs.push(push(s, m, 86400, 'normal').then((ok) => { if (ok) sent++; }));
    }
  }
  await Promise.all(jobs);
  return new Response(JSON.stringify({sent}), {headers: {'Content-Type': 'application/json'}});
});
