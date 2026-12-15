---
name: architektur-seite
description: Architekturseite von geoBIM.app aus dem Repo neu erzeugen (dev/architecture/build.mjs) und als Claude-Artifact veröffentlichen. Nur bei /architektur-seite.
disable-model-invocation: true
---

# /architektur-seite

Die Architekturseite ist das Claude-Artifact `7926e547-2f6c-4d8a-a482-0aee49da8bbf`
(https://claude.ai/artifact/FxheHSrCBQKGxxNcb6SR8J). Sie besteht aus zwei Dateien unter
`dev/architecture/`: `index.html` (Seite, fester Text) und `data.json` (alles, was
`build.mjs` aus dem Repo berechnet). `dev/` wird vom Server nicht ausgeliefert (`.htaccess`).

## 1. Daten erzeugen

```bash
node dev/architecture/build.mjs
```

- Exit 2 mit `ERROR Skript ohne Gruppe: …`: das neue Skript in `dev/architecture/groups.json`
  der Gruppe zuordnen, in der es in `index.html` steht (Gruppen wie in CLAUDE.md), dann neu laufen lassen.
- Die Seite zeigt Branch und Commit, aus dem sie erzeugt wurde. Normalerweise auf dem Stand
  von `main` oder dem, der gerade nach `staging` geht, laufen lassen; ein anderer Stand ist nur
  nach Rückfrage gewollt.

## 2. Unterschiede zusammenfassen

`build.mjs` druckt „Gegenüber der letzten data.json“. Daraus dem Nutzer kurz berichten:
neue und entfernte Skripte, neue und behobene Befunde, Versionswechsel (CHANGELOG, CesiumJS),
Zahl der Endpunkte. Zeilenzahlen nur nennen, wenn sie sich deutlich geändert haben.

## 3. Veröffentlichen

1. `list_files` für das Artifact aufrufen (Pfade so übernehmen, wie sie dort stehen).
2. `get_artifact` für die aktuelle `version` (→ `base_version`) und `read` (→ `shared_live`,
   wenn er `users`, `org` oder `public` ist).
3. Prüfen, ob `dev/architecture/index.html` von der veröffentlichten abweicht
   (`read_artifact` und vergleichen). Unverändert: nur `data.json` senden. Geändert: beide.
4. `publish_files` mit `slug` `7926e547-2f6c-4d8a-a482-0aee49da8bbf`, `base_version`, Dateien
   `{as: "data.json", path: "<repo>/dev/architecture/data.json"}` und gegebenenfalls
   `{as: "index.html", path: "<repo>/dev/architecture/index.html"}`. Titel und Icon weglassen.
5. Mit `read_artifact` prüfen, dass die neue Version live ist, und den Link nennen.

## 4. Repo

`data.json` ist versioniert. Nach dem Lauf ist sie geändert: mit einem `CHANGELOG.md`-Eintrag
und `bash qa-check.sh` (0 Errors) committen, wenn der Nutzer committen lässt. Sektion 14 von
`qa-check.sh` ist danach grün. Nicht pushen ohne Auftrag.
