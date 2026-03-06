package hippo.school.messenger.adapter

import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import androidx.core.content.ContextCompat
import androidx.recyclerview.widget.DiffUtil
import androidx.recyclerview.widget.ListAdapter
import androidx.recyclerview.widget.RecyclerView
import hippo.school.messenger.R
import hippo.school.messenger.data.SmsEntity
import hippo.school.messenger.data.SmsStatus
import hippo.school.messenger.databinding.ItemSmsLogBinding
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * RecyclerView adapter for SMS logs with status-based styling.
 */
class SmsLogAdapter : ListAdapter<SmsEntity, SmsLogAdapter.SmsViewHolder>(SmsDiffCallback()) {
    
    private val timeFormat = SimpleDateFormat("hh:mm a", Locale.getDefault())
    
    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): SmsViewHolder {
        val binding = ItemSmsLogBinding.inflate(
            LayoutInflater.from(parent.context), parent, false
        )
        return SmsViewHolder(binding)
    }
    
    override fun onBindViewHolder(holder: SmsViewHolder, position: Int) {
        holder.bind(getItem(position))
    }
    
    inner class SmsViewHolder(
        private val binding: ItemSmsLogBinding
    ) : RecyclerView.ViewHolder(binding.root) {
        
        fun bind(sms: SmsEntity) {
            val context = binding.root.context
            
            // Phone number
            binding.tvPhone.text = sms.mobile
            
            // Timestamp
            binding.tvTime.text = timeFormat.format(Date(sms.createdAt))
            
            // Status badge with color
            binding.tvStatus.text = sms.status
            val statusBg = when (sms.status) {
                SmsStatus.PENDING -> R.drawable.bg_button_pause  // Yellow/Orange
                SmsStatus.SENDING -> R.drawable.bg_button_fetch  // Blue
                SmsStatus.SENT -> R.drawable.bg_button_start     // Green
                SmsStatus.FAILED -> R.drawable.bg_button_stop    // Red
                else -> R.drawable.bg_button_reset               // Grey
            }
            binding.tvStatus.setBackgroundResource(statusBg)
            
            // SIM used badge
            if (sms.simUsed != null) {
                binding.tvSimUsed.visibility = View.VISIBLE
                binding.tvSimUsed.text = "SIM${sms.simUsed}"
            } else {
                binding.tvSimUsed.visibility = View.GONE
            }
            
            // Error message
            if (sms.status == SmsStatus.FAILED && !sms.errorMessage.isNullOrBlank()) {
                binding.tvError.visibility = View.VISIBLE
                binding.tvError.text = sms.errorMessage
            } else {
                binding.tvError.visibility = View.GONE
            }
        }
    }
    
    class SmsDiffCallback : DiffUtil.ItemCallback<SmsEntity>() {
        override fun areItemsTheSame(oldItem: SmsEntity, newItem: SmsEntity): Boolean {
            return oldItem.id == newItem.id
        }
        
        override fun areContentsTheSame(oldItem: SmsEntity, newItem: SmsEntity): Boolean {
            return oldItem == newItem
        }
    }
}
