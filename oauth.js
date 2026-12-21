/* Primetime: Zustimmungsseite für Claude (OAuth 2.1 über Supabase Auth).
   Supabase leitet hierher um (oauth.html?authorization_id=…). Die Person meldet sich an
   und entscheidet, ob Claude mit ihren Rechten auf Primetime zugreifen darf. */
(() => {
  const CFG = window.PRIMETIME_CONFIG;
  const sb = supabase.createClient(CFG.url, CFG.key, {auth: {persistSession: true, autoRefreshToken: true, detectSessionInUrl: false}});
  const box = document.getElementById('box');
  const id = new URLSearchParams(location.search).get('authorization_id');
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const LOGO = '<div class="logo"><img class="mark" src="icons/icon.svg" alt="">Primetime</div>';
  const show = html => { box.innerHTML = LOGO + html; };
  const msg = (h, p) => show(`<h1>${esc(h)}</h1><p>${esc(p)}</p>`);
  // Nur bekannte Claude-Adressen dürfen einen Zugang bekommen (Schutz vor fremden Apps)
  const trusted = u => {
    try {
      const x = new URL(u);
      if (x.protocol === 'https:' && /(^|\.)(claude\.ai|claude\.com|anthropic\.com)$/.test(x.hostname)) return true;
      return x.protocol === 'http:' && (x.hostname === 'localhost' || x.hostname === '127.0.0.1');
    } catch (e) { return false; }
  };
  const errText = e => {
    const m = (e && (e.message || String(e))) || '';
    if (/rate limit|too many|security purposes/i.test(m)) return 'Zu viele Versuche. Bitte ein paar Minuten warten.';
    if (/Token has expired|invalid|otp/i.test(m)) return 'Der Code ist falsch oder abgelaufen.';
    if (/Signups not allowed|not found|Einladung/i.test(m)) return 'Zu dieser E-Mail-Adresse gibt es kein Primetime-Konto.';
    return 'Das hat nicht geklappt: ' + m;
  };

  if (!id) { msg('Kein Auftrag gefunden', 'Diese Seite wird nur beim Verbinden von Claude mit Primetime gebraucht.'); return; }

  function login() {
    show(`<h1>Claude verbinden</h1><p>Melde dich zuerst mit deiner Primetime-E-Mail-Adresse an.</p>
      <form id="f1"><label for="em">E-Mail-Adresse</label><input id="em" type="email" required autocomplete="email" inputmode="email" placeholder="name@beispiel.de">
      <button class="pri" id="b1">Anmeldecode senden</button></form><p class="oa-who" id="e1"></p>`);
    document.getElementById('f1').onsubmit = async ev => {
      ev.preventDefault();
      const email = document.getElementById('em').value.trim().toLowerCase(), b = document.getElementById('b1');
      b.disabled = true; b.textContent = 'Wird gesendet …';
      const {error} = await sb.auth.signInWithOtp({email, options: {shouldCreateUser: false}});
      if (error) { document.getElementById('e1').textContent = errText(error); b.disabled = false; b.textContent = 'Anmeldecode senden'; return; }
      code(email);
    };
  }
  function code(email) {
    show(`<h1>Schau in dein Postfach</h1><p>Gib den Code aus der E-Mail an <b>${esc(email)}</b> ein.</p>
      <form id="f2"><label for="cd">Code aus der E-Mail</label><input id="cd" class="code" required inputmode="numeric" autocomplete="one-time-code" maxlength="10" pattern="[0-9]*" placeholder="123456">
      <button class="pri" id="b2">Anmelden</button></form><p class="oa-who" id="e2"></p>`);
    document.getElementById('cd').focus();
    document.getElementById('f2').onsubmit = async ev => {
      ev.preventDefault();
      const b = document.getElementById('b2'); b.disabled = true; b.textContent = 'Prüfe …';
      const {error} = await sb.auth.verifyOtp({email, token: document.getElementById('cd').value.replace(/\D/g, ''), type: 'email'});
      if (error) { document.getElementById('e2').textContent = errText(error); b.disabled = false; b.textContent = 'Anmelden'; return; }
      consent();
    };
  }
  async function consent() {
    const {data: {session}} = await sb.auth.getSession();
    if (!session) return login();
    const {data, error} = await sb.auth.oauth.getAuthorizationDetails(id);
    if (error) { msg('Das hat nicht geklappt', /not found|expired|invalid/i.test(error.message || '') ? 'Die Anfrage ist abgelaufen. Bitte in Claude noch einmal auf „Verbinden“ tippen.' : errText(error)); return; }
    // Schon früher erlaubt: direkt weiter
    if (data && data.redirect_url && !data.authorization_id) { location.replace(data.redirect_url); return; }
    const client = (data && data.client) || {}, name = client.name || client.client_name || 'Eine App';
    const ok = trusted(data && data.redirect_uri);
    show(`<h1>${esc(name)} mit Primetime verbinden?</h1>
      <p>${esc(name)} darf dann mit <b>deinen</b> Rechten:</p>
      <ul class="oa-list"><li>deine Kalender, Termine, Listen und Notizen lesen</li><li>Termine anlegen, ändern und löschen</li><li>Einträge zu Listen hinzufügen und abhaken</li></ul>
      <p class="oa-who">Angemeldet als ${esc(session.user.email)}. Die Verbindung kannst du jederzeit in Claude wieder trennen.</p>
      ${ok ? '' : `<div class="oa-warn">Achtung: Diese Anfrage kommt nicht von Claude (${esc(data && data.redirect_uri)}). Zur Sicherheit kann sie nur abgelehnt werden.</div>`}
      <div class="oa-btns">${ok ? '<button class="pri" id="yes">Erlauben</button>' : ''}<button class="sec" id="no">Ablehnen</button></div>
      <div class="privacy"><span>Claude sieht nur, was du auch in der App siehst. Daten bleiben in der EU gespeichert; was Claude abfragt, wird an Claude übertragen.</span></div>`);
    const decide = async yes => {
      box.querySelectorAll('button').forEach(b => { b.disabled = true; });
      const r = yes ? await sb.auth.oauth.approveAuthorization(id, {skipBrowserRedirect: true}) : await sb.auth.oauth.denyAuthorization(id, {skipBrowserRedirect: true});
      if (r.error) { msg('Das hat nicht geklappt', errText(r.error)); return; }
      const url = r.data && (r.data.redirect_url || r.data.redirect_to);
      if (url) location.replace(url); else msg(yes ? 'Erlaubt' : 'Abgelehnt', 'Du kannst dieses Fenster schließen.');
    };
    const y = document.getElementById('yes'); if (y) y.onclick = () => decide(true);
    document.getElementById('no').onclick = () => decide(false);
  }
  consent().catch(e => msg('Das hat nicht geklappt', errText(e)));
})();
