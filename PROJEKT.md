# Primetime – Projektsteckbrief

Kurzfassung des Projekts und der Erfahrungen daraus, als Vorlage für künftige Apps.

## Was es ist
Gemeinsamer Kalender für Familie und Freunde (Idee wie TimeTree, eigenes Design), Deutsch,
2–10 Personen pro Kalender. Läuft als installierbare Web-App (PWA) auf Handy und PC.

**Funktionen:** mehrere Kalender mit Rollen (Admin, Mitglied, Nur lesen), Einladungslinks,
Anmeldung per E-Mail-Code ohne Passwort, Termine mit Adresse und Karten-Links, Wiederholungen,
Erinnerungen (per Push auch bei geschlossener App), Fotos, Dokumente (PDF/Office bis 10 MB), Notizen an Terminen, Kommentare, Listen,
Notizen, Abstimmungen („Wann passt es allen?“), Aktivitäts-Feed, Feiertage pro Bundesland,
ICS-Import/-Export, Kopieren von Terminen (auch auf mehrere Tage oder in andere Kalender), Listen und Notizen, Push-Benachrichtigungen bei neuen, geänderten
und abgesagten Terminen (pro Kalender abschaltbar), Anzeige des Speicherplatzes,
Verbindung mit Claude als MCP-Connector (Termine, Listen und Notizen per Chat, Dateien an Termine anhängen).

## Grundsätze
- **Null Kosten:** nur kostenlose Stufen (Supabase Free, GitHub Pages, Gmail-SMTP).
- **Datenschutz:** Daten in der EU (Supabase, Irland), Row Level Security für jede Tabelle,
  private Speicher-Buckets mit signierten Links, keine Google-Fonts oder CDNs (Schrift und
  Bibliothek liegen im Repo).
- **Sicherheit:** Browser-Regel (CSP) in `index.html`, neue Konten nur mit gültiger Einladung
  (Auth-Hook „Before User Created“ → `public.pt_before_user_created`), Anmeldecode 15 Minuten gültig.
- **Einfach:** kein Build-Schritt, reines HTML/CSS/JavaScript.

## Bedienung auf dem Handy (unter 900 px)
Der Kalender ist die Startseite, die Termine des gewählten Tages stehen direkt unter dem Monat. Im Monat stehen
die Terminnamen direkt in den Tagen (mehrtägige als durchgehender Balken, höchstens vier Zeilen, sonst drei und „+2“). Den Monat
wechselt man durch Wischen nach links oder rechts (oder mit den Pfeilen). Das Menü hat
drei Punkte: Kalender, Listen, Mehr. „Neues“ öffnet die Glocke (Zahl = ungelesen, pro Gerät gemerkt). Ein
Termin öffnet sich als ganze Seite. Am PC bleibt die Seitenleiste mit allen Bereichen.
Listen sind zugeklappt und zeigen nur Name und Zahl der offenen Einträge; Antippen klappt sie zum Bearbeiten auf (bis zum
Neustart der App, neue Listen sind gleich offen).
In Listen rutscht Abgehaktes nach unten in den Bereich „Erledigt“ (auf- und zuklappbar, pro Gerät gemerkt).

**Termin anlegen:** Anfang und Ende haben je Datum und Uhrzeit. Verschiebt man den Anfang, wandert das Ende mit. Liegt die Endzeit am
selben Tag vor der Anfangszeit (22 bis 6 Uhr), springt das Ende auf den nächsten Tag.

**Logos:** Jeder Termin kann ein Emoji-Logo haben (`LOGOS` in `app.js`, Spalte `events.logo`). Es steht überall links neben
dem Namen. Ein neues Logo braucht einen Eintrag in `LOGOS` und im Check `events_logo_check` (erst Datenbank, dann App).

**Rechte:** Admins und Mitglieder dürfen jede Liste in ihrem Kalender löschen. Wer den Kalender angelegt hat und dort
Admin ist, kann von niemandem entfernt oder herabgestuft werden, und nur diese Person kann den Kalender löschen
(`calendar_owner()` in der Datenbank, `owner()` in `app.js`). Verlässt sie den Kalender, dürfen das wieder alle Admins.

**Entwürfe:** Angefangene Termine (ohne neu gewählte Fotos/Dokumente), Notizen, neue Listen und Listeneinträge werden beim Tippen auf dem Gerät gesichert
(`Draft` in `app.js`, localStorage) und nach App-Wechsel oder Neustart wieder eingesetzt. „Abbrechen“, Speichern
und Abmelden löschen sie, sonst verfallen sie nach 30 Tagen.

## Technik
| Teil | Lösung |
|---|---|
| Oberfläche | `index.html`, `styles.css`, `app.js` (Vanilla JS), `sw.js` (Offline, Push), `manifest.webmanifest` |
| Hosting | GitHub Pages aus `main` (Root), öffentliches Repo |
| Backend | Supabase: Postgres + RLS, Auth (E-Mail-OTP), Realtime, Storage (`photos`, `docs`) |
| Datenbank | `supabase/schema.sql` (idempotent, komplett neu ausführbar) |
| Push | Datenbank-Trigger (Statement-Level, `pg_net`) → Edge Function `notify` → Web Push (VAPID) |
| Erinnerungen | `pg_cron`-Job `pt_remind` jede Minute → `remind_tick()` → `notify` mit `op: REMIND`; Tabelle `reminders_sent` verhindert Doppelte |
| Claude (MCP) | Edge Function `mcp` (Remote-MCP, zustandslos, `verify_jwt = false`) unter `…/functions/v1/mcp`; Anmeldung per OAuth 2.1 Server von Supabase Auth, Zustimmungsseite `oauth.html`/`oauth.js`; Abfragen laufen mit dem Zugang der Person, RLS gilt |
| Mail | Gmail-SMTP mit App-Passwort, deutsche Vorlage `supabase/email-vorlage.html` |

Wichtige Namen: Vault-Einträge `pt_notify_url`, `pt_hook_secret`; Function-Secrets
`VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `PT_HOOK_SECRET`.
Der öffentliche VAPID-Schlüssel steht in `config.js`.

## Stolperfallen (gelernt)
- Live-Aktualisierung: Realtime allein reicht nicht. Handys trennen die Verbindung im Hintergrund, und was in der
  Zeit passiert, wird nicht nachgeliefert. Die App lädt deshalb nach jedem Verbinden und Aufwecken neu und fragt
  bei sichtbarer App alle 30 Sekunden klein nach (`check()` in `app.js`), ob es Neues gibt.
- Supabase-Standard-Mailer schickt nur an Team-Mitglieder (2/Std.) → eigenes SMTP nötig.
  Gmail verlangt ein **App-Passwort**, und das gibt es erst mit **Bestätigung in zwei Schritten**.
- E-Mail-Vorlagen lassen sich im Free-Plan erst nach eigenem SMTP ändern.
- Edge Functions brauchen eigene Tabellenrechte für `service_role`, wenn das Schema
  Rechte gezielt vergibt (`grant select … to service_role`). Neue Projekte haben
  `SUPABASE_SECRET_KEYS` (sb_secret_…) statt nur des alten service_role-Schlüssels.
- Neue Spalten in der App erst ausliefern, **nachdem** die Datenbank erweitert ist.
- Importe ohne angemeldete Person (`auth.uid()` leer) lösen bewusst keine Benachrichtigung aus.
- App-Symbole werden beim Installieren gespeichert: nach einem Wechsel `?v=2` an die
  Symbol-Adressen hängen; iPhone und Windows müssen die App neu hinzufügen.
- iPhone-Push nur, wenn die App über „Zum Home-Bildschirm“ installiert ist (ab iOS 16.4).
- Termine haben keine Zeitzone: der Server rechnet mit deutscher Zeit (Europe/Berlin).
  Ganztägige Termine erinnern um 8 Uhr.
- Änderungen an Auth-Einstellungen (z. B. Hooks) brauchen bei Supabase etwa eine Minute, bis sie greifen.
- Repo-Name ist groß geschrieben („Primetime“), die Adresse der Seite also auch.
- TimeTree hat keinen offiziellen Export; das inoffizielle Tool `timetree-exporter`
  (Python) erzeugt eine .ics-Datei.

- Claude-Connector: Supabase leitet zur Zustimmung auf Site-URL + Pfad `/oauth.html` (Authentication → OAuth Server,
  dynamische Registrierung an). Die Seite erlaubt nur Rückleitungen zu claude.ai/claude.com/anthropic.com oder localhost.
  Die Function gibt bei fehlendem Zugang 401 mit `WWW-Authenticate … resource_metadata=…/mcp/.well-known/oauth-protected-resource` zurück.
  Was Claude ändert, steht im Aktivitäts-Feed mit „(über Claude)“.
- Dateien über Claude: `anhang_hochladen_starten` gibt eine signierte Upload-Adresse, Claude sendet die Datei direkt an den
  Speicher (`PUT`), `anhang_speichern` trägt sie im Termin ein. So passen auch große PDFs, die nicht als Text durch den Chat gehen.
  Claude braucht dafür Netzzugang zu `jreagrgdlfjnfpejsdiy.supabase.co`; ohne ihn geht nur `anhang_direkt` (kleine Dateien).
  Hochgeladene, aber nie gespeicherte Dateien bleiben im Speicher liegen, bis der Kalender gelöscht wird.

## Betrieb
- Änderungen: Code ändern, testen, nach `main` pushen → nach 1–2 Minuten live.
- Datenbank ändern: `schema.sql` erweitern (idempotent) und im SQL Editor ausführen.
- Supabase pausiert Free-Projekte nach 7 Tagen ohne Nutzung (im Dashboard wieder starten).
- Speicher frei: 500 MB Datenbank, 1 GB Dateien, 500.000 Function-Aufrufe im Monat.

## Ideen für später
- Symbol pro Kalender.
