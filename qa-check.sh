#!/bin/bash
# ============================================================
# geobim.app — Quality Assurance Check Script
#
# Run before each release: bash qa-check.sh
# Checks CSS consistency, JS syntax, dead references,
# color consistency, accessibility, and performance patterns.
#
# Exit code: 0 = all pass, 1 = warnings, 2 = errors
# ============================================================

set -e
DIR="$(cd "$(dirname "$0")" && pwd)"
ERRORS=0
WARNINGS=0

# Colors
RED='\033[0;31m'
YELLOW='\033[1;33m'
GREEN='\033[0;32m'
CYAN='\033[0;36m'
NC='\033[0m'

pass()  { echo -e "  ${GREEN}✓${NC} $1"; }
warn()  { echo -e "  ${YELLOW}⚠${NC} $1"; WARNINGS=$((WARNINGS+1)); }
fail()  { echo -e "  ${RED}✗${NC} $1"; ERRORS=$((ERRORS+1)); }
section() { echo -e "\n${CYAN}━━━ $1 ━━━${NC}"; }

cd "$DIR"

echo -e "${CYAN}╔══════════════════════════════════════════╗${NC}"
echo -e "${CYAN}║   geobim.app Quality Assurance Check     ║${NC}"
echo -e "${CYAN}╚══════════════════════════════════════════╝${NC}"

# ============================================================
section "1. FILE INTEGRITY"
# ============================================================

# Check all JS files referenced in index.html exist (skip commented-out lines;
# the ?v= cache-busting query is not part of the file name)
for f in $(grep -v '<!--' index.html | grep -oP 'src="\K[^"?]+\.js(?=[?"])'); do
  if [[ "$f" == http* ]]; then continue; fi
  if [ -f "$f" ]; then
    pass "$f exists"
  else
    fail "$f referenced in index.html but MISSING"
  fi
done

# Check all CSS files referenced in index.html exist
for f in $(grep -oP 'href="\K[^"?]+\.css(?=[?"])' index.html); do
  if [[ "$f" == http* ]]; then continue; fi
  if [ -f "$f" ]; then
    pass "$f exists"
  else
    fail "$f referenced in index.html but MISSING"
  fi
done

# ============================================================
section "2. JS SYNTAX CHECK"
# ============================================================

if command -v node &>/dev/null; then
  SYNTAX_ERRORS=0
  for f in *.js; do
    [[ "$f" == "config.js" || "$f" == "config.example.js" ]] && continue
    if node --check "$f" 2>/dev/null; then
      : # silent pass
    else
      fail "Syntax error in $f"
      SYNTAX_ERRORS=$((SYNTAX_ERRORS+1))
    fi
  done
  if [ $SYNTAX_ERRORS -eq 0 ]; then
    pass "All $(ls *.js | wc -l) JS files pass syntax check"
  fi
else
  warn "Node.js not installed — skipping syntax check"
fi

# ============================================================
section "3. COLOR CONSISTENCY"
# ============================================================

# Check for legacy teal
LEGACY=$(grep -rl '#6EECD8\|rgba(110, 236, 216\|rgba(110,236,216' *.css *.js 2>/dev/null | grep -v cesium_sdk | grep -v node_modules || true)
if [ -z "$LEGACY" ]; then
  pass "No legacy teal #6EECD8 found"
else
  fail "Legacy teal #6EECD8 still in: $LEGACY"
fi

# Check for hardcoded colors that should use CSS variables
HARDCODED=$(grep -rn '#0E1117\|#141922\|#1a202c' *.css 2>/dev/null | grep -v 'var(' | grep -v '/\*' || true)
if [ -z "$HARDCODED" ]; then
  pass "No hardcoded dark surface colors outside CSS vars"
else
  warn "Hardcoded colors found (should use CSS vars):\n$HARDCODED" | head -5
fi

# ============================================================
section "4. CSS REFERENCES"
# ============================================================

# Check for IDs in CSS that don't exist in HTML/JS
# Skip hex colors (#FFFFFF etc.) and CSS-only selectors
CSS_IDS=$(grep -ohP '#[a-zA-Z][a-zA-Z0-9_-]+' style.css | grep -vP '^#[0-9A-Fa-f]{3,8}$' | sort -u)
MISSING_IDS=0
for id in $CSS_IDS; do
  ID_NAME="${id#\#}"
  # Skip common CSS patterns
  [[ "$ID_NAME" =~ ^(tourMask|tourSpotlight) ]] && continue
  if ! grep -rq "id=\"$ID_NAME\"\|id='$ID_NAME'\|getElementById('$ID_NAME')\|getElementById(\"$ID_NAME\")\|#$ID_NAME" index.html *.js 2>/dev/null; then
    # Check if it's created dynamically
    if ! grep -rq "'$ID_NAME'\|\"$ID_NAME\"" *.js 2>/dev/null; then
      warn "CSS ID #$ID_NAME not found in HTML/JS"
      MISSING_IDS=$((MISSING_IDS+1))
    fi
  fi
done
[ $MISSING_IDS -eq 0 ] && pass "All CSS IDs reference existing elements"

# ============================================================
section "5. KEYBOARD SHORTCUTS"
# ============================================================

# Check for shortcut conflicts
echo "  Shortcut map:"
# Look for single-letter key handlers in keydown listeners
for KEY in g v w h b m t p r c a; do
  HANDLERS=$(grep -rn "=== '$KEY'" *.js 2>/dev/null | grep -i 'key\|\.key' | grep -v cesium_sdk | grep -v '// ' | wc -l)
  FILES=$(grep -rl "=== '$KEY'" *.js 2>/dev/null | grep -v cesium_sdk | xargs -I{} basename {} | sort -u | tr '\n' ', ')
  if [ "$HANDLERS" -gt 2 ]; then
    warn "Key '$KEY' in $HANDLERS handlers: $FILES"
  elif [ "$HANDLERS" -gt 0 ]; then
    pass "Key '$KEY': $HANDLERS handler(s)"
  fi
done

# ============================================================
section "6. ACCESSIBILITY"
# ============================================================

# Check for prefers-reduced-motion
if grep -q 'prefers-reduced-motion' style.css; then
  pass "prefers-reduced-motion media query present"
else
  fail "Missing prefers-reduced-motion support"
fi

# Check for focus-visible
if grep -q 'focus-visible' style.css; then
  pass "focus-visible styles present"
else
  fail "Missing focus-visible styles"
fi

# Check for ARIA labels on interactive elements
BUTTONS_NO_TITLE=$(grep -c '<button.*onclick' index.html 2>/dev/null || echo 0)
BUTTONS_WITH_TITLE=$(grep -c '<button.*title=' index.html 2>/dev/null || echo 0)
if [ "$BUTTONS_WITH_TITLE" -lt "$BUTTONS_NO_TITLE" ]; then
  warn "$((BUTTONS_NO_TITLE - BUTTONS_WITH_TITLE)) buttons without title attribute in index.html"
else
  pass "All buttons have title attributes"
fi

# ============================================================
section "7. PERFORMANCE PATTERNS"
# ============================================================

# Check for transition: all (performance anti-pattern)
ALL_TRANSITIONS=$(grep -c 'transition: all' style.css 2>/dev/null || echo 0)
if [ "$ALL_TRANSITIONS" -gt 5 ]; then
  warn "$ALL_TRANSITIONS instances of 'transition: all' in style.css (should scope to specific properties)"
else
  pass "Minimal use of transition: all ($ALL_TRANSITIONS)"
fi

# Check for layout-triggering animations
LAYOUT_ANIMS=$(grep -c 'animation.*width\|animation.*height\|animation.*top\|animation.*left' style.css 2>/dev/null || echo "0")
LAYOUT_ANIMS=$(echo "$LAYOUT_ANIMS" | tr -d '[:space:]')
if [ "$LAYOUT_ANIMS" -gt 0 ]; then
  warn "$LAYOUT_ANIMS layout-triggering animations found"
else
  pass "No layout-triggering animations"
fi

# ============================================================
section "8. SECURITY"
# ============================================================

# Check for exposed secrets
if grep -rq 'AIzaSy\|sk-\|AKIA\|ghp_\|glpat-' *.js 2>/dev/null; then
  # Exclude Firebase public config (which is intentionally public)
  NON_FIREBASE=$(grep -rn 'AIzaSy\|sk-\|AKIA\|ghp_\|glpat-' *.js 2>/dev/null | grep -v config.js | grep -v auth || true)
  if [ -n "$NON_FIREBASE" ]; then
    fail "Potential secrets found outside config.js"
  else
    pass "API keys only in config.js (expected)"
  fi
else
  pass "No exposed secrets found"
fi

# Check for innerHTML with user input
INNERHTML=$(grep -rn 'innerHTML.*=.*\(input\|value\|text\)' *.js 2>/dev/null | grep -v cesium_sdk | wc -l)
if [ "$INNERHTML" -gt 0 ]; then
  warn "$INNERHTML innerHTML assignments with potential user input (check for XSS)"
fi

# ============================================================
section "9. DEAD CODE"
# ============================================================

# Check for console.log in production (excluding debug/error/warn)
CONSOLE_LOGS=$(grep -rn 'console\.log' *.js 2>/dev/null | grep -v cesium_sdk | grep -v '// ' | wc -l)
if [ "$CONSOLE_LOGS" -gt 50 ]; then
  warn "$CONSOLE_LOGS console.log statements (consider removing for production)"
else
  pass "Console.log count: $CONSOLE_LOGS (acceptable)"
fi

# ============================================================
section "10. ASSET INTEGRITY"
# ============================================================

# Check critical assets exist
for asset in model/Cesium_Man.glb logo/logo_teal_transparent.svg favicon.svg; do
  if [ -f "$asset" ]; then
    pass "$asset exists ($(du -h "$asset" | cut -f1))"
  else
    fail "$asset MISSING"
  fi
done

# ============================================================
section "11. VERSION CONSISTENCY"
# ============================================================

# Extract version from CHANGELOG.md (first ## [x.y.z] line)
CHANGELOG_VER=$(grep -oP '## \[\K[0-9]+\.[0-9]+\.[0-9]+' CHANGELOG.md 2>/dev/null | head -1)
if [ -z "$CHANGELOG_VER" ]; then
  fail "No version found in CHANGELOG.md"
else
  pass "CHANGELOG.md version: $CHANGELOG_VER"
fi

# Check splash-screen.js APP_VERSION
SPLASH_VER=$(grep -oP "APP_VERSION = '[0-9]+\.[0-9]+\.[0-9]+" splash-screen.js 2>/dev/null | grep -oP '[0-9]+\.[0-9]+\.[0-9]+')
if [ "$SPLASH_VER" = "$CHANGELOG_VER" ]; then
  pass "splash-screen.js version matches ($SPLASH_VER)"
else
  fail "splash-screen.js version mismatch: $SPLASH_VER (expected $CHANGELOG_VER)"
fi

# Check about-feedback.js APP_VERSION
ABOUT_VER=$(grep -oP "APP_VERSION = '[0-9]+\.[0-9]+\.[0-9]+" about-feedback.js 2>/dev/null | grep -oP '[0-9]+\.[0-9]+\.[0-9]+')
if [ "$ABOUT_VER" = "$CHANGELOG_VER" ]; then
  pass "about-feedback.js version matches ($ABOUT_VER)"
else
  fail "about-feedback.js version mismatch: $ABOUT_VER (expected $CHANGELOG_VER)"
fi

# Check that README.md mentions key v1.6+ features
for feature in "Walk Mode" "Third-Person" "Demo Mode"; do
  if grep -q "$feature" README.md 2>/dev/null; then
    pass "README.md mentions '$feature'"
  else
    warn "README.md missing '$feature'"
  fi
done

# Check that FEATURES.md is up to date (has Walk Mode section)
if grep -q "Walk Mode" FEATURES.md 2>/dev/null; then
  pass "FEATURES.md includes Walk Mode section"
else
  warn "FEATURES.md missing Walk Mode section"
fi

# FEATURES.md is updated with every release: its footer
# "*Updated YYYY-MM-DD — vX.Y.Z*" must carry the CHANGELOG version
FEATURES_VER=$(grep -oP '^\*Updated [0-9-]+ — v\K[0-9]+\.[0-9]+\.[0-9]+' FEATURES.md 2>/dev/null | tail -1)
if [ "$FEATURES_VER" = "$CHANGELOG_VER" ]; then
  pass "FEATURES.md footer matches ($FEATURES_VER)"
else
  fail "FEATURES.md footer is v${FEATURES_VER:-?} (expected $CHANGELOG_VER) — update FEATURES.md for this release"
fi

# Every local script loaded by index.html must be described in FEATURES.md
# (feature tables or Module Reference)
MISSING_DOCS=""
for js in $(grep -oE 'src="[A-Za-z0-9_./-]+\.js' index.html 2>/dev/null | sed 's/^src="//' | sort -u); do
  grep -qF "$(basename "$js")" FEATURES.md 2>/dev/null || MISSING_DOCS="$MISSING_DOCS $js"
done
if [ -z "$MISSING_DOCS" ]; then
  pass "FEATURES.md describes every script in index.html"
else
  fail "Scripts in index.html missing from FEATURES.md:$MISSING_DOCS"
fi

# Check splash features list includes Walk Mode
if grep -qi "Walk Mode\|Walk.mode\|first.person" splash-screen.js 2>/dev/null; then
  pass "Splash screen lists Walk Mode"
else
  warn "Splash screen missing Walk Mode feature"
fi

# ============================================================
section "12. CACHE BUSTING"
# ============================================================

# Every local script and stylesheet in index.html needs ?v=… (scheme
# ?v=YYYYMMDD), or browsers keep the cached file after a deploy
LOCAL_REFS=$(grep -v '<!--' index.html | grep -oE '<(script|link)[^>]*>' \
  | grep -E '^<script|rel="stylesheet"' \
  | grep -oE '(src|href)="[^"]+"' | sed -E 's/^(src|href)="//; s/"$//' \
  | grep -vE '^(https?:)?//' || true)
LOCAL_COUNT=$(printf '%s\n' "$LOCAL_REFS" | grep -c . || true)
UNVERSIONED=$(printf '%s\n' "$LOCAL_REFS" | grep . | grep -vE '\?(.*&)?v=[^&]+' || true)
if [ -z "$UNVERSIONED" ]; then
  pass "All $LOCAL_COUNT local scripts and stylesheets in index.html carry ?v="
else
  for f in $UNVERSIONED; do
    fail "$f in index.html without ?v= (cache busting, e.g. ?v=$(date +%Y%m%d))"
  done
fi

# ============================================================
section "13. LOAD ORDER"
# ============================================================

# A module must not read, while loading, something that a later <script> in
# index.html defines (tools/depcheck.js, needs acorn: cd tools && npm ci)
if command -v node &>/dev/null; then
  DEPCHECK_OUT=$(node tools/depcheck.js 2>&1) && DEPCHECK_RC=0 || DEPCHECK_RC=$?
  while IFS= read -r line; do
    case "$line" in
      "WARN "*) warn "${line#WARN }" ;;
      "OK "*) [ "$DEPCHECK_RC" -eq 0 ] && pass "Load order: ${line#OK }" ;;
      "SKIP "*) warn "Load order check skipped: ${line#SKIP }" ;;
      "ERROR "*) warn "Load order check: ${line#ERROR }" ;;
    esac
  done <<< "$DEPCHECK_OUT"
else
  warn "Node.js not installed — skipping load order check"
fi

# ============================================================
section "14. ARCHITECTURE PAGE"
# ============================================================

# dev/architecture/data.json (the architecture page) must match the structure
# of the repo: scripts and their order, groups, endpoints, versions. Only a
# warning, the page is refreshed with /architektur-seite
if [ ! -f dev/architecture/build.mjs ]; then
  warn "Architekturseite: dev/architecture/build.mjs fehlt"
elif command -v node &>/dev/null; then
  ARCH_OUT=$(node dev/architecture/build.mjs --check 2>&1) && ARCH_RC=0 || ARCH_RC=$?
  if [ "$ARCH_RC" -eq 0 ]; then
    pass "${ARCH_OUT#OK }"
  else
    while IFS= read -r line; do
      case "$line" in
        "STALE "*) warn "Architekturseite veraltet: /architektur-seite ausführen (${line#STALE })" ;;
        "ERROR "*) warn "Architekturseite: ${line#ERROR }" ;;
        *) [ -n "$line" ] && warn "Architekturseite: $line" ;;
      esac
    done <<< "$ARCH_OUT"
  fi
else
  warn "Node.js not installed — skipping architecture page check"
fi

# ============================================================
# SUMMARY
# ============================================================

echo ""
echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
if [ $ERRORS -gt 0 ]; then
  echo -e "${RED}  RESULT: $ERRORS error(s), $WARNINGS warning(s)${NC}"
  exit 2
elif [ $WARNINGS -gt 0 ]; then
  echo -e "${YELLOW}  RESULT: 0 errors, $WARNINGS warning(s)${NC}"
  exit 1
else
  echo -e "${GREEN}  RESULT: All checks passed!${NC}"
  exit 0
fi
