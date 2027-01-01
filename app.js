/* Primetime – gemeinsamer Kalender für Familie und Freunde */
{
'use strict';
const CFG = window.PRIMETIME_CONFIG || {};
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const parse = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const today = () => ymd(new Date());
const rel = n => ymd(addDays(new Date(), n));
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const MON = ['Januar','Februar','März','April','Mai','Juni','Juli','August','September','Oktober','November','Dezember'];
const WD = ['Mo','Di','Mi','Do','Fr','Sa','So'];
const fD = new Intl.DateTimeFormat('de-DE', {weekday:'short', day:'numeric', month:'long'});
const fDL = new Intl.DateTimeFormat('de-DE', {weekday:'long', day:'numeric', month:'long', year:'numeric'});
const fDLs = new Intl.DateTimeFormat('de-DE', {weekday:'long', day:'numeric', month:'long'});
const fmt = s => fD.format(parse(s));
const COLORS = ['#ff6b57','#2f9bff','#22a06b','#f5a524','#a259ff','#ff4d9a','#14b8c4','#6b7280'];
const ROLES = {admin:'Admin', member:'Mitglied', viewer:'Nur lesen'};
/* Auswählbare Logos für Termine; gespeichert wird der Schlüssel (events.logo) */
const LOGOS = {urlaub: ['🏖️', 'Urlaub'], arbeit: ['💼', 'Arbeit'], geburtstag: ['🎂', 'Geburtstag'], ausflug: ['🏞️', 'Ausflug'], arzt: ['🩺', 'Arzt'], schule: ['🎓', 'Schule/Kita'], sport: ['⚽', 'Sport'], essen: ['🍽️', 'Essen'], feier: ['🎉', 'Feier'], fahrt: ['🚗', 'Fahrt'], einkaufen: ['🛒', 'Einkaufen'], haushalt: ['🏠', 'Haushalt']};
const logo = e => LOGOS[e.logo] ? `<span class="lg" role="img" aria-label="${LOGOS[e.logo][1]}">${LOGOS[e.logo][0]}</span>` : '';
const REC = {none:'Keine', daily:'Täglich', weekly:'Wöchentlich', monthly:'Monatlich', yearly:'Jährlich'};
const REM = {'':'Keine','0':'Zur Startzeit','10':'10 Minuten vorher','30':'30 Minuten vorher','60':'1 Stunde vorher','120':'2 Stunden vorher','1440':'1 Tag vorher','2880':'2 Tage vorher','10080':'1 Woche vorher'};
const BL = {'':'Nur bundesweite',BW:'Baden-Württemberg',BY:'Bayern',BE:'Berlin',BB:'Brandenburg',HB:'Bremen',HH:'Hamburg',HE:'Hessen',MV:'Mecklenburg-Vorpommern',NI:'Niedersachsen',NW:'Nordrhein-Westfalen',RP:'Rheinland-Pfalz',SL:'Saarland',SN:'Sachsen',ST:'Sachsen-Anhalt',SH:'Schleswig-Holstein',TH:'Thüringen'};
const LS = {
  get(k, d) { try { const v = localStorage.getItem('pt.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('pt.' + k, JSON.stringify(v)); } catch (e) {} },
  del(k) { try { localStorage.removeItem('pt.' + k); } catch (e) {} }
};

/* ---------- Start-Prüfung ---------- */
if (!CFG.url || !CFG.key || /DEIN|YOUR/.test(CFG.url + CFG.key) || !window.supabase) {
  $('#boot').innerHTML = '<div class="welcome"><h2>Fast geschafft</h2><p>In der Datei <b>config.js</b> fehlen noch die Supabase-Adresse und der öffentliche Schlüssel.</p></div>';
  throw new Error('Primetime: config.js fehlt');
}
const sb = supabase.createClient(CFG.url, CFG.key, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: true}});

const empty = () => ({me: null, users: [], calendars: [], events: [], notes: [], lists: [], polls: [], activity: [], bl: ''});
let S = empty();
let active = LS.get('active', 'all');
const U = {tab: 'kalender', mode: 'month', cur: today(), sel: today(), q: ''};
let undoFn = null, started = false, loaded = false, openEv = null, channel = null;

/* ---------- Helfer ---------- */
const user = id => S.users.find(u => u.id === id) || {id, name: 'Unbekannt', color: '#8a9593'};
const cal = id => S.calendars.find(c => c.id === id);
const role = (cid, uid = S.me) => cal(cid)?.members.find(m => m.uid === uid)?.role || null;
const myCals = () => S.calendars.filter(c => role(c.id));
const shown = cid => role(cid) && (active === 'all' || active === cid);
const canEdit = cid => ['admin','member'].includes(role(cid));
const isAdmin = cid => role(cid) === 'admin';
/* Wer den Kalender angelegt hat und dort noch Admin ist (wie calendar_owner() in der Datenbank), sonst null */
const owner = cid => { const by = cal(cid)?.by; return by && role(cid, by) === 'admin' ? by : null; };
const mayDelCal = cid => isAdmin(cid) && [null, S.me].includes(owner(cid));
const anyEdit = () => myCals().some(c => canEdit(c.id));
const av = (id, sz) => { const u = user(id); return `<span class="av" style="background:${esc(u.color)}${sz ? `;width:${sz}px;height:${sz}px` : ''}" title="${esc(u.name)}">${esc((u.name || '?').slice(0, 1).toUpperCase())}</span>`; };
const greet = d => d === today() ? 'Heute' : d === rel(1) ? 'Morgen' : '';
const evColor = e => e.color || cal(e.cal)?.color || '#888';
const mapQ = e => (e.addr || e.loc || '').trim();
const mapLinks = q => {
  const u = encodeURIComponent(q), a = ([h, n]) => `<a class="mapb" href="${h}" target="_blank" rel="noopener">${n}</a>`;
  const G = 'https://www.google.com/maps/search/?api=1&query=' + u, GR = 'https://www.google.com/maps/dir/?api=1&destination=' + u, A = 'https://maps.apple.com/?q=' + u, AR = 'https://maps.apple.com/?daddr=' + u, O = ['https://www.openstreetmap.org/search?query=' + u, 'OpenStreetMap'];
  const main = isIOS ? [[A, 'Karte öffnen'], [AR, 'Route planen']] : [[G, 'Karte öffnen'], [GR, 'Route planen']];
  const rest = isIOS ? [[G, 'Google Maps'], [GR, 'Google-Route'], O] : [[A, 'Apple Karten'], O];
  return `<div class="maps">${main.map(a).join('')}</div><details class="morem"><summary>Andere Karten</summary><div class="maps">${rest.map(a).join('')}</div></details>`;
};
const ago = ts => { const m = Math.round((Date.now() - ts) / 6e4); if (m < 1) return 'gerade eben'; if (m < 60) return `vor ${m} Min.`; const h = Math.round(m / 60); if (h < 24) return `vor ${h} Std.`; const d = Math.round(h / 24); return d === 1 ? 'gestern' : `vor ${d} Tagen`; };
const nowHM = () => { const n = new Date(); return pad(n.getHours()) + ':' + pad(n.getMinutes()); };

function toast(msg, undo) {
  const t = $('#toast'); $('#tmsg').textContent = msg; undoFn = undo || null; $('#tbtn').hidden = !undo; t.style.display = 'flex';
  clearTimeout(toast.h); toast.h = setTimeout(() => { t.style.display = 'none'; undoFn = null; }, undo ? 7000 : 4000);
}
$('#tbtn').onclick = async () => { const f = undoFn; undoFn = null; $('#toast').style.display = 'none'; if (f) { await f(); toast('Wiederhergestellt'); } };

function errMsg(e) {
  const m = (e && (e.message || e.error_description || String(e))) || '';
  if (/row-level security|permission denied/i.test(m)) return 'Dafür fehlen dir die Rechte.';
  if (/Failed to fetch|NetworkError|Load failed|network/i.test(m)) return 'Keine Verbindung. Bitte später erneut versuchen.';
  if (/rate limit|too many|security purposes/i.test(m)) return 'Zu viele Versuche. Bitte ein paar Minuten warten.';
  if (/Token has expired|invalid|otp/i.test(m)) return 'Der Code ist falsch oder abgelaufen.';
  if (/Admin|Einladung|angemeldet|angelegt hat/.test(m)) return m;
  return 'Das hat nicht geklappt: ' + m;
}
/* Führt eine Datenbank-Aktion aus, zeigt Fehler und lädt danach neu. */
async function run(p, ok) {
  try {
    const {data, error} = await p;
    if (error) { console.error(error); toast(errMsg(error)); return null; }
    if (ok) toast(ok);
    soon();
    return data ?? true;
  } catch (e) { console.error(e); toast(errMsg(e)); return null; }
}
const act = (cid, text, ev, day) => sb.from('activity').insert({calendar_id: cid, text: text.slice(0, 290), ...(ev ? {event_id: ev} : {}), ...(day ? {day} : {})}).then(() => {}, () => {});

/* ---------- Daten ---------- */
const rowToEv = r => ({id: r.id, cal: r.calendar_id, title: r.title, start: r.start_date, end: r.end_date || '', allDay: r.all_day, startT: r.start_time, endT: r.end_time, loc: r.location, addr: r.address, desc: r.description, color: r.color, logo: r.logo || '', people: r.people || [], rec: r.rec, until: r.until || '', ex: r.exdates || [], remind: r.remind, photos: r.photos || [], docs: Array.isArray(r.docs) ? r.docs : [], comments: [], by: r.created_by, ts: Date.parse(r.created_at)});
const evToRow = e => ({calendar_id: e.cal, title: e.title, start_date: e.start, end_date: e.end || null, all_day: !!e.allDay, start_time: e.startT || '', end_time: e.endT || '', location: e.loc || '', address: e.addr || '', description: e.desc || '', color: e.color || '', logo: e.logo || '', people: e.people || [], rec: e.rec || 'none', until: e.until || null, exdates: e.ex || [], remind: e.remind || '', photos: e.photos || [], docs: e.docs || []});

let loadNr = 0;
async function load() {
  const nr = ++loadNr;
  const q = t => sb.from(t).select('*');
  const res = await Promise.all([q('profiles'), q('calendars').order('created_at'), q('members'), q('events'), q('comments').order('created_at'), q('notes').order('updated_at', {ascending: false}), q('lists').order('created_at'), q('list_items').order('created_at'), q('polls').order('created_at', {ascending: false}), q('poll_options').order('day'), q('poll_votes'), q('activity').order('created_at', {ascending: false}).limit(150)]);
  if (nr !== loadNr) return; // eine neuere Abfrage läuft schon, alte Antwort verwerfen
  const bad = res.find(r => r.error); if (bad) throw bad.error;
  const [pr, ca, me, ev, co, no, li, it, po, op, vo, ac] = res.map(r => r.data || []);
  const N = empty(); N.me = S.me;
  N.users = pr.map(p => ({id: p.id, name: p.name || 'Ohne Namen', color: p.color, bl: p.bl, off: p.notify_off || []}));
  N.bl = pr.find(p => p.id === S.me)?.bl || '';
  N.calendars = ca.map(c => ({id: c.id, name: c.name, color: c.color, by: c.created_by, members: me.filter(m => m.calendar_id === c.id).sort((a, b) => a.joined_at.localeCompare(b.joined_at)).map(m => ({uid: m.user_id, role: m.role}))}));
  N.events = ev.map(rowToEv);
  const byEv = new Map(N.events.map(e => [e.id, e]));
  for (const c of co) byEv.get(c.event_id)?.comments.push({id: c.id, uid: c.user_id, text: c.body, ts: Date.parse(c.created_at)});
  N.notes = no.map(n => ({id: n.id, cal: n.calendar_id, title: n.title, text: n.body, eventId: n.event_id || '', uid: n.user_id, ts: Date.parse(n.updated_at)}));
  N.lists = li.map(l => ({id: l.id, cal: l.calendar_id, name: l.name, items: it.filter(i => i.list_id === l.id).map(i => ({id: i.id, text: i.text, done: ticks.get(i.id) ?? i.done, ts: i.created_at}))}));
  N.polls = po.map(p => ({id: p.id, cal: p.calendar_id, title: p.title, by: p.created_by, startT: p.start_time, closed: p.closed, options: op.filter(o => o.poll_id === p.id).map(o => ({id: o.id, date: o.day, votes: vo.filter(v => v.option_id === o.id).map(v => v.user_id)}))}));
  N.activity = ac.map(a => ({ts: Date.parse(a.created_at), uid: a.user_id, cal: a.calendar_id, text: a.text, ev: a.event_id || '', day: a.day || ''}));
  S = N; loaded = true;
  if (active !== 'all' && !cal(active)) active = 'all';
  LS.set('cache:' + S.me, S);
}
let rt, fails = 0, stamp = '';
function soon() { clearTimeout(rt); rt = setTimeout(refresh, 300); }
async function refresh() {
  try { await load(); setSync(true); fails = 0; } catch (e) {
    console.error(e); setSync(false);
    if (document.visibilityState === 'visible') { clearTimeout(rt); rt = setTimeout(refresh, Math.min(30000, 2000 * 2 ** fails++)); } // z. B. Netz nach dem Aufwecken noch nicht da
    return;
  }
  render();
  if (openEv && dlg.open && !dlg.contains(document.activeElement?.closest('input,textarea,select'))) showEvent(openEv.id, openEv.date, true);
}
function setSync(ok) { const s = $('#sync'); s.classList.toggle('off', !ok); s.lastChild.textContent = ok ? 'Live' : 'Offline'; s.title = ok ? 'Mit allen Geräten verbunden' : 'Keine Verbindung – Änderungen werden nicht gespeichert'; }
/* Live-Verbindung: jede Änderung in der Datenbank lädt neu. Nach jedem (Wieder-)Verbinden auch, weil dazwischen etwas verpasst sein kann. */
function connect() {
  const old = channel; channel = null;
  if (old) sb.removeChannel(old);
  const ch = channel = sb.channel('primetime');
  ch.on('postgres_changes', {event: '*', schema: 'public'}, soon).subscribe(st => { if (ch !== channel) return; if (st === 'SUBSCRIBED') soon(); else check(); });
}
/* Sicherheitsnetz, falls die Live-Verbindung schweigt: kleine Abfrage, ob es Neues gibt, und nur dann alles laden. */
async function check() {
  if (!started || document.visibilityState !== 'visible') return;
  try {
    const res = await Promise.all([sb.from('events').select('updated_at', {count: 'exact'}).order('updated_at', {ascending: false}).limit(1), sb.from('activity').select('created_at').order('created_at', {ascending: false}).limit(1)]);
    const bad = res.find(r => r.error); if (bad) throw bad.error;
    const s = JSON.stringify(res.map(r => [r.count, r.data]));
    if (s !== stamp) { stamp = s; soon(); } else if (!fails) setSync(true);
  } catch (e) { console.error(e); setSync(false); }
}
function wake() {
  if (!started || document.visibilityState !== 'visible') return;
  soon();
  if (channel && ['closed', 'errored'].includes(channel.state)) connect();
}
window.addEventListener('online', wake);
window.addEventListener('pageshow', e => { if (e.persisted) wake(); });
window.addEventListener('offline', () => setSync(false));
let lastDay = today();
document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') return; const t = today(); if (t !== lastDay) { if (U.sel === lastDay) U.sel = t; if (U.cur === lastDay) U.cur = t; lastDay = t; if (started) renderView(); } });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && started) { wake(); if (U.tab === 'aktivitaet') clearPush(); } });

/* ---------- Wiederholungen ---------- */
function step(base, rec, i) {
  if (rec === 'daily') return addDays(base, i);
  if (rec === 'weekly') return addDays(base, 7 * i);
  if (rec === 'monthly') { const d = new Date(base.getFullYear(), base.getMonth() + i, base.getDate()); return d.getDate() === base.getDate() ? d : null; }
  if (rec === 'yearly') { const d = new Date(base.getFullYear() + i, base.getMonth(), base.getDate()); return d.getMonth() === base.getMonth() ? d : null; }
  return null;
}
function occ(from, to, all) {
  const out = [];
  for (const e of S.events) {
    if (!(all ? role(e.cal) : shown(e.cal))) continue;
    const dur = Math.round((parse(e.end || e.start) - parse(e.start)) / 864e5);
    if (!e.rec || e.rec === 'none') { const en = e.end || e.start; if (e.start <= to && en >= from) out.push({e, date: e.start, end: en}); continue; }
    const base = parse(e.start), until = e.until || '9999-12-31';
    for (let i = 0; i < 4000; i++) {
      const d = i ? step(base, e.rec, i) : base; if (!d) continue;
      const s = ymd(d); if (s > to || s > until) break;
      const en = ymd(addDays(d, dur));
      if (en >= from && !(e.ex || []).includes(s)) out.push({e, date: s, end: en});
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || (b.e.allDay - a.e.allDay) || (a.e.startT || '').localeCompare(b.e.startT || ''));
}
const onDay = (list, d) => list.filter(o => o.date <= d && o.end >= d);
/* Mehrtägig: „Sa., 2. Jan., 10:00 bis Mo., 4. Jan., 18:00 Uhr“ */
const spanText = (e, a, b) => { const t = x => !e.allDay && e.startT && x ? ', ' + x : ''; return `${fmt(a)}${t(e.startT)} bis ${fmt(b)}${t(e.endT)}${t(e.endT || e.startT) ? ' Uhr' : ''}`; };
function timeText(e) { if (e.allDay) return 'Ganztägig'; let t = e.startT || ''; if (e.endT) t += ' – ' + e.endT; return t ? t + ' Uhr' : ''; }

/* ---------- Feiertage ---------- */
const holCache = {};
function holidays(y) {
  const key = y + S.bl; if (holCache[key]) return holCache[key];
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
  const E = new Date(y, mo - 1, da), o = n => ymd(addDays(E, n)), f2 = (mm, dd) => `${y}-${pad(mm)}-${pad(dd)}`;
  const bb = new Date(y, 10, 22); while (bb.getDay() !== 3) bb.setDate(bb.getDate() - 1);
  const L = [[f2(1,1),'Neujahr'],[o(-2),'Karfreitag'],[o(1),'Ostermontag'],[f2(5,1),'Tag der Arbeit'],[o(39),'Christi Himmelfahrt'],[o(50),'Pfingstmontag'],[f2(10,3),'Tag der Deutschen Einheit'],[f2(12,25),'1. Weihnachtstag'],[f2(12,26),'2. Weihnachtstag'],
    [f2(1,6),'Heilige Drei Könige','BW BY ST'],[f2(3,8),'Frauentag','BE MV'],[o(60),'Fronleichnam','BW BY HE NW RP SL'],[f2(8,15),'Mariä Himmelfahrt','SL'],[f2(9,20),'Weltkindertag','TH'],[f2(10,31),'Reformationstag','BB HB HH MV NI SN ST SH TH'],[f2(11,1),'Allerheiligen','BW BY NW RP SL'],[ymd(bb),'Buß- und Bettag','SN']];
  const r = {}; for (const [dt, n, st] of L) if (!st || (S.bl && st.split(' ').includes(S.bl))) r[dt] = n;
  return holCache[key] = r;
}
const hol = d => holidays(+d.slice(0, 4))[d];

/* ---------- Symbole & Kopf ---------- */
const TABS = [['kalender','Kalender'],['listen','Listen'],['notizen','Notizen'],['umfragen','Abstimmungen'],['aktivitaet','Aktivität'],['gruppen','Gruppen & Einstellungen']];
const IC = {kalender:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4M16 3v4"/>',listen:'<path d="M10 6h10M10 12h10M10 18h10"/><path d="M4 6l1.2 1.2L7.5 5M4 12l1.2 1.2L7.5 11M4 18l1.2 1.2L7.5 17"/>',notizen:'<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>',umfragen:'<path d="M5 20V11M12 20V4M19 20v-6"/>',aktivitaet:'<path d="M6 16v-5a6 6 0 0 1 12 0v5l2 2H4z"/><path d="M10 21a2 2 0 0 0 4 0"/>',gruppen:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14.6a5 5 0 0 1 5.5 5.4"/>',clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',mehr:'<path d="M4 7h16M4 12h16M4 17h16"/>',pin:'<path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',rep:'<path d="M4 11a8 8 0 0 1 14-4l2 2M20 5v4h-4M20 13a8 8 0 0 1-14 4l-2-2M4 19v-4h4"/>',einladen:'<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><path d="M19 8v6M16 11h6"/>',regler:'<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',plus:'<path d="M12 5v14M5 12h14"/>',lock:'<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'};
const icon = k => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
const LOGO = '<img class="mark" src="icons/icon.svg" alt="">';
/* Handy: drei Menüpunkte, alles Weitere liegt unter „Mehr“; „Neues“ steckt in der Glocke */
const PHONE = [['kalender','Kalender'],['listen','Listen'],['mehr','Mehr']];
const SUB = ['notizen','umfragen','gruppen','einstellungen'];
const isTab = h => h === 'mehr' || h === 'einstellungen' || TABS.some(t => t[0] === h);
const pollsWaiting = () => S.polls.filter(p => shown(p.cal) && canEdit(p.cal) && !p.closed && !p.options.some(o => o.votes.includes(S.me))).length;
/* Neue Einträge der anderen seit dem letzten Öffnen von „Neues“ (pro Gerät gemerkt) */
function unseen() {
  const k = 'seen:' + S.me; let t = LS.get(k, 0);
  if (!t) { if (!loaded) return 0; t = Date.now(); LS.set(k, t); }
  return S.activity.filter(a => a.ts > t && a.uid !== S.me && shown(a.cal)).length;
}

function renderTop() {
  $('#nav').innerHTML = TABS.map(([k, n]) => `<a href="#${k}" class="${U.tab === k ? 'on' : ''}">${icon(k)}${n}</a>`).join('');
  const cur = SUB.includes(U.tab) ? 'mehr' : U.tab, wait = pollsWaiting(), news = unseen();
  $('#app').dataset.tab = U.tab;
  $('#tabbar').innerHTML = PHONE.map(([k, n]) => `<a href="#${k}" class="${cur === k ? 'on' : ''}" ${cur === k ? 'aria-current="page"' : ''}>${icon(k)}${n}${k === 'mehr' && wait ? `<em class="bdg" aria-label="${wait} offen">${wait}</em>` : ''}</a>`).join('');
  const back = SUB.includes(U.tab) ? ['mehr', 'Mehr'] : U.tab === 'aktivitaet' ? ['kalender', 'Kalender'] : null;
  $('#ptitle').innerHTML = back ? `<a class="back" href="#${back[0]}" aria-label="Zurück zu ${back[1]}"><span aria-hidden="true">‹</span>${back[1]}</a>` : U.tab === 'kalender' ? `Hallo ${esc(user(S.me).name)}` : U.tab === 'mehr' ? 'Mehr' : 'Primetime';
  $('#bell').innerHTML = icon('aktivitaet') + (news ? `<em class="bdg">${news > 9 ? '9+' : news}</em>` : '');
  $('#bell').setAttribute('aria-label', news ? `Neues, ${news} ungelesen` : 'Neues');
  $('#meBtn').innerHTML = av(S.me) + `<span>${esc(user(S.me).name)}</span>`;
  const cs = myCals();
  $('#cals').innerHTML = `<button class="chip ${active === 'all' ? 'on' : ''}" data-cal="all">Alle</button>` + cs.map(c => `<button class="chip ${active === c.id ? 'on' : ''}" data-cal="${esc(c.id)}"><span class="dot" style="background:${esc(c.color)}"></span>${esc(c.name)}</button>`).join('') + `<button class="chip" data-newcal>+ Kalender</button>`;
  $('#sideCals').innerHTML = `<button class="cal ${active === 'all' ? 'on' : ''}" data-cal="all"><span class="dot" style="background:var(--tod)"></span>Alle Kalender</button>` + cs.map(c => `<button class="cal ${active === c.id ? 'on' : ''}" data-cal="${esc(c.id)}"><span class="dot" style="background:${esc(c.color)}"></span>${esc(c.name)}<span class="tag">${ROLES[role(c.id)]}</span></button>`).join('') + `<button class="cal" data-newcal>+ Neuer Kalender</button>`;
  document.querySelectorAll('.newbtn').forEach(b => b.hidden = !anyEdit());
}
for (const el of [$('#nav'), $('#bell')]) el.addEventListener('click', ev => { if (ev.target.closest('a[href="#aktivitaet"]')) setTimeout(clearPush, 50); });
for (const el of [$('#cals'), $('#sideCals')]) el.addEventListener('click', ev => {
  const b = ev.target.closest('[data-cal]'); if (b) { active = b.dataset.cal; LS.set('active', active); render(); return; }
  if (ev.target.closest('[data-newcal]')) calDialog();
});
/* Neuer Termin startet heute – oder am gewählten Tag, wenn der in der Zukunft liegt */
const newDay = () => { const d = U.tab === 'kalender' ? (U.mode === 'month' ? U.sel : U.cur) : today(); return d && d > today() ? d : today(); };
document.querySelectorAll('.newbtn').forEach(b => b.onclick = () => eventForm(null, newDay()));
$('#meBtn').onclick = () => profileDialog();
$('#q').addEventListener('input', e => { U.q = e.target.value.trim(); renderView(); });
const searchMode = on => $('.top').classList.toggle('searching', on);
$('#sBtn').onclick = () => { searchMode(true); $('#q').focus(); };
$('#q').addEventListener('blur', () => { if (!U.q) searchMode(false); });

/* ---------- Kalender ---------- */
function shift(n) {
  const d = parse(U.cur);
  if (U.mode === 'month') { d.setDate(1); d.setMonth(d.getMonth() + n); } else d.setDate(d.getDate() + n * (U.mode === 'week' ? 7 : 1));
  U.cur = ymd(d); if (U.mode !== 'month') U.sel = U.cur; renderView();
}
function weekStart(s) { const d = parse(s); return addDays(d, -((d.getDay() + 6) % 7)); }
function evItem(o) {
  const e = o.e, c = cal(e.cal);
  const multi = o.date !== o.end ? spanText(e, o.date, o.end) : '';
  const info = [multi, e.loc || e.addr, active === 'all' ? c.name : '', e.rec && e.rec !== 'none' ? REC[e.rec] : '', e.comments.length ? e.comments.length + ' Kommentar' + (e.comments.length > 1 ? 'e' : '') : ''].filter(Boolean).join(' · ');
  return `<button class="item" data-ev="${esc(e.id)}" data-d="${esc(o.date)}"><span class="stripe" style="background:${esc(evColor(e))}"></span><span class="when">${e.allDay || !e.startT ? 'Ganz-<br>tägig' : esc(e.startT) + (e.endT && !multi ? `<br><span style="font-weight:500">${esc(e.endT)}</span>` : '')}</span><div style="flex:1"><div class="t">${logo(e)}${esc(e.title)}</div><div class="s">${esc(info)}</div></div><div class="avs">${e.people.slice(0, 4).map(p => av(p, 26)).join('')}</div></button>`;
}
function agenda(d) {
  const list = onDay(occ(d, d), d), h = hol(d);
  return `<div class="panel agenda"><h3>${greet(d) ? `${greet(d)} <small>${esc(fDLs.format(parse(d)))}</small>` : esc(fDLs.format(parse(d)))}</h3>${h ? `<p class="hol" style="margin:0 0 8px">${esc(h)}</p>` : ''}${list.map(evItem).join('') || '<p class="empty">Noch nichts geplant.</p>'}${anyEdit() ? `<button class="addday" data-new="${esc(d)}">${icon('plus')}Termin an diesem Tag</button>` : ''}</div>`;
}
function upcoming() {
  const list = occ(today(), rel(14)).slice(0, 6);
  return `<div class="panel"><h3>Nächste 14 Tage</h3>${list.map(evItem).join('') || '<p class="empty">Keine Termine.</p>'}</div>`;
}
function glance() {
  const t = today(), tl = onDay(occ(t, t), t);
  const nx = occ(t, rel(120)).find(o => o.date > t || (o.date === t && !o.e.allDay && (o.end > t || (o.e.endT || o.e.startT || '99') > nowHM())));
  const openItems = S.lists.filter(l => shown(l.cal)).reduce((n, l) => n + l.items.filter(i => !i.done).length, 0);
  const polls = S.polls.filter(p => shown(p.cal) && !p.closed), mine = polls.filter(p => !p.options.some(o => o.votes.includes(S.me))).length;
  const nxWhen = nx ? (nx.date === t ? 'Heute' : nx.date === rel(1) ? 'Morgen' : fmt(nx.date)) + (nx.e.allDay || !nx.e.startT ? '' : ', ' + nx.e.startT + ' Uhr') : '';
  return `<div class="glance">
   <button class="g hi" ${nx ? `data-ev="${esc(nx.e.id)}" data-d="${esc(nx.date)}"` : 'data-nav="0"'}><span class="gl">${icon('clock')}Als Nächstes</span><b>${nx ? logo(nx.e) + esc(nx.e.title) : 'Nichts geplant'}</b><span class="gs">${esc(nxWhen)}</span></button>
   <button class="g" data-nav="0"><span class="gl">${icon('sun')}Heute</span><b>${tl.length} ${tl.length === 1 ? 'Termin' : 'Termine'}</b><span class="gs">${tl.map(o => logo(o.e) + esc(o.e.title)).join(', ') || 'Ein freier Tag'}</span></button>
   <a class="g" href="#listen"><span class="gl">${icon('listen')}Listen</span><b>${openItems} offen</b><span class="gs">${esc(S.lists.filter(l => shown(l.cal)).map(l => l.name).join(', ') || 'Keine Listen')}</span></a>
   <a class="g" href="#umfragen"><span class="gl">${icon('umfragen')}Abstimmungen</span><b>${polls.length} offen</b><span class="gs">${mine ? `${mine} warten auf deine Stimme` : 'Alles abgestimmt'}</span></a>
  </div>`;
}
function welcome() {
  return `<div class="welcome"><h2>Willkommen bei Primetime</h2><p>Lege deinen ersten gemeinsamen Kalender an, zum Beispiel „Familie“. Danach kannst du andere per Link einladen.</p><button class="pri" data-newcal style="min-height:50px;padding:0 22px">Ersten Kalender anlegen</button><p class="hint" style="margin-top:14px">Hat dich jemand eingeladen? Öffne einfach den Einladungslink, den du bekommen hast.</p></div>`;
}
/* Schwarze oder weiße Schrift, je nachdem, was auf der Terminfarbe besser lesbar ist */
function inkOn(color) {
  const h = String(color).replace('#', ''), x = h.length === 3 ? h.replace(/./g, '$&$&') : h;
  if (!/^[\da-f]{6}$/i.test(x)) return '#fff';
  const [r, g, b] = [0, 2, 4].map(i => { const v = parseInt(x.slice(i, i + 2), 16) / 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
  return .2126 * r + .7152 * g + .0722 * b > .3 ? '#1c2826' : '#fff';
}
/* Verteilt die Termine einer Woche auf Zeilen, damit mehrtägige Termine als durchgehender Balken erscheinen.
   Ergebnis: lanes[Zeile][Wochentag] = {o | h, from, to}; Reihenfolge: mehrtägig, Feiertag, übrige Termine. */
function weekLanes(list, days) {
  const at = d => days.indexOf(d), last = days[6];
  const segs = list.filter(o => o.date <= last && o.end >= days[0]).map(o => ({o, from: Math.max(0, at(o.date)), to: o.end > last ? 6 : at(o.end)}));
  const hols = days.flatMap((d, i) => hol(d) ? [{h: hol(d), from: i, to: i}] : []);
  const multi = g => g.o.date !== g.o.end, lanes = [];
  for (const g of [...segs.filter(multi), ...hols, ...segs.filter(g => !multi(g))]) {
    let l = lanes.find(x => !x.slice(g.from, g.to + 1).some(Boolean));
    if (!l) lanes.push(l = Array(7).fill(null));
    l.fill(g, g.from, g.to + 1);
  }
  return lanes;
}
function monthEntry(g, i, days) {
  if (!g || g.from !== i) return '<span class="ev gap"></span>'; // leer oder vom Balken links daneben überdeckt
  if (g.h) return `<span class="ev hol">${esc(g.h)}</span>`;
  const {e, date, end} = g.o, c = evColor(e), full = e.allDay || !e.startT || date !== end;
  const cls = (full ? ' full' : '') + (date < days[0] ? ' cutl' : '') + (end > days[6] ? ' cutr' : '');
  return `<span class="ev${cls}" style="--c:${esc(c)};--on:${inkOn(c)};--n:${g.to - g.from + 1}">${full ? '' : `<span class="et">${esc(e.startT)} </span>`}${logo(e)}${esc(e.title)}</span>`;
}
/* Ein Monatsblatt: Wochentage und 42 Tage */
function monthGrid(c) {
  const first = new Date(c.getFullYear(), c.getMonth(), 1), start = weekStart(ymd(first)), end = addDays(start, 41);
  const list = occ(ymd(start), ymd(end));
  let cells = '';
  for (let w = 0; w < 6; w++) {
    const dates = Array.from({length: 7}, (_, i) => addDays(start, w * 7 + i)), days = dates.map(ymd);
    const spare = w > 0 && dates[0].getMonth() !== c.getMonth(); // ganze Woche im Folgemonat
    const lanes = weekLanes(list, days), show = lanes.length > 4 ? 3 : lanes.length; // sonst drei Zeilen und „+2“
    dates.forEach((d, i) => {
      const s = days[i], n = onDay(list, s).length, h = hol(s), more = lanes.slice(show).filter(l => l[i]).length;
      cells += `<div class="cell ${spare ? 'spare' : ''} ${d.getMonth() !== c.getMonth() ? 'out' : ''} ${i > 4 ? 'we' : ''} ${s === today() ? 'tod' : ''} ${s === U.sel ? 'sel' : ''}" role="button" tabindex="0" data-day="${s}" aria-label="${esc(fDL.format(d))}${h ? ', ' + esc(h) : ''}, ${n} ${n === 1 ? 'Termin' : 'Termine'}"><span class="num">${d.getDate()}</span>${lanes.slice(0, show).map(l => monthEntry(l[i], i, days)).join('')}${more ? `<span class="more">+${more}</span>` : ''}</div>`;
    });
  }
  return `<div class="month">${WD.map(w => `<div class="wd">${w}</div>`).join('')}${cells}</div>`;
}
/* Handy: Nach dem Antippen eines Tages dessen Termine ins Bild holen, falls sie unter dem Monat verdeckt sind */
let peekT;
function peekDay() {
  clearTimeout(peekT); if (!matchMedia('(max-width:899px)').matches) return;
  peekT = setTimeout(() => { if (!swipe) $('.agenda')?.scrollIntoView({block: 'nearest', behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'}); }, 320); // erst nach einem möglichen Doppeltippen
}
function renderCal() {
  if (!myCals().length) return loaded ? welcome() : '<div class="spin">Termine werden geladen …</div>';
  const c = parse(U.cur);
  let title, body;
  if (U.mode === 'month') {
    title = MON[c.getMonth()] + ' ' + c.getFullYear();
    body = `<div class="layout"><div class="mwrap">${monthGrid(c)}</div><div>${agenda(U.sel)}<div style="height:16px"></div>${upcoming()}</div></div>`;
  } else if (U.mode === 'week') {
    const s = weekStart(U.cur), e = addDays(s, 6), list = occ(ymd(s), ymd(e));
    title = `${s.getDate()}. ${MON[s.getMonth()].slice(0, 3)} – ${e.getDate()}. ${MON[e.getMonth()].slice(0, 3)} ${e.getFullYear()}`;
    let rows = '';
    for (let i = 0; i < 7; i++) { const d = addDays(s, i), ds = ymd(d), h = hol(ds); rows += `<div class="dayrow ${ds === today() ? 'tod' : ''}"><div class="dn">${WD[i]} ${d.getDate()}.<small>${esc(h || '')}</small>${anyEdit() ? `<button class="x" data-new="${ds}" aria-label="Termin am ${esc(fmt(ds))} anlegen">+ Neu</button>` : ''}</div><div>${onDay(list, ds).map(evItem).join('') || '<p class="empty">–</p>'}</div></div>`; }
    body = `<div class="days">${rows}</div>`;
  } else {
    title = fDL.format(c);
    body = `<div class="layout"><div>${agenda(U.cur)}</div><div>${upcoming()}</div></div>`;
  }
  return glance() + `<div class="bar calbar"><h2>${esc(title)}</h2><div class="seg">${[['month','Monat'],['week','Woche'],['day','Tag']].map(([k, n]) => `<button class="${U.mode === k ? 'on' : ''}" data-mode="${k}">${n}</button>`).join('')}</div><div class="navg"><button data-nav="-1" aria-label="Zurück">‹</button><button class="nowb" data-nav="0">Heute</button><button data-nav="1" aria-label="Weiter">›</button></div><select id="calPick" aria-label="Kalender auswählen"><option value="all">Alle Kalender</option>${myCals().map(x => `<option value="${esc(x.id)}" ${active === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></div>${body}`;
}
/* Monat mit dem Finger wechseln: Das Blatt folgt dem Finger, die Nachbarmonate liegen links und rechts daneben. */
const GAP = 16; // Abstand zwischen zwei Monatsblättern in px
let swipe = null;
const endSwipe = n => { swipe = null; if (n) shift(n); else renderView(); };
function startDrag(s) {
  const c = parse(U.cur), side = n => {
    const t = document.createElement('div'); t.innerHTML = monthGrid(new Date(c.getFullYear(), c.getMonth() + n, 1));
    const g = t.firstElementChild; g.classList.add('nb'); g.inert = true; g.style.left = `calc(${n * 100}% + ${n * GAP}px)`;
    s.wrap.append(g); return g;
  };
  s.drag = true; s.width = s.wrap.offsetWidth;
  s.wrap.style.height = s.wrap.offsetHeight + 'px'; s.wrap.classList.add('swiping');
  s.nb = {'-1': side(-1), '1': side(1)};
}
$('#view').addEventListener('touchstart', ev => {
  if (swipe?.drag) { if (!swipe.done) finishDrag(0); return; } // zweiter Finger: abbrechen
  swipe = null;
  const wrap = ev.target.closest('.mwrap'); if (!wrap || ev.touches.length !== 1) return;
  const t = ev.touches[0]; swipe = {wrap, x: t.clientX, y: t.clientY, dx: 0, pts: [[ev.timeStamp, 0]]};
}, {passive: true});
$('#view').addEventListener('touchmove', ev => {
  const s = swipe; if (!s || s.done) return;
  const t = ev.touches[0], dx = t.clientX - s.x, dy = t.clientY - s.y;
  if (!s.drag) {
    if (Math.hypot(dx, dy) < 8) return;
    if (Math.abs(dx) <= Math.abs(dy)) { swipe = null; return; } // senkrecht: normal scrollen
    startDrag(s);
  }
  if (ev.cancelable) ev.preventDefault();
  s.dx = dx; s.pts.push([ev.timeStamp, dx]);
  s.wrap.style.setProperty('--dx', dx + 'px');
}, {passive: false});
function finishDrag(n) {
  const s = swipe; s.done = true;
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) { endSwipe(n); return; }
  s.wrap.classList.add('settle');
  s.wrap.style.setProperty('--dx', -n * (s.width + GAP) + 'px');
  if (n) s.wrap.style.height = s.nb[n].offsetHeight + 'px';
  setTimeout(() => endSwipe(n), 230);
}
$('#view').addEventListener('touchend', ev => {
  const s = swipe; if (!s || s.done) return;
  if (!s.drag) { swipe = null; return; }
  const [t0, x0] = s.pts.find(q => ev.timeStamp - q[0] < 100) || [0, s.dx]; // Tempo der letzten 0,1 s in px/ms
  const v = (s.dx - x0) / Math.max(1, ev.timeStamp - t0), dir = s.dx < 0 ? 1 : -1; // nach links wischen = nächster Monat
  const far = Math.abs(s.dx) > s.width * .3, flick = Math.abs(s.dx) > 24 && -v * dir > .3, back = v * dir > .3;
  finishDrag((far && !back) || flick ? dir : 0);
});
$('#view').addEventListener('touchcancel', () => { if (swipe?.drag) { if (!swipe.done) finishDrag(0); } else swipe = null; });
function renderSearch() {
  const q = U.q.toLowerCase(), y = new Date().getFullYear();
  const list = occ(`${y - 1}-01-01`, `${y + 1}-12-31`, true).filter(o => [o.e.title, o.e.loc, o.e.addr, o.e.desc].join(' ').toLowerCase().includes(q));
  const seen = new Set(), res = [];
  for (const o of list.filter(o => o.date >= today()).concat(list.filter(o => o.date < today()).reverse())) { if (seen.has(o.e.id)) continue; seen.add(o.e.id); res.push(o); if (res.length >= 40) break; }
  return `<div class="bar"><h2>Suche: „${esc(U.q)}“</h2><button class="sec" id="clrQ">Suche beenden</button></div>${res.map(o => `<div style="color:var(--mut);font-size:14px;margin-top:8px">${esc(fmt(o.date))}</div>` + evItem(o)).join('') || '<p class="empty">Nichts gefunden.</p>'}`;
}

/* ---------- Dialoge ---------- */
const dlg = $('#dlg');
function openDlg(title, body, foot, page) {
  dlg.className = page ? 'page' : '';
  dlg.innerHTML = `<div class="dh">${page ? `<button class="lk" data-close>${page.left || '‹ Zurück'}</button><h2>${title}</h2>${page.right || '<span></span>'}` : `<h2>${title}</h2><button class="sec" data-close aria-label="Schließen">✕</button>`}</div><div class="db">${body}</div>${foot ? `<div class="df">${foot}</div>` : ''}`;
  dlg.querySelectorAll('[data-close]').forEach(b => b.onclick = () => dlg.close());
  if (!dlg.open) dlg.showModal();
}
dlg.addEventListener('close', () => { openEv = null; });
function confirmDlg(title, text, okText, fn) {
  openDlg(esc(title), `<p>${esc(text)}</p>`, `<button class="sec" data-close>Abbrechen</button><button class="dan" id="cOk">${esc(okText)}</button>`);
  $('#cOk').onclick = async () => { $('#cOk').disabled = true; await fn(); if (dlg.open) dlg.close(); };
}
async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch (x) { openDlg('Zum Kopieren markieren', `<textarea readonly rows="6" style="font-size:14px">${esc(text)}</textarea>`, `<button class="sec" data-close>Schließen</button>`); }
}
function download(name, text, type) {
  try { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], {type})); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
  catch (x) { copy(text, 'In die Zwischenablage kopiert'); }
}

/* ---------- Entwürfe ---------- */
// Angefangene Texte liegen nur auf diesem Gerät, bis sie gespeichert oder abgebrochen werden. So übersteht das
// Getippte auch, dass das Handy die App im Hintergrund beendet. „resume“ merkt sich, was gerade offen war.
const Draft = {
  all() { const d = LS.get('drafts:' + S.me, {}); for (const k in d) if (Date.now() - d[k].ts > 30 * 864e5) delete d[k]; return d; },
  get(k) { return this.all()[k]; },
  set(k, v, base) { const d = this.all(); d[k] = {v, base, ts: Date.now()}; LS.set('drafts:' + S.me, d); LS.set('resume:' + S.me, {k, d: openEv?.date || (k === 'event:new' ? base : undefined), ts: Date.now()}); },
  del(k) { const d = this.all(); delete d[k]; LS.set('drafts:' + S.me, d); this.left(k); },
  left(k) { if (!k || LS.get('resume:' + S.me, null)?.k === k) LS.del('resume:' + S.me); },
  clear() { LS.del('drafts:' + S.me); LS.del('resume:' + S.me); }
};
dlg.addEventListener('close', () => { if (S.me) Draft.left(); });
/* Felder eines Fensters laufend sichern und einen vorhandenen Entwurf einsetzen. base = Stand des Originals beim Bearbeiten */
function bindDraft(key, ids, base = 0) {
  const els = ids.map(id => $('#' + id)), vals = () => els.map(x => x.value), orig = JSON.stringify(vals()), d = Draft.get(key);
  let from = base;
  if (d) {
    from = d.base;
    els.forEach((x, i) => {
      if (x.value === d.v[i] || (x.tagName === 'SELECT' && ![...x.options].some(o => o.value === d.v[i]))) return;
      x.value = d.v[i]; if (x.tagName === 'SELECT') x.onchange?.();
    });
  }
  const save = () => { const v = vals(); if (JSON.stringify(v) === orig) Draft.del(key); else Draft.set(key, v, from); };
  els.forEach(x => { x.addEventListener('input', save); x.addEventListener('change', save); });
  return d;
}
/* Wie bindDraft, für Fenster mit „Abbrechen“: das verwirft den Entwurf, Tippen daneben oder „Zurück“ am Handy nicht */
function formDraft(key, ids, base) {
  const d = bindDraft(key, ids, base);
  dlg.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => Draft.del(key)));
  if (d) draftNote(base && d.base !== base && 'Die Notiz');
}
/* Hinweis im Fenster selbst, eine Meldung unten läge dahinter */
function draftNote(changed, extra) {
  dlg.querySelector('.db').insertAdjacentHTML('afterbegin', `<p class="hint" id="drNote" role="status" style="margin-top:0">Deine angefangenen Angaben sind wieder da.${changed ? ` <b>Achtung: ${changed} wurde inzwischen geändert. Speichern überschreibt diese Änderung.</b>` : ''}${extra ? ` <b>${extra}</b>` : ''}</p>`);
}
/* Listen: Text im Feld „Neuer Eintrag“ */
$('#view').addEventListener('input', ev => { const f = ev.target.closest('[data-add]'); if (f) { if (ev.target.value) Draft.set('item:' + f.dataset.add, ev.target.value); else Draft.del('item:' + f.dataset.add); } });
$('#view').addEventListener('submit', ev => { const f = ev.target.closest('[data-add]'); if (f) Draft.del('item:' + f.dataset.add); }, true);
/* Nach einem Neustart der App dort weitermachen, wo zuletzt getippt wurde (nur innerhalb einer Stunde) */
function resumeDraft(r) {
  if (dlg.open || !r || Date.now() - r.ts > 36e5 || !Draft.get(r.k)) return;
  const [kind, id] = r.k.split(':');
  if (kind === 'item') { if (S.lists.some(l => l.id === id)) { openLists.add(id); if (U.tab === 'listen') renderView(); else location.hash = 'listen'; } }
  else if (kind === 'list') { if (anyEdit()) listForm(); }
  else if (kind === 'event') { if (id === 'new') { if (anyEdit()) eventForm(null, r.d, true); } else { const e = S.events.find(x => x.id === id); if (e && canEdit(e.cal)) eventForm(e); } }
  else if (kind === 'evnote') { if (S.events.some(e => e.id === id)) showEvent(id, r.d); }
  else if (id === 'new') { if (anyEdit()) noteForm(); }
  else { const n = S.notes.find(x => x.id === id); if (n && canEdit(n.cal)) noteForm(n); }
}

/* ---------- Fotos ---------- */
const urlCache = new Map();
async function photoUrls(paths) {
  const need = paths.filter(p => !(urlCache.get(p)?.exp > Date.now()));
  if (need.length) {
    const {data} = await sb.storage.from('photos').createSignedUrls(need, 3600);
    for (const d of data || []) if (d.signedUrl) urlCache.set(d.path, {url: d.signedUrl, exp: Date.now() + 3300e3});
  }
  return paths.map(p => urlCache.get(p)?.url || '');
}
function shrink(file) {
  return new Promise((res, rej) => {
    const img = new Image(), u = URL.createObjectURL(file);
    img.onload = () => { const m = 1600, s = Math.min(1, m / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); c.toBlob(b => b ? res(b) : rej(new Error('Bild')), 'image/jpeg', .78); };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('Bild konnte nicht gelesen werden')); };
    img.src = u;
  });
}

/* ---------- Dokumente ---------- */
const DOC_MAX = 10 * 1024 * 1024;
const DOC_TYPES = {pdf: 'application/pdf', txt: 'text/plain', ics: 'text/calendar', doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xls: 'application/vnd.ms-excel', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ppt: 'application/vnd.ms-powerpoint', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', odt: 'application/vnd.oasis.opendocument.text', ods: 'application/vnd.oasis.opendocument.spreadsheet'};
const DOC_ACCEPT = Object.keys(DOC_TYPES).map(x => '.' + x).join(',');
const extOf = n => (String(n).match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
const docKind = n => ({pdf: ['PDF', '#e5484d'], doc: ['DOC', '#2f6fdb'], docx: ['DOC', '#2f6fdb'], odt: ['DOC', '#2f6fdb'], xls: ['XLS', '#1f9d55'], xlsx: ['XLS', '#1f9d55'], ods: ['XLS', '#1f9d55'], ppt: ['PPT', '#e8590c'], pptx: ['PPT', '#e8590c'], txt: ['TXT', '#6b7280'], ics: ['ICS', '#2a9d8f']}[extOf(n)] || ['DATEI', '#6b7280']);
const docIcon = n => { const [t, c] = docKind(n); return `<span class="dic" style="background:${c}">${t}</span>`; };
const fSize = b => b < 1024 * 1024 ? Math.max(1, Math.round(b / 1024)) + ' KB' : (b / 1024 / 1024).toFixed(1).replace('.', ',') + ' MB';
const safeName = n => (String(n).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_').slice(-80)) || 'dokument';
async function docUrls(docs) {
  if (!docs.length) return [];
  const {data} = await sb.storage.from('docs').createSignedUrls(docs.map(d => d.path), 3600);
  return docs.map(d => (data || []).find(x => x.path === d.path)?.signedUrl || '');
}
const mayRemoveDoc = (d, cid) => !d.path || d.by === S.me || isAdmin(cid);
async function removeFiles(cid) {
  for (const bucket of ['photos', 'docs']) {
    const {data: objs} = await sb.storage.from(bucket).list(cid, {limit: 1000});
    for (const f of objs || []) { const {data: files} = await sb.storage.from(bucket).list(`${cid}/${f.name}`, {limit: 1000}); if (files?.length) await sb.storage.from(bucket).remove(files.map(x => `${cid}/${f.name}/${x.name}`)); }
  }
}

/* ---------- Termin anlegen / bearbeiten ---------- */
let pendingPhotos = [], pendingDocs = [];
/* Je Titel der zuletzt stattfindende Termin (als Vorlage für neue Termine) */
function titleTemplates(cs) {
  const ok = new Set(cs.map(c => c.id)), best = new Map();
  for (const e of S.events) {
    if (!ok.has(e.cal) || !e.title) continue;
    const k = e.title.trim().toLowerCase(), b = best.get(k);
    if (!b || e.start > b.start || (e.start === b.start && (e.ts || 0) > (b.ts || 0))) best.set(k, e);
  }
  return [...best.values()].sort((a, b) => b.start.localeCompare(a.start)).slice(0, 300);
}
function eventForm(e, date, resumed) {
  const edit = !!e, key = 'event:' + (e?.id || 'new'), base = edit ? JSON.stringify(evToRow(e)) : date || today();
  const cs = myCals().filter(c => canEdit(c.id));
  if (!cs.length) { toast('Du hast in keinem Kalender Schreibrechte.'); return; }
  e = e || {cal: (active !== 'all' && canEdit(active)) ? active : cs[0].id, title: '', start: date || today(), end: '', startT: '', endT: '', allDay: false, loc: '', addr: '', desc: '', color: '', people: [S.me], rec: 'none', until: '', remind: '', photos: [], docs: []};
  pendingDocs = (e.docs || []).map(d => ({...d}));
  pendingPhotos = (e.photos || []).map(p => ({path: p}));
  const lockCal = edit && (e.photos.length > 0 || (e.docs || []).length > 0);
  const mem = cid => cal(cid).members.map(m => `<label><input type="checkbox" name="pp" value="${esc(m.uid)}" ${e.people.includes(m.uid) ? 'checked' : ''}>${av(m.uid, 24)}${esc(user(m.uid).name)}</label>`).join('');
  const opt = (k, ic, t) => `<details class="opt-d"><summary>${icon(ic)}<span><b>${t}</b><small data-sum="${k}"></small></span><i aria-hidden="true"></i></summary>`;
  openDlg(edit ? 'Termin bearbeiten' : 'Neuer Termin', `<form id="ef">
  <label for="f-title">Was?</label><input id="f-title" required maxlength="200" value="${esc(e.title)}" placeholder="z. B. Kino mit den Kindern" ${edit ? '' : 'list="f-titles" autocomplete="off"'}>${edit ? '' : `<datalist id="f-titles">${titleTemplates(cs).map(x => `<option value="${esc(x.title)}">`).join('')}</datalist>`}
  <label id="f-lgl">Logo <small>(optional)</small></label><div class="logos" role="group" aria-labelledby="f-lgl">${Object.entries(LOGOS).map(([k, [em, n]]) => `<button type="button" data-lg="${k}"><span aria-hidden="true">${em}</span>${n}</button>`).join('')}</div><input type="hidden" id="f-logo" value="${esc(e.logo || '')}">
  <label id="f-when">Wann?</label><div class="days3" role="group" aria-labelledby="f-when"><button type="button" data-dq="0">Heute</button><button type="button" data-dq="1">Morgen</button><label class="allday"><input type="checkbox" id="f-all" ${e.allDay ? 'checked' : ''}>Ganztägig</label></div>
  <div class="span"><label for="f-start">Anfang</label><input type="date" id="f-start" required value="${esc(e.start)}"><input type="time" id="f-st" value="${esc(e.startT)}" aria-label="Uhrzeit Anfang">
   <label for="f-end">Ende</label><input type="date" id="f-end" value="${esc(e.end || e.start)}"><input type="time" id="f-et" value="${esc(e.endT)}" aria-label="Uhrzeit Ende"></div>
  <p class="err" id="f-err" role="alert" hidden></p>
  <label>Wer ist dabei?</label><div class="ppl" id="f-ppl">${mem(e.cal)}</div>
  <label for="f-cal">Kalender</label><select id="f-cal" ${lockCal ? 'disabled' : ''}>${cs.map(c => `<option value="${esc(c.id)}" ${c.id === e.cal ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>${lockCal ? '<p class="hint">Termine mit Fotos oder Dokumenten bleiben in ihrem Kalender.</p>' : ''}
  <label class="opth">Nur wenn du es brauchst</label>
  <div class="box opts">
  ${opt('loc', 'pin', 'Ort')}<label for="f-loc">Ort</label><input id="f-loc" maxlength="200" value="${esc(e.loc)}" placeholder="z. B. Praxis Dr. Weber, Bei Oma">
   <label for="f-addr">Adresse</label><input id="f-addr" maxlength="300" value="${esc(e.addr || '')}" placeholder="Straße Nr., PLZ Ort" autocomplete="street-address">
   <p class="hint">Mit Adresse lassen sich Karte und Route direkt aus dem Termin öffnen.</p></details>
  ${opt('rem', 'aktivitaet', 'Erinnerung')}<select id="f-rem" aria-label="Erinnerung">${Object.entries(REM).map(([k, n]) => `<option value="${k}" ${k === (e.remind || '') ? 'selected' : ''}>${n}</option>`).join('')}</select></details>
  ${opt('rec', 'rep', 'Wiederholen')}<div class="two"><div><label for="f-rec">Wie oft?</label><select id="f-rec">${Object.entries(REC).map(([k, n]) => `<option value="${k}" ${k === (e.rec || 'none') ? 'selected' : ''}>${n}</option>`).join('')}</select></div><div><label for="f-until">Bis (optional)</label><input type="date" id="f-until" value="${esc(e.until)}"></div></div></details>
  ${opt('more', 'notizen', 'Beschreibung, Fotos, Dokumente, Farbe')}<label for="f-desc">Beschreibung</label><textarea id="f-desc" maxlength="5000" placeholder="Was sollte man wissen?">${esc(e.desc)}</textarea>
   <label>Fotos</label><div class="photos" id="f-ph"></div><button type="button" class="sec" id="addPh" style="margin-top:8px">+ Fotos hinzufügen</button>
   <label>Dokumente</label><div id="f-docs"></div><button type="button" class="sec" id="addDoc" style="margin-top:8px">+ Dokument hinzufügen</button><p class="hint">PDF, Word, Excel, PowerPoint oder Text, bis 10 MB pro Datei.</p>
   <label>Farbe</label><div class="sw"><input type="radio" name="col" id="col-x" value="" ${!e.color ? 'checked' : ''}><label for="col-x" title="Farbe des Kalenders" style="background:conic-gradient(${COLORS.join(',')})"></label>${COLORS.map((c, i) => `<input type="radio" name="col" id="col-${i}" value="${c}" ${e.color === c ? 'checked' : ''}><label for="col-${i}" style="background:${c}" title="${c}"></label>`).join('')}</div></details>
  </div></form>`, `<button class="pri" id="saveEv">Termin speichern</button>`, {left: 'Abbrechen'});
  // Eingeklappte Angaben zeigen, was schon eingetragen ist
  const sums = () => {
    if (!$('#ef')) return;
    const rec = $('#f-rec').value;
    const more = [$('#f-desc').value.trim() && 'Beschreibung', pendingPhotos.length && `${pendingPhotos.length} Foto${pendingPhotos.length > 1 ? 's' : ''}`, pendingDocs.length && `${pendingDocs.length} Dokument${pendingDocs.length > 1 ? 'e' : ''}`, dlg.querySelector('[name=col]:checked')?.value && 'eigene Farbe'].filter(Boolean).join(', ');
    const V = {loc: [$('#f-loc').value.trim() || $('#f-addr').value.trim(), 'Mit Karte und Route'], rem: [$('#f-rem').value && REM[$('#f-rem').value], 'Zum Beispiel 1 Stunde vorher'], rec: [rec !== 'none' && REC[rec] + ($('#f-until').value ? ' bis ' + fmt($('#f-until').value) : ''), 'Zum Beispiel jede Woche'], more: [more, 'Alles Weitere']};
    for (const [k, [v, hint]] of Object.entries(V)) { const el = dlg.querySelector(`[data-sum="${k}"]`); el.textContent = v || hint; el.classList.toggle('set', !!v); }
  };
  // Logo: antippen wählt aus, noch einmal antippen nimmt es wieder weg
  const setLogo = k => { $('#f-logo').value = k; dlg.querySelectorAll('[data-lg]').forEach(b => { b.classList.toggle('on', b.dataset.lg === k); b.setAttribute('aria-pressed', b.dataset.lg === k); }); };
  setLogo(e.logo || '');
  dlg.querySelectorAll('[data-lg]').forEach(b => b.onclick = () => { setLogo($('#f-logo').value === b.dataset.lg ? '' : b.dataset.lg); $('#f-logo').dispatchEvent(new Event('change', {bubbles: true})); });
  // Anfang und Ende: Verschiebt sich der Anfang, wandert das Ende mit (len = Tage dazwischen)
  const gap = (a, b) => Math.round((parse(b) - parse(a)) / 864e5), when = () => ['f-start', 'f-end', 'f-st', 'f-et'].map(id => $('#' + id).value).join();
  let len = e.end > e.start ? gap(e.start, e.end) : 0, night = false;
  const days = () => {
    const v = $('#f-start').value;
    dlg.querySelectorAll('[data-dq]').forEach(b => { const on = v === rel(+b.dataset.dq); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    $('#f-end').min = v; $('#f-until').min = v; $('#f-err').hidden = true;
  };
  const putEnd = () => { const v = $('#f-start').value; if (v >= '1900') $('#f-end').value = ymd(addDays(parse(v), len)); days(); };
  // Endet ein eintägiger Termin früher, als er anfängt (22 bis 6 Uhr), ist der nächste Tag gemeint
  const overnight = () => {
    const st = $('#f-st').value, et = $('#f-et').value, late = !$('#f-all').checked && !!st && !!et && et < st;
    if (late && !len) { len = 1; night = true; putEnd(); } else if (!late && night) { len = 0; night = false; putEnd(); }
    $('#f-err').hidden = true;
  };
  const readEnd = () => { const a = $('#f-start').value, b = $('#f-end').value; night = false; if (a && b >= a) len = gap(a, b); days(); };
  for (const t of ['input', 'change']) {
    $('#f-start').addEventListener(t, putEnd); $('#f-end').addEventListener(t, readEnd);
    $('#f-st').addEventListener(t, overnight); $('#f-et').addEventListener(t, overnight);
  }
  dlg.querySelectorAll('[data-dq]').forEach(b => b.onclick = () => { $('#f-start').value = rel(+b.dataset.dq); putEnd(); });
  $('#ef').addEventListener('input', sums); $('#ef').addEventListener('change', sums);
  const tm = () => { const on = $('#f-all').checked; $('#f-st').hidden = $('#f-et').hidden = on; $('.span').classList.toggle('nt', on); }; tm(); days(); sums();
  const when0 = when();
  let applied = '';
  if (!edit) {
    // Gleicher Name wie ein früherer Termin → Uhrzeit, Ort, Personen usw. übernehmen (Datum bleibt)
    const fill = () => {
      const t = $('#f-title').value.trim().toLowerCase(); if (!t || t === applied) return;
      const src = titleTemplates(cs).find(x => x.title.toLowerCase() === t); if (!src) return;
      applied = t;
      if (!$('#f-start').value) $('#f-start').value = newDay();
      if (src.cal !== $('#f-cal').value && cs.some(c => c.id === src.cal)) { $('#f-cal').value = src.cal; $('#f-cal').onchange(); }
      $('#f-all').checked = !!src.allDay; tm();
      $('#f-st').value = src.allDay ? '' : (src.startT || ''); $('#f-et').value = src.allDay ? '' : (src.endT || '');
      len = src.end > src.start ? gap(src.start, src.end) : 0; night = false; putEnd(); overnight();
      $('#f-loc').value = src.loc || ''; $('#f-addr').value = src.addr || '';
      if (!$('#f-desc').value.trim()) $('#f-desc').value = src.desc || '';
      $('#f-rem').value = src.remind || '';
      if (src.logo) setLogo(src.logo);
      const col = dlg.querySelector(`[name=col][value="${CSS.escape(src.color || '')}"]`); if (col) col.checked = true;
      dlg.querySelectorAll('[name=pp]').forEach(i => { i.checked = (src.people || []).includes(i.value); });
      sums();
      toast(`Angaben von „${src.title}“ übernommen (${fmt(src.start)}) – Datum bleibt.`);
    };
    $('#f-title').addEventListener('change', fill);
    $('#f-title').addEventListener('input', () => { if (titleTemplates(cs).some(x => x.title === $('#f-title').value.trim())) fill(); });
  }
  $('#f-all').onchange = () => { tm(); overnight(); };
  $('#f-cal').onchange = () => { e.people = [...dlg.querySelectorAll('[name=pp]:checked')].map(i => i.value); $('#f-ppl').innerHTML = mem($('#f-cal').value); };
  const drawPh = async () => {
    const box = $('#f-ph'); if (!box) return;
    const urls = await photoUrls(pendingPhotos.filter(p => p.path).map(p => p.path));
    let k = 0;
    box.innerHTML = pendingPhotos.map((p, i) => `<div style="position:relative"><img src="${esc(p.path ? urls[k++] : p.url)}" alt="Foto ${i + 1}" style="width:100%;aspect-ratio:1;object-fit:cover;border-radius:12px"><button type="button" class="sec" data-rp="${i}" style="position:absolute;top:4px;right:4px;min-height:32px;padding:0 8px" aria-label="Foto entfernen">✕</button></div>`).join('');
    box.querySelectorAll('[data-rp]').forEach(b => b.onclick = () => { pendingPhotos.splice(+b.dataset.rp, 1); drawPh(); });
    sums();
  };
  drawPh();
  const drawDocs = () => {
    const box = $('#f-docs'); if (!box) return;
    box.innerHTML = pendingDocs.map((d, i) => `<div class="doc">${docIcon(d.name)}<span class="dn"><b>${esc(d.name)}</b><small>${fSize(d.size)}${d.file ? ' · wird beim Speichern hochgeladen' : ''}</small></span>${mayRemoveDoc(d, e.cal) ? `<button type="button" class="x" data-rd="${i}" aria-label="${esc(d.name)} entfernen">✕</button>` : ''}</div>`).join('');
    box.querySelectorAll('[data-rd]').forEach(b => b.onclick = () => { pendingDocs.splice(+b.dataset.rd, 1); drawDocs(); });
    sums();
  };
  drawDocs();
  $('#addDoc').onclick = () => { const inp = $('#docFile'); inp.accept = DOC_ACCEPT; inp.onchange = ev => {
    for (const f of ev.target.files) {
      const type = DOC_TYPES[extOf(f.name)];
      if (!type) { toast(`„${f.name}“: Dieses Dateiformat geht leider nicht.`); continue; }
      if (f.size > DOC_MAX) { toast(`„${f.name}“ ist größer als 10 MB.`); continue; }
      if (pendingDocs.length >= 30) { toast('Höchstens 30 Dokumente pro Termin.'); break; }
      pendingDocs.push({name: f.name.slice(-120), size: f.size, type, file: f});
    }
    ev.target.value = ''; drawDocs(); save(); }; inp.click(); };
  $('#addPh').onclick = () => { $('#photoFile').onchange = async ev => { for (const f of ev.target.files) { try { const blob = await shrink(f); pendingPhotos.push({blob, url: URL.createObjectURL(blob)}); } catch (x) { toast(x.message); } } ev.target.value = ''; drawPh(); save(); }; $('#photoFile').click(); };
  // Entwurf: alle Angaben außer neu gewählten Fotos und Dokumenten (die passen nicht in den Gerätespeicher)
  const F = ['f-title', 'f-start', 'f-st', 'f-et', 'f-loc', 'f-addr', 'f-rem', 'f-rec', 'f-until', 'f-end', 'f-desc', 'f-cal'];
  const vals = () => ({f: F.map(id => $('#' + id).value), all: $('#f-all').checked, pp: [...dlg.querySelectorAll('[name=pp]:checked')].map(i => i.value), col: dlg.querySelector('[name=col]:checked')?.value || '', logo: $('#f-logo').value});
  const orig = JSON.stringify(vals()), d = Draft.get(key);
  let from = base;
  const save = () => {
    if (!$('#ef')) return;
    const v = vals(), files = pendingPhotos.some(p => !p.path) || pendingDocs.some(x => x.file);
    if (JSON.stringify(v) === orig && !files) Draft.del(key); else Draft.set(key, {...v, files}, from);
  };
  if (d) {
    const v = d.v; if (edit) from = d.base;
    const keepDate = edit || resumed || d.base === base; // für einen anderen Tag geöffnet: der angetippte Tag gilt
    if (!lockCal && cs.some(c => c.id === v.f[11]) && v.f[11] !== $('#f-cal').value) { $('#f-cal').value = v.f[11]; $('#f-cal').onchange(); }
    F.forEach((id, i) => { if (id !== 'f-cal' && (keepDate || !['f-start', 'f-end', 'f-until'].includes(id))) $('#' + id).value = v.f[i]; });
    $('#f-all').checked = v.all; tm();
    dlg.querySelectorAll('[name=pp]').forEach(i => { i.checked = v.pp.includes(i.value); });
    dlg.querySelectorAll('[name=col]').forEach(i => { i.checked = i.value === v.col; });
    setLogo(v.logo ?? (e.logo || ''));
    applied = v.f[0].trim().toLowerCase();
    if (!$('#f-end').value) $('#f-end').value = $('#f-start').value; // Entwurf ohne Ende
    readEnd(); if (!edit) overnight(); sums();
    draftNote(edit && d.base !== base && 'Der Termin', v.files && 'Neu gewählte Fotos und Dokumente bitte noch einmal hinzufügen.');
  }
  $('#ef').addEventListener('input', save); $('#ef').addEventListener('change', save);
  dlg.querySelectorAll('[data-dq]').forEach(b => b.addEventListener('click', save));
  dlg.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => Draft.del(key)));
  $('#saveEv').onclick = async () => {
    const t = $('#f-title').value.trim(); if (!t) { $('#f-title').focus(); toast('Bitte einen Titel eingeben.'); return; }
    const st = $('#f-start').value; if (!st) { toast('Bitte ein Datum wählen.'); return; }
    let en = $('#f-end').value || st;
    const allDay = $('#f-all').checked, t1 = $('#f-st').value, t2 = $('#f-et').value;
    // Unveränderte ältere Termine bleiben, wie sie sind
    if (en < st || (en === st && !allDay && t1 && t2 && t2 < t1 && !(edit && when() === when0))) {
      const m = $('#f-err'); m.textContent = 'Das Ende liegt vor dem Anfang. Bitte Datum oder Uhrzeit anpassen.'; m.hidden = false; $('#f-end').focus(); m.scrollIntoView({block: 'nearest'}); return;
    }
    if (en === st) en = '';
    const cid = lockCal ? e.cal : $('#f-cal').value, id = edit ? e.id : uuid();
    const btn = $('#saveEv'); btn.disabled = true; btn.textContent = 'Speichert …';
    const paths = [];
    for (const p of pendingPhotos) {
      if (p.path) { paths.push(p.path); continue; }
      const path = `${cid}/${id}/${uuid()}.jpg`;
      const {error} = await sb.storage.from('photos').upload(path, p.blob, {contentType: 'image/jpeg'});
      if (error) { toast('Foto-Upload fehlgeschlagen: ' + errMsg(error)); } else paths.push(path);
    }
    const docs = [];
    for (const d of pendingDocs) {
      if (!d.file) { docs.push({path: d.path, name: d.name, size: d.size, type: d.type, by: d.by}); continue; }
      btn.textContent = 'Lädt ' + d.name.slice(0, 20) + ' …';
      const path = `${cid}/${id}/${uuid().slice(0, 8)}-${safeName(d.name)}`;
      const {error} = await sb.storage.from('docs').upload(path, d.file, {contentType: d.type});
      if (error) toast(`„${d.name}“ konnte nicht hochgeladen werden: ` + errMsg(error)); else docs.push({path, name: d.name, size: d.size, type: d.type, by: S.me});
    }
    btn.textContent = 'Speichert …';
    const data = {title: t, cal: cid, allDay, start: st, end: en, startT: allDay ? '' : $('#f-st').value, endT: allDay ? '' : $('#f-et').value, rec: $('#f-rec').value, until: $('#f-until').value, loc: $('#f-loc').value.trim(), addr: $('#f-addr').value.trim(), desc: $('#f-desc').value.trim(), people: [...dlg.querySelectorAll('[name=pp]:checked')].map(i => i.value), remind: $('#f-rem').value, color: dlg.querySelector('[name=col]:checked')?.value || '', logo: $('#f-logo').value, photos: paths, docs, ex: edit ? e.ex : []};
    const removed = edit ? (e.photos || []).filter(p => !paths.includes(p)) : [];
    const removedDocs = edit ? (e.docs || []).filter(d => !docs.some(x => x.path === d.path)).map(d => d.path) : [];
    const ok = edit ? await run(sb.from('events').update(evToRow(data)).eq('id', id), 'Termin gespeichert')
                    : await run(sb.from('events').insert({id, ...evToRow(data)}), 'Termin angelegt');
    if (!ok) { btn.disabled = false; btn.textContent = 'Termin speichern'; return; }
    Draft.del(key);
    if (removed.length) sb.storage.from('photos').remove(removed);
    if (removedDocs.length) sb.storage.from('docs').remove(removedDocs);
    act(cid, `hat „${t}“ ${edit ? 'geändert' : 'eingetragen'}`, id, st);
    if (edit) Object.assign(e, data); else { S.events.push({id, comments: [], by: S.me, ts: Date.now(), ...data}); U.sel = U.cur = st; }
    dlg.close(); render();
  };
}

/* ---------- Termin ansehen ---------- */
function showEvent(id, date, keep) {
  const e = S.events.find(x => x.id === id); if (!e) { if (dlg.open && keep) dlg.close(); return; }
  const c = cal(e.cal), ed = canEdit(e.cal), rec = e.rec && e.rec !== 'none';
  date = date || e.start; openEv = {id, date};
  const dur = Math.round((parse(e.end || e.start) - parse(e.start)) / 864e5), endD = ymd(addDays(parse(date), dur));
  const notes = S.notes.filter(n => n.eventId === e.id), free = S.notes.filter(n => !n.eventId && n.cal === e.cal);
  const draft = keep ? $('#cmt')?.value || '' : '';
  const line = (ic, main, sub, extra) => `<div class="dr">${icon(ic)}<div><b>${main}</b>${sub ? `<span>${sub}</span>` : ''}${extra || ''}</div></div>`;
  const day = greet(date), time = timeText(e), span = endD !== date;
  const loc = e.loc || e.addr;
  openDlg('Termin', `
  <div class="dt"><span class="stripe" style="background:${esc(evColor(e))}"></span><div><h3>${logo(e)}${esc(e.title)}</h3><span>Kalender ${esc(c.name)}</span></div></div>
  <div class="box">
   ${line('kalender', span ? esc(e.allDay || !e.startT ? 'Ganztägig' : spanText(e, date, endD)) : esc([day, time].filter(Boolean).join(', ') || 'Ganztägig'), span && !e.allDay && e.startT ? '' : esc(fDL.format(parse(date))) + (span ? ' bis ' + esc(fDL.format(parse(endD))) : ''))}
   ${rec ? line('rep', REC[e.rec], e.until ? 'bis ' + esc(fmt(e.until)) : '') : ''}
   ${loc ? line('pin', esc(loc), e.loc && e.addr ? esc(e.addr) : '', mapLinks(mapQ(e))) : ''}
   ${e.remind !== '' && e.remind != null ? line('aktivitaet', 'Erinnerung', REM[e.remind]) : ''}
  </div>
  <h3 class="sec-h">Dabei</h3>
  <div class="ppl">${e.people.map(p => `<span class="chip" style="min-height:34px">${av(p, 22)}${esc(user(p).name)}</span>`).join('') || '<span class="hint" style="margin:0">Noch niemand</span>'}${ed ? (e.people.includes(S.me) ? '<button class="lk" id="leave">Doch nicht dabei</button>' : '<button class="sec" id="join">Ich bin dabei</button>') : ''}</div>
  ${e.desc ? `<h3 class="sec-h">Beschreibung</h3><p style="white-space:pre-wrap;margin:0">${esc(e.desc)}</p>` : ''}
  ${(e.docs || []).length ? `<h3 class="sec-h">Dokumente (${e.docs.length})</h3><div id="evDocs">${e.docs.map(d => `<div class="doc">${docIcon(d.name)}<span class="dn"><b>${esc(d.name)}</b><small>${fSize(d.size)} · ${esc(user(d.by).name)}</small></span></div>`).join('')}</div>` : ''}
  ${e.photos.length ? `<h3 class="sec-h">Fotos</h3><div class="photos" id="evPh">${e.photos.map(() => '<div class="ph"></div>').join('')}</div>` : ''}
  <h3 class="sec-h">Notizen (${notes.length})</h3>
  ${notes.map(n => `<div class="note"><div class="t">${esc(n.title)}</div><div style="white-space:pre-wrap">${esc(n.text)}</div><small class="hint">${esc(user(n.uid).name)} · ${ago(n.ts)}</small>${ed ? ` <button class="x" data-unlink="${esc(n.id)}">Lösen</button>` : ''}</div>`).join('')}
  ${ed ? `<details><summary style="cursor:pointer;font-weight:700;padding:8px 0">+ Notiz anhängen</summary>
    <label for="nn-t">Titel</label><input id="nn-t" maxlength="200" placeholder="z. B. Packliste">
    <label for="nn-x">Text</label><textarea id="nn-x" maxlength="10000"></textarea>
    <button class="pri" id="nn-s" style="margin-top:8px">Notiz anhängen</button>
    ${free.length ? `<label for="nn-e">Oder vorhandene Notiz verknüpfen</label><div class="row" style="margin-top:0"><select id="nn-e">${free.map(n => `<option value="${esc(n.id)}">${esc(n.title)}</option>`).join('')}</select><button class="sec" id="nn-l">Verknüpfen</button></div>` : ''}
  </details>` : ''}
  <h3 class="sec-h">Kommentare (${e.comments.length})</h3>
  ${e.comments.map(m => `<div class="cm"><b>${esc(user(m.uid).name)}</b> <small>${ago(m.ts)}</small>${m.uid === S.me ? ` <button class="x" data-dc="${esc(m.id)}" aria-label="Kommentar löschen">✕</button>` : ''}<div style="white-space:pre-wrap">${esc(m.text)}</div></div>`).join('') || '<p class="empty" style="padding:0">Noch keine Kommentare.</p>'}
  <form class="row" id="cf"><input id="cmt" maxlength="2000" placeholder="Kommentar schreiben" aria-label="Kommentar" value="${esc(draft)}"><button class="pri">Senden</button></form>
  <p class="hint">Eingetragen von ${esc(user(e.by).name)}</p>
  `, `${anyEdit() ? `<button class="sec" id="cpy">Kopieren</button>` : ''}<button class="sec" id="icsOne">Exportieren</button>${ed ? `<button class="dan" id="del">Löschen</button>` : ''}`, {right: ed ? '<button class="lk" id="edt">Bearbeiten</button>' : ''});
  if (e.photos.length) photoUrls(e.photos).then(urls => { const b = $('#evPh'); if (b) b.innerHTML = urls.map((u, i) => u ? `<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Foto ${i + 1} zu ${esc(e.title)}"></a>` : '<div class="ph"></div>').join(''); });
  if ((e.docs || []).length) docUrls(e.docs).then(urls => { const b = $('#evDocs'); if (b) b.innerHTML = e.docs.map((d, i) => `<a class="doc" ${urls[i] ? `href="${esc(urls[i])}" target="_blank" rel="noopener"` : ''}>${docIcon(d.name)}<span class="dn"><b>${esc(d.name)}</b><small>${fSize(d.size)} · ${esc(user(d.by).name)}</small></span><span class="open">Öffnen</span></a>`).join(''); });
  const upd = (patch, msg) => run(sb.from('events').update(patch).eq('id', e.id)).then(r => { if (r) { act(e.cal, msg, e.id, date); } });
  $('#cf').onsubmit = async ev => { ev.preventDefault(); const t = $('#cmt').value.trim(); if (!t) return; $('#cmt').value = ''; if (await run(sb.from('comments').insert({event_id: e.id, body: t}))) act(e.cal, `hat „${e.title}“ kommentiert`, e.id, date); };
  $('#join') && ($('#join').onclick = () => upd({people: [...e.people, S.me]}, `ist bei „${e.title}“ dabei`));
  $('#leave') && ($('#leave').onclick = () => upd({people: e.people.filter(p => p !== S.me)}, `hat für „${e.title}“ abgesagt`));
  dlg.querySelectorAll('[data-dc]').forEach(b => b.onclick = () => run(sb.from('comments').delete().eq('id', b.dataset.dc)));
  if ($('#nn-x') && bindDraft('evnote:' + e.id, ['nn-t', 'nn-x'])) $('#nn-x').closest('details').open = true;
  $('#nn-s') && ($('#nn-s').onclick = async () => { const t = $('#nn-t').value.trim() || 'Notiz', x = $('#nn-x').value.trim(); if (await run(sb.from('notes').insert({calendar_id: e.cal, event_id: e.id, title: t, body: x}), 'Notiz angehängt')) { Draft.del('evnote:' + e.id); act(e.cal, `hat eine Notiz an „${e.title}“ gehängt`, e.id, date); } });
  $('#nn-l') && ($('#nn-l').onclick = () => run(sb.from('notes').update({event_id: e.id}).eq('id', $('#nn-e').value), 'Notiz verknüpft'));
  dlg.querySelectorAll('[data-unlink]').forEach(b => b.onclick = () => run(sb.from('notes').update({event_id: null}).eq('id', b.dataset.unlink)));
  $('#edt') && ($('#edt').onclick = () => { openEv = null; eventForm(e); });
  $('#cpy') && ($('#cpy').onclick = () => { openEv = null; copyEvent(e, date); });
  $('#icsOne').onclick = () => download(e.title.replace(/[^\wäöüÄÖÜß -]/g, '').trim() + '.ics', ics([e]), 'text/calendar');
  $('#del') && ($('#del').onclick = () => {
    const all = async () => { if (await run(sb.from('events').delete().eq('id', e.id), 'Termin gelöscht')) { act(e.cal, `hat „${e.title}“ gelöscht`, null, date); if (e.photos.length) sb.storage.from('photos').remove(e.photos); if ((e.docs || []).length) sb.storage.from('docs').remove(e.docs.map(d => d.path)); } };
    if (!rec) { confirmDlg('Termin löschen?', `„${e.title}“ wird für alle gelöscht, mit Kommentaren, Fotos und Dokumenten.`, 'Löschen', all); return; }
    openDlg('Wiederkehrenden Termin löschen', `<p>„${esc(e.title)}“ wiederholt sich. Was möchtest du löschen?</p>`, `<button class="sec" data-close>Abbrechen</button><button class="sec" id="d1">Nur am ${esc(fmt(date))}</button><button class="dan" id="dA">Ganze Serie</button>`);
    $('#d1').onclick = async () => { dlg.close(); if (await run(sb.from('events').update({exdates: [...(e.ex || []), date]}).eq('id', e.id), 'Termin entfernt')) act(e.cal, `hat „${e.title}“ am ${fmt(date)} abgesagt`, e.id, date); };
    $('#dA').onclick = async () => { dlg.close(); await all(); };
  });
}

/* ---------- Termin kopieren ---------- */
function copyEvent(e, date) {
  const notes = S.notes.filter(n => n.eventId === e.id), files = e.photos.length + (e.docs || []).length;
  const tgt = canEdit(e.cal) ? e.cal : myCals().find(c => canEdit(c.id))?.id;
  const rec = e.rec && e.rec !== 'none';
  const dateRow = (v, i) => `<div class="li" data-cd><input type="date" value="${esc(v)}" aria-label="Datum ${i + 1}" style="flex:1">${i ? '<button type="button" class="x" data-rmd aria-label="Datum entfernen">✕</button>' : ''}</div>`;
  openDlg('Termin kopieren', `<p style="margin-top:0">Es entsteht ein neuer Termin mit denselben Angaben (Uhrzeit, Ort, Beschreibung, Erinnerung, Farbe). Kommentare werden nicht kopiert.</p>
  <label for="ce-t">Titel</label><input id="ce-t" maxlength="200" value="${esc(e.title)}">
  <label for="ce-c">In welchen Kalender?</label>${calSelect('ce-c', tgt)}
  <label>An welchem Tag?</label><div id="ce-d">${dateRow(date || e.start, 0)}</div>
  <button type="button" class="sec" id="ce-add" style="margin-top:8px">+ Weiteren Tag hinzufügen</button>
  <p class="hint">Für jeden Tag entsteht eine eigene Kopie.${rec ? ` Die Wiederholung (${esc(REC[e.rec])}) wird mitkopiert.` : ''}</p>
  ${notes.length ? `<div class="chk"><input type="checkbox" id="ce-n" checked><label for="ce-n" style="margin:0">${notes.length === 1 ? 'Die angehängte Notiz' : `Alle ${notes.length} angehängten Notizen`} mitkopieren</label></div>` : ''}
  ${files ? `<div class="chk"><input type="checkbox" id="ce-f" checked><label for="ce-f" style="margin:0">Fotos und Dokumente mitkopieren (${files})</label></div>` : ''}`,
  `<button class="sec" data-close>Abbrechen</button><button class="pri" id="ce-s">Kopie anlegen</button>`);
  const bindRm = () => dlg.querySelectorAll('[data-rmd]').forEach(b => b.onclick = () => b.closest('[data-cd]').remove());
  $('#ce-add').onclick = () => {
    const ins = [...dlg.querySelectorAll('[data-cd] input')], last = ins[ins.length - 1]?.value || date || e.start;
    if (ins.length >= 30) { toast('Höchstens 30 Tage auf einmal.'); return; }
    $('#ce-d').insertAdjacentHTML('beforeend', dateRow(ymd(addDays(parse(last), 7)), ins.length)); bindRm();
    dlg.querySelector('[data-cd]:last-child input').focus();
  };
  $('#ce-s').onclick = async () => {
    const t = $('#ce-t').value.trim(); if (!t) { $('#ce-t').focus(); toast('Bitte einen Titel eingeben.'); return; }
    const days = [...new Set([...dlg.querySelectorAll('[data-cd] input')].map(i => i.value).filter(Boolean))].sort();
    if (!days.length) { toast('Bitte mindestens einen Tag wählen.'); return; }
    const cid = $('#ce-c').value, withNotes = $('#ce-n')?.checked, withFiles = $('#ce-f')?.checked;
    const btn = $('#ce-s'); btn.disabled = true; btn.textContent = 'Kopiert …';
    const members = cal(cid).members.map(m => m.uid), dur = Math.round((parse(e.end || e.start) - parse(e.start)) / 864e5);
    const rows = [], fails = [];
    for (const d of days) {
      const id = uuid(), shiftD = Math.round((parse(d) - parse(e.start)) / 864e5);
      let photos = [], docs = [];
      if (withFiles) {
        btn.textContent = 'Kopiert Dateien …';
        for (const p of e.photos) { const to = `${cid}/${id}/${uuid()}.jpg`; const {error} = await sb.storage.from('photos').copy(p, to); if (error) fails.push('Foto'); else photos.push(to); }
        for (const x of e.docs || []) { const to = `${cid}/${id}/${uuid().slice(0, 8)}-${safeName(x.name)}`; const {error} = await sb.storage.from('docs').copy(x.path, to); if (error) fails.push(x.name); else docs.push({path: to, name: x.name, size: x.size, type: x.type, by: S.me}); }
      }
      const until = rec && e.until ? ymd(addDays(parse(e.until), shiftD)) : '';
      rows.push({id, ...evToRow({...e, title: t, cal: cid, start: d, end: dur ? ymd(addDays(parse(d), dur)) : '', until, ex: [], people: e.people.filter(p => members.includes(p)), photos, docs})});
    }
    btn.textContent = 'Speichert …';
    const ok = await run(sb.from('events').insert(rows), days.length === 1 ? 'Kopie angelegt' : `${days.length} Kopien angelegt`);
    if (!ok) {
      const paths = rows.flatMap(r => r.photos); if (paths.length) sb.storage.from('photos').remove(paths);
      const dp = rows.flatMap(r => r.docs.map(x => x.path)); if (dp.length) sb.storage.from('docs').remove(dp);
      btn.disabled = false; btn.textContent = 'Kopie anlegen'; return;
    }
    if (withNotes) await run(sb.from('notes').insert(rows.flatMap(r => notes.map(n => ({calendar_id: cid, event_id: r.id, title: n.title, body: n.text})))));
    if (fails.length) toast(`Nicht kopiert: ${[...new Set(fails)].join(', ')}`);
    act(cid, `hat „${e.title}“ ${days.length === 1 ? 'auf ' + fmt(days[0]) : days.length + '× (ab ' + fmt(days[0]) + ')'} kopiert`, rows[0].id, days[0]);
    if (active !== 'all' && active !== cid) { active = cid; LS.set('active', cid); }
    U.sel = U.cur = days[0];
    dlg.close(); soon();
  };
}

/* ---------- iCalendar ---------- */
const icsEsc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
const icsD = s => s.replace(/-/g, '');
function ics(evs) {
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Primetime//DE', 'CALSCALE:GREGORIAN'];
  const st = new Date(), stamp = `${st.getUTCFullYear()}${pad(st.getUTCMonth() + 1)}${pad(st.getUTCDate())}T${pad(st.getUTCHours())}${pad(st.getUTCMinutes())}00Z`;
  for (const e of evs) {
    L.push('BEGIN:VEVENT', 'UID:' + e.id + '@primetime', 'DTSTAMP:' + stamp, 'SUMMARY:' + icsEsc(e.title));
    const end = e.end || e.start;
    if (e.allDay || !e.startT) L.push('DTSTART;VALUE=DATE:' + icsD(e.start), 'DTEND;VALUE=DATE:' + icsD(ymd(addDays(parse(end), 1))));
    else { L.push('DTSTART:' + icsD(e.start) + 'T' + e.startT.replace(':', '') + '00'); L.push('DTEND:' + icsD(end) + 'T' + (e.endT || e.startT).replace(':', '') + '00'); }
    if (e.loc || e.addr) L.push('LOCATION:' + icsEsc([e.loc, e.addr].filter(Boolean).join(', ')));
    if (e.desc) L.push('DESCRIPTION:' + icsEsc(e.desc));
    if (e.rec && e.rec !== 'none') L.push('RRULE:FREQ=' + e.rec.toUpperCase() + (e.until ? ';UNTIL=' + icsD(e.until) + 'T235959' : ''));
    for (const x of e.ex || []) L.push(e.allDay || !e.startT ? 'EXDATE;VALUE=DATE:' + icsD(x) : 'EXDATE:' + icsD(x) + 'T' + e.startT.replace(':', '') + '00');
    L.push('END:VEVENT');
  }
  L.push('END:VCALENDAR'); return L.join('\r\n');
}
function parseIcs(txt, cid) {
  const lines = txt.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '').split(/\r?\n/);
  const un = s => s.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  const dt = v => { const m = v.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2}))?/); return m ? {d: `${m[1]}-${m[2]}-${m[3]}`, t: m[4] ? `${m[4]}:${m[5]}` : ''} : null; };
  const out = []; let cur = null;
  for (const ln of lines) {
    if (ln === 'BEGIN:VEVENT') { cur = {cal: cid, title: '', start: '', end: '', startT: '', endT: '', allDay: false, loc: '', addr: '', desc: '', color: '', people: [], rec: 'none', until: '', ex: [], remind: '', photos: [], docs: []}; continue; }
    if (ln === 'END:VEVENT') { if (cur && cur.start && cur.title) { if (cur.allDay && cur.end) cur.end = ymd(addDays(parse(cur.end), -1)); if (cur.end === cur.start || cur.end < cur.start) cur.end = ''; cur.title = cur.title.slice(0, 200); cur.loc = cur.loc.slice(0, 200); cur.desc = cur.desc.slice(0, 5000); out.push(cur); } cur = null; continue; }
    if (!cur) continue;
    const i = ln.indexOf(':'); if (i < 0) continue;
    const k = ln.slice(0, i).split(';')[0].toUpperCase(), v = ln.slice(i + 1);
    if (k === 'SUMMARY') cur.title = un(v);
    else if (k === 'LOCATION') cur.loc = un(v);
    else if (k === 'DESCRIPTION') cur.desc = un(v);
    else if (k === 'DTSTART') { const r = dt(v); if (r) { cur.start = r.d; cur.startT = r.t; cur.allDay = !r.t; } }
    else if (k === 'DTEND') { const r = dt(v); if (r) { cur.end = r.d; cur.endT = r.t; } }
    else if (k === 'RRULE') { const f = (v.match(/FREQ=(\w+)/) || [])[1]; if (f && REC[f.toLowerCase()]) cur.rec = f.toLowerCase(); const u = (v.match(/UNTIL=(\d{8})/) || [])[1]; if (u) cur.until = `${u.slice(0, 4)}-${u.slice(4, 6)}-${u.slice(6, 8)}`; }
  }
  return out;
}

/* ---------- Listen ---------- */
/* Abgehaktes steht unten unter „Erledigt“. Zugeklappte Bereiche merkt sich das Gerät. */
const doneShut = () => LS.get('doneShut', []);
/* Listen sind zugeklappt, bis man sie antippt. Aufgeklappte bleiben offen, bis die App neu startet. */
const openLists = new Set();
/* Gerade gesetzte Haken: eine Antwort, die vor dem Speichern abgefragt wurde, soll den Eintrag nicht zurückspringen lassen. */
const ticks = new Map();
function renderLists() {
  const ls = S.lists.filter(l => shown(l.cal));
  return `<div class="bar"><h2>Listen</h2>${anyEdit() ? `<button class="pri" id="newList">+ Neue Liste</button>` : ''}</div>
  <div class="grid2 lists">${ls.map(l => { const ed = canEdit(l.cal), todo = l.items.filter(i => !i.done), done = l.items.filter(i => i.done);
   const row = i => `<div class="li ${i.done ? 'done' : ''}"><input type="checkbox" id="i-${esc(i.id)}" data-l="${esc(l.id)}" data-i="${esc(i.id)}" ${i.done ? 'checked' : ''} ${ed ? '' : 'disabled'}><span><label for="i-${esc(i.id)}" style="display:inline;margin:0;font-weight:500;font-size:16px">${esc(i.text)}</label></span>${ed ? `<button class="x" data-di="${esc(i.id)}" data-l="${esc(l.id)}" aria-label="Eintrag löschen">✕</button>` : ''}</div>`;
   return `<details class="card lst" data-list="${esc(l.id)}" ${openLists.has(l.id) ? 'open' : ''}><summary><h3><span class="dot" style="background:${esc(cal(l.cal).color)}"></span><span class="ln">${esc(l.name)}</span><span class="tag">${todo.length} offen</span><span class="chev" aria-hidden="true">›</span></h3></summary>
   ${todo.map(row).join('') || `<p class="empty">${done.length ? 'Alles erledigt.' : 'Noch leer.'}</p>`}
   ${ed ? `<form class="row" data-add="${esc(l.id)}"><input maxlength="300" placeholder="Neuer Eintrag" aria-label="Neuer Eintrag in ${esc(l.name)}"><button class="pri">+</button></form>` : ''}
   ${done.length ? `<details class="donel" data-done="${esc(l.id)}" ${doneShut().includes(l.id) ? '' : 'open'}><summary>Erledigt (${done.length})</summary>${done.map(row).join('')}</details>` : ''}
   ${ed ? `<div class="btnrow"><button class="sec" data-clear="${esc(l.id)}">Erledigte entfernen</button><button class="sec" data-cl="${esc(l.id)}">Kopieren</button><button class="dan" data-dl="${esc(l.id)}">Liste löschen</button></div>` : ''}</details>`; }).join('') || '<p class="empty">Noch keine Listen.</p>'}</div>`;
}
function bindLists() {
  const v = $('#view'), L = id => S.lists.find(x => x.id === id);
  v.querySelectorAll('[data-add]').forEach(f => { const d = Draft.get('item:' + f.dataset.add); if (d) f.querySelector('input').value = d.v; });
  v.querySelectorAll('input[data-i]').forEach(c => c.onchange = async () => {
    const l = L(c.dataset.l), i = l.items.find(x => x.id === c.dataset.i), on = c.checked;
    i.done = on; ticks.set(i.id, on); render(); document.getElementById('i-' + i.id)?.focus({preventScroll: true});
    if (await run(sb.from('list_items').update({done: on}).eq('id', i.id))) {
      if (on) act(l.cal, `hat „${i.text}“ abgehakt`);
      setTimeout(() => { if (ticks.get(i.id) === on) ticks.delete(i.id); }, 2000);
    } else {
      ticks.delete(i.id);
      const cur = L(l.id)?.items.find(x => x.id === i.id); if (cur) { cur.done = !on; render(); }
    }
  });
  v.querySelectorAll('[data-list]').forEach(d => d.ontoggle = () => { if (d.open) openLists.add(d.dataset.list); else openLists.delete(d.dataset.list); });
  v.querySelectorAll('[data-done]').forEach(d => d.ontoggle = () => { const r = doneShut().filter(x => x !== d.dataset.done); LS.set('doneShut', d.open ? r : [...r, d.dataset.done]); });
  v.querySelectorAll('[data-di]').forEach(b => b.onclick = async () => { const l = L(b.dataset.l), i = l.items.find(x => x.id === b.dataset.di); l.items = l.items.filter(x => x !== i); render(); if (await run(sb.from('list_items').delete().eq('id', i.id))) toast('Eintrag gelöscht', () => run(sb.from('list_items').insert({id: i.id, list_id: l.id, text: i.text, done: i.done}))); });
  v.querySelectorAll('[data-add]').forEach(f => f.onsubmit = async ev => { ev.preventDefault(); const inp = f.querySelector('input'), t = inp.value.trim(); if (!t) return; const l = L(f.dataset.add); inp.value = ''; l.items.push({id: uuid(), text: t, done: false}); render(); setTimeout(() => $(`[data-add="${l.id}"] input`)?.focus(), 0); if (await run(sb.from('list_items').insert({list_id: l.id, text: t}))) act(l.cal, `hat „${t}“ zu „${l.name}“ hinzugefügt`); });
  v.querySelectorAll('[data-clear]').forEach(b => b.onclick = async () => { const l = L(b.dataset.clear), done = l.items.filter(i => i.done); if (!done.length) return; l.items = l.items.filter(i => !i.done); render(); if (await run(sb.from('list_items').delete().in('id', done.map(i => i.id)))) toast('Erledigte entfernt', () => run(sb.from('list_items').insert(done.map(i => ({id: i.id, list_id: l.id, text: i.text, done: true}))))); });
  v.querySelectorAll('[data-dl]').forEach(b => b.onclick = () => { const l = L(b.dataset.dl); confirmDlg('Liste löschen?', `„${l.name}“ wird mit allen Einträgen für alle gelöscht.`, 'Löschen', async () => { if (await run(sb.from('lists').delete().eq('id', l.id), 'Liste gelöscht')) act(l.cal, `hat die Liste „${l.name}“ gelöscht`); }); });
  v.querySelectorAll('[data-cl]').forEach(b => b.onclick = () => copyList(L(b.dataset.cl)));
  $('#newList') && ($('#newList').onclick = listForm);
}
function listForm() {
  const cs = myCals().filter(c => canEdit(c.id));
  openDlg('Neue Liste', `<label for="nl-n">Name</label><input id="nl-n" maxlength="80" placeholder="z. B. Einkaufsliste, To-dos Umzug"><label for="nl-c">Kalender</label><select id="nl-c">${cs.map(c => `<option value="${esc(c.id)}" ${c.id === active ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`, `<button class="sec" data-close>Abbrechen</button><button class="pri" id="nl-s">Anlegen</button>`);
  $('#nl-s').onclick = async () => { const n = $('#nl-n').value.trim(); if (!n) return; const cid = $('#nl-c').value, id = uuid(); openLists.add(id); if (await run(sb.from('lists').insert({id, calendar_id: cid, name: n}), 'Liste angelegt')) { Draft.del('list:new'); act(cid, `hat die Liste „${n}“ angelegt`); dlg.close(); } };
  formDraft('list:new', ['nl-n', 'nl-c']);
}

function calSelect(id, sel) { return `<select id="${id}">${myCals().filter(c => canEdit(c.id)).map(c => `<option value="${esc(c.id)}" ${c.id === sel ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`; }
const copyName = (n, max) => { const x = n + ' (Kopie)'; return x.length <= max ? x : n.slice(0, max - 8) + ' (Kopie)'; };
function copyList(l) {
  const done = l.items.filter(i => i.done).length;
  openDlg('Liste kopieren', `<p style="margin-top:0">Es entsteht eine neue Liste mit allen ${l.items.length} Einträgen.</p>
  <label for="cl-n">Name der Kopie</label><input id="cl-n" maxlength="80" value="${esc(copyName(l.name, 80))}">
  <label for="cl-c">In welchen Kalender?</label>${calSelect('cl-c', l.cal)}
  ${done ? `<div class="chk"><input type="checkbox" id="cl-r" checked><label for="cl-r" style="margin:0">Haken zurücksetzen (${done === 1 ? 'den erledigten Eintrag' : `alle ${done} erledigten Einträge`} wieder offen)</label></div>` : ''}`, `<button class="sec" data-close>Abbrechen</button><button class="pri" id="cl-s">Kopie anlegen</button>`);
  $('#cl-s').onclick = async () => {
    const n = $('#cl-n').value.trim(); if (!n) { toast('Bitte einen Namen eingeben.'); return; }
    const cid = $('#cl-c').value, reset = $('#cl-r') ? $('#cl-r').checked : true, id = uuid();
    $('#cl-s').disabled = true;
    if (!await run(sb.from('lists').insert({id, calendar_id: cid, name: n}))) { $('#cl-s').disabled = false; return; }
    if (l.items.length && !await run(sb.from('list_items').insert(l.items.map(i => ({list_id: id, text: i.text, done: reset ? false : i.done}))))) return;
    toast(`Liste „${n}“ angelegt`); act(cid, `hat die Liste „${l.name}“ als „${n}“ kopiert`);
    if (active !== 'all' && active !== cid) { active = cid; LS.set('active', cid); }
    dlg.close();
  };
}
function copyNote(n) {
  openDlg('Notiz kopieren', `<p style="margin-top:0">Es entsteht eine neue Notiz mit demselben Text.</p>
  <label for="cn-t">Titel der Kopie</label><input id="cn-t" maxlength="200" value="${esc(copyName(n.title, 200))}">
  <label for="cn-c">In welchen Kalender?</label>${calSelect('cn-c', n.cal)}
  ${n.eventId ? '<p class="hint">Die Kopie hängt an keinem Termin. Du kannst sie danach über „Bearbeiten“ an einen Termin hängen.</p>' : ''}`, `<button class="sec" data-close>Abbrechen</button><button class="pri" id="cn-s">Kopie anlegen</button>`);
  $('#cn-s').onclick = async () => {
    const t = $('#cn-t').value.trim() || 'Notiz', cid = $('#cn-c').value;
    $('#cn-s').disabled = true;
    if (await run(sb.from('notes').insert({calendar_id: cid, title: t, body: n.text}), `Notiz „${t}“ angelegt`)) {
      act(cid, `hat die Notiz „${n.title}“ kopiert`);
      if (active !== 'all' && active !== cid) { active = cid; LS.set('active', cid); }
      dlg.close();
    } else $('#cn-s').disabled = false;
  };
}

/* ---------- Notizen ---------- */
function renderNotes() {
  const ns = S.notes.filter(n => shown(n.cal));
  return `<div class="bar"><h2>Notizen</h2>${anyEdit() ? `<button class="pri" id="newNote">+ Neue Notiz</button>` : ''}</div>
  <div class="grid2">${ns.map(n => { const e = S.events.find(x => x.id === n.eventId); return `<div class="card note" style="margin:0"><h3 style="font-size:18px">${esc(n.title)}</h3><div style="white-space:pre-wrap">${esc(n.text)}</div>
  ${e ? `<button class="chip" data-ev="${esc(e.id)}" style="margin-top:10px"><span class="dot" style="background:${esc(evColor(e))}"></span>${esc(e.title)}</button>` : ''}
  <p class="hint">${esc(cal(n.cal)?.name || '')} · ${esc(user(n.uid).name)} · ${ago(n.ts)}</p>${canEdit(n.cal) ? `<div class="btnrow"><button class="sec" data-en="${esc(n.id)}">Bearbeiten</button><button class="sec" data-cn="${esc(n.id)}">Kopieren</button><button class="dan" data-dn="${esc(n.id)}">Löschen</button></div>` : ''}</div>`; }).join('') || '<p class="empty">Noch keine Notizen.</p>'}</div>`;
}
function noteForm(n) {
  const cs = myCals().filter(c => canEdit(c.id));
  n = n || {cal: (active !== 'all' && canEdit(active)) ? active : cs[0]?.id, title: '', text: '', eventId: ''};
  const evOpts = cid => `<option value="">Kein Termin</option>` + S.events.filter(e => e.cal === cid).sort((a, b) => a.start.localeCompare(b.start)).map(e => `<option value="${esc(e.id)}" ${e.id === n.eventId ? 'selected' : ''}>${esc(e.title)} (${esc(fmt(e.start))})</option>`).join('');
  openDlg(n.id ? 'Notiz bearbeiten' : 'Neue Notiz', `<label for="no-t">Titel</label><input id="no-t" maxlength="200" value="${esc(n.title)}"><label for="no-x">Text</label><textarea id="no-x" rows="6" maxlength="10000">${esc(n.text)}</textarea>
  <label for="no-c">Kalender</label><select id="no-c">${cs.map(c => `<option value="${esc(c.id)}" ${c.id === n.cal ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>
  <label for="no-e">An Termin anhängen</label><select id="no-e">${evOpts(n.cal)}</select>`, `<button class="sec" data-close>Abbrechen</button><button class="pri" id="no-s">Speichern</button>`);
  $('#no-c').onchange = () => { n.eventId = ''; $('#no-e').innerHTML = evOpts($('#no-c').value); };
  const key = 'note:' + (n.id || 'new');
  formDraft(key, ['no-t', 'no-x', 'no-c', 'no-e'], n.ts);
  $('#no-s').onclick = async () => {
    const t = $('#no-t').value.trim() || 'Notiz', row = {title: t, body: $('#no-x').value, calendar_id: $('#no-c').value, event_id: $('#no-e').value || null};
    if (await run(n.id ? sb.from('notes').update(row).eq('id', n.id) : sb.from('notes').insert(row), 'Notiz gespeichert')) { Draft.del(key); act(row.calendar_id, `hat die Notiz „${t}“ ${n.id ? 'geändert' : 'angelegt'}`); dlg.close(); }
  };
}
function bindNotes() {
  $('#newNote') && ($('#newNote').onclick = () => noteForm());
  $('#view').querySelectorAll('[data-en]').forEach(b => b.onclick = () => noteForm(S.notes.find(n => n.id === b.dataset.en)));
  $('#view').querySelectorAll('[data-cn]').forEach(b => b.onclick = () => copyNote(S.notes.find(n => n.id === b.dataset.cn)));
  $('#view').querySelectorAll('[data-dn]').forEach(b => b.onclick = async () => { const n = S.notes.find(x => x.id === b.dataset.dn); S.notes = S.notes.filter(x => x !== n); render(); if (await run(sb.from('notes').delete().eq('id', n.id))) toast('Notiz gelöscht', () => run(sb.from('notes').insert({id: n.id, calendar_id: n.cal, event_id: n.eventId || null, title: n.title, body: n.text, user_id: n.uid}))); });
}

/* ---------- Abstimmungen ---------- */
function renderPolls() {
  const ps = S.polls.filter(p => shown(p.cal));
  return `<div class="bar"><h2>Wann passt es allen?</h2>${anyEdit() ? `<button class="pri" id="newPoll">+ Neue Abstimmung</button>` : ''}</div>
  <div class="grid2">${ps.map(p => { const mem = cal(p.cal).members.length, max = Math.max(0, ...p.options.map(o => o.votes.length)), can = canEdit(p.cal) && !p.closed;
  return `<div class="card"><h3><span class="dot" style="background:${esc(cal(p.cal).color)}"></span><span style="flex:1">${esc(p.title)}</span>${p.closed ? '<span class="tag">Abgeschlossen</span>' : ''}</h3><p class="hint" style="margin:0 0 6px">${esc(cal(p.cal).name)} · von ${esc(user(p.by).name)}${p.startT ? ' · ' + esc(p.startT) + ' Uhr' : ''}</p>
  ${p.options.map(o => `<div class="opt"><span class="lab">${esc(fmt(o.date))}${o.votes.length === max && max > 0 ? ' ★' : ''}</span><span class="avs">${o.votes.map(v => av(v, 24)).join('')}</span>${can ? `<button class="vote ${o.votes.includes(S.me) ? 'on' : ''}" data-p="${esc(p.id)}" data-o="${esc(o.id)}">${o.votes.includes(S.me) ? 'Passt ✓' : 'Passt'}</button>` : ''}<div class="meter"><i style="width:${mem ? Math.round(o.votes.length / mem * 100) : 0}%"></i></div></div>`).join('')}
  ${isAdmin(p.cal) || (p.by === S.me && canEdit(p.cal)) ? `<div class="btnrow">${p.closed ? '' : `<button class="pri" data-take="${esc(p.id)}">Besten Termin übernehmen</button>`}<button class="dan" data-dp="${esc(p.id)}">Löschen</button></div>` : ''}</div>`; }).join('') || '<p class="empty">Keine Abstimmungen.</p>'}</div>`;
}
function bindPolls() {
  const v = $('#view'), P = id => S.polls.find(x => x.id === id);
  v.querySelectorAll('[data-o]').forEach(b => b.onclick = async () => { const p = P(b.dataset.p), o = p.options.find(x => x.id === b.dataset.o), on = o.votes.includes(S.me); o.votes = on ? o.votes.filter(x => x !== S.me) : [...o.votes, S.me]; render(); if (await run(on ? sb.from('poll_votes').delete().eq('option_id', o.id).eq('user_id', S.me) : sb.from('poll_votes').insert({option_id: o.id})) && !on) act(p.cal, `hat bei „${p.title}“ abgestimmt`); });
  v.querySelectorAll('[data-dp]').forEach(b => b.onclick = () => { const p = P(b.dataset.dp); confirmDlg('Abstimmung löschen?', `„${p.title}“ wird für alle gelöscht.`, 'Löschen', async () => { if (await run(sb.from('polls').delete().eq('id', p.id), 'Abstimmung gelöscht')) { S.polls = S.polls.filter(x => x !== p); render(); } }); });
  v.querySelectorAll('[data-take]').forEach(b => b.onclick = async () => {
    const p = P(b.dataset.take), best = [...p.options].sort((a, b2) => b2.votes.length - a.votes.length)[0]; if (!best) return;
    const e = {cal: p.cal, title: p.title, start: best.date, end: '', startT: p.startT || '', endT: '', allDay: !p.startT, loc: '', addr: '', desc: 'Aus Abstimmung übernommen', color: '', people: [...best.votes], rec: 'none', until: '', ex: [], remind: '', photos: []};
    const nid = uuid(); if (!await run(sb.from('events').insert({id: nid, ...evToRow(e)}))) return;
    await run(sb.from('polls').update({closed: true}).eq('id', p.id), 'Termin eingetragen');
    act(p.cal, `hat „${p.title}“ auf ${fmt(best.date)} festgelegt`, nid, best.date);
    U.cur = U.sel = best.date; location.hash = 'kalender';
  });
  $('#newPoll') && ($('#newPoll').onclick = () => {
    const cs = myCals().filter(c => canEdit(c.id));
    const optRow = d => `<div class="row po"><input type="date" value="${d}" aria-label="Datumsvorschlag"><button type="button" class="x" aria-label="Vorschlag entfernen">✕</button></div>`;
    openDlg('Neue Abstimmung', `<label for="np-t">Worum geht es?</label><input id="np-t" maxlength="200" placeholder="z. B. Grillabend im Sommer"><label for="np-c">Kalender</label><select id="np-c">${cs.map(c => `<option value="${esc(c.id)}" ${c.id === active ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select><label for="np-h">Uhrzeit (optional)</label><input type="time" id="np-h"><label>Terminvorschläge</label><div id="np-o">${[7, 8, 14].map(n => optRow(rel(n))).join('')}</div><button type="button" class="sec" id="np-a" style="margin-top:8px">+ Vorschlag</button>`, `<button class="sec" data-close>Abbrechen</button><button class="pri" id="np-s">Starten</button>`);
    const bx = () => dlg.querySelectorAll('.po .x').forEach(b => b.onclick = () => b.parentElement.remove()); bx();
    $('#np-a').onclick = () => { $('#np-o').insertAdjacentHTML('beforeend', optRow(rel(21))); bx(); };
    $('#np-s').onclick = async () => {
      const t = $('#np-t').value.trim(), ds = [...new Set([...dlg.querySelectorAll('.po input')].map(i => i.value).filter(Boolean))].sort();
      if (!t || ds.length < 2) { toast('Titel und mindestens zwei Vorschläge angeben.'); return; }
      const id = uuid(), cid = $('#np-c').value;
      if (!await run(sb.from('polls').insert({id, calendar_id: cid, title: t, start_time: $('#np-h').value, created_by: S.me}))) return;
      if (await run(sb.from('poll_options').insert(ds.map(d => ({poll_id: id, day: d}))), 'Abstimmung gestartet')) { act(cid, `hat die Abstimmung „${t}“ gestartet`); dlg.close(); }
    };
  });
}

/* ---------- Aktivität ---------- */
/* Beim Öffnen von „Neues“ alle Mitteilungen und die Zahl am App-Symbol entfernen */
function clearPush() {
  if (document.visibilityState !== 'visible' || !('serviceWorker' in navigator)) return;
  try { navigator.clearAppBadge?.().catch(() => {}); } catch (x) {}
  const wipe = r => r && r.getNotifications().then(ns => ns.forEach(n => n.close())).catch(() => {});
  navigator.serviceWorker.getRegistration().then(wipe).catch(() => {});
  navigator.serviceWorker.ready.then(r => { (r.active || navigator.serviceWorker.controller)?.postMessage({clear: true}); wipe(r); }).catch(() => {});
}
/* Wohin führt ein Eintrag? Termin → Kalendertag, sonst Listen/Notizen/Abstimmungen */
function feedTarget(x) {
  let ev = x.ev ? S.events.find(e => e.id === x.ev) : null;
  const m = /„([^“]+)“/.exec(x.text);
  if (!ev && !x.day && m && !/Liste|Notiz „|Abstimmung|abgehakt|Einträge zu/.test(x.text)) ev = S.events.find(e => e.cal === x.cal && e.title === m[1]);
  if (ev || x.day) {
    let day = x.day;
    if (!day && ev) { const nx = (!ev.rec || ev.rec === 'none') ? null : occ(today(), ymd(addDays(parse(today()), 400)), true).find(o => o.e.id === ev.id); day = nx ? nx.date : ev.start; }
    return {day, ev: ev ? ev.id : ''};
  }
  if (/Liste|abgehakt|Einträge zu/.test(x.text)) return {tab: 'listen'};
  if (/Notiz/.test(x.text)) return {tab: 'notizen'};
  if (/Abstimmung/.test(x.text)) return {tab: 'umfragen'};
  return null;
}
function renderFeed() {
  const a = S.activity.filter(x => shown(x.cal)).slice(0, 80);
  return `<div class="bar"><h2>Was ist neu?</h2></div><div class="feed" style="max-width:720px">${a.map(x => { const g = feedTarget(x);
    const attrs = g ? (g.tab ? `data-go-tab="${g.tab}"` : `data-go-day="${esc(g.day)}" data-go-ev="${esc(g.ev)}"`) : '';
    return `<${g ? 'button' : 'div'} class="item${g ? ' go' : ''}" ${attrs}>${av(x.uid)}<div style="flex:1"><div><b>${esc(user(x.uid).name)}</b> ${esc(x.text)}</div><div class="s">${esc(cal(x.cal)?.name || '')} · ${ago(x.ts)}${g && g.day ? ' · ' + esc(fmt(g.day)) : ''}</div></div>${g ? '<span class="chev" aria-hidden="true">›</span>' : ''}</${g ? 'button' : 'div'}>`; }).join('') || '<p class="empty">Noch keine Aktivität.</p>'}</div>`;
}
/* Antippen eines Eintrags unter „Neues“: zum Kalendertag springen und den Termin kurz hervorheben */
$('#view').addEventListener('click', ev => {
  const b = ev.target.closest('.feed [data-go-day],.feed [data-go-tab]'); if (!b) return;
  if (b.dataset.goTab) { location.hash = b.dataset.goTab; return; }
  U.mode = 'day'; U.sel = U.cur = b.dataset.goDay;
  if (U.tab === 'kalender') render(); else location.hash = 'kalender';
  const id = b.dataset.goEv;
  if (id) setTimeout(() => { const all = [...document.querySelectorAll(`#view [data-ev="${CSS.escape(id)}"]`)].filter(x => !x.classList.contains('g')), el = all.find(x => x.dataset.d === U.sel) || all[0]; if (el) { el.scrollIntoView({block: 'center', behavior: 'smooth'}); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 2200); } }, 120);
});

/* ---------- Gruppen & Einstellungen ---------- */
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (U.tab === 'gruppen' || U.tab === 'einstellungen') renderView(); });
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone;
const inviteUrl = tok => location.origin + location.pathname + '?invite=' + encodeURIComponent(tok);

/* ---------- Push-Benachrichtigungen ---------- */
const pushOK = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && !!CFG.vapid;
const b64u = s => { const p = '='.repeat((4 - s.length % 4) % 4), b = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
const swReady = () => Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('Service Worker nicht bereit')), 8000))]);
async function pushState() {
  if (isIOS && !standalone()) return 'install';
  if (!pushOK()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  try { const r = await swReady(); return (await r.pushManager.getSubscription()) && Notification.permission === 'granted' ? 'on' : 'off'; } catch (x) { return 'unsupported'; }
}
async function saveSub(sub) { const j = sub.toJSON(); return sb.rpc('save_push', {p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth}); }
async function pushOn() {
  try {
    const p = await Notification.requestPermission();
    if (p !== 'granted') { toast('Benachrichtigungen wurden nicht erlaubt.'); return false; }
    const r = await swReady();
    const sub = (await r.pushManager.getSubscription()) || await r.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: b64u(CFG.vapid)});
    const {error} = await saveSub(sub);
    if (error) { toast(errMsg(error)); return false; }
    toast('Benachrichtigungen sind eingeschaltet'); return true;
  } catch (x) { console.error(x); toast('Benachrichtigungen ließen sich nicht einschalten: ' + (x.message || x)); return false; }
}
async function pushOff(quiet) {
  try {
    const r = await swReady(), sub = await r.pushManager.getSubscription();
    if (sub) { await sb.from('push_subs').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); }
    if (!quiet) toast('Benachrichtigungen auf diesem Gerät ausgeschaltet');
  } catch (x) { if (!quiet) toast('Das hat nicht geklappt.'); }
}
async function pushRefresh() {
  if (!pushOK() || Notification.permission !== 'granted') return;
  try { const sub = await (await swReady()).pushManager.getSubscription(); if (sub) await saveSub(sub); } catch (x) {}
}
async function drawPushCard() {
  const box = $('#pushBox'); if (!box) return;
  const st = await pushState(); if (!box.isConnected) return;
  const off = new Set(user(S.me).off || []), cs = myCals();
  const T = {
    on: '<p style="margin:0"><b>✓ Auf diesem Gerät eingeschaltet.</b> Du bekommst eine Nachricht, wenn jemand anderes einen Termin einträgt, ändert oder absagt, und deine Erinnerungen.</p><div class="btnrow"><button class="sec" id="p-off">Auf diesem Gerät ausschalten</button></div>',
    off: '<p style="margin:0">Bekomme eine Nachricht aufs Handy, wenn jemand einen Termin einträgt, ändert oder absagt, und Erinnerungen an Termine, auch wenn Primetime geschlossen ist.</p><div class="btnrow"><button class="pri" id="p-on">Benachrichtigungen einschalten</button></div>',
    install: '<p style="margin:0">Auf dem iPhone funktionieren Benachrichtigungen nur, wenn Primetime auf dem Home-Bildschirm liegt: in Safari auf <b>Teilen</b> (Quadrat mit Pfeil) und <b>„Zum Home-Bildschirm“</b> tippen, dann Primetime von dort öffnen.</p>',
    denied: '<p style="margin:0">Du hast Benachrichtigungen für Primetime blockiert. Erlaube sie in den Einstellungen deines Handys bzw. Browsers (bei der Website oder App „Primetime“) und lade die Seite dann neu.</p>',
    unsupported: '<p style="margin:0">Dieser Browser kann leider keine Benachrichtigungen empfangen. Am besten Chrome (Android) oder Safari (iPhone, ab iOS 16.4) verwenden.</p>'};
  box.innerHTML = T[st] + (cs.length ? `<p class="hint" style="margin:14px 0 4px"><b>Benachrichtigen bei Terminen in:</b></p>${cs.map(c => `<div class="chk" style="margin:4px 0"><input type="checkbox" id="pn-${esc(c.id)}" data-pn="${esc(c.id)}" ${off.has(c.id) ? '' : 'checked'}><label for="pn-${esc(c.id)}" style="margin:0"><span class="dot" style="background:${esc(c.color)};display:inline-block;margin-right:6px"></span>${esc(c.name)}</label></div>`).join('')}<p class="hint">Gilt für alle deine Geräte. Erinnerungen an Termine kommen auch, wenn Primetime geschlossen ist (ganztägige Termine um 8 Uhr).</p>` : '');
  $('#p-on') && ($('#p-on').onclick = async () => { $('#p-on').disabled = true; await pushOn(); drawPushCard(); });
  $('#p-off') && ($('#p-off').onclick = async () => { await pushOff(); drawPushCard(); });
  box.querySelectorAll('[data-pn]').forEach(c => c.onchange = async () => {
    const set = new Set(user(S.me).off || []); if (c.checked) set.delete(c.dataset.pn); else set.add(c.dataset.pn);
    const me = S.users.find(u => u.id === S.me); if (me) me.off = [...set];
    await run(sb.from('profiles').update({notify_off: [...set]}).eq('id', S.me), c.checked ? 'Benachrichtigungen für diesen Kalender an' : 'Benachrichtigungen für diesen Kalender aus');
  });
}
function askPush() {
  if (dlg.open || LS.get('pushAsked:' + S.me, 0) || !myCals().length) return;
  if (isIOS && !standalone()) return;
  if (!pushOK() || Notification.permission !== 'default') return;
  LS.set('pushAsked:' + S.me, 1);
  openDlg('Immer auf dem Laufenden', `<p style="margin-top:0">Möchtest du eine Nachricht aufs Handy bekommen, wenn jemand einen Termin <b>einträgt, ändert oder absagt</b>?</p><p class="hint">Du kannst das jederzeit in den Einstellungen ändern, auch für einzelne Kalender.</p>`, `<button class="sec" data-close>Später</button><button class="pri" id="ap-y">Ja, einschalten</button>`);
  $('#ap-y').onclick = async () => { $('#ap-y').disabled = true; await pushOn(); dlg.close(); };
}
async function drawStorage() {
  const box = $('#stBox'); if (!box) return;
  const {data, error} = await sb.rpc('storage_used');
  if (error || data == null || !box.isConnected) { if (box.isConnected) box.textContent = 'Konnte nicht ermittelt werden.'; return; }
  const gb = 1024 * 1024 * 1024, pct = Math.min(100, Math.round(data / gb * 100));
  box.innerHTML = `<p style="margin:0"><b>${fSize(data)}</b> von 1 GB belegt (${pct} %)</p><div class="meter" style="margin-top:8px"><i style="width:${Math.max(pct, 1)}%"></i></div><p class="hint">Fotos und Dokumente aller Kalender zusammen. Fotos werden beim Hochladen automatisch verkleinert.</p>`;
}

/* ---------- Mehr (Handy) ---------- */
function renderMore() {
  const w = pollsWaiting(), ad = myCals().some(c => isAdmin(c.id));
  const row = (ic, t, sub, attr) => `<${attr.startsWith('href') ? 'a' : 'button'} class="mr" ${attr}><span class="mi">${icon(ic)}</span><span class="mt"><b>${t}</b><small>${sub}</small></span><span class="chev" aria-hidden="true">›</span></${attr.startsWith('href') ? 'a' : 'button'}>`;
  return `<div class="more-p"><h3>Gemeinsam planen</h3><div class="box">
   ${row('umfragen', 'Termin abstimmen', w ? `<strong>${w === 1 ? '1 Abstimmung wartet' : w + ' Abstimmungen warten'} auf dich</strong>` : 'Herausfinden, wann es allen passt', 'href="#umfragen"')}
   ${row('notizen', 'Notizen', 'Wichtiges für alle festhalten', 'href="#notizen"')}</div>
  <h3>Familie und Freunde</h3><div class="box">
   ${ad ? row('einladen', 'Personen einladen', 'Link per WhatsApp oder E-Mail', 'id="m-inv"') : ''}
   ${row('kalender', 'Kalender verwalten', esc(myCals().map(c => c.name).join(', ') || 'Ersten Kalender anlegen'), 'href="#gruppen"')}</div>
  <h3>Für mich</h3><div class="box">
   ${row('aktivitaet', 'Benachrichtigungen', 'Aufs Handy, auch bei geschlossener App', 'id="m-push"')}
   ${row('regler', 'Einstellungen', 'Profil, Feiertage, Import, Abmelden', 'href="#einstellungen"')}</div></div>`;
}
function bindMore() {
  $('#m-inv') && ($('#m-inv').onclick = () => {
    const cs = myCals().filter(c => isAdmin(c.id)), pre = cs.find(c => c.id === active);
    if (cs.length === 1) { inviteDialog(cs[0]); return; }
    openDlg('Personen einladen', `<p style="margin-top:8px">In welchen Kalender möchtest du einladen?</p>${[pre, ...cs.filter(c => c !== pre)].filter(Boolean).map(c => `<button class="item" data-ic="${esc(c.id)}"><span class="dot" style="background:${esc(c.color)}"></span><b>${esc(c.name)}</b></button>`).join('')}`);
    dlg.querySelectorAll('[data-ic]').forEach(b => b.onclick = () => inviteDialog(cal(b.dataset.ic)));
  });
  $('#m-push').onclick = () => { U.jump = '#pushBox'; location.hash = 'einstellungen'; };
}
function renderGroups() {
  const cs = myCals(), only = U.tab === 'einstellungen';
  return `${only ? '' : `<div class="bar"><h2>Gruppen</h2><button class="pri" data-newcal>+ Neuer Kalender</button></div>
  <div class="grid2">${cs.map(c => { const ad = isAdmin(c.id); return `<div class="card"><h3><span class="dot" style="background:${esc(c.color)}"></span><span style="flex:1">${esc(c.name)}</span>${ad ? `<button class="x" data-ec="${esc(c.id)}">Bearbeiten</button>` : ''}</h3>
   ${c.members.map(m => `<div class="li">${av(m.uid)}<span>${esc(user(m.uid).name)}${m.uid === S.me ? ' (du)' : ''}</span>${ad && m.uid !== S.me && m.uid !== owner(c.id) ? `<select data-role="${esc(c.id)}" data-uid="${esc(m.uid)}" aria-label="Rolle von ${esc(user(m.uid).name)}" style="width:auto;min-height:38px;padding:4px 8px">${Object.entries(ROLES).map(([k, n]) => `<option value="${k}" ${k === m.role ? 'selected' : ''}>${n}</option>`).join('')}</select><button class="x" data-rm="${esc(c.id)}" data-uid="${esc(m.uid)}" aria-label="${esc(user(m.uid).name)} entfernen">✕</button>` : `<span class="tag">${m.uid === owner(c.id) ? 'Admin · Ersteller' : ROLES[m.role]}</span>`}</div>`).join('')}
   <div class="btnrow">${ad ? `<button class="pri" data-inv="${esc(c.id)}">Personen einladen</button>` : ''}<button class="sec" data-leave="${esc(c.id)}">Verlassen</button></div>
   ${ad ? `<div id="invs-${esc(c.id)}"></div>` : ''}
  </div>`; }).join('') || '<p class="empty">Du bist noch in keinem Kalender.</p>'}</div>`}
  <div class="${only ? '' : 'setsec'}"><h2 class="seth">Einstellungen</h2>
  <div class="grid2">
   <div class="card"><h3>Dein Profil</h3><p style="margin:0">So sehen dich die anderen: ${av(S.me)} <b>${esc(user(S.me).name)}</b></p><div class="btnrow"><button class="sec" id="s-prof">Name und Farbe ändern</button></div></div>
   <div class="card"><h3>Feiertage</h3><label for="s-bl">Bundesland</label><select id="s-bl">${Object.entries(BL).map(([k, n]) => `<option value="${k}" ${S.bl === k ? 'selected' : ''}>${n}</option>`).join('')}</select><p class="hint">Gesetzliche Feiertage werden im Kalender angezeigt.</p></div>
   <div class="card"><h3>Auf dem Handy installieren</h3>${standalone() ? '<p style="margin:0">Primetime ist bereits als App installiert.</p>' : installEvt ? '<p style="margin:0">Leg Primetime als App auf deinen Startbildschirm.</p><div class="btnrow"><button class="pri" id="s-inst">App installieren</button></div>' : isIOS ? '<p style="margin:0">Öffne diese Seite in Safari, tippe auf <b>Teilen</b> (Quadrat mit Pfeil) und dann auf <b>„Zum Home-Bildschirm“</b>.</p>' : '<p style="margin:0">Im Browser-Menü (⋮) auf <b>„App installieren“</b> oder <b>„Zum Startbildschirm hinzufügen“</b> tippen.</p>'}</div>
   <div class="card"><h3>Benachrichtigungen</h3><div id="pushBox"><p class="hint" style="margin:0">Wird geprüft …</p></div></div>
   <div class="card"><h3>Speicherplatz</h3><div id="stBox"><p class="hint" style="margin:0">Wird berechnet …</p></div></div>
   <div class="card"><h3>Import & Export</h3><p style="margin:0">Termine aus Google- oder Apple-Kalender als .ics-Datei übernehmen oder alle Termine als Datei sichern.</p><div class="btnrow"><button class="sec" id="s-imp">.ics importieren</button><button class="sec" id="s-exp">Alle exportieren</button></div></div>
   <div class="card"><h3>Abmelden</h3><p style="margin:0">Angemeldet als ${esc(S.email || '')}</p><div class="btnrow"><button class="dan" id="s-out">Abmelden</button></div></div>
  </div></div>`;
}
async function loadInvites() {
  for (const c of myCals().filter(c => isAdmin(c.id))) {
    const box = $('#invs-' + c.id); if (!box) continue;
    const {data} = await sb.from('invites').select('*').eq('calendar_id', c.id).gt('expires_at', new Date().toISOString()).order('created_at', {ascending: false});
    if (!data?.length || !box.isConnected) continue;
    box.innerHTML = `<p class="hint" style="margin-top:14px"><b>Offene Einladungslinks</b></p>` + data.map(i => `<div class="li"><span style="font-size:14px">${ROLES[i.role]} · gültig bis ${esc(fmt(i.expires_at.slice(0, 10)))} · ${i.uses}× genutzt</span><button class="x" data-cp="${esc(i.token)}">Kopieren</button><button class="x" data-ri="${esc(i.id)}" aria-label="Link widerrufen">Widerrufen</button></div>`).join('');
    box.querySelectorAll('[data-cp]').forEach(b => b.onclick = () => copy(inviteUrl(b.dataset.cp), 'Link kopiert'));
    box.querySelectorAll('[data-ri]').forEach(b => b.onclick = async () => { if (await run(sb.from('invites').delete().eq('id', b.dataset.ri), 'Link widerrufen')) loadInvites(); });
  }
}
function inviteDialog(c) {
  openDlg(`${esc(c.name)}: Personen einladen`, `<p>Erstelle einen Link und schick ihn per WhatsApp, SMS oder E-Mail. Wer ihn öffnet und sich anmeldet, ist sofort dabei.</p>
  <label for="iv-r">Rolle der eingeladenen Personen</label><select id="iv-r"><option value="member">Mitglied (darf eintragen und ändern)</option><option value="viewer">Nur lesen</option><option value="admin">Admin (darf auch einladen)</option></select>
  <div id="iv-out"></div>`, `<button class="sec" data-close>Schließen</button><button class="pri" id="iv-go">Link erstellen</button>`);
  $('#iv-go').onclick = async () => {
    const r = await run(sb.from('invites').insert({calendar_id: c.id, role: $('#iv-r').value}).select('token').single());
    if (!r) return;
    const url = inviteUrl(r.token), msg = `Hallo! Ich habe dich zu unserem Kalender „${c.name}“ in Primetime eingeladen: ${url}`;
    $('#iv-go').hidden = true;
    $('#iv-out').innerHTML = `<label for="iv-l">Dein Einladungslink (14 Tage gültig)</label><div class="linkbox"><input id="iv-l" readonly value="${esc(url)}"><button class="pri" id="iv-c">Kopieren</button></div>
    <div class="btnrow">${navigator.share ? '<button class="sec" id="iv-s">Teilen …</button>' : ''}<a class="mapb" href="https://wa.me/?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">WhatsApp</a><a class="mapb" href="mailto:?subject=${encodeURIComponent('Einladung zu Primetime')}&body=${encodeURIComponent(msg)}">E-Mail</a></div>
    <p class="hint">Der Link funktioniert für mehrere Personen. Du kannst ihn bei deinen Kalendern jederzeit widerrufen.</p>`;
    $('#iv-c').onclick = () => copy(url, 'Link kopiert');
    $('#iv-s') && ($('#iv-s').onclick = () => navigator.share({title: 'Primetime', text: msg}).catch(() => {}));
    act(c.id, 'hat einen Einladungslink erstellt');
  };
}
function calDialog(c) {
  openDlg(c ? 'Kalender bearbeiten' : 'Neuer Kalender', `<label for="nc-n">Name</label><input id="nc-n" maxlength="60" value="${esc(c?.name || (myCals().length ? '' : 'Familie'))}" placeholder="z. B. Familie, Freunde, Fußballverein"><label>Farbe</label><div class="sw">${COLORS.map((x, i) => `<input type="radio" name="cc" id="cc-${i}" value="${x}" ${(c?.color || COLORS[myCals().length % COLORS.length]) === x ? 'checked' : ''}><label for="cc-${i}" style="background:${x}"></label>`).join('')}</div>`, `${c && mayDelCal(c.id) ? `<button class="dan" id="nc-d">Kalender löschen</button>` : ''}<button class="sec" data-close>Abbrechen</button><button class="pri" id="nc-s">Speichern</button>`);
  $('#nc-s').onclick = async () => {
    const n = $('#nc-n').value.trim(); if (!n) return; const col = dlg.querySelector('[name=cc]:checked').value;
    if (c) { if (await run(sb.from('calendars').update({name: n, color: col}).eq('id', c.id), 'Gespeichert')) dlg.close(); }
    else { const id = await run(sb.rpc('create_calendar', {p_name: n, p_color: col}), `Kalender „${n}“ angelegt`); if (id) { act(id, `hat den Kalender „${n}“ erstellt`); active = id; LS.set('active', id); dlg.close(); } }
  };
  $('#nc-d') && ($('#nc-d').onclick = () => confirmDlg('Kalender löschen?', `„${c.name}“ wird mit allen Terminen, Listen, Notizen und Abstimmungen für alle Mitglieder gelöscht. Das lässt sich nicht rückgängig machen.`, 'Endgültig löschen', async () => {
    await removeFiles(c.id);
    if (await run(sb.from('calendars').delete().eq('id', c.id), 'Kalender gelöscht')) { active = 'all'; LS.set('active', 'all'); }
  }));
}
function profileDialog() {
  const me = user(S.me);
  openDlg('Dein Profil', `<label for="pf-n">Dein Name</label><input id="pf-n" maxlength="40" value="${esc(me.name)}" placeholder="z. B. Mama, Andi, Lena"><label>Deine Farbe</label><div class="sw">${COLORS.map((c, i) => `<input type="radio" name="pc" id="pc-${i}" value="${c}" ${me.color === c ? 'checked' : ''}><label for="pc-${i}" style="background:${c}"></label>`).join('')}</div><p class="hint">Angemeldet als ${esc(S.email || '')}</p>`, `<button class="dan" id="pf-out">Abmelden</button><button class="pri" id="pf-s">Speichern</button>`);
  $('#pf-s').onclick = async () => { const n = $('#pf-n').value.trim(); if (!n) { toast('Bitte einen Namen eingeben.'); return; } if (await run(sb.from('profiles').update({name: n, color: dlg.querySelector('[name=pc]:checked')?.value || me.color}).eq('id', S.me), 'Profil gespeichert')) { LS.set('named:' + S.me, 1); dlg.close(); } };
  $('#pf-out').onclick = logout;
}
async function logout() { if (dlg.open) dlg.close(); LS.del('cache:' + S.me); Draft.clear(); if (pushOK()) await pushOff(true); await sb.auth.signOut(); location.hash = ''; location.reload(); }
function bindGroups() {
  const v = $('#view');
  v.querySelectorAll('[data-newcal]').forEach(b => b.onclick = () => calDialog());
  v.querySelectorAll('[data-ec]').forEach(b => b.onclick = () => calDialog(cal(b.dataset.ec)));
  v.querySelectorAll('[data-inv]').forEach(b => b.onclick = () => inviteDialog(cal(b.dataset.inv)));
  v.querySelectorAll('[data-role]').forEach(s => s.onchange = async () => { const name = user(s.dataset.uid).name; if (await run(sb.from('members').update({role: s.value}).eq('calendar_id', s.dataset.role).eq('user_id', s.dataset.uid), 'Rolle geändert')) act(s.dataset.role, `hat ${name} zu „${ROLES[s.value]}“ gemacht`); });
  v.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { const name = user(b.dataset.uid).name, c = cal(b.dataset.rm); confirmDlg(`${name} entfernen?`, `${name} sieht den Kalender „${c.name}“ danach nicht mehr.`, 'Entfernen', async () => { if (await run(sb.from('members').delete().eq('calendar_id', c.id).eq('user_id', b.dataset.uid), `${name} entfernt`)) act(c.id, `hat ${name} entfernt`); }); });
  v.querySelectorAll('[data-leave]').forEach(b => b.onclick = () => { const c = cal(b.dataset.leave); confirmDlg('Kalender verlassen?', `Du siehst „${c.name}“ danach nicht mehr. Ein Admin kann dich wieder einladen.`, 'Verlassen', async () => { await act(c.id, 'hat den Kalender verlassen'); if (await run(sb.from('members').delete().eq('calendar_id', c.id).eq('user_id', S.me), 'Kalender verlassen')) { active = 'all'; LS.set('active', 'all'); } }); });
  $('#s-prof').onclick = profileDialog;
  $('#s-bl').onchange = async () => { const bl = $('#s-bl').value; S.bl = bl; render(); await run(sb.from('profiles').update({bl}).eq('id', S.me), 'Feiertage aktualisiert'); };
  $('#s-inst') && ($('#s-inst').onclick = async () => { installEvt.prompt(); await installEvt.userChoice.catch(() => {}); installEvt = null; renderView(); });
  drawPushCard(); drawStorage();
  $('#s-imp').onclick = () => {
    const cs = myCals().filter(c => canEdit(c.id)); if (!cs.length) return;
    openDlg('Termine importieren', `<label for="im-c">In welchen Kalender?</label><select id="im-c">${cs.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')}</select><p class="hint">In Google Kalender: Einstellungen › Import & Export › Exportieren. In Apple Kalender: Ablage › Exportieren.</p>`, `<button class="sec" data-close>Abbrechen</button><button class="pri" id="im-f">Datei wählen</button>`);
    $('#im-f').onclick = () => { const cid = $('#im-c').value; $('#icsFile').onchange = async ev => { const f = ev.target.files[0]; ev.target.value = ''; if (!f) return; const evs = parseIcs(await f.text(), cid); if (!evs.length) { toast('Keine Termine in der Datei gefunden'); return; } let n = 0; for (let i = 0; i < evs.length; i += 200) { if (await run(sb.from('events').insert(evs.slice(i, i + 200).map(evToRow)))) n += Math.min(200, evs.length - i); } if (n) { act(cid, `hat ${n} Termine importiert`); toast(`${n} Termine importiert`); } dlg.close(); }; $('#icsFile').click(); };
  };
  $('#s-exp').onclick = () => download('primetime.ics', ics(S.events.filter(e => role(e.cal))), 'text/calendar');
  $('#s-out').onclick = logout;
  loadInvites();
  if (U.jump) { const el = $(U.jump)?.closest('.card'); U.jump = ''; el?.scrollIntoView({block: 'center'}); el?.classList.add('flash'); }
}

/* ---------- Darstellung ---------- */
function renderView() {
  if (swipe?.drag) return; // während des Wischens nicht neu zeichnen, endSwipe holt es nach
  const v = $('#view');
  if (U.q) { v.innerHTML = renderSearch(); $('#clrQ').onclick = () => { U.q = ''; $('#q').value = ''; searchMode(false); renderView(); }; return; }
  if (U.tab === 'kalender') v.innerHTML = renderCal();
  else if (U.tab === 'listen') { v.innerHTML = renderLists(); bindLists(); }
  else if (U.tab === 'notizen') { v.innerHTML = renderNotes(); bindNotes(); }
  else if (U.tab === 'umfragen') { v.innerHTML = renderPolls(); bindPolls(); }
  else if (U.tab === 'aktivitaet') { v.innerHTML = renderFeed(); clearPush(); if (loaded && document.visibilityState === 'visible') { LS.set('seen:' + S.me, Date.now()); $('#bell .bdg')?.remove(); } }
  else if (U.tab === 'mehr') { v.innerHTML = renderMore(); bindMore(); }
  else { v.innerHTML = renderGroups(); bindGroups(); }
}
$('#view').addEventListener('change', ev => { if (ev.target.id === 'calPick') { active = ev.target.value; LS.set('active', active); render(); } });
function render() {
  const keep = document.activeElement?.closest?.('#view [data-add] input') ? document.activeElement.closest('[data-add]').dataset.add : null;
  renderTop(); renderView();
  if (keep) $(`[data-add="${keep}"] input`)?.focus();
}
$('#view').addEventListener('click', ev => {
  const t = ev.target;
  if (t.closest('[data-newcal]') && U.tab !== 'gruppen') { calDialog(); return; }
  const evb = t.closest('[data-ev]'); if (evb) { showEvent(evb.dataset.ev, evb.dataset.d); return; }
  const nb = t.closest('[data-new]'); if (nb) { eventForm(null, nb.dataset.new); return; }
  const mb = t.closest('[data-mode]'); if (mb) { U.mode = mb.dataset.mode; if (U.mode !== 'month') U.cur = U.sel; renderView(); return; }
  const nv = t.closest('[data-nav]'); if (nv) { const n = +nv.dataset.nav; if (!n) { U.cur = U.sel = today(); renderView(); } else shift(n); return; }
  const day = t.closest('[data-day]'); if (day) { U.sel = day.dataset.day; if (day.classList.contains('out')) U.cur = U.sel; renderView(); peekDay(); }
});
$('#view').addEventListener('dblclick', ev => { const day = ev.target.closest('[data-day]'); if (day && anyEdit()) eventForm(null, day.dataset.day); });
$('#view').addEventListener('keydown', ev => { const day = ev.target.closest('[data-day]'); if (day && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); U.sel = day.dataset.day; renderView(); $(`[data-day="${U.sel}"]`)?.focus(); } });
dlg.addEventListener('click', ev => { if (ev.target === dlg) { dlg.close(); return; } const b = ev.target.closest('.chip[data-ev]'); if (b) showEvent(b.dataset.ev, b.dataset.d); });
document.addEventListener('keydown', ev => { if (dlg.open || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName)) return; if (U.tab === 'kalender' && !U.q) { if (ev.key === 'ArrowLeft') shift(-1); if (ev.key === 'ArrowRight') shift(1); } });
function route() { const h = location.hash.slice(1); if (h.includes('access_token') || h.includes('error')) return; const old = U.tab; U.tab = isTab(h) ? h : 'kalender'; if (started) { if (old === 'listen' && U.tab !== old) Draft.left(); if (U.tab !== old && !U.jump) scrollTo(0, 0); render(); } }
window.addEventListener('hashchange', route);

/* ---------- Erinnerungen ---------- */
// Ganztägige Termine erinnern ab 8 Uhr. Ist Push auf diesem Gerät an, schickt der Server die Mitteilung
// (auch bei geschlossener App); hier erscheint dann nur der Hinweis in der App.
let pushHere = false;
function checkReminders() {
  if (!loaded) return;
  if (pushOK() && Notification.permission === 'granted') swReady().then(r => r.pushManager.getSubscription()).then(s => { pushHere = !!s; }).catch(() => {});
  const now = new Date(), list = occ(rel(-1), rel(8), true), fired = LS.get('fired', {});
  for (const o of list) {
    const e = o.e; if (e.remind === '' || e.remind == null || (e.people.length && !e.people.includes(S.me))) continue;
    const [y, m, d] = o.date.split('-').map(Number), [hh, mm] = (e.allDay || !e.startT ? '08:00' : e.startT).split(':').map(Number);
    const at = new Date(y, m - 1, d, hh, mm), fire = new Date(at - (+e.remind) * 6e4), key = e.id + o.date;
    if (now >= fire && now < at.getTime() + 36e5 && !fired[key]) {
      fired[key] = Date.now(); LS.set('fired', fired);
      const msg = `Erinnerung: ${e.title}, ${fmt(o.date)} ${timeText(e)}`; toast(msg);
      try { if (!pushHere && Notification.permission === 'granted') navigator.serviceWorker?.ready.then(r => r.showNotification('Primetime', {body: msg, icon: 'icons/icon-192.png', tag: 'rem-' + key})).catch(() => new Notification('Primetime', {body: msg})); } catch (x) {}
    }
  }
  for (const k in fired) if (Date.now() - fired[k] > 864e5 * 7) delete fired[k];
}

/* ---------- Anmeldung ---------- */
function showLogin() {
  started = false;
  $('#boot').hidden = true; $('#app').hidden = true; $('#tabbar').hidden = true;
  const a = $('#auth'); a.hidden = false;
  const invited = !!LS.get('invite', null);
  const step1 = () => {
    a.innerHTML = `<div class="authbox"><div class="logo">${LOGO}Primetime</div>
      <h1>${invited ? 'Du wurdest eingeladen' : 'Willkommen'}</h1>
      <p>${invited ? 'Melde dich mit deiner E-Mail-Adresse an, dann bist du sofort im gemeinsamen Kalender.' : 'Der gemeinsame Kalender für Familie und Freunde. Melde dich mit deiner E-Mail-Adresse an, ganz ohne Passwort.'}</p>
      <form id="lf"><label for="lf-e">E-Mail-Adresse</label><input id="lf-e" type="email" required autocomplete="email" inputmode="email" placeholder="name@beispiel.de" value="${esc(LS.get('email', ''))}"><button class="pri" id="lf-b">Anmeldecode senden</button></form>
      <div class="privacy">${icon('lock')}<span>Deine Daten liegen auf Servern in der EU (Irland) und sind nur für die Personen sichtbar, die du einlädst.</span></div></div>`;
    $('#lf').onsubmit = async ev => {
      ev.preventDefault(); const email = $('#lf-e').value.trim().toLowerCase(), b = $('#lf-b');
      b.disabled = true; b.textContent = 'Wird gesendet …';
      const {error} = await sb.auth.signInWithOtp({email, options: {emailRedirectTo: location.origin + location.pathname, shouldCreateUser: true, data: LS.get('invite', null) ? {invite: LS.get('invite', null)} : undefined}});
      if (error) { toast(errMsg(error)); b.disabled = false; b.textContent = 'Anmeldecode senden'; return; }
      LS.set('email', email); step2(email);
    };
  };
  const step2 = email => {
    a.innerHTML = `<div class="authbox"><div class="logo">${LOGO}Primetime</div>
      <h1>Schau in dein Postfach</h1>
      <p>Wir haben eine E-Mail an <b>${esc(email)}</b> geschickt. Gib den Code daraus hier ein oder tippe in der E-Mail auf den Link.</p>
      <form id="cf2"><label for="cf-c">Code aus der E-Mail</label><input id="cf-c" class="code" required inputmode="numeric" autocomplete="one-time-code" maxlength="10" pattern="[0-9]*" placeholder="123456"><button class="pri" id="cf-b">Anmelden</button></form>
      <button class="lnk" id="cf-back">Andere E-Mail-Adresse verwenden</button>
      <p class="hint">Keine E-Mail bekommen? Schau auch im Spam-Ordner nach.</p></div>`;
    $('#cf-c').focus();
    $('#cf-back').onclick = step1;
    $('#cf2').onsubmit = async ev => {
      ev.preventDefault(); const token = $('#cf-c').value.replace(/\D/g, ''), b = $('#cf-b');
      b.disabled = true; b.textContent = 'Prüfe …';
      const {error} = await sb.auth.verifyOtp({email, token, type: 'email'});
      if (error) { toast(errMsg(error)); b.disabled = false; b.textContent = 'Anmelden'; }
    };
  };
  step1();
}

async function start(session) {
  if (started && S.me === session.user.id) return;
  started = true; S.me = session.user.id; S.email = session.user.email;
  const cached = LS.get('cache:' + S.me, null);
  if (cached && cached.me === S.me) { S = Object.assign(cached, {email: session.user.email}); loaded = true; }
  $('#boot').hidden = true; $('#auth').hidden = true; $('#app').hidden = false; $('#tabbar').hidden = false;
  const res = LS.get('openEv', null) ? null : LS.get('resume:' + S.me, null), early = loaded && !/^(note|event):(?!new)/.test(res?.k); // Bearbeitetes erst mit frischem Stand öffnen
  route(); render(); if (early) resumeDraft(res);
  try { await load(); S.email = session.user.email; setSync(true); } catch (e) { console.error(e); setSync(false); toast(errMsg(e)); }
  const tok = LS.get('invite', null);
  if (tok) {
    LS.del('invite');
    const {data: cid, error} = await sb.rpc('accept_invite', {p_token: tok});
    if (error) toast(errMsg(error));
    else { try { await load(); } catch (e) {} active = cid; LS.set('active', cid); toast(`Willkommen im Kalender „${cal(cid)?.name || ''}“!`); }
  }
  render(); if (!early) resumeDraft(res);
  const me = user(S.me);
  if (!LS.get('named:' + S.me, 0) && (!me.name || me.name === (S.email || '').split('@')[0].slice(0, 40))) {
    openDlg('Schön, dass du da bist!', `<p>Wie sollen dich die anderen in Primetime sehen?</p><label for="pf-n">Dein Name</label><input id="pf-n" maxlength="40" value="" placeholder="z. B. Mama, Andi, Lena"><label>Deine Farbe</label><div class="sw">${COLORS.map((c, i) => `<input type="radio" name="pc" id="pc-${i}" value="${c}" ${me.color === c ? 'checked' : ''}><label for="pc-${i}" style="background:${c}"></label>`).join('')}</div>`, `<button class="pri" id="pf-s">Los geht's</button>`);
    $('#pf-n').focus();
    $('#pf-s').onclick = async () => { const n = $('#pf-n').value.trim(); if (!n) { toast('Bitte einen Namen eingeben.'); return; } if (await run(sb.from('profiles').update({name: n, color: dlg.querySelector('[name=pc]:checked')?.value || me.color}).eq('id', S.me))) { LS.set('named:' + S.me, 1); dlg.close(); } };
  }
  connect(); setInterval(check, 30000);
  setInterval(checkReminders, 30000); setTimeout(checkReminders, 2000);
  pushRefresh();
  const go = LS.get('openEv', null);
  if (go) { LS.del('openEv'); if (S.events.some(x => x.id === go.ev)) { if (!dlg.open) showEvent(go.ev, go.d || undefined); } else toast('Dieser Termin existiert nicht mehr.'); }
  setTimeout(askPush, 4000);
}

/* ---------- Los geht's ---------- */
(async () => {
  const inv = new URLSearchParams(location.search).get('invite');
  const qp = new URLSearchParams(location.search), evp = qp.get('ev');
  if (evp) LS.set('openEv', {ev: evp, d: qp.get('d') || ''});
  if (inv || evp) history.replaceState(null, '', location.pathname + location.hash);
  if (inv) LS.set('invite', inv);
  navigator.serviceWorker?.addEventListener('message', m => { const d = m.data || {}; if (d.tab && started && !d.ev) { if (dlg.open) dlg.close(); if (location.hash !== '#' + d.tab) location.hash = d.tab; else { clearPush(); soon(); } return; } if (d.ev && started) { if (S.events.some(x => x.id === d.ev)) { if (dlg.open) dlg.close(); showEvent(d.ev, d.d || undefined); } else soon(); } });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  sb.auth.onAuthStateChange((ev, session) => {
    if (session && (ev === 'SIGNED_IN' || ev === 'INITIAL_SESSION')) setTimeout(() => start(session), 0);
    if (ev === 'SIGNED_OUT') showLogin();
  });
  const {data: {session}} = await sb.auth.getSession();
  if (session) start(session); else showLogin();
})();
}
