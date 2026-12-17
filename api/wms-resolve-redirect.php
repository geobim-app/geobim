<?php
/**
 * geobim.app — WMS Redirect Resolver
 *
 * Some OGC WMS servers declare a GetMap/GetFeatureInfo endpoint in their
 * GetCapabilities response that 30x-redirects to a different path (server
 * migration, e.g. RLP geoportal: /dCE/services/... -> /inspire/services/...).
 * Browsers require the intermediate redirect response itself to carry
 * Access-Control-Allow-Origin for a cross-origin fetch/XHR to follow it —
 * many of these servers only set CORS headers on the final response, so
 * the whole request chain gets blocked client-side before it ever succeeds.
 *
 * This endpoint resolves such a redirect server-side (no browser CORS
 * involved) and returns only the resolved base URL — never any tile/image
 * payload — so the frontend can talk to the real endpoint directly from
 * then on. HEAD-only, one call per discovered WMS layer.
 *
 * SSRF guard: the target URL is user input (any WMS layer added in the
 * Layers panel). Every hop — the initial URL and each redirect target — is
 * resolved, rejected unless all its addresses are public, and cURL is
 * pinned to the checked address (CURLOPT_RESOLVE) so it cannot resolve the
 * name a second time to something else. cURL never follows redirects
 * itself. Errors are generic: cURL's own messages would tell a caller
 * whether a port is open.
 *
 * Query params:
 *   url — the http(s) GetMap/GetFeatureInfo base URL to resolve
 */

header('Content-Type: application/json');

const WMS_RESOLVE_MAX_HOPS = 5;

function wms_resolve_fail($status, $message) {
    http_response_code($status);
    echo json_encode(['error' => $message]);
    exit;
}

// True only for globally routable addresses. IPv4-mapped/compatible IPv6
// (::ffff:127.0.0.1) is checked as the IPv4 address it carries.
function wms_resolve_ip_is_public($ip) {
    $bin = @inet_pton($ip);
    if ($bin === false) return false;
    if (strlen($bin) === 16) {
        $prefix = substr($bin, 0, 12);
        if ($prefix === str_repeat("\0", 10) . "\xff\xff" || $prefix === str_repeat("\0", 12)) {
            $ip = inet_ntop(substr($bin, 12));
        }
    }
    $flags = FILTER_FLAG_NO_PRIV_RANGE | FILTER_FLAG_NO_RES_RANGE;
    if (defined('FILTER_FLAG_GLOBAL_RANGE')) $flags |= FILTER_FLAG_GLOBAL_RANGE;
    return filter_var($ip, FILTER_VALIDATE_IP, $flags) !== false;
}

// Parses and checks one hop. Returns [url, host, port, pinnedIp] or ends
// the request with an error.
function wms_resolve_check_hop($url) {
    if (!preg_match('#^https?://#i', $url)) {
        wms_resolve_fail(400, 'Missing or invalid url parameter');
    }
    $parts = parse_url($url);
    if (!$parts || empty($parts['host'])) {
        wms_resolve_fail(400, 'Could not parse url');
    }
    $scheme = strtolower($parts['scheme']);
    $host = $parts['host'];
    $bareHost = trim($host, '[]');
    $port = isset($parts['port']) ? (int)$parts['port'] : ($scheme === 'https' ? 443 : 80);

    $ips = [];
    if (filter_var($bareHost, FILTER_VALIDATE_IP)) {
        $ips[] = $bareHost;
    } else {
        $records = @dns_get_record($bareHost, DNS_A | DNS_AAAA);
        if ($records) {
            foreach ($records as $r) {
                if (!empty($r['ip'])) $ips[] = $r['ip'];
                if (!empty($r['ipv6'])) $ips[] = $r['ipv6'];
            }
        }
    }
    if (empty($ips)) {
        wms_resolve_fail(400, 'Could not resolve host');
    }
    foreach ($ips as $ip) {
        if (!wms_resolve_ip_is_public($ip)) {
            wms_resolve_fail(403, 'Target host not allowed');
        }
    }
    // Prefer IPv4 for the pin; IPv6 goes in brackets for CURLOPT_RESOLVE.
    $pin = $ips[0];
    foreach ($ips as $ip) {
        if (filter_var($ip, FILTER_VALIDATE_IP, FILTER_FLAG_IPV4)) { $pin = $ip; break; }
    }
    return [$url, $bareHost, $port, $pin];
}

$url = isset($_GET['url']) ? trim($_GET['url']) : '';
if ($url === '') {
    wms_resolve_fail(400, 'Missing or invalid url parameter');
}

// Strip any query string — we only need the redirect target of the base
// path, WMS query params don't affect where a path-migration redirect goes.
[$url, $host] = wms_resolve_check_hop($url);
$parts = parse_url($url);
$url = $parts['scheme'] . '://' . $parts['host'] .
    (isset($parts['port']) ? ':' . $parts['port'] : '') .
    ($parts['path'] ?? '/');

for ($hop = 0; ; $hop++) {
    [$url, $host, $port, $pin] = wms_resolve_check_hop($url);

    $ch = curl_init($url);
    $opts = [
        CURLOPT_NOBODY => true,        // HEAD request — no tile/image payload
        CURLOPT_FOLLOWLOCATION => false,
        CURLOPT_TIMEOUT => 8,
        CURLOPT_CONNECTTIMEOUT => 5,
        CURLOPT_SSL_VERIFYPEER => true,
        CURLOPT_USERAGENT => 'geobim.app WMS redirect resolver',
        CURLOPT_PROTOCOLS => CURLPROTO_HTTP | CURLPROTO_HTTPS,
        CURLOPT_NOPROXY => '*',
    ];
    if (!filter_var($host, FILTER_VALIDATE_IP)) {
        $opts[CURLOPT_RESOLVE] = [$host . ':' . $port . ':' . (strpos($pin, ':') !== false ? '[' . $pin . ']' : $pin)];
    }
    curl_setopt_array($ch, $opts);
    $ok = curl_exec($ch);
    $status = (int)curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $next = (string)curl_getinfo($ch, CURLINFO_REDIRECT_URL);
    $primaryIp = (string)curl_getinfo($ch, CURLINFO_PRIMARY_IP);

    if ($ok === false || $status === 0) {
        wms_resolve_fail(502, 'Request failed');
    }
    // Belt and braces: the address cURL actually connected to must be public.
    if ($primaryIp !== '' && !wms_resolve_ip_is_public($primaryIp)) {
        wms_resolve_fail(403, 'Target host not allowed');
    }
    if ($status >= 300 && $status < 400 && $next !== '') {
        if ($hop >= WMS_RESOLVE_MAX_HOPS) {
            wms_resolve_fail(502, 'Too many redirects');
        }
        $url = $next;   // checked at the top of the next iteration
        continue;
    }
    break;
}

// Strip query string from the resolved URL too — callers append their own.
$resolvedBase = strtok($url, '?');

echo json_encode(['resolvedUrl' => $resolvedBase]);
