import os
from pptx import Presentation
from pptx.util import Inches

from ppt_builder.slides_1_to_3 import (
    build_slide_1_concept,
    build_slide_2_architecture,
    build_slide_3_roles_matrix
)
from ppt_builder.slides_4_to_6 import (
    build_slide_4_domain_governance,
    build_slide_5_auth_flowchart,
    build_slide_6_trace_flowchart
)
from ppt_builder.slides_7_to_9 import (
    build_slide_7_manufacturing_pipeline,
    build_slide_8_production_data_model,
    build_slide_9_qc_pa_data_model
)
from ppt_builder.slides_10_to_12 import (
    build_slide_10_matching_rules,
    build_slide_11_erd_production,
    build_slide_12_erd_qc_pa_governance
)
from ppt_builder.slides_13_to_15 import (
    build_slide_13_data_dictionary,
    build_slide_14_implementation_status,
    build_slide_15_technical_references
)

def create_presentation():
    prs = Presentation()
    # 16:9 Widescreen standard
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank_layout = prs.slide_layouts[6]

    builders = [
        build_slide_1_concept,
        build_slide_2_architecture,
        build_slide_3_roles_matrix,
        build_slide_4_domain_governance,
        build_slide_5_auth_flowchart,
        build_slide_6_trace_flowchart,
        build_slide_7_manufacturing_pipeline,
        build_slide_8_production_data_model,
        build_slide_9_qc_pa_data_model,
        build_slide_10_matching_rules,
        build_slide_11_erd_production,
        build_slide_12_erd_qc_pa_governance,
        build_slide_13_data_dictionary,
        build_slide_14_implementation_status,
        build_slide_15_technical_references
    ]

    for idx, builder in enumerate(builders, start=1):
        slide = prs.slides.add_slide(blank_layout)
        builder(slide)

    out_filename = "Traceability_PT_Santos_Jaya_Abadi.pptx"
    out_path = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", out_filename))
    prs.save(out_path)
    print(f"[SUCCESS] Clean Industrial Master Presentation generated: {out_path}")
    print(f"[METRICS] Total Slides: {len(prs.slides)} / 15 (Standard 16:9 Widescreen)")
    return out_path

if __name__ == "__main__":
    create_presentation()
