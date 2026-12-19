<?php
// geoBIM.app — serves model/ files to the owner, a member's model/users/<area>/
// to that member (_members.php) and listed models to guests (model/.htaccess
// routes everything here except the few files public features need). Tilesets load
// many small files, so this stays lean: cookie check, path check, readfile
// with caching headers; tile formats gzip-compressed when the browser accepts it.
require __DIR__ . '/_owner_auth.php';
require __DIR__ . '/_members.php';
require __DIR__ . '/_dev.php';
require __DIR__ . '/_guest_models.php';
require __DIR__ . '/_shares.php';

// Local development: a folder of tilesets instead of model/ (see _dev.php)
$devDir = geobim_dev_model_dir();
$modelDir = $devDir ?: str_replace('\\', '/', realpath(__DIR__ . '/../model'));   // "/" also on Windows (dev)
$rel = $_GET['path'] ?? '';
if ($rel === '' || strpos($rel, "\0") !== false || preg_match('#(^|/)(\.|_staging(/|$))#', $rel)) {
    http_response_code(404);
    exit;
}
// Everyone but the owner: a member their own area, everyone the entries of
// model/guest-models.json and those of share links opened in this browser
// (cookie, see _shares.php)
function geobim_member_may_read($rel) {
    $u = geobim_session_user();
    if (!$u || $u['role'] !== 'member') return false;
    $prefix = GEOBIM_USERS_DIR . '/' . $u['area'] . '/';
    return strncmp($rel, $prefix, strlen($prefix)) === 0;
}
if (!$devDir && !geobim_is_owner() && !geobim_member_may_read($rel)
    && !geobim_guest_may_read($modelDir, $rel) && !geobim_share_may_read($rel)) {
    http_response_code(404);   // don't reveal what exists
    exit;
}
$path = realpath($modelDir . '/' . $rel);
if ($path !== false) $path = str_replace('\\', '/', $path);   // Windows (dev)
if ($path === false || strpos($path, $modelDir . '/') !== 0 || !is_file($path)) {
    http_response_code(404);
    exit;
}
$types = [
    'json' => 'application/json', 'glb' => 'model/gltf-binary', 'gltf' => 'model/gltf+json',
    'bin' => 'application/octet-stream', 'b3dm' => 'application/octet-stream',
    'pnts' => 'application/octet-stream', 'i3dm' => 'application/octet-stream',
    'cmpt' => 'application/octet-stream', 'subtree' => 'application/octet-stream',
    'png' => 'image/png', 'jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'ktx2' => 'image/ktx2',
    'html' => 'text/html; charset=utf-8',
];
$ext = strtolower(pathinfo($path, PATHINFO_EXTENSION));
$mtime = filemtime($path);
$size = filesize($path);
// gzip for the tile formats when the browser takes it: meshopt-compressed GLB
// still halves (meshopt output is made to be followed by gzip), tileset.json
// drops to ~20 %. Level 3: 52 % of a 4.7 MB Manhattan tile at ~80 MB/s, level 6
// only 0.7 points smaller and slower. The gzip copy has its own ETag.
$gzip = $size > 1024
    && in_array($ext, ['json', 'glb', 'gltf', 'bin', 'b3dm', 'pnts', 'i3dm', 'cmpt', 'subtree'], true)
    && preg_match('/\bgzip\b/i', $_SERVER['HTTP_ACCEPT_ENCODING'] ?? '')
    && function_exists('deflate_init') && !ini_get('zlib.output_compression');
$etag = '"' . dechex($mtime) . '-' . dechex($size) . ($gzip ? '-gz' : '') . '"';
header('Content-Type: ' . ($types[$ext] ?? 'application/octet-stream'));
header('Cache-Control: private, no-cache');   // revalidate: saved placements rewrite tileset.json
header('Vary: Accept-Encoding');
header('ETag: ' . $etag);
header('Last-Modified: ' . gmdate('D, d M Y H:i:s', $mtime) . ' GMT');
// If-None-Match may list several tags, weak (W/) or with Apache's -gzip suffix
$match = array_map(function ($t) { return preg_replace(['#^W/#', '#-gzip"$#'], ['', '"'], trim($t)); },
                    explode(',', $_SERVER['HTTP_IF_NONE_MATCH'] ?? ''));
if (in_array($etag, $match, true)) {
    http_response_code(304);
    exit;
}
if (!$gzip) {
    header('Content-Length: ' . $size);
    readfile($path);
    exit;
}
header('Content-Encoding: gzip');
$z = deflate_init(ZLIB_ENCODING_GZIP, ['level' => 3]);
$fh = fopen($path, 'rb');
while (!feof($fh)) {
    echo deflate_add($z, fread($fh, 1 << 20), ZLIB_NO_FLUSH);
}
fclose($fh);
echo deflate_add($z, '', ZLIB_FINISH);
