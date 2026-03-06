<?php
/**
 * SMS Gateway - Customers API
 * Auto-loads customer CSV from dedicated directory
 */

header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    http_response_code(200);
    exit;
}

// Possible customer file locations (in order of priority)
$possibleFiles = [
    __DIR__ . '/../data/customers.csv',
    __DIR__ . '/../customers.csv',
    __DIR__ . '/../test_customers.csv',
    'C:/Users/PC/Documents/Android Apps/7-Auto Messanger/csv file server/monteviso_unique_customers.csv'
];

/**
 * Find the customer file
 */
function findCustomerFile($possibleFiles) {
    foreach ($possibleFiles as $file) {
        if (file_exists($file)) {
            return $file;
        }
    }
    return null;
}

/**
 * Parse CSV file
 */
function parseCSV($filepath) {
    $customers = [];
    $headers = [];
    
    $handle = fopen($filepath, 'r');
    if (!$handle) {
        return null;
    }
    
    // Read header
    $headerRow = fgetcsv($handle);
    if (!$headerRow) {
        fclose($handle);
        return null;
    }
    
    // Normalize headers
    foreach ($headerRow as $h) {
        $headers[] = strtolower(trim(preg_replace('/\s+/', '_', $h)));
    }
    
    // Read data
    while (($row = fgetcsv($handle)) !== false) {
        if (count($row) >= count($headers)) {
            $customer = [];
            foreach ($headers as $i => $header) {
                $customer[$header] = $row[$i] ?? '';
            }
            
            // Add formatted mobile field
            $mobileKey = null;
            foreach (['mobile', 'phone', 'tel', 'number'] as $key) {
                if (isset($customer[$key])) {
                    $mobileKey = $key;
                    break;
                }
            }
            
            if ($mobileKey) {
                $customer['_mobile'] = formatMobile($customer[$mobileKey]);
            }
            
            $customers[] = $customer;
        }
    }
    
    fclose($handle);
    
    return [
        'headers' => $headers,
        'customers' => $customers,
        'filepath' => $filepath,
        'filename' => basename($filepath)
    ];
}

/**
 * Format mobile number to Pakistani format
 */
function formatMobile($mobile) {
    // Remove non-numeric except +
    $cleaned = preg_replace('/[^0-9+]/', '', $mobile);
    
    // Normalize to +92 format
    if (preg_match('/^92/', $cleaned) && strlen($cleaned) === 12) {
        return '+' . $cleaned;
    } elseif (preg_match('/^0/', $cleaned) && strlen($cleaned) === 11) {
        return '+92' . substr($cleaned, 1);
    } elseif (preg_match('/^3/', $cleaned) && strlen($cleaned) === 10) {
        return '+92' . $cleaned;
    } elseif (preg_match('/^\+92/', $cleaned)) {
        return $cleaned;
    }
    
    return $cleaned;
}

// Handle requests
$method = $_SERVER['REQUEST_METHOD'];

if ($method === 'GET') {
    $file = findCustomerFile($possibleFiles);
    
    if ($file) {
        $data = parseCSV($file);
        
        if ($data) {
            echo json_encode([
                'success' => true,
                'headers' => $data['headers'],
                'customers' => $data['customers'],
                'count' => count($data['customers']),
                'filename' => $data['filename'],
                'filepath' => $data['filepath']
            ]);
        } else {
            http_response_code(500);
            echo json_encode([
                'success' => false,
                'error' => 'Failed to parse CSV file'
            ]);
        }
    } else {
        echo json_encode([
            'success' => false,
            'error' => 'No customer file found',
            'searchedPaths' => $possibleFiles
        ]);
    }
} elseif ($method === 'POST') {
    // Handle file upload
    if (isset($_FILES['file'])) {
        $uploadDir = __DIR__ . '/../data/';
        if (!file_exists($uploadDir)) {
            mkdir($uploadDir, 0777, true);
        }
        
        $targetFile = $uploadDir . 'customers.csv';
        
        if (move_uploaded_file($_FILES['file']['tmp_name'], $targetFile)) {
            $data = parseCSV($targetFile);
            
            if ($data) {
                echo json_encode([
                    'success' => true,
                    'headers' => $data['headers'],
                    'customers' => $data['customers'],
                    'count' => count($data['customers']),
                    'filename' => 'customers.csv'
                ]);
            } else {
                http_response_code(500);
                echo json_encode([
                    'success' => false,
                    'error' => 'Failed to parse uploaded file'
                ]);
            }
        } else {
            http_response_code(500);
            echo json_encode([
                'success' => false,
                'error' => 'Failed to save uploaded file'
            ]);
        }
    } else {
        http_response_code(400);
        echo json_encode([
            'success' => false,
            'error' => 'No file uploaded'
        ]);
    }
} else {
    http_response_code(405);
    echo json_encode(['success' => false, 'error' => 'Method not allowed']);
}
