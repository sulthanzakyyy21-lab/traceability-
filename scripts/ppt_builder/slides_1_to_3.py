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
from .components import add_clean_card, add_clean_table, add_clean_badge, add_alert_banner

def build_slide_1_concept(slide):
    """Slide 1: Konsep & Batas Cakupan Aplikasi Traceability"""
    add_header(
        slide,
        title="Konsep & Batas Cakupan Aplikasi Traceability",
        category="DESKRIPSI APLIKASI & BATAS CAKUPAN REPOSITORI",
        page_num=1,
        subtitle="Arsitektur penelusuran multi-echelon berbasis Single Source of Truth database MySQL"
    )

    # Hero Banner
    hero = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(0.8), Inches(1.55), Inches(11.733), Inches(0.85))
    hero.fill.solid()
    hero.fill.fore_color.rgb = BG_TEAL_TINT
    hero.line.color.rgb = BRAND_TEAL
    hero.line.width = Pt(1.2)
    tf_h = hero.text_frame
    tf_h.word_wrap = True
    tf_h.margin_left = tf_h.margin_right = Inches(0.2)
    tf_h.margin_top = Inches(0.12)
    p_h = tf_h.paragraphs[0]
    p_h.text = "Aplikasi web industrial untuk menelusuri riwayat produksi kopi instan terintegrasi berdasarkan nomor batch dan tower, menggabungkan catatan Bahan Baku UPBM/GBB, 5 tahap proses Produksi, 22 instrumen pengujian QC, serta 8 bukti sanitasi PA secara real-time tanpa mock-up."
    p_h.font.size = Pt(10)
    p_h.font.bold = True
    p_h.font.color.rgb = BRAND_DARK_TEAL
    p_h.font.name = FONT_BODY

    # Table of Domain Scopes
    headers = ["Domain Sistem", "Isi & Tabel MySQL yang Didukung", "Kegunaan & Status Kepatuhan Audit"]
    rows = [
        [
            "Produksi Inti",
            "Roasting (Probat, Scolari 1/2), Ekstraksi (T1/T2), Evaporasi (T1/T2), Spray Dryer (T1/T2), Packing (T1/T2).",
            "Melihat waktu, operator, parameter proses, nomor PIN, dan pemisahan fisik Tower 1 dan Tower 2."
        ],
        [
            "Quality Control (QC)",
            "22 Tabel Pengujian: dryer, feed tank, final tank, evap, tank system, pure aroma, hydro, aroma, grinding, mesh, & QC rework.",
            "Validasi spesifikasi mutu batch; QC rework terintegrasi penuh pada alur penelusuran utama."
        ],
        [
            "Product Assurance (PA)",
            "8 Tabel Sanitasi: Air Proses FWT (T1/T2), Sanitasi CIP/COP (T1/T2), Swab Lingkungan EMP (T1/T2), dan Bakteri Udara ABE (T1/T2).",
            "Memberikan bukti sanitasi kontekstual berdasarkan tower, peralatan, dan tanggal; bebas data sintetis."
        ],
        [
            "Bahan Baku (UPBM & GBB)",
            "upbm_data_kopi_mentah, upbm_pengisian_silo (SiloCell 1-8), gbb_penerimaan, gbb_transaksi_keluar.",
            "Rekonsiliasi bahan baku biji mentah dan penelusuran lot kedatangan sebelum tahap roasting."
        ],
        [
            "Tata Kelola & Keamanan",
            "users (RBAC 5 roles), audit_logs, audit_manual_verifications, traceability_work_orders, audit_session_state.",
            "Otentikasi JWT, verifikasi parameter personil lapangan, proteksi audit trail, dan audit timer."
        ]
    ]
    col_widths = [Inches(2.2), Inches(5.333), Inches(4.2)]
    add_clean_table(slide, Inches(0.8), Inches(2.55), Inches(11.733), Inches(2.9), headers, rows, col_widths)

    # Compliance Note
    add_alert_banner(
        slide, Inches(0.8), Inches(5.65), Inches(11.733), Inches(1.15),
        "🛡️ MANDAT INTEGRITAS DATA & ANTI-HALUSINASI (SJA-PRAS v1.0)",
        [
            "1. Single Source of Truth: Database MySQL (db_traceability_sja). Dilarang keras hardcode fallback dari file Excel.",
            "2. Standar Output: Jika data atau tabel tidak ditemukan di database, sistem WAJIB menampilkan tulisan 'Data tidak ditemukan'.",
            "3. Penelusuran murni didasarkan pada data operasional riil yang tersinkronisasi, bukan simulasi data fiktif."
        ],
        accent_color=BRAND_TEAL, bg_color=BG_WHITE
    )

def build_slide_2_architecture(slide):
    """Slide 2: Arsitektur Aplikasi Terpadu"""
    add_header(
        slide,
        title="Arsitektur Aplikasi & Aliran Data",
        category="SUMBER DATA, ANTARMUKA, BACKEND DAN PENYIMPANAN",
        page_num=2,
        subtitle="Integrasi antarmuka industrial, backend modular, engine penelusuran, dan penyimpanan transaksional"
    )

    col_w = Inches(3.7)
    # Card 1: UI
    add_clean_card(slide, Inches(0.8), Inches(1.6), col_w, Inches(3.2), "1. PRESENTATION LAYER (UI)", title_color=BRAND_TEAL)
    tb1 = slide.shapes.add_textbox(Inches(0.95), Inches(2.05), col_w - Inches(0.3), Inches(2.6))
    tf1 = tb1.text_frame
    tf1.word_wrap = True
    lines1 = [
        ("Industrial SPA Architecture", "Antarmuka terpadu Alpine/Vue & React TypeScript dengan tata letak SCADA bersih."),
        ("Kontras Tinggi & Ergonomi", "Palet Pine Forest Teal (#0F625C), canvas cool gray (#EFF2F5), zero visual slop."),
        ("Fitur Interaktif Taktil", "Pencarian batch instan, modal verifikasi lapangan, drawer pratinjau raw baris sumber.")
    ]
    for idx, (t, d) in enumerate(lines1):
        p = tf1.paragraphs[0] if idx == 0 else tf1.add_paragraph()
        p.text = f"• {t}: "
        p.font.bold = True
        p.font.size = Pt(8.5)
        p.font.color.rgb = BRAND_TEAL
        p2 = tf1.add_paragraph()
        p2.text = f"  {d}"
        p2.font.size = Pt(8)
        p2.font.color.rgb = TEXT_BODY

    # Card 2: Backend
    add_clean_card(slide, Inches(4.8), Inches(1.6), col_w, Inches(3.2), "2. APPLICATION LAYER (API)", title_color=ACCENT_BLUE)
    tb2 = slide.shapes.add_textbox(Inches(4.95), Inches(2.05), col_w - Inches(0.3), Inches(2.6))
    tf2 = tb2.text_frame
    tf2.word_wrap = True
    lines2 = [
        ("Servis Modular (<200 LOC)", "Pemisahan terisolasi per domain (gbbService, upbmSyncService, qcService, paService)."),
        ("Proteksi Keamanan Penuh", "JWT verifyToken di seluruh endpoint backend, security headers (CSP, HSTS), rate limiting."),
        ("Anti-Halusinasi Engine", "Validasi integritas kueri; jika data kosong mengembalikan 'Data tidak ditemukan'.")
    ]
    for idx, (t, d) in enumerate(lines2):
        p = tf2.paragraphs[0] if idx == 0 else tf2.add_paragraph()
        p.text = f"• {t}: "
        p.font.bold = True
        p.font.size = Pt(8.5)
        p.font.color.rgb = ACCENT_BLUE
        p2 = tf2.add_paragraph()
        p2.text = f"  {d}"
        p2.font.size = Pt(8)
        p2.font.color.rgb = TEXT_BODY

    # Card 3: Storage
    add_clean_card(slide, Inches(8.8), Inches(1.6), col_w, Inches(3.2), "3. DATA & INGESTION LAYER", title_color=ACCENT_GOLD)
    tb3 = slide.shapes.add_textbox(Inches(8.95), Inches(2.05), col_w - Inches(0.3), Inches(2.6))
    tf3 = tb3.text_frame
    tf3.word_wrap = True
    lines3 = [
        ("MySQL db_traceability_sja", "Single Source of Truth dengan 45 tabel operasional terstruktur ACID."),
        ("Zero Data Loss Ingestion", "Transaksional UPSERT & atomic validation; mencegah penimpaan data historis."),
        ("Dual Ingestion Pipeline", "Sinkronisasi terjadwal Google Sheets API dan upload manual Excel audit ber-checksum.")
    ]
    for idx, (t, d) in enumerate(lines3):
        p = tf3.paragraphs[0] if idx == 0 else tf3.add_paragraph()
        p.text = f"• {t}: "
        p.font.bold = True
        p.font.size = Pt(8.5)
        p.font.color.rgb = ACCENT_GOLD
        p2 = tf3.add_paragraph()
        p2.text = f"  {d}"
        p2.font.size = Pt(8)
        p2.font.color.rgb = TEXT_BODY

    # Comparison Table: Architecture Evolution
    headers = ["Komponen Arsitektur", "Implementasi Sistem Lama (Kajian 90baca9)", "Implementasi Sistem Sekarang (Rilis 0b67600)"]
    rows = [
        ["Antarmuka (UI)", "Vue disajikan di public/; build React tidak terintegrasi.", "Industrial SPA Terpadu, Auto-DPI Normalizer, Floating Micro-Tooltips."],
        ["Proteksi Endpoint", "Route GET trace & import tidak memasang verifyToken.", "100% Endpoint diproteksi JWT Token + RBAC Guard teruji."],
        ["Data Ingestion", "Impor pola full-refresh tabel (risiko data loss).", "Zero Data Loss Ingestion untuk 45 tabel dengan sample preview & snapshot backup."],
        ["Otentikasi PA", "PA menumpang jalur autentikasi QC.", "Role & autentikasi PA mandiri dengan checklist sanitasi tervalidasi."]
    ]
    col_widths = [Inches(2.5), Inches(4.6), Inches(4.633)]
    add_clean_table(slide, Inches(0.8), Inches(4.95), Inches(11.733), Inches(1.85), headers, rows, col_widths)

def build_slide_3_roles_matrix(slide):
    """Slide 3: Peran Pengguna & Matriks Hak Akses (RBAC)"""
    add_header(
        slide,
        title="Peran Pengguna & Matriks Hak Akses (RBAC)",
        category="IMPLEMENTASI OTENTIKASI, OTORISASI & AUDIT TRAIL",
        page_num=3,
        subtitle="Pemisahan tugas (Separation of Duties) 5 role resmi dengan perlindungan menyeluruh di backend"
    )

    # Description text box
    tb_desc = slide.shapes.add_textbox(Inches(0.8), Inches(1.5), Inches(11.733), Inches(0.45))
    tf_d = tb_desc.text_frame
    tf_d.word_wrap = True
    tf_d.margin_left = tf_d.margin_top = tf_d.margin_right = tf_d.margin_bottom = 0
    p_d = tf_d.paragraphs[0]
    p_d.text = "Role resmi sistem: Admin, Produksi, QC, PA, dan Viewer. Setiap permintaan API divalidasi melalui JSON Web Token (JWT) dengan evaluasi peran domain di server. Endpoint tanpa login hanya mengizinkan preflight & otentikasi awal."
    p_d.font.size = Pt(9.5)
    p_d.font.color.rgb = TEXT_BODY
    p_d.font.name = FONT_BODY

    # RBAC Matrix Table
    headers = ["Fungsi / Tindakan Operasional", "Admin", "Produksi", "QC", "PA", "Viewer", "Tanpa Login*"]
    rows = [
        ["Telusuri batch & baca detail riwayat proses", "Ya", "Ya", "Ya", "Ya", "Ya", "Ditolak (401)"],
        ["Input / koreksi verifikasi lapangan (Helper/Lye)", "Ya", "Produksi", "QC", "PA", "Tidak", "Ditolak (401)"],
        ["Sinkronisasi data / impor spreadsheet sumber", "Semua", "Produksi/UPBM", "QC T1/T2", "PA T1/T2", "Tidak", "Ditolak (401)"],
        ["Manajemen sesi Work Order audit batch", "Ya", "Ya", "Ya", "Ya", "Baca", "Ditolak (401)"],
        ["Kelola akun, hak akses role, dan reset password", "Ya", "Tidak", "Tidak", "Tidak", "Tidak", "Ditolak (401)"],
        ["Lihat riwayat perubahan & jejak audit (Audit Logs)", "Semua", "Domain", "Domain", "Domain", "Tidak", "Ditolak (401)"],
        ["Unduh backup database & eksekusi restore drill", "Ya", "Tidak", "Tidak", "Tidak", "Tidak", "Ditolak (401)"],
        ["Lihat profil & perbarui preferensi akun sendiri", "Ya", "Ya", "Ya", "Ya", "Ya", "Ditolak (401)"]
    ]
    col_widths = [Inches(3.733), Inches(1.3), Inches(1.4), Inches(1.3), Inches(1.3), Inches(1.3), Inches(1.4)]
    add_clean_table(slide, Inches(0.8), Inches(2.05), Inches(11.733), Inches(3.6), headers, rows, col_widths)

    # Security Fix Callout
    add_alert_banner(
        slide, Inches(0.8), Inches(5.8), Inches(11.733), Inches(1.0),
        "🔒 PENUTUPAN CELAH KEAMANAN SISTEM LAMA (OWASP ASVS 5.0.0 & NIST SP 800-63B-4)",
        [
            "• Pada sistem lama, route GET /api/trace dan /api/import bersifat terbuka tanpa verifyToken.",
            "• Pada sistem sekarang, seluruh endpoint terlindungi middleware verifyToken & roleGuard. Token kadaluarsa otomatis ditolak (401).",
            "• Password akun dienkripsi menggunakan bcrypt dengan salt rounds tinggi, dilengkapi rate limiting untuk mitigasi brute-force."
        ],
        accent_color=ACCENT_EMERALD, bg_color=BG_TEAL_TINT
    )
