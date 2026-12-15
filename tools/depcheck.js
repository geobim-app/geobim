/**
 * geoBIM.app
 * © 2026 Christof Lorenz
 *
 * This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/.
 */

// ===============================
// Load-order check for index.html (called by qa-check.sh, section 13)
//
// Without a bundler the only dependency information is the order of the
// <script> tags. For every local script this parses the code (acorn) and
// collects
//   - what it defines: top-level var/let/const/function/class, window.X = …,
//     implicit globals, BimViewer.x = … (also via aliases such as the IIFE
//     parameter in (function(BimViewer){ … })(window.BimViewer)),
//     Object.assign(BimViewer, {…}) and the object literal of core.js;
//   - what it reads WHILE LOADING: the program body, immediately invoked
//     functions and local functions called from there. Event handlers,
//     callbacks, DOMContentLoaded and setTimeout bodies do not count.
// It reports
//   - a load-time read of something that only a LATER script defines, also
//     behind a guard: `if (typeof LayerManager === 'undefined') return;`
//     keeps the page running, but the module then silently does nothing;
//     deliberate cases (the module waits and retries) go into ALLOW below;
//   - an unguarded load-time read of something that a script sets only inside
//     a function (a flag, an init result). Guards: typeof X, if (X), X && …,
//     X ?…:…, a || X, X?.y, try { }, an earlier `if (!X) return;`.
//
// Not covered: order of DOMContentLoaded handlers, `this.x =` in methods,
// calls into BimViewer.method() at load time, the panels-*.js that
// panels-ui-loader.js loads itself.
//
// Usage:  node tools/depcheck.js [repo dir] [--html other-index.html]
// Output: one "WARN <text>" line per finding, then "OK <summary>".
// Exit:   0 no findings, 1 findings, 2 cannot run (acorn missing, parse error)
// Setup:  cd tools && npm ci   (acorn, not deployed: /tools/ is blocked in .htaccess)
// ===============================
'use strict';

const fs = require('fs');
const path = require('path');

let acorn;
try { acorn = require('acorn'); } catch (e) {
  console.log('SKIP acorn not installed (cd tools && npm ci)');
  process.exit(2);
}

const args = process.argv.slice(2);
const htmlIdx = args.indexOf('--html');
const htmlPath = htmlIdx !== -1 ? args.splice(htmlIdx, 2)[1] : null;
const repo = path.resolve(args[0] || path.join(__dirname, '..'));
const html = fs.readFileSync(htmlPath || path.join(repo, 'index.html'), 'utf8');

// ---- script order -------------------------------------------------------
const CDN_GLOBALS = [
  [/cesium\.com.*Cesium\.js/, ['Cesium']],
  [/firebase-app-compat/, ['firebase']],
  [/lucide/, ['lucide']],
  [/jszip/, ['JSZip']],
  [/mqtt/, ['mqtt']],
];
const scripts = [];
for (const line of html.split('\n')) {
  if (line.includes('<!--')) continue;
  const m = line.match(/<script[^>]*\ssrc="([^"]+)"/);
  if (!m) continue;
  const src = m[1];
  if (/^(https?:)?\/\//.test(src)) {
    const g = CDN_GLOBALS.find(([re]) => re.test(src));
    scripts.push({ file: src, cdn: true, globals: g ? g[1] : [] });
  } else {
    scripts.push({ file: src.split('?')[0], cdn: false });
  }
}

// ---- AST helpers --------------------------------------------------------
const FN = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const GLOBAL_OBJECTS = ['window', 'globalThis', 'self'];

// Deliberate reads of something defined later: "<file> <name>" -> reason
const ALLOW = {
  'arcgis.js BimViewerUI': 'wrapCards() retries every 100 ms until ui.js has defined it',
};

function children(node) {
  const out = [];
  for (const k of Object.keys(node)) {
    if (k === 'type' || k === 'start' || k === 'end' || k === 'loc' || k === 'parent') continue;
    const v = node[k];
    if (Array.isArray(v)) v.forEach(c => c && typeof c.type === 'string' && out.push(c));
    else if (v && typeof v.type === 'string') out.push(v);
  }
  return out;
}
function setParents(node, parent) {
  node.parent = parent;
  for (const c of children(node)) setParents(c, node);
}
function patternNames(p, out) {
  if (!p) return out;
  if (p.type === 'Identifier') out.push(p.name);
  else if (p.type === 'ObjectPattern') p.properties.forEach(q => patternNames(q.type === 'RestElement' ? q.argument : q.value, out));
  else if (p.type === 'ArrayPattern') p.elements.forEach(e => patternNames(e, out));
  else if (p.type === 'RestElement') patternNames(p.argument, out);
  else if (p.type === 'AssignmentPattern') patternNames(p.left, out);
  return out;
}
// Declarations of one function scope (block scopes flattened, nested functions skipped)
function scopeDecls(fn) {
  const names = new Set();
  if (fn.params) fn.params.forEach(p => patternNames(p, []).forEach(n => names.add(n)));
  if (fn.type === 'FunctionExpression' && fn.id) names.add(fn.id.name);
  const body = fn.type === 'Program' ? fn : fn.body;
  (function walk(n) {
    if (n.type === 'VariableDeclaration') n.declarations.forEach(d => patternNames(d.id, []).forEach(x => names.add(x)));
    if ((n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') && n.id) names.add(n.id.name);
    if (n.type === 'CatchClause' && n.param) patternNames(n.param, []).forEach(x => names.add(x));
    for (const c of children(n)) {
      if (!FN.has(c.type)) walk(c);
      else if (c.type === 'FunctionDeclaration' && c.id) names.add(c.id.name);
    }
  })(body);
  return names;
}
function isIIFE(fn) {
  const p = fn.parent;
  if (!p) return false;
  if ((p.type === 'CallExpression' || p.type === 'NewExpression') && p.callee === fn) return true;
  return p.type === 'MemberExpression' && p.object === fn && !p.computed
    && ['call', 'apply'].includes(p.property.name)
    && p.parent.type === 'CallExpression' && p.parent.callee === p;
}
function iifeArgs(fn) {
  const p = fn.parent;
  if (p.type === 'CallExpression' || p.type === 'NewExpression') return p.arguments;
  return p.property.name === 'call' ? p.parent.arguments.slice(1) : [];
}
function isRefIdentifier(id) {
  const p = id.parent;
  if (!p) return true;
  if (p.type === 'MemberExpression' && p.property === id && !p.computed) return false;
  if ((p.type === 'Property' || p.type === 'MethodDefinition' || p.type === 'PropertyDefinition') && p.key === id && !p.computed) {
    return p.type === 'Property' && p.shorthand && p.value === id && p.parent.type === 'ObjectExpression';
  }
  if (['LabeledStatement', 'BreakStatement', 'ContinueStatement', 'MetaProperty',
       'ArrayPattern', 'ObjectPattern', 'RestElement'].includes(p.type)) return false;
  if (p.type === 'VariableDeclarator' && p.id === id) return false;
  if (FN.has(p.type) && (p.id === id || p.params.includes(id))) return false;
  if ((p.type === 'ClassDeclaration' || p.type === 'ClassExpression') && p.id === id) return false;
  if (p.type === 'CatchClause' && p.param === id) return false;
  if (p.type === 'AssignmentPattern' && p.left === id) return false;
  if (p.type === 'Property' && p.parent.type === 'ObjectPattern') return false;
  return true;
}
// typeof X, if (X), X && …, X ? :, a || X, X?.y, try { }
function isGuardedInline(node) {
  let n = node, p = node.parent;
  while (p) {
    if (p.type === 'UnaryExpression' && p.operator === 'typeof') return true;
    if (p.type === 'ChainExpression') return true;
    if ((p.type === 'IfStatement' || p.type === 'ConditionalExpression') && p.test === n) return true;
    if (p.type === 'LogicalExpression' && (p.left === n || p.operator !== '&&')) return true;
    if (p.type === 'TryStatement' && p.block === n) return true;
    if ((p.type === 'MemberExpression' && p.object === n) || (p.type === 'CallExpression' && p.callee === n)
        || p.type === 'BinaryExpression' || p.type === 'UnaryExpression') { n = p; p = p.parent; continue; }
    if (p.type === 'BlockStatement' || p.type === 'Program' || FN.has(p.type)) return false;
    n = p; p = p.parent;
  }
  return false;
}
function exits(stmt) {
  if (!stmt) return false;
  if (stmt.type === 'ReturnStatement' || stmt.type === 'ThrowStatement') return true;
  return stmt.type === 'BlockStatement' && stmt.body.some(s => s.type === 'ReturnStatement' || s.type === 'ThrowStatement');
}
// An earlier `if (… name …) return;` in an enclosing block of the same function
function isGuardedByEarlyReturn(node, name, code) {
  for (let child = node, p = node.parent; p && !FN.has(child.type); child = p, p = p.parent) {
    const list = p.type === 'BlockStatement' || p.type === 'Program' ? p.body : null;
    if (!list) continue;
    for (const s of list) {
      if (s.start >= child.start) break;
      if (s.type === 'IfStatement' && exits(s.consequent) && code.slice(s.test.start, s.test.end).includes(name)) return true;
    }
  }
  return false;
}
function inReadyStateIf(node, code) {
  for (let p = node.parent; p && !FN.has(p.type); p = p.parent) {
    if ((p.type === 'IfStatement' || p.type === 'ConditionalExpression')
        && code.slice(p.test.start, p.test.end).includes('readyState')) return true;
  }
  return false;
}

// ---- per-file analysis ----------------------------------------------------
function analyze(code) {
  const ast = acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowHashBang: true });
  setParents(ast, null);
  const defsLoad = new Set(), defsLater = new Set();   // global names
  const memLoad = new Set(), memLater = new Set();     // BimViewer.<member>
  const uses = [];                                      // {kind, name, line, guarded}
  const loadFns = new Set();
  const pending = [];

  scopeDecls(ast).forEach(n => defsLoad.add(n));

  function lookup(scope, name) {
    for (let s = scope; s; s = s.parent) if (s.names.has(name)) return s;
    return null;
  }
  function isBV(expr, scope) {
    if (!expr) return false;
    if (expr.type === 'Identifier') {
      const s = lookup(scope, expr.name);
      if (!s || s.fn === ast) return expr.name === 'BimViewer' || (!!s && s.aliases.has(expr.name));
      return s.aliases.has(expr.name);
    }
    if (expr.type === 'MemberExpression' && !expr.computed && expr.property.name === 'BimViewer'
        && expr.object.type === 'Identifier' && GLOBAL_OBJECTS.includes(expr.object.name)) return true;
    if (expr.type === 'LogicalExpression') return isBV(expr.left, scope);
    if (expr.type === 'AssignmentExpression') return isBV(expr.left, scope);
    return false;
  }
  const isWindow = (expr, scope) => expr && expr.type === 'Identifier'
    && GLOBAL_OBJECTS.includes(expr.name) && !lookup(scope, expr.name);
  const keyName = p => p.key && !p.computed ? (p.key.name || p.key.value) : null;

  function findDecl(fn, name) {
    let found = null;
    (function w(n) {
      if (found) return;
      if (n.type === 'FunctionDeclaration' && n.id && n.id.name === name) { found = n; return; }
      for (const c of children(n)) if (!FN.has(c.type) || c.type === 'FunctionDeclaration') w(c);
    })(fn.type === 'Program' ? fn : fn.body);
    return found;
  }
  function use(kind, name, node, scope) {
    const guarded = isGuardedInline(node) || isGuardedByEarlyReturn(node, name, code);
    uses.push({ kind, name, line: node.loc.start.line, guarded });
  }

  function visitFn(fn, parentScope, load) {
    const scope = { names: scopeDecls(fn), aliases: new Set(), fn, load, parent: parentScope };
    if (fn.type !== 'Program' && isIIFE(fn)) {
      const a = iifeArgs(fn);
      fn.params.forEach((p, i) => { if (p.type === 'Identifier' && isBV(a[i], parentScope)) scope.aliases.add(p.name); });
    }
    walk(fn.type === 'Program' ? fn : fn.body, scope);
  }

  function walk(node, scope) {
    if (FN.has(node.type) && node !== scope.fn.body) {
      visitFn(node, scope, scope.load && (isIIFE(node) || loadFns.has(node)));
      return;
    }
    switch (node.type) {
      case 'VariableDeclarator':
        if (node.id.type === 'Identifier' && node.init && isBV(node.init, scope)) scope.aliases.add(node.id.name);
        if (node.id.type === 'Identifier' && node.id.name === 'BimViewer' && node.init && node.init.type === 'ObjectExpression') {
          node.init.properties.forEach(p => keyName(p) && (scope.load ? memLoad : memLater).add(keyName(p)));
        }
        break;
      case 'AssignmentExpression': {
        const t = node.left;
        if (t.type === 'MemberExpression' && !t.computed) {
          if (isWindow(t.object, scope)) (scope.load ? defsLoad : defsLater).add(t.property.name);
          else if (isBV(t.object, scope)) (scope.load ? memLoad : memLater).add(t.property.name);
        } else if (t.type === 'Identifier' && !lookup(scope, t.name)) {
          (scope.load ? defsLoad : defsLater).add(t.name); // implicit global
        }
        break;
      }
      case 'CallExpression': {
        const c = node.callee;
        if (c.type === 'MemberExpression' && !c.computed && c.object.name === 'Object'
            && c.property.name === 'assign' && isBV(node.arguments[0], scope)) {
          node.arguments.slice(1).forEach(a => a.type === 'ObjectExpression'
            && a.properties.forEach(p => keyName(p) && (scope.load ? memLoad : memLater).add(keyName(p))));
        }
        // A local function called while loading runs while loading
        if (scope.load && c.type === 'Identifier' && !inReadyStateIf(node, code)) {
          const s = lookup(scope, c.name);
          const fnNode = s && findDecl(s.fn, c.name);
          if (fnNode && !loadFns.has(fnNode)) { loadFns.add(fnNode); pending.push([fnNode, s]); }
        }
        break;
      }
      case 'MemberExpression':
        if (scope.load && !node.computed && !(node.parent.type === 'AssignmentExpression' && node.parent.left === node)) {
          if (isBV(node.object, scope)) use('member', node.property.name, node, scope);
          else if (isWindow(node.object, scope) && node.property.name !== 'BimViewer') use('global', node.property.name, node, scope);
        }
        break;
      case 'Identifier':
        if (scope.load && isRefIdentifier(node) && !lookup(scope, node.name)
            && !(node.parent.type === 'AssignmentExpression' && node.parent.left === node)) {
          use('global', node.name, node, scope);
        }
        break;
    }
    for (const c of children(node)) walk(c, scope);
  }

  visitFn(ast, null, true);
  const done = new Set();
  while (pending.length) {
    const [fnNode, s] = pending.shift();
    if (done.has(fnNode)) continue;
    done.add(fnNode);
    visitFn(fnNode, s, true);
  }
  return { defsLoad, defsLater, memLoad, memLater, uses };
}

// ---- cross-file check -----------------------------------------------------
const empty = () => ({ defsLoad: new Set(), defsLater: new Set(), memLoad: new Set(), memLater: new Set(), uses: [] });
const info = [];
const problems = [];
for (const s of scripts) {
  if (s.cdn) { info.push({ ...s, ...empty(), defsLoad: new Set(s.globals) }); continue; }
  const p = path.join(repo, s.file);
  if (!fs.existsSync(p)) { info.push({ ...s, ...empty() }); continue; } // qa-check section 1 reports it
  try { info.push({ ...s, ...analyze(fs.readFileSync(p, 'utf8')) }); }
  catch (e) { problems.push(`${s.file}: ${e.message}`); info.push({ ...s, ...empty() }); }
}

function firstDef(kind, name, loadOnly) {
  for (let i = 0; i < info.length; i++) {
    const f = info[i];
    const [load, later] = kind === 'member' ? [f.memLoad, f.memLater] : [f.defsLoad, f.defsLater];
    if (load.has(name) || (!loadOnly && later.has(name))) return i;
  }
  return -1;
}

const findings = [];
let total = 0, guardedCount = 0;
info.forEach((f, i) => {
  const reported = new Set();
  for (const u of f.uses) {
    total++;
    if (u.guarded) guardedCount++;
    const own = u.kind === 'member' ? (f.memLoad.has(u.name) || f.memLater.has(u.name))
                                    : (f.defsLoad.has(u.name) || f.defsLater.has(u.name));
    if (own) continue;
    const defAny = firstDef(u.kind, u.name, false);
    if (defAny === -1) continue; // browser API or unknown: not our business
    const defLoad = firstDef(u.kind, u.name, true);
    if (defLoad !== -1 && defLoad < i) continue;
    const label = (u.kind === 'member' ? 'BimViewer.' : '') + u.name;
    if (ALLOW[f.file + ' ' + label]) continue;
    if (u.guarded && defLoad === -1) continue; // a guarded read of a runtime flag
    const key = u.kind + ':' + u.name;
    if (reported.has(key)) continue;
    reported.add(key);
    if (defLoad !== -1) {
      findings.push(`${f.file}:${u.line} reads ${label} while loading, but it is defined later in ${info[defLoad].file}`
        + (u.guarded ? ' (behind a guard, so that code path is skipped)' : ''));
    } else {
      findings.push(`${f.file}:${u.line} reads ${label} while loading, but ${info[defAny].file} sets it only inside a function`);
    }
  }
});

findings.forEach(t => console.log('WARN ' + t));
if (problems.length) {
  problems.forEach(t => console.log('ERROR cannot parse ' + t));
  process.exit(2);
}
console.log(`OK ${info.filter(f => !f.cdn).length} local scripts, ${total} load-time references (${guardedCount} guarded)`);
process.exit(findings.length ? 1 : 0);
