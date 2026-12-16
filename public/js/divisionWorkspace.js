window.DivisionWorkspace = {
  template: '#division-workspace-template',
  props: ['actor', 'sessions', 'activeSessionId', 'activeSession', 'activeBatch', 'activeTahun', 'activeTower', 'focusRole', 'focusUnit', 'auditVerification', 'verifForm', 'verifSubmitting', 'packingOperator'],
  emits: ['logout', 'open-trace', 'open-report', 'select-session', 'updated', 'verif-draft', 'verif-final', 'verif-unverify-pa', 'verif-unverify-produksi', 'verif-unverify-qc', 'verif-admin-correct'],
  data() {
    const divisions = ['produksi', 'qc', 'pa', 'fgw', 'rmw'];
    const isAdminActor = this.actor?.role === 'admin';
    const initialDept = isAdminActor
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
    filteredBlocks() {
      const activeRole = this.isAdmin ? this.selectedDept : (this.actor?.role || this.selectedDept);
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
      const activeRole = this.isAdmin ? this.selectedDept : (this.actor?.role || this.selectedDept);
      return this.divisions.find((d) => d.role === activeRole) || null;
    },
    activeDivisionsWithData() {
      return this.divisions.filter((d) => d.totalAvailable > 0);
    },
  },
  watch: {
    focusRole(val) {
      if (this.isAdmin && val && this.depts.some((d) => d.key === val)) this.selectedDept = val;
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
      if (this.loaded && !this.busy) this.load({ ...this.loaded }).catch(() => {});
    },
    'auditVerification.status_produksi'() {
      if (this.loaded && !this.busy) this.load({ ...this.loaded }).catch(() => {});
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
    isSameSubmitterManager(s) {
      return (
        this.actor?.role === s.role &&
        this.actor?.job_level === 'manager' &&
        s.status === 'submitted' &&
        Number(s.submitted_by) === Number(this.actor?.id)
      );
    },
    isPaCipBlock(id) {
      return ['flow3_pa', 'flow4_pa', 'flow5_pa', 'flow6_pa'].includes(id);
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
    async load(ctx) {
      this.sections = [];
      this.divisions = [];
      this.summary = null;
      this.loaded = null;
      this.confirm = {};
      this.reasons = {};
      this.divisionReason = '';
      this.showReturnBox = false;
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
      this.message = '';
      this.busy = true;
      try {
        await this.load({ ...this.form });
      } catch (e) {
        this.message = e.message;
      } finally {
        this.busy = false;
      }
    },
    async act(s, action) {
      if (this.busy || !this.loaded || !s.actions?.includes(action)) return;
      const ctx = { ...this.loaded };
      this.busy = true;
      this.message = '';
      try {
        await this.request('/api/review/' + encodeURIComponent(s.id), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...ctx, action, revision: s.revision, reason: this.reasons[s.id] }),
        });
        await this.load(ctx);
        this.message = action === 'submit'
          ? 'Pemeriksaan tahap pertama berhasil diajukan ke Manager.'
          : action === 'approve'
            ? 'Blok berhasil disetujui Manager.'
            : 'Blok berhasil dikembalikan ke Staff/SPV.';
      } catch (e) {
        this.sections = [];
        this.loaded = null;
        this.message = e.message + ' Tarik kembali data untuk melihat status terbaru.';
      } finally {
        this.busy = false;
      }
    },
    async decideDivision(action) {
      if (this.busy || !this.loaded || !this.isManager) return;
      if (action === 'return' && !this.divisionReason.trim()) return;
      const ctx = { ...this.loaded };
      const revisions = {};
      this.filteredBlocks.forEach((s) => {
        if (s.status === 'submitted' && s.revision) revisions[s.id] = s.revision;
      });
      this.busy = true;
      this.message = '';
      try {
        await this.request('/api/review/division', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...ctx, action, revisions, reason: this.divisionReason.trim() }),
        });
        await this.load(ctx);
        this.message = action === 'approve'
          ? 'Checklist divisi berhasil disetujui Manager — seluruh checklist divisi selesai.'
          : 'Checklist divisi dikembalikan ke Staff/SPV untuk diperbaiki.';
      } catch (e) {
        this.message = e.message;
        try { await this.load(ctx); } catch {}
      } finally {
        this.busy = false;
      }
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
