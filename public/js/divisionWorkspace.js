window.DivisionWorkspace = {
  template: '#division-workspace-template',
  props: ['actor', 'sessions', 'activeSessionId', 'activeSession', 'activeBatch', 'activeTahun', 'activeTower', 'focusRole', 'focusUnit', 'auditVerification', 'verifForm', 'verifSubmitting', 'packingOperator', 'clusterData'],
  emits: ['logout', 'open-trace', 'open-report', 'select-session', 'updated', 'verif-draft', 'verif-final', 'verif-unverify-pa', 'verif-unverify-produksi', 'verif-unverify-qc', 'verif-admin-correct', 'manual-pics-saved', 'inspect-block', 'inspect-item'],
  data() {
    const divisions = ['produksi', 'qc', 'pa', 'fgw', 'rmw'];
    const canSwitch = this.actor?.role === 'admin' || this.actor?.job_level === 'manager';
    const initialDept = canSwitch
      ? (divisions.includes(this.focusRole) ? this.focusRole : 'produksi')
      : (divisions.includes(this.actor?.role) ? this.actor.role : 'produksi');
    return {
      depts: [
        { key: 'produksi', label: 'Produksi' },
        { key: 'qc', label: 'QC' },
        { key: 'pa', label: 'PA' },
        { key: 'fgw', label: 'FGW' },
        { key: 'rmw', label: 'RMW' },
      ],
      selectedDept: initialDept,
      form: {
        batch: this.activeBatch || '',
        tahun: this.activeTahun || 2026,
        tower: this.activeTower || '1',
      },
      sections: [],
      divisions: [],
      summary: null,
      loaded: null,
      busy: false,
      busyBlockId: null,
      busyDivisionRole: null,
      savingPicBlockId: null,
      manualPicDraft: {},
      lastSyncedPicCtx: '',
      lastServerManualPics: {},
      blockPicFields: {
        flow1_fgw: [{ key: 'flow1_fgw', label: 'PIC FGW (Distribusi)' }],
        flow2_qc: [{ key: 'flow2_qc_mikro', label: 'PIC QC (Mikrobiologi Packing)' }],
        flow2_pa: [
          { key: 'flow2_pa_cop', label: 'PIC Prod & PA (COP Packing)' },
          { key: 'flow2_pa_emp_int', label: 'PIC Prod & PA (EMP Internal)' },
          { key: 'flow2_pa_emp_ext', label: 'PIC Prod & PA (EMP Eksternal)' },
          { key: 'flow2_pa_abe', label: 'PIC Prod & PA (ABE Packing)' },
        ],
        flow3_pa: [{ key: 'flow3_pa', label: 'PIC PA (CIP Tank Rework)' }],
        flow4_pa: [{ key: 'flow4_pa', label: 'PIC PA (CIP Spray Dryer)' }],
        flow5_pa: [
          { key: 'flow5_pa_evap', label: 'PIC PA (CIP Evaporator)' },
          { key: 'flow5_pa_ft', label: 'PIC PA (CIP Final Tank)' },
        ],
        flow6_pa: [{ key: 'flow6_pa', label: 'PIC PA (CIP Ekstraktor)' }],
        flow7_pa: [{ key: 'flow7_pa', label: 'PIC PA (Water Process WTP)' }],
        flow8_qc: [{ key: 'flow8_qc', label: 'PIC QC (Roasting)' }],
        flow9_produksi: [{ key: 'flow9_upbm', label: 'Operator / PIC UPBM' }],
        flow11_rmw: [{ key: 'flow11_rmw', label: 'PIC RMW (Incoming Bahan)' }],
        flow11_qc: [{ key: 'flow11_qc', label: 'PIC QC (Incoming Bahan)' }],
        flow12_fgw: [
          { key: 'flow12_fgw_karton', label: 'PIC FGW (Incoming Karton)' },
          { key: 'flow12_fgw_plastik', label: 'PIC GBJ / FGW (Incoming Plastik)' },
        ],
        flow12_qc: [
          { key: 'flow12_qc_karton', label: 'PIC QC (Incoming Karton)' },
          { key: 'flow12_qc_plastik', label: 'PIC QC (Incoming Plastik)' },
        ],
      },
      message: '',
      reasons: {},
      confirm: {},
      divisionReason: '',
      showReturnBox: false,
      dataLabels: {
        available: 'Data tersedia',
        missing: 'Data tidak ditemukan',
        unmapped: 'Belum disahkan SOP',
        unmapped_with_data: 'Data ada (SOP belum sah)',
      },
      reviewLabels: {
        draft: 'Belum diperiksa',
        missing: 'Menunggu data sumber',
        submitted: 'Menunggu persetujuan Manager',
        returned: 'Dikembalikan untuk diperbaiki',
        verified: '✓ Disetujui Manager',
        unmapped: 'Belum dapat disetujui',
      },
    };
  },
  computed: {
    canSwitchAllDepts() {
      return this.isAdmin || this.isManager;
    },
    filteredBlocks() {
      const activeRole = this.canSwitchAllDepts ? this.selectedDept : (this.actor?.role || this.selectedDept);
      return this.sections.filter((s) => s.role === activeRole);
    },
    isManager() {
      return this.actor?.job_level === 'manager';
    },
    isPa() {
      return this.actor?.role === 'pa';
    },
    isProduksi() {
      return this.actor?.role === 'produksi';
    },
    isQc() {
      return this.actor?.role === 'qc';
    },
    canEditPa() {
      return this.isPa && !this.isManager;
    },
    canEditProduksi() {
      return this.isProduksi && !this.isManager;
    },
    canEditQc() {
      return this.isQc && !this.isManager;
    },
    isAdmin() {
      return this.actor?.role === 'admin';
    },
    activeDeptStatus() {
      const activeRole = this.canSwitchAllDepts ? this.selectedDept : (this.actor?.role || this.selectedDept);
      return this.divisions.find((d) => d.role === activeRole) || null;
    },
    activeDivisionsWithData() {
      return this.divisions.filter((d) => d.totalAvailable > 0);
    },
  },
  watch: {
    focusRole(val) {
      if (this.canSwitchAllDepts && val && this.depts.some((d) => d.key === val)) this.selectedDept = val;
    },
    activeBatch() {
      this.syncFromProps();
    },
    activeTahun() {
      this.syncFromProps();
    },
    activeTower() {
      this.syncFromProps();
    },
    activeSessionId() {
      this.syncFromProps();
    },
    'auditVerification.status_pa'() {
      if (this.loaded && !this.busy) this.load({ ...this.loaded }, { silent: true }).catch(() => {});
    },
    'auditVerification.status_produksi'() {
      if (this.loaded && !this.busy) this.load({ ...this.loaded }, { silent: true }).catch(() => {});
    },
    'auditVerification.status_qc'() {
      if (this.loaded && !this.busy) this.load({ ...this.loaded }, { silent: true }).catch(() => {});
    },
    auditVerification: {
      immediate: true,
      handler() {
        this.syncManualPicsFromVerification();
      },
    },
  },
  mounted() {
    this.syncFromProps();
  },
  methods: {
    syncFromProps() {
      const nextBatch = (this.activeBatch || '').trim();
      const nextTahun = this.activeTahun || 2026;
      const nextTower = String(this.activeTower || '1');
      if (!nextBatch) {
        this.form.batch = '';
        this.sections = [];
        this.summary = null;
        this.loaded = null;
        return;
      }
      const changed = !this.loaded
        || this.loaded.batch !== nextBatch
        || String(this.loaded.tahun) !== String(nextTahun)
        || String(this.loaded.tower) !== nextTower;
      this.form.batch = nextBatch;
      this.form.tahun = nextTahun;
      this.form.tower = nextTower;
      if (changed) this.search();
    },
    onSelectSession(sessionId) {
      if (!sessionId || sessionId === this.activeSessionId) return;
      this.$emit('select-session', sessionId);
    },
    deptBadgeClass(role) {
      if (role === 'produksi') return 'bg-emerald-100 text-emerald-950 border-emerald-300';
      if (role === 'qc') return 'bg-amber-100 text-amber-950 border-amber-300';
      if (role === 'pa') return 'bg-blue-100 text-blue-950 border-blue-300';
      if (role === 'fgw') return 'bg-[#F3E8DF] text-[#3E2412] border-[#D6B8A3]';
      if (role === 'rmw') return 'bg-violet-100 text-violet-950 border-violet-300';
      if (role === 'admin') return 'bg-slate-900 text-white border-slate-900';
      return 'bg-slate-100 text-slate-700 border-slate-200';
    },
    deptDotClass(role) {
      if (role === 'produksi') return 'bg-emerald-600';
      if (role === 'qc') return 'bg-amber-600';
      if (role === 'pa') return 'bg-blue-600';
      if (role === 'fgw') return 'bg-[#5C3A21]';
      if (role === 'rmw') return 'bg-violet-600';
      return 'bg-[#0f625c]';
    },
    deptStatusFor(role) {
      return this.divisions.find((d) => d.role === role) || null;
    },
    isSameSubmitterManager(s) {
      return (
        this.isManager &&
        s.status === 'submitted' &&
        Number(s.submitted_by) === Number(this.actor?.id)
      );
    },
    isPaCipBlock(id) {
      return ['flow3_pa', 'flow4_pa', 'flow5_pa', 'flow6_pa'].includes(id);
    },
    getBlockPicFields(blockId) {
      return this.blockPicFields[blockId] || [];
    },
    canEditBlockPic(block) {
      if (!block) return false;
      if (this.isAdmin) return true;
      if (this.isManager) return false;
      return this.actor?.role === block.role;
    },
    syncManualPicsFromVerification(forceReset = false) {
      const ctxKey = `${this.activeBatch || ''}|${this.activeTahun || ''}|${this.activeTower || ''}`;
      const isNewContext = ctxKey !== this.lastSyncedPicCtx;
      const raw = this.auditVerification?.manual_pics;
      let parsed = {};
      if (raw && typeof raw === 'object') parsed = { ...raw };
      else if (typeof raw === 'string' && raw.trim()) {
        try { parsed = JSON.parse(raw); } catch { parsed = {}; }
      }

      const nextDraft = {};
      const nextServer = {};
      Object.values(this.blockPicFields).flat().forEach((f) => {
        const serverVal = parsed[f.key] || '';
        nextServer[f.key] = serverVal;
        const prevServerVal = this.lastServerManualPics[f.key] || '';
        const currentDraftVal = this.manualPicDraft[f.key];
        const isDirty = !isNewContext && !forceReset && currentDraftVal !== undefined && currentDraftVal !== prevServerVal;
        nextDraft[f.key] = isDirty ? currentDraftVal : serverVal;
      });

      this.lastSyncedPicCtx = ctxKey;
      this.lastServerManualPics = nextServer;
      this.manualPicDraft = nextDraft;
    },
    async saveBlockPics(block) {
      if (!block || !this.loaded || this.savingPicBlockId) return;
      const fields = this.getBlockPicFields(block.id);
      if (!fields.length) return;
      const pics = {};
      fields.forEach((f) => { pics[f.key] = String(this.manualPicDraft[f.key] || '').trim(); });
      this.savingPicBlockId = block.id;
      this.message = '';
      try {
        const headers = { 'Content-Type': 'application/json', ...(window.sjaAuth?.getAuthHeaders ? window.sjaAuth.getAuthHeaders() : {}) };
        const res = await this.request('/api/trace/verify/pics', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            no_batch: this.loaded.batch,
            tahun: this.loaded.tahun,
            tower: this.loaded.tower,
            pics,
          }),
        });
        Object.keys(pics).forEach((k) => {
          this.lastServerManualPics[k] = pics[k];
          this.manualPicDraft[k] = pics[k];
        });
        this.$emit('manual-pics-saved', res);
        this.message = `Data PIC manual (${block.flowTitle}) berhasil disimpan dan disinkronkan ke Form F/QC/01.030.`;
      } catch (e) {
        this.message = e.message || 'Gagal menyimpan data PIC manual.';
      } finally {
        this.savingPicBlockId = null;
      }
    },
    dataBadgeClass(st) {
      if (st === 'available') return 'bg-emerald-50 text-emerald-800';
      if (st === 'unmapped_with_data') return 'bg-amber-50 text-amber-800';
      return 'bg-slate-100 text-slate-600';
    },
    reviewBadgeClass(st) {
      if (st === 'verified') return 'bg-emerald-100 text-emerald-900';
      if (st === 'submitted') return 'bg-amber-100 text-amber-900';
      if (st === 'returned') return 'bg-rose-100 text-rose-800';
      return 'bg-slate-100 text-slate-600';
    },
    async request(url, options) {
      const response = await fetch(url, { ...options, cache: 'no-store' });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || body.message || 'Permintaan gagal.');
      return body;
    },
    async load(ctx, { silent = false } = {}) {
      if (!silent) {
        this.sections = [];
        this.divisions = [];
        this.summary = null;
        this.loaded = null;
        this.confirm = {};
        this.reasons = {};
        this.divisionReason = '';
        this.showReturnBox = false;
      }
      const result = await this.request('/api/review?' + new URLSearchParams(ctx));
      this.loaded = { ...ctx };
      this.summary = result.summary || null;
      this.divisions = Array.isArray(result.divisions) ? result.divisions : [];
      this.sections = result.sections || [];
      this.$emit('updated', {
        context: result.context,
        summary: result.summary,
        divisions: this.divisions,
        flowReviewGate: result.flowReviewGate || null,
        sections: result.sections,
      });
    },
    async search() {
      if (this.busy || !this.form.batch) return;
      const sameCtx = Boolean(
        this.loaded
        && this.loaded.batch === this.form.batch
        && String(this.loaded.tahun) === String(this.form.tahun)
        && String(this.loaded.tower) === String(this.form.tower)
      );
      this.message = '';
      this.busy = true;
      try {
        await this.load({ ...this.form }, { silent: sameCtx });
      } catch (e) {
        this.message = e.message;
      } finally {
        this.busy = false;
      }
    },
    async act(s, action) {
      if (this.busy || this.busyBlockId || !this.loaded || !s.actions?.includes(action)) return;
      const ctx = { ...this.loaded };
      this.busyBlockId = s.id;
      this.message = '';
      try {
        await this.request('/api/review/' + encodeURIComponent(s.id), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...ctx, action, revision: s.revision, reason: this.reasons[s.id] }),
        });
        delete this.confirm[s.id];
        delete this.reasons[s.id];
        await this.load(ctx, { silent: true });
        this.message = action === 'submit'
          ? 'Pemeriksaan tahap pertama berhasil diajukan ke Manager.'
          : action === 'approve'
            ? 'Blok berhasil disetujui Manager.'
            : 'Blok berhasil dikembalikan ke Staff/SPV.';
      } catch (e) {
        this.message = e.message + ' Status terbaru dimuat ulang.';
        try { await this.load(ctx, { silent: true }); } catch {}
      } finally {
        this.busyBlockId = null;
      }
    },
    async decideDivision(action, targetRole) {
      if (this.busy || this.busyBlockId || this.busyDivisionRole || !this.loaded || !this.isManager) return;
      if (action === 'return' && !this.divisionReason.trim()) return;
      const role = targetRole || this.selectedDept || this.actor?.role;
      const ctx = { ...this.loaded };
      const revisions = {};
      this.sections.forEach((s) => {
        if (s.role === role && s.status === 'submitted' && s.revision) revisions[s.id] = s.revision;
      });
      this.busyDivisionRole = role;
      this.message = '';
      try {
        await this.request('/api/review/division', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...ctx, role, action, revisions, reason: this.divisionReason.trim() }),
        });
        this.divisionReason = '';
        this.showReturnBox = false;
        await this.load(ctx, { silent: true });
        const label = (this.depts.find((d) => d.key === role)?.label || role || '').toUpperCase();
        this.message = action === 'approve'
          ? `Checklist Divisi ${label} berhasil disetujui Manager.`
          : `Checklist Divisi ${label} dikembalikan ke Staff/SPV untuk diperbaiki.`;
      } catch (e) {
        this.message = e.message;
        try { await this.load(ctx, { silent: true }); } catch {}
      } finally {
        this.busyDivisionRole = null;
      }
    },
    getBlockInspectButtons(section) {
      if (typeof window !== 'undefined' && typeof window.buildReviewInspectButtons === 'function') {
        return window.buildReviewInspectButtons(this.clusterData, section);
      }
      return [];
    },
    openInFullTrace(clusterKey) {
      if (!this.loaded) return;
      this.$emit('open-trace', {
        batch: this.loaded.batch,
        tahun: this.loaded.tahun,
        tower: this.loaded.tower,
        clusterKey,
      });
    },
  },
};
