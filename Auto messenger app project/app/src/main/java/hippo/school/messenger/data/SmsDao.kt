package hippo.school.messenger.data

import androidx.lifecycle.LiveData
import androidx.room.*

/**
 * Data Access Object for SMS operations.
 * Provides all database queries for the SMS queue.
 */
@Dao
interface SmsDao {
    
    /**
     * Insert a new SMS into the queue
     */
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insert(sms: SmsEntity): Long
    
    /**
     * Update an existing SMS record
     */
    @Update
    suspend fun update(sms: SmsEntity)
    
    /**
     * Delete an SMS record
     */
    @Delete
    suspend fun delete(sms: SmsEntity)
    
    /**
     * Get all SMS records, ordered by newest first (for UI logs)
     */
    @Query("SELECT * FROM sms_queue ORDER BY createdAt DESC")
    fun getAllLive(): LiveData<List<SmsEntity>>
    
    /**
     * Get all SMS records as a regular list (for API response)
     */
    @Query("SELECT * FROM sms_queue ORDER BY createdAt DESC LIMIT :limit")
    suspend fun getRecent(limit: Int = 100): List<SmsEntity>
    
    /**
     * Get pending SMS for processing (FIFO order)
     */
    @Query("SELECT * FROM sms_queue WHERE status = 'PENDING' ORDER BY createdAt ASC LIMIT 1")
    suspend fun getNextPending(): SmsEntity?
    
    /**
     * Get count of pending SMS
     */
    @Query("SELECT COUNT(*) FROM sms_queue WHERE status = 'PENDING'")
    fun getPendingCountLive(): LiveData<Int>
    
    /**
     * Get count of SMS sent today (for PTA limit tracking)
     * Uses start of today in milliseconds
     */
    @Query("SELECT COUNT(*) FROM sms_queue WHERE status = 'SENT' AND sentAt >= :todayStart")
    fun getDailyCountLive(todayStart: Long): LiveData<Int>
    
    /**
     * Get count of SMS sent today by specific SIM
     */
    @Query("SELECT COUNT(*) FROM sms_queue WHERE status = 'SENT' AND simUsed = :simNumber AND sentAt >= :todayStart")
    fun getDailyCountBySimLive(simNumber: Int, todayStart: Long): LiveData<Int>
    
    /**
     * Get SMS sent today by SIM (for stats)
     */
    @Query("SELECT COUNT(*) FROM sms_queue WHERE status = 'SENT' AND simUsed = :simNumber AND sentAt >= :todayStart")
    suspend fun getDailyCountBySim(simNumber: Int, todayStart: Long): Int
    
    /**
     * Get total sent count
     */
    @Query("SELECT COUNT(*) FROM sms_queue WHERE status = 'SENT'")
    fun getSentCountLive(): LiveData<Int>
    
    /**
     * Get total failed count
     */
    @Query("SELECT COUNT(*) FROM sms_queue WHERE status = 'FAILED'")
    fun getFailedCountLive(): LiveData<Int>
    
    /**
     * Clear all SMS records (reset)
     */
    @Query("DELETE FROM sms_queue")
    suspend fun clearAll()
    
    /**
     * Delete multiple SMS records by IDs
     */
    @Query("DELETE FROM sms_queue WHERE id IN (:ids)")
    suspend fun deleteByIds(ids: List<Long>): Int
    
    /**
     * Get SMS by ID
     */
    @Query("SELECT * FROM sms_queue WHERE id = :id")
    suspend fun getById(id: Long): SmsEntity?
}
