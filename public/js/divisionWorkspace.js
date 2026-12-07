window.DivisionWorkspace = {
  template: '#division-workspace-template',
  props: ['actor', 'activeBatch', 'activeTahun', 'activeTower', 'focusRole', 'focusUnit'],
  emits: ['logout', 'open-trace', 'updated'],
  data() {
    const divisions = ['produksi', 'qc', 'pa', 'fgw', 'rmw'];
    const initialDept = divisions.includes(this.focusRole)
      ? this.focusRole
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
      summary: null,
      loaded: null,
      busy: false,
      message: '',
      reasons: {},
      confirm: {},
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
      return this.sections.filter((s) => s.role === this.selectedDept);
    },
  },
  watch: {
    focusRole(val) {
      if (val && this.depts.some((d) => d.key === val)) this.selectedDept = val;
    },
    activeBatch(val) {
      if (val && val !== this.form.batch) {
        this.form.batch = val;
        if (this.activeTahun) this.form.tahun = this.activeTahun;
        if (this.activeTower) this.form.tower = this.activeTower;
        this.search();
      }
    },
  },
  mounted() {
    if (this.form.batch) this.search();
  },
  methods: {
    isSameSubmitterManager(s) {
      return (
        this.actor?.role === s.role &&
        this.actor?.job_level === 'manager' &&
        s.status === 'submitted' &&
        Number(s.submitted_by) === Number(this.actor?.id)
      );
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
      this.summary = null;
      this.loaded = null;
      this.confirm = {};
      this.reasons = {};
      const result = await this.request('/api/review?' + new URLSearchParams(ctx));
      this.loaded = { ...ctx };
      this.summary = result.summary || null;
      this.sections = result.sections || [];
      this.$emit('updated', { context: result.context, summary: result.summary, flowReviewGate: result.flowReviewGate || null, sections: result.sections });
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
