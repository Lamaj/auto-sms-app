package hippo.school.messenger.server

import android.content.Context
import android.util.Log
import com.google.gson.Gson
import com.google.gson.JsonSyntaxException
import fi.iki.elonen.NanoHTTPD
import hippo.school.messenger.data.AppDatabase
import hippo.school.messenger.data.SmsEntity
import hippo.school.messenger.data.SmsStatus

import kotlinx.coroutines.runBlocking
import java.util.Calendar

/**
 * Embedded HTTP server that receives SMS requests from the web interface.
 * Runs on port 8080 and handles:
 * - POST /sms - Queue a new SMS
 * - GET /status - Server status and stats
 * - GET /logs - Recent SMS logs
 */
class SmsServer(
    private val context: Context,
    port: Int = 8080
) : NanoHTTPD(port) {
    
    companion object {
        private const val TAG = "---- SmsServer"
        const val MIME_JSON = "application/json"
    }
    
    private val gson = Gson()
    private val database by lazy { AppDatabase.getInstance(context) }
    private val smsDao by lazy { database.smsDao() }
    
    override fun serve(session: IHTTPSession): Response {
        val uri = session.uri
        val method = session.method
        
        Log.d(TAG, "Request: $method $uri")

        // Normalize URI (remove trailing slash unless it's just "/")
        val cleanUri = if (uri.length > 1 && uri.endsWith("/")) uri.substring(0, uri.length - 1) else uri
        
        // Add CORS headers to all responses
        return try {
            when {
                // Handle preflight CORS requests
                method == Method.OPTIONS -> {
                    corsResponse(newFixedLengthResponse(""))
                }
                
                // Root path - show welcome/status
                method == Method.GET && cleanUri == "/" -> {
                     handleStatus()
                }
                
                // POST /sms - Queue a new SMS
                method == Method.POST && cleanUri == "/sms" -> {
                    handleSendSms(session)
                }
                
                // GET /sms/{id}/status - Get SMS status by ID
                method == Method.GET && cleanUri.matches(Regex("/sms/\\d+/status")) -> {
                    val id = cleanUri.split("/")[2].toLongOrNull()
                    if (id != null) handleSmsStatus(id) else handleNotFound(uri)
                }
                
                // GET /status - Server status
                method == Method.GET && cleanUri == "/status" -> {
                    handleStatus()
                }
                
                // GET /logs - Recent SMS logs
                method == Method.GET && cleanUri == "/logs" -> {
                    handleLogs()
                }
                
                // POST /logs/delete - Delete logs by IDs
                method == Method.POST && cleanUri == "/logs/delete" -> {
                    handleDeleteLogs(session)
                }
                
                // 404 for unknown routes
                else -> {
                    handleNotFound(uri)
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error handling request", e)
            corsResponse(
                newFixedLengthResponse(
                    Response.Status.INTERNAL_ERROR,
                    MIME_JSON,
                    gson.toJson(mapOf("error" to e.message))
                )
            )
        }
    }
    
    /**
     * Handle POST /sms request
     * Body: {"Mobile": "+923001234567", "Message": "Hello"}
     */
    private fun handleSendSms(session: IHTTPSession): Response {
        // Parse request body
        val contentLength = session.headers["content-length"]?.toIntOrNull() ?: 0
        val buffer = ByteArray(contentLength)
        session.inputStream.read(buffer, 0, contentLength)
        val body = String(buffer)
        
        Log.d(TAG, "SMS Request body: $body")
        
        // Parse JSON
        val request = try {
            gson.fromJson(body, SmsRequest::class.java)
        } catch (e: JsonSyntaxException) {
            return corsResponse(
                newFixedLengthResponse(
                    Response.Status.BAD_REQUEST,
                    MIME_JSON,
                    gson.toJson(mapOf("error" to "Invalid JSON format"))
                )
            )
        }
        
        // Validate phone number
        if (request.Mobile.isNullOrBlank()) {
            return corsResponse(
                newFixedLengthResponse(
                    Response.Status.BAD_REQUEST,
                    MIME_JSON,
                    gson.toJson(mapOf("error" to "Mobile number is required"))
                )
            )
        }
        
        // Validate message
        if (request.Message.isNullOrBlank()) {
            return corsResponse(
                newFixedLengthResponse(
                    Response.Status.BAD_REQUEST,
                    MIME_JSON,
                    gson.toJson(mapOf("error" to "Message is required"))
                )
            )
        }
        
        // Clean phone number (remove spaces, ensure starts with +)
        val cleanMobile = request.Mobile.replace(" ", "").let {
            if (!it.startsWith("+")) "+$it" else it
        }
        
        // Insert into database
        val smsEntity = SmsEntity(
            mobile = cleanMobile,
            message = request.Message,
            status = SmsStatus.PENDING
        )
        
        val id = runBlocking {
            smsDao.insert(smsEntity)
        }
        
        Log.d(TAG, "SMS queued with ID: $id")
        
        return corsResponse(
            newFixedLengthResponse(
                Response.Status.OK,
                MIME_JSON,
                gson.toJson(mapOf(
                    "status" to "queued",
                    "id" to id,
                    "mobile" to cleanMobile
                ))
            )
        )
    }
    
    /**
     * Handle GET /status request
     */
    private fun handleStatus(): Response {
        val todayStart = getTodayStartMillis()
        
        val stats = runBlocking {
            val recent = smsDao.getRecent(1)
            val sim1Count = smsDao.getDailyCountBySim(1, todayStart)
            val sim2Count = smsDao.getDailyCountBySim(2, todayStart)
            
            mapOf(
                "status" to "running",
                "timestamp" to System.currentTimeMillis(),
                "stats" to mapOf(
                    "sim1_today" to sim1Count,
                    "sim2_today" to sim2Count,
                    "total_today" to (sim1Count + sim2Count),
                    "pta_limit" to 700
                )
            )
        }
        
        return corsResponse(
            newFixedLengthResponse(
                Response.Status.OK,
                MIME_JSON,
                gson.toJson(stats)
            )
        )
    }
    
    /**
     * Handle GET /logs request
     */
    private fun handleLogs(): Response {
        val logs = runBlocking {
            smsDao.getRecent(50).map { sms ->
                mapOf(
                    "id" to sms.id,
                    "mobile" to sms.mobile,
                    "message" to sms.message.take(50), // Truncate for preview
                    "status" to sms.status,
                    "simUsed" to sms.simUsed,
                    "error" to sms.errorMessage,
                    "createdAt" to sms.createdAt,
                    "sentAt" to sms.sentAt
                )
            }
        }
        
        return corsResponse(
            newFixedLengthResponse(
                Response.Status.OK,
                MIME_JSON,
                gson.toJson(mapOf("logs" to logs))
            )
        )
    }
    
    /**
     * Handle GET /sms/{id}/status request
     */
    private fun handleSmsStatus(id: Long): Response {
        val sms = runBlocking {
            smsDao.getById(id)
        }
        
        return if (sms != null) {
            corsResponse(
                newFixedLengthResponse(
                    Response.Status.OK,
                    MIME_JSON,
                    gson.toJson(mapOf(
                        "id" to sms.id,
                        "status" to sms.status.lowercase(),
                        "mobile" to sms.mobile,
                        "simUsed" to sms.simUsed,
                        "error" to sms.errorMessage,
                        "sentAt" to sms.sentAt
                    ))
                )
            )
        } else {
            corsResponse(
                newFixedLengthResponse(
                    Response.Status.NOT_FOUND,
                    MIME_JSON,
                    gson.toJson(mapOf("error" to "SMS not found with ID: $id"))
                )
            )
        }
    }
    
    /**
     * Handle POST /logs/delete request
     * Body: {"ids": [1, 2, 3]}
     */
    private fun handleDeleteLogs(session: IHTTPSession): Response {
        // Parse request body
        val contentLength = session.headers["content-length"]?.toIntOrNull() ?: 0
        val buffer = ByteArray(contentLength)
        session.inputStream.read(buffer, 0, contentLength)
        val body = String(buffer)
        
        Log.d(TAG, "Delete logs request body: $body")
        
        // Parse JSON
        val request = try {
            gson.fromJson(body, DeleteLogsRequest::class.java)
        } catch (e: JsonSyntaxException) {
            return corsResponse(
                newFixedLengthResponse(
                    Response.Status.BAD_REQUEST,
                    MIME_JSON,
                    gson.toJson(mapOf("error" to "Invalid JSON format"))
                )
            )
        }
        
        if (request.ids.isNullOrEmpty()) {
            return corsResponse(
                newFixedLengthResponse(
                    Response.Status.BAD_REQUEST,
                    MIME_JSON,
                    gson.toJson(mapOf("error" to "No IDs provided"))
                )
            )
        }
        
        val deletedCount = runBlocking {
            smsDao.deleteByIds(request.ids)
        }
        
        Log.d(TAG, "Deleted $deletedCount log entries")
        
        return corsResponse(
            newFixedLengthResponse(
                Response.Status.OK,
                MIME_JSON,
                gson.toJson(mapOf(
                    "success" to true,
                    "deleted" to deletedCount
                ))
            )
        )
    }
    
    /**
     * Handle 404 Not Found
     */
    private fun handleNotFound(uri: String): Response {
        return corsResponse(
            newFixedLengthResponse(
                Response.Status.NOT_FOUND,
                MIME_JSON,
                gson.toJson(mapOf("error" to "Not found: $uri"))
            )
        )
    }
    
    /**
     * Add CORS headers to response
     */
    private fun corsResponse(response: Response): Response {
        response.addHeader("Access-Control-Allow-Origin", "*")
        response.addHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        response.addHeader("Access-Control-Allow-Headers", "Content-Type")
        return response
    }
    
    /**
     * Get start of today in milliseconds
     */
    private fun getTodayStartMillis(): Long {
        val calendar = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }
        return calendar.timeInMillis
    }
    

}

/**
 * Request body for POST /sms
 */
data class SmsRequest(
    val Mobile: String?,
    val Message: String?
)

/**
 * Request body for POST /logs/delete
 */
data class DeleteLogsRequest(
    val ids: List<Long>?
)
