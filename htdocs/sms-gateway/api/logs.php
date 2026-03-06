<?php
/**
 * SMS Gateway - Logs API
 * Handles web-side SMS log storage (independent from Android logs)
 */

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

define('LOGS_FILE', __DIR__ . '/../data/sent_logs.csv');
define('DATA_DIR', __DIR__ . '/../data');

// Ensure data directory exists
if (!file_exists(DATA_DIR)) {
    mkdir(DATA_DIR, 0777, true);
}

/**
 * Read all logs from CSV
 */
function getLogs() {
    $logs = [];
    
    if (file_exists(LOGS_FILE)) {
        $handle = fopen(LOGS_FILE, 'r');
        if ($handle) {
            // Skip header
            $header = fgetcsv($handle);
            
            while (($row = fgetcsv($handle)) !== false) {
                if (count($row) >= 6) {
                    $logs[] = [
                        'id' => $row[0],
                        'mobile' => $row[1],
                        'message' => $row[2],
                        'status' => $row[3],
                        'timestamp' => $row[4],
                        'sim' => $row[5]
                    ];
                }
            }
            fclose($handle);
        }
    }
    
    // Return in reverse order (newest first)
    return array_reverse($logs);
}

/**
 * Get all sent mobile numbers (for skip functionality)
 */
function getSentMobiles() {
    $mobiles = [];
    
    if (file_exists(LOGS_FILE)) {
        $handle = fopen(LOGS_FILE, 'r');
        if ($handle) {
            // Skip header
            fgetcsv($handle);
            
            while (($row = fgetcsv($handle)) !== false) {
                if (count($row) >= 4) {
                    $status = strtolower($row[3]);
                    if ($status === 'sent' || $status === 'delivered') {
                        // Normalize mobile number for comparison
                        $mobile = preg_replace('/[^0-9+]/', '', $row[1]);
                        $mobiles[$mobile] = true;
                    }
                }
            }
            fclose($handle);
        }
    }
    
    return array_keys($mobiles);
}

/**
 * Add a log entry
 */
function addLog($mobile, $message, $status, $sim = null) {
    $isNew = !file_exists(LOGS_FILE);
    
    $handle = fopen(LOGS_FILE, 'a');
    if (!$handle) {
        return false;
    }
    
    // Write header if new file
    if ($isNew) {
        fputcsv($handle, ['id', 'mobile', 'message', 'status', 'timestamp', 'sim']);
    }
    
    $id = uniqid();
    $timestamp = date('Y-m-d H:i:s');
    
    fputcsv($handle, [$id, $mobile, $message, $status, $timestamp, $sim ?? '']);
    fclose($handle);
    
    return $id;
}

/**
 * Delete logs by IDs
 */
function deleteLogs($ids) {
    if (!file_exists(LOGS_FILE)) {
        return 0;
    }
    
    $logs = [];
    $deleted = 0;
    
    // Read all logs
    $handle = fopen(LOGS_FILE, 'r');
    $header = fgetcsv($handle);
    
    while (($row = fgetcsv($handle)) !== false) {
        if (!in_array($row[0], $ids)) {
            $logs[] = $row;
        } else {
            $deleted++;
        }
    }
    fclose($handle);
    
    // Rewrite file
    $handle = fopen(LOGS_FILE, 'w');
    fputcsv($handle, $header);
    foreach ($logs as $log) {
        fputcsv($handle, $log);
    }
    fclose($handle);
    
    return $deleted;
}

/**
 * Clear all logs
 */
function clearLogs() {
    if (file_exists(LOGS_FILE)) {
        unlink(LOGS_FILE);
    }
    return true;
}

// Handle requests
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $action = $_GET['action'] ?? 'list';
    
    if ($action === 'sent_mobiles') {
        // Return list of sent mobile numbers
        echo json_encode([
            'success' => true,
            'mobiles' => getSentMobiles()
        ]);
    } else {
        // Return all logs
        echo json_encode([
            'success' => true,
            'logs' => getLogs()
        ]);
    }
} elseif ($method === 'POST') {
    $input = json_decode(file_get_contents('php://input'), true);
    
    if (!$input) {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Invalid JSON']);
        exit;
    }
    
    $action = $input['action'] ?? 'add';
    
    if ($action === 'add') {
        // Add a log entry
        $mobile = $input['mobile'] ?? '';
        $message = $input['message'] ?? '';
        $status = $input['status'] ?? 'sent';
        $sim = $input['sim'] ?? null;
        
        $id = addLog($mobile, $message, $status, $sim);
        
        if ($id) {
            echo json_encode([
                'success' => true,
                'id' => $id
            ]);
        } else {
            http_response_code(500);
            echo json_encode(['success' => false, 'error' => 'Failed to add log']);
        }
    } elseif ($action === 'delete') {
        // Delete specific logs
        $ids = $input['ids'] ?? [];
        $deleted = deleteLogs($ids);
        
        echo json_encode([
            'success' => true,
            'deleted' => $deleted
        ]);
    } elseif ($action === 'clear') {
        // Clear all logs
        clearLogs();
        echo json_encode(['success' => true]);
    } else {
        http_response_code(400);
        echo json_encode(['success' => false, 'error' => 'Unknown action']);
    }
} else {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed']);
}
