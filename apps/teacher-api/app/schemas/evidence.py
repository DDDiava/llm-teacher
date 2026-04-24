from typing import Any, Literal

from pydantic import Field

from app.schemas.base import CamelModel

EvidenceType = Literal[
    "textbook",
    "slides",
    "lesson_note",
    "case_material",
    "exercise_material",
    "qa_note",
]


class EvidenceRecord(CamelModel):
    id: str
    type: EvidenceType
    title: str
    snippet: str
    content: str | None = None
    source: str
    course_id: str
    chapter_id: str | None = None
    related_node_ids: list[str]
    metadata: dict[str, Any] = Field(default_factory=dict)


class EvidenceSearchResponse(CamelModel):
    items: list[EvidenceRecord]
