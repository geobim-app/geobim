<?php
// geoBIM.app — "Test connection" for the Rhino plugin: checks the plugin
// token and tells the plugin what the server accepts. A member's token
// (_members.php, "plugin_tokens") passes too: "account" names the member,
// empty for the owner.
header('Content-Type: application/json');
header('Cache-Control: no-store');
require __DIR__ . '/_owner_auth.php';
require __DIR__ . '/_members.php';
$who = geobim_require_user(['plugin' => true]);

echo json_encode([
    'ok' => true,
    'via' => $who['via'] ?? '',
    'label' => $who['token_label'] ?? null,
    'role' => $who['role'],
    'account' => $who['role'] === 'member' ? $who['label'] : '',
    'formats' => ['ifc'],
    'maxUploadBytes' => 3 * 1024 * 1024 * 1024,
    'replace' => true,
]);
