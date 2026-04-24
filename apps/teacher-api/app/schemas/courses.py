from app.schemas.base import CamelModel


class CourseSummary(CamelModel):
    id: str
    name: str
    description: str
    chapter_count: int
    knowledge_node_count: int


class CourseDetail(CourseSummary):
    recommended_entry_node_ids: list[str]


class CourseReaderPage(CamelModel):
    id: str
    title: str
    content: str
    order: int
    page_number: int | None = None
    source: str | None = None


class CourseChapter(CamelModel):
    id: str
    title: str
    order: int


class CourseContext(CamelModel):
    course_id: str
    current_chapter_id: str
    current_knowledge_node_id: str
    recommended_entry_nodes: list[str]
