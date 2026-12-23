# geobim.app — Projektkontext für Claude Code

## Projektübersicht

**geobim.app** ist ein CesiumJS-basierter BIM/GIS-Viewer, der IFC-Modelle als
3D Tiles über Cesium Ion lädt und im Browser visualisiert. Zielgruppe sind
Ingenieurbüros, Auftraggeber und die Öffentlichkeit.

| Aspekt | Details |
|--------|---------|
| **Server** | Hetzner VPS (168.119.232.12), Apache, Let's Encrypt |
| **Domain** | viewer.geobim.app (DNS via INWX); geobim.app ist die Firmen-Website (Repo `geobim-app/geobim-site`) und leitet alle Viewer-Pfade per 308 hierher |
| **Auth/Backend** | Firebase (Authentication + Firestore) |
| **3D Tiles** | Cesium Ion |
| **CesiumJS** | v1.148.1 (CDN, Version in der Cesium-URL in `index.html`) |
| **Frontend** | Vanilla JS — kein Framework, kein Bundler |
| **GitHub** | https://github.com/geobim-app/geobim |

---

## Modulare Architektur

Alle Module erweitern das globale `BimViewer`-Objekt. Ladereihenfolge in
`index.html` ist kritisch.

Die Reihenfolge der `<script>`-Tags in `index.html` ist die einzige
Abhängigkeitsangabe (kein Bundler, keine Imports). `index.html` lädt
gut 100 lokale Skripte und 7 vom CDN (Stand Dez. 2026). Übersicht in Ladereihenfolge:

| # | Gruppe | Wichtigste Dateien |
|---|--------|--------------------|
| 0 | `<head>`: Konfiguration & Libs | `config.js` (.gitignore!) → CDN: Cesium, Firebase compat (app, auth, firestore), Lucide → alle Stylesheets → `panels-ui-loader.js` (letztes im `<head>`, lädt `panels-ui.js` + 8 `panels-*.js` selbst nach) |
| 1 | Demo-Modi & Splash (vor Auth) | `demo.js`, `wea-demo.js`, `bridge-inspector.js`, `stage-twin.js`, `share-view.js`, `splash-screen.js` |
| 2 | Anmeldung | `ion-auth.js` (vor `auth.js`), `auth.js`, `auth-gate.js` |
| 3 | Kern | `core.js` (definiert `window.BimViewer`), `render-resolution.js`, `clipping-planes-guard.js`, `features.js`, `hideFeatures.js`, `model-scope.js`, `comments.js`, `inspection.js`, `pointcloud*.js` |
| 4 | Section-Inhalte | 16 × `ui-*-section.js` (Assets, Layers, Point Cloud, IFC, Revit, Views, Scenes, Split, Site, Settings …) — gemeinsam für Panel-UI und klassische Sidebar |
| 5 | Geo, Messen, Clipping | `geoid.js`, `projected-coords.js`, `measurement.js`, `measurement-store.js`, `clipping.js`, `touch-draw.js`, `z-offset.js` |
| 6 | Karten & Gelände | `layerManager.js`, `mapterhorn-terrain.js`, `arcgis.js`, `terrain-style.js`, `open-basemaps.js`, `gis-files.js`, `gis-track-player.js` |
| 7 | Licht (vor `ui.js`) | `lighting.js` (zuerst), `ibl.js`, `postfx.js`, `atmosphere.js`, `ui-lighting-standalone.js` |
| 8 | UI, Analyse, Schnitte | `ui.js`, `split-compare.js`, `guest-no-ion.js`, `ui-clipping-extension.js`, `clipping-pit.js`, `site-analysis.js`, `route-geometry.js`, `route-earthworks.js`, `route-trace.js`, `route-design.js`, `route-profile.js`, `route-section-view.js`, `route-terrain.js`, `route-ifc.js`, `route-export.js`, `route-optimize*.js`, `route-search*.js`, `clipping-planes.js`, `alignment-section.js`, `section-profile.js` |
| 9 | Konto, Platzierung, 4D, Szenen & Teilen | `account-ui.js`, `owner-session.js`, `plugin-tokens.js`, `placement-save.js`, `sequencing.js`, `construction-schedule.js`, `glb-gizmo.js`, `scenes.js`, `route-scenes.js`, `scenes-store.js`, `scenes-share.js`, `demo-scenes.js`, `model-link.js`, `view-flights.js`, `wea-shadow.js` |
| 10 | Splats & iTwin | `splat.js`, `splat-ui.js`, `splat-gizmo.js`, `itwin-demo.js`, `itwin-auth.js`, `itwin-models.js`, `itwin-display.js` |
| 11 | Navigation | `firstperson.js`, `thirdperson.js`, `sib.js` |
| 12 | Abschluss, Hilfe, Export, VR | `ui-helpers-modern.js`, `about-feedback.js`, `onboarding.js`, JSZip (CDN) → `bcf-export.js`, `screenshot.js`, `webxr*.js` |
| 13 | Sensoren | `iot.js`, MQTT.js (CDN) → `sensorthings.js` |

Danach folgt ein Inline-`<script>` am Ende von `index.html`.

- **Vollständige Liste mit Zweck jeder Datei:** FEATURES.md, „Module Reference“ und
  Feature-Tabellen (`qa-check.sh` Sektion 11 prüft, dass jedes Skript aus `index.html`
  dort beschrieben ist).
- Neue Module an der Stelle einbinden, ab der alles da ist, was sie beim Laden brauchen.
- `pbr-materials.js` liegt im Repo, wird aber von `index.html` nicht geladen.

### Zentrales BimViewer-Objekt

```javascript
window.BimViewer = {
  viewer,                // Cesium.Viewer
  loadedAssets: Map(),   // assetId → {id, name, tileset, isGLB, ...}
  // Alle Module erweitern dieses Objekt
};
```

---

## Coding-Konventionen

### Allgemein
- **Kein Framework:** Vanilla JS + HTML + CSS (kein React/Vue/Bundler)
- **Module Pattern:** Jedes Modul erweitert `BimViewer` — NICHT bestehende Module ändern
- **Neue Features:** Separates Modul (`feature-name.js`), in `index.html` einbinden —
  mit `?v=JJJJMMTT` (Cache-Busting; bei jeder Änderung der Datei neu setzen, `qa-check.sh` Sektion 12 prüft, dass er da ist)
- **Kein Build-Prozess:** Push auf `staging`/`main` = Deployment (GitHub Action, siehe Deployment)

### CSS
- **CSS Custom Properties nutzen** — alle Farben, Spacing, Radius aus `:root` Variablen
- **Design Tokens:** `--space-xs` bis `--space-2xl`, `--radius-sm` bis `--radius-2xl`,
  `--shadow-sm` bis `--shadow-xl`, `--input-bg`, `--input-bg-solid`
- **Brand-Farbe:** `var(--brand-teal)` = `#2ECFB0` — NIEMALS `#6EECD8` verwenden
- **Keine Inline-Styles** in HTML — CSS-Klassen in `*-styles.css` Dateien
- **Glassmorphism:** Panel-Opacity 0.82, `backdrop-filter: blur(12px)`

### Icons
- **Lucide Icons** via CDN (`<i data-lucide="icon-name"></i>`)
- **Keine Emojis** als UI-Icons (Rendering variiert zwischen Plattformen)
- Nach dynamischem HTML: `if (window.lucide) lucide.createIcons()` aufrufen

### JavaScript
- **`scene.pickAsync()`** statt `scene.pick()` — non-blocking GPU readback
- Aufrufende Funktionen müssen `async` sein, Ergebnis mit `await`
- Ausnahme: `onMouseMove`-Hover bleibt synchron (Performance)
- **Keyboard-Handler:** Immer `BUTTON` im Tag-Filter:
  `if (e.target.tagName === 'INPUT' || ... || e.target.tagName === 'BUTTON') return;`
- Neue Shortcuts: `BimFirstPerson.isActive()`-Guard wenn der Key im Walk-Modus blockiert sein soll
- **IFC-Properties:** Immer keyword-basiert, case-insensitiv, sourcen-agnostisch

### Cesium
- **Version:** 1.148.1, CDN
- **Tone Mapping:** PBR Neutral (`Cesium.Tonemapper.PBR_NEUTRAL`)
- **AO:** HBAO (Horizon-Based, seit v1.124)
- **Environment Maps:** `configureDynamicEnvMaps()` wird auf jedes Tileset angewandt
- **Ion Access Token:** Aus `config.js` lesen, NICHT hardcoden
- **Tileset API:** `feature.getPropertyIds()` / `feature.getProperty(name)` — kein IFC-Parsing

---

## QA-Pflicht

### Vor jedem Commit:
```bash
bash qa-check.sh
```
Muss **0 Errors** zeigen. Warnings prüfen, bekannte akzeptieren.
Sektion 13 (Ladereihenfolge, `tools/depcheck.js`) braucht einmalig `cd tools && npm ci`,
sonst meldet sie „skipped“. Ihre Warnings sind neu und nicht als bekannt zu akzeptieren:
ein Modul liest beim Laden etwas, das erst ein späteres `<script>` definiert.
Gewollte Fälle (Modul wartet und versucht es erneut) in `ALLOW` in `tools/depcheck.js` eintragen.

### Vor jedem Release:
1. `QA-CHECKLIST.md` durchgehen (inkl. Sektion 22 „Release Documentation“)
2. **Versionsnummern synchronisieren:** `splash-screen.js`, `about-feedback.js`, `CHANGELOG.md` — müssen identisch sein
3. **MD-Dateien aktualisieren:** README.md, FEATURES.md, CHANGELOG.md — neue Features dokumentieren.
   **FEATURES.md bei jedem Release:** jeden Added-/Changed-Eintrag seit dem letzten Release dort nachtragen
   (Feature-Tabellen, Tastenkürzel, Oberfläche, Module Reference) und die Fußzeile `*Updated <Datum> — v<Version>*` setzen
4. **Splash Screen:** Features-Tab und Shortcuts-Tab mit neuen Features/Shortcuts aktualisieren
5. **About Dialog:** Features-Tab, Shortcuts-Tab und Version aktualisieren
6. `bash qa-check.sh` → Sektion 11 (Version Consistency) muss 0 Errors zeigen — prüft auch die FEATURES.md-Fußzeile
   und dass jedes Skript aus `index.html` in FEATURES.md beschrieben ist

### Nach UI-Änderungen:
- Prüfen ob Lucide Icons rendern (`lucide.createIcons()`)
- Touch-Targets ≥ 44px auf Mobile
- `prefers-reduced-motion` nicht brechen
- Focus-visible States für neue Buttons

---

## UI-Architektur

### Panel-UI (Standard) und klassische Sidebar
`panels-ui-loader.js` wählt die Oberfläche: Panel-UI ist Standard auf jedem Host,
Share-Links bekommen immer die Panel-UI; `?ui=classic` / `?ui=panels` wird pro Browser
gemerkt; WEA-Schatten, Bridge Inspector und StageTwin bleiben klassisch.

- **Panel-UI:** Icon-Rail links mit schwebenden Panels (max. 340px breit), Account-Panel
  oben, Suchleiste statt Cesium-Geocoder; ≤ 720px Bottom-Tab-Bar mit Bottom Sheets.
  Dateien: `panels-ui.js`, `panels-*.js`, `panels-ui.css` — vom Loader nachgeladen, nicht
  in `index.html`, Cache-Busting über `VERSION` im Loader.
- **Klassische Sidebar (links, 340px):** dieselben Sections; die Panels verschieben die
  Section-Inhalte aus `ui-*-section.js`, sie klonen sie nicht.
- **Sections:** Assets, Layers, Point Cloud, Gaussian Splats, Model filter (IFC/Revit),
  Visibility, Annotations, Inspection, Measure, Clip, Site Analysis, Route, Split view,
  Sun & time, Saved views, Scenes, Settings, About & help (Tabelle in FEATURES.md, Sektion 15).

### Bottom Toolbar (nur klassische UI, unten, zentriert)
Action-Tools: Measure & Clip, Visibility, Lighting, Walk (G), Transform (X),
Screenshot (von `screenshot.js` ergänzt), Help.
Buttons öffnen die entsprechende Section in der Sidebar.

### Floating Panels
- InfoBox (rechts oben), Comments (rechts unten), Assets (links unten)
- WEA Shadow (rechts oben), Sequencing Timeline (unten mitte)
- Alle draggable, alle mit `visible`-Klasse für CSS-Transitions

### Walk Mode
- **G** → First-Person (WASD, Mouse Look, Gamepad, Wall Collision)
- **V** → Third-Person (Cesium_Man GLB, Orbit Camera, `trackedEntity`)
- **T** → Player Start setzen
- `firstperson.js` berechnet Velocity, `thirdperson.js` bewegt Character
- Collision via `scene.pickFromRay()`: Wände ~7x/sec (`COLLISION_INTERVAL` 150 ms),
  Boden-Clamp auf 3D Tiles ~3x/sec (`firstperson.js`)

---

## Deployment

Automatisch per GitHub Action — kein manuelles `git pull` auf dem Server.

```
Branch von origin/main → lokal ändern → bash qa-check.sh → Commit
  → auf origin/staging mergen, git push origin HEAD:staging → beta.geobim.app (prüfen)
  → Branch nach main (Fast-Forward oder Merge)             → viewer.geobim.app (live)
```

**staging trägt meist Arbeit, die noch nicht auf main ist** (mehrere Branches, die auf
beta geprüft werden). Deshalb neue Arbeit immer auf den aktuellen Stand von staging
mergen, nie staging auf den eigenen Branch setzen: das würde alles andere von beta nehmen.

```bash
git fetch origin
git switch -C staging-next origin/staging
git merge --no-ff <branch>          # Konflikte: CHANGELOG/FEATURES beide Seiten behalten,
                                     # ?v= kombinieren, dev/architecture/data.json neu erzeugen
bash qa-check.sh                     # 0 Errors
git push origin HEAD:staging         # Fast-Forward, kein Force nötig
```

Nach main kommt der Branch selbst (nicht `staging-next`), erst nach Freigabe auf beta.

| Branch | Ziel | Server-Skript (forced command) |
|--------|------|--------------------------------|
| `staging` | beta.geobim.app = `/var/www/geobim-beta` | `/usr/local/bin/geobim-deploy-staging` (`checkout --detach origin/staging`) |
| `main` | viewer.geobim.app = `/var/www/christoflorenz.de` | `/usr/local/bin/geobim-deploy` (`merge --ff-only origin/main`) |

- `.github/workflows/deploy.yml`, Hetzner 168.119.232.12, kein Build-Schritt
- **`main`** nur vorwärts, nie force-pushen; **`staging`** nur bewusst neu setzen
  (`--force-with-lease`), z. B. zurück auf `main`, wenn beta nichts Offenes mehr trägt
- **Manuell auslösen:** GitHub → Actions → Deploy → Run workflow
- Je Umgebung ein eigener Deploy-Key, per `command=` in `authorized_keys` auf ihr Skript beschränkt
- **Secrets:** `DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_KNOWN_HOSTS`, `DEPLOY_KEY` (live), `DEPLOY_STAGING_KEY` (optional `DEPLOY_PORT`)
- **Einrichtung/Fehlersuche:** `DEPLOYMENT.md`
- Schlägt ein Deploy fehl, liegt auf dem Server etwas, das nicht im Repo ist:
  dort nur diagnostizieren, die Korrektur läuft über das Repo

### Secrets
- `config.js` → `.gitignore` (enthält Ion Token, Firebase Config)
- Firebase Config kann public sein (Firestore Rules schützen)

---

## Wichtige Regeln für Claude Code

1. **Nie** bestehende Module umstrukturieren ohne explizite Anweisung
2. **Nie** `#6EECD8` verwenden — immer `var(--brand-teal)` / `#2ECFB0`
3. **Nie** Inline-Styles in HTML — CSS-Klassen erstellen
4. **Nie** Emojis als UI-Icons — Lucide SVG verwenden
5. **Nie** `scene.pick()` — immer `await scene.pickAsync()`
6. **Nie** committen ohne `bash qa-check.sh` (0 Errors)
7. **Immer** neue Features als separates Modul
8. **Immer** Design Tokens für Spacing/Radius/Shadows
9. **Immer** Keyboard-Handler mit BUTTON-Tag-Filter
10. **Immer** `CHANGELOG.md` bei jedem Commit aktualisieren
11. **Nie** Dateien direkt auf dem Server ändern — jede Änderung läuft lokal → Commit → Push (`staging`, dann `main`) → Deploy
12. **Server-Sessions** nur zum Lesen, Diagnostizieren und Administrieren — kein Code, kein Commit, kein Deploy am Repo vorbei
