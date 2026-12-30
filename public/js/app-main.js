const { createApp, ref, reactive, computed, onMounted, watch, nextTick } = Vue;

createApp({
  components: { DivisionWorkspace: window.DivisionWorkspace },
  setup() {
    // ── Authentication & Role-Based Access Control (RBAC) ──
    const authRole = computed(() => (window.sjaAuth && window.sjaAuth.currentRole.value) || 'viewer');
    const authUser = computed(() => (window.sjaAuth && window.sjaAuth.state.user) || { full_name: 'Tamu / Auditor', role: 'viewer' });
    const authIsLoggedIn = computed(() => (window.sjaAuth && window.sjaAuth.isAuthenticated.value) || false);
    const isAdmin = computed(() => authRole.value === 'admin');
    const isProduksi = computed(() => authRole.value === 'produksi');
    const isPa = computed(() => authRole.value === 'pa');
    const isQc = computed(() => authRole.value === 'qc');
    const isViewer = computed(() => authRole.value === 'viewer');
    const ROLE_DASHBOARD_AREA = { produksi: 'Produksi', qc: 'QC', pa: 'PA', rmw: 'RMW', fgw: 'FGW' };
    const userDashboardArea = computed(() => (isAdmin.value ? 'all' : (ROLE_DASHBOARD_AREA[authRole.value] || '')));

    // ── High-Performance Interactive Tactile Tools ──
    const copiedToast = ref('');
    const scannerModule = window.useDataScanner ? window.useDataScanner({ copiedToast, allowedDivision: userDashboardArea }) : {};
    const syncAlertModule = window.useSyncAlerts
      ? window.useSyncAlerts({
        authIsLoggedIn,
        isAdmin,
        copiedToast,
        onAfterRetry: async () => {
          await refreshAllCounts();
          if (scannerModule.loadScannerResults) await scannerModule.loadScannerResults({ silent: true }).catch(() => {});
        },
      })
      : {};
    function copyToClipboard(text, label) {
      if (!text) return;
      navigator.clipboard.writeText(String(text)).then(() => {
        copiedToast.value = label ? `${label}: ${text}` : String(text);
        setTimeout(() => { copiedToast.value = ''; }, 1800);
      }).catch(() => {});
    }

    const portalRevealed = ref(false);
    const loginModalOpen = ref(false);
    const userMenuOpen = ref(false);
    const loginForm = reactive({
      username: '',
      password: '',
    });
    const loginLoading = ref(false);
    const loginError = ref('');
    const loginState = ref('idle'); // 'idle' | 'loading' | 'success'

    // ── Audit Trail Log (NIST SSDF v1.1 / SJA-PRAS - Khusus Admin) ──
    const isAuditLogModalOpen = ref(false);
    const auditLogs = ref([]);
    const auditLogsLoading = ref(false);
    let auditLogPollTimer = null;

    function formatLogTime(isoStr) {
      if (!isoStr) return '-';
      try {
        const d = new Date(isoStr);
        if (isNaN(d.getTime())) return String(isoStr);
        return d.toLocaleString('id-ID', {
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false
        });
      } catch {
        return String(isoStr);
      }
    }

    async function fetchAuditLogs(silent = false) {
      if (!isAdmin.value) return;
      if (!silent) auditLogsLoading.value = true;
      try {
        const res = await fetch('/api/audit-logs?limit=50', {
          headers: { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) }
        });
        const data = await res.json();
        if (data.success && Array.isArray(data.logs)) {
          auditLogs.value = data.logs;
        } else {
          if (!silent) auditLogs.value = [];
        }
      } catch (err) {
        console.error('[AuditLogs] Fetch error:', err);
      } finally {
        if (!silent) auditLogsLoading.value = false;
      }
    }

    function openAuditLogModal() {
      if (!isAdmin.value) return;
      isAuditLogModalOpen.value = true;
      fetchAuditLogs(false);
      if (auditLogPollTimer) clearInterval(auditLogPollTimer);
      auditLogPollTimer = setInterval(() => {
        if (isAuditLogModalOpen.value && isAdmin.value) {
          if (typeof document !== 'undefined' && document.hidden) return;
          fetchAuditLogs(true);
        } else {
          clearInterval(auditLogPollTimer);
          auditLogPollTimer = null;
        }
      }, 2500);
    }

    function closeAuditLogModal() {
      isAuditLogModalOpen.value = false;
      if (auditLogPollTimer) {
        clearInterval(auditLogPollTimer);
        auditLogPollTimer = null;
      }
    }

    watch(isAuditLogModalOpen, (isOpen) => {
      if (!isOpen && auditLogPollTimer) {
        clearInterval(auditLogPollTimer);
        auditLogPollTimer = null;
      }
    });

    const isBackupModalOpen = ref(false);
    const backupList = ref([]);
    const backupHasRecent = ref(false);
    const backupLoading = ref(false);
    const backupCreating = ref(false);
    const backupMessage = ref('');
    const backupError = ref('');
    const restoreTarget = ref(null);
    const restoreConfirmText = ref('');
    const restoreInProgress = ref(false);

    const isUsersModalOpen = ref(false);
    const usersTab = ref('list');
    const usersList = ref([]);
    const usersLoading = ref(false);
    const userCreateLoading = ref(false);
    const userFormShowPass = ref(false);
    const userMsg = ref('');
    const userErr = ref('');
    const userForm = reactive({ username: '', full_name: '', role: 'produksi', job_level: '', department: '', password: '' });
    const usersSearch = ref('');
    const usersStatusFilter = ref('all');
    const usersRoleFilter = ref('all');
    const USER_GROUP_DEFS = [
      { key: 'admin', label: 'Admin' },
      { key: 'manager_all', label: 'Manager' },
      { key: 'produksi', label: 'Produksi' },
      { key: 'qc', label: 'QC' },
      { key: 'pa', label: 'PA' },
      { key: 'fgw', label: 'FGW' },
      { key: 'rmw', label: 'RMW' },
      { key: 'viewer', label: 'Viewer' },
    ];
    function getUserGroupKey(u) {
      if (u?.job_level === 'manager') return 'manager_all';
      return u?.role || 'viewer';
    }
    function getUserLevelRank(u) {
      if (u?.job_level === 'manager') return 0;
      if (u?.job_level === 'spv') return 1;
      if (u?.job_level === 'staff') return 2;
      return 3;
    }
    const assignRowId = ref(null);
    const resetPassUser = ref(null);
    const resetPassValue = ref('');
    const resetPassShow = ref(false);
    const resetPassLoading = ref(false);
    const deleteConfirmUser = ref(null);
    const deleteLoading = ref(false);
    const filteredUsersList = computed(() => {
      const q = (usersSearch.value || '').trim().toLowerCase();
      return (usersList.value || []).filter((u) => {
        if (usersStatusFilter.value === 'active' && !u.is_active) return false;
        if (usersStatusFilter.value === 'inactive' && u.is_active) return false;
        if (!q) return true;
        return [u.full_name, u.username, u.role, u.job_level, u.department]
          .some((v) => String(v || '').toLowerCase().includes(q));
      });
    });
    const usersRoleTabs = computed(() => {
      const counts = {};
      (usersList.value || []).forEach((u) => {
        const k = getUserGroupKey(u);
        counts[k] = (counts[k] || 0) + 1;
      });
      const tabs = [{ key: 'all', label: 'Semua', count: (usersList.value || []).length }];
      USER_GROUP_DEFS.forEach((g) => {
        const count = counts[g.key] || 0;
        if (g.key === 'viewer' && count === 0 && usersRoleFilter.value !== 'viewer') return;
        tabs.push({ key: g.key, label: g.label, count });
      });
      return tabs;
    });
    const groupedUsersList = computed(() => {
      const buckets = {};
      filteredUsersList.value.forEach((u) => {
        const k = getUserGroupKey(u);
        if (usersRoleFilter.value !== 'all' && k !== usersRoleFilter.value) return;
        if (!buckets[k]) buckets[k] = [];
        buckets[k].push(u);
      });
      return USER_GROUP_DEFS
        .filter((g) => buckets[g.key]?.length)
        .map((g) => ({
          key: g.key,
          label: g.label,
          users: [...buckets[g.key]].sort((a, b) => {
            const rankDiff = getUserLevelRank(a) - getUserLevelRank(b);
            if (rankDiff !== 0) return rankDiff;
            return String(a.full_name || a.username || '').localeCompare(String(b.full_name || b.username || ''), 'id');
          }),
        }));
    });

    async function fetchBackups() {
      if (!isAdmin.value) return;
      backupLoading.value = true;
      backupError.value = '';
      try {
        const res = await fetch('/api/backup', {
          headers: { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) }
        });
        const data = await res.json();
        if (data.success) {
          backupList.value = data.backups || [];
          backupHasRecent.value = Boolean(data.hasRecentBackup);
        } else {
          backupError.value = data.error || 'Gagal memuat daftar backup.';
        }
      } catch (err) {
        backupError.value = 'Gagal menghubungi server backup.';
      } finally {
        backupLoading.value = false;
      }
    }

    function openBackupModal() {
      if (!isAdmin.value) return;
      selectSettingItem('backup');
    }

    function closeBackupModal() {
      if (activeTab.value === 'backup') activeTab.value = 'dashboard';
    }

    async function createManualBackup() {
      if (!isAdmin.value || backupCreating.value) return;
      backupCreating.value = true;
      backupMessage.value = '';
      backupError.value = '';
      try {
        const res = await fetch('/api/backup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) },
          body: JSON.stringify({ reason: 'Manual backup via Profile Menu' }),
        });
        const data = await res.json();
        if (data.success) {
          backupMessage.value = data.message || 'Backup berhasil dibuat.';
          await fetchBackups();
        } else {
          backupError.value = data.error || data.message || 'Gagal membuat backup.';
        }
      } catch (err) {
        backupError.value = 'Gagal membuat backup database.';
      } finally {
        backupCreating.value = false;
      }
    }

    async function downloadBackupFile(filename) {
      if (!isAdmin.value || !filename) return;
      try {
        const res = await fetch(`/api/backup/download/${encodeURIComponent(filename)}`, {
          headers: { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) }
        });
        if (!res.ok) throw new Error('Gagal mengunduh file backup.');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      } catch (err) {
        backupError.value = err.message || 'Gagal mengunduh file backup.';
      }
    }

    function requestRestoreFromList(filename) {
      backupMessage.value = '';
      backupError.value = '';
      restoreConfirmText.value = '';
      restoreTarget.value = { type: 'server', filename, label: filename };
    }

    function triggerRestoreUpload() {
      const el = document.getElementById('restore-json-file-input');
      if (el) { el.value = ''; el.click(); }
    }

    function onRestoreFileSelected(e) {
      const f = e?.target?.files?.[0];
      if (!f) return;
      backupMessage.value = '';
      backupError.value = '';
      restoreConfirmText.value = '';
      restoreTarget.value = { type: 'upload', file: f, label: `${f.name} (${(f.size / (1024 * 1024)).toFixed(2)} MB)` };
    }

    function cancelRestore() {
      restoreTarget.value = null;
      restoreConfirmText.value = '';
    }

    async function executeRestore() {
      if (!isAdmin.value || !restoreTarget.value || restoreInProgress.value) return;
      restoreInProgress.value = true;
      backupMessage.value = '';
      backupError.value = '';
      try {
        let res;
        const headers = { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) };
        if (restoreTarget.value.type === 'server') {
          res = await fetch('/api/backup/restore', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...headers },
            body: JSON.stringify({ filename: restoreTarget.value.filename, confirmText: restoreConfirmText.value }),
          });
        } else {
          const fd = new FormData();
          fd.append('file', restoreTarget.value.file);
          fd.append('confirmText', restoreConfirmText.value);
          res = await fetch('/api/backup/restore-upload', { method: 'POST', headers, body: fd });
        }
        const data = await res.json();
        if (data.success) {
          backupMessage.value = data.message || 'Database berhasil direstore.';
          restoreTarget.value = null;
          restoreConfirmText.value = '';
          await fetchBackups();
          await refreshAllCounts();
          if (picSelectedTable.value) {
            await loadPicTable(picSelectedTable.value, 1);
          }
        } else {
          backupError.value = data.error || 'Gagal melakukan restore database.';
        }
      } catch (err) {
        backupError.value = 'Gagal menghubungi server restore.';
      } finally {
        restoreInProgress.value = false;
      }
    }

    async function fetchUsers() {
      if (!isAdmin.value) return;
      usersLoading.value = true;
      try {
        const res = await fetch('/api/auth/users', { headers: { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) } });
        const data = await res.json();
        if (data.success) {
          usersList.value = (data.users || []).map((u) => ({
            ...u,
            nextRole: ['produksi', 'qc', 'fgw', 'rmw', 'pa', 'viewer'].includes(u.role) ? u.role : '',
            nextLevel: ['staff', 'spv', 'manager'].includes(u.job_level) ? u.job_level : '',
          }));
        }
        else userErr.value = data.message || 'Gagal memuat daftar akun.';
      } catch {
        userErr.value = 'Gagal menghubungi server pengguna.';
      } finally {
        usersLoading.value = false;
      }
    }

    function openUsersModal() {
      if (!isAdmin.value) return;
      selectSettingItem('users');
    }

    function closeUsersModal() {
      if (activeTab.value === 'users') activeTab.value = 'dashboard';
    }

    function buildStrongPassphrase() {
      const words = ['Kopi', 'Santos', 'Jaya', 'Arabica', 'Robusta', 'Tower', 'Roast', 'Plant'];
      const w1 = words[Math.floor(Math.random() * words.length)];
      const w2 = words[Math.floor(Math.random() * words.length)];
      const num = Math.floor(1000 + Math.random() * 9000);
      return `${w1}-${w2}-${num}!Sja`;
    }

    function generateReadablePassphrase() {
      userForm.password = buildStrongPassphrase();
      userFormShowPass.value = true;
    }

    function getUserInitials(fullName, username) {
      const src = String(fullName || username || '?').trim();
      const parts = src.split(/\s+/).filter(Boolean);
      if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
      return src.slice(0, 2).toUpperCase();
    }

    function getUserAvatarClass(role) {
      if (role === 'admin') return 'bg-slate-900 text-white';
      if (role === 'produksi') return 'bg-emerald-100 text-emerald-900 border border-emerald-200';
      if (role === 'qc') return 'bg-amber-100 text-amber-900 border border-amber-200';
      if (role === 'pa') return 'bg-blue-100 text-blue-900 border border-blue-200';
      if (role === 'fgw') return 'bg-[#F3E8DF] text-[#3E2412] border border-[#D6B8A3]';
      if (role === 'rmw') return 'bg-violet-100 text-violet-900 border border-violet-200';
      return 'bg-slate-100 text-slate-700 border border-slate-200';
    }

    function getUserSolidAvatarClass(role) {
      if (role === 'admin') return 'bg-[#0f625c] text-white';
      if (role === 'produksi') return 'bg-emerald-600 text-white';
      if (role === 'qc') return 'bg-amber-600 text-white';
      if (role === 'pa') return 'bg-blue-600 text-white';
      if (role === 'fgw') return 'bg-[#5C3A21] text-white';
      if (role === 'rmw') return 'bg-violet-600 text-white';
      return 'bg-slate-600 text-white';
    }

    function getRoleBadgeClass(role) {
      if (role === 'admin') return 'bg-slate-900 text-white';
      if (role === 'manager_all') return 'bg-[#0f625c] text-white border border-[#0f625c]';
      if (role === 'produksi') return 'bg-emerald-100 text-emerald-950 border border-emerald-300';
      if (role === 'qc') return 'bg-amber-100 text-amber-950 border border-amber-300';
      if (role === 'pa') return 'bg-blue-100 text-blue-950 border border-blue-300';
      if (role === 'fgw') return 'bg-[#F3E8DF] text-[#3E2412] border border-[#D6B8A3]';
      if (role === 'rmw') return 'bg-violet-100 text-violet-950 border border-violet-300';
      return 'bg-slate-100 text-slate-700 border border-slate-200';
    }

    function getRoleDisplayName(role) {
      if (role === 'admin') return 'Admin';
      if (role === 'produksi') return 'Plant Produksi';
      if (role === 'qc') return 'Analis QC';
      if (role === 'pa') return 'Analis PA';
      if (role === 'fgw') return 'Gudang FG (FGW)';
      if (role === 'rmw') return 'Bahan Baku (RMW)';
      return 'Viewer / Tamu';
    }

    function toggleAssignRow(u) {
      if (!u?.id) return;
      if (assignRowId.value !== u.id) {
        u.nextRole = u.job_level === 'manager' ? 'manager_all' : u.role;
        u.nextLevel = u.job_level === 'manager' ? '' : (u.job_level || '');
      }
      assignRowId.value = assignRowId.value === u.id ? null : u.id;
      resetPassUser.value = null;
      deleteConfirmUser.value = null;
    }

    function openResetPasswordRow(u) {
      if (!isAdmin.value || !u?.id) return;
      if (resetPassUser.value?.id === u.id) {
        cancelResetPasswordRow();
        return;
      }
      assignRowId.value = null;
      deleteConfirmUser.value = null;
      resetPassUser.value = u;
      resetPassValue.value = '';
      resetPassShow.value = false;
      userErr.value = '';
      userMsg.value = '';
    }

    function cancelResetPasswordRow() {
      resetPassUser.value = null;
      resetPassValue.value = '';
      resetPassShow.value = false;
    }

    function generateResetPassphrase() {
      resetPassValue.value = buildStrongPassphrase();
      resetPassShow.value = true;
    }

    function validateClientPassword(pwd, username = '') {
      const s = String(pwd || '');
      if (!s) return 'Password wajib diisi.';
      if (s.length < 8) return 'Password minimal 8 karakter.';
      if (s.length > 72) return 'Password maksimal 72 karakter.';
      if (!/[a-z]/.test(s)) return 'Password harus mengandung huruf kecil (a-z).';
      if (!/[A-Z]/.test(s)) return 'Password harus mengandung huruf besar (A-Z).';
      if (!/[0-9]/.test(s)) return 'Password harus mengandung angka (0-9).';
      if (username && username.length >= 3 && s.toLowerCase().includes(String(username).toLowerCase())) {
        return 'Password tidak boleh mengandung nama pengguna (username).';
      }
      return '';
    }

    async function submitResetPassword() {
      if (!isAdmin.value || !resetPassUser.value?.id || resetPassLoading.value) return;
      userMsg.value = '';
      userErr.value = '';
      const passErr = validateClientPassword(resetPassValue.value, resetPassUser.value?.username);
      if (passErr) {
        userErr.value = passErr;
        return;
      }
      resetPassLoading.value = true;
      try {
        const res = await fetch(`/api/auth/users/${resetPassUser.value.id}/reset-password`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) },
          body: JSON.stringify({ newPassword: resetPassValue.value }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          userErr.value = data.message || 'Gagal mereset kata sandi.';
          return;
        }
        userMsg.value = data.message || 'Kata sandi berhasil direset.';
        cancelResetPasswordRow();
      } catch {
        userErr.value = 'Gagal menghubungi server saat mereset kata sandi.';
      } finally {
        resetPassLoading.value = false;
      }
    }

    function requestDeleteUser(u) {
      if (!isAdmin.value || !u?.id || authUser.value?.id === u.id) return;
      assignRowId.value = null;
      resetPassUser.value = null;
      deleteConfirmUser.value = deleteConfirmUser.value?.id === u.id ? null : u;
    }

    async function confirmDeleteUserAccount(u) {
      if (!isAdmin.value || !u?.id || authUser.value?.id === u.id || deleteLoading.value) return;
      deleteLoading.value = true;
      userMsg.value = '';
      userErr.value = '';
      try {
        const res = await fetch(`/api/auth/users/${u.id}`, {
          method: 'DELETE',
          headers: { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) },
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          userErr.value = data.message || 'Gagal menghapus akun.';
          return;
        }
        deleteConfirmUser.value = null;
        if (resetPassUser.value?.id === u.id) cancelResetPasswordRow();
        userMsg.value = data.message || 'Akun berhasil dihapus.';
        await fetchUsers();
      } catch {
        userErr.value = 'Gagal menghubungi server saat menghapus akun.';
      } finally {
        deleteLoading.value = false;
      }
    }

    async function submitCreateUser() {
      if (!isAdmin.value || userCreateLoading.value) return;
      userMsg.value = '';
      userErr.value = '';
      const passErr = validateClientPassword(userForm.password, userForm.username);
      if (passErr) {
        userErr.value = passErr;
        return;
      }
      userCreateLoading.value = true;
      try {
        const isAllDivMgr = userForm.role === 'manager_all';
        const payload = {
          ...userForm,
          role: isAllDivMgr ? 'viewer' : userForm.role,
          job_level: isAllDivMgr ? 'manager' : (['admin', 'viewer'].includes(userForm.role) ? null : userForm.job_level),
          department: isAllDivMgr ? (userForm.department || 'Semua Divisi') : userForm.department,
        };
        const res = await fetch('/api/auth/users', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (data.success) {
          userMsg.value = data.message || 'Akun berhasil dibuat.';
          userForm.username = ''; userForm.full_name = ''; userForm.department = ''; userForm.password = ''; userForm.job_level = '';
          usersTab.value = 'list';
          await fetchUsers();
        } else {
          userErr.value = data.message || 'Gagal membuat akun.';
        }
      } catch {
        userErr.value = 'Gagal menyimpan akun ke server.';
      } finally {
        userCreateLoading.value = false;
      }
    }

    async function assignUser(u) {
      const isAllDivMgr = u.nextRole === 'manager_all';
      if (!isAdmin.value || !u.nextRole || (!isAllDivMgr && u.nextRole !== 'viewer' && !u.nextLevel)) return;
      try {
        const res = await fetch(`/api/auth/users/${u.id}/assignment`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) },
          body: JSON.stringify({
            role: isAllDivMgr ? 'viewer' : u.nextRole,
            job_level: isAllDivMgr ? 'manager' : (u.nextRole === 'viewer' ? null : u.nextLevel),
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.message);
        assignRowId.value = null;
        await fetchUsers(); userErr.value=''; userMsg.value='Penugasan tersimpan.';
      } catch(e) { userErr.value=e.message || 'Penugasan gagal.'; }
    }
    const accessMatrixRef = (typeof window !== 'undefined' && window.SJA_ACCESS_MATRIX) || {
      roles: [], moduleMatrix: [], divisionMatrix: [], summarizeRole: () => '',
    };
    const accessMatrixRoles = accessMatrixRef.roles;
    const accessModuleMatrix = accessMatrixRef.moduleMatrix;
    const accessDivisionMatrix = accessMatrixRef.divisionMatrix;
    const matrixHighlightRole = ref('');
    const matrixHighlightLevel = ref('');

    function getUserAccessSummary(role, jobLevel) {
      return accessMatrixRef.summarizeRole(role, jobLevel);
    }
    function countUsersByRole(roleKey) {
      if (roleKey === 'manager_all') return usersList.value.filter((u) => u.job_level === 'manager').length;
      if (roleKey === 'viewer') return usersList.value.filter((u) => u.role === 'viewer' && u.job_level !== 'manager').length;
      return usersList.value.filter((u) => u.role === roleKey && u.job_level !== 'manager').length;
    }
    function formatUsersByRole(roleKey) {
      const matched = usersList.value.filter((u) => u.role === roleKey || u.job_level === 'manager');
      if (!matched.length) return 'Data tidak ditemukan';
      return matched.map((u) => `@${u.username} (${u.job_level === 'manager' ? 'Manager Semua Divisi' : (u.job_level || '-')})`).join(', ');
    }
    function focusAccountMatrix(u) {
      if (!u) return;
      matrixHighlightRole.value = u.role || '';
      matrixHighlightLevel.value = u.job_level || '';
    }
    function isMatrixColHighlighted(colKey) {
      if (!matrixHighlightRole.value) return false;
      if (matrixHighlightRole.value === 'admin') return colKey === 'admin';
      if (matrixHighlightRole.value === 'viewer') return colKey === 'viewer';
      if (matrixHighlightLevel.value) return colKey === matrixHighlightLevel.value;
      return ['staff', 'spv', 'manager'].includes(colKey);
    }
    function getMatrixBadgeClass(level) {
      if (level === 'full') return 'bg-emerald-50 text-emerald-800';
      if (level === 'scoped') return 'bg-teal-50 text-[#0f625c]';
      if (level === 'limited') return 'bg-amber-50 text-amber-800';
      return 'bg-slate-100 text-slate-500';
    }
    async function toggleUserActive(u) {
      if (!isAdmin.value || !u?.id) return;
      userMsg.value = '';
      userErr.value = '';
      try {
        const res = await fetch(`/api/auth/users/${u.id}/toggle`, {
          method: 'PATCH',
          headers: { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) },
        });
        const data = await res.json();
        if (data.success) {
          userMsg.value = data.message;
          await fetchUsers();
        } else {
          userErr.value = data.message || 'Gagal mengubah status akun.';
        }
      } catch {
        userErr.value = 'Gagal menghubungi server.';
      }
    }
    const showPassword = ref(false);
    const showModalPassword = ref(false);
    const usernameInputRef = ref(null);
    const modalUsernameRef = ref(null);
    const rememberMe = ref(false);
    const showDemoTraceModal = ref(false);
    const loginPortalReady = ref(false);
    const loginTypedSubheading = ref('');
    const loginTypeDone = ref(false);
    const LOGIN_SUBHEADING_TEXT = 'Masuk untuk mengelola & memverifikasi batch produksi Anda.';
    let loginTypeStartTimer = null;
    let loginTypeStepTimer = null;
    let loginTypeDoneTimer = null;
    let loginEntranceRaf1 = null;
    let loginEntranceRaf2 = null;

    function stopLoginTypewriter() {
      clearTimeout(loginTypeStartTimer);
      clearTimeout(loginTypeStepTimer);
      clearTimeout(loginTypeDoneTimer);
      cancelAnimationFrame(loginEntranceRaf1);
      cancelAnimationFrame(loginEntranceRaf2);
    }

    function startLoginTypewriter() {
      stopLoginTypewriter();
      if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        loginTypedSubheading.value = LOGIN_SUBHEADING_TEXT;
        loginTypeDone.value = true;
        return;
      }
      loginTypedSubheading.value = '';
      loginTypeDone.value = false;
      let idx = 0;
      const step = () => {
        if (idx <= LOGIN_SUBHEADING_TEXT.length) {
          loginTypedSubheading.value = LOGIN_SUBHEADING_TEXT.slice(0, idx);
          idx++;
          loginTypeStepTimer = setTimeout(step, 26);
        } else {
          loginTypeDoneTimer = setTimeout(() => { loginTypeDone.value = true; }, 1100);
        }
      };
      loginTypeStartTimer = setTimeout(step, 540);
    }

    function attachLoginParallax() {
      nextTick(() => {
        if (typeof window === 'undefined' || !window.matchMedia) return;
        if (!window.matchMedia('(pointer: fine)').matches || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const hero = document.getElementById('loginHero');
        const photoStage = document.getElementById('heroPhotoStage');
        if (!hero || !photoStage || hero._parallaxBound) return;
        hero._parallaxBound = true;
        let tx = 0, ty = 0, cx = 0, cy = 0, raf = null;
        const step = () => {
          cx += (tx - cx) * 0.12;
          cy += (ty - cy) * 0.12;
          photoStage.style.setProperty('--px', `${cx.toFixed(2)}px`);
          photoStage.style.setProperty('--py', `${cy.toFixed(2)}px`);
          if (Math.abs(tx - cx) > 0.05 || Math.abs(ty - cy) > 0.05) {
            raf = requestAnimationFrame(step);
          } else {
            raf = null;
          }
        };
        hero.addEventListener('mousemove', (e) => {
          if (!loginPortalReady.value) return;
          const r = hero.getBoundingClientRect();
          if (!r.width || !r.height) return;
          tx = -(((e.clientX - r.left) / r.width) - 0.5) * 10;
          ty = -(((e.clientY - r.top) / r.height) - 0.5) * 8;
          if (!raf) raf = requestAnimationFrame(step);
        }, { passive: true });
        hero.addEventListener('mouseleave', () => {
          tx = 0;
          ty = 0;
          if (!raf) raf = requestAnimationFrame(step);
        });
      });
    }

    function startLoginPortalEntrance() {
      stopLoginTypewriter();
      loginPortalReady.value = false;
      nextTick(() => {
        attachLoginParallax();
        loginEntranceRaf1 = requestAnimationFrame(() => {
          loginEntranceRaf2 = requestAnimationFrame(() => {
            loginPortalReady.value = true;
            startLoginTypewriter();
          });
        });
      });
    }

    function triggerLoginConfetti() {
      if (typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const layer = document.getElementById('loginConfettiLayer');
      if (!layer) return;
      layer.innerHTML = '';
      const colors = ['#facc15', '#22c55e', '#3b82f6', '#f472b6', '#f97316'];
      for (let i = 0; i < 30; i++) {
        const dot = document.createElement('span');
        dot.className = 'login-confetti-dot';
        dot.style.backgroundColor = colors[i % colors.length];
        layer.appendChild(dot);
        const dx = (Math.random() - 0.5) * 260;
        const dy = -(60 + Math.random() * 220);
        const rot = Math.random() * 360;
        if (typeof dot.animate === 'function') {
          const anim = dot.animate([
            { transform: `translate3d(-50%, -50%, 0) scale(1) rotate(${rot}deg)`, opacity: 1 },
            { transform: `translate3d(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px), 0) scale(0) rotate(${(rot + 320).toFixed(0)}deg)`, opacity: 0 }
          ], { duration: 920, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' });
          anim.onfinish = () => dot.remove();
        } else {
          setTimeout(() => dot.remove(), 920);
        }
      }
    }

    function toggleDemoTraceModal() {
      showDemoTraceModal.value = !showDemoTraceModal.value;
    }

    function handleForgotPassword() {
      const u = String(loginForm.username || '').trim();
      if (u) {
        copiedToast.value = `Permintaan reset password user '${u}' telah diteruskan ke Admin IT.`;
        setTimeout(() => { copiedToast.value = ''; }, 3500);
      } else {
        copiedToast.value = 'Silakan isi username akun Anda pada kolom terlebih dahulu.';
        if (usernameInputRef.value) usernameInputRef.value.focus();
        setTimeout(() => { copiedToast.value = ''; }, 3000);
      }
    }

    function openLoginModal() {
      loginError.value = '';
      loginState.value = 'idle';
      loginModalOpen.value = true;
      nextTick(() => {
        if (modalUsernameRef.value) {
          modalUsernameRef.value.focus();
        }
      });
    }

    function fillQuickAccount(username, password) {
      loginForm.username = username;
      loginForm.password = password;
      loginError.value = '';
    }

    async function submitLogin() {
      if (loginState.value !== 'idle') return;
      loginLoading.value = true;
      loginState.value = 'loading';
      loginError.value = '';
      try {
        if (!window.sjaAuth) {
          throw new Error('Modul autentikasi belum siap.');
        }
        const res = await window.sjaAuth.login(loginForm.username, loginForm.password, true);
        if (!res.success) {
          loginError.value = res.error || 'Username atau kata sandi tidak valid.';
          loginState.value = 'idle';
        } else {
          try {
            if (rememberMe.value) {
              localStorage.setItem('sja_saved_username', loginForm.username);
            } else {
              localStorage.removeItem('sja_saved_username');
            }
          } catch {}
          loginState.value = 'success';
          triggerLoginConfetti();
          // Tampilkan selebrasi confetti & status Logged In! sebelum beralih ke dashboard
          await new Promise((r) => setTimeout(r, 850));

          // Bersihkan modal/drawer/submenu lintas-akun dan selalu mulai dari Dashboard saat login baru / ganti akun
          isAuditLogModalOpen.value = false;
          activeInspectModal.value = null;
          if (scannerModule.closeScanDrawer) scannerModule.closeScanDrawer();
          settingsMenuOpen.value = false;
          dataExplorerMenuOpen.value = false;
          batchTraceMenuOpen.value = false;

          if (typeof res.commit === 'function') res.commit();
          try {
            localStorage.setItem('traceability_active_tab', 'dashboard');
            history.replaceState({ tab: 'dashboard' }, '', '#dashboard');
          } catch {}
          activeTab.value = 'dashboard';
          if (typeof window === 'undefined' || window.innerWidth >= 768) {
            sidebarOpen.value = true;
          }
          loginModalOpen.value = false;
          loginState.value = 'idle';
          if (isAdmin.value) refreshAllCounts();
          nextTick(() => {
            syncPostLoginLayout({ triggerEntrance: false });
          });
        }
      } catch (err) {
        loginError.value = err.message || 'Terjadi kesalahan sistem.';
        loginState.value = 'idle';
      } finally {
        loginLoading.value = false;
      }
    }

    let isLoggingOut = false;
    function logoutAuth() {
      if (window.sjaAuth) {
        isLoggingOut = true;
        userMenuOpen.value = false;
        try { localStorage.removeItem('traceability_active_tab'); } catch {}
        window.sjaAuth.logout();
        window.location.replace('/');
      }
    }

    async function enterAsGuest() {
      loginLoading.value = true;
      loginError.value = '';
      try {
        if (!window.sjaAuth) {
          throw new Error('Modul autentikasi belum siap.');
        }
        const res = await window.sjaAuth.loginAsGuest();
        if (!res.success) {
          loginError.value = res.error || 'Gagal masuk sebagai tamu.';
        } else {
          loginModalOpen.value = false;
          if (isAdmin.value) refreshAllCounts();
        }
      } catch (err) {
        loginError.value = err.message || 'Terjadi kesalahan sistem.';
      } finally {
        loginLoading.value = false;
      }
    }

    const sidebarOpen = ref(false);
    const topbarHidden = ref(false);
    let lastScrollY = 0;
    const isScrolledPastHeader = ref(typeof window !== 'undefined' ? (window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0) >= 56 : false);
    let _scrollHeaderRaf = 0;
    let _cachedMainEl = null;
    let _cachedTopbarEl = null;
    function applyScrollHeader() {
      _scrollHeaderRaf = 0;
      if (!_cachedMainEl || !_cachedMainEl.isConnected) _cachedMainEl = document.querySelector('main');
      if (!_cachedTopbarEl || !_cachedTopbarEl.isConnected) _cachedTopbarEl = document.getElementById('app-topbar');
      const mainScroll = (_cachedMainEl && _cachedMainEl.scrollTop) || 0;
      const windowScroll = window.scrollY || window.pageYOffset || document.documentElement.scrollTop || 0;
      const scrollY = Math.max(mainScroll, windowScroll);
      const nextPast = scrollY >= 56;
      if (isScrolledPastHeader.value !== nextPast) isScrolledPastHeader.value = nextPast;
      const delta = scrollY - lastScrollY;
      let nextHidden = topbarHidden.value;
      if (scrollY <= 32) {
        nextHidden = false;
      } else if (delta > 6 && scrollY > 72) {
        nextHidden = true;
      } else if (delta < -6) {
        nextHidden = false;
      }
      if (topbarHidden.value !== nextHidden) topbarHidden.value = nextHidden;
      lastScrollY = scrollY;
      if (_cachedTopbarEl) {
        _cachedTopbarEl.classList.toggle('is-scrolled', scrollY > 10);
      }
    }
    function handleScrollHeader() {
      if (_scrollHeaderRaf) return;
      _scrollHeaderRaf = requestAnimationFrame(applyScrollHeader);
    }
    const validTabs = ['dashboard', 'pipeline', 'report', 'review', 'sync', 'pic', 'users', 'backup'];
    const ADMIN_ONLY_TABS = ['sync', 'users', 'backup'];
    function isTabAllowed(tab) {
      if (!validTabs.includes(tab)) return false;
      if (ADMIN_ONLY_TABS.includes(tab) && !isAdmin.value) return false;
      return true;
    }
    function getInitialTab() {
      try {
        const hash = window.location.hash.replace('#', '').toLowerCase();
        const canTrustTab = (t) => authIsLoggedIn.value ? isTabAllowed(t) : validTabs.includes(t);
        if (hash === 'data-explorer' || hash === 'explorer') return canTrustTab('pic') ? 'pic' : 'dashboard';
        if (canTrustTab(hash)) return hash;
        const saved = localStorage.getItem('traceability_active_tab');
        if (saved && canTrustTab(saved)) return saved;
      } catch {}
      return 'dashboard';
    }
    const activeTab = ref(getInitialTab());

    // ── Ultra-Smooth 120 FPS Hardware-Accelerated Sliding Pill Indicator ──
    function updateSlidingPill() {
      nextTick(() => {
        bindSidebarTransitionListeners();
        const nav = document.getElementById('sidebar-nav-container');
        const pill = document.getElementById('sidebar-active-pill');
        if (!nav || !pill) return;
        const tabKey = (activeTab.value === 'report' || activeTab.value === 'review') ? 'pipeline'
          : (activeTab.value === 'users' || activeTab.value === 'backup') ? 'settings'
          : activeTab.value;
        const targetGroup = nav.querySelector(`[data-tab="${tabKey}"]`);
        if (!targetGroup) return;

        pill.style.transform = `translate3d(0, ${targetGroup.offsetTop}px, 0)`;
        pill.style.opacity = '1';
      });
    }
    const tracing = ref(false);
    const traceError = ref('');
    const rescanningBlockedBatch = ref(false);
    const traceResult = ref(null);
    const dbConnected = ref(true);

    // ── Industrial Operations Clock & Rolling Odometer State ──
    const currentTimeStr = ref('');
    const currentDateStr = ref('');
    const clockSlots = ref(Array.from({ length: 8 }, () => ({ cur: '0', next: '0', rolling: false })));
    let lastClockDigits = '';
    const slotRollTimers = [];
    const slotRaf1 = [];
    const slotRaf2 = [];
    const currentShift = computed(() => {
      const now = new Date();
      const h = now.getHours();
      if (h >= 7 && h < 15) {
        return {
          name: 'Shift 1',
          timeRange: '07:00 - 15:00',
          badgeClass: 'bg-amber-100 text-amber-900 border-amber-300'
        };
      } else if (h >= 15 && h < 23) {
        return {
          name: 'Shift 2',
          timeRange: '15:00 - 23:00',
          badgeClass: 'bg-cyan-600 text-white border-cyan-700/60'
        };
      } else {
        return {
          name: 'Shift 3',
          timeRange: '23:00 - 07:00',
          badgeClass: 'bg-stone-800 text-stone-200 border-stone-600'
        };
      }
    });

    let _odoDigitNodes = null;
    function getOdoDigitNode(idx) {
      if (!_odoDigitNodes) {
        const container = document.getElementById('odoClock');
        if (!container) return null;
        _odoDigitNodes = {};
        container.querySelectorAll('[data-odo-idx]').forEach((el) => {
          const i = Number(el.getAttribute('data-odo-idx'));
          _odoDigitNodes[i] = { el, curEl: el.querySelector('.odo-cur'), inEl: el.querySelector('.odo-in') };
        });
      }
      const cached = _odoDigitNodes[idx];
      if (cached && cached.el && cached.el.isConnected) return cached;
      _odoDigitNodes = null;
      return null;
    }

    function updateClock(immediate = false) {
      if (!immediate && typeof document !== 'undefined' && document.hidden) return;
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const digits = `${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      if (!immediate && digits === lastClockDigits) return;

      const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      const nextDateStr = `${days[now.getDay()]}, ${now.getDate()} ${months[now.getMonth()]} ${now.getFullYear()}`;
      if (currentDateStr.value !== nextDateStr) currentDateStr.value = nextDateStr;

      for (let idx = 2; idx < 8; idx++) {
        const nextVal = digits[idx] || '0';
        const curVal = lastClockDigits[idx];
        const node = getOdoDigitNode(idx);
        if (!node || !node.curEl || !node.inEl) continue;

        if (immediate || !curVal || curVal === nextVal) {
          clearTimeout(slotRollTimers[idx]);
          cancelAnimationFrame(slotRaf1[idx]);
          cancelAnimationFrame(slotRaf2[idx]);
          node.el.classList.remove('is-rolling');
          if (node.curEl.textContent !== nextVal) node.curEl.textContent = nextVal;
          if (node.inEl.textContent !== nextVal) node.inEl.textContent = nextVal;
          continue;
        }

        clearTimeout(slotRollTimers[idx]);
        cancelAnimationFrame(slotRaf1[idx]);
        cancelAnimationFrame(slotRaf2[idx]);
        node.el.classList.remove('is-rolling');
        node.curEl.textContent = curVal;
        node.inEl.textContent = nextVal;

        slotRaf1[idx] = requestAnimationFrame(() => {
          slotRaf2[idx] = requestAnimationFrame(() => {
            node.el.classList.add('is-rolling');
            slotRollTimers[idx] = setTimeout(() => {
              node.curEl.textContent = nextVal;
              node.el.classList.remove('is-rolling');
            }, 370);
          });
        });
      }
      lastClockDigits = digits;
    }

    // ── Clean Data Ingestion State & Stepper Workflow ──
    const savedIngestionTab = (() => {
      try { return localStorage.getItem('traceability_ingestion_tab'); } catch { return null; }
    })();
    const ingestionTab = ref(savedIngestionTab || 'file'); // 'file' | 'sheet' | 'manual'

    watch(ingestionTab, (v) => {
      try { localStorage.setItem('traceability_ingestion_tab', v); } catch {}
    });
    const ingestionStep = ref(1); // 1: Pilih Sumber, 2: Periksa Data, 3: Kirim Selesai
    const ingestionConfirmed = ref(false);
    const ingestionSubmitting = ref(false);

    // Live Sync (Google Sheets) Controls — Cascading Hierarchy
    const liveSyncScope = ref('all'); // 'all' | '1' | '2' | 'non-tower'
    const liveSyncTarget = ref('all'); // 'all' | 'all_t1' | 'all_t2' | 'all_nontower' | specific table key

    const liveSyncScopeHint = computed(() => {
      if (liveSyncScope.value === '1') return 'Mencakup seluruh unit ekstraksi, evaporasi, dryer, packing, 11 tabel QC, dan 4 tabel PA di Tower 1.';
      if (liveSyncScope.value === '2') return 'Mencakup seluruh unit ekstraksi, evaporasi, dryer, packing, 11 tabel QC, dan 4 tabel PA di Tower 2.';
      if (liveSyncScope.value === 'non-tower') return 'Mencakup proses Roasting (Probat & Scolari) dan Gudang Bahan Baku (GBB & UPBM). Bebas dari QC dan PA.';
      return 'Mencakup sinkronisasi menyeluruh ke seluruh 45 tabel operasional di pabrik PT. Santos Jaya Abadi.';
    });

    function tablesByScope(scope, pic) {
      return tables.filter(t => {
        if (pic && t.pic !== pic) return false;
        if (scope === '1') return t.tower === 'Tower 1';
        if (scope === '2') return t.tower === 'Tower 2';
        if (scope === 'non-tower') return t.tower === 'Non-Tower';
        return true;
      });
    }

    function onLiveSyncScopeChange() {
      if (liveSyncScope.value === 'all') liveSyncTarget.value = 'all';
      else if (liveSyncScope.value === '1') liveSyncTarget.value = 'all_t1';
      else if (liveSyncScope.value === '2') liveSyncTarget.value = 'all_t2';
      else if (liveSyncScope.value === 'non-tower') liveSyncTarget.value = 'all_nontower';
    }

    // Legacy compatibility references
    const sheetSyncMode = ref('all');
    const sheetTower = ref('Semua Tower');
    const sheetDivision = ref('Semua Divisi');
    const sheetSinglePic = ref('Produksi');
    const sheetSingleTower = ref('Tower 1');
    const sheetSingleTable = ref('dryer_tower_1');
    const sheetSingleAvailablePics = computed(() => ['Produksi', 'QC', 'PA']);
    const sheetSingleAvailableTables = computed(() => tables);

    // Manual Entry Controls — Hierarchical: Tower ➔ PIC ➔ Filtered Table
    const manualTower = ref('Tower 1');
    const manualPic = ref('Produksi');
    const manualTableKey = ref('dryer_tower_1');
    const manualColumns = ref([]);
    const manualColumnsLoading = ref(false);
    const manualFormValues = reactive({});

    const manualAvailablePics = computed(() => {
      if (manualTower.value === 'Non-Tower') {
        return ['Produksi', 'RMW'];
      }
      return ['Produksi', 'QC', 'PA'];
    });

    const manualFilteredTables = computed(() => {
      return tables.filter(t => {
        if (t.pic !== manualPic.value) return false;
        if (manualTower.value === 'Non-Tower') {
          return t.tower === 'Non-Tower';
        }
        return t.tower === manualTower.value;
      });
    });

    async function loadManualColumns(targetTable) {
      if (!targetTable) {
        manualColumns.value = [];
        return;
      }
      manualColumnsLoading.value = true;
      Object.keys(manualFormValues).forEach(k => delete manualFormValues[k]);
      try {
        const res = await fetch(`/api/import/${targetTable}/columns`);
        const d = await res.json();
        if (res.ok && d.columns) {
          manualColumns.value = d.columns;
          const now = new Date();
          const todayStr = now.toISOString().split('T')[0];
          const timeStr = now.toTimeString().split(' ')[0].substring(0, 5);
          d.columns.forEach(c => {
            const low = c.COLUMN_NAME.toLowerCase();
            if (low.includes('tanggal') || low.includes('date')) manualFormValues[c.COLUMN_NAME] = todayStr;
            else if (low.includes('jam') || low.includes('waktu')) manualFormValues[c.COLUMN_NAME] = timeStr;
            else if (low === 'tower') manualFormValues[c.COLUMN_NAME] = manualTower.value === 'Tower 2' ? '2' : manualTower.value === 'Tower 1' ? '1' : '-';
            else manualFormValues[c.COLUMN_NAME] = '';
          });
        }
      } catch (err) {
        console.error('Failed to load manual columns:', err);
      } finally {
        manualColumnsLoading.value = false;
      }
    }

    function onManualTowerChange(tow) {
      manualTower.value = tow;
      const pics = manualAvailablePics.value;
      if (!pics.includes(manualPic.value)) {
        manualPic.value = pics[0] || 'Produksi';
      }
      const availTables = manualFilteredTables.value;
      if (availTables.length > 0) {
        manualTableKey.value = availTables[0].key;
      } else {
        manualTableKey.value = '';
      }
      if (manualTableKey.value) {
        loadManualColumns(manualTableKey.value);
      } else {
        manualColumns.value = [];
      }
    }

    function onManualPicChange(p) {
      manualPic.value = p;
      const availTables = manualFilteredTables.value;
      if (availTables.length > 0) {
        manualTableKey.value = availTables[0].key;
      } else {
        manualTableKey.value = '';
      }
      if (manualTableKey.value) {
        loadManualColumns(manualTableKey.value);
      } else {
        manualColumns.value = [];
      }
    }

    function onManualTableChange(k) {
      manualTableKey.value = k;
      loadManualColumns(k);
    }

    function onSheetSingleTowerChange(tow) {
      sheetSingleTower.value = tow;
      const pics = sheetSingleAvailablePics.value;
      if (!pics.includes(sheetSinglePic.value)) {
        sheetSinglePic.value = pics[0] || 'Produksi';
      }
      const avail = sheetSingleAvailableTables.value;
      if (avail.length > 0 && !avail.some(t => t.key === sheetSingleTable.value)) {
        sheetSingleTable.value = avail[0].key;
      }
    }

    function onSheetSinglePicChange(p) {
      sheetSinglePic.value = p;
      const avail = sheetSingleAvailableTables.value;
      if (avail.length > 0 && !avail.some(t => t.key === sheetSingleTable.value)) {
        sheetSingleTable.value = avail[0].key;
      }
    }

    function downloadTemplate(tableName) {
      if (!tableName) return;
      window.open(`/api/import/${tableName}/template`, '_blank');
    }

    // Preview and Summary Data for Step 2
    const previewSummary = reactive({ newCount: 0, updatedCount: 0, dupCount: 0, errCount: 0, totalChangesCount: 0, previewLimit: 100 });
    const previewChangeFilter = ref('all');
    const previewColumns = ref([]);
    const previewRows = ref([]);
    const previewTargetInfo = ref('');
    const lastIngestionSuccess = reactive({ newCount: 0, updatedCount: 0, dupCount: 0, target: '', results: [] });

    const filteredPreviewRows = computed(() => {
      if (previewChangeFilter.value === 'all') return previewRows.value;
      return previewRows.value.filter((r) => r._status === previewChangeFilter.value);
    });

    function setIngestionTab(tab) {
      ingestionTab.value = tab;
      ingestionStep.value = 1;
      ingestionConfirmed.value = false;
      if (tab === 'manual' && manualColumns.value.length === 0) {
        loadManualColumns(manualTableKey.value);
      }
      nextTick(updateIngestionTabPill);
    }

    function goToInspectPreview() {
      if (!inspectState.data) return;
      const t = inspectState.data.table;
      previewTargetInfo.value = `${t} (${inspectState.data.label || ''})`;
      previewChangeFilter.value = 'all';

      const diff = inspectState.data.uploadDiff;
      if (diff) {
        previewColumns.value = Array.isArray(diff.previewColumns) && diff.previewColumns.length > 0
          ? diff.previewColumns
          : (inspectState.data.columns || []).slice(0, 7);
        previewSummary.newCount = Number(diff.newCount || 0);
        previewSummary.updatedCount = Number(diff.updatedCount || 0);
        previewSummary.dupCount = Number(diff.unchangedCount || 0);
        previewSummary.errCount = 0;
        previewSummary.totalChangesCount = Number(diff.totalChangesCount || 0);
        previewSummary.previewLimit = Number(diff.previewLimit || 100);
        previewRows.value = Array.isArray(diff.previewChanges) ? diff.previewChanges : [];
      } else {
        previewColumns.value = (inspectState.data.columns && inspectState.data.columns.length > 0)
          ? inspectState.data.columns.slice(0, 8)
          : ['No Batch', 'Tanggal', 'Parameter'];
        const total = Number(inspectState.data.totalRows) || 1;
        previewSummary.newCount = total;
        previewSummary.updatedCount = 0;
        previewSummary.dupCount = 0;
        previewSummary.errCount = 0;
        previewSummary.totalChangesCount = total;
        previewRows.value = Array.isArray(inspectState.data.sampleRows) && inspectState.data.sampleRows.length > 0
          ? inspectState.data.sampleRows
          : [{ 'Nama Tabel': inspectState.data.label || t, 'Baris Dideteksi': `${total} baris`, 'Kesesuaian': `${inspectState.data.matchPercentage || 100}%`, _status: 'new' }];
      }
      ingestionConfirmed.value = false;
      ingestionStep.value = 2;
    }

    function goToSheetPreview() {
      if (liveSyncTarget.value.startsWith('all')) {
        let targetList = [];
        let targetLabel = '';
        if (liveSyncTarget.value === 'all') {
          targetList = tables;
          targetLabel = 'Seluruh 45 Tabel Pabrik (Semua Area)';
        } else if (liveSyncTarget.value === 'all_t1') {
          targetList = tables.filter(t => t.tower === 'Tower 1');
          targetLabel = '19 Tabel Tower 1 (Produksi, QC, PA)';
        } else if (liveSyncTarget.value === 'all_t2') {
          targetList = tables.filter(t => t.tower === 'Tower 2');
          targetLabel = '19 Tabel Tower 2 (Produksi, QC, PA)';
        } else if (liveSyncTarget.value === 'all_nontower') {
          targetList = tables.filter(t => t.tower === 'Non-Tower');
          targetLabel = '7 Tabel Non-Tower (Roasting & RMW GBB/UPBM)';
        }
        previewTargetInfo.value = `${targetList.length} Tabel MySQL (${targetLabel})`;
        previewColumns.value = ['Nama Tabel', 'PIC / Divisi', 'Tower', 'Status'];
        previewRows.value = targetList.slice(0, 12).map(t => ({
          'Nama Tabel': t.label,
          'PIC / Divisi': t.pic,
          'Tower': t.tower,
          'Status': 'Siap Sinkron',
          _status: 'new',
        }));
        previewSummary.newCount = targetList.length;
        previewSummary.updatedCount = 0;
        previewSummary.dupCount = 0;
        previewSummary.errCount = 0;
        previewChangeFilter.value = 'all';
      } else {
        const tObj = tables.find(t => t.key === liveSyncTarget.value);
        previewTargetInfo.value = `${liveSyncTarget.value} (${tObj?.label || ''})`;
        previewColumns.value = ['Nama Tabel', 'PIC', 'Tower', 'Status'];
        previewRows.value = [
          {
            'Nama Tabel': tObj?.label || liveSyncTarget.value,
            'PIC': tObj?.pic || 'Produksi',
            'Tower': tObj?.tower || 'Non-Tower',
            'Status': 'Siap Tarik',
            _status: 'new',
          }
        ];
        previewSummary.newCount = 1;
        previewSummary.updatedCount = 0;
        previewSummary.dupCount = 0;
        previewSummary.errCount = 0;
        previewChangeFilter.value = 'all';
      }
      ingestionConfirmed.value = false;
      ingestionStep.value = 2;
    }

    function goToManualPreview() {
      const keys = Object.keys(manualFormValues);
      if (keys.length === 0) {
        alert('Struktur kolom belum dimuat.');
        return;
      }
      previewTargetInfo.value = manualTableKey.value;
      previewColumns.value = keys.map(k => formatFieldLabel(k));
      const rowObj = { _status: 'new' };
      keys.forEach(k => {
        rowObj[formatFieldLabel(k)] = manualFormValues[k] || '—';
      });
      previewRows.value = [rowObj];
      previewSummary.newCount = 1;
      previewSummary.updatedCount = 0;
      previewSummary.dupCount = 0;
      previewSummary.errCount = 0;
      previewChangeFilter.value = 'all';
      ingestionConfirmed.value = false;
      ingestionStep.value = 2;
    }

    async function executeConfirmedIngestion() {
      if (authRole.value !== 'admin') {
        alert('Akses Dibatasi: Penambahan data, impor file, dan sinkronisasi Google Sheets merupakan aksi kritis yang hanya diizinkan untuk Admin.');
        openLoginModal();
        return;
      }
      ingestionSubmitting.value = true;
      try {
        if (ingestionTab.value === 'file') {
          const importRes = await executeAutoImport();
          lastIngestionSuccess.newCount = importRes?.imported !== undefined ? importRes.imported : previewSummary.newCount;
          lastIngestionSuccess.updatedCount = importRes?.updated !== undefined ? importRes.updated : previewSummary.updatedCount;
          lastIngestionSuccess.dupCount = importRes?.duplicates !== undefined ? importRes.duplicates : previewSummary.dupCount;
          lastIngestionSuccess.target = previewTargetInfo.value;
          lastIngestionSuccess.results = [{
            table: inspectState.data?.table || previewTargetInfo.value,
            label: inspectState.data?.label || previewTargetInfo.value,
            imported: lastIngestionSuccess.newCount,
            updated: lastIngestionSuccess.updatedCount,
            duplicates: lastIngestionSuccess.dupCount,
            success: true,
            message: importRes?.message || 'Impor file Excel berhasil'
          }];
          ingestionStep.value = 3;
        } else if (ingestionTab.value === 'sheet') {
          startSyncPolling();
          try {
            if (liveSyncTarget.value.startsWith('all')) {
              const towCode = liveSyncScope.value === '1' ? '1' : liveSyncScope.value === '2' ? '2' : liveSyncScope.value === 'non-tower' ? 'non-tower' : 'all';
              const res = await fetch('/api/gsheet/sync-unified', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) },
                body: JSON.stringify({ tower: towCode, division: 'all', force: true }),
              });
              const d = await res.json();
              if (!res.ok) throw new Error(d.error || 'Gagal sinkronisasi');
              if (d.cancelled) {
                await refreshAllCounts();
                copiedToast.value = `Tarik data dibatalkan (${d.totalTables || 0} tabel sempat diproses).`;
                setTimeout(() => { if (copiedToast.value.includes('dibatalkan')) copiedToast.value = ''; }, 4000);
                return;
              }
              lastIngestionSuccess.newCount = d.totalImported || 0;
              lastIngestionSuccess.dupCount = d.totalDuplicates || 0;
              lastIngestionSuccess.target = `${d.totalTables || 0} Tabel MySQL`;
              lastIngestionSuccess.results = Array.isArray(d.results) ? d.results : [];
              if (d.failedCount > 0) {
                copiedToast.value = `⚠ Penarikan selesai dengan ${d.failedCount} tabel gagal — cek notifikasi merah di pojok kanan atas.`;
                setTimeout(() => { if (copiedToast.value.includes('tabel gagal')) copiedToast.value = ''; }, 6000);
              }
            } else {
              const res = await fetch(`/api/gsheet/sync/${liveSyncTarget.value}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) },
                body: JSON.stringify({ force: true }),
              });
              const d = await res.json();
              if (!res.ok) throw new Error(d.error || 'Gagal sinkronisasi tabel');
              lastIngestionSuccess.newCount = d.imported || 0;
              lastIngestionSuccess.dupCount = d.duplicates || 0;
              lastIngestionSuccess.target = liveSyncTarget.value;
              lastIngestionSuccess.results = [{
                table: liveSyncTarget.value,
                label: d.label || liveSyncTarget.value,
                imported: d.imported || 0,
                duplicates: d.duplicates || 0,
                success: d.success !== false,
                message: d.message || 'Sinkronisasi berhasil'
              }];
            }
          } finally {
            stopSyncPolling();
            if (syncAlertModule.fetchSyncFailures) syncAlertModule.fetchSyncFailures();
            if (scannerModule.loadScannerResults) {
              scannerModule.loadScannerResults().catch(() => {});
            }
          }
          await refreshAllCounts();
          ingestionStep.value = 3;
        } else if (ingestionTab.value === 'manual') {
          const res = await fetch(`/api/import/${manualTableKey.value}/row`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) },
            body: JSON.stringify(manualFormValues),
          });
          const d = await res.json();
          if (!res.ok) throw new Error(d.error || 'Gagal menyimpan baris data');
          lastIngestionSuccess.newCount = 1;
          lastIngestionSuccess.dupCount = 0;
          lastIngestionSuccess.target = manualTableKey.value;
          lastIngestionSuccess.results = [{
            table: manualTableKey.value,
            label: manualTableKey.value,
            imported: 1,
            duplicates: 0,
            success: true,
            message: '1 baris manual berhasil ditambahkan'
          }];
          await fetchCount(manualTableKey.value);
          ingestionStep.value = 3;
        }
      } catch (err) {
        alert('Gagal mengirim data: ' + err.message);
      } finally {
        ingestionSubmitting.value = false;
      }
    }

    function resetIngestion() {
      ingestionStep.value = 1;
      ingestionConfirmed.value = false;
      resetAutoInspect();
      Object.keys(manualFormValues).forEach(k => {
        manualFormValues[k] = '';
      });
    }


    // ── Data Preview State ──
    const previewDrawerOpen = ref(false);
    const previewTableData = reactive({
      tableName: '',
      label: '',
      columns: [],
      rows: [],
      loading: false,
      totalRows: 0,
    });

    // ── INFORMASI PELAKSANAAN TRACEABILITY (GLOBAL / ACTIVE SYNC) ──
    const auditSession = reactive({
      area: 'SJA Sukodono',
      tanggalPelaksanaan: '13 Oktober 2026',
      jenis: 'Backward', // 'Backward' | 'Forward'
      picPelaksana: 'Frengky Wahyudi',
      scenario: 'Simulasi traceability untuk audit eksternal FSSC',
      auditor: 'Pak Armando, Ibu Asih',
      auditee: 'Meisy, Dini, Udin, Yolanda',
      fstl: 'Suhendar Adikusuma',
      gambarProduk: 'Terlampir pada berkas sistem',
      catatan: 'Data penarikan traceability divalidasi dan diambil langsung dari database sistem operasional SCADA PIC Produksi PT. Santos Jaya Abadi.',
      manualWaktuStart: '',
      manualWaktuEnd: '',
      manualTotalWaktu: '',
      forward: {
        kategoriProduk: 'Instant Coffee',
        namaBahan: 'Biji Kopi Robusta Mentah',
        supplierBahan: 'PT. Santos Jaya Abadi Rekanan',
        tglKedatangan: '25 Agustus 2026',
        lokasiBahan: 'Gudang GBJ / Silo UPBM',
      },
    });

    // ── 8 Process Clusters (Industrial Coffee Theme) ──
    // Dalam pencarian Backward: Alur dimulai dari Distribusi -> Kemas -> ... -> Gudang Bahan Baku
    // Dalam pencarian Forward: Alur dimulai dari Gudang Bahan Baku -> ... -> Distribusi
    const clusterConfigList = computed(() => {
      const base = window.CLUSTER_CONFIG || [];
      if (auditSession.jenis === 'Backward') {
        return [...base].reverse();
      }
      return [...base];
    });

    const selectedClusterKey = ref('distribusi');

    watch(() => auditSession.jenis, (newJenis) => {
      if (newJenis === 'Backward') {
        selectedClusterKey.value = 'distribusi';
      } else if (newJenis === 'Forward') {
        selectedClusterKey.value = 'raw-material';
      }
    });

    const clusterDataStore = computed(() => {
      if (typeof window.buildClusterData === 'function') {
        return window.buildClusterData(traceResult.value, traceForm.tower);
      }
      return {};
    });
    const activeCluster = computed(() => {
      return clusterDataStore.value[selectedClusterKey.value] || clusterDataStore.value[clusterConfigList.value[0]?.key] || clusterDataStore.value['distribusi'] || clusterDataStore.value['raw-material'];
    });

    // ── 120Hz Animated Numerical Counters ──
    const counterOutputKg = ref(0);
    const counterBox = ref(0);
    const counterYield = ref(0);

    function resolveHeaderOutput(d) {
      const distShippedBox = Number(d?.distribusi?.total_box_terkirim || 0);
      if (distShippedBox > 0) {
        const distShippedKg = Number(d?.distribusi?.total_kg_terkirim || 0) || (distShippedBox * 30);
        return {
          isFgwShipped: true,
          kg: Math.round(distShippedKg),
          box: Math.round(distShippedBox),
          sisaBox: Math.round(Number(d?.distribusi?.sisa_box || 0)),
          reworkBox: Math.round(Number(d?.distribusi?.rework_box || 0)),
        };
      }
      const kg = Number(d?.packing?.total_output_kg) || 0;
      let box = 0;
      if (d?.packing?.output_status === 'HOLD') box = Math.round(Number(d?.packing?.hold_box || 0));
      else if (d?.packing?.output_status === 'BO') box = Math.round(Number(d?.packing?.bo_box || 0));
      else if (d?.packing?.output_status === 'HOLD_BO') box = Math.round(Number(d?.packing?.hold_box || 0) + Number(d?.packing?.bo_box || 0));
      else if (d?.packing?.ok_box && Number(d.packing.ok_box) > 0) box = Math.round(Number(d.packing.ok_box));
      else if (d?.packing?.bo_box && Number(d.packing.bo_box) > 0) box = Math.round(Number(d.packing.bo_box));
      else if (d?.packing?.hold_box && Number(d.packing.hold_box) > 0) box = Math.round(Number(d.packing.hold_box));
      return { isFgwShipped: false, kg, box, sisaBox: 0, reworkBox: 0 };
    }

    function triggerCounters() {
      const d = traceResult.value;
      const out = resolveHeaderOutput(d);
      const targetKg = out.kg;
      const targetBox = out.box;
      const rawYieldVal = d?.roasting?.yield_roasting_num ?? d?.mass_balance?.yield;
      const rawYieldStr = (rawYieldVal !== undefined && rawYieldVal !== null)
        ? String(rawYieldVal).replace(',', '.').replace('%', '').trim()
        : (d?.roasting?.yield_roasting ? String(d.roasting.yield_roasting).replace(',', '.').replace('%', '').trim() : null);
      const targetYield = rawYieldStr ? parseFloat(rawYieldStr) || 0 : null;

      if (typeof window.startCounterAnimation === 'function') {
        window.startCounterAnimation(targetKg, 1100, (v) => { counterOutputKg.value = Math.round(v); });
        window.startCounterAnimation(targetBox, 1100, (v) => { counterBox.value = Math.round(v); });
        if (targetYield !== null && targetYield > 0) {
          window.startCounterAnimation(targetYield, 1200, (v) => { counterYield.value = Number(v.toFixed(2)); });
        } else {
          counterYield.value = null;
        }
      } else {
        counterOutputKg.value = targetKg;
        counterBox.value = targetBox;
        counterYield.value = targetYield;
      }
    }

    // ── Push Notification & Kelengkapan Data Engine ──
    const showMissingDataModal = ref(false);
    const pushPermission = ref(typeof Notification !== 'undefined' ? Notification.permission : 'denied');
    const pushNotifSent = ref(false);

    const missingDataSummary = computed(() => {
      const d = traceResult.value;
      if (!d) return { hasMissing: false, missingCount: 0, missingStages: [], missingStageNames: [], pendingPics: [] };

      const stages = [];
      const pendingPics = new Set();

      // 1. Gudang Bahan Baku RMW (Flow 11)
      if (!d.rmw || d.rmw.error) {
        stages.push({
          flow: 'Flow 11',
          name: 'INCOMING BAHAN',
          cluster: 'Gudang Bahan Baku & Silo UPBM',
          pic: 'RMW',
          reason: 'Tabel data kedatangan biji kopi mentah belum tersedia di database MySQL.',
          refDoc: 'F/WHS/01.002'
        });
        pendingPics.add('RMW');
      }

      // 2. Silo Cell UPBM (Flow 9)
      if (!d.upbm || d.upbm.error || !d.upbm.waktu_inload) {
        stages.push({
          flow: 'Flow 9',
          name: 'UPBM',
          cluster: 'Gudang Bahan Baku & Silo UPBM',
          pic: 'UPBM',
          reason: 'Rekaman BSTB dan Inload Silo Cell UPBM belum tercatat di database MySQL.',
          refDoc: 'F/UPBM/01.008'
        });
        pendingPics.add('UPBM');
      }

      // 3. Water Process (Flow 7)
      if (!d.pa || d.pa.error) {
        stages.push({
          flow: 'Flow 7',
          name: 'WATER PROCESS',
          cluster: 'Ekstraksi Kopi',
          pic: 'PA',
          reason: 'Rekaman pengujian mutu air proses WTP belum tersedia di database MySQL.',
          refDoc: 'F/PA/03.011'
        });
        pendingPics.add('PA');
      }

      // 4. Bahan Kemas Karton & Plastik (Flow 12)
      if (!d.fgw || d.fgw.error || !d.fgw.lot_karton) {
        stages.push({
          flow: 'Flow 12',
          name: 'INCOMING BAHAN KEMAS',
          cluster: 'Pengemasan Box',
          pic: 'FGW',
          reason: 'Rekaman lot bahan kemasan sekunder belum tersedia di database MySQL.',
          refDoc: 'F/FGW/02.004'
        });
        pendingPics.add('FGW');
      }

      // 5. Distribusi Produk Jadi (Flow 1)
      if (!d.distribusi || d.distribusi.error || !d.distribusi.raw_rows?.length) {
        stages.push({
          flow: 'Flow 1',
          name: 'DISTRIBUSI',
          cluster: 'Distribusi Produk',
          pic: 'FGW & QA',
          reason: 'Rekaman stok & pengiriman produk jadi (FGW) belum tersedia di database MySQL.',
          refDoc: 'F/LOG/01.035'
        });
        pendingPics.add('FGW');
      }

      return {
        hasMissing: stages.length > 0,
        missingCount: stages.length,
        missingStages: stages,
        missingStageNames: [...new Set(stages.map(s => s.name))],
        pendingPics: Array.from(pendingPics)
      };
    });

    async function requestBrowserPushNotification() {
      if (typeof Notification === 'undefined') {
        alert('Browser ini tidak mendukung Web Notifications API.');
        return;
      }
      try {
        const perm = await Notification.requestPermission();
        pushPermission.value = perm;
        if (perm === 'granted') {
          sendDesktopPushNotification();
        }
      } catch (e) {
        console.error('Notification permission error:', e);
      }
    }

    function sendDesktopPushNotification() {
      if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
      const d = traceResult.value;
      const bFull = d?.input?.noBatchFull || traceForm.noBatch || 'Batch';
      const summary = missingDataSummary.value;

      if (summary.hasMissing) {
        const notif = new Notification(`⚠️ Data Belum Lengkap: Batch ${bFull}`, {
          body: `Terdapat ${summary.missingCount} tahapan alur proses yang belum terisi (PIC: ${summary.pendingPics.join(', ')}). Buka sistem untuk melihat detail field yang belum diisi.`,
          icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%23b45309"><path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"/></svg>',
          tag: `trace-missing-${bFull}`,
        });
        notif.onclick = () => {
          window.focus();
          showMissingDataModal.value = true;
        };
        pushNotifSent.value = true;
      } else {
        new Notification(`✓ Data Lengkap: Batch ${bFull}`, {
          body: 'Seluruh tahapan proses dan data verifikasi mutu telah terisi lengkap.',
          icon: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="%23059669"><path d="M5 13l4 4L19 7"/></svg>',
        });
        pushNotifSent.value = true;
      }
    }

    function triggerPushNotification() {
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        sendDesktopPushNotification();
      } else {
        requestBrowserPushNotification();
      }
    }

    function selectCluster(key) {
      selectedClusterKey.value = key;
      updateFlowStagePill();
      setTimeout(updateFlowStagePill, 40);
      setTimeout(updateFlowStagePill, 120);
    }

    async function openTablePreview(tableName, label) {
      previewTableData.tableName = tableName;
      previewTableData.label = label || tableName;
      previewTableData.columns = [];
      previewTableData.rows = [];
      previewTableData.loading = true;
      previewTableData.totalRows = 0;
      previewDrawerOpen.value = true;

      try {
        const res = await fetch(`/api/import/${tableName}/rows?page=1&limit=5`);
        if (!res.ok) throw new Error('Gagal mengambil data preview');
        const d = await res.json();
        previewTableData.columns = d.columns || [];
        previewTableData.rows = d.rows || [];
        previewTableData.totalRows = d.totalRows || 0;
      } catch (err) {
        console.error('Failed to load table preview:', err);
      } finally {
        previewTableData.loading = false;
      }
    }

    function closeTablePreview() {
      previewDrawerOpen.value = false;
    }

    const openProdTables = reactive({});
    const openQcTables = reactive({});
    const openPaTables = reactive({});
    const openCipChecklists = reactive({});
    const showReportCipTable = ref(false);
    const cipChecklistFilter = ref('all');

    // ── Unified Inspector Pop-up Modal State & Methods ──
    const activeInspectModal = ref(null);
    const inspectSearchInput = ref('');
    const inspectSearchQuery = ref('');
    const inspectCipFilter = ref('all');
    let inspectDebounceTimer = null;
    watch(inspectSearchInput, (newVal) => {
      clearTimeout(inspectDebounceTimer);
      inspectDebounceTimer = setTimeout(() => {
        inspectSearchQuery.value = newVal;
      }, 150);
    });

    function openInspectCip(checklistData, customTitle, customSubtitle) {
      if (!checklistData) {
        checklistData = traceResult.value?.pa?.extraction_cip_checklist;
      }
      if (!checklistData) return;
      inspectSearchInput.value = ''; inspectSearchQuery.value = '';
      inspectCipFilter.value = 'all';
      const isCop = (customTitle && customTitle.toLowerCase().includes('cop')) || (checklistData.tableName && checklistData.items && checklistData.items.some(i => i.item && i.item.toLowerCase().includes('cop')));
      activeInspectModal.value = {
        type: isCop ? 'cop' : 'cip',
        title: customTitle ? `${customTitle} (${checklistData.plantName || 'Plant 1'})` : `Checklist CIP & Flushing Area Extraction (${checklistData.plantName || 'Plant 1'})`,
        subtitle: customSubtitle || (isCop ? 'Pengambilan data waktu COP terakhir untuk setiap titik instrument/area sebelum tanggal proses batch.' : 'Pengambilan data waktu CIP/COP terakhir untuk setiap titik instrument/area sebelum tanggal proses batch.'),
        tableName: checklistData.tableName || (String(checklistData.tower).includes('2') ? 'pa_cip_t2' : 'pa_cip_t1'),
        refForm: 'QF/PDQC/SS/010',
        plantName: checklistData.plantName || 'Plant 1',
        totalItems: checklistData.totalItems || (checklistData.items ? checklistData.items.length : 0),
        recordedItems: checklistData.recordedItems || (checklistData.items ? checklistData.items.filter(i => i.status === 'OK').length : 0),
        latestCipDate: checklistData.latestCipDate || '-',
        averages: checklistData.averages || null,
        items: checklistData.items || []
      };
    }

    function openInspectEmp(checklistData, customTitle, subtype) {
      if (!checklistData) return;
      inspectSearchInput.value = ''; inspectSearchQuery.value = '';
      const isExt = subtype === 'external';
      activeInspectModal.value = {
        type: isExt ? 'emp_external' : 'emp_internal',
        title: customTitle || (isExt ? 'Checklist Environmental Swab Eksternal (Pathogen)' : 'Checklist Environmental Swab Internal (Non Pathogen)'),
        subtitle: isExt ? 'Hasil monitoring area sampling eksternal dari database MySQL (Kolom spesifik Salmonella & S.Aureus belum tersedia di tabel DB).' : 'Hasil monitoring mikrobiologi internal (Non-Pathogen) dari database MySQL.',
        tableName: checklistData.tableName || 'pa_emp_t1',
        refForm: checklistData.refForm || (isExt ? 'Form Patogen Eksternal' : 'Form F/QC.2.35'),
        plantName: checklistData.plantName || 'Plant 1',
        totalItems: checklistData.items?.length || 0,
        sessionDate: checklistData.sessionDate || '-',
        items: checklistData.items || []
      };
    }

    function openInspectAbe(checklistData, customTitle) {
      if (!checklistData) return;
      inspectSearchInput.value = ''; inspectSearchQuery.value = '';
      activeInspectModal.value = {
        type: 'abe',
        title: customTitle || 'Checklist Air Bacteria Exposed',
        subtitle: `Hasil monitoring paparan mikrobiologi udara dari database MySQL ${checklistData.tableName || 'pa_abe_t1'}.`,
        tableName: checklistData.tableName || 'pa_abe_t1',
        refForm: checklistData.refForm || 'Form F/QC.2.5',
        plantName: checklistData.plantName || checklistData.tower || 'Tower 1',
        totalItems: checklistData.items?.length || 0,
        sessionDate: checklistData.sessionDate || '-',
        sessionTime: checklistData.sessionTime || '-',
        team: checklistData.team || '-',
        waktuTeam: checklistData.waktuTeam || '-',
        items: checklistData.items || []
      };
    }

    const inspectSearchOpen = ref(false);
    const inspectActiveRowIndex = ref(0);
    const inspectActiveColKey = ref('No');
    const inspectActiveCellCoord = ref('A1');
    const inspectActiveCellValue = ref('');

    function resetInspectSelection() {
      inspectSearchOpen.value = false;
      inspectActiveRowIndex.value = 0;
      inspectActiveColKey.value = 'No';
      inspectActiveCellCoord.value = 'A1';
      inspectActiveCellValue.value = '';
    }

    function selectInspectCell(rowIdx, col, val, rowObj, activeCols) {
      inspectActiveRowIndex.value = rowIdx;
      inspectActiveColKey.value = col;
      const cols = Array.isArray(activeCols) ? activeCols : visibleInspectColumns.value;
      const colIdx = col === 'No' ? 0 : (cols.indexOf(col) + 1);
      const colLetter = getSpreadsheetColLetter(colIdx >= 0 ? colIdx : 0);
      const rowNum = rowObj?.sheet_row ?? rowObj?.id ?? rowObj?.Id ?? (rowIdx + 1);
      inspectActiveCellCoord.value = `${colLetter}${rowNum}`;
      const formatted = col === 'No' ? String(rowNum) : formatParamCell(val, col);
      inspectActiveCellValue.value = `${col}: ${formatted || '-'}`;
    }

    function getLongestContiguousRowRange(rowNums) {
      const sorted = [...new Set(rowNums.filter(n => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
      if (sorted.length === 0) return null;
      let bestStart = sorted[0], bestEnd = sorted[0];
      let curStart = sorted[0], curEnd = sorted[0];
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i] === curEnd + 1) {
          curEnd = sorted[i];
        } else {
          if ((curEnd - curStart) > (bestEnd - bestStart)) {
            bestStart = curStart;
            bestEnd = curEnd;
          }
          curStart = sorted[i];
          curEnd = sorted[i];
        }
      }
      if ((curEnd - curStart) > (bestEnd - bestStart)) {
        bestStart = curStart;
        bestEnd = curEnd;
      }
      return { start: bestStart, end: bestEnd };
    }

    const inspectSheetLink = computed(() => {
      const m = activeInspectModal.value;
      if (!m || !m.tableName) return { url: '', rowNum: null };
      const baseUrl = getTableSheetUrlClient(m.tableName);
      if (!baseUrl) return { url: '', rowNum: null };
      let rows = [];
      if (m.type === 'qc_checklist') {
        rows = (filteredInspectQcRawRows.value && filteredInspectQcRawRows.value.length > 0)
          ? filteredInspectQcRawRows.value
          : (m.rawRows || []);
      } else if (Array.isArray(m.rows) && m.rows.length > 0) {
        rows = (filteredInspectTableRows.value && filteredInspectTableRows.value.length > 0)
          ? filteredInspectTableRows.value
          : m.rows;
      }
      const range = getLongestContiguousRowRange(rows.map(r => Number(r?.sheet_row)));
      if (!range) return { url: baseUrl, rowNum: null };
      const rangeParam = `${range.start}:${range.end}`;
      const rowLabel = range.start === range.end ? `${range.start}` : `${range.start}–${range.end}`;
      return {
        url: `${baseUrl}&range=${rangeParam}`,
        rowNum: rowLabel,
      };
    });

    function openInspectScada(procKey) {
      if (!procKey) return;
      inspectSearchInput.value = ''; inspectSearchQuery.value = '';
      resetInspectSelection();
      const title = getProcessTitleByKey(procKey);
      const columns = getProcessColumnsByKey(procKey);
      const rows = getProcessRowsByKey(procKey);
      const tw = traceResult.value?.input?.tower || traceForm.tower || '1';
      const roastTable = traceResult.value?.roasting?.raw_rows?.[0]?.tabel_asal
        || (String(traceResult.value?.roasting?.mesin || '').toLowerCase().includes('scolari 2')
          ? 'roasting_scolari_2'
          : (String(traceResult.value?.roasting?.mesin || '').toLowerCase().includes('scolari')
            ? 'roasting_scolari_1'
            : 'roasting_probat'));
      const tableNames = {
        dryer: `dryer_tower_${tw}`,
        evaporation: `evaporation_tower_${tw}`,
        extraction: `extraction_tower_${tw}`,
        roasting: roastTable
      };
      activeInspectModal.value = {
        type: 'scada',
        procKey,
        title: `Tabel Parameter Kritis SCADA • ${title}`,
        subtitle: 'Rekaman telemetri parameter operasional mesin aktual dari PLC SCADA / IoT.',
        tableName: tableNames[procKey] || procKey,
        refForm: 'SCADA Telemetry',
        columns,
        rows
      };
    }

    function openInspectProd(flow) {
      if (!flow || !flow.prodTable) return;
      inspectSearchInput.value = ''; inspectSearchQuery.value = '';
      resetInspectSelection();
      const isWater = String(flow.prodTable.tableName || '').includes('fwt');
      activeInspectModal.value = {
        type: isWater ? 'pa_water' : 'prod',
        title: flow.prodTable.title ? flow.prodTable.title : `Tabel Data Produksi • ${flow.flowTitle}`,
        subtitle: isWater
          ? `Data pengujian air proses (WTP) batch ${traceResult.value?.input?.noBatchFull || ''} dari database MySQL (Uji Mingguan Lab & Harian Ekstraksi).`
          : `Data transaksi proses produksi batch ${traceResult.value?.input?.noBatchFull || ''} tersimpan di database MySQL.`,
        tableName: flow.prodTable.tableName,
        refForm: isWater ? 'Form Water Process WTP' : 'PROD LOG',
        columns: flow.prodTable.columns || [],
        rows: flow.prodTable.rows || [],
        averages: flow.prodTable.averages || null
      };
    }

    function isExcludedAvgCol(col) {
      if (!col) return true;
      const lower = String(col).trim().toLowerCase();
      if (lower === 'id' || lower.endsWith('_id') || lower.endsWith(' id')) return true;
      const excludeKeywords = [
        'batch', 'pack', 'box', 'jam', 'tanggal', 'date', 'time', 'stamp', 'mode',
        'produk', 'product', 'bahan', 'percolator', 'silo', 'tank', 'shift',
        'transfer', 'masakan', 'verifikasi', 'status', 'screening', 'ttd',
        'pic', 'operator', 'analisa', 'formula', 'keterangan', 'lokasi', 'action',
        'aksi', 'disposisi', 'note', 'catatan', 'mesin', 'line', 'kategori'
      ];
      if (excludeKeywords.some(kw => lower.includes(kw))) return true;
      if (['fm', 'vis', 'visual', 'fluidity', 'floating', 'floating particles'].includes(lower)) return true;
      return false;
    }

    function parseNumericVal(val) {
      if (val === null || val === undefined) return null;
      if (typeof val === 'number') return isNaN(val) ? null : val;
      const s = String(val).trim().replace(',', '.');
      if (s === '' || s === '-' || s === 'null') return null;
      const m = s.match(/^-?\d+(\.\d+)?/);
      if (!m) return null;
      const num = parseFloat(m[0]);
      return isNaN(num) ? null : num;
    }

    function computeTableAverages(rows, cols, precomputed = null) {
      const avgs = {};
      if (!rows || rows.length === 0 || !cols) {
        return precomputed && typeof precomputed === 'object' ? { ...precomputed } : avgs;
      }
      for (const col of cols) {
        if (precomputed && precomputed[col] !== undefined && precomputed[col] !== null) {
          avgs[col] = String(precomputed[col]);
          continue;
        }
        if (isExcludedAvgCol(col)) continue;
        let sum = 0, count = 0;
        for (const r of rows) {
          const n = parseNumericVal(r[col]);
          if (n !== null && n > 0) {
            sum += n;
            count++;
          }
        }
        if (count > 0) {
          const avg = sum / count;
          const lower = col.toLowerCase();
          let formatted;
          if (lower.includes('ph')) {
            formatted = avg % 1 === 0 ? String(avg) : avg.toFixed(3);
          } else {
            formatted = avg % 1 === 0 ? String(avg) : avg.toFixed(2);
          }
          if (formatted.includes('.') && formatted.endsWith('00')) formatted = formatted.slice(0, -3);
          else if (formatted.includes('.') && formatted.endsWith('0')) formatted = formatted.slice(0, -1);
          avgs[col] = formatted;
        }
      }
      return avgs;
    }

    function openInspectQc(flowOrTable) {
      const table = flowOrTable?.qcTable || (flowOrTable?.rows ? flowOrTable : null);
      if (!table || !table.rows) return;
      inspectSearchInput.value = ''; inspectSearchQuery.value = '';
      resetInspectSelection();
      const cols = table.columns || (table.rows[0] ? Object.keys(table.rows[0]) : []);
      const rows = table.rows || [];
      const avgs = computeTableAverages(rows, cols, table.averages);
      activeInspectModal.value = {
        type: 'qc',
        title: table.title || `Tabel Pengujian Mutu (QC) • ${flowOrTable?.flowTitle || table.tableName}`,
        subtitle: 'Hasil analisa laboratorium Quality Control untuk parameter mutu batch terkait.',
        tableName: table.tableName,
        refForm: table.refForm || 'QC LAB',
        columns: cols,
        rows: rows,
        averages: avgs
      };
    }

    const inspectQcMode = ref('checklist'); // 'checklist' | 'raw'

    function openInspectQcChecklist(param, customTitle) {
      const checklist = param?.qcChecklist || param;
      if (!checklist || !checklist.items) return;
      inspectSearchInput.value = ''; inspectSearchQuery.value = '';
      resetInspectSelection();
      inspectQcMode.value = 'checklist';
      activeInspectModal.value = {
        type: 'qc_checklist',
        title: customTitle || checklist.title || 'Checklist Pengujian Mutu (QC)',
        subtitle: checklist.subtitle || 'Hasil evaluasi pengujian mutu laboratorium Quality Control dari tabel MySQL.',
        tableName: checklist.tableName || 'qc_table',
        refForm: checklist.refForm || 'Form QF/PDQC/QC/016',
        totalItems: checklist.totalItems || (checklist.items?.length || 0),
        sessionDate: checklist.sessionDate || '-',
        analisQc: checklist.analisQc || 'Data tidak ditemukan di database',
        items: checklist.items || [],
        rawRows: checklist.rawRows || [],
        rawColumns: checklist.rawColumns || (checklist.rawRows?.[0] ? Object.keys(checklist.rawRows[0]) : [])
      };
    }

    function openInspectPa(param) {
      const table = param?.paTable || param;
      if (!table || !table.rows) return;
      inspectSearchInput.value = ''; inspectSearchQuery.value = '';
      resetInspectSelection();
      activeInspectModal.value = {
        type: 'pa',
        title: table.title || `Tabel Sanitasi & Jaminan Mutu (PA) • ${param.flowTitle || 'PA'}`,
        subtitle: 'Pencatatan monitoring mikrobiologi dan sanitasi Product Assurance dari database MySQL.',
        tableName: table.tableName,
        refForm: 'PA LOG',
        columns: table.columns || [],
        rows: table.rows || [],
        averages: table.averages || null
      };
    }

    function openInspectFromReview(section) {
      const allRows = Array.isArray(section?.rows) ? section.rows : [];
      if (!allRows.length) return;
      inspectSearchInput.value = ''; inspectSearchQuery.value = '';
      inspectCalcMode.value = 'none';
      resetInspectSelection();

      const groupMap = new Map();
      for (const row of allRows) {
        const src = String(row?._sumber || section?.id || 'bukti_mysql').trim();
        if (!groupMap.has(src)) groupMap.set(src, []);
        groupMap.get(src).push(row);
      }

      const role = String(section?.role || '').toLowerCase();
      const sourceTabs = Array.from(groupMap.entries()).map(([tblName, rows], idx) => {
        const colSet = new Set();
        rows.forEach((r) => {
          Object.keys(r || {}).forEach((k) => {
            if (k !== '_sumber') colSet.add(k);
          });
        });
        const columns = Array.from(colSet);
        const lowerTbl = tblName.toLowerCase();
        const type = (lowerTbl.startsWith('qc_') || role === 'qc')
          ? 'qc'
          : (lowerTbl.includes('fwt') ? 'pa_water' : (role === 'pa' ? 'pa' : 'prod'));
        const averages = (type === 'qc' || lowerTbl.includes('fwt'))
          ? computeTableAverages(rows, columns)
          : null;
        return {
          index: idx,
          tableName: tblName,
          label: tblName,
          type,
          columns,
          rows,
          averages,
        };
      });

      const first = sourceTabs[0];
      const baseTitle = section?.title || section?.label || section?.id || 'Bukti Sumber MySQL';
      activeInspectModal.value = {
        type: first.type,
        title: `Bukti Sumber MySQL • ${baseTitle}`,
        subtitle: `Rekaman asli database MySQL untuk blok ${baseTitle} (${allRows.length} baris).`,
        tableName: first.tableName,
        refForm: String(section?.role || 'MYSQL').toUpperCase(),
        columns: first.columns,
        rows: first.rows,
        averages: first.averages,
        sourceTabs: sourceTabs.length > 1 ? sourceTabs : null,
        activeSourceTab: 0,
      };
    }

    function switchInspectSourceTab(tabIndex) {
      const m = activeInspectModal.value;
      if (!m || !Array.isArray(m.sourceTabs)) return;
      const tab = m.sourceTabs[tabIndex];
      if (!tab) return;
      inspectSearchInput.value = ''; inspectSearchQuery.value = '';
      resetInspectSelection();
      activeInspectModal.value = {
        ...m,
        type: tab.type,
        tableName: tab.tableName,
        columns: tab.columns,
        rows: tab.rows,
        averages: tab.averages,
        activeSourceTab: tabIndex,
      };
    }

    function openInspectFromReviewItem(btn) {
      if (!btn || btn.disabled) return;
      switch (btn.kind) {
        case 'cip':
          openInspectCip(btn.payload, btn.title);
          break;
        case 'emp_internal':
          openInspectEmp(btn.payload, btn.title, 'internal');
          break;
        case 'emp_external':
          openInspectEmp(btn.payload, btn.title, 'external');
          break;
        case 'abe':
          openInspectAbe(btn.payload, btn.title);
          break;
        case 'pa':
          openInspectPa(btn.payload);
          break;
        case 'qc':
          openInspectQc(btn.payload);
          break;
        case 'prod':
          openInspectProd(btn.payload);
          break;
        case 'raw':
        default:
          openInspectFromReview(btn.payload);
          break;
      }
    }

    function closeInspectModal() {
      activeInspectModal.value = null;
      activeModalProcess.value = null;
      inspectSearchInput.value = ''; inspectSearchQuery.value = '';
      inspectCalcMode.value = 'none';
      resetInspectSelection();
    }

    const shouldShowInspectAverages = computed(() => {
      if (!activeInspectModal.value) return false;
      const type = activeInspectModal.value.type;
      const tbl = String(activeInspectModal.value.tableName || '').toLowerCase();
      // QC laboratory testing tables require averages per batch inspection
      if (type === 'qc') return true;
      // Water treatment (pa_fwt) tables require averages for daily shift water parameters
      if (tbl.includes('fwt')) return true;
      return false;
    });

    const inspectTableAverages = computed(() => {
      if (!activeInspectModal.value || !shouldShowInspectAverages.value) return {};
      const rows = filteredInspectTableRows.value || [];
      const cols = activeInspectModal.value.columns || [];
      const pre = activeInspectModal.value.averages;
      if (rows.length === 0) return pre || {};
      return computeTableAverages(rows, cols, pre);
    });

    const inspectCalcMode = ref('none'); // 'none' | 'avg' | 'sum' | 'min' | 'max' | 'count' | 'count_num'

    function parseStrictInspectNumber(rawVal, colName) {
      const disp = colName === 'Kategori'
        ? ''
        : formatParamCell(rawVal, colName);
      if (disp === '' || disp === '-') return { isEmpty: true, num: null };
      const normalized = disp.replace(',', '.').trim();
      if (/^-?\d+(?:\.\d+)?$/.test(normalized)) {
        const n = Number(normalized);
        if (!isNaN(n) && isFinite(n)) return { isEmpty: false, num: n };
      }
      return { isEmpty: false, num: null };
    }

    const inspectCalculations = computed(() => {
      const mode = inspectCalcMode.value;
      if (mode === 'none' || !activeInspectModal.value) return {};
      const isQcRaw = activeInspectModal.value.type === 'qc_checklist' && inspectQcMode.value === 'raw';
      const rows = isQcRaw ? (filteredInspectQcRawRows.value || []) : (filteredInspectTableRows.value || []);
      const cols = isQcRaw ? (visibleInspectQcRawColumns.value || []) : (activeInspectModal.value.columns || []);
      if (cols.length === 0) return {};

      const res = {};
      for (const col of cols) {
        let nonEmptyCount = 0;
        const nums = [];
        for (const r of rows) {
          if (col === 'Kategori') {
            nonEmptyCount++;
            continue;
          }
          const parsed = parseStrictInspectNumber(r[col], col);
          if (!parsed.isEmpty) {
            nonEmptyCount++;
            if (parsed.num !== null) nums.push(parsed.num);
          }
        }

        if (mode === 'count') {
          res[col] = String(nonEmptyCount);
          res['_counta_' + col] = true;
          continue;
        }

        if (mode === 'count_num') {
          res[col] = String(nums.length);
          continue;
        }

        // Persis seperti Google Sheets:
        // Jika seluruh sel berisi di kolom ini adalah angka -> hitung Avg / Sum / Min / Max.
        // Jika ada teks/tanggal/jam/campuran atau kolom kosong -> hitung jumlah sel berisi (COUNTA).
        if (nonEmptyCount === 0 || nums.length < nonEmptyCount) {
          res[col] = String(nonEmptyCount);
          res['_counta_' + col] = true;
          continue;
        }

        if (mode === 'sum') {
          const sum = nums.reduce((a, b) => a + b, 0);
          res[col] = sum % 1 === 0
            ? sum.toLocaleString('id-ID')
            : sum.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        } else if (mode === 'avg') {
          const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
          const isPh = col.toLowerCase().includes('ph');
          res[col] = avg % 1 === 0
            ? String(avg)
            : avg.toLocaleString('id-ID', { minimumFractionDigits: isPh ? 3 : 2, maximumFractionDigits: isPh ? 3 : 2 });
        } else if (mode === 'min') {
          const min = Math.min(...nums);
          res[col] = min % 1 === 0
            ? min.toLocaleString('id-ID')
            : min.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        } else if (mode === 'max') {
          const max = Math.max(...nums);
          res[col] = max % 1 === 0
            ? max.toLocaleString('id-ID')
            : max.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }
      }
      return res;
    });

    const explorerCalcMode = ref('none'); // 'none' | 'sum' | 'avg' | 'min' | 'max' | 'count' | 'count_num'

    function getCalcModeLabel(mode) {
      const map = {
        sum: 'Jumlah',
        avg: 'Rata-rata',
        min: 'Min',
        max: 'Maks',
        count: 'Cell Berisi',
        count_num: 'Cell Angka'
      };
      return map[mode] || mode;
    }

    const explorerCalculations = computed(() => {
      const mode = explorerCalcMode.value;
      if (mode === 'none') return {};
      const rows = picTableRows.value || [];
      const cols = picTableColumns.value || [];
      if (rows.length === 0 || cols.length === 0) return {};

      const res = {};
      for (const col of cols) {
        if (mode === 'count') {
          let count = 0;
          for (const r of rows) {
            const v = r[col];
            if (v !== null && v !== undefined && String(v).trim() !== '' && String(v).trim() !== '-') count++;
          }
          res[col] = String(count);
          continue;
        }

        const nums = [];
        for (const r of rows) {
          const n = parseNumericVal(r[col]);
          if (n !== null) nums.push(n);
        }

        if (mode === 'count_num') {
          res[col] = String(nums.length);
          continue;
        }

        if (nums.length === 0 || isExcludedAvgCol(col)) {
          res[col] = '-';
          continue;
        }

        if (mode === 'sum') {
          const sum = nums.reduce((a, b) => a + b, 0);
          res[col] = sum % 1 === 0
            ? sum.toLocaleString('id-ID')
            : sum.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        } else if (mode === 'avg') {
          const avg = nums.reduce((a, b) => a + b, 0) / nums.length;
          const isPh = col.toLowerCase().includes('ph');
          res[col] = avg % 1 === 0
            ? String(avg)
            : avg.toLocaleString('id-ID', { minimumFractionDigits: isPh ? 3 : 2, maximumFractionDigits: isPh ? 3 : 2 });
        } else if (mode === 'min') {
          const min = Math.min(...nums);
          res[col] = min % 1 === 0
            ? min.toLocaleString('id-ID')
            : min.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        } else if (mode === 'max') {
          const max = Math.max(...nums);
          res[col] = max % 1 === 0
            ? max.toLocaleString('id-ID')
            : max.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }
      }
      return res;
    });

    const picTableAverages = computed(() => {
      const rows = picTableRows.value || [];
      const cols = picTableColumns.value || [];
      if (rows.length === 0 || cols.length === 0) return {};
      return computeTableAverages(rows, cols);
    });

    const filteredInspectCipItems = computed(() => {
      if (!activeInspectModal.value || (activeInspectModal.value.type !== 'cip' && activeInspectModal.value.type !== 'cop')) return [];
      const items = activeInspectModal.value.items || [];
      let res = items;
      const f = inspectCipFilter.value;
      if (f === 'swab') res = res.filter(i => (i.swabTarget && i.swabTarget !== '-') || (i.swabResult && i.swabResult !== '-') || i.stage === 'Swab ATP');
      else if (f === 'lt1') res = res.filter(i => i.floor && i.floor.includes('Lt. 1'));
      else if (f === 'lt2') res = res.filter(i => i.floor && i.floor.includes('Lt. 2'));
      else if (f === 'lt3') res = res.filter(i => i.floor && !i.floor.includes('Lt. 1') && !i.floor.includes('Lt. 2'));

      const q = String(inspectSearchQuery.value || '').trim().toLowerCase();
      if (q) {
        res = res.filter(i =>
          String(i.item || '').toLowerCase().includes(q) ||
          String(i.peralatan || '').toLowerCase().includes(q) ||
          String(i.floor || '').toLowerCase().includes(q) ||
          String(i.waktu || '').toLowerCase().includes(q) ||
          String(i.waktuCip || '').toLowerCase().includes(q) ||
          String(i.phLab || '').toLowerCase().includes(q) ||
          String(i.swabResult || '').toLowerCase().includes(q)
        );
      }
      return res;
    });

    const filteredInspectEmpItems = computed(() => {
      if (!activeInspectModal.value || (activeInspectModal.value.type !== 'emp_internal' && activeInspectModal.value.type !== 'emp_external')) return [];
      const items = activeInspectModal.value.items || [];
      const q = String(inspectSearchQuery.value || '').trim().toLowerCase();
      if (!q) return items;
      return items.filter(i =>
        String(i.titikUji || '').toLowerCase().includes(q) ||
        String(i.tanggal || '').toLowerCase().includes(q) ||
        String(i.team || '').toLowerCase().includes(q) ||
        String(i.jam || '').toLowerCase().includes(q) ||
        String(i.area || '').toLowerCase().includes(q) ||
        String(i.zona || '').toLowerCase().includes(q)
      );
    });

    const filteredInspectAbeItems = computed(() => {
      if (!activeInspectModal.value || activeInspectModal.value.type !== 'abe') return [];
      const items = activeInspectModal.value.items || [];
      const q = String(inspectSearchQuery.value || '').trim().toLowerCase();
      if (!q) return items;
      return items.filter(i =>
        String(i.room || '').toLowerCase().includes(q) ||
        String(i.titikUji || '').toLowerCase().includes(q) ||
        String(i.code || '').toLowerCase().includes(q) ||
        String(i.team || '').toLowerCase().includes(q) ||
        String(i.waktu || '').toLowerCase().includes(q) ||
        String(i.tpc || '').toLowerCase().includes(q) ||
        String(i.ym || '').toLowerCase().includes(q)
      );
    });

    const filteredInspectTableRows = computed(() => {
      if (!activeInspectModal.value || !activeInspectModal.value.rows) return [];
      const rows = activeInspectModal.value.rows;
      const q = String(inspectSearchQuery.value || '').trim().toLowerCase();
      if (!q) return rows;
      return rows.filter(r => {
        return Object.values(r).some(v => String(v || '').toLowerCase().includes(q));
      });
    });

    const filteredInspectQcItems = computed(() => {
      if (!activeInspectModal.value || activeInspectModal.value.type !== 'qc_checklist') return [];
      const items = activeInspectModal.value.items || [];
      const q = String(inspectSearchQuery.value || '').trim().toLowerCase();
      if (!q) return items;
      return items.filter(it =>
        String(it.parameter || '').toLowerCase().includes(q) ||
        String(it.category || '').toLowerCase().includes(q) ||
        String(it.standar || '').toLowerCase().includes(q) ||
        String(it.hasil || '').toLowerCase().includes(q) ||
        String(it.status || '').toLowerCase().includes(q)
      );
    });

    const filteredInspectQcRawRows = computed(() => {
      if (!activeInspectModal.value || activeInspectModal.value.type !== 'qc_checklist') return [];
      const rows = activeInspectModal.value.rawRows || [];
      const q = String(inspectSearchQuery.value || '').trim().toLowerCase();
      if (!q) return rows;
      return rows.filter(r => Object.values(r).some(v => String(v || '').toLowerCase().includes(q)));
    });

    const visibleInspectColumns = computed(() => {
      const cols = activeInspectModal.value?.columns || [];
      return cols.filter(c => {
        const lc = String(c).trim().toLowerCase();
        return lc !== 'id' && lc !== 'sheet_row' && lc !== '_sumber';
      });
    });

    const visibleInspectQcRawColumns = computed(() => {
      const cols = activeInspectModal.value?.rawColumns || [];
      return cols.filter(c => {
        const lc = String(c).trim().toLowerCase();
        return lc !== 'id' && lc !== 'sheet_row';
      });
    });

    function toggleFlowCipChecklist(flow) {
      if (flow?.cipChecklist) openInspectCip(flow.cipChecklist);
    }

    function setCipChecklistFilter(f) {
      inspectCipFilter.value = f;
      cipChecklistFilter.value = f;
    }

    function filteredCipItems(items) {
      if (!items || !Array.isArray(items)) return [];
      const f = cipChecklistFilter.value;
      if (f === 'swab') return items.filter(i => i.swabTarget && i.swabTarget !== '-');
      if (f === 'lt1') return items.filter(i => i.floor && i.floor.includes('Lt. 1'));
      if (f === 'lt2') return items.filter(i => i.floor && i.floor.includes('Lt. 2'));
      if (f === 'lt3') return items.filter(i => i.floor && !i.floor.includes('Lt. 1') && !i.floor.includes('Lt. 2'));
      return items;
    }

    function toggleFlowProdTable(flow) {
      if (flow?.prodTable) openInspectProd(flow);
    }

    function toggleFlowQcTable(flow) {
      if (flow?.qcTable) openInspectQc(flow);
    }

    function toggleFlowPaTable(flow) {
      if (flow?.paTable) openInspectPa(flow);
    }

    function cleanSectionTitle(title) {
      if (!title) return '';
      return String(title)
        .replace(/\s*\((?:PIC\s+)?(?:Produksi|QC|PA|RMW|UPBM|FGW|Laboratorium QC|QC Kedatangan|PIC RMW|PIC UPBM|PIC FGW|PIC PA)\)\s*$/i, '')
        .trim();
    }

    function getProdRole(flow) {
      if (flow?.prodRole) return flow.prodRole;
      if (flow?.pic?.pa && !flow?.pic?.operasional) return 'PA';
      return 'Produksi';
    }

    const PROD_CONTAINER_THEMES = {
      PA: {
        box: 'border-blue-300 bg-blue-50/50',
        border: 'border-blue-200',
        dot: 'bg-blue-600 ring-blue-100',
        dotSolid: 'bg-blue-600',
        badge: 'bg-blue-100 text-blue-950 border-blue-300',
        btn: 'hover:bg-blue-50 text-blue-950 border-blue-300',
        btnIcon: 'text-blue-700',
        btnCount: 'bg-blue-100 text-blue-950 border-blue-200',
        btnTag: 'bg-blue-600',
        secRef: 'bg-blue-100/70 text-blue-950 border-blue-300',
        secBadge: 'bg-blue-100/40 text-blue-900 border-blue-200',
        picBox: 'border-blue-300 text-blue-950',
        picLabel: 'text-blue-900',
        picValue: 'text-blue-950',
      },
      FGW: {
        box: 'border-[#D6B8A3] bg-[#FBF7F4]',
        border: 'border-[#E6CFC0]',
        dot: 'bg-[#5C3A21] ring-[#EFE2D8]',
        dotSolid: 'bg-[#5C3A21]',
        badge: 'bg-[#F3E8DF] text-[#3E2412] border-[#D6B8A3]',
        btn: 'hover:bg-[#F7EFE8] text-[#3E2412] border-[#D6B8A3]',
        btnIcon: 'text-[#5C3A21]',
        btnCount: 'bg-[#F3E8DF] text-[#3E2412] border-[#DFC7B5]',
        btnTag: 'bg-[#5C3A21]',
        secRef: 'bg-[#F3E8DF]/80 text-[#3E2412] border-[#D6B8A3]',
        secBadge: 'bg-[#F3E8DF]/50 text-[#5C3A21] border-[#E6CFC0]',
        picBox: 'border-[#D6B8A3] text-[#3E2412]',
        picLabel: 'text-[#5C3A21]',
        picValue: 'text-[#3E2412]',
      },
      RMW: {
        box: 'border-violet-300 bg-violet-50/50',
        border: 'border-violet-200',
        dot: 'bg-violet-600 ring-violet-100',
        dotSolid: 'bg-violet-600',
        badge: 'bg-violet-100 text-violet-950 border-violet-300',
        btn: 'hover:bg-violet-50 text-violet-950 border-violet-300',
        btnIcon: 'text-violet-700',
        btnCount: 'bg-violet-100 text-violet-950 border-violet-200',
        btnTag: 'bg-violet-600',
        secRef: 'bg-violet-100/70 text-violet-950 border-violet-300',
        secBadge: 'bg-violet-100/40 text-violet-900 border-violet-200',
        picBox: 'border-violet-300 text-violet-950',
        picLabel: 'text-violet-900',
        picValue: 'text-violet-950',
      },
      Produksi: {
        box: 'border-emerald-300 bg-emerald-50/50',
        border: 'border-emerald-200',
        dot: 'bg-emerald-600 ring-emerald-100',
        dotSolid: 'bg-emerald-600',
        badge: 'bg-emerald-100 text-emerald-950 border-emerald-300',
        btn: 'hover:bg-emerald-50 text-emerald-950 border-emerald-300',
        btnIcon: 'text-emerald-700',
        btnCount: 'bg-emerald-100 text-emerald-950 border-emerald-200',
        btnTag: 'bg-emerald-600',
        secRef: 'bg-emerald-100/70 text-emerald-950 border-emerald-300',
        secBadge: 'bg-emerald-100/40 text-emerald-900 border-emerald-200',
        picBox: 'border-emerald-300 text-emerald-950',
        picLabel: 'text-emerald-900',
        picValue: 'text-emerald-950',
      },
    };

    function getProdTheme(flow) {
      const role = getProdRole(flow);
      return PROD_CONTAINER_THEMES[role] || PROD_CONTAINER_THEMES.Produksi;
    }

    function getQcRole(flow) {
      if (flow?.qcRole) return flow.qcRole;
      if (flow?.pic?.pa && !flow?.pic?.qc) return 'PA';
      return 'QC';
    }

    function formatMetricVal(val) {
      if (val === null || val === undefined || val === '') return '';
      const s = String(val).trim();
      const lower = s.toLowerCase();
      if (
        s === '-' ||
        s === '(-)' ||
        lower.includes('tidak ditemukan') ||
        lower.includes('belum ada di database') ||
        lower === 'null' ||
        lower === 'undefined'
      ) {
        return '';
      }
      return s;
    }

    function splitFieldItems(val) {
      const formatted = formatMetricVal(val);
      if (!formatted) return [];
      const s = String(formatted).trim();
      const parts = s.split(/\s*;\s*|,\s+(?!PT\b|CV\b|TBK\b|LTD\b)/i).map((x) => x.trim()).filter(Boolean);
      return parts.length > 1 ? parts : [];
    }

    function isMissingVal(val) {
      return formatMetricVal(val) === '';
    }

    const openRawTables = reactive({});
    const flowRawDataCache = ref({});
    const flowRawLoading = reactive({});

    function getFlowProcessKey(flow) {
      if (flow?.processKey) return flow.processKey;
      const num = String(flow?.flowNumber || '');
      if (num.includes('8') || num.includes('9') || num.includes('10') || num.includes('11')) return 'roasting';
      if (num.includes('6') || num.includes('7')) return 'extraction';
      if (num.includes('5') || num.includes('3')) return 'evaporation';
      if (num.includes('4')) return 'dryer';
      if (num.includes('2') || num.includes('12') || num.includes('1')) return 'packing';
      return '';
    }

    function getFlowColumns(flow) {
      if (!flow) return [];
      const p = getFlowProcessKey(flow);
      if (p && traceResult.value?.[p]?.columns?.length > 0) {
        return traceResult.value[p].columns;
      }
      if (flow.tableKey && flowRawDataCache.value[flow.tableKey]?.columns?.length > 0) {
        return flowRawDataCache.value[flow.tableKey].columns;
      }
      return [];
    }

    function getFlowRows(flow) {
      if (!flow) return [];
      const p = getFlowProcessKey(flow);
      if (p && traceResult.value?.[p]?.raw_rows?.length > 0) {
        return traceResult.value[p].raw_rows;
      }
      if (flow.tableKey && flowRawDataCache.value[flow.tableKey]?.rows?.length > 0) {
        return flowRawDataCache.value[flow.tableKey].rows;
      }
      return [];
    }

    async function toggleFlowRawTable(flow) {
      if (!flow || !flow.flowNumber) return;
      const key = flow.flowNumber;
      openRawTables[key] = !openRawTables[key];

      if (openRawTables[key]) {
        const rows = getFlowRows(flow);
        if (rows.length === 0 && flow.tableKey) {
          flowRawLoading[key] = true;
          try {
            const res = await fetch(`/api/import/${flow.tableKey}/rows?page=1&limit=50`);
            if (res.ok) {
              const data = await res.json();
              flowRawDataCache.value[flow.tableKey] = {
                columns: data.columns || [],
                rows: data.rows || [],
              };
            }
          } catch (err) {
            console.error('Error fetching raw rows for flow:', flow.title, err);
          } finally {
            flowRawLoading[key] = false;
          }
        }
      }
    }

    const flowSections = computed(() => {
      const baseSections = window.FLOW_SECTIONS || [];
      const d = traceResult.value;
      const deliveries = d?.rmw?.deliveries;
      const dist = d?.distribusi;

      return baseSections.map(sec => {
        if (sec.name === 'DISTRIBUSI' && dist && dist.raw_rows?.length) {
          const fgwBlock = sec.blocks ? sec.blocks[0] : null;
          const qcBlock = sec.blocks ? sec.blocks[1] : null;
          if (!fgwBlock) return sec;

          let items = [...(fgwBlock.items || [])];
          if (dist.status_pengiriman !== 'BELUM_DIKIRIM') {
            const shippedKeys = new Set(['dist_posisi_produk', 'dist_waktu_pengiriman', 'dist_no_sj', 'dist_no_truk', 'dist_jumlah', 'dist_tujuan']);
            items = items.filter(it => shippedKeys.has(it.key));
          }
          const updatedFgwBlock = { ...fgwBlock, items };
          const qcItems = qcBlock ? qcBlock.items : [];
          return { ...sec, totalRows: items.length + qcItems.length, blocks: [updatedFgwBlock, qcBlock].filter(Boolean) };
        }

        if (sec.name !== 'INCOMING BAHAN' || !Array.isArray(deliveries) || deliveries.length === 0) {
          return sec;
        }

        const rmwBlock = sec.blocks ? sec.blocks[0] : null;
        const qcBlock = sec.blocks ? sec.blocks[1] : null;

        if (!rmwBlock) return sec;

        const newRmwItems = [];
        deliveries.forEach((del, dIdx) => {
          const batchNum = dIdx + 1;
          const isSingle = deliveries.length === 1;
          const badgeText = isSingle ? '' : `Armada #${batchNum}`;

          newRmwItems.push(
            {
              label: 'Tanggal kedatangan',
              isHeader: false,
              directValue: del.tgl || '-',
              batchBadge: badgeText,
              batchNumber: batchNum,
              isFirstOfBatch: true,
            },
            {
              label: 'Jenis bahan',
              isHeader: false,
              directValue: del.jenis_bahan || '-',
            },
            {
              label: 'Nama supplier',
              isHeader: false,
              directValue: del.supplier || '-',
            },
            {
              label: 'Nomor truk',
              isHeader: false,
              directValue: del.no_pol || '-',
            },
            {
              label: 'Nomor Surat Jalan',
              isHeader: false,
              directValue: del.surat_jalan || '-',
            },
            {
              label: 'Jumlah (kg)',
              isHeader: false,
              directValue: del.jumlah_kg ? `${del.jumlah_kg_formatted || del.jumlah_kg} KG` : '-',
            },
            {
              label: 'Verifikasi kondisi truk',
              isHeader: false,
              directValue: del.status_mutu || 'OK',
            },
            {
              label: 'Tanggal serah terima ke UPBM',
              isHeader: false,
              directValue: del.tgl_serah_terima || '-',
            },
            {
              label: 'PIC RMW',
              isHeader: false,
              directValue: del.pic || 'Data tidak ditemukan',
              isLastOfBatch: dIdx < deliveries.length - 1,
            }
          );
        });

        const updatedRmwBlock = {
          ...rmwBlock,
          items: newRmwItems,
        };

        const qcItems = qcBlock ? qcBlock.items : [];
        const totalRows = newRmwItems.length + qcItems.length;

        return {
          ...sec,
          totalRows,
          blocks: [updatedRmwBlock, qcBlock].filter(Boolean),
        };
      });
    });

    const today = computed(() => {
      const d = new Date();
      return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    });

    // ── AUDIT TIMER (GLOBAL / ACTIVE SYNC) ──

    const auditTimer = reactive({
      status: 'idle', // 'idle' | 'running' | 'completed'
      startTime: null,
      endTime: null,
      elapsedSeconds: 0,
      intervalId: null,
    });

    const showAuditDetails = ref(false);

    // ══════════════════════════════════════════════════════════════
    // SISTEM WORK ORDER TRACEABILITY MULTI-SESI (FORM F/QC/01.030)
    // ══════════════════════════════════════════════════════════════
    const traceabilitySessions = reactive([]);
    const savedActiveSessionId = (() => {
      try { return localStorage.getItem('traceability_active_session_id'); } catch { return null; }
    })();
    const activeSessionId = ref(savedActiveSessionId); // null = tampilkan Hub Daftar Work Order

    watch(activeSessionId, (newId) => {
      try {
        if (newId) {
          localStorage.setItem('traceability_active_session_id', newId);
        } else {
          localStorage.removeItem('traceability_active_session_id');
        }
      } catch {}
    });
    const showNewSessionModal = ref(false);
    const newSessionStep = ref(1); // 1 = Info Pelaksanaan (Gambar 2), 2 = Konfigurasi Penelusuran (Gambar 3)
    const newSessionMode = ref('create'); // 'create' | 'edit'
    const reportViewMode = ref('log'); // 'log' = Tabel Riwayat Log Operasional (Default Awal), 'document' = Dokumen Form F/QC/01.030

    const draftSession = reactive({
      id: '',
      code: '',
      area: 'SJA Sukodono',
      tanggalPelaksanaan: '',
      picPelaksana: 'Frengky Wahyudi',
      fstl: 'Suhendar Adikusuma',
      auditor: 'Pak Armando\nIbu Asih',
      auditee: 'Meisy, Dini, Udin, Yolanda',
      scenario: 'Simulasi traceability untuk audit eksternal FSSC',
      gambarProduk: 'Terlampir pada berkas sistem',
      catatan: 'Data penarikan traceability divalidasi dan diambil langsung dari database sistem operasional SCADA PIC Produksi PT. Santos Jaya Abadi.',
      jenis: 'Backward', // 'Backward' | 'Forward'
      noBatch: '',
      batchNumber: '',
      tower: '1',
      tahun: 2026,
      forward: {
        kategoriProduk: 'Instant Coffee',
        tahunKedatangan: '',
        supplier: '',
        jenisKopi: '',
        truckKey: '',
        tanggalMasuk: '',
        tanggalDmy: '',
        noPol: '',
        suratJalanList: '',
        namaBahan: '',
        supplierBahan: '',
        tglKedatangan: '',
        lokasiBahan: 'Gudang GBB / Silo UPBM',
      },
    });

    const activeSession = computed(() => {
      if (!activeSessionId.value) return null;
      return traceabilitySessions.find(s => s.id === activeSessionId.value) || null;
    });

    const forwardModule = window.useForwardTrace
      ? window.useForwardTrace({
          Vue,
          draftSession,
          showNewSessionModal,
          activeSession,
          activeTab,
          getTraceForm: () => traceForm,
          traceResult,
          doTrace: (...args) => doTrace(...args),
        })
      : {};

    const sessionStats = computed(() => {
      const total = traceabilitySessions.length;
      const completed = traceabilitySessions.filter(s => s.status === 'completed').length;
      const running = traceabilitySessions.filter(s => s.status === 'running').length;
      const draft = traceabilitySessions.filter(s => s.status === 'draft' || !s.status).length;
      return { total, completed, running, draft };
    });

    async function syncSessionToDB(session) {
      if (!session || !session.id) return;
      try {
        const clone = JSON.parse(JSON.stringify(session));
        delete clone.forwardResult;
        delete clone.traceResult;
        if (clone.timer) clone.timer.intervalId = null;
        await fetch('/api/trace/work-orders', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
          body: JSON.stringify(clone)
        });
      } catch (e) {
        console.warn('[WorkOrder] Gagal sync ke database:', e);
      }
    }

    async function fetchWorkOrdersFromDB() {
      try {
        const res = await fetch('/api/trace/work-orders');
        if (res.ok) {
          const data = await res.json();
          if (data.success && Array.isArray(data.workOrders) && data.workOrders.length > 0) {
            const now = Date.now();
            data.workOrders.forEach(s => {
              if (s.status === 'running' || s.timer?.status === 'running') {
                const start = s.timer?.startTime ? new Date(s.timer.startTime).getTime() : null;
                if (start && !isNaN(start)) {
                  if (!s.timer) s.timer = {};
                  s.timer.status = 'running';
                  s.status = 'running';
                  s.timer.elapsedSeconds = Math.max(0, Math.floor((now - start) / 1000));
                }
              }
            });
            traceabilitySessions.splice(0, traceabilitySessions.length, ...data.workOrders);
            if (activeSessionId.value) {
              const matched = traceabilitySessions.find(x => x.id === activeSessionId.value);
              if (matched) openSession(matched);
            }
            return true;
          }
        }
      } catch (err) {
        console.warn('[WorkOrder] Gagal memuat dari DB:', err);
      }
      return false;
    }

    function extractBatchNum(str) {
      if (!str) return null;
      const match = String(str).match(/([a-zA-Z]?)\s*(\d+)/);
      return match ? parseInt(match[2], 10) : null;
    }

    function syncSessionToGlobal(s) {
      if (!s) return;
      auditSession.area = s.area || 'SJA Sukodono';
      auditSession.tanggalPelaksanaan = s.tanggalPelaksanaan || today.value;
      auditSession.jenis = s.jenis || 'Backward';
      auditSession.picPelaksana = s.picPelaksana || 'Frengky Wahyudi';
      auditSession.scenario = s.scenario || '';
      auditSession.auditor = s.auditor || '';
      auditSession.auditee = s.auditee || '';
      auditSession.fstl = s.fstl || '';
      auditSession.gambarProduk = s.gambarProduk || 'Terlampir pada berkas sistem';
      auditSession.catatan = s.catatan || '';
      auditSession.manualWaktuStart = s.manualWaktuStart || '';
      auditSession.manualWaktuEnd = s.manualWaktuEnd || '';
      auditSession.manualTotalWaktu = s.manualTotalWaktu || '';

      if (s.forward) {
        auditSession.forward = { ...s.forward };
      }

      traceForm.noBatch = s.noBatch || '';
      traceForm.tower = s.tower || '1';
      traceForm.tahun = s.tahun || 2026;

      if (s.timer) {
        auditTimer.status = s.timer.status || s.status || 'idle';
        auditTimer.startTime = s.timer.startTime ? new Date(s.timer.startTime) : null;
        auditTimer.endTime = s.timer.endTime ? new Date(s.timer.endTime) : null;
        auditTimer.elapsedSeconds = s.timer.elapsedSeconds || 0;
      } else {
        auditTimer.status = s.status || 'idle';
        auditTimer.startTime = null;
        auditTimer.endTime = null;
        auditTimer.elapsedSeconds = 0;
      }
    }

    function openSession(sessionOrId) {
      if (!sessionOrId) {
        activeSessionId.value = null;
        return;
      }
      const s = typeof sessionOrId === 'string'
        ? traceabilitySessions.find(x => x.id === sessionOrId)
        : sessionOrId;
      if (!s) {
        activeSessionId.value = null;
        return;
      }
      activeSessionId.value = s.id;
      syncSessionToGlobal(s);

      // Scoped verification per sesi - cegah kebocoran data antar batch
      auditVerification.value = s.verification || null;
      if (s.jenis === 'Forward') {
        reviewSummary.value = null;
        flowReviewGate.value = null;
      } else if (s.noBatch) {
        fetchVerificationForBatch(s.noBatch, s.tahun || 2026, s.tower || '1');
        fetchReviewStatusForBatch(s.noBatch, s.tahun || 2026, s.tower || '1');
      }

      nextTick(() => {
        updateFlowStagePill();
      });

      // Sinkronisasi status timer berjalan / selesai secara presisi
      if (s.status === 'completed' || s.timer?.status === 'completed') {
        auditTimer.status = 'completed';
        auditTimer.elapsedSeconds = s.timer?.elapsedSeconds || s.durationSeconds || auditTimer.elapsedSeconds;
        if (s.timer?.endTime) auditTimer.endTime = new Date(s.timer.endTime);
      } else if (s.status === 'running' || s.timer?.status === 'running') {
        const start = s.timer?.startTime ? new Date(s.timer.startTime).getTime() : null;
        if (start && !isNaN(start)) {
          auditTimer.status = 'running';
          auditTimer.startTime = new Date(s.timer.startTime);
          auditTimer.elapsedSeconds = Math.max(0, Math.floor((Date.now() - start) / 1000));
        }
      } else {
        auditTimer.status = 'idle';
        auditTimer.startTime = null;
        auditTimer.endTime = null;
        auditTimer.elapsedSeconds = 0;
      }

      // Reset drill-down & sinkronisasi hasil Forward jika sesi bertipe Forward
      if (forwardModule.forwardDrillBatch) forwardModule.forwardDrillBatch.value = null;
      if (s.jenis === 'Forward') {
        traceResult.value = null;
        if (forwardModule.forwardResult) forwardModule.forwardResult.value = s.forwardResult || null;
        if (forwardModule.forwardError) forwardModule.forwardError.value = '';
        if ((s.status === 'running' || s.status === 'completed') && !s.forwardResult && forwardModule.runForwardTrace) {
          forwardModule.runForwardTrace(s.forward);
        }
        return;
      }

      // Verify whether cached traceResult strictly belongs to s.noBatch
      const sessionBatchNum = extractBatchNum(s.noBatch);
      const resultBatchNum = extractBatchNum(s.traceResult?.input?.batch || s.traceResult?.input?.noBatchFull);
      const isMatch = Boolean(sessionBatchNum && resultBatchNum && sessionBatchNum === resultBatchNum);

      if (s.traceResult && isMatch && (s.status === 'running' || s.status === 'completed')) {
        traceResult.value = s.traceResult;
        if (s.traceResult.anomalies?.length > 0) {
          refreshActiveTraceAnomalies(true);
        }
      } else {
        s.traceResult = null;
        traceResult.value = null;
        if (s.jenis === 'Backward' && s.noBatch && (s.status === 'running' || s.status === 'completed')) {
          doTrace(false);
        }
      }
    }

    function openSessionReport(sessionOrId) {
      openSession(sessionOrId);
      reportViewMode.value = 'document';
      activeTab.value = 'report';
    }

    function openSessionPipeline(sessionOrId) {
      openSession(sessionOrId);
      activeTab.value = 'pipeline';
    }

    function navigateToPipeline(resetToDirectory = false) {
      activeTab.value = 'pipeline';
      if (resetToDirectory) {
        activeSessionId.value = null;
        fetchWorkOrdersFromDB();
      }
    }

    function navigateToReport(forcedMode = null) {
      activeTab.value = 'report';
      if (forcedMode) {
        reportViewMode.value = forcedMode;
      }
    }

    async function refreshActiveTraceAnomalies(refetchTraceOnClear = false) {
      const cur = traceResult.value;
      if (!cur) return false;
      const batchInt = extractBatchNum(cur.input?.batch || cur.input?.noBatchFull || traceForm.noBatch);
      if (!batchInt) return false;
      const tower = String(cur.input?.tower || traceForm.tower || '1');
      const tahun = Number(cur.input?.tahun || traceForm.tahun || 2026);
      try {
        const params = new URLSearchParams({
          tower,
          tahun: String(tahun),
          batch: String(batchInt),
          _t: String(Date.now()),
        });
        const res = await fetch(`/api/trace/batch-check?${params.toString()}`, { cache: 'no-store' });
        const ct = res.headers.get('content-type') || '';
        if (!res.ok || !ct.includes('application/json')) return false;
        const data = await res.json();
        const latest = traceResult.value;
        if (!latest) return false;
        const latestBatch = extractBatchNum(latest.input?.batch || latest.input?.noBatchFull || traceForm.noBatch);
        if (latestBatch !== batchInt) return false;

        const prevCount = Array.isArray(latest.anomalies) ? latest.anomalies.length : 0;
        const freshAnomalies = Array.isArray(data.anomalies) ? data.anomalies : [];
        latest.anomalies = freshAnomalies;
        if (activeSession.value?.traceResult) {
          activeSession.value.traceResult.anomalies = freshAnomalies;
        }
        const matchedSession = traceabilitySessions.find(
          (sess) => sess.traceResult && extractBatchNum(sess.noBatch) === batchInt && Number(sess.tahun || 2026) === tahun && String(sess.tower || '1') === tower
        );
        if (matchedSession?.traceResult) {
          matchedSession.traceResult.anomalies = freshAnomalies;
        }
        if (prevCount > 0 && freshAnomalies.length === 0 && refetchTraceOnClear && !tracing.value && !rescanningBlockedBatch.value) {
          await doTrace(false);
        }
        return freshAnomalies.length === 0;
      } catch {
        return false;
      }
    }

    async function rescanBlockedBatch(errorsList, onAfterClear) {
      if (rescanningBlockedBatch.value) return;
      const list = Array.isArray(errorsList) ? errorsList : [];
      const tableNames = [...new Set(list.map((e) => e?.table_name).filter(Boolean))];
      if (tableNames.length === 0) return;
      rescanningBlockedBatch.value = true;
      try {
        const headers = {
          'Content-Type': 'application/json',
          ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}),
        };
        for (const tName of tableNames) {
          if (isAdmin.value) {
            const res = await fetch(`/api/gsheet/sync/${encodeURIComponent(tName)}`, {
              method: 'POST',
              headers,
              body: JSON.stringify({ force: true }),
            });
            const syncJson = await res.json().catch(() => ({}));
            if (!res.ok || syncJson.success === false) {
              throw new Error(syncJson.error || `Gagal menarik & scan ulang tabel ${tName}`);
            }
          } else {
            const res = await fetch('/api/scanner/run', {
              method: 'POST',
              headers,
              body: JSON.stringify({ tableName: tName }),
            });
            if (!res.ok) {
              const errJson = await res.json().catch(() => ({}));
              throw new Error(errJson.error || `Gagal scan ulang tabel ${tName}`);
            }
          }
        }
        if (scannerModule.loadScannerResults) await scannerModule.loadScannerResults();
        if (isAdmin.value) refreshAllCounts().catch(() => {});
        if (typeof onAfterClear === 'function') await onAfterClear();
        if (showNewSessionModal.value && draftSession.jenis === 'Backward' && canSearchDraftBatch.value && draftBatchDigits.value && onAfterClear !== verifyDraftBatchNow) {
          await verifyDraftBatchNow();
        }
        if (traceResult.value?.anomalies?.length > 0 && onAfterClear === verifyDraftBatchNow) {
          await refreshActiveTraceAnomalies(false);
        }
      } catch (err) {
        copiedToast.value = err.message || 'Gagal menjalankan sinkronisasi/scan ulang tabel bermasalah.';
        setTimeout(() => { copiedToast.value = ''; }, 3500);
      } finally {
        rescanningBlockedBatch.value = false;
      }
    }

    function canMarkAnomalyValid(anom) {
      if (!anom || typeof scannerModule.canMarkScanValid !== 'function') return false;
      return scannerModule.canMarkScanValid({ division: anom.division });
    }

    async function markBatchAnomalyValid(anom) {
      if (!anom || typeof scannerModule.markScanIssueValid !== 'function') return;
      const ok = await scannerModule.markScanIssueValid(
        { table_name: anom.table_name, division: anom.division, sheet_url: anom.sheet_url },
        anom
      );
      if (!ok) return;
      const sameAnom = (x) => (
        x.table_name === anom.table_name &&
        Number(x.excel_row) === Number(anom.excel_row) &&
        String(x.column_name || '').trim().toLowerCase() === String(anom.column_name || '').trim().toLowerCase() &&
        String(x.raw_value ?? '').trim() === String(anom.raw_value ?? '').trim()
      );
      if (Array.isArray(batchVerifyState.data?.anomalies)) {
        const next = batchVerifyState.data.anomalies.filter((x) => !sameAnom(x));
        batchVerifyState.data.anomalies = next;
        batchVerifyState.data.hasAnomalies = next.length > 0;
      }
      if (Array.isArray(traceResult.value?.anomalies)) {
        traceResult.value.anomalies = traceResult.value.anomalies.filter((x) => !sameAnom(x));
      }
      if (Array.isArray(activeSession.value?.traceResult?.anomalies)) {
        activeSession.value.traceResult.anomalies = activeSession.value.traceResult.anomalies.filter((x) => !sameAnom(x));
      }
      traceabilitySessions.forEach((sess) => {
        if (Array.isArray(sess?.traceResult?.anomalies)) {
          sess.traceResult.anomalies = sess.traceResult.anomalies.filter((x) => !sameAnom(x));
        }
      });
    }

    function backToWorkOrderList() {
      activeSessionId.value = null;
      fetchWorkOrdersFromDB();
    }

    function openCreateSessionModal() {
      if (!isAdmin.value) {
        copiedToast.value = 'Akses Ditolak: Hanya Admin yang berwenang membuat sesi Work Order.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
        return;
      }
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
      const todayFormatted = `${now.getDate()} ${months[now.getMonth()]} ${now.getFullYear()}`;
      const woNum = traceabilitySessions.length + 1;

      draftSession.id = `WO-${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${String(woNum).padStart(3, '0')}`;
      draftSession.code = `WO-${String(woNum).padStart(3, '0')}`;
      draftSession.area = 'SJA Sukodono';
      draftSession.tanggalPelaksanaan = todayFormatted;
      draftSession.picPelaksana = 'Frengky Wahyudi';
      draftSession.fstl = 'Suhendar Adikusuma';
      draftSession.auditor = 'Pak Armando\nIbu Asih';
      draftSession.auditee = 'Meisy, Dini, Udin, Yolanda';
      draftSession.scenario = 'Simulasi traceability untuk audit eksternal FSSC';
      draftSession.gambarProduk = 'Terlampir pada berkas sistem';
      draftSession.catatan = 'Data penarikan traceability divalidasi dan diambil langsung dari database sistem operasional SCADA PIC Produksi PT. Santos Jaya Abadi.';
      draftSession.jenis = 'Backward';
      draftSession.tower = '';
      draftSession.tahun = '';
      draftSession.batchNumber = '';
      draftSession.noBatch = '';
      suggestedBatches.value = [];
      batchVerifyState.status = 'idle';
      batchVerifyState.key = '';
      batchVerifyState.data = null;
      batchVerifyState.message = '';
      draftSession.forward = {
        kategoriProduk: 'Instant Coffee',
        tahunKedatangan: '',
        supplier: '',
        jenisKopi: '',
        truckKey: '',
        tanggalMasuk: '',
        tanggalDmy: '',
        noPol: '',
        suratJalanList: '',
        namaBahan: '',
        supplierBahan: '',
        tglKedatangan: '',
        lokasiBahan: 'Gudang GBB / Silo UPBM',
      };
      if (forwardModule.resetForwardDraftState) forwardModule.resetForwardDraftState();
      if (forwardModule.fetchForwardOptions) forwardModule.fetchForwardOptions();
      newSessionMode.value = 'create';
      newSessionStep.value = 1;
      showNewSessionModal.value = true;
      loadAvailableYears();
    }

    function applyParsedBatchToDraft(rawNoBatch, fallbackTower = '1', fallbackTahun = 2026) {
      const str = String(rawNoBatch || '').trim().toUpperCase();
      const match = str.match(/^([AB])?\s*(\d+)(?:\/(\d{2,4}))?$/);
      let tw = String(fallbackTower || '1') === '2' ? '2' : '1';
      let yr = Number(fallbackTahun || 2026);
      let num = '';
      if (match) {
        if (match[1] === 'A') tw = '1';
        else if (match[1] === 'B') tw = '2';
        num = String(parseInt(match[2], 10) || '');
        if (num && num !== '0') num = num.padStart(3, '0');
        else num = '';
        if (match[3]) {
          yr = match[3].length === 2 ? 2000 + parseInt(match[3], 10) : parseInt(match[3], 10);
        }
      }
      draftSession.tower = tw;
      draftSession.tahun = yr;
      draftSession.batchNumber = num;
    }

    function openEditSessionModal(s) {
      if (!isAdmin.value) {
        copiedToast.value = 'Akses Ditolak: Hanya Admin yang berwenang mengedit sesi Work Order.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
        return;
      }
      if (!s) return;
      draftSession.id = s.id;
      draftSession.code = s.code || s.id;
      draftSession.area = s.area || 'SJA Sukodono';
      draftSession.tanggalPelaksanaan = s.tanggalPelaksanaan || '';
      draftSession.picPelaksana = s.picPelaksana || '';
      draftSession.fstl = s.fstl || '';
      draftSession.auditor = s.auditor || '';
      draftSession.auditee = s.auditee || '';
      draftSession.scenario = s.scenario || '';
      draftSession.gambarProduk = s.gambarProduk || 'Terlampir pada berkas sistem';
      draftSession.catatan = s.catatan || '';
      draftSession.jenis = s.jenis || 'Backward';
      applyParsedBatchToDraft(s.noBatch, s.tower || '1', s.tahun || 2026);
      draftSession.noBatch = draftFormattedBatch.value || s.noBatch || '';
      draftSession.forward = {
        kategoriProduk: 'Instant Coffee',
        tahunKedatangan: s.forward?.tahunKedatangan || s.tahun || '',
        supplier: s.forward?.supplier || s.forward?.supplierBahan || '',
        jenisKopi: s.forward?.jenisKopi || s.forward?.namaBahan || '',
        truckKey: s.forward?.truckKey || (s.forward?.tanggalMasuk && s.forward?.noPol ? `${s.forward.tanggalMasuk}|${s.forward.noPol}` : ''),
        tanggalMasuk: s.forward?.tanggalMasuk || '',
        tanggalDmy: s.forward?.tanggalDmy || s.forward?.tglKedatangan || '',
        noPol: s.forward?.noPol || '',
        suratJalanList: s.forward?.suratJalanList || '',
        namaBahan: s.forward?.namaBahan || s.forward?.jenisKopi || '',
        supplierBahan: s.forward?.supplierBahan || s.forward?.supplier || '',
        tglKedatangan: s.forward?.tglKedatangan || '',
        lokasiBahan: s.forward?.lokasiBahan || 'Gudang GBB / Silo UPBM',
      };
      if (forwardModule.fetchForwardOptions) forwardModule.fetchForwardOptions();
      newSessionMode.value = 'edit';
      newSessionStep.value = 1;
      showNewSessionModal.value = true;
    }

    function loadPresetIntoDraft() {
      draftSession.area = 'SJA Sukodono';
      draftSession.tanggalPelaksanaan = '13 Oktober 2026';
      draftSession.picPelaksana = 'Frengky Wahyudi';
      draftSession.fstl = 'Suhendar Adikusuma';
      draftSession.auditor = 'Pak Armando\nIbu Asih';
      draftSession.auditee = 'Meisy, Dini, Udin, Yolanda';
      draftSession.scenario = 'Simulasi traceability untuk audit eksternal FSSC';
      draftSession.jenis = 'Backward';
      draftSession.tower = '1';
      draftSession.tahun = 2026;
      draftSession.batchNumber = '370';
      draftSession.noBatch = 'A370/26';
    }

    const hasDraftYear = computed(() => Boolean(draftSession.tahun));
    const hasDraftTower = computed(() => draftSession.tower === '1' || draftSession.tower === '2');
    const canSearchDraftBatch = computed(() => hasDraftYear.value && hasDraftTower.value);
    const draftPrefix = computed(() => (draftSession.tower === '2' ? 'B' : (draftSession.tower === '1' ? 'A' : '?')));
    const draftYearSuffix = computed(() => (draftSession.tahun ? String(draftSession.tahun).slice(-2) : '__'));
    const draftBatchDigits = computed(() => {
      const digits = String(draftSession.batchNumber || '').replace(/\D+/g, '');
      if (!digits) return null;
      const parsed = parseInt(digits, 10);
      return parsed > 0 ? parsed : null;
    });
    const draftFormattedBatch = computed(() => {
      if (!canSearchDraftBatch.value || !draftBatchDigits.value) return '';
      return `${draftPrefix.value}${String(draftBatchDigits.value).padStart(3, '0')}/${draftYearSuffix.value}`;
    });
    const currentBatchCheckKey = computed(() => {
      if (!canSearchDraftBatch.value || !draftBatchDigits.value) return '';
      return `${draftSession.tower}:${draftSession.tahun}:${draftBatchDigits.value}`;
    });

    const batchVerifyState = reactive({
      status: 'idle', // 'idle' | 'checking' | 'found' | 'not_found' | 'error'
      key: '',
      data: null,
      message: '',
    });
    const suggestedBatches = ref([]);
    const loadingSuggestedBatches = ref(false);
    let _batchVerifyTimer = null;

    const canSaveDraftSession = computed(() => {
      if (draftSession.jenis !== 'Backward') {
        return Boolean(
          forwardModule.forwardVerifyState &&
          forwardModule.forwardVerifyState.status === 'found' &&
          forwardModule.forwardVerifyState.key === forwardModule.currentForwardKey?.value
        );
      }
      return Boolean(
        draftFormattedBatch.value &&
        batchVerifyState.status === 'found' &&
        batchVerifyState.key === currentBatchCheckKey.value
      );
    });

    const duplicateDraftSession = computed(() => {
      if (draftSession.jenis !== 'Backward' || !draftFormattedBatch.value) return null;
      return traceabilitySessions.find(
        (s) =>
          s.id !== draftSession.id &&
          s.jenis === 'Backward' &&
          String(s.noBatch || '').toUpperCase() === draftFormattedBatch.value &&
          String(s.tower || '1') === String(draftSession.tower) &&
          Number(s.tahun || 2026) === Number(draftSession.tahun)
      ) || null;
    });

    function normalizeDraftBatchNumber() {
      if (draftBatchDigits.value) {
        draftSession.batchNumber = String(draftBatchDigits.value).padStart(3, '0');
      } else {
        draftSession.batchNumber = '';
      }
      draftSession.noBatch = draftFormattedBatch.value;
    }

    function onDraftBatchInput(e) {
      if (!canSearchDraftBatch.value) return;
      const raw = String(e?.target?.value ?? draftSession.batchNumber ?? '');
      const applyYearIfAvailable = (yrStr) => {
        const yr = yrStr.length === 2 ? 2000 + parseInt(yrStr, 10) : parseInt(yrStr, 10);
        if (availableYears.value && availableYears.value.includes(yr)) {
          draftSession.tahun = yr;
        }
      };
      const fullMatch = raw.trim().toUpperCase().match(/^([AB])\s*(\d*)(?:\/(\d{2,4}))?$/);
      if (fullMatch) {
        draftSession.tower = fullMatch[1] === 'B' ? '2' : '1';
        if (fullMatch[3]) applyYearIfAvailable(fullMatch[3]);
        draftSession.batchNumber = fullMatch[2] || '';
        return;
      }
      const slashMatch = raw.trim().match(/^(\d+)\/(\d{2,4})$/);
      if (slashMatch) {
        applyYearIfAvailable(slashMatch[2]);
        draftSession.batchNumber = slashMatch[1];
        return;
      }
      draftSession.batchNumber = raw.replace(/\D+/g, '');
    }

    function selectSuggestedBatch(item) {
      if (!item) return;
      draftSession.batchNumber = String(item.batch).padStart(3, '0');
      draftSession.noBatch = item.formattedBatch || draftFormattedBatch.value;
    }

    async function fetchSuggestedBatches() {
      if (!showNewSessionModal.value || draftSession.jenis !== 'Backward' || !canSearchDraftBatch.value) {
        suggestedBatches.value = [];
        return;
      }
      const tower = String(draftSession.tower || '1');
      const tahun = Number(draftSession.tahun || 2026);
      const q = String(draftSession.batchNumber || '').replace(/\D+/g, '');
      loadingSuggestedBatches.value = true;
      try {
        const params = new URLSearchParams({ tower, tahun: String(tahun), q, limit: '6' });
        const res = await fetch(`/api/trace/batches?${params.toString()}`);
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) throw new Error('Endpoint API belum aktif');
        const data = await res.json();
        if (String(draftSession.tower) === tower && Number(draftSession.tahun) === tahun) {
          suggestedBatches.value = Array.isArray(data.batches) ? data.batches : [];
        }
      } catch {
        suggestedBatches.value = [];
      } finally {
        loadingSuggestedBatches.value = false;
      }
    }

    async function verifyDraftBatchNow() {
      const batchInt = draftBatchDigits.value;
      if (!canSearchDraftBatch.value || !batchInt) {
        batchVerifyState.status = 'idle';
        batchVerifyState.key = '';
        batchVerifyState.data = null;
        batchVerifyState.message = '';
        return false;
      }
      const tower = String(draftSession.tower || '1');
      const tahun = Number(draftSession.tahun || 2026);
      const key = `${tower}:${tahun}:${batchInt}`;
      batchVerifyState.status = 'checking';
      batchVerifyState.key = key;
      try {
        const params = new URLSearchParams({ tower, tahun: String(tahun), batch: String(batchInt), _t: String(Date.now()) });
        const res = await fetch(`/api/trace/batch-check?${params.toString()}`, { cache: 'no-store' });
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) {
          throw new Error('Endpoint verifikasi batch belum aktif pada server. Silakan restart server terlebih dahulu.');
        }
        const data = await res.json();
        if (key !== currentBatchCheckKey.value) return false;
        if (res.ok && data.exists) {
          batchVerifyState.status = 'found';
          batchVerifyState.data = data;
          batchVerifyState.message = '';
          return true;
        }
        batchVerifyState.status = res.ok ? 'not_found' : 'error';
        batchVerifyState.data = data;
        batchVerifyState.message = data.error || `Data batch ${draftFormattedBatch.value} tidak ditemukan di database MySQL.`;
        return false;
      } catch (err) {
        if (key !== currentBatchCheckKey.value) return false;
        batchVerifyState.status = 'error';
        batchVerifyState.data = null;
        batchVerifyState.message = err.message || 'Gagal memeriksa database MySQL.';
        return false;
      }
    }

    watch(
      [() => showNewSessionModal.value, () => draftSession.jenis, () => draftSession.tower, () => draftSession.tahun, () => draftSession.batchNumber],
      () => {
        if (!hasDraftYear.value && draftSession.tower) {
          draftSession.tower = '';
        }
        if (!canSearchDraftBatch.value) {
          if (draftSession.batchNumber) draftSession.batchNumber = '';
          suggestedBatches.value = [];
        }
        draftSession.noBatch = draftFormattedBatch.value;
        if (_batchVerifyTimer) {
          clearTimeout(_batchVerifyTimer);
          _batchVerifyTimer = null;
        }
        if (!showNewSessionModal.value || draftSession.jenis !== 'Backward') return;
        if (!canSearchDraftBatch.value || !draftBatchDigits.value) {
          batchVerifyState.status = 'idle';
          batchVerifyState.key = '';
          batchVerifyState.data = null;
          batchVerifyState.message = '';
          if (canSearchDraftBatch.value) {
            fetchSuggestedBatches();
          }
          return;
        }
        batchVerifyState.status = 'checking';
        _batchVerifyTimer = setTimeout(() => {
          verifyDraftBatchNow();
          fetchSuggestedBatches();
        }, 200);
      }
    );

    async function saveDraftSession(startImmediately = false) {
      if (!isAdmin.value) {
        alert('Akses Ditolak: Hanya Admin yang berwenang menyimpan konfigurasi Work Order.');
        return;
      }
      if (!draftSession.area || !draftSession.tanggalPelaksanaan || !draftSession.picPelaksana) {
        alert('Mohon lengkapi field wajib pada Informasi Pelaksanaan (Area, Tanggal, PIC Pelaksana).');
        newSessionStep.value = 1;
        return;
      }
      if (draftSession.jenis === 'Backward') {
        if (!hasDraftYear.value) {
          alert('Mohon pilih Tahun Produksi terlebih dahulu.');
          newSessionStep.value = 2;
          return;
        }
        if (!hasDraftTower.value) {
          alert('Mohon pilih Tower Produksi terlebih dahulu.');
          newSessionStep.value = 2;
          return;
        }
        normalizeDraftBatchNumber();
        if (!draftFormattedBatch.value) {
          alert('Mohon masukkan angka Nomor Batch Finished Good untuk penelusuran Backward.');
          newSessionStep.value = 2;
          return;
        }
        const isReady = batchVerifyState.status === 'found' && batchVerifyState.key === currentBatchCheckKey.value;
        const ok = isReady ? true : await verifyDraftBatchNow();
        if (!ok) {
          newSessionStep.value = 2;
          return;
        }
      }
      if (draftSession.jenis === 'Forward') {
        if (!draftSession.forward?.supplier || !draftSession.forward?.jenisKopi || !draftSession.forward?.tanggalMasuk) {
          alert('Mohon pilih Tahun, Supplier, Jenis Kopi, dan Tanggal Kedatangan terlebih dahulu.');
          newSessionStep.value = 2;
          return;
        }
        const isFwdReady = forwardModule.forwardVerifyState?.status === 'found' && forwardModule.forwardVerifyState?.key === forwardModule.currentForwardKey?.value;
        const okFwd = isFwdReady ? true : (forwardModule.verifyDraftForwardNow ? await forwardModule.verifyDraftForwardNow() : false);
        if (!okFwd) {
          newSessionStep.value = 2;
          return;
        }
      }

      const resolvedForwardCode = draftSession.jenis === 'Forward' && forwardModule.buildForwardCode
        ? forwardModule.buildForwardCode(draftSession.forward)
        : '';
      const resolvedNoBatch = draftSession.jenis === 'Backward' ? draftFormattedBatch.value : resolvedForwardCode;
      const resolvedTower = draftSession.jenis === 'Backward' ? draftSession.tower : '1';
      const resolvedTahun = draftSession.jenis === 'Backward'
        ? Number(draftSession.tahun || 2026)
        : Number(draftSession.forward?.tahunKedatangan || String(draftSession.forward?.tanggalMasuk || '2026').slice(0, 4) || 2026);

      if (newSessionMode.value === 'create') {
        const newSession = {
          id: draftSession.id,
          code: draftSession.code,
          createdAt: new Date().toISOString(),
          area: draftSession.area,
          tanggalPelaksanaan: draftSession.tanggalPelaksanaan,
          picPelaksana: draftSession.picPelaksana,
          fstl: draftSession.fstl,
          auditor: draftSession.auditor,
          auditee: draftSession.auditee,
          scenario: draftSession.scenario,
          gambarProduk: draftSession.gambarProduk,
          catatan: draftSession.catatan,
          jenis: draftSession.jenis,
          noBatch: resolvedNoBatch,
          tower: resolvedTower,
          tahun: resolvedTahun,
          status: startImmediately ? 'running' : 'draft',
          manualWaktuStart: '',
          manualWaktuEnd: '',
          manualTotalWaktu: '',
          timer: {
            status: startImmediately ? 'running' : 'idle',
            startTime: startImmediately ? new Date().toISOString() : null,
            endTime: null,
            elapsedSeconds: 0,
            intervalId: null,
          },
          forward: { ...draftSession.forward },
          traceResult: null,
          forwardResult: null,
        };

        traceabilitySessions.unshift(newSession);

        syncSessionToDB(newSession);
        showNewSessionModal.value = false;

        if (startImmediately) {
          openSession(newSession);
          startTraceabilityAudit();
        } else {
          openSession(newSession);
        }
      } else {
        const existing = traceabilitySessions.find(s => s.id === draftSession.id);
        if (existing) {
          existing.area = draftSession.area;
          existing.tanggalPelaksanaan = draftSession.tanggalPelaksanaan;
          existing.picPelaksana = draftSession.picPelaksana;
          existing.fstl = draftSession.fstl;
          existing.auditor = draftSession.auditor;
          existing.auditee = draftSession.auditee;
          existing.scenario = draftSession.scenario;
          existing.gambarProduk = draftSession.gambarProduk;
          existing.catatan = draftSession.catatan;
          existing.jenis = draftSession.jenis;
          existing.noBatch = resolvedNoBatch;
          existing.tower = resolvedTower;
          existing.tahun = resolvedTahun;
          existing.forward = { ...draftSession.forward };
          existing.forwardResult = null;

          syncSessionToDB(existing);
          if (activeSessionId.value === existing.id) {
            syncSessionToGlobal(existing);
          }
        }
        showNewSessionModal.value = false;
      }
    }

    function deleteSession(sessionId) {
      if (authRole.value !== 'admin') {
        alert('Akses Ditolak: Hanya Admin yang berwenang menghapus sesi work order.');
        return;
      }
      const idx = traceabilitySessions.findIndex(s => s.id === sessionId);
      if (idx === -1) return;
      const target = traceabilitySessions[idx];
      const name = target.code || target.id;
      if (!confirm(`Hapus Work Order ${name} (${target.jenis} - ${target.noBatch || target.forward?.namaBahan})?`)) {
        return;
      }
      if (target.timer && target.timer.intervalId) {
        clearInterval(target.timer.intervalId);
      }
      traceabilitySessions.splice(idx, 1);

      fetch(`/api/trace/work-orders/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        headers: { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) }
      }).catch(e => console.warn('[WorkOrder] Delete error:', e));
      if (activeSessionId.value === sessionId) {
        activeSessionId.value = null;
      }
    }

    function loadPresetWorkOrder() {
      let exist = traceabilitySessions.find(s => s.noBatch === 'A370/26' && s.jenis === 'Backward');
      if (exist) {
        openSession(exist);
      }
    }

    function pad2(n) {
      return String(n).padStart(2, '0');
    }

    function formatTimeHHMM(d) {
      if (!d) return '-';
      const dt = (d instanceof Date) ? d : new Date(d);
      if (isNaN(dt.getTime())) return String(d);
      return `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
    }

    function formatElapsedDuration(sec) {
      const s = Math.max(0, parseInt(sec, 10) || 0);
      const hrs = Math.floor(s / 3600);
      const mins = Math.floor((s % 3600) / 60);
      const secs = s % 60;
      if (hrs > 0) return `${hrs} jam ${mins} menit ${secs} detik`;
      if (mins > 0) return `${mins} menit ${secs} detik`;
      return `${secs} detik`;
    }

    function formatStopwatch(sec) {
      const s = Math.max(0, parseInt(sec, 10) || 0);
      const hrs = Math.floor(s / 3600);
      const mins = Math.floor((s % 3600) / 60);
      const secs = s % 60;
      if (hrs > 0) return `${pad2(hrs)}:${pad2(mins)}:${pad2(secs)}`;
      return `${pad2(mins)}:${pad2(secs)}`;
    }

    function getSessionVerification(s) {
      if (!s) return null;
      if (s.verification) return s.verification;
      const activeBatch = traceForm.noBatch || activeSession.value?.noBatch;
      if (auditVerification.value && s.noBatch && extractBatchNum(auditVerification.value.no_batch) === extractBatchNum(s.noBatch)) {
        return auditVerification.value;
      }
      return null;
    }

    function isVerificationConsensusComplete(v) {
      return Boolean(
        v &&
        v.konsentrasi_lye &&
        v.helper_packing &&
        v.status_pa === 'verified' &&
        v.status_produksi === 'verified' &&
        v.verified_by_pa_username &&
        v.verified_by_produksi_username &&
        v.verified_by_pa_username !== v.verified_by_produksi_username &&
        v.verified_at_pa &&
        v.verified_at_produksi
      );
    }

    function isFlowGateCompleted(s) {
      const g = s?.flowReviewGate || (!s || (activeSession.value && s.id === activeSession.value.id) ? flowReviewGate.value : null);
      if (!g || !g.enforceable) return true;
      return Boolean(g.eligible);
    }

    function isSessionRunning(s) {
      if (!s) return false;
      const v = getSessionVerification(s);
      // Auto-stop hanya jika kedua PIC konfirmasi DAN syarat wajib blok Flow+PIC terpenuhi
      if (isVerificationConsensusComplete(v) && isFlowGateCompleted(s)) {
        return false;
      }
      if (s.status === 'completed' || s.timer?.status === 'completed') return false;
      if (s.status === 'running' || s.timer?.status === 'running') return true;
      if (activeSessionId.value === s.id && auditTimer.status === 'running') return true;
      const activeBatch = traceForm.noBatch || activeSession.value?.noBatch;
      if (auditTimer.status === 'running' && activeBatch && s.noBatch && extractBatchNum(activeBatch) === extractBatchNum(s.noBatch)) {
        return true;
      }
      return false;
    }

    function isSessionCompleted(s) {
      if (!s) return false;
      const v = getSessionVerification(s);
      if (isVerificationConsensusComplete(v) && isFlowGateCompleted(s)) return true;
      if (isSessionRunning(s)) return false;
      return s.status === 'completed' || s.timer?.status === 'completed';
    }

    const isAuditStarted = computed(() => {
      if (isSessionRunning(activeSession.value) || isSessionCompleted(activeSession.value)) {
        return true;
      }
      if (auditTimer.status === 'running' || auditTimer.status === 'completed') {
        return true;
      }
      if (activeSession.value?.status === 'running' || activeSession.value?.status === 'completed') {
        return true;
      }
      return false;
    });

    const isAuditRunning = computed(() => {
      return isSessionRunning(activeSession.value) || auditTimer.status === 'running';
    });

    function getSessionRunningTimer(s) {
      if (!s) return '00:00:00';
      const sStart = s.timer?.startTime ? new Date(s.timer.startTime).getTime() : null;
      if (sStart && !isNaN(sStart) && (s.status === 'running' || s.timer?.status === 'running')) {
        const sec = Math.max(0, Math.floor((Date.now() - sStart) / 1000));
        return formatStopwatch(sec);
      }
      const activeBatch = traceForm.noBatch || activeSession.value?.noBatch;
      const isBatchMatch = Boolean(activeBatch && s.noBatch && extractBatchNum(activeBatch) === extractBatchNum(s.noBatch));
      if ((activeSessionId.value === s.id || isBatchMatch) && auditTimer.status === 'running') {
        if (auditTimer.startTime) {
          const t0 = new Date(auditTimer.startTime).getTime();
          if (!isNaN(t0)) {
            return formatStopwatch(Math.max(0, Math.floor((Date.now() - t0) / 1000)));
          }
        }
        return formatStopwatch(auditTimer.elapsedSeconds);
      }
      return formatStopwatch(s.timer?.elapsedSeconds || 0);
    }

    function getSessionDurationText(s) {
      if (!s) return '-';
      const v = getSessionVerification(s);
      const sec = s?.timer?.elapsedSeconds || s?.durationSeconds || v?.duration_seconds || (activeSessionId.value === s.id ? auditTimer.elapsedSeconds : 0);
      if (sec && sec > 0) {
        return formatElapsedDuration(sec);
      }
      if (s?.manualTotalWaktu && !s.manualTotalWaktu.includes('2 jam 59')) {
        return s.manualTotalWaktu;
      }
      if (s?.duration && !s.duration.includes('2 jam 59')) {
        return s.duration;
      }
      return 'Selesai';
    }

    const auditSessionWaktuStart = computed(() => {
      if (auditSession.manualWaktuStart) return auditSession.manualWaktuStart;
      if (auditTimer.startTime) return formatTimeHHMM(auditTimer.startTime);
      return '08:06';
    });

    const auditSessionWaktuEnd = computed(() => {
      if (auditSession.manualWaktuEnd) return auditSession.manualWaktuEnd;
      if (auditTimer.status === 'running') return 'Sedang berjalan...';
      if (auditTimer.endTime) return formatTimeHHMM(auditTimer.endTime);
      return '11:36';
    });

    const auditSessionTotalWaktu = computed(() => {
      if (auditSession.manualTotalWaktu) return auditSession.manualTotalWaktu;
      if (auditTimer.status === 'running') {
        return `${formatElapsedDuration(auditTimer.elapsedSeconds)} (Sedang Berjalan)`;
      }
      if (auditTimer.status === 'completed' && auditTimer.elapsedSeconds > 0) {
        return formatElapsedDuration(auditTimer.elapsedSeconds);
      }
      return '-';
    });

    async function fetchVerificationForBatch(batch, tahun = 2026, tower = '1') {
      if (!batch) return null;
      try {
        const res = await fetch(`/api/trace/verify/${encodeURIComponent(batch)}?tahun=${tahun}&tower=${tower}`);
        const data = await res.json();
        if (data.success && data.verification) {
          const v = data.verification;
          const sess = findSessionByContext(batch, tahun, tower);
          if (sess) {
            sess.verification = v;
            if (isVerificationConsensusComplete(v) && isFlowGateCompleted(sess)) {
              sess.status = 'completed';
              if (!sess.timer) sess.timer = {};
              sess.timer.status = 'completed';
              if (v.duration_seconds > 0) sess.timer.elapsedSeconds = v.duration_seconds;
              sess.duration = formatElapsedDuration(sess.timer.elapsedSeconds || v.duration_seconds || 1);
              sess.manualTotalWaktu = sess.duration;
            }
          }
          const currCtx = getVerificationBatchContext();
          if (currCtx && extractBatchNum(currCtx.no_batch) === extractBatchNum(batch) && Number(currCtx.tahun) === Number(tahun) && String(currCtx.tower) === String(tower)) {
            auditVerification.value = v;
            if (isVerificationConsensusComplete(v) && isFlowGateCompleted(activeSession.value)) {
              auditTimer.status = 'completed';
              if (v.duration_seconds > 0) auditTimer.elapsedSeconds = v.duration_seconds;
              auditTimer.endTime = auditTimer.endTime || new Date();
            }
          }
          return v;
        }
      } catch (_) {}
      return null;
    }

    let syncWorkOrderTick = 0;
    async function syncActiveAuditSession() {
      if (!isAdmin.value) return;
      try {
        const ctx = getVerificationBatchContext();
        const url = ctx
          ? `/api/trace/session/active?no_batch=${encodeURIComponent(ctx.no_batch)}&tahun=${ctx.tahun}&tower=${encodeURIComponent(ctx.tower)}`
          : '/api/trace/session/active';
        const res = await fetch(url);
        const data = await res.json();
        if (data.success && data.session) {
          applyServerSession(data.session);
        }
        syncWorkOrderTick++;
        if (!activeSessionId.value && syncWorkOrderTick % 2 === 0) {
          fetchWorkOrdersFromDB();
        }
      } catch (_) {}
    }

    function applyServerSession(s) {
      if (!s) return;

      // Proteksi Mutlak: Jangan terapkan sesi server jika batch, tahun, atau tower tidak cocok!
      const currCtx = getVerificationBatchContext();
      if (s.no_batch && currCtx) {
        const activeNum = extractBatchNum(currCtx.no_batch);
        const serverNum = extractBatchNum(s.no_batch);
        if ((activeNum && serverNum && activeNum !== serverNum) || Number(s.tahun || 2026) !== currCtx.tahun || String(s.tower || '1') !== currCtx.tower) {
          return;
        }
      }

      // 1. Jika sesi server berada dalam status 'idle', prioritaskan reset total ke draft/idle!
      if (s.status === 'idle') {
        auditVerification.value = null;
        const matchedWo = findSessionByContext(s.no_batch, s.tahun || 2026, s.tower || '1');
        if (matchedWo) {
          matchedWo.status = 'draft';
          if (!matchedWo.timer) matchedWo.timer = {};
          matchedWo.timer.status = 'idle';
          matchedWo.timer.startTime = null;
          matchedWo.timer.endTime = null;
          matchedWo.timer.elapsedSeconds = 0;
          matchedWo.manualTotalWaktu = '';
          matchedWo.duration = '';
        }
        if (activeSession.value) {
          activeSession.value.verification = null;
          activeSession.value.status = 'draft';
          if (!activeSession.value.timer) activeSession.value.timer = {};
          activeSession.value.timer.status = 'idle';
          activeSession.value.timer.startTime = null;
          activeSession.value.timer.endTime = null;
          activeSession.value.timer.elapsedSeconds = 0;
          activeSession.value.manualTotalWaktu = '';
          activeSession.value.duration = '';
        }
        auditTimer.status = 'idle';
        auditTimer.startTime = null;
        auditTimer.endTime = null;
        auditTimer.elapsedSeconds = 0;
        auditSession.manualTotalWaktu = '';
        traceResult.value = null;

        return;
      }

      // 2. Sync verification from server session jika ada
      if (s.verification) {
        auditVerification.value = s.verification;
        if (activeSession.value) {
          activeSession.value.verification = s.verification;
        }
        if (traceResult.value?.packing && s.verification.helper_packing) {
          traceResult.value.packing.helper_packing = s.verification.helper_packing;
        }
        if (traceResult.value?.pa?.cip && s.verification.konsentrasi_lye) {
          ['evaporation', 'final_tank', 'extraction', 'dryer', 'rework'].forEach(k => {
            if (traceResult.value.pa.cip[k]) traceResult.value.pa.cip[k].konsentrasi_lye = s.verification.konsentrasi_lye;
          });
        }
      }

      if (s.flowReviewGate) {
        flowReviewGate.value = s.flowReviewGate;
        if (activeSession.value) activeSession.value.flowReviewGate = s.flowReviewGate;
      }

      // Auto-stop mutlak: hanya jika kedua PIC mengonfirmasi DAN seluruh blok Flow+PIC wajib disetujui Manager
      const isVerifDone = Boolean(
        isVerificationConsensusComplete(s.verification) ||
        isVerificationConsensusComplete(auditVerification.value)
      );
      const isFlowDone = isFlowGateCompleted(s);

      if ((isVerifDone && isFlowDone) || s.status === 'completed') {
        auditTimer.status = 'completed';
        auditTimer.elapsedSeconds = s.duration_seconds || s.elapsed_seconds || auditTimer.elapsedSeconds || 0;
        if (s.end_time) auditTimer.endTime = new Date(s.end_time);
        auditSession.manualWaktuEnd = formatTimeHHMM(auditTimer.endTime || new Date());
        auditSession.manualTotalWaktu = formatElapsedDuration(auditTimer.elapsedSeconds);

        const matchedWo = traceabilitySessions.find(x => extractBatchNum(x.noBatch) === extractBatchNum(s.no_batch));
        if (matchedWo) {
          matchedWo.status = 'completed';
          if (!matchedWo.timer) matchedWo.timer = {};
          matchedWo.timer.status = 'completed';
          matchedWo.timer.elapsedSeconds = auditTimer.elapsedSeconds;
          matchedWo.duration = auditSession.manualTotalWaktu;
          matchedWo.manualTotalWaktu = auditSession.manualTotalWaktu;
        }

        if (activeSession.value) {
          activeSession.value.status = 'completed';
          if (!activeSession.value.timer) activeSession.value.timer = {};
          activeSession.value.timer.status = 'completed';
          activeSession.value.timer.elapsedSeconds = auditTimer.elapsedSeconds;
          activeSession.value.duration = auditSession.manualTotalWaktu;
          activeSession.value.manualTotalWaktu = auditSession.manualTotalWaktu;
        }

        return;
      }

      // Proteksi mutlak: Jangan biarkan polling server menimpa sesi Work Order yang sedang dibuka pengguna!
      if (activeSession.value && activeSession.value.noBatch) {
        const activeBatchNum = extractBatchNum(activeSession.value.noBatch);
        const serverBatchNum = extractBatchNum(s.no_batch);
        if (activeBatchNum && serverBatchNum && activeBatchNum !== serverBatchNum) {
          return;
        }

        // Jika sesi lokal pengguna sedang berjalan dan memiliki waktu mulai yang valid,
        // sinkronkan waktu mulai lokal ke auditTimer agar durasi di tabel dan detail 100% konsisten!
        if (s.status === 'running' && activeSession.value.timer?.startTime && (activeSession.value.status === 'running' || activeSession.value.timer.status === 'running')) {
          const clientStart = new Date(activeSession.value.timer.startTime).getTime();
          const serverStart = s.start_time ? new Date(s.start_time).getTime() : 0;
          // Jika waktu lokal jauh lebih baru (>10 detik) daripada waktu server lama, prioritaskan sesi aktif lokal
          if (clientStart > serverStart + 10000) {
            auditTimer.status = 'running';
            auditTimer.startTime = new Date(activeSession.value.timer.startTime);
            auditTimer.elapsedSeconds = Math.max(0, Math.floor((Date.now() - clientStart) / 1000));
            return;
          }
        }
      }

      auditTimer.status = s.status || 'idle';

      if (s.status === 'running') {
        auditTimer.elapsedSeconds = s.elapsed_seconds || 0;
        if (s.start_time) {
          auditTimer.startTime = new Date(s.start_time);
          if (activeSession.value) {
            if (!activeSession.value.timer) activeSession.value.timer = {};
            activeSession.value.timer.startTime = s.start_time;
          }
        }
        auditSession.manualWaktuStart = formatTimeHHMM(auditTimer.startTime || new Date());

        const matchedWo = traceabilitySessions.find(x => extractBatchNum(x.noBatch) === extractBatchNum(s.no_batch));
        if (matchedWo) {
          matchedWo.status = 'running';
          if (!matchedWo.timer) matchedWo.timer = {};
          matchedWo.timer.status = 'running';
          if (s.start_time) matchedWo.timer.startTime = s.start_time;
          matchedWo.timer.elapsedSeconds = auditTimer.elapsedSeconds;
        }

        if (activeSession.value) {
          activeSession.value.status = 'running';
          if (!activeSession.value.timer) activeSession.value.timer = {};
          activeSession.value.timer.status = 'running';
          activeSession.value.timer.elapsedSeconds = auditTimer.elapsedSeconds;
        }


        // Otomatis arahkan tab ke alur penelusuran jika batch belum dimuat
        const targetBatch = s.no_batch || 'A370/26';
        if (!traceResult.value || traceResult.value?.input?.noBatchFull !== targetBatch) {
          traceForm.noBatch = targetBatch;
          traceForm.tahun = s.tahun || 2026;
          traceForm.tower = s.tower || '1';
          if (activeTab.value !== 'pipeline' && activeTab.value !== 'dashboard' && !activeSessionId.value) {
            activeTab.value = 'pipeline';
          }
          doTrace(false);
        }
      } else if (s.status === 'idle') {
        auditTimer.elapsedSeconds = 0;
        auditTimer.startTime = null;
        auditTimer.endTime = null;
      }
    }

    async function startTraceabilityAudit() {
      if (!isAdmin.value) {
        copiedToast.value = 'Hanya Admin yang berwenang memulai simulasi audit.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
        return;
      }

      const isForwardMode = activeSession.value?.jenis === 'Forward' || auditSession.jenis === 'Forward';
      if (isForwardMode && !traceForm.noBatch) {
        traceForm.noBatch = activeSession.value?.noBatch || (forwardModule.buildForwardCode ? forwardModule.buildForwardCode(activeSession.value?.forward) : '');
      }
      if (!isForwardMode && !traceForm.noBatch) {
        traceForm.noBatch = activeSession.value?.noBatch || '';
      }
      if (!traceForm.noBatch && !activeSession.value?.noBatch) {
        copiedToast.value = isForwardMode ? 'Identitas kopi mentah wajib diisi sebelum memulai simulasi audit.' : 'Nomor batch wajib diisi sebelum memulai simulasi audit.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
        return;
      }
      if (!isForwardMode) applyBatchFormatting();

      const startTimeIso = new Date().toISOString();
      auditTimer.status = 'running';
      auditTimer.startTime = new Date(startTimeIso);
      auditTimer.endTime = null;
      auditTimer.elapsedSeconds = 0;

      const ctx = getVerificationBatchContext();
      if (!ctx) return;
      const targetBatch = ctx.no_batch;
      const matchedWo = findSessionByContext(ctx.no_batch, ctx.tahun, ctx.tower);
      if (matchedWo) {
        matchedWo.status = 'running';
        if (!matchedWo.timer) matchedWo.timer = {};
        matchedWo.timer.status = 'running';
        matchedWo.timer.startTime = startTimeIso;
        matchedWo.timer.endTime = null;
        matchedWo.timer.elapsedSeconds = 0;
        matchedWo.manualTotalWaktu = '';
        matchedWo.duration = '';
      }

      if (activeSession.value) {
        activeSession.value.status = 'running';
        if (!activeSession.value.timer) activeSession.value.timer = {};
        activeSession.value.timer.status = 'running';
        activeSession.value.timer.startTime = startTimeIso;
        activeSession.value.timer.endTime = null;
        activeSession.value.timer.elapsedSeconds = 0;
        activeSession.value.manualTotalWaktu = '';
        activeSession.value.duration = '';
      }


      try {
        const res = await fetch('/api/trace/session/start', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
          body: JSON.stringify({
            no_batch: ctx.no_batch,
            tahun: ctx.tahun,
            tower: ctx.tower
          })
        });
        const data = await res.json();
        if (data.success && data.session) {
          applyServerSession(data.session);
          if (isForwardMode && forwardModule.runForwardTrace) {
            forwardModule.runForwardTrace(activeSession.value?.forward);
          } else {
            doTrace();
          }
        } else {
          copiedToast.value = data.error || data.message || 'Gagal memulai sesi audit.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
        }
      } catch (err) {
        console.error('startTraceabilityAudit error:', err);
      }
    }

    async function stopTraceabilityAudit() {
      const isVerifDone = isVerificationConsensusComplete(auditVerification.value);
      if (!isAdmin.value && !isVerifDone) {
        copiedToast.value = 'Waktu hanya dapat dihentikan oleh Admin atau saat verifikasi lengkap.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
        return false;
      }
      const isForwardMode = activeSession.value?.jenis === 'Forward' || auditSession.jenis === 'Forward';
      if (!isForwardMode && flowReviewGate.value?.enforceable && !flowReviewGate.value.eligible) {
        copiedToast.value = flowReviewGate.value.reason || 'Masih ada blok Flow+PIC yang wajib disetujui Manager.';
        setTimeout(() => { copiedToast.value = ''; }, 5000);
        return false;
      }
      const ctx = getVerificationBatchContext();
      if (!ctx) return false;

      try {
        const res = await fetch('/api/trace/session/stop', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
          body: JSON.stringify({
            no_batch: ctx.no_batch,
            tahun: ctx.tahun,
            tower: ctx.tower
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          copiedToast.value = data.error || 'Belum dapat menyelesaikan audit: pemeriksaan Flow+PIC belum lengkap.';
          setTimeout(() => { copiedToast.value = ''; }, 5000);
          return false;
        }
        if (data.session) applyServerSession(data.session);
        return true;
      } catch (err) {
        console.error('stopTraceabilityAudit error:', err);
        copiedToast.value = 'Gagal menghubungi server untuk menyelesaikan audit.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
        return false;
      }
    }

    async function resetTraceabilityAudit() {
      if (!isAdmin.value) {
        copiedToast.value = 'Hanya Admin yang berwenang me-reset simulasi audit.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
        return;
      }
      if (!confirm('Apakah Anda yakin ingin me-reset data penelusuran & timer audit ini kembali ke awal?')) {
        return;
      }
      try {
        const ctx = getVerificationBatchContext();
        if (!ctx) {
          copiedToast.value = 'Batch, tahun, dan tower wajib valid untuk reset audit.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }
        const { no_batch: batch, tahun, tower } = ctx;

        const res = await fetch('/api/trace/session/reset', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
          body: JSON.stringify({ no_batch: batch, tahun, tower })
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.error || errData.message || 'Gagal mereset sesi di server.');
        }
        await resetAuditVerification();

        auditTimer.status = 'idle';
        auditTimer.startTime = null;
        auditTimer.endTime = null;
        auditTimer.elapsedSeconds = 0;
        auditSession.manualTotalWaktu = '';
        auditSession.manualWaktuStart = '';
        auditSession.manualWaktuEnd = '';
        auditVerification.value = null;

        const cleanNum = extractBatchNum(batch);
        traceabilitySessions.forEach(s => {
          if (cleanNum && extractBatchNum(s.noBatch) === cleanNum) {
            s.status = 'draft';
            if (!s.timer) s.timer = {};
            s.timer.status = 'idle';
            s.timer.startTime = null;
            s.timer.endTime = null;
            s.timer.elapsedSeconds = 0;
            s.manualTotalWaktu = '';
            s.duration = '';
            s.traceResult = null;
            s.verification = null;
          }
        });

        if (activeSession.value) {
          activeSession.value.status = 'draft';
          if (!activeSession.value.timer) activeSession.value.timer = {};
          activeSession.value.timer.status = 'idle';
          activeSession.value.timer.startTime = null;
          activeSession.value.timer.endTime = null;
          activeSession.value.timer.elapsedSeconds = 0;
          activeSession.value.manualTotalWaktu = '';
          activeSession.value.duration = '';
          activeSession.value.traceResult = null;
          activeSession.value.verification = null;

          await syncSessionToDB(activeSession.value);
        }

        traceResult.value = null;
        copiedToast.value = 'Data penelusuran & timer audit berhasil di-reset ke status awal.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
      } catch (err) {
        console.error('resetTraceabilityAudit error:', err);
        copiedToast.value = 'Gagal me-reset sesi audit: ' + (err.message || err);
        setTimeout(() => { copiedToast.value = ''; }, 3000);
      }
    }

    async function resetSessionWorkOrder(sessionId) {
      if (!isAdmin.value) {
        copiedToast.value = 'Hanya Admin yang berwenang me-reset sesi Work Order.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
        return;
      }
      const s = traceabilitySessions.find(x => x.id === sessionId);
      if (!s) return;
      const name = s.code || s.id;
      if (!confirm(`Reset data penelusuran & timer Work Order ${name} (${s.noBatch || s.forward?.namaBahan}) ke status awal?`)) {
        return;
      }

      s.status = 'draft';
      if (!s.timer) s.timer = {};
      s.timer.status = 'idle';
      s.timer.startTime = null;
      s.timer.endTime = null;
      s.timer.elapsedSeconds = 0;
      s.manualTotalWaktu = '';
      s.duration = '';
      s.traceResult = null;
      s.verification = null;


      if (activeSessionId.value === sessionId) {
        auditTimer.status = 'idle';
        auditTimer.startTime = null;
        auditTimer.endTime = null;
        auditTimer.elapsedSeconds = 0;
        auditSession.manualTotalWaktu = '';
        auditVerification.value = null;
        traceResult.value = null;
      }

      try {
        const batch = String(s.noBatch || '').trim();
        const yr = parseInt(s.tahun, 10);
        const tw = String(s.tower || '').trim();
        if (!batch || !Number.isInteger(yr) || !['1', '2'].includes(tw)) {
          throw new Error('Konteks batch/tahun/tower Work Order tidak valid.');
        }
        await fetch('/api/trace/session/reset', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
          body: JSON.stringify({ no_batch: batch, tahun: yr, tower: tw })
        });
        await fetch('/api/trace/verify/reset', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
          body: JSON.stringify({ no_batch: batch, tahun: yr, tower: tw })
        });
      } catch (_) {}

      await syncSessionToDB(s);

      copiedToast.value = `Work Order ${name} berhasil di-reset ke status awal.`;
      setTimeout(() => { copiedToast.value = ''; }, 3000);
    }

    // ── Human-in-the-Loop Verifikasi Lapangan (Konsentrasi Lye & Helper Packing) ──
    const auditVerification = ref(null);
    const isVerificationModalOpen = ref(false);
    const verifSubmitting = ref(false);
    const verifForm = reactive({
      konsentrasi_lye: '',
      helper_packing: '',
      no_coa: '',
      verifikasi_kendaraan: '',
      pic_pa: '',
      pic_produksi: '',
      pic_qc: ''
    });

    function getVerificationBatchContext() {
      const batch = String(traceResult.value?.input?.noBatchFull || traceForm.noBatch || activeSession.value?.noBatch || '').trim();
      const rawYear = traceResult.value?.input?.tahun ?? traceForm.tahun ?? activeSession.value?.tahun;
      const tahun = parseInt(rawYear, 10);
      const tower = String(traceResult.value?.input?.tower ?? traceForm.tower ?? activeSession.value?.tower ?? '').trim();
      if (!batch || !Number.isInteger(tahun) || !['1', '2'].includes(tower)) {
        return null;
      }
      return { no_batch: batch, tahun, tower };
    }

    function findSessionByContext(batch, tahun, tower) {
      const cleanNum = extractBatchNum(batch);
      return traceabilitySessions.find(x =>
        extractBatchNum(x.noBatch) === cleanNum &&
        Number(x.tahun || 2026) === Number(tahun) &&
        String(x.tower || '1') === String(tower)
      );
    }

    function openVerificationModal() {
      const ctx = getVerificationBatchContext();
      if (!ctx) {
        copiedToast.value = 'Pilih batch, tahun, dan tower terlebih dahulu sebelum membuka verifikasi.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
        return;
      }
      const v = activeSession.value?.verification || (extractBatchNum(auditVerification.value?.no_batch) === extractBatchNum(ctx.no_batch) && Number(auditVerification.value?.tahun) === ctx.tahun && String(auditVerification.value?.tower) === ctx.tower ? auditVerification.value : null);
      verifForm.konsentrasi_lye = v?.konsentrasi_lye || '';
      verifForm.helper_packing = v?.helper_packing || '';
      const userFullName = authUser.value?.full_name || authUser.value?.username || '';
      verifForm.pic_pa = v?.pic_pa || (authRole.value === 'pa' ? userFullName : '');
      verifForm.pic_produksi = v?.pic_produksi || (authRole.value === 'produksi' ? userFullName : '');
      isVerificationModalOpen.value = true;
    }

    let lastSyncedVerifCtx = '';
    let lastServerVerifSnap = {};
    watch(auditVerification, (v) => {
      const ctxKey = `${traceForm.noBatch || ''}|${traceForm.tahun || ''}|${traceForm.tower || ''}`;
      const isNewCtx = ctxKey !== lastSyncedVerifCtx;
      const userFullName = authUser.value?.full_name || authUser.value?.username || '';
      const serverVals = {
        konsentrasi_lye: v?.konsentrasi_lye || '',
        helper_packing: v?.helper_packing || '',
        no_coa: v?.no_coa || '',
        verifikasi_kendaraan: v?.verifikasi_kendaraan || '',
        pic_pa: v?.pic_pa || (authRole.value === 'pa' ? userFullName : ''),
        pic_produksi: v?.pic_produksi || (authRole.value === 'produksi' ? userFullName : ''),
        pic_qc: v?.pic_qc || (authRole.value === 'qc' ? userFullName : ''),
      };
      Object.keys(serverVals).forEach((field) => {
        const prevServer = lastServerVerifSnap[field] ?? '';
        const isDirty = !isNewCtx && verifForm[field] !== prevServer;
        if (!isDirty) {
          verifForm[field] = serverVals[field];
        }
      });
      lastSyncedVerifCtx = ctxKey;
      lastServerVerifSnap = serverVals;
    }, { immediate: true });

    function closeVerificationModal() {
      isVerificationModalOpen.value = false;
    }

    let verificationPollInterval = null;

    function startVerificationSync() {
      if (verificationPollInterval) clearInterval(verificationPollInterval);
      verificationPollInterval = setInterval(async () => {
        if (auditTimer.status !== 'running') {
          clearInterval(verificationPollInterval);
          verificationPollInterval = null;
          return;
        }
        const batch = traceResult.value?.input?.noBatchFull || traceForm.noBatch;
        if (!batch) return;
        const tahun = traceResult.value?.input?.tahun || traceForm.tahun || 2026;
        const tower = traceResult.value?.input?.tower || traceForm.tower || '1';
        try {
          const res = await fetch(`/api/trace/verify/${encodeURIComponent(batch)}?tahun=${tahun}&tower=${tower}`);
          const data = await res.json();
          if (data.success && data.verification) {
            let changed = true;
            try {
              changed = JSON.stringify(auditVerification.value || null) !== JSON.stringify(data.verification || null);
            } catch (_) {}
            if (changed) {
              auditVerification.value = data.verification;
            }
            if (data.verification.helper_packing && traceResult.value?.packing) {
              traceResult.value.packing.helper_packing = data.verification.helper_packing;
            }
            if (data.verification.konsentrasi_lye && traceResult.value?.pa?.cip) {
              ['evaporation', 'final_tank', 'extraction', 'dryer', 'rework'].forEach(k => {
                if (traceResult.value.pa.cip[k]) traceResult.value.pa.cip[k].konsentrasi_lye = data.verification.konsentrasi_lye;
              });
            }
            if (isVerificationConsensusComplete(data.verification)) {
              if (data.verification.duration_seconds > 0) {
                auditTimer.elapsedSeconds = data.verification.duration_seconds;
              }
              auditTimer.status = 'completed';
              auditTimer.endTime = new Date();
              if (activeSession.value) {
                activeSession.value.status = 'completed';
                if (!activeSession.value.timer) activeSession.value.timer = {};
                activeSession.value.timer.status = 'completed';
                activeSession.value.timer.endTime = new Date().toISOString();
                activeSession.value.timer.elapsedSeconds = auditTimer.elapsedSeconds;
                activeSession.value.duration = formatElapsedDuration(auditTimer.elapsedSeconds);
                activeSession.value.manualTotalWaktu = activeSession.value.duration;

              }
              stopTraceabilityAudit();
              if (isVerificationModalOpen.value) {
                isVerificationModalOpen.value = false;
              }
              copiedToast.value = `Seluruh PIC telah menyepakati! Simulasi audit selesai dalam ${formatElapsedDuration(auditTimer.elapsedSeconds)}.`;
              setTimeout(() => { copiedToast.value = ''; }, 4000);
            }
          }
        } catch (_) {}
      }, 3000);
    }

    function stopVerificationSync() {
      if (verificationPollInterval) {
        clearInterval(verificationPollInterval);
        verificationPollInterval = null;
      }
    }

    async function submitVerificationDraft(role) {
      verifSubmitting.value = true;
      try {
        const ctx = getVerificationBatchContext();
        if (!ctx) {
          copiedToast.value = 'Batch, tahun, dan tower wajib valid sebelum menyimpan draft.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }
        const { no_batch: batch, tahun, tower } = ctx;

        const payload = {
          no_batch: batch,
          tahun,
          tower,
          duration_seconds: auditTimer.elapsedSeconds
        };

        if (role === 'pa' && isPa.value) {
          payload.konsentrasi_lye = verifForm.konsentrasi_lye;
          payload.status_pa = 'draft';
          payload.action = 'save_draft_pa';
        } else if (role === 'produksi' && isProduksi.value) {
          payload.helper_packing = verifForm.helper_packing;
          payload.status_produksi = 'draft';
          payload.action = 'save_draft_produksi';
        } else if (role === 'qc' && authRole.value === 'qc') {
          payload.no_coa = verifForm.no_coa;
          payload.verifikasi_kendaraan = verifForm.verifikasi_kendaraan;
          payload.status_qc = 'draft';
          payload.action = 'save_draft_qc';
        } else {
          copiedToast.value = 'Aksi hanya dapat dilakukan oleh divisi terkait.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }

        const res = await fetch('/api/trace/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          copiedToast.value = data.error || data.message || 'Gagal menyimpan draft verifikasi.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }

        auditVerification.value = data.verification;
        if (activeSession.value) activeSession.value.verification = data.verification;
        const targetSession = findSessionByContext(batch, tahun, tower);
        if (targetSession) targetSession.verification = data.verification;

        if (traceResult.value) {
          traceResult.value.verification = data.verification;
          if (traceResult.value.packing && data.verification.helper_packing) {
            traceResult.value.packing.helper_packing = data.verification.helper_packing;
          }
          if (traceResult.value.pa?.cip && data.verification.konsentrasi_lye) {
            ['evaporation', 'final_tank', 'extraction', 'dryer', 'rework'].forEach(k => {
              if (traceResult.value.pa.cip[k]) traceResult.value.pa.cip[k].konsentrasi_lye = data.verification.konsentrasi_lye;
            });
          }
          if (data.verification.no_coa || data.verification.verifikasi_kendaraan || data.verification.pic_qc) {
            if (!traceResult.value.distribusi) traceResult.value.distribusi = {};
            if (data.verification.no_coa) traceResult.value.distribusi.no_coa = data.verification.no_coa;
            if (data.verification.verifikasi_kendaraan) traceResult.value.distribusi.verifikasi_kendaraan = data.verification.verifikasi_kendaraan;
            if (data.verification.pic_qc) traceResult.value.distribusi.pic_qc = data.verification.pic_qc;
          }
        }

        copiedToast.value = role === 'pa'
          ? `Draft Konsentrasi Lye (${data.verification.konsentrasi_lye}) tersimpan. Timer tetap berjalan.`
          : role === 'qc'
            ? `Draft CoA & Verifikasi Kendaraan QC tersimpan.`
            : `Draft Helper Packing tersimpan. Timer tetap berjalan.`;
        setTimeout(() => { copiedToast.value = ''; }, 3000);
      } catch (err) {
        console.error('submitVerificationDraft error:', err);
        copiedToast.value = 'Gagal menyimpan draft verifikasi.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
      } finally {
        verifSubmitting.value = false;
      }
    }

    async function submitVerificationFinal(role) {
      verifSubmitting.value = true;
      try {
        const ctx = getVerificationBatchContext();
        if (!ctx) {
          copiedToast.value = 'Batch, tahun, dan tower wajib valid sebelum mengonfirmasi verifikasi.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }
        const { no_batch: batch, tahun, tower } = ctx;

        const payload = {
          no_batch: batch,
          tahun,
          tower,
          duration_seconds: auditTimer.elapsedSeconds
        };

        if (role === 'pa' && isPa.value) {
          payload.konsentrasi_lye = verifForm.konsentrasi_lye;
          payload.status_pa = 'verified';
          payload.action = 'verify_pa';
        } else if (role === 'produksi' && isProduksi.value) {
          payload.helper_packing = verifForm.helper_packing;
          payload.status_produksi = 'verified';
          payload.action = 'verify_produksi';
        } else if (role === 'qc' && authRole.value === 'qc') {
          payload.no_coa = verifForm.no_coa;
          payload.verifikasi_kendaraan = verifForm.verifikasi_kendaraan;
          payload.status_qc = 'verified';
          payload.action = 'verify_qc';
        } else {
          copiedToast.value = 'Konfirmasi persetujuan hanya dapat dilakukan oleh akun divisi PA, Produksi, atau QC terkait.';
          setTimeout(() => { copiedToast.value = ''; }, 3500);
          return;
        }

        const res = await fetch('/api/trace/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          copiedToast.value = data.error || data.message || 'Gagal mengonfirmasi verifikasi.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }

        auditVerification.value = data.verification;
        if (activeSession.value) activeSession.value.verification = data.verification;
        const targetSession = findSessionByContext(batch, tahun, tower);
        if (targetSession) targetSession.verification = data.verification;

        if (traceResult.value) {
          traceResult.value.verification = data.verification;
          if (traceResult.value.packing && data.verification.helper_packing) {
            traceResult.value.packing.helper_packing = data.verification.helper_packing;
          }
          if (traceResult.value.pa?.cip && data.verification.konsentrasi_lye) {
            ['evaporation', 'final_tank', 'extraction', 'dryer', 'rework'].forEach(k => {
              if (traceResult.value.pa.cip[k]) traceResult.value.pa.cip[k].konsentrasi_lye = data.verification.konsentrasi_lye;
            });
          }
          if (data.verification.no_coa || data.verification.verifikasi_kendaraan || data.verification.pic_qc) {
            if (!traceResult.value.distribusi) traceResult.value.distribusi = {};
            if (data.verification.no_coa) traceResult.value.distribusi.no_coa = data.verification.no_coa;
            if (data.verification.verifikasi_kendaraan) traceResult.value.distribusi.verifikasi_kendaraan = data.verification.verifikasi_kendaraan;
            if (data.verification.pic_qc) traceResult.value.distribusi.pic_qc = data.verification.pic_qc;
          }
        }

        const isComplete = isVerificationConsensusComplete(data.verification) && isFlowGateCompleted(activeSession.value);
        if (isComplete) {
          const stopped = await stopTraceabilityAudit();
          if (stopped) {
            copiedToast.value = `Seluruh PIC dan blok Flow+PIC telah disetujui! Audit resmi selesai dalam ${formatElapsedDuration(auditTimer.elapsedSeconds)}.`;
            setTimeout(() => { copiedToast.value = ''; }, 4000);
          }
        } else if (isVerificationConsensusComplete(data.verification)) {
          copiedToast.value = flowReviewGate.value?.reason || 'Parameter PA & Produksi tersimpan; menunggu persetujuan Manager pada seluruh blok Flow+PIC.';
          setTimeout(() => { copiedToast.value = ''; }, 5000);
        } else {
          if (role === 'pa') {
            copiedToast.value = `Verifikasi PA resmi dikonfirmasi! Menunggu konfirmasi dari PIC Produksi.`;
          } else if (role === 'produksi') {
            copiedToast.value = `Verifikasi Produksi resmi dikonfirmasi! Menunggu konfirmasi dari PIC PA.`;
          } else {
            copiedToast.value = `Konfirmasi tersimpan. Menunggu kelengkapan konfirmasi kedua PIC.`;
          }
          setTimeout(() => { copiedToast.value = ''; }, 4000);
        }
      } catch (err) {
        console.error('submitVerificationFinal error:', err);
        copiedToast.value = 'Gagal mengonfirmasi verifikasi.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
      } finally {
        verifSubmitting.value = false;
      }
    }

    async function unverifyPa() {
      verifSubmitting.value = true;
      try {
        const ctx = getVerificationBatchContext();
        if (!ctx) {
          copiedToast.value = 'Batch, tahun, dan tower wajib valid.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }
        const { no_batch: batch, tahun, tower } = ctx;

        const res = await fetch('/api/trace/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
          body: JSON.stringify({
            no_batch: batch,
            tahun,
            tower,
            action: 'unverify_pa'
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          copiedToast.value = data.error || data.message || 'Gagal membatalkan konfirmasi PA.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }
        if (data.verification) {
          auditVerification.value = data.verification;
          if (activeSession.value) activeSession.value.verification = data.verification;
          copiedToast.value = 'Konfirmasi PA dibatalkan. Anda dapat mengedit kembali.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
        }
      } catch (err) {
        console.error('unverifyPa error:', err);
        copiedToast.value = 'Gagal membatalkan konfirmasi PA.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
      } finally {
        verifSubmitting.value = false;
      }
    }

    async function unverifyProduksi() {
      verifSubmitting.value = true;
      try {
        const ctx = getVerificationBatchContext();
        if (!ctx) {
          copiedToast.value = 'Batch, tahun, dan tower wajib valid.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }
        const { no_batch: batch, tahun, tower } = ctx;

        const res = await fetch('/api/trace/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
          body: JSON.stringify({
            no_batch: batch,
            tahun,
            tower,
            action: 'unverify_produksi'
          })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          copiedToast.value = data.error || data.message || 'Gagal membatalkan konfirmasi Produksi.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }
        if (data.verification) {
          auditVerification.value = data.verification;
          if (activeSession.value) activeSession.value.verification = data.verification;
          copiedToast.value = 'Konfirmasi Produksi dibatalkan. Anda dapat mengedit kembali.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
        }
      } catch (err) {
        console.error('unverifyProduksi error:', err);
        copiedToast.value = 'Gagal membatalkan konfirmasi Produksi.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
      } finally {
        verifSubmitting.value = false;
      }
    }

    async function unverifyQc() {
      verifSubmitting.value = true;
      try {
        const ctx = getVerificationBatchContext();
        if (!ctx) {
          copiedToast.value = 'Batch, tahun, dan tower wajib valid.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }
        const { no_batch: batch, tahun, tower } = ctx;
        const res = await fetch('/api/trace/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
          body: JSON.stringify({ no_batch: batch, tahun, tower, action: 'unverify_qc' })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          copiedToast.value = data.error || data.message || 'Gagal membatalkan konfirmasi QC.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }
        if (data.verification) {
          auditVerification.value = data.verification;
          if (activeSession.value) activeSession.value.verification = data.verification;
          copiedToast.value = 'Konfirmasi QC dibatalkan. Anda dapat mengedit kembali.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
        }
      } catch (err) {
        console.error('unverifyQc error:', err);
        copiedToast.value = 'Gagal membatalkan konfirmasi QC.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
      } finally {
        verifSubmitting.value = false;
      }
    }

    async function onManualPicsSaved(payload) {
      if (!payload?.verification) return;
      auditVerification.value = payload.verification;
      if (activeSession.value) activeSession.value.verification = payload.verification;
      copiedToast.value = 'PIC manual tersimpan & disinkronkan ke Form F/QC/01.030.';
      setTimeout(() => { copiedToast.value = ''; }, 3200);
      if (traceResult.value?.input?.noBatchFull && typeof doTrace === 'function') {
        try { await doTrace(true); } catch (_) {}
      }
    }

    async function submitAdminCorrection(division) {
      if (!isAdmin.value) return;
      verifSubmitting.value = true;
      try {
        const ctx = getVerificationBatchContext();
        if (!ctx) {
          copiedToast.value = 'Batch, tahun, dan tower wajib valid sebelum koreksi admin.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }
        const { no_batch: batch, tahun, tower } = ctx;

        const payload = {
          no_batch: batch,
          tahun,
          tower,
          action: 'admin_correction',
          reason: `Koreksi admin parameter ${division === 'pa' ? 'PA' : (division === 'qc' ? 'QC' : 'Produksi')}`,
        };
        if (division === 'pa') payload.konsentrasi_lye = verifForm.konsentrasi_lye;
        else if (division === 'qc') {
          payload.no_coa = verifForm.no_coa;
          payload.verifikasi_kendaraan = verifForm.verifikasi_kendaraan;
        } else payload.helper_packing = verifForm.helper_packing;

        const res = await fetch('/api/trace/verify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
          body: JSON.stringify(payload)
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          copiedToast.value = data.error || data.message || 'Gagal menyimpan koreksi admin.';
          setTimeout(() => { copiedToast.value = ''; }, 3500);
          return;
        }
        auditVerification.value = data.verification;
        if (activeSession.value) activeSession.value.verification = data.verification;
        copiedToast.value = `Koreksi admin (${division.toUpperCase()}) tersimpan. Menunggu tanda tangan ulang oleh PIC ${division.toUpperCase()}.`;
        setTimeout(() => { copiedToast.value = ''; }, 4000);
      } catch (err) {
        console.error('submitAdminCorrection error:', err);
        copiedToast.value = 'Gagal menyimpan koreksi admin.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
      } finally {
        verifSubmitting.value = false;
      }
    }

    async function submitVerification() {
      return submitVerificationFinal(isPa.value ? 'pa' : 'produksi');
    }

    async function resetAuditVerification() {
      const ctx = getVerificationBatchContext();
      if (!ctx) {
        copiedToast.value = 'Batch, tahun, dan tower wajib valid untuk reset verifikasi.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
        return;
      }
      const { no_batch: batch, tahun, tower } = ctx;
      try {
        const res = await fetch('/api/trace/verify/reset', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
          body: JSON.stringify({ no_batch: batch, tahun, tower })
        });
        const data = await res.json();
        if (!res.ok || !data.success) {
          copiedToast.value = data.error || data.message || 'Gagal mereset verifikasi.';
          setTimeout(() => { copiedToast.value = ''; }, 3000);
          return;
        }
        auditVerification.value = null;
        if (activeSession.value) {
          activeSession.value.verification = null;
        }
        const targetSession = findSessionByContext(batch, tahun, tower);
        if (targetSession) {
          targetSession.verification = null;
        }
        if (traceResult.value) {
          traceResult.value.verification = null;
          if (traceResult.value.packing) traceResult.value.packing.helper_packing = '';
          if (traceResult.value.pa?.cip) {
            ['evaporation', 'final_tank', 'extraction', 'dryer', 'rework'].forEach(k => {
              if (traceResult.value.pa.cip[k]) traceResult.value.pa.cip[k].konsentrasi_lye = '-';
            });
          }
        }
      } catch (err) {
        console.error('resetAuditVerification error:', err);
        copiedToast.value = 'Gagal mereset verifikasi.';
        setTimeout(() => { copiedToast.value = ''; }, 3000);
      }
    }

    const traceForm = reactive({
      noBatch: 'A370/26',
      tower: '1',
      tahun: 2026,
    });

    const availableYears = ref([]);

    async function loadAvailableYears() {
      try {
        const res = await fetch('/api/trace/years');
        const data = await res.json();
        if (res.ok && data.success && Array.isArray(data.years)) {
          availableYears.value = data.years;
          if (data.years.length > 0 && !availableYears.value.includes(traceForm.tahun)) {
            traceForm.tahun = availableYears.value[0];
          }
        } else {
          availableYears.value = [];
        }
      } catch (err) {
        availableYears.value = [];
        console.error('loadAvailableYears error:', err);
      }
    }

    const expectedFormattedBatch = computed(() => {
      const pfx = String(traceForm.tower) === '2' ? 'B' : 'A';
      const yr2 = String(traceForm.tahun || 2026).slice(-2);
      return `${pfx}370/${yr2}`;
    });

    function applyBatchFormatting() {
      if (!traceForm.noBatch) return;
      const str = String(traceForm.noBatch).trim();
      if (!str) return;

      const pfx = String(traceForm.tower) === '2' ? 'B' : 'A';
      const yr2 = String(traceForm.tahun || 2026).slice(-2);

      const match = str.match(/([a-zA-Z]?)\s*(\d+)(?:\/(\d{2,4}))?/);
      if (match) {
        let num = match[2];
        if (num.length < 3) {
          num = num.padStart(3, '0');
        }
        let yr = yr2;
        if (match[3]) {
          const rawYr = match[3];
          yr = rawYr.length === 4 ? rawYr.slice(-2) : rawYr;
          const fullYr = parseInt(rawYr.length === 2 ? ('20' + rawYr) : rawYr, 10);
          if (!isNaN(fullYr) && traceForm.tahun !== fullYr) {
            traceForm.tahun = fullYr;
          }
        }
        let targetPfx = pfx;
        if (match[1]) {
          const l = match[1].toUpperCase();
          if (l === 'A') {
            targetPfx = 'A';
            traceForm.tower = '1';
          } else if (l === 'B') {
            targetPfx = 'B';
            traceForm.tower = '2';
          }
        }
        traceForm.noBatch = `${targetPfx}${num}/${yr}`;
      }
    }

    function onTowerDropdownChange() {
      const pfx = String(traceForm.tower) === '2' ? 'B' : 'A';
      if (traceForm.noBatch) {
        const m = String(traceForm.noBatch).trim().match(/^[a-zA-Z]?(\d+.*)$/);
        if (m) {
          traceForm.noBatch = `${pfx}${m[1]}`;
        }
      }
    }

    function onTahunDropdownChange() {
      const yr2 = String(traceForm.tahun || 2026).slice(-2);
      if (traceForm.noBatch && traceForm.noBatch.includes('/')) {
        traceForm.noBatch = traceForm.noBatch.split('/')[0] + '/' + yr2;
      }
    }

    function setTower(tw) {
      traceForm.tower = String(tw);
      onTowerDropdownChange();
    }

    function formatIndoDate(val, addYears = 0) {
      if (!val) return '-';
      const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
      const dt = new Date(val);
      if (isNaN(dt.getTime())) return String(val);
      const day = dt.getDate();
      const month = months[dt.getMonth()];
      const year = dt.getFullYear() + addYears;
      return `${day} ${month} ${year}`;
    }

    const headerNamaProduk = computed(() => {
      const d = traceResult.value;
      if (!d) return '-';
      return d.packing?.nama_produk || d.dryer?.nama_produk || '-';
    });

    const headerTanggalProduksi = computed(() => {
      const d = traceResult.value;
      if (!d) return '-';
      const raw = d.packing?.tanggal || d.dryer?.tanggal;
      return raw ? formatIndoDate(raw) : '-';
    });

    const headerBestBefore = computed(() => {
      const d = traceResult.value;
      if (!d) return '-';
      const fgwBB = d.distribusi?.raw_rows?.find(r => r.tanggal_best_before)?.tanggal_best_before;
      if (fgwBB) return formatIndoDate(fgwBB, 0);
      const raw = d.packing?.tanggal || d.dryer?.tanggal;
      return raw ? formatIndoDate(raw, 2) : '-';
    });

    const headerPin = computed(() => {
      const d = traceResult.value;
      if (!d) return '-';
      return d.packing?.pin || d.dryer?.pin || '-';
    });

    const headerNomorBox = computed(() => {
      const d = traceResult.value;
      if (!d) return '-';
      const fgwRows = (d.distribusi?.raw_rows || []).filter(r => String(r.status || '').toUpperCase() !== 'BO' && !r.batch_rework && !r.kode_bo);
      const starts = fgwRows.map(r => parseInt(String(r.start_no || '').replace(/\D/g, ''), 10)).filter(n => Number.isFinite(n) && n > 0);
      const ends = fgwRows.map(r => parseInt(String(r.end_no || '').replace(/\D/g, ''), 10)).filter(n => Number.isFinite(n) && n > 0);
      if (starts.length && ends.length) {
        return `p.${String(Math.min(...starts)).padStart(3, '0')} - ${String(Math.max(...ends)).padStart(3, '0')}`;
      }
      if (d.packing?.ok_box && Number(d.packing.ok_box) > 0) {
        const totalBox = Math.round(Number(d.packing.ok_box));
        const holdPart = d.packing?.hold_box > 0 ? ` (+ ${Math.round(Number(d.packing.hold_box))} Hold)` : '';
        const boPart = d.packing?.bo_box > 0 ? ` (+ ${Math.round(Number(d.packing.bo_box))} BO)` : '';
        return `p.001 - ${String(totalBox).padStart(3, '0')}${holdPart}${boPart}`;
      }
      if (d.packing?.hold_box && Number(d.packing.hold_box) > 0) {
        const totalBox = Math.round(Number(d.packing.hold_box));
        const boPart = d.packing?.bo_box > 0 ? ` (+ ${Math.round(Number(d.packing.bo_box))} BO)` : '';
        return `p.001 - ${String(totalBox).padStart(3, '0')} (Hold)${boPart}`;
      }
      if (d.packing?.bo_box && Number(d.packing.bo_box) > 0) {
        const totalBox = Math.round(Number(d.packing.bo_box));
        return `p.001 - ${String(totalBox).padStart(3, '0')} (BO)`;
      }
      return '-';
    });

    const headerOutputKg = computed(() => {
      if (counterOutputKg.value > 0) return counterOutputKg.value;
      return resolveHeaderOutput(traceResult.value).kg;
    });

    const headerOutputBox = computed(() => {
      if (counterBox.value > 0) return counterBox.value;
      return resolveHeaderOutput(traceResult.value).box;
    });

    const headerIsFgwShipped = computed(() => resolveHeaderOutput(traceResult.value).isFgwShipped);
    const headerFgwSisaBox = computed(() => resolveHeaderOutput(traceResult.value).sisaBox);
    const headerFgwReworkBox = computed(() => resolveHeaderOutput(traceResult.value).reworkBox);

    const headerIsHoldOutput = computed(() => {
      if (headerIsFgwShipped.value) return false;
      return traceResult.value?.packing?.output_status === 'HOLD';
    });

    const headerIsBoOutput = computed(() => {
      if (headerIsFgwShipped.value) return false;
      return traceResult.value?.packing?.output_status === 'BO';
    });

    const headerIsPartialBo = computed(() => {
      if (headerIsFgwShipped.value) return false;
      const st = traceResult.value?.packing?.output_status;
      return st === 'OK_PARTIAL_BO' || st === 'OK_PARTIAL_HOLD_BO';
    });

    const headerHoldBox = computed(() => {
      if (headerIsFgwShipped.value) return 0;
      const d = traceResult.value;
      return d?.packing?.hold_box ? Math.round(Number(d.packing.hold_box)) : 0;
    });

    const headerBoBox = computed(() => {
      if (headerIsFgwShipped.value) return 0;
      const d = traceResult.value;
      return d?.packing?.bo_box ? Math.round(Number(d.packing.bo_box)) : 0;
    });

    const headerIsTrialBatch = computed(() => {
      const d = traceResult.value;
      if (!d) return false;
      const isExtTrial = Boolean(d.extraction?.raw_rows?.some(r => String(r.Batch || '').toLowerCase().includes('trial')));
      const isPackTrial = String(d.packing?.nama_produk || '').toLowerCase().includes('trial') || String(d.packing?.abnormalitas || '').toLowerCase().includes('trial');
      return isExtTrial || isPackTrial;
    });

    const headerYieldVal = computed(() => {
      if (counterYield.value !== null && counterYield.value > 0) return counterYield.value;
      const d = traceResult.value;
      const raw = d?.roasting?.yield_roasting_num ?? d?.mass_balance?.yield;
      if (raw !== undefined && raw !== null && !isNaN(Number(raw))) return Number(raw);
      if (d?.roasting?.yield_roasting) {
        const p = parseFloat(String(d.roasting.yield_roasting).replace(',', '.').replace('%', ''));
        if (!isNaN(p)) return p;
      }
      return null;
    });

    const headerRasioVal = computed(() => {
      const d = traceResult.value;
      return d?.calculations?.icRatio || d?.mass_balance?.icRatio || d?.mass_balance?.rasio_ic || null;
    });

    function getItemValue(key, item) {
      if (item && item.directValue !== undefined && item.directValue !== null) {
        return String(item.directValue);
      }
      if (!key) return '-';
      const d = traceResult.value;
      if (!d) return '-';

      // Single Source of Truth: Shared Resolver (Pure MySQL from clusterTraceStore)
      if (typeof window.getTraceItemValue === 'function') {
        const sharedVal = window.getTraceItemValue(key, d);
        if (sharedVal !== undefined && sharedVal !== null && sharedVal !== '') {
          return sharedVal;
        }
      }

      // QC Auto-Mapped Keys
      if (d.qc && d.qc[key] !== undefined && d.qc[key] !== null) return String(d.qc[key]);
      return '-';
    }

    function getPaChecklistRows(key) {
      if (!key || !traceResult.value || typeof window.getPaChecklistRows !== 'function') return [];
      return window.getPaChecklistRows(key, traceResult.value);
    }

    function getSheetRowUrl(tableName, sheetRow, endRow) {
      if (!tableName) return '';
      const baseUrl = getTableSheetUrlClient(tableName);
      if (!baseUrl) return '';
      const r1 = Number(sheetRow);
      if (!Number.isFinite(r1) || r1 <= 0) return baseUrl;
      const r2 = Number(endRow);
      const end = Number.isFinite(r2) && r2 >= r1 ? r2 : r1;
      return `${baseUrl}&range=${r1}:${end}`;
    }

    const picList = ['Produksi', 'PA', 'QC', 'FGW', 'RMW'];
    const miniBatchList = [
      { code: 'LACAK', tab: 'pipeline', label: 'Pelacakan Alur Batch' },
      { code: 'FORM',  tab: 'report',   label: 'Form F/QC/01.030' },
      { code: 'DEPT',  tab: 'review',   label: 'Pemeriksaan Departemen' },
    ];
    const miniPicList = [
      { code: 'PRD', key: 'Produksi', label: 'Divisi Produksi', desc: '11 Tabel Proses' },
      { code: 'PA',  key: 'PA',       label: 'Process Assurance', desc: '8 Tabel Verifikasi' },
      { code: 'QC',  key: 'QC',       label: 'Quality Control', desc: '22 Tabel Uji Mutu' },
      { code: 'FGW', key: 'FGW',      label: 'Gudang FG (FGW)', desc: '1 Tabel Distribusi' },
      { code: 'RMW', key: 'RMW',      label: 'Bahan Baku (RMW)', desc: '4 Tabel GBB & UPBM' },
      { code: 'ALL', key: 'Semua',    label: 'Semua Divisi', desc: '46 Tabel Database' },
    ];
    const towerOptions = ['Tower 1', 'Tower 2', 'Non-Tower / Semua'];
    const savedPic = (() => { try { return localStorage.getItem('traceability_selected_pic'); } catch { return null; } })();
    const savedTower = (() => { try { return localStorage.getItem('traceability_selected_tower'); } catch { return null; } })();
    const selectedPic = ref(savedPic && picList.includes(savedPic) ? savedPic : 'Produksi');
    const selectedTower = ref(savedTower && towerOptions.includes(savedTower) ? savedTower : 'Tower 1');
    const savedDataExplorerOpen = (() => {
      if (!sidebarOpen.value) return false;
      try {
        const v = localStorage.getItem('traceability_data_explorer_menu_open');
        return v !== null ? v === 'true' : false;
      } catch { return false; }
    })();
    const savedBatchOpen = (() => {
      if (!sidebarOpen.value) return false;
      try {
        const v = localStorage.getItem('traceability_batch_menu_open');
        return v !== null ? v === 'true' : false;
      } catch { return false; }
    })();
    const savedSettingsOpen = (() => {
      if (!sidebarOpen.value) return false;
      try {
        const v = localStorage.getItem('traceability_settings_menu_open');
        return v !== null ? v === 'true' : false;
      } catch { return false; }
    })();
    const dataExplorerMenuOpen = ref(savedDataExplorerOpen);
    const batchTraceMenuOpen = ref(savedBatchOpen);
    const settingsMenuOpen = ref(savedSettingsOpen);

    watch(dataExplorerMenuOpen, (v) => {
      try { localStorage.setItem('traceability_data_explorer_menu_open', String(v)); } catch {}
    });
    watch(batchTraceMenuOpen, (v) => {
      try { localStorage.setItem('traceability_batch_menu_open', String(v)); } catch {}
    });
    watch(settingsMenuOpen, (v) => {
      try { localStorage.setItem('traceability_settings_menu_open', String(v)); } catch {}
    });

    // ── Mini-Rail & Submenu 120 FPS Sliding Pill Indicators ──
    function syncSlidingPill(containerId, pillId, isActive, selector, matchHeight = false) {
      nextTick(() => {
        const container = document.getElementById(containerId);
        const pill = document.getElementById(pillId);
        if (!container || !pill) return;
        if (!isActive) {
          pill.style.opacity = '0';
          return;
        }
        const targetBtn = container.querySelector(selector);
        if (!targetBtn) {
          pill.style.opacity = '0';
          return;
        }
        if (matchHeight) {
          pill.style.height = `${targetBtn.offsetHeight || 28}px`;
        }
        pill.style.transform = `translate3d(0, ${targetBtn.offsetTop}px, 0)`;
        pill.style.opacity = '1';
      });
    }

    function updateMiniRailPill() {
      syncSlidingPill(
        'mini-rail-chips-container',
        'mini-rail-active-pill',
        activeTab.value === 'pic',
        `[data-mini-pic="${selectedPic.value}"]`
      );
    }

    function updateBatchMiniRailPill() {
      syncSlidingPill(
        'batch-mini-rail-chips-container',
        'batch-mini-rail-active-pill',
        activeTab.value === 'pipeline' || activeTab.value === 'report' || activeTab.value === 'review',
        `[data-mini-batch="${activeTab.value}"]`
      );
    }

    function updateSubmenuPill() {
      syncSlidingPill(
        'sidebar-submenu-container',
        'submenu-active-pill',
        activeTab.value === 'pic',
        `[data-sub-pic="${selectedPic.value}"]`,
        true
      );
    }

    function updateBatchSubmenuPill() {
      syncSlidingPill(
        'batch-submenu-container',
        'batch-submenu-active-pill',
        activeTab.value === 'pipeline' || activeTab.value === 'report' || activeTab.value === 'review',
        `[data-sub-tab="${activeTab.value}"]`,
        true
      );
    }

    function updateSettingsSubmenuPill() {
      nextTick(() => {
        const container = document.getElementById('settings-submenu-container');
        const pill = document.getElementById('settings-submenu-active-pill');
        if (!container || !pill) return;
        const activeKey = (activeTab.value === 'users' || activeTab.value === 'backup') ? activeTab.value : '';
        if (!isAdmin.value || !sidebarOpen.value || !settingsMenuOpen.value || !activeKey) {
          pill.style.opacity = '0';
          return;
        }
        const targetBtn = container.querySelector(`[data-settings-item="${activeKey}"]`);
        if (!targetBtn) {
          pill.style.opacity = '0';
          return;
        }
        pill.style.height = `${targetBtn.offsetHeight || 32}px`;
        pill.style.transform = `translate3d(0, ${targetBtn.offsetTop}px, 0)`;
        pill.style.opacity = '1';
      });
    }

    // ── Simpul Alur Proses (8 Flow Nodes) Sliding Pill Indicator ──
    const chipAnimKey = ref(0);
    const isChipAnimating = ref(false);

    function triggerChipAnimation() {
      chipAnimKey.value++;
      isChipAnimating.value = true;
      const pill = document.getElementById('flow-stage-active-pill');
      if (pill) {
        pill.style.opacity = '0';
      }
      const list = clusterConfigList.value || [];
      const activeIdx = list.findIndex(c => c.key === selectedClusterKey.value);
      const idx = activeIdx >= 0 ? activeIdx : 0;
      const arrivalDelayMs = Math.round((0.04 + idx * 0.055) * 1000) + 120;
      setTimeout(() => {
        isChipAnimating.value = false;
        updateFlowStagePill();
      }, arrivalDelayMs);
    }

    function selectPipelineTab() {
      if (activeTab.value === 'pipeline') {
        triggerChipAnimation();
      } else {
        activeTab.value = 'pipeline';
      }
    }

    watch(activeTab, (newTab, oldTab) => {
      if (newTab === 'pipeline' && oldTab !== 'pipeline') {
        triggerChipAnimation();
      }
      if ((newTab === 'pipeline' || newTab === 'report') && traceResult.value?.anomalies?.length > 0) {
        refreshActiveTraceAnomalies(newTab === 'pipeline');
      }
      if (newTab === 'dashboard') {
        const hasScanData = Boolean(scannerModule.scanData?.value);
        if (hasScanData && oldTab !== 'dashboard') {
          if (scannerModule.prepareDashboardForEntrance) {
            scannerModule.prepareDashboardForEntrance();
          }
        }
        if ((isAdmin.value || userDashboardArea.value) && scannerModule.loadScannerResults && !scannerModule.scanLoading?.value) {
          if (scannerModule.setScanDivision && !hasScanData) {
            scannerModule.setScanDivision(userDashboardArea.value || 'all');
          }
          if (scannerModule.loadScannerCatalog && !scannerModule.scanCatalogGrouped?.value?.length) {
            scannerModule.loadScannerCatalog();
          }
          scannerModule.loadScannerResults(hasScanData ? { silent: true } : { animate: true });
        }
        if (hasScanData && oldTab !== 'dashboard') {
          nextTick(() => {
            if (scannerModule.triggerDashboardEntranceAnimations) {
              scannerModule.triggerDashboardEntranceAnimations({ replayCascade: true, force: true });
            } else if (scannerModule.initBentoAnimations) {
              scannerModule.initBentoAnimations();
            }
          });
        }
      }
    });

    watch(
      () => [scannerModule.scanLoading?.value, scannerModule.scanData?.value],
      ([isLoading, scanObj], prev) => {
        const wasLoading = prev ? prev[0] : false;
        const prevObj = prev ? prev[1] : null;
        const scanJustFinished = (wasLoading && !isLoading) || Boolean(scanObj && prevObj && scanObj !== prevObj);
        if (!scanJustFinished || isLoading) return;
        if (showNewSessionModal.value && draftSession.jenis === 'Backward' && canSearchDraftBatch.value && draftBatchDigits.value) {
          verifyDraftBatchNow();
        }
        if (traceResult.value?.anomalies?.length > 0) {
          refreshActiveTraceAnomalies(activeTab.value === 'pipeline');
        }
      }
    );

    function updateFlowStagePill() {
      nextTick(() => {
        const container = document.getElementById('flow-stage-chips-container');
        const pill = document.getElementById('flow-stage-active-pill');
        if (!container || !pill) return;
        if (isChipAnimating.value) {
          pill.style.opacity = '0';
          return;
        }
        const targetBtn = container.querySelector(`[data-flow-cluster="${selectedClusterKey.value}"]`);
        if (!targetBtn) {
          pill.style.opacity = '0';
          return;
        }
        const targetW = targetBtn.offsetWidth;
        const targetH = targetBtn.offsetHeight;
        if (!targetW || !targetH) {
          pill.style.opacity = '0';
          return;
        }
        // Gunakan offset geometris stabil agar jalur luncur 100% horizontal rata bebas jeglukan
        let offsetX = targetBtn.offsetLeft;
        let offsetY = targetBtn.offsetTop;
        if (targetBtn.offsetParent !== container) {
          const cRect = container.getBoundingClientRect();
          const bRect = targetBtn.getBoundingClientRect();
          offsetX = Math.round(bRect.left - cRect.left + (container.scrollLeft || 0));
          offsetY = Math.round(bRect.top - cRect.top + (container.scrollTop || 0));
        }
        pill.style.width = `${targetW}px`;
        pill.style.height = `${targetH}px`;
        pill.style.transform = `translate3d(${offsetX}px, ${offsetY}px, 0)`;
        pill.style.opacity = '1';
      });
    }

    function updateIngestionTabPill() {
      const container = document.getElementById('cleanTabsContainer');
      const pill = document.getElementById('cleanTabsPill');
      if (!container || !pill) return;
      const targetBtn = container.querySelector(`[data-ingestion-tab="${ingestionTab.value}"]`);
      if (!targetBtn || !targetBtn.offsetWidth || !targetBtn.offsetHeight) {
        pill.style.opacity = '0';
        return;
      }
      pill.style.width = `${targetBtn.offsetWidth}px`;
      pill.style.height = `${targetBtn.offsetHeight}px`;
      pill.style.transform = `translate3d(${targetBtn.offsetLeft}px, ${targetBtn.offsetTop}px, 0)`;
      pill.style.opacity = '1';
    }

    let _pillsRaf = 0;
    let _pillsPostTimer = null;
    function runAllPillsNow() {
      _pillsRaf = 0;
      updateSlidingPill();
      updateMiniRailPill();
      updateBatchMiniRailPill();
      updateSubmenuPill();
      updateBatchSubmenuPill();
      updateSettingsSubmenuPill();
      updateFlowStagePill();
      if (forwardModule.updateForwardStagePill) forwardModule.updateForwardStagePill();
      updateIngestionTabPill();
    }
    function updateAllPills() {
      if (_pillsRaf) return;
      _pillsRaf = requestAnimationFrame(runAllPillsNow);
    }

    const sidebarAnimating = ref(false);
    let sidebarAnimTimer = null;
    watch(sidebarOpen, (open) => {
      if (!open) {
        batchTraceMenuOpen.value = false;
        dataExplorerMenuOpen.value = false;
        settingsMenuOpen.value = false;
      }
      sidebarAnimating.value = true;
      clearTimeout(sidebarAnimTimer);
      nextTick(updateAllPills);
      sidebarAnimTimer = setTimeout(() => {
        sidebarAnimating.value = false;
        updateAllPills();
      }, 300);
    });

    function closeMobileSidebarIfNarrow() {
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        sidebarOpen.value = false;
      }
    }

    watch(activeTab, (newTab) => {
      topbarHidden.value = false;
      lastScrollY = 0;
      if (newTab === 'dashboard' || newTab === 'sync') {
        closeMobileSidebarIfNarrow();
      }
      if (!sidebarOpen.value) {
        if (newTab !== 'pipeline' && newTab !== 'report' && newTab !== 'review') batchTraceMenuOpen.value = false;
        if (newTab !== 'pic') dataExplorerMenuOpen.value = false;
        if (newTab !== 'users' && newTab !== 'backup') settingsMenuOpen.value = false;
      }
    });

    watch([activeTab, selectedPic, dataExplorerMenuOpen, batchTraceMenuOpen, settingsMenuOpen, selectedClusterKey, activeSessionId, authIsLoggedIn], () => {
      updateAllPills();
      clearTimeout(_pillsPostTimer);
      _pillsPostTimer = setTimeout(updateAllPills, 260);
    });

    function toggleBatchTraceMenu(onlyAccordion = false) {
      if (onlyAccordion) {
        batchTraceMenuOpen.value = !batchTraceMenuOpen.value;
      } else if (activeTab.value !== 'pipeline' && activeTab.value !== 'report' && activeTab.value !== 'review') {
        activeTab.value = 'pipeline';
        batchTraceMenuOpen.value = true;
      } else {
        batchTraceMenuOpen.value = !batchTraceMenuOpen.value;
      }
      nextTick(() => {
        updateAllPills();
        if (!onlyAccordion && activeTab.value === 'pipeline') triggerChipAnimation();
      });
      setTimeout(updateAllPills, 210);
    }

    function selectBatchPipeline() {
      const wasAlreadyPipeline = activeTab.value === 'pipeline';
      activeTab.value = 'pipeline';
      if (wasAlreadyPipeline && activeSessionId.value) {
        activeSessionId.value = null;
        fetchWorkOrdersFromDB();
      }
      if (sidebarOpen.value) batchTraceMenuOpen.value = true;
      closeMobileSidebarIfNarrow();
      triggerChipAnimation();
      nextTick(updateAllPills);
      setTimeout(updateAllPills, 210);
    }

    function selectBatchReport() {
      activeTab.value = 'report';
      if (sidebarOpen.value) batchTraceMenuOpen.value = true;
      closeMobileSidebarIfNarrow();
      nextTick(updateAllPills);
      setTimeout(updateAllPills, 210);
    }

    function selectBatchTabFromMiniRail(tab) {
      batchTraceMenuOpen.value = true;
      if (tab === 'report') {
        selectBatchReport();
      } else if (tab === 'review') {
        openReviewForBlock(null);
      } else {
        selectBatchPipeline();
      }
    }

    function selectPicFromSidebar(pic) {
      activeTab.value = 'pic';
      changePic(pic);
      autoSelectFirstPicTable();
      closeMobileSidebarIfNarrow();
      nextTick(() => {
        updateAllPills();
        if (activeTab.value === 'pipeline') {
          triggerChipAnimation();
        }
      });
      setTimeout(updateAllPills, 210);
    }

    function toggleDataExplorerMenu(onlyAccordion = false) {
      if (onlyAccordion) {
        dataExplorerMenuOpen.value = !dataExplorerMenuOpen.value;
      } else if (activeTab.value !== 'pic') {
        activeTab.value = 'pic';
        dataExplorerMenuOpen.value = true;
        if (!picTableRows.value.length) loadPicTable(picSelectedTable.value, 1);
      } else {
        dataExplorerMenuOpen.value = !dataExplorerMenuOpen.value;
      }
      nextTick(() => {
        updateAllPills();
        if (!onlyAccordion && activeTab.value === 'pipeline') {
          triggerChipAnimation();
        }
      });
      setTimeout(updateAllPills, 210);
    }

    function toggleSettingsMenu(onlyAccordion = false) {
      if (!isAdmin.value) return;
      if (onlyAccordion) {
        settingsMenuOpen.value = !settingsMenuOpen.value;
      } else if (activeTab.value !== 'users' && activeTab.value !== 'backup') {
        selectSettingItem('users');
      } else {
        settingsMenuOpen.value = !settingsMenuOpen.value;
      }
      nextTick(updateAllPills);
      setTimeout(updateAllPills, 265);
    }

    function selectSettingItem(kind) {
      if (!isAdmin.value) return;
      const target = kind === 'backup' ? 'backup' : 'users';
      activeTab.value = target;
      settingsMenuOpen.value = true;
      if (target === 'users') {
        userMsg.value = '';
        userErr.value = '';
        usersTab.value = 'list';
      } else {
        backupMessage.value = '';
        backupError.value = '';
      }
      closeMobileSidebarIfNarrow();
      nextTick(updateAllPills);
      setTimeout(updateAllPills, 265);
    }

    const tables = reactive([
      // Produksi
      { key: 'dryer_tower_1',      label: 'Dryer Tower 1',                sheetName: 'Checklist Scada Dryer - T1',              flow: 'DRYER',       pic: 'Produksi', tower: 'Tower 1', count: null },
      { key: 'dryer_tower_2',      label: 'Dryer Tower 2',                sheetName: 'Checklist Scada Dryer - T2',              flow: 'DRYER',       pic: 'Produksi', tower: 'Tower 2', count: null },
      { key: 'extraction_tower_1', label: 'Extraction Tower 1',           sheetName: 'Checklist Hasil Ekstraksi',               flow: 'EXTRACTION',  pic: 'Produksi', tower: 'Tower 1', count: null },
      { key: 'extraction_tower_2', label: 'Extraction Tower 2',           sheetName: 'Checklist Hasil Ekstraksi',               flow: 'EXTRACTION',  pic: 'Produksi', tower: 'Tower 2', count: null },
      { key: 'evaporation_tower_1',label: 'Evaporation Tower 1',          sheetName: 'Checklist Hasil Evaporasi',               flow: 'EVAPORATION', pic: 'Produksi', tower: 'Tower 1', count: null },
      { key: 'evaporation_tower_2',label: 'Evaporation Tower 2',          sheetName: 'Checklist Hasil Evaporasi',               flow: 'EVAPORATION', pic: 'Produksi', tower: 'Tower 2', count: null },
      { key: 'roasting_probat',    label: 'Roasting Probat',              sheetName: 'Checklist Hasil Produksi Roasting Probat',    flow: 'ROASTING', pic: 'Produksi', tower: 'Non-Tower', count: null },
      { key: 'roasting_scolari_1', label: 'Roasting Scolari 1',           sheetName: 'Checklist Hasil Produksi Roasting Scolari 1', flow: 'ROASTING', pic: 'Produksi', tower: 'Non-Tower', count: null },
      { key: 'roasting_scolari_2', label: 'Roasting Scolari 2',           sheetName: 'Checklist Hasil Produksi Roasting Scolari 2', flow: 'ROASTING', pic: 'Produksi', tower: 'Non-Tower', count: null },
      { key: 'packing_tower_1',    label: 'Packing Tower 1',              sheetName: 'Laporan Hasil Produksi - T1',             flow: 'PACKING',     pic: 'Produksi', tower: 'Tower 1', count: null },
      { key: 'packing_tower_2',    label: 'Packing Tower 2',              sheetName: 'Laporan Hasil Produksi - T2',             flow: 'PACKING',     pic: 'Produksi', tower: 'Tower 2', count: null },
      { key: 'pemakaian_kemasan_t1', label: 'Pemakaian Kemasan - Tower 1',sheetName: 'Laporan Pemakaian Kemasan -T1',           flow: 'PACKING',     pic: 'Produksi', tower: 'Tower 1', count: null },
      { key: 'pemakaian_kemasan_t2', label: 'Pemakaian Kemasan - Tower 2',sheetName: 'Laporan Pemakaian Kemasan -T2',           flow: 'PACKING',     pic: 'Produksi', tower: 'Tower 2', count: null },
      { key: 'printer_label_t1',     label: 'Data Hasil Printer Label - T1',sheetName: 'Data Hasil Printer Label Untuk Hasil Produksi-T1', flow: 'PACKING', pic: 'Produksi', tower: 'Tower 1', count: null },
      { key: 'printer_label_t2',     label: 'Data Hasil Printer Label - T2',sheetName: 'Data Hasil Printer Label Untuk Hasil Produksi - T2', flow: 'PACKING', pic: 'Produksi', tower: 'Tower 2', count: null },
      { key: 'proses_rework_t1',   label: 'Proses Rework - Tower 1',      sheetName: 'Checklist Proses Rework - T1',            flow: 'REWORK',      pic: 'Produksi', tower: 'Tower 1', count: null },
      { key: 'proses_rework_t2',   label: 'Proses Rework - Tower 2',      sheetName: 'Checklist Proses Rework - T2',            flow: 'REWORK',      pic: 'Produksi', tower: 'Tower 2', count: null },
      // QC Tower 1 (11 Tabel)
      { key: 'qc_rework_t1',       label: 'QC Rework T1',                 sheetName: 'Rework',      flow: 'REWORK',      pic: 'QC', tower: 'Tower 1', count: null },
      { key: 'qc_dryer_t1',        label: 'QC Dryer T1',                  sheetName: 'Dryer',       flow: 'DRYER',       pic: 'QC', tower: 'Tower 1', count: null },
      { key: 'qc_feed_tank_t1',    label: 'QC Feed Tank T1',              sheetName: 'Feed Tank',   flow: 'DRYER',       pic: 'QC', tower: 'Tower 1', count: null },
      { key: 'qc_final_tank_t1',   label: 'QC Final Tank T1',             sheetName: 'Final Tank',  flow: 'EVAPORATION', pic: 'QC', tower: 'Tower 1', count: null },
      { key: 'qc_evaporasi_t1',    label: 'QC Evaporasi T1',              sheetName: 'Evaporasi',   flow: 'EVAPORATION', pic: 'QC', tower: 'Tower 1', count: null },
      { key: 'qc_tank_system_t1',  label: 'QC Tank System T1',            sheetName: 'Tank System', flow: 'EXTRACTION',  pic: 'QC', tower: 'Tower 1', count: null },
      { key: 'qc_pure_aroma_t1',   label: 'QC Pure Aroma T1',             sheetName: 'Pure Aroma',  flow: 'EXTRACTION',  pic: 'QC', tower: 'Tower 1', count: null },
      { key: 'qc_hydro_t1',        label: 'QC Hydro Extraction T1',       sheetName: 'Hydro',       flow: 'EXTRACTION',  pic: 'QC', tower: 'Tower 1', count: null },
      { key: 'qc_aroma_t1',        label: 'QC Aroma Extraction T1',       sheetName: 'Aroma',       flow: 'EXTRACTION',  pic: 'QC', tower: 'Tower 1', count: null },
      { key: 'qc_grinding_t1',     label: 'QC Grinding T1',               sheetName: 'Grinding',    flow: 'EXTRACTION',  pic: 'QC', tower: 'Tower 1', count: null },
      { key: 'qc_mesh_t1',         label: 'QC Mesh Test T1',              sheetName: 'Mesh',        flow: 'PACKING',     pic: 'QC', tower: 'Tower 1', count: null },
      // QC Tower 2 (11 Tabel Lengkap)
      { key: 'qc_rework_t2',       label: 'QC Rework T2',                 sheetName: 'Rework',      flow: 'REWORK',      pic: 'QC', tower: 'Tower 2', count: null },
      { key: 'qc_dryer_t2',        label: 'QC Dryer T2',                  sheetName: 'Dryer',       flow: 'DRYER',       pic: 'QC', tower: 'Tower 2', count: null },
      { key: 'qc_feed_tank_t2',    label: 'QC Feed Tank T2',              sheetName: 'Feed Tank',   flow: 'DRYER',       pic: 'QC', tower: 'Tower 2', count: null },
      { key: 'qc_final_tank_t2',   label: 'QC Final Tank T2',             sheetName: 'Final Tank',  flow: 'EVAPORATION', pic: 'QC', tower: 'Tower 2', count: null },
      { key: 'qc_evaporasi_t2',    label: 'QC Evaporasi T2',              sheetName: 'Evaporasi',   flow: 'EVAPORATION', pic: 'QC', tower: 'Tower 2', count: null },
      { key: 'qc_tank_system_t2',  label: 'QC Tank System T2',            sheetName: 'Tank System', flow: 'EXTRACTION',  pic: 'QC', tower: 'Tower 2', count: null },
      { key: 'qc_pure_aroma_t2',   label: 'QC Pure Aroma T2',             sheetName: 'Pure Aroma',  flow: 'EXTRACTION',  pic: 'QC', tower: 'Tower 2', count: null },
      { key: 'qc_hydro_t2',        label: 'QC Hydro Extraction T2',       sheetName: 'Hidrolisa',   flow: 'EXTRACTION',  pic: 'QC', tower: 'Tower 2', count: null },
      { key: 'qc_aroma_t2',        label: 'QC Aroma Extraction T2',       sheetName: 'Aroma',       flow: 'EXTRACTION',  pic: 'QC', tower: 'Tower 2', count: null },
      { key: 'qc_grinding_t2',     label: 'QC Grinding T2',               sheetName: 'Grinding',    flow: 'EXTRACTION',  pic: 'QC', tower: 'Tower 2', count: null },
      { key: 'qc_mesh_t2',         label: 'QC Mesh Test T2',              sheetName: 'Mesh',        flow: 'PACKING',     pic: 'QC', tower: 'Tower 2', count: null },
      { key: 'qc_bkm',             label: 'QC Analisa Biji Kopi Mentah (BKM)', sheetName: 'BKM',  flow: 'INCOMING BAHAN', pic: 'QC', tower: 'Non-Tower', count: null },
      { key: 'qc_roasting_probat',    label: 'QC Analisa Roasting Probat',    sheetName: 'PROBAT', flow: 'ROASTING', pic: 'QC', tower: 'Non-Tower', count: null },
      { key: 'qc_roasting_scolari_1', label: 'QC Analisa Roasting Scolari 1', sheetName: 'SCL.1',  flow: 'ROASTING', pic: 'QC', tower: 'Non-Tower', count: null },
      { key: 'qc_roasting_scolari_2', label: 'QC Analisa Roasting Scolari 2', sheetName: 'SCL.2',  flow: 'ROASTING', pic: 'QC', tower: 'Non-Tower', count: null },
      // PA (Product Assurance) Tower 1 & Tower 2 (8 Tabel)
      { key: 'pa_fwt_t1',          label: 'FWT Tower 1',                  sheetName: 'FWT 1',       flow: 'WATER PROCESS',  pic: 'PA', tower: 'Tower 1', count: null },
      { key: 'pa_fwt_t2',          label: 'FWT Tower 2',                  sheetName: 'FWT T2',      flow: 'WATER PROCESS',  pic: 'PA', tower: 'Tower 2', count: null },
      { key: 'pa_cip_t1',          label: 'CIP Tower 1',                  sheetName: 'CIP T1',      flow: 'CIP & SANITASI', pic: 'PA', tower: 'Tower 1', count: null },
      { key: 'pa_cip_t2',          label: 'CIP Tower 2',                  sheetName: 'CIP T2',      flow: 'CIP & SANITASI', pic: 'PA', tower: 'Tower 2', count: null },
      { key: 'pa_emp_t1',          label: 'EMP Swab T1',                  sheetName: 'EMP T1',      flow: 'PACKING',        pic: 'PA', tower: 'Tower 1', count: null },
      { key: 'pa_emp_t2',          label: 'EMP Swab T2',                  sheetName: 'EMP T2',      flow: 'PACKING',        pic: 'PA', tower: 'Tower 2', count: null },
      { key: 'pa_abe_t1',          label: 'ABE Air Bacteria T1',          sheetName: 'ABE TI',      flow: 'PACKING',        pic: 'PA', tower: 'Tower 1', count: null },
      { key: 'pa_abe_t2',          label: 'ABE Air Bacteria T2',          sheetName: 'ABE T2',      flow: 'PACKING',        pic: 'PA', tower: 'Tower 2', count: null },
      // RMW (Raw Material Warehouse / GBB & UPBM) (3 Tabel)
      { key: 'gbb_penerimaan',       label: 'Penerimaan Kopi Mentah',      sheetName: 'INPUT_PENERIMAAN_KOPI',            flow: 'INCOMING BAHAN', pic: 'RMW', tower: 'Non-Tower', count: null },
      { key: 'gbb_transaksi_keluar', label: 'Pengeluaran ke UPBM',         sheetName: 'INPUT_TRANSAKSI_KELUAR',           flow: 'INCOMING BAHAN', pic: 'RMW', tower: 'Non-Tower', count: null },
      { key: 'upbm_data_kopi_mentah',label: 'Data Inload Kopi Mentah UPBM',sheetName: 'Cheklist Data Kopi Mentah',        flow: 'UPBM',           pic: 'RMW', tower: 'Non-Tower', count: null },
      { key: 'upbm_pengisian_silo',  label: 'Laporan Pengisian Silo UPBM', sheetName: 'Checklist Laporan Pengisian Silo', flow: 'UPBM',           pic: 'Produksi', tower: 'Non-Tower', count: null },
      { key: 'transfer_kopi_t1',     label: 'Transfer Kopi Goreng - Tower 1', sheetName: 'Sheet1',                        flow: 'ROASTING',       pic: 'Produksi', tower: 'Tower 1',   count: null },
      { key: 'transfer_kopi_t2',     label: 'Transfer Kopi Goreng - Tower 2', sheetName: 'Sheet1',                        flow: 'ROASTING',       pic: 'Produksi', tower: 'Tower 2',   count: null },
      // FGW (Finished Goods Warehouse) (2 Tabel)
      { key: 'fgw_distribusi',       label: 'Distribusi Finished Goods (FGW)',           sheetName: 'DATABASE',           flow: 'DISTRIBUSI',           pic: 'FGW', tower: 'Non-Tower', count: null },
      { key: 'fgw_incoming_kemas',   label: 'Incoming & Pengeluaran Bahan Kemas (FGW)',  sheetName: 'DATA KEMAS PACKING', flow: 'INCOMING BAHAN KEMAS', pic: 'FGW', tower: 'Non-Tower', count: null },
    ]);

    const filteredTables = computed(() => {
      return tables.filter(t => {
        if (t.pic !== selectedPic.value) return false;
        if (selectedPic.value === 'RMW') return true;
        if (selectedTower.value === 'Non-Tower / Semua') return true;
        return t.tower === selectedTower.value || t.tower === 'Non-Tower';
      });
    });

    // ── Penampil Data PIC State & Methods ──
    const tableFilterQuery = ref('');

    const picFilteredTablesSearched = computed(() => {
      let list = picFilteredTables.value;
      if (tableFilterQuery.value) {
        const q = tableFilterQuery.value.toLowerCase().trim();
        list = list.filter(t => t.label.toLowerCase().includes(q) || t.key.toLowerCase().includes(q) || t.flow.toLowerCase().includes(q) || (t.sheetName && t.sheetName.toLowerCase().includes(q)));
      }
      return list;
    });

    function getColumnInputType(colName, dataType = '') {
      const lower = colName.toLowerCase();
      const dt = String(dataType || '').toLowerCase();
      if (lower.includes('tanggal') || lower.includes('date') || dt.includes('date')) return 'date';
      if (lower.includes('waktu') || lower.includes('jam') || dt.includes('time')) return 'time';
      if (dt.includes('int') || dt.includes('decimal') || dt.includes('float') || dt.includes('double') ||
          ['suhu', 'temp', 'tekanan', 'press', 'brix', 'yield', 'speed', 'rpm', 'berat', 'kg', 'moisture', 'kadar', 'flow'].some(k => lower.includes(k))) {
        return 'number';
      }
      return 'text';
    }

    function formatFieldLabel(colName) {
      if (!colName) return '';
      return colName
        .split('_')
        .map(w => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
    }

    const savedTable = (() => { try { return localStorage.getItem('traceability_selected_table'); } catch { return null; } })();
    const picSelectedTable = ref(savedTable || 'dryer_tower_1');
    const serverSheetUrl = ref('');

    function getTableSheetUrlClient(key) {
      if (!key) return '';
      const PROD_SHEETS = {
        dryer_tower_1: 'https://docs.google.com/spreadsheets/d/19J2qf2d4lKGfPZ4SeY6w7ZW1BIv4SoVC3MVS7WP1QCo/edit#gid=1848218522',
        packing_tower_1: 'https://docs.google.com/spreadsheets/d/19J2qf2d4lKGfPZ4SeY6w7ZW1BIv4SoVC3MVS7WP1QCo/edit#gid=1210746905',
        pemakaian_kemasan_t1: 'https://docs.google.com/spreadsheets/d/19J2qf2d4lKGfPZ4SeY6w7ZW1BIv4SoVC3MVS7WP1QCo/edit#gid=1005377162',
        printer_label_t1: 'https://docs.google.com/spreadsheets/d/19J2qf2d4lKGfPZ4SeY6w7ZW1BIv4SoVC3MVS7WP1QCo/edit#gid=139946967',
        proses_rework_t1: 'https://docs.google.com/spreadsheets/d/19J2qf2d4lKGfPZ4SeY6w7ZW1BIv4SoVC3MVS7WP1QCo/edit#gid=594992676',
        dryer_tower_2: 'https://docs.google.com/spreadsheets/d/1y0u7E1qLo9wuaDrtYOrl2skzMYfMVTAi7OtX44WiaAQ/edit#gid=930656929',
        packing_tower_2: 'https://docs.google.com/spreadsheets/d/1y0u7E1qLo9wuaDrtYOrl2skzMYfMVTAi7OtX44WiaAQ/edit#gid=1114309754',
        pemakaian_kemasan_t2: 'https://docs.google.com/spreadsheets/d/1y0u7E1qLo9wuaDrtYOrl2skzMYfMVTAi7OtX44WiaAQ/edit#gid=937384317',
        printer_label_t2: 'https://docs.google.com/spreadsheets/d/1y0u7E1qLo9wuaDrtYOrl2skzMYfMVTAi7OtX44WiaAQ/edit#gid=1999680615',
        proses_rework_t2: 'https://docs.google.com/spreadsheets/d/1y0u7E1qLo9wuaDrtYOrl2skzMYfMVTAi7OtX44WiaAQ/edit#gid=1592837047',
        extraction_tower_1: 'https://docs.google.com/spreadsheets/d/1JZGk5sPI0VnbVaU7c0xMDVx4DlX7WfsFS_rf292-Mk8/edit#gid=109618920',
        evaporation_tower_1: 'https://docs.google.com/spreadsheets/d/1JZGk5sPI0VnbVaU7c0xMDVx4DlX7WfsFS_rf292-Mk8/edit#gid=459520813',
        extraction_tower_2: 'https://docs.google.com/spreadsheets/d/1DILvtmlL4zIzOeMusV7AHAiIn5v2jckpuD4eLzdFFFM/edit#gid=109618920',
        evaporation_tower_2: 'https://docs.google.com/spreadsheets/d/1DILvtmlL4zIzOeMusV7AHAiIn5v2jckpuD4eLzdFFFM/edit#gid=459520813',
        roasting_probat: 'https://docs.google.com/spreadsheets/d/1YatCViAKs4A_JH8SdFgqJap-t1zY9YYYu5rsTKnnfBE/edit#gid=278977620',
        roasting_scolari_1: 'https://docs.google.com/spreadsheets/d/1YatCViAKs4A_JH8SdFgqJap-t1zY9YYYu5rsTKnnfBE/edit#gid=1951169402',
        roasting_scolari_2: 'https://docs.google.com/spreadsheets/d/1YatCViAKs4A_JH8SdFgqJap-t1zY9YYYu5rsTKnnfBE/edit#gid=1556010409',
        upbm_data_kopi_mentah: 'https://docs.google.com/spreadsheets/d/1YatCViAKs4A_JH8SdFgqJap-t1zY9YYYu5rsTKnnfBE/edit#gid=650487394',
        upbm_pengisian_silo: 'https://docs.google.com/spreadsheets/d/1YatCViAKs4A_JH8SdFgqJap-t1zY9YYYu5rsTKnnfBE/edit#gid=189255298',
        gbb_penerimaan: 'https://docs.google.com/spreadsheets/d/12-KuVWk_kfvv9aM10y8BXrMuPJPiEcEAl8BSaKmHPxk/edit#gid=2004318855',
        gbb_transaksi_keluar: 'https://docs.google.com/spreadsheets/d/12-KuVWk_kfvv9aM10y8BXrMuPJPiEcEAl8BSaKmHPxk/edit#gid=864196862',
        qc_bkm: 'https://docs.google.com/spreadsheets/d/12rRRLU_Dd5J5V2jq0ZMMCl4-4NPj0fWZHs_jgQBbfU0/edit#gid=539132054',
        qc_roasting_probat: 'https://docs.google.com/spreadsheets/d/1BigAuiRflWJJJZ1w1785MeHvSpltFpzAFpjE-x2MbXc/edit#gid=0',
        qc_roasting_scolari_1: 'https://docs.google.com/spreadsheets/d/1BigAuiRflWJJJZ1w1785MeHvSpltFpzAFpjE-x2MbXc/edit#gid=261625234',
        qc_roasting_scolari_2: 'https://docs.google.com/spreadsheets/d/1BigAuiRflWJJJZ1w1785MeHvSpltFpzAFpjE-x2MbXc/edit#gid=1341865266',
      };
      if (PROD_SHEETS[key]) return PROD_SHEETS[key];
      const PA_GIDS = { pa_fwt_t1: '0', pa_fwt_t2: '547010875', pa_cip_t1: '1098252307', pa_cip_t2: '421463944', pa_emp_t1: '1510652778', pa_emp_t2: '566601296', pa_abe_t1: '1253124175', pa_abe_t2: '590380202' };
      if (PA_GIDS[key]) return `https://docs.google.com/spreadsheets/d/1C8dxDDxdR2RxId5FS0y5Fs1h4XxHFqCyF7g1Q_GFJ38/edit#gid=${PA_GIDS[key]}`;
      const QC_T1 = { qc_grinding_t1: '0', qc_aroma_t1: '1801617561', qc_hydro_t1: '621830610', qc_pure_aroma_t1: '1212584397', qc_tank_system_t1: '1868502817', qc_evaporasi_t1: '1251996528', qc_final_tank_t1: '5875203', qc_feed_tank_t1: '851078382', qc_dryer_t1: '1610382235', qc_mesh_t1: '1894983510', qc_rework_t1: '538138846' };
      if (QC_T1[key]) return `https://docs.google.com/spreadsheets/d/1gYPOqD4NT0v3U0eZewDCYNpwf-3zk_iclXsJcTsITdo/edit#gid=${QC_T1[key]}`;
      const QC_T2 = { qc_grinding_t2: '0', qc_aroma_t2: '1383857513', qc_hydro_t2: '621830610', qc_pure_aroma_t2: '1212584397', qc_tank_system_t2: '1868502817', qc_evaporasi_t2: '1251996528', qc_final_tank_t2: '5875203', qc_feed_tank_t2: '851078382', qc_dryer_t2: '1610382235', qc_mesh_t2: '1894983510', qc_rework_t2: '538138846' };
      if (QC_T2[key]) return `https://docs.google.com/spreadsheets/d/18skCecZKGdFj8uSE7hu7F-X8XQ2PD1Ys5EIvdh8iez8/edit#gid=${QC_T2[key]}`;
      return '';
    }

    const picTableSheetUrl = computed(() => {
      return serverSheetUrl.value || getTableSheetUrlClient(picSelectedTable.value) || '';
    });
    const picTableColumns = ref([]);
    const picTableRows = ref([]);
    const picTableLoading = ref(false);
    const picTableError = ref('');
    const picSearchQuery = ref('');
    const picFilterYear = ref('');
    const picFilterMonth = ref('');
    const picFilterDate = ref('');
    const picFilterStartDate = ref('');
    const picFilterEndDate = ref('');
    const picFilterBean = ref('');
    const dateRangeDropdownOpen = ref(false);
    const rangeCalendarYear = ref(2026);
    const rangeCalendarMonth = ref(new Date().getMonth());
    const tableEquipments = ref([]);
    const tableEquipmentCol = ref('');
    const searchDropdownOpen = ref(false);

    const rangeMonthNames = [
      'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
      'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
    ];

    const rangeMonthYearLabel = computed(() => {
      return `${rangeMonthNames[rangeCalendarMonth.value]} ${rangeCalendarYear.value}`;
    });

    function prevRangeMonth() {
      if (rangeCalendarMonth.value === 0) {
        rangeCalendarMonth.value = 11;
        rangeCalendarYear.value--;
      } else {
        rangeCalendarMonth.value--;
      }
    }

    function nextRangeMonth() {
      if (rangeCalendarMonth.value === 11) {
        rangeCalendarMonth.value = 0;
        rangeCalendarYear.value++;
      } else {
        rangeCalendarMonth.value++;
      }
    }

    const picDateRangeDisplay = computed(() => {
      const s = picFilterStartDate.value;
      const e = picFilterEndDate.value;
      const fmt = (dStr) => {
        if (!dStr) return '';
        const parts = dStr.split('-');
        if (parts.length === 3) return `${parts[0]}.${parseInt(parts[1], 10)}.${parseInt(parts[2], 10)}`;
        return dStr;
      };
      if (s && e) {
        if (s === e) return fmt(s);
        return `${fmt(s)} ~ ${fmt(e)}`;
      }
      if (s) return `${fmt(s)} ~ ...`;
      if (picFilterDate.value) return fmt(picFilterDate.value);
      return '';
    });

    const rangeCalendarDays = computed(() => {
      const year = rangeCalendarYear.value;
      const month = rangeCalendarMonth.value;
      const firstDayIndex = new Date(year, month, 1).getDay();
      const totalDaysInMonth = new Date(year, month + 1, 0).getDate();
      const s = picFilterStartDate.value;
      const e = picFilterEndDate.value;
      const pad = n => String(n).padStart(2, '0');
      const todayStr = new Date().toISOString().slice(0, 10);
      const days = [];

      for (let i = 0; i < firstDayIndex; i++) {
        days.push({ day: null, dateStr: '', isCurrentMonth: false });
      }

      for (let d = 1; d <= totalDaysInMonth; d++) {
        const dateStr = `${year}-${pad(month + 1)}-${pad(d)}`;
        const isStart = Boolean(s && s === dateStr);
        const isEnd = Boolean(e && e === dateStr);
        const inRange = Boolean(s && e && dateStr > s && dateStr < e);
        const isToday = dateStr === todayStr;

        days.push({
          day: d,
          dateStr,
          isCurrentMonth: true,
          isStart,
          isEnd,
          inRange,
          isToday
        });
      }
      return days;
    });

    function selectRangeDay(dayObj) {
      if (!dayObj || !dayObj.dateStr) return;
      const clicked = dayObj.dateStr;

      if (!picFilterStartDate.value || (picFilterStartDate.value && picFilterEndDate.value)) {
        picFilterStartDate.value = clicked;
        picFilterEndDate.value = '';
        picFilterDate.value = '';
      } else {
        if (clicked < picFilterStartDate.value) {
          picFilterEndDate.value = picFilterStartDate.value;
          picFilterStartDate.value = clicked;
        } else {
          picFilterEndDate.value = clicked;
        }
        picFilterDate.value = '';
        dateRangeDropdownOpen.value = false;
        searchPicTable();
      }
    }

    function applyRangePreset(preset) {
      const pad = n => String(n).padStart(2, '0');
      const fmt = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const now = new Date();

      if (preset === 'today') {
        const tStr = fmt(now);
        picFilterStartDate.value = tStr;
        picFilterEndDate.value = tStr;
      } else if (preset === '7days') {
        const past = new Date(now.getTime() - 6 * 24 * 3600 * 1000);
        picFilterStartDate.value = fmt(past);
        picFilterEndDate.value = fmt(now);
      } else if (preset === '30days') {
        const past = new Date(now.getTime() - 29 * 24 * 3600 * 1000);
        picFilterStartDate.value = fmt(past);
        picFilterEndDate.value = fmt(now);
      } else if (preset === 'thisMonth') {
        const first = new Date(now.getFullYear(), now.getMonth(), 1);
        const last = new Date(now.getFullYear(), now.getMonth() + 1, 0);
        picFilterStartDate.value = fmt(first);
        picFilterEndDate.value = fmt(last);
      } else if (preset === 'clear') {
        picFilterStartDate.value = '';
        picFilterEndDate.value = '';
        picFilterDate.value = '';
      }

      if (picFilterStartDate.value) {
        const [y, m] = picFilterStartDate.value.split('-');
        rangeCalendarYear.value = parseInt(y, 10);
        rangeCalendarMonth.value = parseInt(m, 10) - 1;
      }

      dateRangeDropdownOpen.value = false;
      searchPicTable();
    }

    function clearDateRange() {
      picFilterStartDate.value = '';
      picFilterEndDate.value = '';
      picFilterDate.value = '';
      searchPicTable();
    }

    const filteredTableEquipments = computed(() => {
      if (!tableEquipments.value || !tableEquipments.value.length) return [];
      const q = (picSearchQuery.value || '').trim().toLowerCase();
      if (!q) return tableEquipments.value.slice(0, 40);
      return tableEquipments.value.filter(eq => String(eq).toLowerCase().includes(q)).slice(0, 40);
    });

    function selectSearchSuggestion(val) {
      picSearchQuery.value = val;
      searchDropdownOpen.value = false;
      searchPicTable();
    }

    function toggleSearchDropdown() {
      searchDropdownOpen.value = !searchDropdownOpen.value;
    }

    function onSearchInput() {
      searchDropdownOpen.value = true;
    }

    function onSearchFocus() {
      if (tableEquipments.value && tableEquipments.value.length > 0) {
        searchDropdownOpen.value = true;
      }
    }

    function onSearchBlur() {
      setTimeout(() => {
        searchDropdownOpen.value = false;
      }, 200);
    }

    async function loadTableEquipments(tblKey) {
      tableEquipments.value = [];
      tableEquipmentCol.value = '';
      if (!tblKey) return;
      try {
        const res = await fetch(`/api/import/${tblKey}/equipments`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.hasEquipment && Array.isArray(data.equipments)) {
          tableEquipments.value = data.equipments;
          tableEquipmentCol.value = data.equipmentCol;
        }
      } catch (e) {
        tableEquipments.value = [];
      }
    }

    const isRoastingTable = computed(() => {
      return String(picSelectedTable.value || '').toLowerCase().startsWith('roasting');
    });

    const isCipTable = computed(() => {
      return String(picSelectedTable.value || '').toLowerCase().includes('_cip_');
    });

    const picSearchPlaceholder = computed(() => {
      const tbl = String(picSelectedTable.value || '').toLowerCase();
      if (tbl.includes('_cip_')) return 'Cari Peralatan...';
      if (tbl.includes('_emp_')) return 'Cari Titik Uji / Area...';
      if (tbl.includes('_abe_')) return 'Cari Titik Uji / Area...';
      if (tbl.includes('_fwt_')) return 'Cari Parameter / Catatan...';
      if (tbl.startsWith('roasting')) return 'Cari Biji Kopi / Batch / Petugas...';
      return 'Cari Batch / Nama...';
    });

    const activeDateCol = computed(() => {
      const cols = picTableColumns.value || [];
      return cols.find(c => ['tanggal', 'date'].some(k => c.toLowerCase().includes(k))) || cols.find(c => c.toLowerCase().includes('stamp')) || 'Tanggal';
    });

    const beanOptions = [
      { value: '018 SB', label: '018 SB (Robusta Standar B)' },
      { value: '018 LT', label: '018 LT (Robusta Lampung/Lokal T)' },
      { value: '018 BY', label: '018 BY (Robusta Banyuwangi)' },
      { value: '019 VP', label: '019 VP (Robusta Varian P)' },
      { value: '019 LT', label: '019 LT (Robusta Varian LT)' },
      { value: '019 VO', label: '019 VO (Robusta Varian O)' },
      { value: '018 SK', label: '018 SK (Robusta Sukodono)' },
      { value: '018 ST', label: '018 ST (Robusta Standar T)' },
      { value: '018 SM', label: '018 SM (Robusta Standar M)' },
      { value: '018 IN', label: '018 IN (Robusta IN)' },
      { value: '06 BY', label: '06 BY' },
      { value: '06 AM', label: '06 AM' },
    ];

    function resetPicFilters() {
      picSearchQuery.value = '';
      searchDropdownOpen.value = false;
      picFilterDate.value = '';
      picFilterStartDate.value = '';
      picFilterEndDate.value = '';
      dateRangeDropdownOpen.value = false;
      picFilterBean.value = '';
      picFilterYear.value = '';
      picFilterMonth.value = '';
      searchPicTable();
    }

    const savedPicPage = (() => {
      try { return parseInt(localStorage.getItem('traceability_pic_page') || '1', 10) || 1; } catch { return 1; }
    })();
    const picPage = ref(savedPicPage);
    const picLimit = ref(100);
    const picTotalRows = ref(0);
    const picTotalPages = ref(1);
    const pageJumpInput = ref(1);

    function goToPicPage(p) {
      let pageNum = parseInt(p, 10);
      if (isNaN(pageNum) || pageNum < 1) pageNum = 1;
      if (pageNum > picTotalPages.value) pageNum = picTotalPages.value || 1;
      pageJumpInput.value = pageNum;
      picTableSwitching.value = true;
      loadPicTable(picSelectedTable.value, pageNum);
      setTimeout(() => { picTableSwitching.value = false; }, 160);
    }

    function jumpToPicPage() {
      goToPicPage(pageJumpInput.value);
    }

    const picFilteredTables = computed(() => {
      return tables.filter(t => {
        if (selectedPic.value !== 'Semua' && t.pic !== selectedPic.value) return false;
        if (selectedTower.value === 'Non-Tower / Semua') return true;
        return t.tower === selectedTower.value || t.tower === 'Non-Tower';
      });
    });

    const totalDatabaseRecords = computed(() => {
      const sum = tables.reduce((acc, t) => acc + (typeof t.count === 'number' && !isNaN(t.count) ? t.count : 0), 0);
      return sum > 0 ? sum.toLocaleString('id-ID') : '...';
    });

    function getPicTablesCount(picName) {
      return tables.filter(t => t.pic === picName).length;
    }

    function getTableLabelByKey(tblKey) {
      const t = tables.find(x => x.key === tblKey);
      return t ? t.label : tblKey;
    }

    function getTableSheetNameByKey(tblKey) {
      const t = tables.find(x => x.key === tblKey);
      return t && t.sheetName ? t.sheetName : '';
    }

    async function loadPicTable(tableName, page = 1) {
      if (tableName) picSelectedTable.value = tableName;
      picPage.value = page;
      pageJumpInput.value = page;
      try { localStorage.setItem('traceability_pic_page', String(page)); } catch {}
      picTableLoading.value = true;
      picTableError.value = '';
      try {
        const q = encodeURIComponent(picSearchQuery.value || '');
        const yr = encodeURIComponent(picFilterYear.value || '');
        const mo = isRoastingTable.value ? encodeURIComponent(picFilterMonth.value || '') : '';
        const dt = encodeURIComponent(picFilterDate.value || '');
        const sDate = encodeURIComponent(picFilterStartDate.value || '');
        const eDate = encodeURIComponent(picFilterEndDate.value || '');
        const bn = isRoastingTable.value ? encodeURIComponent(picFilterBean.value || '') : '';
        const res = await fetch(
          `/api/import/${picSelectedTable.value}/rows?page=${picPage.value}&limit=${picLimit.value}&search=${q}&year=${yr}&month=${mo}&date=${dt}&startDate=${sDate}&endDate=${eDate}&bean=${bn}`,
          { headers: window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {} }
        );
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Gagal memuat baris data dari database.');
        picTableColumns.value = data.columns || [];
        picTableRows.value = data.rows || [];
        picTotalRows.value = data.totalRows || 0;
        picTotalPages.value = data.totalPages || 1;
        if (data.sheetUrl) {
          serverSheetUrl.value = data.sheetUrl;
        }
        pageJumpInput.value = picPage.value;
      } catch (err) {
        picTableError.value = err.message;
        picTableRows.value = [];
      } finally {
        picTableLoading.value = false;
      }
    }

    function searchPicTable() {
      picTableSwitching.value = true;
      loadPicTable(picSelectedTable.value, 1);
      setTimeout(() => { picTableSwitching.value = false; }, 160);
    }

    const picTableSwitching = ref(false);
    const activeCellCoord = ref('A1');
    const activeCellValue = ref('');
    const activeRowIndex = ref(0);
    const activeColKey = ref('No');
    const openAllSheetsModal = ref(false);
    const columnWidths = ref({});
    try {
      if (typeof localStorage !== 'undefined') localStorage.removeItem('sja_table_zoom');
    } catch (e) {}
    const tableZoomLevel = ref(75);

    function setTableZoom(zoom) {
      tableZoomLevel.value = Number(zoom) || 75;
    }

    let resizingCol = null;
    let resizeStartX = 0;
    let resizeStartWidth = 0;

    function startColumnResize(e, col) {
      resizingCol = col;
      resizeStartX = e.clientX;
      const th = e.target.closest('th');
      resizeStartWidth = th ? th.offsetWidth : 120;
      document.body.classList.add('select-none');

      function onMouseMove(moveEvent) {
        if (!resizingCol) return;
        const diff = moveEvent.clientX - resizeStartX;
        const newWidth = Math.max(65, Math.min(600, resizeStartWidth + diff));
        columnWidths.value = { ...columnWidths.value, [resizingCol]: newWidth };
      }

      function onMouseUp() {
        resizingCol = null;
        document.body.classList.remove('select-none');
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
      }

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    }

    function resetColumnWidth(col) {
      if (columnWidths.value[col]) {
        const next = { ...columnWidths.value };
        delete next[col];
        columnWidths.value = next;
      }
    }

    function getSpreadsheetColLetter(index) {
      if (typeof index !== 'number' || index < 0) return 'A';
      let letter = '';
      let temp = index;
      while (temp >= 0) {
        letter = String.fromCharCode((temp % 26) + 65) + letter;
        temp = Math.floor(temp / 26) - 1;
      }
      return letter || 'A';
    }

    function updateExplorerSheetSlider() {
      if (typeof document === 'undefined') return;
      const track = document.getElementById('explorerTabTrack');
      const indicator = document.getElementById('tab-sliding-indicator');
      if (!track || !indicator) return;

      const activeBtn = track.querySelector(`.sheet-tab[data-tab-key="${picSelectedTable.value}"]`)
                     || track.querySelector('.sheet-tab.active')
                     || track.querySelector('.sheet-tab');
      if (!activeBtn) {
        indicator.style.opacity = '0';
        return;
      }

      const left = activeBtn.offsetLeft;
      const width = activeBtn.offsetWidth;
      if (width === 0) return;

      indicator.style.transform = `translateX(${left}px)`;
      indicator.style.width = `${width}px`;
      indicator.style.opacity = '1';

      // Scroll horizontal track only, zero vertical page scroll side-effects
      const btnLeft = activeBtn.offsetLeft;
      const btnWidth = activeBtn.offsetWidth;
      const trackScroll = track.scrollLeft;
      const trackWidth = track.clientWidth;
      if (btnLeft < trackScroll) {
        track.scrollTo({ left: Math.max(0, btnLeft - 24), behavior: 'smooth' });
      } else if (btnLeft + btnWidth > trackScroll + trackWidth) {
        track.scrollTo({ left: btnLeft + btnWidth - trackWidth + 24, behavior: 'smooth' });
      }
    }

    watch([picSelectedTable, picFilteredTablesSearched, selectedPic], () => {
      nextTick(() => {
        updateExplorerSheetSlider();
        setTimeout(updateExplorerSheetSlider, 60);
        setTimeout(updateExplorerSheetSlider, 180);
        setTimeout(updateExplorerSheetSlider, 350);
      });
    });

    function scrollSheetTabs(dir) {
      const track = document.getElementById('explorerTabTrack');
      if (!track) return;
      const scrollAmount = dir === 'left' ? -220 : 220;
      track.scrollBy({ left: scrollAmount, behavior: 'smooth' });
    }

    function selectActiveCell(rowIdx, col, val) {
      activeRowIndex.value = rowIdx;
      activeColKey.value = col;
      const colIdx = col === 'No' ? 0 : (picTableColumns.value.indexOf(col) + 1);
      const colLetter = getSpreadsheetColLetter(colIdx >= 0 ? colIdx : 0);
      const activeRowObj = picTableRows.value?.[rowIdx];
      const rowNum = activeRowObj?.sheet_row ?? (((picPage.value - 1) * picLimit.value) + rowIdx + 1);
      activeCellCoord.value = `${colLetter}${rowNum}`;
      activeCellValue.value = `${col}: ${val ?? '-'}`;
    }

    function changePicTable(tblKey) {
      if (!tblKey) return;
      if (picSelectedTable.value === tblKey && picTableRows.value.length > 0) return;
      picTableSwitching.value = true;
      picSelectedTable.value = tblKey;
      activeRowIndex.value = 0;
      activeColKey.value = 'No';
      activeCellCoord.value = 'A1';
      activeCellValue.value = '';
      serverSheetUrl.value = '';
      picSearchQuery.value = '';
      searchDropdownOpen.value = false;
      picFilterDate.value = '';
      picFilterStartDate.value = '';
      picFilterEndDate.value = '';
      dateRangeDropdownOpen.value = false;
      picFilterBean.value = '';
      picFilterMonth.value = '';
      pageJumpInput.value = 1;
      loadTableEquipments(tblKey);
      loadPicTable(tblKey, 1);
      setTimeout(() => {
        picTableSwitching.value = false;
      }, 160);
      nextTick(() => {
        updateExplorerSheetSlider();
        const el = document.getElementById('live-data-viewer');
        if (el) {
          const rect = el.getBoundingClientRect();
          if (rect.top < 60 || rect.bottom > window.innerHeight + 120) {
            el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
          }
        }
      });
    }

    function autoSelectFirstPicTable() {
      const avail = picFilteredTables.value;
      if (avail.length > 0 && !avail.some(t => t.key === picSelectedTable.value)) {
        changePicTable(avail[0].key);
      }
    }

    function selectFirstSearchedProcess() {
      const avail = picFilteredTablesSearched.value;
      if (avail && avail.length > 0) {
        changePicTable(avail[0].key);
      }
    }

    const inspectState = reactive({
      loading: false,
      detected: false,
      data: null,
      error: '',
      file: null,
      fileName: '',
      dragover: false,
    });

    const importState = reactive({
      importing: false,
      success: false,
      message: '',
    });

    const getTable = (key) => tables.find((t) => t.key === key);

    async function fetchCount(key) {
      try {
        const r = await fetch(`/api/import/${key}/count`);
        if (!r.ok) return;
        const d = await r.json();
        const t = getTable(key);
        if (t && typeof d?.count === 'number' && !isNaN(d.count)) {
          t.count = d.count;
        }
      } catch {}
    }

    async function refreshAllCounts() {
      try {
        const res = await fetch('/api/import/all/counts');
        if (res.ok) {
          const data = await res.json();
          if (data && data.success && data.counts) {
            tables.forEach((t) => {
              if (data.counts[t.key] !== undefined && typeof data.counts[t.key] === 'number') {
                t.count = data.counts[t.key];
              }
            });
            return;
          }
        }
      } catch (err) {
        console.warn('[Counts] Gagal memuat ringkasan counts, fallback ke individual fetch:', err);
      }
      await Promise.all(tables.map((t) => fetchCount(t.key)));
    }

    // ── Auto-Sync (10 Detik) & Refresh Data Explorer ──
    const isSyncingActiveTable = ref(false);
    const autoSyncEnabled = ref(false);
    const autoSyncCountdown = ref(10);
    const syncStatusMessage = ref('');
    let autoSyncInterval = null;

    const syncProgress = reactive({
      isSyncing: false,
      cancelling: false,
      currentTable: null,
      currentLabel: null,
      currentDivision: null,
      completedCount: 0,
      totalCount: 49,
      percent: 0,
      totalImported: 0,
      totalDuplicates: 0,
    });
    const isCancellingSync = ref(false);
    let syncProgressTimer = null;
    const displaySyncPercent = ref(0);
    let countUpRaf = null;

    watch(() => syncProgress.percent, (newPercent) => {
      const target = Math.min(100, Math.max(0, Number(newPercent) || 0));
      if (countUpRaf) {
        cancelAnimationFrame(countUpRaf);
        countUpRaf = null;
      }
      if (target === 0) {
        displaySyncPercent.value = 0;
        return;
      }
      const step = () => {
        if (displaySyncPercent.value < target) {
          const delta = Math.max(1, Math.ceil((target - displaySyncPercent.value) / 6));
          displaySyncPercent.value = Math.min(target, displaySyncPercent.value + delta);
          countUpRaf = requestAnimationFrame(step);
        } else {
          displaySyncPercent.value = target;
          countUpRaf = null; // Selesai: loop rAF otomatis mati saat idle
        }
      };
      countUpRaf = requestAnimationFrame(step);
    });

    function stopSyncPolling() {
      if (syncProgressTimer) {
        clearInterval(syncProgressTimer);
        syncProgressTimer = null;
      }
      if (countUpRaf) {
        cancelAnimationFrame(countUpRaf);
        countUpRaf = null;
      }
      syncProgress.isSyncing = false;
      syncProgress.cancelling = false;
      isCancellingSync.value = false;
      syncProgress.currentTable = null;
      syncProgress.currentLabel = null;
    }

    async function cancelActiveSync() {
      if ((!isSyncingActiveTable.value && !syncProgress.isSyncing && !ingestionSubmitting.value) || isCancellingSync.value) return;
      isCancellingSync.value = true;
      syncProgress.cancelling = true;
      syncProgress.currentLabel = 'Membatalkan tarik data...';
      syncStatusMessage.value = 'Membatalkan penarikan data Google Sheets...';
      try {
        const res = await fetch('/api/gsheet/cancel', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
          },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Gagal membatalkan penarikan data.');
        if (!data.cancelled) {
          stopSyncPolling();
          isSyncingActiveTable.value = false;
          syncStatusMessage.value = 'ℹ Proses penarikan data sudah berhenti.';
        }
      } catch (err) {
        isCancellingSync.value = false;
        syncProgress.cancelling = false;
        syncStatusMessage.value = 'Gagal membatalkan: ' + err.message;
      }
    }

    function startSyncPolling() {
      stopSyncPolling();
      syncProgress.isSyncing = true;
      syncProgress.percent = Math.max(syncProgress.percent || 0, 5);
      syncProgress.currentLabel = syncProgress.currentLabel || 'Menghubungi API Google Sheets...';
      syncProgressTimer = setInterval(async () => {
        try {
          const res = await fetch('/api/gsheet/status');
          if (!res.ok) return;
          const json = await res.json();
          if (json.syncProgress) {
            Object.assign(syncProgress, json.syncProgress);
            if (json.syncProgress.isSyncing) {
              isSyncingActiveTable.value = true;
            } else if (!json.syncProgress.isSyncing && isSyncingActiveTable.value) {
              stopSyncPolling();
              isSyncingActiveTable.value = false;
              await Promise.all([
                refreshAllCounts(),
                loadPicTable(picSelectedTable.value, picPage.value),
              ]);
              if (json.lastSummary && json.lastSummary.totalImported > 0) {
                syncStatusMessage.value = `✓ Berhasil menarik ${json.lastSummary.totalImported.toLocaleString()} baris data lengkap (${new Date().toLocaleTimeString('id-ID')}).`;
              } else {
                syncStatusMessage.value = `✓ Seluruh data Google Sheets sudah sinkron dan mutakhir (${new Date().toLocaleTimeString('id-ID')}).`;
              }
            }
          }
        } catch {}
      }, 800);
    }

    async function checkActiveSyncStatus() {
      try {
        if (syncAlertModule.fetchSyncFailures) syncAlertModule.fetchSyncFailures();
        const res = await fetch('/api/gsheet/status');
        if (!res.ok) return;
        const json = await res.json();
        if (json.syncProgress && json.syncProgress.isSyncing) {
          isSyncingActiveTable.value = true;
          Object.assign(syncProgress, json.syncProgress);
          startSyncPolling();
        }
      } catch {}
    }

    async function refreshAndSyncActiveTable(silent = false) {
      if (isSyncingActiveTable.value) return;
      isSyncingActiveTable.value = true;

      // Jika bukan admin, hanya segarkan tampilan data lokal tanpa sinkronisasi Google Sheets
      if (authRole.value !== 'admin') {
        try {
          await Promise.all([
            refreshAllCounts(),
            loadPicTable(picSelectedTable.value, picPage.value),
            syncAlertModule.fetchSyncFailures ? syncAlertModule.fetchSyncFailures() : Promise.resolve(),
            scannerModule.loadScannerResults ? scannerModule.loadScannerResults().catch(() => {}) : Promise.resolve(),
          ]);
          if (!silent) syncStatusMessage.value = '✓ Tampilan data berhasil disegarkan dari database lokal.';
        } catch (e) {
          if (!silent) syncStatusMessage.value = 'Gagal memuat data: ' + e.message;
        } finally {
          isSyncingActiveTable.value = false;
        }
        return;
      }

      if (!silent) {
        syncStatusMessage.value = 'Menghubungi Google Sheets API & menarik seluruh data terbaru...';
        startSyncPolling();
      }

      try {
        if (!silent) {
          // Tarik SEMUA data PIC (Produksi, QC, RMW) dan SEMUA Tabel secara lengkap & real-time
          const res = await fetch('/api/gsheet/sync-unified', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
            },
            body: JSON.stringify({ division: 'all', tower: 'all', force: true }),
          });
          const data = await res.json();
          if (res.ok && data.success) {
            const timeStr = new Date().toLocaleTimeString('id-ID');
            if (data.cancelled) {
              syncStatusMessage.value = `ℹ Penarikan data dibatalkan (${data.totalTables || 0} tabel sempat diproses, +${(data.totalImported || 0).toLocaleString()} baris tersimpan, ${timeStr}).`;
            } else if (data.failedCount > 0) {
              syncStatusMessage.value = `Gagal sebagian: ${data.failedCount} tabel gagal ditarik (${timeStr}) — klik notifikasi lonceng merah di pojok kanan atas untuk detail & tarik ulang.`;
              copiedToast.value = `⚠ ${data.failedCount} tabel gagal ditarik — cek notifikasi merah di pojok kanan atas.`;
              setTimeout(() => { if (copiedToast.value.includes('gagal ditarik')) copiedToast.value = ''; }, 6000);
            } else if (data.totalImported > 0) {
              syncStatusMessage.value = `✓ Berhasil menarik ${data.totalImported.toLocaleString()} baris data lengkap dari semua PIC & semua tabel (${timeStr}, durasi: ${data.durationSeconds})`;
            } else {
              syncStatusMessage.value = `✓ Seluruh data PIC & tabel Google Sheets sudah sinkron dan mutakhir secara real-time (${timeStr}, durasi: ${data.durationSeconds})`;
            }
          } else {
            const errMsg = data.error || data.message || 'Error tidak diketahui';
            if (errMsg.includes('sedang berjalan') || errMsg.includes('sedang berlangsung')) {
              syncStatusMessage.value = 'ℹ Proses sinkronisasi sedang berlangsung di latar belakang...';
            } else {
              syncStatusMessage.value = `Gagal: ${errMsg}`;
            }
          }
        } else {
          // Auto-sync 10s: Tarik tabel aktif secara berkala agar cepat & ringan
          const target = picSelectedTable.value;
          if (target) {
            const res = await fetch(`/api/gsheet/sync/${target}`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {})
              },
              body: JSON.stringify({ force: true }),
            });
            const data = await res.json();
            if (res.ok && data.success && data.imported > 0) {
              syncStatusMessage.value = `✓ Auto-Sync: Berhasil menarik ${data.imported.toLocaleString()} baris baru (${new Date().toLocaleTimeString('id-ID')})`;
            }
          }
        }
      } catch (err) {
        if (!silent) {
          if (syncProgress.isSyncing) {
            syncStatusMessage.value = 'ℹ Penarikan sedang berjalan di background server...';
          } else {
            syncStatusMessage.value = 'Koneksi gagal: ' + err.message;
          }
        }
      } finally {
        if (!syncProgress.isSyncing) {
          isSyncingActiveTable.value = false;
          stopSyncPolling();
          await Promise.all([
            refreshAllCounts(),
            loadPicTable(picSelectedTable.value, picPage.value),
            syncAlertModule.fetchSyncFailures ? syncAlertModule.fetchSyncFailures() : Promise.resolve(),
            scannerModule.loadScannerResults ? scannerModule.loadScannerResults().catch(() => {}) : Promise.resolve(),
          ]);
        }
      }
    }

    function refreshActiveTableData() {
      return refreshAndSyncActiveTable();
    }

    function startAutoSync() {
      stopAutoSync();
      autoSyncEnabled.value = true;
      autoSyncCountdown.value = 10;
      autoSyncInterval = setInterval(async () => {
        if (activeTab.value !== 'pic') return;
        if (autoSyncCountdown.value > 1) {
          autoSyncCountdown.value -= 1;
        } else {
          autoSyncCountdown.value = 10;
          await refreshAndSyncActiveTable(true);
        }
      }, 1000);
    }

    function stopAutoSync() {
      autoSyncEnabled.value = false;
      if (autoSyncInterval) {
        clearInterval(autoSyncInterval);
        autoSyncInterval = null;
      }
      autoSyncCountdown.value = 10;
    }

    function toggleAutoSync() {
      if (autoSyncEnabled.value) {
        stopAutoSync();
      } else {
        startAutoSync();
      }
    }

    function changePic(p) {
      selectedPic.value = p;
      if (p === 'RMW') {
        selectedTower.value = 'Non-Tower / Semua';
      }
      if (inspectState.file) {
        inspectFile(inspectState.file);
      }
      nextTick(() => {
        updateAllPills();
        if (activeTab.value === 'pipeline') {
          triggerChipAnimation();
        }
      });
      setTimeout(updateAllPills, 60);
      setTimeout(updateAllPills, 160);
    }

    function changeTower(tow) {
      selectedTower.value = tow;
      if (inspectState.file) {
        inspectFile(inspectState.file);
      }
    }

    function triggerFileInput() {
      (document.getElementById('clean-excel-file') || document.getElementById('excel-auto-file'))?.click();
    }

    function openUploadPortal() {
      if (!isAdmin.value) return;
      activeTab.value = 'sync';
      setIngestionTab('file');
      nextTick(() => triggerFileInput());
    }

    function onFileSelected(e) {
      const f = e.target.files[0];
      if (e && e.target) e.target.value = '';
      if (f) inspectFile(f);
    }

    function onDropFile(e) {
      inspectState.dragover = false;
      const f = e.dataTransfer.files[0];
      if (f && /\.(xlsx|xls|xlsm|csv)$/i.test(f.name)) {
        inspectFile(f);
      }
    }

    async function inspectFile(file) {
      inspectState.file = file;
      inspectState.fileName = file.name;
      inspectState.loading = true;
      inspectState.detected = false;
      inspectState.data = null;
      inspectState.error = '';
      importState.message = '';

      try {
        const fd = new FormData();
        fd.append('file', file);
        // Do not bind selectedPic and selectedTower during direct file upload in Data Ingestion
        // so inspection can detect any of the 45 tables across all PICs globally
        if (ingestionTab.value !== 'file') {
          fd.append('pic', selectedPic.value);
          fd.append('tower', selectedTower.value === 'Non-Tower / Semua' ? 'Semua' : selectedTower.value);
        }

        const res = await fetch('/api/import/inspect', {
          method: 'POST',
          headers: { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) },
          body: fd,
        });
        const data = await res.json();
        if (data.detected) {
          if (data.valid === false) {
            inspectState.detected = false;
            inspectState.error = data.warning || data.message || 'Struktur kolom file tidak cocok.';
          } else {
            inspectState.detected = true;
            inspectState.data = data;
            if (ingestionTab.value === 'file') {
              goToInspectPreview();
            }
          }
        } else {
          inspectState.detected = false;
          inspectState.error = data.message || data.error || 'File tidak cocok dengan struktur tabel manapun.';
        }
      } catch (err) {
        inspectState.error = 'Gagal menganalisis file: ' + err.message;
      } finally {
        inspectState.loading = false;
      }
    }

    async function changeUploadTargetTable(newTableKey) {
      if (!inspectState.file || !newTableKey || newTableKey === inspectState.data?.table) return;
      inspectState.loading = true;
      inspectState.error = '';
      try {
        const fd = new FormData();
        fd.append('file', inspectState.file);
        fd.append('targetTable', newTableKey);
        const res = await fetch('/api/import/inspect', {
          method: 'POST',
          headers: { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) },
          body: fd,
        });
        const data = await res.json();
        if (data.detected && data.valid !== false) {
          inspectState.data = data;
          goToInspectPreview();
        } else {
          inspectState.error = data.warning || data.message || data.error || 'Gagal mengganti tabel tujuan.';
        }
      } catch (err) {
        inspectState.error = 'Gagal memeriksa ulang tabel tujuan: ' + err.message;
      } finally {
        inspectState.loading = false;
      }
    }

    function resetAutoInspect() {
      inspectState.file = null;
      inspectState.fileName = '';
      inspectState.detected = false;
      inspectState.data = null;
      inspectState.error = '';
      const inp = document.getElementById('clean-excel-file') || document.getElementById('excel-auto-file');
      if (inp) inp.value = '';
    }

    async function executeAutoImport() {
      if (!inspectState.file || !inspectState.data) return null;
      const targetTable = inspectState.data.table;
      importState.importing = true;
      importState.message = '';

      try {
        const fd = new FormData();
        fd.append('file', inspectState.file);

        const res = await fetch(`/api/import/${targetTable}`, {
          method: 'POST',
          headers: { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) },
          body: fd,
        });
        const data = await res.json();
        if (res.ok) {
          importState.success = true;
          const impCount = Number(data.imported || 0).toLocaleString();
          const dupCount = Number(data.duplicates || data.skipped || 0).toLocaleString();
          let msg = '';
          if (data.imported === 0 && (data.duplicates > 0 || data.skipped > 0)) {
            msg = `Semua ${dupCount} baris data sudah ada di database (duplikat ditolak). Tidak ada data baru yang dimasukkan.`;
          } else {
            msg = `Berhasil! ${impCount} baris berhasil diimpor ke tabel ${targetTable}.`;
            if (data.duplicates > 0 || data.skipped > 0) {
              msg += ` (${dupCount} baris duplikat ditolak dan tidak dimasukkan ke database).`;
            }
          }
          importState.message = data.message || msg;
          await fetchCount(targetTable);
          resetAutoInspect();
          return data;
        } else {
          importState.success = false;
          importState.message = `Gagal mengimpor: ${data.error || data.message}`;
          throw new Error(data.error || data.message || 'Gagal mengimpor file');
        }
      } catch (err) {
        importState.success = false;
        importState.message = `Network error: ${err.message}`;
        throw err;
      } finally {
        importState.importing = false;
      }
    }

    const isClearingAll = ref(false);

    async function clearTable(key) {
      if (authRole.value !== 'admin') {
        alert('Akses Ditolak: Tindakan pengosongan data tabel hanya diizinkan untuk Admin.');
        return;
      }
      const target = key || picSelectedTable.value;
      if (!target) return;
      const label = getTableLabelByKey(target) || target;
      if (!confirm(`⚠️ PERINGATAN: Apakah Anda yakin ingin MENGHAPUS SEMUA DATA pada tabel "${label}" (${target})?\n\nTindakan ini akan mengosongkan seluruh baris data dan mereset urutan ID ke 1.\n\nLanjutkan?`)) return;
      try {
        const res = await fetch(`/api/import/${target}`, {
          method: 'DELETE',
          headers: { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) }
        });
        const data = await res.json();
        if (res.ok) {
          const t = getTable(target);
          if (t) t.count = 0;
          await fetchCount(target);
          if (picSelectedTable.value === target) {
            await loadPicTable(target, 1);
          }
          alert(data.message || `Tabel ${label} berhasil dikosongkan.`);
        } else if (data.requireBackup) {
          if (confirm(`⚠️ ${data.message || 'Wajib membuat backup terlebih dahulu sebelum menghapus tabel.'}\n\nBuka halaman Backup & Restore sekarang?`)) {
            goToBackupPage();
          }
        } else {
          alert('Gagal menghapus data tabel: ' + (data.error || 'Terjadi kesalahan'));
        }
      } catch (err) {
        alert('Gagal menghapus data tabel: ' + err.message);
      }
    }

    function goToBackupPage() {
      openAllSheetsModal.value = false;
      activeTab.value = 'backup';
      fetchBackups();
    }
    watch(openAllSheetsModal, (isOpen) => {
      if (isOpen && authRole.value === 'admin') fetchBackups();
    });

    async function clearAllTables() {
      if (authRole.value !== 'admin') {
        alert('Akses Ditolak: Tindakan pengosongan database hanya diizinkan untuk Admin.');
        return;
      }
      if (isClearingAll.value) return;
      const isAllDiv = !selectedPic.value || selectedPic.value === 'Semua';
      const targetList = isAllDiv ? tables : picFilteredTables.value;
      const targetKeys = targetList.map((t) => t.key).filter(Boolean);
      if (targetKeys.length === 0) {
        alert('Tidak ada tabel pada divisi yang dipilih.');
        return;
      }
      const scopeLabel = isAllDiv ? `SEMUA DIVISI (${targetKeys.length} tabel)` : `DIVISI ${selectedPic.value} (${targetKeys.length} tabel)`;
      if (!confirm(`⚠️ PERINGATAN KRITIS: Apakah Anda yakin ingin MENGHAPUS SEMUA DATA pada ${scopeLabel}?\n\nTindakan ini akan mengosongkan seluruh rekaman data pada tabel-tabel tersebut serta mereset urutan ID ke 1.\n\nApakah Anda benar-benar yakin ingin melanjutkan?`)) return;
      isClearingAll.value = true;
      try {
        const qs = isAllDiv ? '' : `?tables=${encodeURIComponent(targetKeys.join(','))}`;
        const res = await fetch(`/api/import/all/clear-all${qs}`, {
          method: 'DELETE',
          headers: { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) }
        });
        const data = await res.json();
        if (res.ok) {
          const keySet = new Set(targetKeys);
          tables.forEach(t => { if (keySet.has(t.key)) t.count = 0; });
          await refreshAllCounts();
          if (picSelectedTable.value && keySet.has(picSelectedTable.value)) {
            await loadPicTable(picSelectedTable.value, 1);
          }
          alert(data.message || `Seluruh data pada ${targetKeys.length} tabel berhasil dikosongkan.`);
        } else if (data.requireBackup) {
          if (confirm(`⚠️ ${data.message || 'Wajib membuat backup terlebih dahulu sebelum menghapus tabel.'}\n\nBuka halaman Backup & Restore sekarang?`)) {
            goToBackupPage();
          }
        } else {
          alert('Gagal menghapus tabel: ' + (data.error || 'Terjadi kesalahan'));
        }
      } catch (err) {
        alert('Gagal menghapus tabel: ' + err.message);
      } finally {
        isClearingAll.value = false;
      }
    }

    async function deleteTableRow(key, row) {
      if (authRole.value !== 'admin') {
        alert('Akses Ditolak: Tindakan penghapusan baris data hanya diizinkan untuk Admin.');
        return;
      }
      const target = key || picSelectedTable.value;
      if (!row || !row.id) {
        alert('Baris ini tidak memiliki kolom ID unik.');
        return;
      }
      const label = row.Batch || row['Batch Finished Good'] || row.Tanggal || `ID #${row.id}`;
      if (!confirm(`Hapus rekaman baris [${label}] dari tabel "${getTableLabelByKey(target)}"?`)) return;
      try {
        const res = await fetch(`/api/import/${target}/row/${row.id}`, {
          method: 'DELETE',
          headers: { ...(window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {}) }
        });
        const data = await res.json();
        if (res.ok) {
          await fetchCount(target);
          await loadPicTable(target, picPage.value);
        } else {
          alert('Gagal menghapus baris: ' + (data.error || 'Terjadi kesalahan'));
        }
      } catch (err) {
        alert('Gagal menghapus baris: ' + err.message);
      }
    }

    async function doTrace(isUserInitiated = true) {
      applyBatchFormatting();
      if (!traceForm.noBatch) return;
      tracing.value = true;
      traceError.value = '';
      try {
        const p = new URLSearchParams({
          noBatchFull: traceForm.noBatch,
          tower: traceForm.tower,
          tahun: String(traceForm.tahun || 2026),
          _t: String(Date.now()),
        });
        const res = await fetch(`/api/trace?${p.toString()}`, { cache: 'no-store' });
        const data = await res.json();
        if (!res.ok) {
          traceError.value = data.error || 'Terjadi kesalahan pada server.';
        } else {
          traceResult.value = data;
          if (data.input?.tower) {
            traceForm.tower = data.input.tower;
          }
          if (data.input?.tahun) {
            traceForm.tahun = data.input.tahun;
          }
          if (activeSession.value) {
            activeSession.value.traceResult = data;

          }
          fetchReviewStatusForBatch(data.input?.batch || traceForm.noBatch, data.input?.tahun || traceForm.tahun, data.input?.tower || traceForm.tower);
          triggerCounters();

          // Human-in-the-Loop Verifikasi Audit (Konsentrasi Lye & Helper Packing)
          const isComplete = isVerificationConsensusComplete(data.verification) && isFlowGateCompleted(activeSession.value);

          if (isComplete) {
            auditVerification.value = data.verification;
            if (data.verification.duration_seconds > 0) {
              auditTimer.elapsedSeconds = data.verification.duration_seconds;
            }
            if (auditTimer.status === 'running') {
              auditTimer.status = 'completed';
              if (activeSession.value) {
                activeSession.value.status = 'completed';
                if (!activeSession.value.timer) activeSession.value.timer = {};
                activeSession.value.timer.status = 'completed';
                activeSession.value.timer.endTime = new Date().toISOString();
                activeSession.value.timer.elapsedSeconds = auditTimer.elapsedSeconds;
                activeSession.value.duration = formatElapsedDuration(auditTimer.elapsedSeconds);
                activeSession.value.manualTotalWaktu = activeSession.value.duration;

              }
              stopTraceabilityAudit();
            }
          } else {
            auditVerification.value = data.verification || null;
            if (auditTimer.status === 'running') {
              startVerificationSync();
            }
          }

          pushNotifSent.value = false;
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            setTimeout(() => {
              sendDesktopPushNotification();
            }, 600);
          }
        }
      } catch (err) {
        traceError.value = `Gagal terhubung ke API trace: ${err.message}`;
      } finally {
        tracing.value = false;
      }
    }

    function loadPresetAudit() {
      traceForm.noBatch = 'A370/26';
      traceForm.tower = '1';
      traceForm.tahun = 2026;
      auditSession.jenis = 'Backward';
      selectedClusterKey.value = 'distribusi';
      auditSession.area = 'SJA Sukodono';
      auditSession.tanggalPelaksanaan = '13 Oktober 2026';
      auditSession.picPelaksana = 'Frengky Wahyudi';
      auditSession.scenario = 'Simulasi traceability untuk audit eksternal FSSC';
      auditSession.auditor = 'Pak Armando\nIbu Asih';
      auditSession.auditee = 'Meisy, Dini, Udin, Yolanda';
      auditSession.fstl = 'Suhendar Adikusuma';
      auditSession.manualWaktuStart = '08:06';
      auditSession.manualWaktuEnd = '11:36';
      auditSession.manualTotalWaktu = '3 jam 30 menit';
      auditTimer.status = 'completed';
      if (auditTimer.intervalId) {
        clearInterval(auditTimer.intervalId);
        auditTimer.intervalId = null;
      }
      if (activeSession.value) {
        activeSession.value.noBatch = 'A370/26';
        activeSession.value.tower = '1';
        activeSession.value.jenis = 'Backward';
        activeSession.value.area = 'SJA Sukodono';
        activeSession.value.tanggalPelaksanaan = '13 Oktober 2026';
        activeSession.value.picPelaksana = 'Frengky Wahyudi';
        activeSession.value.scenario = 'Simulasi traceability untuk audit eksternal FSSC';
        activeSession.value.auditor = 'Pak Armando\nIbu Asih';
        activeSession.value.auditee = 'Meisy, Dini, Udin, Yolanda';
        activeSession.value.fstl = 'Suhendar Adikusuma';
        activeSession.value.manualWaktuStart = '08:06';
        activeSession.value.manualWaktuEnd = '11:36';
        activeSession.value.manualTotalWaktu = '3 jam 30 menit';
        activeSession.value.status = 'completed';

      }
      doTrace();
    }

    const downloadFormMenuOpen = ref(false);
    const downloadFormLoading = ref(false);

    const isFormDataLoading = computed(() => {
      if (auditSession.jenis === 'Forward') {
        const fwd = forwardModule?.forwardResult?.value;
        const list = Array.isArray(fwd?.affected_batches) ? fwd.affected_batches : [];
        const loaded = forwardModule?.forwardReportLoadedCount?.value || 0;
        return Boolean(
          forwardModule?.forwardTracing?.value
          || forwardModule?.forwardReportLoading?.value
          || (fwd && list.length > 0 && loaded < list.length && forwardModule?.forwardReportLoading?.value)
        );
      }
      return Boolean(tracing.value);
    });

    const isFormExportReady = computed(() => {
      if (downloadFormLoading.value) return false;
      if (auditSession.jenis === 'Forward') {
        if (forwardModule?.forwardTracing?.value || forwardModule?.forwardReportLoading?.value) return false;
        const fwd = forwardModule?.forwardResult?.value;
        if (!fwd) return false;
        const list = Array.isArray(fwd.affected_batches) ? fwd.affected_batches : [];
        if (list.length > 0) {
          const loaded = forwardModule?.forwardReportLoadedCount?.value || 0;
          if (loaded < list.length) return false;
        }
        return true;
      }
      if (tracing.value) return false;
      if (!traceResult.value) return false;
      return true;
    });

    const formExportNotReadyReason = computed(() => {
      if (downloadFormLoading.value) return 'Sedang menyiapkan file unduhan...';
      if (auditSession.jenis === 'Forward') {
        if (forwardModule?.forwardTracing?.value) return 'Menunggu data penelusuran Forward selesai dimuat...';
        const fwd = forwardModule?.forwardResult?.value;
        if (!fwd) return 'Data penelusuran Forward belum dimuat.';
        const list = Array.isArray(fwd.affected_batches) ? fwd.affected_batches : [];
        const loaded = forwardModule?.forwardReportLoadedCount?.value || 0;
        if (forwardModule?.forwardReportLoading?.value || (list.length > 0 && loaded < list.length)) {
          return `Menunggu data form lengkap 100% (${loaded}/${list.length} batch)...`;
        }
        return '';
      }
      if (tracing.value) return 'Menunggu data traceability selesai dimuat 100%...';
      if (!traceResult.value) return 'Data traceability belum dimuat ke dokumen ini.';
      return '';
    });

    watch(isFormExportReady, (ready) => {
      if (!ready) downloadFormMenuOpen.value = false;
    });

    function toggleDownloadFormMenu() {
      if (!isFormExportReady.value) return;
      downloadFormMenuOpen.value = !downloadFormMenuOpen.value;
    }

    function getParamTablesForKey(key, batchNo = '') {
      const p = getProcessKey(key);
      if (!p) return [];
      const src = batchNo ? forwardModule?.forwardBatchDetails?.[batchNo]?.trace : traceResult.value;
      const blk = src?.[p] || (batchNo && p === 'roasting' ? forwardModule?.forwardResult?.value?.roasting : null);
      if (!blk) return [];
      const tw = src?.input?.tower || traceResult.value?.input?.tower || traceForm.tower || '1';
      if (p === 'roasting' && Array.isArray(blk.machine_tables) && blk.machine_tables.length > 1) {
        const tables = blk.machine_tables
          .map((m) => {
            const mRows = Array.isArray(m.raw_rows) ? m.raw_rows : (Array.isArray(m.rows) ? m.rows : []);
            const silosTxt = Array.isArray(m.silos) && m.silos.length ? ` — Silo ${m.silos.join(', ')}` : '';
            const name = m.machine_name || m.machine || m.table || 'Roasting';
            return {
              title: `${name}${silosTxt} (${mRows.length} baris)`,
              shortLabel: `Inspect ${name}${silosTxt}`,
              modalTitle: `Tabel Parameter Kritis Proses • Roasting (${name})`,
              tableName: m.table || 'roasting_probat',
              columns: m.columns || blk.columns || [],
              rows: mRows,
            };
          })
          .filter((t) => t.rows.length > 0);
        if (tables.length) return tables;
      }
      const rows = Array.isArray(blk.raw_rows) ? blk.raw_rows : [];
      if (!rows.length) return [];
      const defaultTables = {
        dryer: `dryer_tower_${tw}`,
        evaporation: `evaporation_tower_${tw}`,
        extraction: `extraction_tower_${tw}`,
        roasting: blk.table || blk.machine_tables?.[0]?.table || 'roasting_probat',
      };
      const procTitles = {
        dryer: `Dryer Tower ${tw}`,
        evaporation: `Evaporation Tower ${tw}`,
        extraction: `Extraction Tower ${tw}`,
        roasting: `Roasting (${blk.machine_tables?.[0]?.machine_name || blk.mesin_goreng || 'Probat'})`,
      };
      return [{
        title: '',
        shortLabel: 'Inspect Parameter',
        modalTitle: `Tabel Parameter Kritis Proses • ${procTitles[p] || p}`,
        tableName: defaultTables[p] || p,
        columns: blk.columns || [],
        rows,
      }];
    }

    function openInspectParamTable(tbl) {
      if (!tbl || !tbl.rows?.length) return;
      inspectSearchInput.value = ''; inspectSearchQuery.value = '';
      resetInspectSelection();
      activeInspectModal.value = {
        type: 'scada',
        title: tbl.modalTitle || 'Tabel Parameter Kritis Proses',
        subtitle: 'Rekaman parameter kritis proses aktual dari database MySQL.',
        tableName: tbl.tableName || '',
        refForm: 'SCADA Telemetry',
        columns: tbl.columns || [],
        rows: tbl.rows || [],
      };
    }

    async function downloadFormAs(format) {
      downloadFormMenuOpen.value = false;
      if (!isFormExportReady.value) return;
      const helper = typeof window !== 'undefined' ? window.sjaFormDownload : null;
      if (!helper) return;
      const ctx = {
        batch: traceResult.value?.input?.noBatchFull || activeSession.value?.noBatch || traceForm.noBatch || '',
        woCode: activeSession.value?.code || '',
        formatParamCell,
        getParamTable: (key, batchNo) => {
          const tables = getParamTablesForKey(key, batchNo);
          return tables.length ? tables : null;
        },
      };
      const showToast = (msg) => { copiedToast.value = msg; setTimeout(() => { copiedToast.value = ''; }, 3000); };
      try {
        if (format === 'pdf') {
          helper.downloadFormPdf(ctx);
          showToast('Dialog simpan PDF Form F/QC/01.030 dibuka (pilih Save as PDF).');
        } else if (format === 'word') {
          helper.downloadFormWord(ctx);
          showToast('Form F/QC/01.030 (Word .doc) berhasil diunduh.');
        } else if (format === 'html') {
          helper.downloadFormHtml(ctx);
          showToast('Form F/QC/01.030 (HTML siap cetak) berhasil diunduh.');
        } else if (format === 'xlsx') {
          downloadFormLoading.value = true;
          if (auditSession.jenis === 'Forward' && typeof forwardModule?.ensureAllForwardBatchDetails === 'function') {
            await forwardModule.ensureAllForwardBatchDetails();
            await nextTick();
          }
          const headers = window.sjaAuth ? window.sjaAuth.getAuthHeaders() : {};
          await helper.downloadFormExcel(ctx, headers);
          showToast('Form F/QC/01.030 (Excel .xlsx) berhasil diunduh.');
        }
      } catch (err) {
        alert(err.message || 'Gagal mengunduh Form F/QC/01.030.');
      } finally {
        downloadFormLoading.value = false;
      }
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('click', (e) => {
        const wrap = document.getElementById('formDownloadMenuWrap');
        if (wrap && !wrap.contains(e.target)) {
          downloadFormMenuOpen.value = false;
        }
      });
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') downloadFormMenuOpen.value = false;
      });
    }

    function printForm() {
      if (!isFormExportReady.value) return;
      activeTab.value = 'report';
      reportViewMode.value = 'document';
      nextTick(() => {
        setTimeout(() => {
          window.print();
        }, 150);
      });
    }

    window.addEventListener('beforeprint', () => {
      if (activeTab.value === 'report' && reportViewMode.value !== 'document') {
        reportViewMode.value = 'document';
      }
    });



    // ── Parameter Kritis SCADA Inspection ──
    function isParamKritis(key) {
      return [
        'dryer_parameter_kritis',
        'evap_parameter_kritis',
        'ext_parameter_kritis',
        'roast_parameter_kritis',
      ].includes(key);
    }

    function getProcessKey(key) {
      if (key === 'dryer_parameter_kritis') return 'dryer';
      if (key === 'evap_parameter_kritis') return 'evaporation';
      if (key === 'ext_parameter_kritis') return 'extraction';
      if (key === 'roast_parameter_kritis') return 'roasting';
      return '';
    }

    function getProcessTitle(key) {
      const tw = traceResult.value?.input?.tower || traceForm.tower || '1';
      if (key === 'dryer_parameter_kritis') return 'Dryer Tower ' + tw;
      if (key === 'evap_parameter_kritis') return 'Evaporation Tower ' + tw;
      if (key === 'ext_parameter_kritis') return 'Extraction Tower ' + tw;
      if (key === 'roast_parameter_kritis') return 'Roasting Probat';
      return '';
    }

    function getProcessColumns(key) {
      const p = getProcessKey(key);
      return traceResult.value?.[p]?.columns || [];
    }

    function getProcessRows(key) {
      const p = getProcessKey(key);
      return traceResult.value?.[p]?.raw_rows || [];
    }

    const activeModalProcess = ref(null);

    function formatColHeader(col) {
      if (!col) return '';
      return String(col).replace(/\s+/g, ' ').trim();
    }

    function formatParamCell(val, colName = '') {
      if (val === null || val === undefined || val === '') return '-';
      const sVal = String(val).trim();
      const lowerCol = String(colName || '').toLowerCase();

      // Excel date serial number check (e.g. 45881 -> 12/08/2025)
      if (!isNaN(Number(sVal)) && Number(sVal) > 30000 && Number(sVal) < 60000 && (lowerCol.includes('tanggal') || lowerCol.includes('stamp'))) {
        const d = new Date(Math.round((Number(sVal) - 25569) * 86400 * 1000));
        const pad = (n) => String(n).padStart(2, '0');
        if (lowerCol.includes('stamp')) {
          return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
        }
        return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
      }

      // Excel time fraction check (e.g. 0.784027 -> 18:49)
      if (lowerCol.includes('waktu') && !isNaN(Number(sVal)) && Number(sVal) > 0 && Number(sVal) < 1) {
        const totalSec = Math.round(Number(sVal) * 86400);
        const h = String(Math.floor(totalSec / 3600)).padStart(2, '0');
        const m = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
        return `${h}:${m}`;
      }

      // Tanggal & Waktu combined column: format to DD/MM/YYYY HH:mm
      if (lowerCol.includes('tanggal') && lowerCol.includes('waktu')) {
        const d = new Date(new Date(sVal).getTime() + 30000);
        if (!isNaN(d.getTime())) {
          const pad = (n) => String(n).padStart(2, '0');
          return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
        }
      }

      // E. Coli & Coliform micro indicators
      if ((lowerCol.includes('coli') || lowerCol.includes('coliform')) && (sVal === '0' || sVal.toLowerCase() === 'negatif')) {
        return 'Negatif';
      }

      // Tanggal column: format to DD/MM/YYYY with +30s drift compensation
      if (lowerCol.includes('tanggal')) {
        const d = new Date(new Date(sVal).getTime() + 30000);
        if (!isNaN(d.getTime())) {
          const pad = (n) => String(n).padStart(2, '0');
          return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
        }
      }

      // Waktu column or time values with 1899-12-30
      if (lowerCol.includes('waktu') || sVal.includes('1899-12-30')) {
        const timeMatch = sVal.match(/(\d{1,2}):(\d{2})/);
        if (timeMatch) {
          return `${timeMatch[1].padStart(2, '0')}:${timeMatch[2]}`;
        }
      }

      // Stamp column
      if (lowerCol === 'stamp' || lowerCol === 'stamp:' || lowerCol === 'stamp:+1') {
        const d = new Date(new Date(sVal).getTime() + 30000);
        if (!isNaN(d.getTime())) {
          const pad = (n) => String(n).padStart(2, '0');
          return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
        }
      }

      // Susut Goreng: format as percentage (e.g. -0.1240788688 -> -12.41%)
      if (lowerCol.includes('susut')) {
        const num = parseFloat(sVal.replace(',', '.'));
        if (!isNaN(num)) {
          return (num * 100).toFixed(2) + '%';
        }
      }

      // Kolom hitungan bulat tabel Packing & Inspect Traceability (ok_box, hold_box, bo_box, level bibir karton)
      if (
        lowerCol === 'ok_box' ||
        lowerCol === 'hold_box' ||
        lowerCol === 'bo_box' ||
        lowerCol.endsWith('_box') ||
        lowerCol.includes('bibir_karton')
      ) {
        const numBox = Number(sVal.replace(',', '.'));
        if (!isNaN(numBox)) {
          return String(Math.round(numBox));
        }
      }

      // Long float numbers: limit to 2 decimal places (or 3 decimals for pH & Conductivity)
      const num = parseFloat(sVal.replace(',', '.'));
      if (!isNaN(num) && sVal.includes('.') && sVal.split('.')[1].length > 2 && !sVal.includes('/')) {
        if (lowerCol.includes('ph') || lowerCol.includes('cond') || lowerCol.includes('conduct')) {
          return num.toFixed(3);
        }
        return num.toFixed(2);
      }

      return sVal;
    }

    function getProcessTitleByKey(procKey) {
      const tw = traceResult.value?.input?.tower || traceForm.tower || '1';
      if (procKey === 'packing') return 'Packing Tower ' + tw;
      if (procKey === 'dryer') return 'Dryer Tower ' + tw;
      if (procKey === 'evaporation') return 'Evaporation Tower ' + tw;
      if (procKey === 'extraction') return 'Extraction Tower ' + tw;
      if (procKey === 'roasting') return 'Roasting Probat';
      return '';
    }

    function getProcessColumnsByKey(procKey) {
      return traceResult.value?.[procKey]?.columns || [];
    }

    function getProcessRowsByKey(procKey) {
      return traceResult.value?.[procKey]?.raw_rows || [];
    }

    // Auto-init on mount and scroll reveal
    onMounted(async () => {
      loadAvailableYears();
      window.addEventListener('resize', updateExplorerSheetSlider);
      setTimeout(updateExplorerSheetSlider, 120);
      setTimeout(updateExplorerSheetSlider, 350);
      setTimeout(updateExplorerSheetSlider, 750);
      if (typeof window !== 'undefined' && window.ResizeObserver) {
        const ro = new ResizeObserver(() => {
          updateExplorerSheetSlider();
        });
        const track = document.getElementById('explorerTabTrack');
        if (track) ro.observe(track);
      }
      window.addEventListener('click', (e) => {
        const el = document.getElementById('pic-date-range-container');
        if (el && !el.contains(e.target)) {
          dateRangeDropdownOpen.value = false;
        }
        const userMenu = document.getElementById('user-profile-menu-container');
        if (userMenu && !userMenu.contains(e.target)) {
          userMenuOpen.value = false;
        }
      });
      // Scroll-adaptive listener for floating sidebar logo & header
      window.addEventListener('scroll', handleScrollHeader, { passive: true });
      document.addEventListener('scroll', handleScrollHeader, { passive: true });
      // Also listen on main content scroll
      const mainEl = document.querySelector('main');
      if (mainEl) mainEl.addEventListener('scroll', handleScrollHeader, { passive: true });
      handleScrollHeader();
      if ('IntersectionObserver' in window) {
        const topbar = document.querySelector('header');
        if (topbar) {
          const obs = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
              if (!entry.isIntersecting || entry.boundingClientRect.bottom <= 20) {
                isScrolledPastHeader.value = true;
              } else {
                isScrolledPastHeader.value = false;
              }
            });
          }, { threshold: [0, 0.1, 0.5, 1.0] });
          obs.observe(topbar);
        }
      }

      // Start Real-Time Rolling Odometer Clock (DOM-direct, zero root Vue re-render)
      updateClock(true);
      setInterval(() => updateClock(false), 1000);

      // Zero-lag smooth portal animation trigger after DOM paint settles
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          portalRevealed.value = true;
        });
      });
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && activeInspectModal.value) {
          closeInspectModal();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
          e.preventDefault();
          const searchInput = document.getElementById('batch-search-input');
          if (searchInput) {
            searchInput.focus();
            searchInput.select();
          }
        }
      });
      if (window.sjaAuth) {
        try { await window.sjaAuth.initAuth(); } catch (e) { console.warn(e); }
      }
      try {
        const savedUser = localStorage.getItem('sja_saved_username');
        if (savedUser) {
          loginForm.username = savedUser;
          rememberMe.value = true;
        }
      } catch {}
      nextTick(() => {
        if (!authIsLoggedIn.value && usernameInputRef.value) {
          usernameInputRef.value.focus();
        }
      });
      try {
        const r = await fetch('/api/health/db');
        const healthData = await r.json().catch(() => null);
        dbConnected.value = Boolean(r.ok && healthData && healthData.db === 'connected');
      } catch {
        dbConnected.value = false;
      }
      if (isAdmin.value) {
        refreshAllCounts();
        if (scannerModule.loadScannerCatalog) scannerModule.loadScannerCatalog();
        if (scannerModule.loadScannerResults) {
          scannerModule.loadScannerResults({ animate: activeTab.value === 'dashboard' });
        }
        if (scannerModule.initBentoAnimations) scannerModule.initBentoAnimations();
        checkActiveSyncStatus();
        loadTableEquipments(picSelectedTable.value || 'dryer_tower_1');
        loadPicTable(picSelectedTable.value || 'dryer_tower_1', picPage.value);
      }

      if (authIsLoggedIn.value) {
        fetchWorkOrdersFromDB().catch(e => console.warn('[WorkOrder] Mount fetch error:', e));
        if (!isAdmin.value && activeTab.value === 'pic') {
          refreshAllCounts();
          loadTableEquipments(picSelectedTable.value || 'dryer_tower_1');
          loadPicTable(picSelectedTable.value || 'dryer_tower_1', picPage.value);
        }
      }

      // Real-Time Global Audit Session Synchronization (Lintas Tab & Multi-Device)
      await syncActiveAuditSession();
      let _lastFocusRevalidateAt = 0;
      const revalidateOnReturn = () => {
        if (document.hidden) return;
        updateClock(true);
        const nowTs = Date.now();
        if (nowTs - _lastFocusRevalidateAt < 1500) return;
        _lastFocusRevalidateAt = nowTs;
        if (isAdmin.value && (activeTab.value === 'pipeline' || activeTab.value === 'report' || auditTimer.status === 'running')) {
          syncActiveAuditSession();
        }
        if (showNewSessionModal.value && draftSession.jenis === 'Backward' && batchVerifyState.data?.hasAnomalies) {
          verifyDraftBatchNow();
        }
        if (traceResult.value?.anomalies?.length > 0) {
          refreshActiveTraceAnomalies(activeTab.value === 'pipeline');
        }
        if (activeTab.value === 'dashboard' && (isAdmin.value || userDashboardArea.value) && scannerModule.loadScannerResults && !scannerModule.scanLoading?.value) {
          scannerModule.loadScannerResults({ silent: true });
        }
        if (authIsLoggedIn.value && syncAlertModule.fetchSyncFailures) {
          syncAlertModule.fetchSyncFailures();
        }
      };
      window.addEventListener('focus', revalidateOnReturn);
      document.addEventListener('visibilitychange', revalidateOnReturn);
      setInterval(() => {
        if (document.hidden || !isAdmin.value) return;
        if (activeTab.value === 'pipeline' || activeTab.value === 'report' || auditTimer.status === 'running') {
          syncActiveAuditSession();
        }
      }, 3000);
      setInterval(() => {
        if (document.hidden) return;
        const hasAnyRunningSession = auditTimer.status === 'running'
          || traceabilitySessions.some((s) => s.status === 'running' || s.timer?.status === 'running');
        if (!hasAnyRunningSession) return;
        const now = Date.now();

        // 1. Sinkronisasi auditTimer global jika sedang running
        if (auditTimer.status === 'running') {
          const activeBatch = traceForm.noBatch || activeSession.value?.noBatch;
          const activeVerif = activeSession.value?.verification || (extractBatchNum(auditVerification.value?.no_batch) === extractBatchNum(activeBatch) ? auditVerification.value : null);
          const activeDone = isVerificationConsensusComplete(activeVerif) && isFlowGateCompleted(activeSession.value);

          if (activeDone) {
            auditTimer.status = 'completed';
            auditTimer.endTime = auditTimer.endTime || new Date();
            if (activeVerif?.duration_seconds > 0) {
              auditTimer.elapsedSeconds = activeVerif.duration_seconds;
            }
          } else {
            if (auditTimer.startTime) {
              const t0 = new Date(auditTimer.startTime).getTime();
              if (!isNaN(t0)) {
                auditTimer.elapsedSeconds = Math.max(0, Math.floor((now - t0) / 1000));
              } else {
                auditTimer.elapsedSeconds++;
              }
            } else {
              auditTimer.elapsedSeconds++;
            }
          }
        }

        // 2. Sinkronisasi seluruh sesi Work Order secara independen dari timer masing-masing!
        // Menjamin timer tetap berjalan akurat dan terisolasi untuk setiap batch!
        traceabilitySessions.forEach(s => {
          const verif = s.verification || (extractBatchNum(auditVerification.value?.no_batch) === extractBatchNum(s.noBatch) ? auditVerification.value : null);
          const verifDone = isVerificationConsensusComplete(verif) && isFlowGateCompleted(s);

          if (verifDone) {
            if (s.status === 'running' || s.timer?.status === 'running') {
              s.status = 'completed';
              if (!s.timer) s.timer = {};
              s.timer.status = 'completed';
              s.timer.endTime = s.timer.endTime || new Date().toISOString();
              const dur = verif.duration_seconds || s.timer.elapsedSeconds || 1;
              s.timer.elapsedSeconds = dur;
              s.duration = formatElapsedDuration(dur);
              s.manualTotalWaktu = s.duration;
              if (activeSessionId.value === s.id) {
                auditTimer.status = 'completed';
                auditTimer.elapsedSeconds = dur;
                auditTimer.endTime = new Date();
              }

            }
            return;
          }

          const activeBatch = traceForm.noBatch || activeSession.value?.noBatch;
          const isMatchingActiveRunning = Boolean(auditTimer.status === 'running' && activeBatch && s.noBatch && extractBatchNum(activeBatch) === extractBatchNum(s.noBatch));

          if (s.status === 'running' || s.timer?.status === 'running' || isMatchingActiveRunning) {
            const sStart = s.timer?.startTime ? new Date(s.timer.startTime).getTime() : (isMatchingActiveRunning && auditTimer.startTime ? new Date(auditTimer.startTime).getTime() : null);
            if (!s.timer) s.timer = {};
            s.timer.status = 'running';
            s.status = 'running';
            if (sStart && !isNaN(sStart)) {
              s.timer.elapsedSeconds = Math.max(0, Math.floor((now - sStart) / 1000));
            } else if (activeSessionId.value === s.id || isMatchingActiveRunning) {
              s.timer.elapsedSeconds = auditTimer.elapsedSeconds;
            }
          }
        });
      }, 1000);

      // Auto-fetch fresh trace from database on mount if batch is specified AND audit is already started
      if (traceForm.noBatch && isAuditStarted.value) {
        doTrace(false);
      }

      const initialHash = activeTab.value === 'pic' ? 'data-explorer' : activeTab.value;
      try {
        history.replaceState({ tab: activeTab.value }, '', '#' + initialHash);
      } catch {}
      nextTick(() => {
        updateAllPills();
        if (activeTab.value === 'pipeline') {
          triggerChipAnimation();
        }
      });
      let resizeTimer = null;
      const onWindowResize = () => {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          requestAnimationFrame(updateAllPills);
        }, 100);
      };
      window.addEventListener('resize', onWindowResize, { passive: true });
      bindSidebarTransitionListeners();
    });

    function bindSidebarTransitionListeners() {
      const asideEl = document.querySelector('.app-sidebar');
      if (!asideEl || asideEl.dataset.transitionBound === '1') return;
      asideEl.dataset.transitionBound = '1';
      // Saat transisi mulai — kunci overflow agar konten ter-clip rapi
      asideEl.addEventListener('transitionstart', (e) => {
        if (e.propertyName === 'width') {
          asideEl.style.overflow = 'hidden';
        }
      });
      // Setelah transisi selesai — buka overflow agar tooltip bisa muncul keluar dan sinkronkan posisi pill
      asideEl.addEventListener('transitionend', (e) => {
        if (e.propertyName === 'width') {
          asideEl.style.overflow = '';
          updateAllPills();
        } else if (e.propertyName === 'max-height' || e.propertyName === 'padding-top' || e.propertyName === 'padding') {
          updateAllPills();
        }
      });
    }

    function syncPostLoginLayout({ triggerEntrance = false } = {}) {
      if (!authIsLoggedIn.value) return;
      bindSidebarTransitionListeners();
      updateAllPills();
      if (activeTab.value === 'dashboard') {
        if (scannerModule.initBentoAnimations) {
          scannerModule.initBentoAnimations();
        }
        if (triggerEntrance && scannerModule.scanData?.value && scannerModule.triggerDashboardEntranceAnimations) {
          scannerModule.triggerDashboardEntranceAnimations({ replayCascade: true });
        }
      } else if (activeTab.value === 'pic') {
        updateExplorerSheetSlider();
      }
    }

    function onPortalEnter() {
      if (!authIsLoggedIn.value) return;
      nextTick(() => {
        syncPostLoginLayout({ triggerEntrance: true });
        requestAnimationFrame(() => updateAllPills());
      });
    }

    function onPortalAfterEnter() {
      if (!authIsLoggedIn.value) return;
      syncPostLoginLayout({ triggerEntrance: false });
    }

    watch(traceResult, (newVal) => {
      if (newVal) {
        triggerCounters();
      }
    }, { immediate: true });

    watch(authIsLoggedIn, (val) => {
      if (val) {
        stopLoginTypewriter();
        loginPortalReady.value = false;
        document.documentElement.classList.add('logged-in');
        if (document.body) document.body.classList.add('logged-in');
        if (activeTab.value === 'users' && isAdmin.value) fetchUsers();
        else if (activeTab.value === 'backup' && isAdmin.value) fetchBackups();
        else if (activeTab.value === 'pic' && picTableRows.value.length === 0) {
          refreshAllCounts();
          loadTableEquipments(picSelectedTable.value || 'dryer_tower_1');
          loadPicTable(picSelectedTable.value || 'dryer_tower_1', picPage.value);
        }
        else if (!isTabAllowed(activeTab.value)) {
          activeTab.value = 'dashboard';
          try {
            localStorage.setItem('traceability_active_tab', 'dashboard');
            history.replaceState({ tab: 'dashboard' }, '', '#dashboard');
          } catch {}
        }
        fetchWorkOrdersFromDB().catch(() => {});
        if (isAdmin.value) {
          refreshAllCounts();
          if (scannerModule.setScanDivision) scannerModule.setScanDivision('all');
          if (scannerModule.loadScannerCatalog) scannerModule.loadScannerCatalog();
          if (scannerModule.loadScannerResults) scannerModule.loadScannerResults({ animate: activeTab.value === 'dashboard' });
          checkActiveSyncStatus();
        } else if (userDashboardArea.value) {
          if (scannerModule.setScanDivision) scannerModule.setScanDivision(userDashboardArea.value);
          if (scannerModule.loadScannerCatalog) scannerModule.loadScannerCatalog();
          if (scannerModule.loadScannerResults) scannerModule.loadScannerResults({ animate: activeTab.value === 'dashboard' });
          if (syncAlertModule.fetchSyncFailures) syncAlertModule.fetchSyncFailures();
        }
        nextTick(() => {
          syncPostLoginLayout({ triggerEntrance: false });
          setTimeout(() => syncPostLoginLayout({ triggerEntrance: false }), 120);
          setTimeout(() => syncPostLoginLayout({ triggerEntrance: false }), 420);
          setTimeout(() => syncPostLoginLayout({ triggerEntrance: false }), 920);
        });
      } else {
        if (isLoggingOut) return;
        document.documentElement.classList.remove('logged-in');
        if (document.body) document.body.classList.remove('logged-in');
        startLoginPortalEntrance();
      }
    }, { immediate: true });

    watch([authIsLoggedIn, authRole], ([loggedIn, role]) => {
      const r = String(role || '').toLowerCase();
      document.documentElement.removeAttribute('data-div-theme');
      if (loggedIn) {
        if (!isTabAllowed(activeTab.value)) {
          activeTab.value = 'dashboard';
          try {
            localStorage.setItem('traceability_active_tab', 'dashboard');
            history.replaceState({ tab: 'dashboard' }, '', '#dashboard');
          } catch {}
        }
        if (r === 'admin') {
          refreshAllCounts();
          if (scannerModule.setScanDivision) scannerModule.setScanDivision('all');
          if (scannerModule.loadScannerCatalog) scannerModule.loadScannerCatalog();
          if (scannerModule.loadScannerResults) scannerModule.loadScannerResults({ animate: activeTab.value === 'dashboard' });
        } else if (userDashboardArea.value) {
          if (scannerModule.setScanDivision) scannerModule.setScanDivision(userDashboardArea.value);
          if (scannerModule.loadScannerCatalog) scannerModule.loadScannerCatalog();
          if (scannerModule.loadScannerResults) scannerModule.loadScannerResults({ animate: activeTab.value === 'dashboard' });
        }
        nextTick(() => {
          if (scannerModule.initBentoAnimations) scannerModule.initBentoAnimations();
          syncPostLoginLayout({ triggerEntrance: false });
          setTimeout(() => {
            if (scannerModule.initBentoAnimations) scannerModule.initBentoAnimations();
            syncPostLoginLayout({ triggerEntrance: false });
          }, 160);
          setTimeout(() => {
            if (scannerModule.initBentoAnimations) scannerModule.initBentoAnimations();
          }, 480);
        });
      }
    }, { immediate: true });

    watch(selectedPic, (v) => { try { localStorage.setItem('traceability_selected_pic', v); } catch {} });
    watch(selectedTower, (v) => { try { localStorage.setItem('traceability_selected_tower', v); } catch {} });
    watch(picSelectedTable, (v) => { try { localStorage.setItem('traceability_selected_table', v); } catch {} });

    let isNavigatingFromHistory = false;

    watch(activeTab, (newTab) => {
      topbarHidden.value = false;
      lastScrollY = 0;
      if (!isTabAllowed(newTab)) {
        activeTab.value = 'dashboard';
        return;
      }
      if (newTab === 'users') {
        fetchUsers();
      } else if (newTab === 'backup') {
        fetchBackups();
      } else if (newTab === 'review' && traceForm.noBatch && !traceResult.value) {
        doTrace(false);
      }
      if (newTab === 'pic') {
        refreshAllCounts();
        if (!picTableRows.value.length) {
          loadTableEquipments(picSelectedTable.value || 'dryer_tower_1');
          loadPicTable(picSelectedTable.value || 'dryer_tower_1', picPage.value);
        }
        nextTick(() => {
          updateExplorerSheetSlider();
          setTimeout(updateExplorerSheetSlider, 60);
          setTimeout(updateExplorerSheetSlider, 180);
          setTimeout(updateExplorerSheetSlider, 400);
        });
      }
      try {
        localStorage.setItem('traceability_active_tab', newTab);
        const hashTag = newTab === 'pic' ? 'data-explorer' : newTab;
        if (window.location.hash !== '#' + hashTag) {
          if (!isNavigatingFromHistory) {
            history.pushState({ tab: newTab }, '', '#' + hashTag);
          } else {
            history.replaceState({ tab: newTab }, '', '#' + hashTag);
          }
        }
      } catch {}
      isNavigatingFromHistory = false;
    });

    // ── Browser History Navigation (Back / Forward Button Support) ──
    window.addEventListener('popstate', (e) => {
      // 1. Jika ada inspect modal yang sedang terbuka, tutup modal terlebih dahulu saat user menekan Back
      if (activeInspectModal.value) {
        closeInspectModal();
        return;
      }
      // 2. Baca target tab dari state history atau dari hash URL
      const hash = window.location.hash.replace('#', '').toLowerCase();
      let targetTab = e.state?.tab;
      if (!targetTab) {
        targetTab = (hash === 'data-explorer' || hash === 'explorer') ? 'pic' : (isTabAllowed(hash) ? hash : 'dashboard');
      }
      if (isTabAllowed(targetTab) && activeTab.value !== targetTab) {
        isNavigatingFromHistory = true;
        activeTab.value = targetTab;
      }
    });

    window.addEventListener('hashchange', () => {
      const hash = window.location.hash.replace('#', '').toLowerCase();
      const tab = hash === 'data-explorer' || hash === 'explorer' ? 'pic' : hash;
      if (isTabAllowed(tab) && activeTab.value !== tab) {
        isNavigatingFromHistory = true;
        activeTab.value = tab;
      }
    });

    const reviewSections = ref([]);
    const reviewDivisions = ref([]);
    const reviewSummary = ref(null);
    const flowReviewGate = ref(null);
    const reviewFocusRole = ref('');
    const reviewFocusUnit = ref('');

    async function fetchReviewStatusForBatch(batch, tahun, tower) {
      if (!authIsLoggedIn.value || !batch) return;
      try {
        const qs = new URLSearchParams({
          batch: String(batch),
          tahun: String(tahun || 2026),
          tower: String(tower || '1'),
        });
        const res = await fetch(`/api/review?${qs.toString()}`);
        if (!res.ok) return;
        const data = await res.json();
        reviewSummary.value = data.summary || null;
        reviewDivisions.value = Array.isArray(data.divisions) ? data.divisions : [];
        flowReviewGate.value = data.flowReviewGate || null;
        if (activeSession.value) activeSession.value.flowReviewGate = data.flowReviewGate || null;
        reviewSections.value = Array.isArray(data.sections) ? data.sections : [];
      } catch {}
    }

    function onDivisionWorkspaceUpdated(payload) {
      if (!payload) return;
      reviewSummary.value = payload.summary || null;
      if (Array.isArray(payload.divisions)) reviewDivisions.value = payload.divisions;
      if (payload.flowReviewGate !== undefined) {
        flowReviewGate.value = payload.flowReviewGate || null;
        if (activeSession.value) activeSession.value.flowReviewGate = payload.flowReviewGate || null;
      }
      reviewSections.value = Array.isArray(payload.sections) ? payload.sections : [];
    }

    function getReviewBlocksForFlow(flowNumber) {
      return (reviewSections.value || []).filter((s) => s.flowNumber === flowNumber);
    }

    function isClusterManagerApproved(clusterKey) {
      const blocks = (reviewSections.value || []).filter((s) => s.clusterKey === clusterKey);
      if (!blocks.length) return false;
      return blocks.every((s) => s.approvalEligible && s.status === 'verified');
    }

    function hasClusterPendingOrReturned(clusterKey) {
      const blocks = (reviewSections.value || []).filter((s) => s.clusterKey === clusterKey);
      return blocks.some((s) => ['submitted', 'returned', 'draft'].includes(s.status));
    }

    function getReviewDataLabel(st) {
      return ({
        available: 'Data tersedia',
        missing: 'Data tidak ditemukan',
        unmapped: 'Belum disahkan SOP',
        unmapped_with_data: 'Data ada (SOP belum sah)',
      })[st] || st;
    }

    function getReviewStatusLabel(st) {
      return ({
        draft: 'Belum diperiksa',
        missing: 'Menunggu data sumber',
        submitted: 'Menunggu persetujuan Manager',
        returned: 'Dikembalikan Manager',
        verified: '✓ Disetujui Manager',
        unmapped: 'Belum bisa disetujui',
      })[st] || st;
    }

    function getReviewPillClass(blk) {
      if (blk.status === 'verified') return 'bg-emerald-50 border-emerald-300 text-emerald-900';
      if (blk.status === 'submitted') return 'bg-amber-50 border-amber-300 text-amber-900';
      if (blk.status === 'returned') return 'bg-rose-50 border-rose-300 text-rose-900';
      return 'bg-white border-slate-300 text-slate-700';
    }

    function getFlowConsensusBadge(flowNumber) {
      const blocks = getReviewBlocksForFlow(flowNumber);
      if (!blocks.length) {
        return { text: 'Menunggu status pemeriksaan blok PIC', badgeClass: 'bg-slate-50 text-slate-600 border-slate-200' };
      }
      const eligible = blocks.filter((b) => b.approvalEligible);
      const verified = eligible.filter((b) => b.status === 'verified');
      const unmapped = blocks.filter((b) => !b.approvalEligible);
      if (eligible.length > 0 && verified.length === eligible.length && unmapped.length === 0) {
        return { text: `✓ ${verified.length}/${eligible.length} Blok PIC Disetujui Manager`, badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200' };
      }
      if (eligible.length === 0) {
        return { text: 'Belum dapat disetujui Manager (keterkaitan SOP belum disahkan)', badgeClass: 'bg-amber-50 text-amber-900 border-amber-200' };
      }
      return {
        text: `${verified.length}/${eligible.length} Blok Eligible Disetujui Manager${unmapped.length ? ` · ${unmapped.length} belum disahkan SOP` : ''}`,
        badgeClass: 'bg-slate-50 text-slate-700 border-slate-200',
      };
    }

    function openReviewForBlock(blk) {
      const divisions = ['produksi', 'qc', 'pa', 'fgw', 'rmw'];
      if (blk) {
        reviewFocusRole.value = blk.role || '';
        reviewFocusUnit.value = blk.id || '';
      } else {
        reviewFocusRole.value = divisions.includes(authRole.value) ? authRole.value : 'produksi';
        reviewFocusUnit.value = '';
      }
      activeTab.value = 'review';
      if (sidebarOpen.value) batchTraceMenuOpen.value = true;
      closeMobileSidebarIfNarrow();
      nextTick(updateAllPills);
      setTimeout(updateAllPills, 210);
    }

    async function jumpFromReviewToFlow({ batch, tahun, tower, clusterKey }) {
      const reqBatch = String(batch || '').trim().toUpperCase();
      const reqYear = tahun ? Number(tahun) : Number(traceForm.tahun || 2026);
      const reqTower = tower ? String(tower) : String(traceForm.tower || '1');
      const curInput = traceResult.value?.input;
      const curBatch = String(curInput?.noBatchFull || curInput?.rawNoBatch || '').trim().toUpperCase();
      const alreadyLoaded = Boolean(
        reqBatch &&
        traceResult.value &&
        (curBatch === reqBatch || extractBatchNum(curBatch) === extractBatchNum(reqBatch)) &&
        Number(curInput?.tahun) === reqYear &&
        String(curInput?.tower) === reqTower
      );

      activeTab.value = 'pipeline';
      closeMobileSidebarIfNarrow();
      if (clusterKey) {
        selectCluster(clusterKey);
      }

      if (batch && !alreadyLoaded) {
        traceForm.noBatch = batch;
        if (tahun) traceForm.tahun = reqYear;
        if (tower) traceForm.tower = reqTower;
        await doTrace(false);
        if (clusterKey) selectCluster(clusterKey);
      } else {
        nextTick(() => {
          if (typeof updateFlowStagePill === 'function') updateFlowStagePill();
        });
      }
    }

    return {
      ...forwardModule,
      ingestionTab,
      ingestionStep,
      ingestionConfirmed,
      ingestionSubmitting,
      liveSyncScope,
      liveSyncTarget,
      liveSyncScopeHint,
      tablesByScope,
      onLiveSyncScopeChange,
      sheetSyncMode,
      sheetTower,
      sheetDivision,
      sheetSinglePic,
      sheetSingleTower,
      sheetSingleTable,
      sheetSingleAvailablePics,
      sheetSingleAvailableTables,
      manualPic,
      manualTableKey,
      manualTower,
      manualColumns,
      manualColumnsLoading,
      manualFormValues,
      manualAvailablePics,
      manualFilteredTables,
      onSheetSingleTowerChange,
      onSheetSinglePicChange,
      previewSummary,
      previewChangeFilter,
      filteredPreviewRows,
      previewColumns,
      previewRows,
      previewTargetInfo,
      lastIngestionSuccess,
      setIngestionTab,
      downloadTemplate,
      goToInspectPreview,
      changeUploadTargetTable,
      goToSheetPreview,
      goToManualPreview,
      executeConfirmedIngestion,
      resetIngestion,
      onManualPicChange,
      onManualTableChange,
      onManualTowerChange,
      counterOutputKg,
      counterBox,
      counterYield,
      triggerCounters,
      tableFilterQuery,
      picFilteredTablesSearched,
      getColumnInputType,
      formatFieldLabel,
      selectedClusterKey,
      clusterConfigList,
      clusterDataStore,
      activeCluster,
      selectCluster,
      previewDrawerOpen,
      previewTableData,
      openTablePreview,
      closeTablePreview,
      openProdTables,
      openQcTables,
      openPaTables,
      openCipChecklists,
      showReportCipTable,
      cipChecklistFilter,
      toggleFlowCipChecklist,
      setCipChecklistFilter,
      filteredCipItems,
      toggleFlowProdTable,
      toggleFlowQcTable,
      toggleFlowPaTable,
      activeInspectModal,
      inspectSearchInput,
      inspectSearchQuery,
      inspectSearchOpen,
      inspectCipFilter,
      openInspectCip,
      openInspectEmp,
      openInspectAbe,
      openInspectScada,
      openInspectProd,
      openInspectQc,
      openInspectQcChecklist,
      inspectQcMode,
      filteredInspectQcItems,
      filteredInspectQcRawRows,
      openInspectPa,
      openInspectFromReview,
      openInspectFromReviewItem,
      switchInspectSourceTab,
      closeInspectModal,
      filteredInspectCipItems,
      filteredInspectEmpItems,
      filteredInspectAbeItems,
      filteredInspectTableRows,
      visibleInspectColumns,
      visibleInspectQcRawColumns,
      inspectTableAverages,
      shouldShowInspectAverages,
      inspectCalcMode,
      inspectCalculations,
      inspectActiveRowIndex,
      inspectActiveColKey,
      inspectActiveCellCoord,
      inspectActiveCellValue,
      selectInspectCell,
      inspectSheetLink,
      explorerCalcMode,
      explorerCalculations,
      getCalcModeLabel,
      picTableAverages,
      cleanSectionTitle,
      getProdRole,
      getProdTheme,
      getQcRole,
      formatMetricVal,
      splitFieldItems,
      isMissingVal,
      openRawTables,
      flowRawDataCache,
      flowRawLoading,
      toggleFlowRawTable,
      getFlowColumns,
      getFlowRows,
      sidebarOpen,
      topbarHidden,
      sidebarAnimating,
      isScrolledPastHeader,
      updateSlidingPill,
      updateMiniRailPill,
      updateSubmenuPill,
      updateFlowStagePill,
      updateAllPills,
      onPortalEnter,
      onPortalAfterEnter,
      picSelectedTable,
      picTableSheetUrl,
      picTableColumns,
      picTableRows,
      picTableLoading,
      picTableError,
      picSearchQuery,
      searchDropdownOpen,
      filteredTableEquipments,
      selectSearchSuggestion,
      toggleSearchDropdown,
      onSearchInput,
      onSearchFocus,
      onSearchBlur,
      picFilterYear,
      picFilterMonth,
      picFilterDate,
      picFilterStartDate,
      picFilterEndDate,
      dateRangeDropdownOpen,
      rangeCalendarYear,
      rangeCalendarMonth,
      rangeMonthYearLabel,
      prevRangeMonth,
      nextRangeMonth,
      picDateRangeDisplay,
      rangeCalendarDays,
      selectRangeDay,
      applyRangePreset,
      clearDateRange,
      picFilterBean,
      tableEquipments,
      tableEquipmentCol,
      loadTableEquipments,
      beanOptions,
      isRoastingTable,
      isCipTable,
      picSearchPlaceholder,
      activeDateCol,
      resetPicFilters,
      picPage,
      picLimit,
      picTotalRows,
      picTotalPages,
      pageJumpInput,
      goToPicPage,
      jumpToPicPage,
      picFilteredTables,
      getPicTablesCount,
      getTableLabelByKey,
      getTableSheetNameByKey,
      loadPicTable,
      searchPicTable,
      changePicTable,
      picTableSwitching,
      activeCellCoord,
      activeCellValue,
      activeRowIndex,
      activeColKey,
      getSpreadsheetColLetter,
      columnWidths,
      startColumnResize,
      resetColumnWidth,
      tableZoomLevel,
      setTableZoom,
      openAllSheetsModal,
      updateExplorerSheetSlider,
      scrollSheetTabs,
      selectActiveCell,
      autoSelectFirstPicTable,
      selectFirstSearchedProcess,
      activeTab,
      chipAnimKey,
      isChipAnimating,
      triggerChipAnimation,
      selectPipelineTab,
      tracing,
      traceError,
      rescanningBlockedBatch,
      rescanBlockedBatch,
      traceResult,
      dbConnected,
      today,
      traceForm,
      availableYears,
      expectedFormattedBatch,
      applyBatchFormatting,
      onTowerDropdownChange,
      onTahunDropdownChange,
      setTower,
      headerNamaProduk,
      headerTanggalProduksi,
      headerBestBefore,
      headerPin,
      headerNomorBox,
      headerOutputKg,
      headerOutputBox,
      headerIsFgwShipped,
      headerFgwSisaBox,
      headerFgwReworkBox,
      headerIsHoldOutput,
      headerIsBoOutput,
      headerIsPartialBo,
      headerIsTrialBatch,
      headerHoldBox,
      headerBoBox,
      headerYieldVal,
      headerRasioVal,
      flowSections,
      tables,
      totalDatabaseRecords,
      getItemValue,
      getPaChecklistRows,
      getSheetRowUrl,
      clearTable,
      clearAllTables,
      goToBackupPage,
      isClearingAll,
      deleteTableRow,
      doTrace,
      loadPresetAudit,
      printForm,
      downloadFormMenuOpen,
      downloadFormLoading,
      isFormDataLoading,
      isFormExportReady,
      formExportNotReadyReason,
      toggleDownloadFormMenu,
      downloadFormAs,
      refreshAllCounts,
      isSyncingActiveTable,
      autoSyncEnabled,
      autoSyncCountdown,
      syncStatusMessage,
      syncProgress,
      isCancellingSync,
      cancelActiveSync,
      displaySyncPercent,
      refreshAndSyncActiveTable,
      refreshActiveTableData,
      toggleAutoSync,
      isParamKritis,
      getParamTablesForKey,
      openInspectParamTable,
      getProcessKey,
      getProcessTitle,
      getProcessColumns,
      getProcessRows,
      getProcessTitleByKey,
      getProcessColumnsByKey,
      getProcessRowsByKey,
      formatParamCell,
      formatColHeader,
      picList,
      miniBatchList,
      miniPicList,
      towerOptions,
      selectedPic,
      selectedTower,
      dataExplorerMenuOpen,
      batchTraceMenuOpen,
      settingsMenuOpen,
      toggleBatchTraceMenu,
      selectBatchPipeline,
      selectBatchReport,
      selectBatchTabFromMiniRail,
      selectPicFromSidebar,
      toggleDataExplorerMenu,
      toggleSettingsMenu,
      selectSettingItem,
      changePic,
      changeTower,
      inspectState,
      importState,
      filteredTables,
      triggerFileInput,
      openUploadPortal,
      onFileSelected,
      onDropFile,
      inspectFile,
      resetAutoInspect,
      executeAutoImport,
      missingDataSummary,
      showMissingDataModal,
      pushPermission,
      pushNotifSent,
      triggerPushNotification,
      requestBrowserPushNotification,
      auditSession,
      auditTimer,
      showAuditDetails,
      formatStopwatch,
      formatElapsedDuration,
      auditSessionWaktuStart,
      auditSessionWaktuEnd,
      auditSessionTotalWaktu,
      startTraceabilityAudit,
      stopTraceabilityAudit,
      resetTraceabilityAudit,
      isAuditStarted,
      isAuditRunning,
      auditVerification,
      isVerificationModalOpen,
      verifSubmitting,
      verifForm,
      openVerificationModal,
      closeVerificationModal,
      submitVerification,
      submitVerificationDraft,
      submitVerificationFinal,
      submitAdminCorrection,
      onManualPicsSaved,
      unverifyPa,
      unverifyProduksi,
      unverifyQc,
      isVerificationConsensusComplete,
      resetAuditVerification,
      // Work Order Multi-Session Exports
      traceabilitySessions,
      activeSessionId,
      activeSession,
      sessionStats,
      showNewSessionModal,
      newSessionStep,
      newSessionMode,
      draftSession,
      hasDraftYear,
      hasDraftTower,
      canSearchDraftBatch,
      draftPrefix,
      draftYearSuffix,
      draftFormattedBatch,
      batchVerifyState,
      canMarkAnomalyValid,
      markBatchAnomalyValid,
      suggestedBatches,
      loadingSuggestedBatches,
      canSaveDraftSession,
      duplicateDraftSession,
      normalizeDraftBatchNumber,
      onDraftBatchInput,
      selectSuggestedBatch,
      formatIndoDate,
      openCreateSessionModal,
      openEditSessionModal,
      loadPresetIntoDraft,
      saveDraftSession,
      openSession,
      backToWorkOrderList,
      deleteSession,
      loadPresetWorkOrder,
      reportViewMode,
      openSessionReport,
      openSessionPipeline,
      navigateToPipeline,
      navigateToReport,
      isSessionRunning,
      isSessionCompleted,
      getSessionRunningTimer,
      getSessionDurationText,
      resetSessionWorkOrder,

      // Authentication & Role-Based Access Control
      authRole,
      authUser,
      authIsLoggedIn,
      isAdmin,
      userDashboardArea,
      isProduksi,
      isPa,
      isQc,
      isViewer,
      portalRevealed,
      loginModalOpen,
      userMenuOpen,
      loginForm,
      loginLoading,
      loginError,
      loginState,
      loginPortalReady,
      loginTypedSubheading,
      loginTypeDone,
      showPassword,
      showModalPassword,
      usernameInputRef,
      modalUsernameRef,
      rememberMe,
      showDemoTraceModal,
      toggleDemoTraceModal,
      handleForgotPassword,
      openLoginModal,
      fillQuickAccount,
      submitLogin,
      enterAsGuest,
      logoutAuth,
      isAuditLogModalOpen,
      auditLogs,
      auditLogsLoading,
      formatLogTime,
      fetchAuditLogs,
      openAuditLogModal,
      closeAuditLogModal,
      isBackupModalOpen,
      backupList,
      backupHasRecent,
      backupLoading,
      backupCreating,
      backupMessage,
      backupError,
      fetchBackups,
      openBackupModal,
      closeBackupModal,
      createManualBackup,
      downloadBackupFile,
      restoreTarget,
      restoreConfirmText,
      restoreInProgress,
      requestRestoreFromList,
      triggerRestoreUpload,
      onRestoreFileSelected,
      cancelRestore,
      executeRestore,
      isUsersModalOpen,
      usersTab,
      usersList,
      usersLoading,
      userCreateLoading,
      userFormShowPass,
      userMsg,
      userErr,
      userForm,
      usersSearch,
      usersStatusFilter,
      usersRoleFilter,
      usersRoleTabs,
      filteredUsersList,
      groupedUsersList,
      assignRowId,
      resetPassUser,
      resetPassValue,
      resetPassShow,
      resetPassLoading,
      deleteConfirmUser,
      deleteLoading,
      getUserInitials,
      getUserAvatarClass,
      getUserSolidAvatarClass,
      getRoleBadgeClass,
      getRoleDisplayName,
      toggleAssignRow,
      openUsersModal,
      closeUsersModal,
      fetchUsers,
      generateReadablePassphrase,
      openResetPasswordRow,
      cancelResetPasswordRow,
      generateResetPassphrase,
      submitResetPassword,
      requestDeleteUser,
      confirmDeleteUserAccount,
      submitCreateUser,
      assignUser,
      toggleUserActive,
      accessMatrixRoles,
      accessModuleMatrix,
      accessDivisionMatrix,
      matrixHighlightRole,
      matrixHighlightLevel,
      getUserAccessSummary,
      countUsersByRole,
      formatUsersByRole,
      focusAccountMatrix,
      isMatrixColHighlighted,
      getMatrixBadgeClass,
      reviewSections,
      reviewDivisions,
      reviewSummary,
      flowReviewGate,
      reviewFocusRole,
      reviewFocusUnit,
      fetchReviewStatusForBatch,
      onDivisionWorkspaceUpdated,
      getReviewBlocksForFlow,
      isClusterManagerApproved,
      hasClusterPendingOrReturned,
      getReviewDataLabel,
      getReviewStatusLabel,
      getReviewPillClass,
      getFlowConsensusBadge,
      openReviewForBlock,
      jumpFromReviewToFlow,
      copiedToast,
      copyToClipboard,
      currentTimeStr,
      currentDateStr,
      currentShift,
      clockSlots,
      ...scannerModule,
      ...syncAlertModule,
    };
  },
}).mount('#app');

// ── GPU Layer Performance Cleanup for Staggered Slide-up Animations ──
document.addEventListener('animationend', (e) => {
  if (e.target && e.target.classList && (e.target.classList.contains('slide-up-box') || e.target.classList.contains('slide-up-item'))) {
    e.target.style.willChange = 'auto';
  }
}, { passive: true });
