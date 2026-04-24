from app.schemas.base import CamelModel


class UploadedDocumentSummary(CamelModel):
    filename: str
    content_type: str | None = None
    character_count: int
    chunk_count: int


class CourseIngestionResponse(CamelModel):
    course_id: str
    course_name: str
    chapter_count: int
    knowledge_node_count: int
    evidence_count: int
    vector_record_count: int
    source_document: UploadedDocumentSummary
    next_course_overview_path: str
    next_workspace_path: str
