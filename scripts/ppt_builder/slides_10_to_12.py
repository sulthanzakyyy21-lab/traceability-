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
from .components import add_clean_card, add_clean_table, add_alert_banner, add_clean_erd_box

def build_slide_10_matching_rules(slide):
    """Slide 10: Aturan Penghubung Multi-Echelon & Neraca Massa"""
    add_header(
        slide,
        title="Aturan Penghubung Multi-Echelon & Neraca Massa",
        category="LOGIKA PENGHUBUNG DATA & FORMULA REKONSILIASI",
        page_num=10,
        subtitle="Validasi relasional deterministik, jendela waktu operasional, dan formula neraca massa matematis"
    )

    headers = ["Tahapan / Hubungan Proses", "Aturan Pencocokan Database", "Batasan & Validasi Presisi"]
    rows = [
        [
            "Packing -> Spray Dryer",
            "Nomor Batch + Tahun Stamp + Tabel Tower",
            "Pencocokan eksak; mencegah tumpang tindih batch antar-tahun atau antar-tower."
        ],
        [
            "Spray Dryer -> Evaporasi",
            "Final Tank ID + Rentang Waktu Proses",
            "Memverifikasi nomor tangki tujuan dan urutan waktu pengisian konsentrat."
        ],
        [
            "Evaporasi -> Ekstraksi",
            "Separated Tank + Tanggal & Jam Proses",
            "Melacak tangki penampung ekstrak cair sebelum masuk tahap pemekatan evaporator."
        ],
        [
            "Ekstraksi -> Roasting",
            "Silo Degassing + Jendela Waktu 48 Jam",
            "Mencari lot sangrai sebelum jam mulai ekstraksi; memprioritaskan mesin terdekat."
        ],
        [
            "Roasting -> UPBM",
            "Nomor SiloCell (Cell 1 s/d Cell 8)",
            "Mengidentifikasi lot biji mentah dan nomor formulir penerimaan inload gudang."
        ],
        [
            "Integrasi Hasil QC",
            "Nomor Batch + Tower (10 keluarga lab)",
            "Mendukung variasi string format batch; nilai raw rows dipertahankan utuh."
        ],
        [
            "Integrasi Sanitasi PA",
            "Tower + Tanggal Proses + Peralatan Aktif",
            "Menghubungkan sanitasi CIP pada tangki aktif dan swab mikrobiologi lingkungan."
        ]
    ]
    col_widths = [Inches(2.8), Inches(4.2), Inches(4.733)]
    add_clean_table(slide, Inches(0.8), Inches(1.55), Inches(11.733), Inches(3.6), headers, rows, col_widths)

    # Mass Balance Formula Card at Bottom
    add_clean_card(slide, Inches(0.8), Inches(5.35), Inches(11.733), Inches(1.45), "FORMULA REKONSILIASI NERACA MASSA (MASS BALANCE AUDIT)", title_color=BRAND_TEAL)
    tb_mb = slide.shapes.add_textbox(Inches(0.95), Inches(5.75), Inches(11.4), Inches(0.95))
    tf_mb = tb_mb.text_frame
    tf_mb.word_wrap = True
    formulas = [
        ("Yield Roasting (%)", "(Berat Kopi Matang / Berat Kopi Mentah) x 100%", "Standar mutu industri wajar: 82.0% s/d 86.5%."),
        ("Rasio IC (Instant Coffee)", "Berat Output Kering Packing / Berat Input Kopi Matang Roasting", "Mengukur efisiensi konversi ekstraksi & dryer."),
        ("Rekonsiliasi Box Kemasan", "Total Box OK + Total Box Hold + Box BO", "Konversi berat standar 25 kg/box (kemasan 25) atau 30 kg/box.")
    ]
    for idx, (lbl, formula, note) in enumerate(formulas):
        p = tf_mb.paragraphs[0] if idx == 0 else tf_mb.add_paragraph()
        p.text = f"• {lbl}: "
        p.font.bold = True
        p.font.size = Pt(8.5)
        p.font.color.rgb = BRAND_TEAL
        p2 = tf_mb.add_paragraph()
        p2.text = f"  Formula: {formula}  |  {note}"
        p2.font.size = Pt(8)
        p2.font.color.rgb = TEXT_BODY

def build_slide_11_erd_production(slide):
    """Slide 11: Entity Relationship Diagram: Inti Produksi & Bahan Baku"""
    add_header(
        slide,
        title="Entity Relationship Diagram: Inti Produksi & Bahan Baku",
        category="SKEMA RELASIONAL AKTUAL MYSQL (SINGLE SOURCE OF TRUTH)",
        page_num=11,
        subtitle="Topologi relasional aktual MySQL antara UPBM, Roasting, Ekstraksi, Evaporasi, Dryer, dan Packing"
    )

    box_w = Inches(3.65)
    box_h = Inches(2.35)

    # Row 1: UPBM, Roasting, Ekstraksi
    y1 = Inches(1.6)

    # Box 1: UPBM
    add_clean_erd_box(
        slide, Inches(0.8), y1, box_w, box_h,
        "upbm_pengisian_silo & data_kopi",
        ["id: int unsigned (PK AUTO_INCREMENT)"],
        [
            "tanggal: date NOT NULL",
            "silocell_1 s/d silocell_8: varchar(50)",
            "jenis_kopi: varchar(100) (Robusta / Arabika)",
            "berat_kg: decimal(12,2) NOT NULL",
            "no_penerimaan: varchar(50) (Ref GBB)",
            "pic_upbm: varchar(100)"
        ],
        header_color=BRAND_TEAL
    )

    # Box 2: Roasting
    add_clean_erd_box(
        slide, Inches(4.8), y1, box_w, box_h,
        "roasting_probat / scolari_1 / 2",
        ["id: int unsigned (PK AUTO_INCREMENT)"],
        [
            "stamp: datetime DEFAULT NULL",
            "batch: int unsigned NOT NULL",
            "silo_degassing: varchar(50) (Link Ekstraksi)",
            "silocell: varchar(50) (Link UPBM)",
            "berat_kopi_mentah: decimal(10,2)",
            "berat_kopi_matang: decimal(10,2)",
            "susut_goreng: decimal(5,2)"
        ],
        header_color=BRAND_TEAL
    )

    # Box 3: Ekstraksi
    add_clean_erd_box(
        slide, Inches(8.8), y1, box_w, box_h,
        "extraction_tower_1 / extraction_tower_2",
        ["id: int unsigned (PK AUTO_INCREMENT)"],
        [
            "stamp: datetime DEFAULT NULL",
            "batch: int unsigned NOT NULL",
            "degassing: varchar(50) (Silo Degassing Asal)",
            "start_extract: time, stop_extract: time",
            "percolator: varchar(50) NOT NULL",
            "brix_extract: decimal(5,2)",
            "separated_tank: varchar(50) (Link Evap)"
        ],
        header_color=ACCENT_BLUE
    )

    # Row 2: Evaporasi, Dryer, Packing
    y2 = Inches(4.2)

    # Box 4: Evaporasi
    add_clean_erd_box(
        slide, Inches(0.8), y2, box_w, box_h,
        "evaporation_tower_1 / tower_2",
        ["id: int unsigned (PK AUTO_INCREMENT)"],
        [
            "stamp: datetime DEFAULT NULL",
            "batch: int unsigned NOT NULL",
            "separated_tank: varchar(50) (Asal Ekstrak)",
            "final_tank: varchar(50) (Link Spray Dryer)",
            "sedimen: decimal(5,2), vacuum: decimal(5,2)",
            "pure_aroma_dosing: decimal(5,2)"
        ],
        header_color=ACCENT_BLUE
    )

    # Box 5: Dryer
    add_clean_erd_box(
        slide, Inches(4.8), y2, box_w, box_h,
        "dryer_tower_1 / tower_2",
        ["id: int unsigned (PK AUTO_INCREMENT)"],
        [
            "stamp: datetime DEFAULT NULL",
            "batch: int unsigned NOT NULL",
            "final_tank: varchar(50) (Asal Konsentrat)",
            "mode: varchar(50) (Continuous / Batch)",
            "ts_final_tank: decimal(5,2) (Total Solid %)",
            "feed_pressure: decimal(6,2), speed_hpp: decimal(6,2)"
        ],
        header_color=ACCENT_GOLD
    )

    # Box 6: Packing
    add_clean_erd_box(
        slide, Inches(8.8), y2, box_w, box_h,
        "packing_tower_1 / tower_2",
        ["id: int unsigned (PK AUTO_INCREMENT)"],
        [
            "stamp: datetime DEFAULT NULL, tanggal: date",
            "batch: int unsigned NOT NULL (Simpul Awal)",
            "pin: int unsigned NOT NULL",
            "nama_produk: varchar(100), shift: varchar(20)",
            "ok_box: decimal(10,2), hold_box: decimal(10,2)",
            "bo_kg: decimal(10,3), kondisi_dehumidifier: varchar(20)"
        ],
        header_color=ACCENT_EMERALD
    )

    # ERD Relationship Annotation
    tb_rel = slide.shapes.add_textbox(Inches(0.8), Inches(6.65), Inches(11.733), Inches(0.25))
    tf_r = tb_rel.text_frame
    p_r = tf_r.paragraphs[0]
    p_r.text = "🔗 Rantai Relasi: UPBM (SiloCell) → Roasting (Silo Degassing) → Ekstraksi (Separated Tank) → Evaporasi (Final Tank) → Spray Dryer → Packing (Batch & PIN)"
    p_r.font.size = Pt(8.5)
    p_r.font.bold = True
    p_r.font.color.rgb = BRAND_DARK_TEAL

def build_slide_12_erd_qc_pa_governance(slide):
    """Slide 12: Entity Relationship Diagram: Mutu, Sanitasi & Tata Kelola"""
    add_header(
        slide,
        title="Entity Relationship Diagram: Mutu, Sanitasi & Tata Kelola",
        category="SKEMA RELASIONAL MUTU, HIGIENITAS & JEJAK AUDIT",
        page_num=12,
        subtitle="Struktur database 22 tabel QC, 8 tabel PA, sesi audit work order, verifikasi lapangan, dan audit trail"
    )

    box_w = Inches(3.65)
    box_h = Inches(2.35)

    y1 = Inches(1.6)

    # Box 1: QC Tables
    add_clean_erd_box(
        slide, Inches(0.8), y1, box_w, box_h,
        "qc_tables (22 Tabel Tower 1 & 2)",
        ["id: int unsigned (PK AUTO_INCREMENT)"],
        [
            "batch: varchar(50) NOT NULL (Link Batch)",
            "tanggal: date NOT NULL, waktu: time",
            "moisture_content: decimal(5,2)",
            "bulk_density: decimal(6,2), ph: decimal(4,2)",
            "mesh_residue: decimal(5,2), status_qc: varchar(20)",
            "analis_qc: varchar(100)"
        ],
        header_color=ACCENT_BLUE
    )

    # Box 2: PA FWT & CIP
    add_clean_erd_box(
        slide, Inches(4.8), y1, box_w, box_h,
        "pa_fwt & pa_cip (Air & Sanitasi)",
        ["id: int unsigned (PK AUTO_INCREMENT)"],
        [
            "tanggal: date NOT NULL, waktu: time",
            "tower: enum('tower_1', 'tower_2')",
            "peralatan: varchar(100) (Percolator, Evap, Dryer)",
            "ph: decimal(4,2), tds_ppm: decimal(7,2)",
            "conductivity: decimal(6,2), swab_result: varchar(20)",
            "analis_pa: varchar(100)"
        ],
        header_color=ACCENT_GOLD
    )

    # Box 3: PA EMP & ABE
    add_clean_erd_box(
        slide, Inches(8.8), y1, box_w, box_h,
        "pa_emp & pa_abe (Swab & Bakteri Udara)",
        ["id: int unsigned (PK AUTO_INCREMENT)"],
        [
            "tanggal: date NOT NULL",
            "tower: enum('tower_1', 'tower_2')",
            "area_ruang: varchar(100) (Packing, Filling, Drying)",
            "titik_uji: varchar(100), jenis_pengujian: varchar(50)",
            "tpc_cfu: int, yeast_mold_cfu: int",
            "status_kebersihan: varchar(20)"
        ],
        header_color=ACCENT_GOLD
    )

    y2 = Inches(4.2)

    # Box 4: traceability_work_orders
    add_clean_erd_box(
        slide, Inches(0.8), y2, box_w, box_h,
        "traceability_work_orders (Sesi Audit)",
        ["id: int unsigned (PK AUTO_INCREMENT)"],
        [
            "work_order_no: varchar(50) UNIQUE",
            "batch_no: varchar(50) NOT NULL",
            "tower: enum('tower_1', 'tower_2')",
            "auditor_id: int unsigned (FK users.id)",
            "status: enum('ACTIVE', 'COMPLETED', 'ARCHIVED')",
            "started_at, completed_at: timestamp"
        ],
        header_color=BRAND_TEAL
    )

    # Box 5: audit_manual_verifications
    add_clean_erd_box(
        slide, Inches(4.8), y2, box_w, box_h,
        "audit_manual_verifications (Verifikasi Lapangan)",
        ["id: int unsigned (PK AUTO_INCREMENT)"],
        [
            "batch_id: varchar(50) NOT NULL",
            "process_step: varchar(50) (PACKING, PA_CIP)",
            "parameter_name: varchar(100) (Helper, Lye Conc)",
            "parameter_value: text NOT NULL (Nilai aktual)",
            "verified_by: varchar(100) NOT NULL",
            "verified_at: timestamp DEFAULT CURRENT_TIMESTAMP"
        ],
        header_color=ACCENT_EMERALD
    )

    # Box 6: audit_logs
    add_clean_erd_box(
        slide, Inches(8.8), y2, box_w, box_h,
        "audit_logs (Jejak Forensik SSDF v1.1)",
        ["id: bigint unsigned (PK AUTO_INCREMENT)"],
        [
            "user_id: int unsigned (FK logis users.id)",
            "username: varchar(50) NOT NULL",
            "action: varchar(50) (LOGIN, INSERT, VERIFY, SYNC)",
            "table_name: varchar(64), record_id: varchar(64)",
            "before_data, after_data: json DEFAULT NULL",
            "ip_address: varchar(45), created_at: timestamp"
        ],
        header_color=TEXT_DARK
    )

    tb_rel2 = slide.shapes.add_textbox(Inches(0.8), Inches(6.65), Inches(11.733), Inches(0.25))
    tf_r2 = tb_rel2.text_frame
    p_r2 = tf_r2.paragraphs[0]
    p_r2.text = "🛡️ Integrasi Terpadu: Work Order mengorkestrasikan kueri batch → Membaca 22 QC & 8 PA → Menyimpan verifikasi lapangan → Mengunci audit trail permanen."
    p_r2.font.size = Pt(8.5)
    p_r2.font.bold = True
    p_r2.font.color.rgb = BRAND_DARK_TEAL
