from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.text import PP_ALIGN
from pptx.enum.shapes import MSO_SHAPE
from .theme import (
    BG_WHITE, BG_CARD_TINT, BG_TEAL_TINT, BG_AMBER_TINT,
    BRAND_TEAL, BRAND_DARK_TEAL, ACCENT_GOLD, ACCENT_AMBER,
    ACCENT_EMERALD, ACCENT_ROSE, ACCENT_BLUE,
    TEXT_DARK, TEXT_BODY, TEXT_MUTED, TEXT_LIGHT, TEXT_WHITE,
    BORDER_SUBTLE, BORDER_TEAL, FONT_HEADING, FONT_BODY, FONT_MONO
)

def add_clean_card(slide, left, top, width, height, title="", title_color=BRAND_TEAL, border_color=BORDER_SUBTLE, bg_color=BG_WHITE):
    """Creates a clean modern card with subtle border and crisp padding."""
    card = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
    card.fill.solid()
    card.fill.fore_color.rgb = bg_color
    card.line.color.rgb = border_color
    card.line.width = Pt(1.1)
    
    if title:
        tb = slide.shapes.add_textbox(left + Inches(0.2), top + Inches(0.14), width - Inches(0.4), Inches(0.35))
        tf = tb.text_frame
        tf.word_wrap = True
        tf.margin_left = tf.margin_top = tf.margin_right = tf.margin_bottom = 0
        p = tf.paragraphs[0]
        p.text = title
        p.font.size = Pt(11.5)
        p.font.bold = True
        p.font.color.rgb = title_color
        p.font.name = FONT_HEADING
    return card

def add_clean_table(slide, left, top, width, height, headers, rows, col_widths=None):
    """Creates a pixel-perfect, clean industrial data table with SJA Teal header."""
    num_rows = len(rows) + 1
    num_cols = len(headers)
    table_shape = slide.shapes.add_table(num_rows, num_cols, left, top, width, height)
    table = table_shape.table

    if col_widths and len(col_widths) == num_cols:
        for idx, w in enumerate(col_widths):
            table.columns[idx].width = w

    # Format Header Row
    for col_idx, header_text in enumerate(headers):
        cell = table.cell(0, col_idx)
        cell.fill.solid()
        cell.fill.fore_color.rgb = BRAND_TEAL
        cell.margin_left = cell.margin_right = Inches(0.12)
        cell.margin_top = cell.margin_bottom = Inches(0.08)
        p = cell.text_frame.paragraphs[0]
        p.text = header_text
        p.font.size = Pt(9.5)
        p.font.bold = True
        p.font.color.rgb = TEXT_WHITE
        p.font.name = FONT_HEADING
        p.alignment = PP_ALIGN.LEFT

    # Format Data Rows
    for row_idx, row_data in enumerate(rows):
        is_even = (row_idx % 2 == 0)
        row_bg = BG_WHITE if is_even else BG_CARD_TINT
        for col_idx, cell_value in enumerate(row_data):
            cell = table.cell(row_idx + 1, col_idx)
            cell.fill.solid()
            cell.fill.fore_color.rgb = row_bg
            cell.margin_left = cell.margin_right = Inches(0.12)
            cell.margin_top = cell.margin_bottom = Inches(0.06)
            p = cell.text_frame.paragraphs[0]
            p.text = str(cell_value)
            p.font.size = Pt(8.5)
            p.font.name = FONT_BODY
            
            # Smart styling for keys, status, and alerts
            val_str = str(cell_value).strip()
            if col_idx == 0:
                p.font.bold = True
                p.font.color.rgb = TEXT_DARK
            elif val_str.startswith("SELESAI") or val_str.startswith("Ya") or val_str.startswith("Tersedia"):
                p.font.color.rgb = ACCENT_EMERALD
                p.font.bold = True
            elif val_str.startswith("Data tidak ditemukan") or val_str.startswith("Ditolak"):
                p.font.color.rgb = ACCENT_ROSE
                p.font.bold = True
            elif val_str.startswith("Tidak"):
                p.font.color.rgb = TEXT_MUTED
            else:
                p.font.color.rgb = TEXT_BODY

    return table_shape

def add_clean_badge(slide, left, top, width, height, value, label, accent_color=BRAND_TEAL):
    """Creates a clean KPI / status badge."""
    card = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
    card.fill.solid()
    card.fill.fore_color.rgb = BG_WHITE
    card.line.color.rgb = BORDER_SUBTLE
    card.line.width = Pt(1)

    # Accent stripe on top
    stripe = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, left, top, width, Pt(3))
    stripe.fill.solid()
    stripe.fill.fore_color.rgb = accent_color
    stripe.line.fill.background()

    tf = card.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = Inches(0.1)
    tf.margin_top = Inches(0.12)
    p0 = tf.paragraphs[0]
    p0.text = value
    p0.font.size = Pt(15)
    p0.font.bold = True
    p0.font.color.rgb = accent_color
    p0.font.name = FONT_HEADING
    p0.alignment = PP_ALIGN.CENTER

    p1 = tf.add_paragraph()
    p1.text = label
    p1.font.size = Pt(8.5)
    p1.font.color.rgb = TEXT_MUTED
    p1.font.name = FONT_BODY
    p1.alignment = PP_ALIGN.CENTER
    return card

def add_clean_step(slide, left, top, width, height, step_num, title, bullets, accent_color=BRAND_TEAL):
    """Creates a node box for flowchart / process visualization."""
    box = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
    box.fill.solid()
    box.fill.fore_color.rgb = BG_WHITE
    box.line.color.rgb = BORDER_SUBTLE
    box.line.width = Pt(1)

    # Header pill
    pill = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, left, top, width, Inches(0.32))
    pill.fill.solid()
    pill.fill.fore_color.rgb = accent_color
    pill.line.fill.background()

    p_pill = pill.text_frame.paragraphs[0]
    p_pill.text = f"{step_num}. {title}"
    p_pill.font.size = Pt(9)
    p_pill.font.bold = True
    p_pill.font.color.rgb = TEXT_WHITE
    p_pill.font.name = FONT_HEADING
    p_pill.alignment = PP_ALIGN.LEFT

    tb = slide.shapes.add_textbox(left + Inches(0.1), top + Inches(0.36), width - Inches(0.2), height - Inches(0.4))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_top = tf.margin_right = tf.margin_bottom = 0
    for idx, b in enumerate(bullets):
        p = tf.paragraphs[0] if idx == 0 else tf.add_paragraph()
        p.text = f"• {b}"
        p.font.size = Pt(8)
        p.font.color.rgb = TEXT_BODY
        p.font.name = FONT_BODY
    return box

def add_clean_erd_box(slide, left, top, width, height, table_name, pk_list, fields_list, header_color=BRAND_TEAL):
    """Creates a clean ERD table card."""
    box = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
    box.fill.solid()
    box.fill.fore_color.rgb = BG_WHITE
    box.line.color.rgb = BORDER_SUBTLE
    box.line.width = Pt(1)

    hdr = slide.shapes.add_shape(MSO_SHAPE.RECTANGLE, left, top, width, Inches(0.3))
    hdr.fill.solid()
    hdr.fill.fore_color.rgb = header_color
    hdr.line.fill.background()
    p_h = hdr.text_frame.paragraphs[0]
    p_h.text = f" 🗄️ {table_name}"
    p_h.font.size = Pt(8.5)
    p_h.font.bold = True
    p_h.font.color.rgb = TEXT_WHITE
    p_h.font.name = FONT_HEADING

    tb = slide.shapes.add_textbox(left + Inches(0.08), top + Inches(0.34), width - Inches(0.16), height - Inches(0.38))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_top = tf.margin_right = tf.margin_bottom = 0

    first = True
    for pk in pk_list:
        p = tf.paragraphs[0] if first else tf.add_paragraph()
        first = False
        p.text = f"🔑 {pk}"
        p.font.size = Pt(8)
        p.font.bold = True
        p.font.color.rgb = ACCENT_GOLD
        p.font.name = FONT_BODY

    for f in fields_list:
        p = tf.add_paragraph()
        p.text = f"• {f}"
        p.font.size = Pt(7.5)
        p.font.color.rgb = TEXT_BODY
        p.font.name = FONT_BODY
    return box

def add_alert_banner(slide, left, top, width, height, title, body_lines, accent_color=ACCENT_EMERALD, bg_color=BG_TEAL_TINT):
    """Creates a high-contrast notice / banner card."""
    banner = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, left, top, width, height)
    banner.fill.solid()
    banner.fill.fore_color.rgb = bg_color
    banner.line.color.rgb = accent_color
    banner.line.width = Pt(1.2)

    tf = banner.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = Inches(0.2)
    tf.margin_top = Inches(0.12)
    p0 = tf.paragraphs[0]
    p0.text = title
    p0.font.size = Pt(10.5)
    p0.font.bold = True
    p0.font.color.rgb = accent_color
    p0.font.name = FONT_HEADING

    for line in body_lines:
        p = tf.add_paragraph()
        p.text = line
        p.font.size = Pt(8.5)
        p.font.color.rgb = TEXT_DARK
        p.font.name = FONT_BODY
    return banner
