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
from .components import add_clean_card, add_clean_table, add_alert_banner, add_clean_badge

def build_slide_7_manufacturing_pipeline(slide):
    """Slide 7: Alur Proses Manufaktur 8 Klaster & Batas Ketersediaan"""
    add_header(
        slide,
        title="Alur Proses Manufaktur 8 Klaster & Batas Ketersediaan",
        category="ALUR PROSES FISIK & INTEGRITAS STATUS DATABASE",
        page_num=7,
        subtitle="Pemetaan 8 klaster proses produksi kopi instan dan status ketersediaan tabel riil di database MySQL"
    )

    headers = ["Klaster Manufaktur", "Peralatan & Formulir Operasional", "Tabel Database Terhubung", "Status Ketersediaan"]
    rows = [
        [
            "Klaster 1: Gudang Bahan Baku & UPBM",
            "Pembersihan biji mentah, destoner, transfer ke SiloCell 1 - 8 (Form F/SC/01.06).",
            "upbm_data_kopi_mentah, upbm_pengisian_silo, gbb_penerimaan, gbb_transaksi_keluar",
            "Tersedia (Live MySQL)"
        ],
        [
            "Klaster 2: Roasting & Mass Balance",
            "Roaster Probat & Scolari 1/2, quenching air, Silo Degassing (Form F/PRD/01.011).",
            "roasting_probat, roasting_scolari_1, roasting_scolari_2",
            "Tersedia (Live MySQL)"
        ],
        [
            "Klaster 3: Ekstraksi & Pure Aroma",
            "Percolator Tower 1 & 2, recovery Pure Aroma, Air Bersih WTP (Form F/PRD/01.013).",
            "extraction_tower_1, extraction_tower_2, pa_fwt_t1, pa_fwt_t2",
            "Tersedia (Live MySQL)"
        ],
        [
            "Klaster 4: Evaporasi Multi-Stage",
            "Separated Tank, Evaporator Plate/Tubular, Destination Final Tank.",
            "evaporation_tower_1, evaporation_tower_2",
            "Tersedia (Live MySQL)"
        ],
        [
            "Klaster 5: Spray Drying Tower",
            "Pompa Tekanan Tinggi HPP, Nozzle Atomisasi, SFB Fluid Bed, Cyclone.",
            "dryer_tower_1, dryer_tower_2",
            "Tersedia (Live MySQL)"
        ],
        [
            "Klaster 6: Rework & Blending",
            "Tangki penampungan powder reject / reproses terkontrol (Form QF/PROD/IC/054).",
            "qc_rework_t1, qc_rework_t2",
            "Tersedia (Live MySQL)"
        ],
        [
            "Klaster 7: Packing Tower 1 & 2",
            "Dehumidifier, penimbangan karton box, Metal Detector, PIN Kemasan.",
            "packing_tower_1, packing_tower_2",
            "Tersedia (Live MySQL)"
        ],
        [
            "Klaster 8: Distribusi & Gudang FGW",
            "Gudang Finished Goods (FGW), Surat Jalan, No. Polisi Truk, Verifikasi CoA rilis.",
            "Belum ada tabel di DB (Pencatatan distribusi manual / sistem ERP logistik)",
            "Data tidak ditemukan di database"
        ]
    ]
    col_widths = [Inches(2.8), Inches(3.8), Inches(3.4), Inches(1.733)]
    add_clean_table(slide, Inches(0.8), Inches(1.55), Inches(11.733), Inches(4.3), headers, rows, col_widths)

    add_alert_banner(
        slide, Inches(0.8), Inches(5.95), Inches(11.733), Inches(0.9),
        "🔍 MANDAT KEJUJURAN AUDIT TERHADAP KLASTER YANG BELUM DIMODELKAN",
        [
            "• Sesuai mandat anti-halusinasi SJA-PRAS v1.0, Klaster 8 (Distribusi FGW) dan Incoming Bahan Kemas belum memiliki tabel operasional di MySQL.",
            "• Sistem secara tegas menampilkan badge 'Data tidak ditemukan di database' dan mengunci flow tersebut tanpa simulasi atau fallback fiktif."
        ],
        accent_color=ACCENT_GOLD, bg_color=BG_WHITE
    )

def build_slide_8_production_data_model(slide):
    """Slide 8: Model Data Produksi & Rantai Bahan Baku"""
    add_header(
        slide,
        title="Model Data Produksi & Rantai Bahan Baku",
        category="STRUKTUR TABEL PROSES MANUFAKTUR & RANTAI NILAI",
        page_num=8,
        subtitle="13 Tabel relasional inti: Alur bahan baku UPBM, Roasting, Ekstraksi, Evaporasi, Dryer, hingga Packing"
    )

    col_w = Inches(5.7)
    card_h = Inches(2.45)

    # Left Column: UPBM, Roasting, Ekstraksi
    # Card 1: UPBM & Roasting
    add_clean_card(slide, Inches(0.8), Inches(1.55), col_w, card_h, "1. UPBM & ROASTING (BAHAN BAKU & SANGRAI)", title_color=BRAND_TEAL)
    tb1 = slide.shapes.add_textbox(Inches(0.95), Inches(1.95), col_w - Inches(0.3), Inches(1.9))
    tf1 = tb1.text_frame
    tf1.word_wrap = True
    lines1 = [
        ("upbm_data_kopi_mentah & upbm_pengisian_silo", "Menyimpan tanggal, SiloCell (1-8), jenis biji kopi mentah, berat kg, dan nomor penerimaan GBB."),
        ("roasting_probat & roasting_scolari_1/2", "Menyimpan nomor batch, stamp waktu, Silo_Degassing, SiloCell, berat kopi mentah, berat matang, dan susut goreng (%)."),
        ("Kunci Penghubung", "Nomor SiloCell menghubungkan pengisian silo UPBM dengan penarikan biji ke mesin roasting.")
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

    # Card 2: Ekstraksi
    add_clean_card(slide, Inches(0.8), Inches(4.15), col_w, card_h, "2. EKSTRAKSI TOWER 1 & 2 (EKSTRAK CAIR)", title_color=ACCENT_BLUE)
    tb2 = slide.shapes.add_textbox(Inches(0.95), Inches(4.55), col_w - Inches(0.3), Inches(1.9))
    tf2 = tb2.text_frame
    tf2.word_wrap = True
    lines2 = [
        ("extraction_tower_1 & extraction_tower_2", "Menyimpan batch ekstraksi, Degassing Silo asal kopi, jam mulai proses, unit Percolator, Brix liquid, dan Yield."),
        ("Kunci Penghubung ke Roasting", "Silo Degassing + Jendela waktu 48 jam sebelum jam mulai ekstraksi menentukan lot roasting yang digunakan."),
        ("Integrasi Sanitasi", "Dukungan air bersih dipantau melalui pa_fwt_t1/t2 dan pencucian percolator melalui pa_cip_t1/t2.")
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

    # Right Column: Evaporasi, Dryer, Packing
    # Card 3: Evaporasi & Spray Dryer
    add_clean_card(slide, Inches(6.833), Inches(1.55), col_w, card_h, "3. EVAPORASI & SPRAY DRYER (KONSENTRAT & BUBUK)", title_color=ACCENT_GOLD)
    tb3 = slide.shapes.add_textbox(Inches(6.983), Inches(1.95), col_w - Inches(0.3), Inches(1.9))
    tf3 = tb3.text_frame
    tf3.word_wrap = True
    lines3 = [
        ("evaporation_tower_1/2", "Menyimpan Separated Tank, Destination Final Tank, level vakum, sedimen, dan dosing Pure Aroma recovery."),
        ("dryer_tower_1/2", "Menyimpan nomor batch, Final Tank asal, mode, Total Solid (TS %), Speed Feed Pump, dan Tekanan HPP."),
        ("Kunci Penghubung", "Final Tank menghubungkan cairan pekat evaporator dengan feed inlet spray drying tower.")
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

    # Card 4: Packing
    add_clean_card(slide, Inches(6.833), Inches(4.15), col_w, card_h, "4. PACKING TOWER 1 & 2 (PRODUK JADI)", title_color=ACCENT_EMERALD)
    tb4 = slide.shapes.add_textbox(Inches(6.983), Inches(4.55), col_w - Inches(0.3), Inches(1.9))
    tf4 = tb4.text_frame
    tf4.word_wrap = True
    lines4 = [
        ("packing_tower_1 & packing_tower_2", "Menyimpan nomor batch kemasan, tanggal, waktu, nomor PIN, nama produk, shift, team, OK Box, Hold Box, dan BO Kg."),
        ("Parameter Mutu Kemasan", "Kondisi dehumidifier, temperatur ruang packing/transit, kelembaban (RH %), dan level bibir karton."),
        ("Kunci Penelusuran Mundur", "Nomor batch kemasan menjadi simpul awal seluruh alur backward trace hingga ke biji mentah.")
    ]
    for idx, (t, d) in enumerate(lines4):
        p = tf4.paragraphs[0] if idx == 0 else tf4.add_paragraph()
        p.text = f"• {t}: "
        p.font.bold = True
        p.font.size = Pt(8.5)
        p.font.color.rgb = ACCENT_EMERALD
        p2 = tf4.add_paragraph()
        p2.text = f"  {d}"
        p2.font.size = Pt(8)
        p2.font.color.rgb = TEXT_BODY

    # Bottom summary stripe
    tb_bot = slide.shapes.add_textbox(Inches(0.8), Inches(6.65), Inches(11.733), Inches(0.25))
    tf_b = tb_bot.text_frame
    p_b = tf_b.paragraphs[0]
    p_b.text = "💡 Arsitektur data produksi didesain deterministik: Seluruh tipe data tanggal dan jam telah dinormalisasi untuk mencegah ambigu kueri."
    p_b.font.size = Pt(8.5)
    p_b.font.color.rgb = TEXT_MUTED
    p_b.font.italic = True

def build_slide_9_qc_pa_data_model(slide):
    """Slide 9: Model Data Quality Control, Product Assurance & Tata Kelola"""
    add_header(
        slide,
        title="Model Data Quality Control, Product Assurance & Tata Kelola",
        category="INSTRUMEN MUTU LABORATORIUM, SANITASI & TATA KELOLA",
        page_num=9,
        subtitle="22 Tabel instrumen pengujian QC, 8 tabel sanitasi lingkungan PA, dan 5 tabel tata kelola sistem"
    )

    col_w = Inches(3.7)
    card_h = Inches(4.0)

    # Card 1: QC
    add_clean_card(slide, Inches(0.8), Inches(1.55), col_w, card_h, "QUALITY CONTROL (22 TABEL)", title_color=ACCENT_BLUE)
    tb1 = slide.shapes.add_textbox(Inches(0.95), Inches(2.0), col_w - Inches(0.3), Inches(3.4))
    tf1 = tb1.text_frame
    tf1.word_wrap = True
    lines1 = [
        ("Cakupan Tower 1 & 2", "11 Tabel T1 & 11 Tabel T2: qc_dryer, qc_feed_tank, qc_final_tank, qc_evaporasi, qc_tank_system, qc_pure_aroma, qc_hydro, qc_aroma, qc_grinding, qc_mesh, qc_rework."),
        ("Parameter Pengujian", "Bulk Density (g/L), Kadar Air (Moisture %), pH, Turbidity, Kelarutan, Organoleptik Rasa, dan Residu Mesh."),
        ("Integrasi QC Rework", "qc_rework_t1/t2 aktif menelusuri status reproses bubuk; tidak ada lagi keluaran kosong."),
        ("Pencocokan Batch", "Pencarian variasi format string batch eksak dengan batas spesifikasi mutu terverifikasi.")
    ]
    for idx, (t, d) in enumerate(lines1):
        p = tf1.paragraphs[0] if idx == 0 else tf1.add_paragraph()
        p.text = f"• {t}: "
        p.font.bold = True
        p.font.size = Pt(8.5)
        p.font.color.rgb = ACCENT_BLUE
        p2 = tf1.add_paragraph()
        p2.text = f"  {d}"
        p2.font.size = Pt(8)
        p2.font.color.rgb = TEXT_BODY

    # Card 2: PA
    add_clean_card(slide, Inches(4.8), Inches(1.55), col_w, card_h, "PRODUCT ASSURANCE (8 TABEL)", title_color=ACCENT_GOLD)
    tb2 = slide.shapes.add_textbox(Inches(4.95), Inches(2.0), col_w - Inches(0.3), Inches(3.4))
    tf2 = tb2.text_frame
    tf2.word_wrap = True
    lines2 = [
        ("Air Proses FWT (t1/t2)", "Pemantauan air bersih WTP: pH, Total Dissolved Solids (TDS), serta mikrobiologi E.coli & Coliform baku Permenkes."),
        ("Sanitasi CIP/COP (t1/t2)", "Pembersihan jalur tangki, ekstraksi & dryer: Conductivity, pH bilasan akhir, dan evaluasi Swab ATP."),
        ("Monitoring Area EMP (t1/t2)", "Environmental Monitoring Program: Swab mikrobiologi permukaan kontak pangan zona 1 s/d 4."),
        ("Bakteri Udara ABE (t1/t2)", "Air Bacteria Exposed: Uji cawan jatuh Total Plate Count (TPC) serta Yeast & Mold udara ruang produksi.")
    ]
    for idx, (t, d) in enumerate(lines2):
        p = tf2.paragraphs[0] if idx == 0 else tf2.add_paragraph()
        p.text = f"• {t}: "
        p.font.bold = True
        p.font.size = Pt(8.5)
        p.font.color.rgb = ACCENT_GOLD
        p2 = tf2.add_paragraph()
        p2.text = f"  {d}"
        p2.font.size = Pt(8)
        p2.font.color.rgb = TEXT_BODY

    # Card 3: Governance
    add_clean_card(slide, Inches(8.8), Inches(1.55), col_w, card_h, "TATA KELOLA & SESI (5 TABEL)", title_color=BRAND_TEAL)
    tb3 = slide.shapes.add_textbox(Inches(8.95), Inches(2.0), col_w - Inches(0.3), Inches(3.4))
    tf3 = tb3.text_frame
    tf3.word_wrap = True
    lines3 = [
        ("users & audit_logs", "Manajemen otentikasi JWT, password bcrypt, peran RBAC, dan pencatatan jejak forensik mutasi."),
        ("audit_manual_verifications", "Menyimpan data verifikasi personil lapangan aktual (Helper, Lye Conc) tanpa mock statis."),
        ("traceability_work_orders", "Penugasan audit batch resmi dengan penandaan waktu mulai, selesai, dan identitas auditor."),
        ("audit_session_state", "Menyimpan status persistensi sesi penelusuran lintas perangkat auditor secara real-time.")
    ]
    for idx, (t, d) in enumerate(lines3):
        p = tf3.paragraphs[0] if idx == 0 else tf3.add_paragraph()
        p.text = f"• {t}: "
        p.font.bold = True
        p.font.size = Pt(8.5)
        p.font.color.rgb = BRAND_TEAL
        p2 = tf3.add_paragraph()
        p2.text = f"  {d}"
        p2.font.size = Pt(8)
        p2.font.color.rgb = TEXT_BODY

    # Metric Badges Summary at Bottom
    y_badge = Inches(5.7)
    badge_w = Inches(2.2)
    badge_h = Inches(0.95)
    add_clean_badge(slide, Inches(0.8), y_badge, badge_w, badge_h, "22 Tabel", "Quality Control (QC)", ACCENT_BLUE)
    add_clean_badge(slide, Inches(3.18), y_badge, badge_w, badge_h, "8 Tabel", "Product Assurance (PA)", ACCENT_GOLD)
    add_clean_badge(slide, Inches(5.56), y_badge, badge_w, badge_h, "13 Tabel", "Produksi & UPBM", BRAND_TEAL)
    add_clean_badge(slide, Inches(7.94), y_badge, badge_w, badge_h, "2 Tabel", "Logistik Bahan Baku (GBB)", ACCENT_AMBER)
    add_clean_badge(slide, Inches(10.33), y_badge, badge_w, badge_h, "5 Tabel", "Tata Kelola & Audit", ACCENT_EMERALD)
