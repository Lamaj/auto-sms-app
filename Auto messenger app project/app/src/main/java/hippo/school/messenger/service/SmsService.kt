package hippo.school.messenger.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.os.IBinder
import android.telephony.SmsManager
import android.telephony.SubscriptionManager
import android.util.Log
import android.Manifest
import android.content.pm.PackageManager
import android.telephony.TelephonyManager
import androidx.core.app.ActivityCompat
import androidx.core.app.NotificationCompat
import hippo.school.messenger.MainActivity
import hippo.school.messenger.R
import hippo.school.messenger.data.AppDatabase
import hippo.school.messenger.data.SimMode
import hippo.school.messenger.data.SmsEntity
import hippo.school.messenger.data.SmsStatus
import hippo.school.messenger.server.SmsServer
import kotlinx.coroutines.*
import java.util.Calendar

/**
 * Foreground service that processes the SMS queue.
 * - Sends SMS with 2-second delay between each
 * - Supports Dual SIM modes (Auto, SIM1, SIM2, Alternate)
 * - Tracks delivery reports
 * - Warns at 700 SMS per SIM per day
 */
class SmsService : Service() {
    
    companion object {
        private const val TAG = "SmsService"
        private const val CHANNEL_ID = "sms_service_channel"
        private const val NOTIFICATION_ID = 1001
        private const val SMS_DELAY_MS = 2000L // 2 seconds between SMS
        private const val PTA_WARNING_LIMIT = 700
        
        // Actions
        const val ACTION_START = "hippo.school.messenger.START_SERVICE"
        const val ACTION_STOP = "hippo.school.messenger.STOP_SERVICE"
        
        // Broadcast actions for delivery reports
        const val ACTION_SMS_SENT = "hippo.school.messenger.SMS_SENT"
        const val ACTION_SMS_DELIVERED = "hippo.school.messenger.SMS_DELIVERED"
        
        // Extras
        const val EXTRA_SIM_MODE = "sim_mode"
        const val EXTRA_SMS_ID = "sms_id"
    }
    
    private val database by lazy { AppDatabase.getInstance(this) }
    private val smsDao by lazy { database.smsDao() }
    
    private val serviceScope = CoroutineScope(Dispatchers.IO + SupervisorJob())
    private var processingJob: Job? = null
    
    private var simMode = SimMode.OFF
    private var alternateCounter = 0 // For alternate mode
    private var isRunning = false
    
    // HTTP Server
    private var smsServer: SmsServer? = null
    
    // Broadcast receiver for SMS sent/delivered reports
    private val smsResultReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val smsId = intent?.getLongExtra(EXTRA_SMS_ID, -1) ?: return
            if (smsId == -1L) return
            
            when (intent.action) {
                ACTION_SMS_SENT -> {
                    val resultMessage = when (resultCode) {
                        android.app.Activity.RESULT_OK -> null // Success
                        SmsManager.RESULT_ERROR_GENERIC_FAILURE -> "Generic failure (Check Balance/Signal)"
                        SmsManager.RESULT_ERROR_NO_SERVICE -> "No Service (Check SIM/Signal)"
                        SmsManager.RESULT_ERROR_NULL_PDU -> "Null PDU"
                        SmsManager.RESULT_ERROR_RADIO_OFF -> "Radio Off (Airplane Mode?)"
                        else -> "Error Code $resultCode"
                    }
                    
                    serviceScope.launch {
                        val sms = smsDao.getById(smsId) ?: return@launch
                        if (resultMessage == null) {
                            // SMS sent successfully
                            smsDao.update(sms.copy(
                                status = SmsStatus.SENT,
                                sentAt = System.currentTimeMillis()
                            ))
                            Log.d(TAG, "SMS $smsId sent successfully")
                        } else {
                            // SMS failed
                            smsDao.update(sms.copy(
                                status = SmsStatus.FAILED,
                                errorMessage = resultMessage
                            ))
                            Log.e(TAG, "SMS $smsId failed: $resultMessage")
                        }
                    }
                }
            }
        }
    }
    
    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        
        // Register broadcast receiver
        val filter = IntentFilter().apply {
            addAction(ACTION_SMS_SENT)
            addAction(ACTION_SMS_DELIVERED)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            registerReceiver(smsResultReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
        } else {
            registerReceiver(smsResultReceiver, filter)
        }
    }
    
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> {
                simMode = intent.getIntExtra(EXTRA_SIM_MODE, SimMode.OFF)
                startForeground(NOTIFICATION_ID, createNotification("Starting..."))
                
                // Start HTTP Server
                startServer()
                
                startProcessing()
            }
            ACTION_STOP -> {
                stopProcessing()
                stopServer()
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
            }
        }
        return START_STICKY
    }
    
    override fun onBind(intent: Intent?): IBinder? = null
    
    override fun onDestroy() {
        super.onDestroy()
        unregisterReceiver(smsResultReceiver)
        stopServer()
        serviceScope.cancel()
    }
    
    private fun startProcessing() {
        if (isRunning) return
        isRunning = true
        
        processingJob = serviceScope.launch {
            Log.d(TAG, "SMS processing started with mode: $simMode")
            
            while (isActive && isRunning) {
                val nextSms = smsDao.getNextPending()
                
                if (nextSms == null) {
                    // No pending SMS, wait and check again
                    delay(1000)
                    updateNotification("Waiting for SMS...")
                    continue
                }
                
                // Check PTA limit before sending
                val todayStart = getTodayStartMillis()
                val chosenSim = getNextSim(todayStart)
                
                if (chosenSim != null) {
                    val simCount = smsDao.getDailyCountBySim(chosenSim, todayStart)
                    if (simCount >= PTA_WARNING_LIMIT) {
                        Log.w(TAG, "SIM$chosenSim reached PTA limit ($simCount/$PTA_WARNING_LIMIT)")
                        updateNotification("⚠️ SIM$chosenSim limit reached!")
                        // Continue with other SIM if in alternate mode, otherwise pause
                        if (simMode == SimMode.ALTERNATE) {
                            alternateCounter++ // Skip to next SIM
                            continue
                        } else {
                            delay(5000)
                            continue
                        }
                    }
                }
                
                // Mark as sending
                smsDao.update(nextSms.copy(
                    status = SmsStatus.SENDING,
                    simUsed = chosenSim
                ))
                
                updateNotification("Sending to ${nextSms.mobile} via SIM${chosenSim ?: "?"}")
                
                // Send the SMS
                sendSms(nextSms, chosenSim)
                
                // Increment alternate counter
                if (simMode == SimMode.ALTERNATE) {
                    alternateCounter++
                }
                
                // Delay before next SMS
                delay(SMS_DELAY_MS)
            }
        }
    }
    
    private fun stopProcessing() {
        isRunning = false
        processingJob?.cancel()
    }
    
    /**
     * Get next SIM to use based on mode
     */
    private fun getActiveSims(): List<Int> {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
            val subscriptionManager = getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as SubscriptionManager
            val telephonyManager = getSystemService(Context.TELEPHONY_SERVICE) as TelephonyManager
            
            if (ActivityCompat.checkSelfPermission(this, Manifest.permission.READ_PHONE_STATE) == PackageManager.PERMISSION_GRANTED) {
                val activeInfos = subscriptionManager.activeSubscriptionInfoList ?: return emptyList()
                
                // Detailed logging for debugging
                Log.d(TAG, "Found ${activeInfos.size} active subscriptions")
                activeInfos.forEach { info ->
                    Log.d(TAG, "Sub: ID=${info.subscriptionId}, Slot=${info.simSlotIndex}, Carrier=${info.carrierName}")
                }

                return activeInfos
                    .filter { it.simSlotIndex >= 0 }
                    .filter { 
                        // Filter out SIMs with "No service" or empty carrier
                        val carrier = it.carrierName?.toString() ?: ""
                        val hasService = !carrier.contains("No service", ignoreCase = true) && carrier.isNotBlank()
                        if (!hasService) {
                            Log.d(TAG, "Skipping Slot ${it.simSlotIndex} - No service")
                        }
                        hasService
                    }
                    .map { it.simSlotIndex + 1 }
            }
        }
        return emptyList()
    }

    /**
     * Get next SIM to use based on mode (Smart Selection)
     */
    private suspend fun getNextSim(todayStart: Long): Int? {
        val activeSims = getActiveSims()
        
        // If no SIMs detected (or permission missing), return null to let system decide
        if (activeSims.isEmpty()) return null
        
        return when (simMode) {
            SimMode.OFF, SimMode.AUTO -> {
                 // Smartly pick the first active one
                 activeSims.first()
            }
            SimMode.SIM_1 -> {
                if (activeSims.contains(1)) 1
                else if (activeSims.contains(2)) 2 // Smart Fallback
                else activeSims.first()
            }
            SimMode.SIM_2 -> {
                if (activeSims.contains(2)) 2
                else if (activeSims.contains(1)) 1 // Smart Fallback
                else activeSims.first()
            }
            SimMode.ALTERNATE -> {
                // If both active, alternate
                if (activeSims.contains(1) && activeSims.contains(2)) {
                     if (alternateCounter % 2 == 0) 1 else 2
                } else {
                    activeSims.first() // Use whatever is available
                }
            }
            else -> activeSims.first()
        }
    }
    
    /**
     * Send SMS using SmsManager
     */
    private fun sendSms(sms: SmsEntity, simNumber: Int?) {
        try {
            val smsManager = if (simNumber != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP_MR1) {
                // Get subscription ID for the specified SIM
                // Get subscription ID for the specified SIM slot
                val subscriptionManager = getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE) as SubscriptionManager
                val subscriptionInfoList = subscriptionManager.activeSubscriptionInfoList
                
                // Find subscription info where simSlotIndex matches requested SIM (0-based)
                val subInfo = subscriptionInfoList?.find { it.simSlotIndex == (simNumber - 1) }
                
                val subscriptionId = subInfo?.subscriptionId ?: SmsManager.getDefaultSmsSubscriptionId()
                
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    getSystemService(SmsManager::class.java).createForSubscriptionId(subscriptionId)
                } else {
                    @Suppress("DEPRECATION")
                    SmsManager.getSmsManagerForSubscriptionId(subscriptionId)
                }
            } else {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    getSystemService(SmsManager::class.java)
                } else {
                    @Suppress("DEPRECATION")
                    SmsManager.getDefault()
                }
            }
            
            // Create pending intents for delivery reports
            val sentIntent = Intent(ACTION_SMS_SENT).apply {
                putExtra(EXTRA_SMS_ID, sms.id)
                setPackage(packageName)
            }
            val sentPendingIntent = PendingIntent.getBroadcast(
                this, sms.id.toInt(), sentIntent,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
            
            // Handle long messages
            val parts = smsManager.divideMessage(sms.message)
            if (parts.size > 1) {
                val sentIntents = ArrayList<PendingIntent>()
                repeat(parts.size) { sentIntents.add(sentPendingIntent) }
                smsManager.sendMultipartTextMessage(sms.mobile, null, parts, sentIntents, null)
            } else {
                smsManager.sendTextMessage(sms.mobile, null, sms.message, sentPendingIntent, null)
            }
            
            Log.d(TAG, "SMS sent to ${sms.mobile} via SIM$simNumber")
            
        } catch (e: Exception) {
            Log.e(TAG, "Failed to send SMS to ${sms.mobile}", e)
            serviceScope.launch {
                smsDao.update(sms.copy(
                    status = SmsStatus.FAILED,
                    errorMessage = e.message
                ))
            }
        }
    }
    
    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "SMS Service",
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = "Shows SMS sending progress"
            }
            val manager = getSystemService(NotificationManager::class.java)
            manager.createNotificationChannel(channel)
        }
    }
    
    private fun createNotification(content: String): Notification {
        val pendingIntent = PendingIntent.getActivity(
            this, 0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("SMS Gateway")
            .setContentText(content)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .build()
    }
    
    private fun updateNotification(content: String) {
        val manager = getSystemService(NotificationManager::class.java)
        manager.notify(NOTIFICATION_ID, createNotification(content))
    }
    
    private fun getTodayStartMillis(): Long {
        val calendar = Calendar.getInstance().apply {
            set(Calendar.HOUR_OF_DAY, 0)
            set(Calendar.MINUTE, 0)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }
        return calendar.timeInMillis
    }
    
    private fun startServer() {
        try {
            if (smsServer == null) {
                smsServer = SmsServer(this)
                smsServer?.start()
                Log.d(TAG, "HTTP Server started")
            }
        } catch (e: Exception) {
            Log.e(TAG, "Failed to start HTTP server", e)
        }
    }
    
    private fun stopServer() {
        smsServer?.stop()
        smsServer = null
        Log.d(TAG, "HTTP Server stopped")
    }
}
