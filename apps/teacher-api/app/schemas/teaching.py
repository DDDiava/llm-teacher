from typing import Literal

from app.schemas.base import CamelModel

TeachingMode = Literal["explain", "example", "probe", "summary"]


class TeachingState(CamelModel):
    course_id: str
    chapter_id: str
    current_node_id: str
    mode: TeachingMode
    recent_questions: list[str]
    suggested_questions: list[str]
    blackboard_summary: list[str]


class TeachingModeUpdateRequest(CamelModel):
    mode: TeachingMode
