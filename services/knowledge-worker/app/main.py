from pprint import pprint

from app.jobs.rebuild_course_graph import run_rebuild_course_job

SAMPLE_TEXT = """# 系统边界\n系统边界用于界定系统职责与外部环境。\n\n# 常见误区\n把所有业务都算进系统内部会导致范围膨胀。\n\n# 示例\n在线选课系统可以帮助说明边界划分。"""


def run_demo_pipeline() -> dict[str, int | str]:
    return run_rebuild_course_job(
        course_id="software-requirements-analysis",
        source_text=SAMPLE_TEXT,
    )


if __name__ == "__main__":
    pprint(run_demo_pipeline())
