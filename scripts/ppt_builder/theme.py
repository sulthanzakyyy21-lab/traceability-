from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.enum.shapes import MSO_SHAPE

# ==============================================================================
# SJA CLEAN INDUSTRIAL LIGHT THEME (STANDAR PT. SANTOS JAYA ABADI)
# ==============================================================================

# Background Canvas & Surfaces
BG_CANVAS = RGBColor(248, 250, 252)      # Cool Soft Crisp Light Slate (#F8FAFC)
BG_WHITE = RGBColor(255, 255, 255)       # Pure White (#FFFFFF)
BG_CARD_TINT = RGBColor(241, 245, 249)   # Slate 100 Soft Tint (#F1F5F9)
BG_TEAL_TINT = RGBColor(240, 253, 250)   # Teal 50 Soft Tint (#F0FDF4)
BG_AMBER_TINT = RGBColor(254, 243, 199)  # Amber 50 Soft Tint (#FEF3C7)

# Brand & Accent Colors
BRAND_TEAL = RGBColor(15, 98, 92)        # Deep Pine Forest Teal SJA (#0F625C)
BRAND_DARK_TEAL = RGBColor(19, 78, 74)   # Dark SJA Teal (#134E4A)
ACCENT_GOLD = RGBColor(180, 83, 9)       # Warm Roast Coffee Gold (#B45309)
ACCENT_AMBER = RGBColor(217, 119, 6)     # Amber 600 (#D97706)
ACCENT_EMERALD = RGBColor(5, 150, 105)   # Emerald 600 Verified (#059669)
ACCENT_ROSE = RGBColor(225, 29, 72)      # Rose 600 Strict Alert (#E11D48)
ACCENT_BLUE = RGBColor(2, 132, 199)      # Sky 600 Architecture (#0284C7)

# Typography Colors (High Contrast WCAG AAA compliant)
TEXT_DARK = RGBColor(15, 23, 42)         # Slate 900 Primary Heading (#0F172A)
TEXT_BODY = RGBColor(51, 65, 85)         # Slate 700 Readable Text (#334155)
TEXT_MUTED = RGBColor(100, 116, 139)     # Slate 500 Subtitles/Meta (#64748B)
TEXT_LIGHT = RGBColor(148, 163, 184)     # Slate 400 Micro Labels (#94A3B8)
TEXT_WHITE = RGBColor(255, 255, 255)     # Solid White (#FFFFFF)

# Borders
BORDER_SUBTLE = RGBColor(226, 232, 240)  # Slate 200 Clean Border (#E2E8F0)
BORDER_TEAL = RGBColor(153, 219, 210)    # Soft Teal Border (#99DBD2)

# Typography Fonts
FONT_HEADING = "Segoe UI"
FONT_BODY = "Segoe UI"
FONT_MONO = "Consolas"

TOTAL_SLIDES = 15

def set_slide_background(slide, color=BG_CANVAS):
    """Sets a clean solid canvas background."""
    bg_shape = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, Inches(13.333), Inches(7.5))
    bg_shape.fill.solid()
    bg_shape.fill.fore_color.rgb = color
    bg_shape.line.fill.background()
    return bg_shape

def add_header(slide, title, category="SISTEM TRACEABILITY TERPADU", page_num=None, total_pages=TOTAL_SLIDES, subtitle=None):
    """Adds a clean, professional SJA Industrial header."""
    set_slide_background(slide)
    
    # Top brand bar
    top_bar = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, Inches(13.333), Inches(0.08))
    top_bar.fill.solid()
    top_bar.fill.fore_color.rgb = BRAND_TEAL
    top_bar.line.fill.background()

    # Left category tag & company name
    tb_cat = slide.shapes.add_textbox(Inches(0.8), Inches(0.28), Inches(7.5), Inches(0.35))
    tf_c = tb_cat.text_frame
    tf_c.word_wrap = True
    tf_c.margin_left = tf_c.margin_top = tf_c.margin_right = tf_c.margin_bottom = 0
    p_c = tf_c.paragraphs[0]
    p_c.text = f"PT SANTOS JAYA ABADI  •  {category.upper()}"
    p_c.font.size = Pt(9.5)
    p_c.font.bold = True
    p_c.font.color.rgb = BRAND_TEAL
    p_c.font.name = FONT_HEADING

    # Right date & doc type
    tb_date = slide.shapes.add_textbox(Inches(8.5), Inches(0.28), Inches(4.033), Inches(0.35))
    tf_d = tb_date.text_frame
    tf_d.word_wrap = True
    tf_d.margin_left = tf_d.margin_top = tf_d.margin_right = tf_d.margin_bottom = 0
    p_d = tf_d.paragraphs[0]
    p_d.text = "KAJIAN ARSITEKTUR & INTEGRASI SISTEM | 15 NOVEMBER 2026"
    p_d.font.size = Pt(9)
    p_d.font.bold = True
    p_d.font.color.rgb = TEXT_MUTED
    p_d.font.name = FONT_HEADING
    p_d.alignment = PP_ALIGN.RIGHT

    # Main Slide Title
    tb_title = slide.shapes.add_textbox(Inches(0.8), Inches(0.62), Inches(11.733), Inches(0.55))
    tf_t = tb_title.text_frame
    tf_t.word_wrap = True
    tf_t.margin_left = tf_t.margin_top = tf_t.margin_right = tf_t.margin_bottom = 0
    p_t = tf_t.paragraphs[0]
    p_t.text = title
    p_t.font.size = Pt(21)
    p_t.font.bold = True
    p_t.font.color.rgb = TEXT_DARK
    p_t.font.name = FONT_HEADING

    # Subtitle if provided
    if subtitle:
        tb_sub = slide.shapes.add_textbox(Inches(0.8), Inches(1.15), Inches(11.733), Inches(0.35))
        tf_s = tb_sub.text_frame
        tf_s.word_wrap = True
        tf_s.margin_left = tf_s.margin_top = tf_s.margin_right = tf_s.margin_bottom = 0
        p_s = tf_s.paragraphs[0]
        p_s.text = subtitle
        p_s.font.size = Pt(10.5)
        p_s.font.color.rgb = TEXT_MUTED
        p_s.font.name = FONT_BODY

    # Footer line & text
    sep = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0.8), Inches(6.92), Inches(11.733), Pt(1))
    sep.fill.solid()
    sep.fill.fore_color.rgb = BORDER_SUBTLE
    sep.line.fill.background()

    tb_foot = slide.shapes.add_textbox(Inches(0.8), Inches(7.0), Inches(9.5), Inches(0.3))
    tf_f = tb_foot.text_frame
    tf_f.margin_left = tf_f.margin_top = tf_f.margin_right = tf_f.margin_bottom = 0
    p_f = tf_f.paragraphs[0]
    p_f.text = "Basis: main @ 0b67600 | Single Source of Truth MySQL db_traceability_sja | 45 Tabel Operasional Terverifikasi"
    p_f.font.size = Pt(8.5)
    p_f.font.color.rgb = TEXT_MUTED
    p_f.font.name = FONT_BODY

    if page_num:
        tb_pg = slide.shapes.add_textbox(Inches(10.5), Inches(7.0), Inches(2.033), Inches(0.3))
        tf_pg = tb_pg.text_frame
        tf_pg.margin_left = tf_pg.margin_top = tf_pg.margin_right = tf_pg.margin_bottom = 0
        p_pg = tf_pg.paragraphs[0]
        p_pg.text = f"{page_num:02d} / {total_pages:02d}"
        p_pg.font.size = Pt(9)
        p_pg.font.bold = True
        p_pg.font.color.rgb = BRAND_TEAL
        p_pg.font.name = FONT_HEADING
        p_pg.alignment = PP_ALIGN.RIGHT
