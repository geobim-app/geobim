<?php
/**
 * Router for the PHP built-in server (local development only, see dev/serve.ps1).
 * php -S ignores .htaccess; this mirrors its rewrites and blocks.
 */

$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);

// Block VCS metadata, Claude Code project files and dotfiles (.htaccess: RewriteRule (^|/)\.(git|svn|hg|env|claude)(/|$))
if (preg_match('#(^|/)\.(git|svn|hg|env|claude)(/|$)#', $path)) {
    http_response_code(403);
    exit;
}

// Short routes (.htaccess: /demo, /wea-shadow, /bridge-inspector, /stage-twin)
$modes = [
    'demo' => 'demo',
    'wea-shadow' => 'wea',
    'bridge-inspector' => 'bridge',
    'stage-twin' => 'stagetwin',
];
$route = trim($path, '/');
if (isset($modes[$route])) {
    $query = $_SERVER['QUERY_STRING'] ?? '';
    header('Location: /index.html?mode=' . $modes[$route] . ($query !== '' ? '&' . $query : ''), true, 302);
    exit;
}

// Share links (.htaccess: /s/<token> → /?share=<token>)
if (preg_match('#^/s/([A-Za-z0-9_-]{22})/?$#', $path, $m)) {
    header('Location: /?share=' . $m[1], true, 302);
    exit;
}

// model/ (model/.htaccess): Cesium_Man.glb, wind/ and sib/ as they are, the
// rest through api/model-file.php — with GEOBIM_DEV_MODEL_DIR from that folder
if (preg_match('#^/model/(.+)$#', $path, $m)
    && !(preg_match('#^(Cesium_Man\.glb|wind/.+|sib/.+)$#', $m[1]) && is_file(__DIR__ . '/../model/' . $m[1]))) {
    $_GET['path'] = rawurldecode($m[1]);
    require __DIR__ . '/../api/model-file.php';
    exit;
}

// Everything else: let the built-in server serve the file or run the PHP script
return false;
