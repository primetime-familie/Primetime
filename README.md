# Primetime

Der gemeinsame Kalender für Familie und Freunde: Termine mit Adresse und Karte, Notizen,
Fotos, Kommentare, Listen, Abstimmungen und Aktivitäts-Feed. Läuft im Browser und lässt sich
auf dem Handy wie eine App installieren.

- **Kosten:** keine. Supabase (Free-Plan, Server in der EU, Irland) und GitHub Pages.
- **Datenschutz:** Jede Person sieht nur die Kalender, in denen sie Mitglied ist. Das prüft
  die Datenbank selbst (Row Level Security). Schrift und Bibliotheken liegen in der App,
  es gibt keine Abrufe bei Google oder anderen Drittanbietern.

## Einrichtung

### 1. Datenbank anlegen
1. Supabase öffnen › dein Projekt › **SQL Editor** › **New query**.
2. Den kompletten Inhalt von [`supabase/schema.sql`](supabase/schema.sql) hineinkopieren.
3. **Run** klicken. Ganz unten sollte „Success. No rows returned“ stehen.

### 2. Anmeldung einstellen
Unter **Authentication**:
1. **URL Configuration** › **Site URL**: `https://primetime-familie.github.io/Primetime/`
   und dieselbe Adresse unter **Redirect URLs** hinzufügen.
2. **Emails** › Vorlagen **„Magic Link“** und **„Confirm signup“**: Betreff
   `Dein Anmeldecode für Primetime` und als Text den Inhalt von
   [`supabase/email-vorlage.html`](supabase/email-vorlage.html).

### 3. E-Mail-Versand für alle freischalten (kostenlos)
Der eingebaute E-Mail-Dienst von Supabase schickt Codes nur an Mitglieder deines
Supabase-Teams, also erst einmal nur an dich. Damit die Familie sich anmelden kann:
1. Im Google-Konto die 2-Faktor-Anmeldung einschalten und unter
   **Sicherheit › App-Passwörter** ein App-Passwort „Primetime“ erzeugen.
2. In Supabase › **Authentication › Emails › SMTP Settings** › **Enable custom SMTP**:
   - Host `smtp.gmail.com`, Port `587`
   - Username: deine Gmail-Adresse, Password: das App-Passwort
   - Sender email: deine Gmail-Adresse, Sender name: `Primetime`

### 4. App mit Supabase verbinden
In [`config.js`](config.js) die **Project URL** und den **Publishable key** eintragen
(Supabase › Project Settings › API Keys). Beide sind öffentlich.
**Den Secret key niemals eintragen.**

## Gut zu wissen
- Supabase pausiert kostenlose Projekte nach 7 Tagen ohne Nutzung. Im Dashboard lassen sie
  sich kostenlos mit einem Klick wieder starten.
- Freier Speicher: 500 MB Datenbank und 1 GB für Fotos. Fotos werden vor dem Hochladen
  verkleinert, das reicht für viele Tausend Bilder.
