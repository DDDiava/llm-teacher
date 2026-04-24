from app.schemas.teaching import TeachingMode, TeachingState
from app.services.mock_fixtures import TEACHING_STATE
from app.services.runtime_store import load_active_course_bundle, update_teaching_state

_CURRENT_STATE = TEACHING_STATE


def get_teaching_state() -> TeachingState:
    bundle = load_active_course_bundle(include_chunks=False, include_vector_records=False)
    if bundle and bundle.get("teachingState"):
        return TeachingState.model_validate(bundle["teachingState"])
    return _CURRENT_STATE


def update_teaching_mode(mode: TeachingMode) -> TeachingState:
    global _CURRENT_STATE
    current_state = get_teaching_state().model_copy(update={"mode": mode})
    bundle = load_active_course_bundle(include_chunks=False, include_vector_records=False)
    if bundle:
        update_teaching_state(current_state.course_id, current_state.model_dump(mode="json", by_alias=True))
    _CURRENT_STATE = current_state
    return _CURRENT_STATE
