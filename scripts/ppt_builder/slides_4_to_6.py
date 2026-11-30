from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.enum.shapes import MSO_SHAPE
from .theme import (
    add_header, BRAND_TEAL, BRAND_DARK_TEAL, ACCENT_GOLD, ACCENT_AMBER,
    ACCENT_EMERALD, ACCENT_ROSE, ACCENT_BLUE, TEXT_DARK, TEXT_BODY,
    TEXT_MUTED, TEXT_WHITE, BG_WHITE, BG_CARD_TINT, BG_TEAL_TINT,
    BORDER_SUBTLE, FONT_HEADING, FONT_BODY
)
from .components import add_clean_card, add_clean_table, add_alert_banner, add_clean_step, add_clean_erd_box

def build_slide_4_domain_governance(slide):
    """Slide 4: Pembagian Tanggung Jawab Operasional per Domain"""
    add_header(
        slide,
        title="Pembagian Tanggung Jawab Operasional per Domain",
        category="TATA KELOLA AKSES, INTEGRITAS & SEPARATION OF DUTIES",
        page_num=4,
        subtitle="Prinsip domain scoping, integritas verifikasi, dan larangan intervensi lintas departemen"
    )

    card_w = Inches(2.78)
    card_h = Inches(4.0)

    # 4 Role Cards
    # Card 1: Produksi
    add_clean_card(slide, Inches(0.8), Inches(1.6), card_w, card_h, "DEPARTEMEN PRODUKSI", title_color=BRAND_TEAL)
    tb1 = slide.shapes.add_textbox(Inches(0.95), Inches(2.1), card_w - Inches(0.3), Inches(3.3))
    tf1 = tb1.text_frame
    tf1.word_wrap = True
    bullets1 = [
        "Ruang Lingkup: Roasting (Probat/Scolari), Ekstraksi, Evaporasi, Dryer, dan Packing.",
        "Wewenang Tulis: Input verifikasi helper packing, sinkronisasi sheet produksi & UPBM.",
        "Batas Kewenangan: Dilarang memanipulasi hasil uji lab QC maupun status sanitasi PA.",
        "Tower Scoping: Operator dibatasi akses tower yang ditugaskan (Tower 1 / Tower 2)."
    ]
    for idx, b in enumerate(bullets1):
        p = tf1.paragraphs[0] if idx == 0 else tf1.add_paragraph()
        p.text = f"• {b}"
        p.font.size = Pt(8.5)
        p.font.color.rgb = TEXT_BODY

    # Card 2: QC
    add_clean_card(slide, Inches(3.78), Inches(1.6), card_w, card_h, "QUALITY CONTROL (QC)", title_color=ACCENT_BLUE)
    tb2 = slide.shapes.add_textbox(Inches(3.93), Inches(2.1), card_w - Inches(0.3), Inches(3.3))
    tf2 = tb2.text_frame
    tf2.word_wrap = True
    bullets2 = [
        "Ruang Lingkup: 22 Tabel pengujian fisik-kimia (ekstrak cair, konsentrat, serbuk, rework).",
        "Wewenang Tulis: Verifikasi catatan mutu, evaluasi toleransi batas, sinkronisasi data lab.",
        "Independensi: Hasil lab tidak dapat dibatalkan atau diubah oleh operator produksi atau admin.",
        "Penelusuran Rework: QC berwenang menandai kelayakan reproses batch reject."
    ]
    for idx, b in enumerate(bullets2):
        p = tf2.paragraphs[0] if idx == 0 else tf2.add_paragraph()
        p.text = f"• {b}"
        p.font.size = Pt(8.5)
        p.font.color.rgb = TEXT_BODY

    # Card 3: PA
    add_clean_card(slide, Inches(6.76), Inches(1.6), card_w, card_h, "PRODUCT ASSURANCE (PA)", title_color=ACCENT_GOLD)
    tb3 = slide.shapes.add_textbox(Inches(6.91), Inches(2.1), card_w - Inches(0.3), Inches(3.3))
    tf3 = tb3.text_frame
    tf3.word_wrap = True
    bullets3 = [
        "Ruang Lingkup: 8 Tabel higienitas: Air proses FWT, sanitasi CIP/COP, swab EMP, bakteri ABE.",
        "Wewenang Tulis: Verifikasi konsentrasi lye aktual, checklist sanitasi jalur pipa dan tangki.",
        "Otoritas Keamanan Pangan: Wewenang mutlak atas status sanitasi batch tanpa intervensi.",
        "Audit Lingkungan: Menghubungkan bukti mikrobiologi lingkungan ke rentang waktu produksi."
    ]
    for idx, b in enumerate(bullets3):
        p = tf3.paragraphs[0] if idx == 0 else tf3.add_paragraph()
        p.text = f"• {b}"
        p.font.size = Pt(8.5)
        p.font.color.rgb = TEXT_BODY

    # Card 4: Viewer & Auditor
    add_clean_card(slide, Inches(9.75), Inches(1.6), card_w, card_h, "VIEWER & AUDITOR", title_color=ACCENT_EMERALD)
    tb4 = slide.shapes.add_textbox(Inches(9.9), Inches(2.1), card_w - Inches(0.3), Inches(3.3))
    tf4 = tb4.text_frame
    tf4.word_wrap = True
    bullets4 = [
        "Ruang Lingkup: Manajemen pabrik, auditor BPOM, auditor sertifikasi FSSC 22000 / Halal.",
        "Wewenang: Penelusuran riwayat batch utuh, audit timer, inspeksi baris sumber, ekspor PDF.",
        "Tamper-Proof: Hak baca mutlak (read-only); nol izin manipulasi atau mutasi data sistem.",
        "Kecepatan Respon: Memvalidasi kecepatan penelusuran recall di bawah 4 jam standar audit."
    ]
    for idx, b in enumerate(bullets4):
        p = tf4.paragraphs[0] if idx == 0 else tf4.add_paragraph()
        p.text = f"• {b}"
        p.font.size = Pt(8.5)
        p.font.color.rgb = TEXT_BODY

    # Separation of Duties Banner
    add_alert_banner(
        slide, Inches(0.8), Inches(5.75), Inches(11.733), Inches(1.05),
        "⚖️ PRINSIP UTAMA: SEPARATION OF DUTIES (SoD) & ZERO CONFLICT OF INTEREST",
        [
            "1. Hak teknis Admin (pengelolaan database, migrasi, dan konfigurasi) TIDAK OTOMATIS menjadi hak menyetujui mutu atau sanitasi.",
            "2. Setiap mutasi atau verifikasi lapangan wajib menyertakan identitas pengguna, timestamp real-time, dan alasan perubahan di audit logs.",
            "3. Pengosongan data (Clear Data) dilarang total pada jam operasional pabrik; hanya diizinkan via prosedur pemeliharaan terjadwal."
        ],
        accent_color=BRAND_TEAL, bg_color=BG_WHITE
    )

def build_slide_5_auth_flowchart(slide):
    """Slide 5: Flowchart Otorisasi & Skema Hak Akses"""
    add_header(
        slide,
        title="Flowchart Otorisasi & Skema Hak Akses",
        category="KONTROL KEAMANAN BACKEND & INTEGRITAS AUDIT LOGS",
        page_num=5,
        subtitle="Logika verifikasi token JWT, evaluasi peran domain, dan pencatatan jejak audit forensik"
    )

    # Left: Flowchart Steps
    left_w = Inches(6.5)
    add_clean_card(slide, Inches(0.8), Inches(1.6), left_w, Inches(5.1), "ALUR OTORISASI BACKEND (JWT & RBAC GUARD)", title_color=BRAND_TEAL)
    
    flow_steps = [
        ("1. Request Masuk Klien", "Klien mengirim header HTTP 'Authorization: Bearer <JWT_TOKEN>' ke endpoint API."),
        ("2. Validasi Token JWT", "Middleware verifyToken memverifikasi signature kunci rahasia & masa berlaku token."),
        ("3. Cek Status Akun Pengguna", "Kueri tabel users: memverifikasi bahwa akun aktif (is_active = 1). Jika nonaktif -> 403 Forbidden."),
        ("4. Evaluasi Hak Domain & Tower", "roleGuard memeriksa kesesuaian domain pemohon (Admin/Produksi/QC/PA) dengan endpoint target."),
        ("5. Eksekusi Tindakan / Kueri", "Backend mengeksekusi operasi database (SELECT, atomic UPSERT, atau verifikasi lapangan)."),
        ("6. Pencatatan Forensik Audit Log", "Mencatat aksi ke audit_logs (user_id, IP address, table_name, before_data, after_data)."),
        ("7. Respons Sukses ke Klien", "Klien menerima payload JSON terstruktur dengan security headers lengkap.")
    ]
    tb_flow = slide.shapes.add_textbox(Inches(0.95), Inches(2.05), left_w - Inches(0.3), Inches(4.5))
    tf_f = tb_flow.text_frame
    tf_f.word_wrap = True
    for idx, (st, desc) in enumerate(flow_steps):
        p = tf_f.paragraphs[0] if idx == 0 else tf_f.add_paragraph()
        p.text = f"✔ {st}"
        p.font.size = Pt(8.5)
        p.font.bold = True
        p.font.color.rgb = BRAND_TEAL
        p2 = tf_f.add_paragraph()
        p2.text = f"    {desc}"
        p2.font.size = Pt(7.8)
        p2.font.color.rgb = TEXT_BODY

    # Right: Database Schemas for Security
    right_w = Inches(4.95)
    left_r = Inches(7.58)

    # Box 1: users
    add_clean_erd_box(
        slide, left_r, Inches(1.6), right_w, Inches(1.6),
        "users (Tabel Kredensial & Peran)",
        ["id: int unsigned (PK AUTO_INCREMENT)"],
        [
            "username: varchar(50) UNIQUE",
            "password_hash: varchar(255) (bcrypt hash)",
            "full_name: varchar(100)",
            "role: enum('admin', 'produksi', 'qc', 'pa', 'viewer')",
            "department: varchar(50)",
            "is_active: tinyint(1) DEFAULT 1",
            "created_at, updated_at: timestamp"
        ],
        header_color=BRAND_TEAL
    )

    # Box 2: audit_logs
    add_clean_erd_box(
        slide, left_r, Inches(3.3), right_w, Inches(1.65),
        "audit_logs (Jejak Forensik SSDF v1.1)",
        ["id: bigint unsigned (PK AUTO_INCREMENT)"],
        [
            "user_id: int unsigned (FK logis users.id)",
            "username: varchar(50) NOT NULL",
            "role: varchar(20) NOT NULL",
            "action: varchar(50) (LOGIN, INSERT, VERIFY, SYNC)",
            "table_name: varchar(64), record_id: varchar(64)",
            "before_data, after_data: json DEFAULT NULL",
            "ip_address: varchar(45), created_at: timestamp"
        ],
        header_color=ACCENT_BLUE
    )

    # Box 3: audit_manual_verifications
    add_clean_erd_box(
        slide, left_r, Inches(5.05), right_w, Inches(1.65),
        "audit_manual_verifications (Verifikasi Lapangan)",
        ["id: int unsigned (PK AUTO_INCREMENT)"],
        [
            "batch_id: varchar(50) NOT NULL",
            "process_step: varchar(50) (PACKING, PA_CIP)",
            "parameter_name: varchar(100) (Helper, Lye Conc)",
            "parameter_value: text NOT NULL (Data aktual)",
            "verified_by: varchar(100) NOT NULL",
            "verified_at: timestamp DEFAULT CURRENT_TIMESTAMP"
        ],
        header_color=ACCENT_GOLD
    )

def build_slide_6_trace_flowchart(slide):
    """Slide 6: Flowchart Eksekusi Penelusuran Batch (Backward Trace Engine)"""
    add_header(
        slide,
        title="Flowchart Eksekusi Penelusuran Batch (Backward Trace)",
        category="LOGIKA ENGINE PENELUSURAN MUNDUR & VERIFIKASI GAP",
        page_num=6,
        subtitle="Alur penelusuran deterministik dari nomor batch kemasan hingga lot biji kopi mentah UPBM"
    )

    # 4 Nodes on Top Row (Steps 1 to 4)
    node_w = Inches(2.78)
    node_h = Inches(2.35)
    y_row1 = Inches(1.6)

    add_clean_step(
        slide, Inches(0.8), y_row1, node_w, node_h, "1", "Input & Sesi Audit",
        [
            "Operator input No. Batch (e.g. A370/26) & Tower.",
            "Inisiasi sesi Work Order & mulai Audit Timer.",
            "Validasi format regex batch (A-Z/0-9)."
        ],
        accent_color=BRAND_TEAL
    )

    add_clean_step(
        slide, Inches(3.78), y_row1, node_w, node_h, "2", "Simpul Packing",
        [
            "Kueri packing_tower_1/2 berbasis batch.",
            "Ekstrak tanggal kemas, jam, shift, team.",
            "Ambil nomor PIN & hitung Box OK, Hold, BO.",
            "Cek kondisi dehumidifier & suhu transit."
        ],
        accent_color=BRAND_TEAL
    )

    add_clean_step(
        slide, Inches(6.76), y_row1, node_w, node_h, "3", "Simpul Spray Dryer",
        [
            "Pencocokan batch ke dryer_tower_1/2.",
            "Identifikasi Final Tank asal bubuk kopi.",
            "Ambil Total Solid (TS %), Speed HPP.",
            "Catat Tekanan Nozzle & Feed Inlet Temp."
        ],
        accent_color=BRAND_TEAL
    )

    add_clean_step(
        slide, Inches(9.75), y_row1, node_w, node_h, "4", "Simpul Evaporasi",
        [
            "Kueri evaporation_tower_1/2 via Final Tank.",
            "Lacak nomor Separated Tank konsentrat.",
            "Periksa sedimen, level vakum sistem.",
            "Verifikasi dosing pure aroma recovery."
        ],
        accent_color=BRAND_TEAL
    )

    # 4 Nodes on Bottom Row (Steps 5 to 8)
    y_row2 = Inches(4.15)

    add_clean_step(
        slide, Inches(0.8), y_row2, node_w, node_h, "5", "Simpul Ekstraksi",
        [
            "Lacak extraction_tower_1/2 via Separated Tank.",
            "Ambil nomor Silo Degassing kopi sangrai.",
            "Catat jam mulai ekstraksi & brix liquid.",
            "Tautkan hasil uji air bersih PA FWT."
        ],
        accent_color=ACCENT_BLUE
    )

    add_clean_step(
        slide, Inches(3.78), y_row2, node_w, node_h, "6", "Simpul Roasting",
        [
            "Lacak mesin sangrai (Probat / Scolari 1 & 2).",
            "Jendela waktu 48 jam sebelum mulai ekstraksi.",
            "Ambil berat kopi mentah vs kopi matang.",
            "Hitung susut goreng (%) & nomor SiloCell."
        ],
        accent_color=ACCENT_BLUE
    )

    add_clean_step(
        slide, Inches(6.76), y_row2, node_w, node_h, "7", "Simpul UPBM / GBB",
        [
            "Lacak upbm_pengisian_silo via SiloCell (1-8).",
            "Identifikasi jenis biji mentah & asal lot.",
            "Tautkan nomor penerimaan GBB RMW.",
            "Validasi ketiadaan kontaminasi silang."
        ],
        accent_color=ACCENT_GOLD
    )

    add_clean_step(
        slide, Inches(9.75), y_row2, node_w, node_h, "8", "Integrasi QC/PA & Gap",
        [
            "Tautkan 22 tabel QC & 8 tabel PA kontekstual.",
            "Evaluasi parameter: jika kosong -> modal verifikasi.",
            "Hitung rekonsiliasi Mass Balance (Yield / IC).",
            "Hentikan Audit Timer & Ekspor Laporan Resmi."
        ],
        accent_color=ACCENT_EMERALD
    )

    # Decision Banner
    add_alert_banner(
        slide, Inches(0.8), Inches(6.6), Inches(11.733), Inches(0.28),
        "⚠️ ANTI-HALUSINASI DECISION GATE: Jika ada kolom/PIC tidak tercatat di MySQL, WAJIB menampilkan 'Data tidak ditemukan'. Dilarang keras fallback mock Excel!",
        [], accent_color=ACCENT_ROSE, bg_color=BG_WHITE
    )
