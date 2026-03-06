package hippo.school.messenger

import android.Manifest
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.AdapterView
import android.widget.ArrayAdapter
import android.widget.Toast
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import androidx.recyclerview.widget.LinearLayoutManager
import hippo.school.messenger.adapter.SmsLogAdapter
import hippo.school.messenger.data.AppDatabase
import hippo.school.messenger.data.SimMode
import hippo.school.messenger.databinding.ActivityMainBinding
import hippo.school.messenger.service.SmsService
import hippo.school.messenger.utility.NetworkUtils
import kotlinx.coroutines.launch
import java.util.Calendar

class MainActivity : AppCompatActivity() {
    
    private val binding by lazy { ActivityMainBinding.inflate(layoutInflater) }
    
    // Server runs in Service now
    private var isServerRunning = false
    
    private val database by lazy { AppDatabase.getInstance(this) }
    private val smsDao by lazy { database.smsDao() }
    
    private val logAdapter = SmsLogAdapter()
    
    // SIM mode settings
    private var isDualSimEnabled = false
    private var selectedSimMode = SimMode.OFF
    
    private val simModeOptions = arrayOf("Auto", "SIM 1", "SIM 2", "Alternate")
    private val simModeValues = arrayOf(SimMode.AUTO, SimMode.SIM_1, SimMode.SIM_2, SimMode.ALTERNATE)
    
    // Permission launcher
    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { permissions ->
        val allGranted = permissions.values.all { it }
        if (allGranted) {
            startServer()
        } else {
            Toast.makeText(this, "SMS permission is required", Toast.LENGTH_LONG).show()
        }
    }
    
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(binding.root)
        setAppearance(true)
        
        setupUI()
        setupRecyclerView()
        observeData()
    }
    
    private fun setupUI() {
        // Server control buttons
        binding.btnStartServer.setOnClickListener {
            checkPermissionsAndStart()
        }
        
        binding.btnStopServer.setOnClickListener {
            stopServer()
        }
        
        // Copy URL button
        binding.btnCopyUrl.setOnClickListener {
            val url = binding.tvServerUrl.text.toString()
            if (url != "Not connected" && url.isNotEmpty()) {
                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                val clip = ClipData.newPlainText("Server URL", url)
                clipboard.setPrimaryClip(clip)
                Toast.makeText(this, "URL copied!", Toast.LENGTH_SHORT).show()
            }
        }
        
        // Dual SIM toggle
        binding.switchDualSim.setOnCheckedChangeListener { _, isChecked ->
            isDualSimEnabled = isChecked
            binding.layoutSimSelection.visibility = if (isChecked) View.VISIBLE else View.GONE
            
            if (!isChecked) {
                selectedSimMode = SimMode.OFF
            } else {
                // Default to Auto when enabled
                selectedSimMode = simModeValues[binding.spinnerSimMode.selectedItemPosition]
            }
        }
        
        // SIM mode spinner
        val adapter = ArrayAdapter(this, android.R.layout.simple_spinner_item, simModeOptions)
        adapter.setDropDownViewResource(android.R.layout.simple_spinner_dropdown_item)
        binding.spinnerSimMode.adapter = adapter
        
        binding.spinnerSimMode.onItemSelectedListener = object : AdapterView.OnItemSelectedListener {
            override fun onItemSelected(parent: AdapterView<*>?, view: View?, position: Int, id: Long) {
                if (isDualSimEnabled) {
                    selectedSimMode = simModeValues[position]
                }
            }
            
            override fun onNothingSelected(parent: AdapterView<*>?) {}
        }
        
        // Clear logs button
        binding.btnClearLogs.setOnClickListener {
            AlertDialog.Builder(this, R.style.WhiteDialogTheme)
                .setTitle("Clear Logs")
                .setMessage("Are you sure you want to clear all SMS logs?")
                .setPositiveButton("Clear") { _, _ ->
                    lifecycleScope.launch {
                        smsDao.clearAll()
                        Toast.makeText(this@MainActivity, "Logs cleared", Toast.LENGTH_SHORT).show()
                    }
                }
                .setNegativeButton("Cancel", null)
                .show()
        }
        
        // Initial server URL
        updateServerUrl()
    }
    
    private fun setupRecyclerView() {
        binding.rvLogs.apply {
            layoutManager = LinearLayoutManager(this@MainActivity)
            adapter = logAdapter
        }
    }
    
    private fun observeData() {
        val todayStart = getTodayStartMillis()
        
        // Observe SMS logs
        smsDao.getAllLive().observe(this) { logs ->
            logAdapter.submitList(logs)
            binding.tvEmptyLogs.visibility = if (logs.isEmpty()) View.VISIBLE else View.GONE
            binding.rvLogs.visibility = if (logs.isEmpty()) View.GONE else View.VISIBLE
        }
        
        // Observe pending count
        smsDao.getPendingCountLive().observe(this) { count ->
            binding.tvPendingCount.text = count.toString()
        }
        
        // Observe SIM 1 daily count
        smsDao.getDailyCountBySimLive(1, todayStart).observe(this) { count ->
            binding.tvSim1Count.text = "$count/700"
            updateWarning(count, null)
        }
        
        // Observe SIM 2 daily count
        smsDao.getDailyCountBySimLive(2, todayStart).observe(this) { count ->
            binding.tvSim2Count.text = "$count/700"
            updateWarning(null, count)
        }
    }
    
    private var sim1Count = 0
    private var sim2Count = 0
    
    private fun updateWarning(sim1: Int?, sim2: Int?) {
        sim1?.let { sim1Count = it }
        sim2?.let { sim2Count = it }
        
        val showWarning = sim1Count >= 650 || sim2Count >= 650
        binding.tvWarning.visibility = if (showWarning) View.VISIBLE else View.GONE
        
        if (showWarning) {
            val warningText = when {
                sim1Count >= 700 -> "⛔ SIM 1 reached PTA limit!"
                sim2Count >= 700 -> "⛔ SIM 2 reached PTA limit!"
                sim1Count >= 650 -> "⚠️ SIM 1 approaching limit (${sim1Count}/700)"
                sim2Count >= 650 -> "⚠️ SIM 2 approaching limit (${sim2Count}/700)"
                else -> ""
            }
            binding.tvWarning.text = warningText
            
            // Change background color based on severity
            val bgColor = if (sim1Count >= 700 || sim2Count >= 700) {
                R.color.error
            } else {
                R.color.warning
            }
            binding.tvWarning.setBackgroundColor(ContextCompat.getColor(this, bgColor))
        }
    }
    
    private fun checkPermissionsAndStart() {
        val permissions = mutableListOf(
            Manifest.permission.SEND_SMS,
            Manifest.permission.READ_PHONE_STATE
        )
        
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            permissions.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        
        val notGranted = permissions.filter {
            ContextCompat.checkSelfPermission(this, it) != PackageManager.PERMISSION_GRANTED
        }
        
        if (notGranted.isNotEmpty()) {
            permissionLauncher.launch(notGranted.toTypedArray())
            return
        }
        
        // Check battery optimizations
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            val powerManager = getSystemService(POWER_SERVICE) as PowerManager
            if (!powerManager.isIgnoringBatteryOptimizations(packageName)) {
                val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:$packageName")
                }
                startActivity(intent)
                // We'll let user grant it and come back. They can click Start again.
                Toast.makeText(this, "Please allow 'Unrestricted' battery usage", Toast.LENGTH_LONG).show()
                return
            }
        }
        
        startServer()
    }
    
    private fun startServer() {
        if (isServerRunning) return
        
        // Check WiFi connection
        if (!NetworkUtils.isWifiConnected(this)) {
            Toast.makeText(this, "Please connect to WiFi", Toast.LENGTH_LONG).show()
            return
        }
        
        // Start SMS Service (which starts HTTP Server)
        try {
            val serviceIntent = Intent(this, SmsService::class.java).apply {
                action = SmsService.ACTION_START
                putExtra(SmsService.EXTRA_SIM_MODE, selectedSimMode)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                startForegroundService(serviceIntent)
            } else {
                startService(serviceIntent)
            }
            
            isServerRunning = true
            
            // Update UI
            updateServerStatus(true)
            updateServerUrl()
            
            Toast.makeText(this, "Server started!", Toast.LENGTH_SHORT).show()
            
        } catch (e: Exception) {
            Toast.makeText(this, "Failed to start server: ${e.message}", Toast.LENGTH_LONG).show()
            e.printStackTrace()
        }
    }
    
    private fun stopServer() {
        if (!isServerRunning) return
        
        // Stop SMS Service (which stops HTTP Server)
        val serviceIntent = Intent(this, SmsService::class.java).apply {
            action = SmsService.ACTION_STOP
        }
        startService(serviceIntent)
        
        isServerRunning = false
        
        // Update UI
        updateServerStatus(false)
        
        Toast.makeText(this, "Server stopped", Toast.LENGTH_SHORT).show()
    }
    
    private fun updateServerStatus(running: Boolean) {
        binding.viewStatusIndicator.setBackgroundResource(
            if (running) R.drawable.circle_indicator_green else R.drawable.circle_indicator_red
        )
        if (running) {
            binding.tvServerStatus.setTextColor(ContextCompat.getColor(this, R.color.green))
            binding.tvServerStatus.text = "Running"
        } else {
            binding.tvServerStatus.setTextColor(ContextCompat.getColor(this, R.color.red))
            binding.tvServerStatus.text = "Stopped"
        }
        binding.btnStartServer.isEnabled = !running
        binding.btnStopServer.isEnabled = running
    }
    
    private fun updateServerUrl() {
        val url = NetworkUtils.getServerUrl(this)
        binding.tvServerUrl.text = url ?: "Not connected to WiFi"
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
    
    private fun setAppearance(isLightBG: Boolean) {
        window.statusBarColor = ContextCompat.getColor(this, R.color.background)

        val windowInsetsController = WindowCompat.getInsetsController(window, window.decorView)
        windowInsetsController.isAppearanceLightStatusBars = isLightBG
        windowInsetsController.isAppearanceLightNavigationBars = isLightBG

        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.main)) { v, insets ->
            val systemBars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(systemBars.left, systemBars.top, systemBars.right, systemBars.bottom)
            insets
        }
        windowInsetsController.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        windowInsetsController.hide(WindowInsetsCompat.Type.navigationBars())
    }
}