/**
 * SMS Gateway - Professional Bulk SMS Manager
 * Complete JavaScript Implementation with Persistent State
 * 
 * Features:
 * - Auto-loads customer CSV from dedicated directory
 * - Persistent configuration (survives page refresh/PC restart)
 * - Independent web-side logs (stored in CSV)
 * - Skip Sent Messages functionality
 * - Campaign resume capability
 */

// ============== API ENDPOINTS ==============
const API = {
    config: '/sms-gateway/api/config.php',
    logs: '/sms-gateway/api/logs.php',
    customers: '/sms-gateway/api/customers.php'
};

// ============== STATE MANAGEMENT ==============
const State = {
    // Connection
    serverUrl: '',
    isConnected: false,

    // Data
    customers: [],
    headers: [],
    currentIndex: 0,
    sentMobiles: new Set(), // Set of already sent mobile numbers

    // Campaign
    campaignStatus: 'idle', // idle, running, paused, stopped
    pausedIndex: 0,
    campaignSmsIds: new Set(),
    skipSent: true, // Skip already sent messages

    // Logs (web-side)
    allLogs: [],
    filteredLogs: [],
    selectedLogs: new Set(),
    currentFilter: 'all',
    currentPage: 1,
    perPage: 25,

    // Settings
    dailyLimit: 750,
    retryFailed: false,

    // Stats
    stats: {
        sent: 0,
        pending: 0,
        failed: 0,
        skipped: 0,
        sim1Today: 0,
        sim2Today: 0,
        totalToday: 0
    }
};

// ============== DOM ELEMENTS ==============
const DOM = {
    // Theme
    themeToggle: document.getElementById('themeToggle'),
    themeIcon: document.getElementById('themeIcon'),

    // Connection
    serverIp: document.getElementById('serverIp'),
    btnConnect: document.getElementById('btnConnect'),
    connectionStatus: document.getElementById('connectionStatus'),

    // File Upload
    uploadZone: document.getElementById('uploadZone'),
    fileInput: document.getElementById('fileInput'),
    previewContainer: document.getElementById('previewContainer'),
    previewCount: document.getElementById('previewCount'),
    previewHead: document.getElementById('previewHead'),
    previewBody: document.getElementById('previewBody'),

    // Template
    messageTemplate: document.getElementById('messageTemplate'),
    charCount: document.getElementById('charCount'),
    variablesList: document.getElementById('variablesList'),
    previewText: document.getElementById('previewText'),

    // Schedule & Settings
    startTime: document.getElementById('startTime'),
    endTime: document.getElementById('endTime'),
    dailyLimit: document.getElementById('dailyLimit'),
    retryFailed: document.getElementById('retryFailed'),
    skipSent: document.getElementById('skipSent'),

    // Campaign
    btnStart: document.getElementById('btnStart'),
    btnPause: document.getElementById('btnPause'),
    btnResume: document.getElementById('btnResume'),
    btnStop: document.getElementById('btnStop'),
    campaignStatus: document.getElementById('campaignStatus'),
    statusIndicator: document.getElementById('statusIndicator'),
    statusText: document.getElementById('statusText'),
    currentItem: document.getElementById('currentItem'),
    campaignEta: document.getElementById('campaignEta'),
    progressSection: document.getElementById('progressSection'),
    progressLabel: document.getElementById('progressLabel'),
    progressPercent: document.getElementById('progressPercent'),
    progressFill: document.getElementById('progressFill'),
    statSent: document.getElementById('statSent'),
    statPending: document.getElementById('statPending'),
    statFailed: document.getElementById('statFailed'),
    statSkipped: document.getElementById('statSkipped'),

    // Single SMS
    singleMobile: document.getElementById('singleMobile'),
    singleMessage: document.getElementById('singleMessage'),
    singleCharCount: document.getElementById('singleCharCount'),
    btnSendSingle: document.getElementById('btnSendSingle'),
    singleResponse: document.getElementById('singleResponse'),

    // Logs
    btnRefreshLogs: document.getElementById('btnRefreshLogs'),
    btnClearLogs: document.getElementById('btnClearLogs'),
    selectAll: document.getElementById('selectAll'),
    selectedCount: document.getElementById('selectedCount'),
    btnDeleteSelected: document.getElementById('btnDeleteSelected'),
    logsBody: document.getElementById('logsBody'),
    filterBtns: document.querySelectorAll('.filter-btn'),
    perPageSelect: document.getElementById('perPageSelect'),
    prevPage: document.getElementById('prevPage'),
    nextPage: document.getElementById('nextPage'),
    pageNumbers: document.getElementById('pageNumbers'),
    paginationFrom: document.getElementById('paginationFrom'),
    paginationTo: document.getElementById('paginationTo'),
    paginationTotal: document.getElementById('paginationTotal'),

    // Stats
    statSim1: document.getElementById('statSim1'),
    statSim2: document.getElementById('statSim2'),
    statTotal: document.getElementById('statTotal'),
    statRate: document.getElementById('statRate'),

    // Modal
    confirmModal: document.getElementById('confirmModal'),
    modalIcon: document.getElementById('modalIcon'),
    modalTitle: document.getElementById('modalTitle'),
    modalBody: document.getElementById('modalBody'),
    modalCancel: document.getElementById('modalCancel'),
    modalConfirm: document.getElementById('modalConfirm'),

    // Toast
    toastContainer: document.getElementById('toastContainer'),

    // Audio
    notificationSound: document.getElementById('notificationSound')
};

// ============== PERSISTENCE MANAGER ==============
const PersistenceManager = {
    STORAGE_KEY: 'smsGatewayState',

    async init() {
        // Load from localStorage first (immediate)
        this.loadFromLocalStorage();

        // Then try to load from server (for cross-device sync)
        await this.loadFromServer();

        // Apply loaded state to UI
        this.applyStateToUI();

        // Set up auto-save
        this.setupAutoSave();
    },

    loadFromLocalStorage() {
        try {
            const saved = localStorage.getItem(this.STORAGE_KEY);
            if (saved) {
                const data = JSON.parse(saved);
                this.mergeState(data);
            }
        } catch (e) {
            console.error('Failed to load from localStorage:', e);
        }
    },

    async loadFromServer() {
        try {
            const response = await fetch(API.config);
            const data = await response.json();
            if (data.success && data.config) {
                this.mergeState(data.config);
            }
        } catch (e) {
            console.error('Failed to load from server:', e);
        }
    },

    mergeState(data) {
        if (data.serverUrl) State.serverUrl = data.serverUrl;
        if (data.messageTemplate) {
            // Will be applied to DOM in applyStateToUI
            State._savedTemplate = data.messageTemplate;
        }
        if (data.startTime) State._savedStartTime = data.startTime;
        if (data.endTime) State._savedEndTime = data.endTime;
        if (data.dailyLimit) State.dailyLimit = data.dailyLimit;
        if (data.skipSent !== undefined) State.skipSent = data.skipSent;
        if (data.pausedIndex) State.pausedIndex = data.pausedIndex;
        if (data.campaignStatus && data.campaignStatus !== 'running') {
            State.campaignStatus = data.campaignStatus;
        }
    },

    applyStateToUI() {
        // Server IP
        if (State.serverUrl) {
            const ip = State.serverUrl.replace('http://', '').replace(':8080', '');
            if (DOM.serverIp) DOM.serverIp.value = ip;
        }

        // Message Template
        if (State._savedTemplate && DOM.messageTemplate) {
            DOM.messageTemplate.value = State._savedTemplate;
            TemplateEngine.updateCharCount();
        }

        // Schedule
        if (State._savedStartTime && DOM.startTime) {
            DOM.startTime.value = State._savedStartTime;
        }
        if (State._savedEndTime && DOM.endTime) {
            DOM.endTime.value = State._savedEndTime;
        }

        // Daily Limit
        if (State.dailyLimit && DOM.dailyLimit) {
            DOM.dailyLimit.value = State.dailyLimit;
        }

        // Skip Sent Toggle
        if (DOM.skipSent) {
            DOM.skipSent.checked = State.skipSent;
        }
    },

    setupAutoSave() {
        // Save on important changes
        const saveDebounced = this.debounce(() => this.save(), 1000);

        // Template changes
        if (DOM.messageTemplate) {
            DOM.messageTemplate.addEventListener('input', saveDebounced);
        }

        // Schedule changes
        if (DOM.startTime) DOM.startTime.addEventListener('change', saveDebounced);
        if (DOM.endTime) DOM.endTime.addEventListener('change', saveDebounced);
        if (DOM.dailyLimit) DOM.dailyLimit.addEventListener('change', saveDebounced);
        if (DOM.skipSent) DOM.skipSent.addEventListener('change', saveDebounced);

        // Save before page unload
        window.addEventListener('beforeunload', () => this.save());
    },

    debounce(func, wait) {
        let timeout;
        return function executedFunction(...args) {
            const later = () => {
                clearTimeout(timeout);
                func(...args);
            };
            clearTimeout(timeout);
            timeout = setTimeout(later, wait);
        };
    },

    save() {
        const data = {
            serverUrl: State.serverUrl,
            messageTemplate: DOM.messageTemplate?.value || '',
            startTime: DOM.startTime?.value || '13:00',
            endTime: DOM.endTime?.value || '21:00',
            dailyLimit: State.dailyLimit,
            skipSent: State.skipSent,
            pausedIndex: State.pausedIndex,
            campaignStatus: State.campaignStatus
        };

        // Save to localStorage
        try {
            localStorage.setItem(this.STORAGE_KEY, JSON.stringify(data));
        } catch (e) {
            console.error('Failed to save to localStorage:', e);
        }

        // Save to server (async, don't wait)
        fetch(API.config, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data)
        }).catch(e => console.error('Failed to save to server:', e));
    }
};

// ============== THEME MANAGER ==============
const ThemeManager = {
    init() {
        const savedTheme = localStorage.getItem('smsGatewayTheme') || 'dark';
        this.setTheme(savedTheme);

        if (DOM.themeToggle) {
            DOM.themeToggle.addEventListener('click', () => this.toggle());
        }
    },

    setTheme(theme) {
        document.documentElement.setAttribute('data-theme', theme);
        if (DOM.themeIcon) {
            DOM.themeIcon.textContent = theme === 'dark' ? '🌙' : '☀️';
        }
        localStorage.setItem('smsGatewayTheme', theme);
    },

    toggle() {
        const current = document.documentElement.getAttribute('data-theme');
        const newTheme = current === 'dark' ? 'light' : 'dark';
        this.setTheme(newTheme);
    }
};

// ============== CONNECTION MANAGER ==============
const ConnectionManager = {
    refreshInterval: null,

    init() {
        const savedIp = localStorage.getItem('smsGatewayIp');
        if (savedIp && DOM.serverIp) {
            DOM.serverIp.value = savedIp;
        }

        if (DOM.btnConnect) {
            DOM.btnConnect.addEventListener('click', () => this.connect());
        }
        if (DOM.serverIp) {
            DOM.serverIp.addEventListener('keypress', (e) => {
                if (e.key === 'Enter') this.connect();
            });
        }
    },

    async connect() {
        const ip = DOM.serverIp?.value.trim();
        if (!ip) {
            Toast.show('Please enter server IP address', 'error');
            return;
        }

        let cleanIp = ip.replace(/\/$/, '');
        State.serverUrl = cleanIp.startsWith('http') ? cleanIp : `http://${cleanIp}`;
        if (!State.serverUrl.includes(':')) {
            State.serverUrl += ':8080';
        }

        if (DOM.btnConnect) {
            DOM.btnConnect.disabled = true;
            DOM.btnConnect.innerHTML = '<span>⏳</span> Connecting...';
        }

        try {
            const response = await fetch(`${State.serverUrl}/status`, {
                method: 'GET',
                headers: { 'Accept': 'application/json' }
            });

            if (response.ok) {
                const data = await response.json();
                State.isConnected = true;
                localStorage.setItem('smsGatewayIp', ip);

                this.updateStatus(true);
                this.updateStats(data.stats);
                this.startAutoRefresh();

                // Save state
                PersistenceManager.save();

                Toast.show('Connected to Android device!', 'success');
                this.updateButtonStates();
            } else {
                throw new Error(`Server returned ${response.status}`);
            }
        } catch (error) {
            State.isConnected = false;
            this.updateStatus(false);
            Toast.show(`Connection failed: ${error.message}`, 'error');
        }

        if (DOM.btnConnect) {
            DOM.btnConnect.disabled = false;
            DOM.btnConnect.innerHTML = '<span>🔌</span> Connect';
        }
    },

    updateStatus(connected) {
        if (connected) {
            if (DOM.connectionStatus) {
                DOM.connectionStatus.className = 'status status-connected';
                DOM.connectionStatus.innerHTML = `
                    <span class="status-dot"></span>
                    <span>Connected to ${State.serverUrl}</span>
                `;
            }
        } else {
            if (DOM.connectionStatus) {
                DOM.connectionStatus.className = 'status status-disconnected';
                DOM.connectionStatus.innerHTML = `
                    <span class="status-dot"></span>
                    <span>Disconnected</span>
                `;
            }
        }
    },

    updateStats(stats) {
        if (!stats) return;

        const limit = State.dailyLimit;
        if (DOM.statSim1) DOM.statSim1.textContent = `${stats.sim1_today || 0}/${limit}`;
        if (DOM.statSim2) DOM.statSim2.textContent = `${stats.sim2_today || 0}/${limit}`;
        if (DOM.statTotal) DOM.statTotal.textContent = stats.total_today || 0;

        const total = stats.total_today || 0;
        const failed = stats.failed_today || 0;
        const rate = total > 0 ? Math.round(((total - failed) / total) * 100) : 0;
        if (DOM.statRate) DOM.statRate.textContent = `${rate}%`;

        State.stats.sim1Today = stats.sim1_today || 0;
        State.stats.sim2Today = stats.sim2_today || 0;
        State.stats.totalToday = stats.total_today || 0;
    },

    updateButtonStates() {
        const hasData = State.customers.length > 0;
        const hasTemplate = DOM.messageTemplate?.value.trim().length > 0;

        if (DOM.btnStart) {
            DOM.btnStart.disabled = !State.isConnected || !hasData || !hasTemplate;
        }
    },

    startAutoRefresh() {
        if (this.refreshInterval) {
            clearInterval(this.refreshInterval);
        }

        this.refreshInterval = setInterval(() => {
            if (State.isConnected) {
                this.fetchStatus();
            }
        }, 5000);
    },

    async fetchStatus() {
        try {
            const response = await fetch(`${State.serverUrl}/status`);
            const data = await response.json();
            this.updateStats(data.stats);
        } catch (error) {
            console.error('Status fetch error:', error);
        }
    }
};

// ============== CUSTOMER LOADER ==============
const CustomerLoader = {
    async init() {
        // Set up file upload handlers
        if (DOM.uploadZone) {
            DOM.uploadZone.addEventListener('dragover', (e) => {
                e.preventDefault();
                DOM.uploadZone.classList.add('drag-over');
            });

            DOM.uploadZone.addEventListener('dragleave', () => {
                DOM.uploadZone.classList.remove('drag-over');
            });

            DOM.uploadZone.addEventListener('drop', (e) => {
                e.preventDefault();
                DOM.uploadZone.classList.remove('drag-over');
                const file = e.dataTransfer.files[0];
                if (file) this.uploadFile(file);
            });
        }

        if (DOM.fileInput) {
            DOM.fileInput.addEventListener('change', (e) => {
                const file = e.target.files[0];
                if (file) this.uploadFile(file);
            });
        }

        // Auto-load customers from server
        await this.autoLoad();
    },

    async autoLoad() {
        try {
            const response = await fetch(API.customers);
            const data = await response.json();

            if (data.success && data.customers?.length > 0) {
                State.customers = data.customers;
                State.headers = data.headers;

                this.showPreview(data.headers, data.customers.slice(0, 5));
                TemplateEngine.updateVariables(data.headers);
                ConnectionManager.updateButtonStates();

                Toast.show(`Auto-loaded ${data.count} contacts from ${data.filename}`, 'success');
            }
        } catch (error) {
            console.log('No auto-load file found:', error);
        }
    },

    async uploadFile(file) {
        const formData = new FormData();
        formData.append('file', file);

        try {
            const response = await fetch(API.customers, {
                method: 'POST',
                body: formData
            });

            const data = await response.json();

            if (data.success) {
                State.customers = data.customers;
                State.headers = data.headers;

                this.showPreview(data.headers, data.customers.slice(0, 5));
                TemplateEngine.updateVariables(data.headers);
                ConnectionManager.updateButtonStates();

                Toast.show(`Loaded ${data.count} contacts from ${file.name}`, 'success');
            } else {
                throw new Error(data.error || 'Failed to load file');
            }
        } catch (error) {
            Toast.show(`Error: ${error.message}`, 'error');
        }
    },

    showPreview(headers, data) {
        if (DOM.previewContainer) {
            DOM.previewContainer.classList.remove('hidden');
        }
        if (DOM.previewCount) {
            DOM.previewCount.textContent = `${State.customers.length} contacts`;
        }

        // Header
        if (DOM.previewHead) {
            DOM.previewHead.innerHTML = `
                <tr>
                    ${headers.map(h => `<th>${h}</th>`).join('')}
                </tr>
            `;
        }

        // Body
        if (DOM.previewBody) {
            DOM.previewBody.innerHTML = data.map(row => `
                <tr>
                    ${headers.map(h => {
                const key = h.toLowerCase().replace(/\s+/g, '_');
                return `<td>${row[key] || ''}</td>`;
            }).join('')}
                </tr>
            `).join('');
        }
    }
};

// ============== TEMPLATE ENGINE ==============
const TemplateEngine = {
    variables: [],

    init() {
        if (DOM.messageTemplate) {
            DOM.messageTemplate.addEventListener('input', () => {
                this.updateCharCount();
                this.updatePreview();
                ConnectionManager.updateButtonStates();
            });
        }
    },

    updateVariables(headers) {
        this.variables = headers.map(h => h.toLowerCase().replace(/\s+/g, '_'));

        if (DOM.variablesList) {
            DOM.variablesList.innerHTML = this.variables.map(v => `
                <span class="variable-tag" data-var="${v}">{${v}}</span>
            `).join('');

            // Add click handlers
            DOM.variablesList.querySelectorAll('.variable-tag').forEach(tag => {
                tag.addEventListener('click', () => {
                    this.insertVariable(tag.dataset.var);
                });
            });
        }

        this.updatePreview();
    },

    insertVariable(variable) {
        const textarea = DOM.messageTemplate;
        if (!textarea) return;

        const insert = `{${variable}}`;

        // Focus the textarea first
        textarea.focus();

        // Use document.execCommand for native undo support (Ctrl+Z)
        const success = document.execCommand('insertText', false, insert);

        // Fallback if execCommand fails
        if (!success) {
            const start = textarea.selectionStart;
            const end = textarea.selectionEnd;
            const text = textarea.value;
            textarea.value = text.substring(0, start) + insert + text.substring(end);
            textarea.selectionStart = textarea.selectionEnd = start + insert.length;
        }

        this.updateCharCount();
        this.updatePreview();
        ConnectionManager.updateButtonStates();
    },

    updateCharCount() {
        if (DOM.messageTemplate && DOM.charCount) {
            const length = DOM.messageTemplate.value.length;
            DOM.charCount.textContent = length;
        }
    },

    updatePreview() {
        const template = DOM.messageTemplate?.value;

        if (!template || State.customers.length === 0) {
            if (DOM.previewText) {
                DOM.previewText.textContent = 'Your message preview will appear here...';
            }
            return;
        }

        // Use first customer as sample
        const sample = State.customers[0];
        const message = this.render(template, sample);
        if (DOM.previewText) {
            DOM.previewText.textContent = message;
        }
    },

    render(template, data) {
        let message = template;

        // Replace all variables
        for (const key of Object.keys(data)) {
            const regex = new RegExp(`\\{${key}\\}`, 'gi');
            message = message.replace(regex, data[key] || '');
        }

        // Also handle underscore version for user convenience
        for (const key of Object.keys(data)) {
            const altKey = key.replace(/_/g, '');
            const regex = new RegExp(`\\{${altKey}\\}`, 'gi');
            message = message.replace(regex, data[key] || '');
        }

        return message;
    }
};

// ============== WEB LOGS MANAGER ==============
const WebLogsManager = {
    async init() {
        // Load sent mobiles for skip functionality
        await this.loadSentMobiles();

        // Load logs
        await this.fetch();

        // Set up event listeners
        if (DOM.btnRefreshLogs) {
            DOM.btnRefreshLogs.addEventListener('click', () => this.fetch());
        }

        if (DOM.btnClearLogs) {
            DOM.btnClearLogs.addEventListener('click', () => this.clearAll());
        }

        // Filters
        DOM.filterBtns?.forEach(btn => {
            btn.addEventListener('click', (e) => {
                DOM.filterBtns.forEach(b => b.classList.remove('active'));
                e.target.classList.add('active');
                State.currentFilter = e.target.dataset.filter;
                State.currentPage = 1;
                this.filterAndRender();
            });
        });

        // Select all
        if (DOM.selectAll) {
            DOM.selectAll.addEventListener('click', () => this.toggleSelectAll());
        }

        // Delete selected
        if (DOM.btnDeleteSelected) {
            DOM.btnDeleteSelected.addEventListener('click', () => this.deleteSelected());
        }

        // Pagination
        if (DOM.perPageSelect) {
            DOM.perPageSelect.addEventListener('change', (e) => {
                State.perPage = parseInt(e.target.value);
                State.currentPage = 1;
                this.render();
            });
        }

        if (DOM.prevPage) {
            DOM.prevPage.addEventListener('click', () => {
                if (State.currentPage > 1) {
                    State.currentPage--;
                    this.render();
                }
            });
        }

        if (DOM.nextPage) {
            DOM.nextPage.addEventListener('click', () => {
                const totalPages = Math.ceil(State.filteredLogs.length / State.perPage);
                if (State.currentPage < totalPages) {
                    State.currentPage++;
                    this.render();
                }
            });
        }
    },

    async loadSentMobiles() {
        try {
            const response = await fetch(`${API.logs}?action=sent_mobiles`);
            const data = await response.json();
            if (data.success && data.mobiles) {
                State.sentMobiles = new Set(data.mobiles.map(m => this.normalizeMobile(m)));
            }
        } catch (error) {
            console.error('Failed to load sent mobiles:', error);
        }
    },

    normalizeMobile(mobile) {
        // Normalize for comparison
        let cleaned = String(mobile).replace(/[^0-9]/g, '');
        if (cleaned.startsWith('92') && cleaned.length === 12) {
            return cleaned;
        } else if (cleaned.startsWith('0') && cleaned.length === 11) {
            return '92' + cleaned.slice(1);
        } else if (cleaned.startsWith('3') && cleaned.length === 10) {
            return '92' + cleaned;
        }
        return cleaned;
    },

    isMobileSent(mobile) {
        const normalized = this.normalizeMobile(mobile);
        return State.sentMobiles.has(normalized);
    },

    async addLog(mobile, message, status, sim = null) {
        try {
            const response = await fetch(API.logs, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    action: 'add',
                    mobile,
                    message,
                    status,
                    sim
                })
            });

            const data = await response.json();
            if (data.success) {
                // Add to sent mobiles set
                const normalized = this.normalizeMobile(mobile);
                State.sentMobiles.add(normalized);

                // Refresh logs
                await this.fetch();
            }
            return data.success;
        } catch (error) {
            console.error('Failed to add log:', error);
            return false;
        }
    },

    async fetch() {
        try {
            const response = await fetch(API.logs);
            const data = await response.json();

            State.allLogs = data.logs || [];
            this.filterAndRender(true);
        } catch (error) {
            console.error('Failed to fetch logs:', error);
        }
    },

    filterAndRender(preserveSelection = false) {
        if (State.currentFilter === 'all') {
            State.filteredLogs = State.allLogs;
        } else {
            State.filteredLogs = State.allLogs.filter(log =>
                log.status.toLowerCase() === State.currentFilter
            );
        }

        if (!preserveSelection) {
            State.selectedLogs.clear();
        }
        this.updateSelectedCount();
        this.render();
    },

    render() {
        const start = (State.currentPage - 1) * State.perPage;
        const end = Math.min(start + State.perPage, State.filteredLogs.length);
        const pageLogs = State.filteredLogs.slice(start, end);

        if (!DOM.logsBody) return;

        if (pageLogs.length === 0) {
            DOM.logsBody.innerHTML = `
                <tr class="empty-row">
                    <td colspan="7">No logs found. ${State.currentFilter !== 'all' ? 'Try a different filter.' : ''}</td>
                </tr>
            `;
        } else {
            DOM.logsBody.innerHTML = pageLogs.map(log => {
                const isSelected = State.selectedLogs.has(log.id);
                const statusClass = `badge-${log.status.toLowerCase()}`;
                const time = log.timestamp || '';
                const simBadge = log.sim ? `SIM ${log.sim}` : '-';
                const message = log.message.length > 40 ? log.message.substring(0, 40) + '...' : log.message;

                return `
                    <tr class="${isSelected ? 'selected' : ''}" data-id="${log.id}">
                        <td>
                            <div class="checkbox-wrapper">
                                <div class="custom-checkbox ${isSelected ? 'checked' : ''}" data-id="${log.id}">
                                    <span class="check-icon">✓</span>
                                </div>
                            </div>
                        </td>
                        <td><span class="badge ${statusClass}">${log.status}</span></td>
                        <td>${log.mobile}</td>
                        <td class="message-cell" title="${log.message}">${message}</td>
                        <td>${simBadge}</td>
                        <td>${time}</td>
                        <td>
                            <button class="delete-icon" data-id="${log.id}" title="Delete">🗑️</button>
                        </td>
                    </tr>
                `;
            }).join('');

            // Add event listeners
            DOM.logsBody.querySelectorAll('.custom-checkbox').forEach(checkbox => {
                checkbox.addEventListener('click', (e) => {
                    this.toggleSelect(e.target.closest('.custom-checkbox').dataset.id);
                });
            });

            DOM.logsBody.querySelectorAll('.delete-icon').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    this.deleteOne(e.target.dataset.id);
                });
            });
        }

        this.updatePagination();
        this.updateSelectAllState();
    },

    toggleSelect(id) {
        if (State.selectedLogs.has(id)) {
            State.selectedLogs.delete(id);
        } else {
            State.selectedLogs.add(id);
        }

        this.updateSelectedCount();
        this.render();
    },

    toggleSelectAll() {
        const start = (State.currentPage - 1) * State.perPage;
        const end = Math.min(start + State.perPage, State.filteredLogs.length);
        const pageLogs = State.filteredLogs.slice(start, end);

        const allSelected = pageLogs.every(log => State.selectedLogs.has(log.id));

        if (allSelected) {
            pageLogs.forEach(log => State.selectedLogs.delete(log.id));
        } else {
            pageLogs.forEach(log => State.selectedLogs.add(log.id));
        }

        this.updateSelectedCount();
        this.render();
    },

    updateSelectAllState() {
        const start = (State.currentPage - 1) * State.perPage;
        const end = Math.min(start + State.perPage, State.filteredLogs.length);
        const pageLogs = State.filteredLogs.slice(start, end);

        const allSelected = pageLogs.length > 0 && pageLogs.every(log => State.selectedLogs.has(log.id));

        if (DOM.selectAll) {
            DOM.selectAll.classList.toggle('checked', allSelected);
        }
    },

    updateSelectedCount() {
        const count = State.selectedLogs.size;
        if (DOM.selectedCount) DOM.selectedCount.textContent = `${count} selected`;
        if (DOM.btnDeleteSelected) DOM.btnDeleteSelected.disabled = count === 0;
    },

    deleteOne(id) {
        Modal.show({
            icon: '🗑️',
            iconClass: 'danger',
            title: 'Delete Log',
            body: 'Are you sure you want to delete this log entry?',
            confirmText: 'Delete',
            confirmClass: 'btn-danger',
            onConfirm: async () => {
                await this.executeDelete([id]);
            }
        });
    },

    deleteSelected() {
        const count = State.selectedLogs.size;

        Modal.show({
            icon: '🗑️',
            iconClass: 'danger',
            title: 'Delete Logs',
            body: `Are you sure you want to delete ${count} log(s)? This cannot be undone.`,
            confirmText: 'Delete All',
            confirmClass: 'btn-danger',
            onConfirm: async () => {
                await this.executeDelete(Array.from(State.selectedLogs));
            }
        });
    },

    async executeDelete(ids) {
        try {
            const response = await fetch(API.logs, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ action: 'delete', ids })
            });

            const data = await response.json();
            if (data.success) {
                State.selectedLogs.clear();
                await this.fetch();
                Toast.show(`Deleted ${data.deleted} log(s)`, 'success');
            } else {
                throw new Error('Delete failed');
            }
        } catch (error) {
            Toast.show('Failed to delete logs', 'error');
        }
    },

    clearAll() {
        Modal.show({
            icon: '⚠️',
            iconClass: 'warning',
            title: 'Clear All Logs',
            body: 'Are you sure you want to delete ALL logs? This cannot be undone and will reset the "sent" tracking.',
            confirmText: 'Clear All',
            confirmClass: 'btn-danger',
            onConfirm: async () => {
                try {
                    await fetch(API.logs, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ action: 'clear' })
                    });

                    State.sentMobiles.clear();
                    await this.fetch();
                    Toast.show('All logs cleared', 'success');
                } catch (error) {
                    Toast.show('Failed to clear logs', 'error');
                }
            }
        });
    },

    updatePagination() {
        const total = State.filteredLogs.length;
        const totalPages = Math.ceil(total / State.perPage);
        const start = Math.min((State.currentPage - 1) * State.perPage + 1, total);
        const end = Math.min(State.currentPage * State.perPage, total);

        if (DOM.paginationFrom) DOM.paginationFrom.textContent = total > 0 ? start : 0;
        if (DOM.paginationTo) DOM.paginationTo.textContent = end;
        if (DOM.paginationTotal) DOM.paginationTotal.textContent = total;

        if (DOM.prevPage) DOM.prevPage.disabled = State.currentPage <= 1;
        if (DOM.nextPage) DOM.nextPage.disabled = State.currentPage >= totalPages;

        // Page numbers
        if (DOM.pageNumbers) {
            let pages = '';
            const maxPages = 5;
            let startPage = Math.max(1, State.currentPage - 2);
            let endPage = Math.min(totalPages, startPage + maxPages - 1);

            if (endPage - startPage < maxPages - 1) {
                startPage = Math.max(1, endPage - maxPages + 1);
            }

            for (let i = startPage; i <= endPage; i++) {
                pages += `<button class="page-btn ${i === State.currentPage ? 'active' : ''}" data-page="${i}">${i}</button>`;
            }

            DOM.pageNumbers.innerHTML = pages;

            DOM.pageNumbers.querySelectorAll('.page-btn').forEach(btn => {
                btn.addEventListener('click', (e) => {
                    State.currentPage = parseInt(e.target.dataset.page);
                    this.render();
                });
            });
        }
    }
};

// ============== CAMPAIGN MANAGER ==============
const CampaignManager = {
    init() {
        if (DOM.btnStart) DOM.btnStart.addEventListener('click', () => this.start());
        if (DOM.btnPause) DOM.btnPause.addEventListener('click', () => this.pause());
        if (DOM.btnResume) DOM.btnResume.addEventListener('click', () => this.resume());
        if (DOM.btnStop) DOM.btnStop.addEventListener('click', () => this.stop());

        // Settings
        if (DOM.dailyLimit) {
            DOM.dailyLimit.addEventListener('change', (e) => {
                State.dailyLimit = parseInt(e.target.value) || 750;
            });
        }

        if (DOM.retryFailed) {
            DOM.retryFailed.addEventListener('change', (e) => {
                State.retryFailed = e.target.value === 'yes';
            });
        }

        if (DOM.skipSent) {
            DOM.skipSent.addEventListener('change', (e) => {
                State.skipSent = e.target.checked;
                PersistenceManager.save();
            });
        }
    },

    start() {
        if (!this.isWithinSchedule()) {
            const startTime = DOM.startTime?.value || '13:00';
            const endTime = DOM.endTime?.value || '21:00';
            Toast.show(`Campaign can only run between ${this.formatTime(startTime)} and ${this.formatTime(endTime)}`, 'warning');
            return;
        }

        // Count how many will be skipped
        let toSend = 0;
        let toSkip = 0;

        if (State.skipSent) {
            State.customers.forEach(c => {
                const mobile = c._mobile || c.mobile;
                if (WebLogsManager.isMobileSent(mobile)) {
                    toSkip++;
                } else {
                    toSend++;
                }
            });
        } else {
            toSend = State.customers.length;
        }

        Modal.show({
            icon: '🚀',
            iconClass: 'info',
            title: 'Start Campaign',
            body: `Ready to send ${toSend} messages${toSkip > 0 ? ` (${toSkip} already sent will be skipped)` : ''}?`,
            confirmText: 'Start',
            confirmClass: 'btn-success',
            onConfirm: () => this.executeStart()
        });
    },

    executeStart() {
        State.campaignStatus = 'running';
        State.currentIndex = 0;
        State.stats.sent = 0;
        State.stats.pending = 0;
        State.stats.failed = 0;
        State.stats.skipped = 0;
        State.campaignSmsIds.clear();

        this.updateUI();
        this.processQueue();
    },

    pause() {
        State.campaignStatus = 'paused';
        State.pausedIndex = State.currentIndex;
        PersistenceManager.save();
        this.updateUI();
        Toast.show('Campaign paused. Progress saved.', 'warning');
    },

    resume() {
        if (!this.isWithinSchedule()) {
            const startTime = DOM.startTime?.value || '13:00';
            const endTime = DOM.endTime?.value || '21:00';
            Toast.show(`Campaign can only run between ${this.formatTime(startTime)} and ${this.formatTime(endTime)}`, 'warning');
            return;
        }

        State.campaignStatus = 'running';
        State.currentIndex = State.pausedIndex;
        this.updateUI();
        this.processQueue();
        Toast.show(`Resuming from contact ${State.currentIndex + 1}`, 'success');
    },

    stop() {
        Modal.show({
            icon: '⚠️',
            iconClass: 'warning',
            title: 'Stop Campaign',
            body: 'Are you sure you want to stop the campaign? Progress will be saved.',
            confirmText: 'Stop',
            confirmClass: 'btn-danger',
            onConfirm: () => {
                State.campaignStatus = 'stopped';
                State.pausedIndex = State.currentIndex;
                PersistenceManager.save();
                this.updateUI();
                Toast.show('Campaign stopped. Progress saved.', 'warning');
            }
        });
    },

    async processQueue() {
        while (State.campaignStatus === 'running' && State.currentIndex < State.customers.length) {
            // Check schedule
            if (!this.isWithinSchedule()) {
                this.pause();
                Toast.show('Outside scheduled hours. Campaign paused.', 'warning');
                break;
            }

            // Check daily limit
            if (State.stats.sim1Today >= State.dailyLimit && State.stats.sim2Today >= State.dailyLimit) {
                this.pause();
                Toast.show('Daily SMS limit reached. Campaign paused.', 'warning');
                break;
            }

            const customer = State.customers[State.currentIndex];
            const template = DOM.messageTemplate?.value || '';
            const message = TemplateEngine.render(template, customer);
            const mobile = customer._mobile || customer.mobile;

            // Check if should skip
            if (State.skipSent && WebLogsManager.isMobileSent(mobile)) {
                State.stats.skipped++;
                State.currentIndex++;
                this.updateProgress();
                continue;
            }

            // Update current item display
            if (DOM.currentItem) {
                DOM.currentItem.textContent = `Sending to: ${mobile}`;
            }

            try {
                const result = await this.sendAndWait(mobile, message);

                if (result.status === 'sent' || result.status === 'delivered') {
                    State.stats.sent++;
                    // Log to web-side logs
                    await WebLogsManager.addLog(mobile, message, result.status, result.simUsed);
                } else if (result.status === 'failed') {
                    State.stats.failed++;
                    await WebLogsManager.addLog(mobile, message, 'failed');

                    if (State.retryFailed) {
                        // Retry once
                        const retryResult = await this.sendAndWait(mobile, message);
                        if (retryResult.status === 'sent' || retryResult.status === 'delivered') {
                            State.stats.sent++;
                            State.stats.failed--;
                            await WebLogsManager.addLog(mobile, message, retryResult.status, retryResult.simUsed);
                        }
                    }
                } else if (result.status === 'pending') {
                    // Status unknown after timeout - log as pending for review
                    State.stats.pending++;
                    await WebLogsManager.addLog(mobile, message, 'pending');
                }
            } catch (error) {
                console.error('Send error:', error);
                State.stats.failed++;
                await WebLogsManager.addLog(mobile, message, 'failed');
            }

            State.currentIndex++;
            this.updateProgress();

            // Small delay between sends
            await this.delay(500);
        }

        if (State.currentIndex >= State.customers.length && State.campaignStatus === 'running') {
            this.complete();
        }
    },

    async sendAndWait(mobile, message) {
        // Send SMS
        const response = await fetch(`${State.serverUrl}/sms`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ Mobile: mobile, Message: message })
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.error || 'Failed to send SMS');
        }

        const smsId = data.id;
        State.campaignSmsIds.add(smsId);
        State.stats.pending++;
        this.updateProgress();

        // Poll for status
        const startTime = Date.now();
        const timeout = 60000; // 60 seconds
        const pollInterval = 2000; // 2 seconds

        while (Date.now() - startTime < timeout) {
            await this.delay(pollInterval);

            try {
                const statusResponse = await fetch(`${State.serverUrl}/sms/${smsId}/status`);
                const statusData = await statusResponse.json();

                if (statusData.status === 'sent' || statusData.status === 'delivered') {
                    State.stats.pending--;
                    return statusData;
                } else if (statusData.status === 'failed') {
                    State.stats.pending--;
                    return statusData;
                }
                // Still pending, continue polling
            } catch (error) {
                console.error('Status poll error:', error);
            }
        }

        // Timeout - return pending status (don't optimistically assume sent)
        State.stats.pending--;
        return { status: 'pending' };
    },

    complete() {
        State.campaignStatus = 'idle';
        State.pausedIndex = 0;
        PersistenceManager.save();
        this.updateUI();

        // Play notification sound
        this.playNotification();

        Toast.show(`Campaign complete! Sent: ${State.stats.sent}, Failed: ${State.stats.failed}, Skipped: ${State.stats.skipped}`, 'success');
    },

    playNotification() {
        try {
            const audioContext = new (window.AudioContext || window.webkitAudioContext)();
            const oscillator = audioContext.createOscillator();
            const gainNode = audioContext.createGain();

            oscillator.connect(gainNode);
            gainNode.connect(audioContext.destination);

            oscillator.frequency.value = 800;
            oscillator.type = 'sine';
            gainNode.gain.value = 0.3;

            oscillator.start();

            setTimeout(() => { oscillator.frequency.value = 1000; }, 150);
            setTimeout(() => { oscillator.frequency.value = 1200; }, 300);
            setTimeout(() => { oscillator.stop(); }, 450);
        } catch (e) {
            console.log('Audio notification not supported');
        }
    },

    updateUI() {
        const status = State.campaignStatus;

        // Button visibility
        if (DOM.btnStart) DOM.btnStart.classList.toggle('hidden', status === 'running' || status === 'paused');
        if (DOM.btnPause) DOM.btnPause.classList.toggle('hidden', status !== 'running');
        if (DOM.btnResume) DOM.btnResume.classList.toggle('hidden', status !== 'paused');
        if (DOM.btnStop) DOM.btnStop.classList.toggle('hidden', status !== 'running' && status !== 'paused');

        // Status display
        if (DOM.campaignStatus) DOM.campaignStatus.classList.toggle('hidden', status === 'idle');
        if (DOM.progressSection) DOM.progressSection.classList.toggle('hidden', status === 'idle');

        // Status indicator
        if (DOM.statusIndicator) {
            DOM.statusIndicator.className = 'campaign-status-indicator ' + status;
        }
        if (DOM.statusText) {
            DOM.statusText.textContent = status.charAt(0).toUpperCase() + status.slice(1);
        }
    },

    updateProgress() {
        const current = State.currentIndex;
        const total = State.customers.length;
        const percent = total > 0 ? Math.min(100, Math.round((current / total) * 100)) : 0;

        if (DOM.progressLabel) DOM.progressLabel.textContent = `${current} of ${total}`;
        if (DOM.progressPercent) DOM.progressPercent.textContent = `${percent}%`;
        if (DOM.progressFill) DOM.progressFill.style.width = `${Math.min(100, percent)}%`;

        if (DOM.statSent) DOM.statSent.textContent = State.stats.sent;
        if (DOM.statPending) DOM.statPending.textContent = State.stats.pending;
        if (DOM.statFailed) DOM.statFailed.textContent = State.stats.failed;
        if (DOM.statSkipped) DOM.statSkipped.textContent = State.stats.skipped;

        // ETA calculation
        if (current > 0 && DOM.campaignEta) {
            const remaining = total - current;
            const avgTimePerItem = 3; // seconds
            const etaSeconds = remaining * avgTimePerItem;
            DOM.campaignEta.textContent = `ETA: ${this.formatDuration(etaSeconds)}`;
        }
    },

    isWithinSchedule() {
        const now = new Date();
        const currentTime = now.getHours() * 60 + now.getMinutes();

        const startTimeStr = DOM.startTime?.value || '13:00';
        const endTimeStr = DOM.endTime?.value || '21:00';

        const [startHour, startMin] = startTimeStr.split(':').map(Number);
        const [endHour, endMin] = endTimeStr.split(':').map(Number);

        const startTime = startHour * 60 + startMin;
        const endTime = endHour * 60 + endMin;

        return currentTime >= startTime && currentTime <= endTime;
    },

    formatTime(time) {
        const [hour, min] = time.split(':');
        const h = parseInt(hour);
        const ampm = h >= 12 ? 'PM' : 'AM';
        const h12 = h % 12 || 12;
        return `${h12}:${min} ${ampm}`;
    },

    formatDuration(seconds) {
        if (seconds < 60) return `${seconds}s`;
        if (seconds < 3600) return `${Math.round(seconds / 60)}m`;
        const hours = Math.floor(seconds / 3600);
        const mins = Math.round((seconds % 3600) / 60);
        return `${hours}h ${mins}m`;
    },

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
};

// ============== SINGLE SMS ==============
const SingleSMS = {
    init() {
        if (DOM.singleMessage) {
            DOM.singleMessage.addEventListener('input', () => {
                if (DOM.singleCharCount) {
                    DOM.singleCharCount.textContent = DOM.singleMessage.value.length;
                }
            });
        }

        if (DOM.btnSendSingle) {
            DOM.btnSendSingle.addEventListener('click', () => this.send());
        }
    },

    async send() {
        if (!State.isConnected) {
            Toast.show('Please connect to server first', 'error');
            return;
        }

        const mobile = DOM.singleMobile?.value.trim();
        const message = DOM.singleMessage?.value.trim();

        if (!mobile) {
            Toast.show('Please enter mobile number', 'error');
            return;
        }

        if (!message) {
            Toast.show('Please enter message', 'error');
            return;
        }

        if (DOM.btnSendSingle) {
            DOM.btnSendSingle.disabled = true;
            DOM.btnSendSingle.innerHTML = '<span>⏳</span> Sending...';
        }

        try {
            const response = await fetch(`${State.serverUrl}/sms`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ Mobile: mobile, Message: message })
            });

            const data = await response.json();

            if (response.ok) {
                const smsId = data.id;

                if (DOM.singleResponse) {
                    DOM.singleResponse.className = 'response info';
                    DOM.singleResponse.innerHTML = `<span>⏳</span> SMS queued (ID: ${smsId}). Waiting for status...`;
                    DOM.singleResponse.classList.remove('hidden');
                }

                // Poll for actual status from Android (up to 30 seconds)
                const result = await this.pollForStatus(smsId);

                if (result.status === 'sent' || result.status === 'delivered') {
                    if (DOM.singleResponse) {
                        DOM.singleResponse.className = 'response success';
                        DOM.singleResponse.innerHTML = `<span>✅</span> SMS ${result.status}! ID: ${smsId}${result.simUsed ? ` via SIM ${result.simUsed}` : ''}`;
                    }
                    // Log to web-side logs with actual status
                    await WebLogsManager.addLog(mobile, message, result.status, result.simUsed);
                } else if (result.status === 'failed') {
                    if (DOM.singleResponse) {
                        DOM.singleResponse.className = 'response error';
                        DOM.singleResponse.innerHTML = `<span>❌</span> SMS failed! ${result.error || 'Check device logs for details.'}`;
                    }
                    // Log as failed
                    await WebLogsManager.addLog(mobile, message, 'failed');
                } else {
                    // Pending/timeout - still unknown, log as pending
                    if (DOM.singleResponse) {
                        DOM.singleResponse.className = 'response warning';
                        DOM.singleResponse.innerHTML = `<span>⚠️</span> SMS status unknown (timeout). ID: ${smsId}`;
                    }
                    await WebLogsManager.addLog(mobile, message, 'pending');
                }

                if (DOM.singleMobile) DOM.singleMobile.value = '';
                if (DOM.singleMessage) DOM.singleMessage.value = '';
                if (DOM.singleCharCount) DOM.singleCharCount.textContent = '0';
            } else {
                throw new Error(data.error || 'Failed to send');
            }
        } catch (error) {
            if (DOM.singleResponse) {
                DOM.singleResponse.className = 'response error';
                DOM.singleResponse.innerHTML = `<span>❌</span> ${error.message}`;
                DOM.singleResponse.classList.remove('hidden');
            }
        }

        if (DOM.btnSendSingle) {
            DOM.btnSendSingle.disabled = false;
            DOM.btnSendSingle.innerHTML = '<span>📤</span> Send SMS';
        }

        setTimeout(() => {
            if (DOM.singleResponse) {
                DOM.singleResponse.classList.add('hidden');
            }
        }, 8000);
    },

    /**
     * Poll Android for SMS status
     * @param {number} smsId - The SMS ID to check
     * @returns {Promise<{status: string, simUsed?: number, error?: string}>}
     */
    async pollForStatus(smsId) {
        const timeout = 30000; // 30 seconds
        const pollInterval = 2000; // 2 seconds
        const startTime = Date.now();

        while (Date.now() - startTime < timeout) {
            await this.delay(pollInterval);

            try {
                const statusResponse = await fetch(`${State.serverUrl}/sms/${smsId}/status`);
                const statusData = await statusResponse.json();

                if (statusData.status === 'sent' || statusData.status === 'delivered') {
                    return statusData;
                } else if (statusData.status === 'failed') {
                    return statusData;
                }
                // Still pending, continue polling
            } catch (error) {
                console.error('Status poll error:', error);
            }
        }

        // Timeout - return pending status
        return { status: 'pending' };
    },

    delay(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
};

// ============== MODAL ==============
const Modal = {
    callback: null,

    init() {
        if (DOM.modalCancel) {
            DOM.modalCancel.addEventListener('click', () => this.hide());
        }
        if (DOM.modalConfirm) {
            DOM.modalConfirm.addEventListener('click', () => {
                if (this.callback) {
                    this.callback();
                }
                this.hide();
            });
        }

        if (DOM.confirmModal) {
            DOM.confirmModal.addEventListener('click', (e) => {
                if (e.target === DOM.confirmModal) {
                    this.hide();
                }
            });
        }
    },

    show(options) {
        if (DOM.modalIcon) {
            DOM.modalIcon.textContent = options.icon || '⚠️';
            DOM.modalIcon.className = `modal-icon ${options.iconClass || 'warning'}`;
        }
        if (DOM.modalTitle) DOM.modalTitle.textContent = options.title || 'Confirm';
        if (DOM.modalBody) DOM.modalBody.textContent = options.body || 'Are you sure?';
        if (DOM.modalConfirm) {
            DOM.modalConfirm.textContent = options.confirmText || 'Confirm';
            DOM.modalConfirm.className = `btn ${options.confirmClass || 'btn-primary'}`;
        }

        this.callback = options.onConfirm;
        if (DOM.confirmModal) DOM.confirmModal.classList.add('show');
    },

    hide() {
        if (DOM.confirmModal) DOM.confirmModal.classList.remove('show');
        this.callback = null;
    }
};

// ============== TOAST ==============
const Toast = {
    show(message, type = 'info') {
        const toast = document.createElement('div');
        toast.className = `toast ${type}`;

        const icons = {
            success: '✅',
            error: '❌',
            warning: '⚠️',
            info: 'ℹ️'
        };

        toast.innerHTML = `
            <span class="toast-icon">${icons[type] || icons.info}</span>
            <span class="toast-message">${message}</span>
            <button class="toast-close">×</button>
        `;

        toast.querySelector('.toast-close').addEventListener('click', () => {
            toast.remove();
        });

        if (DOM.toastContainer) {
            DOM.toastContainer.appendChild(toast);
        }

        setTimeout(() => {
            toast.style.animation = 'slideIn 0.3s ease reverse';
            setTimeout(() => toast.remove(), 300);
        }, 5000);
    }
};

// ============== INITIALIZATION ==============
document.addEventListener('DOMContentLoaded', async () => {
    // Initialize theme first
    ThemeManager.init();

    // Initialize persistence
    await PersistenceManager.init();

    // Initialize components
    ConnectionManager.init();
    await CustomerLoader.init();
    TemplateEngine.init();
    CampaignManager.init();
    SingleSMS.init();
    await WebLogsManager.init();
    Modal.init();

    // Set default template if none saved
    if (!DOM.messageTemplate?.value) {
        DOM.messageTemplate.value = `Dear {name},
Monte Viso is back! You ordered {total_orders} times from us.
Order now: monteviso.pk
Call: 0300-1234567
We miss you!`;
    }

    TemplateEngine.updateCharCount();
    TemplateEngine.updatePreview();

    console.log('SMS Gateway initialized with persistent state');
});
