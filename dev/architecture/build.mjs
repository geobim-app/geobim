#!/usr/bin/env node
// This Source Code Form is subject to the terms of the Mozilla Public
// License, v. 2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at https://mozilla.org/MPL/2.0/.
//
// geoBIM.app — data for the architecture page (dev/architecture/index.html).
//
//   node dev/architecture/build.mjs          writes dev/architecture/data.json
//                                            and prints what changed
//   node dev/architecture/build.mjs --check  compares only the structure with
//                                            the saved data.json, writes nothing
//
// Everything comes from the repo: index.html (scripts in load order),
// dev/architecture/groups.json (group of each script), CHANGELOG.md, CLAUDE.md,
// FEATURES.md, git ls-files. Findings are computed, so a fixed one disappears
// on the next run. Line counts are not part of --check, they change all the time.
//
// Exit codes: 0 ok / up to date, 1 --check: data.json is out of date,
// 2 error (e.g. a script without a group: add it to groups.json).
// No dependencies besides Node and git.

import { readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const DATA = join(HERE, 'data.json');
const CHECK = process.argv.includes('--check');

// Backticked names in CLAUDE.md that are examples, not files
const IGNORE_CLAUDE_NAMES = {
  'feature-name.js': 'Platzhalter in den Coding-Konventionen',
};

const read = f => readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
const lineCount = t => (t.length === 0 ? 0 : t.split('\n').length - (t.endsWith('\n') ? 1 : 0));
const die = msg => { console.log('ERROR ' + msg); process.exit(2); };
const globRe = g => new RegExp('^' + g.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*') + '$');

// ---------------------------------------------------------------- index.html
const html = read('index.html').replace(/<!--[\s\S]*?-->/g, '');
const isRemote = u => /^(https?:)?\/\//.test(u);
const hasV = u => /\?(?:[^#]*&)?v=[^&#]+/.test(u);
const fileOf = u => {
  const path = u.split(/[?#]/)[0];
  return isRemote(u) ? path.split('/').pop() : path.replace(/^\.?\//, '');
};

const scriptSrcs = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)].map(m => m[1]);
const styleHrefs = [...html.matchAll(/<link\b[^>]*>/g)]
  .map(m => m[0])
  .filter(t => /rel="stylesheet"/.test(t))
  .map(t => (t.match(/href="([^"]+)"/) || [])[1])
  .filter(Boolean);
const cesiumUrl = scriptSrcs.find(u => /\/Cesium\.js(\?|$)/.test(u)) || '';
const cesium = (cesiumUrl.match(/releases\/([\d.]+)\//) || [])[1] || null;

// ---------------------------------------------------------------- groups
const groupDefs = JSON.parse(read('dev/architecture/groups.json')).groups;
const groupOf = new Map();
for (const g of groupDefs) {
  for (const f of g.files) {
    if (groupOf.has(f)) die(`groups.json: ${f} steht in Gruppe ${groupOf.get(f)} und ${g.id}`);
    groupOf.set(f, g.id);
  }
}

const scripts = scriptSrcs.map(u => ({ file: fileOf(u), local: !isRemote(u), v: isRemote(u) ? null : hasV(u), group: groupOf.get(fileOf(u)) }));
const ungrouped = scripts.filter(s => s.group === undefined).map(s => s.file);
if (ungrouped.length) {
  die(`Skript ohne Gruppe: ${ungrouped.join(', ')} — in dev/architecture/groups.json eintragen`);
}
const loadedNames = new Set(scripts.map(s => s.file));
const unusedInGroups = [...groupOf.keys()].filter(f => !loadedNames.has(f));

const groups = groupDefs.map(g => {
  const idx = scripts.map((s, i) => (s.group === g.id ? i + 1 : 0)).filter(Boolean);
  return { id: g.id, name: g.name, color: g.color, count: idx.length, from: idx[0] ?? null, to: idx.at(-1) ?? null,
    files: scripts.filter(s => s.group === g.id).map(s => s.file) };
});
const splitGroups = groups.filter(g => g.count && g.to - g.from + 1 !== g.count).map(g => g.name);

// panels-ui-loader.js loads the panel UI itself (not in index.html)
const loaderFiles = [...read('panels-ui-loader.js').matchAll(/'([\w-]+\.js)'/g)].map(m => m[1]);

// ---------------------------------------------------------------- repo files
const tracked = git('ls-files').split('\n').filter(Boolean);
const trackedSet = new Set(tracked);
const topJs = tracked.filter(f => /^[^/]+\.js$/.test(f));
const jsLines = new Map(topJs.map(f => [f, lineCount(read(f))]));
const totalJsLines = [...jsLines.values()].reduce((a, b) => a + b, 0);
const apiPhp = tracked.filter(f => /^api\/[^/]+\.php$/.test(f));
const endpoints = apiPhp.filter(f => !f.startsWith('api/_'));
const cssFiles = tracked.filter(f => /^[^/]+\.css$/.test(f));

// ---------------------------------------------------------------- CHANGELOG
const changelog = read('CHANGELOG.md');
const relMatch = changelog.match(/^## \[(\d+\.\d+\.\d+)\](?:\s*[—-]\s*(\S+))?/m);
const version = relMatch ? relMatch[1] : null;
const versionDate = relMatch ? relMatch[2] || null : null;
const unrelBlock = (changelog.split(/^## \[Unreleased\][^\n]*\n/m)[1] || '').split(/^## /m)[0];
const unreleasedItems = unrelBlock.split('\n').filter(l => /^- /.test(l))
  .map(l => (l.match(/^- \*\*(.+?)\*\*/) || [null, l.slice(2, 90)])[1]);

// ---------------------------------------------------------------- FEATURES.md
const features = read('FEATURES.md');
const footer = [...features.matchAll(/^\*Updated ([\d-]+) — v(\d+\.\d+\.\d+)\*/gm)].at(-1);
const featuresVersion = footer ? footer[2] : null;
const modRefBlock = (features.split(/^## Module Reference\s*$/m)[1] || '').split(/^(?:---|## )/m)[0];
const purpose = new Map();
for (const row of modRefBlock.split('\n').filter(l => l.startsWith('| `'))) {
  const cells = row.split('|').slice(1, -1).map(c => c.trim());
  for (const m of cells[0].matchAll(/`([^`]+)`/g)) purpose.set(m[1], cells[1]);
}
// Fallback for the largest modules: the first row of a "| Feature | … | Files |"
// table whose Files cell names the file
const featureRows = [];
{
  let header = null;
  for (const l of features.split('\n')) {
    if (!l.startsWith('|')) { header = null; continue; }
    if (header === null) { header = l.split('|')[1].trim(); continue; }
    if (header === 'Feature' && !/^\|\s*-/.test(l)) featureRows.push(l.split('|').slice(1, -1).map(c => c.trim()));
  }
}
const featureName = f => {
  const row = featureRows.find(c => c.at(-1).includes('`' + f + '`'));
  return row ? row[0].replace(/\*\*/g, '') : null;
};

// ---------------------------------------------------------------- CLAUDE.md
const claude = read('CLAUDE.md');
const rulesBlock = (claude.split(/^## Wichtige Regeln für Claude Code\s*$/m)[1] || '').split(/^## /m)[0];
const rulesRaw = [...rulesBlock.matchAll(/^(\d+)\.\s+(.+)$/gm)].map(m => ({ n: +m[1], text: m[2].replace(/\*\*/g, '').trim() }));
if (!rulesRaw.length) die('CLAUDE.md: Abschnitt „Wichtige Regeln für Claude Code“ nicht gefunden');

// geobim-guard (Claude Code plugin, not in this repo): its messages name the
// rules they enforce, "(Regel 2)" or "(Regel 11/12)". Not found here: keep the
// last known coverage from data.json.
function readGuard() {
  const base = process.env.GEOBIM_GUARD_DIR || join(homedir(), '.claude', 'plugins', 'cache', 'christof-mods', 'geobim-guard');
  if (!existsSync(base)) return null;
  const versions = readdirSync(base).filter(v => /^\d+\.\d+\.\d+$/.test(v))
    .sort((a, b) => a.split('.').map(Number).reduce((r, x, i) => r || x - b.split('.').map(Number)[i], 0));
  const ver = versions.at(-1);
  const hooks = ver ? join(base, ver, 'hooks') : null;
  if (!hooks || !existsSync(hooks)) return null;
  let src = '';
  for (const f of readdirSync(hooks).filter(f => /\.(ts|js|mjs)$/.test(f) && !/\.test\./.test(f))) {
    src += readFileSync(join(hooks, f), 'utf8') + '\n';
  }
  const rules = new Set();
  for (const m of src.matchAll(/Regel (\d+(?:\/\d+)*)/g)) m[1].split('/').forEach(n => rules.add(+n));
  return { version: ver, rules: [...rules].sort((a, b) => a - b), forcePushMain: /Force-Push auf main/.test(src) };
}

let previous = null;
try { previous = JSON.parse(readFileSync(DATA, 'utf8')); } catch { /* first run */ }
const guard = readGuard() || (previous && previous.guard ? { ...previous.guard, stale: true } : null);
const rules = rulesRaw.map(r => ({ ...r, guard: !!guard && guard.rules.includes(r.n) }));

// ---------------------------------------------------------------- findings
const findings = [];

const unversioned = [
  ...scriptSrcs.filter(u => !isRemote(u) && !hasV(u)).map(fileOf),
  ...styleHrefs.filter(u => !isRemote(u) && !hasV(u)).map(fileOf),
];
if (unversioned.length) {
  findings.push({ id: 'unversioned', title: `${unversioned.length} lokale Skripte oder Stylesheets ohne ?v=`,
    detail: 'Ohne Build bleibt nach einem Deploy unter Umständen die alte Datei im Browser-Cache. qa-check.sh Sektion 12 meldet sie als Error.',
    items: unversioned });
}

const claudeLines = claude.split('\n');
const claudeNames = new Map(); // name -> line
claudeLines.forEach(line => {
  for (const m of line.matchAll(/`([\w./*-]+\.(?:js|mjs|css|md|sh|json|yml|php|html))`/g)) {
    if (!claudeNames.has(m[1])) claudeNames.set(m[1], line);
  }
});
const ignoredByGit = new Set();
{
  const plain = [...claudeNames.keys()].filter(n => !n.includes('*') && !trackedSet.has(n));
  if (plain.length) {
    try { git('check-ignore', ...plain).split('\n').forEach(n => ignoredByGit.add(n)); } catch { /* none ignored */ }
  }
}
const loadedOrLoader = n => loadedNames.has(n) || loaderFiles.includes(n);
const claudeMissing = [];
const claudeNotLoaded = [];
for (const [name, line] of claudeNames) {
  if (IGNORE_CLAUDE_NAMES[name]) continue;
  const matches = name.includes('*') ? tracked.filter(f => globRe(name).test(f)) : (trackedSet.has(name) || ignoredByGit.has(name) ? [name] : []);
  if (!matches.length) { claudeMissing.push(name); continue; }
  const isModule = /^[^/]+\.js$/.test(name);
  if (isModule && !matches.some(loadedOrLoader) && !/nicht geladen/.test(line)) claudeNotLoaded.push(name);
}
if (claudeMissing.length) {
  findings.push({ id: 'claude-missing', title: `CLAUDE.md nennt ${claudeMissing.length === 1 ? 'eine Datei' : claudeMissing.length + ' Dateien'}, die es im Repo nicht gibt`,
    detail: 'Claude liest CLAUDE.md zu Beginn jeder Session. Ein Name, den es nicht gibt, führt in die Irre.', items: claudeMissing });
}
if (claudeNotLoaded.length) {
  findings.push({ id: 'claude-not-loaded', title: `CLAUDE.md nennt ${claudeNotLoaded.length === 1 ? 'ein Modul, das' : claudeNotLoaded.length + ' Module, die'} index.html nicht lädt`,
    detail: 'Weder index.html noch panels-ui-loader.js lädt diese Dateien, und CLAUDE.md sagt das nicht dazu.', items: claudeNotLoaded });
}

const notInModRef = scripts.filter(s => s.local && !purpose.has(s.file)).map(s => s.file);
if (notInModRef.length) {
  findings.push({ id: 'module-reference', title: `${notInModRef.length} von ${scripts.filter(s => s.local).length} lokalen Skripten fehlen in der Module Reference`,
    detail: 'FEATURES.md beschreibt sie in den Feature-Tabellen (das prüft qa-check.sh Sektion 11), aber nicht in der Tabelle „Module Reference“, auf die CLAUDE.md für den Zweck jeder Datei verweist.',
    items: notInModRef });
}

if (featuresVersion !== version) {
  findings.push({ id: 'features-footer', title: `FEATURES.md-Fußzeile nennt v${featuresVersion || '?'}, CHANGELOG ${version || '?'}`,
    detail: 'Bei jedem Release wird die Fußzeile von FEATURES.md auf die neue Version gesetzt (qa-check.sh Sektion 11).', items: [] });
}

if (unreleasedItems.length) {
  findings.push({ id: 'unreleased', title: `${unreleasedItems.length} ${unreleasedItems.length === 1 ? 'Eintrag' : 'Einträge'} unter „Unreleased“ seit ${version}`,
    detail: 'Diese Änderungen sind committet, aber noch in keiner Version. Beim nächsten Release tragen Splash Screen, About-Dialog, CHANGELOG und FEATURES.md dieselbe Nummer.',
    items: unreleasedItems });
}

// ---------------------------------------------------------------- data
const largest = [...jsLines.entries()].sort((a, b) => b[1] - a[1]).slice(0, 10)
  .map(([file, lines]) => ({ file, lines, purpose: purpose.get(file) || featureName(file) }));
const head = git('rev-parse', '--short', 'HEAD');
const dirty = git('status', '--porcelain', '--untracked-files=no').split('\n').filter(Boolean)
  .some(l => !l.endsWith('dev/architecture/data.json'));

const data = {
  generated: new Date().toLocaleDateString('sv-SE'),
  commit: head,
  commitDate: git('log', '-1', '--format=%cs'),
  branch: git('rev-parse', '--abbrev-ref', 'HEAD'),
  dirty,
  version,
  versionDate,
  unreleased: unreleasedItems.length,
  cesium,
  counts: {
    scripts: scripts.length,
    local: scripts.filter(s => s.local).length,
    cdn: scripts.filter(s => !s.local).length,
    loaderScripts: loaderFiles.length,
    jsFiles: topJs.length,
    jsLines: totalJsLines,
    endpoints: endpoints.length,
    apiHelpers: apiPhp.length - endpoints.length,
    css: cssFiles.length,
    stylesheets: styleHrefs.filter(u => !isRemote(u)).length,
  },
  groups,
  scripts,
  largest,
  largestShare: +(largest.reduce((a, m) => a + m.lines, 0) / totalJsLines).toFixed(3),
  rules,
  guard,
  findings,
};

// ---------------------------------------------------------------- compare
const structure = d => ({
  version: d.version,
  cesium: d.cesium,
  endpoints: d.counts && d.counts.endpoints,
  scripts: (d.scripts || []).map(s => `${s.file}${s.local ? '' : ' (CDN)'} → ${s.group}`),
  groups: (d.groups || []).map(g => `${g.id} ${g.name}: ${g.count}`),
});

function differences(a, b) {
  const out = [];
  if (!a) return ['keine gespeicherte data.json'];
  const sa = structure(a), sb = structure(b);
  if (sa.version !== sb.version) out.push(`Version ${sa.version} → ${sb.version}`);
  if (sa.cesium !== sb.cesium) out.push(`CesiumJS ${sa.cesium} → ${sb.cesium}`);
  if (sa.endpoints !== sb.endpoints) out.push(`PHP-Endpunkte ${sa.endpoints} → ${sb.endpoints}`);
  const fa = new Set(a.scripts.map(s => s.file)), fb = new Set(b.scripts.map(s => s.file));
  const added = b.scripts.filter(s => !fa.has(s.file)).map(s => s.file);
  const removed = a.scripts.filter(s => !fb.has(s.file)).map(s => s.file);
  if (added.length) out.push(`neue Skripte: ${added.join(', ')}`);
  if (removed.length) out.push(`entfernte Skripte: ${removed.join(', ')}`);
  if (!added.length && !removed.length && sa.scripts.join() !== sb.scripts.join()) out.push('Reihenfolge oder Gruppen der Skripte geändert');
  if (sa.groups.join() !== sb.groups.join() && !out.length) out.push('Gruppen geändert');
  return out;
}

if (CHECK) {
  const diff = differences(previous, data);
  if (!diff.length) {
    console.log(`OK Architekturseite aktuell (${data.counts.scripts} Skripte in ${groups.filter(g => g.count).length} Gruppen, ${data.counts.endpoints} Endpunkte, v${version})`);
    process.exit(0);
  }
  diff.forEach(d => console.log('STALE ' + d));
  process.exit(1);
}

writeFileSync(DATA, JSON.stringify(data, null, 1) + '\n');

console.log(`data.json geschrieben: ${data.branch} @ ${head}${dirty ? ' (mit lokalen Änderungen)' : ''}, v${version}, ` +
  `${data.counts.scripts} Skripte (${data.counts.local} lokal, ${data.counts.cdn} CDN), ${totalJsLines} Zeilen JS, ` +
  `${data.counts.endpoints} Endpunkte, ${data.counts.css} CSS-Dateien, ${findings.length} Befunde`);
if (!guard) console.log('Hinweis: geobim-guard nicht gefunden, Regeln ohne Abdeckung');
else if (guard.stale) console.log('Hinweis: geobim-guard nicht gefunden, Abdeckung aus der letzten data.json übernommen');
if (splitGroups.length) console.log('Hinweis: Gruppen nicht zusammenhängend in index.html: ' + splitGroups.join(', '));
if (unusedInGroups.length) console.log('Hinweis: groups.json nennt Dateien, die index.html nicht lädt: ' + unusedInGroups.join(', '));

if (previous) {
  const diff = differences(previous, data);
  const pf = new Map((previous.findings || []).map(f => [f.id, f]));
  const nf = new Map(findings.map(f => [f.id, f]));
  for (const [id, f] of nf) {
    if (!pf.has(id)) diff.push(`neuer Befund: ${f.title}`);
    else if (pf.get(id).title !== f.title) diff.push(`Befund geändert: ${pf.get(id).title} → ${f.title}`);
  }
  for (const [id, f] of pf) if (!nf.has(id)) diff.push(`behoben: ${f.title}`);
  if (previous.counts && previous.counts.jsLines !== totalJsLines) diff.push(`Zeilen JS ${previous.counts.jsLines} → ${totalJsLines}`);
  console.log(diff.length ? 'Gegenüber der letzten data.json:\n' + diff.map(d => '  - ' + d).join('\n') : 'Gegenüber der letzten data.json: keine Änderung');
}
