package hippo.school.messenger.data

import androidx.room.Entity
import androidx.room.PrimaryKey

/**
 * SMS entity stored in Room database for queue management.
 * Tracks status, delivery, and which SIM was used.
 */
@Entity(tableName = "sms_queue")
data class SmsEntity(
    @PrimaryKey(autoGenerate = true)
    val id: Long = 0,
    
    val mobile: String,           // Phone number: "+923001234567"
    val message: String,          // SMS content
    
    // Status: PENDING, SENDING, SENT, FAILED
    val status: String = SmsStatus.PENDING,
    
    // Which SIM was used (1 or 2), null if not yet sent
    val simUsed: Int? = null,
    
    // Error message if failed
    val errorMessage: String? = null,
    
    // Timestamps
    val createdAt: Long = System.currentTimeMillis(),
    val sentAt: Long? = null
)

/**
 * SMS status constants
 */
object SmsStatus {
    const val PENDING = "PENDING"
    const val SENDING = "SENDING"
    const val SENT = "SENT"
    const val FAILED = "FAILED"
}

/**
 * SIM selection modes
 */
object SimMode {
    const val OFF = 0      // Dual SIM mode off, use default
    const val AUTO = 1     // System chooses
    const val SIM_1 = 2    // Always SIM 1
    const val SIM_2 = 3    // Always SIM 2
    const val ALTERNATE = 4 // Alternate between SIM 1 and SIM 2
}
