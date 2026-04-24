from fastapi import APIRouter

from app.api.response import success_response
from app.services.course_service import get_course, get_course_context, list_course_chapters, list_courses
from app.services.reader_service import get_course_reader_pages

router = APIRouter()


@router.get("/courses")
def get_courses() -> dict:
    return success_response([item.model_dump(mode="json", by_alias=True) for item in list_courses()])


@router.get("/courses/{course_id}")
def get_course_detail(course_id: str) -> dict:
    return success_response(get_course(course_id).model_dump(mode="json", by_alias=True))


@router.get("/courses/{course_id}/chapters")
def get_chapters(course_id: str) -> dict:
    return success_response([item.model_dump(mode="json", by_alias=True) for item in list_course_chapters(course_id)])


@router.get("/courses/{course_id}/context")
def get_context(course_id: str) -> dict:
    return success_response(get_course_context(course_id).model_dump(mode="json", by_alias=True))


@router.get("/courses/{course_id}/reader-pages")
def get_reader_pages(course_id: str) -> dict:
    return success_response([item.model_dump(mode="json", by_alias=True) for item in get_course_reader_pages(course_id)])
