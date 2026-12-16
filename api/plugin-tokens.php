<?php
// geoBIM.app — manage Rhino plugin tokens (Account panel, plugin-tokens.js).
//
//   GET                         → {tokens: [{id, label, prefix, created, lastUsed, revoked, by}]}
//   POST {label}                → {token, id, ...} — the token is shown only here, once
//   POST {action: "revoke", id} → {ok: true}
//
// The owner, and members with "plugin_tokens": true in members.json
// (_members.php), via session cookie or Firebase ID token — never with a
// plugin token itself, so a leaked token can't mint new ones. A token acts for
// the account that created it: a member's uploads land in the member's area.
// Members see and revoke their own tokens; the owner sees and revokes all
// ("by" names the member, empty for the owner's own).
header('Content-Type: application/json');
header('Cache-Control: no-store');
require __DIR__ . '/_owner_auth.php';
require __DIR__ . '/_members.php';
require __DIR__ . '/_plugin_tokens.php';

function fail($message, $code = 400) {
    http_response_code($code);
    echo json_encode(['error' => $message]);
    exit;
}

$user = geobim_require_user();   // no plugin tokens here
if (!geobim_plugin_tokens_allowed($user)) fail('Plugin tokens are not enabled for this account', 403);
$email = strtolower($user['email']);
$isOwner = $user['role'] === 'owner';

// Email of the account a record belongs to (tokens from before member tokens: the owner's)
function token_account($r) {
    $by = strtolower((string)($r['createdBy'] ?? ''));
    return $by !== '' ? $by : GEOBIM_OWNER_EMAILS[0];
}

// Is this record the caller's to see and revoke?
$visible = function ($r) use ($email, $isOwner) {
    return $isOwner || token_account($r) === $email;
};

$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $members = geobim_members();
    $tokens = [];
    foreach (geobim_plugin_tokens_load() as $r) {
        if (!empty($r['revoked']) || !$visible($r)) continue;
        $acct = token_account($r);
        $by = (!$isOwner || in_array($acct, GEOBIM_OWNER_EMAILS, true)) ? '' : ($members[$acct]['label'] ?? $acct);
        $tokens[] = geobim_plugin_token_public($r) + ['by' => $by];
    }
    echo json_encode(['tokens' => $tokens]);
    exit;
}

if ($method !== 'POST') fail('GET or POST only', 405);

$body = json_decode(file_get_contents('php://input') ?: '{}', true);
if (!is_array($body)) fail('Invalid JSON');

try {
    if (($body['action'] ?? '') === 'revoke') {
        $id = (string)($body['id'] ?? '');
        if (!preg_match('/^[a-f0-9]{16}$/', $id)) fail('Invalid token id');
        $ok = geobim_plugin_tokens_update(function (&$list) use ($id, $visible) {
            foreach ($list as &$r) {
                if (($r['id'] ?? '') === $id && empty($r['revoked']) && $visible($r)) { $r['revoked'] = gmdate('c'); return true; }
            }
            return false;
        });
        if (!$ok) fail('Unknown token', 404);
        echo json_encode(['ok' => true]);
        exit;
    }

    $label = trim(preg_replace('/[\x00-\x1f]+/', ' ', (string)($body['label'] ?? '')));
    if ($label === '') $label = 'Rhino plugin';
    $label = mb_substr($label, 0, 60);
    $token = geobim_plugin_token_new();
    $rec = [
        'id' => bin2hex(random_bytes(8)),
        'label' => $label,
        'hash' => hash('sha256', $token),
        'prefix' => substr($token, 0, 8),
        'created' => gmdate('c'),
        'createdBy' => $email,
        'lastUsed' => null,
        'revoked' => null,
    ];
    // At most GEOBIM_PLUGIN_TOKEN_MAX active tokens per account
    geobim_plugin_tokens_update(function (&$list) use ($rec, $email) {
        $active = array_filter($list, function ($r) use ($email) {
            return empty($r['revoked']) && token_account($r) === $email;
        });
        if (count($active) >= GEOBIM_PLUGIN_TOKEN_MAX) {
            throw new RuntimeException('At most ' . GEOBIM_PLUGIN_TOKEN_MAX . ' tokens — revoke one first');
        }
        $list[] = $rec;
    });
    echo json_encode(array_merge(geobim_plugin_token_public($rec), ['token' => $token, 'by' => '']));
} catch (RuntimeException $e) {
    fail($e->getMessage(), 409);
}
