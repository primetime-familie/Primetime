// Primetime: verschickt Push-Benachrichtigungen bei neuen, geänderten und gelöschten Terminen.
// Wird von der Datenbank (Trigger notify_events) aufgerufen, nie direkt von der App.
// Benötigte Secrets: PT_HOOK_SECRET, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT
import webpush from 'npm:web-push@3.6.7';
import {createClient} from 'npm:@supabase/supabase-js@2';

type Row = {id: string; calendar_id: string; title: string; start_date: string; end_date: string | null; all_day: boolean;
  start_time: string; end_time: string; location: string; address: string; rec: string; until: string | null; exdates: string[]};
type Msg = {title: string; body: string; ev?: string; d?: string; tag: string};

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

Deno.serve(async (req) => {
  if (req.method !== 'POST' || !env('PT_HOOK_SECRET') || req.headers.get('x-pt-secret') !== env('PT_HOOK_SECRET')) {
    return new Response('nein', {status: 401});
  }
  const p = await req.json() as {op: string; actor: string; total: number; rows: {n?: Row; o?: Row}[]};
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
    let msgs: Msg[];
    if (p.op === 'INSERT' && list.length > 3) {
      msgs = [{title: `🗓️ ${list.length} neue Termine · ${c.name}`, body: `${who} hat ${list.length} Termine eingetragen`, tag: 'bulk-' + c.id}];
    } else if (p.op === 'DELETE' && list.length > 3) {
      msgs = [{title: `❌ ${list.length} Termine gelöscht · ${c.name}`, body: `${who} hat ${list.length} Termine gelöscht`, tag: 'bulk-' + c.id}];
    } else {
      msgs = list.map((r) => {
        if (p.op === 'INSERT') return {title: `🗓️ Neuer Termin · ${c.name}`, body: `${who} hat eingetragen: ${cut(r.n!.title)} · ${when(r.n!)}`, ev: r.n!.id, d: r.n!.start_date, tag: 'ev-' + r.n!.id};
        if (p.op === 'DELETE') return {title: `❌ Termin abgesagt · ${c.name}`, body: `${who} hat abgesagt: ${cut(r.o!.title)} · ${when(r.o!)}`, tag: 'ev-' + r.o!.id};
        return changed(r.n!, r.o!, who, c.name);
      });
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
    const list = msgs.length > 4
      ? [{title: `🗓️ ${msgs.length} Termin-Änderungen`, body: `${who} hat mehrere Termine bearbeitet`, tag: 'bulk-' + cid}]
      : msgs;
    for (const s of (subs || []).filter((x) => x.user_id === uid)) {
      for (const m of list) {
        jobs.push(webpush.sendNotification({endpoint: s.endpoint, keys: {p256dh: s.p256dh, auth: s.auth}}, JSON.stringify(m), {TTL: 86400, urgency: 'normal'})
          .then(() => { sent++; })
          .catch(async (e: {statusCode?: number}) => {
            // Gerät abgemeldet oder App gelöscht: Eintrag entfernen
            if (e.statusCode === 404 || e.statusCode === 410) await db.from('push_subs').delete().eq('endpoint', s.endpoint);
            else console.error('push', e.statusCode, (e as Error).message);
          }));
      }
    }
  }
  await Promise.all(jobs);
  return new Response(JSON.stringify({sent}), {headers: {'Content-Type': 'application/json'}});
});
