window.DivisionWorkspace = {
  template:'#division-workspace-template', props:['actor'], emits:['logout'],
  data:()=>({form:{batch:'',tahun:'',tower:'1'},sections:[],loaded:null,busy:false,message:'',reasons:{},confirm:{},
    labels:{missing:'Data tidak ditemukan',draft:'Belum diverifikasi',submitted:'Menunggu SPV',verified:'✓ Terverifikasi SPV'},
    verbs:{submit:'Ajukan ke SPV',verify:'Verifikasi bagian',return:'Kembalikan ke Staff',reopen:'Buka kembali'}}),
  computed:{own(){return this.sections.filter(s=>s.role===this.actor.role);},others(){return this.sections.filter(s=>s.role!==this.actor.role);}},
  methods:{
    async request(url,options){const response=await fetch(url,{...options,cache:'no-store'});const body=await response.json();if(!response.ok)throw new Error(body.error || body.message || 'Permintaan gagal.');return body;},
    async load(ctx){
      this.sections=[]; this.loaded=null; this.confirm={}; this.reasons={};
      const result=await this.request('/api/review?'+new URLSearchParams(ctx));
      this.loaded={...ctx}; this.sections=result.sections;
    },
    async search(){if(this.busy)return;this.message='';this.busy=true;
      try {await this.load({...this.form});}catch(e){this.message=e.message;}finally{this.busy=false;}
    },
    async act(s,action){if(this.busy||!this.loaded||!s.actions.includes(action))return;
      const ctx={...this.loaded};this.busy=true;this.message='';
      try {await this.request('/api/review/'+encodeURIComponent(s.id),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...ctx,action,revision:s.revision,reason:this.reasons[s.id]})});
        await this.load(ctx);this.message='Perubahan status tersimpan.';
      }catch(e){this.sections=[];this.loaded=null;this.message=e.message+' Tarik kembali data untuk melihat status terbaru.';}finally{this.busy=false;}
    }
  }
};
