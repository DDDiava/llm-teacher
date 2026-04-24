from fastapi import APIRouter, File, Form, UploadFile

from app.api.response import success_response
from app.services.ingestion_service import ingest_textbook_document

router = APIRouter()


@router.post("/ingestion/textbook")
async def ingest_textbook(
    file: UploadFile = File(...),
    course_name: str | None = Form(default=None, alias="courseName"),
    course_id: str | None = Form(default=None, alias="courseId"),
    description: str | None = Form(default=None),
    chapter_title: str | None = Form(default=None, alias="chapterTitle"),
    max_chunk_chars: int = Form(default=1200, alias="maxChunkChars"),
    overlap_chars: int = Form(default=120, alias="overlapChars"),
) -> dict:
    payload = await ingest_textbook_document(
        filename=file.filename or "uploaded-document.txt",
        content_type=file.content_type,
        raw_bytes=await file.read(),
        course_name=course_name,
        course_id=course_id,
        description=description,
        chapter_title=chapter_title,
        max_chunk_chars=max_chunk_chars,
        overlap_chars=overlap_chars,
    )
    return success_response(payload.model_dump(mode="json", by_alias=True))
