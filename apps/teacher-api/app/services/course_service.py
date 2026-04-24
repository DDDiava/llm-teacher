from app.core.errors import ResourceNotFoundError
from app.schemas.courses import CourseContext, CourseDetail, CourseSummary, CourseChapter
from app.services.mock_fixtures import CHAPTERS, COURSE, COURSE_CONTEXT, COURSE_SUMMARY
from app.services.runtime_store import list_course_bundles, load_course_bundle


def _course_from_bundle(bundle: dict) -> CourseDetail:
    return CourseDetail.model_validate(bundle["course"])


def _chapters_from_bundle(bundle: dict) -> list[CourseChapter]:
    return [CourseChapter.model_validate(item) for item in bundle.get("chapters", [])]


def _context_from_bundle(bundle: dict) -> CourseContext:
    return CourseContext.model_validate(bundle["context"])


def list_courses() -> list[CourseSummary]:
    generated_courses = [
        CourseSummary.model_validate(bundle["course"])
        for bundle in list_course_bundles(include_chunks=False, include_vector_records=False)
        if bundle.get("course")
    ]
    if COURSE.id not in {item.id for item in generated_courses}:
        generated_courses.append(COURSE_SUMMARY)
    return generated_courses or [COURSE_SUMMARY]


def get_course(course_id: str) -> CourseDetail:
    bundle = load_course_bundle(course_id, include_chunks=False, include_vector_records=False)
    if bundle and bundle.get("course"):
        return _course_from_bundle(bundle)
    if course_id != COURSE.id:
        raise ResourceNotFoundError(code="COURSE_NOT_FOUND", message="Requested course was not found.")
    return COURSE


def list_course_chapters(course_id: str) -> list[CourseChapter]:
    bundle = load_course_bundle(course_id, include_chunks=False, include_vector_records=False)
    if bundle and bundle.get("chapters"):
        return _chapters_from_bundle(bundle)
    get_course(course_id)
    return CHAPTERS


def get_course_context(course_id: str) -> CourseContext:
    bundle = load_course_bundle(course_id, include_chunks=False, include_vector_records=False)
    if bundle and bundle.get("context"):
        return _context_from_bundle(bundle)
    get_course(course_id)
    return COURSE_CONTEXT
