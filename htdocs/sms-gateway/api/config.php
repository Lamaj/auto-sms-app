<?php
/**
 * SMS Gateway - Configuration API
 * Handles persistent configuration storage
 */

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

define('CONFIG_FILE', __DIR__ . '/../data/config.json');
define('DATA_DIR', __DIR__ . '/../data');

// Ensure data directory exists
if (!file_exists(DATA_DIR)) {
    mkdir(DATA_DIR, 0777, true);
}

/**
 * Get configuration
 */
function getConfig() {
    if (file_exists(CONFIG_FILE)) {
        $content = file_get_contents(CONFIG_FILE);
        return json_decode($content, true) ?: [];
    }
    return [];
}

/**
 * Save configuration
 */
function saveConfig($config) {
    $json = json_encode($config, JSON_PRETTY_PRINT);
    return file_put_contents(CONFIG_FILE, $json) !== false;
}

// Handle requests
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    // Return current configuration
    echo json_encode([
        'success' => true,
        'config' => getConfig()
    ]);
} elseif ($method === 'POST') {
    // Save configuration
    $input = json_decode(file_get_contents('php://input'), true);
    
    if ($input) {
        $currentConfig = getConfig();
        $newConfig = array_merge($currentConfig, $input);
        
        if (saveConfig($newConfig)) {
            echo json_encode([
                'success' => true,
                'message' => 'Configuration saved'
            ]);
        } else {
            http_response_code(500);
            echo json_encode([
                'success' => false,
                'error' => 'Failed to save configuration'
            ]);
        }
    } else {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'error' => 'Invalid JSON input'
        ]);
    }
} else {
    http_response_code(405);
    echo json_encode([
        'success' => false,
        'error' => 'Method not allowed'
    ]);
}
